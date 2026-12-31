import {UnitInvoice,UnitRent} from './unit-billing';
import { FloorField, DepartureFields } from './lease-fields';
import { PropertyHistory } from './property-history';
import { IdentityFiles,TenancyFinance } from './tenancy-finance';
import { useState } from 'react';
import { Building2, ChevronRight, DoorOpen, Plus } from 'lucide-react';
import { can,identityFile, useInvoiceRevisionAvailable, money, monthLabel, save, useResource, type Page, type Property, type Session, type Unit } from './api';
import { amount, Dialog, EditForm, Empty, Feedback, Label, MoneyField, PagedFooter, SearchField, useList, value } from './ui';

export type ScreenProps = {
  session: Session; month: string; revision: number; refresh: () => void; notify: (value: string) => void;
};

export function Properties({ session, month, revision, refresh, notify }: ScreenProps) {
  const list = useList();
  const token = session.token;
  const hasInvoiceTerms = useInvoiceRevisionAvailable(session.user.role === 'admin');
  const properties = useResource<Page<Property>>('/properties?' + list.params, token, revision);
  const [chosen, choose] = useState<string>();
  const selected = properties.data?.rows.find(row => row.id === chosen) ?? properties.data?.rows[0];
  const [newProperty, setNewProperty] = useState<Property | 'new'>();
  const admin = session.user.role === 'admin';
  return <div className="ledger-layout configuration">
    <aside className="ledger-index">
      <div className="index-title"><h2>Properties</h2></div>
      <SearchField value={list.search} change={list.setSearch} placeholder="Find a property"/>
      <Feedback {...properties} retry={refresh}/>
      <div className="tenant-list">
        {properties.data?.rows.map(row => <button key={row.id} className={'tenant-row' + (selected?.id === row.id ? ' selected' : '')}
          aria-pressed={selected?.id === row.id} onClick={() => choose(row.id)}>
          <span className="avatar"><Building2 size={17}/></span><span className="tenant-label"><strong>{row.name}</strong>
          {row.address && <small>{row.address}</small>}</span><ChevronRight size={17}/>
        </button>)}
      </div>
      <PagedFooter list={list} data={properties.data}/>
      {admin && <button data-guide="property" className="button primary" onClick={() => setNewProperty('new')}><Plus size={16}/> Add property</button>}
    </aside>
    <section className="statement-page">
      {selected ? <PropertyDetail key={selected.id} property={selected} editProperty={() => setNewProperty(selected)} {...{ session, month, revision, refresh, notify }}/>
        : !properties.loading && <Empty title="No property selected">Create or select a property to manage its units.</Empty>}
    </section>
    {newProperty && <Dialog title={newProperty === 'new' ? 'Add property' : 'Edit property'} close={() => setNewProperty(undefined)}>
      <EditForm submit={async form => {
        const day = value(form, 'dueDay');
        const body = { name: value(form, 'name'), address: value(form, 'address'),
          payableFrom: form.has('payableFrom') ? value(form, 'payableFrom') : newProperty === 'new' ? '' : newProperty.payableFrom, dueDay: day ? Number(day) : null, paymentInstructions: value(form, 'paymentInstructions') };
        if (newProperty === 'new') {
          const result = await save<{ id: string }>('/properties', token, 'POST', body);
          list.setSearch(''); list.change(1); choose(result.id);
        } else await save('/properties/' + newProperty.id, token, 'PATCH', body);
        setNewProperty(undefined); refresh(); notify('Property saved.');
      }}>
        <Label title="Property name"><input name="name" defaultValue={newProperty === 'new' ? '' : newProperty.name} maxLength={120} required/></Label>
        <Label title="Address"><textarea name="address" defaultValue={newProperty === 'new' ? '' : newProperty.address} maxLength={500}/></Label>
        {hasInvoiceTerms && <Label title="Invoice payable from (optional)" hint="Printed on invoices, for example, the first day of each month.">
          <input name="payableFrom" maxLength={120} defaultValue={newProperty === 'new' ? '' : newProperty.payableFrom}/>
        </Label>}
        <Label title="Monthly due day (optional)" hint="Choose 1–31. Shorter months use their last day.">
          <input type="number" name="dueDay" min={1} max={31} step={1} defaultValue={newProperty === 'new' ? '' : newProperty.dueDay ?? ''}/>
        </Label>
        <Label title="Payment instructions (optional)" hint="Shown on statements and PDFs for this property.">
          <textarea name="paymentInstructions" rows={3} maxLength={500}
            defaultValue={newProperty === 'new' ? '' : newProperty.paymentInstructions}/>
        </Label>
      </EditForm>
    </Dialog>}
  </div>;
}

type Occupancy = { id: string; resident: string; start_month: string; end_month: string | null; phone: string | null;
  move_in:string|null;move_out:string|null;deposit_agreed:string;cnic: string | null; terms: { month: string; amount: number }[] };

