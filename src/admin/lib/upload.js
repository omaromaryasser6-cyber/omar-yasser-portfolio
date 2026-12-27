import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '../../lib/supabase';

/**
 * Media helpers for the admin dashboard: validation, metadata probing, poster capture
 * and resumable-free direct uploads to Supabase Storage with real progress events.
 */

export const MAX_VIDEO_MB = Math.max(1, Number(import.meta.env.VITE_MAX_VIDEO_MB) || 50);
export const MAX_IMAGE_MB = Math.max(1, Number(import.meta.env.VITE_MAX_IMAGE_MB) || 10);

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
  const ext = extensionOf(name);
  const base = name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'file'}${ext ? `.${ext}` : ''}`;
}

/** Returns an error string, or null when the video is acceptable. */
export function validateVideoFile(file) {
  if (!file) return 'Choose a video file.';
  const okType = VIDEO_TYPES.includes(fileType(file)) || VIDEO_EXT.includes(extensionOf(file.name));
  if (!okType) return 'Unsupported video type. Upload an MP4 (H.264), WebM or MOV file.';
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
    return `This video is ${formatBytes(file.size)}. The upload limit is ${MAX_VIDEO_MB} MB — export a web-optimised MP4 (1080p, H.264, CRF 22) and try again.`;
  }
  return null;
}

/** Returns an error string, or null when the image is acceptable. */
export function validateImageFile(file) {
  if (!file) return 'Choose an image file.';
  const okType = IMAGE_TYPES.includes(fileType(file)) || IMAGE_EXT.includes(extensionOf(file.name));
  if (!okType) return 'Unsupported image type. Use WebP, JPG, PNG or AVIF.';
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
      if (xhr.status === 413) message = `The file is larger than the Storage limit (${MAX_VIDEO_MB} MB in the dashboard settings).`;
      if (xhr.status === 403) message = 'Storage refused the upload: your account is not an admin or the bucket is missing.';
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(file);
  });
}

/** Public URL for an object in one of the public media buckets. */
export function publicStorageUrl(bucket, path) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}
