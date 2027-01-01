import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  ConversionCanceledError,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeAudio,
  canEncodeVideo,
} from 'mediabunny';

/**
 * Adaptive in-browser video compression for the admin dashboard.
 *
 * Supabase Storage (free plan) rejects any single file over 50 MB, and the portfolio editor
 * also wants to publish lighter copies (500 KB … 47 MB) so the public site stays fast on
 * mobile. Every clip is encoded on the admin's own machine into an H.264 + AAC MP4 that the
 * browser and phones can play natively, and only that copy is uploaded.
 *
 * How the adaptive planner works (all pure and unit-tested below):
 *  - The target size and the clip duration give the total bitrate budget.
 *  - A small slice goes to stereo 48 kHz AAC audio (128 / 96 / 64 kbps depending on budget,
 *    or nothing when the source has no audio track).
 *  - The remaining video bitrate picks the highest resolution tier (1080p → 720p → 540p →
 *    360p) whose minimum quality floor it can satisfy. Clips are never upscaled.
 *  - The clip's motion + detail score (sampled in the browser before compressing) scales the
 *    bitrate needs: calm clips can go lower, busy clips need more.
 *  - If even the 360p floor cannot be met, the target is rejected BEFORE encoding and a
 *    larger preset is suggested instead of producing an unwatchable file.
 *  - Generous targets are capped at a sensible maximum bitrate for the chosen tier, so short
 *    clips are not force-compressed just because the target is large.
 *
 * Encoding uses Mediabunny (unchanged) with WebCodecs. Rotation metadata from phones is baked
 * into the output frames (`allowTransformationMetadata: false`), so portrait/landscape clips
 * always come out upright. If a pass overshoots the target, it is retried up to 3 times with a
 * tighter budget before giving up with a clear error.
 */

const KB = 1024;
const MB = 1024 * 1024;

/** Preset target sizes offered in the upload panel. */
export const COMPRESSION_TARGETS = Object.freeze([
  Object.freeze({ id: '500kb', label: '500 KB', bytes: 500 * KB }),
  Object.freeze({ id: '1mb', label: '1 MB', bytes: 1 * MB }),
  Object.freeze({ id: '5mb', label: '5 MB', bytes: 5 * MB }),
  Object.freeze({ id: '10mb', label: '10 MB', bytes: 10 * MB }),
  Object.freeze({ id: '20mb', label: '20 MB', bytes: 20 * MB }),
  Object.freeze({ id: '30mb', label: '30 MB', bytes: 30 * MB }),
  Object.freeze({ id: '47mb', label: '47 MB', bytes: 47 * MB }),
]);

/**
 * Hero video presets (Admin → Hero Video Management).
 *
 * The hero clip is the cinematic background of the first screen, so the owner chooses how
 * strongly to compress it: from 500 KB (strongest) up to 60 MB (lightest). "Original quality"
 * (ORIGINAL_TARGET) skips compression entirely and uploads the source file untouched.
 */
export const HERO_COMPRESSION_TARGETS = Object.freeze([
  Object.freeze({ id: '500kb', label: '500 KB', bytes: 500 * KB, note: 'Strongest' }),
  Object.freeze({ id: '1mb', label: '1 MB', bytes: 1 * MB }),
  Object.freeze({ id: '5mb', label: '5 MB', bytes: 5 * MB }),
  Object.freeze({ id: '10mb', label: '10 MB', bytes: 10 * MB }),
  Object.freeze({ id: '20mb', label: '20 MB', bytes: 20 * MB }),
  Object.freeze({ id: '30mb', label: '30 MB', bytes: 30 * MB }),
  Object.freeze({ id: '45mb', label: '45 MB', bytes: 45 * MB }),
  Object.freeze({ id: '60mb', label: '60 MB', bytes: 60 * MB, note: 'Lightest' }),
]);

/** Selector value for "upload the original file untouched (no compression)". */
export const ORIGINAL_TARGET = 'original';

/** Default hero preset: balanced quality/size for a background clip. */
export const HERO_DEFAULT_TARGET = '10mb';

/** Largest hero compression preset (60 MB). */
export const HERO_LARGEST_TARGET_BYTES = HERO_COMPRESSION_TARGETS[HERO_COMPRESSION_TARGETS.length - 1].bytes;

export function getHeroCompressionTarget(id) {
  return HERO_COMPRESSION_TARGETS.find((target) => target.id === id) || null;
}

