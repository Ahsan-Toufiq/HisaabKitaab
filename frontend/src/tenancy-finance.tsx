import { useState } from 'react';
import { identityFile, money, save, today, useResource } from './api';
import { amount, Dialog, EditForm, Feedback, Label, MoneyField, value } from './ui';

type Props = { id: string; token: string; revision: number; refresh: () => void };
export function TenancyFinance({
  id,
  token,
  revision,
  refresh,
  readOnly = false,
}: Props & { readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<
    'received' | 'returned' | 'deducted' | 'increased' | 'waived' | 'applied'
  >();
  const data = useResource<{
    agreed: number;
    held: number;
    unfunded: number;
    initial: string;
    increases: { kind: string; occurred_on: string; amount: string; note: string }[];
    events: { kind: string; amount: string; occurred_on: string; note: string }[];
  }>(open ? '/leases/' + id + '/deposit' : null, token, revision);
  const eventLabels: Record<string, string> = {
    opening: 'Deposit held at first billing date',
    received: 'Deposit received',
    funded: 'From bill payment',
    increased: 'Agreed increase',
    waived: 'Unpaid amount waived',
    applied: 'Applied to bill',
    returned: 'Returned to tenant',
    deducted: 'Expense deducted',
  };
  const entries = data.data
    ? [...data.data.events, ...data.data.increases].sort((a, b) => b.occurred_on.localeCompare(a.occurred_on))
    : [];
  const held = data.data?.held ?? 0;
  return (
    <details className="balance-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Security deposit</summary>
      <Feedback {...data} />
      {data.data && (
        <>
          <dl className="deposit-totals">
            {[
              ['Agreed', data.data.agreed],
              ['Held', held],
              ['Still to fund', data.data.unfunded],
            ].map(([label, total]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>PKR {money(total)}</dd>
              </div>
            ))}
          </dl>
          {entries.map((entry, i) => (
            <div className="statement-row" key={i}>
              <span>
                {eventLabels[entry.kind] ?? entry.kind}
                <small>
                  <time dateTime={entry.occurred_on}>{entry.occurred_on}</time>
                  {entry.note && ' · ' + entry.note}
                </small>
              </span>
              <strong>
                {['waived', 'applied', 'returned', 'deducted'].includes(entry.kind) ? '−' : '+'}
                {money(entry.amount)}
              </strong>
            </div>
          ))}
          {!readOnly && (
            <div className="button-row">
              <button className="button small" onClick={() => setAction('increased')}>
                Increase deposit
              </button>
              <button
                className="button small"
                disabled={!data.data.unfunded}
                onClick={() => setAction('waived')}
              >
                Reduce unpaid deposit
              </button>
              <button className="button small" disabled={!held} onClick={() => setAction('applied')}>
                Apply held deposit to bill
              </button>
              <button className="button small" disabled={!held} onClick={() => setAction('deducted')}>
                Deduct expense
              </button>
              <button className="button small" onClick={() => setAction('received')}>
                Record deposit received
              </button>
              <button className="button small" disabled={!held} onClick={() => setAction('returned')}>
                Return deposit
              </button>
            </div>
          )}
        </>
      )}
      {action && (
        <Dialog
          title={
            {
              waived: 'Reduce unpaid deposit',
              applied: 'Apply held deposit to bill',
              received: 'Record deposit received',
              returned: 'Return security deposit',
              deducted: 'Deduct expense from deposit',
              increased: 'Increase agreed deposit',
            }[action]
          }
          close={() => setAction(undefined)}
        >
          <EditForm
            submit={async (f, k) => {
              await save(
                '/leases/' + id + '/deposit',
                token,
                'POST',
                { kind: action, amount: amount(f), on: value(f, 'on'), note: value(f, 'note') },
                k,
              );
              setAction(undefined);
              refresh();
            }}
          >
            <p className="quiet">{{
              increased: 'Enter the extra deposit agreed. It is charged on the bill for the effective month.',
              waived: 'Waive part of the deposit still due. This reduces the agreed deposit and credits the bill.',
              applied: 'Use deposit money already held to pay the tenant’s bill. Both the held amount and the bill balance go down.',
              deducted: 'Pay an expense from deposit money already held. Enter the reason, such as a repair. Recording the expense here keeps it off the rent bill.',
              received: 'Record a separate payment specifically for the outstanding deposit. A payment already entered on the bill is accounted for automatically.',
              returned: 'Record money you have actually paid back to the tenant. This reduces the cash held as deposit.',
            }[action]}</p>
            <MoneyField />
            <Label title={action === 'increased' ? 'Effective date' : 'Transaction date'}>
              <input
                type="date"
                name="on"
                defaultValue={today()}
                max={action === 'increased' ? undefined : today()}
                required
              />
            </Label>
            <Label title={action === 'deducted' ? 'Expense description' : 'Reference (optional)'}>
              <input name="note" maxLength={500} required={action === 'deducted'} />
            </Label>
          </EditForm>
        </Dialog>
      )}
    </details>
  );
}
export function IdentityFiles({
  id,
  token,
  revision,
  refresh,
  agreement = false,
}: Props & { agreement?: boolean }) {
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState('');
  const [error, setError] = useState('');
  const path = '/leases/' + id + (agreement ? '/agreements' : '/cnic');
  const files = useResource<
    {
      slot: string;
      media_type: string;
      uploaded_at: string | null;
      version: string | null;
      valid_from: string | null;
      valid_until: string | null;
    }[]
  >(open ? path : null, token, revision);
  return (
    <details className="balance-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{agreement ? 'Lease agreement' : 'CNIC attachments'}</summary>
      <Feedback {...files} />
      {files.data?.map((f) => (
        <div className="statement-row" key={f.version ?? f.slot}>
          <span>
            <strong>
              {f.slot} · {f.version ? 'Previous copy' : 'Current copy'}
            </strong>
            <small>
              {f.uploaded_at ? new Date(f.uploaded_at).toLocaleString() : 'Upload date unavailable'}
            </small>
            {agreement && (f.valid_from || f.valid_until) && (
              <small>
                {f.valid_from ?? '—'} through {f.valid_until ?? '—'}
              </small>
            )}
          </span>
          <button
            className="text-button"
            onClick={async () => {
              try {
                const blob = await identityFile(
                  path + '/' + f.slot + (f.version ? '?version=' + f.version : ''),
                  token,
                  'GET',
                );
                if (!blob) return;
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download =
                  (agreement ? 'Lease-' : 'CNIC-') +
                  f.slot +
                  '.' +
                  ({ 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' }[f.media_type] ??
                    'bin');
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Download
          </button>
          {!f.version && (
            <button className="text-button" onClick={() => setRemove(f.slot)}>
              Remove
            </button>
          )}
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      <button className="button small" onClick={() => setEdit(true)}>
        {agreement ? 'Attach agreement' : 'Attach CNIC copy'}
      </button>
      {edit && (
        <Dialog
          title={agreement ? 'Attach lease agreement' : 'Attach CNIC copy'}
          close={() => setEdit(false)}
        >
          <EditForm
            submit={async (f) => {
              const file = f.get('file') as File;
              if (!file.size || file.size > 5242880) throw Error('Choose a file up to 5 MB.');
              const query = new URLSearchParams({ mode: value(f, 'mode') });
              for (const key of ['from', 'until', 'days']) if (f.get(key)) query.set(key, value(f, key));
              await identityFile(path + '/' + value(f, 'slot') + '?' + query, token, 'PUT', file);
              setEdit(false);
              refresh();
            }}
          >
            {agreement ? (
              <>
                <input type="hidden" name="slot" value="agreement" />
                <p className="quiet">
                  Stored as a private visual copy. Keep the signed original for signature verification.
                </p>
              </>
            ) : (
              <Label title="Document side" hint="Uploads are saved as clean document copies.">
                <select name="slot">
                  <option value="front">Front</option>
                  <option value="back">Back</option>
                  <option value="document">Complete document</option>
                </select>
              </Label>
            )}
            <Label title="When a copy already exists">
              <select name="mode">
                <option value="update">Update · keep previous copy</option>
                <option value="replace">Replace · permanently discard current copy</option>
              </select>
            </Label>
            {agreement && (
              <>
                <div className="field-pair">
                  <Label title="Valid from">
                    <input type="date" name="from" />
                  </Label>
                  <Label title="Valid through">
                    <input type="date" name="until" />
                  </Label>
                </div>
                <Label title="Remind before expiry (days)">
                  <input type="number" min="0" max="730" defaultValue="30" name="days" />
                </Label>
              </>
            )}
            <Label title={`PDF (up to ${agreement ? 20 : 4} pages), JPEG or PNG · 5 MB maximum`}>
              <input type="file" name="file" accept="application/pdf,image/jpeg,image/png" required />
            </Label>
          </EditForm>
        </Dialog>
      )}
      {remove && (
        <Dialog
          title={agreement ? 'Remove this agreement?' : 'Remove this CNIC copy?'}
          close={() => setRemove('')}
        >
          <EditForm
            label="Remove copy"
            submit={async () => {
              await identityFile(path + '/' + remove, token, 'DELETE');
              setRemove('');
              refresh();
            }}
          >
            <p>The selected copy will be deleted from this lease.</p>
          </EditForm>
        </Dialog>
      )}
    </details>
  );
}
