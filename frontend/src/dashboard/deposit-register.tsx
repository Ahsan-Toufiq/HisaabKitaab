import { DataTable, Panel } from './controls';
import { amount, decimal, type Lease, type Report, type Unit } from './report';

const labels: Record<string,string> = {opening:'Opening held', initial:'Initial deposit agreed', increased:'Deposit increase',
  waived:'Unpaid deposit reduced', received:'Deposit received', funded:'From bill payment', applied:'Applied to bill',
  returned:'Returned to tenant', deducted:'Expense deducted'};

export function depositRegister(report:Report, units:Map<string,Unit>, leases:Lease[], to:string) {
  const groups = new Map(leases.map(l => [l.id, {lease:l, unit:units.get(l.unit_id)!, events:[] as NonNullable<Report['depositEvents']>}]));
  for (const event of report.depositEvents ?? []) {
    if (event.date.slice(0,7) <= to) groups.get(event.lease)?.events.push(event);
  }
  const entries = [...groups.values()].sort((a,b) => a.unit.property.localeCompare(b.unit.property) || a.unit.label.localeCompare(b.unit.label) || a.lease.arrival.localeCompare(b.lease.arrival));
  const columns = ['Date','Entry','Amount','Change to held','Held after','Note'];
  const statements = entries.map(({lease,unit,events}) => {
    const held = events.at(-1)?.held ?? 0;
    const rows = events.map(e => [e.date, labels[e.kind] ?? e.kind, decimal(e.amount), decimal(e.change), decimal(e.held),e.note]);
    return {lease,unit,held,rows};
  });
  const table = {title:'Deposits by unit',columns:['Property','Unit','Tenant',...columns],rows:statements.flatMap(s =>
    (s.rows.length ? s.rows : [['','No entries',0,0,0,'']]).map(row=>[s.unit.property,s.unit.label,s.lease.resident,...row]))};
  return {table,statements,columns};
}
export function DepositRegister({data,to,file}:{data:ReturnType<typeof depositRegister>;to:string;file:string}) {
  const {table,statements,columns}=data;
  return <Panel title="Deposits by unit" sub={'Lease history through ' + to + ' · PKR'} table={table} filename={file+'-deposit-register'} wide>
    {!statements.length && <p className="ins-empty">No leases in this selection.</p>}
    {statements.map(({lease,unit,held,rows}) => <details key={lease.id} className="deposit-disclosure">
      <summary><span>{unit.property} · {unit.label}<small>{lease.resident}</small></span><strong>Held {amount(held)}</strong></summary>
      <DataTable source={{title:lease.resident,columns,rows}}/>
    </details>)}
  </Panel>;
}
