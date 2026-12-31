import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Film,
  HardDrive,
  History,
  Image as ImageIcon,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  listStorageMigrations,
  migrateLegacyMedia,
  rollbackStorageMigration,
} from '../lib/tigris';
import { getStorageUsage, removeMediaObject, STORAGE_WARN_RATIO } from '../lib/storage';
import { TIGRIS_MODE } from '../lib/provider';
import { BUCKET_VIDEOS, formatBytes, publicStorageUrl } from '../lib/upload';
import ConfirmDialog from './ConfirmDialog';

const VISIBLE_ROWS = 6;

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const truncate = (value = '', max = 34) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

const urlHasPath = (url, bucket, path) => {
  if (!url || !path) return false;
  const raw = String(url);
  return raw.includes(`/${bucket}/${path}`) || raw.includes(`/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
};

const KIND_LABELS = { video: 'Video', thumbnail: 'Thumbnail' };

/**
 * Storage usage panel: total stored size, video count, per-video sizes, free space, cleanup of
 * files that no project references and — after the Tigris upgrade — a safe migration list for
 * legacy Supabase Storage media (copy to Tigris, switch the project, roll back at any time).
 *
 * The provider comes from getStorageUsage(): Supabase Storage in the default build, Tigris when
 * VITE_STORAGE_PROVIDER=tigris (measured through the secured tigris-api Edge Function).
 */
export default function StoragePanel({ items, refreshKey = 0, onOpenProject, onProjectsChanged, pushToast }) {
  const [usage, setUsage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [showAll, setShowAll] = useState(false);

  const [migrations, setMigrations] = useState([]);
  const [migrationsLoading, setMigrationsLoading] = useState(false);
  const [migrationsError, setMigrationsError] = useState('');
  const [migrating, setMigrating] = useState('');
  const [rollingBack, setRollingBack] = useState('');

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

  const loadMigrations = useCallback(async (silent = false) => {
    if (!silent) setMigrationsLoading(true);
    try {
      const rows = await listStorageMigrations();
      if (!mountedRef.current) return;
      setMigrations(rows);
      setMigrationsError('');
    } catch (err) {
      if (mountedRef.current) setMigrationsError(err?.message || 'Could not read the migration history.');
    } finally {
      if (mountedRef.current) setMigrationsLoading(false);
    }
  }, []);

  useEffect(() => {
    load(hasUsageRef.current);
    // The legacy migration workflow only exists in Tigris mode; in the default Supabase build the
    // tigris-api function may not be deployed, so never call it (and never show the Tigris UI).
    if (TIGRIS_MODE) loadMigrations(true);
    else setMigrations([]);
  }, [load, loadMigrations, refreshKey]);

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

  /* ------------------------------ files ------------------------------ */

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

  const activeProvider = usage?.provider || (TIGRIS_MODE ? 'tigris' : 'supabase');
  const isTigris = activeProvider === 'tigris';

  const confirmDeleteFile = async () => {
    const file = deletingFile;
    if (!file) return;
    setDeleteError('');
    try {
      await removeMediaObject(file.provider || activeProvider, 'video', file.path);
      setDeletingFile(null);
      if (preview && preview.path === file.path) setPreview(null);
      pushToast?.(
        'success',
        'File deleted',
        `“${file.name}” was removed from ${(file.provider || activeProvider) === 'tigris' ? 'Tigris' : 'Supabase Storage'}.`,
      );
      await load(true);
    } catch (err) {
      setDeleteError(err?.message || 'Could not delete the file.');
    }
  };

  /* ---------------------------- migration ---------------------------- */

  const projectTitle = useCallback(
    (id) => (items || []).find((project) => project.id === id)?.title || id,
    [items],
  );

  // Legacy = media explicitly stored in Supabase Storage (bundled media and Tigris files are excluded).
  const legacyMedia = useMemo(() => {
    const list = [];
    for (const project of items || []) {
      if (project.video_storage === 'supabase' && project.video_path) {
        list.push({ project, kind: 'video', path: project.video_path });
      }
      if (project.thumbnail_storage === 'supabase' && project.thumbnail_path) {
        list.push({ project, kind: 'thumbnail', path: project.thumbnail_path });
      }
    }
    return list;
  }, [items]);

  // migrations arrive newest-first from list-migrations, so the first row per project+kind is latest.
  const latestMigrationByKey = useMemo(() => {
    const map = new Map();
    for (const row of migrations) {
      const key = `${row.project_id}:${row.kind}`;
      if (!map.has(key)) map.set(key, row);
    }
    return map;
  }, [migrations]);

  const latestMigrationFor = useCallback(
    (projectId, kind) => latestMigrationByKey.get(`${projectId}:${kind}`) || null,
    [latestMigrationByKey],
  );

  // Rows shown in the Legacy section. A file that was just copied to Tigris no longer matches the
  // "still on Supabase" filter, but its row must stay here with the Roll back action — otherwise the
  // only undo path would disappear the moment the project switches provider.
  const legacyEntries = useMemo(() => {
    const entries = legacyMedia.map((entry) => ({
      ...entry,
      latest: latestMigrationByKey.get(`${entry.project.id}:${entry.kind}`) || null,
      copied: false,
    }));
    for (const [key, migration] of latestMigrationByKey) {
      if (migration.status !== 'copied') continue;
      const [projectId, kind] = key.split(':');
      if (entries.some((entry) => entry.project.id === projectId && entry.kind === kind)) continue;
      const project = (items || []).find((item) => item.id === projectId) || { id: projectId, title: projectTitle(projectId) };
      entries.push({ project, kind, path: migration.source_path || '', latest: migration, copied: true });
    }
    return entries;
  }, [legacyMedia, latestMigrationByKey, items, projectTitle]);

  const copiedLegacyCount = useMemo(
    () => legacyEntries.filter((entry) => entry.latest?.status === 'copied').length,
    [legacyEntries],
  );

  const handleMigrate = async (project, kind) => {
    const key = `${project.id}:${kind}`;
    if (migrating || rollingBack) return;
    setMigrating(key);
    try {
      const result = await migrateLegacyMedia(project.id, kind);
      pushToast?.(
        'success',
        `${KIND_LABELS[kind]} copied to Tigris`,
        `“${project.title}” now uses the Tigris copy (${formatBytes(result.migration?.bytes || 0)}). The original Supabase file is kept untouched, and you can roll back at any time.`,
      );
      await Promise.allSettled([load(true), loadMigrations(true), Promise.resolve(onProjectsChanged?.(result.project))]);
    } catch (err) {
      pushToast?.('error', 'Migration failed', err?.message || 'The file could not be copied to Tigris.');
      await loadMigrations(true);
    } finally {
      if (mountedRef.current) setMigrating('');
    }
  };

  const handleRollback = async (migration) => {
    if (migrating || rollingBack) return;
    setRollingBack(migration.id);
    try {
      await rollbackStorageMigration(migration.id, { removeTigris: false });
      pushToast?.(
        'success',
        'Migration rolled back',
        `“${projectTitle(migration.project_id)}” points at its original Supabase file again. The old file was never deleted; the Tigris copy is now unused and can be removed below.`,
      );
      await Promise.allSettled([load(true), loadMigrations(true), Promise.resolve(onProjectsChanged?.())]);
    } catch (err) {
      pushToast?.('error', 'Rollback failed', err?.message || 'The project could not be switched back to Supabase.');
      await Promise.allSettled([loadMigrations(true), Promise.resolve(onProjectsChanged?.())]);
    } finally {
      if (mountedRef.current) setRollingBack('');
    }
  };

  const refreshAll = () => {
    load(true);
    loadMigrations(true);
  };

  /* ------------------------------- view ------------------------------ */

  const videos = usage?.videos || [];
  const visibleVideos = showAll ? videos : videos.slice(0, VISIBLE_ROWS);
  const percent = usage ? Math.min(100, Math.max(0, usage.percent || 0)) : 0;
  const limitBytes = usage?.limitBytes || 0;
  const isFull = Boolean(usage) && usage.remainingBytes <= 0;
  const isWarn = Boolean(usage) && !isFull && percent >= STORAGE_WARN_RATIO * 100;
  const providerLabel = isTigris ? 'Tigris' : 'Supabase Storage';

  return (
    <section className="adm-storage" aria-label="Storage usage" data-testid="storage-panel" data-provider={activeProvider}>
      <div className="adm-storage__head">
        <div className="adm-storage__heading">
          <span className="adm-storage__icon" aria-hidden="true">
            <HardDrive size={17} />
          </span>
          <div>
            <h2>
              Storage{' '}
              <span className={`adm-badge ${isTigris ? 'adm-badge--live' : 'adm-badge--draft'} adm-storage__provider`} data-testid="storage-provider">
                {providerLabel}
                {isTigris && usage?.bucket ? ` · ${usage.bucket}` : ''}
              </span>
            </h2>
            <p>
              {isTigris
                ? 'Videos and thumbnails stored in Tigris — total usage, per-video sizes, unused files and legacy Supabase migration at a glance.'
                : 'Videos and thumbnails stored in Supabase — compressed uploads and unused files at a glance.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="adm-btn adm-btn--ghost adm-btn--sm"
          onClick={refreshAll}
          disabled={loading}
          data-testid="storage-refresh"
        >
          <RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Refresh
        </button>
      </div>

      {!usage && loading && (
        <div className="adm-storage__skeleton" aria-busy="true" aria-label="Measuring storage usage">
          <span />
          <span />
          <span />
        </div>
      )}

      {!usage && !loading && error && (
        <div className="adm-alert adm-alert--error adm-alert--row" role="alert" data-testid="storage-error">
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
            <p className="adm-storage__empty">
              No videos uploaded yet. New uploads appear here with their real stored size
              {isTigris ? ' (read from Tigris ListObjectsV2).' : '.'}
            </p>
          ) : (
            <>
              <ul className="adm-storage__list" aria-label="Stored videos">
                {visibleVideos.map((file) => {
                  const project = projectForVideo(file);
                  const date = formatDate(file.createdAt || file.lastModified);
                  const fileProvider = file.provider || activeProvider;
                  return (
                    <li
                      className="adm-storage__row"
                      key={file.path}
                      data-storage-path={file.path}
                      data-storage-used={project ? 'true' : 'false'}
                      data-storage-provider={fileProvider}
                    >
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
            {isTigris ? (
              <>
                <strong>Tigris</strong> holds the videos and thumbnails uploaded in this mode. The dashboard allowance is{' '}
                {formatBytes(limitBytes)} (change it with <code>VITE_STORAGE_LIMIT_MB</code>); Tigris bills storage and
                traffic according to your Tigris plan — check your Tigris dashboard for live usage and limits. Files stored
                as <em>Unused</em> are leftovers not linked to any project and can be deleted safely.
              </>
            ) : (
              <>
                Supabase free tier: 1 GB Storage in total and 50 MB per file. The dashboard allowance is{' '}
                {formatBytes(limitBytes)} — uploads are blocked before they would go over it. Files stored as{' '}
                <em>Unused</em> are leftovers not linked to any project and can be deleted safely.
              </>
            )}
          </p>
        </>
      )}

      {/* ------------- legacy Supabase → Tigris migration (Tigris mode only) ------------- */}
      {TIGRIS_MODE && (
      <div className="adm-storage__legacy" data-testid="legacy-migration" data-legacy-count={legacyMedia.length}>
        <div className="adm-storage__listhead">
          <h3>
            <History size={15} aria-hidden="true" /> Legacy Supabase files
          </h3>
          <span>
            {legacyMedia.length} {legacyMedia.length === 1 ? 'file' : 'files'} still on Supabase Storage
            {copiedLegacyCount > 0 ? ` · ${copiedLegacyCount} copied to Tigris` : ''}
          </span>
        </div>
        <p className="adm-hint adm-storage__legacy-hint">
          Old videos and thumbnails are left on Supabase Storage exactly as they are. “Migrate” copies a file to Tigris
          (leaving the Supabase original untouched) and switches the project to the Tigris copy. “Roll back” points the
          project at its original Supabase file again at any time — then the Tigris copy shows up above as an unused file
          you can delete.
        </p>

        {migrationsError && (
          <p className="adm-hint adm-hint--warn adm-storage__warn" role="status" data-testid="legacy-error">
            <AlertTriangle size={13} aria-hidden="true" /> {migrationsError}
          </p>
        )}

        {legacyEntries.length === 0 ? (
          <p className="adm-storage__empty" data-testid="legacy-empty">
            {migrationsLoading
              ? 'Checking legacy Supabase files…'
              : 'No projects point at Supabase Storage media — nothing left to migrate. Bundled media is not affected.'}
          </p>
        ) : (
          <ul className="adm-legacy__list" aria-label="Legacy Supabase files">
            {legacyEntries.map(({ project, kind, path, latest: latestRow }) => {
              const latest = latestRow || latestMigrationFor(project.id, kind);
              const activeMigration = latest && latest.status === 'copied' ? latest : null;
              const key = `${project.id}:${kind}`;
              const busy = migrating === key || Boolean(rollingBack);
              const KindIcon = kind === 'video' ? Film : ImageIcon;
              return (
                <li
                  className="adm-legacy__row"
                  key={key}
                  data-legacy-key={key}
                  data-legacy-kind={kind}
                  data-migration-status={latest?.status || 'none'}
                >
                  <span className="adm-storage__fileicon" aria-hidden="true">
                    <KindIcon size={16} />
                  </span>
                  <div className="adm-storage__info">
                    <strong>
                      <span className="adm-legacy__kind">{KIND_LABELS[kind]}</span> {truncate(project.title, 44)}
                    </strong>
                    <span className="adm-storage__meta">
                      <span title={path}>{truncate(path, 52)}</span>
                      {latest && (
                        <>
                          <i aria-hidden="true" />
                          <span data-testid="legacy-status">
                            {latest.status === 'copied'
                              ? `Copied to Tigris ${formatDateTime(latest.created_at)} · ${formatBytes(latest.bytes)}`
                              : `Rolled back ${formatDateTime(latest.reverted_at || latest.created_at)}`}
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="adm-storage__actions">
                    {activeMigration ? (
                      <button
                        type="button"
                        className="adm-btn adm-btn--ghost adm-btn--sm"
                        onClick={() => handleRollback(activeMigration)}
                        disabled={busy}
                        data-action="rollback"
                        data-testid={`rollback-${kind}-${project.id}`}
                      >
                        <RotateCcw size={13} className={rollingBack === activeMigration.id ? 'adm-spin' : ''} />{' '}
                        {rollingBack === activeMigration.id ? 'Rolling back…' : 'Roll back'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="adm-btn adm-btn--primary adm-btn--sm"
                        onClick={() => handleMigrate(project, kind)}
                        disabled={busy}
                        data-action="migrate"
                        data-testid={`migrate-${kind}-${project.id}`}
                      >
                        {migrating === key ? (
                          <>
                            <span className="adm-spinner" aria-hidden="true" /> Copying to Tigris…
                          </>
                        ) : (
                          <>
                            Migrate to Tigris <ArrowRight size={13} />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {migrations.length > 0 && (
          <>
            <div className="adm-storage__listhead adm-storage__listhead--sub">
              <h3>Migration history</h3>
              <span>
                {migrations.length} {migrations.length === 1 ? 'record' : 'records'} · newest first
              </span>
            </div>
            <ul className="adm-legacy__history" aria-label="Migration history" data-testid="migration-history">
              {migrations.slice(0, 8).map((row) => (
                <li key={row.id} className="adm-legacy__histrow" data-status={row.status}>
                  <span className={`adm-badge ${row.status === 'copied' ? 'adm-badge--live' : 'adm-badge--draft'}`}>
                    {row.status === 'copied' ? 'Copied' : 'Reverted'}
                  </span>
                  <strong>{truncate(projectTitle(row.project_id), 36)}</strong>
                  <span>{KIND_LABELS[row.kind] || row.kind}</span>
                  <span>{formatBytes(row.bytes || 0)}</span>
                  <span className="adm-legacy__histdate">{formatDateTime(row.created_at)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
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
                  <span>Preview</span> Stored file · {formatBytes(preview.size)} ·{' '}
                  {(preview.provider || activeProvider) === 'tigris' ? 'Tigris' : 'Supabase Storage'}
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
              src={preview.url || publicStorageUrl(BUCKET_VIDEOS, preview.path)}
              controls
              autoPlay
              playsInline
              preload="metadata"
              data-testid="storage-preview-video"
            />
            <p className="adm-hint">
              {(preview.provider || activeProvider) === 'tigris'
                ? `This is the exact file the public portfolio serves from Tigris (${usage?.bucket || 'bucket'}).`
                : `This is the exact file the public portfolio serves from the ${BUCKET_VIDEOS} bucket.`}
            </p>
          </div>
        </div>
      )}

      {deletingFile && (
        <ConfirmDialog
          title="Delete this unused file?"
          body={`“${deletingFile.name}” (${formatBytes(deletingFile.size)}) is not linked to any project. Deleting it from ${
            (deletingFile.provider || activeProvider) === 'tigris' ? 'Tigris' : 'Supabase Storage'
          } frees that space immediately and cannot be undone.`}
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
