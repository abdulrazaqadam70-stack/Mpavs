// Create the FIRST DHQ Super Administrator in a hosted Supabase project.
// Run this on your own computer. The service-role key must never be shared or committed.
//
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/create-admin.mjs officer@example.mil "Full Name" "Rank"
//
// It prints a one-time temporary password. The administrator sets up an
// authenticator app at first sign-in. Further administrators are created in the app.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

const [email, fullName, rank] = process.argv.slice(2);
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key || !email || !fullName) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-admin.mjs <email> "<full name>" ["<rank>"]');
  process.exit(1);
}
const sb = createClient(url, key, { auth: { persistSession: false } });
const password = `${randomBytes(9).toString('base64url')}#A7a`;
const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
if (error) { console.error('Could not create user:', error.message); process.exit(1); }
const { error: e2 } = await sb.from('admin_users').insert({ id: data.user.id, email: email.toLowerCase(), full_name: fullName, rank_title: rank ?? null, role: 'dhq_super_admin', service: null });
if (e2) { await sb.auth.admin.deleteUser(data.user.id); console.error('Could not create admin profile:', e2.message); process.exit(1); }
await sb.from('audit_logs').insert({ actor_label: 'system', action: 'admin_user.create', entity_type: 'admin_user', entity_ref: email, outcome: 'success', details: { role: 'dhq_super_admin', via: 'bootstrap script' } });
console.log(`DHQ Super Administrator created: ${email}\nTemporary password (shown once): ${password}`);
