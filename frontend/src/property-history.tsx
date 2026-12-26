import { useState } from 'react';
import { useResource, type Page } from './api';
import { Feedback, PagedFooter, SearchField, useList } from './ui';

type Stay = { id: string; resident: string; unit: string; arrival: string; departure: string | null };
export function PropertyHistory({ id, token, revision }: { id: string; token: string; revision: number }) {
  const [open, setOpen] = useState(false);
  const list = useList();
  const result = useResource<Page<Stay>>(
    open ? '/properties/' + id + '/occupancies?' + list.params : null,
    token,
    revision,
  );
  return (
    <details className="balance-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Occupancy history</summary>
      <SearchField value={list.search} change={list.setSearch} placeholder="Find a tenant or unit" />
      <Feedback {...result} />
      {result.data?.rows.map((stay) => (
        <div className="statement-row" key={stay.id}>
          <span>
            <strong>{stay.resident}</strong>
            <small>{stay.unit}</small>
          </span>
          <span>
            {stay.arrival} — {stay.departure || 'Ongoing'}
          </span>
        </div>
      ))}
      {result.data && !result.data.rows.length && <p className="quiet">No matching tenancies.</p>}
      <PagedFooter list={list} data={result.data} />
    </details>
  );
}
