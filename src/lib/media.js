/**
 * Resolve a media path against the app base URL.
 *
 * - Absolute URLs are returned untouched ONLY for safe schemes: http(s)://, protocol-relative
 *   //, blob:, and data:image/(png|jpg|webp|gif|avif). Anything else (javascript:, data:text/html,
 *   data:image/svg+xml, vbscript:, …) resolves to '' so a hostile DB value can never become an
 *   executable URL in an <img>/<video>/poster sink.
 * - Legacy root-relative paths ("/assets/videos/x.mp4") keep working both at the domain root
 *   and when the site is deployed under a sub-path (e.g. GitHub Pages project sites).
 * - Relative paths ("assets/...", "./assets/...") are prefixed with the base URL.
 * - Idempotent: a path that already starts with the base ("/my-repo/assets/...") is returned
 *   as is, so resolving a value that was resolved earlier (project mapper → player/video card)
 *   never doubles the base path.
 */
const SAFE_ABSOLUTE_RE = /^(?:https?:\/\/|\/\/|blob:)/i;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif|avif)[;,]/i;
const ANY_SCHEME_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

export function resolveMediaUrl(src) {
  if (!src || typeof src !== 'string') return '';
  if (SAFE_ABSOLUTE_RE.test(src) || SAFE_DATA_IMAGE_RE.test(src)) return src;
  if (ANY_SCHEME_RE.test(src)) return '';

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
