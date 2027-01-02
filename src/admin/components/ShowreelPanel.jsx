import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Film,
  ImagePlus,
  Loader2,
  RefreshCw,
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
  UploadCancelledError,
  compressVideoToLimit,
  getHeroCompressionTarget,
  heroTargetsWithin,
  needsCompressionForTarget,
  pickCompressionSettings,
} from '../lib/compress';
import { clearShowreelSetting, getShowreelSetting, saveShowreelSetting } from '../lib/siteContentAdmin';
import { removeContentObject, uploadContentImage, uploadContentVideo } from '../lib/contentUpload';
import ConfirmDialog from './ConfirmDialog';

const SHOWREEL_PROJECT_ID = 'showreel';

/** Highest showreel target this build can guarantee as an upload (60 MB preset, capped by the
 * configured upload ceiling — Tigris production: 500 MB → 60 MB available). */
const SHOWREEL_MAX_TARGET_BYTES = Math.min(HERO_LARGEST_TARGET_BYTES, COMPRESS_TARGET_BYTES, MAX_VIDEO_BYTES);
const SHOWREEL_TARGET_PRESETS = heroTargetsWithin(SHOWREEL_MAX_TARGET_BYTES);

/**
 * Showreel Manager.
 *
 * Lets the owner upload / replace / remove the big "Showreel" video on the homepage from
 * the dashboard — portrait (9:16) or landscape (16:9), detected automatically from the file.
 * The clip can be compressed in the browser first (500 KB … 60 MB targets, audio kept as
 * AAC) or uploaded at original quality untouched. The previous showreel stays live until
 * the new upload + database update have both succeeded; failed/cancelled publishes never
 * disturb it. Removing the showreel falls back to the bundled static showreel file.
 */