/** Hero presets that fit under `maxBytes` (the configured upload ceiling). */
export function heroTargetsWithin(maxBytes) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : HERO_LARGEST_TARGET_BYTES;
  return HERO_COMPRESSION_TARGETS.filter((target) => target.bytes <= limit + 1);
}

/** Selector value for "best quality that still fits the free storage". */
export const AUTO_TARGET = 'auto';

/** Largest preset (47 MB), also the hard default output target under the 50 MB upload cap. */
export const LARGEST_TARGET_BYTES = COMPRESSION_TARGETS[COMPRESSION_TARGETS.length - 1].bytes;

export function getCompressionTarget(id) {
  return COMPRESSION_TARGETS.find((target) => target.id === id) || null;
}

/** Presets that fit under `maxBytes` (the configured upload ceiling). */
export function compressionTargetsWithin(maxBytes) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : LARGEST_TARGET_BYTES;
  return COMPRESSION_TARGETS.filter((target) => target.bytes <= limit + 1);
}

/**
 * Auto target: the largest preset that fits in the free storage headroom (after reserving room
 * for the thumbnail) and never above the configured upload ceiling. Returns null when even the
 * 500 KB preset would not fit.
 */
export function resolveAutoTargetBytes({ headroomBytes, maxBytes } = {}) {
  const ceiling = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : LARGEST_TARGET_BYTES;
  const room = Number.isFinite(headroomBytes) ? headroomBytes : ceiling;
  const budget = Math.min(ceiling, room);
  let best = null;
  for (const target of COMPRESSION_TARGETS) {
    if (target.bytes <= budget && (!best || target.bytes > best.bytes)) best = target;
  }
  return best ? best.bytes : null;
}

/**
 * True when the chosen source has to be re-encoded to respect the target size. With Auto the
 * target is one of the presets, so a clip smaller than the Auto target is uploaded unchanged.
 */
export function needsCompressionForTarget(file, targetBytes) {
  return Boolean(file) && Number.isFinite(targetBytes) && targetBytes > 0 && file.size > targetBytes;
}

/** Audio bitrates considered, from best to lightest. */
export const COMPRESSION_AUDIO_KBPS = 128;
export const COMPRESSION_MAX_VIDEO_KBPS = 16000;

/** Kept for backwards compatibility with older callers; the planner derives the real value. */
export const COMPRESSION_MAX_KBPS = COMPRESSION_MAX_VIDEO_KBPS;

/** Resolution ladder. good = comfortable bitrate, min = floor below which a tier looks bad. */
export const COMPRESSION_TIERS = Object.freeze([
  Object.freeze({ longSide: 1920, name: '1080p', goodKbps: 4000, minKbps: 1500 }),
  Object.freeze({ longSide: 1280, name: '720p', goodKbps: 2200, minKbps: 800 }),
  Object.freeze({ longSide: 960, name: '540p', goodKbps: 1100, minKbps: 400 }),
  Object.freeze({ longSide: 640, name: '360p', goodKbps: 600, minKbps: 220 }),
]);

const CONTENT_FACTORS = Object.freeze({ low: 0.65, medium: 1, high: 1.45 });
export const CONTENT_TIER_THRESHOLDS = Object.freeze({ low: 0.36, medium: 0.68 });
const QUALITY_MIN_RATIO = 0.8; // lowest tier must reach at least 80 % of its "good" bitrate
const QUALITY_MAX_RATIO = 2.2; // generous targets stop here instead of wasting bitrate
const CONTAINER_OVERHEAD = 0.94; // headroom for the MP4 container & rate-control variance
const MIN_ENCODE_VIDEO_KBPS = 64;
const MAX_ATTEMPTS = 3;
const MIN_RETRY_TARGET_BYTES = 128 * KB;

export const QUALITY_LABELS = Object.freeze({
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
  low: 'Low',
  unacceptable: 'Unacceptable',
});

/** e.g. "My Clip.MOV" → "My Clip-compressed.mp4" */
export function compressedFileName(name = 'video') {
  const base = String(name)
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^-+|-+$/g, '')
    .trim()
    .slice(0, 64)
    .replace(/-+$/g, '');
  return `${base || 'video'}-compressed.mp4`;
}

/* -------------------------------------------------------------------------- */
/* Content analysis (motion + detail)                                          */
/* -------------------------------------------------------------------------- */

