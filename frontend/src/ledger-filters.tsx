import { ListFilter } from 'lucide-react';
import { useInvoiceRevisionAvailable, useResource, type Page, type Property, type Unit } from './api';
import { Feedback, Label, PagedFooter, useList } from './ui';

export const emptyFilters = { property: '', unit: '', tenant: '', status: 'all', overdue: false, tenancy: 'current' };
export type CollectionFilters = typeof emptyFilters;

const statuses = {
  all: 'All statuses', due: 'Amount due', unpaid: 'Unpaid', partial: 'Partially paid',
  paid: 'Paid', credit: 'Overpaid', draft: 'Pending entries',
};

export function LedgerFilters({ filters, change, token, revision,scopeOnly=false }: {
  scopeOnly?:boolean;filters: CollectionFilters;
  change: (filters: CollectionFilters) => void;
  token: string;
  revision: number;
}) {
  const canFilterTenancy = useInvoiceRevisionAvailable(!scopeOnly);
  const propertiesPage = useList();
  const unitsPage = useList();
  const properties = useResource<Page<Property>>('/properties?' + propertiesPage.params, token, revision);
  const units = useResource<Page<Unit>>(
    filters.property ? '/properties/' + filters.property + '/units?' + unitsPage.params : null,
    token, revision,
  );
  const selected = Object.entries(filters).filter(([key, value]) => value !== emptyFilters[key as keyof CollectionFilters]).length;
  function update(patch: Partial<CollectionFilters>) { change({ ...filters, ...patch }); }
  return <details className="ledger-filters">
    <summary><ListFilter size={16} aria-hidden/><span>{scopeOnly?'Filter billing desk':'Filter ledgers'}</span>{selected > 0 && <b>{selected}</b>}</summary>
    <div className="filter-fields">
      <Label title="Property"><select value={filters.property} onChange={e => {
        unitsPage.change(1); update({property: e.target.value, unit: ''});
      }}>
        <option value="">All properties</option>
        {filters.property && !properties.data?.rows.some(p => p.id === filters.property) && <option value={filters.property}>Selected property</option>}
        {properties.data?.rows.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></Label>
      <Feedback error={properties.error}/><PagedFooter list={propertiesPage} data={properties.data}/>
      {filters.property && <>
        <Label title="Unit"><select value={filters.unit} onChange={e => update({unit: e.target.value})}>
          <option value="">All units</option>
          {filters.unit && !units.data?.rows.some(u => u.id === filters.unit) && <option value={filters.unit}>Selected unit</option>}
          {units.data?.rows.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
        </select></Label>
        <Feedback error={units.error}/><PagedFooter list={unitsPage} data={units.data}/>
      </>}
      <Label title="Tenant name"><input value={filters.tenant} maxLength={120} onChange={e => update({tenant: e.target.value})}/></Label>
      {!scopeOnly && <Label title="Payment status"><select value={filters.status} onChange={e => update({status: e.target.value})}>
        {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></Label>}
      <div className="filter-actions">
        {!scopeOnly && <div className="tenancy-filter">
          <label><input type="checkbox" checked={filters.overdue} onChange={e => update({overdue: e.target.checked})}/> Overdue only</label>
          {canFilterTenancy && <label><input type="checkbox" checked={filters.tenancy !== 'current'}
            onChange={e => update({tenancy: e.target.checked ? 'all' : 'current'})}/> Include former tenants</label>}
          {canFilterTenancy && filters.tenancy !== 'current' && <select aria-label="Tenants to display" value={filters.tenancy} onChange={e => update({tenancy:e.target.value})}>
            <option value="all">Current and former tenants</option><option value="former">Former tenants only</option>
          </select>}
        </div>}
        {selected > 0 && <button className="text-button" onClick={() => change(emptyFilters)}>Clear filters</button>}
      </div>
    </div>
  </details>;
}
