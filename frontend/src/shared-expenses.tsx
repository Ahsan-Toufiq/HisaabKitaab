import {SupplierPayer} from './supplier-payer';
import { MonthlyReadings } from './monthly-readings';
import { useEffect,useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, Plus, ReceiptText } from 'lucide-react';
import { can, money, monthLabel, save, today, useResource, type Lease, type Page } from './api';
import { PropertyPicker, type ScreenProps } from './properties';
import {
  amount,
  Dialog,
  EditForm,
  Empty,
  Feedback,
  Label,
  MoneyField,
  PagedFooter,
  SearchField,
  useList,
  value,
} from './ui';
import {
  draftParts,
  newPart,
  nextMonth,
  prepareParts,
  scaled,
  type Bill,
  type Detail,
  type Share,
} from './shared-bill-model';
import { SplitEditor } from './shared-split-editor';
import './shared-expenses.css';

const readingDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

function ReadingDate({ value }: { value?: string }) {
  return value
    ? <time dateTime={value}>{readingDateFormat.format(new Date(value + 'T12:00:00Z'))}</time>
    : <span>Date not entered</span>;
}

type Editor = { kind: 'new' } | { kind: 'edit' | 'reuse'; bill: Detail };
const status = (bill: Bill) =>
  bill.cancelledReason
    ? 'Cancelled'
    : bill.paid === bill.managedTotal
      ? bill.managedTotal<bill.total ? 'Managed share settled' : 'Supplier paid'
      : bill.paid
        ? 'Partly paid'
        : 'Supplier unpaid';

function Shares({ rows }: { rows: Share[] }) {
  return (
    <div className="share-lines">
      {rows.map((row, i) => (
        <div className="statement-row" key={i}>
          <span>
            {row.recipient}
            <small>{row.component}</small>
          </span>
          <strong>{money(row.amount)}</strong>
        </div>
      ))}
    </div>
  );
}

