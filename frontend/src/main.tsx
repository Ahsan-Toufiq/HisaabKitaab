import {allowed,clean,destination,paths,returnPath,section,ownerPath,rulesPath,statementPath,statementSelection} from './routes';
import { useEffect, useRef, useState, useLayoutEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Menu, ChevronDown, LayoutDashboard, BookOpen, Building2, CalendarDays, Check, ClipboardList, LogOut, ReceiptText, Users } from 'lucide-react';
import '@fontsource-variable/manrope';
import '@fontsource-variable/newsreader';
import './style.css';
import { api, initials, monthLabel, monthNow, type Session } from './api';
import { AuthScreen } from './auth-screen';
import { Accounts, AuditLog } from './administration';
import { Billing } from './billing-screen';
import { Dashboard } from './dashboard/dashboard';
import { Ledgers } from './ledger';
import { Properties } from './properties';
import { WorkspaceExport } from './workspace-export';
import { ChangePassword } from './change-password';
import { SignupRequests } from './signup-requests';
import { Brand } from './ui';
import './workspace.css';

const tabs = [
  { id: 'dashboard', label:'Dashboard', icon:LayoutDashboard },
  { id: 'ledger', label: 'Ledgers', icon: BookOpen },
  { id: 'billing', label: 'Billing desk', icon: ReceiptText },
  { id: 'properties', label: 'Properties', icon: Building2 },
  { id: 'accounts', label: 'Access', icon: Users },
  { id: 'audit', label: 'Logs & exports', icon: ClipboardList },
] as const;

