import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import {createApp} from '../src/index.js';
import {Assignment,Attendance,Branch,Personal,Rating,User,connect} from '../src/models.js';
import {businessDay,hashPassword} from '../src/http.js';
import {calculate} from '../src/attendance.js';
import {requireTaskCheckIn,work} from '../src/work.js';

test('attendance calculation keeps working minutes and punctuality separate',()=>{
  const schedule={opening:'08:30',closing:'17:00',grace:10};
  assert.deepEqual(calculate(schedule,'2026-12-21',new Date('2026-12-21T08:40:30+05:30'),new Date('2026-12-21T17:00:00+05:30')),
    {minutes:499,punctuality:'Late',classification:'Present'});
  assert.equal(calculate(schedule,'2026-12-21',new Date('2026-12-21T08:35:00+05:30')).classification,'Incomplete Attendance');
});

test('task progress and submission require the employee check-in on the Colombo business day',async t=>{
  const employee='507f1f77bcf86cd799439011', id='507f1f77bcf86cd799439012';
  const now=new Date('2026-12-29T19:00:00Z');
  let checkedIn=false;
  const lookup=t.mock.method(Attendance,'exists',async filter=>{
    assert.equal(filter.employee,employee);
    assert.equal(filter.day,businessDay(filter.inAt.$lte));
    assert.equal(filter.inAt.$ne,null);
    return checkedIn?{_id:id}:null;
  });
  await assert.rejects(requireTaskCheckIn(employee,now),{status:409});
  assert.equal(lookup.mock.calls[0].arguments[0].day,'2026-12-30');
  const handler=path=>work.stack.find(layer=>layer.route?.path===path).route.stack.at(-1).handle;
  let changes=0;
  for(const model of [Assignment,Personal])t.mock.method(model,'findOneAndUpdate',async()=>{changes++;return {_id:id};});
  const req=(type,state)=>({user:{_id:employee,role:'employee'},params:{type,id},body:{state}});
  const res={sendStatus:status=>assert.equal(status,204)};
  await assert.rejects(handler('/:type/:id/progress')(req('official','In Progress'),res),{status:409});
  await assert.rejects(handler('/:type/:id/progress')(req('personal','Ready to Submit'),res),{status:409});
  await assert.rejects(handler('/:type/:id/submit')({...req('official'),body:{notes:'Done'}},res),{status:409});
  assert.equal(changes,0);
  checkedIn=true;
  await handler('/:type/:id/progress')(req('official','In Progress'),res);
  await handler('/:type/:id/progress')(req('personal','Ready to Submit'),res);
  assert.equal(changes,2);
  checkedIn=false;
  await assert.rejects(handler('/:type/:id/progress')(req('official','Pending'),res),{status:400});
  const holdReq={...req('official','Pending'),body:{state:'Pending',reason:'Started by mistake'}};
  await handler('/:type/:id/progress')(holdReq,res);
  const [filter,update]=Assignment.findOneAndUpdate.mock.calls.at(-1).arguments;
  assert.equal(filter.employee,employee);
  assert.equal(filter.state,'In Progress');
  assert.equal(update.$set.state,'Pending');
  assert.equal(update.$push.holdHistory.reason,'Started by mistake');
  assert.equal(changes,3);
  await assert.rejects(handler('/:type/:id/progress')(req('official','In Progress'),res),{status:409});
});

