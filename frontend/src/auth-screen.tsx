import { useState } from 'react';
import { ArrowLeft, ArrowUpRight, BookKey, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { save, type Session, type SignInDetails } from './api';
import { Brand, EditForm, Label, value } from './ui';

export function AuthScreen({ onSignIn, message }: { onSignIn: (session: Session) => void; message?: string }) {
  const [mode, setMode] = useState<'login' | 'activate'>('login');
  const [platform, setPlatform] = useState(false);
  const [visible, setVisible] = useState(false);
  const [activated, setActivated] = useState(false);
  const [details, setDetails] = useState<SignInDetails>();
  return <main className="entrance">
    <section className="entrance-art" aria-label="Hisaab Kitaab">
      <div className="cover-frame">
        <div className="cover-top"><span className="cover-rule"/><span lang="ur" dir="rtl">حساب کتاب</span><span className="cover-rule"/></div>
        <div className="cover-center">
          <div className="imprint"><img src="/brand-mark.png" alt=""/></div>
          <h1>Hisaab <span className="cover-title-line">Kitaab<b>.</b></span></h1>
          <div className="cover-caption">The property ledger</div>
        </div>
        <div className="cover-bottom"><span>Rent <i/> Utilities <i/> Balances</span><BookKey size={19} aria-hidden/></div>
      </div>
    </section>
    <section className="entrance-content">
      <header className="entrance-nav"><Brand/><button className="text-button activation" onClick={() => {
        setMode(mode === 'login' ? 'activate' : 'login'); setVisible(false);
      }}>{mode === 'login' ? 'Activate account' : 'Sign in'}<ArrowUpRight size={15}/></button></header>
      <div className="welcome" key={mode}>
        <span className="eyebrow"><span className="small-rule"/> {mode === 'login' ? 'Your workspace' : 'Account setup'}</span>
        <h2>{mode === 'login' ? 'Open your ledger' : 'Activate your account'}</h2>
        <p>{mode === 'login' ? 'Sign in to manage your property accounts or view your monthly statements.'
          : 'Enter the invitation code from your account administrator and choose a password.'}</p>
        {message && !activated && <div className="notice" role="status">{message}</div>}
        {activated && mode === 'login' && <div className="notice success" role="status">Account activated. You can sign in now.</div>}
        <EditForm label={mode === 'login' ? 'Sign in' : 'Activate account'} submit={async form => {
          if (mode === 'activate') {
            const signIn = await save<SignInDetails | undefined>('/activate', '', 'POST', {
              code: value(form, 'code'), password: form.get('password'), returnSignInDetails: true,
            });
            setDetails(signIn);
            if (signIn) setPlatform(signIn.workspace === null);
            setActivated(true); setMode('login'); setVisible(false);
          } else {
            onSignIn(await save<Session>('/login', '', 'POST', {
              workspace: platform ? '' : value(form, 'workspace'), login: value(form, 'login'), password: form.get('password'),
            }));
          }
        }}>
          {mode === 'activate' ? <Label title="Invitation code"><input name="code" autoComplete="one-time-code" minLength={43} maxLength={43} required/></Label>
            : <>
              {!platform && <Label title="Workspace code" hint="Use the code in your sign-in invitation. It identifies the landlord’s workspace.">
                <input name="workspace" defaultValue={details?.workspace ?? ''} placeholder="e.g. orchard-properties-a1b2c3d4"
                  autoCapitalize="none" spellCheck={false} maxLength={50} required/>
              </Label>}
              <Label title="Username"><input name="login" defaultValue={details?.login} autoComplete="username"
                autoCapitalize="none" spellCheck={false} maxLength={120} required/></Label>
            </>}
          <div className="password-wrap">
            <Label title="Password" hint={mode === 'activate' ? 'Use at least 12 characters.' : undefined}>
              <input name="password" type={visible ? 'text' : 'password'} autoComplete={mode === 'activate' ? 'new-password' : 'current-password'}
                minLength={mode === 'activate' ? 12 : undefined} maxLength={128} required/>
            </Label>
            <button type="button" className="icon-button password-toggle" onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
          </div>
        </EditForm>
        {mode === 'login' ? <button className="text-button switch-login" type="button" onClick={() => setPlatform(!platform)}>
          {platform ? 'Use a property workspace' : 'Platform administrator sign-in'}</button>
          : <button className="text-button switch-login" onClick={() => setMode('login')}><ArrowLeft size={15}/> Back to sign-in</button>}
      </div>
      <footer className="entrance-footer"><LockKeyhole size={13} aria-hidden/> Private workspace</footer>
    </section>
    <div className="opening-cover" aria-hidden="true"><img src="/brand-mark.png" alt=""/></div>
  </main>;
}