const DETAIL_REFERENCE = 12; // mean luma gradient (0–255 scale) that counts as "busy detail"
const MOTION_REFERENCE = 14; // mean frame-to-frame luma difference that counts as "busy motion"
const CONTENT_FALLBACK = Object.freeze({ complexity: 0.5, tier: 'medium', detail: 0, motion: 0, samples: 0, fallback: true });

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round3 = (value) => Math.round(value * 1000) / 1000;
const round2 = (value) => Math.round(value * 100) / 100;

/** Map a 0..1 complexity score to a low / medium / high content tier. */
export function contentTierFor(complexity) {
  const value = clamp(Number(complexity) || 0, 0, 1);
  if (value < CONTENT_TIER_THRESHOLDS.low) return 'low';
  if (value < CONTENT_TIER_THRESHOLDS.medium) return 'medium';
  return 'high';
}

/**
 * Pure summary of sampled frames. Each sample is `{ detail, motion }` in 0–255 luma units
 * (detail = mean absolute luma gradient inside the frame, motion = mean absolute luma change
 * between two nearby frames). Returns the 0..1 complexity score and its low/medium/high tier.
 * An empty/invalid list falls back to a neutral "medium" profile.
 */
export function summarizeContent(samples) {
  const numeric = (value) =>
    value === null || value === '' || typeof value === 'boolean' ? NaN : Number(value);
  const list = (Array.isArray(samples) ? samples : []).filter(
    (sample) =>
      sample &&
      Number.isFinite(numeric(sample.detail)) &&
      Number.isFinite(numeric(sample.motion)),
  );
  if (!list.length) return { ...CONTENT_FALLBACK };

  let detailSum = 0;
  let motionSum = 0;
  for (const sample of list) {
    detailSum += clamp(numeric(sample.detail), 0, 255);
    motionSum += clamp(numeric(sample.motion), 0, 255);
  }
  const detail = detailSum / list.length;
  const motion = motionSum / list.length;
  const complexity = round3(clamp(0.6 * (detail / DETAIL_REFERENCE) + 0.4 * (motion / MOTION_REFERENCE), 0, 1));
  return {
    complexity,
    tier: contentTierFor(complexity),
    detail: round2(detail),
    motion: round2(motion),
    samples: list.length,
    fallback: false,
  };
}

function normalizeContent(content) {
  if (content && typeof content === 'object') {
    const complexity = Number(content.complexity);
    const tier = ['low', 'medium', 'high'].includes(content.tier)
      ? content.tier
      : Number.isFinite(complexity)
        ? contentTierFor(complexity)
        : 'medium';
    return {
      tier,
      complexity: Number.isFinite(complexity) ? clamp(complexity, 0, 1) : CONTENT_FALLBACK.complexity,
      hasAudio: content.hasAudio,
    };
  }
  if (typeof content === 'number' && Number.isFinite(content)) {
    const complexity = clamp(content, 0, 1);
    return { tier: contentTierFor(complexity), complexity, hasAudio: undefined };
  }
  if (typeof content === 'string' && CONTENT_FACTORS[content]) {
    return { tier: content, complexity: content === 'low' ? 0.25 : content === 'high' ? 0.8 : 0.5, hasAudio: undefined };
  }
  return { ...CONTENT_FALLBACK, hasAudio: undefined };
}

function frameStats(data, width, height) {
  const count = width * height;
  const luma = new Float32Array(count);
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const y = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    luma[i] = y;
    sum += y;
  }
  let gradient = 0;
  let pairs = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const i = row + x;
      if (x + 1 < width) {
        gradient += Math.abs(luma[i] - luma[i + 1]);
        pairs += 1;
      }
      if (y + 1 < height) {
        gradient += Math.abs(luma[i] - luma[i + width]);
        pairs += 1;
      }
    }
  }
  return { luma, detail: pairs ? gradient / pairs : 0, mean: count ? sum / count : 0 };
}

function meanAbsDiff(a, b) {
  const length = Math.min(a.length, b.length);
  if (!length) return 0;
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / length;
}

function waitForMediaEvent(target, eventName, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      target.removeEventListener(eventName, onOk);
      target.removeEventListener('error', onError);
      clearTimeout(timer);
      resolve(ok);
    };
    const onOk = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    target.addEventListener(eventName, onOk, { once: true });
    target.addEventListener('error', onError, { once: true });
  });
}

async function detectAudioTrack(file) {
  let input;
  try {
    input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const audioTrack = await input.getPrimaryAudioTrack();
    return Boolean(audioTrack);
  } catch {
    // Unknown: reserving a small audio budget is the conservative choice.
    return true;
  } finally {
    disposeInput(input);
  }
}

