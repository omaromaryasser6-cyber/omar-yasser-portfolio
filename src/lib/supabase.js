import { createClient } from '@supabase/supabase-js';

/**
 * Supabase browser client.
 *
 * Configured through Vite env vars (see .env.example):
 *   VITE_SUPABASE_URL       – your project URL, e.g. https://abcdefgh.supabase.co
 *   VITE_SUPABASE_ANON_KEY  – the public "anon / publishable" key
 *
 * The anon key is safe to ship in the browser: every table and storage bucket is guarded by
 * Row Level Security, so anonymous visitors can only read published projects and write access
 * is restricted to accounts listed in public.admin_users.
 *
 * NOTE: the public portfolio only imports this file lazily (and only when the env vars are set),
 * so unconfigured builds of the public site do not download the Supabase SDK.
 */
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'oy-admin-auth',
      },
    })
  : null;

export default supabase;