export function BillEditor({
  mayPay=false,
  fresh = false,
  ruleId,
  editor,
  token,
  month,
  done,
}: {
  mayPay?:boolean;ruleId?: string;
  fresh?: boolean;
  editor: Editor;
  token: string;
  month: string;
  done: (id: string, month: string) => void;
}) {
  const source = editor.kind === 'new' ? undefined : editor.bill;
  const editing = editor.kind === 'edit';
  const [property, setProperty] = useState(source?.propertyId ?? '');
  const [period, setPeriod] = useState(
    source && !fresh && !editing && month <= source.month
      ? nextMonth(source.month)
      : editing
        ? source!.month
        : month,
  );
  const [coverage,setCoverage]=useState(editing ? source?.serviceStart ?? '' : '');
  const gap=source && !fresh && !editing && period>nextMonth(source.month);
  const [quick, setQuick] = useState(!fresh && editor.kind === 'reuse');
  const [occupiedOnly, setOccupiedOnly] = useState(source?.occupiedOnly ?? false);
  const [title, setTitle] = useState(source?.title ?? '');
  const [total, setTotal] = useState(source && editing ? (source.total / 100).toFixed(2) : '');
  const [parts, setParts] = useState(() =>
    source ? draftParts(source.parts, !editing, !fresh && (!!ruleId || period === nextMonth(source.month))) : [newPart()],
  );
  const [provider,setProvider]=useState(source?.provider??'');
  const paymentRow=()=>({payer:'',lease:'',amount:'',day:today(),id:crypto.randomUUID()});
  const [payments,setPayments]=useState(()=>[{...paymentRow(),payer:source?.payer??'',lease:source?.payerLease??''}]);
  const [preview, setPreview] = useState<{ shares: Share[]; confirmation: string }>();
  const body = () => {
    const billTotal = scaled(total, 2, 'supplier total');
    return {
      editingId: editing ? source!.id : undefined,
      occupiedOnly,
      propertyId: property,
      month: period, serviceStart:coverage || undefined,
      title: title.trim(),provider,
      total: billTotal,
      parts: prepareParts(parts, title, billTotal),
    };
  };
  if (preview)
    return (
      <EditForm
        label={editing ? 'Save revised bill' : 'Post shared expense'}
        submit={async (_form, key) => {
          const result = await save<{ id: string }>(
            editing ? '/shared-bills/' + source!.id : '/shared-bills',
            token,
            editing ? 'PUT' : 'POST',
            {
              ...body(),
              confirmation: preview.confirmation,
              payments: mayPay && !editing ? payments.filter(p=>p.payer).map(p=>({payer:p.payer,leaseId:p.lease||undefined,amount:scaled(p.amount,2,'payment amount'),paidOn:p.payer==='tenant'?undefined:p.day})):undefined,
              reuseVersion: editor.kind === 'reuse' && !fresh ? source!.version : undefined,
              ruleId: ruleId ?? (fresh ? source!.id : undefined),
              reuseFrom: !fresh && editor.kind === 'reuse' ? (source!.previousId ?? source!.id) : undefined,
              version: editing ? source!.version : undefined,
            },
            key,
          );
          done(result.id, period);
        }}
      >
        <button type="button" className="text-button" onClick={() => setPreview(undefined)}>
          <ArrowLeft size={15} /> Back to split
        </button>
        <div className="bill-cover">
          <p className="eyebrow">{monthLabel(period)}</p>
          <h3>{title}</h3>
          <span>Supplier total · PKR</span>
          <strong>{money(scaled(total, 2, 'amount'))}</strong>
        </div>
        <h3>Allocation preview</h3>
        {coverage && coverage!==period && <p>Service period · {monthLabel(coverage)} through {monthLabel(period)}</p>}
        <p>Managed portion · PKR {money(preview.shares.reduce((sum, row) => sum + row.amount, 0))}</p>
        <Shares rows={preview.shares} />
        {mayPay && !editing && <fieldset className="supplier-settlements"><legend>Supplier payments</legend>{payments.map(row=>{
          const patch=(changes:Partial<typeof row>)=>setPayments(all=>all.map(p=>p.id===row.id?{...p,...changes}:p));
          return <div key={row.id}><SupplierPayer property={property} token={token} payer={row.payer} lease={row.lease} set={(payer,lease)=>patch({payer,lease})}/>
          {row.payer && <div className="field-pair"><Label title="Paid (PKR)"><input required type="number" step=".01" min=".01" value={row.amount} onChange={e=>patch({amount:e.target.value})}/></Label>{row.payer !== 'tenant' && <Label title="Payment date"><input type="date" required max={today()} value={row.day} onChange={e=>patch({day:e.target.value})}/></Label>}</div>}</div>})}
          <button type="button" className="text-button" onClick={()=>setPayments([...payments,paymentRow()])}>Add another payer</button></fieldset>}
      </EditForm>
    );
  return (
    <EditForm
      key="entry"
      label="Review shares"
      unavailable={!property}
      submit={async () => {const result=await save<{shares:Share[];confirmation:string}>('/shared-bills/preview',token,'POST',body());setPreview(result);setPayments(prev=>prev.map((p,i)=>i===0&&!p.amount?{...p,amount:(result.shares.reduce((s,r)=>s+r.amount,0)/100).toFixed(2)}:p));}}
    >
      {source ? (
        <p className="eyebrow">{source.property}</p>
      ) : (
        <PropertyPicker
          token={token}
          current={property}
          change={(id) => {
            setProperty(id);
            setParts([newPart()]);
          }}
        />
      )}
      <Label title="Provider (optional)"><input value={provider} maxLength={120} onChange={e=>setProvider(e.target.value)}/></Label>
      <Label title="Expense name">
        <input
          required
          value={title}
          maxLength={120}
          placeholder="e.g. Building electricity"
          onChange={(e) => setTitle(e.target.value)}
        />
      </Label>
      <div className="field-pair">
        <Label title="Billing month">
          <input
            type="month"
            value={period}
            min={!fresh && editor.kind === 'reuse' ? nextMonth(source!.month) : '2000-01'}
            max="2099-12"
            required
            disabled={editing || fresh || !!ruleId}
            onChange={(e) => {
              setPeriod(e.target.value); setCoverage('');
              if (source && !editing)
                setParts(
                  parts.map((p) => ({
                    ...p,
                    meters: p.meters.map((m) => ({ ...m, opening: '', closing: '' })),
                  })),
                );
            }}
          />
        </Label>
        <Label title="Supplier total (PKR)">
          <input
            inputMode="decimal"
            required
            value={total}
            placeholder="0.00"
            onChange={(e) => setTotal(e.target.value)}
          />
        </Label>
      </div>
      {gap && <div className="notice">Last posted readings came from {monthLabel(source.month)}. {coverage && <>This bill covers {monthLabel(coverage)} through {monthLabel(period)}. </>}
        <button type="button" className="text-button" onClick={()=>{
          setCoverage(nextMonth(source.month));
          setParts(draftParts(source.parts,true,true));
        }}>Use last readings for one combined bill</button>
        <button type="button" className="text-button" onClick={()=>setCoverage(period)}>Bill {monthLabel(period)} only</button></div>}
      {(gap || editing && source?.recurring) && <Label title="First month covered" hint="The full supplier amount is posted once, using the billing month’s split.">
        <input type="month" required min={source?.month && !editing?nextMonth(source.month):undefined} max={period} value={gap?coverage:(coverage||period)} onChange={e=>setCoverage(e.target.value)}/></Label>}
      {editor.kind === 'reuse' && (
        <button className="text-button" type="button" onClick={() => setQuick(!quick)}>
          {quick ? 'Change split or opening readings' : 'Return to monthly readings'}
        </button>
      )}
      {quick ? (
        <MonthlyReadings parts={parts} change={setParts} />
      ) : (
        <>
          <Label title="Vacancies in equal splits">
            <select
              value={occupiedOnly ? 'occupied' : 'property'}
              onChange={(e) => setOccupiedOnly(e.target.value === 'occupied')}
            >
              <option value="property">Landlord covers vacant units</option>
              <option value="occupied">Divide among occupied units</option>
            </select>
          </Label>
          {property && (
            <>
              {parts.map((part, index) => (
                <SplitEditor
                  key={part.id}
                  part={part}
                  token={token}
                  property={property}
                  multiple={parts.length > 1}
                  change={(p) => setParts(parts.map((old, i) => (i === index ? p : old)))}
                  remove={() => setParts(parts.filter((old) => old.id !== part.id))}
                />
              ))}
              <button type="button" className="text-button" onClick={() => setParts([...parts, newPart()])}>
                <Plus size={14} /> Split another component differently
              </button>
            </>
          )}
        </>
      )}
    </EditForm>
  );
}

