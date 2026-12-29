import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {renderInvoice} from '../src/invoice.js';

test('invoice header retains labels and distinguishes missing details from supplied values', async () => {
  const lease = { resident: 'Example Tenant', property: 'Example Court', label: 'Flat 3', organization: 'Example' };
  const current = {month: '2026-12', status: 'settled', balance: 0, opening: 0, charges: 0, items: [], activity: []};
  for (const present of [false, true]) {
    const pdf = await renderInvoice({
      lease: {...lease, floor: present ? 'First floor' : ' ', address: present ? 'Example Avenue' : null},
      current, dueDate: present ? '2026-12-10' : null,
      details: present ? {cnic: '00000-0000000-0', phone: '+92 000 0000000'} : {},
    });
    const text = execFileSync('pdftotext',['-layout','-','-'],{input:pdf, encoding:'utf8'});
    for (const [label, value] of [['CNIC','00000-0000000-0'],['Phone','+92 000 0000000'],['Floor','First floor'],['Address','Example Avenue'],['Due date','10 Dec 2026']]) {
      assert.ok(text.split('\n').some(line => line.replace(/\s+/g,' ').includes(label+' '+(present ? value : '—'))),label);
    }
  }
});

test('individually named meters inform the rate and only billed shares appear in allocation', async () => {
  const meter = (id, label, closing, targets) => ({id,label,parent:null,opening:0,closing,targets,split:'equal'});
  const meters = [
    {...meter('private','Private reference',60000,[]),calculationOnly:true},
    meter('shared','Kitchen meter',40000,[{unit:'unit',weight:1}]),
  ];
  const pdf = await renderInvoice({lease:{resident:'Example',organization:'Office',property:'Court',label:'Flat',unit_id:'unit'},
    current:{month:'2026-12',opening:0,charges:280000,balance:-280000,items:[],activity:[]},
    details:{bills:[{title:'Gas',total:700000,parts:[{method:'meter',amount:700000,meters}]}]}});
  const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
  const [readings, allocation]=text.split('Your utility allocation');
  assert.match(readings,/Gas · meter readings/);
  assert.match(readings,/Private reference/);
  assert.match(readings,/70\.00 per unit/);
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
  assert.match(text,/Total payments 900.00/);
  assert.match(text,/Carried Forward PKR [−-]\s*200.00/);
  assert.match(text,/PAID/);
  assert.doesNotMatch(text,/PARTIALLY|Advance credit/);
});

test('invoice amounts show a minus only for negative balances', async () => {
  for (const [paid, expected] of [[0, '6,884.74'], [688474, '0.00'], [688475, '-0.01']]) {
    const pdf = await renderInvoice({
      lease: {resident: 'Tenant', property: 'Building', label: '3'},
      current: {month: '2026-12', opening: 0, paid, items: [{title: 'Rent', amount: 688474}],
        activity: paid ? [{kind: 'payment', amount: paid, received_on: '2026-12-18'}] : []},
    });
    const text = execFileSync('pdftotext', ['-layout', '-', '-'], {input: pdf, encoding: 'utf8'}).replace(/ +/g, ' ');
    assert.ok(text.includes('Rent 6,884.74'));
    assert.ok(text.includes('Carried Forward PKR ' + expected));
    assert.doesNotMatch(text, /[+]\s*\d/);
  }
});
