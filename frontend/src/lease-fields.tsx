import { useState } from 'react';
import { Label } from './ui';

const floors = [
  'Basement 3',
  'Basement 2',
  'Basement 1',
  'Ground floor',
  'First floor',
  'Second floor',
  'Third floor',
  'Fourth floor',
];
export function FloorField({ initial = '' }: { initial?: string }) {
  const numeric = /^Floor (\d+)$/.exec(initial);
  const [choice, setChoice] = useState(numeric ? 'number' : initial);
  return (
    <>
      <Label title="Floor (optional)">
        <select
          name={choice === 'number' ? undefined : 'floor'}
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
        >
          <option value="">Unspecified</option>
          {[...floors, ...(initial && !numeric && !floors.includes(initial) ? [initial] : [])].map((f) => (
            <option key={f}>{f}</option>
          ))}
          <option value="number">Another floor number…</option>
        </select>
      </Label>
      {choice === 'number' && (
        <Label title="Floor number">
          <input name="floorNumber" type="number" min={1} max={999} required defaultValue={numeric?.[1]} />
        </Label>
      )}
    </>
  );
}

export function DepartureFields({ month, start }: { month: string; start: string }) {
  const [last, setLast] = useState(month);
  const [custom, setCustom] = useState(false);
  return (
    <>
      <Label title="Move-out date">
        <input
          type="date"
          name="moveOut"
          required
          onChange={(e) => {
            if (!custom && e.target.value) setLast(e.target.value.slice(0, 7));
          }}
        />
      </Label>
      <Label title="Last month charged rent">
        <input
          type="month"
          name="end"
          min={start.slice(0, 7)}
          value={last}
          onChange={(e) => {
            setCustom(true);
            setLast(e.target.value);
          }}
          required
        />
      </Label>
      <Label
        title="New utility charges for the move-out month"
        hint="Previously posted bills keep their allocation."
      >
        <select name="utilities">
          <option value="outgoing">Departing tenant</option>
          <option value="property">Landlord covers</option>
          <option value="incoming">Next occupying tenant</option>
        </select>
      </Label>
    </>
  );
}
