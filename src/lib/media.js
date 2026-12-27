/**
 * Resolve a media path against the app base URL.
 *
 * - Absolute URLs (Supabase Storage, any https host), blob: and data: are returned untouched.
 * - Legacy root-relative paths ("/assets/videos/x.mp4") keep working both at the domain root
 *   and when the site is deployed under a sub-path (e.g. GitHub Pages project sites).
 * - Relative paths ("assets/...", "./assets/...") are prefixed with the base URL.
 */
const ABSOLUTE_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

export function resolveMediaUrl(src) {
  if (!src) return '';
  if (ABSOLUTE_RE.test(src)) return src;

  const base = import.meta.env.BASE_URL || '/';

  if (src.startsWith('/')) {
    if (base === '/') return src;
    return `${base.replace(/\/+$/, '')}${src}`;
  }

  return `${base}${src.replace(/^\.?\//, '')}`;
}

export default resolveMediaUrl;
