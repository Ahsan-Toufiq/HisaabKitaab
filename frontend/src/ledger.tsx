import {OwnerLedger} from './owner-ledger';
import {PendingEntries} from './pending-entry';
import {openingBalanceSources} from './balance-trace';
import {DepartureFields} from './lease-fields';
import { TenancyFinance } from './tenancy-finance';
import { emptyFilters, LedgerFilters } from './ledger-filters';
import { useEffect, useState } from 'react';
import { ArrowUpRight, CircleDollarSign, Plus, ReceiptText } from 'lucide-react';
import { can, initials, money, monthLabel, save, today, useResource, type Lease, type Ledger, type Page, type Session } from './api';
import { PdfDownload } from './pdf-download';
import { amount, BackButton, Dialog, EditForm, Empty, Feedback, Label, MoneyField,
  PagedFooter, SearchField, useList, value } from './ui';

const statuses = {
  draft: 'Pending entries', credit: 'Overpaid', settled: 'Paid', partial: 'Partial payment', carried: 'Carried forward', due: 'Payment due',
};

type Action = 'payment' | 'expenses' | 'adjustment' | 'end' | 'note';
const actionTitle: Record<Action, string> = {
  note: 'Statement note', payment: 'Record payment', expenses: 'Additional charges and refunds', adjustment: 'Adjust balance', end: 'Move tenant out',
};

type LedgerProps = {
  selectedLease?: string;
  selectLease: (id?: string, month?: string) => void;
  owner: boolean;
  setOwner: (value: boolean) => void;
  session: Session;
  month: string;
  setMonth: (period: string) => void;
  revision: number;
  refresh: () => void;
  notify: (message: string) => void;
};

export function Ledgers(props: LedgerProps) {
  const {session, owner, setOwner} = props;
  const resident = session.user.role === 'resident';
  const allowed = !resident && can(session.user,'ownerLedger');
  const showOwner = owner && allowed;
  const [visitedTenant, setVisitedTenant] = useState(!showOwner);
  useEffect(() => { if (!showOwner) setVisitedTenant(true); }, [showOwner]);
  return <>
    {!resident && <header className="ledger-switch"><h2>Ledgers</h2>
      {allowed && <div role="group" aria-label="Ledger type">
        <button aria-pressed={!showOwner} onClick={()=>setOwner(false)}>Tenant</button>
        <button aria-pressed={showOwner} onClick={()=>setOwner(true)}>Owner</button>
      </div>}
    </header>}
    {showOwner && <OwnerLedger token={session.token}/>}
    {(!showOwner || visitedTenant) && <div hidden={showOwner}><TenantLedgers {...props}/></div>}
  </>;
}

function TenantLedgers({selectedLease, selectLease, session, month, setMonth, revision, refresh, notify}: LedgerProps) {
  const resident = session.user.role === 'resident';
  const list = useList();
  const [filters, setFilters] = useState(emptyFilters);
  const { property, unit, tenant, status, overdue, tenancy } = filters;
  const filtered = !!(list.search || property || tenant || status !== 'all' || overdue || tenancy !== 'current');
  const query=new URLSearchParams(list.params);
  query.set('tenancy',tenancy);query.set('month',month);query.set('status',status);query.set('tenant',tenant);query.set('overdue',overdue?'yes':'no');
  if(property)query.set('property',property);if(unit)query.set('unit',unit);
  const leases=useResource<Page<Lease & {former:boolean}>&{totalDue:number;count:number}>(resident?null:'/collections?'+query,session.token,revision);
  function resetPage(){list.change(1);choose(undefined);}
  const chosen = selectedLease, choose = selectLease;
  const mobileOpen = Boolean(chosen);
  const active = resident ? session.user.lease_id : chosen ?? leases.data?.rows[0]?.id;
  return <div className={'ledger-layout'  + (resident ? ' resident-layout' : '') + (mobileOpen ? ' mobile-detail' : '')}>
    {!resident && <aside className="ledger-index">

      <SearchField value={list.search} change={next => { list.setSearch(next); choose(undefined); }} placeholder="Find a tenant or unit"/>
      <LedgerFilters filters={filters} change={next => { setFilters(next); resetPage(); }} token={session.token} revision={revision}/>
      {leases.data && <p className="quiet">{leases.data.count} ledgers · Outstanding PKR {money(leases.data.totalDue)}</p>}
      <Feedback {...leases} retry={refresh}/>
      {leases.data?.rows.length === 0 && <Empty title={filtered ? 'No matching tenants' : 'No tenant ledgers for this selection'}>
        {filtered ? 'Try another name or change the filters.' : 'Try another billing month or review the ledger filters.'}</Empty>}
      <div className="tenant-list">
        {leases.data?.rows.map(lease => <button key={lease.id} className={'tenant-row' + (active === lease.id ? ' selected' : '')}
          aria-pressed={active === lease.id} onClick={() => {
            choose(lease.id, month < lease.start_month.slice(0, 7) ? lease.start_month.slice(0, 7) : month);
          }}>
          <span className="avatar">{initials(lease.resident)}</span>
          <span className="tenant-label"><strong>{lease.resident}</strong><small>{lease.property} · {lease.label}{lease.former && ' · Former tenant'}</small></span>
          <ArrowUpRight size={16} aria-hidden/>
        </button>)}
      </div>
      <PagedFooter data={leases.data} list={list}/>
    </aside>}
    <section className="statement-page" aria-label="Tenant statement">
      {!resident && <div className="mobile-back"><BackButton click={() => choose(undefined)} label="Tenant index"/></div>}
      {active ? <StatementPage key={active} session={session} id={active} month={month} setMonth={setMonth}
        revision={revision} refresh={refresh} notify={notify}/>
        : !leases.loading && <Empty title="Select a tenant ledger">Statements and payment activity appear here.</Empty>}
    </section>
  </div>;
}

