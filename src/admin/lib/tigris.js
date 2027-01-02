import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '../../lib/supabase';
import { UploadCancelledError } from './compress';

/**
 * Tigris upload / management client for the admin dashboard.
 *
 * The browser NEVER holds Tigris keys. Every call goes to the tigris-api Edge Function
 * with the signed-in admin's Supabase access token; the function checks public.admin_users
 * and only then signs short-lived S3 URLs (SigV4) with its server-side secrets.
 *
 * Large files use multipart upload: each part is uploaded directly to Tigris with a
 * presigned URL, failed parts are retried, and completed parts are remembered in
 * localStorage so pressing Save again resumes the same upload instead of duplicating it.
 */

export const TIGRIS_API_URL = (
  (import.meta.env.VITE_TIGRIS_API_URL || '').trim() || `${SUPABASE_URL}/functions/v1/tigris-api`
).replace(/\/+$/, '');

export class TigrisApiError extends Error {
  constructor(message, { status = 0, code = '', retriable = false, partial = null } = {}) {
    super(message);
    this.name = 'TigrisApiError';
    this.status = status;
    this.code = code;
    this.retriable = retriable;
    this.partial = partial;
  }
}

const sleep = (ms, signal) =>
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

async function accessToken() {
  const { data, error } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (error || !token) {
    throw new TigrisApiError('Your admin session has expired. Sign in again and retry the upload.', { status: 401, code: 'missing_session' });
  }
  return token;
}

/** Call one admin-only action on the tigris-api Edge Function. */
export async function tigrisApi(action, payload = {}, { signal } = {}) {
  if (signal?.aborted) throw new UploadCancelledError('Upload cancelled.');
  const token = await accessToken();
  let response;
  try {
    response = await fetch(TIGRIS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ action, ...payload }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError' || error?.cancelled) throw new UploadCancelledError('Upload cancelled.');
    throw new TigrisApiError('Could not reach the secure storage API. Check your internet connection and that the tigris-api function is deployed.', {
      retriable: true,
      code: 'network_error',
    });
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!response.ok || !data || data.ok === false) {
    let message = data?.error || `Storage API request failed (HTTP ${response.status}).`;
    const code = data?.code || '';
    if (response.status === 404 && /not found|no such/i.test(message) && /function|endpoint/i.test(message)) {
      message = 'The tigris-api function is not deployed yet (or VITE_TIGRIS_API_URL is wrong).';
    }
    throw new TigrisApiError(message, {
      status: response.status,
      code,
      retriable: response.status === 408 || response.status === 429 || response.status >= 500,
      partial: data?.partial || null,
    });
  }
  return data;
}

/** Public health probe (no auth, no secrets) — useful for setup diagnostics. */
export async function tigrisHealth() {
  const response = await fetch(`${TIGRIS_API_URL}?action=health`, { headers: { Accept: 'application/json' } });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new TigrisApiError(`Storage API health check failed (HTTP ${response.status}).`, { status: response.status });
  return data;
}

export async function getTigrisUsage() {
  return tigrisApi('usage', {});
}

export async function deleteTigrisObjects(keys) {
  const list = (keys || []).filter(Boolean);
  if (!list.length) return { ok: true, deleted: [], failed: [] };
  return tigrisApi('delete-objects', { keys: list });
}

export async function listStorageMigrations(projectId) {
  const data = await tigrisApi('list-migrations', projectId ? { projectId } : {});
  return Array.isArray(data.migrations) ? data.migrations : [];
}

export async function migrateLegacyMedia(projectId, kind) {
  return tigrisApi('migrate-legacy', { projectId, kind });
}

export async function rollbackStorageMigration(migrationId, { removeTigris = false } = {}) {
  return tigrisApi('rollback-legacy', { migrationId, removeTigris: Boolean(removeTigris) });
}

/* --------------------------- upload primitives --------------------------- */

const RESUME_PREFIX = 'oy-tigris-upload:v1:';

const resumeIdFor = (projectId, kind, file) =>
  `${RESUME_PREFIX}${projectId}:${kind}:${file.name}:${file.size}:${file.lastModified || 0}`;

