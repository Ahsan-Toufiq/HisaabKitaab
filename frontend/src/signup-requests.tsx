import { useState } from 'react';
import { save, useResource, type Invitation, type Page } from './api';
import {
  CodeCard,
  Dialog,
  EditForm,
  Empty,
  Feedback,
  Label,
  PagedFooter,
  SearchField,
  useList,
  value,
} from './ui';

const queue = '/platform/signup-requests';
const statuses = [
  'New',
  'Contacted',
  'In discussion',
  'Approved',
  'Rejected',
  'Onboarded',
];
type Lead = {
  id: string;
  full_name: string;
  company: string | null;
  status: string;
  created_at: string;
};
type Details = Lead & {
  email: string;
  phone: string | null;
  units: string | null;
  requirements: string | null;
  version: number;
  events: {
    id: string;
    actor: string;
    created_at: string;
    note: string;
    status: string;
  }[];
};
const stamp = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

export function SignupRequests({ token }: { token: string }) {
  const list = useList();
  const [filter, setFilter] = useState('All'),
    [selected, select] = useState(''),
    [revision, refresh] = useState(0);
  const [invitation, setInvitation] = useState<Invitation>();
  const resource = useResource<Page<Lead>>(
    queue + '?' + list.params + '&status=' + encodeURIComponent(filter),
    token,
    revision,
  );
  const detail = useResource<Details>(
    selected ? queue + '/' + selected : null,
    token,
    revision,
  );
  const row = detail.data;
  return (
    <section className="wide-page">
      <header className="section-heading">
        <div>
          <h2>Signup requests</h2>
          <p>
            Review enquiries and record your conversations before creating a
            workspace.
          </p>
        </div>
      </header>
      <div className="button-row">
        <SearchField
          value={list.search}
          change={list.setSearch}
          placeholder="Find a name, company or contact"
        />
        <Label title="Request status">
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              list.change(1);
            }}
          >
            {['All', ...statuses].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Label>
      </div>
      <Feedback {...resource} retry={() => refresh((v) => v + 1)} />
      {resource.data?.rows.length === 0 && (
        <Empty title="No matching requests" />
      )}
      <div className="data-list">
        {resource.data?.rows.map((r) => (
          <div className="data-row" key={r.id}>
            <div>
              <strong>{r.full_name}</strong>
              <small>
                {r.company ? r.company + ' · ' : ''}
                {stamp(r.created_at)}
              </small>
            </div>
            <span className="status">{r.status}</span>
            <button className="button small" onClick={() => select(r.id)}>
              Review
            </button>
          </div>
        ))}
      </div>
      <PagedFooter list={list} data={resource.data} />
      {selected && (
        <Dialog
          title={row?.full_name || 'Request details'}
          close={() => select('')}
        >
          <Feedback {...detail} retry={() => refresh((v) => v + 1)} />
          {row && (
            <>
              <dl className="lead-facts">
                {[
                  ['Received', stamp(row.created_at)],
                  ['Email', row.email],
                  ['Phone / WhatsApp', row.phone],
                  ['Company', row.company],
                  ['Rental units', row.units],
                  ['Requirements', row.requirements],
                ]
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
              </dl>
              <EditForm
                key={row.version}
                label="Save review"
                submit={async (f) => {
                  await save(queue + '/' + row.id, token, 'PATCH', {
                    version: row.version,
                    status: value(f, 'status'),
                    note: value(f, 'note'),
                  });
                  refresh((v) => v + 1);
                }}
              >
                <Label title="Status">
                  <select name="status" defaultValue={row.status}>
                    {(row.status === 'Onboarded'
                      ? ['Onboarded']
                      : statuses.filter((s) => s !== 'Onboarded')
                    ).map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </Label>
                <Label title="Internal discussion note">
                  <textarea name="note" maxLength={1500} rows={3} />
                </Label>
              </EditForm>
              {row.status === 'Approved' && (
                <details className="line-section">
                  <summary>Create workspace and invitation</summary>
                  <EditForm
                    label="Create workspace"
                    submit={async (f) => {
                      const result = await save<Invitation>(
                        queue + '/' + row.id + '/onboard',
                        token,
                        'POST',
                        {
                          version: row.version,
                          name: value(f, 'name'),
                          adminName: value(f, 'adminName'),
                          login: value(f, 'login'),
                        },
                      );
                      select('');
                      setInvitation(result);
                      refresh((v) => v + 1);
                    }}
                  >
                    <Label title="Workspace name">
                      <input
                        name="name"
                        defaultValue={row.company || row.full_name}
                        maxLength={120}
                        required
                      />
                    </Label>
                    <Label title="Landlord name">
                      <input
                        name="adminName"
                        defaultValue={row.full_name}
                        maxLength={120}
                        required
                      />
                    </Label>
                    <Label title="Landlord username">
                      <input
                        name="login"
                        minLength={2}
                        maxLength={120}
                        autoCapitalize="none"
                        required
                      />
                    </Label>
                  </EditForm>
                </details>
              )}
              {row.events.length > 0 && (
                <section className="line-section">
                  <h3>Review history</h3>
                  {row.events.map((ev) => (
                    <article className="lead-event" key={ev.id}>
                      <strong>{ev.status}</strong>
                      <small>
                        {stamp(ev.created_at)} · {ev.actor}
                      </small>
                      {ev.note && <p>{ev.note}</p>}
                    </article>
                  ))}
                </section>
              )}
            </>
          )}
        </Dialog>
      )}
      {invitation && (
        <Dialog
          title="Sign-in invitation"
          close={() => setInvitation(undefined)}
        >
          <CodeCard
            details={invitation}
            close={() => setInvitation(undefined)}
          />
        </Dialog>
      )}
    </section>
  );
}
