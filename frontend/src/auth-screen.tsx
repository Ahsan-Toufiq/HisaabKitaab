import { useState } from 'react';
import { ArrowLeft, BookKey, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { api, save, type Session, type SignInDetails } from './api';
import { Brand, EditForm, Label, value } from './ui';

export function AuthScreen({ onSignIn, message, platform }: { platform: boolean; onSignIn: (session: Session) => void; message?: string }) {
  const [mode, setMode] = useState<'login' | 'activate'>('login');
  const [visible, setVisible] = useState(false);
  const [activated, setActivated] = useState(false);
  const [details, setDetails] = useState<SignInDetails>();
  const matchingDetails = details && (details.workspace === null) === platform ? details : undefined;

  return <main className="entrance">
    <section className="entrance-art" aria-label="The Estate Journal">
      <div className="cover-frame">
        <div className="cover-top"><span className="cover-rule"/><span>The property ledger</span><span className="cover-rule"/></div>
        <div className="cover-center">
          <div className="imprint"><img src="/brand-mark.png" alt=""/></div>
          <h1>The Estate <span className="cover-title-line">Journal</span></h1>

        </div>
        <div className="cover-bottom"><span>Rent <i/> Utilities <i/> Balances</span><BookKey size={19} aria-hidden/></div>
      </div>
    </section>
    <section className="entrance-content">
      <header className="entrance-nav"><Brand/></header>
      <div className="welcome" key={mode}>
        <h2>{mode === 'activate' ? 'Activate your account' : platform ? 'Superadmin sign-in' : 'Open your ledger'}</h2>
        <p>{mode === 'activate' ? 'Use the one-time invitation code to set your password for the first time.'
          : platform ? 'Sign in to manage landlord and property-manager workspaces.'
            : 'Sign in to manage your property accounts or view your monthly statements.'}</p>
        {message && !activated && <div className="notice" role="status">{message}</div>}
        {activated && mode === 'login' && <div className="notice success" role="status">Account activated. {details && !matchingDetails ? 'Use the sign-in page for your account.' : 'You can sign in now.'}</div>}
        <EditForm label={mode === 'login' ? 'Sign in' : 'Activate account'} submit={async form => {
          if (mode === 'activate') {
            if (form.get('password') !== form.get('confirmPassword')) throw new Error('The passwords must match.');
            const signIn = await save<SignInDetails | undefined>('/activate', '', 'POST', {
              code: value(form, 'code'), password: form.get('password'), confirmPassword: form.get('confirmPassword'), returnSignInDetails: true,
            });
            setDetails(signIn);
            setActivated(true); setMode('login'); setVisible(false);
          } else {
            const result=await save<Session>('/login', '', 'POST', {
              remember: form.has('remember'), portal: platform ? 'platform' : 'workspace', login: value(form, 'login'), password: form.get('password'),
            });
            if(form.has('remember')){
              const portal=platform?'platform':'workspace';
              const resumed=await api<Session|undefined>('/browser-session','cookie:'+portal+':restore');
              if(!resumed || resumed.token!==result.token)throw new Error('Your browser could not keep the session. Allow site cookies or clear “Keep me logged in” and sign in again.');
            }
            onSignIn(result);
          }
        }}>
          {mode === 'activate' ? <Label title="Invitation code"><input name="code" autoComplete="one-time-code" minLength={43} maxLength={43} required/></Label>
            : <>
              <Label title="Username"><input name="login" defaultValue={matchingDetails?.login} autoComplete="username"
                autoCapitalize="none" spellCheck={false} maxLength={120} required/></Label>
            </>}
          <div className="password-wrap">
            <Label title="Password" hint={mode === 'activate' ? 'Use at least 10 characters.' : undefined}>
              <input name="password" type={visible ? 'text' : 'password'} autoComplete={mode === 'activate' ? 'new-password' : 'current-password'}
                minLength={mode === 'activate' ? 10 : undefined} maxLength={128} required/>
            </Label>
            <button type="button" className="icon-button password-toggle" onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
          </div>
          {mode === 'activate' && <Label title="Confirm password"><input name="confirmPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={128} required/></Label>}
          {mode==='login' && <label><input type="checkbox" name="remember"/> Keep me logged in</label>}
        </EditForm>
        {mode === 'login' ? <div className="first-time">
          <span>First time signing in?</span>
          <button className="text-button" type="button" onClick={() => { setMode('activate'); setVisible(false); }}>Activate account</button>
        </div> : <button className="text-button switch-login" type="button" onClick={() => {
          setMode('login'); setVisible(false);
        }}><ArrowLeft size={15}/> Back to sign-in</button>}
      </div>
      <footer className="entrance-footer"><LockKeyhole size={13} aria-hidden/> Private workspace</footer>
    </section>
    <div className="opening-cover" aria-hidden="true"><div className="jacket-face">
      <img src="/brand-mark.png" alt=""/><span>The Estate Journal</span>
    </div><div className="jacket-endpaper"/></div>
  </main>;
}
