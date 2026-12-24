import {Router} from 'express';
import {z} from 'zod';
import {Attendance, Branch, Reason, User} from './models.js';
import * as H from './http.js';

export const attendance=Router();
attendance.use(H.auth);
const employee=H.roles('employee'), manager=H.roles('manager'), admin=H.roles('admin');
const reviewStates=['Pending Approval','Approved','Rejected'];
export const classifications=['Present','Absent','Half Day','On Leave','Incomplete Attendance'];
const categories=['Transportation issue','Personal emergency','Medical reason','Family emergency','Weather conditions','Other'];
const minutesBetween=(start,end)=>Math.floor((end-start)/60000);
export function calculate(branch,day,inAt,outAt) {
  if (!inAt) return {minutes:0,punctuality:'',classification:'Absent'};
  const opening=H.atBranch(day,branch.opening);
  const end=H.atBranch(day,branch.closing);
  const scheduled=(end-opening)/60000;
  const minutes=outAt?minutesBetween(inAt,outAt):0;
  return {
    minutes, punctuality:(inAt-opening)>branch.grace*60000?'Late':'On Time',
    classification:outAt?(minutes<(scheduled>0?scheduled:1440+scheduled)/2?'Half Day':'Present'):'Incomplete Attendance'
  };
}
const activeBranch=async user=>H.must(await Branch.findOne({_id:user.branch,active:true}),'Office is unavailable');
const startNotice=record=>H.notifyManagers(record.branch,'Attendance requires review',record.day);
const enrich=q=>q.populate('employee','name employeeCode').populate('branch','name code').populate('reviewer','name');
export async function attendanceFilter(req) {
  const input=z.object({
    employee:H.objectId.optional(),branch:H.objectId.optional(),department:H.objectId.optional(),manager:H.objectId.optional(),
    date:H.day.optional(),from:H.day.optional(),through:H.day.optional(),month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
    review:z.enum(reviewStates).optional(),classification:z.enum(classifications).optional(),punctuality:z.enum(['On Time','Late']).optional()
  }).parse(req.query);
  const filter=H.scope(req.user);
  if (req.user.role==='admin') {
    if (input.branch) filter.branch=input.branch;
    if (input.manager) filter.reviewer=input.manager;
    if (input.department) filter.employee={$in:await User.find({department:input.department}).distinct('_id')};
  }
  if (input.employee && req.user.role!=='employee') {
    if (filter.employee) filter.$and=[{employee:input.employee}]; else filter.employee=input.employee;
  }
  if (input.date) filter.day=input.date;
  else if (input.from||input.through||input.month) {
    filter.day={};
    if (input.from||input.month) filter.day.$gte=input.from||`${input.month}-01`;
    if (input.through||input.month) filter.day.$lte=input.through||`${input.month}-31`;
  }
  for (const key of ['review','classification','punctuality']) if(input[key]) filter[key]=input[key];
  return filter;
}
attendance.get('/events',H.roles('admin'),(_req,res)=>{
  res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
  res.flushHeaders();
  const stream=Attendance.watch([{$match:{operationType:{$in:['insert','update','replace']}}}]);
  stream.on('change',()=>res.write('event: attendance\ndata: changed\n\n'));
  stream.on('error',()=>res.end());
  const heartbeat=setInterval(()=>res.write(': heartbeat\n\n'),20000);
  res.on('close',()=>{
    clearInterval(heartbeat);
    void stream.close().catch(()=>{});
  });
});
attendance.get('/',async (req,res) => {
  const page=await H.list(req,Attendance,await attendanceFilter(req),enrich);
  const reasons=await Reason.find({attendance:{$in:page.items.map(item=>item._id)}})
    .select('attendance category explanation review feedback files._id files.name').lean();
  const index=new Map(reasons.map(reason=>[String(reason.attendance),reason]));
  page.items=page.items.map(record=>({...record,reason:index.get(String(record._id))||null}));
  res.json(page);
});
attendance.post('/check-in',employee, async (req,res) => {
  H.read(req,z.object({}));
  const now=new Date(), day=H.businessDay(now), branch=await activeBranch(req.user);
  const record=await H.transaction(async () => {
    const yesterday=H.businessDay(new Date(now.getTime()-86400000));
    if(await Attendance.exists({employee:req.user._id,day:yesterday,inAt:{$gte:new Date(now.getTime()-24*3600000)},outAt:null})){
      H.fail(409,'Check out of the previous shift first');
    }
    const created=await Attendance.create({employee:req.user._id,branch:branch._id,day,inAt:now,originalInAt:now,...calculate(branch,day,now)});
    await startNotice(created);
    return created;
  });
  res.status(201).json(record);
});
attendance.post('/check-out',employee,async (req,res) => {
  H.read(req,z.object({}));
  const now=new Date();
  const today=H.businessDay(now), yesterday=H.businessDay(new Date(now.getTime()-86400000));
  const record=await H.transaction(async () => {
    const row=H.must(await Attendance.findOne({employee:req.user._id,day:{$in:[today,yesterday]},inAt:{$gte:new Date(now.getTime()-24*3600000)},outAt:null}).sort({day:-1}),'No open check-in');
    const branch=H.must(await Branch.findById(row.branch));
    row.set({outAt:now,originalOutAt:now,...calculate(branch,row.day,row.inAt,now),review:'Pending Approval',reviewer:null,reviewedAt:null,confirmedPunctuality:'',feedback:''});
    await row.save();
    await startNotice(row);
    return row;
  });
  res.json(record);
});
attendance.post('/absence',H.roles('employee','manager'),async (req,res) => {
  const {day,employee}=H.read(req,z.object({day:H.day,employee:H.objectId.optional()}));
  if(day>H.businessDay()) H.fail(400,'Future absences cannot be recorded');
  const person=req.user.role==='employee'?req.user:H.must(await User.findOne({_id:employee,branch:req.user.branch,role:'employee',status:'active'}));
  const branch=await activeBranch(person);
  const record=await H.transaction(async () => {
    const created=await Attendance.create({employee:person._id,branch:branch._id,day,classification:'Absent',minutes:0});
    await startNotice(created);
    return created;
  });
  res.status(201).json(record);
});
attendance.put('/:id/reason',employee,async (req,res) => {
  const data=H.read(req,z.object({category:z.enum(categories),explanation:H.required(1800),attachments:H.fileInput}));
  const record=H.must(await Attendance.findOne({_id:H.ref(req),employee:req.user._id}));
  if(record.punctuality!=='Late' && record.classification!=='Absent') H.fail(409,'A reason is available for late attendance or absence');
  await H.transaction(async () => {
    await Reason.findOneAndUpdate({attendance:record._id},{$set:{employee:record.employee,branch:record.branch,day:record.day,
      category:data.category,explanation:data.explanation,files:H.files(data.attachments),review:'Pending Approval',feedback:''}},{upsert:true,runValidators:true});
    await H.notifyManagers(record.branch,'Attendance reason submitted',record.day);
  });
  res.sendStatus(204);
});
attendance.patch('/:id/reason',manager,async (req,res) => {
  const data=H.read(req,z.object({review:z.enum(['Approved','Rejected']),feedback:H.optional(1200)}));
  if(data.review==='Rejected'&&!data.feedback) H.fail(400,'Rejection requires feedback');
  await H.transaction(async () => {
    const reason=H.must(await Reason.findOneAndUpdate({attendance:H.ref(req),...H.scope(req.user),review:'Pending Approval'},{$set:data}));
    await H.notify(reason.employee,'Attendance reason reviewed',reason.day);
  });
  res.sendStatus(204);
});
attendance.get('/:id/reason/:file',async (req,res) => {
  const reason=H.must(await Reason.findOne({attendance:H.ref(req),...H.scope(req.user)}));
  H.sendFile(res,reason.files.id(H.objectId.parse(req.params.file)));
});
attendance.patch('/:id/review',manager,async (req,res) => {
  const {review,feedback,punctuality}=H.read(req,z.object({review:z.enum(['Approved','Rejected']),feedback:H.optional(1200),
    punctuality:z.enum(['On Time','Late','']).default('')}));
  if(review==='Rejected'&&!feedback) H.fail(400,'Rejection requires feedback');
  await H.transaction(async () => {
    const row=H.must(await Attendance.findOne({_id:H.ref(req),...H.scope(req.user),review:'Pending Approval'}));
    if(punctuality&&!row.inAt) H.fail(400,'An arrival is required');
    row.set({review,feedback,confirmedPunctuality:punctuality,reviewer:req.user._id,reviewedAt:new Date()});
    await row.save();
    await H.notify(row.employee,`Attendance ${review.toLowerCase()}`,row.day);
    await H.audit(req,'Attendance reviewed',row._id,{review,punctuality});
  });
  res.sendStatus(204);
});
attendance.patch('/:id/correction',admin,async (req,res) => {
  const {inAt,outAt,reason,classification}=H.read(req,z.object({
    inAt:z.string().datetime({offset:true}).nullable(),outAt:z.string().datetime({offset:true}).nullable(),
    reason:H.required(1200),classification:z.enum(['On Leave']).optional()
  }));
  if ((outAt&&!inAt)||(outAt&&new Date(outAt)<new Date(inAt))||(classification&&inAt)) H.fail(400,'Invalid attendance timestamps');
  await H.transaction(async () => {
    const row=H.must(await Attendance.findById(H.ref(req))), branch=H.must(await Branch.findById(row.branch));
    if(inAt&&H.businessDay(new Date(inAt))!==row.day) H.fail(400,'Check-in must match the attendance date');
    const before={inAt:row.inAt,outAt:row.outAt,minutes:row.minutes,classification:row.classification};
    row.set({inAt,outAt,...calculate(branch,row.day,inAt&&new Date(inAt),outAt&&new Date(outAt)),
      ...(classification?{classification}:{}),review:'Pending Approval',feedback:'',reviewer:null,reviewedAt:null,confirmedPunctuality:''});
    await row.save();
    await H.audit(req,'Attendance corrected',row._id,{before,after:{inAt,outAt,minutes:row.minutes,classification:row.classification},reason});
    await startNotice(row);
  });
  res.sendStatus(204);
});
