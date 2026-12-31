import { useState } from 'react';
import { Dialog, EditForm, Label, MoneyField, amount } from '../ui';
import { money } from '../money';
import { FormText, Heading, required, type Props } from './fields';
import { MonthSelect } from './fields';
import { allocate, currentMonth, type Bill } from './portfolio';
function MeterEntry({ data, save, close }: Props & { close: () => void }) {
  const prior = data.bills.find(
    (b) => b.property === 'cedar' && b.month === '2026-05',
  )!;
  const [total, setTotal] = useState('4200'),
    [readings, setReadings] = useState(
      prior.meters.map((m) => String(m.current + 29)),
    );
  const weights = readings.map((v, i) => Number(v) - prior.meters[i].current);
  const cost = Math.round(Number(total) * 100);
  const valid =
    /^\d{1,7}(\.\d{1,2})?$/.test(total) &&
    cost > 0 &&
    readings.every((v) => /^\d{1,7}$/.test(v)) &&
    weights.every((w) => w >= 0) &&
    weights.some((w) => w > 0);
  const shares = valid ? allocate(cost, weights) : [];
  return (
    <Dialog title="Enter readings · Cedar Terraces" close={close}>
      <EditForm
        label="Post shared bill"
        unavailable={!valid}
        submit={async (_f, id) => {
          if (
            !valid ||
            data.bills.some(
              (b) => b.property === 'cedar' && b.month === currentMonth,
            )
          )
            throw new Error('Check the readings and billing month.');
          const bill: Bill = {
            id,
            month: currentMonth,
            property: 'cedar',
            title: 'Shared water',
            amount: cost,
            meters: prior.meters.map((m, i) => ({
              unit: m.unit,
              previous: m.current,
              current: Number(readings[i]),
              share: shares[i],
            })),
          };
          save(
            {
              ...data,
              bills: [...data.bills, bill],
              entries: [
                ...data.entries,
                ...bill.meters.map((m) => ({
                  id: id + m.unit,
                  unit: m.unit,
                  month: currentMonth,
                  title: bill.title,
                  kind: 'utility' as const,
                  amount: m.share,
                  date: currentMonth + '-01',
                })),
              ],
            },
            'Bill posted. Each tenant statement now includes its share.',
          );
          close();
        }}
      >
        <p className="demo-note">
          June 2026 · Shared water. May’s closing readings are already filled in
          as the opening readings.
        </p>
        <Label title="Supplier total (PKR)">
          <input
            inputMode="decimal"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            required
          />
        </Label>
        {prior.meters.map((m, i) => (
          <Label
            key={m.unit}
            title={
              data.units.find((u) => u.id === m.unit)!.label +
              ' · opening ' +
              m.current
            }
            hint={
              valid
                ? weights[i] + ' units · PKR ' + money(shares[i])
                : 'Enter a closing reading at or above the opening reading.'
            }
          >
            <input
              type="number"
              min={m.current}
              step="1"
              required
              value={readings[i]}
              onChange={(e) =>
                setReadings(
                  readings.map((v, j) => (j === i ? e.target.value : v)),
                )
              }
            />
          </Label>
        ))}
        <strong>
          Allocated total ·{' '}
          {valid
            ? 'PKR ' + money(shares.reduce((a, b) => a + b, 0))
            : 'Check entries'}
        </strong>
      </EditForm>
    </Dialog>
  );
}
export function Billing({ data, save }: Props) {
  const [form, setForm] = useState(''),
    [pid, setPid] = useState('garden'),
    [month, setMonth] = useState(currentMonth);
  const pending = !data.bills.some(
    (b) => b.property === 'cedar' && b.month === currentMonth,
  );
  return (
    <section className="demo-module">
      <Heading
        kicker="Billing desk"
        title="Monthly entries"
        action={
          <button
            className="button primary"
            data-guide="rules"
            onClick={() => setForm('rule')}
          >
            New charge rule
          </button>
        }
      />
      <div className="demo-line demo-pending" data-guide="meter">
        <div>
          <strong>Cedar Terraces · Shared water</strong>
          <small>
            June 2026 ·{' '}
            {pending
              ? 'Awaiting supplier bill and readings'
              : 'Posted to tenant statements'}
          </small>
        </div>
        {pending && (
          <button className="button" onClick={() => setForm('meter')}>
            Enter readings
          </button>
        )}
      </div>
      <h3>Recurring charges</h3>
      {data.rules.map((r) => (
        <div className="demo-line" key={r.id}>
          <div>
            <strong>{r.title}</strong>
            <small>
              {data.properties.find((p) => p.id === r.property)!.name}
            </small>
          </div>
          <span>PKR {money(r.monthly)} per occupied unit / month</span>
        </div>
      ))}
      <section data-guide="history">
        <Heading
          kicker="Metered utilities"
          title="Posted supplier bills"
          action={<MonthSelect month={month} setMonth={setMonth} />}
        />
        {data.bills
          .filter((b) => b.month === month)
          .map((b) => (
            <details key={b.id} className="demo-disclosure">
              <summary>
                {data.properties.find((p) => p.id === b.property)!.name} ·{' '}
                {b.title}
                <strong>PKR {money(b.amount)}</strong>
              </summary>
              <div className="demo-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Unit',
                        'Opening',
                        'Closing',
                        'Used',
                        'Share (PKR)',
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.meters.map((m) => (
                      <tr key={m.unit}>
                        <td>
                          {data.units.find((u) => u.id === m.unit)!.label}
                        </td>
                        <td>{m.previous}</td>
                        <td>{m.current}</td>
                        <td>{m.current - m.previous}</td>
                        <td>{money(m.share)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
      </section>
      {form === 'meter' && (
        <MeterEntry data={data} save={save} close={() => setForm('')} />
      )}
      {form === 'rule' && (
        <Dialog title="New charge rule" close={() => setForm('')}>
          <EditForm
            label="Create monthly charge"
            submit={async (f, id) => {
              const title = required(f, 'title'),
                monthly = amount(f);
              if (monthly <= 0)
                throw new Error('Enter a positive monthly charge.');
              if (
                data.rules.some(
                  (r) =>
                    r.property === pid &&
                    r.title.toLowerCase() === title.toLowerCase(),
                )
              )
                throw new Error(
                  'This property already has a rule with that name.',
                );
              const additions = data.units
                .filter((u) => u.property === pid && u.resident)
                .map((u) => ({
                  id: id + u.id,
                  unit: u.id,
                  month: currentMonth,
                  title,
                  amount: monthly,
                  kind: 'additional' as const,
                  date: currentMonth + '-01',
                }));
              save(
                {
                  ...data,
                  rules: [...data.rules, { id, property: pid, title, monthly }],
                  entries: [...data.entries, ...additions],
                },
                'Monthly rule saved. Its first charge is on the June statements.',
              );
              setForm('');
            }}
          >
            <FormText title="Charge name" name="title" />
            <Label title="Property">
              <select value={pid} onChange={(e) => setPid(e.target.value)}>
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Label>
            <MoneyField title="Monthly amount per occupied unit (PKR)" />
            <p className="demo-note">First billing month · June 2026</p>
          </EditForm>
        </Dialog>
      )}
    </section>
  );
}
