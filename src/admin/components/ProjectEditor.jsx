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
import { insertProject, updateProjectRow, removeStorageObjects } from '../lib/adminApi';
import { UploadCancelledError, compressVideoToLimit, compressionSupport } from '../lib/compress';
import { STORAGE_LIMIT_BYTES, evaluateStorageHeadroom, getStorageUsage } from '../lib/storage';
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
  needsCompression,
  publicStorageUrl,
  readVideoMetadata,
  safeFileName,
  uploadToStorageWithRetry,
  validateImageFile,
  validateVideoFile,
} from '../lib/upload';

const CATEGORY_OPTIONS = CATEGORIES.filter((category) => category.id !== 'all');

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
  // Result of the last in-browser compression, keyed by the source File. Lets a retry after a
  // failed thumbnail upload / database write skip compressing the same clip again.
  const compressedRef = useRef(null);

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

  /* ----------------------------- video ----------------------------- */
  const handleVideoChosen = async (file) => {
    if (!file || saving) return;
    setError('');
    const invalid = validateVideoFile(file);
    if (invalid) {
      setError(invalid);
      return;
    }

    // Clips over the Supabase upload limit are compressed locally before upload. Check now —
    // while the editor is still on screen — instead of failing after the form is submitted.
    if (needsCompression(file)) {
      const support = await compressionSupport();
      if (saving) return;
      if (!support?.supported) {
        setError(
          `This video is ${formatBytes(file.size)}, over the ${MAX_VIDEO_MB} MB upload limit, and this browser cannot compress it locally (${support?.reason || 'WebCodecs is unavailable'}). Open the dashboard in Chrome or Edge on a computer, or export the clip below ${MAX_VIDEO_MB} MB and try again.`,
        );
        return;
      }
    }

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

    const id = project?.id || makeId();
    const uploaded = [];
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    let videoUrl = project?.video_url || '';
    let videoPath = project?.video_path || null;
    let thumbUrl = project?.thumbnail_url || '';
    let posterUrl = project?.poster_url || '';
    let thumbPath = project?.thumbnail_path || null;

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
      const cached = hasVideo && compressedRef.current?.source === videoFile ? compressedRef.current.result : null;
      const willCompress = hasVideo && needsCompression(videoFile) && !cached;
      const stamp = Date.now();

      // Progress budget (0–100): compression → video upload → thumbnail upload. A tiny sliver
      // stays for the database write so the bar never sits at 100% while the row is saving.
      const compressWeight = willCompress ? (hasThumb ? 45 : 50) : 0;
      const videoWeight = hasVideo ? 100 - compressWeight - (hasThumb ? 10 : 0) : 0;
      const thumbWeight = hasThumb ? 100 - compressWeight - videoWeight : 0;

      /* -------- 1. Storage allowance check (before any heavy work) -------- */
      const estimatedIncoming =
        (hasVideo ? Math.min(videoFile.size, needsCompression(videoFile) ? COMPRESS_TARGET_BYTES : videoFile.size) : 0) +
        (hasThumb ? thumbToUpload.size : 0);
      setProgress({ label: 'Checking storage space', value: 0, detail: '', phase: 'prepare' });
      const preCheck = await readHeadroom(estimatedIncoming);
      if (preCheck && !preCheck.ok) throw new Error(preCheck.message);

      /* -------- 2. Optional in-browser compression -------- */
      let videoToUpload = videoFile;
      let compression = cached;
      if (hasVideo && willCompress) {
        setProgress({
          label: 'Compressing video in your browser',
          value: 0,
          detail: `${formatBytes(videoFile.size)} → under ${formatBytes(MAX_VIDEO_BYTES)}`,
          phase: 'compress',
        });
        const result = await compressVideoToLimit(videoFile, {
          targetBytes: COMPRESS_TARGET_BYTES,
          maxBytes: MAX_VIDEO_BYTES,
          signal,
          onProgress: ({ progress: ratio, attempt }) => {
            if (onCancel()) return;
            const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
            setProgress({
              label: attempt > 1 ? `Compressing video (pass ${attempt})` : 'Compressing video in your browser',
              value: Math.round(Math.min(1, Math.max(0, ratio)) * compressWeight),
              detail:
                attempt > 1
                  ? `${percent}% · pass ${attempt} · first pass was over the limit, tightening the bitrate`
                  : `${percent}% · ${formatBytes(videoFile.size)} → under ${formatBytes(MAX_VIDEO_BYTES)}`,
              phase: 'compress',
            });
          },
        });
        if (onCancel()) throw new UploadCancelledError();
        compressedRef.current = { source: videoFile, result };
        compression = result;
        videoToUpload = result.file;
        setProgress({
          label: 'Compression finished',
          value: compressWeight,
          detail: `${formatBytes(result.originalSize)} → ${formatBytes(result.file.size)} · ${result.width}×${result.height}`,
          phase: 'compress',
        });
      }

      /* -------- 3. Final allowance check with the real upload size -------- */
      const actualIncoming = (hasVideo ? videoToUpload.size : 0) + (hasThumb ? thumbToUpload.size : 0);
      setProgress({
        label: 'Checking storage space',
        value: compressWeight,
        detail: compression ? `Compressed to ${formatBytes(compression.file.size)}` : '',
        phase: 'prepare',
      });
      const finalCheck = await readHeadroom(actualIncoming);
      if (finalCheck && !finalCheck.ok) throw new Error(finalCheck.message);

      /* -------- 4. Upload the video (retries transient network errors) -------- */
      if (hasVideo) {
        const path = `${id}/${stamp}-${safeFileName(videoToUpload.name)}`;
        const videoLabel = compression ? 'Uploading compressed video' : 'Uploading video';
        const compressedNote = compression ? ` · compressed from ${formatBytes(compression.originalSize)}` : '';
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
        uploaded.push({ bucket: BUCKET_VIDEOS, path });
        videoUrl = publicStorageUrl(BUCKET_VIDEOS, path);
        videoPath = path;
      }

      /* -------- 5. Upload the thumbnail -------- */
      if (hasThumb) {
        const path = `${id}/${stamp}-${safeFileName(thumbToUpload.name || 'thumbnail.webp')}`;
        const thumbBase = compressWeight + videoWeight;
        setProgress({ label: 'Uploading thumbnail', value: thumbBase, detail: '', phase: 'upload' });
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
        uploaded.push({ bucket: BUCKET_THUMBNAILS, path });
        thumbUrl = publicStorageUrl(BUCKET_THUMBNAILS, path);
        posterUrl = thumbUrl;
        thumbPath = path;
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
        // Keep the storage object paths in sync with the URLs so replaced files can be cleaned up
        // now and the current files are removed when the project is deleted later.
        saved = await updateProjectRow(id, {
          ...fields,
          video_path: videoPath,
          thumbnail_path: thumbPath,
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
        });
      }

      // The row now points at the new files: remove the replaced ones (best effort).
      if (isEdit) {
        if (videoPath && project.video_path && project.video_path !== videoPath) {
          removeStorageObjects(BUCKET_VIDEOS, [project.video_path]).catch(() => {});
        }
        if (thumbPath && project.thumbnail_path && project.thumbnail_path !== thumbPath) {
          removeStorageObjects(BUCKET_THUMBNAILS, [project.thumbnail_path]).catch(() => {});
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
            }
          : null,
      });
    } catch (err) {
      // Roll back files uploaded during this attempt so Storage does not collect orphans.
      // On cancel we wait for the cleanup before telling the editor nothing was saved.
      const rollbacks = uploaded.map((item) => removeStorageObjects(item.bucket, [item.path]).catch(() => {}));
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
  const willCompressChosen = Boolean(videoFile) && needsCompression(videoFile);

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
                      MP4 (H.264) recommended · up to {MAX_SOURCE_VIDEO_MB} MB source · clips over {MAX_VIDEO_MB} MB
                      are compressed automatically before upload · cover frame captured automatically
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
              {willCompressChosen && (
                <p className="adm-hint adm-hint--warn" data-testid="compress-hint">
                  <AlertTriangle size={13} aria-hidden="true" /> {formatBytes(videoFile.size)} is over the {MAX_VIDEO_MB} MB
                  upload limit — it will be compressed in your browser to an H.264 MP4 (about{' '}
                  {formatBytes(COMPRESS_TARGET_BYTES)} or less) when you save. Keep this tab open; large clips can take a
                  few minutes.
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
                      Storage full: {formatBytes(storageInfo.usedBytes)} of {formatBytes(storageInfo.limitBytes)} used.
                      Delete a project or an unused file before uploading.
                    </>
                  ) : (
                    <>
                      Storage: {formatBytes(storageInfo.usedBytes)} of {formatBytes(storageInfo.limitBytes)} used ·{' '}
                      {formatBytes(storageInfo.remainingBytes)} free.
                    </>
                  )
                ) : (
                  <>
                    Storage allowance: {formatBytes(STORAGE_LIMIT_BYTES)} · checking current usage…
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
              <button type="submit" className="adm-btn adm-btn--primary" disabled={saving || videoBusy}>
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
