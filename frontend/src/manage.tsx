import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {api,company,dateTime,hours,nameOf,query,type Page,type RecordData} from './service';
import {Editing,type ScreenProps} from './operations';
import {accountFields,approval,Badge,Button,choices,dateStatuses,field,Form,Label,Load,Modal,Pager,Panel,Table,useRequest,values,type Field} from './ui';


type Editor={title:string;fields:Field[];run:(form:FormData)=>Promise<unknown>};
const status=['pending','active','rejected','suspended','inactive','deleted'];
export function PeopleScreen({directory,revision,saved}:ScreenProps){
  const {t}=useTranslation();
  const [tab,setTab]=useState('users'),[page,setPage]=useState(1),[editor,setEditor]=useState<Editor|null>(null),[profile,setProfile]=useState<RecordData|null>(null);
  const [filter,setFilter]=useState({search:'',status:''});
  const result=useRequest<Page>(`/directory/${tab}?`+query({page,...(tab==='users'?filter:{})}),revision);
  const role=(value:string)=>t({employee:'Employee',manager:'Manager',admin:'Administrator'}[value]||value);
  function person(row?:RecordData){
    setEditor({title:row?'Edit':'Create account',
      fields:[...accountFields(directory,row),...(row?[field('status','Account status',{choices:status,initial:row.status})]:
        [field('password','Password',{type:'password'}),field('confirm','Confirm password',{type:'password'})])],
      run:form=>api(row?`/directory/users/${row._id}`:'/directory/users',row?'PATCH':'POST',values(form))});
  }
  function branch(row?:RecordData){
    setEditor({title:row?'Edit':'Add branch',
      fields:[field('name','Name',{initial:row?.name}),field('code','Branch code',{initial:row?.code}),
        field('address','Address',{initial:row?.address,required:false}),field('contact','Contact number',{initial:row?.contact,required:false}),
        field('opening','Opening time',{type:'time',initial:row?.opening||'08:30'}),field('closing','Closing time',{type:'time',initial:row?.closing||'17:00'}),
        field('grace','Grace minutes',{type:'number',initial:row?.grace??10}),field('days','Working days',{initial:row?.days?.join(',')||'1,2,3,4,5'}),
        field('active','Status',{choices:[['true','Active'],['false','Inactive']],initial:String(row?.active??true)})],
      run:form=>{const data=values(form);return api(row?`/directory/branches/${row._id}`:'/directory/branches',row?'PUT':'POST',
        {...data,grace:Number(data.grace),days:data.days.split(',').map(Number),active:data.active==='true'});}});
  }
  function department(row?:RecordData){
    setEditor({title:row?'Edit':'Add department',fields:[field('name','Name',{initial:row?.name}),field('designations','Designations',{type:'textarea',wide:true,initial:row?.designations?.join('\n')})],
      run:form=>{const data=values(form);return api(row?`/directory/departments/${row._id}`:'/directory/departments',row?'PUT':'POST',
        {...data,designations:data.designations.split(/\r?\n|,/).map(item=>item.trim()).filter(Boolean)});}});
  }
  const tabs=[['users','People'],['branches','Branches'],['departments','Departments']];
  const users=tab==='users',branches=tab==='branches';
  return <Panel title={tabs.find(([key])=>key===tab)?.[1]||'People'}
    actions={<Button onClick={()=>users?person():branches?branch():department()}>{users?'Create account':branches?'Add branch':'Add department'}</Button>}>
    <div className="switches"><div className="row">{tabs.map(([key,label])=><Button plain={tab!==key} key={key} onClick={()=>{setTab(key);setPage(1);}}>{label}</Button>)}</div>
      {users&&<div className="row"><input aria-label={t('Search')} placeholder={t('Search')} value={filter.search} onChange={e=>{setFilter({...filter,search:e.target.value});setPage(1);}}/>
        <select aria-label={t('Account status')} value={filter.status} onChange={e=>{setFilter({...filter,status:e.target.value});setPage(1);}}>
          <option value="">{t('All')}</option>{status.map(key=><option value={key} key={key}>{t(key)}</option>)}</select></div>}</div>
    <Load request={result}><Table head={users?['Employee ID','Name','Email','Role','Branch','Status','Action']:branches?
      ['Branch code','Name','Address','Manager','Opening time','Closing time','Grace minutes','Status','Action']:['Department','Designations','Action']}
      rows={(result.result?.items||[]).map(row=>users?[row.employeeCode,row.name,row.email,role(row.role),nameOf(row.branch),<Badge status={row.status}/>,
        row.role==='admin'?'—':<div className="row"><Button plain onClick={()=>person(row)}>Edit</Button>
          {row.role==='employee'&&<Button plain onClick={()=>setProfile(row)}>Profile</Button>}</div>]:branches?[row.code,row.name,row.address,
        row.managers?.map((manager:RecordData)=>manager.name)?.join(', ')||'—',row.opening,row.closing,row.grace,
        <Badge status={row.active?'Active':'Inactive'}/>,<Button plain onClick={()=>branch(row)}>Edit</Button>]:[row.name,row.designations?.join(', ')||'—',<Button plain onClick={()=>department(row)}>Edit</Button>])}/>
      <Pager data={result.result} page={page} setPage={setPage}/></Load>
    <Editing editor={editor} close={()=>setEditor(null)} saved={saved}/>
    {profile&&<EmployeeProfile employee={profile} close={()=>setProfile(null)} revision={revision}/>}
  </Panel>;
}

