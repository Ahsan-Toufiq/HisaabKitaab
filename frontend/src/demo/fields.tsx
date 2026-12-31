import type { ReactNode } from 'react';
import { Label, value } from '../ui';
import { months, type Portfolio } from './portfolio';
import { monthName } from '../dashboard/report';
export type Props = {
  data: Portfolio;
  save: (next: Portfolio, message: string) => void;
};
export type OpenLedger = (id: string, month: string) => void;
export function required(form: FormData, key: string) {
  const text = value(form, key);
  if (!text) throw new Error('Enter a value before saving.');
  return text;
}
export function FormText({
  title,
  name,
  initial,
}: {
  title: string;
  name: string;
  initial?: string;
}) {
  return (
    <Label title={title}>
      <input name={name} maxLength={90} defaultValue={initial} required />
    </Label>
  );
}
export function Heading({
  title,
  kicker,
  action,
}: {
  title: string;
  kicker: string;
  action?: ReactNode;
}) {
  return (
    <header className="demo-heading">
      <div>
        <small>{kicker}</small>
        <h2>{title}</h2>
      </div>
      {action}
    </header>
  );
}
export function MonthSelect({
  month,
  setMonth,
  options = months,
}: {
  month: string;
  setMonth: (m: string) => void;
  options?: string[];
}) {
  return (
    <label className="demo-month">
      Statement month
      <select
        aria-label="Statement month"
        value={month}
        onChange={(e) => setMonth(e.target.value)}
      >
        {options.map((m) => (
          <option value={m} key={m}>
            {monthName(m)}
          </option>
        ))}
      </select>
    </label>
  );
}
