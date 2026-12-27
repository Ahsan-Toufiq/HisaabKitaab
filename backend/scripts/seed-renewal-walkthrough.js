import PDFDocument from 'pdfkit';
import { createPool, transaction } from '../src/db.js';
import { billingToday } from '../src/billing.js';
import { required } from '../src/errors.js';

const workspace = process.argv[2];
if (!workspace) throw new Error('Provide the target workspace slug.');

function sampleAgreement(tenant, unit, start, end) {
  const pdf = new PDFDocument({ size: 'A4', margin: 54 });
  const chunks = [];
  const bytes = new Promise((resolve, reject) => {
    pdf.on('data', (chunk) => chunks.push(chunk));
    pdf.once('error', reject);
    pdf.once('end', () => resolve(Buffer.concat(chunks)));
  });
  pdf.fontSize(20).text('Sample lease agreement');
  pdf
    .moveDown()
    .fontSize(12)
    .text('Renewal Walkthrough Court')
    .text('Unit ' + unit)
    .text(tenant);
  pdf
    .moveDown()
    .text('Valid from ' + start)
    .text('Valid through ' + end)
    .text('Renewal reminder: 30 days before expiry.');
  pdf.moveDown().text('Demonstration record only.');
  pdf.end();
  return bytes;
}

const pool = createPool(process.env.HK_DATABASE_URL, 1);
try {
  await transaction(pool, async (db) => {
    const org = required(
      await db.query('SELECT id FROM hisaab_kitaab.organizations WHERE slug=$1 AND active FOR UPDATE', [
        workspace,
      ]),
    ).id;
    const batch = 'renewal-and-occupancy-walkthrough-v1';
    if (
      (
        await db.query(
          "SELECT 1 FROM hisaab_kitaab.audit_events WHERE org_id=$1 AND action='samples.added' AND details->>'batch'=$2",
          [org, batch],
        )
      ).rowCount
    ) {
      console.log('Renewal walkthrough already installed.');
      return;
    }
    const add = async (sql, args) => required(await db.query(sql + ' RETURNING id', args)).id;
    const property = await add(
      "INSERT INTO hisaab_kitaab.properties(org_id,name,address) VALUES($1,'Sample · Renewal Walkthrough Court','')",
      [org],
    );
    const today = billingToday();
    for (const [label, resident, days] of [
      ['A', 'Sample · Sara Malik', 14],
      ['B', 'Sample · Hamza Ali', -5],
    ]) {
      const unit = await add('INSERT INTO hisaab_kitaab.units(org_id,property_id,label) VALUES($1,$2,$3)', [
        org,
        property,
        label,
      ]);
      // Non-overlapping, full-month stays keep both the occupancy and billing histories valid.
      const stays =
        label === 'A'
          ? [
              ['Sample · Inaya Khan', 18, 13],
              ['Sample · Zain Ahmed', 12, 7],
              [resident, 6, null],
            ]
          : [[resident, 6, null]];
      for (const [name, startOffset, endOffset] of stays) {
        const { start, departure, end, expires } = required(
          await db.query(
            `SELECT
          (date_trunc('month',$1::date)-make_interval(months=>$2))::date::text AS start,
          (date_trunc('month',$1::date)-make_interval(months=>$3))::date::text AS "end",
          (date_trunc('month',$1::date)-make_interval(months=>$3)+interval '1 month - 1 day')::date::text AS departure,
          ($1::date+$4::int)::text AS expires`,
            [today, startOffset, endOffset, days],
          ),
        );
        const lease = await add(
          'INSERT INTO hisaab_kitaab.leases(org_id,property_id,unit_id,resident,start_month,move_in,end_month,move_out) VALUES($1,$2,$3,$4,$5,$5,$6,$7)',
          [org, property, unit, name, start, end, departure],
        );
        await db.query(
          'INSERT INTO hisaab_kitaab.rent_terms(org_id,lease_id,effective_month,amount) VALUES($1,$2,$3,0)',
          [org, lease, start],
        );
        if (endOffset === null) {
          const content = await sampleAgreement(name, label, start, expires);
          await db.query(
            "INSERT INTO hisaab_kitaab.identity_files(org_id,lease_id,slot,media_type,content,valid_from,valid_until,remind_days) VALUES($1,$2,'agreement','application/pdf',$3,$4,$5,30)",
            [org, lease, content, start, expires],
          );
          console.log(label, name, expires);
        }
      }
    }
    const actor = required(
      await db.query(
        "SELECT id FROM hisaab_kitaab.users WHERE org_id=$1 AND role='admin' AND active ORDER BY id LIMIT 1",
        [org],
      ),
    ).id;
    await db.query(
      "INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details) VALUES($1,$2,'samples.added',$3)",
      [org, actor, { batch, property }],
    );
  });
} finally {
  await pool.end();
}
