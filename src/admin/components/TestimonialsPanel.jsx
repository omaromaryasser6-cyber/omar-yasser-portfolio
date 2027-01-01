import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  Replace,
  Save,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { resolveMediaUrl } from '../../lib/media';
import { TIGRIS_MODE } from '../lib/provider';
import { formatBytes, validateImageFile } from '../lib/upload';
import { enhanceScreenshot } from '../lib/imageEnhance';
import {
  deleteTestimonialRow,
  insertTestimonial,
  listTestimonialsAdmin,
  nextTestimonialOrder,
  persistTestimonialOrder,
  updateTestimonial,
} from '../lib/siteContentAdmin';
import { removeContentObject, uploadContentImage } from '../lib/contentUpload';
import ConfirmDialog from './ConfirmDialog';

const TESTIMONIALS_PROJECT_ID = 'testimonials';
const MAX_CAPTION = 280;
const CAPTION_HINT =
  'Optional — e.g. “Ahmed — brand video, 2025”. Shown under the screenshot. Screenshots are enhanced automatically before upload.';
let pendingSeq = 0;

const scaleLabel = (scale) => {
  if (!Number.isFinite(scale) || scale < 1.05) return '';
  return `${scale % 1 === 0 ? scale.toFixed(0) : scale.toFixed(2).replace(/0$/, '')}×`;
};

/**
 * Testimonials Management — real client feedback screenshots shown in “What Clients Say”.
 *
 * Several images can be picked at once, previewed with an optional caption, and only leave
 * the “pending” stage after the owner presses Upload. Every screenshot is enhanced in the
 * browser BEFORE it is uploaded (see lib/imageEnhance.js): low-resolution captures are
 * upscaled up to 2× toward ~2000 px, lightly sharpened and saved as high-quality WebP so the
 * text stays crisp in the public cards, which now show each screenshot in full (no cropping).
 * Existing rows can be reordered, captioned, hidden/shown, replaced or deleted; deleted rows
 * never touch files used by other rows unless the stored object path is unique to that row.
 */
