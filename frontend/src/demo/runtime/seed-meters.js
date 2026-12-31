import { billingToday } from '../../../../backend/src/billing.js';
export async function seedMeters(db, dispatch) {
  const date = billingToday(),
    thisMonth = date.slice(0, 7);
  const month = (offset) =>
    new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1 + offset, 1))
      .toISOString()
      .slice(0, 7);
  async function post(path, body) {
    const r = await dispatch({
      path,
      method: 'POST',
      headers: { 'idempotency-key': crypto.randomUUID() },
      body,
    });
    return r.body ? JSON.parse(r.body) : undefined;
  }
  for (const name of ['Garden Court', 'Cedar Terraces']) {
    const { rows } = await db.query(
      'SELECT p.id AS property,u.id,u.label FROM hisaab_kitaab.units u JOIN hisaab_kitaab.properties p ON p.id=u.property_id WHERE p.name=$1 AND EXISTS (SELECT 1 FROM hisaab_kitaab.leases l WHERE l.unit_id=u.id AND l.end_month IS NULL) ORDER BY u.label',
      [name],
    );
    const propertyId = rows[0].property;
    const template = rows.map((u) => ({
      id: crypto.randomUUID(),
      label: u.label + ' sub meter',
      parent: null,
      split: 'equal',
      targets: [{ unit: u.id, weight: 1 }],
    }));
    const title = 'Shared water';
    const { id } = await post('/utility-templates', {
      propertyId,
      start: month(-3),
      title,
      provider: 'Garden Water Services',
      occupiedOnly: true,
      parts: [{ method: 'meter', label: 'Water usage', meters: template }],
    });
    let previous;
    for (let offset = -3; offset <= 0; offset++) {
      if (offset === 0 && name === 'Cedar Terraces') break;
      const total = 360000 + (offset + 3) * 9000;
      const meters = template.map((m, i) => {
        const use = (22 + i * 7) * 1000;
        const opening = 110000 + i * 1400 + (offset + 3) * use;
        return { ...m, opening, closing: opening + use };
      });
      const body = {
        propertyId,
        month: offset === 0 ? thisMonth : month(offset),
        ruleId: id,
        title,
        total,
        parts: [
          { method: 'meter', label: 'Water usage', amount: total, meters },
        ],
      };
      const { confirmation } = await post('/shared-bills/preview', body);
      previous = await post('/shared-bills', {
        ...body,
        confirmation,
        reuseFrom: previous?.id,
        reuseVersion: previous?.version,
      });
    }
  }
}