test('MongoDB role boundaries and attendance, work, evaluation and report workflows',{skip:!process.env.TEST_MONGODB_URI,timeout:90000},async()=>{
  process.env.JWT_SECRET='integration-test-secret-only-'+randomUUID();
  const base=new URL(process.env.TEST_MONGODB_URI);
  base.pathname='/workforce360_test_'+randomUUID().replaceAll('-','');
  await connect(base.toString());
  const server=createApp().listen(0,'127.0.0.1');
  await once(server,'listening');
  const url=`http://127.0.0.1:${server.address().port}/api`;
  const password='LocalTestOnly-1234';
  const request=async (path,method='GET',body,cookie='')=>{
    const response=await fetch(url+path,{method,headers:{
      ...(cookie?{cookie}:{}),...(method==='GET'||method==='DELETE'?{}:{'Content-Type':'application/json'})
    },...(method==='GET'||method==='DELETE'?{}:{body:JSON.stringify(body??{})})});
    return {status:response.status,data:response.headers.get('content-type')?.includes('application/json')?await response.json():null,
      cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const login=(email)=>request('/account/login','POST',{email,password});
  const expect=async (response,status)=>{
    const result=await response;
    assert.equal(result.status,status,JSON.stringify(result.data));
    return result;
  };
  try{
    const passwordHash=await hashPassword(password);
    const admin=await User.create({name:'Admin',employeeCode:'A1',email:'admin@example.test',passwordHash,role:'admin',status:'active'});
    const [a,b]=await Branch.create([
      {name:'Colombo',code:'CMB',opening:'08:30',closing:'17:00',grace:10,days:[1,2,3,4,5]},
      {name:'Kandy',code:'KDY',opening:'08:30',closing:'17:00',grace:10,days:[1,2,3,4,5]}
    ]);
    const outside=await User.create({name:'Other Manager',email:'other@example.test',employeeCode:'M2',role:'manager',
      status:'active',branch:b._id,passwordHash});
    const register=async(role,email,employeeCode,designation)=>expect(request('/account/register','POST',{
      name:employeeCode,employeeCode,email,contact:'',branch:a._id,designation,role,password,confirm:password
    }),201);
    const directory=(await expect(request('/account/directory','GET'),200)).data;
    assert.deepEqual(Object.keys(directory),['branches']);
    assert.equal(directory.branches.length,2);
    const emp=(await register('employee','employee@example.test','E1')).data;
    const mgr=(await register('manager','manager@example.test','M1','Manager')).data;
    await expect(login(emp.email),403);
    const adminCookie=(await expect(login(admin.email),200)).cookie;
    for(const person of [emp,mgr])await expect(request(`/directory/users/${person._id}`,'PATCH',{status:'active'},adminCookie),200);
    const employeeCookie=(await expect(login(emp.email),200)).cookie;
    const managerCookie=(await expect(login(mgr.email),200)).cookie;
    const outsideCookie=(await expect(login(outside.email),200)).cookie;
    const taskDay=businessDay();
    await expect(request('/work/official','POST',{title:'Prepare report',description:'Attendance summary',priority:'High',
      start:taskDay,due:taskDay,branch:a._id,employees:[emp._id]},adminCookie),201);
    const earlyAssignment=(await expect(request('/work/assignments','GET',undefined,employeeCookie),200)).data.items[0];
    const earlyPersonal=(await expect(request('/work/personal','POST',{title:'Plan work',description:'Daily plan',day:taskDay,priority:'Low'},employeeCookie),201)).data;
    await expect(request(`/work/official/${earlyAssignment._id}/progress`,'PATCH',{state:'In Progress'},employeeCookie),409);
    await expect(request(`/work/official/${earlyAssignment._id}/submit`,'POST',{notes:'Premature'},employeeCookie),409);
    await expect(request(`/work/personal/${earlyPersonal._id}/progress`,'PATCH',{state:'Ready to Submit'},employeeCookie),409);
    await expect(request('/attendance/check-out','POST',{},employeeCookie),404);
    await expect(request('/attendance/check-in','POST',{inAt:'01:00'},employeeCookie),400);
    const {data:attendance}=await expect(request('/attendance/check-in','POST',{},employeeCookie),201);
    await expect(request(`/work/official/${earlyAssignment._id}/progress`,'PATCH',{state:'In Progress'},employeeCookie),204);
    await expect(request(`/work/personal/${earlyPersonal._id}/progress`,'PATCH',{state:'Ready to Submit'},employeeCookie),204);
    await expect(request(`/work/official/${earlyAssignment._id}/progress`,'PATCH',{state:'Pending'},employeeCookie),400);
    await expect(request(`/work/official/${earlyAssignment._id}/progress`,'PATCH',{state:'Pending',reason:'Started by mistake'},employeeCookie),204);
    let held=await Assignment.findById(earlyAssignment._id);
    assert.equal(held.state,'Pending');
    assert.equal(held.holdHistory[0].reason,'Started by mistake');
    await expect(request(`/work/official/${earlyAssignment._id}/progress`,'PATCH',{state:'Pending',reason:'Duplicate hold'},employeeCookie),404);
    await expect(request(`/work/official/${earlyAssignment._id}/progress`,'PATCH',{state:'In Progress'},employeeCookie),204);
    const central=await expect(request('/attendance','GET',undefined,adminCookie),200);
    assert.equal(central.data.items[0].review,'Pending Approval');
    assert.equal((await expect(request('/attendance','GET',undefined,outsideCookie),200)).data.total,0);
    await expect(request('/attendance/check-in','POST',{},employeeCookie),409);
    await expect(request('/attendance/check-in','POST',{},managerCookie),403);
    await expect(request(`/attendance/${attendance._id}/review`,'PATCH',{review:'Approved',inAt:'01:00'},managerCookie),400);
    await expect(request(`/attendance/${attendance._id}/review`,'PATCH',{review:'Approved'},outsideCookie),404);
    await expect(request('/attendance/check-out','POST',{},employeeCookie),200);
    await expect(request(`/attendance/${attendance._id}/review`,'PATCH',{review:'Rejected'},managerCookie),400);
    await expect(request(`/attendance/${attendance._id}/review`,'PATCH',{review:'Approved',punctuality:'On Time'},managerCookie),204);
    const yesterday=businessDay(new Date(Date.now()-86400000));
    const {data:absence}=await expect(request('/attendance/absence','POST',{day:yesterday},employeeCookie),201);
    await expect(request(`/attendance/${absence._id}/reason`,'PUT',{category:'Other',explanation:'Optional note'},employeeCookie),204);
    assert.equal(await Attendance.countDocuments(),2);
    const today=businessDay();
    const task=earlyAssignment.task;
    await expect(request(`/work/official/${task._id}`,'PATCH',{title:'Unauthorized edit'},employeeCookie),403);
    const assignment=(await expect(request('/work/assignments','GET',undefined,employeeCookie),200)).data.items[0];
    let submission=(await expect(request(`/work/official/${assignment._id}/submit`,'POST',{notes:'First draft'},employeeCookie),201)).data;
    await expect(request(`/work/submissions/${submission._id}/review`,'PATCH',{decision:'Revision Required',feedback:'Clarify totals'},managerCookie),204);
    submission=(await expect(request(`/work/official/${assignment._id}/submit`,'POST',{notes:'Second draft'},employeeCookie),201)).data;
    assert.equal(submission.version,2);
    const review={decision:'Completed',rating:{overall:4,quality:4,completion:5,time:4,accuracy:4,productivity:4}};
    await expect(request(`/work/submissions/${submission._id}/review`,'PATCH',review,outsideCookie),404);
    await expect(request(`/work/submissions/${submission._id}/review`,'PATCH',review,employeeCookie),403);
    await expect(request(`/work/submissions/${submission._id}/review`,'PATCH',review,managerCookie),204);
    await expect(request(`/work/submissions/${submission._id}/review`,'PATCH',review,managerCookie),404);
    assert.equal(await Rating.countDocuments({submission:submission._id}),1);
    const {data:personal}=await expect(request('/work/personal','POST',{title:'Daily log',description:'Documented work',day:today,priority:'Low'},employeeCookie),201);
    await expect(request(`/work/personal/${personal._id}/submit`,'POST',{notes:'Finished'},employeeCookie),201);
    await expect(request(`/work/personal/${personal._id}`,'DELETE',undefined,employeeCookie),404);
    await expect(request('/work/evaluations','POST',{employee:emp._id,from:yesterday,through:today,punctuality:4,
      attendance:4,productivity:4,quality:4,completion:4,behavior:4},managerCookie),201);
    assert.equal((await expect(request(`/insights/reports?kind=attendance&from=${yesterday}&through=${today}`,'GET',undefined,adminCookie),200)).data.total,2);
    assert.equal((await expect(request('/insights/reports?kind=performance','GET',undefined,adminCookie),200)).data.total,1);
    await expect(request('/account/me','PATCH',{language:'si'},employeeCookie),200);
    assert.equal((await expect(request('/account/me','GET',undefined,employeeCookie),200)).data.language,'si');
    await expect(request('/account/logout','POST',{},employeeCookie),204);
    await expect(request('/account/me','GET',undefined,employeeCookie),401);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    await mongoose.disconnect();
  }
});
