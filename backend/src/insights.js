import {Router} from 'express';
import {z} from 'zod';
import {Assignment, Attendance, Audit, Branch, Complaint, Evaluation, Notice, Official, Personal, Rating, User} from './models.js';
import {attendanceFilter} from './attendance.js';
import * as H from './http.js';

export const insights=Router();
insights.use(H.auth);
const mean=(values)=>values.length?Math.round(100*values.reduce((sum,value)=>sum+value,0)/values.length)/100:null;
insights.get('/overview',async (req,res)=>{
  const scope=H.scope(req.user), day=H.businessDay(), month=day.slice(0,7), role=req.user.role;
  const userScope=role==='manager'?{branch:req.user.branch}:{};
  const [current,monthRecords,pending,assignments,personal,ratings,evaluations,people,branches,registrations]=await Promise.all([
    Attendance.find({...scope,day}).select('-feedback').populate('branch','name').lean(),
    Attendance.find({...scope,day:{$gte:month+'-01',$lte:month+'-31'}}).select('day inAt classification branch punctuality').populate('branch','name').lean(),
    Attendance.countDocuments({...scope,review:'Pending Approval'}),
    Assignment.find(scope).populate('task','title due start cancelled').select('state employee task updatedAt').lean(),
    Personal.find({...scope,day}).select('title state day').lean(),
    Rating.find(scope).sort({ratedAt:-1}).select('overall employee feedback ratedAt').populate('employee','name').lean(),
    Evaluation.find(scope).select('punctuality attendance productivity quality completion behavior').lean(),
    role==='employee'?[]:User.aggregate([{$match:{...userScope,status:'active'}},{$group:{_id:'$role',total:{$sum:1}}}]),
    Branch.countDocuments(role==='admin'?{active:true}:{_id:req.user.branch,active:true}),
    role==='admin'?User.countDocuments({status:'pending'}):0
  ]);
  const countPeople=role=>people.find(item=>item._id===role)?.total||0;
  const present=current.filter(row=>row.inAt).length;
  const late=current.filter(row=>row.punctuality==='Late').length;
  const explicitAbsent=current.filter(row=>row.classification==='Absent').length;
  const grouping={};
  const monthlyTrend={};
  for(const item of monthRecords){
    const label=role==='admin'?(item.branch?.name||'Unknown branch'):item.day.slice(8);
    const bucket=grouping[label] ||= {name:label,Present:0,Absent:0,Late:0};
    if(item.inAt) bucket.Present++;
    if(item.classification==='Absent') bucket.Absent++;
    if(item.punctuality==='Late') bucket.Late++;
    const trend=monthlyTrend[item.day] ||= {name:item.day.slice(8),Present:0,Absent:0,Late:0};
    if(item.inAt)trend.Present++;
    if(item.classification==='Absent')trend.Absent++;
    if(item.punctuality==='Late')trend.Late++;
  }
  const states=[...assignments,...personal];
  const soon=assignments.filter(row=>row.task&&!row.task.cancelled&&!['Completed','Cancelled','Rejected'].includes(row.state));
  const taskTrend={};
  for(const row of assignments.filter(row=>row.state==='Completed')){
    const date=H.businessDay(row.updatedAt);
    if(!date.startsWith(month))continue;
    const bucket=taskTrend[date] ||= {name:date.slice(8),Completed:0};
    bucket.Completed++;
  }
  const ratingGroups=new Map();
  for(const row of ratings){
    if(!row.employee)continue;
    const key=String(row.employee._id);
    const bucket=ratingGroups.get(key)||{name:row.employee.name,values:[]};
    bucket.values.push(row.overall);
    ratingGroups.set(key,bucket);
  }
  res.json({
    day, attendance:role==='employee'?current[0]||null:null, tasks:assignments.filter(row=>row.task?.start<=day&&row.task?.due>=day).slice(0,10),
    upcoming:soon.filter(row=>row.task.due>=day).sort((a,b)=>a.task.due.localeCompare(b.task.due)).slice(0,5),
    personal, recentRatings:ratings.slice(0,5), chart:Object.values(grouping).sort((a,b)=>a.name.localeCompare(b.name)),
    monthlyTrend:Object.values(monthlyTrend).sort((a,b)=>a.name.localeCompare(b.name)),
    taskTrend:Object.values(taskTrend).sort((a,b)=>a.name.localeCompare(b.name)),
    ratingTrend:[...ratingGroups.values()].map(row=>({name:row.name,Rating:mean(row.values)})).sort((a,b)=>a.name.localeCompare(b.name)),
    metrics:{Present:present,Absent:explicitAbsent,Late:late,'Pending attendance':pending,
      'Approved attendance':current.filter(row=>row.review==='Approved').length,'Rejected attendance':current.filter(row=>row.review==='Rejected').length,
      'Assigned tasks':assignments.length,'Completed tasks':states.filter(row=>row.state==='Completed').length,
      'Tasks awaiting review':states.filter(row=>row.state==='Pending Manager Review').length,
      'Revision Required':states.filter(row=>row.state==='Revision Required').length,
      'Overdue tasks':soon.filter(row=>row.task.due<day).length,'Average task rating':mean(ratings.map(row=>row.overall)),
      'Average performance rating':mean(evaluations.map(row=>mean([row.punctuality,row.attendance,row.productivity,row.quality,row.completion,row.behavior]))),
      ...(role==='employee'?{}:{Employees:countPeople('employee'),'Attendance percentage':countPeople('employee')?Math.round(100*present/countPeople('employee')):null}),
      ...(role==='admin'?{Managers:countPeople('manager'),Branches:branches,'Pending registrations':registrations}:{})}
  });
});
insights.get('/notifications',async (req,res)=>{
  const filter={user:req.user._id};
  const result=await H.list(req,Notice,filter);
  const today=H.businessDay(), soon=H.businessDay(new Date(Date.now()+48*3600000));
  const due=await Official.find({due:{$gte:today,$lte:soon},cancelled:false}).select('_id title due').lean();
  const deadlines=req.user.role==='employee'?await Assignment.find({
    employee:req.user._id,task:{$in:due.map(task=>task._id)},state:{$nin:['Completed','Cancelled','Rejected']}
  }).populate('task','title due').lean():[];
  res.json({...result,unread:await Notice.countDocuments({...filter,read:false}),deadlines});
});
insights.get('/complaints',H.roles('manager','admin'),async (req,res)=>{
  const filter=req.user.role==='manager'?{branch:req.user.branch,author:req.user._id}:{};
  res.json(await H.list(req,Complaint,filter,q=>q.populate('branch','name').populate('author','name').populate('employee','name employeeCode')));
});
insights.post('/complaints',H.roles('manager'),async(req,res)=>{
  const data=H.read(req,z.object({title:H.required(180),description:H.required(2400),employee:H.objectId.optional()}));
  if(data.employee)H.must(await User.exists({_id:data.employee,branch:req.user.branch,role:'employee'}));
  const result=await H.transaction(async()=>{
    const row=await Complaint.create({...data,branch:req.user.branch,author:req.user._id});
    const admins=await User.find({role:'admin',status:'active'}).select('_id');
    for(const admin of admins)await H.notify(admin._id,'Branch complaint submitted',row.title);
    return row;
  });
  res.status(201).json(result);
});
insights.patch('/complaints/:id',H.roles('admin'),async(req,res)=>{
  const data=H.read(req,z.object({status:z.enum(['New','Under Review','Resolved']),response:H.optional(2400)}));
  await H.transaction(async()=>{
    const row=H.must(await Complaint.findByIdAndUpdate(H.ref(req),{$set:data}));
    await H.notify(row.author,'Branch complaint updated',row.title);
    await H.audit(req,'Branch complaint updated',row._id,{status:data.status});
  });
  res.sendStatus(204);
});
insights.patch('/notifications/:id',async (req,res)=>{
  H.must(await Notice.findOneAndUpdate({_id:H.ref(req),user:req.user._id},{$set:{read:true}}));
  res.sendStatus(204);
});
insights.get('/audit',H.roles('admin'),async (req,res)=>{
  const filter=req.query.target?{target:H.objectId.parse(req.query.target)}:{};
  res.json(await H.list(req,Audit,filter,q=>q.populate('actor','name')));
});
insights.get('/reports',H.roles('admin'),async (req,res)=>{
  const kind=z.enum(['attendance','activity','assigned','completed','overdue','ratings','performance']).default('attendance').parse(req.query.kind);
  const from=H.day.optional().parse(req.query.from), through=H.day.optional().parse(req.query.through);
  if(from&&through&&from>through) H.fail(400,'Invalid report period');
  const employee=H.objectId.optional().parse(req.query.employee), branch=H.objectId.optional().parse(req.query.branch);
  const filter={...(employee?{employee}:{}),...(branch?{branch}:{})};
  const span={...(from?{$gte:from}:{}),...(through?{$lte:through}:{})};
  const created={...(from?{$gte:H.atBranch(from,'00:00')}:{}),...(through?{$lt:new Date(+H.atBranch(through,'00:00')+86400000)}:{})};
  const present=q=>q.populate('employee','name employeeCode').populate('branch','name code');
  if(kind==='attendance') {
    const match=await attendanceFilter(req);
    return res.json(await H.list(req,Attendance,match,present));
  }
  if(kind==='activity') return res.json(await H.list(req,Personal,{...filter,...(from||through?{day:span}:{})},present));
  if(kind==='ratings') return res.json(await H.list(req,Rating,{...filter,...(from||through?{ratedAt:created}:{})},present));
  if(kind==='performance') return res.json(await H.list(req,Evaluation,{...filter,...(from?{through:{$gte:from}}:{}),...(through?{from:{$lte:through}}:{})},present));
  const taskConstraints={...(kind==='overdue'?{due:{$lt:H.businessDay()},cancelled:false}:{}),...(from||through?{createdAt:created}:{})};
  const taskIds=await Official.find(taskConstraints).distinct('_id');
  const state=kind==='completed'?'Completed':kind==='overdue'?{$nin:['Completed','Cancelled','Rejected']}:null;
  res.json(await H.list(req,Assignment,{...filter,task:{$in:taskIds},...(state?{state}:{})},q=>present(q).populate('task','title due start priority')));
});