/**
 * Sample a clip's motion + detail in the browser (no upload, nothing leaves the machine).
 * Uses a hidden <video> + small canvas: 4 pairs of frames spread across the clip give 8
 * samples. Any failure (unsupported codec, timeout, seek error) resolves to the neutral
 * "medium" profile so compression can still run. Aborting `signal` rejects with
 * UploadCancelledError.
 */
export async function analyzeVideoContent(file, { signal, samplePairs = 4 } = {}) {
  if (signal?.aborted) throw new UploadCancelledError();
  const hasAudio = await detectAudioTrack(file);
  if (signal?.aborted) throw new UploadCancelledError();

  const finishFallback = () => ({ ...CONTENT_FALLBACK, hasAudio });
  if (!file || typeof document === 'undefined' || typeof URL === 'undefined') return finishFallback();

  let url = '';
  let video = null;
  try {
    url = URL.createObjectURL(file);
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    const ready = waitForMediaEvent(video, 'loadedmetadata', 8000);
    video.src = url;
    if (!(await ready)) return finishFallback();
    if (signal?.aborted) throw new UploadCancelledError();

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    let vw = video.videoWidth || 0;
    let vh = video.videoHeight || 0;
    if (!(duration > 0) || !vw || !vh) return finishFallback();

    const width = 160;
    const height = 90;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return finishFallback();

    const seekTo = async (time) => {
      if (signal?.aborted) throw new UploadCancelledError();
      const waited = waitForMediaEvent(video, 'seeked', 3000);
      try {
        video.currentTime = clamp(time, 0, Math.max(0, duration - 0.001));
      } catch {
        return false;
      }
      return waited;
    };
    const draw = () => {
      ctx.drawImage(video, 0, 0, width, height);
      return frameStats(ctx.getImageData(0, 0, width, height).data, width, height);
    };

    const samples = [];
    const deadline = Date.now() + 12000;
    const pairs = Math.max(1, Math.min(8, Math.floor(samplePairs) || 4));
    const gap = Math.min(0.5, Math.max(0.1, duration * 0.04));

    for (let i = 0; i < pairs; i += 1) {
      if (Date.now() > deadline) break;
      const centre = ((i + 0.5) / pairs) * duration;
      let t1 = clamp(centre - gap / 2, 0.02, Math.max(0.02, duration - 0.12));
      let t2 = Math.min(duration - 0.02, t1 + gap);
      if (t2 - t1 < 0.04) {
        t1 = Math.max(0.01, t2 - gap);
        if (t2 - t1 < 0.04) t2 = Math.min(duration - 0.005, t1 + Math.max(0.05, gap));
      }
      if (!(await seekTo(t1))) continue;
      if (signal?.aborted) throw new UploadCancelledError();
      let first;
      try {
        first = draw();
      } catch {
        continue;
      }
      if (!(await seekTo(t2))) continue;
      if (signal?.aborted) throw new UploadCancelledError();
      let second;
      try {
        second = draw();
      } catch {
        continue;
      }
      samples.push({ detail: (first.detail + second.detail) / 2, motion: meanAbsDiff(first.luma, second.luma) });
    }

    if (signal?.aborted) throw new UploadCancelledError();
    return { ...summarizeContent(samples), hasAudio };
  } catch (error) {
    if (error?.cancelled || signal?.aborted) throw new UploadCancelledError();
    return finishFallback();
  } finally {
    if (video) {
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        /* noop */
      }
    }
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* noop */
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Adaptive planner                                                            */
/* -------------------------------------------------------------------------- */

const evenFloor = (value) => Math.max(2, Math.floor(value / 2) * 2);

/** Scale source dimensions down to fit `maxLongSide`; never upscale and always even. */
export function scaleDimensions(width, height, maxLongSide) {
  const w = Number(width) > 0 ? evenFloor(Number(width)) : 2;
  const h = Number(height) > 0 ? evenFloor(Number(height)) : 2;
  const longest = Math.max(w, h);
  const limit = Number(maxLongSide) > 0 ? Number(maxLongSide) : longest;
  if (longest <= limit) return { width: w, height: h };
  const k = limit / longest;
  return { width: evenFloor(w * k), height: evenFloor(h * k) };
}

function audioBitrateFor(totalKbps) {
  if (totalKbps >= 1200) return COMPRESSION_AUDIO_KBPS;
  if (totalKbps >= 500) return 96;
  return 64;
}

const bytesLabel = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < MB) return `${Math.round(bytes / KB)} KB`;
  const mb = bytes / MB;
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
};

