import {Router} from 'express';
import {z} from 'zod';
import {Assignment, Attendance, Branch, Evaluation, Official, Personal, Rating, Submission, User} from './models.js';
import * as H from './http.js';

export const work=Router();
work.use(H.auth);
const admin=H.roles('admin'), employee=H.roles('employee'), manager=H.roles('manager');
const priority=z.enum(['Low','Medium','High','Urgent']);
const taskCore={title:H.required(160),description:H.required(2500),priority};
const official=z.object({...taskCore,instructions:H.optional(2400),start:H.day,due:H.day,branch:H.objectId});
const personal=z.object({...taskCore,day:H.day,start:H.clock.or(z.literal('')).default(''),end:H.clock.or(z.literal('')).default(''),notes:H.optional(1800)});
const editable=['Pending','In Progress','Ready to Submit'];
const submittable=[...editable,'Revision Required'];
const completeDetails=z.object({notes:H.required(2400),comments:H.optional(1500),attachments:H.fileInput});
const rating=z.object({overall:H.score,quality:H.score,completion:H.score,time:H.score,accuracy:H.score,productivity:H.score});
const population=q=>q.populate('employee','name employeeCode').populate('branch','name code');
const formatAssignments=q=>population(q).populate({path:'task',populate:{path:'author',select:'name'}});
const taskModel=type=>type==='official'?Assignment:Personal;
const taskType=req=>z.enum(['official','personal']).parse(req.params.type);
const employeeFilter=req=>({...H.scope(req.user),...(req.user.role!=='employee'&&req.query.employee?{employee:H.objectId.parse(req.query.employee)}:{})});
const managerEmployee=async(req,id)=>H.must(await User.findOne({_id:id,role:'employee',branch:req.user.branch,status:'active'}));
export async function requireTaskCheckIn(employeeId,now=new Date()) {
  if(!await Attendance.exists({employee:employeeId,day:H.businessDay(now),inAt:{$ne:null,$lte:now}}))
    H.fail(409,'Check in at Attendance before working on tasks');
}

