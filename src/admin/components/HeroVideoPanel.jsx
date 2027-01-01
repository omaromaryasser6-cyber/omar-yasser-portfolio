import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Film,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../lib/media';
import { TIGRIS_MODE } from '../lib/provider';
import { getStorageUsage, evaluateStorageHeadroom } from '../lib/storage';
import { formatBytes, validateImageFile, validateVideoFile, capturePosterFrame } from '../lib/upload';
import { clearHeroVideoSetting, getHeroVideoSetting, saveHeroVideoSetting } from '../lib/siteContentAdmin';
import { removeContentObject, uploadContentImage, uploadContentVideo } from '../lib/contentUpload';
import ConfirmDialog from './ConfirmDialog';

const HERO_PROJECT_ID = 'hero';

/**
 * Hero Video Management.
 *
 * Lets the owner stage a new background clip (with a live preview) and publish it to the
 * homepage without touching any code. The database is only updated after the upload has
 * fully succeeded, so a failed/cancelled upload always keeps the last working hero video.
 */
export default function HeroVideoPanel({ pushToast }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [setting, setSetting] = useState(null); // published hero_video record
  const [staged, setStaged] = useState(null); // { file, previewUrl, posterFile, posterPreviewUrl }
  const [progress, setProgress] = useState(null); // { label, value, detail }
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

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
      revokeStaged(stagedRef.current);
    };
  }, [load, revokeStaged]);

  const pickVideo = (file) => {
    if (!file) return;
    const problem = validateVideoFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setProgress(null);
    revokeStaged(stagedRef.current);
    setStaged({ file, previewUrl: URL.createObjectURL(file), posterFile: null, posterPreviewUrl: '' });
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
    setProgress(null);
    setError('');
  };

  const cancelUpload = () => {
    abortRef.current?.abort?.();
  };

  const publish = async () => {
    const current = stagedRef.current;
    if (!current || publishing) return;
    const file = current.file;
    const problem = validateVideoFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setPublishing(true);
    setError('');
    setProgress({ label: 'Checking storage space', value: 0, detail: `${formatBytes(file.size)} · ${file.name}` });
    const controller = new AbortController();
    abortRef.current = controller;
    let uploadedVideo = null;
    let uploadedPoster = null;

    try {
      // 1) Allowance check BEFORE any byte is sent.
      let usage = null;
      try {
        usage = await getStorageUsage();
      } catch {
        usage = null; // usage is advisory for content panels; the provider still enforces its own limit
      }
      const incoming = file.size + (current.posterFile?.size || 0);
      const headroom = evaluateStorageHeadroom(usage, incoming);
      if (usage && !headroom.ok) throw new Error(headroom.message);

      // 2) Upload the video.
      uploadedVideo = await uploadContentVideo({
        projectId: HERO_PROJECT_ID,
        file,
        signal: controller.signal,
        onStatus: (status) => setProgress({ label: status || 'Uploading hero video', value: 2, detail: formatBytes(file.size) }),
        onRetry: ({ attempt, retries, delay, error: retryError }) =>
          setProgress((p) => ({
            ...(p || {}),
            label: 'Upload interrupted — retrying',
            detail: `${retryError?.message || 'Network error'} Retrying (${attempt}/${retries}) in ${Math.round(delay / 1000)}s…`,
          })),
        onProgress: ({ ratio }) =>
          setProgress({
            label: 'Uploading hero video',
            value: Math.round(ratio * 88),
            detail: `${Math.round(ratio * 100)}% of ${formatBytes(file.size)}`,
          }),
      });

      // 3) Poster: the chosen image, or an automatic frame grabbed from the clip.
      setProgress({ label: 'Preparing poster image', value: 90, detail: '' });
      let posterFile = current.posterFile;
      if (!posterFile && !controller.signal.aborted) {
        try {
          posterFile = await capturePosterFrame(file, 'landscape');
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
            onProgress: ({ ratio }) => setProgress({ label: 'Uploading poster image', value: 92 + Math.round(ratio * 4), detail: `${Math.round(ratio * 100)}%` }),
          });
        } catch (posterError) {
          if (controller.signal.aborted) throw posterError;
          uploadedPoster = null; // a poster is optional — the clip itself still publishes
        }
      }

      if (controller.signal.aborted) throw new Error('Upload cancelled. The published hero video was not changed.');

      // 4) Publish atomically in app_settings.
      setProgress({ label: 'Publishing to the homepage', value: 98, detail: '' });
      const nextValue = {
        video_url: uploadedVideo.url,
        video_path: uploadedVideo.path,
        video_storage: uploadedVideo.storage,
        video_name: file.name,
        video_size: file.size,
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

      revokeStaged(current);
      setStaged(null);
      setProgress(null);
      pushToast?.('success', 'Hero video published', 'The homepage now plays the new clip for every visitor.');
    } catch (err) {
      // Keep the previously published setting untouched; clean up orphan files from this attempt.
      if (uploadedVideo?.path) await removeContentObject({ provider: uploadedVideo.provider, kind: 'video', path: uploadedVideo.path });
      if (uploadedPoster?.path) await removeContentObject({ provider: uploadedPoster.provider, kind: 'thumbnail', path: uploadedPoster.path });
      const message = controller.signal.aborted ? 'Upload cancelled. The last published hero video is still live.' : err?.message || 'The hero video could not be published.';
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
              Upload or replace the cinematic background clip of the first screen. Publishing updates the live
              homepage immediately — no code, no rebuild. Leave it empty to use the designed portrait fallback.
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
                    <dt>Storage</dt>
                    <dd>{setting.video_storage === 'tigris' ? 'Tigris (private bucket)' : 'Supabase Storage'}</dd>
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
                <button type="button" className="adm-icon-btn" onClick={clearStaged} disabled={publishing} aria-label="Discard staged video">
                  <X size={15} />
                </button>
              )}
            </header>

            {staged ? (
              <>
                <div className="adm-hv__stage">
                  {stagedVideo}
                  <span className="adm-hv__staged-tag">Not published yet</span>
                </div>
                <dl className="adm-hv__meta">
                  <div>
                    <dt>File name</dt>
                    <dd title={staged.file.name}>{staged.file.name}</dd>
                  </div>
                  <div>
                    <dt>Size</dt>
                    <dd>{formatBytes(staged.file.size)}</dd>
                  </div>
                  <div>
                    <dt>Poster</dt>
                    <dd>{staged.posterFile ? staged.posterFile.name : 'Auto frame from the clip'}</dd>
                  </div>
                </dl>

                <div className="adm-hv__actions">
                  <button
                    type="button"
                    className="adm-btn adm-btn--primary"
                    onClick={publish}
                    disabled={publishing}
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
                  MP4, WebM or MOV — usually 6–15 seconds, muted look, dark areas work best for the headline.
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
              The clip plays muted and inline, and visitors with “reduce motion” enabled see the poster only. If an upload
              fails or is cancelled, the current published video stays live.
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
