// End-to-end browser walkthrough against the local stack (TEST DATA ONLY).
// Usage: node scripts/e2e.mjs [outDir]
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { totp } from './totp.mjs';

// Uses the machine's pre-installed Playwright.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const BASE = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const out = process.argv[2] ?? 'e2e-shots';
mkdirSync(out, { recursive: true });
const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8' }));
const admin = createClient('http://127.0.0.1:54321', status.SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const errors = [];
const steps = [];
const ok = (name, cond) => { steps.push(`${cond ? '✓' : '✗'} ${name}`); if (!cond) process.exitCode = 1; };

async function resetFactors(email) {
  const { data } = await admin.auth.admin.listUsers();
  const u = data.users.find((x) => x.email === email);
  const { data: f } = await admin.auth.admin.mfa.listFactors({ userId: u.id });
  for (const factor of f?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId: u.id, id: factor.id });
}

const browser = await chromium.launch();
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: false });

// ---------------------------------------------------------------- Public portal
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`[public] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[public] ${e.message}`));
  await page.goto(BASE);
  await page.waitForTimeout(1200);
  await shot(page, '01-landing');
  await page.screenshot({ path: `${out}/01b-landing-full.png`, fullPage: true });

  // Unsuccessful
  await page.fill('#rank', 'Captain');
  await page.fill('#full_name', 'Nobody Known');
  await page.fill('#service_number', 'TST-NA/99999');
  await page.click('button:has-text("Verify Details")');
  await page.waitForSelector('text=VERIFICATION UNSUCCESSFUL', { timeout: 8000 });
  ok('unsuccessful verification screen', true);
  await page.locator('#verify').screenshot({ path: `${out}/02-unsuccessful.png` });
  await page.click('text=Check details and try again');

  // Successful: pick an active test person with no coupons
  const { data: people } = await admin.from('personnel').select('full_name, rank, service_number, coupons(id)').eq('status', 'active').eq('service', 'NAF').limit(200);
  const p = people.find((x) => x.coupons.length === 0);
  await page.fill('#rank', p.rank.toLowerCase());
  await page.fill('#full_name', p.full_name.toLowerCase());
  await page.fill('#service_number', p.service_number.toLowerCase());
  await page.click('button:has-text("Verify Details")');
  await page.waitForTimeout(400);
  await page.locator('#verify').screenshot({ path: `${out}/03-processing.png` });
  await page.waitForSelector('text=VERIFICATION SUCCESSFUL', { timeout: 8000 });
  await page.waitForTimeout(900);
  ok('successful verification screen', true);
  await page.locator('#verify').screenshot({ path: `${out}/04-success.png` });
  await page.click('button:has-text("GENERATE COUPON CODE")');
  await page.waitForSelector('text=Coupon issued', { timeout: 10000 });
  await page.waitForTimeout(900);
  const code = await page.locator('.print-area [aria-label^="Coupon code"]').textContent();
  ok(`coupon displayed (${code?.trim()})`, /^MPV-/.test(code?.trim() ?? ''));
  await page.locator('#verify').screenshot({ path: `${out}/05-coupon.png` });
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('button:has-text("Download Coupon")')]);
  ok(`coupon PDF downloads (${download.suggestedFilename()})`, download.suggestedFilename().endsWith('.pdf'));

  // Suspended
  const { data: susp } = await admin.from('personnel').select('full_name, rank, service_number').eq('status', 'suspended').limit(1).single();
  await page.click('text=Finish');
  await page.fill('#rank', susp.rank);
  await page.fill('#full_name', susp.full_name);
  await page.fill('#service_number', susp.service_number);
  await page.click('button:has-text("Verify Details")');
  await page.waitForSelector('text=Your record is currently suspended', { timeout: 8000 });
  ok('suspended screen', true);
  await page.locator('#verify').screenshot({ path: `${out}/06-suspended.png` });
  await ctx.close();
}

// ---------------------------------------------------------------- Mobile portal
{
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[mobile] ${e.message}`));
  await page.goto(BASE);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/07-mobile-landing.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  ok('no horizontal overflow on mobile landing', !overflow);
  await page.click('button:has-text("Verify Personnel Details")');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/08-mobile-form.png` });
  await ctx.close();
}

