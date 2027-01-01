import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clapperboard,
  Film,
  ImagePlus,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../lib/media';
import { TIGRIS_MODE } from '../lib/provider';
import { getStorageUsage, evaluateStorageHeadroom } from '../lib/storage';
import {
  COMPRESS_TARGET_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_MB,
  capturePosterFrame,
  formatBytes,
  formatDurationLabel,
  readVideoMetadata,
  validateImageFile,
  validateVideoFile,
} from '../lib/upload';
import {
  CompressionQualityError,
  HERO_COMPRESSION_TARGETS,
  HERO_DEFAULT_TARGET,
  HERO_LARGEST_TARGET_BYTES,
  ORIGINAL_TARGET,
  QUALITY_LABELS,
  UploadCancelledError,
  analyzeVideoContent,
  compressVideoToLimit,
  compressionSupport,
  getHeroCompressionTarget,
  heroTargetsWithin,
  needsCompressionForTarget,
  pickCompressionSettings,
} from '../lib/compress';
import { clearHeroVideoSetting, getHeroVideoSetting, saveHeroVideoSetting } from '../lib/siteContentAdmin';
import { removeContentObject, uploadContentImage, uploadContentVideo } from '../lib/contentUpload';
import ConfirmDialog from './ConfirmDialog';

const HERO_PROJECT_ID = 'hero';

/**
 * Highest hero target this build can guarantee as an upload: the 60 MB preset, capped by the
 * configured upload ceiling (Tigris production: 500 MB → 60 MB is available; default Supabase
 * Storage: 50 MB → presets up to 45 MB are available and 60 MB stays disabled).
 */
const HERO_MAX_TARGET_BYTES = Math.min(HERO_LARGEST_TARGET_BYTES, COMPRESS_TARGET_BYTES, MAX_VIDEO_BYTES);
/** Presets the planner may suggest as "use suggested" (must be uploadable in this build). */
const HERO_TARGET_PRESETS = heroTargetsWithin(HERO_MAX_TARGET_BYTES);
const CONTENT_TIER_LABELS = { low: 'Calm', medium: 'Balanced', high: 'Busy' };
const heroCompressionKeyFor = (file, targetBytes, contentTier) =>
  `${file?.name || ''}:${file?.size || 0}:${file?.lastModified || 0}|${Math.round(targetBytes)}|${contentTier || 'medium'}`;

/**
 * Hero Video Management.
 *
 * Lets the owner stage a new background clip (with a live preview), choose how strongly to
 * compress it — 500 KB (strongest) up to 60 MB (lightest), or "Original quality" to upload the
 * untouched file — and compare the original next to the compressed copy before publishing it
 * to the homepage. The database is only updated after the upload has fully succeeded, so a
 * failed/cancelled upload always keeps the last working hero video live.
 *
 * The hero clip always plays muted on the site, so compressed copies carry no audio track:
 * the whole bitrate budget goes to video, keeping small targets like 500 KB watchable.
 */
