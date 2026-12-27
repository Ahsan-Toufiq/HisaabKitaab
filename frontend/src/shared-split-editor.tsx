import { percentageInput, PercentageTotal } from './percentages';
import { useState } from 'react';
import { GitBranch, Plus, X } from 'lucide-react';
import { useResource, type Page, type Unit } from './api';
import { Feedback, Label, PagedFooter, SearchField, useList } from './ui';
import { newMeter, type DraftMeter, type DraftPart, type DraftTarget } from './shared-bill-model';

function Recipients({
  property,
  token,
  rows,
  weighted,
  change,
}: {
  property: string;
  token: string;
  rows: DraftTarget[];
  weighted: boolean;
  change: (rows: DraftTarget[]) => void;
}) {
  const list = useList();
  const units = useResource<Page<Unit>>('/properties/' + property + '/units?' + list.params, token);
  const choices = [{ id: 'property', label: 'Landlord’s share' }, ...(units.data?.rows ?? [])];
  function toggle(unit: string) {
    change(
      rows.some((t) => t.unit === unit)
        ? rows.filter((t) => t.unit !== unit)
        : [...rows, { unit, percent: '' }],
    );
  }
  return (
    <div className="recipients">
      <div className="split-caption">
        <strong>Split between</strong>
        <small>{rows.length} selected</small>
      </div>
      {(list.search || (units.data?.rows.length ?? 0) > 10 || units.data?.more) && (
        <SearchField value={list.search} change={list.setSearch} placeholder="Find a unit" />
      )}
      {(units.data?.rows.length ?? 0) > 1 && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            const selected = new Set(rows.map((t) => t.unit));
            change([
              ...rows,
              ...(units.data?.rows ?? [])
                .filter((u) => !selected.has(u.id))
                .slice(0, 200 - rows.length)
                .map((u) => ({ unit: u.id, percent: '' })),
            ]);
          }}
        >
          Select all units on this page
        </button>
      )}
      <div className="recipient-grid">
        {choices.map((unit) => {
          const selected = rows.find((t) => t.unit === unit.id);
          return (
            <div key={unit.id} className={'recipient' + (selected ? ' picked' : '')}>
              <label>
                <input
                  type="checkbox"
                  disabled={!selected && rows.length >= 200}
                  checked={!!selected}
                  onChange={() => toggle(unit.id)}
                />
                {unit.label}
              </label>
              {weighted && selected && (
                <label className="percentage">
                  <input
                    aria-label={'Percentage for ' + unit.label}
                    inputMode="decimal"
                    required
                    value={selected.percent}
                    onChange={(e) =>
                      percentageInput(e.target.value) && change(rows.map((t) => (t.unit === unit.id ? { ...t, percent: e.target.value } : t)))
                    }
                  />
                  %
                </label>
              )}
            </div>
          );
        })}
      </div>
      {weighted && <PercentageTotal values={rows.map(t => t.percent)} />}
      <Feedback {...units} />
      <PagedFooter list={list} data={units.data} />
    </div>
  );
}

