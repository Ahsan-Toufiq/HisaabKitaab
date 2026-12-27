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
  'Fifth floor',
  'Sixth floor',
  'Seventh floor',
  'Eighth floor',
  'Ninth floor',
  'Tenth floor',
];
export function FloorField({ initial = '' }: { initial?: string }) {
  const ordinal = /^(\d+)(?:st|nd|rd|th)(?: floor)?$/i.exec(initial);
  if (ordinal && +ordinal[1] >= 1 && +ordinal[1] <= 10) initial = floors[3 + Number(ordinal[1])];
  initial =
    floors.find((f) =>
      [f.toLowerCase(), f.toLowerCase().replace(/ floor$/, '')].includes(initial.toLowerCase()),
    ) ?? initial;
  const numeric = /^(?:floor )?(\d+)$/i.exec(initial);
  const [number, setNumber] = useState(numeric?.[1] ?? '');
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
          <input
            name="floorNumber"
            inputMode="numeric"
            pattern="[1-9][0-9]{0,2}"
            maxLength={3}
            required
            value={number}
            onChange={(e) => {
              if (/^\d{0,3}$/.test(e.target.value)) setNumber(e.target.value);
            }}
          />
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
