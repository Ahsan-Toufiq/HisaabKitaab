import { meterBreakdown } from './statement-details.js';
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const font = fileURLToPath(new URL('../assets/NotoSans.ttf', import.meta.url));
const serif = fileURLToPath(new URL('../assets/Newsreader-Medium.ttf', import.meta.url));
const amounts = new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const periods = new Intl.DateTimeFormat('en-PK', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Karachi' });
const amount = (value) => amounts.format((value || 0) / 100);

const ink = '#202c42';
const muted = '#526077';
const accent = '#7792aa';
const stripe = '#f8fafc';
const headerFill = '#f0f4f7';
const summaryFill = '#d3e2ed';
const rule = '#cfd9e1';

export function invoiceAmounts(current) {
  const lines = [
    ...current.items.filter(item => item.kind === 'rent'),
    {title: 'Previous Balance', amount: -current.opening},
    ...current.items.filter(item => item.kind !== 'rent'),
  ];
  const receipts = [];
  for (const row of current.activity) {
    if (['payment', 'deposit_payment'].includes(row.kind)) receipts.push(row);
    else lines.push({
      title: row.note || (row.kind === 'supplier_credit' ? 'Supplier reimbursement' : 'Balance adjustment'),
      amount: -row.amount,
    });
  }
  const subtotal = lines.reduce((sum, row) => sum + row.amount, 0);
  return {lines, subtotal, receipts};
}

export function renderInvoice({ lease, current, note, dueDate, payableFrom, paymentInstructions, details, stamp }) {
  const provisional = current.status === 'draft';
  const title = 'Monthly Rent Invoice';
  const period = periods.format(new Date(current.month + '-01T00:00:00Z'));
  const issued = dates.format(new Date());
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 42, right: 42, bottom: 12, left: 42 },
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
  const footerRuleY = doc.page.height - 32;
  const contentBottom = footerRuleY - 8;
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
    line(63);
    y = 80;
  }

  function fit(height) {
    if (y + height <= contentBottom) return false;
    newPage();
    return true;
  }

  const dateLabel = (value) => (value ? dates.format(new Date(value + 'T12:00:00Z')) : '');
  const reading = (n) => (n / 1000).toLocaleString('en-GB', { maximumFractionDigits: 3 });
  function table(heading, columns, rows, shares = []) {
    if (!rows.length) return;
    // Align each column's operators in one gutter, independently of digit count.
    const numberWidth = columns.map(([, w], i) => rows.reduce((largest, row) => {
      const cell = row[i];
      return cell && typeof cell === 'object'
        ? Math.max(largest, Math.min(w - 27, style(8, ink).widthOfString(cell.value)))
        : largest;
    }, 0));
    const content = cell => cell && typeof cell === 'object'
      ? [cell.value, cell.detail].filter(Boolean).join('\n') : String(cell ?? '');
    const heights = cells => Math.max(...columns.map(([, w], i) =>
      style(8, ink).heightOfString(content(cells[i]), { width: w - 12 }))) + 6;
    let rowIndex = 0;
    function draw(cells, header = false) {
      const h = heights(cells);
      if (header) {
        doc.rect(left, y, width, h).fill(headerFill);
        line(y + h);
        rowIndex = 0;
      } else if (rowIndex++ % 2 === 1) {
        doc.rect(left, y, width, h).fill(stripe);
      }
      let x = left;
      columns.forEach(([, w, align], i) => {
        const cell = cells[i];
        if (!header && cell && typeof cell === 'object') {
          const opX = x + w - 18 - numberWidth[i];
          text(cell.sign, opX, y + 3, 9, {size: 8, align: 'center'});
          text(content(cell), x + 6, y + 3, w - 12, {size: 8, align: 'right'});
        } else {
          text(content(cell), x + 6, y + 3, w - 12, {size: 8, align, color: header ? muted : ink});
        }
        x += w;
      });
      y += h;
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
    for (const { caption, basis, value } of shares) {
      const amountWidth = columns.at(-1)[1];
      const captionWidth = width - amountWidth - 16;
      const captionHeight = style(9, ink).heightOfString(caption, { width: captionWidth });
      const basisHeight = style(8, muted).heightOfString(basis, { width: captionWidth });
      const height = Math.max(captionHeight + basisHeight + 10,
        style(10, ink).heightOfString(value, { width: amountWidth - 12 }) + 12);
      if (fit(height)) head(true);
      doc.rect(left, y, width, height).fill(headerFill);
      text(caption, left + 6, y + 4, captionWidth, { size: 9 });
      text(basis, left + 6, y + 5 + captionHeight, captionWidth, { size: 8, color: muted });
      text(value, right - amountWidth + 6, y + 5, amountWidth - 12, { size: 10, align: 'right' });
      y += height;
    }
    line(y);
    y += 8;
  }
  text(title, left, 37, width - 195, { size: 21, face: serif });
  text(period, right - 190, 36, 190, { size: 19, face: serif, align: 'right' });
  label('Issued ' + issued, right - 190, 57, 190, 'right');
  line(75);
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
  const paid = invoice.receipts.reduce((sum, receipt) => sum + receipt.amount, 0);
  const balance = invoice.subtotal - paid;
  const showStamp = stamp && !['Unpaid','Amount due'].includes(stamp.label);
  const closed = stamp?.label === 'Closed without payment';
  const stampWidth = closed ? 208 : 127;
  const stampHeight = closed ? 62 : 39;
  const termsWidth = width - (showStamp ? stampWidth + 38 : 24);
  const payableDate = payableFrom?.trim().toLowerCase() === '1st of each month'
    ? dateLabel(current.month + '-01') : displayValue(payableFrom);
  const payableLine = 'Invoice Payable From  ' + payableDate;
  const dueLine = 'Due Date  ' + displayValue(dateLabel(dueDate));
  const termsHeight = style(8.5, muted).heightOfString(payableLine, {width: termsWidth})
    + style(8.5, muted).heightOfString(dueLine, {width: termsWidth}) + 3;
  const metricsHeight = 49;
  const termsOffset = metricsHeight + 10;
  const cardHeight = termsOffset + Math.max(termsHeight, showStamp ? stampHeight : 0) + 4;
  fit(cardHeight + 12);
  const metrics = [[provisional ? 'Provisional · Invoice Amount' : 'Invoice Amount', invoice.subtotal],
    ['Payment Received', paid], ['Balance', balance]];
  const gap = 7;
  const cardWidth = (width - 2 * gap) / 3;
  metrics.forEach(([caption, value], i) => {
    const x = left + i * (cardWidth + gap);
    const span = cardWidth - 20;
    doc.roundedRect(x, y, cardWidth, metricsHeight, 4).lineWidth(0.7)
      .fillAndStroke(summaryFill, accent);
    label(caption, x + 10, y + 6, span);
    const valueText = 'PKR ' + amount(value);
    const size = Math.min(18, 18 * span / style(18, ink, serif).widthOfString(valueText));
    text(valueText, x + 10, y + 22, span, {size, face: serif});
  });
  const next = label(payableLine, left + 2, y + termsOffset, termsWidth);
  label(dueLine, left + 2, next + 3, termsWidth);
  if (showStamp) {
    const color = ({Paid:'#146238','Partially paid':'#795600','Closed without payment':'#a02432'})[stamp.label] ?? ink;
    const fill = ({Paid:'#e6f4eb','Partially paid':'#fff2bf','Closed without payment':'#ffebeb'})[stamp.label] ?? '#ffffff';
    const seal = stamp.label.toUpperCase();
    const w = stampWidth, x = right - w - 3, top = y + termsOffset, h = stampHeight;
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
  const signed = (value, format = amount, operator, detail) => ({
    sign: operator ?? (value < 0 ? '−' : value > 0 ? '+' : ''),
    value: format(Math.abs(value)), detail,
  });
  const columns = [['Description', width - 130], ['PKR', 130, 'right']];
  table('Rent and Adjustments', columns, invoice.lines.map(row => [row.title, signed(row.amount)]));
  function totalRow(caption, value, size) {
    const height = 32;
    const amountWidth = width / 2 - 10;
    const formatted = 'PKR ' + amount(value);
    const amountSize = Math.min(size, size * amountWidth / style(size, ink).widthOfString(formatted));
    fit(height + 8);
    doc.rect(left, y, width, height).fill(summaryFill);
    doc.rect(left, y, 2.5, height).fill(accent);
    text(caption, left + 9, y + 6, width / 2 - 16, {size, face: serif});
    text(formatted, right - 10 - amountWidth, y + 4, amountWidth, {size: amountSize, align: 'right'});
    y += height + 8;
  }
  totalRow('Invoice Amount', invoice.subtotal, 18);
  if (invoice.receipts.length > 0) {
    table('Payments', [['Date', 77], ['Method', 92], ['Description', width - 259], ['PKR', 90, 'right']], [
      ...invoice.receipts.map(row => [dateLabel(row.received_on), row.method, row.note || (row.kind === 'deposit_payment' ? 'Deposit received' : 'Payment received'), signed(invoice.receipts.length === 1 ? -row.amount : row.amount)]),
      ...(invoice.receipts.length > 1 ? [['', '', 'Total payments', signed(-paid)]] : []),
    ]);
    totalRow('Balance', balance, 16);
  }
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
                signed(part.amount),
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
      const totalCost = rows.reduce((sum, row) => sum + row.cost, 0);
      table(
        bill.title +
          ' · meter readings' + (opened && opened === closedOn ? ' · ' + opened : '') +
          (bill.service_start && bill.service_start !== bill.month
            ? ' (' + bill.service_start.slice(0, 7) + ' – ' + bill.month.slice(0, 7) + ')'
            : ''),
        [
          ['Meter', width - 324],
          ['Current Reading' + (closedOn && opened !== closedOn ? '\n' + closedOn : ''), 88, 'right'],
          ['Previous Reading' + (opened && opened !== closedOn ? '\n' + opened : ''), 88, 'right'],
          [part.meters.some(m => m.parent) ? 'Units Consumed¹' : 'Units Consumed', 60, 'right'],
          [part.meters.some((m) => m.parent) ? 'Net cost¹ (PKR)' : 'Cost (PKR)', 88, 'right'],
        ],
        [...rows.map(({ meter: m, used, cost }) => [
          m.label,
          signed(m.closing, reading, m.closing ? '+' : '', closedOn ? '' : dateLabel(m.closedOn)),
          signed(m.opening, reading, m.opening ? '−' : '', opened ? '' : dateLabel(m.openedOn)),
          signed(used, reading, '='),
          signed(cost),
        ]), [part.meters.some(m => m.parent) ? 'Total (net units)' : 'Total', '', '', signed(Math.round(usage * 1000), reading, '='), { sign: '=', value: amount(totalCost) }]],
        rows.filter(({ share }) => share > 0).map(({ meter, cost, fraction, share }) => ({
          caption: 'Your share · ' + meter.label,
          basis: 'PKR ' + amount(cost) + (meter.split === 'percent'
            ? ' × ' + fraction : ' ÷ ' + meter.targets.length + ' shares'),
          value: 'PKR ' + amount(share),
        })),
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
        ['', 'Previously held', '', signed(opening)],
        ...activity.map((e) => [
          dateLabel(e.occurred_on),
          { funded:'From bill payment', applied:'Applied to bill', received: 'Deposit received', returned: 'Deposit returned', deducted: 'Expense deducted' }[
            e.kind
          ],
          e.note,
          signed(change(e)),
        ]),
        ['', 'Held at month end', '', signed(opening + activity.reduce((s, e) => s + change(e), 0))],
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
    line(footerRuleY);
    label(page + 1 + ' / ' + pages.count, right - 65, footerRuleY + 5, 65, 'right');
  }
  doc.end();
  return finished;
}
