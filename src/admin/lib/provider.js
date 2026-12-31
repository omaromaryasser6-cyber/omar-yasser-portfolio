/**
 * Storage provider feature flag.
 *
 * VITE_STORAGE_PROVIDER=tigris switches the admin dashboard uploads to Tigris
 * (through the secured tigris-api Edge Function). Anything else keeps the
 * original Supabase Storage path, so the live site is untouched until the
 * backend secrets and this flag are configured deliberately.
 */
const rawProvider = String(import.meta.env.VITE_STORAGE_PROVIDER || 'supabase').trim().toLowerCase();

export const STORAGE_PROVIDER = rawProvider === 'tigris' ? 'tigris' : 'supabase';
export const TIGRIS_MODE = STORAGE_PROVIDER === 'tigris';

/** Largest video accepted by Tigris in this build (backend re-checks TIGRIS_MAX_VIDEO_MB). */
export const TIGRIS_MAX_VIDEO_MB = Math.max(1, Number(import.meta.env.VITE_TIGRIS_MAX_VIDEO_MB) || 500);
