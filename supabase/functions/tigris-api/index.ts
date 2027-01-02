/**
 * tigris-api — Supabase Edge Function (Deno)
 * ----------------------------------------------------------------------------
 * The ONLY place that holds the Tigris S3 credentials. The browser never sees
 * TIGRIS_ACCESS_KEY_ID / TIGRIS_SECRET_ACCESS_KEY or SUPABASE_SERVICE_ROLE_KEY:
 *
 *   admin browser ──(Supabase session JWT)──▶ tigris-api ──(SigV4)──▶ Tigris
 *                                               │
 *                                               └──(service role)──▶ Supabase (admin check, projects)
 *
 * Deploy with verify_jwt = false (see supabase/config.toml) because this
 * function verifies the caller itself: Supabase Auth user + public.admin_users.
 *
 * Actions (POST JSON, except GET/POST health):
 *   health, start-upload, sign-parts, list-parts, complete-upload, abort-upload,
 *   delete-objects, usage, migrate-legacy, rollback-legacy, list-migrations
 *
 * Required secrets (supabase secrets set ...):
 *   TIGRIS_ENDPOINT, TIGRIS_REGION, TIGRIS_BUCKET,
 *   TIGRIS_ACCESS_KEY_ID, TIGRIS_SECRET_ACCESS_KEY,
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 * Optional:
 *   TIGRIS_PUBLIC_BASE_URL, TIGRIS_USE_PRESIGNED_DOWNLOADS, TIGRIS_DOWNLOAD_TTL_SECONDS,
 *   TIGRIS_MAX_VIDEO_MB (500), TIGRIS_MAX_IMAGE_MB (10),
 *   TIGRIS_MULTIPART_THRESHOLD_MB (16), TIGRIS_PART_SIZE_MB (16),
 *   TIGRIS_UPLOAD_URL_TTL_SECONDS (900), ALLOWED_ORIGINS
 */
import { encodeKeyPath, presignUrl, s3Fetch, type QueryMap, type S3Config } from './sigv4.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */

declare const Deno: any;

