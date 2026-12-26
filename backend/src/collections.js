import { z } from 'zod';
import { requireAccess } from './auth.js';
import { transaction } from './db.js';
import { billingMonth, month, paging, uuid } from './validation.js';
import { ledgerInputs } from './ledger-inputs.js';
import { billingToday, calculateLedger, isOverdue } from './billing.js';

export function registerCollections(router, pool) {
  router.get('/collections', async (req, res) => {
    requireAccess(req.user, 'read');
    const filters = paging
      .extend({
        month,
        property: uuid.optional(),
        unit: uuid.optional(),
        tenant: z.string().trim().max(120).default(''),
        status: z.enum(['all', 'due', 'unpaid', 'partial', 'paid', 'credit', 'draft']).default('all'),
        overdue: z.enum(['yes', 'no']).default('no'),
      })
      .parse(req.query);
    const { page, property, unit, q, tenant, status } = filters;
    const period = billingMonth(filters.month),
      org = req.user.org_id,
      today = billingToday();
    res.json(
      await transaction(
        pool,
        async (db) => {
          const rows = [];
          let totalDue = 0,
            count = 0,
            cursor = null;
          // A register can span years. Keep financial inputs bounded to a keyset batch.
          for (;;) {
            const batch = await db.query(
              `SELECT l.id,l.resident,l.start_month::text,l.end_month::text,l.unit_id,u.label,p.name AS property,
          CASE WHEN p.due_day IS NOT NULL THEN least($2::date+p.due_day-1,($2::date+interval '1 month - 1 day')::date)::text END AS due_date
          FROM hisaab_kitaab.leases l JOIN hisaab_kitaab.properties p ON p.org_id=l.org_id AND p.id=l.property_id
          JOIN hisaab_kitaab.units u ON u.org_id=l.org_id AND u.id=l.unit_id
          WHERE l.org_id=$1 AND l.start_month<=$2 AND ($3::uuid IS NULL OR l.property_id=$3)
          AND ($4::uuid IS NULL OR l.unit_id=$4) AND strpos(lower(l.resident),lower($5))>0
          AND strpos(lower(l.resident||' '||p.name||' '||u.label),lower($6))>0
          AND ($7::uuid IS NULL OR (l.resident,l.id)>($8,$7::uuid)) ORDER BY l.resident,l.id LIMIT 100`,
              [
                org,
                period,
                property ?? null,
                unit ?? null,
                tenant,
                q,
                cursor?.id ?? null,
                cursor?.resident ?? '',
              ],
            );
            if (!batch.rowCount) break;
            const inputs = await ledgerInputs(
              db,
              org,
              period,
              batch.rows.map((x) => x.id),
            );
            for (const lease of batch.rows) {
              const { current } = calculateLedger({ lease, ...inputs.get(lease.id) }, filters.month);
              const due = Math.max(-current.balance, 0),
                partial = due > 0 && current.paid + current.supplierCredits > 0;
              const overdue = isOverdue(current.balance, lease.due_date, today);
              if (filters.overdue === 'yes' && !overdue) continue;
              const matches = {
                all: true,
                due: due > 0,
                unpaid: due > 0 && !partial,
                partial,
                paid:
                  !due &&
                  current.status !== 'draft' &&
                  (current.charges > 0 || current.paid + current.supplierCredits > 0),
                credit: current.balance > 0,
                draft: current.status === 'draft',
              };
              if (!matches[status]) continue;
              if (count >= 25 * (page - 1) && rows.length < 25) rows.push({ ...lease, due, overdue });
              count++;
              totalDue += due;
            }
            if (batch.rowCount < 100) break;
            cursor = batch.rows.at(-1);
          }
          return { rows, more: count > page * 25, count, totalDue };
        },
        'read',
      ),
    );
  });
}
