import { useState } from 'react';
import { IdentityFiles, TenancyFinance } from './tenancy-finance';
import { money, useResource, type Page } from './api';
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
  const list = useList();
  const result = useResource<Page<Stay>>(
    open ? '/properties/' + id + '/occupancies?' + list.params : null,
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
      <details className="balance-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Occupancy history</summary>
        <SearchField value={list.search} change={list.setSearch} placeholder="Find a tenant or unit" />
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
        {result.data && !result.data.rows.length && <p className="quiet">No matching tenancies.</p>}
        <PagedFooter list={list} data={result.data} />
      </details>
    </>
  );
}