function Settlement({ bill, token, done }: { bill: Bill; token: string; done: () => void }) {
  const [payer, setPayer] = useState('landlord');
  const list = useList();
  const tenants = useResource<Page<Lease>>(
    payer === 'tenant' ? '/leases?property=' + bill.propertyId + '&' + list.params : null,
    token,
  );
  return (
    <EditForm
      label="Record supplier payment"
      submit={async (form, key) => {
        await save(
          '/shared-bills/' + bill.id + '/payments',
          token,
          'POST',
          {
            payer,
            leaseId: payer === 'tenant' ? value(form, 'lease') : undefined,
            amount: amount(form),
            paidOn: payer === 'tenant' ? undefined : value(form, 'paidOn'),
            note: value(form, 'note'),
          },
          key,
        );
        done();
      }}
    >
      <p className="quiet">
        {bill.title} · PKR {money(bill.managedTotal - bill.paid)} managed amount still payable
      </p>
      <Label title="Who paid the supplier?">
        <select value={payer} onChange={(e) => setPayer(e.target.value)}>
          <option value="landlord">Landlord</option>
          <option value="tenant">Tenant</option>
          <option value="manager">Property manager</option>
        </select>
      </Label>
      {payer === 'tenant' && (
        <>
          <SearchField value={list.search} change={list.setSearch} placeholder="Find tenant" />
          <Label
            title="Tenant to credit"
            hint="The reimbursement reduces the invoice for this billing month."
          >
            <select name="lease" required defaultValue="">
              <option value="">Choose tenant</option>
              {tenants.data?.rows.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.resident} · {l.label} · from {monthLabel(l.start_month)}
                </option>
              ))}
            </select>
          </Label>
          <Feedback {...tenants} />
          <PagedFooter list={list} data={tenants.data} />
        </>
      )}
      <div className="field-pair">
        <MoneyField initial={((bill.managedTotal - bill.paid) / 100).toFixed(2)} />
        {payer !== 'tenant' && <Label title="Date paid">
          <input type="date" name="paidOn" required max={today()} defaultValue={today()} />
        </Label>}
      </div>
      <Label title="Reference or note (optional)">
        <input name="note" maxLength={500} />
      </Label>
    </EditForm>
  );
}

