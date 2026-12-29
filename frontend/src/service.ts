export type RecordData = {
  _id:string;
  // Individual screens use different MongoDB projections.
  [key:string]:any;
};
export type User = RecordData & {name:string; role:'employee'|'manager'|'admin'; language:'en'|'si'|'ta'; email:string};
export type Page = {items:RecordData[];total:number;page:number;size:number};
export type Directory = {branches:RecordData[];};
export const company='Infosys Systems Solutions Private Limited';
export const slogan='Total Life Time Solution';
export type Feedback={message:string;kind:'success'|'error';action?:string;detail?:string};
export function notifyFeedback(feedback:Feedback){window.dispatchEvent(new CustomEvent<Feedback>('workforce-feedback',{detail:feedback}));}
const mutationFeedback=(path:string,method:string,value:unknown):[string,string]=>{
  const data=(value||{}) as Record<string,unknown>, employee=data.role==='employee';
  if(path==='/account/register')return ['Register','Registration submitted successfully'];
  if(path==='/account/login')return ['Sign in','Signed in successfully'];
  if(path==='/account/logout')return ['Sign out','Signed out successfully'];
  if(path==='/account/forgot-password')return ['Send reset link','If the account is eligible, a reset link will be sent.'];
  if(path==='/account/reset-password')return ['Reset password','Password updated. Sign in to continue.'];
  if(path==='/account/me/password')return ['Change password','Password changed successfully'];
  if(path==='/account/me')return data.language?['Language','Language updated successfully']:['Profile','Profile updated successfully'];
  if(path==='/directory/users')return [employee?'Create employee':'Create account',employee?'Employee created successfully':'Account created successfully'];
  if(/^\/directory\/users\//.test(path))return [employee?'Edit employee':'Edit account',employee?'Employee updated successfully':'Account updated successfully'];
  if(path==='/directory/branches')return ['Add branch','Branch created successfully'];
  if(/^\/directory\/branches\//.test(path))return ['Edit branch','Branch updated successfully'];
  if(path==='/attendance/check-in')return ['Check In','Check-in successful'];
  if(path==='/attendance/check-out')return ['Check Out','Check-out successful'];
  if(path==='/attendance/absence')return ['Report absence','Absence reported successfully'];
  if(/^\/attendance\/[^/]+\/reason$/.test(path))return ['Reason',method==='PUT'?'Attendance reason submitted':'Attendance reason reviewed'];
  if(/^\/attendance\/[^/]+\/review$/.test(path))return ['Review','Attendance reviewed successfully'];
  if(/^\/attendance\/[^/]+\/correction$/.test(path))return ['Record correction','Attendance corrected successfully'];
  if(path==='/work/official')return ['Create official task','Official task created successfully'];
  if(path==='/work/personal')return ['Add personal task','Personal task created successfully'];
  if(/^\/work\/(official|personal)\/[^/]+\/progress$/.test(path))return data.state==='Pending'?['Hold / Return to Pending','Task returned to pending successfully']:data.state==='Ready to Submit'?['Mark ready','Task marked ready successfully']:['Start work','Task started successfully'];
  if(/^\/work\/(official|personal)\/[^/]+\/submit$/.test(path))return ['Submit completed work','Work submitted successfully'];
  if(/^\/work\/official\/[^/]+\/cancel$/.test(path))return ['Cancel task','Task cancelled successfully'];
  if(/^\/work\/(official|personal)\/[^/]+$/.test(path))return method==='DELETE'?['Delete','Task deleted successfully']:['Edit','Task updated successfully'];
  if(/^\/work\/submissions\/[^/]+\/review$/.test(path))return ['Review','Work reviewed successfully'];
  if(path==='/work/evaluations')return ['Performance evaluations','Evaluation saved successfully'];
  if(path==='/insights/complaints')return ['Complaints','Complaint submitted successfully'];
  if(/^\/insights\/complaints\//.test(path))return ['Complaints','Complaint updated successfully'];
  if(/^\/insights\/notifications\//.test(path))return ['Mark as read','Notification marked as read'];
  return ['Save','Saved'];
};
export async function api<T>(path:string, method='GET', value?:unknown):Promise<T>{
  const write=['POST','PUT','PATCH','DELETE'].includes(method.toUpperCase()), [action,success]=mutationFeedback(path,method,value);
  try{
    const response=await fetch('/api'+path,{
      credentials:'same-origin',method,headers:method==='GET'?{}:{'Content-Type':'application/json'},
      ...(method==='GET'||method==='DELETE'?{}:{body:JSON.stringify(value??{})})
    });
    if(!response.ok){
      const details=await response.json().catch(()=>({message:'The server could not complete the request'}));
      throw Object.assign(new Error(details.message),{status:response.status,issues:details.issues});
    }
    const result=response.status===204||response.status===202?undefined as T:await response.json();
    if(write)notifyFeedback({kind:'success',message:success});
    return result;
  }catch(problem){
    if(write){
      const error=problem instanceof Error?problem:new Error(String(problem));
      notifyFeedback({kind:'error',message:'Operation failed: {{action}}',action,detail:error.message});
      throw Object.assign(error,{feedbackNotified:true});
    }
    throw problem;
  }
}
export const query=(values:Record<string,string|number|undefined>)=>new URLSearchParams(
  Object.entries(values).filter(([,value])=>value!==''&&value!==undefined).map(([key,value])=>[key,String(value)])
).toString();
export const businessDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const dateTime=(value?:string,language='en')=>value?new Intl.DateTimeFormat(language+'-LK',{
  timeZone:'Asia/Colombo',dateStyle:'medium',timeStyle:'short'
}).format(new Date(value)):'—';
export const nameOf=(item?:RecordData)=>item?.name||'—';
export const hours=(value?:number)=>value===undefined?'—':`${Math.floor(value/60)}h ${value%60}m`;
export async function uploadFiles(input:FormDataEntryValue[]){
  const selected=input.filter((value):value is File=>value instanceof File&&value.size>0);
  if(selected.some(file=>file.size>2*1024*1024)||selected.length>2)throw new Error('Select up to two files of 2 MB each');
  return Promise.all(selected.map(file=>new Promise<{name:string;mime:string;base64:string}>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve({name:file.name,mime:file.type,base64:String(reader.result).split(',')[1]});
    reader.onerror=reject;
    reader.readAsDataURL(file);
  })));
}
