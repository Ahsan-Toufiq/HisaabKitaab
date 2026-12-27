import { useResource, type Page, type Lease } from './api';
import { Label, PagedFooter, SearchField, useList } from './ui';

export function SupplierPayer({
  property,
  token,
  payer,
  lease,
  set,
}: {
  property: string;
  token: string;
  payer: string;
  lease: string;
  set: (payer: string, lease: string) => void;
}) {
  const list = useList();
  const tenants = useResource<Page<Lease>>(
    payer === 'tenant' && property ? '/leases?property=' + property + '&' + list.params : null,
    token,
  );
  return (
    <>
      <Label title="Supplier paid by">
        <select value={payer} onChange={(e) => set(e.target.value, '')}>
          <option value="">Unpaid</option>
          <option value="tenant">Tenant</option>
          <option value="landlord">Landlord</option>
          <option value="manager">Property manager</option>
        </select>
      </Label>
      {payer === 'tenant' && (
        <>
          <SearchField value={list.search} change={list.setSearch} placeholder="Find paying tenant" />
          <Label title="Paying lease">
            <select required value={lease} onChange={(e) => set(payer, e.target.value)}>
              <option value="">Choose tenant</option>
              {lease && !tenants.data?.rows.some((l) => l.id === lease) && (
                <option value={lease}>Scheduled paying tenant</option>
              )}
              {tenants.data?.rows.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.resident} · {l.label}
                </option>
              ))}
            </select>
          </Label>
          <PagedFooter list={list} data={tenants.data} />
        </>
      )}
    </>
  );
}