function PropertyDetail({ property, editProperty, ...props }: ScreenProps & { property: Property; editProperty: () => void }) {
  const { session, revision, refresh, notify } = props;
  const list = useList();
  const token = session.token;
  const units = useResource<Page<Unit>>('/properties/' + property.id + '/units?' + list.params, token, revision);
  const [chosen, choose] = useState<string>();
  const selected = units.data?.rows.find(unit => unit.id === chosen) ?? units.data?.rows[0];
  const [edit, setEdit] = useState<'new' | Unit>();
  const admin = session.user.role === 'admin';
  return <>
    <header className="statement-heading"><div><div className="eyebrow">Property register</div><h2>{property.name}</h2><p>{property.address}</p></div></header>
    {admin && <div className="button-row"><button className="button" onClick={editProperty}>Edit property</button>
      <button data-guide="unit" className="button primary" onClick={() => setEdit('new')}><Plus size={16}/> Add unit</button></div>}
    {(property.dueDay || property.payableFrom || property.paymentInstructions) && <section className="line-section">
      <h3>Bill settings</h3>
      {property.payableFrom && <p>Invoice payable from: {property.payableFrom}</p>}
      {property.dueDay && <p>Monthly due day: {property.dueDay}</p>}
      {property.paymentInstructions && <p className="bill-note">{property.paymentInstructions}</p>}
    </section>}
    <PropertyHistory admin={admin} refresh={refresh} id={property.id} token={token} revision={revision}/>
    <div className="line-section"><h3>Units</h3>
      <SearchField value={list.search} change={list.setSearch} placeholder="Find a unit"/>
      <Feedback {...units} retry={refresh}/>
      {units.data?.rows.length === 0 && <Empty title="No units found"/>}
      <div className="unit-tabs" data-guide="lease">{units.data?.rows.map(unit => <button className="button small" aria-pressed={unit.id === selected?.id}
        onClick={() => choose(unit.id)} key={unit.id}><DoorOpen size={15}/>{unit.label}</button>)}</div>
      <PagedFooter list={list} data={units.data}/>
    </div>
    {selected && <UnitDetails key={selected.id} {...props} unit={selected} property={property} editUnit={() => setEdit(selected)}/>}
    {edit && <Dialog title={edit === 'new' ? 'Add unit' : 'Edit unit'} close={() => setEdit(undefined)}>
      <EditForm submit={async form => {
        const body = { label: value(form, 'label'),floor:form.get('floorNumber') ? value(form,'floorNumber') : value(form,'floor') };
        if (edit === 'new') {
          const unit = await save<Unit>('/properties/' + property.id + '/units', token, 'POST', body);
          choose(unit.id); list.setSearch(''); list.change(1);
        } else await save('/units/' + edit.id, token, 'PATCH', body);
        setEdit(undefined); refresh(); notify('Unit saved.');
      }}>
        <FloorField initial={edit==='new'?'':edit.floor}/>
        <Label title="Unit label"><input name="label" defaultValue={edit === 'new' ? '' : edit.label} maxLength={120} required/></Label>
      </EditForm>
    </Dialog>}
  </>;
}

