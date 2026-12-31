import {allowed,clean,destination,paths,returnPath,type Tab} from './routes';
import { useEffect, useState, useLayoutEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { LayoutDashboard, BookOpen, Building2, CalendarDays, Check, ClipboardList, LogOut, ReceiptText, Users } from 'lucide-react';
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
import { Brand } from './ui';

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
  const tab=allowedTabs.find(item=>paths[item.id]===clean(route.split('?')[0]))?.id??allowedTabs[0].id;
  function changeTab(next:Tab){navigate(paths[next])}
  const [direction, setDirection] = useState<'forward' | 'back' | 'open'>('open');
  const [period, setPeriod] = useState(monthNow);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [ledgerLease,setLedgerLease]=useState<string>();
  useEffect(()=>{const reset=()=>{setLedgerLease(undefined);setPeriod(monthNow())};window.addEventListener('popstate',reset);return ()=>window.removeEventListener('popstate',reset)},[]);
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
    <header className="workspace-header">
      <div className="workspace-brand"><Brand/><span className="workspace-divider"/><span className="organization">{user.organization || 'Platform administration'}</span></div>
      <div className="profile"><button className="avatar" type="button" aria-label="Profile – change password" title="Change password" onClick={() => setPasswordOpen(true)}>{initials(user.name)}</button><div><strong>{user.name}</strong>
        <small>{({ admin: 'Landlord', manager: 'Property manager', resident: 'Resident', platform: 'Platform owner' })[user.role]}</small></div>
        <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={async () => {
          try {await api('/logout',token,{method:'POST'});logout()} catch(error){if(error instanceof Error && 'status' in error && error.status===401)logout();else notify('Sign-out could not be confirmed. Please try again.')}
        }}><LogOut size={18}/></button>
      </div>
    </header>
    <main className="workspace-main">
      {tab !== 'dashboard' && <div className="page-heading">
        <div><p className="eyebrow"><span className="small-rule"/> {platform ? 'Platform' : user.organization}</p>
          <h1>{platform ? 'Workspace directory' : resident ? 'Your rent ledger' : 'Property ledger'}</h1></div>
        {!platform && <label className="month-picker"><CalendarDays size={18} aria-hidden/><span className="sr-only">Billing month</span>
          <input type="month" value={period} min="2000-01" max={resident ? monthNow() : '2099-12'} onChange={event => {
            if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(event.target.value) && (!resident || event.target.value <= monthNow())) setPeriod(event.target.value);
          }}/></label>}
      </div>}
      {!platform && <nav className={'divider-tabs'+(tab==='dashboard'?' ins-nav':'')} aria-label="Workspace navigation">
        {allowedTabs.map(item =>
          <button key={item.id} aria-current={tab === item.id ? 'page' : undefined} onClick={() => {
            if (item.id === tab) return;
            setDirection(tabs.indexOf(item) > tabs.findIndex(section => section.id === tab) ? 'forward' : 'back');
            setLedgerLease(undefined);
            setPeriod(monthNow());
            changeTab(item.id);
          }}>
            <item.icon size={17} aria-hidden/>{resident && item.id==='ledger' ? 'My statements' : item.label}
          </button>)}
      </nav>}
      <div className={'book-shell' + ((resident || platform) ? ' plain' : '')}>
        <div className={'page-turn ' + direction} key={tab}>
          {tab!=='dashboard'&&<div className="turning-leaf" aria-hidden="true"><i/><b/></div>}
          {tab === 'dashboard' && <Dashboard session={session} revision={revision} openLedger={(id,month)=>{setLedgerLease(id);setPeriod(month);changeTab('ledger')}}/>}
          {tab === 'ledger' && <Ledgers initialLease={ledgerLease} {...props} setMonth={setPeriod}/>}
          {tab === 'billing' && <Billing {...props}/>}
          {tab === 'properties' && <Properties {...props}/>}
          {tab === 'accounts' && <Accounts {...props}/>}
          {tab === 'audit' && <><WorkspaceExport token={token}/><AuditLog {...props}/></>}
        </div>
      </div>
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
  const adminPortal=path==='/admin'||path==='/admin/sign-in';
  const key=adminPortal?platformKey:workspaceKey;
  // The root can resume a platform session when no workspace session is present.
  const keyFor=(portal:string)=>portal==='platform'?platformKey:workspaceKey;
  const [savedToken,setSavedToken]=useState(true);
  const [session,setSession]=useState<Session>();
  const [message,setMessage]=useState<string>();
  const [restoreError,setRestoreError]=useState('');
  const [attempt,retry]=useState(0);
  const signIn=adminPortal?'/admin/sign-in':'/sign-in';
  function signInPath(){
    const target=Object.values(paths).find(p=>p===path);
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
      const portals=adminPortal?['platform']:(path==='/'||path==='/sign-in'?['workspace','platform']:['workspace']);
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
      const target=destination(session.user,path===signIn?returnPath(location.search)??'/':path);
      if(path!==target||location.pathname!==target)navigate(target,true);
    }else if(path!==signIn)navigate(signInPath(),true);
  },[route,session,savedToken]);
  useEffect(()=>{
    if(!session)return;
    const expired=(e:Event)=>{if((e as CustomEvent).detail===session.token)clearSession('Your session ended. Sign in again.')};
    window.addEventListener('estate-session-ended',expired);
    return ()=>window.removeEventListener('estate-session-ended',expired);
  },[session,route]);
  if(session && destination(session.user,path)!==path)return <main className="workspace-main" role="status">Opening your workspace…</main>;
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
