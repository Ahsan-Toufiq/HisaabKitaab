import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {invoiceAmounts,renderInvoice} from '../src/invoice.js';

test('invoice header retains labels and distinguishes missing details from supplied values', async () => {
  const lease = { resident: 'Example Tenant', property: 'Example Court', label: 'Flat 3', organization: 'Example' };
  const current = {month: '2026-12', status: 'settled', balance: 0, opening: 0, charges: 0, items: [], activity: []};
  for (const present of [false, true]) {
    const pdf = await renderInvoice({
      lease: {...lease, floor: present ? 'First floor' : ' ', address: present ? 'Example Avenue' : null},
      current, payableFrom: present ? '1st of each month' : '', dueDate: present ? '2026-12-10' : null,
      details: present ? {cnic: '00000-0000000-0', phone: '+92 000 0000000'} : {},
    });
    const text = execFileSync('pdftotext',['-layout','-','-'],{input:pdf, encoding:'utf8'});
    for (const [label, value] of [['Invoice Payable From','1 Dec 2026'],['CNIC','00000-0000000-0'],['Phone','+92 000 0000000'],['Floor','First floor'],['Address','Example Avenue'],['Due Date','10 Dec 2026']]) {
      assert.ok(text.split('\n').some(line => line.replace(/\s+/g,' ').includes(label+' '+(present ? value : '—'))),label);
    }
  }
});

test('individually named meters inform the rate and only billed shares appear in allocation', async () => {
  const meter = (id, label, closing, targets) => ({id,label,parent:null,opening:0,closing,targets,split:'equal'});
  const meters = [
    {...meter('private','Private reference',114000,[]),calculationOnly:true},
    meter('shared','Kitchen meter',31000,[{unit:'unit',weight:1}]),
  ];
  const pdf = await renderInvoice({lease:{resident:'Example',organization:'Office',property:'Court',label:'Flat',unit_id:'unit'},
    current:{month:'2026-12',opening:0,charges:153012,balance:-153012,items:[],activity:[]},
    details:{bills:[{title:'Gas',total:715700,parts:[{method:'meter',amount:715700,meters}]}]}});
  const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
  assert.doesNotMatch(text,/Your utility allocation/);
  const [readings, allocation]=text.split('Your share · ');
  assert.match(readings,/Gas · meter readings/);
  assert.match(readings,/Private reference/);
  assert.match(readings,/Private reference[^\n]*\+\s*5,626\.88/);
  assert.match(readings,/Kitchen meter[^\n]*\+\s*1,530\.12/);
  assert.match(readings,/Total\s*=\s*145\s*=\s*7,157\.00/);
  assert.match(allocation,/49\.36 per unit/);
  assert.doesNotMatch(allocation,/Private reference|Rate calculation only/);
  assert.match(allocation,/Kitchen meter/);
});

test('the headline, itemized adjustments and payment total reconcile to a signed carry',async()=>{
  const current={month:'2026-12',status:'credit',opening:20000,paid:90000,balance:20000,
    items:[{title:'Rent',amount:100000}],activity:[
      {kind:'supplier_credit',note:'Motor reimbursement',amount:10000},
      {kind:'payment',amount:90000,received_on:'2026-12-18'}]};
  const pdf=await renderInvoice({lease:{resident:'Tenant',property:'Building',label:'3'},current,
    stamp:{label:'Partially paid',date:'2026-12-18'}});
  const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'}).replace(/ +/g,' ');
  assert.match(text,/Invoice Amount PKR 700.00/);
  assert.doesNotMatch(text,/Total (positive|negative) amounts/i);
  assert.match(text,/Motor reimbursement/);
  assert.doesNotMatch(text,/Total payments/);
  assert.match(text,/Payment received [−-]\s*900.00/);
  assert.match(text,/Balance PKR [−-]\s*200.00/);
  assert.match(text,/PAID/);
  assert.match(text,/PARTIALLY PAID/);
});

test('invoice table entries are signed while headline balances use standard amounts', async () => {
  for (const [paid, expected] of [[0, '6,884.74'], [688474, '0.00'], [688475, '-0.01']]) {
    const pdf = await renderInvoice({
      lease: {resident: 'Tenant', property: 'Building', label: '3'},
      current: {month: '2026-12', opening: 0, paid, items: [{title: 'Rent', amount: 841486}],
        activity: [
          {kind: 'supplier_credit', note: 'Motor reimbursement', amount: 153012},
          ...(paid ? [{kind: 'payment', amount: paid, received_on: '2026-12-18'}] : []),
        ]},
    });
    const text = execFileSync('pdftotext', ['-layout', '-', '-'], {input: pdf, encoding: 'utf8'}).replace(/ +/g, ' ');
    assert.match(text, /Rent \+\s*8,414\.86/);
    assert.match(text, /Invoice Amount Payment Received Balance/);
    if (paid) {
      assert.match(text, /^Payments$/m);
      assert.ok(text.includes('Balance PKR ' + expected));
    } else {
      assert.match(text, /^ *Invoice Amount PKR 6,884\.74$/m);
      assert.doesNotMatch(text, /^ *Payments$|^ *Balance PKR /m);
    }
  }
});


test('multiple receipts show positive lines and one deduction, with rent before the previous balance', async () => {
  const current = {
    month:'2026-12', opening:-20000, paid:100000,
    items:[{title:'Lift',kind:'shared',amount:5000},{title:'Base rent',kind:'rent',amount:140000}],
    activity:[{kind:'payment',amount:60000,received_on:'2026-12-02',method:'Cash'},
      {kind:'payment',amount:40000,received_on:'2026-12-07',method:'Bank'}],
  };
  assert.deepEqual(invoiceAmounts(current).lines.map(row=>row.title),['Base rent','Previous Balance','Lift']);
  const pdf=await renderInvoice({current,lease:{resident:'Example',property:'Court',label:'A'}});
  const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'}).replace(/ +/g,' ');
  assert.match(text,/Payment received \+\s*600.00/);
  assert.match(text,/Payment received \+\s*400.00/);
  assert.match(text,/Total payments [−-]\s*1,000.00/);
  assert.match(text,/Balance PKR 650.00/);
});

test('a crowded invoice uses the lower body area and numbers each printed page once', async () => {
  for (const [count, expectedPages] of [[23, 1], [65, 2]]) {
    const items = Array.from({length: count}, (_, i) => ({
      title: 'Charge ' + String(i + 1).padStart(2, '0'), amount: 10000,
    }));
    const pdf = await renderInvoice({
      lease: {resident: 'Example Tenant', property: 'Example Property', label: 'Example Unit'},
      current: {month: '2026-12', opening: 0, activity: [], items},
    });
    const pages = execFileSync('pdftotext', ['-layout', '-', '-'], {input: pdf, encoding: 'utf8'})
      .split('\f').filter(page => page.trim());
    assert.equal(pages.length, expectedPages);
    assert.deepEqual(pages.join('').match(/Charge \d+/g), items.map(item => item.title));
    pages.forEach((page, i) => {
      const footers = page.trim().split('\n').map(line => line.trim().replace(/\s+/g, ''));
      const expected = (i + 1) + '/' + expectedPages;
      assert.deepEqual(footers.filter(line => /^\d+\/\d+$/.test(line)), [expected]);
      assert.equal(footers.at(-1), expected);
    });
  }
});
