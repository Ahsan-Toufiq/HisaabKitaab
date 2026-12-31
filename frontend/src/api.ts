import { useEffect, useState } from 'react';

export type Ability = 'billing' | 'payments' | 'invoices' | 'deposits' | 'ownerLedger';
export type User = {
  id: string; name: string; login: string; role: 'platform' | 'admin' | 'manager' | 'resident';
  org_id: string | null; lease_id: string | null; organization: string | null; workspace: string | null; permissions: Ability[];
};
export type Session = { user: User; token: string };
export type SignInDetails = { workspace: string | null; login: string };
export type Invitation = SignInDetails & { code: string };
export type Page<T> = { rows: T[]; more: boolean };
export type Lease = { id: string; unit_id: string; resident: string; label: string; property: string; start_month: string; end_month: string | null };
export type Property = { id: string; name: string; address: string; dueDay: number | null; payableFrom: string; paymentInstructions: string };
export type Unit = { id: string; floor?: string; label: string };
export type Charge = {
  id: string; title: string; kind: 'fixed' | 'variable'; credit:boolean; property: string; amount: string | null;
  entered: string | null; reading: string | null; interval_months: number;
  start_month: string; end_month: string | null; target_count: number;
};
export type PendingEntry = {id:string;title:string;month:string;kind:"utility"|"variable"};
export type Statement = {
  month: string; opening: number; charges: number; paid: number; supplierCredits: number; adjustments: number; balance: number;
  status: 'draft' | 'credit' | 'settled' | 'partial' | 'carried' | 'due'; earlierMissing: number;
  items: { title: string; kind: string; amount: number }[];
  missing: string[];awaiting?:PendingEntry[];
  activity: { applications?:{month:string|null;amount:number}[]; kind: 'payment' | 'deposit_payment' | 'deposit_credit' | 'adjustment' | 'supplier_credit'; amount: number; note: string; received_on: string | null; created_at: string }[];
};
export type Ledger = {
  stamp:{label:string;date:string|null};overdue: boolean;
  pendingMonths?: {month:string;entries:string[];awaiting?:PendingEntry[]}[];
  statementMonths: string[];
  dueDate: string | null;
  paymentInstructions: string;
  note: { body: string; color: string } | null;
  lease: Lease & {property_id:string; address: string; organization: string };
  current: Statement;
  history: Omit<Statement, 'items' | 'missing' | 'activity'>[];
};
export type Organization = { id: string; name: string; slug: string; active: boolean };
export type Staff = Pick<User, 'id' | 'name' | 'login' | 'role' | 'permissions'> & { active: boolean };
export type Audit = { id: string; actor: string; action: string; created_at: string; details: Record<string, unknown> };

const base = (import.meta.env.VITE_HK_API_BASE || '/api/hk').replace(/\/$/, '');
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type WorkspaceTransport = (path:string, options:RequestInit, headers:Headers)=>Promise<Response>;
let localTransport:WorkspaceTransport|undefined;
// The public demo installs its document-local transport before mounting React.
// All requests, including unauthenticated health checks, stay in that worker.
export function installLocalWorkspaceTransport(transport:WorkspaceTransport) { localTransport=transport; }

export async function request(path: string, token?: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  const cookie=token?.startsWith('cookie:');
  const firstParty=cookie || path==='/login';
  if(cookie)headers.set('X-Estate-Context',token!);
  else if (token) headers.set('Authorization', 'Bearer ' + token);
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = localTransport ? await localTransport(path,options,headers) : await fetch((firstParty?'/api/hk':base) + path, { ...options, headers, credentials: firstParty?'same-origin':'omit', cache: 'no-store' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'Cannot reach the ledger. Check your connection and try again.');
  }
  if (response.status===401 && token) window.dispatchEvent(new CustomEvent('estate-session-ended',{detail:token}));
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    throw new ApiError(response.status, details?.error ?? 'The ledger could not complete that request.');
  }
  return response;
}

export async function api<T>(path: string, token?: string, options?: RequestInit): Promise<T> {
  const response = await request(path, token, options);
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}
export async function save<T>(path: string, token: string, method: string, body: unknown, key?: string) {
  return api<T>(path, token, {
    method, body: JSON.stringify(body), headers: key ? { 'Idempotency-Key': key } : undefined,
  });
}
export async function fetchPdf(path: string, token: string, method: 'POST' | 'GET', signal: AbortSignal) {
  const response=await request(path,token,{method,signal});
  const disposition=response.headers.get('Content-Disposition')??'';
  const encoded=/filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const filename=encoded?decodeURIComponent(encoded):/filename="([^"]+)"/i.exec(disposition)?.[1];
  return {blob:await response.blob(),filename};
}

export function useResource<T>(path: string | null, token: string, revision = 0) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: ApiError }>();
  const key = JSON.stringify([path, token]);
  useEffect(() => {
    if (!path) return;
    const control = new AbortController();
    api<T>(path, token, { signal: control.signal }).then(
      data => { if (!control.signal.aborted) setResult({ key, data }); },
      error => { if (!control.signal.aborted) setResult({ key, error }); },
    );
    return () => control.abort();
  }, [path, token, key, revision]);
  return { data: result?.key === key ? result.data : undefined, error: result?.key === key ? result.error : undefined,
    loading: Boolean(path && result?.key !== key) };
}

// The static frontend and invoice API deploy independently.
export function useInvoiceRevisionAvailable(enabled = true) {
  const health = useResource<{ version: string }>(enabled ? '/health' : null, '');
  const [major, minor, patch] = (health.data?.version ?? '').split('.').map(Number);
  return major > 0 || minor > 9 || (minor === 9 && patch >= 7);
}

export const can = (user: User, ability: Ability) => user.role === 'admin' || user.permissions.includes(ability);
export { money } from './money';
export const monthNow = () => new Intl.DateTimeFormat('sv-SE',
  { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).format(new Date());
export const today = () => new Intl.DateTimeFormat('sv-SE',
  { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const monthLabel = (period: string) => new Intl.DateTimeFormat('en', {
  month: 'long', year: 'numeric', timeZone: 'UTC',
}).format(new Date(period.slice(0, 7) + '-01T00:00:00Z'));
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

export async function identityFile(path:string,token:string,method:string,file?:File){
  const response=await request(path,token,{method,body:file,headers:file?{'Content-Type':file.type}:{}});
  if(method==='GET') return response.blob();
}
