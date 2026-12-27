import { randomUUID } from 'node:crypto';
import { createPool, transaction } from '../src/db.js';
import { loadLedger } from '../src/ledger-repository.js';
import { splitBill } from '../src/shared-allocation.js';
import { required } from '../src/errors.js';

const slug = process.argv[2];
if (!slug) throw new Error('Provide the target workspace slug.');
const pool = createPool(process.env.HK_DATABASE_URL, 1);
try {
  await transaction(pool, async (db) => {
    const org = required(
      await db.query('SELECT id FROM hisaab_kitaab.organizations WHERE slug=$1 AND active FOR UPDATE', [
        slug,
      ]),
    ).id;
    const batch = 'pending-walkthrough-dec-2026';
    if (
      (
        await db.query(
          "SELECT 1 FROM hisaab_kitaab.audit_events WHERE org_id=$1 AND action='samples.added' AND details->>'batch'=$2",
          [org, batch],
        )
      ).rowCount
    ) {
      console.log('Walkthrough examples already installed.');
      return;
    }
    const add = async (sql, args) => required(await db.query(sql + ' RETURNING id', args)).id;
    const property = await add(
      "INSERT INTO hisaab_kitaab.properties(org_id,name,address,due_day) VALUES($1,'Sample · Pending Entry Court','',10)",
      [org],
    );
    const units = [],
      leases = [];
    for (const [label, name] of [
      ['A', 'Sample · Rida'],
      ['B', 'Sample · Daniyal'],
    ]) {
      const unit = await add('INSERT INTO hisaab_kitaab.units(org_id,property_id,label) VALUES($1,$2,$3)', [
        org,
        property,
        label,
      ]);
      const lease = await add(
        "INSERT INTO hisaab_kitaab.leases(org_id,property_id,unit_id,resident,start_month,end_month) VALUES($1,$2,$3,$4,'2026-11-01','2026-12-01')",
        [org, property, unit, name],
      );
      await db.query(
        "INSERT INTO hisaab_kitaab.rent_terms(org_id,lease_id,effective_month,amount) VALUES($1,$2,'2026-11-01',0)",
        [org, lease],
      );
      leases.push(lease);
      units.push(unit);
    }
    for (const unit of units) {
      const series = randomUUID();
      const meter = {
        id: randomUUID(),
        label: 'Common electricity meter',
        parent: null,
        split: 'equal',
        targets: [{ unit, weight: 1 }],
      };
      const template = [{ method: 'meter', label: 'Electricity', meters: [meter] }];
      await db.query(
        "INSERT INTO hisaab_kitaab.utility_schedules(org_id,property_id,series_id,start_month,end_month,title,template,provider) VALUES($1,$2,$3,'2026-11-01','2026-12-01','Shared electricity',$4,'Sample provider')",
        [org, property, series, JSON.stringify(template)],
      );
      const parts = [
        {
          ...template[0],
          amount: 60000,
          meters: [
            { ...meter, opening: 1200000, closing: 1240000, openedOn: '2026-11-01', closedOn: '2026-11-30' },
          ],
        },
      ];
      const bill = await add(
        "INSERT INTO hisaab_kitaab.shared_bills(org_id,property_id,series_id,month,title,total,recipe,provider) VALUES($1,$2,$3,'2026-11-01','Shared electricity',60000,$4,'Sample provider')",
        [org, property, series, JSON.stringify(parts)],
      );
      for (const share of splitBill({ parts, total: 60000 })) {
        await db.query(
          'INSERT INTO hisaab_kitaab.bill_shares(org_id,property_id,bill_id,version,component,unit_id,lease_id,amount) VALUES($1,$2,$3,1,$4,$5,$6,$7)',
          [org, property, bill, share.component, share.unit, leases[units.indexOf(share.unit)], share.amount],
        );
      }
    }
    for (const title of ['Water', 'Gas']) {
      const id = await add(
        "INSERT INTO hisaab_kitaab.charge_rules(org_id,property_id,title,kind,interval_months,start_month,end_month) VALUES($1,$2,$3,'variable',1,'2026-12-01','2026-12-01')",
        [org, property, title],
      );
      await db.query(
        'INSERT INTO hisaab_kitaab.rule_targets(org_id,property_id,rule_id,unit_id,lease_id,weight) VALUES($1,$2,$3,$4,$5,1)',
        [org, property, id, units[1], leases[1]],
      );
    }
    for (const [i, id] of leases.entries()) {
      const ledger = await loadLedger(db, { org_id: org }, id, '2026-12');
      if (ledger.current.awaiting.length !== [1, 3][i])
        throw new Error('Unexpected number of pending entries.');
    }
    const actor = required(
      await db.query(
        "SELECT id FROM hisaab_kitaab.users WHERE org_id=$1 AND role='admin' AND active ORDER BY id LIMIT 1",
        [org],
      ),
    ).id;
    await db.query(
      "INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details) VALUES($1,$2,'samples.added',$3)",
      [org, actor, { batch, property, leases, month: '2026-12' }],
    );
    console.log('December 2026 examples verified: Rida (1), Daniyal (3).');
  });
} finally {
  await pool.end();
}
