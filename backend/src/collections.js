import { z } from 'zod';
import { requireAccess } from './auth.js';
import { settlement } from './statement-details.js';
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
        tenancy: z.enum(['current','all','former']).default('current'),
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
          stay.departure < $10::date AS former,
          CASE WHEN p.due_day IS NOT NULL THEN least($2::date+p.due_day-1,($2::date+interval '1 month - 1 day')::date)::text END AS due_date
          FROM hisaab_kitaab.leases l JOIN hisaab_kitaab.properties p ON p.org_id=l.org_id AND p.id=l.property_id
          JOIN hisaab_kitaab.units u ON u.org_id=l.org_id AND u.id=l.unit_id
          CROSS JOIN LATERAL (SELECT coalesce(l.move_in,l.start_month) AS arrival,
            coalesce(l.move_out,(l.end_month+interval '1 month - 1 day')::date,'infinity'::date) AS departure) stay
          WHERE l.org_id=$1 AND l.start_month<=$2 AND ($3::uuid IS NULL OR l.property_id=$3)
          AND ($4::uuid IS NULL OR l.unit_id=$4) AND strpos(lower(l.resident),lower($5))>0
          AND strpos(lower(l.resident||' '||p.name||' '||u.label),lower($6))>0
          AND stay.arrival <= $10::date
          AND ($9::text = 'all' OR (stay.departure < $10::date) = ($9 = 'former'))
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
                filters.tenancy, today,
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
              const due = Math.max(-current.balance, 0);
              const label = settlement(current,today,lease.due_date).label;
              const overdue = isOverdue(current.balance, lease.due_date, today);
              if (filters.overdue === 'yes' && !overdue) continue;
              const matches = {
                all: true,
                due: due > 0,
                unpaid: due > 0 && !current.paid,
                partial: label === 'Partially paid',
                paid: label === 'Paid',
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
