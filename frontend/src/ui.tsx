import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactNode, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { ApiError, type Invitation, type Page } from './api';

export function Brand() {
  return <span className="brand"><img src="/brand-mark.png" alt="" /><span>Hisaab Kitaab</span></span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><BookOpen aria-hidden size={25}/><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}

export function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="notice error" role="alert">{message}{retry && <button className="text-button" onClick={retry}>Retry</button>}</div>;
}

export function Feedback({ error, loading, retry }: { error?: ApiError; loading?: boolean; retry?: () => void }) {
  if (error) return <ErrorNotice message={error.message} retry={retry}/>;
  if (loading) return <p className="loading" role="status">Opening records<span>…</span></p>;
  return null;
}

export function PageNav({ page, more, change }: { page: number; more: boolean; change: (page: number) => void }) {
  if (page === 1 && !more) return null;
  return <nav className="pagination" aria-label="Pagination">
    <button className="icon-button" disabled={page === 1} onClick={() => change(page - 1)} aria-label="Previous page"><ChevronLeft size={17}/></button>
    <span>Page {page}</span>
    <button className="icon-button" disabled={!more} onClick={() => change(page + 1)} aria-label="Next page"><ChevronRight size={17}/></button>
  </nav>;
}

export function useList() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, change] = useState(1);
  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(search.trim()); change(1); }, 170);
    return () => window.clearTimeout(timer);
  }, [search]);
  return { search, setSearch, page, change, params: new URLSearchParams({ q: query, page: String(page) }).toString() };
}

export function SearchField({ value, change, placeholder }: { value: string; change: (value: string) => void; placeholder: string }) {
  return <label className="search"><Search size={17} aria-hidden/><input type="search" aria-label={placeholder} placeholder={placeholder}
    value={value} maxLength={120} onChange={event => change(event.target.value)}/></label>;
}

export function Label({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  const id = useId();
  const hintId = hint ? id + '-hint' : undefined;
  const control = isValidElement<{ id?: string; 'aria-describedby'?: string }>(children)
    ? cloneElement(children, { id, 'aria-describedby': hintId }) : children;
  return <div className="field">
    <label htmlFor={id}>{title}</label>{control}{hint && <small id={hintId}>{hint}</small>}
  </div>;
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const modal = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = modal.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  return <dialog ref={modal} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="dialog-heading"><h2 id={titleId}>{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={close}><X size={19}/></button></div>
    {children}
  </dialog>;
}

export const value = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
export function amount(form: FormData, key = 'amount') {
  const input = value(form, key);
  if (!/^-?\d{1,8}(\.\d{1,2})?$/.test(input)) throw new Error('Enter a PKR amount with up to two decimal places.');
  const [whole, fraction = ''] = input.replace('-', '').split('.');
  return (Number(whole) * 100 + Number(fraction.padEnd(2, '0'))) * (input.startsWith('-') ? -1 : 1);
}

export function MoneyField({ title = 'Amount (PKR)', initial, allowNegative = false, field = 'amount' }:
  { title?: string; initial?: string; allowNegative?: boolean; field?: string }) {
  return <Label title={title}><input autoComplete="off" name={field} inputMode={allowNegative ? 'text' : 'decimal'}
    pattern={allowNegative ? '-?[0-9]{1,8}(\\.[0-9]{1,2})?' : '[0-9]{1,8}(\\.[0-9]{1,2})?'} defaultValue={initial}
    placeholder="0.00" required/></Label>;
}

export function EditForm({ submit, children, label = 'Save', unavailable = false }: {
  submit: (form: FormData, key: string) => Promise<void>; children: ReactNode; label?: string; unavailable?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = useRef('');
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    if (!key.current) key.current = crypto.randomUUID();
    setBusy(true);
    setError('');
    try { await submit(form, key.current); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save.'); }
    finally { setBusy(false); }
  }
  return <form className="edit-form" onSubmit={onSubmit} onChange={() => { key.current = ''; }}>
    <fieldset disabled={busy}>{children}</fieldset>
    {error && <ErrorNotice message={error}/>}
    <button className="button primary" disabled={busy || unavailable}>{busy ? 'Working…' : label}<ArrowRight size={16}/></button>
  </form>;
}

export function BackButton({ click, label }: { click: () => void; label: string }) {
  return <button className="text-button back" onClick={click}><ArrowLeft size={15}/>{label}</button>;
}

export function CodeCard({ details, close }: { details: Invitation; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const { code, login, workspace } = details;
  const invitation = [
    'Open Hisaab Kitaab at ' + window.location.origin + ' and select Activate account.',
    workspace ? 'Workspace code: ' + workspace : '',
    'Username: ' + login,
    'One-time activation code: ' + code,
    'This code expires in 48 hours.',
  ].filter(Boolean).join('\n');
  return <div className="code-card">
    <p>Share these sign-in details privately. The one-time activation code expires in 48 hours.</p>
    {workspace && <Label title="Workspace code"><input readOnly value={workspace} onFocus={event => event.currentTarget.select()}/></Label>}
    <Label title="Username"><input readOnly value={login} onFocus={event => event.currentTarget.select()}/></Label>
    <Label title="Activation code"><input readOnly value={code} onFocus={event => event.currentTarget.select()}/></Label>
    <div className="button-row">
      <button className="button" onClick={async () => {
        try { await navigator.clipboard.writeText(invitation); setCopied(true); } catch { setCopied(false); }
      }}>
        {copied ? <><Check size={15}/> Copied</> : 'Copy invitation'}</button>
      <button className="button primary" onClick={close}>Done</button>
    </div>
  </div>;
}

export function PagedFooter<T>({ data, list }: { data?: Page<T>; list: ReturnType<typeof useList> }) {
  return <PageNav page={list.page} change={list.change} more={Boolean(data?.more)}/>;
}