function qualityFor(videoKbps, goodKbps) {
  const ratio = goodKbps > 0 ? videoKbps / goodKbps : 0;
  if (ratio >= 1.25) return 'excellent';
  if (ratio >= 1.0) return 'good';
  if (ratio >= QUALITY_MIN_RATIO) return 'fair';
  return 'low';
}

function estimatePlanBytes(videoKbps, audioKbps, duration) {
  return Math.round((((videoKbps + audioKbps) * 1000) / 8 / CONTAINER_OVERHEAD) * duration);
}

/** Core planner (no suggestion loop). Exported for tests? Keep internal. */
function computePlan({ width, height, duration, hasAudio, targetBytes, content, enforceFloor }) {
  const safeDuration = Math.max(Number(duration) || 0, 0.5);
  const safeTarget = Number.isFinite(targetBytes) && targetBytes > 0 ? targetBytes : 0;
  const totalKbps = safeTarget > 0 ? ((safeTarget * 8) / 1000 / safeDuration) * CONTAINER_OVERHEAD : 0;
  const withAudio = Boolean(hasAudio);
  const audioKbps = withAudio && totalKbps > 0 ? audioBitrateFor(totalKbps) : 0;
  const availableVideoKbps = Math.max(0, totalKbps - audioKbps);
  const profile = normalizeContent(content);
  const factor = CONTENT_FACTORS[profile.tier];
  const safeWidth = Number(width) > 0 ? Number(width) : 16;
  const safeHeight = Number(height) > 0 ? Number(height) : 9;

  const tiers = COMPRESSION_TIERS.map((tier) => {
    const goodVideoKbps = Math.max(1, Math.round(tier.goodKbps * factor));
    const minVideoKbps = Math.max(1, Math.round(tier.minKbps * factor));
    const minRequiredKbps = Math.max(minVideoKbps, Math.round(goodVideoKbps * QUALITY_MIN_RATIO));
    const maxVideoKbps = Math.max(1, Math.min(COMPRESSION_MAX_VIDEO_KBPS, Math.round(goodVideoKbps * QUALITY_MAX_RATIO)));
    return { ...tier, goodVideoKbps, minVideoKbps, minRequiredKbps, maxVideoKbps };
  });

  const chosen = tiers.find((tier) => availableVideoKbps >= tier.minRequiredKbps) || tiers[tiers.length - 1];
  const meetsFloor = availableVideoKbps >= chosen.minRequiredKbps;
  const acceptable = meetsFloor || !enforceFloor;

  let videoKbps;
  if (acceptable) {
    videoKbps = Math.max(MIN_ENCODE_VIDEO_KBPS, Math.floor(Math.min(availableVideoKbps, chosen.maxVideoKbps)));
  } else {
    // The plan is rejected before encoding; keep the bitrate truthful for the warning/estimate.
    videoKbps = Math.max(0, Math.floor(Math.min(availableVideoKbps, chosen.maxVideoKbps)));
  }
  const capped = acceptable && availableVideoKbps > chosen.maxVideoKbps;
  const dims = scaleDimensions(safeWidth, safeHeight, chosen.longSide);
  const quality = meetsFloor ? qualityFor(videoKbps, chosen.goodVideoKbps) : enforceFloor ? 'unacceptable' : qualityFor(videoKbps, chosen.goodVideoKbps);
  const estimatedBytes = estimatePlanBytes(videoKbps, audioKbps, safeDuration);

  return {
    videoKbps,
    audioKbps,
    width: dims.width,
    height: dims.height,
    longSide: chosen.longSide,
    tier: chosen.name,
    complexity: profile.complexity,
    contentTier: profile.tier,
    targetBytes: safeTarget,
    duration: safeDuration,
    hasAudio: withAudio,
    availableVideoKbps: round2(availableVideoKbps),
    goodVideoKbps: chosen.goodVideoKbps,
    minVideoKbps: chosen.minVideoKbps,
    minRequiredKbps: chosen.minRequiredKbps,
    maxVideoKbps: chosen.maxVideoKbps,
    capped,
    estimatedBytes,
    quality,
    acceptable,
    reason: '',
    suggestedBytes: null,
    suggestedTargetId: null,
  };
}