const SERVICE = 'tigris-api';
const VIDEO_PREFIX = 'videos/';
const THUMB_PREFIX = 'thumbnails/';
const DEFAULT_ORIGINS = [
  'https://omaromaryasser6-cyber.github.io',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
].join(',');
const MB = 1024 * 1024;
const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const KEY_RE = /^[a-zA-Z0-9._/-]{3,300}$/;

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = '') {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function env(name: string, fallback = ''): string {
  try {
    const value = Deno.env.get(name);
    return value === undefined || value === null ? fallback : String(value).trim();
  } catch {
    return fallback;
  }
}

function numberEnv(name: string, fallback: number): number {
  const value = Number(env(name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function allowedOrigins(): string[] {
  return (env('ALLOWED_ORIGINS', DEFAULT_ORIGINS) || DEFAULT_ORIGINS)
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function corsFor(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version, range',
    'Access-Control-Expose-Headers': 'ETag, Content-Range, Content-Length, Accept-Ranges',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function wantOrigin(req: Request): string | null {
  const origin = req.headers.get('origin');
  if (!origin) return null;
  const normalized = origin.replace(/\/+$/, '');
  if (!allowedOrigins().includes(normalized)) {
    throw new HttpError(403, 'This origin is not allowed to call the storage API.', 'origin_not_allowed');
  }
  return origin;
}

function json(data: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

/* ------------------------------------------------------------------ config */

interface AppConfig {
  s3: S3Config;
  missing: string[];
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceKey: string;
  supabaseMissing: string[];
  publicBase: string;
  usePresignedDownloads: boolean;
  mediaProxy: boolean;
  downloadTtl: number;
  uploadTtl: number;
  maxVideoBytes: number;
  maxImageBytes: number;
  multipartThreshold: number;
  partSize: number;
}

function getConfig(): AppConfig {
  const bucket = env('TIGRIS_BUCKET');
  const accessKeyId = env('TIGRIS_ACCESS_KEY_ID');
  const secretAccessKey = env('TIGRIS_SECRET_ACCESS_KEY');
  const endpoint = env('TIGRIS_ENDPOINT', 'https://t3.storage.dev') || 'https://t3.storage.dev';
  const region = env('TIGRIS_REGION', 'auto') || 'auto';
  const missing: string[] = [];
  if (!bucket) missing.push('TIGRIS_BUCKET');
  if (!accessKeyId) missing.push('TIGRIS_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('TIGRIS_SECRET_ACCESS_KEY');

  const supabaseUrl = env('SUPABASE_URL').replace(/\/+$/, '');
  const supabaseAnonKey = env('SUPABASE_ANON_KEY');
  const supabaseServiceKey = env('SUPABASE_SERVICE_ROLE_KEY');
  const supabaseMissing: string[] = [];
  if (!supabaseUrl) supabaseMissing.push('SUPABASE_URL');
  if (!supabaseAnonKey) supabaseMissing.push('SUPABASE_ANON_KEY');
  if (!supabaseServiceKey) supabaseMissing.push('SUPABASE_SERVICE_ROLE_KEY');

  const maxVideoMb = Math.max(1, numberEnv('TIGRIS_MAX_VIDEO_MB', 500));
  const maxImageMb = Math.max(1, numberEnv('TIGRIS_MAX_IMAGE_MB', 10));
  const thresholdMb = Math.max(1, numberEnv('TIGRIS_MULTIPART_THRESHOLD_MB', 16));
  const partMb = Math.max(5, numberEnv('TIGRIS_PART_SIZE_MB', 16));
  const publicBase = (env('TIGRIS_PUBLIC_BASE_URL') || `https://${bucket || 'bucket'}.t3.tigrisfiles.io`).replace(/\/+$/, '');

  return {
    s3: {
      endpoint,
      region,
      bucket,
      accessKeyId,
      secretAccessKey,
      forcePathStyle: /^(1|true|yes)$/i.test(env('TIGRIS_FORCE_PATH_STYLE')),
      sessionToken: env('TIGRIS_SESSION_TOKEN') || undefined,
    },
    missing,
    configured: missing.length === 0,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceKey,
    supabaseMissing,
    publicBase,
    usePresignedDownloads: /^(1|true|yes)$/i.test(env('TIGRIS_USE_PRESIGNED_DOWNLOADS')),
    // Private buckets cannot serve permanent public URLs. When this is on, stored
    // media URLs point at this function's stable /media endpoint, which redirects
    // to a short-lived presigned GET (so DB links never expire).
    mediaProxy: /^(1|true|yes)$/i.test(env('TIGRIS_PUBLIC_MEDIA_PROXY')),
    downloadTtl: Math.min(7776000, Math.max(60, Math.floor(numberEnv('TIGRIS_DOWNLOAD_TTL_SECONDS', 7 * 24 * 3600)))),
    uploadTtl: Math.min(604800, Math.max(60, Math.floor(numberEnv('TIGRIS_UPLOAD_URL_TTL_SECONDS', 900)))),
    maxVideoBytes: Math.round(maxVideoMb * MB),
    maxImageBytes: Math.round(maxImageMb * MB),
    multipartThreshold: Math.round(thresholdMb * MB),
    partSize: Math.round(partMb * MB),
  };
}

function assertReady(cfg: AppConfig): void {
  const missing = [...cfg.missing, ...cfg.supabaseMissing];
  if (missing.length) {
    throw new HttpError(503, `Storage API is not configured. Missing server secrets: ${missing.join(', ')}.`, 'not_configured');
  }
}

async function objectUrl(cfg: AppConfig, key: string): Promise<string> {
  if (cfg.mediaProxy) {
    // Permanent, bucket-private-safe URL. The /media route signs a fresh GET on demand.
    return `${cfg.supabaseUrl}/functions/v1/${SERVICE}/media?key=${encodeURIComponent(key)}`;
  }
  if (cfg.usePresignedDownloads) {
    return presignUrl(cfg.s3, `/${key}`, { method: 'GET', expiresIn: cfg.downloadTtl });
  }
  return `${cfg.publicBase}/${encodeKeyPath(key)}`;
}

/** Public playback endpoint: stable function URL -> short-lived signed Tigris GET. */
function mediaKeyFromUrl(url: URL): string {
  let key = url.searchParams.get('key') || url.searchParams.get('media') || '';
  if (!key) {
    const match = url.pathname.match(/\/media\/(.+)$/);
    if (match) key = decodeURIComponent(match[1]);
  }
  key = String(key).trim();
  if (!key) throw new HttpError(400, 'Missing media key.', 'invalid_key');
  if (key.startsWith('/') || key.includes('\\') || key.includes('..') || /[\u0000-\u001f]/.test(key)) {
    throw new HttpError(400, 'Invalid media key.', 'invalid_key');
  }
  if (!key.startsWith(VIDEO_PREFIX) && !key.startsWith(THUMB_PREFIX)) {
    throw new HttpError(403, 'This key is not publicly readable.', 'invalid_key');
  }
  if (!KEY_RE.test(key)) throw new HttpError(400, 'Invalid media key.', 'invalid_key');
  return key;
}

async function actionMedia(cfg: AppConfig, url: URL, corsHeaders: Record<string, string>): Promise<Response> {
  assertReady(cfg);
  const key = mediaKeyFromUrl(url);
  // The redirect target is short-lived; browsers re-request the stable /media URL
  // on every fresh page load, so stored links keep working indefinitely.
  const location = await presignUrl(cfg.s3, `/${key}`, { method: 'GET', expiresIn: 3600 });
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

/* -------------------------------------------------------------- supabase */

function serviceHeaders(cfg: AppConfig, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: cfg.supabaseServiceKey,
    Authorization: `Bearer ${cfg.supabaseServiceKey}`,
    Accept: 'application/json',
    ...extra,
  };
}

async function sbRest(cfg: AppConfig, path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<Response> {
  const headers = serviceHeaders(cfg);
  if (init.prefer) headers.Prefer = init.prefer;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${cfg.supabaseUrl}/rest/v1/${path}`, {
    method: init.method || 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function sbJson(cfg: AppConfig, path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<any> {
  const res = await sbRest(cfg, path, init);
  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message = data?.message || data?.error_description || data?.error || `Database request failed (${res.status}).`;
    throw new HttpError(res.status === 404 ? 404 : 502, message, data?.code || 'database_error');
  }
  return data;
}

async function getProject(cfg: AppConfig, projectId: string): Promise<any | null> {
  const rows = await sbJson(cfg, `projects?select=*&id=eq.${encodeURIComponent(projectId)}&limit=1`);
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function verifyAdmin(cfg: AppConfig, req: Request): Promise<{ id: string; email?: string }> {
  const header = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Sign in to the admin dashboard first.', 'missing_session');

  let userRes: Response;
  try {
    userRes = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: cfg.supabaseAnonKey, Accept: 'application/json' },
    });
  } catch {
    throw new HttpError(502, 'Could not reach Supabase Auth to verify your session.', 'auth_unreachable');
  }
  if (!userRes.ok) throw new HttpError(401, 'Your admin session is invalid or has expired. Sign in again.', 'invalid_session');
  const user = await userRes.json().catch(() => null);
  if (!user?.id) throw new HttpError(401, 'Your admin session is invalid or has expired. Sign in again.', 'invalid_session');

  const adminRes = await sbRest(cfg, `admin_users?select=user_id&user_id=eq.${encodeURIComponent(user.id)}&limit=1`);
  if (!adminRes.ok) throw new HttpError(502, 'Could not verify admin access.', 'admin_check_failed');
  const admins = await adminRes.json().catch(() => []);
  if (!Array.isArray(admins) || admins.length === 0) {
    throw new HttpError(403, 'This account is not listed in public.admin_users.', 'not_admin');
  }
  return { id: String(user.id), email: user.email };
}

/* ---------------------------------------------------------------- helpers */

function xmlDecode(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function xmlTag(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`).exec(xml);
  return match ? xmlDecode(match[1].trim()) : '';
}

function xmlBlocks(xml: string, tag: string): string[] {
  const blocks: string[] = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) blocks.push(match[1]);
  return blocks;
}

function s3ErrorInfo(xml: string): { code: string; message: string } {
  return { code: xmlTag(xml, 'Code'), message: xmlTag(xml, 'Message') };
}

async function s3Fail(res: Response, context: string): Promise<HttpError> {
  const text = await res.text().catch(() => '');
  const info = s3ErrorInfo(text);
  const detail = info.code || info.message ? ` (${info.code || info.message})` : '';
  return new HttpError(502, `${context}${detail}.`, info.code || 'storage_error');
}

function quoteEtag(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('"') ? trimmed : `"${trimmed}"`;
}

function unquoteEtag(raw: string): string {
  return (raw || '').trim().replace(/^"|"$/g, '');
}

function isProjectId(value: unknown): value is string {
  return typeof value === 'string' && PROJECT_ID_RE.test(value);
}

function isSafeMediaKey(key: unknown, projectId?: string): key is string {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return false;
  if (key.includes('..') || key.includes('//')) return false;
  const allowedPrefix = key.startsWith(VIDEO_PREFIX) || key.startsWith(THUMB_PREFIX);
  if (!allowedPrefix) return false;
  if (projectId) {
    const rest = key.startsWith(VIDEO_PREFIX) ? key.slice(VIDEO_PREFIX.length) : key.slice(THUMB_PREFIX.length);
    return rest.startsWith(`${projectId}/`);
  }
  return true;
}

function safeName(name: string, fallbackExt: string): string {
  const raw = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  const dot = raw.lastIndexOf('.');
  const extRaw = dot >= 0 ? raw.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const ext = (extRaw || fallbackExt).slice(0, 8);
  const base = (dot >= 0 ? raw.slice(0, dot) : raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'file'}.${ext}`;
}

const VIDEO_EXT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
};
const IMAGE_EXT_TYPES: Record<string, string> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  avif: 'image/avif',
};

function extOf(name: string): string {
  const clean = String(name || '').split('?')[0];
  const base = clean.split('/').pop() || '';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
}

function normalizeContentType(kind: string, fileName: string, provided: unknown, fallbackExt = ''): string {
  const ext = extOf(fileName) || fallbackExt;
  const allowed = kind === 'video' ? VIDEO_EXT_TYPES : IMAGE_EXT_TYPES;
  const mapped = allowed[ext];
  if (!mapped) throw new HttpError(415, kind === 'video' ? 'Unsupported video type. Use MP4, WebM or MOV.' : 'Unsupported image type. Use WebP, JPG, PNG or AVIF.', 'unsupported_type');
  const type = String(provided || '').toLowerCase().split(';')[0].trim();
  if (type && type !== 'application/octet-stream' && !Object.values(allowed).includes(type)) {
    throw new HttpError(415, 'The file MIME type does not match the allowed formats for this upload.', 'unsupported_type');
  }
  return mapped;
}

function extensionForContentType(contentType: string): string {
  for (const [ext, type] of Object.entries({ ...VIDEO_EXT_TYPES, ...IMAGE_EXT_TYPES })) {
    if (type === contentType) return ext === 'jpeg' ? 'jpg' : ext;
  }
  return 'bin';
}

function makeKey(kind: string, projectId: string, fileName: string, contentType?: string): string {
  const prefix = kind === 'video' ? VIDEO_PREFIX : THUMB_PREFIX;
  const fallbackExt = contentType ? extensionForContentType(contentType) : 'bin';
  // Full UUID entropy (32 hex chars): object keys are capability-bearing for the public
  // /media route, so they must stay unguessable even when the timestamp is known.
  const random = (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).replace(/-/g, '');
  return `${prefix}${projectId}/${Date.now()}-${random}-${safeName(fileName, fallbackExt)}`;
}

async function presignPartUrls(cfg: AppConfig, key: string, uploadId: string, partNumbers: number[]): Promise<Array<{ partNumber: number; url: string }>> {
  return Promise.all(
    partNumbers.map(async (partNumber) => ({
      partNumber,
      url: await presignUrl(cfg.s3, `/${key}`, {
        method: 'PUT',
        query: { partNumber: String(partNumber), uploadId },
        expiresIn: cfg.uploadTtl,
      }),
    })),
  );
}

async function listUploadedParts(cfg: AppConfig, key: string, uploadId: string): Promise<Array<{ partNumber: number; etag: string; size: number }>> {
  const parts: Array<{ partNumber: number; etag: string; size: number }> = [];
  let marker = '';
  for (let page = 0; page < 20; page += 1) {
    const query: QueryMap = { uploadId };
    if (marker) query['part-number-marker'] = marker;
    const res = await s3Fetch(cfg.s3, 'GET', `/${key}`, { query });
    if (res.status === 404) throw new HttpError(404, 'This upload session no longer exists. Start the upload again.', 'no_such_upload');
    const text = await res.text();
    if (!res.ok) {
      const info = s3ErrorInfo(text);
      if (info.code === 'NoSuchUpload') throw new HttpError(404, 'This upload session no longer exists. Start the upload again.', 'no_such_upload');
      throw new HttpError(502, `Could not read uploaded parts (${info.code || res.status}).`, info.code || 'list_parts_failed');
    }
    for (const block of xmlBlocks(text, 'Part')) {
      const partNumber = Number(xmlTag(block, 'PartNumber'));
      const etag = quoteEtag(xmlTag(block, 'ETag'));
      const size = Number(xmlTag(block, 'Size')) || 0;
      if (partNumber > 0 && etag) parts.push({ partNumber, etag, size });
    }
    const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(text);
    if (!truncated) break;
    marker = xmlTag(text, 'NextPartNumberMarker');
    if (!marker) break;
  }
  return parts.sort((a, b) => a.partNumber - b.partNumber);
}

async function listObjects(cfg: AppConfig, prefix: string): Promise<Array<{ key: string; size: number; lastModified: string }>> {
  const items: Array<{ key: string; size: number; lastModified: string }> = [];
  let token = '';
  for (let page = 0; page < 500; page += 1) {
    const query: QueryMap = { 'list-type': '2', prefix, 'max-keys': '1000' };
    if (token) query['continuation-token'] = token;
    const res = await s3Fetch(cfg.s3, 'GET', '/', { query });
    const text = await res.text();
    if (!res.ok) {
      const info = s3ErrorInfo(text);
      throw new HttpError(502, `Could not read storage usage (${info.code || res.status}).`, info.code || 'list_failed');
    }
    for (const block of xmlBlocks(text, 'Contents')) {
      const key = xmlTag(block, 'Key');
      if (!key) continue;
      items.push({
        key,
        size: Math.max(0, Number(xmlTag(block, 'Size')) || 0),
        lastModified: xmlTag(block, 'LastModified'),
      });
    }
    const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(text);
    if (!truncated) break;
    token = xmlTag(text, 'NextContinuationToken');
    if (!token) break;
  }
  return items;
}

/* ------------------------------------------------------------------ actions */

async function actionStartUpload(cfg: AppConfig, body: any): Promise<any> {
  const kind = body.kind === 'thumbnail' ? 'thumbnail' : body.kind === 'video' ? 'video' : '';
  if (!kind) throw new HttpError(400, 'kind must be "video" or "thumbnail".', 'invalid_kind');
  if (!isProjectId(body.projectId)) throw new HttpError(400, 'Invalid projectId.', 'invalid_project');
  const fileName = String(body.fileName || '').trim();
  if (!fileName || fileName.length > 180) throw new HttpError(400, 'Invalid file name.', 'invalid_file_name');
  const size = Number(body.size);
  if (!Number.isFinite(size) || size <= 0 || !Number.isInteger(size)) throw new HttpError(400, 'Invalid file size.', 'invalid_size');
  const limit = kind === 'video' ? cfg.maxVideoBytes : cfg.maxImageBytes;
  if (size > limit) {
    throw new HttpError(413, `File is too large. Maximum ${kind === 'video' ? 'video' : 'image'} size is ${Math.round(limit / MB)} MB.`, 'file_too_large');
  }
  const contentType = normalizeContentType(kind, fileName, body.contentType);

  let key: string;
  if (body.resumeKey !== undefined && body.resumeKey !== null && body.resumeKey !== '') {
    if (!isSafeMediaKey(body.resumeKey, body.projectId)) throw new HttpError(400, 'Invalid resumeKey.', 'invalid_resume_key');
    const expectedPrefix = kind === 'video' ? VIDEO_PREFIX : THUMB_PREFIX;
    if (!String(body.resumeKey).startsWith(`${expectedPrefix}${body.projectId}/`)) {
      throw new HttpError(400, 'resumeKey does not belong to this project/kind.', 'invalid_resume_key');
    }
    key = body.resumeKey;
  } else {
    key = makeKey(kind, body.projectId, fileName, contentType);
  }

  const publicUrl = await objectUrl(cfg, key);
  if (size <= cfg.multipartThreshold) {
    const uploadUrl = await presignUrl(cfg.s3, `/${key}`, { method: 'PUT', expiresIn: cfg.uploadTtl });
    return { mode: 'single', key, uploadUrl, method: 'PUT', headers: { 'Content-Type': contentType }, expiresIn: cfg.uploadTtl, size, contentType, publicUrl };
  }

  const res = await s3Fetch(cfg.s3, 'POST', `/${key}`, { query: { uploads: '' }, headers: { 'content-type': contentType } });
  const text = await res.text();
  if (!res.ok) {
    const info = s3ErrorInfo(text);
    throw new HttpError(502, `Could not start the multipart upload${info.code ? ` (${info.code})` : ''}.`, info.code || 'create_multipart_failed');
  }
  const uploadId = xmlTag(text, 'UploadId');
  if (!uploadId) throw new HttpError(502, 'The storage provider did not return an upload id.', 'create_multipart_failed');
  const totalParts = Math.ceil(size / cfg.partSize);
  if (totalParts > 10000) throw new HttpError(400, 'This file needs too many parts. Increase TIGRIS_PART_SIZE_MB.', 'too_many_parts');
  const parts = await presignPartUrls(cfg, key, uploadId, Array.from({ length: totalParts }, (_, index) => index + 1));
  return { mode: 'multipart', key, uploadId, partSize: cfg.partSize, totalParts, parts, expiresIn: cfg.uploadTtl, size, contentType, publicUrl };
}

async function actionSignParts(cfg: AppConfig, body: any): Promise<any> {
  const key = body.key;
  const uploadId = String(body.uploadId || '');
  if (!isSafeMediaKey(key)) throw new HttpError(400, 'Invalid object key.', 'invalid_key');
  if (!uploadId || uploadId.length > 1024) throw new HttpError(400, 'Invalid uploadId.', 'invalid_upload');
  const requested = Array.isArray(body.partNumbers) ? body.partNumbers : [];
  if (!requested.length || requested.length > 200) throw new HttpError(400, 'partNumbers must contain 1–200 part numbers.', 'invalid_parts');
  const numbers: number[] = [];
  for (const raw of requested) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 10000) throw new HttpError(400, 'Invalid part number.', 'invalid_parts');
    if (!numbers.includes(n)) numbers.push(n);
  }
  const parts = await presignPartUrls(cfg, key, uploadId, numbers);
  return { key, uploadId, parts, expiresIn: cfg.uploadTtl };
}

async function actionListParts(cfg: AppConfig, body: any): Promise<any> {
  const key = body.key;
  const uploadId = String(body.uploadId || '');
  if (!isSafeMediaKey(key)) throw new HttpError(400, 'Invalid object key.', 'invalid_key');
  if (!uploadId) throw new HttpError(400, 'Invalid uploadId.', 'invalid_upload');
  const parts = await listUploadedParts(cfg, key, uploadId);
  return { key, uploadId, parts };
}

async function actionCompleteUpload(cfg: AppConfig, body: any): Promise<any> {
  const key = body.key;
  const uploadId = String(body.uploadId || '');
  if (!isSafeMediaKey(key)) throw new HttpError(400, 'Invalid object key.', 'invalid_key');
  if (!uploadId) throw new HttpError(400, 'Invalid uploadId.', 'invalid_upload');
  const rawParts = Array.isArray(body.parts) ? body.parts : [];
  if (!rawParts.length || rawParts.length > 10000) throw new HttpError(400, 'Upload parts are missing.', 'invalid_parts');
  const seen = new Set<number>();
  const parts = rawParts
    .map((part: any) => ({ partNumber: Number(part.partNumber), etag: quoteEtag(String(part.etag || '')) }))
    .filter((part: any) => {
      const ok = Number.isInteger(part.partNumber) && part.partNumber >= 1 && part.partNumber <= 10000 && part.etag.length > 2 && !seen.has(part.partNumber);
      if (ok) seen.add(part.partNumber);
      return ok;
    })
    .sort((a: any, b: any) => a.partNumber - b.partNumber);
  if (parts.length !== rawParts.length) throw new HttpError(400, 'One or more parts are invalid or duplicated.', 'invalid_parts');

  const xml =
    '<CompleteMultipartUpload>' +
    parts.map((part: any) => `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${xmlEscape(part.etag)}</ETag></Part>`).join('') +
    '</CompleteMultipartUpload>';
  const res = await s3Fetch(cfg.s3, 'POST', `/${key}`, { query: { uploadId }, body: xml, headers: { 'content-type': 'application/xml' } });
  const text = await res.text();
  if (!res.ok || /<Error>/.test(text)) {
    const info = s3ErrorInfo(text);
    throw new HttpError(502, `Could not finish the multipart upload${info.code ? ` (${info.code})` : ''}.`, info.code || 'complete_failed');
  }
  // Post-upload integrity check: the browser declares the size at start-upload, but the
  // actual bytes arrive via presigned URLs. Verify the assembled object really respects
  // the server-side limit; delete and reject it if it does not.
  await assertObjectWithinLimit(cfg, key);
  return { ok: true, key, uploadId, etag: quoteEtag(xmlTag(text, 'ETag')), url: await objectUrl(cfg, key) };
}

/**
 * HEAD the just-uploaded object and enforce the server-side size limit for its kind.
 * On violation the object is deleted and a 413 is raised. If HEAD itself fails we log and
 * let the upload stand (fail-open for availability; the presigned URLs already constrained
 * what could be written, and a HEAD outage must not break every legitimate upload).
 */
async function assertObjectWithinLimit(cfg: AppConfig, key: string): Promise<number | null> {
  let head: Response;
  try {
    head = await s3Fetch(cfg.s3, 'HEAD', `/${key}`);
  } catch (error) {
    console.error(`[${SERVICE}] post-upload HEAD failed for ${key}`, error instanceof Error ? error.message : String(error));
    return null;
  }
  if (!head.ok) {
    console.error(`[${SERVICE}] post-upload HEAD returned ${head.status} for ${key}`);
    return null;
  }
  const size = Number(head.headers.get('content-length') || '');
  if (!Number.isFinite(size) || size < 0) return null;
  const limit = key.startsWith(VIDEO_PREFIX) ? cfg.maxVideoBytes : cfg.maxImageBytes;
  if (size > limit) {
    await s3Fetch(cfg.s3, 'DELETE', `/${key}`).catch(() => null);
    throw new HttpError(
      413,
      `Uploaded object is ${Math.round(size / MB)} MB, over the ${Math.round(limit / MB)} MB server limit. It was deleted.`,
      'file_too_large',
    );
  }
  return size;
}

/**
 * Single-part uploads PUT directly to a presigned URL with no server callback, so the
 * browser calls this right after the PUT: the object must exist, respect the size limit,
 * and (when the client declares expectedSize) match it exactly. Violations are deleted.
 */
async function actionVerifyUpload(cfg: AppConfig, body: any): Promise<any> {
  const key = body.key;
  if (!isSafeMediaKey(key)) throw new HttpError(400, 'Invalid object key.', 'invalid_key');
  const expected = Number(body.expectedSize);
  const size = await assertObjectWithinLimit(cfg, key);
  if (size === null) {
    // assertObjectWithinLimit only returns null when HEAD failed and it already logged;
    // distinguish "missing object" (real problem) from a transient HEAD error by probing again.
    const head = await s3Fetch(cfg.s3, 'HEAD', `/${key}`).catch(() => null);
    if (!head || !head.ok) throw new HttpError(400, 'Uploaded object could not be verified. Upload it again.', 'verify_failed');
    const retrySize = Number(head.headers.get('content-length') || '');
    if (!Number.isFinite(retrySize)) throw new HttpError(400, 'Uploaded object could not be verified. Upload it again.', 'verify_failed');
  }
  if (Number.isFinite(expected) && expected > 0 && size !== null && Math.abs(size - expected) > 0) {
    await s3Fetch(cfg.s3, 'DELETE', `/${key}`).catch(() => null);
    throw new HttpError(400, 'Uploaded object size does not match the declared size. It was deleted.', 'size_mismatch');
  }
  return { ok: true, key, size };
}

async function actionAbortUpload(cfg: AppConfig, body: any): Promise<any> {
  const key = body.key;
  const uploadId = String(body.uploadId || '');
  if (!isSafeMediaKey(key)) throw new HttpError(400, 'Invalid object key.', 'invalid_key');
  if (!uploadId) throw new HttpError(400, 'Invalid uploadId.', 'invalid_upload');
  const res = await s3Fetch(cfg.s3, 'DELETE', `/${key}`, { query: { uploadId } });
  if (res.status !== 204 && res.status !== 200 && res.status !== 404) {
    throw await s3Fail(res, 'Could not cancel the multipart upload');
  }
  await res.text().catch(() => '');
  return { ok: true, aborted: true, key, uploadId };
}

async function actionDeleteObjects(cfg: AppConfig, body: any): Promise<any> {
  const keys = Array.isArray(body.keys) ? body.keys : [];
  if (!keys.length || keys.length > 100) throw new HttpError(400, 'keys must contain 1–100 object keys.', 'invalid_keys');
  const invalid = keys.filter((key: any) => !isSafeMediaKey(key));
  if (invalid.length) throw new HttpError(400, 'Only uploaded videos/ and thumbnails/ objects can be deleted through this API.', 'invalid_key');
  const deleted: string[] = [];
  const failed: Array<{ key: string; error: string }> = [];
  const uniqueKeys = Array.from(new Set(keys.map(String)));
  const worker = async (queue: string[]) => {
    while (queue.length) {
      const key = queue.shift() as string;
      try {
        const res = await s3Fetch(cfg.s3, 'DELETE', `/${key}`);
        if (res.status === 204 || res.status === 200 || res.status === 404) {
          deleted.push(key);
        } else {
          const text = await res.text().catch(() => '');
          const info = s3ErrorInfo(text);
          failed.push({ key, error: info.code || `HTTP ${res.status}` });
        }
        await res.text().catch(() => '');
      } catch (error) {
        failed.push({ key, error: error instanceof Error ? error.message : 'network error' });
      }
    }
  };
  const queue = [...uniqueKeys];
  await Promise.all([worker(queue), worker(queue), worker(queue)]);
  if (failed.length) {
    const error = new HttpError(502, `Could not delete ${failed.length} file(s) from Tigris.`, 'delete_failed');
    (error as any).partial = { deleted, failed };
    throw error;
  }
  return { ok: true, deleted, failed };
}

async function actionUsage(cfg: AppConfig): Promise<any> {
  const [videoObjects, thumbObjects] = await Promise.all([listObjects(cfg, VIDEO_PREFIX), listObjects(cfg, THUMB_PREFIX)]);
  const [videos, thumbnails] = await Promise.all([
    Promise.all(
      videoObjects.map(async (item) => ({
        key: item.key,
        path: item.key,
        name: item.key.split('/').pop() || item.key,
        size: item.size,
        lastModified: item.lastModified,
        createdAt: item.lastModified,
        updatedAt: item.lastModified,
        url: await objectUrl(cfg, item.key),
        _time: Date.parse(item.lastModified) || 0,
      })),
    ),
    Promise.all(
      thumbObjects.map(async (item) => ({
        key: item.key,
        path: item.key,
        name: item.key.split('/').pop() || item.key,
        size: item.size,
        lastModified: item.lastModified,
        createdAt: item.lastModified,
        updatedAt: item.lastModified,
        url: await objectUrl(cfg, item.key),
        _time: Date.parse(item.lastModified) || 0,
      })),
    ),
  ]);
  const newest = (a: any, b: any) => b._time - a._time || String(b.name).localeCompare(String(a.name));
  videos.sort(newest);
  thumbnails.sort(newest);
  const videoBytes = videos.reduce((sum, item) => sum + item.size, 0);
  const thumbnailBytes = thumbnails.reduce((sum, item) => sum + item.size, 0);
  return {
    provider: 'tigris',
    bucket: cfg.s3.bucket,
    videos,
    thumbnails,
    videoBytes,
    thumbnailBytes,
    usedBytes: videoBytes + thumbnailBytes,
    checkedAt: Date.now(),
  };
}

function deriveSource(project: any, kind: string, supabaseUrl: string): { bucket: string; path: string; originalUrl: string; originalPosterUrl: string | null; contentType: string } {
  const bucket = kind === 'video' ? 'project-videos' : 'project-thumbnails';
  const originalUrl = kind === 'video' ? String(project.video_url || '') : String(project.thumbnail_url || project.poster_url || '');
  const originalPosterUrl = project.poster_url ? String(project.poster_url) : null;
  const storedPath = kind === 'video' ? project.video_path : project.thumbnail_path;
  let path = '';
  if (storedPath) {
    path = String(storedPath).replace(/^\/+/, '');
  } else {
    const marker = `/storage/v1/object/public/${bucket}/`;
    const index = originalUrl.indexOf(marker);
    if (index >= 0) {
      const raw = originalUrl.slice(index + marker.length).split('?')[0];
      try {
        path = raw.split('/').map((part) => decodeURIComponent(part)).join('/');
      } catch {
        path = raw;
      }
    }
  }
  if (!path || path.includes('..') || path.startsWith('/')) {
    throw new HttpError(409, 'This project has no legacy Supabase Storage file to migrate (it is bundled media or has no file).', 'nothing_to_migrate');
  }
  const contentType = normalizeContentType(kind, path);
  return { bucket, path, originalUrl, originalPosterUrl, contentType };
}

async function fetchChunkWithRetry(url: string, start: number, end: number): Promise<Uint8Array> {
  let lastError = '';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
      if (res.status === 200 || res.status === 206) {
        const buffer = new Uint8Array(await res.arrayBuffer());
        const expected = end - start + 1;
        if (buffer.byteLength === expected || (res.status === 200 && buffer.byteLength >= end + 1)) {
          return res.status === 200 ? buffer.slice(start, end + 1) : buffer;
        }
        lastError = `unexpected chunk size ${buffer.byteLength}/${expected}`;
      } else if (res.status === 404) {
        throw new HttpError(404, 'The legacy file was not found in Supabase Storage.', 'legacy_missing');
      } else {
        lastError = `HTTP ${res.status}`;
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      lastError = error instanceof Error ? error.message : 'network error';
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
  }
  throw new HttpError(502, `Could not read the legacy file from Supabase Storage (${lastError}).`, 'legacy_read_failed');
}

async function copyLegacyToTigris(cfg: AppConfig, sourceUrl: string, key: string, contentType: string, size: number): Promise<{ mode: string; etag: string }> {
  if (size <= cfg.multipartThreshold) {
    const res = await fetch(sourceUrl);
    if (!res.ok) throw new HttpError(res.status === 404 ? 404 : 502, 'Could not download the legacy file from Supabase Storage.', 'legacy_read_failed');
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength !== size) throw new HttpError(502, 'The legacy file changed while it was being copied. Try again.', 'legacy_size_changed');
    const put = await s3Fetch(cfg.s3, 'PUT', `/${key}`, { body: bytes, headers: { 'content-type': contentType } });
    const text = await put.text();
    if (!put.ok) {
      const info = s3ErrorInfo(text);
      throw new HttpError(502, `Could not copy the file to Tigris${info.code ? ` (${info.code})` : ''}.`, info.code || 'copy_failed');
    }
    return { mode: 'single', etag: quoteEtag(put.headers.get('etag') || '') };
  }

  const create = await s3Fetch(cfg.s3, 'POST', `/${key}`, { query: { uploads: '' }, headers: { 'content-type': contentType } });
  const createText = await create.text();
  if (!create.ok) {
    const info = s3ErrorInfo(createText);
    throw new HttpError(502, `Could not start the copy to Tigris${info.code ? ` (${info.code})` : ''}.`, info.code || 'copy_failed');
  }
  const uploadId = xmlTag(createText, 'UploadId');
  if (!uploadId) throw new HttpError(502, 'Tigris did not return an upload id for the copy.', 'copy_failed');
  try {
    const totalParts = Math.ceil(size / cfg.partSize);
    const completed: Array<{ partNumber: number; etag: string }> = [];
    for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
      const start = (partNumber - 1) * cfg.partSize;
      const end = Math.min(size - 1, start + cfg.partSize - 1);
      const chunk = await fetchChunkWithRetry(sourceUrl, start, end);
      let uploaded = false;
      let lastMessage = '';
      for (let attempt = 0; attempt < 4 && !uploaded; attempt += 1) {
        try {
          const put = await s3Fetch(cfg.s3, 'PUT', `/${key}`, {
            query: { partNumber: String(partNumber), uploadId },
            body: chunk,
          });
          const text = await put.text().catch(() => '');
          const etag = put.headers.get('etag') || xmlTag(text, 'ETag');
          if (put.ok && etag) {
            completed.push({ partNumber, etag: quoteEtag(etag) });
            uploaded = true;
          } else {
            lastMessage = s3ErrorInfo(text).code || `HTTP ${put.status}`;
          }
        } catch (error) {
          lastMessage = error instanceof Error ? error.message : 'network error';
        }
        if (!uploaded && attempt < 3) await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
      }
      if (!uploaded) throw new HttpError(502, `Could not copy part ${partNumber}/${totalParts} to Tigris (${lastMessage}).`, 'copy_part_failed');
    }
    const xml =
      '<CompleteMultipartUpload>' +
      completed.map((part) => `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${xmlEscape(part.etag)}</ETag></Part>`).join('') +
      '</CompleteMultipartUpload>';
    const done = await s3Fetch(cfg.s3, 'POST', `/${key}`, { query: { uploadId }, body: xml, headers: { 'content-type': 'application/xml' } });
    const doneText = await done.text();
    if (!done.ok || /<Error>/.test(doneText)) {
      const info = s3ErrorInfo(doneText);
      throw new HttpError(502, `Could not finish the copy to Tigris${info.code ? ` (${info.code})` : ''}.`, info.code || 'copy_failed');
    }
    return { mode: 'multipart', etag: quoteEtag(xmlTag(doneText, 'ETag')) };
  } catch (error) {
    await s3Fetch(cfg.s3, 'DELETE', `/${key}`, { query: { uploadId } }).then((res) => res.text().catch(() => '')).catch(() => {});
    throw error;
  }
}

async function actionMigrateLegacy(cfg: AppConfig, body: any): Promise<any> {
  if (!isProjectId(body.projectId)) throw new HttpError(400, 'Invalid projectId.', 'invalid_project');
  const kind = body.kind === 'thumbnail' ? 'thumbnail' : body.kind === 'video' ? 'video' : '';
  if (!kind) throw new HttpError(400, 'kind must be "video" or "thumbnail".', 'invalid_kind');
  const project = await getProject(cfg, body.projectId);
  if (!project) throw new HttpError(404, 'Project not found.', 'project_not_found');

  const currentStorage = kind === 'video' ? project.video_storage || 'supabase' : project.thumbnail_storage || 'supabase';
  if (currentStorage === 'tigris') {
    throw new HttpError(409, 'This file is already stored in Tigris.', 'already_tigris');
  }
  if (currentStorage === 'bundled') {
    throw new HttpError(409, 'This media is bundled with the static site — there is nothing to migrate.', 'nothing_to_migrate');
  }

  const source = deriveSource(project, kind, cfg.supabaseUrl);
  const canonicalSourceUrl = `${cfg.supabaseUrl}/storage/v1/object/public/${source.bucket}/${source.path.split('/').map(encodeURIComponent).join('/')}`;
  const head = await fetch(canonicalSourceUrl, { method: 'HEAD', headers: { Range: 'bytes=0-0' } });
  if (!head.ok && head.status !== 206) {
    throw new HttpError(head.status === 404 ? 404 : 502, head.status === 404 ? 'The legacy file was not found in Supabase Storage (the old file is left untouched).' : `Could not inspect the legacy file (HTTP ${head.status}).`, 'legacy_read_failed');
  }
  let size = 0;
  const range = head.headers.get('content-range') || '';
  const slash = range.lastIndexOf('/');
  if (slash >= 0) size = Number(range.slice(slash + 1)) || 0;
  if (!size) size = Number(head.headers.get('content-length')) || 0;
  if (!Number.isFinite(size) || size <= 0) throw new HttpError(422, 'The legacy file is empty or its size could not be read.', 'legacy_empty');
  const limit = kind === 'video' ? cfg.maxVideoBytes : cfg.maxImageBytes;
  if (size > limit) {
    throw new HttpError(413, `The legacy file is ${(size / MB).toFixed(1)} MB, above the configured ${Math.round(limit / MB)} MB limit.`, 'file_too_large');
  }

  const key = makeKey(kind, project.id, source.path, source.contentType);
  const copy = await copyLegacyToTigris(cfg, canonicalSourceUrl, key, source.contentType, size);
  const newUrl = await objectUrl(cfg, key);

  const patch =
    kind === 'video'
      ? { video_url: newUrl, video_path: key, video_storage: 'tigris' }
      : { thumbnail_url: newUrl, poster_url: newUrl, thumbnail_path: key, thumbnail_storage: 'tigris' };
  const revert =
    kind === 'video'
      ? { video_url: project.video_url, video_path: project.video_path ?? null, video_storage: project.video_storage || 'supabase' }
      : {
          thumbnail_url: project.thumbnail_url ?? null,
          poster_url: project.poster_url ?? null,
          thumbnail_path: project.thumbnail_path ?? null,
          thumbnail_storage: project.thumbnail_storage || 'supabase',
        };

  let updatedProject: any;
  try {
    const patched = await sbJson(cfg, `projects?id=eq.${encodeURIComponent(project.id)}`, {
      method: 'PATCH',
      body: patch,
      prefer: 'return=representation',
    });
    updatedProject = Array.isArray(patched) ? patched[0] : patched;
    if (!updatedProject) throw new HttpError(502, 'The project row was not updated.', 'project_update_failed');
  } catch (error) {
    // The copy exists in Tigris but the DB was not pointed at it — remove the orphan copy.
    await s3Fetch(cfg.s3, 'DELETE', `/${key}`).then((res) => res.text().catch(() => '')).catch(() => {});
    throw error;
  }

  const migrationRow = {
    project_id: project.id,
    kind,
    source_provider: 'supabase',
    source_bucket: source.bucket,
    source_path: source.path,
    source_url: source.originalUrl || canonicalSourceUrl,
    source_poster_url: source.originalPosterUrl,
    tigris_key: key,
    tigris_url: newUrl,
    bytes: size,
    status: 'copied',
  };

  let migration: any;
  try {
    const inserted = await sbJson(cfg, 'storage_migrations', { method: 'POST', body: migrationRow, prefer: 'return=representation' });
    migration = Array.isArray(inserted) ? inserted[0] : inserted;
  } catch (error) {
    // Roll the project row back so it keeps pointing at the untouched Supabase file.
    await sbRest(cfg, `projects?id=eq.${encodeURIComponent(project.id)}`, { method: 'PATCH', body: revert, prefer: 'return=minimal' }).catch(() => {});
    await s3Fetch(cfg.s3, 'DELETE', `/${key}`).then((res) => res.text().catch(() => '')).catch(() => {});
    throw error;
  }

  return {
    ok: true,
    migration,
    project: updatedProject,
    copyMode: copy.mode,
    note: 'The original Supabase Storage file was kept untouched. You can roll this migration back at any time.',
  };
}

async function actionRollbackLegacy(cfg: AppConfig, body: any): Promise<any> {
  const migrationId = String(body.migrationId || '').trim();
  if (!/^[0-9a-fA-F-]{36}$/.test(migrationId)) throw new HttpError(400, 'Invalid migrationId.', 'invalid_migration');
  const rows = await sbJson(cfg, `storage_migrations?select=*&id=eq.${encodeURIComponent(migrationId)}&limit=1`);
  const migration = Array.isArray(rows) && rows.length ? rows[0] : null;
  if (!migration) throw new HttpError(404, 'Migration record not found.', 'migration_not_found');
  if (migration.status !== 'copied') throw new HttpError(409, 'This migration was already rolled back.', 'already_reverted');

  const project = await getProject(cfg, migration.project_id);
  if (!project) throw new HttpError(404, 'The project no longer exists.', 'project_not_found');

  const isVideo = migration.kind === 'video';
  const currentKey = isVideo ? project.video_path : project.thumbnail_path;
  const currentStorage = isVideo ? project.video_storage : project.thumbnail_storage;
  if (currentStorage !== 'tigris' || currentKey !== migration.tigris_key) {
    throw new HttpError(
      409,
      'The project media changed after this migration, so rolling it back would overwrite newer work. Nothing was changed.',
      'project_changed',
    );
  }

  const sourceStorage = migration.source_path ? 'supabase' : 'bundled';
  const patch = isVideo
    ? { video_url: migration.source_url, video_path: migration.source_path || null, video_storage: sourceStorage }
    : {
        thumbnail_url: migration.source_url,
        poster_url: migration.source_poster_url || migration.source_url,
        thumbnail_path: migration.source_path || null,
        thumbnail_storage: sourceStorage,
      };
  const patched = await sbJson(cfg, `projects?id=eq.${encodeURIComponent(project.id)}`, {
    method: 'PATCH',
    body: patch,
    prefer: 'return=representation',
  });
  const updatedProject = Array.isArray(patched) ? patched[0] : patched;

  const reverted = await sbJson(cfg, `storage_migrations?id=eq.${encodeURIComponent(migrationId)}`, {
    method: 'PATCH',
    body: { status: 'reverted', reverted_at: new Date().toISOString() },
    prefer: 'return=representation',
  });

  let removedTigris = false;
  if (body.removeTigris === true) {
    try {
      const res = await s3Fetch(cfg.s3, 'DELETE', `/${migration.tigris_key}`);
      await res.text().catch(() => '');
      removedTigris = res.status === 204 || res.status === 200 || res.status === 404;
    } catch {
      removedTigris = false;
    }
  }

  return {
    ok: true,
    migration: Array.isArray(reverted) ? reverted[0] : reverted,
    project: updatedProject,
    removedTigris,
    note: 'The project points at its original Supabase Storage file again. The old file was never deleted.',
  };
}

async function actionListMigrations(cfg: AppConfig, body: any): Promise<any> {
  let path = 'storage_migrations?select=*&order=created_at.desc&limit=200';
  if (body.projectId) {
    if (!isProjectId(body.projectId)) throw new HttpError(400, 'Invalid projectId.', 'invalid_project');
    path += `&project_id=eq.${encodeURIComponent(body.projectId)}`;
  }
  const rows = await sbJson(cfg, path);
  return { migrations: Array.isArray(rows) ? rows : [] };
}

async function actionHealth(cfg: AppConfig): Promise<any> {
  return {
    ok: true,
    service: SERVICE,
    configured: cfg.configured && cfg.supabaseMissing.length === 0,
    storageConfigured: cfg.configured,
    supabaseConfigured: cfg.supabaseMissing.length === 0,
    missingTigris: cfg.missing,
    missingSupabase: cfg.supabaseMissing,
    limits: {
      maxVideoMb: Math.round(cfg.maxVideoBytes / MB),
      maxImageMb: Math.round(cfg.maxImageBytes / MB),
      multipartThresholdMb: Math.round(cfg.multipartThreshold / MB),
      partSizeMb: Math.round(cfg.partSize / MB),
      downloadMode: cfg.mediaProxy ? 'media-proxy' : cfg.usePresignedDownloads ? 'presigned' : 'public-bucket',
    },
  };
}

/* ------------------------------------------------------------------ router */

export async function handler(req: Request): Promise<Response> {
  let origin: string | null = null;
  let headers: Record<string, string> = {};
  try {
    origin = wantOrigin(req);
    headers = corsFor(origin);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'GET' && req.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, 405, headers);

    const cfg = getConfig();
    const url = new URL(req.url);
    const queryAction = url.searchParams.get('action') || '';

    if (req.method === 'GET') {
      const isMediaRoute =
        queryAction === 'media' ||
        url.searchParams.has('media') ||
        /(^|\/)media(\/|$)/.test(url.pathname);
      if (isMediaRoute) {
        return await actionMedia(cfg, url, headers);
      }
      if (queryAction === 'health' || queryAction === '') return json(await actionHealth(cfg), 200, headers);
      throw new HttpError(405, 'Use POST for storage actions.', 'method_not_allowed');
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      throw new HttpError(400, 'Request body must be valid JSON.', 'invalid_json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Request body must be a JSON object.', 'invalid_json');
    const action = String(body.action || queryAction || '');

    if (action === 'health') return json(await actionHealth(cfg), 200, headers);

    assertReady(cfg);

    // Every action except health is admin-only.
    const admin = await verifyAdmin(cfg, req);

    switch (action) {
      case 'start-upload':
        return json({ ok: true, ...(await actionStartUpload(cfg, body)) }, 200, headers);
      case 'sign-parts':
        return json({ ok: true, ...(await actionSignParts(cfg, body)) }, 200, headers);
      case 'list-parts':
        return json({ ok: true, ...(await actionListParts(cfg, body)) }, 200, headers);
      case 'complete-upload':
        return json(await actionCompleteUpload(cfg, body), 200, headers);
      case 'verify-upload':
        return json(await actionVerifyUpload(cfg, body), 200, headers);
      case 'abort-upload':
        return json(await actionAbortUpload(cfg, body), 200, headers);
      case 'delete-objects':
        return json(await actionDeleteObjects(cfg, body), 200, headers);
      case 'usage':
        return json({ ok: true, ...(await actionUsage(cfg)) }, 200, headers);
      case 'migrate-legacy':
        return json(await actionMigrateLegacy(cfg, body), 200, headers);
      case 'rollback-legacy':
        return json(await actionRollbackLegacy(cfg, body), 200, headers);
      case 'list-migrations':
        return json({ ok: true, ...(await actionListMigrations(cfg, body)) }, 200, headers);
      case 'whoami':
        return json({ ok: true, admin }, 200, headers);
      default:
        throw new HttpError(400, `Unknown action: ${action || '(none)'}`, 'unknown_action');
    }
  } catch (error) {
    if (error instanceof HttpError) {
      const payload: Record<string, unknown> = { ok: false, error: error.message, code: error.code };
      if ((error as any).partial) payload.partial = (error as any).partial;
      return json(payload, error.status, headers);
    }
    // Never echo raw exception details that might contain configuration values.
    console.error(`[${SERVICE}] unexpected error`, error instanceof Error ? error.message : String(error));
    return json({ ok: false, error: 'Unexpected storage API error. Check the function logs in Supabase.', code: 'internal_error' }, 500, headers);
  }
}

// Supabase Edge Functions (Deno) start serving when this module is evaluated.
// The exported handler also lets local test harnesses import it without Deno.
if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  Deno.serve(handler);
}
