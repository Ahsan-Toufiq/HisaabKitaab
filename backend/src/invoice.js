import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const brand = fileURLToPath(new URL('../assets/brand-mark.png', import.meta.url));
const font = fileURLToPath(new URL('../assets/NotoSans.ttf', import.meta.url));
const serif = fileURLToPath(new URL('../assets/Newsreader-Medium.ttf', import.meta.url));
const amounts = new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const periods = new Intl.DateTimeFormat('en-PK', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dueDates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Karachi' });
const amount = value => amounts.format(value / 100);
const singleLine = value => value.trim().replace(/\s+/g, ' ');

const ink = '#202c42';
const muted = '#526077';
const brass = '#a68148';
const paper = '#f7f4ed';
const rule = '#ded9ce';
const softBlue = '#eef1f6';

export function renderInvoice({ lease, current, note, dueDate, paymentInstructions }) {
  const provisional = current.status === 'draft';
  const title = provisional ? 'Provisional rent statement' : 'Rent statement';
  const period = periods.format(new Date(current.month + '-01T00:00:00Z'));
  const issued = dates.format(new Date());
  const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true,
    info: { Title: title + ' | ' + period, Author: 'Hisaab Kitaab' } });
  const chunks = [];
  const finished = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.once('error', reject);
    doc.once('end', () => resolve(Buffer.concat(chunks)));
  });

  const left = 42;
  const width = doc.page.width - left * 2;
  const right = left + width;
  const bottom = doc.page.height - 79;
  let y = 42;

  function style(size, color, face = font) {
    return doc.font(face).fontSize(size).fillColor(color);
  }

  function text(value, x, top, span, { size = 10, color = ink, face = font, align = 'left' } = {}) {
    style(size, color, face).text(value, x, top, { width: span, align, paragraphGap: 0 });
    return doc.y;
  }

  function label(value, x, top, span, align = 'left', color = muted) {
    return text(value, x, top, span, { size: 8.5, color, align });
  }

  function line(top, color = rule) {
    doc.lineWidth(.55).strokeColor(color).moveTo(left, top).lineTo(right, top).stroke();
  }

  function newPage() {
    doc.addPage();
    label('HISAAB KITAAB', left, 43, 120, 'left', ink);
    text(title + ' / ' + period, left + 120, 41, width - 120, { size: 9, color: muted, align: 'right' });
    line(63, brass);
    y = 80;
  }

  function fit(height) {
    if (y + height <= bottom) return false;
    newPage();
    return true;
  }

  doc.image(brand, left, 40, { fit: [36, 32] });
  text('Hisaab Kitaab', left + 46, 42, 230, { size: 16, face: serif });
  label('ISSUED ' + issued.toUpperCase(), right - 145, 47, 145, 'right');
  line(80, brass);
  y = text(title, left, 94, width, { size: 35, face: serif }) + 8;
  if (dueDate) text('Due ' + dueDates.format(new Date(dueDate + 'T00:00:00Z')), right - 210, y, 210,
    { size: 13, align: 'right' });
  y = text(period, left, y, width - 220, { size: 13, color: muted }) + 22;

  const column = (width - 22) / 2;
  const propertyX = left + column + 22;
  label('BILLED TO', left, y, column);
  label('PROPERTY / UNIT', propertyX, y, column);
  const tenantEnd = text(singleLine(lease.resident), left, y + 15, column, { size: 12 });
  let propertyEnd = text(singleLine(lease.property), propertyX, y + 15, column, { size: 12 });
  propertyEnd = text('Unit ' + singleLine(lease.label), propertyX, propertyEnd + 2, column, { size: 9, color: muted });
  if (lease.address) propertyEnd = text(singleLine(lease.address), propertyX, propertyEnd + 2, column, { size: 9, color: muted });
  y = Math.max(tenantEnd, propertyEnd) + 17;

  const balanceTitle = current.balance < 0 ? 'Amount due' : current.balance > 0 ? 'Credit balance' : 'Balance settled';
  const balance = 'PKR ' + amount(Math.abs(current.balance));
  const summary = [
    [current.opening < 0 ? 'Prior amount due' : current.opening > 0 ? 'Opening credit' : 'Opening balance', Math.abs(current.opening)],
    ['New charges', current.charges],
    ['Payments received', current.paid],
    ...(current.supplierCredits ? [['Paid to suppliers', current.supplierCredits]] : []),
    ...(current.adjustments ? [['Net adjustments', current.adjustments]] : []),
  ];
  const cardHeight = Math.max(98, 28 + summary.length * 17);
  fit(cardHeight);
  doc.rect(left, y, width, cardHeight).fill(paper);
  doc.rect(left, y, 3, cardHeight).fill(brass);
  label('STATEMENT BALANCE', left + 16, y + 15, column);
  const balanceWidth = column + 9;
  const displaySize = Math.min(25, 25 * balanceWidth / style(25, ink, serif).widthOfString(balance));
  text(balance, left + 16, y + 30, balanceWidth, { size: displaySize, face: serif });
  text(provisional ? 'Provisional ' + balanceTitle.toLowerCase() : balanceTitle, left + 16, y + 65, column, { size: 10, color: muted });
  const summaryX = propertyX + 3;
  summary.forEach(([name, value], index) => {
    const top = y + 15 + index * 17;
    text(name, summaryX, top, 107, { size: 8.5, color: muted });
    text(amount(value), summaryX + 107, top, right - 14 - summaryX - 107, { size: 9, align: 'right' });
  });
  y += cardHeight + 15;

  function section(heading, rows, { values = false, empty, color = ink, compact = false } = {}) {
    const headingHeight = values ? 53 : 29;
    const bodyWidth = width - (values ? 155 : 20);
    const padding = compact ? 3 : 6;
    const rowHeight = body => Math.max(compact ? 19 : 28,
      style(10, color).heightOfString(body, { width: bodyWidth }) + padding * 2);
    function header(continued) {
      y = text(heading + (continued ? ' (continued)' : ''), left, y, width, { size: 17, face: serif }) + 5;
      if (values) {
        doc.rect(left, y, width, 21).fill(softBlue);
        label('DESCRIPTION', left + 9, y + 6, bodyWidth);
        label('AMOUNT (PKR)', right - 144, y + 6, 135, 'right');
        y += 21;
      }
    }
    fit(headingHeight + (rows.length ? rowHeight(rows[0][0]) : 25));
    header(false);
    if (!rows.length) {
      y = text(empty, left, y + 7, width, { size: 9, color: muted }) + 14;
      return;
    }
    for (const [body, value] of rows) {
      const height = rowHeight(body);
      if (fit(height)) header(true);
      text(body, left + 9, y + padding, bodyWidth, { color });
      if (values) text(amount(value), right - 144, y + 6, 135, { align: 'right' });
      y += height;
      line(y);
    }
    y += 16;
  }

  if (provisional) {
    const pendingRows = current.missing.map(name => ['Awaiting ' + singleLine(name)]);
    if (current.earlierMissing) pendingRows.push([
      'Outstanding entries from earlier months may change the opening balance.',
    ]);
    section('Pending entries', [['Totals reflect recorded entries and may change.'], ...pendingRows], { compact: true });

  }
  section('Itemized charges', current.items.map(item => [
    singleLine(item.title) + (item.kind === 'shared' ? ' (shared)' : ''), item.amount,
  ]), { values: true, empty: 'No new charges for this period.' });
  section('Payments and adjustments', current.activity.map(movement => [
    [movement.kind === 'payment' ? 'Payment received' : movement.kind === 'supplier_credit' ? 'Paid directly to supplier' : 'Balance adjustment', movement.received_on,
      movement.note && singleLine(movement.note)].filter(Boolean).join(' / '), movement.amount,
  ]), { values: true, empty: 'No payments or adjustments recorded for this period.' });
  const paragraphs = body => body.split(/\r?\n/).map(singleLine).filter(Boolean).map(line => [line]);
  if (paymentInstructions) section('Payment instructions', paragraphs(paymentInstructions), { compact: true });
  if (note) section('Statement note', paragraphs(note.body), { color: note.color });

  const pages = doc.bufferedPageRange();
  for (let page = 0; page < pages.count; page++) {
    doc.switchToPage(page);
    line(bottom + 13, brass);
    style(8, muted).text(singleLine(lease.organization), left, bottom + 19, { width: width - 75, height: 18, ellipsis: true });
    label((page + 1) + ' / ' + pages.count, right - 65, bottom + 20, 65, 'right');
  }
  doc.end();
  return finished;
}
