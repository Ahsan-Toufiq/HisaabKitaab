import { useState } from 'react';
import { Dialog, EditForm, MoneyField, amount, value } from '../ui';
import { money } from '../money';
import { FormText, Heading, required, type Props } from './fields';
import type { OpenLedger } from './fields';
import { currentMonth, type Apartment, type Entry } from './portfolio';
export function Properties({
  data,
  save,
  openLedger,
}: { openLedger: OpenLedger } & Props) {
  const [pid, pick] = useState('garden'),
    [edit, setEdit] = useState(''),
    [vacant, setVacant] = useState<Apartment>();
  const p = data.properties.find((p) => p.id === pid)!,
    units = data.units.filter((u) => u.property === pid);
  function close() {
    setEdit('');
    setVacant(undefined);
  }
  return (
    <section className="demo-module">
      <Heading
        kicker="Property register"
        title="Properties"
        action={
          <button
            className="button primary"
            data-guide="property"
            onClick={() => setEdit('property')}
          >
            Add property
          </button>
        }
      />
      <div className="demo-split">
        <nav aria-label="Sample properties" className="demo-index">
          {data.properties.map((p) => (
            <button
              key={p.id}
              aria-current={pid === p.id ? 'true' : undefined}
              onClick={() => pick(p.id)}
            >
              <strong>{p.name}</strong>
              <small>
                {data.units.filter((u) => u.property === p.id).length} units
              </small>
            </button>
          ))}
        </nav>
        <article>
          <Heading
            kicker={p.address}
            title={p.name}
            action={
              <button
                className="button"
                data-guide="unit"
                onClick={() => setEdit('unit')}
              >
                Add unit
              </button>
            }
          />
          <div data-guide="lease">
            {!units.length && (
              <p className="demo-empty">Add the first unit to this property.</p>
            )}
            {units.map((u) => (
              <div className="demo-line" key={u.id}>
                <div>
                  <strong>{u.label}</strong>
                  <small>
                    {u.floor} floor · {u.resident || 'Vacant'}
                  </small>
                </div>
                <span>PKR {money(u.rent)}</span>
                <button
                  className="button"
                  onClick={() =>
                    u.resident
                      ? openLedger(u.id, currentMonth)
                      : (setVacant(u), setEdit('lease'))
                  }
                >
                  {u.resident ? 'View ledger' : 'Add lease'}
                </button>
              </div>
            ))}
          </div>
        </article>
      </div>
      {edit && (
        <Dialog
          title={
            {
              property: 'Add property',
              unit: 'Add unit',
              lease: 'Add lease · ' + vacant?.label,
            }[edit] ?? ''
          }
          close={close}
        >
          <EditForm
            submit={async (f, id) => {
              if (edit === 'property') {
                const name = required(f, 'name');
                if (
                  data.properties.some(
                    (p) => p.name.toLowerCase() === name.toLowerCase(),
                  )
                )
                  throw new Error('Choose a different property name.');
                save(
                  {
                    ...data,
                    properties: [
                      ...data.properties,
                      { id, name, address: required(f, 'address') },
                    ],
                  },
                  'Property added. You can now add its units.',
                );
                pick(id);
              }
              if (edit === 'unit') {
                const label = required(f, 'label');
                if (
                  units.some(
                    (u) => u.label.toLowerCase() === label.toLowerCase(),
                  )
                )
                  throw new Error('A unit already has this label.');
                save(
                  {
                    ...data,
                    units: [
                      ...data.units,
                      {
                        id,
                        property: pid,
                        label,
                        floor: required(f, 'floor'),
                        rent: amount(f),
                        resident: '',
                        arrival: '',
                        held: 0,
                      },
                    ],
                  },
                  'Unit added. It is vacant until a lease is added.',
                );
              }
              if (edit === 'lease' && vacant) {
                const resident = required(f, 'resident');
                const unit = {
                  ...vacant,
                  resident,
                  arrival: currentMonth + '-01',
                  held: 0,
                };
                const additions: Entry[] = [
                  {
                    id,
                    unit: unit.id,
                    month: currentMonth,
                    amount: unit.rent,
                    kind: 'rent',
                    date: unit.arrival,
                    title: 'Base rent',
                  },
                  ...data.rules
                    .filter((r) => r.property === pid)
                    .map((r) => ({
                      id: id + r.id,
                      unit: unit.id,
                      month: currentMonth,
                      amount: r.monthly,
                      kind: 'additional' as const,
                      date: unit.arrival,
                      title: r.title,
                    })),
                ];
                save(
                  {
                    ...data,
                    units: data.units.map((u) => (u.id === unit.id ? unit : u)),
                    entries: [...data.entries, ...additions],
                  },
                  'Lease added. The June statement is ready.',
                );
              }
              close();
            }}
          >
            {edit === 'property' ? (
              <>
                <FormText title="Property name" name="name" />
                <FormText title="Address" name="address" />
              </>
            ) : edit === 'unit' ? (
              <>
                <FormText title="Unit label" name="label" />
                <FormText title="Floor" name="floor" />
                <MoneyField title="Monthly rent (PKR)" />
              </>
            ) : (
              <>
                <FormText title="Tenant name" name="resident" />
                <p className="demo-note">
                  Practice lease begins 1 June 2026 at PKR{' '}
                  {money(vacant?.rent ?? 0)} per month.
                </p>
              </>
            )}
          </EditForm>
        </Dialog>
      )}
    </section>
  );
}