function StatementPage({ session, id, month, setMonth, revision, refresh, notify }: {
  session: Session; id: string; month: string; setMonth: (value: string) => void;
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
  const payments = current.activity.filter(row => row.kind === 'payment' || row.kind === 'deposit_payment');
  const adjustments = current.activity.filter(row => row.kind !== 'payment' && row.kind !== 'deposit_payment');
  const invoiceAmount = current.charges - current.opening - current.supplierCredits - current.adjustments;
  const pending = current.status === 'draft';
  const showPdf = can(user, 'invoices') || user.role === 'resident';
  const displayOverdue = overdue && result.data.stamp?.label !== 'Paid';
  const activeLease = !lease.end_month || month <= lease.end_month.slice(0, 7);
  return <>
    <header className="statement-heading">
      <div><div className="eyebrow">{lease.property} <span>·</span> Unit {lease.label}</div><h2>{lease.resident}</h2>
        <p>{monthLabel(month)} statement{dueDate && <> · Due <time dateTime={dueDate}>{new Intl.DateTimeFormat('en-GB',
          { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(dueDate + 'T00:00:00Z'))}</time></>}</p></div>
      <span className={'status ' + (displayOverdue ? 'overdue' : result.data.stamp?.label === 'Paid' ? 'settled' : current.status)}>{displayOverdue ? 'Overdue · ' : ''}{pending?'Pending entries':result.data.stamp?.label??statuses[current.status]}</span>
    </header>
    <div className="statement-period">
      <Label title="Statement month"><select value={month} onChange={event => setMonth(event.target.value)}>
        {months.map(period => <option value={period} key={period}>{monthLabel(period)}</option>)}
      </select></Label>
    </div>
    <div className="summary-grid">
      <div><span>Opening Balance</span><strong>{money(-current.opening)}</strong></div>
      <div><span>New charges</span><strong>{money(current.charges)}</strong></div>
      <div><span>Payments</span><strong>{money(current.paid)}</strong></div>
      {!!current.supplierCredits && <div><span>Paid to suppliers</span><strong>{money(current.supplierCredits)}</strong></div>}
      <div className="balance"><span>Amount Due · PKR</span><strong>{money(-current.balance)}</strong></div>
    </div>
    {history.length > 1 && <details className="balance-history"><summary>How the opening balance was calculated</summary>
      {trace.length ? <>
        <p>Carried Forward from {monthLabel(trace[0].month)}{trace.length>1 && ' through '+monthLabel(trace[trace.length-1].month)}.</p>
        {trace.map(row=><button key={row.month} className="statement-row trace-month" onClick={()=>setMonth(row.month)}>
          <span>{monthLabel(row.month)}</span><strong>PKR {money(-row.amount)} ↗</strong></button>)}
      </> : <p>The previous month closed with a zero balance.</p>}
    </details>}
    {user.role === 'resident' && <TenancyFinance readOnly id={id} token={session.token} revision={revision} refresh={refresh}/>}
    <div className="button-row statement-actions">
      {can(user, 'payments') && <button data-guide="payment" className="button primary" onClick={() => setAction('payment')}><CircleDollarSign size={17}/> Record payment</button>}
      {can(user, 'billing') && activeLease && <button className="button" onClick={() => { setCount(1); setAction('expenses'); }}><Plus size={16}/> Charge or refund</button>}
      {showPdf && <PdfDownload key={id + month + revision} path={'/leases/' + id + '/invoice?month=' + month} token={session.token}
        filename={'rent-invoice-' + month + '.pdf'} label="Download PDF" issue/>}
    </div>
    <PendingEntries ledger={result.data} session={session} done={refresh}/>
    <div className="line-section">
      <h3><ReceiptText size={17}/> Rent and Adjustments <span>PKR</span></h3>
      {current.items.length ? current.items.map((line, index) => <div className="statement-row" key={index}>
        <span>{line.title}{line.kind==='refund' && <small>Tenant refund</small>}{line.kind === 'shared' && <small>Shared expense</small>}</span><strong>{money(line.amount)}</strong>
      </div>) : <p className="quiet">No new charges in this period.</p>}
      {adjustments.map((row,i)=><div className="statement-row" key={i}><span>{row.note || 'Balance adjustment'}</span><strong>{money(-row.amount)}</strong></div>)}
      <div className="statement-row"><strong>Invoice Amount</strong><strong>{money(invoiceAmount)}</strong></div>
    </div>
    <div className="line-section">
      <h3>Payments <span>PKR</span></h3>
      {payments.length > 0 ? payments.map((row, index) => <div className="statement-row" key={index}>
        <span>{row.kind === 'deposit_payment' ? 'Deposit received' : 'Payment received'}
          <small>{[row.received_on, row.note].filter(Boolean).join(' · ')}</small></span><strong>{money(row.amount)}</strong>
      </div>) : <p className="quiet">No payment activity this month.</p>}
      <div className="statement-row"><strong>Carried Forward</strong><strong>{money(-current.balance)}</strong></div>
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
