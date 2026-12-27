import type {BillingTarget} from './api';
import {openingBalanceSources} from './balance-trace';
import {DepartureFields} from './lease-fields';
import { TenancyFinance } from './tenancy-finance';
import { emptyFilters, LedgerFilters } from './ledger-filters';
import { useState } from 'react';
import { ArrowUpRight, CircleDollarSign, Plus, ReceiptText } from 'lucide-react';
import { can, initials, money, monthLabel, save, today, useResource, type Lease, type Ledger, type Page, type Session } from './api';
import { PdfDownload } from './pdf-download';
import { amount, BackButton, Dialog, EditForm, Empty, Feedback, Label, MoneyField,
  PagedFooter, SearchField, useList, value } from './ui';

const statuses = {
  draft: 'Pending entries', credit: 'In credit', settled: 'Paid', partial: 'Partial payment', carried: 'Carried forward', due: 'Payment due',
};

type Action = 'payment' | 'expenses' | 'adjustment' | 'rent' | 'end' | 'note';
const actionTitle: Record<Action, string> = {
  note: 'Statement note', payment: 'Record payment', expenses: 'Additional charges and refunds', adjustment: 'Adjust balance', rent: 'Schedule rent change', end: 'Move tenant out',
};

export function Ledgers({ initialLease,openEntry,session, month, setMonth, revision, refresh, notify }: {
  initialLease?:string;openEntry:(target:BillingTarget)=>void;session: Session; month: string; setMonth: (period: string) => void; revision: number;
  refresh: () => void; notify: (message: string) => void;
}) {
  const resident = session.user.role === 'resident';
  const list = useList();
  const [filters, setFilters] = useState(emptyFilters);
  const { property, unit, tenant, status, overdue } = filters;
  const filtered = !!(list.search || property || tenant || status !== 'all' || overdue);
  const query=new URLSearchParams(list.params);
  query.set('month',month);query.set('status',status);query.set('tenant',tenant);query.set('overdue',overdue?'yes':'no');
  if(property)query.set('property',property);if(unit)query.set('unit',unit);
  const leases=useResource<Page<Lease>&{totalDue:number;count:number}>(resident?null:'/collections?'+query,session.token,revision);
  function resetPage(){list.change(1);choose(undefined);}
  const [chosen, choose] = useState<string|undefined>(initialLease);
  const [mobileOpen, setMobileOpen] = useState(Boolean(initialLease));
  const active = resident ? session.user.lease_id : chosen ?? leases.data?.rows[0]?.id;
  return <div className={'ledger-layout' + (resident ? ' resident-layout' : '') + (mobileOpen ? ' mobile-detail' : '')}>
    {!resident && <aside className="ledger-index">
      <div className="index-title"><p className="eyebrow">Tenant index</p><h2>Ledgers</h2></div>
      <SearchField value={list.search} change={next => { list.setSearch(next); choose(undefined); }} placeholder="Find a tenant or unit"/>
      <LedgerFilters filters={filters} change={next => { setFilters(next); resetPage(); }} token={session.token} revision={revision}/>
      {leases.data && <p className="quiet">{leases.data.count} ledgers · Outstanding PKR {money(leases.data.totalDue)}</p>}
      <Feedback {...leases} retry={refresh}/>
      {leases.data?.rows.length === 0 && <Empty title={filtered ? 'No matching tenants' : 'No tenant ledgers yet'}>
        {filtered ? 'Try another name or change the filters.' : 'Add a property, unit, and lease to open your first ledger.'}</Empty>}
      <div className="tenant-list">
        {leases.data?.rows.map(lease => <button key={lease.id} className={'tenant-row' + (active === lease.id ? ' selected' : '')}
          aria-pressed={active === lease.id} onClick={() => {
            choose(lease.id); setMobileOpen(true);
            if (month < lease.start_month.slice(0, 7)) setMonth(lease.start_month.slice(0, 7));
          }}>
          <span className="avatar">{initials(lease.resident)}</span>
          <span className="tenant-label"><strong>{lease.resident}</strong><small>{lease.property} · {lease.label}</small></span>
          <ArrowUpRight size={16} aria-hidden/>
        </button>)}
      </div>
      <PagedFooter data={leases.data} list={list}/>
    </aside>}
    <section className="statement-page" aria-label="Tenant statement">
      {!resident && <div className="mobile-back"><BackButton click={() => setMobileOpen(false)} label="Tenant index"/></div>}
      {active ? <StatementPage openEntry={openEntry} key={active} session={session} id={active} month={month} setMonth={setMonth}
        revision={revision} refresh={refresh} notify={notify}/>
        : !leases.loading && <Empty title="Select a tenant ledger">Statements and payment activity appear here.</Empty>}
    </section>
  </div>;
}