function EmployeeProfile({employee,close,revision}:{employee:RecordData;close:()=>void;revision:number}){
  const {t,i18n}=useTranslation();
  const [tab,setTab]=useState('attendance'),[page,setPage]=useState(1);
  const routes:Record<string,string>={
    attendance:'/attendance',tasks:'/work/assignments',submissions:'/work/submissions',ratings:'/work/ratings',evaluations:'/work/evaluations'
  };
  const result=useRequest<Page>(routes[tab]+'?'+query({employee:employee._id,page}),revision);
  const labels:Record<string,string>={attendance:'Attendance',tasks:'Official tasks',submissions:'Submission history',ratings:'Task ratings',evaluations:'Performance evaluations'};
  function tableRows(){
    return (result.result?.items||[]).map(row=>{
      const moment=(value:string)=>dateTime(value,i18n.language);
      if(tab==='attendance')return [row.day,<Badge status={row.classification}/>,<Badge status={row.review}/>,row.feedback];
      if(tab==='tasks')return [row.task?.due,row.task?.title,<Badge status={row.state}/>,row.task?.instructions];
      if(tab==='submissions')return [moment(row.createdAt),row.definition?.title,<Badge status={row.review}/>,row.feedback];
      if(tab==='ratings')return [moment(row.ratedAt),t('Rating'),`${row.overall} / 5`,row.feedback];
      return [`${row.from} – ${row.through}`,t('Performance evaluations'),nameOf(row.reviewer),row.feedback];
    });
  }
  return <Modal title="Profile" close={close}><div className="stack">
    <h3>{employee.name}</h3><p>{employee.employeeCode} · {nameOf(employee.branch)} · {nameOf(employee.department)}</p>
    <div className="row">{Object.entries(labels).map(([id,label])=><Button key={id} plain={tab!==id}
      onClick={()=>{setTab(id);setPage(1);}}>{label}</Button>)}</div>
    <Load request={result}><Table head={['Date','Details','Status','Feedback']} rows={tableRows()}/>
      <Pager data={result.result} page={page} setPage={setPage}/></Load>
  </div></Modal>;
}

