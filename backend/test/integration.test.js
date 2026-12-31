import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHkApi } from '../src/app.js';
import { invite } from '../src/auth.js';
import { createPool, transaction } from '../src/db.js';

const databaseUrl = process.env.HK_TEST_DATABASE_URL;
const origin = 'https://ledger.example.test';
const password = 'A long test account password';
const month = '2025-02';

test('HK API isolates workspaces and roles and regenerates current PDFs', { skip: !databaseUrl }, async t => {
  assert.equal(new URL(databaseUrl).pathname, '/hisaab_test', 'Use a dedicated hisaab_test database.');
  const pool = createPool(databaseUrl);
  const suffix = randomUUID().slice(0, 8);
  const hk = createHkApi({ databaseUrl, origins: [origin], clientAddress: () => 'integration-' + suffix });
  const app = express();
  app.get('/api/host', (_req, res) => res.json({ host: true }));
  app.use('/api/hk', hk.router);
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await Promise.all([hk.close(), pool.end()]); });
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const adminLogin = 'landlord-' + suffix;
  const platformLogin = 'platform-' + suffix;

  async function request(path, { token, method = 'GET', body, status = 200, key, allowedOrigin = origin } = {}) {
    const headers = { Origin: allowedOrigin };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (key) headers['Idempotency-Key'] = key;
    const response = await fetch(base + '/api/hk' + path, { method, headers, body: JSON.stringify(body) });
    if (response.headers.get('content-type')?.startsWith('application/pdf')) {
      assert.equal(response.status, status);
      const pdf = Buffer.from(await response.arrayBuffer());
      assert.match(pdf.subarray(0, 10).toString(), /^%PDF-/);
      assert.ok(pdf.length > 3000);
      return pdf;
    }
    const data = await response.json().catch(() => undefined);
    assert.equal(response.status, status, method + ' ' + path + ': ' + JSON.stringify(data));
    return data;
  }
  const post = (path, token, body, status = 201, key) => request(path, { token, method: 'POST', body, status, key });
  const activate = code => post('/activate', undefined, { code, password, confirmPassword: password }, 204);
  const login = async (workspace, account) => (await post('/login', undefined, { workspace, login: account, password }, 200)).token;

  assert.deepEqual(await (await fetch(base + '/api/host')).json(), { host: true });
  assert.equal((await fetch(base + '/api/hk/health', { headers: { Origin: origin } })).headers.get('access-control-allow-origin'), origin);
  await request('/health', { allowedOrigin: 'https://elsewhere.example.test', status: 403 });
  await request('/leases', { status: 401 });
  await assert.rejects(pool.query('CREATE TABLE hisaab_kitaab.should_fail(id int)'), { code: '42501' });
  await assert.rejects(pool.query('SELECT * FROM public.host_sentinel'), { code: '42501' });
  await assert.rejects(pool.query('DELETE FROM hisaab_kitaab.audit_events'), { code: '42501' });

  const code = await transaction(pool, async db => {
    const { rows } = await db.query(`INSERT INTO hisaab_kitaab.users(name,login,role)
      VALUES ('Platform tester',$1,'platform') RETURNING id`, [platformLogin]);
    return invite(db, rows[0].id);
  });
  await post('/activate', undefined, {code, password, confirmPassword: 'wrong'}, 422);
  await activate(code);
  await post('/activate', undefined, { code, password, confirmPassword: password }, 400);
  const platform = await login('', platformLogin);
  await post('/organizations', platform, { adminName: 'Landlord', login: 'owner@example.test' }, 422);
  const first = await post('/organizations', platform, { adminName: '  Landlord  ', login: adminLogin.toUpperCase() });
  assert.match(first.workspace, /^landlord-[a-f0-9]{8}$/);
  assert.equal(first.login, adminLogin);
  const directory = await request('/organizations?q=' + first.workspace, { token: platform });
  assert.deepEqual(directory.rows, [{ id: first.id, name: 'Landlord', slug: first.workspace, active: true }]);

  const otherWorkspace = 'other-' + suffix;
  await post('/organizations', platform, { adminName: 'Another landlord', login: adminLogin.toUpperCase() }, 409);
  const otherLogin = 'other-owner-' + suffix;
  const other = await post('/organizations', platform, {
    name: 'Other ' + suffix, slug: otherWorkspace, adminName: 'Landlord', login: otherLogin,
  });
  await post('/organizations', platform, { name: 'Duplicate', slug: otherWorkspace, adminName: 'Landlord', login: adminLogin }, 409);
  const signInDetails = await post('/activate', undefined, { code: first.code, password, confirmPassword: password, returnSignInDetails: true }, 200);
  assert.deepEqual(signInDetails, { login: adminLogin, workspace: first.workspace });
  await activate(other.code);
  const otherSession = await login(otherWorkspace, otherLogin);
  const keeper = await login(otherWorkspace, otherLogin);
  const next = 'TenChars01';
  await post('/me/password', keeper, {currentPassword: password, password: next, confirmPassword: 'wrong'}, 422);
  await post('/me/password', keeper, {currentPassword: 'wrong', password: next, confirmPassword: next}, 403);
  await post('/me/password', keeper, {currentPassword: password, password: next, confirmPassword: next}, 204);
  await request('/me', {token: otherSession, status: 401});
  await post('/me/password', keeper, {currentPassword: next, password, confirmPassword: password}, 204);
  const workspace = first.workspace;
  const admin = (await post('/login', undefined, { portal: 'workspace', login: adminLogin, password }, 200)).token;
  await t.test('public enquiries remain private and provision exactly one approved workspace', async () => {
    const publicPath='/signup-requests', queue='/platform/signup-requests';
    const application={fullName:'Rental operations',email:'owner-'+suffix+'@example.test',units:'6–20'};
    await post(publicPath,undefined,{...application,email:'invalid'},422);
    await post(publicPath,undefined,{...application,website:'spam'},202);
    await Promise.all([post(publicPath,undefined,application,202),post(publicPath,undefined,{...application,email:application.email.toUpperCase()},202)]);
    await request(queue,{status:401});
    await request(queue,{token:admin,status:403});
    const pending=await request(queue+'?q='+suffix+'&status=New',{token:platform});
    assert.equal(pending.rows.length,1);
    const path=queue+'/'+pending.rows[0].id;
    const onboarding={adminName:'Rental operations',login:'onboard-'+suffix};
    await post(path+'/onboard',platform,{...onboarding,version:1},409);
    await request(path,{token:admin,status:403});
    await request(path,{method:'PATCH',token:platform,body:{version:1,status:'Approved',note:'Walkthrough completed.'},status:204});
    await request(path,{method:'PATCH',token:platform,body:{version:1,status:'Rejected'},status:409});
    await request(path,{method:'PATCH',token:platform,body:{version:2,status:'Onboarded'},status:409});
    const provisioned=await post(path+'/onboard',platform,{...onboarding,version:2});
    assert.ok(provisioned.code);
    await post(path+'/onboard',platform,{...onboarding,version:2},409);
    const done=await request(path,{token:platform});
    assert.equal(done.organization_id,provisioned.id);assert.equal(done.status,'Onboarded');
    assert.deepEqual(done.events.map(e=>e.status),['Onboarded','Approved']);
    assert.equal(done.events[1].note,'Walkthrough completed.');
    assert.equal((await request(queue+'?q='+suffix+'&status=New',{token:platform})).rows.length,0);
    for(let i=0;i<8;i++)await post(publicPath,undefined,application,202);
    await post(publicPath,undefined,application,429);
  });

  await post('/login', undefined, { portal: 'platform', login: adminLogin, password }, 401);
  await t.test('Remembered login is cookie-bound, portal-scoped and revocable',async()=>{
    const call=(path,options={})=>fetch(base+'/api/hk'+path,options);
    const response=await call('/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({portal:'workspace',login:adminLogin,password,remember:true})});
    assert.equal(response.status,200);
    const cookie=response.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Strict/);assert.match(cookie,/Max-Age=2592000/);
    const session=await response.json();assert.match(session.token,/^cookie:workspace:[a-f0-9]{32}$/);
    const headers={Cookie:cookie.split(';')[0],Origin:origin,'X-Estate-Context':session.token};
    assert.equal((await call('/me',{headers:{Cookie:headers.Cookie}})).status,401);
    assert.equal((await call('/me',{headers:{...headers,'Sec-Fetch-Site':'cross-site'}})).status,403);
    assert.equal((await call('/me',{headers})).status,200);
    const restored=await call('/browser-session',{headers:{...headers,'X-Estate-Context':'cookie:workspace:restore'}});
    assert.deepEqual(await restored.json(),session);
    assert.equal((await call('/browser-session',{headers:{...headers,'X-Estate-Context':'cookie:platform:restore'}})).status,204);
    assert.equal((await call('/logout',{method:'POST',headers})).status,204);
    assert.equal((await call('/me',{headers})).status,401);
  });
  const outsider = await login(otherWorkspace, otherLogin);
  assert.equal((await request('/me', { token: admin })).workspace, workspace);
  assert.equal((await request('/me', { token: outsider })).workspace, otherWorkspace);
  await request('/organizations', { token: admin, status: 403 });
  await request('/leases', { token: platform, status: 403 });
  const property = await post('/properties', admin, { name: 'North Court', address: 'Main Street' });
  const withDefaults = await post('/properties', admin, { name: 'West Court', address: '', dueDay: 15, paymentInstructions: 'Pay in the office' });
  const defaults = (await request('/properties?q=West', { token: admin })).rows[0];
  assert.equal(defaults.id, withDefaults.id);
  assert.equal(defaults.dueDay, 15);
  assert.equal(defaults.paymentInstructions, 'Pay in the office');
  const path = '/properties/' + property.id + '/units';
  const a = await post(path, admin, { label: 'A' });
  const b = await post(path, admin, { label: 'B' });
  await post(path, outsider, { label: 'Stray' }, 404);
  const makeLease = (unit, resident) => ({ unitId: unit.id, propertyId: property.id, resident, start: '2025-01', amount: 100000 });
  const alice = await post('/leases', admin, makeLease(a, 'Alice'));
  const bob = await post('/leases', admin, makeLease(b, 'Bob'));
  await post('/leases', admin, makeLease(a, 'Duplicate'), 409);
  const prefix = '/leases/' + alice.id;
  await request(prefix + '/ledger?month=' + month, { token: outsider, status: 404 });
  await request('/leases?sort=invalid', { token: outsider }).then(page => assert.equal(page.rows.length, 0));

  const resident = await post('/users', admin, { role: 'resident', login: 'alice-' + suffix, name: 'Alice', leaseId: alice.id });
  await post('/users', admin, { role: 'manager', login: 'staff@example.test', name: 'Staff', permissions: [] }, 422);
  const manager = await post('/users', admin, { role: 'manager', login: 'staff-' + suffix, name: 'Staff', permissions: ['billing'] });
  await activate(resident.code);
  await activate(manager.code);
  const aliceToken = await login(workspace, 'alice-' + suffix);
  const staff = await login(workspace, 'staff-' + suffix);
  await request('/dashboard?year=2025', {status:401});
  await request('/dashboard?year=2025', {token:platform,status:403});
  await request('/dashboard?year=twenty', {token:staff,status:422});
  await request('/dashboard?year=2099', {token:aliceToken,status:422});
  const reportPath='/dashboard?year=2025';
  await request('/owner-history',{token:admin,status:404});
  await t.test('Owner entries stay private and separate from tenant charges', async () => {
    const path='/owner-expenses';
    for (const token of [staff,aliceToken,platform]) await request(path,{token,status:403});
    const input={propertyId:property.id,unitId:a.id,date:'2025-02-01',monthOnly:true,category:'Maintenance',
      description:'Gate repair',amount:260000,review:'Confirm receipt'};
    const record=await post(path,admin,input,201,randomUUID());
    const listed=await request(path+'?review=open&q=gate',{token:admin});
    assert.equal(listed.summary[0].total,input.amount);
    assert.equal(listed.rows[0].id,record.id);
    assert.deepEqual((await request(path,{token:outsider})).rows,[]);
    const edit={...input,version:1,review:''};
    await request(path+'/'+record.id,{token:outsider,method:'PATCH',body:edit,key:randomUUID(),status:404});
    await request(path+'/'+record.id,{token:admin,method:'PATCH',body:edit,key:randomUUID(),status:200});
    await request(path+'/'+record.id,{token:admin,method:'PATCH',body:edit,key:randomUUID(),status:409});
    assert.deepEqual((await request(path+'?review=open',{token:admin})).rows,[]);
    assert.equal((await request(path+'/'+record.id+'/history',{token:admin})).length,2);
  });
  const privateReport=await request(reportPath,{token:aliceToken});
  assert.deepEqual(privateReport.leases.map(l=>l.id),[alice.id]);
  assert.deepEqual(privateReport.units.map(u=>u.id),[a.id]);
  assert.ok(privateReport.rows.length);
  assert.ok(privateReport.rows.every(r=>r.lease===alice.id));
  const reportFebruary=privateReport.rows.find(r=>r.month===month);
  const bill=(await request(prefix+'/ledger?month='+month,{token:aliceToken})).current;
  assert.deepEqual([reportFebruary.rent,reportFebruary.charges,reportFebruary.paid,reportFebruary.balance],[100000,bill.charges,bill.paid,-bill.balance]);
  await t.test('workspace exports include only authorized business records',async () => {
    await request('/workspace-export?scope=all',{token:aliceToken,status:403});
    await request('/workspace-export/catalog',{token:staff,status:403});
    await request('/workspace-export?scope=sessions',{token:admin,status:422});
    const response=await fetch(base+'/api/hk/workspace-export?scope=all',{headers:{Authorization:'Bearer '+admin}});
    assert.equal(response.status,200);
    const dir=await mkdtemp(join(tmpdir(),'estate-export-test-'));
    try {
      const path=join(dir,'all.zip');
      await writeFile(path,Buffer.from(await response.arrayBuffer()));
      const tables=execFileSync('unzip',['-Z1',path],{encoding:'utf8'});
      assert.match(tables,/users\.csv/);
      assert.doesNotMatch(tables,/sessions|invitations|write_requests/);
      const users=execFileSync('unzip',['-p',path,'users.csv'],{encoding:'utf8'});
      assert.ok(users.includes(adminLogin));
      assert.ok(!users.includes(otherLogin));
      assert.doesNotMatch(users,/password_hash|argon2/);
    } finally {await rm(dir,{recursive:true,force:true});}
  });
  const staffReport=await request(reportPath,{token:staff});
  assert.equal(staffReport.units.length,2);
  assert.ok(staffReport.rows.every(r=>r.held===null));
  assert.deepEqual(staffReport.depositEvents,[]);
  await request('/users/'+manager.id,{method:'PATCH',token:admin,body:{active:true,permissions:['billing','deposits']},status:204,key:randomUUID()});
  const allowedDeposits=await request(reportPath,{token:staff});
  assert.equal(allowedDeposits.depositsVisible,true);
  assert.ok(allowedDeposits.rows.every(r=>r.held!==null));
  await request('/users/'+manager.id,{method:'PATCH',token:admin,body:{active:true,permissions:['billing']},status:204,key:randomUUID()});
  assert.deepEqual((await request(reportPath,{token:outsider})).rows,[]);
  await request(reportPath+'&lease='+bob.id,{token:aliceToken,status:422});
  await request('/leases', { token: aliceToken, status: 403 });
  await request('/leases/' + bob.id + '/ledger?month=' + month, { token: aliceToken, status: 404 });
  await request('/leases/' + bob.id + '/invoice?month=' + month, { token: aliceToken, status: 404 });

  const patch = (path, token, body, status=204) => request(path,{token,body,status,method:'PATCH'});
  const put = (path, token, body, status=204) => request(path,{token,body,status,method:'PUT'});
  await patch('/properties/' + property.id, outsider, {name:'Foreign',address:''},404);
  const propertyPath = '/properties/' + property.id;
  const ledgerPath = prefix + '/ledger?month=';
  const currentBill = await request(ledgerPath + month, { token: aliceToken });
  assert.equal(currentBill.dueDate, null);
  assert.equal(currentBill.paymentInstructions, '');
  const propertyUpdate = {name:'North Wing',address:'Street 2',dueDay:31,payableFrom:'First day of each month',paymentInstructions:'Pay by bank transfer.\nUse your unit as the reference.'};
  await patch(propertyPath, staff, propertyUpdate, 403);
  await patch(propertyPath, admin, {...propertyUpdate,dueDay:32}, 422);
  await patch(propertyPath, admin, propertyUpdate);
  await patch(propertyPath, admin, {name:'North Wing',address:'Street 2'});
  const february = await request(ledgerPath + month, { token: aliceToken });
  assert.equal(february.payableFrom, propertyUpdate.payableFrom);
  assert.equal(february.dueDate,'2025-02-28');
  assert.equal(february.overdue,true);
  assert.ok(february.statementMonths.includes('2025-03'));
  assert.equal(february.history[0].month,month);
  assert.ok(!february.history.some(row => row.month === '2025-03'));
  const future = '2090-02';
  await put(prefix+'/note', admin, {month:future,body:'Scheduled note',color:'#202c42'});
  assert.ok((await request(ledgerPath + month,{token:admin})).statementMonths.includes(future));
  assert.ok(!(await request(ledgerPath + month,{token:aliceToken})).statementMonths.includes(future));
  await request(ledgerPath + future,{token:aliceToken,status:404});
  await put(prefix+'/note', admin, {month:future,body:'',color:'#202c42'});
  assert.ok(!(await request(ledgerPath + month,{token:admin})).statementMonths.includes(future));
  assert.equal(february.paymentInstructions,propertyUpdate.paymentInstructions);
  assert.equal((await request(ledgerPath + '2028-02', {token:admin})).dueDate,'2028-02-29');
  assert.equal((await request(ledgerPath + '2025-03', {token:admin})).dueDate,'2025-03-31');
  assert.equal((await request('/properties', {token:admin})).rows[0].address,'Street 2');
  await patch('/units/' + a.id, admin, {label:'A1'});
  const details = {...makeLease(a,'Alice'), phone:'+92 300 0000000', cnic:'0000000000000'};
  await put(prefix + '/details', staff, details,403);
  await put(prefix + '/details', admin, {...details, cnic:'123'},422);
  await put(prefix + '/details', admin, { ...details, start:'2024-12', amount:125000 });
  const corrected = await request(prefix + '/ledger?month=2025-01', {token:admin});
  assert.equal(corrected.current.opening,-125000);
  assert.equal(corrected.current.charges,100000); // January retains its existing unit rate.
  await put(prefix + '/details', admin, details);
  const unitPath = '/units/' + a.id + '/leases';
  assert.equal((await request(unitPath,{token:admin})).rows[0].cnic,'00000-0000000-0');
  assert.equal((await request(unitPath,{token:staff})).rows[0].phone,null);
  await request(unitPath,{token:outsider,status:404});
  await put(prefix + '/note', staff, {month,body:'Keep this original note',color:'#324675'});
  await put(prefix + '/note', staff, {month:'2025-01',body:'Temporary',color:'#202020'});
  await put(prefix + '/note', staff, {month:'2025-01',body:'',color:'#202020'});
  assert.equal((await request(prefix+'/ledger?month=2025-01',{token:admin})).note,null);
  await put(prefix + '/note', staff, {month,body:'Invalid',color:'blue'},422);
  await put(prefix + '/note', outsider, {month,body:'Other',color:'#000000'},404);
  const newRule = { propertyId: property.id, title: 'Electricity', kind: 'variable', start: '2025-02',
    interval: 3, split: 'percentage', targets: [{ unitId: a.id, weight: 6250 }, { unitId: b.id, weight: 3750 }] };
  await post('/charges', admin, { ...newRule, targets: [{ unitId: a.id, weight: 6250 }] }, 422);
  const rule = await post('/charges', admin, newRule);
  const entry = '/charges/' + rule.id + '/entry';
  const invoice = prefix + '/invoice?month=' + month;
  const ledger = prefix + '/ledger?month=' + month;
  assert.equal((await request('/charges?mode=variable&month=' + month, { token: staff })).rows[0].id, rule.id);
  const pendingPdf = await post(invoice, admin, undefined, 200);
  await post(prefix + '/invoice?month=2025-03', admin, undefined, 200);
  const pendingVersions = (await request('/audit', { token: admin })).rows.filter(row => row.action === 'invoice.issued');
  assert.deepEqual(pendingVersions.map(row => [row.details.month, row.details.provisional]),
    [['2025-03', true], [month, true]]);
  const pendingArchive = '/documents/' + pendingVersions[1].details.documentId;
  assert.equal((await request(ledger, { token: admin })).current.charges, 100000);
  await request(entry, { token: staff, method: 'PUT', body: { month: '2025-03', amount: 10001 }, status: 422 });
  await request(entry, { token: staff, method: 'PUT', body: { month, amount: 10001, reading: '314' }, status: 204 });
  await request(invoice, { token: staff, status: 403 });
  let data = await request(ledger, { token: aliceToken });
  assert.equal(data.current.opening, -100000);
  assert.equal(data.current.charges, 106251);
  assert.equal(data.current.balance, -206251);
  const firstPdf = await post(invoice, aliceToken, undefined, 200);
  assert.notDeepEqual(firstPdf, pendingPdf);
  assert.deepEqual(await request(pendingArchive, { token: admin }), pendingPdf);

  assert.deepEqual(data.note,{body:'Keep this original note',color:'#324675'});
  const archive = (await request('/audit',{token:admin})).rows.find(row => row.action==='invoice.issued');
  assert.equal(archive.details.provisional, false);
  const archivePath = '/documents/' + archive.details.documentId;
  await request(archivePath,{token:outsider,status:404});
  await request(archivePath,{token:staff,status:403});
  await put(prefix+'/note',admin,{month,body:'A revised note',color:'#594182'});
  assert.equal((await request(prefix+'/ledger?month=2025-03',{token:admin})).note,null);
  const expense = { month, items: [{ title: 'Repair', amount: 1000 }, { title: 'Supplies', amount: 500 }] };
  const retryKey = randomUUID();
  const [saved, retried] = await Promise.all([
    post(prefix + '/expenses', staff, expense, 201, retryKey), post(prefix + '/expenses', staff, expense, 201, retryKey),
  ]);
  assert.deepEqual(saved, retried);
  await post(prefix + '/expenses', staff, { ...expense, items: expense.items.slice(1) }, 409, retryKey);
  const secondPdf = await request(invoice, { token: aliceToken });
  assert.notDeepEqual(firstPdf, secondPdf);
  await patch(propertyPath, admin, {...propertyUpdate,dueDay:null,paymentInstructions:'   '});
  assert.deepEqual(await request(archivePath,{token:admin}),firstPdf);
  const cleared = await request(ledger, {token:aliceToken});
  assert.equal(cleared.dueDate,null);
  assert.equal(cleared.overdue,false);
  assert.equal(cleared.paymentInstructions,'');
  const otherProperty = (await request('/properties?q=West', {token:admin})).rows[0];
  assert.equal(otherProperty.dueDay,15);
  assert.equal(otherProperty.paymentInstructions,'Pay in the office');
  data = await request(ledger, { token: aliceToken });
  assert.equal(data.current.charges, 107751);

  const payment = { month, amount: 225000, receivedOn: '2025-02-05', note: 'Transfer' };
  await post(prefix + '/payment', staff, payment, 403, randomUUID());
  await post(prefix + '/payment', admin, { ...payment, amount: -1 }, 422, randomUUID());
  await patch(propertyPath, admin, {...propertyUpdate,dueDay:15});
  await post(prefix + '/payment', admin, {...payment,month:'2025-01',amount:100000}, 201, randomUUID());
  assert.equal((await request(ledgerPath+'2025-01',{token:admin})).current.paid,0);
  assert.equal((await request('/units/'+a.id+'/bill-lease?month='+month,{token:admin})).id,alice.id);
  await request('/units/'+a.id+'/bill-lease?month='+month,{token:aliceToken,status:403});
  await request('/units/'+a.id+'/rent',{token:outsider,status:404});

  const paidPartly = await request(ledger,{token:aliceToken});
  assert.equal(paidPartly.current.paid,100000);
  assert.equal(paidPartly.overdue,true);
  await post(prefix + '/payment', admin, {...payment,amount:125000}, 201, randomUUID());
  await post(prefix + '/adjustment', admin, { month, amount: 2751, note: 'Credit correction' }, 201, randomUUID());
  data = await request(ledger, { token: aliceToken });
  assert.equal(data.current.balance, 20000);
  assert.equal(data.overdue,false);
  data = await request(prefix + '/ledger?month=2025-03', { token: admin });
  assert.equal(data.current.opening, 20000);
  assert.equal(data.current.balance, -80000);
  const leaseRule = { propertyId: property.id, title: 'Resident service', kind: 'fixed', amount: 300,
    interval: 1, start: month, split: 'equal', targets: [{ unitId: a.id, leaseId: alice.id, weight: 1 }] };
  await post('/charges', admin, { ...leaseRule, targets: [{ unitId: b.id, leaseId: alice.id, weight: 1 }] }, 422);
  await post('/charges', admin, leaseRule);
  data = await request(ledger, { token: aliceToken });
  assert.ok(data.current.items.some(item => item.title === leaseRule.title && item.amount === 300));
  await request(prefix, { token: admin, method: 'PATCH', body: { end: month }, status: 204 });
  const replacement = await post('/leases', admin, { ...makeLease(a, 'New resident'), start: '2025-03' });
  await put(prefix + '/details', admin, {...details,end:'2025-03'},409);
  data = await request('/leases/' + replacement.id + '/ledger?month=2025-03', { token: admin });
  assert.ok(!data.current.items.some(item => item.title === leaseRule.title));
  const audit = await request('/audit', { token: admin });
  assert.equal(audit.rows.filter(event => event.action === 'expenses.added').length, 1);
  assert.ok(audit.rows.some(event => event.action === 'ledger.adjustment'));

  await t.test('shared supplier bills post once, reconcile independently and credit the actual payer in the payment month',async()=>{
    const vacant=await post(path,admin,{label:'Vacant C'});
    const body={propertyId:property.id,month,title:'Combined utility',total:1200000,parts:[
      {method:'equal',label:'Service fee',amount:300000,targets:[a,b,vacant].map(u=>({unit:u.id,weight:1}))},
      {method:'meter',label:'Consumption',amount:900000,meters:[
        {id:a.id,parent:null,label:'Main',opening:1000,closing:1900,targets:[{unit:'property',weight:1}]},
        {id:b.id,parent:a.id,label:'Shared wing',split:'percent',opening:3000,closing:3600,targets:[{unit:a.id,weight:6000},{unit:b.id,weight:4000}]},
      ]},
    ]};
    const check=async(payload,token=staff)=>post('/shared-bills/preview',token,payload,200);
    const preview=await check(body);
    assert.equal(preview.shares.reduce((sum,r)=>sum+r.amount,0),body.total);
    assert.ok(preview.shares.find(r=>r.unit===vacant.id).recipient.includes('Vacant'));
    await post('/shared-bills/preview',outsider,body,404);
    await post('/shared-bills/preview',aliceToken,body,403);
    await post('/shared-bills',staff,{...body,confirmation:'0'.repeat(64)},409,randomUUID());
    const before=(await request(ledger,{token:admin})).current;
    const saveKey=randomUUID();
    const payload={...body,confirmation:preview.confirmation};
    const shared=await post('/shared-bills',staff,payload,201,saveKey);
    assert.deepEqual(await post('/shared-bills',staff,payload,201,saveKey),shared);
    const billPath='/shared-bills/'+shared.id;
    await request(billPath,{token:outsider,status:404});
    await request(billPath,{token:aliceToken,status:403});
    assert.equal((await request(ledger,{token:aliceToken})).current.charges-before.charges,460000);
    const issued=await post(invoice,admin,undefined,200);
    const archive=(await request('/audit',{token:admin})).rows.find(r=>r.action==='invoice.issued');
    const payPath=billPath+'/payments';
    const pay={payer:'tenant',leaseId:alice.id,paidOn:'2025-03-01',amount:700000};
    await post(payPath,staff,pay,403,randomUUID());
    await post(payPath,outsider,pay,404,randomUUID());
    const paymentKey=randomUUID();
    const [one,two]=await Promise.all([post(payPath,admin,pay,201,paymentKey),post(payPath,admin,pay,201,paymentKey)]);
    assert.equal(one.id,two.id);
    assert.equal((await request(ledger,{token:aliceToken})).current.supplierCredits,0);
    const march=await request(prefix+'/ledger?month=2025-03',{token:aliceToken});
    assert.equal(march.current.supplierCredits,700000);
    assert.equal(march.current.paid,0);
    assert.equal((await request('/leases/'+replacement.id+'/ledger?month=2025-03',{token:admin})).current.supplierCredits,0);
    const managerPay=await post(payPath,admin,{payer:'manager',amount:200000,paidOn:'2025-02-10'},201,randomUUID());
    await post(payPath,admin,{...pay,leaseId:bob.id,amount:300000},201,randomUUID());
    await post(payPath,admin,{...pay,amount:1},422,randomUUID());
    assert.equal((await request(billPath,{token:admin})).paid,body.total);
    await post('/supplier-payments/'+managerPay.id+'/reverse',admin,{reason:'Incorrect receipt'},201,randomUUID());
    assert.equal((await request(billPath,{token:admin})).paid,1000000);
    await post(payPath,admin,{payer:'landlord',amount:100000,paidOn:'2025-03-02'},201,randomUUID());
    const revised={...body,total:1300000,parts:body.parts.map((p,i)=>i?{...p,amount:p.amount+100000}:p)};
    const update={...revised,confirmation:(await check(revised)).confirmation,version:1};
    await request(billPath,{method:'PUT',token:staff,body:update,key:randomUUID()});
    await request(billPath,{method:'PUT',token:staff,body:update,key:randomUUID(),status:409});
    assert.equal((await request(billPath,{token:admin})).version,2);
    assert.deepEqual(await request('/documents/'+archive.details.documentId,{token:admin}),issued);
    assert.notDeepEqual(await post(invoice,admin,undefined,200),issued);
    const next={...body,month:'2025-03'};
    assert.equal((await check(next)).shares.find(s=>s.unit===a.id).lease,replacement.id);
    await patch(prefix,admin,{end:'2025-01'},409);
    await post(billPath+'/cancel',admin,{version:2,reason:'Duplicate record'},409,randomUUID());
    const setups='/shared-bills/setups?month=2025-03';
    assert.equal((await request(setups,{token:staff})).rows[0].id,shared.id);
    await request(setups,{token:aliceToken,status:403});
    const repeated={...next,confirmation:(await check(next)).confirmation,reuseFrom:shared.id};
    const copy=await post('/shared-bills',staff,repeated,201,randomUUID());
    assert.equal((await request(setups,{token:staff})).rows.length,0);
    await post('/shared-bills',staff,repeated,409,randomUUID());
    await post('/shared-bills/'+copy.id+'/cancel',staff,{version:1,reason:'Duplicate record'},201,randomUUID());
    assert.deepEqual((await request('/shared-bills/'+copy.id,{token:admin})).shares,[]);
    await post('/shared-bills/'+copy.id+'/payments',admin,pay,409,randomUUID());
    await post('/shared-bills',staff,repeated,201,randomUUID());
  });

  await t.test('monthly utilities, turnover, deposits, refunds, identity access and collections',async()=>{
    const prop=await post('/properties',admin,{name:'Maple House',address:'Test Road',dueDay:5});
    const unit=await post('/properties/'+prop.id+'/units',admin,{label:'Apartment 1',floor:'First floor'});
    const account=await post('/leases',admin,{unitId:unit.id,propertyId:prop.id,resident:'Former resident',start:'2025-01',moveIn:'2025-01-10',amount:100000,depositAgreed:200000});
    const path='/leases/'+account.id;
    const dep=path+'/deposit';
    await post(dep,staff,{kind:'received',amount:150000,on:'2025-01-10'},403,randomUUID());
    await post(dep,admin,{kind:'received',amount:150000,on:'2025-01-10'},201,randomUUID());
    await post(dep,admin,{kind:'returned',amount:150001,on:'2025-02-10'},422,randomUUID());
    await post(dep,admin,{kind:'returned',amount:40000,on:'2025-02-10'},201,randomUUID());
    assert.equal((await request(dep,{token:admin})).events.length,2);
    const pdf=await post(path+'/invoice?month=2025-01',admin,undefined,200);
    await post(dep,admin,{kind:'increased',amount:100000,on:'2025-02-09'},201,randomUUID());
    await post(dep,admin,{kind:'deducted',amount:12000,on:'2025-02-10'},422,randomUUID());
    await post(dep,admin,{kind:'deducted',amount:12000,on:'2025-02-10',note:'Lock replacement'},201,randomUUID());
    const register=await request(dep,{token:admin});
    assert.equal(register.agreed,300000);
    assert.equal(register.increases.length,1);
    assert.equal(register.events.length,3);
    await request(dep,{token:aliceToken,status:404});
    const occupancy=await request('/properties/'+prop.id+'/occupancies?q=former',{token:admin});
    assert.equal(occupancy.rows[0].arrival,'2025-01-10');
    assert.equal((await request('/properties/'+prop.id+'/occupancies',{token:outsider})).rows.length,0);
    const docs=await request('/audit?show=documents&q=Former',{token:admin});
    assert.ok(docs.rows.length && docs.rows.every(e=>e.action==='invoice.issued'));
    const agreement=path+'/agreements/agreement';
    const uploadAgreement=await fetch(base+'/api/hk'+agreement,{method:'PUT',headers:{Authorization:'Bearer '+admin,'Content-Type':'application/pdf'},body:pdf});
    assert.equal(uploadAgreement.status,204);
    await request(agreement,{token:admin});
    await request(agreement,{token:aliceToken,status:403});
    await request(agreement,{token:outsider,status:404});
    const file=path+'/cnic/document';
    async function upload(token,data,type='application/pdf'){
      return fetch(base+'/api/hk'+file,{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':type},body:data});
    }
    assert.equal((await upload(staff,pdf)).status,403);
    assert.equal((await upload(outsider,pdf)).status,404);
    assert.equal((await upload(admin,Buffer.from('unrecognized'))).status,422);
    const sampleImage = await (await import('node:fs/promises')).readFile(new URL('../assets/brand-mark.png', import.meta.url));
    assert.equal((await upload(admin,sampleImage,'image/jpeg')).status,422);
    assert.equal((await upload(admin,sampleImage,'image/png')).status,204);
    const imageCopy=await fetch(base+'/api/hk'+file,{headers:{Authorization:'Bearer '+admin}});
    assert.equal(imageCopy.headers.get('content-type'),'image/jpeg');
    assert.equal(Buffer.from(await imageCopy.arrayBuffer()).subarray(0,3).toString('hex'),'ffd8ff');
    assert.equal((await upload(admin,pdf)).status,204);
    await request(file,{token:staff,status:403});
    const savedCopy=await request(file,{token:admin});assert.notDeepEqual(savedCopy,pdf);
    await request(file,{method:'DELETE',token:admin,status:204});
    await request(file,{token:admin,status:404});
    await post('/charges',admin,{propertyId:prop.id,title:'Monthly rebate',kind:'fixed',credit:true,amount:5000,interval:1,start:'2025-01',split:'equal',targets:[{unitId:unit.id,weight:1}]});
    await post(path+'/expenses',admin,{month:'2025-01',items:[{title:'Refund due',credit:true,amount:10000}]},201,randomUUID());
    const meter={id:randomUUID(),label:'Motor',parent:null,opening:1000,closing:2000,targets:[{unit:unit.id,weight:1}]};
    const bill={propertyId:prop.id,month:'2025-01',title:'Pump electricity',total:20000,parts:[{method:'meter',label:'Motor',amount:20000,meters:[meter]}]};
    async function checked(payload){return {...payload,confirmation:(await post('/shared-bills/preview',admin,payload,200)).confirmation};}
    const rule=await post('/utility-templates',admin,{propertyId:prop.id,start:bill.month,title:bill.title,occupiedOnly:true,parts:[{method:'meter',label:'Motor',meters:[{...meter,split:'equal'}]}]},201,randomUUID());
    const firstDue=(await request('/utility-rules?month=2025-01&view=due',{token:staff})).rows.find(r=>r.ruleId===rule.id);
    assert.equal(firstDue.fresh,true);
    const setup=await request('/utility-templates/'+rule.id,{token:staff});assert.equal(setup.title,bill.title);
    const first=await post('/shared-bills',staff,{...await checked(bill),ruleId:rule.id},201,randomUUID());
    assert.ok((await request('/utility-rules?month=2025-02&view=due',{token:staff})).rows.some(r=>r.id===first.id));
    const jan=(await request(path+'/ledger?month=2025-01',{token:admin}));
    assert.equal(jan.current.balance,-155000);
    assert.equal(jan.stamp.label,'Partially paid');
    const feb=await request(path+'/ledger?month=2025-02',{token:admin});
    assert.ok(feb.current.missing.includes(bill.title));
    await post(path+'/payment',admin,{month:'2025-01',receivedOn:'2025-01-22',amount:85000,method:'Bank'},201,randomUUID());
    const collection='/collections?month=2025-01&property='+prop.id+'&status=partial&overdue=yes';
    const filtered=await request(collection,{token:admin});
    assert.equal(filtered.count,1);
    assert.equal(filtered.totalDue,70000);
    assert.equal((await request(collection,{token:outsider})).count,0);
    await request(collection,{token:aliceToken,status:403});
    await patch(path,admin,{end:'2025-01',moveOut:'2025-02-05',utilities:'incoming'});
    assert.equal((await request(collection,{token:admin})).count,0);
    for (const scope of ['all','former']) {
      const former=await request(collection+'&tenancy='+scope,{token:admin});
      assert.equal(former.count,1);
      assert.equal(former.totalDue,70000);
    }
    const next={...bill,month:'2025-02',reuseFrom:first.id};
    const later=await post('/shared-bills',staff,await checked(next),201,randomUUID());
    assert.match((await request('/shared-bills/'+later.id,{token:admin})).shares[0].recipient,/incoming/);
    const newLease=await post('/leases',admin,{unitId:unit.id,propertyId:prop.id,resident:'Incoming resident',start:'2025-03',moveIn:'2025-02-06',amount:120000});
    const march=await request('/leases/'+newLease.id+'/ledger?month=2025-03',{token:admin});
    assert.equal(march.current.opening,0);
    assert.equal(march.current.charges,135000);
    assert.equal((await request(path+'/ledger?month=2025-02',{token:admin})).current.balance,-170000);
    await put('/shared-bills/'+later.id+'/schedule',admin,{end:'2025-02'});
    assert.ok(!(await request('/utility-rules?month=2025-03&view=due',{token:staff})).rows.some(r=>r.id===later.id));
  });

  await t.test('walkthrough scopes, settlement replay and private document versions', async () => {
    const property=await post('/properties',admin,{name:'Review Court',address:''});
    const unit=await post('/properties/'+property.id+'/units',admin,{label:'Review 101'});
    const lease=await post('/leases',admin,{propertyId:property.id,unitId:unit.id,resident:'Review Resident',start:'2025-01',amount:10000});
    const rule={propertyId:property.id,property:property.id,start:'2025-01',title:'Review water',provider:'Water Board',parts:[{label:'Water',method:'equal',targets:[{unit:unit.id,weight:1}]}],occupiedOnly:false,payer:'tenant',payerLease:lease.id};
    const {id}=await post('/utility-templates',admin,rule,201,randomUUID());
    const setup=await request('/utility-templates/'+id+'?month=2025-01',{token:admin});
    assert.deepEqual([setup.payer,setup.payerLease,setup.provider],['tenant',lease.id,'Water Board']);
    const scoped='&property='+property.id+'&unit='+unit.id+'&tenant=Review%20Resident';
    assert.equal((await request('/utility-rules?month=2025-01'+scoped,{token:admin})).rows.length,1);
    const before=await request('/leases/'+lease.id+'/ledger?month=2025-01',{token:admin});
    assert.equal(before.current.awaiting[0].id,id);
    const body={...rule,month:'2025-01',total:8000,parts:[{...rule.parts[0],amount:8000}]};
    const preview=await post('/shared-bills/preview',admin,body,200);
    const paidOn='2025-01-10';
    const payload={...body,confirmation:preview.confirmation,ruleId:id,payments:[{payer:'landlord',amount:3000,paidOn},{payer:'tenant',leaseId:lease.id,amount:5000,paidOn}]};
    await post('/shared-bills',staff,payload,403,randomUUID());
    await post('/shared-bills',admin,{...payload,payments:[...payload.payments,{payer:'manager',amount:1,paidOn}]},422,randomUUID());
    const key=randomUUID(), bill=await post('/shared-bills',admin,payload,201,key);
    assert.deepEqual(await post('/shared-bills',admin,payload,201,key),bill);
    const rows=await request('/shared-bills?month=2025-01'+scoped,{token:admin});
    assert.equal(rows.rows[0].filteredShare,8000);assert.equal(rows.rows[0].paid,8000);
    assert.equal((await request('/shared-bills?tenant=someone-else&property='+property.id,{token:admin})).rows.length,0);
    const after=await request('/leases/'+lease.id+'/ledger?month=2025-01',{token:admin});
    assert.deepEqual(after.current.awaiting,[]);assert.equal(after.current.supplierCredits,5000);
    const dep='/leases/'+lease.id+'/deposit';
    await post(dep,admin,{kind:'increased',amount:500,on:'2025-01-05'},201,randomUUID());
    const audited=await request('/audit?tenant=Review%20Resident&action=deposit',{token:admin});
    assert.ok(audited.rows.some(r=>r.details.lease===lease.id));
    assert.equal((await request('/leases?place=Review%20Court&flat=101&tenant=Review',{token:admin})).rows[0].id,lease.id);
    const path='/leases/'+lease.id+'/agreements';
    const png=await (await import('node:fs/promises')).readFile(new URL('../assets/brand-mark.png',import.meta.url));
    async function upload(mode,until){
      const resp=await fetch(base+'/api/hk'+path+'/agreement?mode='+mode+'&from=2025-01-01&until='+until+'&days=30',{method:'PUT',headers:{Authorization:'Bearer '+admin,'Content-Type':'image/png'},body:png});
      assert.equal(resp.status,204);
    }
    await upload('update','2025-04-30'); await upload('update','2025-05-31');await upload('replace','2025-06-30');
    const versions=await request(path,{token:admin});assert.equal(versions.length,2);
    assert.deepEqual(versions.map(v=>v.valid_until),['2025-06-30','2025-04-30']);
    const old=path+'/agreement?version='+versions[1].version;
    await request(old,{token:admin});await request(old,{token:outsider,status:404});await request(old,{token:staff,status:403});
    const reminders=await request('/properties/'+property.id+'/renewals',{token:admin});assert.equal(reminders.rows[0].expired,true);
  });
  await t.test('former occupancy is scoped to a unit and ordered by departure; audit years are workspace-scoped',async()=>{
    const prop=await post('/properties',admin,{name:'History test court',address:''});
    const a=await post('/properties/'+prop.id+'/units',admin,{label:'A'});
    const b=await post('/properties/'+prop.id+'/units',admin,{label:'B'});
    const stay=(unit,resident,start,extras={})=>post('/leases',admin,{propertyId:prop.id,unitId:unit.id,resident,start,amount:10000,...extras});
    await stay(a,'Earlier tenant','2020-01',{end:'2020-06'});
    await stay(a,'Later tenant','2020-07',{end:'2020-12',moveOut:'2021-01-05'});
    await stay(a,'Current tenant','2021-02');
    await stay(b,'Other former tenant','2019-01',{end:'2020-04'});
    const history='/properties/'+prop.id+'/occupancies?scope=former&unit='+a.id;
    assert.deepEqual((await request(history,{token:admin})).rows.map(r=>r.resident),['Later tenant','Earlier tenant']);
    assert.deepEqual((await request(history,{token:outsider})).rows,[]);
    const current=(await pool.query("SELECT extract(year FROM now() AT TIME ZONE 'Asia/Karachi')::int AS year")).rows[0].year;
    await pool.query("INSERT INTO hisaab_kitaab.audit_events(org_id,actor_id,action,details,created_at) SELECT org_id,id,'test.historical','{}','2002-12-31 20:00:00+00' FROM hisaab_kitaab.users WHERE login=$1",[adminLogin]);
    assert.deepEqual(await request('/audit/years',{token:admin}),[current,2003]);
    assert.ok(!(await request('/audit/years',{token:outsider})).includes(2003));
    await request('/audit/years',{token:staff,status:403});
  });

  await t.test('departure choices route only new charges and monthly split revisions remain effective-dated', async () => {
    const property = await post('/properties', admin, {name:'Handover checks',address:''});
    const targets = [];
    const accounts = [];
    for (const recipient of ['outgoing','property']) {
      const unit = await post('/properties/' + property.id + '/units', admin, {label:recipient});
      const lease = await post('/leases', admin, {
        propertyId:property.id,unitId:unit.id,resident:recipient,start:'2025-01',amount:10000,moveIn:'2025-01-01',
      });
      await patch('/leases/' + lease.id, admin, {end:'2025-01',moveOut:'2025-02-03',utilities:recipient});
      targets.push({unit:unit.id,weight:1});
      accounts.push(lease.id);
    }
    const split = {label:'Lighting',method:'equal',targets};
    const settings = {propertyId:property.id,start:'2025-02',title:'Lighting',parts:[split],occupiedOnly:true};
    const rule = await post('/utility-templates',admin,settings,201,randomUUID());
    const feb = {propertyId:property.id,month:'2025-02',title:'Lighting',total:6000,
      parts:[{...split,amount:6000}],occupiedOnly:true};
    const preview = await post('/shared-bills/preview',admin,feb,200);
    const posted = await post('/shared-bills',admin,{...feb,ruleId:rule.id,confirmation:preview.confirmation},201,randomUUID());
    const shares = (await request('/shared-bills/'+posted.id,{token:admin})).shares;
    assert.equal(shares.reduce((sum,row)=>sum+row.amount,0),6000);
    for (const [index,id] of accounts.entries()) {
      const jan = await request('/leases/'+id+'/ledger?month=2025-01',{token:admin});
      assert.equal(jan.current.charges,index===0 ? 13000 : 10000);
    }
    const path = '/utility-templates/'+rule.id;
    const revise = {...settings,start:'2025-03',title:'Outdoor lighting',parts:[{...split,targets:[targets[1]]}]};
    await request(path,{method:'PUT',token:admin,body:{...revise,start:'2025-02'},status:409,key:randomUUID()});
    await request(path,{method:'PUT',token:admin,body:revise,key:randomUUID()});
    assert.equal((await request(path+'?month=2025-02',{token:admin})).title,'Lighting');
    const march = await request(path+'?month=2025-03',{token:admin});
    assert.equal(march.title,'Outdoor lighting');
    assert.deepEqual(march.parts[0].targets,[targets[1]]);
  });

  await t.test('combined supplier periods block overlapping bills and managed credits exclude privately settled usage',async()=>{
    const target={unit:a.id,weight:1};
    const meters=[{id:randomUUID(),label:'Private',parent:null,split:'equal',calculationOnly:true,targets:[],opening:0,closing:60000},
      {id:randomUUID(),label:'Pump',parent:null,split:'equal',targets:[target],opening:0,closing:40000}];
    const part={label:'Units',method:'meter',amount:700000,meters};
    const rule=await post('/utility-templates',admin,{propertyId:property.id,title:'Bulk electricity',start:'2026-01',occupiedOnly:false,parts:[part]},201,randomUUID());
    const bill={propertyId:property.id,title:'Bulk electricity',month:'2026-04',serviceStart:'2026-01',ruleId:rule.id,total:700000,parts:[part]};
    const confirm=async body=>({...body,confirmation:(await post('/shared-bills/preview',admin,body,200)).confirmation});
    const posted=await post('/shared-bills',admin,await confirm(bill),201,randomUUID());
    const detail=await request('/shared-bills/'+posted.id,{token:admin});
    assert.equal(detail.managedTotal,280000);
    await post('/shared-bills/'+posted.id+'/payments',admin,{amount:700000,paidOn:'2026-04-01',payer:'landlord'},422,randomUUID());
    await post('/shared-bills',admin,await confirm({...bill,month:'2026-02',serviceStart:'2026-02'}),409,randomUUID());
    assert.ok(!(await request('/utility-rules?view=due&month=2026-02',{token:admin})).rows.some(r=>r.ruleId===rule.id));
  });
  await t.test('Removing account access preserves the tenant ledger and historical actor', async () => {
    const path='/users/'+resident.id;
    const adminProfile=await request('/me',{token:admin});
    await request('/users/'+adminProfile.id,{token:admin,method:'DELETE',status:403});
    await request(path,{token:outsider,method:'DELETE',status:404});
    await request(path,{token:aliceToken,method:'DELETE',status:403});
    const before=await request('/leases/'+alice.id+'/ledger?month='+month,{token:admin});
    const fresh=await post(path+'/invite',admin,{});
    await request(path,{token:admin,method:'DELETE',status:204});
    await request('/me',{token:aliceToken,status:401});
    await post('/activate',undefined,{code:fresh.code,password,confirmPassword:password},400);
    await request(path,{token:admin,method:'PATCH',body:{active:true,permissions:[]},status:404});
    await post(path+'/invite',admin,{},404);
    assert.ok(!(await request('/users?q=alice',{token:admin})).rows.some(u=>u.id===resident.id));
    assert.deepEqual((await request('/leases/'+alice.id+'/ledger?month='+month,{token:admin})).current,before.current);
    assert.equal((await pool.query('SELECT name FROM hisaab_kitaab.users WHERE id=$1 AND deleted_at IS NOT NULL',[resident.id])).rowCount,1);
    assert.equal((await pool.query("SELECT id FROM hisaab_kitaab.audit_events WHERE action='user.deleted' AND details->>'id'=$1",[resident.id])).rowCount,1);
  });
  await request('/organizations/' + first.id, { token: platform, method: 'PATCH', body: { active: false }, status: 204 });
  await request('/me', { token: aliceToken, status: 401 });
  await request('/me', { token: outsider });
});
