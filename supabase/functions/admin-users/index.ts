// =============================================================================
// MPAVS edge function: administrator account management (DHQ Super Administrators only)
// Actions: create, set_active, reset_password, reset_mfa
// Uses the service-role key, which never leaves the server. No third-party imports:
// it talks to Supabase Auth and PostgREST directly over HTTP.
// =============================================================================

const ALLOWED_ORIGINS = (Deno.env.get('MPAVS_ALLOWED_ORIGINS') ?? '*').split(',').map((s) => s.trim());

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  const allow = ALLOWED_ORIGINS.includes('*') ? '*' : ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

const ROLES = ['dhq_super_admin', 'service_admin', 'verification_officer'] as const;
const SERVICES = ['NA', 'NN', 'NAF'] as const;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// A strong temporary password: upper, lower, digit and symbol, 16 characters.
function tempPassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*?-'];
  const all = sets.join('');
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const chars = Array.from(bytes, (b, i) => (i < 4 ? sets[i][b % sets[i].length] : all[b % all.length]));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint8Array(1))[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  const jwt = authHeader.replace(/^Bearer\s+/i, '');
  if (!jwt) return json(req, { error: 'Not authenticated' }, 401);

  const svcHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };
  const rest = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { ...svcHeaders, Prefer: 'return=representation', ...(init.headers ?? {}) } });
    const text = await r.text();
    return { ok: r.ok, status: r.status, data: text ? JSON.parse(text) : null };
  };
  const authAdmin = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${url}/auth/v1/admin/${path}`, { ...init, headers: { ...svcHeaders, ...(init.headers ?? {}) } });
    const text = await r.text();
    return { ok: r.ok, status: r.status, data: text ? JSON.parse(text) : null };
  };

  // --- Identify and authorise the caller -----------------------------------
  // /auth/v1/user validates the token signature and expiry; the AAL claim is then read from it.
  const who = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${jwt}` } });
  if (!who.ok) return json(req, { error: 'Not authenticated' }, 401);
  const callerUser = await who.json();
  let claims: Record<string, unknown> = {};
  try {
    claims = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return json(req, { error: 'Not authenticated' }, 401);
  }
  if (claims.sub !== callerUser.id) return json(req, { error: 'Not authenticated' }, 401);
  const callerId = callerUser.id as string;

  const callerRes = await rest(`admin_users?id=eq.${callerId}&select=*`);
  const caller = callerRes.data?.[0];
  const mfaRes = await rest(`system_settings?key=eq.require_admin_mfa&select=value`);
  const mfaOn = mfaRes.data?.[0]?.value !== false;
  if (!caller || !caller.is_active || caller.role !== 'dhq_super_admin') {
    return json(req, { error: 'Only DHQ Super Administrators can manage administrator accounts' }, 403);
  }
  if (mfaOn && caller.mfa_required && claims.aal !== 'aal2') {
    return json(req, { error: 'Multi-factor authentication is required' }, 403);
  }

  const audit = (action: string, ref: string, service: string | null, outcome: 'success' | 'failure', details: unknown) =>
    rest('audit_logs', { method: 'POST', body: JSON.stringify({
      actor_id: caller.id, actor_label: caller.email, actor_role: caller.role, action,
      entity_type: 'admin_user', entity_ref: ref, service, outcome, details,
    }) });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Invalid request' }, 400);
  }
  const action = String(body.action ?? '');

  try {
    if (action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase();
      const fullName = String(body.full_name ?? '').trim();
      const rankTitle = String(body.rank_title ?? '').trim() || null;
      const role = String(body.role ?? '') as (typeof ROLES)[number];
      let service = (body.service ? String(body.service) : null) as (typeof SERVICES)[number] | null;
      if (!EMAIL_RE.test(email)) return json(req, { error: 'Enter a valid email address' }, 400);
      if (fullName.length < 2 || fullName.length > 120) return json(req, { error: 'Enter the administrator’s full name' }, 400);
      if (!ROLES.includes(role)) return json(req, { error: 'Choose a role' }, 400);
      if (role === 'dhq_super_admin') service = null;
      if (service && !SERVICES.includes(service)) return json(req, { error: 'Choose a valid Service' }, 400);
      if (role === 'service_admin' && !service) return json(req, { error: 'Service administrators must be assigned a Service' }, 400);

      const password = tempPassword();
      const created = await authAdmin('users', {
        method: 'POST',
        body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: fullName } }),
      });
      if (!created.ok || !created.data?.id) {
        const reason = created.data?.msg ?? created.data?.message ?? created.data?.error_code ?? 'unknown';
        await audit('admin_user.create', email, service, 'failure', { reason });
        const msg = /already|exists/i.test(String(reason)) ? 'An account with this email already exists' : 'Could not create the account';
        return json(req, { error: msg }, 400);
      }
      const ins = await rest('admin_users', { method: 'POST', body: JSON.stringify({
        id: created.data.id, email, full_name: fullName, rank_title: rankTitle, role, service,
        created_by: caller.id, mfa_required: true,
      }) });
      if (!ins.ok) {
        await authAdmin(`users/${created.data.id}`, { method: 'DELETE' });
        await audit('admin_user.create', email, service, 'failure', { reason: ins.data?.message });
        return json(req, { error: 'Could not create the account' }, 400);
      }
      await audit('admin_user.create', email, service, 'success', { role, service });
      return json(req, { ok: true, user_id: created.data.id, temporary_password: password });
    }

    const userId = String(body.user_id ?? '');
    if (!/^[0-9a-f-]{36}$/.test(userId)) return json(req, { error: 'Invalid user' }, 400);
    const target = (await rest(`admin_users?id=eq.${userId}&select=*`)).data?.[0];
    if (!target) return json(req, { error: 'Administrator not found' }, 404);

    if (action === 'set_active') {
      const active = body.active === true;
      if (!active && target.id === caller.id) return json(req, { error: 'You cannot deactivate your own account' }, 400);
      if (!active && target.role === 'dhq_super_admin') {
        const dhqs = (await rest('admin_users?role=eq.dhq_super_admin&is_active=eq.true&select=id')).data ?? [];
        if (dhqs.length <= 1) return json(req, { error: 'At least one DHQ Super Administrator must remain active' }, 400);
      }
      await authAdmin(`users/${userId}`, { method: 'PUT', body: JSON.stringify({ ban_duration: active ? 'none' : '876000h' }) });
      await rest(`admin_users?id=eq.${userId}`, { method: 'PATCH', body: JSON.stringify({ is_active: active, updated_at: new Date().toISOString() }) });
      await audit(active ? 'admin_user.activate' : 'admin_user.deactivate', target.email, target.service, 'success', {});
      return json(req, { ok: true });
    }

    if (action === 'reset_password') {
      const password = tempPassword();
      const upd = await authAdmin(`users/${userId}`, { method: 'PUT', body: JSON.stringify({ password }) });
      if (!upd.ok) return json(req, { error: 'Could not reset the password' }, 400);
      await audit('admin_user.reset_password', target.email, target.service, 'success', {});
      return json(req, { ok: true, temporary_password: password });
    }

    if (action === 'reset_mfa') {
      const f = await authAdmin(`users/${userId}/factors`);
      const factors: { id: string }[] = Array.isArray(f.data) ? f.data : [];
      for (const factor of factors) await authAdmin(`users/${userId}/factors/${factor.id}`, { method: 'DELETE' });
      await audit('admin_user.reset_mfa', target.email, target.service, 'success', { removed: factors.length });
      return json(req, { ok: true });
    }

    return json(req, { error: 'Unknown action' }, 400);
  } catch (_e) {
    return json(req, { error: 'The request could not be completed' }, 500);
  }
});
