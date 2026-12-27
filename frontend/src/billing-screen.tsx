import {LedgerFilters,emptyFilters} from './ledger-filters';
import { percentageInput, PercentageTotal } from './percentages';
import { UtilityTemplateForm } from './utility-template-form';
import {UtilityRules} from './utility-rules';
import { BillEditor, SharedExpenses } from './shared-expenses';
import { useState } from 'react';
import { CalendarDays, Plus, ReceiptText } from 'lucide-react';
import { can, money, monthLabel, save, useResource, type BillingTarget,type Charge, type Lease, type Page, type Unit } from './api';
import { PropertyPicker, type ScreenProps } from './properties';
import { amount, Dialog, EditForm, Empty, Feedback, Label, MoneyField, PagedFooter, PageNav, SearchField, useList, value } from './ui';

export function Billing({ returnToLedger,initial,session, month, revision, refresh, notify }: ScreenProps & {initial?:BillingTarget;returnToLedger:()=>void}) {
  const [mode, setMode] = useState<'variable' | 'rules'>('variable');
  const [page, setPage] = useState(1);
  const [edit, open] = useState<{ kind: 'new' } | { kind: 'entry' | 'end'; charge: Charge } | {kind:'pending';charge:Pick<Charge,'id'|'title'|'property'|'entered'|'reading'>} | undefined>(initial?.kind==='variable'?{kind:'pending',charge:{...initial,entered:null,reading:null}}:undefined);
  const [oneTime,setOneTime]=useState(false);
  const [ruleType, setRuleType] = useState('amount');
  const token = session.token;
  const [filters,setFilters]=useState({...emptyFilters,property:initial?.propertyId??''});
  const [jump,setJump]=useState(initial);
  const qs=new URLSearchParams();for(const k of ['property','unit','tenant'] as const)if(filters[k])qs.set(k,filters[k]);
  const scope='&'+qs;
  const admin = session.user.role === 'admin';
  const result = useResource<Page<Charge>>('/charges?' + new URLSearchParams({ month, mode, page: String(page) })+scope, token, revision);
  const done = (message: string) => { open(undefined); refresh(); notify(message);if(initial && edit?.kind==='pending')returnToLedger(); };
  return <section className="wide-page">
    <div className="section-heading"><div><p className="eyebrow">{monthLabel(month)}</p><h2>Billing desk</h2>
      <p>Enter utility amounts and manage scheduled charges.</p></div>
      <div className="button-row">{can(session.user,'billing') && <button className="button" onClick={()=>setOneTime(true)}>Add one-time bill</button>}{admin && <button className="button primary" onClick={() => { setRuleType('amount'); open({ kind: 'new' }); }}><Plus size={16}/> New charge rule</button>}</div>
    </div>
    <LedgerFilters scopeOnly filters={filters} change={f=>{setFilters(f);setPage(1)}} token={token} revision={revision}/>
    <div className="segmented" aria-label="Billing views">
      <button aria-pressed={mode === 'variable'} onClick={() => { setMode('variable'); setPage(1); }}><ReceiptText size={16}/> Monthly entries</button>
      <button aria-pressed={mode === 'rules'} onClick={() => { setMode('rules'); setPage(1); }}><CalendarDays size={16}/> Charge rules</button>
    </div>
    <Feedback {...result} retry={refresh}/>
    {result.data?.rows.length === 0 && <Empty title={mode === 'variable' ? 'No variable charges scheduled' : 'No fixed or variable amount rules'}>
      {mode === 'variable' ? 'Variable utilities scheduled for this month will appear here.' : 'Add a fixed or variable charge for one or more units.'}
    </Empty>}
    <div className="data-list">
      {result.data?.rows.map(row => <div className="data-row" key={row.id}>
        <div><strong>{row.title}{row.credit && " · Credit"}</strong><small>{row.property} · {row.target_count} {row.target_count === 1 ? 'unit' : 'units'}</small></div>
        {mode === 'variable' ? <>
          <span className={'status ' + (row.entered === null ? 'draft' : 'settled')}>{row.entered === null ? 'Needs amount' : 'PKR ' + money(row.entered)}</span>
          {can(session.user, 'billing') && <button className="button small" onClick={() => open({ kind: 'entry', charge: row })}>{row.entered === null ? 'Enter amount' : 'Edit amount'}</button>}
        </> : <>
          <span className="quiet">{row.kind === 'fixed' ? 'PKR ' + money(row.amount ?? 0) : 'Variable'} · {row.interval_months === 1 ? 'Monthly' : 'Every ' + row.interval_months + ' months'}
            {row.end_month && <small>Through {monthLabel(row.end_month)}</small>}</span>
          {admin && <button className="button small" onClick={() => open({ kind: 'end', charge: row })}>Set last month</button>}
        </>}
      </div>)}
    </div>
    <PageNav page={page} more={Boolean(result.data?.more)} change={setPage}/>
    <UtilityRules afterPost={initial && jump?returnToLedger:undefined} clearJump={()=>setJump(undefined)} scope={scope} initialSeries={jump?.kind==='utility' && jump.month===month?jump.id:undefined} key={mode+month} view={mode} {...{session,month,revision,refresh,notify}}/>
    {mode==='variable' && <SharedExpenses scope={scope} key={month} {...{session,month,revision,refresh,notify}}/>}
    {oneTime && <Dialog title="Add one-time bill" close={()=>setOneTime(false)}><BillEditor mayPay={can(session.user,'payments')} editor={{kind:'new'}} month={month} token={token} done={()=>{setOneTime(false);done('Supplier bill posted.')}}/></Dialog>}
    {edit?.kind === 'new' && <Dialog title="New charge rule" close={() => open(undefined)}>
      <Label title="Rule type"><select value={ruleType} onChange={e=>setRuleType(e.target.value)}>
        <option value="amount">Fixed or variable amount</option><option value="utility">Shared utility or metered bill</option>
      </select></Label>
      {ruleType === 'utility' ? <UtilityTemplateForm token={token} month={month} done={()=>done('Monthly utility rule added.')}/> :
        <RuleForm token={token} month={month} done={() => done('Charge rule added.')}/>}
    </Dialog>}
    {(edit?.kind === 'entry' || edit?.kind === 'pending') && <Dialog title={edit.charge.title} close={() => open(undefined)}>
      <EditForm submit={async form => {
        await save('/charges/' + edit.charge.id + '/entry', token, 'PUT', { month, amount: amount(form), reading: value(form, 'reading') });
        done('Monthly expense saved.');
      }}>
        <p className="quiet">{edit.charge.property} · {monthLabel(month)}</p>
        <MoneyField title="Total to split (PKR)" initial={edit.charge.entered === null ? undefined : (Number(edit.charge.entered) / 100).toFixed(2)}/>
        <Label title="Meter reading or reference (optional)"><input name="reading" maxLength={500} defaultValue={edit.charge.reading ?? ''}/></Label>
      </EditForm>
    </Dialog>}
    {edit?.kind === 'end' && <Dialog title={'Set last month · ' + edit.charge.title} close={() => open(undefined)}>
      <EditForm submit={async form => {
        await save('/charges/' + edit.charge.id, token, 'PATCH', { end: value(form, 'end') }); done('Charge schedule updated.');
      }}>
        <Label title="Last month eligible for billing"><input name="end" type="month" min={edit.charge.start_month.slice(0, 7)}
          max={edit.charge.end_month?.slice(0, 7)} defaultValue={edit.charge.end_month?.slice(0, 7) || month} required/></Label>
      </EditForm>
    </Dialog>}
  </section>;
}

