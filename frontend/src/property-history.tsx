import { useState } from 'react';
import { IdentityFiles, TenancyFinance } from './tenancy-finance';
import { money, useResource, type Page, type Unit } from './api';
import { Feedback, PagedFooter, SearchField, useList } from './ui';

type Stay = {
  phone?: string;
  cnic?: string;
  terms: { month: string; amount: number }[];
  id: string;
  resident: string;
  unit: string;
  arrival: string;
  departure: string | null;
};
export function PropertyHistory({
  id,
  token,
  revision,
  admin,
  refresh,
}: {
  admin: boolean;
  refresh: () => void;
  id: string;
  token: string;
  revision: number;
}) {
  const [open, setOpen] = useState(false);
  const unitList = useList();
  const units = useResource<Page<Unit>>(
    open ? '/properties/' + id + '/units?' + unitList.params : null,
    token,
    revision,
  );
  const [selectedUnit, setSelectedUnit] = useState<Unit>();
  const list = useList();
  const result = useResource<Page<Stay>>(
    open && selectedUnit
      ? '/properties/' + id + '/occupancies?scope=former&unit=' + selectedUnit.id + '&' + list.params
      : null,
    token,
    revision,
  );
  const alerts = useList();
  const renewals = useResource<
    Page<{ id: string; resident: string; label: string; expires: string; expired: boolean }>
  >(admin ? '/properties/' + id + '/renewals?' + alerts.params : null, token, revision);
  return (
    <>
      {renewals.data?.rows.map((r) => (
        <p className="notice" key={r.id}>
          {r.label} · {r.resident} · Agreement {r.expired ? 'expired' : 'expires'} {r.expires}
        </p>
      ))}
      <PagedFooter list={alerts} data={renewals.data} />
      <details
        className="balance-history"
        onToggle={(e) => {
          if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
        }}
      >
        <summary>Occupancy history</summary>
        <SearchField
          value={unitList.search}
          change={unitList.setSearch}
          placeholder="Find a unit in occupancy history"
        />
        <Feedback {...units} />
        <div className="unit-tabs" role="group" aria-label="History by unit">
          {units.data?.rows.map((unit) => (
            <button
              key={unit.id}
              type="button"
              className="button small"
              aria-expanded={selectedUnit?.id === unit.id}
              aria-pressed={selectedUnit?.id === unit.id}
              onClick={() => {
                setSelectedUnit(selectedUnit?.id === unit.id ? undefined : unit);
                list.change(1);
              }}
            >
              {unit.label}
            </button>
          ))}
        </div>
        {units.data && !units.data.rows.length && <p className="quiet">No matching units.</p>}
        <PagedFooter list={unitList} data={units.data} />
        {selectedUnit && (
          <section key={selectedUnit.id} aria-label="Former tenants">
            <h4>{selectedUnit.label} · Previous tenants</h4>
            <Feedback {...result} />
            {result.data?.rows.map((stay) => (
              <details className="balance-history" key={stay.id}>
                <summary className="occupancy-row">
                  <span>
                    <strong>{stay.resident}</strong>
                    <small>{stay.unit}</small>
                  </span>
                  <span>
                    {stay.arrival} — {stay.departure || 'Ongoing'}
                  </span>
                </summary>
                <dl className="rent-history">
                  {stay.terms?.map((t) => (
                    <div key={t.month}>
                      <dt>Rent from {t.month.slice(0, 7)}</dt>
                      <dd>PKR {money(t.amount)}</dd>
                    </div>
                  ))}
                </dl>
                {admin && (
                  <>
                    <p>
                      Phone {stay.phone || '—'} · CNIC {stay.cnic || '—'}
                    </p>
                    <IdentityFiles {...{ id: stay.id, token, revision, refresh }} />
                    <IdentityFiles agreement {...{ id: stay.id, token, revision, refresh }} />
                    <TenancyFinance readOnly {...{ id: stay.id, token, revision, refresh }} />
                  </>
                )}
              </details>
            ))}
            {result.data && !result.data.rows.length && (
              <p className="quiet">No previous tenants for this unit.</p>
            )}
            <PagedFooter list={list} data={result.data} />
          </section>
        )}
      </details>
    </>
  );
}
