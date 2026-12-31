import { useState } from 'react';
import { Dialog, EditForm, Label, MoneyField, amount, value } from '../ui';
import { money } from '../money';
import { Heading, MonthSelect, type Props, type OpenLedger } from './fields';
import { monthName, type Report } from '../dashboard/report';
import { currentMonth, months } from './portfolio';
type StatementProps = Props & {
  report: Report;
  uid: string;
  month: string;
  openLedger: OpenLedger;
};
export function Ledgers({
  data,
  save,
  report,
  uid,
  month,
  openLedger,
}: StatementProps) {
  const [form, setForm] = useState('');
  const tenants = data.units.filter((u) => u.resident);
  const unit = tenants.find((u) => u.id === uid) ?? tenants[0],
    property = data.properties.find((p) => p.id === unit.property)!;
  const validMonths = months.filter((m) => m >= unit.arrival.slice(0, 7)),
    period = validMonths.includes(month) ? month : currentMonth;
  const row = report.rows.find(
    (r) => r.lease === unit.id && r.month === period,
  )!;
  const items = data.entries.filter(
    (e) => e.unit === unit.id && e.month === period,
  );
  const statement = (
    <>
      <Heading
        kicker={property.name + ' · ' + unit.label}
        title={unit.resident}
      />
      <p className="demo-note">
        {monthName(period)} · {row.status}
        {row.provisional ? ' · Provisional, awaiting shared water' : ''}
      </p>
      <div className="demo-line">
        <span>Opening Balance</span>
        <strong>{money(row.opening)}</strong>
      </div>
      {items
        .filter((e) => e.kind !== 'payment')
        .map((e) => (
          <div key={e.id} className="demo-line">
            <span>{e.title}</span>
            <span>{money(e.amount)}</span>
          </div>
        ))}
      <div className="demo-line demo-total">
        <strong>Invoice Amount</strong>
        <strong>PKR {money(row.net)}</strong>
      </div>
      {items
        .filter((e) => e.kind === 'payment')
        .map((e) => (
          <div className="demo-line" key={e.id}>
            <div>
              {e.title}
              <small>{e.date}</small>
            </div>
            <span>{money(e.amount)}</span>
          </div>
        ))}
      <div className="demo-line demo-total">
        <strong>Amount Due</strong>
        <strong>PKR {money(row.balance)}</strong>
      </div>
    </>
  );
  return (
    <section className="demo-module">
      <Heading
        kicker="Tenant index"
        title="Ledgers"
        action={
          <MonthSelect
            month={period}
            options={validMonths}
            setMonth={(m) => openLedger(unit.id, m)}
          />
        }
      />
      <div className="demo-split">
        <nav className="demo-index" aria-label="Tenant index">
          {tenants.map((u) => (
            <button
              key={u.id}
              aria-current={u.id === unit.id ? 'true' : undefined}
              onClick={() => openLedger(u.id, period)}
            >
              <strong>{u.resident}</strong>
              <small>
                {data.properties.find((p) => p.id === u.property)!.name} ·{' '}
                {u.label}
              </small>
            </button>
          ))}
        </nav>
        <article data-guide="statement">
          {statement}
          <div className="demo-actions">
            <button
              data-guide="payment"
              className="button primary"
              onClick={() => setForm('payment')}
            >
              Record payment
            </button>
            <button
              data-guide="invoice"
              className="button"
              onClick={() => setForm('invoice')}
            >
              Open invoice
            </button>
          </div>
        </article>
      </div>
      {form === 'payment' && (
        <Dialog title="Record payment" close={() => setForm('')}>
          <EditForm
            label="Record receipt"
            submit={async (f, id) => {
              const received = amount(f),
                date = value(f, 'date');
              if (received <= 0) throw new Error('Enter a positive receipt.');
              if (!date.startsWith(period + '-'))
                throw new Error(
                  'Choose a date in the selected statement month.',
                );
              save(
                {
                  ...data,
                  entries: [
                    ...data.entries,
                    {
                      id,
                      unit: unit.id,
                      month: period,
                      date,
                      title: value(f, 'method'),
                      amount: received,
                      kind: 'payment',
                    },
                  ],
                },
                'Payment recorded. The statement and portfolio have been updated.',
              );
              setForm('');
            }}
          >
            <p className="demo-note">
              {unit.resident} · {monthName(period)} · Amount Due PKR{' '}
              {money(row.balance)}
            </p>
            <MoneyField />
            <Label title="Payment date">
              <input
                type="date"
                name="date"
                required
                min={period + '-01'}
                max={new Date(
                  Date.UTC(+period.slice(0, 4), +period.slice(5), 0),
                )
                  .toISOString()
                  .slice(0, 10)}
                defaultValue={period + '-18'}
              />
            </Label>
            <Label title="Method">
              <select name="method">
                <option>Bank transfer</option>
                <option>Cash</option>
              </select>
            </Label>
          </EditForm>
        </Dialog>
      )}
      {form === 'invoice' && (
        <Dialog title="Monthly Rent Invoice" close={() => setForm('')}>
          <div className="demo-invoice">
            {statement}
            <p className="demo-note">Sample workspace · Fictional statement</p>
          </div>
          <button
            className="button primary demo-print"
            onClick={() => window.print()}
          >
            Print / save PDF
          </button>
        </Dialog>
      )}
    </section>
  );
}