/**
 * Pure adaptive planner. Given the clip and a target size, decide the output resolution,
 * video/audio bitrates and whether the target is feasible at an acceptable quality.
 *
 * @param {object} input
 * @param {number} input.width              Source display width (rotation applied), pixels.
 * @param {number} input.height             Source display height, pixels.
 * @param {number} input.duration           Seconds.
 * @param {boolean} input.hasAudio          Whether the source has an audio track.
 * @param {number} input.targetBytes        Desired maximum output size in bytes.
 * @param {object|string|number} [input.content] Result of summarizeContent/analyzeVideoContent,
 *                                          a tier name, or a 0..1 complexity score.
 * @param {boolean} [input.enforceFloor=true] false lets retry passes drop below the quality floor.
 * @param {Array<{id:string,label:string,bytes:number}>} [input.targets] Presets used for the
 *                                          "choose a larger target" suggestion (defaults to the
 *                                          project presets; the hero panel passes its 500 KB–60 MB list).
 * @returns {object} plan (see tests for the full shape)
 */
export function pickCompressionSettings({
  width,
  height,
  duration,
  hasAudio = true,
  targetBytes,
  content,
  enforceFloor = true,
  targets,
} = {}) {
  const baseInput = { width, height, duration, hasAudio, targetBytes, content, enforceFloor };
  const plan = computePlan(baseInput);
  if (plan.acceptable) return plan;

  // Suggest the smallest preset larger than the requested target that passes the quality floor.
  const presets = Array.isArray(targets) && targets.length ? targets : COMPRESSION_TARGETS;
  let suggested = null;
  for (const target of presets) {
    if (!(target.bytes > plan.targetBytes)) continue;
    const candidate = computePlan({ ...baseInput, targetBytes: target.bytes, enforceFloor: true });
    if (candidate.acceptable) {
      suggested = target;
      break;
    }
  }
  if (suggested) {
    plan.suggestedBytes = suggested.bytes;
    plan.suggestedTargetId = suggested.id;
  }

  const wanted = bytesLabel(plan.targetBytes);
  const got = Math.max(0, Math.round(plan.availableVideoKbps));
  const suggestionText = suggested
    ? `Choose ${suggested.label} or larger to keep it watchable.`
    : 'Even the largest target is not enough — trim the clip or export a shorter version.';
  plan.reason =
    `${wanted} is too small for this clip: only ${got} kbps would be left for video at ` +
    `${plan.width}×${plan.height}, below the ${plan.minRequiredKbps} kbps minimum for acceptable ` +
    `${plan.tier} quality. ${suggestionText}`;
  return plan;
}

/* -------------------------------------------------------------------------- */
/* Compression support + encoder                                               */
/* -------------------------------------------------------------------------- */

/** Thrown when the admin cancels compression or upload — callers should not treat it as a failure. */
export class UploadCancelledError extends Error {
  constructor(message = 'Upload cancelled.') {
    super(message);
    this.name = 'UploadCancelledError';
    this.cancelled = true;
  }
}

/** Thrown before encoding when the chosen target cannot produce acceptable quality. */
export class CompressionQualityError extends Error {
  constructor(plan, message) {
    super(message || plan?.reason || 'This target is too small for acceptable quality.');
    this.name = 'CompressionQualityError';
    this.code = 'quality';
    this.plan = plan || null;
    this.suggestedTargetId = plan?.suggestedTargetId || null;
    this.suggestedBytes = plan?.suggestedBytes || null;
  }
}

let supportPromise = null;

/**
 * Can this browser compress video locally? (WebCodecs H.264 encoder; AAC audio optional.)
 * The answer is memoised because probing the encoders is comparatively slow.
 */
export function compressionSupport() {
  if (!supportPromise) {
    supportPromise = (async () => {
      if (typeof window === 'undefined' || typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
        return { supported: false, audio: false, reason: 'WebCodecs is not available in this browser' };
      }
      try {
        const video = await canEncodeVideo('avc', {
          width: 1280,
          height: 720,
          quality: new Quality({ bitrate: 2_000_000 }),
        });
        if (!video) return { supported: false, audio: false, reason: 'this browser has no H.264 encoder' };
        let audio = false;
        try {
          audio = await canEncodeAudio('aac', {
            numberOfChannels: 2,
            sampleRate: 48000,
            quality: new Quality({ bitrate: COMPRESSION_AUDIO_KBPS * 1000 }),
          });
        } catch {
          audio = false;
        }
        return { supported: true, audio, reason: '' };
      } catch (error) {
        return { supported: false, audio: false, reason: error?.message || 'encoder probe failed' };
      }
    })();
  }
  return supportPromise;
}