// ---------------------------------------------------------------- Admin (DHQ)
const runId = Date.now().toString(36).toUpperCase();
{
  await resetFactors('dhq.admin@mpavs.test');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(`[admin] ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`[admin] ${e.message}`));

  await page.goto(`${BASE}/admin/login`);
  await page.waitForTimeout(600);
  await shot(page, '10-login');
  await page.fill('#email', 'dhq.admin@mpavs.test');
  await page.fill('#password', 'wrong-password');
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('text=The email address or password is incorrect', { timeout: 8000 });
  ok('wrong password refused', true);
  await page.fill('#password', 'Mpavs!Demo2026');
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('text=Set up your authenticator', { timeout: 10000 });
  await page.click('summary');
  const secret = (await page.locator('details code').textContent()).trim();
  await shot(page, '11-mfa-enroll');
  await page.fill('#otp', totp(secret));
  await page.click('button:has-text("Verify and sign in")');
  await page.waitForURL(`${BASE}/admin`, { timeout: 10000 });
  await page.waitForTimeout(2200);
  ok('DHQ signs in with MFA and reaches dashboard', true);
  await shot(page, '12-dashboard');
  await page.screenshot({ path: `${out}/12b-dashboard-full.png`, fullPage: true });

  await page.click('a:has-text("Personnel database")');
  await page.waitForSelector('table tbody tr td', { timeout: 8000 });
  await page.waitForTimeout(600);
  await shot(page, '13-personnel');
  await page.fill('input[aria-label="Search personnel"]', 'TST-NN/2000');
  await page.waitForTimeout(900);
  const nnRows = await page.locator('tbody tr').count();
  ok(`search filters personnel (${nnRows} rows)`, nnRows > 0 && nnRows <= 25);

  // Register a person
  await page.click('button:has-text("Register personnel")');
  await page.fill('#pf-name', 'Test Registered Person');
  await page.fill('#pf-sn', `TST-NA/E2E${runId}`);
  await page.fill('#pf-rank', 'Captain');
  await page.waitForTimeout(300);
  await shot(page, '14-register-modal');
  await page.click('button:has-text("Register")>> nth=-1');
  await page.waitForSelector('text=Personnel registered', { timeout: 8000 });
  ok('individual registration', true);

  // Bulk upload CSV
  const csv = `service_number,full_name,rank,status\nTST-NN/U1${runId},Upload One Test,Able Seaman,Active\nTST-NN/U2${runId},Upload Two Test,Petty Officer,\n,Missing Number,Captain,Active\nTST-NN/U3${runId},Retired Person,Commander,Retired\nTST-NN/U1${runId},Dup Test,Able Seaman,Active\n`;
  writeFileSync(`${out}/upload.csv`, csv);
  await page.click('a:has-text("Bulk upload")');
  await page.waitForTimeout(600);
  await page.selectOption('#bu-svc', 'NN');
  await page.setInputFiles('input[type=file]', `${out}/upload.csv`);
  await page.waitForSelector('text=Review and upload', { timeout: 8000 });
  await page.waitForTimeout(500);
  await shot(page, '15-upload-preview');
  await page.click('button:has-text("Upload 5 rows")');
  await page.waitForSelector('text=Upload complete', { timeout: 10000 });
  await page.waitForTimeout(1200);
  await shot(page, '16-upload-summary');
  await page.click('button:has-text("Review rejected rows")');
  await page.waitForTimeout(600);
  const rej = await page.locator('[role=dialog] tbody tr').count();
  ok(`upload summary shows rejected rows with reasons (${rej})`, rej === 3);
  await shot(page, '17-upload-rejections');
  await page.keyboard.press('Escape');

  for (const [link, name] of [['Verifications', '18-verifications'], ['Coupons', '19-coupons'], ['Reports', '20-reports'], ['Audit trail', '21-audit'], ['Administrators', '22-users'], ['System settings', '23-settings']]) {
    await page.click(`nav a:has-text("${link}")`);
    await page.waitForTimeout(1500);
    await shot(page, name);
  }

  // Export a report (Excel and PDF)
  await page.click('nav a:has-text("Reports")');
  await page.waitForTimeout(1200);
  const [x] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('button:has-text("Download Excel")')]);
  ok(`Excel report downloads (${x.suggestedFilename()})`, x.suggestedFilename().endsWith('.xlsx'));
  const [pdf] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('button:has-text("Download PDF")')]);
  ok(`PDF report downloads (${pdf.suggestedFilename()})`, pdf.suggestedFilename().endsWith('.pdf'));
  await pdf.saveAs(`${out}/report.pdf`);

  // Create an administrator through the edge function
  await page.click('nav a:has-text("Administrators")');
  await page.waitForTimeout(800);
  await page.click('button:has-text("Add administrator")');
  await page.fill('#a-email', `e2e.${runId.toLowerCase()}@mpavs.test`);
  await page.fill('#a-name', 'Test E2E Navy Admin');
  await page.selectOption('#a-svc', 'NN');
  await page.click('button:has-text("Create account")');
  await page.waitForSelector('text=This password is shown once', { timeout: 20000 });
  ok('administrator account created with temporary password', true);
  await shot(page, '24-user-created');
  await page.click('button:has-text("Done")');

  // Coupon cancel
  await page.click('nav a:has-text("Coupons")');
  await page.waitForTimeout(1200);
  await page.selectOption('select[aria-label="Status"]', 'generated');
  await page.waitForTimeout(900);
  await page.locator('button[aria-label^="Actions for MPAVS"]').first().click();
  await page.click('text=Cancel coupon');
  await page.fill('#reason', 'TEST cancellation from e2e');
  await page.click('[role=dialog] button:has-text("Cancel coupon")');
  await page.waitForSelector('text=Coupon cancelled', { timeout: 8000 });
  ok('DHQ cancels a coupon', true);

  // Collapsed sidebar
  await page.click('button[aria-label="Collapse sidebar"]');
  await page.click('nav a[href="/admin"]');
  await page.waitForTimeout(1500);
  await shot(page, '25-dashboard-collapsed');
  await page.click('button[aria-label="Expand sidebar"]');
  await ctx.close();
}

// ---------------------------------------------------------------- Admin (Army) on tablet + mobile
{
  await resetFactors('army.admin@mpavs.test');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[army] ${e.message}`));
  await page.goto(`${BASE}/admin/login`);
  await page.fill('#email', 'army.admin@mpavs.test');
  await page.fill('#password', 'Mpavs!Demo2026');
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('text=Set up your authenticator', { timeout: 10000 });
  await page.click('summary');
  const secret = (await page.locator('details code').textContent()).trim();
  await page.fill('#otp', totp(secret));
  await page.click('button:has-text("Verify and sign in")');
  await page.waitForURL(`${BASE}/admin`, { timeout: 10000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${out}/30-army-mobile-dashboard.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok('no horizontal page overflow on mobile admin dashboard', !overflow);
  const navCount = await page.evaluate(() => [...document.querySelectorAll('nav a')].map((a) => a.textContent));
  ok(`Army admin does not see DHQ-only pages (${navCount.length} links)`, !navCount.some((t) => /Audit|Administrators|settings/.test(t)));
  await page.click('button[aria-label="Open menu"]');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/31-army-mobile-menu.png` });
  await page.click('nav a:visible:has-text("Personnel database")');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/32-army-mobile-personnel.png` });
  const services = await page.locator('tbody td:nth-child(5)').allTextContents();
  ok('Army admin sees only Army records', services.length > 0 && services.every((s) => s.includes('Army')));
  await page.goto(`${BASE}/admin/audit`);
  await page.waitForTimeout(800);
  ok('Army admin redirected away from audit trail', page.url().endsWith('/admin'));
  await ctx.close();
}

await browser.close();
console.log(steps.join('\n'));
console.log(errors.length ? `\nBrowser errors:\n${errors.join('\n')}` : '\nNo browser errors');
