/**
 * Resolve a media path against the app base URL.
 *
 * - Absolute URLs (Supabase Storage, any https host), blob: and data: are returned untouched.
 * - Legacy root-relative paths ("/assets/videos/x.mp4") keep working both at the domain root
 *   and when the site is deployed under a sub-path (e.g. GitHub Pages project sites).
 * - Relative paths ("assets/...", "./assets/...") are prefixed with the base URL.
 * - Idempotent: a path that already starts with the base ("/my-repo/assets/...") is returned
 *   as is, so resolving a value that was resolved earlier (project mapper → player/video card)
 *   never doubles the base path.
 */
const ABSOLUTE_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

export function resolveMediaUrl(src) {
  if (!src) return '';
  if (ABSOLUTE_RE.test(src)) return src;

  const base = import.meta.env.BASE_URL || '/';
  const basePath = base.replace(/\/+$/, ''); // "" at the domain root, "/my-repo" for a sub-path

  if (src.startsWith('/')) {
    if (!basePath) return src;
    if (src === basePath || src.startsWith(`${basePath}/`)) return src;
    return `${basePath}${src}`;
  }

  return `${base}${src.replace(/^\.?\//, '')}`;
}

export default resolveMediaUrl;