export function SplitEditor({
  part,
  property,
  token,
  multiple,
  configuring = false,
  change,
  remove,
}: {
  part: DraftPart;
  property: string;
  token: string;
  configuring?: boolean;
  multiple: boolean;
  change: (p: DraftPart) => void;
  remove: () => void;
}) {
  function patchMeter(index: number, patch: Partial<DraftMeter>) {
    change({ ...part, meters: part.meters.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
  }
  const [expanded, setExpanded] = useState(true);
  return (
    <section className="split-editor">
      {multiple && (
        <>
          <div className="split-caption">
            <button
              type="button"
              className="text-button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
            >
              {part.label || 'Bill component'}
            </button>
            <button type="button" className="icon-button" aria-label="Remove component" onClick={remove}>
              <X size={15} />
            </button>
          </div>
          {expanded && (
            <div className="field-pair">
              <Label title="Component name">
                <input
                  required
                  maxLength={120}
                  placeholder="e.g. Service fee"
                  value={part.label}
                  onChange={(e) => change({ ...part, label: e.target.value })}
                />
              </Label>
              {!configuring && (
                <Label title="Component amount (PKR)">
                  <input
                    required
                    inputMode="decimal"
                    value={part.amount}
                    onChange={(e) => change({ ...part, amount: e.target.value })}
                  />
                </Label>
              )}
            </div>
          )}
        </>
      )}
      {(expanded || !multiple) && (
        <>
          <Label title="How is this cost shared?">
            <select
              value={part.method}
              onChange={(e) =>
                change({
                  ...part,
                  method: e.target.value as DraftPart['method'],
                  meters: e.target.value === 'meter' && !part.meters.length ? [newMeter()] : part.meters,
                })
              }
            >
              <option value="equal">Equal shares</option>
              <option value="percent">Percentages</option>
              <option value="meter">Meter readings</option>
            </select>
          </Label>
          {part.method !== 'meter' ? (
            <Recipients
              property={property}
              token={token}
              rows={part.targets}
              weighted={part.method === 'percent'}
              change={(targets) => change({ ...part, targets })}
            />
          ) : (
            <>
              <p className="quiet">
                Enter readings in the same unit for this component. Sub-meter usage is deducted from its
                parent before sharing the rest.
              </p>
              {part.meters.map((m, i) => (
                <div className="meter-block" key={m.id}>
                  <div className="split-caption">
                    <strong>
                      <GitBranch size={15} /> {m.parent ? 'Sub-meter' : 'Meter'}
                    </strong>
                    {part.meters.length > 1 && !part.meters.some((x) => x.parent === m.id) && (
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => change({ ...part, meters: part.meters.filter((x) => x.id !== m.id) })}
                      >
                        Remove meter
                      </button>
                    )}
                  </div>
                  <Label title="Meter name">
                    <input
                      required
                      maxLength={120}
                      placeholder="e.g. Building meter"
                      value={m.label}
                      onChange={(e) => patchMeter(i, { label: e.target.value })}
                    />
                  </Label>
                  {i > 0 && (
                    <Label title="Meter connection">
                      <select
                        value={m.parent ?? ''}
                        onChange={(e) => patchMeter(i, { parent: e.target.value || null })}
                      >
                        <option value="">Independent meter</option>
                        {part.meters.slice(0, i).map((parent, j) => (
                          <option key={parent.id} value={parent.id}>
                            Sub-meter of {parent.label || 'meter ' + (j + 1)}
                          </option>
                        ))}
                      </select>
                    </Label>
                  )}
                  {!configuring && (
                    <>
                      <div className="field-pair">
                        {(['opening', 'closing'] as const).map((field) => (
                          <Label
                            key={field}
                            title={field === 'opening' ? 'Opening reading' : 'Closing reading'}
                          >
                            <input
                              required
                              inputMode="decimal"
                              value={m[field]}
                              onChange={(e) => patchMeter(i, { [field]: e.target.value })}
                            />
                          </Label>
                        ))}
                      </div>
                      <details className="balance-history">
                        <summary>Reading dates</summary>
                        <div className="field-pair">
                          <Label title="Opening date">
                            <input
                              type="date"
                              value={m.openedOn ?? ''}
                              onChange={(e) => patchMeter(i, { openedOn: e.target.value })}
                            />
                          </Label>
                          <Label title="Closing date">
                            <input
                              type="date"
                              value={m.closedOn ?? ''}
                              onChange={(e) => patchMeter(i, { closedOn: e.target.value })}
                            />
                          </Label>
                        </div>
                      </details>
                    </>
                  )}
                  <Label title="Use of this meter">
                    <select value={m.calculationOnly ? 'rate' : 'charge'} onChange={e => patchMeter(i, {
                      calculationOnly: e.target.value === 'rate', targets: [], weighted: false
                    })}>
                      <option value="charge">Allocate cost to recipients</option>
                      <option value="rate">Calculation only · exclude cost from bills</option>
                    </select>
                  </Label>
                  {!m.calculationOnly && <><label className="meter-percent">
                    <input
                      type="checkbox"
                      checked={m.weighted}
                      onChange={(e) => patchMeter(i, { weighted: e.target.checked })}
                    />{' '}
                    Use percentages for this meter’s share
                  </label>
                  <Recipients
                    property={property}
                    token={token}
                    rows={m.targets}
                    weighted={m.weighted}
                    change={(targets) => patchMeter(i, { targets })}
                  /></>}
                </div>
              ))}
              <button
                type="button"
                className="button small"
                onClick={() => change({ ...part, meters: [...part.meters, newMeter()] })}
              >
                <Plus size={15} /> Add meter
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
