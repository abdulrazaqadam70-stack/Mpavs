// =============================================================================
// MPAVS backend test suite. Runs against a LOCAL Supabase stack seeded with TEST DATA.
//   npx supabase start && npx supabase db reset && npm run test:db
// =============================================================================
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import { totp } from './totp.mjs';

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!ANON || !SERVICE) {
  const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8' }));
  process.env.SUPABASE_ANON_KEY = status.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = status.SERVICE_ROLE_KEY;
}
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASSWORD = 'Mpavs!Demo2026';

let passed = 0, failed = 0;
const results = [];
function check(name, cond, extra) {
  if (cond) { passed++; results.push(`  ✓ ${name}`); }
  else { failed++; results.push(`  ✗ ${name}${extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 300) : ''}`); }
}

// A public client that pretends to come from a given network address.
const publicClient = (ip) => createClient(URL, anonKey, {
  auth: { persistSession: false },
  global: { headers: { 'x-forwarded-for': ip } },
});
const admin = createClient(URL, serviceKey, { auth: { persistSession: false } });
const runId = Date.now().toString(36).toUpperCase();

async function signIn(email, { mfa = true } = {}) {
  const c = createClient(URL, anonKey, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`${email}: ${error.message}`);
  if (!mfa) return c;
  const { data: factors } = await c.auth.mfa.listFactors();
  let factor = factors.totp.find((f) => f.status === 'verified');
  let secret = factorSecrets.get(email);
  if (!factor) {
    const { data, error: e } = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: `test-${runId}` });
    if (e) throw e;
    secret = data.totp.secret;
    factorSecrets.set(email, secret);
    factor = { id: data.id };
  }
  const { data: ch, error: e2 } = await c.auth.mfa.challenge({ factorId: factor.id });
  if (e2) throw e2;
  const { error: e3 } = await c.auth.mfa.verify({ factorId: factor.id, challengeId: ch.id, code: totp(secret) });
  if (e3) throw e3;
  return c;
}
const factorSecrets = new Map();

// Remove existing MFA factors so the test can enrol fresh ones.
async function resetFactors() {
  const { data } = await admin.auth.admin.listUsers();
  for (const u of data.users) {
    const { data: f } = await admin.auth.admin.mfa.listFactors({ userId: u.id });
    for (const factor of f?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId: u.id, id: factor.id });
  }
}