function RuleForm({ token, month, done }: { token: string; month: string; done: () => void }) {
  const [property, setProperty] = useState('');
  const [kind, setKind] = useState('fixed');
  const [split, setSplit] = useState('equal');
  const [scope, setScope] = useState<'unit' | 'resident'>('unit');
  const [selection, setSelection] = useState<Record<string, { unit: Unit; leaseId?: string; weight: string }>>({});
  const list = useList();
  const choices = useResource<Page<Unit | Lease>>(property ? (scope === 'unit'
    ? '/properties/' + property + '/units?' + list.params : '/leases?property=' + property + '&' + list.params) : null, token);
  const displayUnit = (choice: Unit | Lease) => 'unit_id' in choice
    ? { id: choice.unit_id, label: choice.resident + ' · ' + choice.label } : choice;
  const selected = Object.values(selection);
  function toggle(choice: Unit | Lease) {
    const unit = displayUnit(choice);
    setSelection(previous => {
      const next = { ...previous };
      if (next[unit.id]) delete next[unit.id];
      else next[unit.id] = { unit, leaseId: 'unit_id' in choice ? choice.id : undefined, weight: '' };
      return next;
    });
  }
  return <EditForm unavailable={!selected.length || (split === 'percentage' && (selected.some(t=>!(Number(t.weight)>0)) || selected.reduce((s,t)=>s + Math.round(Number(t.weight)*100),0) !== 10000))} submit={async form => {
    const targets = selected.map(({ unit, leaseId, weight }) => {
      if (split === 'percentage' && !/^\d{1,3}(\.\d{1,2})?$/.test(weight)) throw new Error('Enter a percentage for every selected unit.');
      return { unitId: unit.id, leaseId, weight: split === 'equal' ? 1 : Math.round(Number(weight) * 100) };
    });
    await save('/charges', token, 'POST', {
      propertyId: property, title: value(form, 'title'),credit:value(form,'effect')==='credit', kind, amount: kind === 'fixed' ? amount(form) : undefined,
      start: value(form, 'start'), end: value(form, 'end') || undefined, interval: Number(value(form, 'interval')), split, targets,
    });
    done();
  }}>
    <Label title="Effect on monthly bill"><select name="effect"><option value="charge">Charge tenant</option><option value="credit">Credit tenant · reduce bill</option></select></Label>
    <Label title="Description"><input name="title" maxLength={120} required placeholder="e.g. Common-area electricity"/></Label>
    <PropertyPicker token={token} current={property} change={id => {
      setProperty(id); setSelection({}); list.setSearch(''); list.change(1);
    }}/>
    <div className="field-pair">
      <Label title="Charge type"><select value={kind} onChange={event => setKind(event.target.value)}><option value="fixed">Fixed recurring</option><option value="variable">Variable entry</option></select></Label>
      <Label title="Repeat every (months)"><input name="interval" type="number" min={1} max={60} defaultValue={1} required/></Label>
    </div>
    {kind === 'fixed' && <MoneyField title="Total per cycle (PKR)"/>}
    <div className="field-pair">
      <Label title="First billed month"><input type="month" name="start" defaultValue={month} required/></Label>
      <Label title="Last billed month (optional)"><input type="month" name="end"/></Label>
    </div>
    <Label title="Split method"><select value={split} onChange={event => setSplit(event.target.value)}>
      <option value="equal">Equal across selected units</option><option value="percentage">Custom percentages</option></select></Label>
    {property && <div className="picker">
      <Label title="Apply to"><select value={scope} onChange={event => {
        setScope(event.target.value as typeof scope); setSelection({}); list.setSearch(''); list.change(1);
      }}><option value="unit">Selected units</option><option value="resident">Selected tenants</option></select></Label>
      <SearchField value={list.search} change={list.setSearch} placeholder={scope === 'unit' ? 'Filter units' : 'Filter tenants'}/>
      <Feedback {...choices}/>
      {scope === 'unit' && choices.data && <button type="button" className="text-button" onClick={() => setSelection(previous => {
        const next = { ...previous };
        for (const choice of (choices.data?.rows ?? [])) {
          if (Object.keys(next).length >= 200) break;
          const unit = displayUnit(choice);
          next[unit.id] ||= { unit, weight: '' };
        }
        return next;
      })}>Select all units on this page</button>}
      <div className="unit-choices">
        {choices.data?.rows.map(choice => {
          const unit = displayUnit(choice);
          const prior = selection[unit.id];
          const leaseId = 'unit_id' in choice ? choice.id : undefined;
          const checked = Boolean(prior && prior.leaseId === leaseId);
          return <label key={choice.id}><input type="checkbox" checked={checked}
            disabled={!checked && (Boolean(prior) || selected.length >= 200)} onChange={() => toggle(choice)}/>{unit.label}</label>;
        })}
      </div>
      <PagedFooter list={list} data={choices.data}/>
      <small>{selected.length} selected. {scope === 'unit'
        ? 'Vacant unit shares stay with the property.'
        : 'Charges end for each tenant when their lease ends. Their share stays with the property.'}</small>
    </div>}
    {split === 'percentage' && selected.map(({ unit, weight }) =>
      <Label key={unit.id} title={'Unit ' + unit.label + ' (%)'}><input inputMode="decimal" value={weight} required
        onChange={event => percentageInput(event.target.value) && setSelection(previous => ({ ...previous, [unit.id]: { ...previous[unit.id], weight: event.target.value } }))}/></Label>)}
    {split === 'percentage' && <PercentageTotal values={selected.map(t=>t.weight)}/>}
  </EditForm>;
}
