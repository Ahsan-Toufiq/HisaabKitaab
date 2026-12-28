import {useState} from 'react';
import {can,save,useResource,type Ledger,type PendingEntry,type Session} from './api';
import {BillEditor} from './shared-expenses';
import type {Detail} from './shared-bill-model';
import {Dialog,EditForm,Feedback,MoneyField,Label,amount,value} from './ui';
import {monthLabel} from './api';

export function PendingEntries({ledger,session,done}:{ledger:Ledger;session:Session;done:()=>void}) {
  const [entry,setEntry]=useState<PendingEntry>();
  const detail=useResource<Detail>(entry?.kind==='utility'?'/utility-templates/'+entry.id+'?month='+entry.month:null,session.token);
  const finish=()=>{setEntry(undefined);done();};
  if(ledger.current.status!=='draft') return null;
  return <div className="notice">This bill is provisional. Complete the missing entries to finalize it.
    <ul>{ledger.pendingMonths?.flatMap(group=>group.awaiting?.map(item=><li key={item.month+item.kind+item.id}>
      {can(session.user,'billing')?<button className="text-button" onClick={()=>setEntry(item)}>Awaiting {item.title} · {monthLabel(item.month)}</button>:item.title+' · '+monthLabel(item.month)}
    </li>)??[])}</ul>
    {entry&&<Dialog title={entry.title+' · '+monthLabel(entry.month)} close={()=>setEntry(undefined)}>
      {entry.kind==='utility'?detail.data?<BillEditor ruleId={entry.id} fresh={!detail.data.previousId} editor={{kind:'reuse',bill:detail.data}} mayPay={can(session.user,'payments')} token={session.token} month={entry.month} done={finish}/>:<Feedback {...detail}/>:<EditForm submit={async f=>{
        await save('/charges/'+entry.id+'/entry',session.token,'PUT',{month:entry.month,amount:amount(f),reading:value(f,'reading')});finish();
      }}><MoneyField title="Total to split (PKR)"/><Label title="Meter reading or reference (optional)"><input name="reading" maxLength={500}/></Label></EditForm>}
    </Dialog>}
  </div>;
}