function disposeInput(input) {
  try {
    input?.dispose?.();
  } catch {
    /* best effort */
  }
}

/**
 * Compress `file` into an MP4 no larger than `maxBytes` (aiming for `targetBytes`), choosing the
 * adaptive settings from the clip's duration, orientation, dimensions, audio and content score.
 *
 * @param {File} file                       Source video (MP4 / WebM / MOV / M4V).
 * @param {object} options
 * @param {number} options.targetBytes      Desired output size in bytes.
 * @param {number} [options.maxBytes]       Hard output limit in bytes (defaults to targetBytes).
 * @param {object|string|number} [options.content] Content profile from analyzeVideoContent().
 * @param {boolean} [options.dropAudio=false] Strip the audio track (used for the hero background
 *                                          clip, which always plays muted on the site). Frees the
 *                                          whole bitrate budget for video so small targets like
 *                                          500 KB stay watchable.
 * @param {Array<{id:string,label:string,bytes:number}>} [options.targets] Presets used for the
 *                                          "choose a larger target" suggestion.
 * @param {(info: {progress: number, attempt: number, outputBytes?: number}) => void} [options.onProgress]
 * @param {AbortSignal} [options.signal]    Abort to cancel (the browser stops encoding immediately).
 * @returns {Promise<{file: File, originalSize: number, attempts: number, duration: number, width: number, height: number, videoKbps: number, audioKbps: number, targetBytes: number, plan: object, content: object}>}
 */