function readResume(id) {
  try {
    const raw = window.localStorage.getItem(id);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveResume(id, value) {
  try {
    window.localStorage.setItem(id, JSON.stringify(value));
  } catch {
    /* private mode / quota — resume is best effort */
  }
}

function clearResume(id) {
  try {
    window.localStorage.removeItem(id);
  } catch {
    /* noop */
  }
}

const normEtag = (etag) => {
  const trimmed = String(etag || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('"') ? trimmed : `"${trimmed}"`;
};

const partSizeAt = (partSize, totalParts, fileSize, partNumber) =>
  partNumber < totalParts ? partSize : fileSize - partSize * (totalParts - 1);

/** XHR PUT so the browser reports real upload progress for each presigned part. */
function putBlob({ url, blob, headers, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadCancelledError('Upload cancelled.'));
      return;
    }
    const xhr = new XMLHttpRequest();
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      fn(value);
    };
    function onAbort() {
      try {
        xhr.abort();
      } catch {
        /* noop */
      }
    }
    xhr.open('PUT', url, true);
    for (const [name, value] of Object.entries(headers || {})) {
      try {
        xhr.setRequestHeader(name, value);
      } catch {
        /* noop */
      }
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(event.loaded, event.total), event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(blob.size, blob.size);
        finish(resolve, { status: xhr.status, etag: normEtag(xhr.getResponseHeader('ETag')) });
        return;
      }
      let detail = '';
      try {
        const body = JSON.parse(xhr.responseText);
        if (body?.Code) detail = ` (${body.Code})`;
      } catch {
        /* noop */
      }
      const failure = new TigrisApiError(`Upload request failed (HTTP ${xhr.status})${detail}.`, {
        status: xhr.status,
        retriable: xhr.status === 408 || xhr.status === 429 || xhr.status >= 500,
      });
      failure.expired = xhr.status === 403;
      finish(reject, failure);
    };
    xhr.onerror = () =>
      finish(
        reject,
        new TigrisApiError('Network error while uploading. The upload can be resumed from the last completed part.', {
          retriable: true,
          code: 'network_error',
        }),
      );
    xhr.ontimeout = () =>
      finish(reject, new TigrisApiError('The upload timed out. Press Save again to resume.', { retriable: true, code: 'timeout' }));
    xhr.onabort = () => finish(reject, new UploadCancelledError('Upload cancelled.'));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    xhr.send(blob);
  });
}

/* ------------------------------ upload flow ------------------------------ */

const inFlightUploads = new Map();

/**
 * Upload one file (video or thumbnail) to Tigris with progress, retries and resume.
 *
 * @returns {Promise<{key: string, url: string, size: number, mode: 'single'|'multipart', contentType: string}>}
 */
export function uploadFileToTigris({ projectId, kind, file, onProgress, onRetry, onStatus, signal }) {
  const resumeId = resumeIdFor(projectId, kind, file);
  // Never run the exact same file for the same project twice in parallel.
  if (inFlightUploads.has(resumeId)) return inFlightUploads.get(resumeId);
  const job = runUpload({ projectId, kind, file, resumeId, onProgress, onRetry, onStatus, signal }).finally(() => {
    inFlightUploads.delete(resumeId);
  });
  inFlightUploads.set(resumeId, job);
  return job;
}

async function runUpload({ projectId, kind, file, resumeId, onProgress, onRetry, onStatus, signal }) {
  const contentType = file.type || '';
  const report = (ratio, loaded, extra = {}) => {
    const safe = Math.min(1, Math.max(0, Number(ratio) || 0));
    onProgress?.({ ratio: safe, loaded: Math.round(loaded || 0), total: file.size, ...extra });
  };

  let saved = readResume(resumeId);

  // 1) Resume a multipart session: ask Tigris which parts really exist.
  if (saved?.mode === 'multipart' && saved.key && saved.uploadId) {
    onStatus?.('Checking the interrupted upload');
    try {
      const listed = await tigrisApi('list-parts', { key: saved.key, uploadId: saved.uploadId }, { signal });
      const parts = (listed.parts || []).map((part) => ({
        partNumber: Number(part.partNumber),
        etag: normEtag(part.etag),
        size: Number(part.size) || 0,
      }));
      saved = { ...saved, parts };
      return await runMultipart({
        projectId,
        kind,
        file,
        resumeId,
        key: saved.key,
        uploadId: saved.uploadId,
        partSize: saved.partSize,
        totalParts: saved.totalParts,
        publicUrl: saved.publicUrl,
        contentType: saved.contentType || contentType,
        parts,
        onProgress: report,
        onRetry,
        onStatus,
        signal,
      });
    } catch (error) {
      if (error instanceof UploadCancelledError) throw error;
      if (error?.status === 404 || error?.code === 'no_such_upload') {
        clearResume(resumeId);
        saved = null;
      } else {
        throw error;
      }
    }
  }

  // 2) Start (or refresh) the upload. A saved single-upload key is reused so retries overwrite the same object.
  onStatus?.('Preparing upload');
  let start;
  try {
    start = await tigrisApi(
      'start-upload',
      {
        kind,
        projectId,
        fileName: file.name,
        contentType,
        size: file.size,
        ...(saved?.key ? { resumeKey: saved.key } : {}),
      },
      { signal },
    );
  } catch (error) {
    if (error instanceof UploadCancelledError) throw error;
    if (saved?.key && (error?.status === 400 || error?.status === 404)) {
      clearResume(resumeId);
      start = await tigrisApi('start-upload', { kind, projectId, fileName: file.name, contentType, size: file.size }, { signal });
    } else {
      throw error;
    }
  }

  if (start.mode === 'multipart') {
    return runMultipart({
      projectId,
      kind,
      file,
      resumeId,
      key: start.key,
      uploadId: start.uploadId,
      partSize: start.partSize,
      totalParts: start.totalParts,
      publicUrl: start.publicUrl,
      contentType: start.contentType || contentType,
      initialUrls: new Map((start.parts || []).map((part) => [Number(part.partNumber), part.url])),
      parts: [],
      onProgress: report,
      onRetry,
      onStatus,
      signal,
    });
  }

  return runSingle({
    projectId,
    kind,
    resumeId,
    file,
    start,
    contentType: start.contentType || contentType,
    onProgress: report,
    onRetry,
    onStatus,
    signal,
  });
}

