import { meterBreakdown } from './statement-details.js';
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const font = fileURLToPath(new URL('../assets/NotoSans.ttf', import.meta.url));
const serif = fileURLToPath(new URL('../assets/Newsreader-Medium.ttf', import.meta.url));
const amounts = new Intl.NumberFormat('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const periods = new Intl.DateTimeFormat('en-PK', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dueDates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Karachi' });
const amount = (value) => amounts.format(value / 100);

const ink = '#202c42';
const muted = '#526077';
const brass = '#a68148';
const paper = '#f7f4ed';
const rule = '#ded9ce';
const softBlue = '#eef1f6';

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
  const balanceTitle = current.balance > 0 ? 'Credit carried forward' : 'Amount due';
  const closed = stamp?.label === 'Closed without payment';
  const cardHeight = closed ? 76 : 52;
  doc.rect(left, y, width, cardHeight).fill(paper);
  doc.rect(left, y, 3, cardHeight).fill(brass);
  label((provisional ? 'Provisional · ' : '') + balanceTitle, left + 12, y + 5, 185);
  text('PKR ' + amount(Math.abs(current.balance)), left + 12, y + 19, width * 0.55, {
    size: 22,
    face: serif,
  });
  label('Due date  ' + displayValue(dateLabel(dueDate)), closed ? left + 12 : left + width * 0.45, y + (closed ? 48 : 32), closed ? width * 0.45 : width * 0.25);
  if (stamp && !['Unpaid','Amount due'].includes(stamp.label)) {
    const color = ({Paid:'#146238','Partially paid':'#795400','Closed without payment':'#a02432'})[stamp.label] ?? ink;
    const fill = ({Paid:'#e6f4eb','Partially paid':'#fff1aa','Closed without payment':'#ffebeb'})[stamp.label] ?? '#ffffff';
    const seal = stamp.label.toUpperCase();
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
  table(
    'Rent and charges',
    [
      ['Description', width - 160],
      ['Entry', 81],
      ['PKR', 79, 'right'],
    ],
    [
      ...(current.opening
        ? [['Opening balance', current.opening < 0 ? 'Arrears' : 'Credit', signed(-current.opening)]]
        : []),
      ...current.items.map((i) => [
        i.title,
        i.amount < 0 ? 'Refund' : i.kind === 'shared' ? 'Utility share' : 'Charge',
        signed(i.amount),
      ]),
      ['Subtotal before payments', '', '= ' + amount(current.charges - current.opening)],
    ],
  );
  table(
    'Payments and adjustments',
    [
      ['Date', 65],
      ['Transaction', 110],
      ['Method', 85],
      ['Reference or note', width - 340],
      ['PKR', 80, 'right'],
    ],
    current.activity.map((m) => [
      dateLabel(m.received_on),
      m.kind === 'payment'
        ? 'Payment received'
        : m.kind === 'supplier_credit'
          ? 'Supplier reimbursement'
          : m.kind==='deposit_payment' ? 'Deposit received' : m.kind==='deposit_credit' ? 'Deposit credit' : 'Balance adjustment',
      m.method,
      [m.note, ...(m.applications?.length && m.applications.some(a=>a.month!==current.month) ?
        m.applications.map(a=>(a.month ? periods.format(new Date(a.month+'-01T00:00:00Z')) : 'Advance credit')+' · '+amount(a.amount)) : [])].filter(Boolean).join('\n'),
      signed(-m.amount),
    ]),
  );
  fit(35);
  line(y, ink);
  text('=  ' + balanceTitle, left + 6, y + 4, width - 150, { size: 11 });
  text('PKR ' + amount(Math.abs(current.balance)), right - 150, y + 4, 144, { size: 11, align: 'right' });
  y += 28;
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
      table(
        bill.title +
          ' · meter readings' +
          (bill.service_start && bill.service_start !== bill.month
            ? ' (' + bill.service_start.slice(0, 7) + ' – ' + bill.month.slice(0, 7) + ')'
            : ''),
        [
          ['Meter', width - 324],
          ['Previous', 88],
          ['Current', 88],
          ['Used', 60, 'right'],
          [part.meters.some((m) => m.parent) ? 'Net cost¹ (PKR)' : 'Cost (PKR)', 88, 'right'],
        ],
        rows.map(({ meter: m, cost }) => [
          m.label,
          [reading(m.opening), dateLabel(m.openedOn)].filter(Boolean).join('\n'),
          [reading(m.closing), dateLabel(m.closedOn)].filter(Boolean).join('\n'),
          reading(m.closing - m.opening),
          amount(cost),
        ]),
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
            rate.toLocaleString('en-GB', { maximumFractionDigits: 6 }) +
            ' per unit',
          left + 5,
          y,
          width - 10,
          { size: 9 },
        ) + 5;
      if (part.meters.some((m) => m.parent))
        y =
          text(
            '¹ Parent meter costs use the units left after subtracting connected sub-meters.',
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
