import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clapperboard,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Star,
  UploadCloud,
  X,
} from 'lucide-react';
import { CATEGORIES } from '../../data/projects';
import { resolveMediaUrl } from '../../lib/media';
import { insertProject, updateProjectRow } from '../lib/adminApi';
import { TIGRIS_MODE } from '../lib/provider';
import { uploadFileToTigris } from '../lib/tigris';
import {
  AUTO_TARGET,
  COMPRESSION_TARGETS,
  CompressionQualityError,
  QUALITY_LABELS,
  UploadCancelledError,
  analyzeVideoContent,
  compressVideoToLimit,
  compressionSupport,
  compressionTargetsWithin,
  getCompressionTarget,
  needsCompressionForTarget,
  ORIGINAL_TARGET,
  pickCompressionSettings,
  resolveAutoTargetBytes,
} from '../lib/compress';
import { STORAGE_LIMIT_BYTES, evaluateStorageHeadroom, getStorageUsage, removeMediaObject } from '../lib/storage';
import {
  BUCKET_THUMBNAILS,
  BUCKET_VIDEOS,
  COMPRESS_TARGET_BYTES,
  MAX_IMAGE_MB,
  MAX_SOURCE_VIDEO_MB,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_MB,
  capturePosterFrame,
  formatBytes,
  formatDurationLabel,
  publicStorageUrl,
  readVideoMetadata,
  safeFileName,
  uploadToStorageWithRetry,
  validateImageFile,
  validateVideoFile,
} from '../lib/upload';

const CATEGORY_OPTIONS = CATEGORIES.filter((category) => category.id !== 'all');

/** Highest preset the configured upload ceiling allows (47 MB with the default 50 MB cap). */
const MAX_COMPRESSION_TARGET_BYTES = Math.min(
  COMPRESSION_TARGETS[COMPRESSION_TARGETS.length - 1].bytes,
  COMPRESS_TARGET_BYTES,
  MAX_VIDEO_BYTES,
);
const COMPRESSION_TARGET_OPTIONS = compressionTargetsWithin(MAX_COMPRESSION_TARGET_BYTES);
const SMALLEST_TARGET_BYTES = COMPRESSION_TARGET_OPTIONS[0]?.bytes || 500 * 1024;
const CONTENT_TIER_LABELS = { low: 'Calm', medium: 'Balanced', high: 'Busy' };
const compressionKeyFor = (file, targetBytes, contentTier) =>
  `${file?.name || ''}:${file?.size || 0}:${file?.lastModified || 0}|${Math.round(targetBytes)}|${contentTier || 'medium'}`;
const targetIdForBytes = (bytes) => COMPRESSION_TARGETS.find((target) => target.bytes === bytes)?.id || null;

const nextSortOrder = (items) => (items.reduce((max, item) => Math.max(max, Number(item.sort_order) || 0), 0) + 10);
const nextReelsOrder = (items) =>
  items.reduce((max, item) => Math.max(max, item.reels_order === null || item.reels_order === undefined ? 0 : Number(item.reels_order)), 0) + 1;

const parseTags = (value) =>
  value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 8);

const makeId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Create / edit drawer.
 * Files are uploaded to Supabase Storage when the form is submitted; the project row is only
 * written after every upload has succeeded, so a failed upload never creates a broken card.
 */
