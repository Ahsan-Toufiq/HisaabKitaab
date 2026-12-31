import { zipSync, strToU8 } from 'fflate';
import {
  catalog,
  all,
  binary,
  batches,
  csv,
  pathFor,
} from '../../../../backend/src/export-records.js';
import { HttpError } from '../../../../backend/src/errors.js';
import { drawInvoice } from '../../../../backend/src/invoice-layout.js';
import sansURL from '../../../../backend/assets/NotoSans.ttf?url';
import serifURL from '../../../../backend/assets/Newsreader-Medium.ttf?url';
import { Buffer } from 'buffer';
let fonts;
async function readFont(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Unable to load invoice typeface');
  return Buffer.from(await r.arrayBuffer());
}
export async function renderInvoice(data) {
  const [{ default: PDFDocument, registerStdFonts }, { default: helvetica }] =
    await Promise.all([
      import('pdfkit'),
      import('pdfkit/standard-fonts/Helvetica'),
    ]);
  registerStdFonts(helvetica);
  fonts ??= Promise.all([readFont(sansURL), readFont(serifURL)]).catch((e) => {
    fonts = undefined;
    throw e;
  });
  const [font, serif] = await fonts;
  return drawInvoice(data, {
    PDFDocument,
    font,
    serif,
    concatenate: Buffer.concat,
  });
}
export function registerExports(router, db) {
  router.get('/workspace-export/catalog', (_req, res) =>
    res.json(
      Object.fromEntries(
        Object.entries(catalog).map(([k, v]) => [k, Object.keys(v)]),
      ),
    ),
  );
  router.get('/workspace-export', async (req, res) => {
    const scope = req.query.scope ?? 'all';
    const tables =
      scope === 'all'
        ? all
        : Object.hasOwn(catalog, scope)
          ? catalog[scope]
          : Object.hasOwn(all, scope)
            ? { [scope]: all[scope] }
            : null;
    if (!tables)
      throw new HttpError(422, 'Choose an export category or table.');
    const org = req.user.org_id,
      files = {};
    await db.query('BEGIN');
    try {
      for (const [name, cols] of Object.entries(tables)) {
        let text = '';
        for await (const part of csv(db, name, cols, org)) text += part;
        files[name + '.csv'] = strToU8(text);
        if (Object.hasOwn(binary, name)) {
          const projection =
            name === 'issued_invoices' ? 'id,pdf' : 'id,media_type,content';
          for await (const batch of batches(db, projection, name, org, 10))
            for (const row of batch.rows)
              files[pathFor(name, row)] = row[binary[name]];
        }
      }
      await db.query('COMMIT');
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    }
    res
      .attachment('estate-journal-' + scope + '.zip')
      .type('application/zip')
      .send(zipSync(files));
  });
}
