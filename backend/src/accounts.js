import {Router} from 'express';
import rateLimit from 'express-rate-limit';
import nodemailer from 'nodemailer';
import {z} from 'zod';
import {Branch, Department, Reset, Session, User, publicUser} from './models.js';
import * as H from './http.js';

export const accounts = Router();
const limited = rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false});
const role = z.enum(['employee','manager']);
const identityFields = {
  employeeCode:H.required(50),name:H.required(100),email:H.email,contact:H.optional(36),
  branch:H.objectId,department:H.objectId,designation:H.required(100),role
};
const registration = z.object({...identityFields,password:H.password,confirm:z.string(),pictures:H.fileInput});
const safeUser = user => Object.fromEntries(publicUser.split(' ').map(key => [key,user[key]]));
const notifyStatus = (user,status) => H.notify(user._id,`Account ${status}`);
async function validateDepartment(branchId, departmentId, designation, activeOnly = true) {
  H.must(await Branch.findOne({_id:branchId,...(activeOnly?{active:true}:{})}),'Office is unavailable');
  H.must(await Department.findOne({_id:departmentId,designations:designation}),'Select a valid department and designation');
}
async function register(req,res,status) {
  const data = H.read(req,registration);
  const {password,confirm,pictures,...identity} = data;
  if (password!==confirm) H.fail(400,'Passwords do not match');
  await validateDepartment(identity.branch,identity.department,identity.designation);
  const [picture] = H.files(pictures,true);
  const user = await User.create({...identity,passwordHash:await H.hashPassword(password),picture,status});
  res.status(201).json(safeUser(user));
}
accounts.get('/directory',async (_req,res) => {
  const [branches,departments] = await Promise.all([Branch.find({active:true}).select('name code').lean(),Department.find().select('name designations').lean()]);
  res.json({branches,departments});
});
accounts.post('/register',limited,(req,res)=>register(req,res,'pending'));
accounts.post('/login',limited,async (req,res) => {
  const data=H.read(req,z.object({email:H.email,password:z.string().min(1).max(72)}));
  const user=await User.findOne({email:data.email}).select('+passwordHash');
  const fallback='$2b$12$C6UzMDM.H6dfI/f/IKcEe.2qKaxvYIe43Jk7xQvKnRuxN1pVU0fwe';
  if (!await H.verifyPassword(data.password,user?.passwordHash||fallback) || !user) H.fail(401,'Invalid email or password');
  if (user.status==='pending') H.fail(403,'Registration is awaiting approval');
  if (user.status!=='active') H.fail(403,'Account is unavailable');
  if (user.role!=='admin' && !(await Branch.exists({_id:user.branch,active:true}))) H.fail(403,'Office is unavailable');
  await H.signIn(res,user);
  res.json(safeUser(user));
});
accounts.post('/logout',H.auth,H.signOut);
accounts.post('/forgot-password',limited,async (req,res) => {
  const {email}=H.read(req,z.object({email:H.email}));
  const user=await User.findOne({email,status:'active'});
  if (user && process.env.SMTP_URL && process.env.SMTP_FROM) {
    const token=H.newToken();
    await Reset.create({user:user._id,digest:H.tokenDigest(token),expiresAt:new Date(Date.now()+20*60*1000)});
    const link=new URL('/?reset='+token,process.env.WEB_ORIGIN);
    await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
      from:process.env.SMTP_FROM,to:user.email,subject:'Workforce360 password reset',
      text:`Open ${link} within 20 minutes to reset your password.`
    }).catch(error=>console.error('Password reset delivery failed:',error.code));
  }
  res.sendStatus(202);
});
accounts.post('/reset-password',limited,async (req,res) => {
  const {token,password,confirm}=H.read(req,z.object({token:z.string().regex(/^[a-f0-9]{64}$/),password:H.password,confirm:z.string()}));
  if (password!==confirm) H.fail(400,'Passwords do not match');
  const passwordHash=await H.hashPassword(password);
  await H.transaction(async () => {
    const reset=await Reset.findOneAndDelete({digest:H.tokenDigest(token),expiresAt:{$gt:new Date()}});
    H.must(reset,'Reset link is invalid or expired');
    H.must(await User.findOneAndUpdate({_id:reset.user,status:'active'},{$set:{passwordHash}}));
    await Reset.deleteMany({user:reset.user});
    await Session.deleteMany({user:reset.user});
  });
  res.sendStatus(204);
});
accounts.get('/me',H.auth,(req,res)=>res.json(safeUser(req.user)));
accounts.get('/me/picture',H.auth,(req,res)=>H.sendFile(res,req.user.picture,true));
accounts.patch('/me',H.auth,async (req,res) => {
  const {pictures,...data}=H.read(req,z.object({contact:H.optional(36).optional(),language:z.enum(['en','si','ta']).optional(),pictures:H.fileInput.optional()}));
  const [picture]=H.files(pictures||[],true);
  const user=await User.findByIdAndUpdate(req.user._id,{$set:{...data,...(picture?{picture}:{})}},{new:true});
  res.json(safeUser(user));
});
accounts.post('/me/password',H.auth,limited,async (req,res) => {
  const {current,password,confirm}=H.read(req,z.object({current:z.string().min(1).max(72),password:H.password,confirm:z.string()}));
  if (password!==confirm) H.fail(400,'Passwords do not match');
  const user=await User.findById(req.user._id).select('+passwordHash');
  if (!await H.verifyPassword(current,user.passwordHash)) H.fail(400,'Current password is incorrect');
  const passwordHash=await H.hashPassword(password);
  await H.transaction(async () => {
    H.must(await User.findOneAndUpdate({_id:user._id,passwordHash:user.passwordHash},{$set:{passwordHash}}));
    await Session.deleteMany({user:user._id,_id:{$ne:req.sessionId}});
    await Reset.deleteMany({user:user._id});
  });
  res.sendStatus(204);
});

