import { SupplierPayer } from './supplier-payer';
import { useState } from 'react';
import { PropertyPicker } from './properties';
import { draftParts, type Detail, newPart, scaled, type DraftTarget } from './shared-bill-model';
import { SplitEditor } from './shared-split-editor';
import { save } from './api';
import { EditForm, Label, value } from './ui';

export function UtilityTemplateForm({
  token,
  initial,
  month,
  done,
}: {
  initial?: Detail;
  token: string;
  month: string;
  done: () => void;
}) {
  const [property, setProperty] = useState(initial?.propertyId ?? ''),
    [parts, setParts] = useState(() => (initial ? draftParts(initial.parts, true, false) : [newPart()]));
  const [payer, setPayer] = useState(initial?.payer ?? ''),
    [lease, setLease] = useState(initial?.payerLease ?? '');
  const targets = (rows: DraftTarget[], weighted: boolean) =>
    rows.map((t) => ({ unit: t.unit, weight: weighted ? scaled(t.percent, 2, 'percentage') : 1 }));
  return (
    <EditForm
      label="Save monthly rule"
      unavailable={!property}
      submit={async (f, key) => {
        const title = value(f, 'title');
        const recipe = parts.map((p) => {
          const label = parts.length === 1 ? title : p.label;
          return p.method === 'meter'
            ? {
                label,
                method: p.method,
                meters: p.meters.map((m) => ({
                  id: m.id,
                  calculationOnly: m.calculationOnly,
                  label: m.label,
                  parent: m.parent,
                  split: m.weighted ? 'percent' : 'equal',
                  targets: targets(m.targets, m.weighted),
                })),
              }
            : { label, method: p.method, targets: targets(p.targets, p.method === 'percent') };
        });
        await save(
          initial ? '/utility-templates/' + initial.id : '/utility-templates',
          token,
          initial ? 'PUT' : 'POST',
          {
            propertyId: property,
            title,
            provider: value(f, 'provider'), reimbursementLabel: value(f,'reimbursementLabel'),
            payer: payer || null,
            payerLease: lease || null,
            start: value(f, 'start'),
            occupiedOnly: value(f, 'vacant') === 'occupied',
            parts: recipe,
          },
          key,
        );
        done();
      }}
    >
      <Label title="Utility name">
        <input
          name="title"
          defaultValue={initial?.title}
          maxLength={120}
          required
          placeholder="e.g. Building electricity"
        />
      </Label>
      <Label title="Provider (optional)">
        <input name="provider" maxLength={120} defaultValue={initial?.provider} />
      </Label>
      <Label title="Reimbursement description (optional)"><input name="reimbursementLabel" maxLength={120} defaultValue={initial?.reimbursementLabel} placeholder="Supplier reimbursement"/></Label>
      {initial ? (
        <p>{initial.property}</p>
      ) : (
        <PropertyPicker
          token={token}
          current={property}
          change={(id) => {
            setProperty(id);
            setPayer('');
            setLease('');
            setParts([newPart()]);
          }}
        />
      )}
      <Label title={initial ? 'Effective billing month' : 'First billing month'}>
        <input name="start" type="month" required defaultValue={month} />
      </Label>
      <Label title="Vacancies in equal splits">
        <select name="vacant" defaultValue={initial?.occupiedOnly ? 'occupied' : 'property'}>
          <option value="property">Landlord covers vacant units</option>
          <option value="occupied">Divide among occupied units</option>
        </select>
      </Label>
      {property &&
        parts.map((p, i) => (
          <SplitEditor
            key={p.id}
            part={p}
            property={property}
            token={token}
            configuring
            multiple={parts.length > 1}
            change={(next) => setParts(parts.map((old, j) => (j === i ? next : old)))}
            remove={() => setParts(parts.filter((old) => old.id !== p.id))}
          />
        ))}
      {property && (
        <SupplierPayer
          property={property}
          token={token}
          payer={payer}
          lease={lease}
          set={(p, l) => {
            setPayer(p);
            setLease(l);
          }}
        />
      )}
      {property && (
        <button type="button" className="text-button" onClick={() => setParts([...parts, newPart()])}>
          Add another component
        </button>
      )}
    </EditForm>
  );
}