export async function compressVideoToLimit(
  file,
  { targetBytes, maxBytes = targetBytes, content, onProgress, signal, dropAudio = false, targets } = {},
) {
  if (!file) throw new Error('Choose a video file first.');
  if (!Number.isFinite(targetBytes) || targetBytes <= 0) throw new Error('Invalid compression target size.');
  if (signal?.aborted) throw new UploadCancelledError();

  const support = await compressionSupport();
  if (!support.supported) {
    throw new Error(
      `This browser cannot compress video locally (${support.reason || 'unsupported'}). Use Chrome or Edge on a computer, or export the clip below the size limit in your editor.`,
    );
  }
  if (signal?.aborted) throw new UploadCancelledError();

  let probe;
  try {
    const probeInput = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const duration = await probeInput.computeDuration();
      const videoTrack = await probeInput.getPrimaryVideoTrack();
      const audioTrack = await probeInput.getPrimaryAudioTrack();
      const width = videoTrack ? await videoTrack.getDisplayWidth() : 0;
      const height = videoTrack ? await videoTrack.getDisplayHeight() : 0;
      probe = { duration, width, height, hasAudio: Boolean(audioTrack), hasVideo: Boolean(videoTrack) };
    } finally {
      disposeInput(probeInput);
    }
  } catch {
    throw new Error('Could not read this file for compression. Use an MP4 (H.264) or WebM clip.');
  }

  if (!probe.hasVideo || !(probe.duration > 0) || !probe.width || !probe.height) {
    throw new Error('Could not read the video track of this file. Use an MP4 (H.264) or WebM clip.');
  }
  if (signal?.aborted) throw new UploadCancelledError();

  const contentProfile = normalizeContent(content);
  // The hero clip always plays muted, so its compressed copy carries no audio track: the planner
  // gets the full bitrate budget for video and the encoder discards the audio stream.
  const audioTrackPresent = probe.hasAudio && !dropAudio;
  const profileForPlan = { ...contentProfile, hasAudio: audioTrackPresent };
  const hardCap = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.min(targetBytes, maxBytes) : targetBytes;

  let plan = pickCompressionSettings({ ...probe, hasAudio: audioTrackPresent, targetBytes: hardCap, content: profileForPlan, targets });
  // Never start encoding a target that was already judged unwatchable — fail fast with the plan.
  if (!plan.acceptable) throw new CompressionQualityError(plan);

  let attemptTargetBytes = hardCap;
  let smallest = Infinity;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (signal?.aborted) throw new UploadCancelledError();

    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    });

    const videoOptions = {
      codec: 'avc',
      quality: new Quality({ bitrate: Math.round(plan.videoKbps * 1000) }),
      width: plan.width,
      height: plan.height,
      fit: 'contain',
      keyFrameInterval: 2,
      forceTranscode: true,
      // Bake phone rotation/flip metadata into the pixels: the MP4 is always upright with no
      // display-matrix tricks, which is the most compatible option for Chrome, Edge and phones.
      allowTransformationMetadata: false,
    };
    // AAC encoding is available in every WebCodecs browser we target; if a browser lacks it we let
    // Mediabunny copy MP4-compatible audio instead of failing the whole conversion.
    const audioOptions = !audioTrackPresent
      ? { discard: true }
      : support.audio
        ? {
            codec: 'aac',
            quality: new Quality({ bitrate: Math.round(plan.audioKbps * 1000) }),
            numberOfChannels: 2,
            sampleRate: 48000,
            forceTranscode: true,
          }
        : undefined;

    let conversion;
    try {
      conversion = await Conversion.init({
        input,
        output,
        tracks: 'primary',
        video: videoOptions,
        audio: audioOptions,
      });
    } catch (error) {
      disposeInput(input);
      throw new Error(`Could not start compression: ${error?.message || 'unsupported file'}`);
    }

    if (!conversion.isValid) {
      disposeInput(input);
      throw new Error(
        'This file cannot be compressed in the browser (its codec is not supported here). Export it as MP4 (H.264) and try again.',
      );
    }

    // Conversion.init() above can take a moment on large files; if the admin pressed Cancel while
    // it was starting, the abort event has already fired and will never fire again. Catch that
    // case and stop before any frame is encoded.
    if (signal?.aborted) {
      disposeInput(input);
      throw new UploadCancelledError();
    }

    let canceled = false;
    const onAbort = () => {
      canceled = true;
      try {
        conversion.cancel().catch(() => {});
      } catch {
        /* the conversion may already be finished */
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    let outputBytes = 0;
    let lastRatio = 0;
    let stopWrite = null;
    try {
      stopWrite = output.target.on('write', ({ end }) => {
        outputBytes = Math.max(outputBytes, Number(end) || 0);
        onProgress?.({ progress: lastRatio, attempt, outputBytes });
      });
    } catch {
      stopWrite = null;
    }

    onProgress?.({ progress: 0, attempt, outputBytes: 0 });
    conversion.onProgress = (value) => {
      lastRatio = Math.min(0.995, Math.max(lastRatio, Number(value) || 0));
      onProgress?.({ progress: lastRatio, attempt, outputBytes });
    };

    try {
      await conversion.execute();
    } catch (error) {
      if (canceled || signal?.aborted || error instanceof ConversionCanceledError) throw new UploadCancelledError();
      throw new Error(`Compression failed: ${error?.message || 'the browser could not encode this file'}`);
    } finally {
      signal?.removeEventListener('abort', onAbort);
      try {
        if (typeof stopWrite === 'function') stopWrite();
      } catch {
        /* noop */
      }
      disposeInput(input);
    }

    const buffer = output.target.buffer;
    if (!buffer || !buffer.byteLength) throw new Error('Compression produced an empty file. Export the clip manually and try again.');

    const result = new File([buffer], compressedFileName(file.name), { type: 'video/mp4', lastModified: Date.now() });
    smallest = Math.min(smallest, result.size);

    // Accept only a result at or below the hard cap so hardware encoders that overshoot their
    // nominal bitrate still leave a safety margin under the target and Supabase's 50 MB cap.
    if (result.size <= hardCap) {
      onProgress?.({ progress: 1, attempt, outputBytes: result.size });
      return {
        file: result,
        originalSize: file.size,
        attempts: attempt,
        duration: probe.duration,
        width: plan.width,
        height: plan.height,
        videoKbps: plan.videoKbps,
        audioKbps: plan.audioKbps,
        targetBytes,
        plan,
        content: profileForPlan,
      };
    }

    // Overshot: aim lower for the next pass (tighter bitrate → possibly a lower resolution tier).
    // Retries bypass the quality floor so the requested size is actually reached; the initial
    // pre-check above is what protects the editor from starting with an impossible target.
    const ratio = clamp((hardCap / result.size) * 0.9, 0.35, 0.85);
    attemptTargetBytes = Math.max(MIN_RETRY_TARGET_BYTES, Math.round(hardCap * ratio));
    plan = pickCompressionSettings({
      ...probe,
      hasAudio: audioTrackPresent,
      targetBytes: attemptTargetBytes,
      content: profileForPlan,
      enforceFloor: false,
      targets,
    });
  }

  throw new Error(
    `Could not fit this clip under ${bytesLabel(targetBytes)} at an acceptable quality (smallest pass was ${bytesLabel(smallest)}). ` +
      'Choose a larger target, trim the clip, or export it at a lower resolution.',
  );
}

export default compressVideoToLimit;
