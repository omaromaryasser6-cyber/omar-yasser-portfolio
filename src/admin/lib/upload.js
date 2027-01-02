import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '../../lib/supabase';
import { UploadCancelledError } from './compress';
import { TIGRIS_MAX_VIDEO_MB, TIGRIS_MODE } from './provider';

/**
 * Media helpers for the admin dashboard: validation, metadata probing, poster capture
 * and direct uploads to Supabase Storage with real progress events.
 *
 * In Tigris mode (VITE_STORAGE_PROVIDER=tigris) the direct-upload limit comes from
 * VITE_TIGRIS_MAX_VIDEO_MB (default 500 MB) and the actual upload goes through
 * lib/tigris.js. Browser compression (lib/compress.js) runs in BOTH modes now: the admin
 * picks a target (default Auto), oversized clips are re-encoded locally first, and only
 * the compressed copy is uploaded. Thumbnails can still use uploadToStorageWithRetry.
 */

export const MAX_VIDEO_MB = TIGRIS_MODE
  ? TIGRIS_MAX_VIDEO_MB
  : Math.max(1, Number(import.meta.env.VITE_MAX_VIDEO_MB) || 50);
export const MAX_IMAGE_MB = Math.max(1, Number(import.meta.env.VITE_MAX_IMAGE_MB) || 10);
/**
 * Largest source clip the dashboard accepts. Anything above the chosen compression target is
 * re-encoded in the browser first (see lib/compress.js), so editors can pick a 100–300 MB
 * export straight from their editing software instead of re-exporting by hand. Default: 1 GB.
 * Applies in both storage modes: in Tigris mode a source over MAX_VIDEO_MB (500 MB) is only
 * accepted when it will be compressed down to the target before upload.
 */
export const MAX_SOURCE_VIDEO_MB = Math.max(
  MAX_VIDEO_MB,
  Number(import.meta.env.VITE_MAX_SOURCE_VIDEO_MB) || 1024,
);

export const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;
export const MAX_SOURCE_VIDEO_BYTES = MAX_SOURCE_VIDEO_MB * 1024 * 1024;
/** Output size the compressor aims for: a few MB below the hard upload limit (47 MB for a 50 MB limit). */
export const COMPRESS_TARGET_BYTES = Math.round(
  Math.max(0.5, MAX_VIDEO_MB - Math.min(3, MAX_VIDEO_MB * 0.1)) * 1024 * 1024,
);

/** True when the chosen clip is over the upload limit and must be compressed in the browser. */
export function needsCompression(file) {
  return Boolean(file) && file.size > MAX_VIDEO_BYTES;
}

export const BUCKET_VIDEOS = 'project-videos';
export const BUCKET_THUMBNAILS = 'project-thumbnails';

const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v'];
const IMAGE_TYPES = ['image/webp', 'image/jpeg', 'image/png', 'image/avif'];
const IMAGE_EXT = ['webp', 'jpg', 'jpeg', 'png', 'avif'];

const extensionOf = (name = '') => (name.split('.').pop() || '').toLowerCase();
const fileType = (file) => (file.type || '').toLowerCase();

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 50 * 1024 * 1024 ? 0 : 1)} MB`;
}

export function formatDurationLabel(totalSeconds) {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = Math.floor(safe % 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function safeFileName(name = 'file') {
  // Extension is sanitized too (alphanumerics only, capped) so a crafted name like
  // "x.mp4/../../evil" can never smuggle separators or dots into a storage path.
  const ext = extensionOf(name).replace(/[^a-z0-9]/g, '').slice(0, 8);
  const base = name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'file'}${ext ? `.${ext}` : ''}`;
}

const GENERIC_MIME = new Set(['', 'application/octet-stream']);

/**
 * Extension AND declared MIME must agree (an empty/octet-stream MIME is tolerated for clips
 * re-exported by tools that don't set one, but a contradictory MIME — e.g. text/html on a
 * file named .mp4 — is rejected). Server-side checks (Edge Function + bucket mime allows)
 * remain the authoritative boundary; this keeps hostile files out of the upload pipeline.
 */
function typeMatches(file, types, exts) {
  if (!exts.includes(extensionOf(file.name))) return false;
  const mime = fileType(file);
  return GENERIC_MIME.has(mime) || types.includes(mime);
}

/** Returns an error string, or null when the video is acceptable. */
export function validateVideoFile(file) {
  if (!file) return 'Choose a video file.';
  if (!typeMatches(file, VIDEO_TYPES, VIDEO_EXT)) {
    return 'Unsupported video type. Upload an MP4 (H.264), WebM or MOV file.';
  }
  if (file.size <= 0) return 'This video file is empty. Choose a playable MP4, WebM or MOV clip.';
  if (file.size > MAX_SOURCE_VIDEO_BYTES) {
    return `This video is ${formatBytes(file.size)}. Source clips up to ${MAX_SOURCE_VIDEO_MB} MB are accepted (videos over ${MAX_VIDEO_MB} MB are compressed in the browser before upload) — trim it or export a smaller file and try again.`;
  }
  return null;
}

/** Returns an error string, or null when the image is acceptable. */
export function validateImageFile(file) {
  if (!file) return 'Choose an image file.';
  if (!typeMatches(file, IMAGE_TYPES, IMAGE_EXT)) {
    return 'Unsupported image type. Use WebP, JPG, PNG or AVIF.';
  }
  if (!file.size || file.size <= 0) return 'This image file is empty. Choose a readable WebP, JPG, PNG or AVIF image.';
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
    return `This image is ${formatBytes(file.size)}. The limit is ${MAX_IMAGE_MB} MB — compress it to WebP or JPG first.`;
  }
  return null;
}

