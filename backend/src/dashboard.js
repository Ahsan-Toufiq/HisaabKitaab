import { z } from 'zod';
import { requireAccess } from './auth.js';
import { billingToday, calculateLedger, isOverdue } from './billing.js';
import { transaction } from './db.js';
import { HttpError } from './errors.js';
import { ledgerInputs } from './ledger-inputs.js';
import { settlement } from './statement-details.js';

const query = z.object({ year: z.string().regex(/^20\d{2}$/) }).strict();

export function reportRow(lease, statement, today, showHeld) {
  const { month, charges, paid, adjustments, supplierCredits, deposit } = statement;
  const rent = statement.items.filter((x) => x.kind === 'rent').reduce((s, x) => s + x.amount, 0);
  const shared = statement.items.filter((x) => x.kind === 'shared').reduce((s, x) => s + x.amount, 0);
  const refunds = -statement.items.filter((x) => x.kind === 'refund').reduce((s, x) => s + x.amount, 0);
  const depositCharge = statement.items.filter((x) => x.kind === 'deposit').reduce((s, x) => s + x.amount, 0);
  const utilities = statement.items
    .filter((item) => item.kind === 'shared')
    .map(({ title, amount }) => ({ title, amount }));
  const payments = {};
  for (const item of statement.activity) {
    if (item.kind !== 'payment' && item.kind !== 'deposit_payment') continue;
    const method = item.method || 'Unspecified';
    payments[method] = (payments[method] ?? 0) + item.amount;
  }
  const lastDay = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  const dueDate = lease.due_day
    ? month + '-' + String(Math.min(lastDay, lease.due_day)).padStart(2, '0')
    : null;
  const status = settlement(statement, today, dueDate);
  return {
    lease: lease.id,
    month,
    rent,
    shared,
    refunds,
    additional: charges - rent - shared + refunds - depositCharge,
    depositCharge,
    supplierCredits,
    adjustments,
    charges,
    opening: -statement.opening,
    net: charges - statement.opening - adjustments - supplierCredits,
    paid,
    balance: -statement.balance,
    utilities,
    dueDate,
    payments,
    status: status.label,
    paidOn: status.date,
    overdue: isOverdue(statement.balance, dueDate, today),
    pending: statement.missing,
    provisional: statement.status === 'draft',
    held: showHeld ? deposit.held : null,
    depositPosition: showHeld
      ? {
          unfunded: deposit.unfunded,
          funded: deposit.transactions.reduce(
            (s, t) => s + (['funded', 'received'].includes(t.kind) ? (t.heldDelta ?? t.amount) : 0),
            0,
          ),
          returned: deposit.transactions
            .filter((t) => t.kind === 'returned')
            .reduce((s, t) => s + t.amount, 0),
          applied: deposit.transactions.filter((t) => t.kind === 'applied').reduce((s, t) => s + t.amount, 0),
          deducted: deposit.transactions
            .filter((t) => t.kind === 'deducted')
            .reduce((s, t) => s + t.amount, 0),
        }
      : null,
  };
}

export function registerDashboard(router, pool) {
  router.get('/dashboard', async (req, res) => {
    const { user } = req;
    const depositsVisible = user.role !== 'manager' || user.permissions.includes('deposits');
    const resident = user.role === 'resident';
    requireAccess(user, resident ? 'resident' : 'read');
    if (resident && !user.lease_id) throw new HttpError(403, 'Your account needs a linked lease.');
    const { year } = query.parse(req.query);
    const today = billingToday();
    if (year > today.slice(0, 4)) throw new HttpError(422, 'Choose this year or an earlier year.');
    const end = year === today.slice(0, 4) ? today.slice(0, 7) : year + '-12';
    const result = await transaction(
      pool,
      async (db) => {
        const scope = [user.org_id, resident ? user.lease_id : null];
        const { rows: units } = await db.query(
          `SELECT u.id,u.label,u.floor,p.name AS property,p.id AS property_id
        FROM hisaab_kitaab.units u JOIN hisaab_kitaab.properties p ON (p.org_id,p.id)=(u.org_id,u.property_id)
        WHERE u.org_id=$1 AND ($2::uuid IS NULL OR EXISTS
          (SELECT 1 FROM hisaab_kitaab.leases l WHERE l.org_id=u.org_id AND l.unit_id=u.id AND l.id=$2))
        ORDER BY p.name,u.label,u.id`,
          scope,
        );
        const { rows: leases } = await db.query(
          `SELECT l.id,l.unit_id,l.resident,l.start_month::text,l.end_month::text,
        coalesce(l.move_in,l.start_month)::text AS arrival,
        coalesce(l.move_out,(l.end_month+interval '1 month - 1 day')::date)::text AS departure,p.due_day
        FROM hisaab_kitaab.leases l JOIN hisaab_kitaab.properties p ON p.org_id=l.org_id AND p.id=l.property_id
        WHERE l.org_id=$1 AND ($2::uuid IS NULL OR l.id=$2) AND l.start_month<=$3 ORDER BY l.resident,l.id`,
          [...scope, end + '-01'],
        );
        const rows = [];
        const depositEvents = [];
        for (let i = 0; i < leases.length; i += 80) {
          const batch = leases.slice(i, i + 80);
          const inputs = await ledgerInputs(
            db,
            user.org_id,
            end + '-01',
            batch.map((l) => l.id),
          );
          for (const lease of batch) {
            const { history } = calculateLedger({ lease, ...inputs.get(lease.id) }, end);
            if (depositsVisible) {
              let held = Number(inputs.get(lease.id).opening_deposit_held || 0);
              if (held) depositEvents.push({lease: lease.id, date: lease.start_month, kind: 'opening', amount: held, change: held, held, note: ''});
              for (const statement of [...history].reverse()) {
                for (const event of statement.deposit.transactions) {
                  const addition = ['funded','received'].includes(event.kind);
                  const removal = ['applied','returned','deducted'].includes(event.kind);
                  const change = addition ? Number(event.heldDelta ?? event.amount) : removal ? -Number(event.amount) : 0;
                  held += change;
                  depositEvents.push({lease: lease.id, date: event.occurred_on, kind: event.kind,
                    amount: Number(event.amount), change, held, note: event.note || ''});
                }
              }
            }
            for (const s of history) {
              if (!s.month.startsWith(year)) break;
              // A former tenant can still carry a credit, arrears, or a deposit.
              if (
                lease.end_month &&
                s.month > lease.end_month.slice(0, 7) &&
                !s.opening &&
                !s.balance &&
                !s.items.length &&
                !s.activity.length &&
                !s.deposit.held &&
                !s.deposit.unfunded &&
                !s.deposit.transactions.length
              )
                continue;
              rows.push(reportRow(lease, s, today, depositsVisible));
            }
          }
        }
        return { units, depositsVisible, depositEvents, leases: leases.map(({ due_day, ...lease }) => lease), rows, end, today };
      },
      'read',
    );
    res.json(result);
  });
}
