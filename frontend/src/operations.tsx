import {useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {api,businessDay,dateTime,hours,nameOf,query,uploadFiles,type Directory,type Page,type RecordData,type User} from './service';
import {Badge,Button,Form,Label,Load,Modal,Pager,Panel,PriorityBadge,Table,approval,choices,dateStatuses,field,linkFile,taskStates,useRequest,values,type Field} from './ui';

export type ScreenProps={user:User;directory:Directory;revision:number;saved:()=>void;error:(message:string)=>void};
type Editor={title:string;fields:Field[];run:(form:FormData)=>Promise<unknown>;label?:string};
export function Editing({editor,close,saved}:{editor:Editor|null;close:()=>void;saved:()=>void}){
  if(!editor)return null;
  return <Modal title={editor.title} close={close} compact={editor.fields.length===0}><Form fields={editor.fields} submit={editor.label} action={async form=>{
    await editor.run(form);close();saved();
  }}/></Modal>;
}
const dataField=(name:string,label:string,initial?:string)=>field(name,label,{type:'date',initial});
const feedback=field('feedback','Feedback',{type:'textarea',wide:true,required:false});
const attachments=field('attachments','Attachments',{type:'file',multiple:true,required:false,wide:true});
const categories=['Transportation issue','Personal emergency','Medical reason','Family emergency','Weather conditions','Other'];
const roleAction=(saved:()=>void,error:(message:string)=>void,run:()=>Promise<unknown>)=>void run().then(saved).catch((problem:Error&{feedbackNotified?:boolean})=>{if(!problem.feedbackNotified)error(problem.message);});
export function AttendanceScreen({user,directory,revision,saved,error}:ScreenProps){
  const {t,i18n}=useTranslation();
  const [filters,setFilters]=useState<Record<string,string>>({}),[page,setPage]=useState(1),[editor,setEditor]=useState<Editor|null>(null);
  const [detail,setDetail]=useState<RecordData|null>(null);
  const mine=user.role==='employee',admin=user.role==='admin',manager=user.role==='manager';
  const results=useRequest<Page>('/attendance?'+query({...filters,page}),revision);
  const today=useRequest<Page>('/attendance?'+query({date:businessDay()}),revision);
  const people=useRequest<Page>(manager?'/directory/users?status=active&size=200':admin?'/directory/users?size=200':'/attendance?size=1',revision);
  const myRecord=today.result?.items[0];
  const moment=(value:string)=>dateTime(value,i18n.language);
  function openAbsence(){
    setEditor({title:'Report absence',fields:[dataField('day','Date',businessDay()),...(manager?[field('employee','Employee',{choices:choices(people.result?.items||[])})]:[])],
      run:form=>api('/attendance/absence','POST',values(form))});
  }
  function openReview(row:RecordData){
    setEditor({title:'Review',fields:[field('review','Decision',{choices:approval.slice(1)}),
      ...(row.inAt?[field('punctuality','Punctuality',{choices:['On Time','Late'],initial:row.punctuality,required:false})]:[]),feedback],
      run:form=>api(`/attendance/${row._id}/review`,'PATCH',values(form))});
  }
  function openReason(row:RecordData){
    setEditor({title:'Reason',fields:[field('category','Category',{choices:categories,initial:row.reason?.category}),
      field('explanation','Explanation',{type:'textarea',wide:true,initial:row.reason?.explanation}),attachments],
      run:async form=>api(`/attendance/${row._id}/reason`,'PUT',{...values(form),attachments:await uploadFiles(form.getAll('attachments'))})});
  }
  function correction(row:RecordData){
    const local=(timestamp?:string)=>timestamp?new Date(+new Date(timestamp)+330*60000).toISOString().slice(0,16):'';
    const time= (input:string)=>input?input+':00+05:30':null;
    setEditor({title:'Record correction',fields:[field('inAt','Check-in',{type:'datetime-local',required:false,initial:local(row.inAt)}),
      field('outAt','Check-out',{type:'datetime-local',required:false,initial:local(row.outAt)}),
      field('classification','Classification',{choices:['On Leave'],required:false}),field('reason','Correction reason',{type:'textarea',wide:true})],
      run:form=>{const data=values(form);return api(`/attendance/${row._id}/correction`,'PATCH',{inAt:time(data.inAt),outAt:time(data.outAt),
        reason:data.reason,...(data.classification?{classification:data.classification}:{})});}});
  }
  const filterFields=[field('date','Date',{type:'date',required:false}),field('from','From',{type:'date',required:false}),
    field('through','Through',{type:'date',required:false}),field('month','Month',{type:'month',required:false}),
    field('review','Status',{choices:approval,required:false}),field('classification','Classification',{choices:dateStatuses,required:false}),
    field('punctuality','Punctuality',{choices:['On Time','Late'],required:false}),
    ...(!mine?[field('employee','Employee',{choices:choices((people.result?.items||[]).filter(x=>x.role==='employee')),required:false})]:[]),
    ...(admin?[field('branch','Branch',{choices:choices(directory.branches),required:false}),
      field('manager','Manager',{choices:choices((people.result?.items||[]).filter(x=>x.role==='manager')),required:false})]:[])].map(input=>({...input,initial:filters[input.name]}));
  return <>
    {mine&&<section className="attendance-hero"><div><h2>{t('Attendance')}</h2><p>{t('Time is recorded by the system.')}</p></div>
      <div className="row"><Button disabled={today.loading||!!myRecord} onClick={()=>roleAction(saved,error,()=>api('/attendance/check-in','POST'))}>Check In</Button>
        <Button plain onClick={()=>roleAction(saved,error,()=>api('/attendance/check-out','POST'))}>Check Out</Button><Button plain onClick={openAbsence}>Report absence</Button></div>
      <dl><div><dt>{t('Check-in')}</dt><dd>{moment(myRecord?.inAt)}</dd></div><div><dt>{t('Check-out')}</dt><dd>{moment(myRecord?.outAt)}</dd></div>
        <div><dt>{t('Working hours')}</dt><dd>{hours(myRecord?.minutes)}</dd></div></dl></section>}
    <Panel title="Attendance" actions={manager?<Button plain onClick={openAbsence}>Report absence</Button>:null}>
      <details className="filters"><summary>{t('Apply filters')}</summary><Form key={Object.keys(filters).length===0?'clear':'filled'}
        fields={filterFields} submit="Apply filters" action={async form=>{setFilters(values(form));setPage(1);}}/>
        <Button plain onClick={()=>{setFilters({});setPage(1);}}>Clear</Button></details>
      <Load request={results}><Table head={['Employee','Branch','Date','Check-in','Check-out','Working hours','Classification','Punctuality','Status','Action']}
        rows={(results.result?.items||[]).map(row=>[<>{nameOf(row.employee)}<small>{row.employee?.employeeCode}</small></>,nameOf(row.branch),row.day,
          moment(row.inAt),moment(row.outAt),hours(row.minutes),<Badge status={row.classification}/>,<Badge status={row.confirmedPunctuality||row.punctuality}/>,
          <Badge status={row.review}/>,<div className="row"><Button plain onClick={()=>setDetail(row)}>Review details</Button>
            {manager&&row.review==='Pending Approval'&&<Button onClick={()=>openReview(row)}>Review</Button>}
            {admin&&<Button plain onClick={()=>correction(row)}>Record correction</Button>}
            {mine&&(row.punctuality==='Late'||row.classification==='Absent')&&<Button plain onClick={()=>openReason(row)}>Reason</Button>}</div>])}/>
      <Pager data={results.result} page={page} setPage={setPage}/></Load></Panel>
    <Editing editor={editor} close={()=>setEditor(null)} saved={saved}/>
    {detail&&<Modal title="Attendance" close={()=>setDetail(null)}><div className="stack">
      <strong>{nameOf(detail.employee)} · {detail.day}</strong><Badge status={detail.review}/><p>{t('Check-in')} · {moment(detail.inAt)}</p>
      <p>{t('Check-out')} · {moment(detail.outAt)}</p><p>{t('Feedback')} · {detail.feedback||'—'}</p>
      {(detail.punctuality==='Late'||detail.classification==='Absent')&&<p><strong>{t('Reason')}</strong> · {detail.reason?.explanation||t('No Reason Provided')}</p>}
      {detail.reason&&<><Badge status={detail.reason.review}/><p>{detail.reason.feedback}</p>
        {detail.reason.files?.map((file:RecordData)=>linkFile(`/attendance/${detail._id}/reason`,file))}
        {manager&&detail.reason.review==='Pending Approval'&&<Button onClick={()=>{
          const id=detail._id;setDetail(null);setEditor({title:'Reason',fields:[field('review','Decision',{choices:approval.slice(1)}),feedback],
            run:form=>api(`/attendance/${id}/reason`,'PATCH',values(form))});
        }}>Review</Button>}</>}
    </div></Modal>}
  </>;
}

const priorities=['Low','Medium','High','Urgent'];
const coreTask=(row?:RecordData)=>[field('title','Title',{initial:row?.title,wide:true}),field('description','Description',{type:'textarea',wide:true,initial:row?.description}),
  field('priority','Priority',{choices:priorities,initial:row?.priority||'Medium'})];
export function TasksScreen({user,directory,revision,saved,error}:ScreenProps){
  const {t}=useTranslation();
  const admin=user.role==='admin',mine=user.role==='employee';
  const [tab,setTab]=useState<'official'|'personal'>('official'),[view,setView]=useState('List'),[page,setPage]=useState(1);
  const [editor,setEditor]=useState<Editor|null>(null),[detail,setDetail]=useState<RecordData|null>(null);
  const lists=useRequest<Page>(`/work/${tab==='personal'?'personal':'assignments'}?page=${page}`,revision);
  const users=useRequest<Page>(admin?'/directory/users?role=employee&status=active&size=200':mine?'/attendance?'+query({date:businessDay()}):'/work/personal?size=1',revision,user._id);
  const canWork=mine&&!users.error&&!!users.result?.items.some(row=>row.day===businessDay()&&row.inAt);
  const checkInMessage='Check in at Attendance before working on tasks';
  const withCheckIn=(run:()=>void)=>{
    if(!users.loading&&!users.error&&!canWork){error(checkInMessage);return;}
    run();
  };
  const rows=lists.result?.items||[];
  const linked=tab==='official';
  const definition=(row:RecordData)=>linked?row.task||{}:row;
  const overdue=(row:RecordData)=>linked&&definition(row).due<businessDay()&&!['Completed','Cancelled','Rejected'].includes(row.state);
  function editOfficial(row?:RecordData){
    const task=row?definition(row):undefined;
    setDetail(null);
    setEditor({title:row?'Edit':'Create official task',fields:[...coreTask(task),dataField('start','Start date',task?.start||businessDay()),
      dataField('due','Due date',task?.due),field('instructions','Instructions',{type:'textarea',wide:true,required:false,initial:task?.instructions}),
      ...(!row?[field('branch','Branch',{choices:choices(directory.branches)}),field('employees','Employees',{choices:(users.result?.items||[]).map(person=>[person._id,`${person.name} · ${nameOf(person.branch)}`]),
        multiple:true,wide:true})]:[])],
      run:form=>api(row?`/work/official/${task._id}`:'/work/official',row?'PATCH':'POST',
        {...values(form),...(!row?{employees:form.getAll('employees')}:{})})});
  }
  function editPersonal(row?:RecordData){
    setDetail(null);
    setEditor({title:row?'Edit':'Add personal task',fields:[...coreTask(row),dataField('day','Date',row?.day||businessDay()),
      field('start','Start time',{type:'time',initial:row?.start,required:false}),field('end','End time',{type:'time',initial:row?.end,required:false}),
      field('notes','Notes',{type:'textarea',wide:true,required:false,initial:row?.notes})],
      run:form=>api(row?`/work/personal/${row._id}`:'/work/personal',row?'PATCH':'POST',values(form))});
  }
  function submit(row:RecordData){
    setDetail(null);
    setEditor({title:'Submit completed work',fields:[field('notes','Notes',{type:'textarea',wide:true}),
      field('comments','Comments',{type:'textarea',wide:true,required:false}),attachments],
      run:async form=>api(`/work/${tab}/${row._id}/submit`,'POST',{...values(form),attachments:await uploadFiles(form.getAll('attachments'))})});
  }
  function hold(row:RecordData){
    setDetail(null);
    setEditor({title:'Hold / Return to Pending',fields:[field('reason','Hold reason',{type:'textarea',wide:true,required:true})],label:'Confirm',
      run:form=>api(`/work/${tab}/${row._id}/progress`,'PATCH',{state:'Pending',reason:values(form).reason})});
  }
  function confirm(title:string,run:()=>Promise<unknown>){setDetail(null);setEditor({title,fields:[],label:'Confirm',run});}
  function actions(row:RecordData){
    const task=definition(row),editable=['Pending','In Progress','Ready to Submit'].includes(row.state);
    return <div className="row"><Button plain onClick={()=>setDetail(row)}>Details</Button>
      {mine&&editable&&row.state==='Pending'&&<Button plain onClick={()=>withCheckIn(()=>roleAction(saved,error,()=>api(`/work/${tab}/${row._id}/progress`,'PATCH',{state:'In Progress'})))}>Start work</Button>}
      {mine&&row.state==='In Progress'&&<Button plain onClick={()=>hold(row)}>Hold / Return to Pending</Button>}
      {mine&&(editable||row.state==='Revision Required')&&<Button onClick={()=>withCheckIn(()=>submit(row))}>Submit completed work</Button>}
      {mine&&editable&&!linked&&<><Button plain onClick={()=>editPersonal(row)}>Edit</Button>
        <Button plain onClick={()=>withCheckIn(()=>roleAction(saved,error,()=>api(`/work/personal/${row._id}/progress`,'PATCH',{state:'Ready to Submit'})))}>Mark ready</Button>
        <Button plain onClick={()=>confirm('Delete',()=>api(`/work/personal/${row._id}`,'DELETE'))}>Delete</Button></>}
      {admin&&linked&&!task.cancelled&&<><Button plain onClick={()=>editOfficial(row)}>Edit</Button>
        <Button plain onClick={()=>confirm('Cancel task',()=>api(`/work/official/${task._id}/cancel`,'POST'))}>Cancel task</Button></>}
    </div>;
  }
  const boardItem=(row:RecordData)=><article className="work-item" key={row._id}>
    <strong>{definition(row).title}</strong><p>{nameOf(row.employee)} · {definition(row).due||row.day}</p>
    <PriorityBadge priority={definition(row).priority}/>{overdue(row)&&<Badge status="Overdue"/>}<Button plain onClick={()=>setDetail(row)}>Details</Button>
  </article>;
  const grouped=Array.from(new Set(rows.map(row=>definition(row).due||row.day))).filter(Boolean).sort();
  return <Panel title="Tasks" actions={admin&&linked?<Button onClick={()=>editOfficial()}>Create official task</Button>:
    mine&&!linked?<Button onClick={()=>editPersonal()}>Add personal task</Button>:null}>
    <div className="switches"><div className="row">{(['official','personal'] as const).map(key=><Button key={key} plain={tab!==key}
      onClick={()=>{setTab(key);setPage(1);}}>{key==='official'?'Official tasks':'Personal tasks'}</Button>)}</div>
      <div className="row">{['List','Calendar','Board'].map(name=><Button plain={view!==name} key={name} onClick={()=>setView(name)}>{name}</Button>)}</div></div>
    {mine&&!canWork&&<p className="error" role="status">{t(users.loading?'Loading':users.error||checkInMessage)}</p>}
    <Load request={lists}>
      {view==='List'?<Table head={['Task','Employee','Branch','Due date','Priority','Status','Action']} rows={rows.map(row=>[
        <strong>{definition(row).title}</strong>,nameOf(row.employee),nameOf(row.branch),definition(row).due||row.day,<PriorityBadge priority={definition(row).priority}/>,
        <div className="row"><Badge status={row.state}/>{overdue(row)&&<Badge status="Overdue"/>}</div>,actions(row)
      ])}/>:view==='Board'?<div className="board">{[...taskStates,'Ready to Submit'].map(state=><section key={state}>
        <h3>{t(state)}</h3>{rows.filter(row=>row.state===state).map(boardItem)}</section>)}</div>:
        <div className="calendar">{grouped.map(day=><section key={day}><h3>{day}</h3>{rows.filter(row=>(definition(row).due||row.day)===day).map(boardItem)}</section>)}
          {!grouped.length&&<p className="empty">{t('No records found')}</p>}</div>}
      <Pager data={lists.result} page={page} setPage={setPage}/>
    </Load>
    <Editing editor={editor} close={()=>setEditor(null)} saved={saved}/>
    {detail&&<Modal title="Task" close={()=>setDetail(null)}><div className="stack">
      <h3>{definition(detail).title}</h3><small>{definition(detail)._id}</small><div className="row"><Badge status={detail.state}/><PriorityBadge priority={definition(detail).priority}/></div>
      <p>{definition(detail).description}</p><p>{definition(detail).instructions||definition(detail).notes}</p>
      <p>{t('Start date')} · {definition(detail).start||definition(detail).day} · {t('Due date')} · {definition(detail).due||definition(detail).day}</p>
      {linked&&<p>{t('Assigned by')} · {nameOf(definition(detail).author)} · {dateTime(definition(detail).createdAt)}</p>}
      {!!detail.holdHistory?.length&&<section><h4>{t('Hold history')}</h4>{[...detail.holdHistory].reverse().map((entry:RecordData,index:number)=><p key={index}><strong>{dateTime(entry.at)}</strong> {entry.reason}</p>)}</section>}
      {actions(detail)}
    </div></Modal>}
  </Panel>;
}
const scoreFields=(fields:[string,string][])=>fields.map(([name,label])=>field(name,label,{choices:[
  ['1','1 · Poor'],['2','2 · Needs Improvement'],['3','3 · Satisfactory'],['4','4 · Very Good'],['5','5 · Excellent']
]}));
const taskScore:[string,string][]=[['overall','Overall'],['quality','Work quality'],['completion','Task completion'],['time','Time management'],['accuracy','Accuracy'],['productivity','Productivity']];
const reviewScores:[string,string][]=[['punctuality','Punctuality'],['attendance','Attendance'],['productivity','Productivity'],['quality','Work quality'],['completion','Task completion'],['behavior','Professional behavior']];
const parseScore=(data:Record<string,string>,fields:[string,string][])=>Object.fromEntries(fields.map(([key])=>[key,Number(data[key])]));
export function ReviewScreen({user,revision,saved}:ScreenProps){
  const {t,i18n}=useTranslation();
  const [page,setPage]=useState(1),[filter,setFilter]=useState(''),[detail,setDetail]=useState<RecordData|null>(null);
  const [editor,setEditor]=useState<Editor|null>(null);
  const result=useRequest<Page>('/work/submissions?'+query({page,review:filter}),revision);
  function review(row:RecordData,decision:string){
    setDetail(null);
    setEditor({title:decision,fields:[...(decision==='Completed'?scoreFields(taskScore):[]),{...feedback,required:decision!=='Completed'}],
      run:form=>{const data=values(form);return api(`/work/submissions/${row._id}/review`,'PATCH',{decision,feedback:data.feedback,
        ...(decision==='Completed'?{rating:parseScore(data,taskScore)}:{})});}});
  }
  const action=(row:RecordData)=>user.role==='manager'&&row.review==='Pending Manager Review'?<div className="row">
    {['Completed','Revision Required','Rejected'].map(decision=><Button plain={decision!=='Completed'} key={decision} onClick={()=>review(row,decision)}>{decision}</Button>)}
  </div>:null;
  return <Panel title="Submission history" actions={<select aria-label={t('Status')} value={filter} onChange={event=>{setFilter(event.target.value);setPage(1);}}>
    <option value="">{t('All')}</option>{['Pending Manager Review','Completed','Rejected','Revision Required'].map(state=><option key={state} value={state}>{t(state)}</option>)}</select>}>
    <Load request={result}><Table head={['Task','Employee','Type','Version','Submission','Status','Rating','Action']}
      rows={(result.result?.items||[]).map(row=>[row.definition?.title||row.task,<>{nameOf(row.employee)}<small>{row.employee?.employeeCode}</small></>,
        <Label>{row.type==='official'?'Official tasks':'Personal tasks'}</Label>,row.version,dateTime(row.createdAt,i18n.language),<Badge status={row.review}/>,
        row.rating?`★ ${row.rating.overall} / 5`:'—',<Button plain onClick={()=>setDetail(row)}>Details</Button>])}/>
      <Pager data={result.result} page={page} setPage={setPage}/></Load>
    {detail&&<Modal title="Submission" close={()=>setDetail(null)}><div className="stack"><h3>{detail.definition?.title}</h3>
      <p>{detail.definition?.description}</p><small>{t('Due date')} · {detail.definition?.due||detail.definition?.day||'—'}</small>
      <Badge status={detail.review}/><p>{detail.notes}</p><p>{detail.comments}</p>
      {detail.files?.map((file:RecordData)=>linkFile(`/work/submissions/${detail._id}/files`,file))}
      {detail.feedback&&<p>{t('Feedback')} · {detail.feedback}</p>}
      {detail.rating&&<p>★ {detail.rating.overall} / 5 · {nameOf(detail.reviewer)}</p>}{action(detail)}
    </div></Modal>}
    <Editing editor={editor} close={()=>setEditor(null)} saved={saved}/>
  </Panel>;
}
export function PerformanceScreen({user,revision,saved}:ScreenProps){
  const {i18n,t}=useTranslation();
  const manager=user.role==='manager', privileged=user.role!=='employee';
  const [page,setPage]=useState(1),[mode,setMode]=useState('ratings'),[employee,setEmployee]=useState(''),[editor,setEditor]=useState<Editor|null>(null);
  const result=useRequest<Page>(`/work/${mode}?`+query({page,employee}),revision);
  const people=useRequest<Page>(privileged?'/directory/users?role=employee&status=active&size=200':'/work/ratings?size=1',revision);
  return <Panel title={mode==='ratings'?'Task ratings':'Performance evaluations'} actions={manager?<Button onClick={()=>setEditor({
    title:'New evaluation',fields:[field('employee','Employee',{choices:choices(people.result?.items||[])}),dataField('from','From'),dataField('through','Through'),
      ...scoreFields(reviewScores),feedback],run:form=>{const data=values(form);return api('/work/evaluations','POST',{...data,...parseScore(data,reviewScores)});}
  })}>New evaluation</Button>:null}>
    <div className="switches"><div className="row"><Button plain={mode!=='ratings'} onClick={()=>{setMode('ratings');setPage(1);}}>Task ratings</Button>
      <Button plain={mode!=='evaluations'} onClick={()=>{setMode('evaluations');setPage(1);}}>Performance evaluations</Button></div>
      {privileged&&<select aria-label={t('Employee')} value={employee} onChange={event=>{setEmployee(event.target.value);setPage(1);}}>
        <option value="">{t('All')}</option>{people.result?.items.map(row=><option key={row._id} value={row._id}>{row.name}</option>)}</select>}</div>
    <Load request={result}><Table head={mode==='ratings'?['Employee','Manager','Date','Rating','Feedback']:['Employee','Manager','From','Through',...reviewScores.map(x=>x[1]),'Feedback']}
      rows={(result.result?.items||[]).map(row=>mode==='ratings'?[nameOf(row.employee),nameOf(row.reviewer),dateTime(row.ratedAt,i18n.language),`★ ${row.overall} / 5`,row.feedback]:
        [nameOf(row.employee),nameOf(row.reviewer),row.from,row.through,...reviewScores.map(([key])=>`${row[key]} / 5`),row.feedback])}/>
      <Pager data={result.result} page={page} setPage={setPage}/></Load>
    <Editing editor={editor} close={()=>setEditor(null)} saved={saved}/>
  </Panel>;
}
