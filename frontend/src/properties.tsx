import { useState } from 'react';
import { Building2, ChevronRight, DoorOpen, Plus } from 'lucide-react';
import { save, useResource, type Page, type Property, type Session, type Unit } from './api';
import { amount, Dialog, EditForm, Empty, Feedback, Label, MoneyField, PagedFooter, SearchField, useList, value } from './ui';

export type ScreenProps = {
  session: Session; month: string; revision: number; refresh: () => void; notify: (value: string) => void;
};

export function Properties({ session, month, revision, refresh, notify }: ScreenProps) {
  const list = useList();
  const token = session.token;
  const properties = useResource<Page<Property>>('/properties?' + list.params, token, revision);
  const [chosen, choose] = useState<string>();
  const selected = properties.data?.rows.find(row => row.id === chosen) ?? properties.data?.rows[0];
  const [newProperty, setNewProperty] = useState(false);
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
      {admin && <button className="button primary" onClick={() => setNewProperty(true)}><Plus size={16}/> Add property</button>}
    </aside>
    <section className="statement-page">
      {selected ? <PropertyDetail key={selected.id} property={selected} {...{ session, month, revision, refresh, notify }}/>
        : !properties.loading && <Empty title="No property selected">Create or select a property to manage its units.</Empty>}
    </section>
    {newProperty && <Dialog title="Add property" close={() => setNewProperty(false)}>
      <EditForm submit={async form => {
        const result = await save<{ id: string }>('/properties', token, 'POST', { name: value(form, 'name'), address: value(form, 'address') });
        list.setSearch(''); list.change(1); choose(result.id); setNewProperty(false); refresh(); notify('Property added.');
      }}>
        <Label title="Property name"><input name="name" maxLength={120} required/></Label>
        <Label title="Address"><textarea name="address" maxLength={500}/></Label>
      </EditForm>
    </Dialog>}
  </div>;
}

function PropertyDetail({ property, session, month, revision, refresh, notify }: ScreenProps & { property: Property }) {
  const list = useList();
  const token = session.token;
  const units = useResource<Page<Unit>>('/properties/' + property.id + '/units?' + list.params, token, revision);
  const [edit, setEdit] = useState<'unit' | Unit>();
  const admin = session.user.role === 'admin';
  return <>
    <header className="statement-heading"><div><div className="eyebrow">Property register</div><h2>{property.name}</h2><p>{property.address}</p></div>
      {admin && <button className="button primary" onClick={() => setEdit('unit')}><Plus size={16}/> Add unit</button>}
    </header>
    <SearchField value={list.search} change={list.setSearch} placeholder="Find a unit"/>
    <Feedback {...units} retry={refresh}/>
    {units.data?.rows.length === 0 && <Empty title="No units found">Units hold leases and shared billing assignments.</Empty>}
    <div className="line-section">
      {units.data?.rows.map(unit => <div className="statement-row" key={unit.id}><span className="row-icon"><DoorOpen size={17}/> Unit {unit.label}</span>
        {admin && <button className="button small" onClick={() => setEdit(unit)}><Plus size={15}/> Add lease</button>}
      </div>)}
    </div>
    <PagedFooter list={list} data={units.data}/>
    {edit && <Dialog title={edit === 'unit' ? 'Add unit' : 'Add lease · ' + edit.label} close={() => setEdit(undefined)}>
      <EditForm submit={async form => {
        if (edit === 'unit') await save('/properties/' + property.id + '/units', token, 'POST', { label: value(form, 'label') });
        else await save('/leases', token, 'POST', {
          propertyId: property.id, unitId: edit.id, resident: value(form, 'resident'), start: value(form, 'start'),
          end: value(form, 'end') || undefined, amount: amount(form),
        });
        notify(edit === 'unit' ? 'Unit added.' : 'Lease opened. Find it in Tenant ledgers.'); setEdit(undefined); refresh();
      }}>
        {edit === 'unit' ? <Label title="Unit label"><input name="label" placeholder="e.g. 2B" maxLength={120} required/></Label> : <>
          <Label title="Tenant name"><input name="resident" maxLength={120} required/></Label>
          <div className="field-pair">
            <Label title="First billed month"><input type="month" name="start" defaultValue={month} required/></Label>
            <Label title="Last billed month (optional)"><input type="month" name="end"/></Label>
          </div>
          <MoneyField title="Monthly base rent (PKR)"/>
        </>}
      </EditForm>
    </Dialog>}
  </>;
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