async function runSingle({ projectId, kind, resumeId, file, start, contentType, onProgress, onRetry, onStatus, signal }) {
  const record = { mode: 'single', key: start.key, publicUrl: start.publicUrl, contentType, size: file.size };
  saveResume(resumeId, record);
  let uploadUrl = start.uploadUrl;
  const headers = start.headers || { 'Content-Type': contentType || 'application/octet-stream' };
  const maxAttempts = 3;

  try {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (signal?.aborted) throw new UploadCancelledError('Upload cancelled.');
      try {
        onStatus?.(`Uploading ${file.name}`);
        await putBlob({
          url: uploadUrl,
          blob: file,
          headers,
          signal,
          onProgress: (loaded, total) => onProgress(loaded / Math.max(1, total), loaded),
        });
        // Server-side post-upload verification (real size <= limit, exact match with the
        // declared size). During the rollout window an older deployed function may not
        // know 'verify-upload' yet — only hard integrity codes abort the upload then.
        try {
          await tigrisApi('verify-upload', { key: start.key, expectedSize: file.size }, { signal });
        } catch (verifyError) {
          if (verifyError?.code === 'file_too_large' || verifyError?.code === 'size_mismatch') throw verifyError;
          console.warn('[tigris] post-upload verification skipped:', verifyError?.message || verifyError);
        }
        clearResume(resumeId);
        onProgress(1, file.size);
        return { key: start.key, url: start.publicUrl, size: file.size, mode: 'single', contentType };
      } catch (error) {
        if (error instanceof UploadCancelledError || signal?.aborted) throw new UploadCancelledError('Upload cancelled.');
        const canRetry = attempt < maxAttempts - 1;
        if (!canRetry) throw error;
        const delay = 1500 * (attempt + 1);
        onRetry?.({ attempt: attempt + 1, retries: maxAttempts - 1, delay, error });
        await sleep(delay, signal);
        if (error?.expired) {
          // Presigned URL expired: ask the function for a fresh URL for the same key.
          const refreshed = await tigrisApi(
            'start-upload',
            { kind, projectId, fileName: file.name, contentType, size: file.size, resumeKey: start.key },
            { signal },
          ).catch(() => null);
          if (refreshed?.mode === 'single' && refreshed.uploadUrl) uploadUrl = refreshed.uploadUrl;
        }
      }
    }
  } catch (error) {
    if (error instanceof UploadCancelledError || signal?.aborted) {
      clearResume(resumeId);
      throw new UploadCancelledError('Upload cancelled.');
    }
    if (error instanceof TigrisApiError && !error.retriable) clearResume(resumeId);
    if (error instanceof TigrisApiError && error.retriable) {
      error.message = `${error.message} Press Save again to resume — the same object key is reused, so no duplicate file is created.`;
    }
    throw error;
  }
  throw new TigrisApiError('The upload did not finish. Press Save again to resume.', { retriable: true });
}