work.get('/official',admin,async (req,res)=>res.json(await H.list(req,Official,{},q=>q.populate('branch','name code').populate('author','name'))));
work.post('/official',admin,async (req,res)=>{
  const {employees,...data}=H.read(req,official.extend({employees:z.array(H.objectId).min(1).max(100)}));
  if(data.start>data.due) H.fail(400,'Due date must be on or after start date');
  const requested=[...new Set(employees)];
  const task=await H.transaction(async ()=>{
    H.must(await Branch.findOne({_id:data.branch,active:true}));
    const eligible=await User.find({_id:{$in:requested},role:'employee',status:'active',branch:data.branch}).select('_id');
    if(eligible.length!==requested.length) H.fail(400,'Select active employees in the assigned branch');
    const task=await Official.create({...data,author:req.user._id});
    await Assignment.insertMany(requested.map(employee=>({task:task._id,employee,branch:data.branch})));
    for(const employee of requested) await H.notify(employee,'Task assigned',task.title);
    await H.audit(req,'Task assigned',task._id,{employees:requested});
    return task;
  });
  res.status(201).json(task);
});
work.patch('/official/:id',admin,async (req,res)=>{
  const data=H.read(req,official.omit({branch:true}).partial());
  await H.transaction(async ()=>{
    const task=H.must(await Official.findOne({_id:H.ref(req),cancelled:false}));
    task.set(data);
    if(task.start>task.due) H.fail(400,'Due date must be on or after start date');
    await task.save();
    await H.audit(req,'Task definition updated',task._id,data);
  });
  res.sendStatus(204);
});
work.post('/official/:id/cancel',admin,async (req,res)=>{
  H.read(req,z.object({}));
  await H.transaction(async ()=>{
    const task=H.must(await Official.findOneAndUpdate({_id:H.ref(req),cancelled:false},{$set:{cancelled:true}}));
    await Assignment.updateMany({task:task._id,state:{$nin:['Completed','Rejected']}},{$set:{state:'Cancelled'}});
    await H.audit(req,'Task cancelled',task._id);
  });
  res.sendStatus(204);
});
work.get('/assignments',async (req,res)=>res.json(await H.list(req,Assignment,employeeFilter(req),formatAssignments)));
work.get('/personal',async (req,res)=>res.json(await H.list(req,Personal,employeeFilter(req),population)));
work.post('/personal',employee,async (req,res)=>{
  const data=H.read(req,personal);
  if(data.start&&data.end&&data.end<data.start) H.fail(400,'End time must be on or after start time');
  res.status(201).json(await Personal.create({...data,employee:req.user._id,branch:req.user.branch}));
});
work.patch('/personal/:id',employee,async (req,res)=>{
  const data=H.read(req,personal.partial());
  await H.transaction(async ()=>{
    const task=H.must(await Personal.findOne({_id:H.ref(req),employee:req.user._id,state:{$in:editable}}));
    task.set(data);
    if(task.start&&task.end&&task.end<task.start) H.fail(400,'End time must be on or after start time');
    await task.save();
  });
  res.sendStatus(204);
});
work.delete('/personal/:id',employee,async (req,res)=>{
  H.must(await Personal.findOneAndDelete({_id:H.ref(req),employee:req.user._id,state:{$in:editable}}));
  res.sendStatus(204);
});
work.patch('/:type/:id/progress',employee,async (req,res)=>{
  const type=taskType(req);
  const {state,reason}=H.read(req,z.object({state:z.enum(type==='official'?['Pending','In Progress']:editable),reason:H.required(1200).optional()}));
  const model=taskModel(type), filter={_id:H.ref(req),employee:req.user._id};
  if(state==='Pending') {
    if(!reason) H.fail(400,'A hold reason is required');
    H.must(await model.findOneAndUpdate({...filter,state:'In Progress'},{$set:{state},$push:{holdHistory:{reason,at:new Date()}}},{runValidators:true}),'Only in-progress tasks can be returned to pending');
  } else {
    if(reason) H.fail(400,'A hold reason is only valid when returning to pending');
    await requireTaskCheckIn(req.user._id);
    H.must(await model.findOneAndUpdate({...filter,state:state==='In Progress'?'Pending':{$in:editable}},{$set:{state}}));
  }
  res.sendStatus(204);
});
work.post('/:type/:id/submit',employee,async (req,res)=>{
  const type=taskType(req), body=H.read(req,completeDetails);
  await requireTaskCheckIn(req.user._id);
  const record=await H.transaction(async ()=>{
    const task=H.must(await taskModel(type).findOne({_id:H.ref(req),employee:req.user._id,state:{$in:submittable}}));
    const definition=type==='official'?H.must(await Official.findOne({_id:task.task,cancelled:false})):task;
    const previous=await Submission.findOne({owner:task._id,type}).sort({version:-1}).select('version');
    task.state='Pending Manager Review';
    await task.save();
    const record=await Submission.create({task:definition._id,type,owner:task._id,...(type==='official'?{assignment:task._id}:{}),
      employee:req.user._id,branch:task.branch,notes:body.notes,comments:body.comments,files:H.files(body.attachments),version:(previous?.version||0)+1});
    await H.notifyManagers(task.branch,'Completed work submitted',definition.title);
    return record;
  });
  res.status(201).json({_id:record._id,version:record.version});
});
work.get('/submissions',async (req,res)=>{
  const filter=employeeFilter(req);
  if(req.query.review) filter.review=z.enum(['Pending Manager Review','Completed','Rejected','Revision Required']).parse(req.query.review);
  if(req.query.owner) filter.owner=H.objectId.parse(req.query.owner);
  const result=await H.list(req,Submission,filter,q=>population(q).populate('reviewer','name').select('-files.bytes'));
  const taskIds=type=>result.items.filter(item=>item.type===type).map(item=>item.task);
  const [ratings, assigned, personal]=await Promise.all([
    Rating.find({submission:{$in:result.items.map(item=>item._id)}}).lean(),
    Official.find({_id:{$in:taskIds('official')}}).select('title description start due createdAt').lean(),
    Personal.find({_id:{$in:taskIds('personal')}}).select('title description day createdAt').lean()
  ]);
  const title=new Map([...assigned,...personal].map(item=>[String(item._id),item]));
  const index=new Map(ratings.map(rating=>[String(rating.submission),rating]));
  res.json({...result,items:result.items.map(item=>({...item,definition:title.get(String(item.task)),rating:index.get(String(item._id))}))});
});
work.get('/submissions/:id/files/:file',async (req,res)=>{
  const row=H.must(await Submission.findOne({_id:H.ref(req),...H.scope(req.user)}));
  H.sendFile(res,row.files.id(H.objectId.parse(req.params.file)));
});
work.patch('/submissions/:id/review',manager,async (req,res)=>{
  const data=H.read(req,z.object({decision:z.enum(['Completed','Revision Required','Rejected']),feedback:H.optional(2400),rating:rating.optional()}));
  if(data.decision==='Completed'&&!data.rating) H.fail(400,'Approval requires a rating');
  if(data.decision!=='Completed'&&!data.feedback) H.fail(400,'Feedback is required');
  await H.transaction(async ()=>{
    const row=H.must(await Submission.findOne({_id:H.ref(req),...H.scope(req.user),review:'Pending Manager Review'}));
    const task=H.must(await taskModel(row.type).findOne({_id:row.owner,state:'Pending Manager Review'}));
    if(row.type==='official') H.must(await Official.findOne({_id:row.task,cancelled:false}));
    row.set({review:data.decision,reviewer:req.user._id,reviewedAt:new Date(),feedback:data.feedback});
    task.state=data.decision;
    await row.save();
    await task.save();
    if(data.rating) {
      await Rating.create({employee:row.employee,reviewer:req.user._id,branch:row.branch,task:row.task,type:row.type,
        submission:row._id,feedback:data.feedback,...data.rating});
      await H.notify(row.employee,'Task rating received',String(data.rating.overall));
    }
    await H.notify(row.employee,`Work review: ${data.decision}`);
    await H.audit(req,'Completed work reviewed',row._id,{decision:data.decision});
  });
  res.sendStatus(204);
});
work.get('/ratings',async (req,res)=>res.json(await H.list(req,Rating,employeeFilter(req),q=>population(q).populate('reviewer','name'))));
work.get('/evaluations',async (req,res)=>res.json(await H.list(req,Evaluation,employeeFilter(req),q=>population(q).populate('reviewer','name'))));
work.post('/evaluations',manager,async (req,res)=>{
  const data=H.read(req,z.object({employee:H.objectId,from:H.day,through:H.day,punctuality:H.score,
    attendance:H.score,productivity:H.score,quality:H.score,completion:H.score,behavior:H.score,feedback:H.optional(2400)}));
  if(data.from>data.through) H.fail(400,'Invalid evaluation period');
  await managerEmployee(req,data.employee);
  const evaluation=await H.transaction(async ()=>{
    const created=await Evaluation.create({...data,reviewer:req.user._id,branch:req.user.branch});
    await H.notify(data.employee,'Performance evaluation received',`${data.from} – ${data.through}`);
    return created;
  });
  res.status(201).json(evaluation);
});