/** Read duration + dimensions from a local video file (browser metadata only, nothing uploaded). */
export function readVideoMetadata(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        /* noop */
      }
      URL.revokeObjectURL(url);
      fn(value);
    };

    const timer = window.setTimeout(
      () => finish(reject, new Error('Timed out while reading the video. Try an MP4 (H.264) file.')),
      20000,
    );

    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () =>
      finish(resolve, {
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      });
    video.onerror = () =>
      finish(reject, new Error('This file could not be read as a playable video. Use MP4 (H.264) or WebM.'));
    video.src = url;
  });
}

/**
 * Grab a cover frame from the chosen video and return it as a WebP File, cropped to the
 * orientation the site expects (9:16 for portrait, 16:9 for landscape).
 * Returns null when the browser cannot decode the video — the user can still upload a thumbnail.
 */
export function capturePosterFrame(file, orientation = 'portrait') {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        /* noop */
      }
      URL.revokeObjectURL(url);
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 15000);

    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    video.onloadeddata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const target = Math.min(Math.max(duration * 0.12, 0.15), 2.5, Math.max(duration - 0.1, 0.15));
      try {
        video.currentTime = target;
      } catch {
        finish(null);
      }
    };

    video.onseeked = () => {
      try {
        const portrait = orientation === 'portrait';
        const outW = portrait ? 720 : 1280;
        const outH = portrait ? 1280 : 720;
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        const sw = video.videoWidth || outW;
        const sh = video.videoHeight || outH;
        const scale = Math.max(outW / sw, outH / sh);
        const dw = sw * scale;
        const dh = sh * scale;
        ctx.drawImage(video, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
        canvas.toBlob(
          (blob) => {
            if (!blob) return finish(null);
            finish(new File([blob], 'auto-poster.webp', { type: 'image/webp' }));
          },
          'image/webp',
          0.82,
        );
      } catch {
        finish(null);
      }
      return undefined;
    };

    video.onerror = () => finish(null);
    video.src = url;
  });
}

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

/**
 * Upload a File to a Storage bucket through XHR so the UI gets real progress events.
 * Uses the signed-in admin's access token; Storage RLS rejects anyone who is not an admin.
 */
export async function uploadToStorage({ bucket, path, file, onProgress, signal }) {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data?.session?.access_token) {
    throw new Error('Your session has expired. Sign in again and retry the upload.');
  }
  const token = data.session.access_token;
  const contentType = file.type || (extensionOf(file.name) === 'mp4' ? 'video/mp4' : 'application/octet-stream');

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${bucket}/${encodePath(path)}`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('cache-control', '31536000');
    xhr.setRequestHeader('content-type', contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
        return;
      }
      let message = `Upload failed (HTTP ${xhr.status}).`;
      try {
        const body = JSON.parse(xhr.responseText);
        message = body.message || body.error || message;
      } catch {
        /* keep the generic message */
      }
      if (xhr.status === 413) {
        message = `Supabase Storage refused the file because it is larger than the ${MAX_VIDEO_MB} MB limit. If the clip was compressed, try again or export a smaller MP4.`;
      }
      if (xhr.status === 403 || xhr.status === 401) {
        message = 'Storage refused the upload: your session expired, your account is not an admin, or the bucket is missing.';
      }
      if (xhr.status === 409) message = 'A file with this name already exists in Storage. Please save again to retry.';
      const failure = new Error(message);
      failure.status = xhr.status;
      // Transient server throttling/errors are worth another automatic try; 4xx answers are final.
      failure.retriable = xhr.status === 408 || xhr.status === 429 || xhr.status >= 500;
      reject(failure);
    };
    xhr.onerror = () => {
      const failure = new Error('Network error while uploading. Check your connection and try again.');
      failure.retriable = true;
      reject(failure);
    };
    xhr.ontimeout = () => {
      const failure = new Error('The upload timed out. Check your connection and try again.');
      failure.retriable = true;
      reject(failure);
    };
    xhr.onabort = () => reject(new UploadCancelledError('Upload cancelled.'));
    if (signal) {
      if (signal.aborted) {
        reject(new UploadCancelledError('Upload cancelled.'));
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(file);
  });
}

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadCancelledError('Upload cancelled.'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      window.clearTimeout(timer);
      reject(new UploadCancelledError('Upload cancelled.'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/**
 * uploadToStorage with automatic retries for transient failures (network drop, 5xx, 408, 429).
 * The same object path is reused, so a retry can never leave a duplicate file behind.
 * Cancellations and permanent errors (401/403/409/413) are re-thrown immediately.
 */
export async function uploadToStorageWithRetry({
  retries = 2,
  retryDelayMs = 1500,
  onRetry,
  signal,
  ...params
}) {
  for (let attempt = 0; ; attempt += 1) {
    if (signal?.aborted) throw new UploadCancelledError('Upload cancelled.');
    try {
      await uploadToStorage({ ...params, signal });
      return { attempts: attempt + 1 };
    } catch (error) {
      if (error?.cancelled || signal?.aborted) throw new UploadCancelledError('Upload cancelled.');
      if (!error?.retriable || attempt >= retries) throw error;
      const delay = retryDelayMs * (attempt + 1);
      onRetry?.({ attempt: attempt + 1, retries, delay, error });
      await wait(delay, signal);
    }
  }
}

/** Public URL for an object in one of the public media buckets. */
export function publicStorageUrl(bucket, path) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}
