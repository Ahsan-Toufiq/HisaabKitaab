import { meterBreakdown } from './statement-details.js';
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const font = fileURLToPath(new URL('../assets/NotoSans.ttf', import.meta.url));
const serif = fileURLToPath(new URL('../assets/Newsreader-Medium.ttf', import.meta.url));
const amounts = new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const periods = new Intl.DateTimeFormat('en-PK', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dueDates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Karachi' });
const amount = (value) => amounts.format((value || 0) / 100);

const ink = '#202c42';
const muted = '#526077';
const brass = '#a68148';
const paper = '#f7f4ed';
const rule = '#ded9ce';
const softBlue = '#eef1f6';

export function invoiceAmounts(current) {
  const lines = [{title: 'Opening Balance', amount: -current.opening}, ...current.items];
  const receipts = [];
  for (const row of current.activity) {
    if (['payment', 'deposit_payment'].includes(row.kind)) receipts.push(row);
    else lines.push({
      title: row.note || (row.kind === 'supplier_credit' ? 'Supplier reimbursement' : 'Balance adjustment'),
      amount: -row.amount,
    });
  }
  const positive = lines.filter(row => row.amount >= 0);
  const negative = lines.filter(row => row.amount < 0);
  const total = rows => rows.reduce((sum, row) => sum + row.amount, 0);
  const positiveTotal = total(positive), negativeTotal = total(negative);
  return {positive, negative, positiveTotal, negativeTotal, subtotal: positiveTotal + negativeTotal, receipts};
}

export function renderInvoice({ lease, current, note, dueDate, paymentInstructions, details, stamp }) {
  const provisional = current.status === 'draft';
  const title = 'Monthly Rent Invoice';
  const period = periods.format(new Date(current.month + '-01T00:00:00Z'));
  const issued = dates.format(new Date());
  const doc = new PDFDocument({
    size: 'A4',
    margin: 42,
    bufferPages: true,
    info: { Title: title + ' | ' + period },
  });
  const chunks = [];
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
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
    doc.lineWidth(0.55).strokeColor(color).moveTo(left, top).lineTo(right, top).stroke();
  }

  function newPage() {
    doc.addPage();
    text(title + ' / ' + period, left + 120, 41, width - 120, { size: 9, color: muted, align: 'right' });
    line(63, brass);
    y = 80;
  }

  function fit(height) {
    if (y + height <= bottom) return false;
    newPage();
    return true;
  }

  const dateLabel = (value) => (value ? dates.format(new Date(value + 'T12:00:00Z')) : '');
  const signed = (value) => (value < 0 ? '− ' : value > 0 ? '+ ' : '') + amount(Math.abs(value));
  const reading = (n) => (n / 1000).toLocaleString('en-GB', { maximumFractionDigits: 3 });
  function table(heading, columns, rows) {
    if (!rows.length) return;
    const cell = (v) => String(v ?? '');
    const heights = (cells) =>
      Math.max(
        ...columns.map(([_, w], i) => style(8, ink).heightOfString(cell(cells[i]), { width: w - 12 })),
      ) + 8;
    function draw(cells, header = false) {
      const h = heights(cells);
      if (header) doc.rect(left, y, width, h).fill(softBlue);
      let x = left;
      columns.forEach(([, w, align], i) => {
        text(cell(cells[i]), x + 6, y + 4, w - 12, { size: 8, align, color: header ? muted : ink });
        x += w;
      });
      y += h;
      line(y);
    }
    function head(continued) {
      y = text(heading + (continued ? ' (continued)' : ''), left, y, width, { size: 15, face: serif }) + 3;
      draw(
        columns.map(([name]) => name),
        true,
      );
    }
    fit(46 + heights(rows[0]));
    head(false);
    for (const row of rows) {
      if (fit(heights(row))) head(true);
      draw(row);
    }
    y += 11;
  }
  text(title, left, 37, width - 195, { size: 21, face: serif });
  text(period, right - 190, 36, 190, { size: 19, face: serif, align: 'right' });
  label('Issued ' + issued, right - 190, 57, 190, 'right');
  line(75, brass);
  y = 86;
  const half = width / 2;
  const displayValue = (value) => value?.trim() || '—';
  function block(x, heading, name, fields) {
    let top = label(heading, x, y, half - 12) + 3;
    top = text(name, x, top, half - 12, { size: 12 }) + 2;
    const labelWidth = 47;
    for (const [caption, value] of fields) {
      label(caption, x, top, labelWidth);
      top = text(displayValue(value), x + labelWidth, top, half - labelWidth - 12, { size: 9 }) + 1;
    }
    return top;
  }
  const tenantEnd = block(left, 'TENANT', lease.resident, [
    ['CNIC', details?.cnic],
    ['Phone', details?.phone],
  ]);
  const propertyEnd = block(left + half, 'PROPERTY', lease.property, [
    ['Unit', lease.label],
    ['Floor', lease.floor],
    ['Address', lease.address],
  ]);
  y = Math.max(tenantEnd, propertyEnd) + 8;
  const invoice = invoiceAmounts(current);
  const balanceTitle = 'Invoice Amount';
  const closed = stamp?.label === 'Closed without payment';
  const cardHeight = closed ? 76 : 52;
  doc.rect(left, y, width, cardHeight).fill(paper);
  doc.rect(left, y, 3, cardHeight).fill(brass);
  label((provisional ? 'Provisional · ' : '') + balanceTitle, left + 12, y + 5, 185);
  text('PKR ' + amount(invoice.subtotal), left + 12, y + 19, width * 0.55, {
    size: 22,
    face: serif,
  });
  label('Due date  ' + displayValue(dateLabel(dueDate)), closed ? left + 12 : left + width * 0.45, y + (closed ? 48 : 32), closed ? width * 0.45 : width * 0.25);
  if (stamp && !['Unpaid','Amount due'].includes(stamp.label)) {
    const color = ({Paid:'#146238','Partially paid':'#146238','Closed without payment':'#a02432'})[stamp.label] ?? ink;
    const fill = ({Paid:'#e6f4eb','Partially paid':'#e6f4eb','Closed without payment':'#ffebeb'})[stamp.label] ?? '#ffffff';
    const seal = stamp.label === 'Partially paid' ? 'PAID' : stamp.label.toUpperCase();
    const w = closed ? 208 : 127,
      x = right - w - 12,
      top = y + 6,
      h = closed ? 62 : 39;
    doc.save().rotate(closed ? 0 : -3, { origin: [x + w / 2, top + h / 2] });
    doc.roundedRect(x, top, w, h, 3).lineWidth(1.4).fillAndStroke(fill,color);
    doc.strokeColor(color)
      .roundedRect(x + 3, top + 3, w - 6, h - 6, 1)
      .lineWidth(0.55)
      .stroke();
    text(seal, x + 6, top + 6, w - 12, { color, size: seal.length > 14 ? 9 : 12, align: 'center' });
    text(closed ? 'Payments received by month-end update this status.\nAny remaining balance carries to the next invoice.\nThank you!' : stamp.date ? dateLabel(stamp.date) : 'ACCOUNT STATUS', x + 6, top + 23, w - 12, {
      size: 7,
      color: muted,
      align: 'center',
    });
    doc.restore();
  }
  y += cardHeight + 13;
  const columns = [['Description', width - 130], ['PKR', 130, 'right']];
  table('Rent and Adjustments', columns, [
    ...invoice.positive.map(row => [row.title, signed(row.amount)]),
    ['Total positive amounts', amount(invoice.positiveTotal)],
    ...invoice.negative.map(row => [row.title, signed(row.amount)]),
    ['Total negative amounts', amount(invoice.negativeTotal)],
  ]);
  fit(38);
  doc.rect(left, y, width, 30).fill(ink);
  text('Invoice Amount', left + 9, y + 5, width - 170, {size: 15, color: '#ffffff', face: serif});
  text('PKR ' + amount(invoice.subtotal), right - 165, y + 5, 155, {size: 15, color: '#ffffff', align: 'right'});
  y += 40;
  table('Payments', [['Date', 77], ['Method', 92], ['Description', width - 259], ['PKR', 90, 'right']], [
    ...invoice.receipts.map(row => [dateLabel(row.received_on), row.method, row.note || (row.kind === 'deposit_payment' ? 'Deposit received' : 'Payment received'), amount(row.amount)]),
    ['', '', 'Total payments', amount(current.paid)],
  ]);
  fit(34);
  line(y, ink);
  text('Carried Forward', left + 6, y + 4, width - 155, {size: 12});
  text('PKR ' + amount(invoice.subtotal - current.paid), right - 155, y + 4, 149, {size: 12, align: 'right'});
  y += 30;
  for (const bill of details?.bills ?? []) {
    if(bill.provider){fit(24);y=text('Provider · '+bill.provider,left,y,width,{size:10})+6;}
    for (const part of bill.parts) {
      if (part.method !== 'meter') {
        const target = part.targets.find((t) => t.unit === lease.unit_id);
        if (target)
          table(
            bill.title,
            [
              ['Allocation', width - 185],
              ['Basis', 95],
              ['Cost (PKR)', 90, 'right'],
            ],
            [
              [
                part.label,
                part.method === 'equal' ? '1 of ' + part.targets.length : target.weight / 100 + '%',
                amount(part.amount),
              ],
            ],
          );
        continue;
      }
      const { usage, rate, rows } = meterBreakdown(part, lease.unit_id);
      const commonDate = key => {
        const first = rows[0]?.meter[key];
        return first && rows.every(({meter}) => meter[key] === first) ? dateLabel(first) : '';
      };
      const opened = commonDate('openedOn'), closedOn = commonDate('closedOn');
      table(
        bill.title +
          ' · meter readings' + (opened && opened === closedOn ? ' · ' + opened : '') +
          (bill.service_start && bill.service_start !== bill.month
            ? ' (' + bill.service_start.slice(0, 7) + ' – ' + bill.month.slice(0, 7) + ')'
            : ''),
        [
          ['Meter', width - 324],
          ['Previous' + (opened && opened !== closedOn ? '\n' + opened : ''), 88],
          ['Current' + (closedOn && opened !== closedOn ? '\n' + closedOn : ''), 88],
          [part.meters.some(m => m.parent) ? 'Net used¹' : 'Used', 60, 'right'],
          [part.meters.some((m) => m.parent) ? 'Net cost¹ (PKR)' : 'Cost (PKR)', 88, 'right'],
        ],
        [...rows.map(({ meter: m, used, cost }) => [
          m.label,
          [reading(m.opening), opened ? '' : dateLabel(m.openedOn)].filter(Boolean).join('\n'),
          [reading(m.closing), closedOn ? '' : dateLabel(m.closedOn)].filter(Boolean).join('\n'),
          reading(used),
          amount(cost),
        ]), [part.meters.some(m => m.parent) ? 'Total (net units)' : 'Total', '', '', reading(Math.round(usage * 1000)), amount(rows.reduce((sum, row) => sum + row.cost, 0))]],
      );
      fit(42);
      y =
        text(
          'Supplier bill  PKR ' +
            amount(bill.total) +
            (part.amount !== Number(bill.total) ? '     Metered portion  PKR ' + amount(part.amount) : '') +
            '     ÷  ' +
            usage.toLocaleString('en-GB', { maximumFractionDigits: 3 }) +
            ' units    =    PKR ' +
            rate.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
            ' per unit',
          left + 5,
          y,
          width - 10,
          { size: 9 },
        ) + 5;
      if (part.meters.some((m) => m.parent))
        y =
          text(
            '¹ Parent usage and cost exclude units measured by connected sub-meters.',
            left + 5,
            y,
            width - 10,
            { size: 8, color: muted },
          ) + 5;
      table(
        'Your utility allocation',
        [
          ['Meter', width - 277],
          ['Allocation basis', 174],
          ['Your share (PKR)', 103, 'right'],
        ],
        rows.filter(({ share }) => share > 0).map(({ meter, cost, fraction, share }) => [
          meter.label,
          meter.split === 'percent'
            ? amount(cost) + ' × ' + fraction
            : amount(cost) + ' ÷ ' + meter.targets.length + ' shares',
          amount(share),
        ]),
      );
    }
  }
  const activity = (current.deposit?.transactions??[]).filter(e=>['received','funded','returned','deducted','applied'].includes(e.kind));
  if (activity.length) {
    const change = (e) => Number(e.heldDelta??e.amount) * (['received','funded'].includes(e.kind) ? 1 : -1);
    const opening = current.deposit.openingHeld;
    table(
      'Security deposit',
      [
        ['Date', 85],
        ['Transaction', 125],
        ['Details', width - 302],
        ['PKR', 92, 'right'],
      ],
      [
        ['', 'Previously held', '', amount(opening)],
        ...activity.map((e) => [
          dateLabel(e.occurred_on),
          { funded:'From bill payment', applied:'Applied to bill', received: 'Deposit received', returned: 'Deposit returned', deducted: 'Expense deducted' }[
            e.kind
          ],
          e.note,
          signed(change(e)),
        ]),
        ['', 'Held at month end', '', amount(opening + activity.reduce((s, e) => s + change(e), 0))],
      ],
    );
  }
  function annotation(heading, body, color = ink) {
    if (!body) return;
    fit(40);
    y = label(heading.toUpperCase(), left, y, width) + 3;
    for (const paragraph of body.split(/\r?\n/).filter(Boolean)) {
      const h = style(9, color).heightOfString(paragraph, { width });
      fit(h + 3);
      y = text(paragraph, left, y, width, { size: 9, color }) + 3;
    }
    y += 5;
  }
  if (provisional)
    annotation(
      'Pending entries',
      [...current.missing, current.earlierMissing ? 'Earlier entries outstanding' : '']
        .filter(Boolean)
        .join(', ') || 'Awaiting monthly entries.',
    );
  annotation('Payment instructions', paymentInstructions);
  annotation('Statement note', note?.body, note?.color);
  const pages = doc.bufferedPageRange();
  for (let page = 0; page < pages.count; page++) {
    doc.switchToPage(page);
    line(bottom + 13, brass);
    label(page + 1 + ' / ' + pages.count, right - 65, bottom + 20, 65, 'right');
  }
  doc.end();
  return finished;
}
