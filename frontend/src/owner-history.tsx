import {useState} from 'react';
import {money,monthLabel,useResource,type Page} from './api';
import {Feedback,Label,PageNav} from './ui';

type Entry={source_row:number;month:string;expense:string;expense_note:string;consumption:string;consumption_note:string;bank_deposit:string;note:string};

export function OwnerHistory({token}:{token:string}){
  const [open,setOpen]=useState(false);
  const [period,setPeriod]=useState('');
  const [page,setPage]=useState(1);
  const result=useResource<Page<Entry>>(open?'/owner-history?page='+page+(period?'&month='+period:''):null,token);
  return <details className="balance-history" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Owner records</summary>
    <p className="quiet">Private expenses and bank entries from the previous system · PKR</p>
    <Label title="Filter by month"><input type="month" value={period} onChange={e=>{setPeriod(e.target.value);setPage(1);}}/></Label>
    <Feedback {...result}/>
    {result.data?.rows.length===0 && <p>No owner entries for this period.</p>}
    {result.data?.rows.map(row=><article className="occupancy" key={row.source_row}>
      <h3>{monthLabel(row.month)}</h3>
      {(Number(row.expense)!==0||row.expense_note) && <p><strong>Expenses · {money(row.expense)}</strong><br/>{row.expense_note}</p>}
      {(Number(row.consumption)!==0||row.consumption_note) && <p><strong>Other spending · {money(row.consumption)}</strong><br/>{row.consumption_note}</p>}
      {Number(row.bank_deposit)!==0 && <p>Bank deposit · {money(row.bank_deposit)}</p>}
      {row.note && <p>{row.note}</p>}
      <small>Source row {row.source_row}</small>
    </article>)}
    {result.data && <PageNav page={page} more={result.data.more} change={setPage}/>}
  </details>;
}
