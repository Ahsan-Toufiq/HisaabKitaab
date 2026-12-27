import { Label } from './ui';
import type { DraftPart, DraftMeter } from './shared-bill-model';

export function MonthlyReadings({
  parts,
  change,
}: {
  parts: DraftPart[];
  change: (parts: DraftPart[]) => void;
}) {
  function patch(part: DraftPart, fields: Partial<DraftPart>) {
    change(parts.map((p) => (p.id === part.id ? { ...p, ...fields } : p)));
  }
  function update(part: DraftPart, meter: DraftMeter, fields: Partial<DraftMeter>) {
    patch(part, { meters: part.meters.map((m) => (m.id === meter.id ? { ...m, ...fields } : m)) });
  }
  return (
    <>
      {parts.map((p) => (
        <section key={p.id} className="split-editor">
          {parts.length > 1 && (
            <Label title={p.label + ' · PKR'}>
              <input
                inputMode="decimal"
                required
                value={p.amount}
                onChange={(e) => patch(p, { amount: e.target.value })}
              />
            </Label>
          )}
          {p.method === 'meter' &&
            p.meters.map((m) => (
              <div key={m.id} className="meter-block">
                <div className="split-caption">
                  <strong>{m.label}</strong>
                  {m.opening !== '' && <small>Previous reading · {m.opening}{m.sourceMonth && ' · '+m.sourceMonth}{m.openedOn && ' · '+m.openedOn}</small>}
                </div>
                {m.opening === '' && (
                  <Label title="Opening reading for this period">
                    <input
                      inputMode="decimal"
                      defaultValue=""
                      onBlur={(e) => update(p, m, { opening: e.target.value })}
                    />
                  </Label>
                )}
                <div className="field-pair">
                  <Label title="New closing reading">
                    <input
                      inputMode="decimal"
                      required
                      value={m.closing}
                      onChange={(e) => update(p, m, { closing: e.target.value })}
                    />
                  </Label>
                  <Label title="Reading date (optional)">
                    <input
                      type="date"
                      value={m.closedOn ?? ''}
                      onChange={(e) => update(p, m, { closedOn: e.target.value })}
                    />
                  </Label>
                </div>
              </div>
            ))}
        </section>
      ))}
    </>
  );
}