export default function HeroVideoPanel({ pushToast }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [setting, setSetting] = useState(null); // published hero_video record
  const [staged, setStaged] = useState(null); // { key, file, previewUrl, posterFile, posterPreviewUrl }
  const [videoMeta, setVideoMeta] = useState(null); // { duration, width, height }
  const [progress, setProgress] = useState(null); // { label, value, detail }
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Compression target + before-publish comparison.
  const [compressTarget, setCompressTarget] = useState(HERO_DEFAULT_TARGET);
  const [compressSupport, setCompressSupport] = useState(null);
  const [contentInfo, setContentInfo] = useState(null);
  const [contentBusy, setContentBusy] = useState(false);
  const [compareResult, setCompareResult] = useState(null); // { key, result, url, targetBytes, targetLabel }
  const [compareBusy, setCompareBusy] = useState(false);
  const [compareProgress, setCompareProgress] = useState({ value: 0, label: '', detail: '' });

  const videoInputRef = useRef(null);
  const posterInputRef = useRef(null);
  const abortRef = useRef(null);
  const stagedRef = useRef(null);
  stagedRef.current = staged;
  const contentAbortRef = useRef(null);
  const compareAbortRef = useRef(null);
  const compareUrlRef = useRef('');
  // Last successful in-browser compression: { key, source, result }. Lets publishing reuse the
  // comparison result instead of encoding the same clip twice.
  const compressedRef = useRef(null);
  // Key of the last compare attempt that ended without a result (rejected, failed or cancelled)
  // so the automatic runner does not retry it in a loop.
  const autoAttemptRef = useRef('');
  const runCompareRef = useRef(null);

  const revokeStaged = useCallback((value) => {
    if (!value) return;
    try {
      if (value.previewUrl) URL.revokeObjectURL(value.previewUrl);
      if (value.posterPreviewUrl) URL.revokeObjectURL(value.posterPreviewUrl);
    } catch {
      /* noop */
    }
  }, []);

  const clearCompare = useCallback(() => {
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    if (compareUrlRef.current) {
      try {
        URL.revokeObjectURL(compareUrlRef.current);
      } catch {
        /* noop */
      }
      compareUrlRef.current = '';
    }
    compressedRef.current = null;
    autoAttemptRef.current = '';
    setCompareBusy(false);
    setCompareProgress({ value: 0, label: '', detail: '' });
    setCompareResult(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const value = await getHeroVideoSetting();
      setSetting(value?.video_url ? value : null);
    } catch (err) {
      setLoadError(err?.message || 'Could not load the hero video setting.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      abortRef.current?.abort?.();
      contentAbortRef.current?.abort?.();
      compareAbortRef.current?.abort?.();
      if (compareUrlRef.current) {
        try {
          URL.revokeObjectURL(compareUrlRef.current);
        } catch {
          /* noop */
        }
      }
      revokeStaged(stagedRef.current);
    };
  }, [load, revokeStaged]);

  /* ------------------------ compression planning ------------------------ */
  const isOriginalTarget = compressTarget === ORIGINAL_TARGET;
  const chosenTarget = isOriginalTarget ? null : getHeroCompressionTarget(compressTarget);
  const chosenTargetBytes = chosenTarget?.bytes || null;
  const chosenTargetLabel = isOriginalTarget ? 'Original quality' : chosenTarget?.label || '';
  const contentTierKey = contentInfo?.tier || 'medium';

  const needsCompression = Boolean(
    !isOriginalTarget && staged && chosenTargetBytes && needsCompressionForTarget(staged.file, chosenTargetBytes),
  );
  const originalTooBig = Boolean(isOriginalTarget && staged && staged.file.size > MAX_VIDEO_BYTES);

  const compressionPlan = useMemo(() => {
    if (!staged || !videoMeta || !chosenTargetBytes) return null;
    if (!(videoMeta.duration > 0) || !(videoMeta.width > 0) || !(videoMeta.height > 0)) return null;
    return pickCompressionSettings({
      width: videoMeta.width,
      height: videoMeta.height,
      duration: videoMeta.duration,
      // The hero clip always plays muted; the compressed copy has no audio track, so the
      // planner spends the entire budget on video.
      hasAudio: false,
      targetBytes: chosenTargetBytes,
      content: contentInfo || undefined,
      targets: HERO_TARGET_PRESETS,
    });
  }, [staged, videoMeta, chosenTargetBytes, contentInfo]);

  const planRejected = Boolean(needsCompression && compressionPlan && !compressionPlan.acceptable);
  const compressionBlocked = Boolean(needsCompression && compressSupport && !compressSupport.supported);
  const suggestedTarget = compressionPlan?.suggestedTargetId
    ? getHeroCompressionTarget(compressionPlan.suggestedTargetId)
    : null;

  const currentKey =
    staged && chosenTargetBytes ? heroCompressionKeyFor(staged.file, chosenTargetBytes, contentTierKey) : '';
  const activeCompare = compareResult && currentKey && compareResult.key === currentKey ? compareResult : null;

  // Size that publishing will actually upload (shown on the publish hint).
  const publishBytes = activeCompare
    ? activeCompare.result.file.size
    : needsCompression
      ? compressionPlan?.estimatedBytes || chosenTargetBytes || staged?.file.size || 0
      : staged?.file.size || 0;

  // Automatic comparison: whenever a clip needs compression for the chosen target (and the
  // target is acceptable + this browser can encode), compress it right away and show the
  // original next to the compressed copy. Waits for metadata + content analysis first.
  const autoKey =
    staged && needsCompression && compressionPlan && !planRejected && !compressionBlocked && videoMeta && !contentBusy
      ? currentKey
      : '';

  const startContentAnalysis = useCallback((file, key) => {
    contentAbortRef.current?.abort();
    const controller = new AbortController();
    contentAbortRef.current = controller;
    setContentInfo(null);
    setContentBusy(true);
    analyzeVideoContent(file, { signal: controller.signal })
      .then((summary) => {
        if (!controller.signal.aborted && stagedRef.current?.key === key) setContentInfo(summary);
      })
      .catch(() => {
        /* analysis is optional: the planner falls back to a neutral "medium" profile */
      })
      .finally(() => {
        if (contentAbortRef.current === controller) {
          contentAbortRef.current = null;
          setContentBusy(false);
        }
      });
  }, []);

  const pickVideo = (file) => {
    if (!file || publishing) return;
    const problem = validateVideoFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setProgress(null);
    contentAbortRef.current?.abort();
    contentAbortRef.current = null;
    clearCompare();
    revokeStaged(stagedRef.current);
    const key = `v-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setVideoMeta(null);
    setContentInfo(null);
    setContentBusy(false);
    setCompressSupport(null);
    setStaged({ key, file, previewUrl: URL.createObjectURL(file), posterFile: null, posterPreviewUrl: '' });

    // Probe local encoders once. A clip that does not need compression still uploads untouched
    // in browsers without WebCodecs — only compression-dependent actions are blocked.
    compressionSupport()
      .then((support) => {
        if (stagedRef.current?.key === key) setCompressSupport(support);
      })
      .catch(() => {
        if (stagedRef.current?.key === key) setCompressSupport({ supported: false, audio: false, reason: '' });
      });

    readVideoMetadata(file)
      .then((meta) => {
        if (stagedRef.current?.key !== key) return;
        setVideoMeta({ duration: meta.duration, width: meta.width, height: meta.height });
        if (meta.width > 0 && meta.height > 0 && meta.duration > 0) startContentAnalysis(file, key);
      })
      .catch((err) => {
        if (stagedRef.current?.key !== key) return;
        setError(err?.message || 'Could not read this video file.');
      });
  };

  const pickPoster = (file) => {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setStaged((current) => {
      if (!current) return current;
      if (current.posterPreviewUrl) URL.revokeObjectURL(current.posterPreviewUrl);
      return { ...current, posterFile: file, posterPreviewUrl: URL.createObjectURL(file) };
    });
  };

  const clearStaged = () => {
    if (publishing) return;
    contentAbortRef.current?.abort();
    contentAbortRef.current = null;
    clearCompare();
    revokeStaged(stagedRef.current);
    setStaged(null);
    setVideoMeta(null);
    setContentInfo(null);
    setContentBusy(false);
    setCompressSupport(null);
    setProgress(null);
    setError('');
  };

  const selectCompressTarget = (nextId) => {
    if (nextId === compressTarget || publishing) return;
    setError('');
    // A new target invalidates any in-flight or finished comparison (its key changes anyway).
    clearCompare();
    setCompressTarget(nextId);
  };

  /* --------------------------- compression + compare --------------------------- */
  const runCompare = async () => {
    const current = stagedRef.current;
    if (!current || publishing || compareAbortRef.current) return;
    const targetId = compressTarget;
    if (targetId === ORIGINAL_TARGET) return;
    const target = getHeroCompressionTarget(targetId);
    if (!target) return;
    const meta = videoMeta;
    if (!meta || !(meta.width > 0) || !(meta.height > 0) || !(meta.duration > 0)) return;
    const file = current.file;
    if (!needsCompressionForTarget(file, target.bytes)) return;

    const contentForCompression = contentInfo || null;
    const key = heroCompressionKeyFor(file, target.bytes, contentForCompression?.tier || 'medium');
    const plan = pickCompressionSettings({
      width: meta.width,
      height: meta.height,
      duration: meta.duration,
      hasAudio: false,
      targetBytes: target.bytes,
      content: contentForCompression || undefined,
      targets: HERO_TARGET_PRESETS,
    });
    if (!plan.acceptable) {
      autoAttemptRef.current = key;
      return;
    }

    // Reuse a finished result for the exact same file + target + content tier (no re-encode).
    const cached =
      compressedRef.current &&
      compressedRef.current.key === key &&
      compressedRef.current.source === file &&
      compareResult?.key !== key
        ? compressedRef.current.result
        : null;
    if (cached) {
      if (compareUrlRef.current) {
        try {
          URL.revokeObjectURL(compareUrlRef.current);
        } catch {
          /* noop */
        }
      }
      const url = URL.createObjectURL(cached.file);
      compareUrlRef.current = url;
      setCompareResult({ key, result: cached, url, targetBytes: target.bytes, targetLabel: target.label });
      setCompareProgress({ value: 100, label: 'Comparison ready', detail: '' });
      return;
    }

    setError('');
    setCompareBusy(true);
    setCompareProgress({ value: 0, label: 'Starting compression', detail: '' });
    const controller = new AbortController();
    compareAbortRef.current = controller;

    try {
      const result = await compressVideoToLimit(file, {
        targetBytes: target.bytes,
        maxBytes: Math.min(target.bytes, MAX_VIDEO_BYTES),
        content: contentForCompression || undefined,
        dropAudio: true,
        targets: HERO_TARGET_PRESETS,
        signal: controller.signal,
        onProgress: ({ progress: ratio, attempt }) => {
          if (controller.signal.aborted) return;
          const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
          setCompareProgress({
            value: percent,
            label: attempt > 1 ? `Compressing hero video (pass ${attempt})` : 'Compressing hero video in your browser',
            detail:
              attempt > 1
                ? `${percent}% · pass ${attempt} · first pass was over ${target.label}, tightening the bitrate`
                : `${percent}% · ${formatBytes(file.size)} → under ${target.label} · audio removed (the hero plays muted)`,
          });
        },
      });
      if (controller.signal.aborted) throw new UploadCancelledError();
      if (stagedRef.current?.key !== current.key) return;
      if (compareUrlRef.current) {
        try {
          URL.revokeObjectURL(compareUrlRef.current);
        } catch {
          /* noop */
        }
      }
      const url = URL.createObjectURL(result.file);
      compareUrlRef.current = url;
      compressedRef.current = { key, source: file, result };
      setCompareResult({ key, result, url, targetBytes: target.bytes, targetLabel: target.label });
      setCompareProgress({ value: 100, label: 'Comparison ready', detail: '' });
    } catch (err) {
      // Never loop on the same failing/cancelled attempt; a manual "Compress & compare" click
      // clears this guard.
      autoAttemptRef.current = key;
      if (controller.signal.aborted || err?.cancelled) {
        setCompareProgress({ value: 0, label: '', detail: '' });
      } else {
        setCompareProgress({ value: 0, label: '', detail: '' });
        setError(err?.message || 'Compression failed. Choose a larger target or try again.');
      }
    } finally {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
        setCompareBusy(false);
      }
    }
  };
  runCompareRef.current = runCompare;

  useEffect(() => {
    if (!autoKey || compareBusy || activeCompare) return;
    if (autoAttemptRef.current === autoKey) return;
    runCompareRef.current?.();
  }, [autoKey, compareBusy, activeCompare]);

  const handleManualCompare = () => {
    if (publishing || compareBusy || !needsCompression || planRejected || compressionBlocked) return;
    autoAttemptRef.current = '';
    if (activeCompare) {
      // "Compress again": drop the current comparison first so a fresh encode runs.
      clearCompare();
    }
    runCompareRef.current?.();
  };

  const cancelCompression = () => {
    if (!compareAbortRef.current) return;
    setCompareProgress((current) => ({ ...current, label: 'Cancelling compression', detail: '' }));
    compareAbortRef.current.abort();
  };

  const cancelUpload = () => {
    abortRef.current?.abort?.();
  };

  /* -------------------------------- publish -------------------------------- */
  const publish = async () => {
    const current = stagedRef.current;
    if (!current || publishing) return;
    const sourceFile = current.file;
    const targetId = compressTarget;
    const original = targetId === ORIGINAL_TARGET;
    const target = original ? null : getHeroCompressionTarget(targetId);
    const targetBytes = target?.bytes || null;
    const willCompress = Boolean(!original && targetBytes && needsCompressionForTarget(sourceFile, targetBytes));

    if (original) {
      if (sourceFile.size > MAX_VIDEO_BYTES) {
        setError(
          `This original file is ${formatBytes(sourceFile.size)}, over the ${MAX_VIDEO_MB} MB upload limit. Choose a compression target (up to ${formatBytes(HERO_MAX_TARGET_BYTES)}) or export a smaller clip.`,
        );
        return;
      }
    } else if (!target) {
      setError('Choose a compression target first.');
      return;
    } else if (willCompress) {
      const meta = videoMeta;
      if (!meta || !(meta.width > 0) || !(meta.height > 0) || !(meta.duration > 0)) {
        setError('Could not read this video. Choose the file again.');
        return;
      }
      const plan = pickCompressionSettings({
        width: meta.width,
        height: meta.height,
        duration: meta.duration,
        hasAudio: false,
        targetBytes,
        content: contentInfo || undefined,
        targets: HERO_TARGET_PRESETS,
      });
      if (!plan.acceptable) {
        // Never start encoding a target that cannot reach acceptable quality.
        setError(new CompressionQualityError(plan).message);
        return;
      }
    }
    if (compareBusy) return;

    const problem = validateVideoFile(sourceFile);
    if (problem) {
      setError(problem);
      return;
    }

    const tier = contentInfo?.tier || 'medium';
    const key = willCompress ? heroCompressionKeyFor(sourceFile, targetBytes, tier) : '';
    const cached =
      willCompress && compressedRef.current && compressedRef.current.key === key && compressedRef.current.source === sourceFile
        ? compressedRef.current.result
        : null;
    const willRunCompress = willCompress && !cached;
    const compressWeight = willRunCompress ? 34 : 0;

    setPublishing(true);
    setError('');
    setProgress({
      label: willRunCompress ? 'Preparing compression' : 'Checking storage space',
      value: 0,
      detail: `${formatBytes(sourceFile.size)} · ${sourceFile.name}`,
    });
    const controller = new AbortController();
    abortRef.current = controller;
    let uploadedVideo = null;
    let uploadedPoster = null;

    try {
      let videoToUpload = cached ? cached.file : sourceFile;
      let compression = cached || null;

      // 0) In-browser compression (skipped when the original already fits the target, when the
      //    owner chose Original quality, or when the comparison result can be reused).
      if (willRunCompress) {
        setProgress({
          label: 'Compressing hero video in your browser',
          value: 0,
          detail: `${formatBytes(sourceFile.size)} → under ${target.label} · audio removed (the hero plays muted)`,
        });
        const result = await compressVideoToLimit(sourceFile, {
          targetBytes,
          maxBytes: Math.min(targetBytes, MAX_VIDEO_BYTES),
          content: contentInfo || undefined,
          dropAudio: true,
          targets: HERO_TARGET_PRESETS,
          signal: controller.signal,
          onProgress: ({ progress: ratio, attempt }) => {
            if (controller.signal.aborted) return;
            const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
            setProgress({
              label: attempt > 1 ? `Compressing hero video (pass ${attempt})` : 'Compressing hero video in your browser',
              value: Math.round(Math.min(1, Math.max(0, ratio)) * compressWeight),
              detail:
                attempt > 1
                  ? `${percent}% · pass ${attempt} · first pass was over ${target.label}, tightening the bitrate`
                  : `${percent}% · ${formatBytes(sourceFile.size)} → under ${target.label} (${target.label})`,
            });
          },
        });
        if (controller.signal.aborted) throw new UploadCancelledError();
        compressedRef.current = { key, source: sourceFile, result };
        compression = result;
        videoToUpload = result.file;
        setProgress({
          label: 'Compression finished',
          value: compressWeight,
          detail: `${formatBytes(result.originalSize)} → ${formatBytes(result.file.size)} · ${result.width}×${result.height} · target ${target.label}`,
        });
      }

      // 1) Allowance check BEFORE any byte is sent.
      setProgress({
        label: 'Checking storage space',
        value: compressWeight,
        detail: `${formatBytes(videoToUpload.size)} · ${videoToUpload.name}`,
      });
      let usage = null;
      try {
        usage = await getStorageUsage();
      } catch {
        usage = null; // usage is advisory for content panels; the provider still enforces its own limit
      }
      if (controller.signal.aborted) throw new UploadCancelledError();
      const incoming = videoToUpload.size + (current.posterFile?.size || 0);
      const headroom = evaluateStorageHeadroom(usage, incoming);
      if (usage && !headroom.ok) throw new Error(headroom.message);

      // 2) Upload the video (the compressed copy when one was produced, otherwise the original).
      const videoLabel = compression ? 'Uploading compressed hero video' : 'Uploading hero video';
      const compressedNote = compression ? ` · compressed from ${formatBytes(compression.originalSize)}` : '';
      setProgress({
        label: videoLabel,
        value: compressWeight + 2,
        detail: `${formatBytes(videoToUpload.size)}${compressedNote}`,
      });
      uploadedVideo = await uploadContentVideo({
        projectId: HERO_PROJECT_ID,
        file: videoToUpload,
        signal: controller.signal,
        onStatus: (status) =>
          setProgress({
            label: status || videoLabel,
            value: compressWeight + 2,
            detail: `${formatBytes(videoToUpload.size)}${compressedNote}`,
          }),
        onRetry: ({ attempt, retries, delay, error: retryError }) =>
          setProgress((p) => ({
            ...(p || {}),
            label: 'Upload interrupted — retrying',
            detail: `${retryError?.message || 'Network error'} Retrying (${attempt}/${retries}) in ${Math.round(delay / 1000)}s…`,
          })),
        onProgress: ({ ratio }) =>
          setProgress({
            label: videoLabel,
            value: Math.round(compressWeight + ratio * (88 - compressWeight)),
            detail: `${Math.round(ratio * 100)}% of ${formatBytes(videoToUpload.size)}${compressedNote}`,
          }),
      });

      // 3) Poster: the chosen image, or an automatic frame grabbed from the published clip.
      setProgress({ label: 'Preparing poster image', value: 90, detail: '' });
      let posterFile = current.posterFile;
      if (!posterFile && !controller.signal.aborted) {
        try {
          posterFile = await capturePosterFrame(videoToUpload, 'landscape');
        } catch {
          posterFile = null;
        }
      }
      if (posterFile) {
        setProgress({ label: 'Uploading poster image', value: 92, detail: posterFile.name || 'poster' });
        try {
          uploadedPoster = await uploadContentImage({
            projectId: HERO_PROJECT_ID,
            file: posterFile,
            signal: controller.signal,
            onProgress: ({ ratio }) =>
              setProgress({ label: 'Uploading poster image', value: 92 + Math.round(ratio * 4), detail: `${Math.round(ratio * 100)}%` }),
          });
        } catch (posterError) {
          if (controller.signal.aborted) throw posterError;
          uploadedPoster = null; // a poster is optional — the clip itself still publishes
        }
      }

      if (controller.signal.aborted) throw new Error('Upload cancelled. The published hero video was not changed.');

      // 4) Publish atomically in app_settings. video_* describe what is actually served; the
      //    original_* / compression_* fields keep a record of what was uploaded and how.
      setProgress({ label: 'Publishing to the homepage', value: 98, detail: '' });
      const nextValue = {
        video_url: uploadedVideo.url,
        video_path: uploadedVideo.path,
        video_storage: uploadedVideo.storage,
        video_name: videoToUpload.name || sourceFile.name,
        video_size: videoToUpload.size,
        original_name: sourceFile.name,
        original_size: sourceFile.size,
        compression_target: willCompress ? targetId : ORIGINAL_TARGET,
        compressed: Boolean(willCompress),
        poster_url: uploadedPoster?.url || '',
        poster_path: uploadedPoster?.path || '',
        poster_storage: uploadedPoster?.storage || '',
        updated_at: new Date().toISOString(),
      };
      const saved = await saveHeroVideoSetting(nextValue);
      const previous = setting;
      setSetting({ ...nextValue, updated_at: saved?.updated_at || nextValue.updated_at });

      // 5) Only now remove the files that were replaced.
      if (previous?.video_path && previous.video_path !== nextValue.video_path) {
        await removeContentObject({ provider: previous.video_storage, kind: 'video', path: previous.video_path });
      }
      if (previous?.poster_path && previous.poster_path !== nextValue.poster_path) {
        await removeContentObject({ provider: previous.poster_storage, kind: 'thumbnail', path: previous.poster_path });
      }

      contentAbortRef.current?.abort();
      contentAbortRef.current = null;
      clearCompare();
      setVideoMeta(null);
      setContentInfo(null);
      setContentBusy(false);
      setCompressSupport(null);
      revokeStaged(current);
      setStaged(null);
      setProgress(null);
      pushToast?.(
        'success',
        willCompress ? 'Hero video compressed & published' : 'Hero video published',
        willCompress
          ? `The homepage now plays the compressed clip (${formatBytes(videoToUpload.size)} instead of ${formatBytes(sourceFile.size)}).`
          : 'The homepage now plays the new clip for every visitor.',
      );
    } catch (err) {
      // Keep the previously published setting untouched; clean up orphan files from this attempt.
      if (uploadedVideo?.path) await removeContentObject({ provider: uploadedVideo.provider, kind: 'video', path: uploadedVideo.path });
      if (uploadedPoster?.path) await removeContentObject({ provider: uploadedPoster.provider, kind: 'thumbnail', path: uploadedPoster.path });
      const message = controller.signal.aborted
        ? 'Upload cancelled. The last published hero video is still live.'
        : err?.message || 'The hero video could not be published.';
      setError(message);
      setProgress(null);
      pushToast?.('error', 'Hero video not published', message);
    } finally {
      abortRef.current = null;
      setPublishing(false);
    }
  };

  const resetToFallback = async () => {
    setResetting(true);
    try {
      const previous = setting;
      await clearHeroVideoSetting();
      setSetting(null);
      setResetOpen(false);
      if (previous?.video_path) await removeContentObject({ provider: previous.video_storage, kind: 'video', path: previous.video_path });
      if (previous?.poster_path) await removeContentObject({ provider: previous.poster_storage, kind: 'thumbnail', path: previous.poster_path });
      pushToast?.('success', 'Hero reset', 'The homepage is back to its designed portrait fallback.');
    } catch (err) {
      pushToast?.('error', 'Reset failed', err?.message || 'Could not reset the hero video.');
    } finally {
      setResetting(false);
    }
  };

  /* ------------------------------- rendering ------------------------------- */
  const stagedVideo = staged ? (
    <video
      className="adm-hv__video"
      src={staged.previewUrl}
      poster={staged.posterPreviewUrl || undefined}
      controls
      muted
      playsInline
      preload="metadata"
      data-testid="hero-staged-preview"
    />
  ) : null;

  const orientation = videoMeta && videoMeta.height > videoMeta.width ? 'portrait' : 'landscape';
  const publishDisabled =
    publishing ||
    compareBusy ||
    planRejected ||
    compressionBlocked ||
    originalTooBig ||
    Boolean(needsCompression && !compressionPlan);
  const liveTargetLabel =
    setting?.compression_target && setting.compression_target !== ORIGINAL_TARGET
      ? getHeroCompressionTarget(setting.compression_target)?.label || setting.compression_target
      : '';
  const compareSavings = activeCompare
    ? Math.max(0, Math.round((1 - activeCompare.result.file.size / Math.max(1, activeCompare.result.originalSize)) * 100))
    : 0;

  return (
    <section className="adm-panel adm-hv" id="adm-hero-video" aria-labelledby="adm-hv-title" data-testid="hero-video-panel">
      <div className="adm-msgs__head">
        <div className="adm-msgs__heading">
          <span className="adm-msgs__icon" aria-hidden="true">
            <Clapperboard size={18} />
          </span>
          <div>
            <h2 id="adm-hv-title">Hero Video Management</h2>
            <p>
              Upload or replace the cinematic background clip of the first screen. Choose how strongly to compress it —
              from 500 KB (strongest) up to 60 MB (lightest), or keep the original file untouched — compare the
              original next to the compressed copy, then publish. Publishing updates the live homepage immediately — no
              code, no rebuild. Leave it empty to use the designed portrait fallback.
            </p>
          </div>
        </div>
        <div className="adm-msgs__head-actions">
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={load} disabled={loading || publishing}>
            <RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <p className="adm-hint adm-hint--pad">
          <Loader2 size={15} className="adm-spin" aria-hidden="true" /> Loading the current hero video…
        </p>
      ) : loadError ? (
        <div className="adm-alert adm-alert--error adm-alert--row" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      ) : (
        <div className="adm-hv__grid">
          {/* ------------------------- currently published ------------------------- */}
          <article className="adm-hv__card">
            <header className="adm-hv__card-head">
              <span className={`adm-badge ${setting ? 'adm-badge--live' : 'adm-badge--auto'}`}>
                <CheckCircle2 size={12} aria-hidden="true" /> {setting ? 'Live on the site' : 'Fallback on the site'}
              </span>
              {setting?.updated_at && (
                <time className="adm-hv__time" dateTime={setting.updated_at}>
                  Updated {new Date(setting.updated_at).toLocaleString()}
                </time>
              )}
            </header>

            {setting ? (
              <>
                <div className="adm-hv__stage">
                  <video
                    className="adm-hv__video"
                    src={resolveMediaUrl(setting.video_url)}
                    poster={setting.poster_url ? resolveMediaUrl(setting.poster_url) : undefined}
                    controls
                    muted
                    playsInline
                    preload="metadata"
                    data-testid="hero-live-video"
                  />
                </div>
                <dl className="adm-hv__meta">
                  <div>
                    <dt>File name</dt>
                    <dd title={setting.video_name || ''}>{setting.video_name || 'Hero clip'}</dd>
                  </div>
                  <div>
                    <dt>Size</dt>
                    <dd>{Number(setting.video_size) > 0 ? formatBytes(Number(setting.video_size)) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Compression</dt>
                    <dd
                      title={
                        setting.compressed
                          ? `Original ${formatBytes(Number(setting.original_size) || 0)} → ${formatBytes(Number(setting.video_size) || 0)}${liveTargetLabel ? ` · target ${liveTargetLabel}` : ''}`
                          : 'Original quality (untouched)'
                      }
                    >
                      {setting.compressed
                        ? `${formatBytes(Number(setting.original_size) || 0)} → ${formatBytes(Number(setting.video_size) || 0)}${liveTargetLabel ? ` · ${liveTargetLabel}` : ''}`
                        : 'Original quality (untouched)'}
                    </dd>
                  </div>
                  <div>
                    <dt>Poster</dt>
                    <dd>{setting.poster_url ? 'Yes' : 'Automatic (first frame)'}</dd>
                  </div>
                </dl>
                <div className="adm-hv__actions">
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => videoInputRef.current?.click()}
                    disabled={publishing}
                    data-testid="hero-replace-btn"
                  >
                    <UploadCloud size={14} /> Replace video
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm adm-btn--danger"
                    onClick={() => setResetOpen(true)}
                    disabled={publishing || resetting}
                    data-testid="hero-reset-btn"
                  >
                    <Trash2 size={14} /> Remove / use fallback
                  </button>
                </div>
              </>
            ) : (
              <div className="adm-empty adm-hv__empty" data-testid="hero-empty-state">
                <span className="adm-empty__icon" aria-hidden="true">
                  <Film size={22} />
                </span>
                <h3>No hero video yet</h3>
                <p>
                  The homepage is showing the designed portrait fallback. Upload your showreel-style clip below and it
                  will take over the first screen as a cinematic background.
                </p>
                <button
                  type="button"
                  className="adm-btn adm-btn--primary"
                  onClick={() => videoInputRef.current?.click()}
                  disabled={publishing}
                  data-testid="hero-upload-btn"
                >
                  <UploadCloud size={15} /> Choose hero video
                </button>
              </div>
            )}
          </article>

          {/* ------------------------------ staging ------------------------------ */}
          <article className="adm-hv__card adm-hv__card--stage">
            <header className="adm-hv__card-head">
              <span className="adm-badge">Preview before publishing</span>
              {staged && (
                <button
                  type="button"
                  className="adm-icon-btn"
                  onClick={clearStaged}
                  disabled={publishing}
                  aria-label="Discard staged video"
                  data-testid="hero-discard-btn"
                >
                  <X size={15} />
                </button>
              )}
            </header>

            {staged ? (
              <>
                {activeCompare && !compareBusy ? (
                  <div
                    className="adm-compare adm-hv__compare"
                    data-testid="hero-compare"
                    data-target-bytes={activeCompare.targetBytes}
                    data-original-bytes={activeCompare.result.originalSize}
                    data-compressed-bytes={activeCompare.result.file.size}
                    data-savings={compareSavings}
                  >
                    <div className="adm-compare__head">
                      <strong>Original vs compressed</strong>
                      <span className="adm-badge adm-badge--auto">
                        <Check size={11} aria-hidden="true" /> Ready to publish
                      </span>
                    </div>
                    <div className="adm-compare__grid">
                      <figure className="adm-compare__item">
                        <figcaption>
                          <span>Original</span>
                          <b>{formatBytes(activeCompare.result.originalSize)}</b>
                        </figcaption>
                        <video
                          data-testid="hero-compare-original"
                          className={`adm-compare__video adm-compare__video--${orientation}`}
                          src={staged.previewUrl}
                          poster={staged.posterPreviewUrl || undefined}
                          controls
                          muted
                          playsInline
                          preload="metadata"
                        />
                        <span className="adm-compare__meta">
                          {videoMeta?.width}×{videoMeta?.height} · {formatDurationLabel(activeCompare.result.duration)}
                        </span>
                      </figure>
                      <figure className="adm-compare__item">
                        <figcaption>
                          <span>Compressed · {activeCompare.targetLabel}</span>
                          <b>{formatBytes(activeCompare.result.file.size)}</b>
                        </figcaption>
                        <video
                          data-testid="hero-compare-compressed"
                          className={`adm-compare__video adm-compare__video--${orientation}`}
                          src={activeCompare.url}
                          poster={staged.posterPreviewUrl || undefined}
                          controls
                          muted
                          playsInline
                          preload="metadata"
                        />
                        <span className="adm-compare__meta">
                          {activeCompare.result.width}×{activeCompare.result.height} ·{' '}
                          {formatDurationLabel(activeCompare.result.duration)} · {activeCompare.result.videoKbps} kbps video
                          · no audio
                        </span>
                      </figure>
                    </div>
                    <p className="adm-hint" data-testid="hero-compare-summary">
                      {compareSavings}% smaller ({formatBytes(activeCompare.result.originalSize)} →{' '}
                      {formatBytes(activeCompare.result.file.size)}) · Quality:{' '}
                      {QUALITY_LABELS[activeCompare.result.plan?.quality] || 'Good'} ·{' '}
                      {activeCompare.result.plan?.tier || ''} tier ·{' '}
                      {CONTENT_TIER_LABELS[activeCompare.result.plan?.contentTier] || 'Balanced'} content · Audio: removed
                      (the hero clip always plays muted)
                      {activeCompare.result.attempts > 1
                        ? ` · needed ${activeCompare.result.attempts} passes to land under ${activeCompare.targetLabel}`
                        : ''}
                      . Only the compressed MP4 is uploaded when you publish — your original file is never modified.
                    </p>
                  </div>
                ) : (
                  <div className="adm-hv__stage">
                    {stagedVideo}
                    <span className="adm-hv__staged-tag">Not published yet</span>
                  </div>
                )}

                <dl className="adm-hv__meta">
                  <div>
                    <dt>File name</dt>
                    <dd title={staged.file.name}>{staged.file.name}</dd>
                  </div>
                  <div>
                    <dt>Original size</dt>
                    <dd>{formatBytes(staged.file.size)}</dd>
                  </div>
                  <div>
                    <dt>Compression target</dt>
                    <dd data-testid="hero-staged-target">
                      {isOriginalTarget
                        ? 'Original quality — untouched'
                        : `${chosenTargetLabel}${needsCompression ? ' — compressed' : ' — not needed'}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Poster</dt>
                    <dd>{staged.posterFile ? staged.posterFile.name : 'Auto frame from the clip'}</dd>
                  </div>
                </dl>

                {/* ---------------------- compression controls ---------------------- */}
                <div className="adm-compress" data-testid="hero-compress-panel">
                  <div className="adm-compress__head">
                    <label className="adm-label" htmlFor="hero-compress-target">
                      Compression strength
                    </label>
                    <p className="adm-hint">
                      Pick how small the hero video should become: <strong>500 KB</strong> is the strongest compression,{' '}
                      <strong>{formatBytes(HERO_MAX_TARGET_BYTES)}</strong> is the lightest available, or choose{' '}
                      <strong>Original quality</strong> to upload your file untouched. The original and the compressed copy
                      are shown side by side before you publish; smaller files that already fit the target upload as-is.
                    </p>
                  </div>

                  <div className="adm-compress__row">
                    <select
                      id="hero-compress-target"
                      name="hero-compress-target"
                      className="adm-input adm-select"
                      data-testid="hero-compress-target"
                      value={compressTarget}
                      onChange={(event) => selectCompressTarget(event.target.value)}
                      disabled={publishing}
                    >
                      {HERO_COMPRESSION_TARGETS.map((target) => {
                        const unavailable = target.bytes > HERO_MAX_TARGET_BYTES + 1;
                        const note = target.note ? ` — ${target.note}` : '';
                        const suffix = unavailable
                          ? ` (needs a ${Math.round(target.bytes / (1024 * 1024))} MB upload limit — max here is ${formatBytes(HERO_MAX_TARGET_BYTES)})`
                          : '';
                        return (
                          <option key={target.id} value={target.id} disabled={unavailable}>
                            {target.label}
                            {note}
                            {suffix}
                          </option>
                        );
                      })}
                      <option value={ORIGINAL_TARGET}>Original quality — upload untouched (up to {MAX_VIDEO_MB} MB)</option>
                    </select>
                    {contentBusy ? (
                      <span className="adm-drop__busy" data-testid="hero-compress-analyzing">
                        <span className="adm-spinner" aria-hidden="true" /> Analysing motion &amp; detail…
                      </span>
                    ) : contentInfo ? (
                      <span className="adm-badge adm-badge--auto" data-testid="hero-compress-profile">
                        <Sparkles size={11} aria-hidden="true" /> {CONTENT_TIER_LABELS[contentInfo.tier] || 'Balanced'} content
                      </span>
                    ) : null}
                  </div>

                  {isOriginalTarget ? (
                    <div
                      className={`adm-plan ${originalTooBig ? 'is-rejected' : ''}`}
                      data-testid="hero-compress-plan"
                      data-target-id={ORIGINAL_TARGET}
                      data-will-compress="false"
                      data-acceptable={originalTooBig ? 'false' : 'true'}
                    >
                      {originalTooBig ? (
                        <div className="adm-plan__main">
                          <strong>Original file is too large to upload untouched</strong>
                          <span>
                            {formatBytes(staged.file.size)} is over the {MAX_VIDEO_MB} MB upload limit. Choose a compression
                            target up to {formatBytes(HERO_MAX_TARGET_BYTES)} instead.
                          </span>
                        </div>
                      ) : (
                        <div className="adm-plan__main">
                          <strong>Original quality — no compression</strong>
                          <span>
                            “{staged.file.name}” ({formatBytes(staged.file.size)}) will be uploaded exactly as you selected
                            it: same resolution, same bitrate, same audio track, nothing re-encoded.
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    videoMeta &&
                    chosenTargetBytes &&
                    compressionPlan && (
                      <div
                        className={`adm-plan ${planRejected ? 'is-rejected' : ''}`}
                        data-testid="hero-compress-plan"
                        data-target-id={chosenTarget?.id || ''}
                        data-target-bytes={chosenTargetBytes}
                        data-will-compress={needsCompression ? 'true' : 'false'}
                        data-acceptable={compressionPlan.acceptable ? 'true' : 'false'}
                        data-estimated-bytes={compressionPlan.estimatedBytes}
                        data-complexity-tier={compressionPlan.contentTier}
                        data-complexity={compressionPlan.complexity}
                        data-tier={compressionPlan.tier}
                        data-width={compressionPlan.width}
                        data-height={compressionPlan.height}
                        data-video-kbps={compressionPlan.videoKbps}
                        data-audio-kbps={compressionPlan.audioKbps}
                        data-quality={compressionPlan.quality}
                        data-capped={compressionPlan.capped ? 'true' : 'false'}
                      >
                        {needsCompression ? (
                          <>
                            <div className="adm-plan__main">
                              <strong>Target {chosenTargetLabel}</strong>
                              <span>
                                about {formatBytes(compressionPlan.estimatedBytes)} · {compressionPlan.width}×
                                {compressionPlan.height} · {compressionPlan.videoKbps} kbps video · no audio track ·{' '}
                                <b className={`adm-plan__quality adm-plan__quality--${compressionPlan.quality}`}>
                                  {QUALITY_LABELS[compressionPlan.quality] || compressionPlan.quality} quality
                                </b>
                              </span>
                            </div>
                            <p className="adm-hint">
                              {compressionPlan.tier} tier · {CONTENT_TIER_LABELS[compressionPlan.contentTier] || 'Balanced'}{' '}
                              motion/detail · {compressionPlan.width}×{compressionPlan.height} keeps the original aspect
                              ratio and orientation. The hero clip always plays muted, so audio is removed to give the
                              whole bitrate to the picture.
                              {compressionPlan.capped
                                ? ` Quality cap reached, so the output will be smaller than ${chosenTargetLabel} — short clips are not over-compressed.`
                                : ''}
                            </p>
                          </>
                        ) : (
                          <div className="adm-plan__main">
                            <strong>No compression needed</strong>
                            <span>
                              Original {formatBytes(staged.file.size)} already fits within {chosenTargetLabel} — it will be
                              uploaded as-is, with no re-encoding.
                            </span>
                          </div>
                        )}
                      </div>
                    )
                  )}

                  {planRejected && compressionPlan && (
                    <div className="adm-alert adm-alert--warn adm-compress__warn" role="alert" data-testid="hero-compress-warning">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <div className="adm-compress__warn-body">
                        <strong>
                          {chosenTargetLabel} is too small for this {formatDurationLabel(videoMeta?.duration || 0)} clip —
                          compression will not start.
                        </strong>{' '}
                        {compressionPlan.suggestedTargetId ? (
                          <>
                            Only about {Math.max(0, Math.round(compressionPlan.availableVideoKbps))} kbps would be left for
                            video at {compressionPlan.width}×{compressionPlan.height}, below the{' '}
                            {compressionPlan.minRequiredKbps} kbps minimum for acceptable quality. Use{' '}
                            {suggestedTarget?.label || formatBytes(compressionPlan.suggestedBytes || 0)} or larger to keep
                            it watchable.
                          </>
                        ) : (
                          <>
                            Even {formatBytes(HERO_MAX_TARGET_BYTES)} cannot keep this clip watchable (only about{' '}
                            {Math.max(0, Math.round(compressionPlan.availableVideoKbps))} kbps would be left for video).
                            Trim the clip, export a shorter version, or upload the original quality.
                          </>
                        )}
                        {compressionPlan.suggestedTargetId && (
                          <button
                            type="button"
                            className="adm-btn adm-btn--primary adm-btn--sm"
                            data-testid="hero-use-suggested"
                            onClick={() => selectCompressTarget(compressionPlan.suggestedTargetId)}
                            disabled={publishing || compareBusy}
                          >
                            <Check size={14} aria-hidden="true" /> Use suggested{' '}
                            {suggestedTarget?.label || formatBytes(compressionPlan.suggestedBytes || 0)}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {originalTooBig && (
                    <p className="adm-alert adm-alert--error" role="alert" data-testid="hero-original-warning">
                      <AlertTriangle size={14} aria-hidden="true" /> {formatBytes(staged.file.size)} is over the{' '}
                      {MAX_VIDEO_MB} MB upload limit, so the original cannot be uploaded untouched here. Choose a
                      compression target (up to {formatBytes(HERO_MAX_TARGET_BYTES)}) above.
                    </p>
                  )}

                  {needsCompression && compressionBlocked && (
                    <p className="adm-hint adm-hint--warn" data-testid="hero-compress-unsupported">
                      <AlertTriangle size={13} aria-hidden="true" /> This browser cannot compress videos locally (
                      {compressSupport?.reason || 'WebCodecs is unavailable'}). Choose Original quality or a target at
                      least as large as the file, or open the dashboard in Chrome or Edge on a computer.
                    </p>
                  )}

                  {needsCompression && compressionPlan && !planRejected && !compressionBlocked && (
                    <div className="adm-compress__actions">
                      {compareBusy ? (
                        <>
                          <button
                            type="button"
                            className="adm-btn adm-btn--ghost adm-btn--sm"
                            onClick={cancelCompression}
                            data-testid="hero-cancel-compress"
                          >
                            <X size={14} aria-hidden="true" /> Cancel compression
                          </button>
                          <div
                            className="adm-compress__progress"
                            role="status"
                            aria-live="polite"
                            data-testid="hero-compress-progress"
                            data-phase="compress"
                            data-value={compareProgress.value}
                          >
                            <div className="adm-progress__head">
                              <span>{compareProgress.label}</span>
                              {compareProgress.detail && <span className="adm-progress__detail">{compareProgress.detail}</span>}
                            </div>
                            <div className="adm-progress__track">
                              <span style={{ width: `${Math.max(4, compareProgress.value)}%` }} />
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="adm-btn adm-btn--primary adm-btn--sm"
                            onClick={handleManualCompare}
                            data-testid="hero-compress-btn"
                            disabled={publishing || contentBusy || !videoMeta || compareBusy}
                          >
                            <Clapperboard size={14} aria-hidden="true" />{' '}
                            {contentBusy ? 'Analysing clip…' : activeCompare ? 'Compress again & compare' : 'Compress & compare'}
                          </button>
                          <span className="adm-hint adm-compress__action-hint">
                            {activeCompare
                              ? 'Preview updated for the new target. Nothing is uploaded until you press Publish.'
                              : 'Compression starts automatically — the original and the compressed copy appear side by side before anything is uploaded.'}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="adm-hv__actions">
                  <button
                    type="button"
                    className="adm-btn adm-btn--primary"
                    onClick={publish}
                    disabled={publishDisabled}
                    data-testid="hero-publish-btn"
                  >
                    {publishing ? <Loader2 size={15} className="adm-spin" /> : <UploadCloud size={15} />}
                    {publishing ? 'Publishing…' : setting ? 'Publish to homepage' : 'Publish hero video'}
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => posterInputRef.current?.click()}
                    disabled={publishing}
                    data-testid="hero-poster-btn"
                  >
                    <ImagePlus size={14} /> {staged.posterFile ? 'Change poster' : 'Custom poster (optional)'}
                  </button>
                  {publishing && (
                    <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={cancelUpload} data-testid="hero-cancel-btn">
                      Cancel
                    </button>
                  )}
                </div>

                {!publishing && !publishDisabled && (
                  <p className="adm-hint" data-testid="hero-publish-hint">
                    Publishing will upload{' '}
                    <strong>
                      {activeCompare
                        ? `the compressed copy (${formatBytes(activeCompare.result.file.size)})`
                        : isOriginalTarget || !needsCompression
                          ? `the original file untouched (${formatBytes(staged.file.size)})`
                          : `the compressed copy (${formatBytes(publishBytes)})`}
                    </strong>
                    .
                  </p>
                )}

                {progress && (
                  <div className="adm-hv__progress" role="status" aria-live="polite" data-testid="hero-progress">
                    <div className="adm-progress__head">
                      <span>{progress.label}</span>
                      <strong>{Math.min(100, Math.max(0, Math.round(progress.value || 0)))}%</strong>
                    </div>
                    <div className="adm-progress__track">
                      <span
                        className="adm-progress__bar"
                        style={{ width: `${Math.min(100, Math.max(0, Number(progress.value) || 0))}%` }}
                      />
                    </div>
                    {progress.detail && <p className="adm-progress__detail">{progress.detail}</p>}
                  </div>
                )}

                {error && (
                  <p className="adm-alert adm-alert--error" role="alert" data-testid="hero-error">
                    <AlertTriangle size={14} aria-hidden="true" /> {error}
                  </p>
                )}
              </>
            ) : (
              <button
                type="button"
                className="adm-drop adm-hv__drop"
                onClick={() => videoInputRef.current?.click()}
                disabled={publishing}
                data-testid="hero-dropzone"
              >
                <span className="adm-drop__icon" aria-hidden="true">
                  <UploadCloud size={22} />
                </span>
                <strong>{setting ? 'Stage a replacement clip' : 'Upload your hero clip'}</strong>
                <span className="adm-drop__file">
                  MP4, WebM or MOV — usually 6–15 seconds, muted look, dark areas work best for the headline. After
                  choosing, pick a compression strength from 500 KB to {formatBytes(HERO_MAX_TARGET_BYTES)} (or original
                  quality) and compare before publishing.
                </span>
              </button>
            )}

            {!staged && error && (
              <p className="adm-alert adm-alert--error" role="alert" data-testid="hero-error">
                <AlertTriangle size={14} aria-hidden="true" /> {error}
              </p>
            )}

            <p className="adm-footnote">
              Uploads go to {TIGRIS_MODE ? 'Tigris (private bucket, served through the secure media proxy)' : 'Supabase Storage'}.
              Compression happens entirely in your browser before anything is uploaded and removes the audio track
              (the hero clip always plays muted). The clip plays muted and inline, and visitors with “reduce motion”
              enabled see the poster only. If an upload fails or is cancelled, the current published video stays live.
            </p>
          </article>
        </div>
      )}

      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
        className="adm-sr-only"
        tabIndex={-1}
        onChange={(event) => {
          pickVideo(event.target.files?.[0]);
          event.target.value = '';
        }}
        data-testid="hero-video-input"
      />
      <input
        ref={posterInputRef}
        type="file"
        accept="image/webp,image/jpeg,image/png,image/avif,.webp,.jpg,.jpeg,.png,.avif"
        className="adm-sr-only"
        tabIndex={-1}
        onChange={(event) => {
          pickPoster(event.target.files?.[0]);
          event.target.value = '';
        }}
        data-testid="hero-poster-input"
      />

      {resetOpen && (
        <ConfirmDialog
          title="Remove the hero video?"
          body="The homepage will immediately return to its designed portrait fallback. The uploaded clip and poster are deleted from storage."
          confirmLabel="Remove hero video"
          busy={resetting}
          onConfirm={resetToFallback}
          onCancel={() => !resetting && setResetOpen(false)}
        />
      )}
    </section>
  );
}
