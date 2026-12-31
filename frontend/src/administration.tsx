import { useState } from 'react';
import { KeyRound, Plus, ShieldCheck } from 'lucide-react';
import { save, useResource, type Ability, type Audit, type Invitation, type Lease, type Organization, type Page, type Staff } from './api';
import { PdfDownload } from './pdf-download';
import type { ScreenProps } from './properties';
import { CodeCard, Dialog, EditForm, Empty, Feedback, Label, PagedFooter, SearchField, useList, value } from './ui';

const abilities: { key: Ability; title: string }[] = [
  { key: 'billing', title: 'Enter monthly charges and expenses' },
  { key: 'payments', title: 'Record tenant payments' },
  { key: 'ownerLedger', title: 'Manage owner ledger' },
  { key: 'deposits', title: 'View dashboard deposit history' },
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
  const [details, setDetails] = useState<Invitation>();
  const [mode, setMode] = useState<'manager' | 'resident'>('manager');
  const [deleting,setDeleting] = useState(false);
  const close = () => { setDeleting(false); setDialog(undefined); setDetails(undefined); };
  function invitation(result: Invitation) { setDetails(result); setDialog('code'); refresh(); }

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
        <div><strong>{row.name}</strong><small>{'slug' in row ? 'Landlord workspace' : row.login + ' · ' + row.role}</small></div>
        <span className={'status ' + (row.active ? 'settled' : 'draft')}>{row.active ? 'Enabled' : 'Disabled'}</span>
        {('slug' in row || row.role !== 'admin') && <button className="button small" onClick={() => setDialog(row)}>Manage</button>}
      </div>)}
    </div>
    <PagedFooter data={resource.data} list={list}/>
    {dialog === 'code' && details && <Dialog title="Sign-in invitation" close={close}><CodeCard details={details} close={close}/></Dialog>}
    {dialog === 'new' && <Dialog title={platform ? 'New organization' : 'Invite user'} close={close}>
      <EditForm label={platform ? 'Create organization' : 'Create invitation'} submit={async form => {
        const login = value(form, 'login').toLowerCase();
        const name = value(form, 'name');
        if (platform) {
          invitation(await save<Invitation>('/organizations', token, 'POST', {
            name: name || undefined, login, adminName: value(form, 'admin'),
          }));
        } else {
          const result = await save<{ code: string }>('/users', token, 'POST', {
            name, login, role: mode, permissions: form.getAll('permission'), leaseId: value(form, 'lease'),
          });
          invitation({ ...result, login, workspace: session.user.workspace });
        }
      }}>
        {platform ? <>
          <Label title="Landlord name"><input name="admin" maxLength={120} required/></Label>
          <Label title="Organization name (optional)" hint="If left blank, the workspace uses the landlord’s name.">
            <input name="name" maxLength={120}/>
          </Label>
        </> : <>
          <Label title="Full name"><input name="name" maxLength={120} required/></Label>
          <Label title="Role"><select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
            <option value="manager">Property manager</option><option value="resident">Resident</option>
          </select></Label>
        </>}
        <Label title={platform ? 'Landlord username' : 'Username'}
          hint="Choose a unique username. Start with a letter or number. Use at least 2 characters, with letters, numbers, periods, underscores, or hyphens.">
          <input name="login" minLength={2} maxLength={120} autoCapitalize="none" spellCheck={false} required/>
        </Label>
        {!platform && (mode === 'resident' ? <LeasePicker token={token}/> : <PermissionFields/>)}
      </EditForm>
    </Dialog>}
    {dialog && typeof dialog === 'object' && !deleting && <Dialog title={dialog.name} close={close}>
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
        const result = await save<{ code: string }>('/users/' + dialog.id + '/invite', token, 'POST', {});
        invitation({ ...result, login: dialog.login, workspace: session.user.workspace });
      }}><p className="quiet"><KeyRound size={15}/> A fresh code replaces any outstanding invitation.</p></EditForm></div>}
      {'role' in dialog && ['manager','resident'].includes(dialog.role) && <div className="reset-code"><button className="button account-delete" onClick={()=>setDeleting(true)}>Delete user</button></div>}
    </Dialog>}
    {deleting && dialog && typeof dialog==='object' && 'role' in dialog && <Dialog title="Delete user?" close={close}>
      <EditForm label="Delete user" submit={async()=>{
        await save('/users/'+dialog.id,token,'DELETE',{});
        close();refresh();notify('User deleted.');
      }}>
        <p>Delete access for <strong>{dialog.name}</strong> ({dialog.login})? This permanently ends their sign-in access and cancels outstanding invitations. Past activity and tenant records are preserved.</p>
        <button className="button" type="button" onClick={()=>setDeleting(false)}>Cancel</button>
      </EditForm>
    </Dialog>}
  </section>;
}

function LeasePicker({ token }: { token: string }) {
  const list = useList();
  const [fields,setFields]=useState({place:'',flat:'',tenant:''});
  const result = useResource<Page<Lease>>('/leases?' + list.params+'&'+new URLSearchParams(fields), token);
  return <div className="picker">
    <div className="filter-fields">{([["place","Property"],["flat","Flat or unit"],["tenant","Tenant name"]] as const).map(([k,title])=><Label key={k} title={title}><input maxLength={120} value={fields[k]} onChange={e=>{setFields({...fields,[k]:e.target.value});list.change(1)}}/></Label>)}</div>
    <Label title="Tenant lease"><select name="lease" required><option value="">Select a lease</option>
      {result.data?.rows.map(row => <option key={row.id} value={row.id}>{row.resident} · {row.property} · {row.label}</option>)}
    </select></Label><Feedback {...result}/><PagedFooter data={result.data} list={list}/>
  </div>;
}

