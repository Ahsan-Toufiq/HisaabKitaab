import { HttpError,required } from './errors.js';

export async function saveUnitRent(db,org,unit,month,amount) {
  const place=required(await db.query('SELECT property_id FROM hisaab_kitaab.units WHERE org_id=$1 AND id=$2',[org,unit]));
  await db.query(`INSERT INTO hisaab_kitaab.unit_rent_terms(org_id,property_id,unit_id,effective_month,amount)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(org_id,unit_id,effective_month) DO UPDATE SET amount=excluded.amount`,
    [org,place.property_id,unit,month,amount]);
  return place.property_id;
}
export async function startingUnitRent(db,org,unit,start,legacyAmount) {
  const {rows}=await db.query('SELECT amount FROM hisaab_kitaab.unit_rent_terms WHERE org_id=$1 AND unit_id=$2 AND effective_month<=$3 ORDER BY effective_month DESC LIMIT 1',[org,unit,start]);
  if(legacyAmount!==undefined && (!rows.length||Number(rows[0].amount)!==legacyAmount)){
    await saveUnitRent(db,org,unit,start,legacyAmount);
    return legacyAmount;
  }
  if(!rows.length) throw new HttpError(422,'Set a unit rent effective on or before the first billed month.');
  return Number(rows[0].amount);
}
