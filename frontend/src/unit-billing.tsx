import {useState} from 'react';
import {money,monthLabel,save,useResource,type Ledger,type Session} from './api';
import {PdfDownload} from './pdf-download';
import {PendingEntries} from './pending-entry';
import {amount,Dialog,EditForm,Feedback,Label,MoneyField,value} from './ui';

type Props = {unitId:string; month:string; session:Session; revision:number; refresh:()=>void};

export function UnitInvoice({unitId,month,session,revision,refresh}:Props){
  const [period,setPeriod]=useState(month);
  const lease=useResource<{id:string;resident:string}|null>(period?'/units/'+unitId+'/bill-lease?month='+period:null,session.token,revision);
  const path=lease.data?'/leases/'+lease.data.id:null;
  const ledger=useResource<Ledger>(path?path+'/ledger?month='+period:null,session.token,revision);
  const current=ledger.data?.current;
  return <section className="line-section"><h3>Monthly rent invoice <span>PKR</span></h3>
    {current && <dl className="unit-invoice-summary" aria-label={'Invoice summary for '+monthLabel(period)}>
      <div><dt>{current.opening<0?'Opening due':current.opening>0?'Opening credit':'Opening balance'}</dt><dd>{money(Math.abs(current.opening))}</dd></div>
      <div><dt>New charges</dt><dd>{money(current.charges)}</dd></div>
      <div><dt>Payments received</dt><dd>{money(current.paid)}</dd></div>
      <div><dt>{current.balance>0?'Credit balance':'Amount due'}</dt><dd>{money(Math.abs(current.balance))}</dd></div>
    </dl>}
    {current && current.supplierCredits>0 && <small className="unit-invoice-credit">Supplier payment credited · PKR {money(current.supplierCredits)}</small>}
    <Label title="Invoice month"><input type="month" value={period} onChange={e=>setPeriod(e.target.value)}/></Label>
    <Feedback {...lease}/><Feedback {...ledger}/>
    {lease.data===null && <p className="quiet">No lease was billed for this unit that month.</p>}
    {ledger.data && path && <>
      <p>{lease.data?.resident} · {monthLabel(period)}</p>
      <PendingEntries ledger={ledger.data} session={session} done={refresh}/>
      <PdfDownload key={path+period+revision} path={path+'/invoice?month='+period} token={session.token} filename={'rent-invoice-'+period+'.pdf'} label="Download PDF" issue/>
    </>}
  </section>;
}

export function UnitRent({unitId,month,session,revision,refresh}:Props){
  const [edit,setEdit]=useState(false);
  const path='/units/'+unitId+'/rent';
  const terms=useResource<{month:string;amount:string}[]>(path,session.token,revision);
  return <section className="line-section"><h3>Unit rent</h3>
    <Feedback {...terms}/>
    {terms.data?.map(term=><div className="statement-row" key={term.month}><span>From {monthLabel(term.month)}</span><strong>PKR {money(term.amount)}</strong></div>)}
    {terms.data?.length===0&&<p>Set the monthly rent before adding a lease.</p>}
    {session.user.role==='admin'&&<button className="button small" onClick={()=>setEdit(true)}>Set unit rent</button>}
    {edit&&<Dialog title="Set unit rent" close={()=>setEdit(false)}><EditForm submit={async f=>{
      await save(path,session.token,'PUT',{month:value(f,'month'),amount:amount(f)});setEdit(false);refresh();
    }}><Label title="Effective month"><input type="month" name="month" defaultValue={month} required/></Label><MoneyField title="Monthly rent (PKR)"/></EditForm></Dialog>}
  </section>;
}