function StatementPage({ openEntry,session, id, month, setMonth, revision, refresh, notify }: {
  openEntry:(target:BillingTarget)=>void;session: Session; id: string; month: string; setMonth: (value: string) => void;
  revision: number; refresh: () => void; notify: (message: string) => void;
}) {
  const result = useResource<Ledger>('/leases/' + id + '/ledger?month=' + encodeURIComponent(month), session.token, revision);
  const [action, setAction] = useState<Action>();
  const [count, setCount] = useState(1);
  const { user } = session;
  if (!result.data) return <Feedback {...result} retry={refresh}/>;
  const { lease, current, history, note, dueDate, paymentInstructions, overdue, statementMonths } = result.data;
  const months = [...new Set([month, ...(statementMonths ?? history.map(row => row.month))])].sort().reverse();
  const trace=openingBalanceSources(history.slice(1));
  const pending = current.status === 'draft';
  const showPdf = can(user, 'invoices') || user.role === 'resident';
  const activeLease = !lease.end_month || month <= lease.end_month.slice(0, 7);
  return <>
    <header className="statement-heading">
      <div><div className="eyebrow">{lease.property} <span>·</span> Unit {lease.label}</div><h2>{lease.resident}</h2>
        <p>{monthLabel(month)} statement{dueDate && <> · Due <time dateTime={dueDate}>{new Intl.DateTimeFormat('en-GB',
          { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(dueDate + 'T00:00:00Z'))}</time></>}</p></div>
      <span className={'status ' + (overdue ? 'overdue' : current.status)}>{overdue ? 'Overdue · ' : ''}{pending?'Pending entries':result.data.stamp?.label??statuses[current.status]}</span>
    </header>
    <div className="statement-period">
      <Label title="Statement month"><select value={month} onChange={event => setMonth(event.target.value)}>
        {months.map(period => <option value={period} key={period}>{monthLabel(period)}</option>)}
      </select></Label>
    </div>
    <div className="summary-grid">
      <div><span>{current.opening < 0 ? 'Prior amount due' : current.opening > 0 ? 'Credit carried forward' : 'Opening balance'}</span><strong>{money(Math.abs(current.opening))}</strong></div>
      <div><span>New charges</span><strong>{money(current.charges)}</strong></div>
      <div><span>Payments</span><strong>{money(current.paid)}</strong></div>
      {!!current.supplierCredits && <div><span>Paid to suppliers</span><strong>{money(current.supplierCredits)}</strong></div>}
      <div className="balance"><span>{current.balance > 0 ? 'Credit balance' : 'Amount due'} · PKR</span><strong>{money(Math.abs(current.balance))}</strong></div>
    </div>
    {history.length > 1 && <details className="balance-history"><summary>How the opening balance was calculated</summary>
      {trace.length ? <>
        <p>{current.opening<0?'Outstanding from':'Credit from'} {monthLabel(trace[0].month)}{trace.length>1 && ' through '+monthLabel(trace[trace.length-1].month)}.</p>
        {trace.map(row=><button key={row.month} className="statement-row trace-month" onClick={()=>setMonth(row.month)}>
          <span>{monthLabel(row.month)}</span><strong>PKR {money(Math.abs(row.amount))} ↗</strong></button>)}
      </> : <p>The previous month closed with a zero balance.</p>}
    </details>}
    {user.role === 'resident' && <TenancyFinance readOnly id={id} token={session.token} revision={revision} refresh={refresh}/>}
    <div className="button-row statement-actions">
      {can(user, 'payments') && <button className="button primary" onClick={() => setAction('payment')}><CircleDollarSign size={17}/> Record payment</button>}
      {can(user, 'billing') && activeLease && <button className="button" onClick={() => { setCount(1); setAction('expenses'); }}><Plus size={16}/> Charge or refund</button>}
      {showPdf && <PdfDownload key={id + month + revision} path={'/leases/' + id + '/invoice?month=' + month} token={session.token}
        filename={'hisaab-kitaab-' + month + '.pdf'} label="Download PDF" issue/>}
    </div>
    {pending && <div className="notice">
      <div>The PDF shows recorded entries and marks these totals as provisional.</div>
      {current.missing.length>0 && <ul>{current.awaiting?.length?current.awaiting.map(e=><li key={e.kind+e.id}>{can(user,'billing') && user.role!=='resident'?<button className="text-button" onClick={()=>openEntry({...e,property:lease.property,propertyId:lease.property_id,leaseId:id})}>Awaiting {e.title} ↗</button>:'Awaiting '+e.title}</li>):current.missing.map((t,i)=><li key={i}>Awaiting {t}</li>)}</ul>}
      {current.earlierMissing > 0 && <div>{current.earlierMissing} outstanding {current.earlierMissing === 1 ? 'entry affects' : 'entries affect'} the opening balance.</div>}
      {Boolean(current.earlierMissing) && <details><summary>Months with missing entries</summary>{result.data.pendingMonths?.filter(p=>p.month<month).map(p=><div key={p.month}><button className="text-button" onClick={()=>setMonth(p.month)}>{monthLabel(p.month)}</button><ul>{p.awaiting?.map(e=><li key={e.kind+e.id}>{can(user,'billing') && user.role!=='resident'?<button className="text-button" onClick={()=>openEntry({...e,property:lease.property,propertyId:lease.property_id,leaseId:id})}>{e.title} ↗</button>:e.title}</li>)}</ul></div>)}</details>}
    </div>}
    <div className="line-section">
      <h3><ReceiptText size={17}/> Itemized charges <span>PKR</span></h3>
      {current.items.length ? current.items.map((line, index) => <div className="statement-row" key={index}>
        <span>{line.title}{line.kind==='refund' && <small>Tenant refund</small>}{line.kind === 'shared' && <small>Shared expense</small>}</span><strong>{money(line.amount)}</strong>
      </div>) : <p className="quiet">No new charges in this period.</p>}
    </div>
    <div className="line-section">
      <h3>Payments and adjustments <span>PKR</span></h3>
      {current.activity.length > 0 ? current.activity.map((row, index) => <div className="statement-row" key={index}>
        <span>{row.kind==='deposit_credit'?'Held deposit applied':row.kind==='deposit_payment'?'Deposit received':row.kind === 'payment' ? 'Payment received' : row.kind === 'supplier_credit' ? 'Paid directly to supplier' : 'Balance adjustment'}
          <small>{[row.received_on, row.note].filter(Boolean).join(' · ')}</small></span><strong>{money(row.amount)}</strong>
      </div>) : <p className="quiet">No payment activity this month.</p>}
    </div>
    {paymentInstructions && <section className="line-section">
      <h3>Payment instructions</h3>
      <p className="bill-note">{paymentInstructions}</p>
    </section>}
    {(note || can(user, 'billing')) && <section className="line-section">
      <h3>Statement note</h3>
      {note && <p className="bill-note" style={{ color: note.color }}>{note.body}</p>}
      {can(user, 'billing') && <button className="button small" onClick={() => setAction('note')}>{note ? 'Edit note' : 'Add note'}</button>}
    </section>}
    {user.role === 'admin' && <details className="lease-options">
      <summary>Lease settings</summary>
      <div className="button-row">
        <button className="button" onClick={() => setAction('rent')} disabled={!activeLease}>Schedule rent</button>
        <button className="button" onClick={() => setAction('adjustment')}>Adjust balance</button>
        <button className="button" onClick={() => setAction('end')}>Move tenant out</button>
      </div>
    </details>}
    {action && <Dialog title={actionTitle[action]} close={() => setAction(undefined)}>
      <EditForm submit={async (form, key) => {
        const path = '/leases/' + id;
        if (action === 'note') {
          await save(path + '/note', session.token, 'PUT', { month, body: value(form, 'body'), color: value(form, 'color') });
        } else if (action === 'expenses') {
          const items = Array.from({ length: count }, (_, index) => ({ title: value(form, 'title-' + index), credit:value(form,'effect-'+index)==='refund',amount: amount(form, 'amount-' + index) }));
          await save(path + '/expenses', session.token, 'POST', { month, items }, key);
        } else if (action === 'payment') {
          await save(path + '/payment', session.token, 'POST', { month, amount: amount(form), receivedOn: value(form, 'received'), method:value(form,'method'), note: value(form, 'note') }, key);
        } else if (action === 'adjustment') {
          await save(path + '/adjustment', session.token, 'POST', { month, amount: amount(form)*(value(form,'effect')==='increase'?-1:1), note: value(form, 'note') }, key);
        } else if (action === 'rent') {
          await save(path + '/rent', session.token, 'POST', { month: value(form, 'effective'), amount: amount(form) });
        } else {
          await save(path, session.token, 'PATCH', { end: value(form, 'end'),moveOut:value(form,'moveOut'),utilities:value(form,'utilities') });
        }
        setAction(undefined); refresh(); notify('Ledger updated.');
      }}>
        {action === 'note' ? <>
          <Label title={'Note for ' + monthLabel(month)} hint="Appears on this month’s statement and PDF. Clear the text to remove it.">
            <textarea name="body" defaultValue={note?.body ?? ''} rows={4} maxLength={500}/></Label>
          <Label title="Text colour"><input type="color" name="color" defaultValue={note?.color ?? '#253650'}/></Label>
        </> : action === 'expenses' ? <>
          <p className="quiet">{monthLabel(month)} · {lease.resident}</p>
          {Array.from({ length: count }, (_, index) => <div className="field-pair" key={index}>
            <Label title="Entry type"><select name={'effect-'+index}><option value="charge">Additional charge</option><option value="refund">Refund · reduce bill</option></select></Label>
            <Label title="Description"><input name={'title-' + index} maxLength={120} required/></Label>
            <MoneyField field={'amount-' + index}/>
          </div>)}
          <button type="button" className="text-button" disabled={count >= 30} onClick={() => setCount(count + 1)}><Plus size={15}/> Add another charge</button>
        </> : <>
          {(action === 'payment' || action === 'adjustment') && <p className="quiet">{monthLabel(month)} · {lease.resident}</p>}
          {action === 'rent' && <Label title="Effective month">
            <input type="month" name="effective" defaultValue={month} min={lease.start_month.slice(0, 7)} max={lease.end_month?.slice(0, 7)} required/>
          </Label>}
          {action==='end' && <DepartureFields month={month} start={lease.start_month}/>}
          {action==='adjustment' && <Label title="Effect on tenant bill"><select name="effect"><option value="reduce">Reduce amount owed</option><option value="increase">Increase amount owed</option></select></Label>}
          {action!=='end' && <MoneyField/>}
          {action==='payment' && <Label title="Payment method"><select name="method"><option value="">Unspecified</option><option>Cash</option><option>Bank</option><option>Cheque</option><option>Other</option></select></Label>}
          {action === 'payment' && <Label title="Date received"><input type="date" name="received" defaultValue={today()} required/></Label>}
          {(action === 'payment' || action === 'adjustment') && <Label title={action === 'adjustment' ? 'Reason' : 'Reference or note'}
            >
            <textarea name="note" maxLength={500} required={action === 'adjustment'}/>
          </Label>}
        </>}
      </EditForm>
    </Dialog>}
  </>;
}