export const directory = Router();
const admin = H.roles('admin');
directory.use(H.auth);
directory.get('/users',H.roles('admin','manager'),async (req,res) => {
  const query=z.object({status:z.enum(['pending','active','rejected','suspended','inactive','deleted']).optional(),
    role:role.optional(),branch:H.objectId.optional(),search:z.string().max(100).optional()}).parse(req.query);
  const filter=req.user.role==='manager'?{branch:req.user.branch,role:'employee'}:{};
  if (query.status) filter.status=query.status;
  if (req.user.role==='admin') {
    if (query.branch) filter.branch=query.branch;
    if (query.role) filter.role=query.role;
  }
  if (query.search) {
    const safe=query.search.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    filter.$or=['name','employeeCode','email'].map(key=>({[key]:{$regex:safe,$options:'i'}}));
  }
  res.json(await H.list(req,User,filter,q=>q.select(publicUser).populate('branch','name code').populate('department','name')));
});
directory.post('/users',admin,(req,res)=>register(req,res,'active'));
directory.patch('/users/:id',admin,async (req,res) => {
  const data=H.read(req,z.object(identityFields).partial().extend({status:z.enum(['pending','active','rejected','suspended','inactive','deleted']).optional()}));
  const target=H.ref(req);
  await H.transaction(async () => {
    const user=H.must(await User.findOne({_id:target,role:{$ne:'admin'}}));
    if (data.status==='active'||data.branch||data.department||data.designation) {
      await validateDepartment(data.branch||user.branch,data.department||user.department,data.designation||user.designation);
    }
    const before=user.status;
    user.set(data);
    await user.save();
    if (data.status && before!==user.status) {
      if (user.status!=='active') await Session.deleteMany({user:user._id});
      await notifyStatus(user,user.status);
    }
    await H.audit(req,'User updated',target,data);
    res.locals.result=safeUser(user);
  });
  res.json(res.locals.result);
});
directory.get('/branches',admin,async (req,res)=>{
  const page=await H.list(req,Branch,{});
  const managers=await User.find({role:'manager',status:'active',branch:{$in:page.items.map(branch=>branch._id)}}).select('name branch').lean();
  res.json({...page,items:page.items.map(branch=>({...branch,managers:managers.filter(user=>String(user.branch)===String(branch._id))}))});
});
const branchInput=z.object({
  name:H.required(100),code:H.required(20),address:H.optional(300),contact:H.optional(36),
  opening:H.clock,closing:H.clock,grace:z.number().int().min(0).max(180),days:z.array(z.number().int().min(0).max(6)).min(1).max(7),active:z.boolean().default(true)
});
const checkSchedule = data => {
  if (data.opening===data.closing || new Set(data.days).size!==data.days.length) H.fail(400,'Enter a valid schedule');
  return data;
};
directory.post('/branches',admin,async (req,res)=>res.status(201).json(await Branch.create(checkSchedule(H.read(req,branchInput)))));
directory.put('/branches/:id',admin,async (req,res)=>res.json(H.must(await Branch.findByIdAndUpdate(H.ref(req),{$set:checkSchedule(H.read(req,branchInput))},{new:true,runValidators:true}))));
directory.get('/departments',admin,async (req,res)=>res.json(await H.list(req,Department,{})));
const dept=z.object({name:H.required(100),designations:z.array(H.required(100)).min(1).max(60)});
directory.post('/departments',admin,async (req,res)=>res.status(201).json(await Department.create(H.read(req,dept))));
directory.put('/departments/:id',admin,async (req,res)=>res.json(H.must(await Department.findByIdAndUpdate(H.ref(req),{$set:H.read(req,dept)},{new:true,runValidators:true}))));
