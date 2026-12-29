import { useEffect, useState } from 'react';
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
  { id: 'ledger', label: 'Tenant ledgers', icon: BookOpen },
  { id: 'billing', label: 'Billing desk', icon: ReceiptText },
  { id: 'properties', label: 'Properties', icon: Building2 },
  { id: 'accounts', label: 'Access', icon: Users },
  { id: 'audit', label: 'Logs & exports', icon: ClipboardList },
] as const;

function Workspace({ session, logout }: { session: Session; logout: (message?: string) => void }) {
  const { user, token } = session;
  const allowedTabs = tabs.filter(item => {
    if (user.role === 'platform') return item.id === 'accounts';
    if (user.role === 'resident') return item.id === 'dashboard' || item.id === 'ledger';
    return user.role === 'admin' || (item.id !== 'accounts' && item.id !== 'audit');
  });
  const tabKey = 'estate.tab.' + user.id;
  const [tab, changeTab] = useState<(typeof tabs)[number]['id']>(() => {
    try {
      return allowedTabs.find(item => item.id === sessionStorage.getItem(tabKey))?.id ?? allowedTabs[0].id;
    } catch { return allowedTabs[0].id; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(tabKey, tab); } catch { /* Storage can be disabled. */ }
  }, [tabKey, tab]);
  const [direction, setDirection] = useState<'forward' | 'back' | 'open'>('open');
  const [period, setPeriod] = useState(monthNow);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [ledgerLease,setLedgerLease]=useState<string>();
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
        <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={() => {
          logout(); void api('/logout', token, { method: 'POST' }).catch(() => {});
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

function App() {
  const platform = /^\/admin(?:\.html|\/)?$/.test(window.location.pathname);
  const [session, setSession] = useState<Session>();
  const [message, setMessage] = useState<string>();
  const key = platform ? 'estate.platform.session' : 'estate.workspace.session';
  const [savedToken, setSavedToken] = useState(() => {
    try { return sessionStorage.getItem(key); } catch { return null; }
  });
  const [restoreError, setRestoreError] = useState('');
  const [attempt, retry] = useState(0);
  function clearSession(notice?: string) {
    try { sessionStorage.removeItem(key); } catch { /* Storage can be disabled. */ }
    setSavedToken(null);
    setSession(undefined);
    setMessage(notice);
  }
  useEffect(() => {
    if (!savedToken) return;
    const controller = new AbortController();
    api<Session['user']>('/me', savedToken, {signal: controller.signal}).then(user => {
      if (!controller.signal.aborted) setSession({user, token: savedToken});
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error.status === 401 || error.status === 403) clearSession('Your session ended. Sign in again.');
      else setRestoreError('Your workspace could not be reached.');
    });
    return () => controller.abort();
  }, [savedToken, attempt]);
  if (session) return <Workspace session={session} logout={clearSession}/>;
  if (savedToken) return <main className="workspace-main"><p role="status">{restoreError || 'Opening your workspace…'}</p>
    {restoreError && <><button onClick={() => {setRestoreError(''); retry(n => n + 1);}}>Try again</button>
      <button onClick={() => clearSession()}>Back to sign in</button></>}</main>;
  return <AuthScreen platform={platform} message={message} onSignIn={next => {
    try { sessionStorage.setItem(key, next.token); } catch { /* In-memory sign-in still works. */ }
    setRestoreError('');
    setSession(next);
  }}/>;
}

const { hostname, pathname, search, hash } = window.location;
if (hostname === 'hisaab-kitaab-85vr.onrender.com') {
  window.location.replace('https://estatejournal.digi7.org' + pathname + search + hash);
} else {
  createRoot(document.getElementById('root')!).render(<App/>);
}
