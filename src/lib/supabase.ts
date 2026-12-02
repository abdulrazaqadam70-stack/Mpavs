import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

// Administrator sessions are kept in sessionStorage so they end when the tab is closed.
export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-key', {
  auth: {
    storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'mpavs-admin-session',
  },
});

/** Turn a Supabase / PostgREST error into a message that is safe to show. */
export function friendlyError(error: unknown): string {
  if (!error) return 'Something went wrong. Please try again.';
  const e = error as { code?: string; message?: string; status?: number };
  if (e.code === '42501') return e.message && !/permission denied/i.test(e.message) ? e.message : 'You are not authorised to perform this action.';
  if (e.code === '22023' || e.code === '23505' || e.code === '23503' || e.code === 'P0002') return e.message ?? 'The request was not valid.';
  if (e.message && /Failed to fetch|NetworkError|network/i.test(e.message)) return 'The service could not be reached. Check your connection and try again.';
  if (e.message && e.message.length < 160 && !/relation|column|syntax|function|schema/i.test(e.message)) return e.message;
  return 'Something went wrong. Please try again.';
}
