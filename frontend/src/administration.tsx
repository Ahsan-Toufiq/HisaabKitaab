import { useState } from 'react';
import { KeyRound, Plus, ShieldCheck } from 'lucide-react';
import { save, useResource, type Ability, type Audit, type Lease, type Organization, type Page, type Staff } from './api';
import type { ScreenProps } from './properties';
import { CodeCard, Dialog, EditForm, Empty, Feedback, Label, PagedFooter, SearchField, useList, value } from './ui';

const abilities: { key: Ability; title: string }[] = [
  { key: 'billing', title: 'Enter monthly charges and expenses' },
  { key: 'payments', title: 'Record tenant payments' },
  { key: 'invoices', title: 'Download PDF statements' },
];

function PermissionFields({ defaults = [] }: { defaults?: Ability[] }) {
  return <div className="permissions" aria-label="Manager permissions">
    {abilities.map(({ key, title }) => <label key={key}><input type="checkbox" name="permission" value={key} defaultChecked={defaults.includes(key)}/>{title}</label>)}
  </div>;
}

export function Accounts({ session, revision, refresh, notify }: ScreenProps) {
  const platform = session.user.role === 'platform';
  const list = useList();
  const token = session.token;
  const resource = useResource<Page<Organization | Staff>>((platform ? '/organizations?' : '/users?') + list.params, token, revision);
  const [dialog, setDialog] = useState<'new' | 'code' | Organization | Staff>();
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'manager' | 'resident'>('manager');
  const close = () => { setDialog(undefined); setCode(''); };
  function invitation(result: { code: string }) { setCode(result.code); setDialog('code'); refresh(); }

  return <section className="wide-page">
    <div className="section-heading">
      <div><p className="eyebrow">{platform ? 'Platform administration' : 'Workspace administration'}</p>
        <h2>{platform ? 'Organizations' : 'Access & accounts'}</h2>
        <p>{platform ? 'Onboard and manage landlord workspaces.' : 'Invite managers and give residents private access to their statements.'}</p></div>
      <button className="button primary" onClick={() => { setMode('manager'); setDialog('new'); }}><Plus size={16}/>{platform ? 'New organization' : 'Invite user'}</button>
    </div>
    <SearchField value={list.search} change={list.setSearch} placeholder={platform ? 'Find an organization' : 'Find a user'}/>
    <Feedback {...resource} retry={refresh}/>
    {resource.data?.rows.length === 0 && <Empty title={platform ? 'No organizations found' : 'No matching accounts'}/>}
    <div className="data-list">
      {resource.data?.rows.map(row => <div className="data-row" key={row.id}>
        <div><strong>{row.name}</strong><small>{'slug' in row ? row.slug : row.login + ' · ' + row.role}</small></div>
        <span className={'status ' + (row.active ? 'settled' : 'draft')}>{row.active ? 'Enabled' : 'Disabled'}</span>
        {('slug' in row || row.role !== 'admin') && <button className="button small" onClick={() => setDialog(row)}>Manage</button>}
      </div>)}
    </div>
    <PagedFooter data={resource.data} list={list}/>
    {dialog === 'code' && <Dialog title="Activation code" close={close}><CodeCard code={code} close={close}/></Dialog>}
    {dialog === 'new' && <Dialog title={platform ? 'New organization' : 'Invite user'} close={close}>
      <EditForm label={platform ? 'Create organization' : 'Create invitation'} submit={async form => {
        const base = { name: value(form, 'name'), login: value(form, 'login') };
        if (platform) invitation(await save('/organizations', token, 'POST', { ...base, slug: value(form, 'slug'), adminName: value(form, 'admin') }));
        else invitation(await save('/users', token, 'POST', { ...base, role: mode,
          permissions: form.getAll('permission'), leaseId: value(form, 'lease') }));
      }}>
        <Label title={platform ? 'Organization name' : 'Full name'}><input name="name" maxLength={120} required/></Label>
        {platform ? <>
          <Label title="Workspace identifier" hint="Share this identifier with users for sign-in."><input name="slug" maxLength={50} pattern="[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]" required/></Label>
          <Label title="Landlord name"><input name="admin" maxLength={120} required/></Label>
        </> : <Label title="Role"><select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
          <option value="manager">Property manager</option><option value="resident">Resident</option>
        </select></Label>}
        <Label title={platform ? 'Landlord username or email' : 'Username or email'}><input name="login" maxLength={120} required/></Label>
        {!platform && (mode === 'resident' ? <LeasePicker token={token}/> : <PermissionFields/>)}
      </EditForm>
    </Dialog>}
    {dialog && typeof dialog === 'object' && <Dialog title={dialog.name} close={close}>
      <EditForm submit={async form => {
        const active = value(form, 'active') === 'yes';
        if ('slug' in dialog) await save('/organizations/' + dialog.id, token, 'PATCH', { active });
        else await save('/users/' + dialog.id, token, 'PATCH', { active, permissions: form.getAll('permission') });
        close(); refresh(); notify('Access settings saved.');
      }}>
        <Label title="Sign-in access"><select name="active" defaultValue={dialog.active ? 'yes' : 'no'}><option value="yes">Enabled</option><option value="no">Disabled</option></select></Label>
        {'role' in dialog && dialog.role === 'manager' && <PermissionFields defaults={dialog.permissions}/>}
      </EditForm>
      {dialog.active && !('slug' in dialog) && <div className="reset-code"><EditForm label="Issue fresh code" submit={async () => {
        invitation(await save('/users/' + dialog.id + '/invite', token, 'POST', {}));
      }}><p className="quiet"><KeyRound size={15}/> A fresh code replaces any outstanding invitation.</p></EditForm></div>}
    </Dialog>}
  </section>;
}

