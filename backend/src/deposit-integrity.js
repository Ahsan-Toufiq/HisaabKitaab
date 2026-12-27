import { calculateLedger } from './billing.js';
import { ledgerInputs } from './ledger-inputs.js';
import { HttpError } from './errors.js';

// Backdated rent, charge or payment edits must not invalidate a withdrawal already made.
export async function verifyDepositHistory(db, org, { lease, property, rule, from }) {
  if (!lease && !property && !rule) return;
  const result = await db.query(
    `SELECT l.id,l.unit_id,l.start_month::text,l.end_month::text,
      to_char(max(d.occurred_on),'YYYY-MM') AS through
    FROM hisaab_kitaab.deposit_events d JOIN hisaab_kitaab.leases l ON l.org_id=d.org_id AND l.id=d.lease_id
    WHERE l.org_id=$1 AND d.kind IN ('returned','applied','deducted','waived')
      AND ($2::uuid IS NULL OR l.id=$2) AND ($3::uuid IS NULL OR l.property_id=$3)
      AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM hisaab_kitaab.rule_targets t WHERE t.org_id=l.org_id AND t.rule_id=$4 AND t.unit_id=l.unit_id AND (t.lease_id IS NULL OR t.lease_id=l.id)))
      AND ($5::date IS NULL OR d.occurred_on>=$5)
    GROUP BY l.id ORDER BY l.id`,
    [org, lease, property, rule, from ? from.slice(0, 7) + '-01' : null],
  );
  for (let i = 0; i < result.rows.length; i += 64) {
    const batch = result.rows.slice(i, i + 64);
    const end =
      batch
        .map((l) => l.through)
        .sort()
        .at(-1) + '-01';
    const inputs = await ledgerInputs(
      db,
      org,
      end,
      batch.map((l) => l.id),
    );
    for (const l of batch) {
      const { current } = calculateLedger({ lease: l, ...inputs.get(l.id) }, l.through);
      if (current?.deposit.invalid)
        throw new HttpError(
          409,
          'This change conflicts with a recorded deposit withdrawal or waiver. Review the dated deposit transactions.',
        );
    }
  }
}
