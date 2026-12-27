import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Film,
  HardDrive,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { removeStorageObjects } from '../lib/adminApi';
import { getStorageUsage, STORAGE_WARN_RATIO } from '../lib/storage';
import { BUCKET_VIDEOS, formatBytes, publicStorageUrl } from '../lib/upload';
import ConfirmDialog from './ConfirmDialog';

const VISIBLE_ROWS = 6;

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

const truncate = (value = '', max = 34) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

const urlHasPath = (url, bucket, path) => {
  if (!url || !path) return false;
  const raw = String(url);
  return raw.includes(`/${bucket}/${path}`) || raw.includes(`/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
};

/**
 * Storage usage panel: total stored size, video count, per-video sizes, free space and
 * cleanup of files that no project references. Sits between the stats and the project list;
 * its class names (adm-storage*) are deliberately separate from the stats cards and the list.
 */
export default function StoragePanel({ items, refreshKey = 0, onOpenProject, pushToast }) {
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [showAll, setShowAll] = useState(false);

  const hasUsageRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const next = await getStorageUsage();
      if (!mountedRef.current) return;
      hasUsageRef.current = true;
      setUsage(next);
      setError('');
    } catch (err) {
      if (mountedRef.current) setError(err?.message || 'Could not read the Storage usage.');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(hasUsageRef.current);
  }, [load, refreshKey]);

  useEffect(() => {
    if (!preview) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setPreview(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [preview]);

  const projectByVideoPath = useMemo(() => {
    const map = new Map();
    for (const project of items || []) {
      if (project.video_path) map.set(project.video_path, project);
    }
    return map;
  }, [items]);

  const projectForVideo = useCallback(
    (file) =>
      projectByVideoPath.get(file.path) ||
      (items || []).find((project) => urlHasPath(project.video_url, BUCKET_VIDEOS, file.path)) ||
      null,
    [items, projectByVideoPath],
  );

  const confirmDeleteFile = async () => {
    const file = deletingFile;
    if (!file) return;
    setDeleteError('');
    try {
      await removeStorageObjects(file.bucket, [file.path]);
      setDeletingFile(null);
      if (preview && preview.path === file.path) setPreview(null);
      pushToast?.('success', 'File deleted', `“${file.name}” was removed from Storage.`);
      await load(true);
    } catch (err) {
      setDeleteError(err?.message || 'Could not delete the file.');
    }
  };

  const videos = usage?.videos || [];
  const visibleVideos = showAll ? videos : videos.slice(0, VISIBLE_ROWS);
  const percent = usage ? Math.min(100, Math.max(0, usage.percent || 0)) : 0;
  const limitBytes = usage?.limitBytes || 0;
  const isFull = Boolean(usage) && usage.remainingBytes <= 0;
  const isWarn = Boolean(usage) && !isFull && percent >= STORAGE_WARN_RATIO * 100;

  return (
    <section className="adm-storage" aria-label="Storage usage" data-testid="storage-panel">
      <div className="adm-storage__head">
        <div className="adm-storage__heading">
          <span className="adm-storage__icon" aria-hidden="true">
            <HardDrive size={17} />
          </span>
          <div>
            <h2>Storage</h2>
            <p>Videos and thumbnails stored in Supabase — compressed uploads and unused files at a glance.</p>
          </div>
        </div>
        <button
          type="button"
          className="adm-btn adm-btn--ghost adm-btn--sm"
          onClick={() => load(true)}
          disabled={loading}
          data-testid="storage-refresh"
        >
          <RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Refresh
        </button>
      </div>

      {!usage && loading && (
        <div className="adm-storage__skeleton" aria-busy="true" aria-label="Measuring Storage usage">
          <span />
          <span />
          <span />
        </div>
      )}

      {!usage && !loading && error && (
        <div className="adm-alert adm-alert--error adm-alert--row" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => load()}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {usage && (
        <>
          <div className="adm-storage__metrics">
            <article className="adm-storage__metric adm-storage__metric--wide">
              <span className="adm-storage__label">Used of {formatBytes(limitBytes)} allowance</span>
              <strong data-testid="storage-used">{formatBytes(usage.usedBytes)}</strong>
              <div
                className={`adm-storage__meter ${isFull ? 'is-full' : isWarn ? 'is-warn' : ''}`}
                role="progressbar"
                aria-label="Storage used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(percent)}
              >
                <span style={{ width: `${Math.max(percent > 0 ? 2 : 0, percent)}%` }} />
              </div>
              <small>
                {percent.toFixed(percent < 10 ? 1 : 0)}% used · {formatBytes(usage.remainingBytes)} free
              </small>
            </article>

            <article className="adm-storage__metric">
              <span className="adm-storage__label">Videos stored</span>
              <strong data-testid="storage-video-count">{String(videos.length).padStart(2, '0')}</strong>
              <small>{formatBytes(usage.videoBytes)} total</small>
            </article>

            <article className="adm-storage__metric">
              <span className="adm-storage__label">Free space left</span>
              <strong data-testid="storage-free">{formatBytes(usage.remainingBytes)}</strong>
              <small>of {formatBytes(limitBytes)} allowance</small>
            </article>

            <article className="adm-storage__metric">
              <span className="adm-storage__label">Thumbnails</span>
              <strong>{String(usage.thumbnails.length).padStart(2, '0')}</strong>
              <small>{formatBytes(usage.thumbnailBytes)} total</small>
            </article>
          </div>

          {isFull && (
            <p className="adm-alert adm-alert--error" role="alert" data-testid="storage-blocked">
              <AlertTriangle size={15} aria-hidden="true" /> Storage limit reached — new uploads are blocked. Delete a
              project or an unused file below, then try again.
            </p>
          )}
          {isWarn && (
            <p className="adm-hint adm-hint--warn adm-storage__warn" data-testid="storage-warning">
              <AlertTriangle size={13} aria-hidden="true" /> Storage is {percent.toFixed(0)}% full — only{' '}
              {formatBytes(usage.remainingBytes)} left. Delete old projects or unused files before adding new uploads.
            </p>
          )}
          {error && (
            <p className="adm-hint adm-hint--warn adm-storage__warn">
              <AlertTriangle size={13} aria-hidden="true" /> Showing the last reading — refresh failed: {error}
            </p>
          )}

          <div className="adm-storage__listhead">
            <h3>Uploaded videos</h3>
            <span>
              {videos.length} {videos.length === 1 ? 'file' : 'files'} · newest first
            </span>
          </div>

          {videos.length === 0 ? (
            <p className="adm-storage__empty">No videos uploaded yet. New uploads appear here with their real stored size.</p>
          ) : (
            <>
              <ul className="adm-storage__list" aria-label="Stored videos">
                {visibleVideos.map((file) => {
                  const project = projectForVideo(file);
                  const date = formatDate(file.createdAt);
                  return (
                    <li className="adm-storage__row" key={file.path} data-storage-path={file.path} data-storage-used={project ? 'true' : 'false'}>
                      <span className="adm-storage__fileicon" aria-hidden="true">
                        <Film size={16} />
                      </span>
                      <div className="adm-storage__info">
                        <strong title={file.path}>{truncate(file.name, 44)}</strong>
                        <span className="adm-storage__meta">
                          <span className="adm-storage__size" data-testid="storage-file-size">
                            {formatBytes(file.size)}
                          </span>
                          {date && (
                            <>
                              <i aria-hidden="true" />
                              <span>{date}</span>
                            </>
                          )}
                          <i aria-hidden="true" />
                          {project ? (
                            <span className="adm-badge adm-badge--live" title={`Used by “${project.title}”`}>
                              Used by {truncate(project.title, 26)}
                            </span>
                          ) : (
                            <span className="adm-badge adm-badge--draft">
                              <AlertTriangle size={10} aria-hidden="true" /> Unused file
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="adm-storage__actions">
                        <button
                          type="button"
                          className="adm-btn adm-btn--ghost adm-btn--sm"
                          onClick={() => setPreview(file)}
                          data-action="preview"
                        >
                          <Play size={13} /> Preview
                        </button>
                        {project ? (
                          <button
                            type="button"
                            className="adm-btn adm-btn--ghost adm-btn--sm"
                            onClick={() => onOpenProject?.(project)}
                            data-action="open-project"
                          >
                            <Pencil size={13} /> Open project
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="adm-btn adm-btn--danger adm-btn--sm"
                            onClick={() => {
                              setDeleteError('');
                              setDeletingFile(file);
                            }}
                            data-action="delete-file"
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {videos.length > VISIBLE_ROWS && (
                <button
                  type="button"
                  className="adm-btn adm-btn--ghost adm-btn--sm adm-storage__more"
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll ? `Show only the ${VISIBLE_ROWS} newest` : `Show all ${videos.length} videos`}
                </button>
              )}
            </>
          )}

          <p className="adm-hint adm-storage__note">
            Supabase free tier: 1 GB Storage in total and 50 MB per file. The dashboard allowance is{' '}
            {formatBytes(limitBytes)} — uploads are blocked before they would go over it. Files stored as{' '}
            <em>Unused</em> are leftovers not linked to any project and can be deleted safely.
          </p>
        </>
      )}

      {preview && (
        <div
          className="adm-overlay adm-overlay--center"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreview(null);
          }}
        >
          <div className="adm-storage__preview" role="dialog" aria-modal="true" aria-labelledby="adm-storage-preview-title">
            <div className="adm-storage__preview-head">
              <div>
                <p className="adm-eyebrow">
                  <span>Preview</span> Stored file · {formatBytes(preview.size)}
                </p>
                <h2 id="adm-storage-preview-title">{truncate(preview.name, 60)}</h2>
              </div>
              <button
                type="button"
                className="adm-icon-btn"
                onClick={() => setPreview(null)}
                aria-label="Close preview"
                autoFocus
              >
                <X size={18} />
              </button>
            </div>
            <video
              className="adm-storage__video"
              src={publicStorageUrl(BUCKET_VIDEOS, preview.path)}
              controls
              autoPlay
              playsInline
              preload="metadata"
            />
            <p className="adm-hint">
              This is the exact file the public portfolio serves from the {BUCKET_VIDEOS} bucket.
            </p>
          </div>
        </div>
      )}

      {deletingFile && (
        <ConfirmDialog
          title="Delete this unused file?"
          body={`“${deletingFile.name}” (${formatBytes(deletingFile.size)}) is not linked to any project. Deleting it frees that space immediately and cannot be undone.`}
          confirmLabel="Delete file"
          error={deleteError}
          onConfirm={confirmDeleteFile}
          onCancel={() => {
            if (!deleteError) setDeletingFile(null);
          }}
        />
      )}
    </section>
  );
}
