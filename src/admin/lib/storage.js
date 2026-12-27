import { supabase } from '../../lib/supabase';
import { describeError } from './adminApi';
import { BUCKET_THUMBNAILS, BUCKET_VIDEOS } from './upload';

/**
 * Storage usage tracking for the admin dashboard.
 *
 * Supabase free plan gives 1 GB of Storage in total. To make sure the dashboard can never run
 * into a hard limit silently, the admin tracks how much every video + thumbnail uses and blocks
 * an upload BEFORE it starts when it would not fit under the configured allowance.
 * Everything here is plain browser code talking to the existing public buckets — no new
 * service, no extra cost.
 */

export const STORAGE_LIMIT_MB = Math.max(1, Number(import.meta.env.VITE_STORAGE_LIMIT_MB) || 1000);
export const STORAGE_LIMIT_BYTES = Math.round(STORAGE_LIMIT_MB * 1024 * 1024);
/** Warn (not block) once usage passes this share of the limit. */
export const STORAGE_WARN_RATIO = 0.9;

const PAGE_SIZE = 1000;
const MAX_DEPTH = 4;
const MAX_ROWS_PER_BUCKET = 20000;

function rowSize(row) {
  const size = Number(row?.metadata?.size);
  return Number.isFinite(size) && size > 0 ? size : 0;
}

function rowTime(row) {
  const value = row?.created_at || row?.updated_at || row?.metadata?.lastModified || '';
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

const isFolderRow = (row) => row?.id === null || row?.id === undefined;

async function listFolder(bucket, prefix) {
  const rows = [];
  for (let offset = 0; offset < MAX_ROWS_PER_BUCKET; offset += PAGE_SIZE) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit: PAGE_SIZE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

/**
 * List every file in a bucket, descending into folders (the dashboard stores files as
 * `<projectId>/<file>`). Folder placeholder rows are returned by the API with `id: null`.
 */
async function listBucketFiles(bucket) {
  const files = [];
  const walk = async (prefix, depth) => {
    const rows = await listFolder(bucket, prefix);
    for (const row of rows) {
      if (!row || !row.name) continue;
      const path = prefix ? `${prefix}/${row.name}` : row.name;
      if (isFolderRow(row)) {
        if (depth < MAX_DEPTH) await walk(path, depth + 1);
        continue;
      }
      files.push({
        bucket,
        path,
        name: row.name,
        size: rowSize(row),
        createdAt: row.created_at || row.updated_at || '',
        updatedAt: row.updated_at || row.created_at || '',
        projectId: path.includes('/') ? path.slice(0, path.indexOf('/')) : '',
        _time: rowTime(row),
      });
    }
  };
  await walk('', 0);
  return files;
}

const byNewest = (a, b) => b._time - a._time || String(b.name).localeCompare(String(a.name));

/**
 * Measure both media buckets.
 * @returns {Promise<{videos: object[], thumbnails: object[], videoBytes: number, thumbnailBytes: number, usedBytes: number, limitBytes: number, remainingBytes: number, percent: number, checkedAt: number}>}
 */
export async function getStorageUsage(limitBytes = STORAGE_LIMIT_BYTES) {
  let videoFiles;
  let thumbFiles;
  try {
    [videoFiles, thumbFiles] = await Promise.all([listBucketFiles(BUCKET_VIDEOS), listBucketFiles(BUCKET_THUMBNAILS)]);
  } catch (error) {
    throw new Error(describeError(error, 'Could not read the Storage usage.'));
  }

  videoFiles.sort(byNewest);
  thumbFiles.sort(byNewest);

  const videoBytes = videoFiles.reduce((sum, file) => sum + file.size, 0);
  const thumbnailBytes = thumbFiles.reduce((sum, file) => sum + file.size, 0);
  const usedBytes = videoBytes + thumbnailBytes;
  const limit = Number.isFinite(limitBytes) && limitBytes > 0 ? limitBytes : STORAGE_LIMIT_BYTES;

  return {
    videos: videoFiles,
    thumbnails: thumbFiles,
    videoBytes,
    thumbnailBytes,
    usedBytes,
    limitBytes: limit,
    remainingBytes: Math.max(0, limit - usedBytes),
    percent: limit > 0 ? Math.min(100, (usedBytes / limit) * 100) : 0,
    checkedAt: Date.now(),
  };
}

const mb = (bytes) => {
  const value = Math.max(0, Number(bytes) || 0) / (1024 * 1024);
  if (value >= 100) return `${value.toFixed(0)} MB`;
  if (value >= 10) return `${value.toFixed(1)} MB`;
  return `${value.toFixed(2)} MB`;
};

/**
 * Pure decision function: may a new upload of `incomingBytes` start given current usage?
 * Blocks when it would cross the configured allowance; warns when it lands above the warn ratio.
 *
 * @param {{usedBytes: number, limitBytes?: number}} usage
 * @param {number} incomingBytes
 * @param {number} [limitBytes]
 */
export function evaluateStorageHeadroom(usage, incomingBytes, limitBytes) {
  const limit =
    Number.isFinite(limitBytes) && limitBytes > 0
      ? limitBytes
      : Number.isFinite(usage?.limitBytes) && usage.limitBytes > 0
        ? usage.limitBytes
        : STORAGE_LIMIT_BYTES;
  const used = Math.max(0, Number(usage?.usedBytes) || 0);
  const incoming = Math.max(0, Number(incomingBytes) || 0);
  const projected = used + incoming;
  const remaining = Math.max(0, limit - used);
  const ok = projected <= limit;
  const percent = limit > 0 ? (projected / limit) * 100 : 100;
  const warning = ok && percent >= STORAGE_WARN_RATIO * 100;

  let message = '';
  if (!ok) {
    message =
      `Not enough storage: this upload needs ${mb(incoming)} but only ${mb(remaining)} is free ` +
      `(${mb(used)} of ${mb(limit)} used). Delete a project or an unused file in the Storage panel, or raise the limit, then try again.`;
  } else if (warning) {
    message =
      `Storage will be ${percent.toFixed(0)}% full after this upload (${mb(Math.max(0, limit - projected))} left of ${mb(limit)}). ` +
      'Consider deleting old projects before adding more.';
  }

  return {
    ok,
    warning,
    limitBytes: limit,
    usedBytes: used,
    incomingBytes: incoming,
    projectedBytes: projected,
    remainingBytes: remaining,
    remainingAfterBytes: Math.max(0, limit - projected),
    percent,
    message,
  };
}

/** Human-readable summary of the configured allowance, for the editor and docs. */
export function storageLimitLabel() {
  return `${STORAGE_LIMIT_MB} MB`;
}
