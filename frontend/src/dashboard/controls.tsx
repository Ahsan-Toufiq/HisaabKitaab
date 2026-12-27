import type { ReactNode } from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { downloadTables, type Table } from './report';
type Option = { id: string; name: string };
export function Select({
  label,
  value,
  options,
  onChange,
  all,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
  all?: string;
}) {
  return (
    <label className="ins-filter">
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {all && <option value="">{all}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Panel({
  title,
  sub,
  table,
  filename,
  children,
  wide = false,
}: {
  title: string;
  sub?: string;
  table: Table;
  filename: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section className={'ins-panel' + (wide ? ' ins-wide' : '')}>
      <header>
        <div>
          <h3>{title}</h3>
          {sub && <p>{sub}</p>}
        </div>
        <button
          type="button"
          className="ins-icon"
          title={'Download ' + title + ' as CSV'}
          aria-label={'Download ' + title + ' as CSV'}
          onClick={() => downloadTables([table], filename)}
        >
          <ArrowDownToLine size={16} />
        </button>
      </header>
      {children}
    </section>
  );
}

export function DataTable({ source }: { source: Table }) {
  if (!source.rows.length) return <p className="ins-empty">No recorded activity in this period.</p>;
  return (
    <div className="ins-scroll">
      <table>
        <thead>
          <tr>
            {source.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {source.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>
                  {typeof cell === 'number'
                    ? cell.toLocaleString('en-PK', { maximumFractionDigits: 2 })
                    : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
