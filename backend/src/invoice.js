import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const brand = fileURLToPath(new URL('../assets/brand-mark.png', import.meta.url));
const font = fileURLToPath(new URL('../assets/NotoSans.ttf', import.meta.url));
const money = amount => 'PKR ' + new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2 }).format(amount / 100);
const ink = '#202c42';
const muted = '#536078';

export function renderInvoice({ lease, current, note }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: 'Hisaab Kitaab rent statement ' + current.month } });
  const chunks = [];
  const finished = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.once('error', reject);
    doc.once('end', () => resolve(Buffer.concat(chunks)));
  });
  doc.font(font);
  doc.image(brand, 50, 45, { fit: [49, 49] });
  doc.fillColor(ink).fontSize(16).text('Hisaab Kitaab', 112, 50);
  doc.fontSize(10).fillColor(muted).text(lease.organization, 112, 73, { width: 430 });
  doc.y = Math.max(doc.y + 20, 114);
  doc.x = 50;
  const provisional = current.status === 'draft';
  doc.fontSize(25).fillColor(ink).text(provisional ? 'Provisional rent statement' : 'Rent statement');
  doc.moveDown(.3).fontSize(10).fillColor(muted).text(current.month + '  /  Unit ' + lease.label);
  doc.text(lease.resident + '  /  ' + lease.property);
  if (lease.address) doc.text(lease.address);
  if (provisional) {
    doc.moveDown(.5).text('Totals reflect recorded entries and may change.');
    if (current.missing.length) doc.text('Pending this month: ' + current.missing.join(', '));
    if (current.earlierMissing) doc.text('Outstanding entries from earlier months may change the opening balance.');
  }
  doc.moveDown();

  function row(label, amount) {
    doc.fontSize(10);
    const height = Math.max(doc.heightOfString(label, { width: 325 }), 13);
    if (doc.y + height + 24 > doc.page.height - 55) doc.addPage();
    const top = doc.y;
    const right = doc.page.width - 50;
    doc.strokeColor('#ded9ce').lineWidth(.5).moveTo(50, top).lineTo(right, top).stroke();
    doc.fillColor(ink).text(label, 50, top + 8, { width: 325 });
    doc.text(money(amount), 385, top + 8, { width: right - 385, align: 'right' });
    doc.y = top + height + 18;
    doc.x = 50;
  }

  row(current.opening < 0 ? 'Prior amount due' : 'Opening credit / balance', Math.abs(current.opening));
  for (const item of current.items) row(item.title, -item.amount);
  for (const movement of current.activity) {
    const heading = movement.kind === 'payment' ? 'Payment received' : 'Balance adjustment';
    row([heading, movement.received_on, movement.note].filter(Boolean).join(' · '), movement.amount);
  }
  row(current.balance < 0 ? 'Amount due' : current.balance > 0 ? 'Credit balance' : 'Closing balance', Math.abs(current.balance));
  if (note) doc.moveDown().fontSize(11).fillColor(note.color).text(note.body, { width: 480 });
  doc.moveDown().fontSize(9).fillColor(muted).text('Generated ' + new Date().toISOString().slice(0, 10));
  doc.end();
  return finished;
}