export default function ShowreelPanel({ pushToast }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [setting, setSetting] = useState(null); // published showreel_video record
  const [staged, setStaged] = useState(null); // { key, file, previewUrl, posterFile, posterPreviewUrl }
  const [videoMeta, setVideoMeta] = useState(null); // { duration, width, height }
  const [progress, setProgress] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [compressTarget, setCompressTarget] = useState(HERO_DEFAULT_TARGET);

  const videoInputRef = useRef(null);
  const posterInputRef = useRef(null);
  const abortRef = useRef(null);
  const stagedRef = useRef(null);
  stagedRef.current = staged;

  const revokeStaged = useCallback((value) => {
    if (!value) return;
    try {
      if (value.previewUrl) URL.revokeObjectURL(value.previewUrl);
      if (value.posterPreviewUrl) URL.revokeObjectURL(value.posterPreviewUrl);
    } catch {
      /* noop */
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const value = await getShowreelSetting();
      setSetting(value?.video_url ? value : null);
    } catch (err) {
      setLoadError(err?.message || 'Could not load the showreel setting.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      abortRef.current?.abort?.();
      revokeStaged(stagedRef.current);
    };
  }, [load, revokeStaged]);

  const isOriginalTarget = compressTarget === ORIGINAL_TARGET;
  const chosenTarget = isOriginalTarget ? null : getHeroCompressionTarget(compressTarget);
  const chosenTargetBytes = chosenTarget?.bytes || null;
  const needsCompression = Boolean(
    !isOriginalTarget && staged && chosenTargetBytes && needsCompressionForTarget(staged.file, chosenTargetBytes),
  );
  const originalTooBig = Boolean(isOriginalTarget && staged && staged.file.size > MAX_VIDEO_BYTES);
  const stagedOrientation = videoMeta && videoMeta.height > videoMeta.width ? 'portrait' : 'landscape';

  const pickVideo = (file) => {
    if (!file || publishing) return;
    const problem = validateVideoFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setProgress(null);
    revokeStaged(stagedRef.current);
    const key = `sr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setVideoMeta(null);
    setStaged({ key, file, previewUrl: URL.createObjectURL(file), posterFile: null, posterPreviewUrl: '' });
    readVideoMetadata(file)
      .then((meta) => {
        if (stagedRef.current?.key !== key) return;
        setVideoMeta({ duration: meta.duration, width: meta.width, height: meta.height });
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
    revokeStaged(stagedRef.current);
    setStaged(null);
    setVideoMeta(null);
    setProgress(null);
    setError('');
  };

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
          `This original file is ${formatBytes(sourceFile.size)}, over the ${MAX_VIDEO_MB} MB upload limit. Choose a compression target (up to ${formatBytes(SHOWREEL_MAX_TARGET_BYTES)}) or export a smaller clip.`,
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
        hasAudio: true,
        targetBytes,
        targets: SHOWREEL_TARGET_PRESETS,
      });
      if (!plan.acceptable) {
        setError(new CompressionQualityError(plan).message);
        return;
      }
    }

    const problem = validateVideoFile(sourceFile);
    if (problem) {
      setError(problem);
      return;
    }

    const willRunCompress = willCompress;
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
      let videoToUpload = sourceFile;
      let compression = null;
      let outWidth = videoMeta?.width || 0;
      let outHeight = videoMeta?.height || 0;

      // 0) In-browser compression (H.264 + AAC, audio kept — the showreel plays with sound).
      if (willRunCompress) {
        setProgress({
          label: 'Compressing showreel in your browser',
          value: 0,
          detail: `${formatBytes(sourceFile.size)} → under ${target.label} · H.264 + AAC`,
        });
        const result = await compressVideoToLimit(sourceFile, {
          targetBytes,
          maxBytes: Math.min(targetBytes, MAX_VIDEO_BYTES),
          dropAudio: false,
          targets: SHOWREEL_TARGET_PRESETS,
          signal: controller.signal,
          onProgress: ({ progress: ratio, attempt }) => {
            if (controller.signal.aborted) return;
            const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
            setProgress({
              label: attempt > 1 ? `Compressing showreel (pass ${attempt})` : 'Compressing showreel in your browser',
              value: Math.round(Math.min(1, Math.max(0, ratio)) * compressWeight),
              detail:
                attempt > 1
                  ? `${percent}% · pass ${attempt} · first pass was over ${target.label}, tightening the bitrate`
                  : `${percent}% · ${formatBytes(sourceFile.size)} → under ${target.label}`,
            });
          },
        });
        if (controller.signal.aborted) throw new UploadCancelledError();
        compression = result;
        videoToUpload = result.file;
        outWidth = result.width;
        outHeight = result.height;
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
        usage = null;
      }
      if (controller.signal.aborted) throw new UploadCancelledError();
      const incoming = videoToUpload.size + (current.posterFile?.size || 0);
      const headroom = evaluateStorageHeadroom(usage, incoming);
      if (usage && !headroom.ok) throw new Error(headroom.message);

      // 2) Upload the video (compressed copy when produced, otherwise the original).
      const videoLabel = compression ? 'Uploading compressed showreel' : 'Uploading showreel video';
      const compressedNote = compression ? ` · compressed from ${formatBytes(compression.originalSize)}` : '';
      setProgress({
        label: videoLabel,
        value: compressWeight + 2,
        detail: `${formatBytes(videoToUpload.size)}${compressedNote}`,
      });
      uploadedVideo = await uploadContentVideo({
        projectId: SHOWREEL_PROJECT_ID,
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

      // 3) Poster: chosen image or an automatic frame (orientation-aware, never stretched).
      setProgress({ label: 'Preparing poster image', value: 90, detail: '' });
      let posterFile = current.posterFile;
      if (!posterFile && !controller.signal.aborted) {
        try {
          posterFile = await capturePosterFrame(videoToUpload, outHeight > outWidth ? 'portrait' : 'landscape');
        } catch {
          posterFile = null;
        }
      }
      if (posterFile) {
        setProgress({ label: 'Uploading poster image', value: 92, detail: posterFile.name || 'poster' });
        try {
          uploadedPoster = await uploadContentImage({
            projectId: SHOWREEL_PROJECT_ID,
            file: posterFile,
            signal: controller.signal,
            onProgress: ({ ratio }) =>
              setProgress({ label: 'Uploading poster image', value: 92 + Math.round(ratio * 4), detail: `${Math.round(ratio * 100)}%` }),
          });
        } catch (posterError) {
          if (controller.signal.aborted) throw posterError;
          uploadedPoster = null;
        }
      }

      if (controller.signal.aborted) throw new Error('Upload cancelled. The published showreel was not changed.');

      // 4) Publish atomically in app_settings (showreel_video).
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
        width: outWidth,
        height: outHeight,
        orientation: outHeight > outWidth ? 'portrait' : 'landscape',
        poster_url: uploadedPoster?.url || '',
        poster_path: uploadedPoster?.path || '',
        poster_storage: uploadedPoster?.storage || '',
        updated_at: new Date().toISOString(),
      };
      const saved = await saveShowreelSetting(nextValue);
      const previous = setting;
      setSetting({ ...nextValue, updated_at: saved?.updated_at || nextValue.updated_at });

      // 5) Only now remove the files that were replaced.
      if (previous?.video_path && previous.video_path !== nextValue.video_path) {
        await removeContentObject({ provider: previous.video_storage, kind: 'video', path: previous.video_path });
      }
      if (previous?.poster_path && previous.poster_path !== nextValue.poster_path) {
        await removeContentObject({ provider: previous.poster_storage, kind: 'thumbnail', path: previous.poster_path });
      }

      revokeStaged(current);
      setStaged(null);
      setVideoMeta(null);
      setProgress(null);
      pushToast?.(
        'success',
        willCompress ? 'Showreel compressed & published' : 'Showreel published',
        willCompress
          ? `The Showreel section now plays the compressed clip (${formatBytes(videoToUpload.size)} instead of ${formatBytes(sourceFile.size)}).`
          : 'The Showreel section now plays your new clip.',
      );
    } catch (err) {
      if (uploadedVideo?.path) await removeContentObject({ provider: uploadedVideo.provider, kind: 'video', path: uploadedVideo.path });
      if (uploadedPoster?.path) await removeContentObject({ provider: uploadedPoster.provider, kind: 'thumbnail', path: uploadedPoster.path });
      const message = controller.signal.aborted
        ? 'Upload cancelled. The last published showreel is still live.'
        : err?.message || 'The showreel could not be published.';
      setError(message);
      setProgress(null);
      pushToast?.('error', 'Showreel not published', message);
    } finally {
      abortRef.current = null;
      setPublishing(false);
    }
  };

  const resetToFallback = async () => {
    setResetting(true);
    try {
      const previous = setting;
      await clearShowreelSetting();
      setSetting(null);
      setResetOpen(false);
      if (previous?.video_path) await removeContentObject({ provider: previous.video_storage, kind: 'video', path: previous.video_path });
      if (previous?.poster_path) await removeContentObject({ provider: previous.poster_storage, kind: 'thumbnail', path: previous.poster_path });
      pushToast?.('success', 'Showreel reset', 'The Showreel section is back to its bundled video.');
    } catch (err) {
      pushToast?.('error', 'Reset failed', err?.message || 'Could not reset the showreel video.');
    } finally {
      setResetting(false);
    }
  };

  const liveTargetLabel =
    setting?.compression_target && setting.compression_target !== ORIGINAL_TARGET
      ? getHeroCompressionTarget(setting.compression_target)?.label || setting.compression_target
      : '';

  return (
    <section className="adm-panel adm-hv" id="adm-showreel" aria-labelledby="adm-sr-title" data-testid="showreel-panel">
      <div className="adm-msgs__head">
        <div className="adm-msgs__heading">
          <span className="adm-msgs__icon" aria-hidden="true">
            <Clapperboard size={18} />
          </span>
          <div>
            <h2 id="adm-sr-title">Showreel Manager</h2>
            <p>
              Upload, replace or remove the video behind the big Play button in the Showreel section. Portrait (9:16)
              and landscape (16:9) clips are both supported — the orientation is detected automatically and the section
              adapts without stretching. Compress in the browser before upload or keep the original quality; publishing
              updates the live site immediately, and a failed upload keeps the current showreel playing.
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
          <Loader2 size={15} className="adm-spin" aria-hidden="true" /> Loading the current showreel…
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
                <CheckCircle2 size={12} aria-hidden="true" /> {setting ? 'Live in the Showreel section' : 'Bundled showreel on the site'}
              </span>
              {setting?.updated_at && (
                <time className="adm-hv__time" dateTime={setting.updated_at}>
                  Updated {new Date(setting.updated_at).toLocaleString()}
                </time>
              )}
            </header>

            {setting ? (
              <>
                <div className={`adm-hv__stage ${setting.orientation === 'portrait' ? 'adm-hv__stage--portrait' : ''}`}>
                  <video
                    className="adm-hv__video"
                    src={resolveMediaUrl(setting.video_url)}
                    poster={setting.poster_url ? resolveMediaUrl(setting.poster_url) : undefined}
                    controls
                    playsInline
                    preload="metadata"
                    data-testid="showreel-live-video"
                  />
                </div>
                <dl className="adm-hv__meta">
                  <div>
                    <dt>File name</dt>
                    <dd title={setting.video_name || ''}>{setting.video_name || 'Showreel clip'}</dd>
                  </div>
                  <div>
                    <dt>Size</dt>
                    <dd>{Number(setting.video_size) > 0 ? formatBytes(Number(setting.video_size)) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Dimensions</dt>
                    <dd>
                      {Number(setting.width) > 0 && Number(setting.height) > 0
                        ? `${setting.width}×${setting.height} · ${setting.orientation === 'portrait' ? '9:16 portrait' : '16:9 landscape'}`
                        : '—'}
                    </dd>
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
                    data-testid="showreel-replace-btn"
                  >
                    <UploadCloud size={14} /> Replace showreel
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm adm-btn--danger"
                    onClick={() => setResetOpen(true)}
                    disabled={publishing || resetting}
                    data-testid="showreel-reset-btn"
                  >
                    <Trash2 size={14} /> Remove / use bundled
                  </button>
                </div>
              </>
            ) : (
              <div className="adm-empty adm-hv__empty" data-testid="showreel-empty-state">
                <span className="adm-empty__icon" aria-hidden="true">
                  <Film size={22} />
                </span>
                <h3>Using the bundled showreel</h3>
                <p>
                  The Showreel section currently plays the bundled clip shipped with the site. Upload your own showreel
                  below and it will replace it everywhere — no code change, no rebuild.
                </p>
                <button
                  type="button"
                  className="adm-btn adm-btn--primary"
                  onClick={() => videoInputRef.current?.click()}
                  disabled={publishing}
                  data-testid="showreel-upload-btn"
                >
                  <UploadCloud size={15} /> Choose showreel video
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
                  aria-label="Discard staged showreel"
                  data-testid="showreel-discard-btn"
                >
                  <X size={15} />
                </button>
              )}
            </header>

            {staged ? (
              <>
                <div className={`adm-hv__stage ${stagedOrientation === 'portrait' ? 'adm-hv__stage--portrait' : ''}`}>
                  <video
                    className="adm-hv__video"
                    src={staged.previewUrl}
                    poster={staged.posterPreviewUrl || undefined}
                    controls
                    playsInline
                    preload="metadata"
                    data-testid="showreel-staged-preview"
                  />
                  <span className="adm-hv__staged-tag">Not published yet</span>
                </div>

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
                    <dt>Detected</dt>
                    <dd>
                      {videoMeta
                        ? `${videoMeta.width}×${videoMeta.height} · ${formatDurationLabel(videoMeta.duration)} · ${stagedOrientation === 'portrait' ? '9:16 portrait' : '16:9 landscape'}`
                        : 'Reading video…'}
                    </dd>
                  </div>
                  <div>
                    <dt>Compression target</dt>
                    <dd data-testid="showreel-staged-target">
                      {isOriginalTarget
                        ? 'Original quality — untouched'
                        : `${chosenTarget?.label || ''}${needsCompression ? ' — compressed' : ' — not needed'}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Poster</dt>
                    <dd>{staged.posterFile ? staged.posterFile.name : 'Auto frame from the clip'}</dd>
                  </div>
                </dl>

                <div className="adm-compress" data-testid="showreel-compress-panel">
                  <div className="adm-compress__head">
                    <label className="adm-label" htmlFor="showreel-compress-target">
                      Compression strength
                    </label>
                    <p className="adm-hint">
                      Pick how small the showreel should become: <strong>500 KB</strong> is the strongest compression,{' '}
                      <strong>{formatBytes(SHOWREEL_MAX_TARGET_BYTES)}</strong> is the lightest available, or choose{' '}
                      <strong>Original quality</strong> to upload your file untouched. Compression keeps the audio
                      (AAC) — the showreel plays with sound when a visitor presses Play. Smaller files that already
                      fit the target upload as-is.
                    </p>
                  </div>
                  <div className="adm-compress__row">
                    <select
                      id="showreel-compress-target"
                      name="showreel-compress-target"
                      className="adm-input adm-select"
                      data-testid="showreel-compress-target"
                      value={compressTarget}
                      onChange={(event) => {
                        setError('');
                        setCompressTarget(event.target.value);
                      }}
                      disabled={publishing}
                    >
                      {HERO_COMPRESSION_TARGETS.map((target) => {
                        const unavailable = target.bytes > SHOWREEL_MAX_TARGET_BYTES + 1;
                        const note = target.note ? ` — ${target.note}` : '';
                        const suffix = unavailable
                          ? ` (needs a ${Math.round(target.bytes / (1024 * 1024))} MB upload limit — max here is ${formatBytes(SHOWREEL_MAX_TARGET_BYTES)})`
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
                  </div>
                  {originalTooBig && (
                    <p className="adm-alert adm-alert--error" role="alert" data-testid="showreel-original-warning">
                      <AlertTriangle size={14} aria-hidden="true" /> {formatBytes(staged.file.size)} is over the{' '}
                      {MAX_VIDEO_MB} MB upload limit, so the original cannot be uploaded untouched here. Choose a
                      compression target (up to {formatBytes(SHOWREEL_MAX_TARGET_BYTES)}) above.
                    </p>
                  )}
                </div>

                <div className="adm-hv__actions">
                  <button
                    type="button"
                    className="adm-btn adm-btn--primary"
                    onClick={publish}
                    disabled={publishing || originalTooBig}
                    data-testid="showreel-publish-btn"
                  >
                    {publishing ? <Loader2 size={15} className="adm-spin" /> : <UploadCloud size={15} />}
                    {publishing ? 'Publishing…' : setting ? 'Publish to homepage' : 'Publish showreel'}
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => posterInputRef.current?.click()}
                    disabled={publishing}
                    data-testid="showreel-poster-btn"
                  >
                    <ImagePlus size={14} /> {staged.posterFile ? 'Change poster' : 'Custom poster (optional)'}
                  </button>
                  {publishing && (
                    <button
                      type="button"
                      className="adm-btn adm-btn--ghost adm-btn--sm"
                      onClick={() => abortRef.current?.abort()}
                      data-testid="showreel-cancel-btn"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                {!publishing && !originalTooBig && (
                  <p className="adm-hint" data-testid="showreel-publish-hint">
                    Publishing will upload{' '}
                    <strong>
                      {isOriginalTarget || !needsCompression
                        ? `the original file (${formatBytes(staged.file.size)})${isOriginalTarget ? ' untouched' : ''}`
                        : `the compressed copy (under ${chosenTarget?.label || ''})`}
                    </strong>
                    . The current showreel stays live until the upload succeeds.
                  </p>
                )}

                {progress && (
                  <div className="adm-hv__progress" role="status" aria-live="polite" data-testid="showreel-progress">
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
                  <p className="adm-alert adm-alert--error" role="alert" data-testid="showreel-error">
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
                data-testid="showreel-dropzone"
              >
                <span className="adm-drop__icon" aria-hidden="true">
                  <UploadCloud size={22} />
                </span>
                <strong>{setting ? 'Stage a replacement showreel' : 'Upload your showreel'}</strong>
                <span className="adm-drop__file">
                  MP4, WebM or MOV — portrait (9:16) or landscape (16:9), detected automatically. After choosing, pick
                  a compression strength from 500 KB to {formatBytes(SHOWREEL_MAX_TARGET_BYTES)} (or original quality)
                  and publish.
                </span>
              </button>
            )}

            {!staged && error && (
              <p className="adm-alert adm-alert--error" role="alert" data-testid="showreel-error">
                <AlertTriangle size={14} aria-hidden="true" /> {error}
              </p>
            )}

            <p className="adm-footnote">
              Uploads go to {TIGRIS_MODE ? 'Tigris (private bucket, served through the secure media proxy)' : 'Supabase Storage'} under{' '}
              <code>showreel/</code>. Compression happens in your browser before anything is uploaded (H.264 + AAC,
              audio kept). The public section never autoplays with sound — the video starts only when a visitor presses
              Play. If an upload fails or is cancelled, the current showreel stays live.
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
        data-testid="showreel-video-input"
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
        data-testid="showreel-poster-input"
      />

      {resetOpen && (
        <ConfirmDialog
          title="Remove the showreel video?"
          body="The Showreel section will immediately return to the bundled showreel file shipped with the site. Your uploaded clip and poster are deleted from storage."
          confirmLabel="Remove showreel video"
          busy={resetting}
          onConfirm={resetToFallback}
          onCancel={() => !resetting && setResetOpen(false)}
        />
      )}
    </section>
  );
}
