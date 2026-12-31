import {clean,destination,returnPath} from './routes';
import {useState,useEffect,useLayoutEffect,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {api,type Session} from './api';
import {AuthScreen} from './auth-screen';
import {Workspace} from './workspace-shell';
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
  if(session)return <Workspace route={route} navigate={navigate} session={session} logout={clearSession}/>;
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
