import {allowed,clean,paths,section,ownerPath,rulesPath,statementPath,statementSelection} from './routes';
import { useEffect, useRef, useState, useLayoutEffect } from 'react';

import { Menu, ChevronDown, LayoutDashboard, BookOpen, Building2, CalendarDays, Check, ClipboardList, LogOut, ReceiptText, Users } from 'lucide-react';
import '@fontsource-variable/manrope';
import '@fontsource-variable/newsreader';
import './style.css';
import { api, initials, monthLabel, monthNow, type Session } from './api';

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

export function Workspace({session,logout,route,navigate,hrefFor = path=>path,practice,guide}:{
  session:Session;logout:(message?:string)=>void;route:string;navigate:(path:string)=>void;
  hrefFor?:(path:string)=>string;practice?:boolean;guide?:React.ReactNode;
}) {
  const { user, token } = session;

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
    if (practice) return;
    const interval = window.setInterval(() => {
      api('/me', token).catch(error => { if (error.status === 401) logout('Your session ended. Sign in again.'); });
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [token, logout, practice]);
  const props = { session, month: period, revision, refresh: () => setRevision(value => value + 1), notify };
  return <div className="workspace">
    <a className="workspace-skip" href="#workspace-content">Skip to content</a>
    <header className="workspace-header">
      <div className="workspace-brand"><Brand/><span className="workspace-divider"/><span className="organization">{user.organization || 'Platform administration'}</span></div>
      <div className="profile"><button className="avatar" type="button" disabled={practice} aria-label="Profile – change password" title={practice?"Account management is disabled in the sample":"Change password"} onClick={() => setPasswordOpen(true)}>{initials(user.name)}</button><div><strong>{user.name}</strong>
        <small>{({ admin: 'Landlord', manager: 'Property manager', resident: 'Resident', platform: 'Platform owner' })[user.role]}</small></div>
        <button className="icon-button" aria-label={practice?"Leave sample workspace":"Sign out"} title={practice?"Leave sample workspace":"Sign out"} onClick={async () => {
          if(practice){logout();return;}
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
        {allowedTabs.map(item=>practice && item.id==="accounts"?<button className="demo-disabled-tab" key={item.id} disabled title="Account management is disabled in the sample"><item.icon size={17}/> Access</button>:<a key={item.id} href={hrefFor(paths[item.id])} aria-current={tab===item.id?'page':undefined}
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
      {guide}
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
