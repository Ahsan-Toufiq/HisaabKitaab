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
  assert.match(readings,/70 per unit/);
  assert.doesNotMatch(allocation,/Private reference|Rate calculation only/);
  assert.match(allocation,/Kitchen meter/);
});
