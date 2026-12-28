import {createContext,useContext,useRef,useState,type ReactNode} from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { downloadTables, type Table } from './report';
export const ReportScope=createContext('');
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
  const panel=useRef<HTMLElement>(null);
  const menu=useRef<HTMLDetailsElement>(null);
  const scope=useContext(ReportScope);
  const [error,setError]=useState('');
  async function exportItem(format:'CSV'|'Excel'|'PDF'){
    if(menu.current) menu.current.open=false;
    setError('');
    try {
      if(format==='CSV') downloadTables([table],filename);
      if(format==='Excel'){
        const {downloadWorkbook}=await import('./workbook');
        await downloadWorkbook([table,{title:'Report selection',columns:['Filters'],rows:[[scope]]}],filename);
      }
      if(format==='PDF' && panel.current){
        const target=panel.current;
        target.dataset.printTarget='true';
        const previous=document.title;
        document.title=title;
        const reset=()=>{delete target.dataset.printTarget;document.title=previous;};
        window.addEventListener('afterprint',reset,{once:true});
        window.print();
      }
    } catch {setError('The file could not be prepared. Please retry.');}
  }
  return (
    <section ref={panel} className={'ins-panel' + (wide ? ' ins-wide' : '')}>
      <header>
        <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
        <details className="ins-export" ref={menu}><summary aria-label={'Export '+title}><ArrowDownToLine size={16}/> Export</summary>
          <div>{(['Excel','CSV','PDF'] as const).map(format=><button key={format} onClick={()=>exportItem(format)}>{format==='PDF'?'Print / save PDF':format}</button>)}</div>
        </details>
      </header>
      <p className="ins-print-scope">{scope}</p>
      {error && <p role="alert">{error}</p>}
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
