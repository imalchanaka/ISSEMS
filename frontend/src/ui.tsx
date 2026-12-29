import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import * as Dialog from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import {api,notifyFeedback,type Page,type RecordData,type Directory} from './service';
import {BaseButton} from './components/ui/button';

export const dateStatuses=['Present','Absent','Half Day','On Leave','Incomplete Attendance'];
export const approval=['Pending Approval','Approved','Rejected'];
export const taskStates=['Pending','In Progress','Pending Manager Review','Revision Required','Completed','Rejected','Cancelled'];
export type Choice=string | [string,string];
export type Field={name:string; label:string; type?:string; initial?:string|number|boolean; choices?:Choice[]; required?:boolean; wide?:boolean; multiple?:boolean};
export const choices=(items:RecordData[], label='name'):Choice[]=>items.map(item=>[item._id,String(item[label]??item._id)]);
export const field=(name:string,label:string,rest:Omit<Field,'name'|'label'>={}):Field=>({name,label,...rest});
export function accountFields(directory:Directory, defaults:RecordData={} as RecordData):Field[]{
  return [
    field('employeeCode','Employee ID',{initial:defaults.employeeCode}),field('name','Full name',{initial:defaults.name}),
    field('email','Email',{type:'email',initial:defaults.email}),field('contact','Contact number',{required:false,initial:defaults.contact}),
    field('branch','Branch',{choices:choices(directory.branches),initial:defaults.branch?._id||defaults.branch}),
    field('designation','Designation',{required:false,initial:defaults.designation}),
    field('role','Requested role',{choices:[['employee','Employee'],['manager','Manager']],initial:defaults.role})
  ];
}
export function Label({children}:{children:ReactNode}){
  const {t}=useTranslation();return <>{typeof children==='string'?t(children):children}</>;
}
export function Badge({status}:{status?:string}){
  if(!status)return <>—</>;
  const tone=['Approved','Completed','On Time','Present','active','Resolved'].includes(status)?'good'
    :['Rejected','Absent','Overdue','rejected','suspended','deleted'].includes(status)?'bad'
    :['Pending Manager Review','Revision Required'].includes(status)?'violet'
    :['Late','Pending Approval','Pending','pending','Incomplete Attendance'].includes(status)?'amber':'neutral';
  return <span className={'badge '+tone}><Label>{status}</Label></span>;
}
export function PriorityBadge({priority}:{priority?:string}){
  if(!priority)return null;
  return <span className={'badge priority priority-'+priority.toLowerCase()}><Label>{priority}</Label></span>;
}
export function LoadingState(){
  return <div className="skeleton loading-state" role="status"><span className="loader-orbit" aria-hidden="true"><span>⚡</span></span><span><Label>Loading</Label></span></div>;
}
export function Button({children,onClick,plain=false,disabled=false,submit=false}:{children:ReactNode;onClick?:()=>void;plain?:boolean;disabled?:boolean;submit?:boolean}){
  return <BaseButton type={submit?'submit':'button'} onClick={onClick} disabled={disabled} variant={plain?'secondary':'default'}><Label>{children}</Label></BaseButton>;
}
export function Form({fields,action,submit='Save'}:{fields:Field[];action:(values:FormData)=>Promise<void>;submit?:string}){
  const {t}=useTranslation();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError('');
    try{await action(new FormData(event.currentTarget));}
    catch(problem){
      const error=problem as Error & {issues?:{path:string[];message:string}[];feedbackNotified?:boolean};
      if(!error.feedbackNotified)notifyFeedback({kind:'error',message:'Operation failed: {{action}}',action:submit,detail:error.message});
      setError(error.issues?.length?error.issues.map(issue=>`${t(issue.path.join('.'))} · ${t(issue.message)}`).join(' / '):t(error.message));
    } finally {setBusy(false);}
  }
  return <form className="form-grid" onSubmit={send}>{fields.map(input=>{
    const opts={name:input.name,required:input.required??true};
    const value=String(input.initial??'');
    return <label className={input.wide?'wide':''} key={input.name}>{t(input.label)}
      {input.choices?<select {...opts} multiple={input.multiple} defaultValue={input.multiple?[]:value}>
        {!input.multiple&&<option value="">—</option>}
        {input.choices.map(item=>Array.isArray(item)?<option key={item[0]} value={item[0]}>{t(item[1])}</option>:<option key={item} value={item}>{t(item)}</option>)}
      </select>:input.type==='textarea'?<textarea {...opts} defaultValue={value} rows={3}/>
        :<input {...opts} type={input.type||'text'} defaultValue={input.type==='file'?undefined:value}
          multiple={input.multiple} accept={input.type==='file'?'image/png,image/jpeg,application/pdf':undefined}
          min={input.type==='number'?0:undefined} autoComplete={input.type==='password'?'current-password':undefined}/>}
    </label>;
  })}{error&&<p className="error wide" role="alert">{error}</p>}<div className="wide"><Button submit disabled={busy}>{busy?<span className="form-loading"><span className="mini-spinner" aria-hidden="true"/>{t('Loading')}</span>:submit}</Button></div></form>;
}
export const values=(form:FormData)=>Object.fromEntries([...form].filter(([_,value])=>typeof value==='string')) as Record<string,string>;
export function Modal({title,close,children,compact=false}:{compact?:boolean;title:string;close:()=>void;children:ReactNode}){
  return <Dialog.Root open onOpenChange={open=>{if(!open)close();}}><Dialog.Portal><Dialog.Overlay className="overlay"/>
    <Dialog.Content className={compact?'dialog dialog-compact':'dialog'}><Dialog.Title><Label>{title}</Label></Dialog.Title><Dialog.Description className="sr-only"><Label>{title}</Label></Dialog.Description>
      <Dialog.Close className="icon dialog-close" aria-label="Close"><X size={18}/></Dialog.Close>{children}
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
export function Panel({title,actions,children}:{title:string;actions?:ReactNode;children:ReactNode}){
  return <section className="panel"><header><h2><Label>{title}</Label></h2>{actions}</header>{children}</section>;
}
export function Table({head,rows}:{head:string[];rows:ReactNode[][]}){
  return <div className="table-scroll"><table><thead><tr>{head.map((name,i)=><th key={i}><Label>{name}</Label></th>)}</tr></thead>
    <tbody>{rows.length?rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}</tr>):
      <tr><td colSpan={head.length} className="empty"><Label>No records found</Label></td></tr>}</tbody></table></div>;
}
export function useRequest<T>(url:string, revision:number, accountId=''){
  const [state,setState]=useState({url,accountId,result:null as T|null,error:'',loading:true});
  useEffect(()=>{
    let current=true;
    setState(previous=>({
      url,accountId,error:'',loading:true,
      result:previous.url===url&&previous.accountId===accountId?previous.result:null
    }));
    api<T>(url).then(result=>{
      if(current)setState({url,accountId,result,error:'',loading:false});
    }).catch((problem:Error&{status?:number})=>{
      if(!current)return;
      const denied=problem.status===401||problem.status===403;
      setState(previous=>({...previous,loading:false,error:problem.message,result:denied?null:previous.result}));
    });
    return ()=>{current=false;};
  },[url,revision,accountId]);
  // Hide the previous query immediately, before the new effect runs.
  if(state.url!==url||state.accountId!==accountId)return {result:null,error:'',loading:true};
  return state;
}
export function Load({request,children}:{request:{result:unknown;error:string;loading:boolean};children:ReactNode}){
  if(request.result===null&&request.loading)return <LoadingState/>;
  return <>
    {request.result!==null&&children}
    {request.error&&<p className="error" role="alert"><Label>{request.error}</Label></p>}
  </>;
}
export function Pager({data,page,setPage}:{data:Page|null;page:number;setPage:(page:number)=>void}){
  if(!data||data.total<=data.size)return null;
  const max=Math.ceil(data.total/data.size);
  return <div className="pager"><Button plain disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</Button>
    <span>{page} / {max}</span><Button plain disabled={page>=max} onClick={()=>setPage(page+1)}>Next</Button></div>;
}
export const linkFile=(url:string,file:RecordData)=><a key={file._id} href={'/api'+url+'/'+file._id}>{file.name}</a>;
