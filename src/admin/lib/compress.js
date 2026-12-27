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
 * In-browser video compression for the admin dashboard.
 *
 * Supabase Storage (free plan) rejects any single file over 50 MB. Instead of asking the
 * editor to re-export before every upload, clips chosen in /admin/ that are larger than the
 * upload limit are compressed here — on the admin's own machine — to a web-friendly
 * H.264/AAC MP4 that fits the limit, and only that file is uploaded.
 *
 * How it works:
 *  - Mediabunny reads the source straight from disk (BlobSource) and decodes/encodes through
 *    the browser's native WebCodecs pipeline (hardware accelerated where available). The
 *    whole 100–300 MB source is never loaded into JS memory; only the (≤ 50 MB) result is
 *    held in memory before it becomes a File for the existing upload flow.
 *  - The video bitrate is derived from the clip's duration so the output lands under the
 *    target size; if an attempt overshoots, it is retried with a tighter bitrate/downscale.
 *  - No server, no API key and no external service is involved, so nothing can cost money.
 */

export const COMPRESSION_AUDIO_KBPS = 128;
/** No web portfolio clip needs more than 16 Mbps H.264 — short clips use this cap and come out smaller. */
export const COMPRESSION_MAX_VIDEO_KBPS = 16000;
const MAX_ATTEMPTS = 3;
const CONTAINER_OVERHEAD = 0.94; // headroom for the MP4 container & rate-control variance

/** Thrown when the admin cancels compression or upload — callers should not treat it as a failure. */
export class UploadCancelledError extends Error {
  constructor(message = 'Upload cancelled.') {
    super(message);
    this.name = 'UploadCancelledError';
    this.cancelled = true;
  }
}

const even = (value) => Math.max(2, Math.round(value / 2) * 2);

function scaleDimensions(width, height, maxLongSide) {
  const w = even(width || 0);
  const h = even(height || 0);
  const longest = Math.max(w, h);
  if (!longest || longest <= maxLongSide) return { width: w, height: h };
  const k = maxLongSide / longest;
  return { width: even(w * k), height: even(h * k) };
}

/**
 * Decide bitrate + resolution for a clip so that it lands under `targetBytes`.
 * Pure function (easy to unit-test): duration in seconds, dimensions in pixels.
 */
export function pickCompressionSettings({ width, height, duration, hasAudio, targetBytes }) {
  const safeDuration = Math.max(Number(duration) || 0, 0.5);
  const totalKbps = ((targetBytes * 8) / 1000 / safeDuration) * CONTAINER_OVERHEAD;
  const audioKbps = hasAudio ? COMPRESSION_AUDIO_KBPS : 0;
  const videoKbps = Math.min(
    COMPRESSION_MAX_VIDEO_KBPS,
    Math.max(160, Math.floor((totalKbps - audioKbps) * 0.97)),
  );

  let maxLongSide;
  if (videoKbps >= 2600) maxLongSide = 1920; // 1080p class
  else if (videoKbps >= 1100) maxLongSide = 1280; // 720p class
  else if (videoKbps >= 500) maxLongSide = 960; // 540p class
  else maxLongSide = 640; // 360p class

  const dims = scaleDimensions(width, height, maxLongSide);
  return { videoKbps, audioKbps, width: dims.width, height: dims.height };
}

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
 * Compress `file` into an MP4 no larger than `maxBytes` (aiming for `targetBytes`).
 *
 * @param {File} file                       Source video (MP4 / WebM / MOV / M4V).
 * @param {object} options
 * @param {number} options.targetBytes      Desired output size in bytes (e.g. 47 MB).
 * @param {number} [options.maxBytes]       Hard output limit in bytes (defaults to targetBytes).
 * @param {(info: {progress: number, attempt: number, outputBytes?: number}) => void} [options.onProgress]
 * @param {AbortSignal} [options.signal]    Abort to cancel (the browser stops encoding immediately).
 * @returns {Promise<{file: File, originalSize: number, attempts: number, duration: number, width: number, height: number, videoKbps: number, audioKbps: number}>}
 */
export async function compressVideoToLimit(file, { targetBytes, maxBytes = targetBytes, onProgress, signal } = {}) {
  if (!file) throw new Error('Choose a video file first.');
  if (!Number.isFinite(targetBytes) || targetBytes <= 0) throw new Error('Invalid compression target size.');
  if (signal?.aborted) throw new UploadCancelledError();

  const support = await compressionSupport();
  if (!support.supported) {
    throw new Error(
      `This browser cannot compress video locally (${support.reason || 'unsupported'}). Use Chrome or Edge on a computer, or export the clip below the size limit in your editor.`,
    );
  }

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

  let plan = pickCompressionSettings({ ...probe, targetBytes });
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
    };
    // AAC encoding is available in every WebCodecs browser we target; if a browser lacks it we let
    // Mediabunny copy MP4-compatible audio instead of failing the whole conversion.
    const audioOptions = !probe.hasAudio
      ? { discard: true }
      : support.audio
        ? {
            codec: 'aac',
            quality: new Quality({ bitrate: Math.round(plan.audioKbps * 1000) }),
            numberOfChannels: 2,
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
      throw new Error('This file cannot be compressed in the browser (its codec is not supported here). Export it as MP4 (H.264) and try again.');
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

    // Accept only a result at or below the target (47 MB for a 50 MB limit) so hardware encoders
    // that overshoot their nominal bitrate still leave a safety margin under Supabase's hard cap.
    // `maxBytes` is kept as an absolute ceiling for callers that pass a different target.
    if (result.size <= Math.min(targetBytes, maxBytes)) {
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
      };
    }

    // Overshot: aim lower for the next pass (tighter bitrate → possibly a lower resolution tier).
    const nextTarget = Math.max(192 * 1024, Math.round(targetBytes * Math.max(0.3, Math.min(0.85, (targetBytes / result.size) * 0.9))));
    plan = pickCompressionSettings({ ...probe, targetBytes: Math.max(192 * 1024, Math.min(nextTarget, Math.round(targetBytes * 0.75))) });
  }

  const mb = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  throw new Error(
    `This clip is too long to fit the upload limit at a watchable quality (smallest pass was ${mb(smallest)} for a ${mb(targetBytes)} target). Trim it or export it at a lower resolution.`,
  );
}

export default compressVideoToLimit;
