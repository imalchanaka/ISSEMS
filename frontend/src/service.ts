export type RecordData = {
  _id:string;
  // Individual screens use different MongoDB projections.
  [key:string]:any;
};
export type User = RecordData & {name:string; role:'employee'|'manager'|'admin'; language:'en'|'si'; email:string};
export type Page = {items:RecordData[];total:number;page:number;size:number};
export type Directory = {branches:RecordData[]; departments:RecordData[]};
export const company='Infosys Systems Solutions Private Limited';
export const slogan='Total Life Time Solution';
export async function api<T>(path:string, method='GET', value?:unknown):Promise<T>{
  const response=await fetch('/api'+path,{
    credentials:'same-origin',method,headers:method==='GET'?{}:{'Content-Type':'application/json'},
    ...(method==='GET'||method==='DELETE'?{}:{body:JSON.stringify(value??{})})
  });
  if(!response.ok){
    const details=await response.json().catch(()=>({message:'The server could not complete the request'}));
    throw Object.assign(new Error(details.message),{status:response.status,issues:details.issues});
  }
  return response.status===204||response.status===202?undefined as T:response.json();
}
export const query=(values:Record<string,string|number|undefined>)=>new URLSearchParams(
  Object.entries(values).filter(([,value])=>value!==''&&value!==undefined).map(([key,value])=>[key,String(value)])
).toString();
export const businessDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const dateTime=(value?:string,language='en')=>value?new Intl.DateTimeFormat(language==='si'?'si-LK':'en-LK',{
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