export default function TestimonialsPanel({ pushToast }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pending, setPending] = useState([]); // { key, file, previewUrl, caption, progress, status, error }
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [captions, setCaptions] = useState({}); // id -> draft caption
  const [actionError, setActionError] = useState('');

  const fileInputRef = useRef(null);
  const replaceInputRef = useRef(null);
  const replaceTargetRef = useRef(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // Preview object URLs per pending card (original + enhanced) so nothing leaks, plus the
  // in-flight enhancement jobs and keys removed while their job was still running.
  const previewUrlsRef = useRef(new Map());
  const enhanceJobsRef = useRef(new Map());
  const removedKeysRef = useRef(new Set());

  const trackPreviewUrl = useCallback((key, url) => {
    const list = previewUrlsRef.current.get(key) || [];
    list.push(url);
    previewUrlsRef.current.set(key, list);
    return url;
  }, []);

  const revokeKeyUrls = useCallback((key) => {
    const list = previewUrlsRef.current.get(key) || [];
    list.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* noop */
      }
    });
    previewUrlsRef.current.delete(key);
    enhanceJobsRef.current.delete(key);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await listTestimonialsAdmin();
      setRows(data);
      setCaptions(Object.fromEntries(data.map((row) => [row.id, row.caption || ''])));
    } catch (err) {
      setLoadError(err?.message || 'Could not load testimonials.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      const urls = previewUrlsRef.current;
      urls.forEach((list) => {
        list.forEach((url) => {
          try {
            URL.revokeObjectURL(url);
          } catch {
            /* noop */
          }
        });
      });
      urls.clear();
      enhanceJobsRef.current.clear();
    };
  }, [load]);

  const visibleCount = useMemo(() => rows.filter((row) => row.is_visible).length, [rows]);

  /* ------------------------------ staging files ------------------------------ */
  /** Enhance one staged screenshot in the background and swap the card preview when done. */
  const enhancePending = useCallback(
    (item) => {
      const job = enhanceScreenshot(item.sourceFile)
        .catch(() => ({
          file: item.sourceFile,
          enhanced: false,
          width: 0,
          height: 0,
          scale: 1,
          originalSize: item.sourceFile.size,
        }))
        .then((outcome) => {
          if (removedKeysRef.current.has(item.key)) return outcome;
          let nextUrl = '';
          if (outcome.enhanced && outcome.file && outcome.file !== item.sourceFile) {
            nextUrl = trackPreviewUrl(item.key, URL.createObjectURL(outcome.file));
            if (removedKeysRef.current.has(item.key)) {
              try {
                URL.revokeObjectURL(nextUrl);
              } catch {
                /* noop */
              }
              return outcome;
            }
          }
          setPending((current) =>
            current.map((entry) =>
              entry.key === item.key
                ? {
                    ...entry,
                    file: outcome.file || entry.sourceFile,
                    enhancing: false,
                    enhanceInfo: outcome,
                    previewUrl: nextUrl || entry.previewUrl,
                  }
                : entry,
            ),
          );
          return outcome;
        });
      enhanceJobsRef.current.set(item.key, job);
      return job;
    },
    [trackPreviewUrl],
  );

  const addFiles = (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const accepted = [];
    const problems = [];
    files.forEach((sourceFile) => {
      const problem = validateImageFile(sourceFile);
      if (problem) {
        problems.push(`${sourceFile.name}: ${problem}`);
        return;
      }
      const key = `p-${Date.now()}-${pendingSeq++}`;
      removedKeysRef.current.delete(key);
      accepted.push({
        key,
        sourceFile,
        file: sourceFile,
        previewUrl: trackPreviewUrl(key, URL.createObjectURL(sourceFile)),
        caption: '',
        status: 'idle',
        progress: 0,
        error: '',
        enhancing: true,
        enhanceInfo: null,
      });
    });
    if (accepted.length) {
      setPending((current) => [...current, ...accepted]);
      setActionError('');
      // Automatic quality enhancement starts immediately for every picked screenshot.
      accepted.forEach((item) => enhancePending(item));
    }
    if (problems.length) setActionError(problems.join(' '));
  };

  const removePending = (key) => {
    if (uploading) return;
    removedKeysRef.current.add(key);
    revokeKeyUrls(key);
    setPending((current) => current.filter((item) => item.key !== key));
  };

  const updatePendingCaption = (key, caption) => {
    setPending((current) => current.map((item) => (item.key === key ? { ...item, caption: caption.slice(0, MAX_CAPTION) } : item)));
  };

  const patchPending = (key, patch) => {
    setPending((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  /* ------------------------------- upload all ------------------------------- */
  const uploadPending = async () => {
    const queue = pendingRef.current.filter((item) => item.status !== 'done');
    if (!queue.length || uploading) return;
    setUploading(true);
    setActionError('');
    let order = nextTestimonialOrder(rowsRef.current);
    let added = 0;
    let failed = 0;
    const doneKeys = [];

    for (const item of queue) {
      patchPending(item.key, { status: 'uploading', progress: 0, error: '' });
      let uploaded = null;
      try {
        // Wait for the automatic enhancement to finish, then upload the enhanced copy (the
        // original file is only used if enhancement was not possible for this image).
        let fileToUpload = item.file;
        const job = enhanceJobsRef.current.get(item.key);
        if (job && (item.enhancing || !item.enhanceInfo)) {
          const outcome = await job.catch(() => null);
          if (outcome?.file) fileToUpload = outcome.file;
        }
        uploaded = await uploadContentImage({
          projectId: TESTIMONIALS_PROJECT_ID,
          file: fileToUpload,
          onRetry: ({ attempt, retries, delay, error }) =>
            patchPending(item.key, { error: `${error?.message || 'Network error'} — retrying (${attempt}/${retries}) in ${Math.round(delay / 1000)}s…` }),
          onProgress: ({ ratio }) => patchPending(item.key, { progress: Math.round(ratio * 100), error: '' }),
        });
        const saved = await insertTestimonial({
          image_url: uploaded.url,
          image_path: uploaded.path,
          image_storage: uploaded.storage,
          caption: item.caption.trim() || null,
          sort_order: order,
          is_visible: true,
        });
        order += 1;
        added += 1;
        doneKeys.push(item.key);
        patchPending(item.key, { status: 'done', progress: 100, savedId: saved.id });
        setRows((current) => [...current, saved]);
        setCaptions((current) => ({ ...current, [saved.id]: saved.caption || '' }));
      } catch (err) {
        failed += 1;
        if (uploaded?.path) await removeContentObject({ provider: uploaded.provider, kind: 'thumbnail', path: uploaded.path });
        patchPending(item.key, { status: 'error', error: err?.message || 'Upload failed.' });
      }
    }

    setUploading(false);
    // Drop the successfully uploaded cards from the staging tray.
    doneKeys.forEach((key) => {
      removedKeysRef.current.add(key);
      revokeKeyUrls(key);
    });
    setPending((current) => current.filter((item) => item.status !== 'done'));
    if (added > 0) {
      pushToast?.('success', `${added} testimonial${added === 1 ? '' : 's'} published`, 'They are now visible in the “What Clients Say” section, enhanced and shown in full.');
    }
    if (failed > 0) {
      pushToast?.('error', `${failed} image${failed === 1 ? '' : 's'} failed`, 'The failed cards stay in the tray so you can retry them.');
    }
  };

  /* ----------------------------- row operations ----------------------------- */
  const move = async (index, direction) => {
    const target = index + direction;
    if (busyId || target < 0 || target >= rows.length) return;
    const next = [...rows];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    const previous = rows;
    setRows(next);
    setBusyId(moved.id);
    setActionError('');
    try {
      await persistTestimonialOrder(next.map((row) => row.id));
    } catch (err) {
      setRows(previous);
      setActionError(err?.message || 'Could not save the new order.');
    } finally {
      setBusyId('');
    }
  };

  const toggleVisible = async (row) => {
    if (busyId) return;
    setBusyId(row.id);
    setActionError('');
    try {
      const saved = await updateTestimonial(row.id, { is_visible: !row.is_visible });
      setRows((current) => current.map((item) => (item.id === row.id ? saved : item)));
    } catch (err) {
      setActionError(err?.message || 'Could not update visibility.');
    } finally {
      setBusyId('');
    }
  };

  const saveCaption = async (row) => {
    const draft = (captions[row.id] || '').trim();
    if (draft === (row.caption || '')) return;
    if (draft.length > MAX_CAPTION) {
      setActionError(`Captions can be at most ${MAX_CAPTION} characters.`);
      return;
    }
    setBusyId(row.id);
    setActionError('');
    try {
      const saved = await updateTestimonial(row.id, { caption: draft || null });
      setRows((current) => current.map((item) => (item.id === row.id ? saved : item)));
      setCaptions((current) => ({ ...current, [row.id]: saved.caption || '' }));
      pushToast?.('success', 'Caption saved', 'The updated caption is live.');
    } catch (err) {
      setActionError(err?.message || 'Could not save the caption.');
    } finally {
      setBusyId('');
    }
  };

  const startReplace = (row) => {
    if (busyId) return;
    replaceTargetRef.current = row;
    replaceInputRef.current?.click();
  };

  const replaceImage = async (file) => {
    const row = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (!row || !file) return;
    const problem = validateImageFile(file);
    if (problem) {
      setActionError(problem);
      return;
    }
    setBusyId(row.id);
    setActionError('');
    let uploaded = null;
    try {
      // Same automatic quality enhancement as new uploads: upscale + sharpen + high-quality WebP.
      const outcome = await enhanceScreenshot(file);
      const fileToUpload = outcome?.file || file;
      uploaded = await uploadContentImage({ projectId: TESTIMONIALS_PROJECT_ID, file: fileToUpload });
      const saved = await updateTestimonial(row.id, {
        image_url: uploaded.url,
        image_path: uploaded.path,
        image_storage: uploaded.storage,
      });
      setRows((current) => current.map((item) => (item.id === row.id ? saved : item)));
      // Remove the old file only when no other row references the same object.
      if (row.image_path && row.image_path !== uploaded.path) {
        const stillUsed = rowsRef.current.some((item) => item.id !== row.id && item.image_path === row.image_path);
        if (!stillUsed) await removeContentObject({ provider: row.image_storage, kind: 'thumbnail', path: row.image_path });
      }
      pushToast?.(
        'success',
        'Image replaced',
        outcome?.enhanced
          ? `The new screenshot is live in the section — enhanced to ${outcome.width}×${outcome.height}.`
          : 'The new screenshot is live in the section.',
      );
    } catch (err) {
      if (uploaded?.path) await removeContentObject({ provider: uploaded.provider, kind: 'thumbnail', path: uploaded.path });
      setActionError(err?.message || 'Could not replace the image.');
    } finally {
      setBusyId('');
    }
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteTestimonialRow(target.id);
      const remaining = rowsRef.current.filter((item) => item.id !== target.id);
      setRows(remaining);
      // Renumber so future appends always land at the end.
      if (target.sort_order !== remaining.length) {
        // best effort tidy — never blocks the delete
        persistTestimonialOrder(remaining.map((row) => row.id)).catch(() => {});
      }
      // Safe delete: only remove the stored object when no other row references it.
      const stillUsed = rowsRef.current.some((item) => item.id !== target.id && item.image_path && item.image_path === target.image_path);
      if (target.image_path && !stillUsed) {
        await removeContentObject({ provider: target.image_storage, kind: 'thumbnail', path: target.image_path });
      }
      setDeleteTarget(null);
      pushToast?.('success', 'Testimonial deleted', 'The screenshot was removed from the site.');
    } catch (err) {
      setDeleteError(err?.message || 'Could not delete the testimonial.');
    } finally {
      setDeleting(false);
    }
  };

  const idlePending = pending.filter((item) => item.status !== 'uploading');

  return (
    <section className="adm-panel adm-tstm" id="adm-testimonials" aria-labelledby="adm-tstm-title" data-testid="testimonials-panel">
      <div className="adm-msgs__head">
        <div className="adm-msgs__heading">
          <span className="adm-msgs__icon" aria-hidden="true">
            <MessageSquareQuote size={18} />
          </span>
          <div>
            <h2 id="adm-tstm-title">
              Testimonials Management
              {rows.length > 0 && (
                <span className="adm-msgs__newpill" data-testid="testimonials-count">
                  {visibleCount} visible · {rows.length} total
                </span>
              )}
            </h2>
            <p>
              Upload real client feedback screenshots (WhatsApp / email / messages). Every screenshot is enhanced
              automatically on upload (low-resolution captures are upscaled up to 2×, lightly sharpened and saved as
              high-quality WebP) and is shown in full — never cropped — in the “What Clients Say” section, in the order
              below. Use Up / Down to reorder.
            </p>
          </div>
        </div>
        <div className="adm-msgs__head-actions">
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={load} disabled={loading || uploading}>
            <RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Refresh
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--primary adm-btn--sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            data-testid="testimonials-add-btn"
          >
            <ImagePlus size={14} /> Add images
          </button>
        </div>
      </div>

      {/* ------------------------------ staging tray ------------------------------ */}
      {idlePending.length > 0 && (
        <div className="adm-tstm__tray" data-testid="testimonials-tray">
          <div className="adm-tstm__tray-head">
            <strong>
              {idlePending.length} image{idlePending.length === 1 ? '' : 's'} ready to upload
            </strong>
            <span>Review the previews, add optional captions, then publish them together.</span>
          </div>
          <div className="adm-tstm__tray-grid">
            {idlePending.map((item) => (
              <article key={item.key} className={`adm-tstm__pending ${item.status === 'error' ? 'is-error' : ''}`}>
                <div className="adm-tstm__pending-media">
                  <img src={item.previewUrl} alt={`Preview of ${item.sourceFile.name}`} />
                  <button
                    type="button"
                    className="adm-tstm__remove"
                    onClick={() => removePending(item.key)}
                    disabled={uploading}
                    aria-label={`Remove ${item.sourceFile.name}`}
                    title="Remove"
                  >
                    <X size={14} />
                  </button>
                  <span className="adm-tstm__fname" title={item.sourceFile.name}>
                    {item.sourceFile.name} · {formatBytes(item.file.size)}
                    {item.enhanceInfo?.enhanced && item.enhanceInfo.originalSize !== item.file.size
                      ? ` (was ${formatBytes(item.enhanceInfo.originalSize)})`
                      : ''}
                  </span>
                  {item.enhancing ? (
                    <span className="adm-tstm__enh is-busy" data-testid="testimonial-enhancing" role="status">
                      <Loader2 size={11} className="adm-spin" aria-hidden="true" /> Enhancing quality…
                    </span>
                  ) : item.enhanceInfo?.enhanced ? (
                    <span className="adm-tstm__enh" data-testid="testimonial-enhanced">
                      <Sparkles size={11} aria-hidden="true" /> Enhanced
                      {scaleLabel(item.enhanceInfo.scale) ? ` ${scaleLabel(item.enhanceInfo.scale)}` : ''} →{' '}
                      {item.enhanceInfo.width}×{item.enhanceInfo.height} · WebP
                    </span>
                  ) : null}
                </div>
                <input
                  type="text"
                  className="adm-input"
                  placeholder="Optional caption…"
                  maxLength={MAX_CAPTION}
                  value={item.caption}
                  onChange={(event) => updatePendingCaption(item.key, event.target.value)}
                  disabled={uploading}
                  aria-label={`Caption for ${item.sourceFile.name}`}
                />
                {item.status === 'uploading' && (
                  <div className="adm-tstm__pbar" role="status" aria-live="polite">
                    <div className="adm-progress__track">
                      <span className="adm-progress__bar" style={{ width: `${item.progress}%` }} />
                    </div>
                    <span>{item.progress}%</span>
                  </div>
                )}
                {item.error && (
                  <p className="adm-tstm__err" role="alert">
                    <AlertTriangle size={13} aria-hidden="true" /> {item.error}
                  </p>
                )}
              </article>
            ))}
          </div>
          <div className="adm-tstm__tray-foot">
            <button type="button" className="adm-btn adm-btn--primary" onClick={uploadPending} disabled={uploading} data-testid="testimonials-upload-btn">
              {uploading ? <Loader2 size={15} className="adm-spin" /> : <UploadCloud size={15} />}
              {uploading ? 'Uploading…' : `Upload & publish ${idlePending.length} image${idlePending.length === 1 ? '' : 's'}`}
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--ghost adm-btn--sm"
              onClick={() => {
                if (uploading) return;
                pendingRef.current.forEach((item) => {
                  removedKeysRef.current.add(item.key);
                  revokeKeyUrls(item.key);
                });
                setPending([]);
              }}
              disabled={uploading}
            >
              Clear all
            </button>
            <span className="adm-footnote">{CAPTION_HINT}</span>
          </div>
        </div>
      )}

      {actionError && (
        <p className="adm-alert adm-alert--error" role="alert" data-testid="testimonials-error">
          <AlertTriangle size={14} aria-hidden="true" /> {actionError}
        </p>
      )}

      {/* --------------------------------- list --------------------------------- */}
      {loading ? (
        <p className="adm-hint adm-hint--pad">
          <Loader2 size={15} className="adm-spin" aria-hidden="true" /> Loading testimonials…
        </p>
      ) : loadError ? (
        <div className="adm-alert adm-alert--error adm-alert--row" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{loadError}</span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={load}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="adm-empty adm-tstm__empty" data-testid="testimonials-empty">
          <span className="adm-empty__icon" aria-hidden="true">
            <MessageSquareQuote size={22} />
          </span>
          <h3>No testimonials yet</h3>
          <p>
            The “What Clients Say” section stays hidden until you add a real screenshot. No placeholder reviews are ever
            shown on the site.
          </p>
          <button type="button" className="adm-btn adm-btn--primary" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            <ImagePlus size={15} /> Add testimonial images
          </button>
        </div>
      ) : (
        <ul className="adm-tstm__list" data-testid="testimonials-list">
          {rows.map((row, index) => {
            const busy = busyId === row.id;
            const captionDraft = captions[row.id] ?? '';
            const captionDirty = (captionDraft || '').trim() !== (row.caption || '');
            return (
              <li key={row.id} className={`adm-tstm__row ${row.is_visible ? '' : 'is-hidden-row'}`} data-testid="testimonial-row" data-id={row.id}>
                <span className="adm-tstm__num" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="adm-tstm__thumb">
                  <img src={resolveMediaUrl(row.image_url)} alt={row.caption || 'Client feedback screenshot'} loading="lazy" decoding="async" />
                </div>
                <div className="adm-tstm__main">
                  <input
                    type="text"
                    className="adm-input"
                    placeholder="Optional caption…"
                    maxLength={MAX_CAPTION}
                    value={captionDraft}
                    onChange={(event) => setCaptions((current) => ({ ...current, [row.id]: event.target.value.slice(0, MAX_CAPTION) }))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        saveCaption(row);
                      }
                    }}
                    disabled={busy}
                    aria-label={`Caption for testimonial ${index + 1}`}
                    data-testid="testimonial-caption-input"
                  />
                  <div className="adm-tstm__meta">
                    <span className={`adm-badge ${row.is_visible ? 'adm-badge--live' : 'adm-badge--draft'}`}>
                      {row.is_visible ? 'Visible on site' : 'Hidden'}
                    </span>
                    <span>{row.image_storage === 'tigris' ? 'Tigris' : 'Supabase Storage'}</span>
                    {captionDirty && (
                      <button
                        type="button"
                        className="adm-btn adm-btn--primary adm-btn--sm"
                        onClick={() => saveCaption(row)}
                        disabled={busy}
                        data-testid="testimonial-save-caption"
                      >
                        {busy ? <Loader2 size={13} className="adm-spin" /> : <Save size={13} />} Save caption
                      </button>
                    )}
                  </div>
                </div>
                <div className="adm-tstm__actions">
                  <button
                    type="button"
                    className="adm-icon-btn"
                    onClick={() => move(index, -1)}
                    disabled={index === 0 || Boolean(busyId) || uploading}
                    aria-label={`Move testimonial ${index + 1} up`}
                    title="Move up"
                    data-testid="testimonial-up"
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    className="adm-icon-btn"
                    onClick={() => move(index, 1)}
                    disabled={index === rows.length - 1 || Boolean(busyId) || uploading}
                    aria-label={`Move testimonial ${index + 1} down`}
                    title="Move down"
                    data-testid="testimonial-down"
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    className={`adm-btn adm-btn--ghost adm-btn--sm ${row.is_visible ? '' : 'is-off'}`}
                    onClick={() => toggleVisible(row)}
                    disabled={busy}
                    aria-pressed={row.is_visible}
                    title={row.is_visible ? 'Hide from the site' : 'Show on the site'}
                    data-testid="testimonial-visibility"
                  >
                    {row.is_visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    <span>{row.is_visible ? 'Visible' : 'Hidden'}</span>
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm"
                    onClick={() => startReplace(row)}
                    disabled={busy}
                    title="Replace image"
                    data-testid="testimonial-replace"
                  >
                    {busy ? <Loader2 size={14} className="adm-spin" /> : <Replace size={14} />}
                    <span>Replace</span>
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--sm adm-btn--danger"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteTarget(row);
                    }}
                    disabled={busy}
                    title="Delete image"
                    data-testid="testimonial-delete"
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="adm-footnote">
        Images upload to {TIGRIS_MODE ? 'Tigris (private bucket, served through the secure media proxy)' : 'Supabase Storage'} and support
        WebP, JPG, PNG or AVIF. Screenshots are enhanced automatically before upload: captures under 2000 px on the long
        side are upscaled up to 2×, lightly sharpened and saved as high-quality WebP so the text stays crisp — the
        public cards show the full screenshot without cropping. Deleting a testimonial removes its stored file only when
        no other testimonial uses the same file.
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/webp,image/jpeg,image/png,image/avif,.webp,.jpg,.jpeg,.png,.avif"
        multiple
        className="adm-sr-only"
        tabIndex={-1}
        onChange={(event) => {
          addFiles(event.target.files);
          event.target.value = '';
        }}
        data-testid="testimonials-file-input"
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/webp,image/jpeg,image/png,image/avif,.webp,.jpg,.jpeg,.png,.avif"
        className="adm-sr-only"
        tabIndex={-1}
        onChange={(event) => {
          replaceImage(event.target.files?.[0]);
          event.target.value = '';
        }}
        data-testid="testimonial-replace-input"
      />

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this testimonial?"
          body="The screenshot is removed from the “What Clients Say” section immediately. Its stored image file is deleted too when nothing else uses it."
          confirmLabel="Delete testimonial"
          busy={deleting}
          error={deleteError}
          onConfirm={confirmDelete}
          onCancel={() => !deleting && setDeleteTarget(null)}
        />
      )}
    </section>
  );
}
