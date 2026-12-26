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
  const [action, setAction] = useState<'received' | 'returned' | 'deducted' | 'increased'>();
  const data = useResource<{
    agreed: number;
    initial: string;
    increases: { occurred_on: string; amount: string; note: string }[];
    events: { kind: string; amount: string; occurred_on: string; note: string }[];
  }>(open ? '/leases/' + id + '/deposit' : null, token, revision);
  const held =
    data.data?.events.reduce((sum, e) => sum + Number(e.amount) * (e.kind === 'received' ? 1 : -1), 0) ?? 0;
  return (
    <details className="balance-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Security deposit</summary>
      <Feedback {...data} />
      {data.data && (
        <>
          <p>
            Agreed · PKR {money(data.data.agreed)}　 Held · PKR {money(held)}
          </p>
          {data.data.increases?.map((e, i) => (
            <div key={i} className="statement-row">
              <span>
                {e.occurred_on} · Agreed increase<small>{e.note}</small>
              </span>
              <strong>+{money(e.amount)}</strong>
            </div>
          ))}
          {data.data.events.map((e, i) => (
            <div className="statement-row" key={i}>
              <span>
                {e.occurred_on} · {e.kind}
                <small>{e.note}</small>
              </span>
              {money(e.amount)}
            </div>
          ))}
          {!readOnly && (
            <div className="button-row">
              <button className="button small" onClick={() => setAction('increased')}>
                Increase deposit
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
            {action === 'deducted' && (
              <p className="quiet">
                Use for a cost covered by the deposit. This records the cost here without adding it to rent.
              </p>
            )}
            {action === 'increased' && (
              <p className="quiet">
                Enter the additional amount agreed. Record money received separately when the tenant pays.
              </p>
            )}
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
  const files = useResource<{ slot: string; media_type: string }[]>(open ? path : null, token, revision);
  return (
    <details className="balance-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{agreement ? 'Lease agreement' : 'CNIC attachments'}</summary>
      <Feedback {...files} />
      {files.data?.map((f) => (
        <div className="statement-row" key={f.slot}>
          <span>{f.slot}</span>
          <button
            className="text-button"
            onClick={async () => {
              try {
                const blob = await identityFile(path + '/' + f.slot, token, 'GET');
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
          <button className="text-button" onClick={() => setRemove(f.slot)}>
            Remove
          </button>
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
              await identityFile(path + '/' + value(f, 'slot'), token, 'PUT', file);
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
              <Label
                title="Document side"
                hint="Uploads are saved as clean document copies. Uploading to an occupied slot replaces its copy."
              >
                <select name="slot">
                  <option value="front">Front</option>
                  <option value="back">Back</option>
                  <option value="document">Complete document</option>
                </select>
              </Label>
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
