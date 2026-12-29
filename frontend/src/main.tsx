import {StrictMode,useEffect,useState,type ComponentType} from 'react';
import {createRoot} from 'react-dom/client';
import {useTranslation} from 'react-i18next';
import {Activity,Bell,CalendarCheck,ChartNoAxesColumn,ClipboardList,Clock3,FileChartColumn,Globe2,LayoutDashboard,LogOut,Menu,MessageSquare,Moon,ShieldCheck,Sun,UserRound,UsersRound} from 'lucide-react';
import {Bar,BarChart,CartesianGrid,Legend,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/noto-sans-sinhala/400.css';
import '@fontsource/noto-sans-sinhala/600.css';
import './i18n';
import './style.css';
import {api,company,dateTime,hours,nameOf,slogan,uploadFiles,type Directory,type Feedback,type Page,type RecordData,type User} from './service';
import {accountFields,Badge,Button,field,Form,Label,Load,LoadingState,Panel,PriorityBadge,Table,useRequest,values} from './ui';
import {AttendanceScreen,PerformanceScreen,ReviewScreen,TasksScreen,type ScreenProps} from './operations';
import {AuditScreen,ComplaintsScreen,PeopleScreen,ReportsScreen} from './manage';

const navItems=[
  ['Overview',LayoutDashboard],['Attendance',CalendarCheck],['Tasks',ClipboardList],['Completed work',ShieldCheck],
  ['Performance',Activity],['Complaints',MessageSquare],['People',UsersRound],['Reports',FileChartColumn],['Audit history',ChartNoAxesColumn],
  ['Notifications',Bell],['Profile',UserRound]
] as const;
type Screen=typeof navItems[number][0];
const screens:Record<Screen,ComponentType<ScreenProps>>={
  Overview,Attendance:AttendanceScreen,Tasks:TasksScreen,'Completed work':ReviewScreen,Performance:PerformanceScreen,
  People:PeopleScreen,Reports:ReportsScreen,Complaints:ComplaintsScreen,'Audit history':AuditScreen,Notifications,Profile
};
const restricted=['People','Reports','Audit history'];
const roleLabel={employee:'Employee',manager:'Manager',admin:'Administrator'};
const developmentBrand='/brand/iss-logo.png';
const emptyDirectory={branches:[]};
const initialToken=new URLSearchParams(location.search).get('reset');
if(initialToken)history.replaceState(null,'',location.pathname);

function BrandLogo(){
  const [missing,setMissing]=useState(false);
  return missing?<div className="letter-logo" aria-label={company}>ISS</div>:
    <img className="company-logo" src={developmentBrand} alt={company} onError={()=>setMissing(true)}/>;
}
function Language({user,onChange}:{user?:User;onChange?:(user:User)=>void}){
  const {i18n,t}=useTranslation();
  async function select(language:User['language']){
    await i18n.changeLanguage(language);
    if(user)onChange?.(await api<User>('/account/me','PATCH',{language}));
  }
  return <label className="icon language">
    <Globe2 size={16} aria-hidden="true"/>
    <select aria-label={t('Language')} value={i18n.language}
      onChange={event=>void select(event.target.value as User['language']).catch(console.error)}>
      <option lang="en" value="en">English</option>
      <option lang="si" value="si">සිංහල</option>
      <option lang="ta" value="ta">தமிழ்</option>
    </select>
  </label>;
}
function Gate({signedIn,directory}:{signedIn:(user:User)=>void;directory:Directory}){
  const {t}=useTranslation();
  const [mode,setMode]=useState(initialToken?'reset':'login'),[note,setNote]=useState('');
  const forms={
    login:[field('email','Email',{type:'email'}),field('password','Password',{type:'password'})],
    register:[...accountFields(directory),field('pictures','Profile picture',{type:'file',required:false,wide:true}),
      field('password','Password',{type:'password'}),field('confirm','Confirm password',{type:'password'})],
    forgot:[field('email','Email',{type:'email'})],
    reset:[field('password','Password',{type:'password'}),field('confirm','Confirm password',{type:'password'})]
  };
  const heads={login:'Sign in',register:'Register for access',forgot:'Forgot password',reset:'Reset password'};
  const label=heads[mode as keyof typeof heads];
  async function send(form:FormData){
    const data=values(form);setNote('');
    if(mode==='login'){signedIn(await api('/account/login','POST',data));return;}
    if(mode==='register'){
      await api('/account/register','POST',{...data,pictures:await uploadFiles(form.getAll('pictures'))});
      setNote('Registration is awaiting approval');setMode('login');return;
    }
    if(mode==='forgot'){
      await api('/account/forgot-password','POST',data);
      setNote('If the account is eligible, a reset link will be sent.');setMode('login');return;
    }
    await api('/account/reset-password','POST',{...data,token:initialToken});
    setNote('Password updated. Sign in to continue.');setMode('login');
  }
  const visit=(next:string)=>{setMode(next);setNote('');};
  return <main className="gate">
    <section className="gate-brand">
      <div className="logo-tile"><BrandLogo/></div>
      <div className="brand-intro"><div className="product">Workforce<span>360</span></div>
        <p>{t('Attendance and daily work across every branch.')}</p></div>
      <footer><strong>{company}</strong><span>{slogan}</span></footer>
    </section>
    <section className="gate-form"><header><Language/></header>
      <div className={mode==='register'?'credentials register':'credentials'}>
        <h1>{t(label)}</h1>
        {mode==='register'&&<p className="muted">{t('New registrations require administrator approval.')}</p>}
        {note&&<p className="notice" role="status">{t(note)}</p>}
        <Form key={mode} fields={forms[mode as keyof typeof forms]} action={send} submit={mode==='forgot'?'Send reset link':mode==='register'?'Register':label}/>
        <nav className="row gate-links">{mode==='login'?<>
          <button className="text-button" onClick={()=>visit('register')}>{t('Register for access')}</button>
          <button className="text-button" onClick={()=>visit('forgot')}>{t('Forgot password')}</button></>:
          <button className="text-button" onClick={()=>visit('login')}>{t('Back to sign in')}</button>}</nav>
      </div>
    </section></main>;
}
function Clock(){
  const {i18n}=useTranslation(),[now,setNow]=useState(new Date());
  useEffect(()=>{const id=setInterval(()=>setNow(new Date()),1000);return()=>clearInterval(id);},[]);
  return <time dateTime={now.toISOString()}>{new Intl.DateTimeFormat(i18n.language+'-LK',{
    timeZone:'Asia/Colombo',dateStyle:'medium',timeStyle:'medium'
  }).format(now)}</time>;
}
function Chart({title,data,series}:{title:string;data:RecordData[];series:[string,string][]}){
  const {t}=useTranslation();
  return <Panel title={title}>{data.length?<div className="chart">
    <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:10,right:14,left:0,bottom:0}}>
      <CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" tick={{fontSize:12}}/><YAxis allowDecimals={false}/>
      <Tooltip/><Legend/>{series.map(([key,color])=><Bar key={key} name={t(key)} dataKey={key} fill={color} radius={[5,5,0,0]}/>)}
    </BarChart></ResponsiveContainer></div>:<p className="empty">{t('No records found')}</p>}</Panel>;
}
function Overview({user,directory,revision}:ScreenProps){
  const {t,i18n}=useTranslation();
  const request=useRequest<RecordData>('/insights/overview',revision);
  const branch=directory.branches.find(branch=>branch._id===user.branch);
  const info=request.result;
  return <>
    <section className="attendance-hero"><div><p>{branch?.name||company}</p><h2>{user.name}</h2></div>
      <div className="row"><Clock3 size={18}/><Clock/></div></section>
    <Load request={request}>{info&&<>
      {user.role==='employee'&&<div className="metric-grid">
        {[['Check-in',dateTime(info.attendance?.inAt,i18n.language)],['Check-out',dateTime(info.attendance?.outAt,i18n.language)],
          ['Working hours',hours(info.attendance?.minutes)],['Status',t(info.attendance?.review||'No records found')]].map(([key,value])=><div className="metric" key={key}><span>{t(key)}</span><strong>{value}</strong></div>)}
      </div>}
      <div className="metric-grid">{Object.entries(info.metrics as Record<string,number|null>).map(([key,value])=>
        <div className="metric" key={key}><span>{t(key)}</span><strong>{value===null?'—':key==='Attendance percentage'?`${value}%`:value}</strong></div>)}</div>
      <Chart title="Monthly attendance" data={info.monthlyTrend} series={ [['Present','#335ce8'],['Late','#d88b27'],['Absent','#df5b70']] }/>
      {user.role!=='employee'&&<div className="dashboard-grid">
        {user.role==='admin'&&<Chart title="Attendance by branch" data={info.chart} series={ [['Present','#335ce8'],['Late','#d88b27'],['Absent','#df5b70']] }/>}
        <Chart title="Monthly task completions" data={info.taskTrend} series={ [['Completed','#228468']] }/>
        <Chart title="Task rating by employee" data={info.ratingTrend} series={ [['Rating','#8653be']] }/>
      </div>}
      {user.role==='employee'&&<div className="dashboard-grid">
        <Panel title="Today’s tasks"><Table head={['Task','Status']} rows={[
          ...info.tasks.map((row:RecordData)=>[<>{row.task?.title} <PriorityBadge priority={row.task?.priority}/></>,<Badge status={row.state}/>]),
          ...info.personal.map((row:RecordData)=>[<>{row.title} <PriorityBadge priority={row.priority}/></>,<Badge status={row.state}/>])
        ]}/></Panel>
        <Panel title="Approaching deadlines"><Table head={['Task','Due date']} rows={info.upcoming.map((row:RecordData)=>[row.task?.title,row.task?.due])}/></Panel>
        <Panel title="Recent task ratings"><Table head={['Rating','Feedback']} rows={info.recentRatings.map((row:RecordData)=>[`★ ${row.overall} / 5`,row.feedback])}/></Panel>
      </div>}
    </>}</Load>
  </>;
}
function Notifications({revision,saved,error}:ScreenProps){
  const {t,i18n}=useTranslation();
  const result=useRequest<Page&{deadlines:RecordData[];unread:number}>('/insights/notifications',revision);
  return <Panel title="Notifications"><Load request={result}>
    <Table head={['Date','Notifications','Action']} rows={(result.result?.items||[]).map(row=>[
      dateTime(row.createdAt,i18n.language),<>{t(row.key)}<small>{row.detail}</small></>,
      row.read?'—':<Button plain onClick={()=>void api(`/insights/notifications/${row._id}`,'PATCH').then(saved).catch(problem=>{if(!problem.feedbackNotified)error(problem.message);})}>Mark as read</Button>
    ])}/>
    {!!result.result?.deadlines.length&&<><h3>{t('Approaching deadlines')}</h3><Table head={['Task','Due date']} rows={result.result.deadlines.map(row=>[row.task?.title,row.task?.due])}/></>}
  </Load></Panel>;
}
function Profile({user,directory,saved}:ScreenProps){
  const {t}=useTranslation();
  const [picture,setPicture]=useState(true),[revision,setRevision]=useState(0);
  return <>
    <Panel title="Profile"><div className="profile">
      {picture?<img className="avatar large" src={'/api/account/me/picture?v='+revision} onError={()=>setPicture(false)} alt=""/>:<span className="avatar large">{user.name.slice(0,1)}</span>}
      <div><h3>{user.name}</h3><p>{user.email}</p><small>{user.employeeCode} · {nameOf(directory.branches.find(branch=>branch._id===user.branch))}{user.designation&&' · '+user.designation}</small></div>
    </div>
    <Form fields={[field('contact','Contact number',{initial:user.contact,required:false}),field('pictures','Profile picture',{type:'file',required:false})]} action={async form=>{
      await api('/account/me','PATCH',{...values(form),pictures:await uploadFiles(form.getAll('pictures'))});setRevision(value=>value+1);setPicture(true);saved();
    }}/></Panel>
    <Panel title="Change password"><Form fields={[field('current','Current password',{type:'password'}),field('password','Password',{type:'password'}),field('confirm','Confirm password',{type:'password'})]}
      action={async form=>{await api('/account/me/password','POST',values(form));saved();}} submit={t('Change password')}/></Panel>
  </>;
}
function App(){
  const {t,i18n}=useTranslation();
  const [user,setUser]=useState<User|null>(null),[initialized,setInitialized]=useState(false);
  const [screen,setScreen]=useState<Screen>('Overview'),[revision,setRevision]=useState(0),[collapsed,setCollapsed]=useState(false),
    [dark,setDark]=useState(localStorage.getItem('workforce360-theme')==='dark'),[toast,setToast]=useState<(Feedback&{id:number})|null>(null);
  const directory=useRequest<Directory>('/account/directory',revision,user?._id);
  const notices=useRequest<{unread:number}>(user?'/insights/notifications?size=1':'/health',revision,user?._id);
  useEffect(()=>{
    let active=true;
    if(initialToken){setInitialized(true);return;}
    api<User>('/account/me').then(account=>{if(active){setUser(account);void i18n.changeLanguage(account.language);}})
      .catch(()=>{}).finally(()=>{if(active)setInitialized(true);});
    return ()=>{active=false;};
  },[i18n]);
  useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';localStorage.setItem('workforce360-theme',dark?'dark':'light');},[dark]);
  useEffect(()=>{const receive=(event:Event)=>setToast({...((event as CustomEvent<Feedback>).detail),id:performance.now()});window.addEventListener('workforce-feedback',receive);return()=>window.removeEventListener('workforce-feedback',receive);},[]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(null),5000);return()=>clearTimeout(timer);},[toast]);
  useEffect(()=>{
    if(!user||!['Overview','Attendance','Notifications'].includes(screen))return;
    const interval=setInterval(()=>{if(document.visibilityState==='visible'&&!document.querySelector('[role=dialog]'))setRevision(value=>value+1);},30000);
    return()=>clearInterval(interval);
  },[user,screen]);
  useEffect(()=>{
    if(user?.role!=='admin'||!['Overview','Attendance'].includes(screen))return;
    const stream=new EventSource('/api/attendance/events');
    stream.addEventListener('attendance',()=>{if(!document.querySelector('[role=dialog]'))setRevision(value=>value+1);});
    return()=>stream.close();
  },[user?.role,screen]);
  async function reload(){
    setRevision(value=>value+1);
    try {setUser(await api('/account/me'));}
    catch {setUser(null);}
  }
  function signedIn(user:User){setScreen('Overview');setUser(user);void i18n.changeLanguage(user.language);setRevision(value=>value+1);}
  function saved(){void reload();}
  const reportError=(message:string)=>setToast({kind:'error',message,id:performance.now()});
  const feedback=<div key={toast?.id??0} className={'toast '+(toast?.kind||'')} role={toast?.kind==='error'?'alert':'status'}>{toast&&<><strong>{t(toast.message,{action:t(toast.action||'')})}</strong>{toast.detail&&<span>{t(toast.detail)}</span>}</>}</div>;
  if(!initialized)return <div className="startup"><LoadingState/></div>;
  if(!user)return <><Gate signedIn={signedIn} directory={directory.result||emptyDirectory}/>{feedback}</>;
  const View=screens[screen];
  const allowed=navItems.filter(([name])=>(user.role==='admin'||!restricted.includes(name))&&(user.role!=='employee'||name!=='Complaints'));
  return <div className={'app '+(collapsed?'collapsed':'')}>
    <aside className="sidebar"><div className="sidebar-brand"><div className="sidebar-logo"><BrandLogo/></div><strong>Workforce360</strong></div>
      <nav aria-label="Workspace">{allowed.map(([name,Icon])=><button type="button" key={name} aria-current={name===screen?'page':undefined}
        title={t(name)} onClick={()=>{setScreen(name);setRevision(value=>value+1);}}>
        <Icon size={18}/><span>{t(name)}</span>{name==='Notifications'&&!!notices.result?.unread&&<b>{notices.result.unread}</b>}</button>)}</nav>
      <footer><span>{slogan}</span></footer></aside>
    <div className="workspace"><header className="topbar"><div className="row"><button className="icon" aria-label="Menu" onClick={()=>setCollapsed(value=>!value)}><Menu size={19}/></button>
      <strong>{company}</strong></div><div className="row"><Language user={user} onChange={setUser}/>
        <button className="icon" aria-label={dark?'Light mode':'Dark mode'} onClick={()=>setDark(value=>!value)}>{dark?<Sun size={18}/>:<Moon size={18}/>}</button>
        <button className="icon" aria-label={t('Sign out')} onClick={()=>void api('/account/logout','POST').then(()=>setUser(null)).catch(problem=>{if(!problem.feedbackNotified)reportError(problem.message);})}><LogOut size={18}/></button>
      </div></header>
      <main className="content"><header className="page-heading"><div><p>{t(roleLabel[user.role])}</p><h1>{t(screen)}</h1></div>
        <Button plain onClick={()=>void reload()}>Refresh</Button></header>
        <View key={user._id+':'+screen} user={user} directory={directory.result||emptyDirectory} revision={revision} saved={saved} error={reportError}/>
      </main>
    </div>
    {feedback}
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
