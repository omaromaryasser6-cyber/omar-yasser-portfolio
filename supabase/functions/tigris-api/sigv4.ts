/**
 * Minimal AWS Signature Version 4 signer for S3-compatible storage (Tigris).
 * Uses only WebCrypto so the Edge Function has zero third-party dependencies.
 * Works in Deno (Supabase Edge Functions) and in modern browsers/Node 18+.
 */

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  sessionToken?: string;
}

export type QueryValue = string | number;
export type QueryMap = Record<string, QueryValue | undefined | null>;

const textEncoder = new TextEncoder();

/** RFC 3986 encoding (encodeURIComponent leaves !'()* untouched, AWS expects them encoded). */
export function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function encodeKeyPath(key: string): string {
  return key.split('/').map(rfc3986).join('/');
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(data: string | Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = typeof data === 'string' ? textEncoder.encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

async function hmac(key: Uint8Array | string, data: string): Promise<Uint8Array> {
  const raw = typeof key === 'string' ? textEncoder.encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(data));
  return new Uint8Array(sig);
}

function amzDate(now: Date): { amz: string; date: string } {
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amz, date: amz.slice(0, 8) };
}

function canonicalQuery(query: QueryMap = {}, exclude: string[] = []): string {
  const pairs: Array<[string, string]> = [];
  for (const [key, raw] of Object.entries(query)) {
    if (raw === undefined || raw === null) continue;
    if (exclude.includes(key)) continue;
    pairs.push([rfc3986(key), rfc3986(String(raw))]);
  }
  pairs.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

function hostAndPath(config: S3Config, keyPath: string): { host: string; canonicalUri: string; protocol: string } {
  const endpoint = new URL(config.endpoint);
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  const key = keyPath.startsWith('/') ? keyPath : `/${keyPath}`;
  if (config.forcePathStyle) {
    return {
      host: endpoint.host,
      canonicalUri: `${basePath}/${rfc3986(config.bucket)}${encodeKeyPath(key)}`,
      protocol: endpoint.protocol,
    };
  }
  return {
    host: `${config.bucket}.${endpoint.host}`,
    canonicalUri: `${basePath}${encodeKeyPath(key)}`,
    protocol: endpoint.protocol,
  };
}

function signingKey(secret: string, date: string, region: string, service: string): Promise<Uint8Array> {
  return hmac(`AWS4${secret}`, date)
    .then((kDate) => hmac(kDate, region))
    .then((kRegion) => hmac(kRegion, service))
    .then((kService) => hmac(kService, 'aws4_request'));
}

export interface PresignOptions {
  method?: string;
  query?: QueryMap;
  expiresIn?: number;
  now?: Date;
  headers?: Record<string, string>;
}

/** Create a presigned URL (query-string authentication). Defaults to GET, 900 s expiry. */
export async function presignUrl(config: S3Config, keyPath: string, options: PresignOptions = {}): Promise<string> {
  const method = (options.method || 'GET').toUpperCase();
  const now = options.now || new Date();
  const { amz, date } = amzDate(now);
  const region = config.region || 'auto';
  const service = 's3';
  const expiresIn = Math.max(1, Math.min(604800, Math.floor(options.expiresIn || 900)));
  const { host, canonicalUri, protocol } = hostAndPath(config, keyPath);

  const query: QueryMap = {
    ...(options.query || {}),
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${date}/${region}/${service}/aws4_request`,
    'X-Amz-Date': amz,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': 'host',
  };
  if (config.sessionToken) query['X-Amz-Security-Token'] = config.sessionToken;

  const cQuery = canonicalQuery(query);
  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [method, canonicalUri, cQuery, canonicalHeaders, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amz, scope, await sha256Hex(canonicalRequest)].join('\n');
  const key = await signingKey(config.secretAccessKey, date, region, service);
  const signature = toHex(await hmac(key, stringToSign));
  return `${protocol}//${host}${canonicalUri}?${cQuery}&X-Amz-Signature=${signature}`;
}

export interface SignedRequestOptions {
  query?: QueryMap;
  body?: Uint8Array | string | null;
  headers?: Record<string, string>;
  now?: Date;
}

/** Send a signed S3 request with fetch. Returns the raw Response. */
export async function s3Fetch(
  config: S3Config,
  method: string,
  keyPath: string,
  options: SignedRequestOptions = {},
): Promise<Response> {
  const upperMethod = method.toUpperCase();
  const now = options.now || new Date();
  const { amz, date } = amzDate(now);
  const region = config.region || 'auto';
  const service = 's3';
  const { host, canonicalUri, protocol } = hostAndPath(config, keyPath);

  const bodyBytes: Uint8Array =
    options.body === undefined || options.body === null
      ? new Uint8Array(0)
      : typeof options.body === 'string'
        ? textEncoder.encode(options.body)
        : options.body;
  const payloadHash = await sha256Hex(bodyBytes);

  const headers: Record<string, string> = {
    host,
    'x-amz-date': amz,
    'x-amz-content-sha256': payloadHash,
  };
  if (config.sessionToken) headers['x-amz-security-token'] = config.sessionToken;
  for (const [rawName, rawValue] of Object.entries(options.headers || {})) {
    const name = rawName.toLowerCase();
    if (name === 'host' || name === 'x-amz-date' || name === 'x-amz-content-sha256' || name === 'x-amz-security-token') continue;
    headers[name] = String(rawValue).trim().replace(/\s+/g, ' ');
  }

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((name) => `${name}:${headers[name]}\n`).join('');
  const signedHeaders = names.join(';');
  const cQuery = canonicalQuery(options.query || {});
  const canonicalRequest = [upperMethod, canonicalUri, cQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amz, scope, await sha256Hex(canonicalRequest)].join('\n');
  const key = await signingKey(config.secretAccessKey, date, region, service);
  const signature = toHex(await hmac(key, stringToSign));
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const url = `${protocol}//${host}${canonicalUri}${cQuery ? `?${cQuery}` : ''}`;
  const fetchHeaders: Record<string, string> = {};
  for (const name of names) {
    if (name === 'host') continue;
    fetchHeaders[name] = headers[name];
  }
  fetchHeaders.authorization = authorization;

  const init: RequestInit = { method: upperMethod, headers: fetchHeaders };
  if (upperMethod !== 'GET' && upperMethod !== 'HEAD') init.body = bodyBytes as unknown as BodyInit;
  return fetch(url, init);
}