function Workspace({ session, logout }: { session: Session; logout: (message?: string) => void }) {
  const { user, token } = session;
  const route=useLocation();
  const allowedTabs=tabs.filter(item=>allowed(user,item.id));
  const path = clean(route.split('?')[0]);
  const tab = section(path) ?? allowedTabs[0].id;
  const selection = statementSelection(route);
  const [calendar, setCalendar] = useState(() => ({tab, month:monthNow()}));
  const period = selection?.month ?? (calendar.tab === tab ? calendar.month : monthNow());
  const tenantReturn = useRef<string>(paths.ledger);
  const [menuOpen, setMenuOpen] = useState(false);
  const tenantSelection = path === ownerPath ? statementSelection(tenantReturn.current) : selection;
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const activeItem = allowedTabs.find(item => item.id === tab)!;
  const activeLabel = user.role === 'platform' ? (path==='/admin/requests'?'Signup requests':'Workspace directory') : user.role === 'resident' && tab === 'ledger' ? 'My statements' : activeItem.label;
  useLayoutEffect(() => {
    setCalendar({tab, month:monthNow()});
    tenantReturn.current = paths.ledger;
    setMenuOpen(false);
    document.title = activeLabel + ' · The Estate Journal';
  }, [tab, activeLabel]);
  function setPeriod(next: string) {
    setCalendar({tab, month:next});
    if (selection) navigate(statementPath(selection.lease, next));
  }
  const [toast, notify] = useState('');
  const platform = user.role === 'platform';
  const resident = user.role === 'resident';
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => notify(''), 4300);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const interval = window.setInterval(() => {
      api('/me', token).catch(error => { if (error.status === 401) logout('Your session ended. Sign in again.'); });
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [token, logout]);
  const props = { session, month: period, revision, refresh: () => setRevision(value => value + 1), notify };
  return <div className="workspace">
    <a className="workspace-skip" href="#workspace-content">Skip to content</a>
    <header className="workspace-header">
      <div className="workspace-brand"><Brand/><span className="workspace-divider"/><span className="organization">{user.organization || 'Platform administration'}</span></div>
      <div className="profile"><button className="avatar" type="button" aria-label="Profile – change password" title="Change password" onClick={() => setPasswordOpen(true)}>{initials(user.name)}</button><div><strong>{user.name}</strong>
        <small>{({ admin: 'Landlord', manager: 'Property manager', resident: 'Resident', platform: 'Platform owner' })[user.role]}</small></div>
        <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={async () => {
          try {await api('/logout',token,{method:'POST'});logout()} catch(error){if(error instanceof Error && 'status' in error && error.status===401)logout();else notify('Sign-out could not be confirmed. Please try again.')}
        }}><LogOut size={18}/></button>
      </div>
    </header>
    {platform && <nav aria-label="Platform administration" className="platform-links"><a href="/admin" aria-current={path==='/admin'?'page':undefined}>Organizations</a><a href="/admin/requests" aria-current={path==='/admin/requests'?'page':undefined}>Signup requests</a></nav>}
    {!platform && <nav className="section-nav" aria-label="Workspace navigation" onKeyDown={event=>{
      if (event.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
        event.currentTarget.querySelector('button')?.focus();
      }
    }}>
      <button type="button" className="section-menu" aria-expanded={menuOpen} aria-controls="section-links"
        onClick={()=>setMenuOpen(open=>!open)}><Menu size={18}/> {activeLabel}<ChevronDown size={16}/></button>
      <div id="section-links" className={'section-links'+(menuOpen?' expanded':'')}>
        {allowedTabs.map(item=><a key={item.id} href={paths[item.id]} aria-current={tab===item.id?'page':undefined}
          onClick={event=>{
            if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            event.preventDefault();
            if(menuOpen) event.currentTarget.closest('nav')?.querySelector('button')?.focus();
            setMenuOpen(false);
            navigate(paths[item.id]);
          }}><item.icon size={17} aria-hidden/>{resident && item.id==='ledger'?'My statements':item.label}</a>)}
      </div>
    </nav>}
    <main className="workspace-main" id="workspace-content" tabIndex={-1}>
      {tab !== 'dashboard' && <div className="page-heading">
        <div><p className="eyebrow"><span className="small-rule"/> {platform ? 'Platform' : user.organization}</p>
          <h1>{platform ? activeLabel : resident ? 'Your rent ledger' : 'Property ledger'}</h1></div>
        {!platform && <label className="month-picker"><CalendarDays size={18} aria-hidden/><span className="sr-only">Billing month</span>
          <input type="month" value={period} min="2000-01" max={resident ? monthNow() : '2099-12'} onChange={event => {
            if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(event.target.value) && (!resident || event.target.value <= monthNow())) setPeriod(event.target.value);
          }}/></label>}
      </div>}
      <section className="workspace-surface" key={tab} aria-label={activeLabel}>
          {tab === 'dashboard' && <Dashboard session={session} revision={revision} openLedger={(id,month)=>navigate(statementPath(id,month))}/>}
          {tab === 'ledger' && <Ledgers selectedLease={tenantSelection?.lease} selectLease={(id, selectedMonth) => navigate(id ? statementPath(id, selectedMonth ?? period) : paths.ledger)} owner={path===ownerPath} setOwner={owner=>{
            if (owner && path === ownerPath) return;
            if (owner) tenantReturn.current = route;
            navigate(owner ? ownerPath : tenantReturn.current);
          }} {...props} month={tenantSelection?.month ?? period} setMonth={setPeriod}/>}
          {tab === 'billing' && <Billing {...props} mode={path===rulesPath?'rules':'variable'} setMode={mode=>navigate(mode==='rules'?rulesPath:paths.billing)}/>}
          {tab === 'properties' && <Properties {...props}/>}
          {tab === 'accounts' && (platform && path==='/admin/requests' ? <SignupRequests token={token}/> : <Accounts {...props}/>)}
          {tab === 'audit' && <><WorkspaceExport token={token}/><AuditLog {...props}/></>}
      </section>
      <footer className="workspace-footer"><span>The Estate Journal</span>{!platform && tab !== 'dashboard' && <span>{monthLabel(period)} · PKR</span>}</footer>
    </main>
    {passwordOpen && <ChangePassword token={token} close={()=>setPasswordOpen(false)} done={()=>{setPasswordOpen(false);notify("Password changed.");}}/>}
    {toast && <div className="toast" role="status"><Check size={17}/>{toast}</div>}
  </div>;
}