async function runMultipart({
  projectId,
  kind,
  file,
  resumeId,
  key,
  uploadId,
  partSize,
  totalParts,
  publicUrl,
  contentType,
  initialUrls = new Map(),
  parts,
  onProgress,
  onRetry,
  onStatus,
  signal,
}) {
  const completed = new Map((parts || []).map((part) => [Number(part.partNumber), part]));
  const sizeOfPart = (partNumber) => partSizeAt(partSize, totalParts, file.size, partNumber);
  let completedBytes = 0;
  for (const part of completed.values()) completedBytes += Number(part.size) || sizeOfPart(Number(part.partNumber));

  const record = () => ({
    mode: 'multipart',
    key,
    uploadId,
    partSize,
    totalParts,
    publicUrl,
    contentType,
    size: file.size,
    parts: Array.from(completed.values()).sort((a, b) => a.partNumber - b.partNumber),
  });
  saveResume(resumeId, record());

  const urlByPart = new Map(initialUrls);
  const signOne = async (partNumber) => {
    const signed = await tigrisApi('sign-parts', { key, uploadId, partNumbers: [partNumber] }, { signal });
    const url = signed.parts?.[0]?.url;
    if (!url) throw new TigrisApiError('The storage API did not return a signed URL for this part.', { status: 502, retriable: true });
    urlByPart.set(partNumber, url);
    return url;
  };

  try {
    if (completed.size) onStatus?.(`Resuming upload (${completed.size}/${totalParts} parts already stored)`);
    const maxAttempts = 4;
    for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
      if (completed.has(partNumber)) continue;
      const startByte = (partNumber - 1) * partSize;
      const endByte = Math.min(file.size, startByte + partSize);
      const blob = file.slice(startByte, endByte);
      let uploaded = false;
      let lastError = null;

      for (let attempt = 0; attempt < maxAttempts && !uploaded; attempt += 1) {
        if (signal?.aborted) throw new UploadCancelledError('Upload cancelled.');
        try {
          let url = urlByPart.get(partNumber);
          if (!url || attempt > 0) {
            // Fresh URL on retry (the previous one may have expired on long uploads).
            url = await signOne(partNumber);
          }
          onStatus?.(`Uploading part ${partNumber} of ${totalParts}`);
          const result = await putBlob({
            url,
            blob,
            headers: { 'Content-Type': contentType || 'application/octet-stream' },
            signal,
            onProgress: (loaded) => onProgress((completedBytes + Math.min(loaded, blob.size)) / file.size, completedBytes + Math.min(loaded, blob.size), {
              partNumber,
              totalParts,
            }),
          });
          if (!result.etag) {
            const noEtag = new TigrisApiError(
              'Tigris did not expose the ETag response header. Add "ETag" to ExposeHeaders in the bucket CORS rules, then try again.',
              { status: 0, code: 'missing_etag' },
            );
            noEtag.fatal = true;
            throw noEtag;
          }
          completed.set(partNumber, { partNumber, etag: result.etag, size: blob.size });
          completedBytes += blob.size;
          saveResume(resumeId, record());
          onProgress(completedBytes / file.size, completedBytes, { partNumber, totalParts });
          uploaded = true;
        } catch (error) {
          if (error instanceof UploadCancelledError || signal?.aborted) throw new UploadCancelledError('Upload cancelled.');
          lastError = error;
          if (error?.fatal || (error instanceof TigrisApiError && !error.retriable && !error.expired)) break;
          if (attempt < maxAttempts - 1) {
            const delay = 1500 * 2 ** attempt;
            onRetry?.({ attempt: attempt + 1, retries: maxAttempts - 1, delay, error, partNumber, totalParts });
            await sleep(delay, signal);
          }
        }
      }

      if (!uploaded) {
        if (lastError?.status === 404) clearResume(resumeId);
        const reason = lastError?.message || 'Network error';
        const failure = new TigrisApiError(
          `Part ${partNumber} of ${totalParts} could not be uploaded (${reason}). ${completed.size} of ${totalParts} parts are safely stored — press Save again to resume from here.`,
          { status: lastError?.status || 0, code: lastError?.code || 'part_failed', retriable: true },
        );
        throw failure;
      }
    }

    // All parts uploaded → complete the multipart upload.
    onStatus?.('Finalising upload');
    const completeParts = Array.from(completed.values())
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((part) => ({ partNumber: part.partNumber, etag: part.etag }));

    let completedUpload = null;
    for (let attempt = 0; attempt < 3 && !completedUpload; attempt += 1) {
      try {
        completedUpload = await tigrisApi('complete-upload', { key, uploadId, parts: completeParts }, { signal });
      } catch (error) {
        if (error instanceof UploadCancelledError) throw error;
        if (error?.status === 404) clearResume(resumeId);
        if (attempt >= 2) throw error;
        onRetry?.({ attempt: attempt + 1, retries: 2, delay: 1500 * (attempt + 1), error });
        await sleep(1500 * (attempt + 1), signal);
      }
    }
    clearResume(resumeId);
    onProgress(1, file.size, { partNumber: totalParts, totalParts });
    return { key, url: completedUpload.url || publicUrl, size: file.size, mode: 'multipart', contentType };
  } catch (error) {
    if (error instanceof UploadCancelledError || signal?.aborted) {
      clearResume(resumeId);
      await tigrisApi('abort-upload', { key, uploadId }).catch(() => {});
      throw new UploadCancelledError('Upload cancelled.');
    }
    throw error;
  }
}
