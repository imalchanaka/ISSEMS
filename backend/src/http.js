import {createHash, randomBytes} from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import {z} from 'zod';
import {Audit, Notice, Session, User} from './models.js';

mongoose.set('transactionAsyncLocalStorage', true);
export const transaction = callback => mongoose.connection.transaction(callback);
export const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
export const must = (record, message = 'Record not found') => record || fail(404, message);
export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier');
export const required = max => z.string().trim().min(1).max(max);
export const optional = max => z.string().trim().max(max).default('');
export const email = z.string().trim().toLowerCase().email().max(254);
export const password = z.string().min(12).refine(value => Buffer.byteLength(value) <= 72, 'Password must fit within 72 UTF-8 bytes');
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(value);
  return !Number.isNaN(+parsed) && parsed.toISOString().slice(0,10) === value;
}, 'Invalid date');
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const score = z.number().int().min(1).max(5);
export const read = (req, schema) => schema.strict().parse(req.body);
export const ref = req => objectId.parse(req.params.id);
const format = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Colombo', year:'numeric', month:'2-digit', day:'2-digit'});
export const businessDay = (at = new Date()) => {
  const pieces = Object.fromEntries(format.formatToParts(at).map(({type,value}) => [type,value]));
  return `${pieces.year}-${pieces.month}-${pieces.day}`;
};
export const atBranch = (date, time) => new Date(`${date}T${time}:00+05:30`);
export const workingWeekday = date => new Date(`${date}T00:00:00Z`).getUTCDay();
export const hashPassword = value => bcrypt.hash(password.parse(value), 12);
export const verifyPassword = (value, hash) => bcrypt.compare(value, hash);
export const tokenDigest = value => createHash('sha256').update(value).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');
export const audit = (req, action, target, detail = {}) => Audit.create({actor:req.user._id, action, target, detail});
export const notify = (user, key, detail = '') => Notice.create({user,key,detail});
export async function notifyManagers(branch, key, detail) {
  const managers = await User.find({branch,role:'manager',status:'active'}).select('_id').lean();
  if (managers.length) await Notice.insertMany(managers.map(user => ({user:user._id,key,detail})));
}
const sessionHours = 8;
const cookie = {httpOnly:true, sameSite:'strict', secure:process.env.COOKIE_SECURE === 'true', path:'/'};
export async function signIn(res,user) {
  const session = await Session.create({user:user._id, expiresAt:new Date(Date.now()+sessionHours*3600*1000)});
  const jwtToken = jwt.sign({sid:String(session._id)}, process.env.JWT_SECRET, {
    algorithm:'HS256', subject:String(user._id), issuer:'workforce360', audience:'workforce360', expiresIn:`${sessionHours}h`
  });
  res.cookie('workforce_session',jwtToken,{...cookie,maxAge:sessionHours*3600*1000});
}
export async function auth(req, _res, next) {
  let payload;
  try {
    payload = jwt.verify(req.cookies.workforce_session || '', process.env.JWT_SECRET,
      {algorithms:['HS256'],issuer:'workforce360',audience:'workforce360'});
  } catch { return next(Object.assign(new Error('Sign in required'),{status:401})); }
  const session = await Session.exists({_id:payload.sid,user:payload.sub,expiresAt:{$gt:new Date()}});
  const user = session && await User.findOne({_id:payload.sub,status:'active'});
  if (!user) fail(401,'Sign in required');
  req.user = user;
  req.sessionId = payload.sid;
  next();
}
export const signOut = async (req,res) => {
  await Session.deleteOne({_id:req.sessionId});
  res.clearCookie('workforce_session',cookie).sendStatus(204);
};
export const roles = (...allowed) => (req,_res,next) => {
  if (!allowed.includes(req.user.role)) fail(403,'Permission denied');
  next();
};
export const scope = user => {
  if (user.role === 'admin') return {};
  if (user.role === 'employee') return {employee:user._id};
  if (!user.branch) fail(403,'Branch assignment required');
  return {branch:user.branch};
};
export async function list(req, model, filter, configure = query => query) {
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page);
  const size = z.coerce.number().int().min(1).max(200).default(50).parse(req.query.size);
  const [items, total] = await Promise.all([
    configure(model.find(filter).sort({createdAt:-1,_id:-1}).skip((page-1)*size).limit(size)).lean(),
    model.countDocuments(filter)
  ]);
  return {items,total,page,size};
}
const attachment = z.object({
  name: required(110).regex(/^[^\x00-\x1f/\\]+$/),
  mime: z.enum(['application/pdf','image/png','image/jpeg']),
  base64: z.string().max(2800000).regex(/^[A-Za-z0-9+/]+={0,2}$/)
}).strict();
export const fileInput = z.array(attachment).max(2).default([]);
export function files(input, imagesOnly = false) {
  return input.map(({name,mime,base64}) => {
    const bytes = Buffer.from(base64,'base64');
    const signatures = {
      'application/pdf':Buffer.from('%PDF-'), 'image/png':Buffer.from('89504e470d0a1a0a','hex'),
      'image/jpeg':Buffer.from('ffd8ff','hex')
    };
    const signature = signatures[mime];
    if (bytes.length>2*1024*1024 || !bytes.subarray(0,signature.length).equals(signature)
      || (imagesOnly && mime==='application/pdf')) fail(400,'Invalid attachment');
    return {name,mime,bytes};
  });
}
export function sendFile(res,file, inline = false) {
  must(file,'Attachment not found');
  res.set('Content-Type',file.mime);
  res.set('Content-Disposition',`${inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  res.set('Cache-Control','private, no-store');
  res.send(Buffer.from(file.bytes));
}