function navigate(path:string,replace=false){
  if(location.pathname+location.search===path)return;
  if(replace)history.replaceState(null,'',path);else history.pushState(null,'',path);
  window.dispatchEvent(new Event('estate-route'));
}
function subscribe(change:()=>void){
  window.addEventListener('estate-route',change);window.addEventListener('popstate',change);
  return ()=>{window.removeEventListener('estate-route',change);window.removeEventListener('popstate',change)};
}
function useLocation(){return useSyncExternalStore(subscribe,()=>location.pathname+location.search)}
const workspaceKey='estate.workspace.session',platformKey='estate.platform.session';
function stored(key:string){try{return sessionStorage.getItem(key)}catch{return null}}
function App(){
  const route=useLocation();
  const path=clean(route.split('?')[0]);
  const adminPortal=path==='/admin'||path==='/admin/requests'||path==='/admin/sign-in';
  const key=adminPortal?platformKey:workspaceKey;
  // The root can resume a platform session when no workspace session is present.
  const keyFor=(portal:string)=>portal==='platform'?platformKey:workspaceKey;
  const [savedToken,setSavedToken]=useState(true);
  const [session,setSession]=useState<Session>();
  const [message,setMessage]=useState<string>();
  const [restoreError,setRestoreError]=useState('');
  const [attempt,retry]=useState(0);
  const signIn=adminPortal?'/admin/sign-in':'/login';
  const loginPage=path===signIn || path==='/sign-in';
  function signInPath(){
    const target=returnPath('?'+new URLSearchParams({next:route}));
    return signIn+(target?'?next='+encodeURIComponent(target):'');
  }
  function clearSession(notice?:string){
    const old=session?.user.role==='platform'?platformKey:session?workspaceKey:key;
    try{sessionStorage.removeItem(old)}catch{/* Storage unavailable. */}
    setSession(undefined);setSavedToken(false);setMessage(notice);setRestoreError('');
    navigate(notice?signInPath():signIn,true);
  }
  useEffect(()=>{
    if(!savedToken)return;
    const c=new AbortController();
    async function restore(){
      const portals=adminPortal?['platform']:(path==='/'||loginPage?['workspace','platform']:['workspace']);
      let expired=false;
      for(const portal of portals){
        const storageKey=keyFor(portal);
        const token=stored(storageKey);
        if(token){
          try{
            const user=await api<Session['user']>('/me',token,{signal:c.signal});
            if((user.role==='platform')===(portal==='platform'))return {user,token};
          }catch(e){if(!(e instanceof Error && 'status' in e && e.status===401))throw e;expired=true}
          try{sessionStorage.removeItem(storageKey)}catch{/* storage disabled */}
        }
        try{
          const resumed=await api<Session|undefined>('/browser-session','cookie:'+portal+':restore',{signal:c.signal});
          if(resumed)return resumed;
        }catch(e){if(!(e instanceof Error && 'status' in e && e.status===401))throw e;expired=true}
      }
      if(expired&&!c.signal.aborted)setMessage('Your session ended. Sign in again.');
    }
    restore().then(next=>{if(!c.signal.aborted){setSession(next);setSavedToken(false)}})
      .catch(()=>{if(!c.signal.aborted)setRestoreError('Your workspace could not be reached.')});
    return ()=>c.abort();
  },[savedToken,attempt]);
  useLayoutEffect(()=>{
    if(savedToken)return;
    if(session){
      const target=destination(session.user,loginPage?returnPath(location.search)??'/':route);
      if(route!==target)navigate(target,true);
    }else if(!loginPage)navigate(signInPath(),true);
  },[route,session,savedToken]);
  useEffect(()=>{
    if(!session)return;
    const expired=(e:Event)=>{if((e as CustomEvent).detail===session.token)clearSession('Your session ended. Sign in again.')};
    window.addEventListener('estate-session-ended',expired);
    return ()=>window.removeEventListener('estate-session-ended',expired);
  },[session,route]);
  if(session && destination(session.user,route)!==route)return <main className="workspace-main" role="status">Opening your workspace…</main>;
  if(session)return <Workspace session={session} logout={clearSession}/>;
  if (savedToken) return <main className="workspace-main"><p role="status">{restoreError || 'Opening your workspace…'}</p>
    {restoreError && <><button onClick={() => {setRestoreError(''); retry(n => n + 1);}}>Try again</button>
      <button onClick={() => clearSession()}>Back to sign in</button></>}</main>;
  return <AuthScreen platform={adminPortal} message={message} onSignIn={next => {
    try { if(next.token.startsWith('cookie:'))sessionStorage.removeItem(key);else sessionStorage.setItem(key, next.token); } catch { /* In-memory sign-in still works. */ }
    setRestoreError('');
    setSession(next);
  }}/>;
}

createRoot(document.getElementById('root')!).render(<App/>);