const reportTypes=['attendance','activity','assigned','completed','overdue','ratings','performance'];
const reportNames=['Attendance','Daily activity','Assigned tasks','Completed tasks','Overdue tasks','Task ratings','Performance evaluations'];
const rangePresets=['Daily','Weekly','Monthly','Custom'];
const localDay=(offset=0)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+offset*86400000));
const quote=(value:string)=>{
  const safe=/^[\s]*[=+\-@\t\r\n]/.test(value)?"'"+value:value;
  return '"'+safe.replaceAll('"','""')+'"';
};
function download(file:Blob,name:string){
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function pdf(title:string,head:string[],rows:string[][],subtitle:string,print:boolean){
  const {jsPDF}=await import('jspdf');
  await document.fonts.load('17px "Noto Sans Sinhala"');
  const output=new jsPDF({orientation:'landscape',format:'a4'});
  const width=1320, height=930, left=44, rowWidth=width-88;
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas is unavailable');
  const font=(size:number,bold=false)=>`${bold?'600':'400'} ${size}px "Noto Sans Sinhala", Inter, sans-serif`;
  const columns=head.length;const colWidth=rowWidth/columns;
  function wrap(txt:string, max:number){
    const segments=Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(txt),part=>part.segment);
    const lines:string[]=[];let current='';
    for(const character of segments){
      if(character==='\n'||(current&&ctx!.measureText(current+character).width>max)){
        lines.push(current.trim());current=character==='\n'?'':character;
      } else current+=character;
    }
    return [...lines,current.trim()];
  }
  let y=0;
  const paint=(lines:string[][],header=false,background='#fff')=>{
    ctx.font=font(header?15:14,header);
    const blockHeight=Math.max(...lines.map(group=>group.length))*22+16;
    ctx.fillStyle=header?'#163866':background;ctx.fillRect(left,y,rowWidth,blockHeight);
    ctx.fillStyle=header?'#fff':'#162944';
    lines.forEach((line,i)=>line.forEach((part,j)=>ctx.fillText(part,left+i*colWidth+8,y+22+j*22)));
    y+=blockHeight;
  };
  function start(){
    ctx!.fillStyle='#fff';ctx!.fillRect(0,0,width,height);
    ctx!.fillStyle='#142b4a';ctx!.font=font(28,true);ctx!.fillText(company,left,65);
    ctx!.font=font(18,true);ctx!.fillText(title,left,101);
    ctx!.font=font(15);ctx!.fillText(subtitle,left,128);
    y=150;ctx!.font=font(15,true);paint(head.map(cell=>wrap(cell,colWidth-16)),true);
  }
  function append(){output.addImage(canvas.toDataURL('image/png'),'PNG',0,0,297,210);}
  start();
  rows.forEach((row,i)=>{
    ctx.font=font(14);
    const lines=row.map(cell=>wrap(cell,colWidth-16));
    const total=Math.max(...lines.map(column=>column.length));
    let offset=0;
    while(offset<total){
      const remaining=Math.floor((height-38-y-16)/22);
      if(remaining<=0){append();output.addPage();start();continue;}
      const count=Math.min(remaining,total-offset);
      paint(lines.map(column=>column.slice(offset,offset+count)),false,i%2?'#f1f5fc':'#ffffff');
      offset+=count;
    }
  });
  append();
  if(print){output.autoPrint();window.location.assign(output.output('bloburl').toString());}
  else output.save('workforce360-report.pdf');
}
export function ReportsScreen({directory,revision,error}:ScreenProps){
  const {t,i18n}=useTranslation();
  const [kind,setKind]=useState('attendance'),[filter,setFilter]=useState<Record<string,string>>({}),[page,setPage]=useState(1);
  const [busy,setBusy]=useState(false),[preset,setPreset]=useState('Custom');
  const staff=useRequest<Page>('/directory/users?role=employee&size=200',revision);
  const url=(page:number,size?:number)=>'/insights/reports?'+query({...filter,kind,page,size});
  const result=useRequest<Page>(url(page),revision);
  const attendance=kind==='attendance', ratings=kind==='ratings', performance=kind==='performance';
  const labels=attendance?['Employee ID','Employee','Branch','Date','Check-in','Check-out','Working hours','Classification','Status','Feedback']:
    ratings?['Employee ID','Employee','Branch','Date','Rating','Feedback']:
    performance?['Employee ID','Employee','Branch','From','Through','Punctuality','Attendance','Productivity','Work quality','Task completion','Professional behavior','Feedback']:
    ['Employee ID','Employee','Branch','Task','Start date','Due date','Status'];
  const serialize=(row:RecordData)=>{
    const common=[row.employee?.employeeCode,nameOf(row.employee),nameOf(row.branch)];
    const moment=(value:string)=>dateTime(value,i18n.language);
    return [...common,...(attendance?[row.day,moment(row.inAt),moment(row.outAt),hours(row.minutes),t(row.classification),t(row.review),row.feedback]:
      ratings?[moment(row.ratedAt),row.overall,row.feedback]:performance?[row.from,row.through,row.punctuality,row.attendance,row.productivity,row.quality,row.completion,row.behavior,row.feedback]:
      [row.task?.title||row.title,row.task?.start||row.day,row.task?.due,t(row.state)])].map(value=>String(value??''));
  };
  const title=t(reportNames[reportTypes.indexOf(kind)]);
  const branch=nameOf(directory.branches.find(row=>row._id===filter.branch));
  const subtitle=`${t('From')} ${filter.from||'—'}   ${t('Through')} ${filter.through||'—'}   ${t('Branch')} ${branch==='—'?t('All'):branch}`;
  const head=labels.map(label=>t(label));
  async function exportReport(format:string){
    setBusy(true);
    try{
      const first=await api<Page>(url(1,200));
      const pages=[first];
      for(let next=2;next<=Math.ceil(first.total/first.size);next++)pages.push(await api<Page>(url(next,200)));
      const rows=pages.flatMap(page=>page.items).map(serialize);
      if(format==='CSV'){
        download(new Blob(['\ufeff'+[head,...rows].map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'workforce360-report.csv');
      } else if(format==='Excel'){
        const {default:ExcelJS}=await import('exceljs');
        const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Workforce360');
        sheet.addRows([[company],[title],[subtitle],head,...rows]);
        sheet.getRow(4).font={bold:true};
        sheet.columns.forEach(column=>{column.width=24;});
        const buffer=await workbook.xlsx.writeBuffer();
        download(new Blob([new Uint8Array(buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'workforce360-report.xlsx');
      } else await pdf(title,head,rows,subtitle,format==='Print');
    }catch(problem){error((problem as Error).message);}finally{setBusy(false);}
  }
  function changePreset(value:string){
    setPreset(value);setPage(1);
    const now=localDay();
    const from=value==='Daily'?now:value==='Weekly'?localDay(-6):value==='Monthly'?now.slice(0,7)+'-01':'';
    setFilter({...filter,from,through:from?now:''});
  }
  return <Panel title="Reports"><div className="switches"><div className="row">
    <select aria-label={t('Type')} value={kind} onChange={event=>{setKind(event.target.value);setPage(1);}}>
      {reportTypes.map((type,i)=><option value={type} key={type}>{t(reportNames[i])}</option>)}</select>
    <select aria-label={t('Date')} value={preset} onChange={event=>changePreset(event.target.value)}>{rangePresets.map(value=><option value={value} key={value}>{t(value)}</option>)}</select></div>
    <div className="row">{['Excel','PDF','CSV','Print'].map(format=><Button key={format} plain disabled={busy} onClick={()=>void exportReport(format)}>
      {format==='Print'?'Print':`Export ${format}`}</Button>)}</div></div>
    <Form key={preset+kind} fields={[field('from','From',{type:'date',required:false,initial:filter.from}),
      field('through','Through',{type:'date',required:false,initial:filter.through}),field('branch','Branch',{choices:choices(directory.branches),required:false,initial:filter.branch}),
      field('employee','Employee',{choices:choices(staff.result?.items||[]),required:false,initial:filter.employee}),...(attendance?[
        field('classification','Classification',{choices:dateStatuses,required:false,initial:filter.classification}),
        field('punctuality','Punctuality',{choices:['On Time','Late'],required:false,initial:filter.punctuality}),
        field('review','Status',{choices:approval,required:false,initial:filter.review})]:[])]} submit="Apply filters"
      action={async form=>{setFilter(values(form));setPage(1);}}/>
    <Load request={result}><Table head={labels} rows={(result.result?.items||[]).map(serialize)}/>
      <Pager data={result.result} page={page} setPage={setPage}/></Load>
  </Panel>;
}
export function AuditScreen({revision}:ScreenProps){
  const [page,setPage]=useState(1);
  const result=useRequest<Page>(`/insights/audit?page=${page}`,revision);
  return <Panel title="Audit history"><Load request={result}>
    <Table head={['Date','Name','Action','Details']} rows={(result.result?.items||[]).map(row=>[
      dateTime(row.createdAt),nameOf(row.actor),<Label>{row.action}</Label>,<details><summary><Label>Details</Label></summary><pre>{JSON.stringify(row.detail,null,2)}</pre></details>
    ])}/><Pager data={result.result} page={page} setPage={setPage}/></Load></Panel>;
}
export function ComplaintsScreen({user,revision,saved}:ScreenProps){
  const {t}=useTranslation();
  const [page,setPage]=useState(1),[editor,setEditor]=useState<Editor|null>(null);
  const result=useRequest<Page>('/insights/complaints?'+query({page}),revision);
  const staff=useRequest<Page>(user.role==='manager'?'/directory/users?status=active&size=200':'/insights/complaints?size=1',revision);
  function open(row?:RecordData){
    setEditor(row?{title:'Respond',fields:[field('status','Status',{choices:['New','Under Review','Resolved'],initial:row.status}),
      field('response','Response',{type:'textarea',initial:row.response,wide:true,required:false})],
      run:form=>api(`/insights/complaints/${row._id}`,'PATCH',values(form))}:
      {title:'New complaint',fields:[field('title','Title',{wide:true}),field('description','Description',{type:'textarea',wide:true}),
        field('employee','Employee',{choices:choices(staff.result?.items||[]),required:false})],
        run:form=>{const data=values(form);return api('/insights/complaints','POST',{title:data.title,description:data.description,...(data.employee?{employee:data.employee}:{})});}});
  }
  return <Panel title="Complaints" actions={user.role==='manager'?<Button onClick={()=>open()}>New complaint</Button>:null}>
    <Load request={result}><Table head={['Title','Branch','Manager','Employee','Status','Response','Action']}
      rows={(result.result?.items||[]).map(row=>[<><strong>{row.title}</strong><small>{row.description}</small></>,nameOf(row.branch),nameOf(row.author),
        nameOf(row.employee),<Badge status={row.status}/>,row.response||'—',user.role==='admin'?<Button plain onClick={()=>open(row)}>{t('Respond')}</Button>:'—'])}/>
      <Pager data={result.result} page={page} setPage={setPage}/></Load>
    <Editing editor={editor} close={()=>setEditor(null)} saved={saved}/>
  </Panel>;
}