function LeasePicker({ token }: { token: string }) {
  const list = useList();
  const result = useResource<Page<Lease>>('/leases?' + list.params, token);
  return <div className="picker">
    <SearchField value={list.search} change={list.setSearch} placeholder="Search tenant leases"/>
    <Label title="Tenant lease"><select name="lease" required><option value="">Select a lease</option>
      {result.data?.rows.map(row => <option key={row.id} value={row.id}>{row.resident} · {row.property} · {row.label}</option>)}
    </select></Label><Feedback {...result}/><PagedFooter data={result.data} list={list}/>
  </div>;
}

const eventLabels: Record<string, string> = {
  'organization.created': 'Workspace opened', 'organization.status': 'Workspace access changed',
  'property.created': 'Property added', 'unit.created': 'Unit added', 'lease.created': 'Lease opened',
  'rent.scheduled': 'Rent change scheduled', 'lease.ended': 'Lease end date set',
  'charge.created': 'Recurring charge created', 'charge.ended': 'Charge end date set',
  'expense.entry_saved': 'Monthly variable charge saved', 'expenses.added': 'One-time expenses added',
  'ledger.payment': 'Payment recorded', 'ledger.adjustment': 'Balance adjusted',
  'user.invited': 'Account invited', 'user.updated': 'Account access changed', 'user.reinvited': 'New activation code issued',
};

export function AuditLog({ session, revision, refresh }: ScreenProps) {
  const list = useList();
  const result = useResource<Page<Audit>>('/audit?' + list.params, session.token, revision);
  return <section className="wide-page">
    <div className="section-heading"><div><p className="eyebrow">Workspace administration</p><h2>Activity log</h2>
      <p>Review who changed the ledger and when.</p></div></div>
    <Feedback {...result} retry={refresh}/>
    {result.data?.rows.length === 0 && <Empty title="No activity recorded"/>}
    <div className="data-list">
      {result.data?.rows.map(event => <details key={event.id} className="audit-event"><summary>
        <ShieldCheck size={17}/><div><strong>{eventLabels[event.action] ?? event.action}</strong>
        <small>{event.actor} · {new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.created_at))}</small></div>
      </summary><pre>{JSON.stringify(event.details, null, 2)}</pre></details>)}
    </div>
    <PagedFooter data={result.data} list={list}/>
  </section>;
}
