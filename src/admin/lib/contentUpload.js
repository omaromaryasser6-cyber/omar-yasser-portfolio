import { TIGRIS_MODE } from './provider';
import { removeMediaObject } from './storage';
import { uploadFileToTigris } from './tigris';
import {
  BUCKET_THUMBNAILS,
  BUCKET_VIDEOS,
  publicStorageUrl,
  safeFileName,
  uploadToStorageWithRetry,
} from './upload';

/**
 * Provider-aware uploads for site content that is NOT a project row:
 *   • Hero video + poster           (projectId "hero"        → videos/hero/…,      thumbnails/hero/…)
 *   • Client testimonial screenshots (projectId "testimonials" → thumbnails/testimonials/…)
 *
 * In Tigris mode both go straight to Tigris through the secured tigris-api function and
 * receive a permanent `/media?key=…` URL (the bucket itself stays private). In the default
 * Supabase mode they use the same public buckets as project media. Either way the helper
 * returns a uniform { provider, storage, path, url } record that is stored in the database.
 */

export async function uploadContentVideo({ projectId, file, onProgress, onStatus, onRetry, signal }) {
  if (TIGRIS_MODE) {
    const result = await uploadFileToTigris({ projectId, kind: 'video', file, onProgress, onStatus, onRetry, signal });
    return { provider: 'tigris', storage: 'tigris', path: result.key, url: result.url };
  }
  const path = `${projectId}/${Date.now()}-${safeFileName(file.name || 'video.mp4')}`;
  await uploadToStorageWithRetry({
    bucket: BUCKET_VIDEOS,
    path,
    file,
    signal,
    onRetry,
    onProgress: (ratio) => onProgress?.({ ratio, loaded: Math.round((file.size || 0) * ratio), total: file.size || 0 }),
  });
  return { provider: 'supabase', storage: 'supabase', path, url: publicStorageUrl(BUCKET_VIDEOS, path) };
}

export async function uploadContentImage({ projectId, file, onProgress, onRetry, signal }) {
  if (TIGRIS_MODE) {
    const result = await uploadFileToTigris({ projectId, kind: 'thumbnail', file, onProgress, onRetry, signal });
    return { provider: 'tigris', storage: 'tigris', path: result.key, url: result.url };
  }
  const path = `${projectId}/${Date.now()}-${safeFileName(file.name || 'image.webp')}`;
  await uploadToStorageWithRetry({
    bucket: BUCKET_THUMBNAILS,
    path,
    file,
    signal,
    onRetry,
    onProgress: (ratio) => onProgress?.({ ratio, loaded: Math.round((file.size || 0) * ratio), total: file.size || 0 }),
  });
  return { provider: 'supabase', storage: 'supabase', path, url: publicStorageUrl(BUCKET_THUMBNAILS, path) };
}

/**
 * Best-effort removal of a stored content object. Used only AFTER the database no longer
 * references the file (replaced or reset), so a failed delete can never break the live site.
 */
export async function removeContentObject({ provider, kind, path }) {
  if (!path) return false;
  try {
    await removeMediaObject(provider === 'tigris' ? 'tigris' : 'supabase', kind, path);
    return true;
  } catch (error) {
    console.warn('[site-content] could not remove unused media object', path, error);
    return false;
  }
}