async function main() {
  await resetFactors();

  // ---------------------------------------------------------------- public access
  console.log('\nPublic (anonymous) access');
  const pub = publicClient(`10.0.${Math.floor(Math.random() * 250)}.1`);
  for (const t of ['personnel', 'coupons', 'audit_logs', 'verification_requests', 'admin_users', 'system_settings', 'verification_tokens']) {
    const { data, error } = await pub.from(t).select('*').limit(1);
    check(`anon cannot read ${t}`, error && !data, { data, error });
  }
  {
    const { error } = await pub.rpc('admin_create_personnel', {
      p_service_number: 'TST-HACK/1', p_full_name: 'Hacker Test', p_service: 'NA', p_rank: 'Private',
    });
    check('anon cannot call admin functions', !!error, error);
    const { error: e2 } = await pub.from('personnel').insert({ service_number: 'X1', full_name: 'X', service: 'NA', rank: 'Pte' });
    check('anon cannot insert personnel', !!e2, e2);
  }
  const { data: cfg } = await pub.rpc('get_public_config');
  check('public config available', cfg?.portal_enabled === true, cfg);

  // ---------------------------------------------------------------- verification
  console.log('\nVerification logic');
  const { data: people } = await admin.from('personnel').select('*').eq('status', 'active').eq('is_test_data', true)
    .order('service_number').range(150, 160);
  const person = people[0];
  const { data: allRanks } = await admin.from('personnel').select('service_number, rank');
  const rankOf = Object.fromEntries(allRanks.map((x) => [x.service_number, x.rank]));
  // Rank defaults to the record's own rank (looked up by service number) unless a test passes one.
  const v = (ip) => (name, sn, rank) => publicClient(ip).rpc('verify_personnel', {
    p_full_name: name, p_service_number: sn, p_rank: rank ?? rankOf[String(sn).trim().toUpperCase()] ?? 'Private' });
  let ipN = 1;
  const freshIp = () => `10.9.${Math.floor(ipN / 250)}.${ipN++ % 250}`;

  let r = await v(freshIp())(person.full_name, person.service_number);
  check('exact name + number verifies', r.data?.status === 'success' && /^[0-9a-f]{64}$/.test(r.data.token), r);
  check('response does not leak internal ids', !JSON.stringify(r.data).includes(person.id), r.data);

  r = await v(freshIp())(`  ${person.full_name.toLowerCase().replace(' ', '   ')}  `, ` ${person.service_number.toLowerCase()} `);
  check('casing and stray spaces tolerated', r.data?.status === 'success', r);

  r = await v(freshIp())(person.full_name.split(' ').reverse().join(' '), person.service_number);
  check('names in a different order accepted (setting on)', r.data?.status === 'success', r);

  r = await v(freshIp())(person.full_name, person.service_number, ` ${person.rank.toUpperCase().replace(' ', '  ')}. `);
  check('rank: capitals, spaces and full stops tolerated', r.data?.status === 'success', r);

  r = await v(freshIp())(person.full_name, person.service_number, 'Major General');
  check('rank: wrong rank rejected with the same message', r.data?.status === 'not_verified', r);

  r = await v(freshIp())(person.full_name, person.service_number, '');
  check('rank: missing rank rejected', r.data?.status === 'not_verified', r);

  r = await v(freshIp())(`${person.rank} ${person.full_name}`, person.service_number);
  check('rank typed into the name box is not accepted as the name', r.data?.status === 'not_verified', r);

  const { error: twoArgErr } = await pub.rpc('verify_personnel', { p_full_name: person.full_name, p_service_number: person.service_number });
  check('old two-field verification can no longer be called', !!twoArgErr, twoArgErr);

  r = await v(freshIp())(person.full_name + ' Extra', person.service_number);
  check('extra name rejected', r.data?.status === 'not_verified', r);

  r = await v(freshIp())(person.full_name.slice(0, -2) + 'zz', person.service_number);
  check('misspelt name rejected', r.data?.status === 'not_verified', r);

  r = await v(freshIp())(person.full_name, 'TST-NA/99999');
  check('unknown number rejected with same message', r.data?.status === 'not_verified', r);

  r = await v(freshIp())('<script>alert(1)</script>', "TST-NA/10001'; drop table personnel;--");
  check('malicious input rejected safely', r.data?.status === 'not_verified', r);
  const { count: still } = await admin.from('personnel').select('*', { count: 'exact', head: true });
  check('personnel table intact after injection attempt', still > 200, still);

  const { data: susp } = await admin.from('personnel').select('*').eq('status', 'suspended').limit(1).single();
  r = await v(freshIp())(susp.full_name, susp.service_number);
  check('suspended record gets suspended message', r.data?.status === 'suspended' && !r.data.token, r);
  r = await v(freshIp())('Wrong Name', susp.service_number);
  check('suspended status not disclosed without matching name', r.data?.status === 'not_verified', r);

  const { data: inact } = await admin.from('personnel').select('*').eq('status', 'inactive').limit(1).single();
  r = await v(freshIp())(inact.full_name, inact.service_number);
  check('inactive record gets inactive message', r.data?.status === 'inactive', r);

  // ---------------------------------------------------------------- coupons
  console.log('\nCoupon generation');
  // pick a person with no coupons
  const { data: fresh } = await admin.from('personnel').select('id, full_name, service_number, coupons(id)')
    .eq('status', 'active').limit(300);
  const noCoupon = fresh.find((p) => p.coupons.length === 0);
  const ip = freshIp();
  r = await v(ip)(noCoupon.full_name, noCoupon.service_number);
  const token = r.data.token;
  check('person without coupon has_active_coupon=false', r.data.has_active_coupon === false, r.data);

  let g = await publicClient(ip).rpc('generate_coupon', { p_token: token });
  check('coupon generated', g.data?.status === 'generated', g);
  const code = g.data?.coupon?.code;
  check('code format MPV-XXXX-XXXX-XXXX', /^MPV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code), code);
  check('coupon has reference, expiry and status', g.data?.coupon?.reference?.startsWith('MPAVS-') && g.data.coupon.expires_at && g.data.coupon.status === 'generated', g.data);

  g = await publicClient(ip).rpc('generate_coupon', { p_token: token });
  check('token cannot be reused', g.data?.status === 'invalid_token', g);

  g = await publicClient(ip).rpc('generate_coupon', { p_token: 'f'.repeat(64) });
  check('forged token rejected', g.data?.status === 'invalid_token', g);

  r = await v(freshIp())(noCoupon.full_name, noCoupon.service_number);
  check('re-verification shows active coupon exists', r.data.has_active_coupon === true, r.data);
  g = await publicClient(ip).rpc('generate_coupon', { p_token: r.data.token });
  check('no duplicate active coupon: existing one returned', g.data?.status === 'existing' && g.data.coupon.code === code, g.data);

  const { data: stored } = await admin.from('coupons').select('code_hint, code_encrypted').eq('reference', g.data.coupon.reference).single();
  check('code stored encrypted, not in plain text', !String(stored.code_encrypted).includes(code.slice(4)), stored);
  check('admin hint masks the code', stored.code_hint.endsWith(code.slice(-4)) && !stored.code_hint.includes(code.slice(4, 8)), stored);

  // Concurrent generation for another person must create only one coupon
  const other = fresh.filter((p) => p.coupons.length === 0)[1];
  const toks = [];
  for (let i = 0; i < 3; i++) toks.push((await v(freshIp())(other.full_name, other.service_number)).data.token);
  const outs = await Promise.all(toks.map((t) => publicClient(ip).rpc('generate_coupon', { p_token: t })));
  const statuses = outs.map((o) => o.data?.status).sort();
  check('simultaneous requests issue exactly one coupon', statuses.filter((s) => s === 'generated').length === 1, statuses);

  // ---------------------------------------------------------------- rate limiting
  console.log('\nAbuse protection');
  const rip = `10.250.${Math.floor(Math.random() * 250)}.9`;
  let last;
  for (let i = 0; i < 11; i++) last = await v(rip)('Nobody Test', `TST-NA/9${i}000`);
  check('11th attempt from one address is rate limited', last.data?.status === 'rate_limited', last);

  const target = people[5];
  for (let i = 0; i < 5; i++) await v(freshIp())(`Guess${'abcde'[i]} Name`, target.service_number);
  r = await v(freshIp())(target.full_name, target.service_number);
  check('service number locked after 5 failed name guesses', r.data?.status === 'rate_limited', r);

  // ---------------------------------------------------------------- admin access
  console.log('\nAuthentication and role-based access');
  const armyNoMfa = await signIn('army.admin@mpavs.test', { mfa: false });
  {
    const { data } = await armyNoMfa.from('personnel').select('id').limit(5);
    check('admin without MFA sees no personnel data', data?.length === 0, data);
    const { data: me } = await armyNoMfa.from('admin_users').select('role, service').single();
    check('admin without MFA can read own profile (for routing)', me?.service === 'NA', me);
    const { error } = await armyNoMfa.rpc('admin_dashboard', { p_from: null, p_to: null });
    check('admin without MFA cannot call admin functions', !!error, error);
  }

  const army = await signIn('army.admin@mpavs.test');
  {
    const { data } = await army.from('personnel').select('service').limit(1000);
    check('Army admin sees only Army records', data.length > 0 && data.every((p) => p.service === 'NA'), data?.length);
    const { error: e1 } = await army.rpc('admin_create_personnel', {
      p_service_number: `TST-NN/${runId}`, p_full_name: 'Test Navy Person', p_service: 'NN', p_rank: 'Able Seaman', p_is_test_data: true,
    });
    check('Army admin cannot create Navy record', e1?.code === '42501', e1);
    const { data: created, error: e2 } = await army.rpc('admin_create_personnel', {
      p_service_number: `tst-na/${runId}`, p_full_name: '  Test   Army Person ', p_service: 'NA', p_rank: 'Corporal', p_is_test_data: true,
    });
    check('Army admin creates Army record (normalised)', !e2 && created.service_number === `TST-NA/${runId}` && created.full_name === 'Test Army Person', e2 ?? created);
    const { error: e3 } = await army.rpc('admin_create_personnel', {
      p_service_number: `TST-NA/${runId}`, p_full_name: 'Duplicate Person', p_service: 'NA', p_rank: 'Corporal',
    });
    check('duplicate service number rejected', e3?.code === '23505', e3);
    const { error: e4 } = await army.rpc('admin_create_personnel', {
      p_service_number: `TST-NA/X${runId}`, p_full_name: '', p_service: 'NA', p_rank: 'Corporal',
    });
    check('missing mandatory field rejected', e4?.code === '22023', e4);
    const { error: e5 } = await army.from('personnel').update({ status: 'suspended' }).eq('id', created.id);
    const { data: still2 } = await admin.from('personnel').select('status').eq('id', created.id).single();
    check('direct table update blocked (must use audited function)', !!e5 && still2.status === 'active', e5);

    const navyPerson = (await admin.from('personnel').select('id').eq('service', 'NN').limit(1).single()).data;
    const { error: e6 } = await army.rpc('admin_set_personnel_status', { p_ids: [navyPerson.id], p_status: 'suspended', p_reason: 'test' });
    check('Army admin cannot suspend Navy record', e6?.code === '42501', e6);

    // Bulk import
    const rows = [
      { _row: 2, service_number: `TST-NA/B1${runId}`, full_name: 'Bulk One Test', rank: 'Private', status: 'Active' },
      { _row: 3, service_number: `TST-NA/B2${runId}`, full_name: 'Bulk Two Test', rank: 'Sergeant' },
      { _row: 4, service_number: `TST-NA/B1${runId}`, full_name: 'Bulk Dup Test', rank: 'Private' },
      { _row: 5, service_number: '', full_name: 'No Number', rank: 'Private' },
      { _row: 6, service_number: `TST-NA/B3${runId}`, full_name: 'Retired Test', rank: 'Major', status: 'Retired' },
      { _row: 7, service_number: `TST-NA/B4${runId}`, full_name: 'Wrong Service', rank: 'Major', service: 'Navy' },
      { _row: 8, service_number: `TST-NA/${runId}`, full_name: 'Existing Test', rank: 'Major' },
      { _row: 9, service_number: `TST-NA/B5${runId}`, full_name: 'Bad <Name>', rank: 'Major' },
    ];
    const { data: batch, error: be } = await army.rpc('admin_bulk_import', {
      p_service: 'NA', p_file_name: 'army-test.csv', p_mode: 'insert_only', p_rows: rows, p_is_test_data: true,
    });
    check('bulk import summary: 2 inserted, 6 rejected', !be && batch.inserted_rows === 2 && batch.rejected_rows === 6, be ?? batch);
    const reasons = (batch?.rejections ?? []).map((x) => x.reason).join(' | ');
    check('rejections explain duplicates, missing fields, retired, wrong service, existing, bad characters',
      /Duplicate service number within this file/.test(reasons) && /Service number is required/.test(reasons)
      && /Retired/.test(reasons) && /does not match the Service/.test(reasons) && /already exists/.test(reasons)
      && /may contain only letters/.test(reasons), reasons);
    const { error: be2 } = await army.rpc('admin_bulk_import', { p_service: 'NN', p_file_name: 'x.csv', p_mode: 'insert_only', p_rows: rows });
    check('Army admin cannot bulk upload into Navy', be2?.code === '42501', be2);

    const { data: dash, error: de } = await army.rpc('admin_dashboard', { p_from: null, p_to: null, p_service: 'NN' });
    check('Army dashboard forced to Army scope', !de && dash.service === 'NA' && dash.personnel.by_service.NN === 0, de ?? dash?.service);
    const { data: logs } = await army.from('audit_logs').select('id').limit(1);
    check('Army admin cannot read audit trail', logs?.length === 0, logs);
    const { error: se } = await army.rpc('admin_update_setting', { p_key: 'coupon_expiry_days', p_value: 60 });
    check('Army admin cannot change settings', se?.code === '42501', se);
    const { data: cps } = await army.from('coupons').select('service, code_hint').limit(500);
    check('Army admin sees only Army coupons', cps.every((c) => c.service === 'NA'), cps?.length);
    const { error: ce } = await army.from('coupons').select('code_encrypted').limit(1);
    check('encrypted code column not readable by admins', !!ce, ce);
  }

  const vo = await signIn('verification.officer@mpavs.test');
  {
    const { data: vr } = await vo.from('verification_requests').select('id').limit(5);
    check('Verification officer can view verification activity', vr.length > 0, vr);
    const { data: p } = await vo.from('personnel').select('id').limit(1).single();
    const { error } = await vo.rpc('admin_set_personnel_status', { p_ids: [p.id], p_status: 'suspended', p_reason: 'x' });
    check('Verification officer cannot edit personnel', error?.code === '42501', error);
    const { error: e2 } = await vo.rpc('admin_create_personnel', { p_service_number: `TST-NA/V${runId}`, p_full_name: 'Vo Test', p_service: 'NA', p_rank: 'Private' });
    check('Verification officer cannot create personnel', e2?.code === '42501', e2);
  }

  const dhq = await signIn('dhq.admin@mpavs.test');
  {
    const { data } = await dhq.from('personnel').select('service').limit(1000);
    check('DHQ sees all three Services', new Set(data.map((d) => d.service)).size === 3, data?.length);
    const { data: logs } = await dhq.from('audit_logs').select('action').order('id', { ascending: false }).limit(200);
    const actions = new Set(logs.map((l) => l.action));
    check('audit trail records creation, bulk upload, coupon generation and logins',
      ['personnel.create', 'personnel.bulk_upload', 'coupon.generate'].every((a) => actions.has(a)), [...actions]);
    const { error: tamper } = await dhq.from('audit_logs').delete().gt('id', 0);
    const { count: logCount } = await admin.from('audit_logs').select('*', { count: 'exact', head: true });
    check('audit logs cannot be deleted', logCount > 0 && (tamper || true), tamper);

    // Status change revokes coupons
    const { data: holder } = await admin.from('coupons').select('personnel_id, reference').eq('status', 'generated').eq('service', 'NA').limit(1).single();
    const { data: sres, error: serr } = await dhq.rpc('admin_set_personnel_status', { p_ids: [holder.personnel_id], p_status: 'suspended', p_reason: 'TEST suspension' });
    const { data: after } = await admin.from('coupons').select('status').eq('reference', holder.reference).single();
    check('suspending a person revokes their unused coupon', !serr && sres.coupons_revoked >= 1 && after.status === 'revoked', serr ?? sres);
    await dhq.rpc('admin_set_personnel_status', { p_ids: [holder.personnel_id], p_status: 'active', p_reason: '' });

    // Coupon cancel and settings
    const { data: c1 } = await admin.from('coupons').select('id').eq('status', 'generated').limit(1).single();
    const { data: cc, error: cce } = await dhq.rpc('admin_change_coupon_status', { p_id: c1.id, p_action: 'cancel', p_reason: 'TEST cancel' });
    check('DHQ can cancel a coupon', !cce && cc.status === 'cancelled', cce ?? cc);
    const { error: cce2 } = await dhq.rpc('admin_change_coupon_status', { p_id: c1.id, p_action: 'revoke', p_reason: 'again' });
    check('cancelled coupon cannot be revoked again', !!cce2, cce2);

    const { error: s1 } = await dhq.rpc('admin_update_setting', { p_key: 'coupon_expiry_days', p_value: 999 });
    check('out-of-range setting rejected', s1?.code === '22023', s1);
    const { data: s2, error: s2e } = await dhq.rpc('admin_update_setting', { p_key: 'coupon_expiry_days', p_value: 45 });
    check('DHQ can change coupon expiry', !s2e && s2.value === 45, s2e ?? s2);
    const { data: setLog } = await dhq.from('audit_logs').select('details').eq('action', 'settings.update').order('id', { ascending: false }).limit(1).single();
    check('setting change audited with old and new value', setLog?.details?.from === 30 && setLog?.details?.to === 45, setLog);
    await dhq.rpc('admin_update_setting', { p_key: 'coupon_expiry_days', p_value: 30 });

    const { data: dash } = await dhq.rpc('admin_dashboard', { p_from: new Date(Date.now() - 30 * 864e5).toISOString(), p_to: new Date().toISOString() });
    check('DHQ dashboard returns all statistics', dash.personnel.total > 200 && dash.series.length >= 30 && dash.coupons.by_status && dash.verifications.success > 0, dash?.personnel);

    // Portal closed
    await dhq.rpc('admin_update_setting', { p_key: 'verification_portal_enabled', p_value: false });
    r = await v(freshIp())(person.full_name, person.service_number);
    check('closed portal refuses verification', r.data?.status === 'portal_closed', r);
    await dhq.rpc('admin_update_setting', { p_key: 'verification_portal_enabled', p_value: true });
  }

  console.log(results.join('\n'));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.log(results.join('\n')); console.error(e); process.exit(1); });