const eventLabels: Record<string, string> = {
  'user.deleted':'User deleted',
  'utility.rule_created':'Monthly utility rule created','utility.rule_revised':'Monthly utility split revised','utility.schedule_updated':'Monthly schedule updated',
  'identity.saved':'CNIC copy saved','identity.removed':'CNIC copy removed','identity.downloaded':'CNIC copy downloaded',
  'deposit.received':'Security deposit received','deposit.returned':'Security deposit returned',
  'shared_bill.cancelled': 'Shared expense cancelled', 'shared_bill.posted': 'Shared bill posted', 'shared_bill.revised': 'Shared bill revised',
  'supplier.payment_recorded': 'Supplier payment recorded', 'supplier.payment_reversed': 'Supplier payment reversed',
  'property.updated': 'Property edited', 'unit.updated': 'Unit edited', 'lease.updated': 'Lease details edited',
  'invoice.issued': 'Statement PDF issued', 'invoice.note_updated': 'Statement note changed',
  'samples.added': 'Sample properties and ledgers added',
  'organization.created': 'Workspace opened', 'organization.status': 'Workspace access changed',
  'property.created': 'Property added', 'unit.created': 'Unit added', 'lease.created': 'Lease opened',
  'rent.scheduled': 'Rent change scheduled', 'lease.ended': 'Lease end date set',
  'charge.created': 'Recurring charge created', 'charge.ended': 'Charge end date set',
  'expense.entry_saved': 'Monthly variable charge saved', 'expenses.added': 'One-time expenses added',
  'ledger.payment': 'Payment recorded', 'ledger.adjustment': 'Balance adjusted',
  'workspace.exported': 'Workspace data exported',
  'user.invited': 'Account invited', 'user.updated': 'Account access changed', 'user.reinvited': 'New activation code issued',
};

function ArchivedInvoice({ event, token }: { event: Audit; token: string }) {
  const { documentId, month, resident, unit, provisional } = event.details;
  return <div><p>{String(resident)} · Unit {String(unit)} · {String(month)}{provisional === true && ' · Provisional'}</p>
    <PdfDownload path={'/documents/' + documentId} token={token} label="Download issued PDF"
      filename={'estate-journal-' + month + '-' + documentId + '.pdf'}/></div>;
}

export function AuditLog({ session, revision, refresh }: ScreenProps) {
  const list = useList();
  const [fields,setFields]=useState({tenant:'',action:'',month:'',year:''});
  const query=new URLSearchParams(Object.entries(fields).filter(([,v])=>v));
  const [documents,setDocuments]=useState(false);
  const result = useResource<Page<Audit>>('/audit?' + list.params + '&show='+(documents?'documents':'all')+'&'+query, session.token, revision);
  const years = useResource<number[]>('/audit/years', session.token, revision);
  function update(field:keyof typeof fields, input:string) {
    setFields(previous=>({...previous,[field]:input}));
    list.change(1);
  }
  return <section className="wide-page">
    <div className="section-heading"><div><p className="eyebrow">Workspace administration</p><h2>Activity log</h2>
      <p>Review who changed the ledger and when.</p></div></div>
    <div className="button-row"><SearchField value={list.search} change={list.setSearch} placeholder="Find an action, tenant, unit or month"/><label className="check"><input type="checkbox" checked={documents} onChange={e=>{setDocuments(e.target.checked);list.change(1);}}/> Issued documents only</label></div>
    <details className="ledger-filters"><summary>Filter activity</summary>
      <div className="filter-fields">
        <Label title="Tenant name"><input maxLength={120} value={fields.tenant} onChange={e=>update('tenant',e.target.value)}/></Label>
        <Label title="Action"><input maxLength={120} placeholder="e.g. deposit" value={fields.action} onChange={e=>update('action',e.target.value)}/></Label>
        <Label title="Calendar month"><select value={fields.month} onChange={e=>update('month',e.target.value)}>
          <option value="">All months</option>{Array.from({length:12},(_,i)=><option key={i} value={i+1}>{new Date(2020,i,1).toLocaleString('en',{month:'long'})}</option>)}
        </select></Label>
        <Label title="Calendar year"><select value={fields.year} onChange={e=>update('year',e.target.value)}>
          <option value="">All years</option>{years.data?.map(year=><option key={year} value={year}>{year}</option>)}
        </select></Label><Feedback error={years.error}/>
      </div>
    </details>
    <Feedback {...result} retry={refresh}/>
    {result.data?.rows.length === 0 && <Empty title="No matching activity"/>}
    <div className="data-list">
      {result.data?.rows.map(event => <details key={event.id} className="audit-event"><summary>
        <ShieldCheck size={17}/><div><strong>{eventLabels[event.action] ?? event.action}</strong>
        <small>{event.actor} · {new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.created_at))}</small></div>
      </summary>{event.action === 'invoice.issued' ? <ArchivedInvoice event={event} token={session.token}/>
        : <pre>{JSON.stringify(event.details, null, 2)}</pre>}</details>)}
    </div>
    <PagedFooter data={result.data} list={list}/>
  </section>;
}