function UnitDetails({ unit, property, editUnit, month, session, revision, refresh, notify }:
  ScreenProps & { unit: Unit; property: Property; editUnit: () => void }) {
  const list = useList();
  const leases = useResource<Page<Occupancy>>('/units/' + unit.id + '/leases?' + list.params, session.token, revision);
  const [edit, setEdit] = useState<Occupancy | 'new'>();
  const [uploadIssue, setUploadIssue] = useState('');
  const [leaving,setLeaving]=useState<Occupancy>();
  const existing = edit && edit !== 'new' ? edit : undefined;
  const admin = session.user.role === 'admin';
  return <section className="line-section">
    <h3>Unit {unit.label}{unit.floor && " · "+unit.floor}</h3>
    {admin && <div className="button-row"><button className="button small" onClick={editUnit}>Edit unit</button>
      <button className="button small" onClick={() => setEdit('new')}><Plus size={15}/> Move tenant in</button></div>}
    <UnitRent {...{unitId:unit.id,month,session,revision,refresh}}/>
    {can(session.user,'invoices') && <UnitInvoice key={unit.id+month} {...{unitId:unit.id,month,session,revision,refresh}}/>}
    <Feedback {...leases} retry={refresh}/>
    {uploadIssue && <p role="alert">{uploadIssue}</p>}
    {leases.data?.rows.length === 0 && <p className="quiet">No lease recorded for this unit.</p>}
    {leases.data?.rows.map(lease => <article className="occupancy" key={lease.id}>
      <div className="statement-row"><strong>{lease.resident}</strong>
        {admin && <button className="button small" onClick={() => setEdit(lease)}>Edit lease</button>}</div>
      {admin && !lease.end_month && <button className="text-button" onClick={()=>setLeaving(lease)}>Move tenant out</button>}
      <dl><dt>Occupancy</dt><dd>{lease.move_in || lease.start_month.slice(0,7)} — {lease.move_out || lease.end_month?.slice(0,7) || 'Ongoing'}</dd><dt>Billed from</dt><dd>{monthLabel(lease.start_month)}</dd>
        <dt>Through</dt><dd>{lease.end_month ? monthLabel(lease.end_month) : 'Ongoing'}</dd>
        {lease.terms.map(term => <div className="rent-term" key={term.month}><dt>Rent from {monthLabel(term.month)}</dt><dd>PKR {money(term.amount)}</dd></div>)}
        {admin && <><dt>CNIC</dt><dd>{lease.cnic || '—'}</dd><dt>Phone</dt><dd>{lease.phone || '—'}</dd></>}
      </dl>
      {admin && <><IdentityFiles id={lease.id} token={session.token} revision={revision} refresh={refresh}/><IdentityFiles agreement id={lease.id} token={session.token} revision={revision} refresh={refresh}/><TenancyFinance id={lease.id} token={session.token} revision={revision} refresh={refresh}/></>}
    </article>)}
    <PagedFooter list={list} data={leases.data}/>
    {leaving && <Dialog title={'Move out · '+leaving.resident} close={()=>setLeaving(undefined)}><EditForm label="Record move-out" submit={async f=>{
      await save('/leases/'+leaving.id,session.token,'PATCH',{end:value(f,'end'),moveOut:value(f,'moveOut'),utilities:value(f,'utilities')});setLeaving(undefined);refresh();notify('Move-out recorded.');
    }}><DepartureFields month={month} start={leaving.start_month}/></EditForm></Dialog>}
    {edit && <Dialog title={(existing ? 'Edit lease' : 'Add lease') + ' · ' + unit.label} close={() => setEdit(undefined)}>
      <EditForm submit={async form => {
        const body = { resident: value(form, 'resident'), start: value(form, 'start'), end: value(form, 'end') || undefined,
          moveIn:value(form,'moveIn') || null,moveOut:value(form,'moveOut') || null,depositAgreed:amount(form,'deposit'),cnic: value(form, 'cnic'), phone: value(form, 'phone') };
        if (existing) await save('/leases/' + existing.id + '/details', session.token, 'PUT', body);
        else {
          const file = form.get('identity');
          if (file instanceof File && file.size > 5242880) throw Error('Choose a CNIC copy up to 5 MB.');
          const lease = await save<{id:string}>('/leases', session.token, 'POST', { ...body, propertyId: property.id, unitId: unit.id });
          setUploadIssue('');
          if (file instanceof File && file.size) {
            try { await identityFile('/leases/' + lease.id + '/cnic/document', session.token, 'PUT', file); }
            catch (error) { setUploadIssue('Lease saved. CNIC upload failed. ' + (error as Error).message + ' Retry under CNIC attachments.'); }
          }
        }
        setEdit(undefined); refresh(); notify('Lease saved.');
      }}>
        <Label title="Tenant name"><input name="resident" defaultValue={existing?.resident} maxLength={120} required/></Label>
        <div className="field-pair"><Label title="CNIC (optional)" hint="13 digits, with or without dashes.">
          <input name="cnic" defaultValue={existing?.cnic ?? ''} placeholder="12345-1234567-1" maxLength={15}/></Label>
          <Label title="Phone (optional)"><input type="tel" name="phone" defaultValue={existing?.phone ?? ''} maxLength={24}/></Label></div>
        {!existing && <Label title="CNIC copy (optional)" hint="Upload a PDF of up to four pages, JPEG or PNG. Maximum 5 MB.">
          <input type="file" name="identity" accept="application/pdf,image/jpeg,image/png"/></Label>}
        <div className="field-pair">
          <Label title="First billed month" hint="Rent accrues from this month, including past months.">
            <input type="month" name="start" defaultValue={existing?.start_month.slice(0,7) ?? month} required/></Label>
          <Label title="Last billed month (optional)"><input type="month" name="end" defaultValue={existing?.end_month?.slice(0,7)}/></Label>
        </div>
        <div className="field-pair"><Label title="Move-in date"><input type="date" name="moveIn" defaultValue={existing?.move_in??''}/></Label>
          <Label title="Move-out date (optional)"><input type="date" name="moveOut" defaultValue={existing?.move_out??''}/></Label></div>
        {existing ? <input type="hidden" name="deposit" value={Number(existing.deposit_agreed)/100}/> : <MoneyField field="deposit" title="Initial agreed deposit (PKR)" initial="0"/>}
      </EditForm>
    </Dialog>}
  </section>;
}

export function PropertyPicker({ token, current, change }: { token: string; current: string; change: (id: string) => void }) {
  const list = useList();
  const result = useResource<Page<Property>>('/properties?' + list.params, token);
  return <div className="picker">
    <SearchField value={list.search} change={list.setSearch} placeholder="Search properties"/>
    <Label title="Property"><select name="property" value={current} onChange={event => change(event.target.value)} required>
      <option value="">Select a property</option>
      {current && !result.data?.rows.some(row => row.id === current) && <option value={current}>Current selection</option>}
      {result.data?.rows.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
    </select></Label>
    <Feedback {...result}/>
    <PagedFooter data={result.data} list={list}/>
  </div>;
}