export function SharedExpenses({ scope, session, month, revision, refresh, notify }: ScreenProps & {scope:string}) {
  const token = session.token;
  const [all, setAll] = useState(false);
  const suggestions = useList();
  const [reuse, setReuse] = useState('');
  const setups = useResource<Page<Pick<Bill, 'id' | 'title' | 'property' | 'month'>>>(
    !all && can(session.user, 'billing')
      ? '/shared-bills/setups?month=' + month + '&' + suggestions.params+scope
      : null,
    token,
    revision,
  );
  const reusable = useResource<Detail>(reuse ? '/shared-bills/' + reuse : null, token, revision);
  const list = useList();
  useEffect(()=>{list.change(1);suggestions.change(1)},[scope,list.change,suggestions.change]);
  const [selected, select] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const [payment, setPayment] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [reversal, setReversal] = useState('');
  const bills = useResource<Page<Bill>>(
    '/shared-bills?' + list.params + (all ? '' : '&month=' + month)+scope,
    token,
    revision,
  );
  const detail = useResource<Detail>(selected ? '/shared-bills/' + selected : null, token, revision);
  const bill = detail.data;
  const update = (message: string) => {
    refresh();
    notify(message);
  };
  return (
    <div className="shared-desk">
      <div className="expense-toolbar">
        <div>
          <h3>Posted supplier bills</h3>
          <p className="quiet">Review allocations and record supplier payments.</p>
        </div>

      </div>
      <div className="expense-tools">
        <SearchField placeholder="Find expense or property" value={list.search} change={list.setSearch} />
        <label className="period-filter">
          Show{' '}
          <select
            value={all ? 'all' : 'month'}
            onChange={(e) => {
              setAll(e.target.value === 'all');
              list.change(1);
            }}
          >
            <option value="month">{monthLabel(month)}</option>
            <option value="all">All months</option>
          </select>
        </label>
      </div>
      <Feedback {...bills} retry={refresh} />
      {bills.data &&
        (bills.data.rows.length ? (
          <div className="expense-register">
            {bills.data.rows.map((b) => (
              <button className="expense-line" key={b.id} onClick={() => select(b.id)}>
                <ReceiptText size={19} />
                <span>
                  <strong>{b.title}</strong>
                  <small>
                    {b.property} · {monthLabel(b.month)}
                  </small>
                </span>
                <span className="expense-values">
                  <strong>PKR {money(b.total)}</strong>
                  {b.filteredShare!=null && <small>Filtered share · PKR {money(b.filteredShare)}</small>}<small>{status(b)}</small>
                </span>
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
        ) : (
          <Empty title="No shared expenses">
            {all
              ? 'Add a supplier bill to start allocating costs.'
              : 'Add a bill for this month, or select All months to reuse a previous split.'}
          </Empty>
        ))}
      <PagedFooter data={bills.data} list={list} />
      <Feedback error={setups.error} retry={refresh} />
      {setups.data && (setups.data.rows.length > 0 || suggestions.page > 1) && (
        <details className="previous-splits" open={bills.data?.rows.length === 0}>
          <summary>Reuse a previous split</summary>
          {setups.data.rows.map((row) => (
            <button className="expense-line" key={row.id} onClick={() => setReuse(row.id)}>
              <Copy size={16} />
              <span>
                <strong>{row.title}</strong>
                <small>
                  {row.property} · {monthLabel(row.month)}
                </small>
              </span>
              <span>Use split</span>
              <ArrowRight size={15} />
            </button>
          ))}
          <PagedFooter list={suggestions} data={setups.data} />
        </details>
      )}
      {reuse && (
        <Dialog title="Reuse expense split" close={() => setReuse('')}>
          <Feedback {...reusable} retry={refresh} />
          {reusable.data && (
            <BillEditor
              token={token}
              month={month}
              editor={{ kind: 'reuse', bill: reusable.data }}
              done={(id, postedMonth) => {
                setReuse('');
                select(id);
                if (postedMonth !== month) setAll(true);
                update('Shared expense posted.');
              }}
            />
          )}
        </Dialog>
      )}
      {selected && !editor && !payment && !reversal && !schedule && !cancel && (
        <Dialog title="Expense details" close={() => select('')}>
          <Feedback {...detail} retry={refresh} />
          {bill && (
            <div className="bill-details">
              <div className="bill-cover">
                <p className="eyebrow">
                  {bill.property} · {monthLabel(bill.month)}
                </p>
                <h3>{bill.title}</h3>{bill.provider && <p>{bill.provider}</p>}
                <div className="bill-figures">
                  <div>
                    <span>Supplier bill · PKR</span>
                    <strong>{money(bill.total)}</strong>
                  </div>
                  <div>
                    <span>{bill.cancelledReason ? 'Cancelled' : 'Managed amount payable · PKR'}</span>
                    <strong>{money(bill.cancelledReason ? 0 : bill.managedTotal - bill.paid)}</strong>
                  </div>
                </div>
              </div>
              {session.user.role === 'admin' && !bill.cancelledReason && (
                <button className="text-button" onClick={() => setSchedule(true)}>
                  {bill.recurring ? 'Monthly schedule settings' : 'Make this a monthly charge rule'}
                </button>
              )}
              <div className="button-row">
                {!bill.cancelledReason && can(session.user, 'payments') && bill.paid < bill.managedTotal && (
                  <button className="button primary" onClick={() => setPayment(true)}>
                    Record supplier payment
                  </button>
                )}
                {can(session.user, 'billing') && (
                  <>
                    <button className="button" onClick={() => setEditor({ kind: 'reuse', bill })}>
                      <Copy size={15} /> Reuse split
                    </button>
                    {!bill.cancelledReason && (
                      <button className="text-button" onClick={() => setEditor({ kind: 'edit', bill })}>
                        Edit bill
                      </button>
                    )}
                  </>
                )}
              </div>
              {bill.cancelledReason ? (
                <p className="notice">Cancelled · {bill.cancelledReason}</p>
              ) : (
                <div>
                  <h3>Allocated shares</h3>
                  <Shares rows={bill.shares} />
                </div>
              )}
              {bill.parts.some((p) => p.method === 'meter') && (
                <details className="previous-splits">
                  <summary>Meter readings</summary>
                  {bill.parts.map(
                    (part, index) =>
                      part.method === 'meter' && (
                        <section key={index}>
                          {bill.parts.length > 1 && <h4>{part.label}</h4>}
                          {part.meters.map((m) => {
                            const used = m.closing - m.opening;
                            const children = part.meters.filter((child) => child.parent === m.id);
                            const residual =
                              used - children.reduce((sum, c) => sum + c.closing - c.opening, 0);
                            const parent = part.meters.find((parent) => parent.id === m.parent);
                            return (
                              <div className="posted-meter" key={m.id}>
                                <strong>{m.label}</strong>
                                <small>{parent ? 'Sub-meter of ' + parent.label : 'Independent meter'}</small>
                                <dl>
                                  <div><dt>Opening reading</dt><dd>{m.opening / 1000}<small><ReadingDate value={m.openedOn}/></small></dd></div>
                                  <div><dt>Closing reading</dt><dd>{m.closing / 1000}<small><ReadingDate value={m.closedOn}/></small></dd></div>
                                  <div><dt>Units used</dt><dd>{used / 1000}{children.length > 0 && <small>{residual / 1000} after sub-meters</small>}</dd></div>
                                </dl>
                              </div>
                            );
                          })}
                        </section>
                      ),
                  )}
                </details>
              )}
              <div>
                <h3>Supplier payments</h3>
                {bill.payments.length ? (
                  bill.payments.map((p) => (
                    <div className="statement-row" key={p.id}>
                      <span>
                        {p.resident || (p.payer === 'landlord' ? 'Landlord' : 'Property manager')}
                        <small>
                          {p.payer === 'tenant' ? '' : p.paidOn}
                          {p.note ? ' · ' + p.note : ''}
                        </small>
                        {p.voidReason && <small>Reversed · {p.voidReason}</small>}
                      </span>
                      <span>
                        {money(p.amount)}
                        {!p.voidReason && can(session.user, 'payments') && (
                          <button className="text-button" onClick={() => setReversal(p.id)}>
                            Reverse
                          </button>
                        )}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="quiet">No supplier payments recorded.</p>
                )}
              </div>
              {!bill.cancelledReason && !bill.paid && can(session.user, 'billing') && (
                <button className="text-button" onClick={() => setCancel(true)}>
                  Cancel expense
                </button>
              )}
            </div>
          )}
        </Dialog>
      )}
      {schedule && bill && (
        <Dialog title="Monthly charge rule" close={() => setSchedule(false)}>
          <EditForm
            submit={async (f) => {
              await save('/shared-bills/' + bill.id + '/schedule', token, 'PUT', {
                end: value(f, 'end') || null,
              });
              setSchedule(false);
              update('Monthly rule saved.');
            }}
          >
            <p>This split appears in Monthly entries each billing period.</p>
            <Label title="Last billed month (optional)">
              <input name="end" type="month" min={bill.month} defaultValue={bill.lastMonth ?? ''} />
            </Label>
          </EditForm>
        </Dialog>
      )}
      {cancel && bill && (
        <Dialog title="Cancel shared expense" close={() => setCancel(false)}>
          <EditForm
            label="Confirm cancellation"
            submit={async (form, key) => {
              await save(
                '/shared-bills/' + bill.id + '/cancel',
                token,
                'POST',
                { reason: value(form, 'reason'), version: bill.version },
                key,
              );
              setCancel(false);
              update('Expense cancelled.');
            }}
          >
            <p className="quiet">
              Cancelling removes the posted shares from current statements. The activity log retains the
              original expense.
            </p>
            <Label title="Cancellation reason">
              <input name="reason" minLength={3} maxLength={500} required />
            </Label>
          </EditForm>
        </Dialog>
      )}
      {editor && (
        <Dialog
          title={
            editor.kind === 'edit'
              ? 'Edit shared expense'
              : editor.kind === 'reuse'
                ? 'Reuse expense split'
                : 'New shared expense'
          }
          close={() => setEditor(undefined)}
        >
          <BillEditor
            editor={editor}
            token={token}
            month={month}
            done={(id, postedMonth) => {
              setEditor(undefined);
              select(id);
              if (postedMonth !== month) setAll(true);
              update('Shared expense posted.');
            }}
          />
        </Dialog>
      )}
      {payment && bill && (
        <Dialog title="Record supplier payment" close={() => setPayment(false)}>
          <Settlement
            bill={bill}
            token={token}
            done={() => {
              setPayment(false);
              update('Supplier payment recorded.');
            }}
          />
        </Dialog>
      )}
      {reversal && (
        <Dialog title="Reverse supplier payment" close={() => setReversal('')}>
          <EditForm
            label="Reverse payment"
            submit={async (form, key) => {
              await save(
                '/supplier-payments/' + reversal + '/reverse',
                token,
                'POST',
                { reason: value(form, 'reason') },
                key,
              );
              setReversal('');
              update('Supplier payment reversed.');
            }}
          >
            <p className="quiet">
              This reopens the amount payable and removes any corresponding tenant credit.
            </p>
            <Label title="Reason">
              <input name="reason" minLength={3} maxLength={500} required />
            </Label>
          </EditForm>
        </Dialog>
      )}
    </div>
  );
}
