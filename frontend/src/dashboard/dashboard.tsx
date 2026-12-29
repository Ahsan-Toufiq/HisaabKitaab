import { useMemo, useState, type ReactNode } from 'react';
import {
  Building2,
  CircleDollarSign,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  Printer,
  Receipt,
  Wallet,
} from 'lucide-react';
import { monthNow, useResource, type Session } from '../api';
import { BalanceChart, Distribution, TrendChart } from './charts';
import { amount, annualTable, monthName, sum, type Report } from './report';
import { buildReportModel, reportMonths, palette } from './model';
import { ReportScope, Panel, Select, DataTable } from './controls';
import { depositRegister, DepositRegister } from './deposit-register';
import { StatementRegister } from './statement-register';
import './dashboard.css';

type Role = Session['user']['role'];
type OpenLedger = (id: string, month: string) => void;
const rangeOptions = (items: string[]) => items.map((id) => ({ id, name: monthName(id) }));
export function ReportView({
  report,
  role,
  openLedger,
  tools,
}: {
  report: Report;
  role: Role;
  openLedger?: OpenLedger;
  tools?: ReactNode;
}) {
  const resident = role === 'resident';
  const months = reportMonths(report.end);
  const [from, setFrom] = useState(months[0]),
    [to, setTo] = useState(report.end);
  const [property, setProperty] = useState(''),
    [floor, setFloor] = useState(''),
    [unit, setUnit] = useState(''),
    [lease, setLease] = useState('');
  const {
    unitsById,
    leasesById,
    propertyUnits,
    floorUnits,
    selectedUnits,
    availableLeases,
    rows,
    end,
    paid,
    charges,
    asOf,
    occupied,
    points,
    distribution,
    methods,
    pending,
    provisional,
    propertyOptions,
    scopeLabel,
    file,
    occupancyVisible,
    balances,
    nameFor,
    unitFor,
    trend,
    history,
    historyTable,
    breakdown,
    channels,
    balanceTable,
    review,
    overview,
    deposits,
    stock,
    costs,
    timing,
    properties,
  } = useMemo(
    () => buildReportModel(report, role, { from, to, property, floor, unit, lease }),
    [report, role, from, to, property, floor, unit, lease],
  );
  const register = useMemo(()=>depositRegister(report, unitsById, availableLeases.filter(l=>(!lease || lease===l.id) && l.arrival<=asOf),to),
    [report,unitsById,availableLeases,lease,asOf,to]);
  const [exporting, setExporting] = useState(false),
    [exportError, setExportError] = useState('');
  async function exportAll() {
    setExporting(true);
    setExportError('');
    try {
      const { downloadWorkbook } = await import('./workbook');
      await downloadWorkbook(
        [
          overview,
          trend,
          historyTable,
          breakdown,
          channels,
          balanceTable,
          costs,
          timing,
          ...((report.depositsVisible ?? role !== 'manager') ? [deposits,register.table] : []),
          ...(resident ? [] : [properties]),
          ...(occupancyVisible ? [stock] : []),
          review,
          annualTable(rows, leasesById, unitsById),
        ],
        file + '-report',
      );
    } catch {
      setExportError('The workbook could not be downloaded. Try again or use a section’s CSV download.');
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="ins-report">
      <div className="ins-intro">
        <div>
          <p className="ins-kicker">{resident ? 'Resident dashboard' : 'Management dashboard'}</p>
          <h2>{resident ? 'Your rent overview' : 'Portfolio overview'}</h2>
          <p>
            {scopeLabel} <span>·</span> {monthName(from)} – {monthName(to)}
          </p>
        </div>
        <div className="ins-actions">
          <button onClick={exportAll} disabled={exporting}>
            <FileSpreadsheet size={16} /> {exporting ? 'Preparing workbook…' : 'Download Excel'}
          </button>
          <button
            aria-label="Print or save as PDF"
            title="Print or save as PDF"
            onClick={() => {
              const previous=document.title;
              document.title=resident?'Tenant financial report':'Property financial report';
              window.addEventListener('afterprint',()=>{document.title=previous;},{once:true});
              window.print();
            }}
          >
            <Printer size={16} />
          </button>
        </div>
      </div>
      {exportError && (
        <p role="alert" className="ins-notice">
          {exportError}
        </p>
      )}
      <div className="ins-filters">
        {tools}
        <Select
          label="From"
          value={from}
          options={rangeOptions(months)}
          onChange={(v) => {
            setFrom(v);
            if (v > to) setTo(v);
          }}
        />
        <Select
          label="Through"
          value={to}
          options={rangeOptions(months.filter((m) => m >= from))}
          onChange={(v) => {
            setTo(v);
          }}
        />
        {!resident && (
          <>
            <Select
              label="Property"
              value={property}
              all="All properties"
              options={propertyOptions}
              onChange={(v) => {
                setProperty(v);
                setFloor('');
                setUnit('');
                setLease('');
              }}
            />
            <Select
              label="Floor"
              value={floor}
              all="All floors"
              options={[...new Set(propertyUnits.map((u) => u.floor).filter(Boolean))]
                .sort()
                .map((id) => ({ id, name: id }))}
              onChange={(v) => {
                setFloor(v);
                setUnit('');
                setLease('');
              }}
            />
            <Select
              label="Unit"
              value={unit}
              all="All units"
              options={floorUnits.map((u) => ({
                id: u.id,
                name: property ? u.label : u.property + ' · ' + u.label,
              }))}
              onChange={(v) => {
                setUnit(v);
                setLease('');
              }}
            />
            <Select
              label="Tenant"
              value={lease}
              all="All tenants"
              options={availableLeases.map((l) => ({
                id: l.id,
                name: l.resident + ' · ' + unitsById.get(l.unit_id)!.label,
              }))}
              onChange={(v) => {
                setLease(v);
              }}
            />
          </>
        )}
      </div>
      {!rows.length && (
        <p className="ins-notice" role="status">
          No statements in this period for the selected filters.
        </p>
      )}
      {provisional > 0 && (
        <p className="ins-notice">
          {provisional} provisional {provisional === 1 ? 'statement' : 'statements'}. Totals reflect recorded
          entries and may change when missing charges are posted.
        </p>
      )}
      <div className="ins-kpis">
        {[
          { label: 'Billed', v: charges, icon: Receipt, hint: 'Charges after refunds' },
          { label: 'Payments received', v: paid, icon: Landmark, hint: 'On these statements' },
          { label: 'Amount Due · owing accounts', v: end.outstanding, icon: Wallet, hint: 'At period end' },
          { label: 'Amount Due · overpaid accounts', v: -end.credit, icon: CreditCard, hint: 'At period end' },
        ].map(({ label, v, icon: Icon, hint }) => (
          <article key={label}>
            <div>
              <span>{label}</span>
              <Icon size={17} />
            </div>
            <strong>{amount(v)}</strong>
            <small>PKR · {hint}</small>
          </article>
        ))}
      </div>
      <ReportScope.Provider value={scopeLabel+' · '+monthName(from)+' – '+monthName(to)}><div className="ins-grid">
        <Panel
          title="Billing & collections"
          sub="Monthly activity · PKR"
          table={trend}
          filename={file + '-trend'}
        >
          <div className="ins-legend">
            <span>● Billed</span>
            <span>● Payments received</span>
          </div>
          <TrendChart points={points} />
          <details className="ins-chart-data">
            <summary>Monthly figures</summary>
            <DataTable source={trend} />
          </details>
        </Panel>
        <Panel
          title="Charge breakdown"
          sub="Gross charges by category · PKR"
          table={breakdown}
          filename={file + '-charges'}
        >
          {distribution.length ? (
            <Distribution items={distribution} />
          ) : (
            <p className="ins-empty">No charges recorded.</p>
          )}
          <div className="ins-footnote">
            Refunds {amount(sum(rows, 'refunds'))} · Supplier credits {amount(sum(rows, 'supplierCredits'))}
          </div>
        </Panel>
        <Panel
          title="Balance history"
          sub="Signed balances at the end of each month · PKR"
          table={historyTable}
          filename={file + '-balance-history'}
        >
          <div className="ins-legend ins-balance-legend">
            <span>● Owing</span>
            <span>● Overpaid</span>
          </div>
          <BalanceChart points={history} />
          <details className="ins-chart-data">
            <summary>Monthly figures</summary>
            <DataTable source={historyTable} />
          </details>
        </Panel>
        <Panel
          title={resident ? 'Your closing balance' : 'Balances by tenant'}
          sub={'As of ' + asOf + ' · PKR'}
          table={balanceTable}
          filename={file + '-balances'}
        >
          {balances.length ? (
            <div className="ins-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tenant / unit</th>
                    <th>Amount Due</th>
                  </tr>
                </thead>
                <tbody>
                  {balances.map((r) => (
                    <tr key={r.lease}>
                      <td>
                        {nameFor(r)}
                        <small>{unitFor(r).label}</small>
                      </td>
                      <td>{r.balance>0?'+':''}{amount(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ins-empty">All balances are zero.</p>
          )}
          <div className="ins-footnote">
            Overdue {amount(end.overdue)}
            {(report.depositsVisible ?? role !== 'manager') && end.held !== null ? ' · Security deposit held ' + amount(end.held) : ''}
            {resident && end.last[0]?.dueDate ? ' · Due date ' + end.last[0].dueDate : ''}
          </div>
        </Panel>
        <Panel
          title="Payment methods"
          sub="Recorded receipts · PKR"
          table={channels}
          filename={file + '-payments'}
        >
          {methods.size ? (
            <Distribution
              items={[...methods]
                .sort((a, b) => b[1] - a[1])
                .map(([label, value], i) => ({ label, value, color: palette[i % palette.length] }))}
            />
          ) : (
            <p className="ins-empty">No payments recorded in this period.</p>
          )}
        </Panel>
        {occupancyVisible && (
          <Panel
            title="Unit occupancy"
            sub={'Current unit inventory evaluated at ' + asOf}
            table={stock}
            filename={file + '-occupancy'}
          >
            <div className="ins-occupancy">
              <Building2 size={32} />
              <strong>
                {selectedUnits.length ? Math.round((100 * occupied.size) / selectedUnits.length) + '%' : '—'}
              </strong>
              <span>
                {occupied.size} occupied
                <br />
                {selectedUnits.length - occupied.size} vacant
              </span>
            </div>
          </Panel>
        )}
        <Panel
          title="Awaiting entries"
          sub="Missing charges in the selected period"
          table={review}
          filename={file + '-pending'}
        >
          {pending.length ? (
            <div className="ins-scroll">
              {pending.map(({ r, title }, i) => (
                <div className="ins-keyrow" key={i}>
                  <span>{title}</span>
                  <small>
                    {nameFor(r)} · {monthName(r.month)}
                  </small>
                </div>
              ))}
            </div>
          ) : (
            <p className="ins-empty">No outstanding entries for these months.</p>
          )}
        </Panel>
        {(report.depositsVisible ?? role !== 'manager') && (
          <Panel
            title="Security deposits"
            sub="Period movements and closing position · PKR"
            table={deposits}
            filename={file + '-deposits'}
          >
            <DataTable source={deposits} />
          </Panel>
        )}
        <Panel
          title="Shared cost detail"
          sub="Allocated amounts by charge · PKR"
          table={costs}
          filename={file + '-shared-costs'}
        >
          <DataTable source={costs} />
        </Panel>
        <Panel
          title="Settlement timing"
          sub="Fully paid statements, compared with their due dates"
          table={timing}
          filename={file + '-timing'}
        >
          <DataTable source={timing} />
        </Panel>
        {!resident && (
          <Panel
            title="Property performance"
            sub="Period activity and closing balances · PKR"
            table={properties}
            filename={file + '-properties'}
            wide
          >
            <DataTable source={properties} />
          </Panel>
        )}
        {(report.depositsVisible ?? role !== 'manager') && <DepositRegister data={register} to={to} file={file}/>}
        <StatementRegister
          key={JSON.stringify([from, to, property, floor, unit, lease])}
          rows={rows}
          unitsById={unitsById}
          leasesById={leasesById}
          file={file}
          openLedger={openLedger}
        />
      </div></ReportScope.Provider>
    </div>
  );
}

export function Dashboard({
  session,
  revision,
  openLedger,
}: {
  session: Session;
  revision: number;
  openLedger: OpenLedger;
}) {
  const now = monthNow(),
    [year, setYear] = useState(now.slice(0, 4)),
    [retry, setRetry] = useState(0);
  const { data, error } = useResource<Report>('/dashboard?year=' + year, session.token, revision + retry);
  return (
    <div className="ins-dashboard">
      {data ? (
        <ReportView
          key={year}
          report={data}
          role={session.user.role}
          openLedger={openLedger}
          tools={
            <Select
              label="Year"
              value={year}
              options={Array.from({ length: +now.slice(0, 4) - 1999 }, (_, i) => ({
                id: String(+now.slice(0, 4) - i),
                name: String(+now.slice(0, 4) - i),
              }))}
              onChange={setYear}
            />
          }
        />
      ) : (
        <div className="ins-loading" role="status">
          <CircleDollarSign />
          {error ? (
            <>
              {error.message}
              <button onClick={() => setRetry((n) => n + 1)}>Retry</button>
            </>
          ) : (
            'Loading dashboard…'
          )}
        </div>
      )}
    </div>
  );
}