export default function ProjectEditor({ project, items, onClose, onSaved }) {
  const isEdit = Boolean(project);

  // Stable id for a brand-new project across repeated Save attempts. Uploads (and their resumable
  // multipart sessions + localStorage resume records) are keyed by this id, so generating a fresh
  // id on every submit would orphan the first attempt's parts and restart the upload from zero.
  const [draftId] = useState(() => project?.id || makeId());

  const [title, setTitle] = useState(project?.title || '');
  const [description, setDescription] = useState(project?.description || '');
  const [category, setCategory] = useState(project?.category || 'social');
  const [tags, setTags] = useState((project?.tags || []).join(', '));
  const [orientation, setOrientation] = useState(project?.orientation === 'landscape' ? 'landscape' : 'portrait');
  const [orientationAuto, setOrientationAuto] = useState(false);
  const [durationLabel, setDurationLabel] = useState(project?.duration_label || '00:00');
  const [durationSeconds, setDurationSeconds] = useState(Number(project?.duration_seconds) || 0);
  const [featured, setFeatured] = useState(Boolean(project?.featured));
  const [published, setPublished] = useState(project ? Boolean(project.published) : true);
  const [inReels, setInReels] = useState(project ? project.reels_order !== null && project.reels_order !== undefined : false);

  const [videoFile, setVideoFile] = useState(null);
  const [videoPreview, setVideoPreview] = useState('');
  const [videoMeta, setVideoMeta] = useState(null);
  const [videoBusy, setVideoBusy] = useState(false);

  // Adaptive compression: target size, sampled content profile, before-upload comparison.
  const [compressTarget, setCompressTarget] = useState(AUTO_TARGET);
  const [compressSupport, setCompressSupport] = useState(null);
  const [contentInfo, setContentInfo] = useState(null);
  const [contentBusy, setContentBusy] = useState(false);
  const [compareResult, setCompareResult] = useState(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const [compareProgress, setCompareProgress] = useState({ value: 0, label: '', detail: '' });

  const [thumbSource, setThumbSource] = useState(project?.thumbnail_url || project?.poster_url ? 'existing' : 'none');
  const [thumbFile, setThumbFile] = useState(null);
  const [thumbPreview, setThumbPreview] = useState(
    project ? resolveMediaUrl(project.thumbnail_url || project.poster_url || '') : '',
  );

  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState({ label: '', value: 0, detail: '', phase: '' });
  const [storageInfo, setStorageInfo] = useState(null);

  const drawerRef = useRef(null);
  const closeRef = useRef(null);
  const videoPreviewRef = useRef('');
  const thumbPreviewRef = useRef('');
  const thumbSourceRef = useRef(thumbSource);
  const objectUrls = useRef([]);
  const abortRef = useRef(null);
  // Result of the last in-browser compression (compare preview or a failed save), keyed by the
  // source File + target size + content tier. Lets a retry or the final save skip re-encoding.
  const compressedRef = useRef(null);
  const contentAbortRef = useRef(null);
  const compareAbortRef = useRef(null);
  const compareUrlRef = useRef('');

  thumbSourceRef.current = thumbSource;
  videoPreviewRef.current = videoPreview;
  thumbPreviewRef.current = thumbPreview;

  const initialSnapshot = useMemo(
    () =>
      JSON.stringify({
        title: project?.title || '',
        description: project?.description || '',
        category: project?.category || 'social',
        tags: (project?.tags || []).join(', '),
        orientation: project?.orientation === 'landscape' ? 'landscape' : 'portrait',
        durationLabel: project?.duration_label || '00:00',
        featured: Boolean(project?.featured),
        published: project ? Boolean(project.published) : true,
        inReels: project ? project.reels_order !== null && project.reels_order !== undefined : false,
      }),
    [project],
  );

  const isDirty = useMemo(() => {
    const current = JSON.stringify({ title, description, category, tags, orientation, durationLabel, featured, published, inReels });
    return current !== initialSnapshot || Boolean(videoFile) || thumbSource === 'manual' || thumbSource === 'auto';
  }, [title, description, category, tags, orientation, durationLabel, featured, published, inReels, videoFile, thumbSource, initialSnapshot]);

  const requestClose = useCallback(() => {
    if (saving) return;
    onClose();
  }, [saving, onClose]);

  useEffect(() => {
    const urls = objectUrls.current;
    return () => {
      abortRef.current?.abort();
      contentAbortRef.current?.abort();
      compareAbortRef.current?.abort();
      if (compareUrlRef.current) URL.revokeObjectURL(compareUrlRef.current);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  // Show the remaining Storage space in the editor. Failure is non-fatal: the headroom guard
  // simply re-checks when the form is submitted.
  useEffect(() => {
    let active = true;
    getStorageUsage()
      .then((usage) => {
        if (active) setStorageInfo(usage);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving && !isDirty) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, isDirty, onClose]);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  const trackUrl = (url) => {
    objectUrls.current.push(url);
    return url;
  };

  /* ------------------------ compression planning ------------------------ */
  const pendingThumb = thumbSource === 'manual' || thumbSource === 'auto' ? thumbFile : null;
  const pendingThumbBytes = pendingThumb?.size || 0;
  const storedHeadroomBytes = storageInfo
    ? Math.max(0, storageInfo.remainingBytes - pendingThumbBytes)
    : MAX_COMPRESSION_TARGET_BYTES;
  const autoTargetBytes = resolveAutoTargetBytes({
    headroomBytes: storedHeadroomBytes,
    maxBytes: MAX_COMPRESSION_TARGET_BYTES,
  });
  const isOriginalTarget = compressTarget === ORIGINAL_TARGET;
  const explicitTarget = compressTarget === AUTO_TARGET || isOriginalTarget ? null : getCompressionTarget(compressTarget);
  const explicitTargetAllowed = Boolean(explicitTarget && explicitTarget.bytes <= MAX_COMPRESSION_TARGET_BYTES + 1);
  const chosenTargetBytes =
    compressTarget === AUTO_TARGET ? autoTargetBytes : isOriginalTarget ? null : explicitTargetAllowed ? explicitTarget.bytes : null;
  const chosenTargetId =
    compressTarget === AUTO_TARGET ? targetIdForBytes(autoTargetBytes) : explicitTargetAllowed ? explicitTarget.id : null;
  const chosenTargetLabel = chosenTargetId
    ? getCompressionTarget(chosenTargetId)?.label || formatBytes(chosenTargetBytes || 0)
    : null;
  const contentTierKey = contentInfo?.tier || 'medium';

  const compressionPlan = useMemo(() => {
    if (!videoFile || !videoMeta || !chosenTargetBytes) return null;
    if (!(videoMeta.duration > 0) || !(videoMeta.width > 0) || !(videoMeta.height > 0)) return null;
    return pickCompressionSettings({
      width: videoMeta.width,
      height: videoMeta.height,
      duration: videoMeta.duration,
      hasAudio: contentInfo ? contentInfo.hasAudio !== false : true,
      targetBytes: chosenTargetBytes,
      content: contentInfo || undefined,
    });
  }, [videoFile, videoMeta, chosenTargetBytes, contentInfo]);

  // Smart compression runs in BOTH storage modes: oversized clips are re-encoded in the
  // browser (H.264 + AAC via lib/compress.js) before upload — to Supabase Storage or Tigris
  // alike. Files already at/under the chosen target (or with Original selected) upload as-is.
  const chosenNeedsCompression = Boolean(
    videoFile && chosenTargetBytes && needsCompressionForTarget(videoFile, chosenTargetBytes),
  );
  const planRejected = Boolean(chosenNeedsCompression && compressionPlan && !compressionPlan.acceptable);
  const compressionBlocked = Boolean(chosenNeedsCompression && compressSupport && !compressSupport.supported);
  const autoUnavailable = Boolean(videoFile && compressTarget === AUTO_TARGET && !autoTargetBytes);
  const currentCompressionKey =
    videoFile && chosenTargetBytes ? compressionKeyFor(videoFile, chosenTargetBytes, contentTierKey) : '';
  const activeCompare =
    compareResult && currentCompressionKey && compareResult.key === currentCompressionKey ? compareResult : null;
  const suggestedTarget = compressionPlan?.suggestedTargetId
    ? getCompressionTarget(compressionPlan.suggestedTargetId)
    : null;

  const clearCompare = () => {
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    if (compareUrlRef.current) {
      URL.revokeObjectURL(compareUrlRef.current);
      compareUrlRef.current = '';
    }
    setCompareBusy(false);
    setCompareProgress({ value: 0, label: '', detail: '' });
    setCompareResult(null);
  };

  const selectCompressTarget = (nextId) => {
    if (nextId === compressTarget || saving) return;
    setError('');
    clearCompare();
    setCompressTarget(nextId);
  };

  const handleTargetChange = (event) => {
    selectCompressTarget(event.target.value);
  };

  const startContentAnalysis = (file) => {
    contentAbortRef.current?.abort();
    const controller = new AbortController();
    contentAbortRef.current = controller;
    setContentInfo(null);
    setContentBusy(true);
    analyzeVideoContent(file, { signal: controller.signal })
      .then((summary) => {
        if (!controller.signal.aborted) setContentInfo(summary);
      })
      .catch(() => {
        if (!controller.signal.aborted) setContentInfo(null);
      })
      .finally(() => {
        if (contentAbortRef.current === controller) {
          contentAbortRef.current = null;
          setContentBusy(false);
        }
      });
  };

  /* ----------------------------- video ----------------------------- */
  const handleVideoChosen = async (file) => {
    if (!file || saving) return;
    setError('');
    const invalid = validateVideoFile(file);
    if (invalid) {
      setError(invalid);
      return;
    }

    // Probe the local encoders once (both storage modes) so the editor knows whether the
    // comparison preview and smaller targets are available. A clip that already fits the
    // chosen target — or where the owner picks "Original" — still works in browsers without
    // WebCodecs; only files that MUST be compressed to fit the upload limit are hard-blocked.
    const support = await compressionSupport();
    if (saving) return;
    setCompressSupport(support);
    if (file.size > MAX_VIDEO_BYTES && !support?.supported) {
      setError(
        `This video is ${formatBytes(file.size)}, over the ${MAX_VIDEO_MB} MB upload limit, and this browser cannot compress it locally (${support?.reason || 'WebCodecs is unavailable'}). Open the dashboard in Chrome or Edge on a computer, or export a smaller clip and try again.`,
      );
      return;
    }

    clearCompare();
    contentAbortRef.current?.abort();
    contentAbortRef.current = null;
    setContentInfo(null);
    setContentBusy(false);
    compressedRef.current = null;
    if (videoPreviewRef.current) URL.revokeObjectURL(videoPreviewRef.current);
    const url = trackUrl(URL.createObjectURL(file));
    setVideoFile(file);
    setVideoPreview(url);
    setVideoBusy(true);

    try {
      const meta = await readVideoMetadata(file);
      if (meta.width > 0 && meta.height > 0) {
        const detected = meta.height > meta.width ? 'portrait' : 'landscape';
        setOrientation(detected);
        setOrientationAuto(true);

        // Offer a poster frame when there is no thumbnail yet (new project, or one without media).
        if (thumbSourceRef.current !== 'manual') {
          const poster = await capturePosterFrame(file, detected);
          if (poster && thumbSourceRef.current !== 'manual') {
            if (thumbPreviewRef.current && thumbPreviewRef.current.startsWith('blob:')) {
              URL.revokeObjectURL(thumbPreviewRef.current);
            }
            const previewUrl = trackUrl(URL.createObjectURL(poster));
            setThumbFile(poster);
            setThumbPreview(previewUrl);
            setThumbSource('auto');
          }
        }
      }
      if (Number.isFinite(meta.duration) && meta.duration > 0) {
        setDurationLabel(formatDurationLabel(meta.duration));
        setDurationSeconds(Number(meta.duration.toFixed(2)));
      }
      setVideoMeta({ duration: meta.duration, width: meta.width, height: meta.height });
      if (meta.width > 0 && meta.height > 0 && meta.duration > 0) startContentAnalysis(file);
    } catch (err) {
      setError(err?.message || 'Could not read this video file.');
    } finally {
      setVideoBusy(false);
    }
  };

  const handleVideoInput = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    handleVideoChosen(file);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) handleVideoChosen(file);
  };

  /** Compress the chosen clip to the selected target and show original vs compressed side by side. */
  const handleCompare = async () => {
    if (!videoFile || !chosenTargetBytes || !compressionPlan || saving || compareBusy) return;
    if (!chosenNeedsCompression || !compressionPlan.acceptable || compressionBlocked) return;
    setError('');
    setCompareBusy(true);
    setCompareProgress({ value: 0, label: 'Starting compression preview', detail: '' });

    const controller = new AbortController();
    compareAbortRef.current = controller;
    const targetBytes = chosenTargetBytes;
    const targetLabel = chosenTargetLabel || formatBytes(targetBytes);
    const contentForCompression = contentInfo || null;
    const key = compressionKeyFor(videoFile, targetBytes, contentForCompression?.tier || 'medium');

    try {
      const result = await compressVideoToLimit(videoFile, {
        targetBytes,
        maxBytes: Math.min(targetBytes, MAX_VIDEO_BYTES),
        content: contentForCompression || undefined,
        signal: controller.signal,
        onProgress: ({ progress: ratio, attempt }) => {
          if (controller.signal.aborted) return;
          const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
          setCompareProgress({
            value: percent,
            label: attempt > 1 ? `Compressing preview (pass ${attempt})` : 'Compressing preview in your browser',
            detail:
              attempt > 1
                ? `${percent}% · pass ${attempt} · first pass was over ${targetLabel}, tightening the bitrate`
                : `${percent}% · ${formatBytes(videoFile.size)} → under ${formatBytes(targetBytes)}`,
          });
        },
      });
      if (controller.signal.aborted) throw new UploadCancelledError();
      if (compareUrlRef.current) URL.revokeObjectURL(compareUrlRef.current);
      const url = trackUrl(URL.createObjectURL(result.file));
      compareUrlRef.current = url;
      compressedRef.current = { key, source: videoFile, result };
      setCompareResult({ key, result, url, targetBytes, targetLabel });
      setCompareProgress({ value: 100, label: 'Comparison ready', detail: '' });
    } catch (err) {
      if (controller.signal.aborted || err?.cancelled) {
        if (compareAbortRef.current === controller) {
          setCompareProgress({ value: 0, label: '', detail: '' });
        }
      } else {
        setError(err?.message || 'Compression failed. Choose a larger target or try again.');
      }
    } finally {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
        setCompareBusy(false);
      }
    }
  };

  const handleCancelCompare = () => {
    if (!compareAbortRef.current) return;
    setCompareProgress((current) => ({ ...current, label: 'Cancelling preview' }));
    compareAbortRef.current.abort();
  };

  /* --------------------------- thumbnail --------------------------- */
  const handleThumbChosen = (file) => {
    if (!file || saving) return;
    setError('');
    const invalid = validateImageFile(file);
    if (invalid) {
      setError(invalid);
      return;
    }
    if (thumbPreviewRef.current && thumbPreviewRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(thumbPreviewRef.current);
    }
    const url = trackUrl(URL.createObjectURL(file));
    setThumbFile(file);
    setThumbPreview(url);
    setThumbSource('manual');
  };

  const handleThumbInput = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    handleThumbChosen(file);
  };

  const recapturePoster = async () => {
    if (!videoFile || saving) return;
    setError('');
    const poster = await capturePosterFrame(videoFile, orientation);
    if (!poster) {
      setError('Your browser could not capture a frame from this video. Upload a thumbnail image instead.');
      return;
    }
    if (thumbPreviewRef.current && thumbPreviewRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(thumbPreviewRef.current);
    }
    const url = trackUrl(URL.createObjectURL(poster));
    setThumbFile(poster);
    setThumbPreview(url);
    setThumbSource('auto');
  };

  /* ----------------------------- submit ---------------------------- */
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Give the project a title first.');
      return;
    }
    if (!isEdit && !videoFile) {
      setError('Choose a video file to upload.');
      return;
    }
    if (!isEdit && thumbSource === 'none') {
      setError('Add a thumbnail image so the card has a cover.');
      return;
    }
    if (!isEdit && thumbSource === 'auto' && !thumbFile) {
      setError('Add a thumbnail image so the card has a cover.');
      return;
    }

    setSaving(true);
    setError('');
    setProgress({ label: videoFile ? 'Preparing upload' : 'Saving to the database', value: 0, detail: '', phase: 'prepare' });

    // Freeze the content profile for this save and stop any background analysis / preview so
    // the encoder has the whole machine. Whatever the plan card showed is what gets used.
    const contentForCompression = contentInfo || null;
    const contentTierAtStart = contentForCompression?.tier || 'medium';
    contentAbortRef.current?.abort();
    contentAbortRef.current = null;
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    setContentBusy(false);

    const id = project?.id || draftId;
    const uploaded = [];
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    let videoUrl = project?.video_url || '';
    let videoPath = project?.video_path || null;
    let thumbUrl = project?.thumbnail_url || '';
    let posterUrl = project?.poster_url || '';
    let thumbPath = project?.thumbnail_path || null;
    // Which storage holds each file: 'supabase' | 'tigris' | 'bundled'. Existing projects keep
    // their provider unless a new file is uploaded (which always uses the active provider).
    const defaultProvider = TIGRIS_MODE ? 'tigris' : 'supabase';
    let videoStorage =
      project?.video_storage ||
      (project?.video_path ? 'supabase' : project?.video_url ? 'bundled' : defaultProvider);
    let thumbStorage =
      project?.thumbnail_storage ||
      (project?.thumbnail_path ? 'supabase' : project?.thumbnail_url || project?.poster_url ? 'bundled' : defaultProvider);

    const onCancel = () => signal.aborted;

    /** Fresh storage reading + headroom verdict, or null when the usage cannot be read right now. */
    const readHeadroom = async (incomingBytes) => {
      let current = null;
      try {
        current = await getStorageUsage();
        setStorageInfo(current);
      } catch {
        current = null;
      }
      if (onCancel()) throw new UploadCancelledError();
      return current ? evaluateStorageHeadroom(current, incomingBytes) : null;
    };

    try {
      const thumbToUpload = thumbSource === 'manual' || thumbSource === 'auto' ? thumbFile : null;
      const hasVideo = Boolean(videoFile);
      const hasThumb = Boolean(thumbToUpload);
      const thumbBytes = hasThumb ? thumbToUpload.size : 0;
      const stamp = Date.now();

      if (hasVideo && (!videoMeta || !(videoMeta.width > 0) || !(videoMeta.height > 0) || !(videoMeta.duration > 0))) {
        throw new Error('Could not read this video. Choose the file again.');
      }

      /* -------- 1. Fresh storage reading + target decision (Auto re-resolves live) -------- */
      setProgress({ label: 'Checking storage space', value: 0, detail: '', phase: 'prepare' });
      let currentUsage = null;
      try {
        currentUsage = await getStorageUsage();
        setStorageInfo(currentUsage);
      } catch {
        currentUsage = null;
      }
      if (onCancel()) throw new UploadCancelledError();

      let targetBytes = chosenTargetBytes;
      let targetLabel = chosenTargetLabel || (targetBytes ? formatBytes(targetBytes) : '');
      if (hasVideo) {
        if (isOriginalTarget) {
          targetBytes = null;
          targetLabel = 'Original quality';
          if (videoFile.size > MAX_VIDEO_BYTES) {
            throw new Error(
              `This original file is ${formatBytes(videoFile.size)}, over the ${MAX_VIDEO_MB} MB upload limit. Choose a compression target (up to ${formatBytes(MAX_COMPRESSION_TARGET_BYTES)}) or export a smaller clip.`,
            );
          }
        } else if (compressTarget === AUTO_TARGET) {
          const headroom = currentUsage
            ? Math.max(0, currentUsage.remainingBytes - thumbBytes)
            : MAX_COMPRESSION_TARGET_BYTES;
          targetBytes = resolveAutoTargetBytes({ headroomBytes: headroom, maxBytes: MAX_COMPRESSION_TARGET_BYTES });
          if (!targetBytes) {
            // Explain the shortage with the same headroom verdict used for every other upload.
            const needed = Math.min(videoFile.size, SMALLEST_TARGET_BYTES) + thumbBytes;
            const verdict = currentUsage ? evaluateStorageHeadroom(currentUsage, needed) : null;
            throw new Error(
              verdict?.message ||
                `Not enough storage: at least ${formatBytes(SMALLEST_TARGET_BYTES)} must stay free after this thumbnail so the clip can be compressed. Delete a project or an unused file, then try again.`,
            );
          }
          const resolvedId = targetIdForBytes(targetBytes);
          targetLabel = getCompressionTarget(resolvedId)?.label || formatBytes(targetBytes);
        } else if (!(targetBytes > 0)) {
          throw new Error('Choose a compression target first.');
        }
      }

      const willCompress = hasVideo && targetBytes && needsCompressionForTarget(videoFile, targetBytes);
      const plan = willCompress
        ? pickCompressionSettings({
            width: videoMeta.width,
            height: videoMeta.height,
            duration: videoMeta.duration,
            hasAudio: contentForCompression ? contentForCompression.hasAudio !== false : true,
            targetBytes,
            content: contentForCompression || undefined,
          })
        : null;
      // Pre-check: never start encoding a target that cannot reach acceptable quality.
      if (plan && !plan.acceptable) throw new CompressionQualityError(plan, plan.reason);

      const cacheKey = willCompress ? compressionKeyFor(videoFile, targetBytes, contentTierAtStart) : '';
      const cached =
        willCompress &&
        compressedRef.current?.source === videoFile &&
        compressedRef.current?.key === cacheKey
          ? compressedRef.current.result
          : null;
      const willRunCompress = willCompress && !cached;

      // Progress budget (0–100): compression → video upload → thumbnail upload. A tiny sliver
      // stays for the database write so the bar never sits at 100% while the row is saving.
      const compressWeight = willRunCompress ? (hasThumb ? 45 : 50) : 0;
      const videoWeight = hasVideo ? 100 - compressWeight - (hasThumb ? 10 : 0) : 0;
      const thumbWeight = hasThumb ? 100 - compressWeight - videoWeight : 0;

      /* -------- 2. Storage allowance check (before any heavy work) -------- */
      const estimatedIncoming =
        (hasVideo ? (willCompress ? Math.min(videoFile.size, targetBytes) : videoFile.size) : 0) + thumbBytes;
      const preCheck = currentUsage ? evaluateStorageHeadroom(currentUsage, estimatedIncoming) : null;
      if (preCheck && !preCheck.ok) throw new Error(preCheck.message);

      /* -------- 3. Optional in-browser compression (reuses the comparison result) -------- */
      let videoToUpload = cached ? cached.file : videoFile;
      let compression = cached;
      if (hasVideo && willRunCompress) {
        setProgress({
          label: 'Compressing video in your browser',
          value: 0,
          detail: `${formatBytes(videoFile.size)} → under ${formatBytes(targetBytes)} (${targetLabel})`,
          phase: 'compress',
        });
        const result = await compressVideoToLimit(videoFile, {
          targetBytes,
          maxBytes: Math.min(targetBytes, MAX_VIDEO_BYTES),
          content: contentForCompression || undefined,
          signal,
          onProgress: ({ progress: ratio, attempt }) => {
            if (onCancel()) return;
            const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
            setProgress({
              label: attempt > 1 ? `Compressing video (pass ${attempt})` : 'Compressing video in your browser',
              value: Math.round(Math.min(1, Math.max(0, ratio)) * compressWeight),
              detail:
                attempt > 1
                  ? `${percent}% · pass ${attempt} · first pass was over ${targetLabel}, tightening the bitrate`
                  : `${percent}% · ${formatBytes(videoFile.size)} → under ${formatBytes(targetBytes)} (${targetLabel})`,
              phase: 'compress',
            });
          },
        });
        if (onCancel()) throw new UploadCancelledError();
        compressedRef.current = { key: cacheKey, source: videoFile, result };
        compression = result;
        videoToUpload = result.file;
        setProgress({
          label: 'Compression finished',
          value: compressWeight,
          detail: `${formatBytes(result.originalSize)} → ${formatBytes(result.file.size)} · ${result.width}×${result.height} · target ${targetLabel}`,
          phase: 'compress',
        });
      }

      /* -------- 4. Final allowance check with the real upload size -------- */
      const actualIncoming = (hasVideo ? videoToUpload.size : 0) + thumbBytes;
      setProgress({
        label: 'Checking storage space',
        value: compressWeight,
        detail: compression ? `Compressed to ${formatBytes(compression.file.size)}` : '',
        phase: 'prepare',
      });
      const finalCheck = await readHeadroom(actualIncoming);
      if (finalCheck && !finalCheck.ok) throw new Error(finalCheck.message);

      /* -------- 5. Upload the video (retries transient network errors) -------- */
      if (hasVideo) {
        const videoLabel = compression ? 'Uploading compressed video' : 'Uploading video';
        const compressedNote = compression ? ` · compressed from ${formatBytes(compression.originalSize)}` : '';
        if (TIGRIS_MODE) {
          // Direct-to-Tigris upload: single presigned PUT for small clips, multipart with
          // per-part retry and resume for large ones. Credentials stay in the tigris-api function.
          const result = await uploadFileToTigris({
            projectId: id,
            kind: 'video',
            file: videoToUpload,
            signal,
            onStatus: (status) =>
              setProgress({
                label: status || videoLabel,
                value: Math.round(compressWeight),
                detail: `${formatBytes(videoToUpload.size)} · large files upload in parts and can be resumed`,
                phase: 'upload',
              }),
            onRetry: ({ attempt, retries, delay, error, partNumber, totalParts }) =>
              setProgress((current) => ({
                ...current,
                label: partNumber ? `Retrying part ${partNumber}/${totalParts}` : 'Upload interrupted — retrying',
                detail: `${error?.message || 'Network error'} Retrying (${attempt}/${retries}) in ${Math.round(delay / 1000)}s…`,
                phase: 'upload',
              })),
            onProgress: ({ ratio }) =>
              setProgress({
                label: videoLabel,
                value: Math.round(compressWeight + ratio * videoWeight),
                detail: `${Math.round(ratio * 100)}% of ${formatBytes(videoToUpload.size)}${compressedNote}`,
                phase: 'upload',
              }),
          });
          uploaded.push({ provider: 'tigris', kind: 'video', path: result.key });
          videoUrl = result.url;
          videoPath = result.key;
          videoStorage = 'tigris';
        } else {
          const path = `${id}/${stamp}-${safeFileName(videoToUpload.name)}`;
          setProgress({ label: videoLabel, value: compressWeight, detail: `0% of ${formatBytes(videoToUpload.size)}${compressedNote}`, phase: 'upload' });
          await uploadToStorageWithRetry({
            bucket: BUCKET_VIDEOS,
            path,
            file: videoToUpload,
            signal,
            onRetry: ({ attempt, retries, delay, error }) =>
              setProgress({
                label: 'Upload interrupted — retrying',
                value: compressWeight,
                detail: `${error?.message || 'Network error'} Retrying (${attempt}/${retries}) in ${Math.round(delay / 1000)}s…`,
                phase: 'upload',
              }),
            onProgress: (value) =>
              setProgress({
                label: videoLabel,
                value: Math.round(compressWeight + value * videoWeight),
                detail: `${Math.round(value * 100)}% of ${formatBytes(videoToUpload.size)}${compressedNote}`,
                phase: 'upload',
              }),
          });
          uploaded.push({ provider: 'supabase', kind: 'video', path });
          videoUrl = publicStorageUrl(BUCKET_VIDEOS, path);
          videoPath = path;
          videoStorage = 'supabase';
        }
      }

      /* -------- 6. Upload the thumbnail -------- */
      if (hasThumb) {
        const thumbBase = compressWeight + videoWeight;
        setProgress({ label: 'Uploading thumbnail', value: thumbBase, detail: '', phase: 'upload' });
        if (TIGRIS_MODE) {
          // Thumbnails (including auto-captured poster frames) also live in Tigris in this mode.
          const result = await uploadFileToTigris({
            projectId: id,
            kind: 'thumbnail',
            file: thumbToUpload,
            signal,
            onRetry: ({ attempt, retries, delay, error }) =>
              setProgress({
                label: 'Thumbnail upload interrupted — retrying',
                value: thumbBase,
                detail: `${error?.message || 'Network error'} Retrying (${attempt}/${retries}) in ${Math.round(delay / 1000)}s…`,
                phase: 'upload',
              }),
            onProgress: ({ ratio }) =>
              setProgress({
                label: 'Uploading thumbnail',
                value: Math.round(thumbBase + ratio * thumbWeight),
                detail: `${Math.round(ratio * 100)}%`,
                phase: 'upload',
              }),
          });
          uploaded.push({ provider: 'tigris', kind: 'thumbnail', path: result.key });
          thumbUrl = result.url;
          posterUrl = result.url;
          thumbPath = result.key;
          thumbStorage = 'tigris';
        } else {
          const path = `${id}/${stamp}-${safeFileName(thumbToUpload.name || 'thumbnail.webp')}`;
          await uploadToStorageWithRetry({
            bucket: BUCKET_THUMBNAILS,
            path,
            file: thumbToUpload,
            signal,
            onRetry: ({ attempt, retries, delay, error }) =>
              setProgress({
                label: 'Thumbnail upload interrupted — retrying',
                value: thumbBase,
                detail: `${error?.message || 'Network error'} Retrying (${attempt}/${retries}) in ${Math.round(delay / 1000)}s…`,
                phase: 'upload',
              }),
            onProgress: (value) =>
              setProgress({
                label: 'Uploading thumbnail',
                value: Math.round(thumbBase + value * thumbWeight),
                detail: `${Math.round(value * 100)}%`,
                phase: 'upload',
              }),
          });
          uploaded.push({ provider: 'supabase', kind: 'thumbnail', path });
          thumbUrl = publicStorageUrl(BUCKET_THUMBNAILS, path);
          posterUrl = thumbUrl;
          thumbPath = path;
          thumbStorage = 'supabase';
        }
      }

      if (!posterUrl) posterUrl = thumbUrl;

      if (onCancel()) throw new UploadCancelledError();
      setProgress({ label: 'Saving to the database', value: 100, detail: '', phase: 'save' });

      const fields = {
        title: trimmedTitle,
        description: description.trim(),
        category,
        video_url: videoUrl,
        thumbnail_url: thumbUrl || null,
        poster_url: posterUrl || thumbUrl || null,
        orientation,
        aspect_ratio: orientation === 'landscape' ? '16 / 9' : '9 / 16',
        duration_label: durationLabel.trim() || '00:00',
        duration_seconds: Number.isFinite(Number(durationSeconds)) ? Math.max(0, Number(durationSeconds)) : 0,
        tags: parseTags(tags),
        featured,
        published,
      };

      let saved;
      if (isEdit) {
        const reelsOrder = inReels ? project.reels_order ?? nextReelsOrder(items) : null;
        // Keep the storage provider + object path in sync with the URLs so replaced files can be
        // cleaned up now and the current files are removed when the project is deleted later.
        saved = await updateProjectRow(id, {
          ...fields,
          video_path: videoPath,
          thumbnail_path: thumbPath,
          video_storage: videoStorage,
          thumbnail_storage: thumbStorage,
          reels_order: reelsOrder,
        });
      } else {
        saved = await insertProject({
          id,
          ...fields,
          sort_order: nextSortOrder(items),
          reels_order: inReels ? nextReelsOrder(items) : null,
          video_path: videoPath,
          thumbnail_path: thumbPath,
          video_storage: videoStorage,
          thumbnail_storage: thumbStorage,
        });
      }

      // The row now points at the new files: remove the replaced ones from whichever provider
      // held them (best effort). Bundled media has no stored object and is never touched here.
      if (isEdit) {
        if (videoPath && project.video_path && project.video_path !== videoPath) {
          removeMediaObject(project.video_storage || 'supabase', 'video', project.video_path).catch(() => {});
        }
        if (thumbPath && project.thumbnail_path && project.thumbnail_path !== thumbPath) {
          removeMediaObject(project.thumbnail_storage || 'supabase', 'thumbnail', project.thumbnail_path).catch(() => {});
        }
      }

      abortRef.current = null;
      onSaved(saved, {
        isEdit,
        compressed: compression
          ? {
              originalSize: compression.originalSize,
              size: compression.file.size,
              width: compression.width,
              height: compression.height,
              targetLabel,
            }
          : null,
      });
    } catch (err) {
      // Roll back files uploaded during this attempt so neither provider collects orphans.
      // On cancel we wait for the cleanup before telling the editor nothing was saved.
      const rollbacks = uploaded.map((item) => removeMediaObject(item.provider, item.kind, item.path).catch(() => {}));
      const wasCancelled = Boolean(err?.cancelled) || signal.aborted || err instanceof UploadCancelledError;
      if (wasCancelled) await Promise.allSettled(rollbacks);
      abortRef.current = null;
      setError(wasCancelled ? 'Upload cancelled. Nothing was saved.' : err?.message || 'Could not save the project. Please try again.');
      setProgress({ label: '', value: 0, detail: '', phase: '' });
      setSaving(false);
    }
  };

  /** Stop an in-flight compression or upload; handleSubmit rolls back anything already uploaded. */
  const handleCancelSave = () => {
    if (!saving) return;
    setProgress((current) => ({
      ...current,
      label: 'Cancelling',
      detail: 'Stopping and removing any partial upload…',
    }));
    abortRef.current?.abort();
  };

  const savingLabel = progress.label ? `${progress.label}… ${progress.value}%` : 'Saving…';
  const willCompressChosen = Boolean(videoFile && chosenNeedsCompression && chosenTargetBytes);
  const submitDisabled = Boolean(
    saving ||
      videoBusy ||
      compareBusy ||
      compressionBlocked ||
      planRejected ||
      (videoFile && !isOriginalTarget && !chosenTargetBytes && !autoUnavailable),
  );

  return (
    <div
      className="adm-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !isDirty) onClose();
      }}
    >
      <aside
        ref={drawerRef}
        className="adm-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adm-editor-title"
      >
        <header className="adm-drawer__head">
          <div>
            <p className="adm-eyebrow">
              <span>{isEdit ? 'Edit' : 'New'}</span> {isEdit ? 'Existing project' : 'Add to portfolio'}
            </p>
            <h2 id="adm-editor-title">{isEdit ? 'Edit project' : 'New project'}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="adm-icon-btn"
            onClick={requestClose}
            disabled={saving}
            aria-label="Close editor"
          >
            <X size={18} />
          </button>
        </header>

        <form className="adm-form" onSubmit={handleSubmit} noValidate>
          <div className="adm-form__body">
            {/* ---------------------------- video ---------------------------- */}
            <section className="adm-form__section" aria-labelledby="adm-sec-video">
              <h3 id="adm-sec-video" className="adm-form__legend">
                <Clapperboard size={14} /> Video
              </h3>

              <div
                className={`adm-drop ${dragOver ? 'is-over' : ''} ${videoPreview ? 'has-preview' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!saving) setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                {videoPreview || (isEdit && project.video_url) ? (
                  <video
                    key={videoPreview || project.video_url}
                    className={`adm-drop__preview adm-drop__preview--${orientation}`}
                    src={videoPreview || resolveMediaUrl(project.video_url)}
                    poster={thumbPreview || undefined}
                    controls
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  <div className="adm-drop__empty">
                    <span className="adm-drop__icon" aria-hidden="true">
                      <UploadCloud size={24} />
                    </span>
                    <strong>Drop a video here or choose a file</strong>
                    <span>
                      MP4 (H.264), WebM or MOV · up to {MAX_SOURCE_VIDEO_MB} MB source · clips larger than your
                      compression target are compressed automatically in the browser (H.264 + AAC) before upload to{' '}
                      {TIGRIS_MODE ? 'Tigris' : 'Supabase Storage'} · cover frame captured automatically
                    </span>
                  </div>
                )}

                <div className="adm-drop__bar">
                  <label className={`adm-btn adm-btn--ghost adm-btn--sm ${saving ? 'is-disabled' : ''}`}>
                    <input
                      id="project-video"
                      name="video"
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                      onChange={handleVideoInput}
                      disabled={saving}
                    />
                    <UploadCloud size={15} /> {videoFile || (isEdit && project.video_url) ? 'Replace video' : 'Choose video'}
                  </label>
                  {videoFile && (
                    <span className="adm-drop__file" title={videoFile.name}>
                      {videoFile.name} · {formatBytes(videoFile.size)}
                    </span>
                  )}
                  {isEdit && !videoFile && <span className="adm-drop__file">Current video is kept unless you replace it.</span>}
                  {videoBusy && (
                    <span className="adm-drop__busy">
                      <span className="adm-spinner" aria-hidden="true" /> Reading video…
                    </span>
                  )}
                </div>
              </div>
              {videoMeta && Number.isFinite(videoMeta.duration) && videoMeta.duration > 0 && (
                <p className="adm-hint">
                  Detected {formatDurationLabel(videoMeta.duration)} · {videoMeta.width}×{videoMeta.height} ·{' '}
                  {orientation === 'portrait' ? '9:16 portrait' : '16:9 landscape'}
                </p>
              )}
              {videoFile && TIGRIS_MODE && (
                <p className="adm-hint" data-testid="tigris-upload-note">
                  <Check size={13} aria-hidden="true" /> “{videoFile.name}” ({formatBytes(videoFile.size)}) — the copy
                  that matches your compression target below is uploaded to Tigris (split into parts automatically for
                  large files; if the connection drops, press Save again to resume from the last completed part).
                </p>
              )}
              {videoFile && (
                <div className="adm-compress" data-testid="compress-panel">
                  <div className="adm-compress__head">
                    <label className="adm-label" htmlFor="compress-target">
                      Compression target
                    </label>
                    <p className="adm-hint">
                      Pick the largest file you want to publish. <strong>Auto</strong> keeps the best quality that fits
                      your free storage (up to {formatBytes(MAX_COMPRESSION_TARGET_BYTES)}); smaller clips upload unchanged.
                    </p>
                  </div>

                  <div className="adm-compress__row">
                    <select
                      id="compress-target"
                      name="compress-target"
                      className="adm-input adm-select"
                      data-testid="compress-target"
                      value={compressTarget}
                      onChange={handleTargetChange}
                      disabled={saving || compareBusy}
                    >
                      <option value={AUTO_TARGET}>Auto — best quality within storage</option>
                      {COMPRESSION_TARGET_OPTIONS.map((target) => (
                        <option key={target.id} value={target.id}>
                          {target.label}
                        </option>
                      ))}
                      <option value={ORIGINAL_TARGET}>
                        Original quality — upload untouched (up to {MAX_VIDEO_MB} MB)
                      </option>
                    </select>
                    {contentBusy ? (
                      <span className="adm-drop__busy" data-testid="compress-analyzing">
                        <span className="adm-spinner" aria-hidden="true" /> Analysing motion &amp; detail…
                      </span>
                    ) : contentInfo ? (
                      <span className="adm-badge adm-badge--auto" data-testid="compress-profile">
                        <Sparkles size={11} aria-hidden="true" /> {CONTENT_TIER_LABELS[contentInfo.tier] || 'Balanced'}{' '}
                        content
                      </span>
                    ) : null}
                  </div>

                  {isOriginalTarget && (
                    <p className="adm-hint" data-testid="compress-original-note">
                      Original quality selected — “{videoFile.name}” ({formatBytes(videoFile.size)}) uploads exactly as
                      chosen (same resolution, bitrate and audio), up to the {MAX_VIDEO_MB} MB limit. Larger files
                      need a compression target above.
                    </p>
                  )}

                  {autoUnavailable && (
                    <p className="adm-alert adm-alert--error adm-compress__warn" role="alert" data-testid="compress-warning">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>
                        Not enough free storage for even the smallest compression target (
                        {formatBytes(SMALLEST_TARGET_BYTES)}). Delete a project or an unused file in the Storage panel,
                        then try again.
                      </span>
                    </p>
                  )}

                  {!autoUnavailable && videoMeta && chosenTargetBytes && compressionPlan && (
                    <div
                      className={`adm-plan ${planRejected ? 'is-rejected' : ''}`}
                      data-testid="compress-plan"
                      data-target-id={chosenTargetId || ''}
                      data-target-bytes={chosenTargetBytes}
                      data-will-compress={chosenNeedsCompression ? 'true' : 'false'}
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
                      {chosenNeedsCompression ? (
                        <>
                          <div className="adm-plan__main">
                            <strong>
                              {compressTarget === AUTO_TARGET
                                ? `Auto picked ${chosenTargetLabel}`
                                : `Target ${chosenTargetLabel}`}
                            </strong>
                            <span>
                              about {formatBytes(compressionPlan.estimatedBytes)} · {compressionPlan.width}×
                              {compressionPlan.height} · {compressionPlan.videoKbps} kbps video
                              {compressionPlan.hasAudio
                                ? ` + ${compressionPlan.audioKbps} kbps AAC audio`
                                : ' · no audio track'}{' '}
                              ·{' '}
                              <b className={`adm-plan__quality adm-plan__quality--${compressionPlan.quality}`}>
                                {QUALITY_LABELS[compressionPlan.quality] || compressionPlan.quality} quality
                              </b>
                            </span>
                          </div>
                          <p className="adm-hint">
                            {compressionPlan.tier} tier · {CONTENT_TIER_LABELS[compressionPlan.contentTier] || 'Balanced'}{' '}
                            motion/detail · {compressionPlan.width}×{compressionPlan.height} keeps the original aspect
                            ratio and orientation.
                            {compressionPlan.capped
                              ? ` Quality cap reached, so the output will be smaller than ${chosenTargetLabel} — short clips are not over-compressed.`
                              : ''}
                            {compressTarget === AUTO_TARGET
                              ? ` Auto picked ${chosenTargetLabel}: the largest preset that fits your free storage after this upload.`
                              : ''}
                          </p>
                        </>
                      ) : (
                        <div className="adm-plan__main">
                          <strong>No compression needed</strong>
                          <span>
                            Original {formatBytes(videoFile.size)} fits within {chosenTargetLabel} — it will be uploaded
                            as-is, with no re-encoding.
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {planRejected && compressionPlan && (
                    <div className="adm-alert adm-alert--warn adm-compress__warn" role="alert" data-testid="compress-warning">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <div className="adm-compress__warn-body">
                        <strong>
                          {chosenTargetLabel} is too small for this {formatDurationLabel(videoMeta?.duration || 0)}{' '}
                          clip — compression will not start.
                        </strong>{' '}
                        {compressionPlan.suggestedTargetId ? (
                          <>
                            Only about {Math.max(0, Math.round(compressionPlan.availableVideoKbps))} kbps would be left
                            for video at {compressionPlan.width}×{compressionPlan.height}, below the{' '}
                            {compressionPlan.minRequiredKbps} kbps minimum for acceptable quality. Use{' '}
                            {suggestedTarget?.label || formatBytes(compressionPlan.suggestedBytes || 0)} or larger to
                            keep it watchable.
                          </>
                        ) : (
                          <>
                            Even {formatBytes(MAX_COMPRESSION_TARGET_BYTES)} cannot keep this clip watchable (only about{' '}
                            {Math.max(0, Math.round(compressionPlan.availableVideoKbps))} kbps would be left for video).
                            Trim the clip or export a shorter version.
                          </>
                        )}
                        {compressionPlan.suggestedTargetId && (
                          <button
                            type="button"
                            className="adm-btn adm-btn--primary adm-btn--sm"
                            data-testid="use-suggested-target"
                            onClick={() => selectCompressTarget(compressionPlan.suggestedTargetId)}
                            disabled={saving || compareBusy}
                          >
                            <Check size={14} aria-hidden="true" /> Use suggested{' '}
                            {suggestedTarget?.label || formatBytes(compressionPlan.suggestedBytes || 0)}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {chosenNeedsCompression && compressionBlocked && (
                    <p className="adm-hint adm-hint--warn" data-testid="compress-unsupported">
                      <AlertTriangle size={13} aria-hidden="true" /> This browser cannot compress videos locally (
                      {compressSupport?.reason || 'WebCodecs is unavailable'}). Switch to Auto or a target at least as
                      large as the file, or open the dashboard in Chrome or Edge on a computer.
                    </p>
                  )}

                  {willCompressChosen && !planRejected && !compressionBlocked && (
                    <div className="adm-compress__actions">
                      {compareBusy ? (
                        <>
                          <button
                            type="button"
                            className="adm-btn adm-btn--ghost adm-btn--sm"
                            onClick={handleCancelCompare}
                            data-testid="cancel-compare"
                          >
                            <X size={14} aria-hidden="true" /> Cancel compression
                          </button>
                          <div
                            className="adm-compress__progress"
                            role="status"
                            aria-live="polite"
                            data-testid="compress-progress"
                            data-phase="compress"
                            data-value={compareProgress.value}
                          >
                            <div className="adm-progress__head">
                              <span>{compareProgress.label}</span>
                              {compareProgress.detail && (
                                <span className="adm-progress__detail">{compareProgress.detail}</span>
                              )}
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
                            onClick={handleCompare}
                            data-testid="compress-preview-btn"
                            disabled={saving || contentBusy || videoBusy || compareBusy}
                          >
                            <Clapperboard size={14} aria-hidden="true" />{' '}
                            {contentBusy ? 'Analysing clip…' : activeCompare ? 'Compress again & compare' : 'Compress & compare'}
                          </button>
                          <span className="adm-hint adm-compress__action-hint">
                            Preview the compressed copy next to the original before anything is uploaded. Nothing is
                            uploaded until you save.
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {activeCompare && !compareBusy && (
                    <div className="adm-compare" data-testid="compress-compare">
                      <div className="adm-compare__head">
                        <strong>Original vs compressed</strong>
                        <span className="adm-badge adm-badge--auto">
                          <Check size={11} aria-hidden="true" /> Ready to upload
                        </span>
                      </div>
                      <div className="adm-compare__grid">
                        <figure className="adm-compare__item">
                          <figcaption>
                            <span>Original</span>
                            <b>{formatBytes(activeCompare.result.originalSize)}</b>
                          </figcaption>
                          <video
                            data-testid="compare-original"
                            className={`adm-compare__video adm-compare__video--${orientation}`}
                            src={videoPreview}
                            poster={thumbPreview || undefined}
                            controls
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
                            data-testid="compare-compressed"
                            className={`adm-compare__video adm-compare__video--${orientation}`}
                            src={activeCompare.url}
                            poster={thumbPreview || undefined}
                            controls
                            playsInline
                            preload="metadata"
                          />
                          <span className="adm-compare__meta">
                            {activeCompare.result.width}×{activeCompare.result.height} ·{' '}
                            {formatDurationLabel(activeCompare.result.duration)} · {activeCompare.result.videoKbps} kbps
                            video + {activeCompare.result.audioKbps} kbps audio
                          </span>
                        </figure>
                      </div>
                      <p className="adm-hint">
                        {activeCompare.result.attempts > 1
                          ? `Needed ${activeCompare.result.attempts} passes to land under ${activeCompare.targetLabel}. `
                          : ''}
                        Quality: {QUALITY_LABELS[activeCompare.result.plan?.quality] || 'Good'} ·{' '}
                        {activeCompare.result.plan?.tier || ''} tier ·{' '}
                        {CONTENT_TIER_LABELS[activeCompare.result.plan?.contentTier] || 'Balanced'} content · Audio:{' '}
                        {activeCompare.result.plan?.hasAudio
                          ? compressSupport?.audio === false
                            ? 'original audio stream copied'
                            : `${activeCompare.result.audioKbps} kbps AAC stereo 48 kHz`
                          : 'no audio track'}
                        . Only the compressed MP4 (H.264 + AAC) is uploaded when you save — the original file is never
                        modified or deleted.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {willCompressChosen && !planRejected && !autoUnavailable && (
                <p className="adm-hint adm-hint--warn" data-testid="compress-hint">
                  <AlertTriangle size={13} aria-hidden="true" /> {formatBytes(videoFile.size)}{' '}
                  {videoFile.size > MAX_VIDEO_BYTES
                    ? `is over the ${MAX_VIDEO_MB} MB upload limit and`
                    : `is larger than the ${chosenTargetLabel} target and`}{' '}
                  will be compressed in your browser to an H.264/AAC MP4 (about{' '}
                  {formatBytes(compressionPlan?.estimatedBytes || chosenTargetBytes || 0)} at {chosenTargetLabel}) when
                  you save. Preview it first with Compress &amp; compare; keep this tab open, large clips can take a few
                  minutes.
                </p>
              )}
              <p
                className={`adm-hint adm-storage-hint ${storageInfo && storageInfo.remainingBytes <= 0 ? 'adm-hint--warn' : ''}`}
                data-testid="editor-storage-hint"
              >
                <HardDrive size={13} aria-hidden="true" />{' '}
                {storageInfo ? (
                  storageInfo.remainingBytes <= 0 ? (
                    <>
                      {TIGRIS_MODE ? 'Tigris storage' : 'Storage'} full: {formatBytes(storageInfo.usedBytes)} of{' '}
                      {formatBytes(storageInfo.limitBytes)} used. Delete a project or an unused file before uploading.
                    </>
                  ) : (
                    <>
                      {TIGRIS_MODE ? 'Tigris storage' : 'Storage'}: {formatBytes(storageInfo.usedBytes)} of{' '}
                      {formatBytes(storageInfo.limitBytes)} used · {formatBytes(storageInfo.remainingBytes)} free.
                    </>
                  )
                ) : (
                  <>
                    {TIGRIS_MODE ? 'Tigris storage' : 'Storage'} allowance: {formatBytes(STORAGE_LIMIT_BYTES)} · checking
                    current usage…
                  </>
                )}
              </p>
            </section>

            {/* -------------------------- thumbnail -------------------------- */}
            <section className="adm-form__section" aria-labelledby="adm-sec-thumb">
              <h3 id="adm-sec-thumb" className="adm-form__legend">
                <ImageIcon size={14} /> Thumbnail
              </h3>

              <div className={`adm-thumb ${orientation === 'landscape' ? 'adm-thumb--landscape' : ''}`}>
                <div className={`adm-thumb__frame adm-thumb__frame--${orientation}`}>
                  {thumbPreview ? (
                    <img src={thumbPreview} alt="Thumbnail preview" />
                  ) : (
                    <span className="adm-thumb__placeholder">
                      <ImageIcon size={22} />
                    </span>
                  )}
                </div>

                <div className="adm-thumb__side">
                  <div className="adm-thumb__actions">
                    <label className={`adm-btn adm-btn--ghost adm-btn--sm ${saving ? 'is-disabled' : ''}`}>
                      <input
                        id="project-thumbnail"
                        name="thumbnail"
                        type="file"
                        accept="image/webp,image/jpeg,image/png,image/avif,.webp,.jpg,.jpeg,.png,.avif"
                        onChange={handleThumbInput}
                        disabled={saving}
                      />
                      <ImageIcon size={15} /> {thumbPreview ? 'Replace thumbnail' : 'Upload thumbnail'}
                    </label>
                    {videoFile && (
                      <button
                        type="button"
                        className="adm-btn adm-btn--ghost adm-btn--sm"
                        onClick={recapturePoster}
                        disabled={saving || videoBusy}
                      >
                        <RefreshCw size={14} /> Use video frame
                      </button>
                    )}
                  </div>
                  <p className="adm-hint">
                    {thumbSource === 'auto'
                      ? 'Auto-captured a cover frame from your video. Upload an image to replace it.'
                      : thumbSource === 'manual'
                        ? 'Your image will be used as the card cover and poster.'
                        : thumbSource === 'existing'
                          ? 'Current cover is kept. Upload an image to replace it.'
                          : `No cover yet. Use ${orientation === 'portrait' ? 'a 9:16 (e.g. 720×1280)' : 'a 16:9 (e.g. 1280×720)'} WebP/JPG, up to ${MAX_IMAGE_MB} MB.`}
                  </p>
                  {thumbSource === 'auto' && (
                    <span className="adm-badge adm-badge--auto">
                      <Sparkles size={11} /> Auto poster
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* --------------------------- details --------------------------- */}
            <section className="adm-form__section" aria-labelledby="adm-sec-details">
              <h3 id="adm-sec-details" className="adm-form__legend">
                Details
              </h3>

              <div className="adm-form-row">
                <label className="adm-label" htmlFor="project-title">
                  Title <span aria-hidden="true">*</span>
                </label>
                <input
                  id="project-title"
                  name="title"
                  className="adm-input"
                  type="text"
                  maxLength={160}
                  placeholder="e.g. Rosy Gym — Commercial Edit"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  disabled={saving}
                  required
                />
              </div>

              <div className="adm-form-row">
                <label className="adm-label" htmlFor="project-description">
                  Description
                </label>
                <textarea
                  id="project-description"
                  name="description"
                  className="adm-input adm-textarea"
                  rows={3}
                  maxLength={600}
                  placeholder="What is this piece, and what makes it work?"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  disabled={saving}
                />
              </div>

              <div className="adm-form-grid">
                <div className="adm-form-row">
                  <label className="adm-label" htmlFor="project-category">
                    Category <span aria-hidden="true">*</span>
                  </label>
                  <select
                    id="project-category"
                    name="category"
                    className="adm-input adm-select"
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                    disabled={saving}
                  >
                    {CATEGORY_OPTIONS.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="adm-hint">
                    {category === 'motion'
                      ? 'Also appears in the Motion Graphics section.'
                      : 'Appears in Selected Work under this category.'}
                  </p>
                </div>

                <div className="adm-form-row">
                  <label className="adm-label" htmlFor="project-duration">
                    Duration
                  </label>
                  <input
                    id="project-duration"
                    name="duration"
                    className="adm-input"
                    type="text"
                    inputMode="numeric"
                    placeholder="00:30"
                    value={durationLabel}
                    onChange={(event) => setDurationLabel(event.target.value)}
                    disabled={saving}
                  />
                  <p className="adm-hint">Filled in automatically from the video.</p>
                </div>
              </div>

              <div className="adm-form-row">
                <label className="adm-label" htmlFor="project-tags">
                  Tags
                </label>
                <input
                  id="project-tags"
                  name="tags"
                  className="adm-input"
                  type="text"
                  placeholder="Commercial, Gym, Colour Grade"
                  value={tags}
                  onChange={(event) => setTags(event.target.value)}
                  disabled={saving}
                />
                <p className="adm-hint">Comma separated, up to 8 tags shown under the title.</p>
              </div>

              <div className="adm-form-row">
                <span className="adm-label" id="adm-orientation-label">
                  Orientation
                </span>
                <div className="adm-seg" role="group" aria-labelledby="adm-orientation-label">
                  <button
                    type="button"
                    className={`adm-seg__btn ${orientation === 'portrait' ? 'is-active' : ''}`}
                    onClick={() => setOrientation('portrait')}
                    aria-pressed={orientation === 'portrait'}
                    disabled={saving}
                  >
                    9:16 Portrait
                  </button>
                  <button
                    type="button"
                    className={`adm-seg__btn ${orientation === 'landscape' ? 'is-active' : ''}`}
                    onClick={() => setOrientation('landscape')}
                    aria-pressed={orientation === 'landscape'}
                    disabled={saving}
                  >
                    16:9 Landscape
                  </button>
                </div>
                <p className="adm-hint">
                  {orientationAuto ? 'Detected from the video — you can override it.' : 'Controls the card shape and player layout.'}
                </p>
              </div>

              <div className="adm-form-row">
                <label className="adm-switch">
                  <input
                    id="project-published"
                    name="published"
                    type="checkbox"
                    checked={published}
                    onChange={(event) => setPublished(event.target.checked)}
                    disabled={saving}
                  />
                  <span className="adm-switch__track" aria-hidden="true">
                    <span className="adm-switch__thumb" />
                  </span>
                  <span className="adm-switch__text">
                    <strong>Published</strong>
                    <small>
                      {published
                        ? 'Visible on the public portfolio as soon as you save.'
                        : 'Saved as a draft — hidden from the public portfolio.'}
                    </small>
                  </span>
                </label>
              </div>

              <div className="adm-form-row">
                <label className="adm-switch">
                  <input
                    id="project-featured"
                    name="featured"
                    type="checkbox"
                    checked={featured}
                    onChange={(event) => setFeatured(event.target.checked)}
                    disabled={saving}
                  />
                  <span className="adm-switch__track" aria-hidden="true">
                    <span className="adm-switch__thumb" />
                  </span>
                  <span className="adm-switch__text">
                    <strong>
                      Featured <Star size={13} aria-hidden="true" />
                    </strong>
                    <small>Adds a “Featured” star badge to this project’s card.</small>
                  </span>
                </label>
              </div>

              <div className="adm-form-row">
                <label className="adm-switch">
                  <input
                    id="project-reels"
                    name="reels"
                    type="checkbox"
                    checked={inReels}
                    onChange={(event) => setInReels(event.target.checked)}
                    disabled={saving}
                  />
                  <span className="adm-switch__track" aria-hidden="true">
                    <span className="adm-switch__thumb" />
                  </span>
                  <span className="adm-switch__text">
                    <strong>Show in Selected Reels carousel</strong>
                    <small>Places it in the vertical 9:16 carousel. The carousel order can be changed from the dashboard.</small>
                  </span>
                </label>
                {inReels && orientation === 'landscape' && (
                  <p className="adm-hint adm-hint--warn">
                    <AlertTriangle size={13} aria-hidden="true" /> The reels carousel is designed for 9:16 portrait videos — a
                    landscape clip will be cropped.
                  </p>
                )}
              </div>
            </section>

            {error && (
              <p className="adm-alert adm-alert--error" role="alert">
                <AlertTriangle size={15} aria-hidden="true" /> {error}
              </p>
            )}
          </div>

          <footer className="adm-drawer__foot">
            {saving && (
              <div className="adm-progress" role="status" aria-live="polite" data-testid="save-progress" data-phase={progress.phase || ''}>
                <div className="adm-progress__head">
                  <span>{savingLabel}</span>
                  {progress.detail && <span className="adm-progress__detail">{progress.detail}</span>}
                </div>
                <div className="adm-progress__track">
                  <span style={{ width: `${Math.max(4, progress.value)}%` }} />
                </div>
              </div>
            )}
            <div className="adm-drawer__buttons">
              {saving ? (
                <button
                  type="button"
                  className="adm-btn adm-btn--ghost"
                  onClick={handleCancelSave}
                  data-testid="cancel-upload"
                >
                  <X size={15} /> Cancel upload
                </button>
              ) : (
                <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose}>
                  Cancel
                </button>
              )}
              <button type="submit" className="adm-btn adm-btn--primary" disabled={submitDisabled}>
                {saving ? (
                  <>
                    <span className="adm-spinner" aria-hidden="true" />{' '}
                    {progress.phase === 'compress' || progress.phase === 'cancel'
                      ? 'Compressing…'
                      : isEdit
                        ? 'Saving…'
                        : 'Publishing…'}
                  </>
                ) : (
                  <>
                    <Check size={16} /> {isEdit ? 'Save changes' : published ? 'Add & publish' : 'Save draft'}
                  </>
                )}
              </button>
            </div>
          </footer>
        </form>
      </aside>
    </div>
  );
}
