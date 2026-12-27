import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Select, DataTable, Panel } from './controls';
import { amount, annualTable, monthName, type Lease, type Row, type Unit } from './report';
export function StatementRegister({
  rows,
  unitsById,
  leasesById,
  file,
  openLedger,
}: {
  rows: Row[];
  unitsById: Map<string, Unit>;
  leasesById: Map<string, Lease>;
  file: string;
  openLedger?: (id: string, month: string) => void;
}) {
  const nameFor = (r: Row) => leasesById.get(r.lease)!.resident;
  const unitFor = (r: Row) => unitsById.get(leasesById.get(r.lease)!.unit_id)!;
  const [detailed, setDetailed] = useState(false);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const start = () => flushSync(() => setPrinting(true)),
      stop = () => setPrinting(false);
    window.addEventListener('beforeprint', start);
    window.addEventListener('afterprint', stop);
    return () => {
      window.removeEventListener('beforeprint', start);
      window.removeEventListener('afterprint', stop);
    };
  }, []);
  const [page, setPage] = useState(0),
    [tableStatus, setTableStatus] = useState('');
  const statuses = Array.from(new Set(rows.map((r) => r.status))).sort();
  const filtered = rows.filter((r) => !tableStatus || r.status === tableStatus);
  const size = 12,
    maxPage = Math.max(0, Math.ceil(filtered.length / size) - 1),
    currentPage = Math.min(page, maxPage);
  const detail = annualTable(filtered, leasesById, unitsById);
  const shownStatements = printing ? filtered : filtered.slice(currentPage * size, (currentPage + 1) * size);
  return (
    <Panel
      title="Monthly statements"
      sub="Annual rent summary by tenant, floor and month · PKR"
      table={detail}
      filename={file + '-statements'}
      wide
    >
      <div className="ins-tabletools">
        <Select
          label="Statement status"
          all="All statuses"
          value={tableStatus}
          options={statuses.map((s) => ({ id: s, name: s }))}
          onChange={(v) => {
            setTableStatus(v);
            setPage(0);
          }}
        />
        <button className="ins-mode" aria-pressed={detailed} onClick={() => setDetailed(!detailed)}>
          {detailed ? 'Show summary columns' : 'Show annual detail'}
        </button>
        <span>
          {filtered.length} {filtered.length === 1 ? 'statement' : 'statements'}
        </span>
      </div>
      {detailed && printing ? (
        <div className="ins-print-detail">
          {detail.rows.map((row, i) => (
            <article key={i}>
              <h4>
                {row[0]} · {row[4]} · {row[2]}
              </h4>
              <dl>
                {detail.columns.map((column, j) => (
                  <div key={column}>
                    <dt>{column}</dt>
                    <dd>{row[j] === '' ? '—' : row[j]}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      ) : detailed ? (
        <DataTable
          source={{ ...detail, rows: detail.rows.slice(currentPage * size, (currentPage + 1) * size) }}
        />
      ) : (
        <div className="ins-scroll ins-register">
          <table>
            <thead>
              <tr>
                {['Month', 'Tenant / unit', 'Opening', 'Billed', 'Received', 'Closing', 'Status'].map((n) => (
                  <th key={n}>{n}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shownStatements.map((r) => (
                <tr key={r.lease + r.month}>
                  <td>
                    {openLedger ? (
                      <button className="ins-link" onClick={() => openLedger(r.lease, r.month)}>
                        {monthName(r.month)}
                      </button>
                    ) : (
                      monthName(r.month)
                    )}
                  </td>
                  <td>
                    {nameFor(r)}
                    <small>{unitFor(r).label}</small>
                  </td>
                  {[r.opening, r.charges, r.paid, r.balance].map((v, k) => (
                    <td key={k}>{amount(v)}</td>
                  ))}
                  <td>
                    <span className="ins-status">{r.status}</span>
                    {r.provisional && <small>Provisional</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!filtered.length && <p className="ins-empty">No matching statements.</p>}
      <div className="ins-pager">
        <small>Negative closing balances are tenant credits. Download CSV for all columns.</small>
        {maxPage > 0 && (
          <div>
            <button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>
              Previous
            </button>
            <span>
              {currentPage + 1} / {maxPage + 1}
            </span>
            <button disabled={currentPage === maxPage} onClick={() => setPage(currentPage + 1)}>
              Next
            </button>
          </div>
        )}
      </div>
    </Panel>
  );
}
