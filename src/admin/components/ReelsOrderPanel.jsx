import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Clapperboard, GripVertical, ImageOff, Loader2, RotateCcw, Save } from 'lucide-react';
import { resolveMediaUrl } from '../../lib/media';
import { reorderProjects } from '../lib/adminApi';

const isInReels = (item) => item.reels_order !== null && item.reels_order !== undefined;
const reelsSorted = (items) =>
  items.filter(isInReels).sort((a, b) => (Number(a.reels_order) || 0) - (Number(b.reels_order) || 0));

/**
 * Selected Reels — dedicated ordering studio.
 *
 * Unlike the quick auto-saving list below, this panel stages changes as a local draft so
 * the admin can drag several reels (or nudge them with Up / Down) and publish the whole
 * order at once with "Save Order". It writes through the existing `reorder_projects` RPC
 * in `reels` mode, which updates the existing `projects.reels_order` column only.
 */
export default function ReelsOrderPanel({ items, loading, onSaved, pushToast }) {
  const savedReels = useMemo(() => reelsSorted(items), [items]);
  const savedKey = savedReels.map((item) => item.id).join('|');

  const [draftIds, setDraftIds] = useState(() => savedReels.map((item) => item.id));
  const [dragId, setDragId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | saving | saved | error
  const [message, setMessage] = useState('');
  const savingRef = useRef(false);
  const statusTimerRef = useRef(0);
  const savedKeyRef = useRef(savedKey);
  savedKeyRef.current = savedKey;

  // Re-sync the draft whenever the persisted order actually changes (first load, save, remote refresh).
  useEffect(() => {
    if (savingRef.current) return;
    setDraftIds(savedReels.map((item) => item.id));
    setDragId(null);
    setDragOverId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the persisted order signature
  }, [savedKey]);

  useEffect(
    () => () => {
      window.clearTimeout(statusTimerRef.current);
    },
    [],
  );

  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  // Draft rows in draft order; if a brand-new reel appears in the data while a draft is staged it is appended.
  const draftRows = useMemo(() => {
    const seen = new Set();
    const rows = [];
    draftIds.forEach((id) => {
      const item = itemById.get(id);
      if (item && isInReels(item) && !seen.has(id)) {
        seen.add(id);
        rows.push(item);
      }
    });
    savedReels.forEach((item) => {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        rows.push(item);
      }
    });
    return rows;
  }, [draftIds, itemById, savedReels]);

  const draftKey = draftRows.map((item) => item.id).join('|');
  const dirty = draftKey !== savedKey;
  const saving = status === 'saving';

  const flashSaved = useCallback(() => {
    window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => {
      setStatus((current) => (current === 'saved' ? 'idle' : current));
      setMessage('');
    }, 6000);
  }, []);

  const markEdited = useCallback(() => {
    window.clearTimeout(statusTimerRef.current);
    setStatus((current) => (current === 'saving' ? current : 'idle'));
    setMessage('');
  }, []);

  const applyDraft = useCallback(
    (ids) => {
      setDraftIds(ids);
      markEdited();
    },
    [markEdited],
  );

  const move = useCallback(
    (index, direction) => {
      if (savingRef.current) return;
      const target = index + direction;
      if (index < 0 || target < 0 || target >= draftRows.length) return;
      const ids = draftRows.map((item) => item.id);
      const [moved] = ids.splice(index, 1);
      ids.splice(target, 0, moved);
      applyDraft(ids);
    },
    [applyDraft, draftRows],
  );

  const handleDragStart = (event, id) => {
    if (savingRef.current) {
      event.preventDefault();
      return;
    }
    setDragId(id);
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', id);
    } catch {
      /* dataTransfer can be locked in some browsers — the id is kept in state */
    }
  };

  // While dragging we only highlight the row under the pointer. The draft is reordered once,
  // on drop, from the pointer position — this stays accurate even when the browser throttles
  // dragover events or the user drags quickly across several rows.
  const handleDragOver = (event, overId) => {
    if (!dragId || savingRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragOverId((current) => (current === overId ? current : overId));
  };

  const handleDrop = (event) => {
    event.preventDefault();
    if (!dragId || savingRef.current) return;
    const ids = draftRows.map((item) => item.id);
    const from = ids.indexOf(dragId);
    if (from < 0) return;

    const listEl = event.currentTarget;
    const rowEls = Array.from(listEl.querySelectorAll('[data-testid="reels-order-row"]'));
    const pointerY = event.clientY;
    // Prefer a row that actually contains the pointer; otherwise use the nearest row boundary
    // (e.g. when the pointer is over list padding).
    let overEl = event.target instanceof Element ? event.target.closest('[data-testid="reels-order-row"]') : null;
    if (!overEl) {
      let bestDistance = Infinity;
      rowEls.forEach((el) => {
        const rect = el.getBoundingClientRect();
        const distance = pointerY < rect.top ? rect.top - pointerY : pointerY > rect.bottom ? pointerY - rect.bottom : 0;
        if (distance < bestDistance) {
          bestDistance = distance;
          overEl = el;
        }
      });
    }
    const overId = overEl?.getAttribute('data-project-id');
    const overIndex = ids.indexOf(overId);
    if (overIndex < 0 || overIndex === from) return; // dropped on itself: nothing to do

    const next = ids.filter((id) => id !== dragId);
    next.splice(overIndex, 0, dragId);
    applyDraft(next);
  };

  const handleDragEnd = () => {
    setDragId(null);
    setDragOverId(null);
  };

  const handleReset = () => {
    if (savingRef.current) return;
    window.clearTimeout(statusTimerRef.current);
    setDraftIds(savedReels.map((item) => item.id));
    setDragId(null);
    setDragOverId(null);
    setStatus('idle');
    setMessage('');
  };

  const handleSave = async () => {
    if (savingRef.current || !dirty) return;
    const ids = draftRows.map((item) => item.id);
    savingRef.current = true;
    window.clearTimeout(statusTimerRef.current);
    setStatus('saving');
    setMessage('');
    setDragId(null);
    setDragOverId(null);
    try {
      await reorderProjects(ids, 'reels');
      // Apply the new reels_order locally right away so the panel and the lists agree instantly.
      onSaved?.(ids);
      savingRef.current = false;
      setStatus('saved');
      setMessage(`Saved. ${ids.length} ${ids.length === 1 ? 'reel is' : 'reels are'} now in this order on the portfolio.`);
      pushToast?.('success', 'Selected Reels order saved', 'The carousel order is now live for every visitor.');
      flashSaved();
    } catch (error) {
      savingRef.current = false;
      const detail = error?.message || 'The new order was not saved.';
      setStatus('error');
      setMessage(detail);
      pushToast?.('error', 'Could not save the reels order', detail);
    }
  };

  const total = draftRows.length;

  return (
    <section className="adm-panel rop" aria-labelledby="rop-title" data-testid="reels-order-panel">
      <header className="rop__head">
        <div className="rop__heading">
          <span className="rop__icon" aria-hidden="true">
            <Clapperboard size={17} />
          </span>
          <div>
            <h2 className="rop__title" id="rop-title">
              Selected Reels order
            </h2>
            <p className="rop__sub">
              Drag a card, or use the arrows, to stage a new order for the <strong>Selected Reels</strong> carousel. Nothing
              changes on the live site until you press <strong>Save Order</strong>.
            </p>
          </div>
        </div>
        <span className={`rop__count ${dirty ? 'is-dirty' : ''}`} data-testid="reels-order-count">
          {total} {total === 1 ? 'reel' : 'reels'}
          {dirty ? ' • unsaved changes' : ''}
        </span>
      </header>

      {loading && !items.length ? (
        <div className="rop__skeleton" aria-busy="true" aria-label="Loading reels">
          {[0, 1, 2].map((key) => (
            <div className="rop__sk-row" key={key}>
              <span className="rop__sk-num" />
              <span className="rop__sk-thumb" />
              <span className="rop__sk-lines">
                <i />
                <i />
              </span>
            </div>
          ))}
        </div>
      ) : total === 0 ? (
        <div className="rop__empty">
          <ImageOff size={22} aria-hidden="true" />
          <div>
            <strong>No reels in the carousel yet</strong>
            <p>Open a project, enable “Show in Selected Reels” and save it — it will appear here for ordering.</p>
          </div>
        </div>
      ) : (
        <>
          <ol
            className={`rop__list ${dragId ? 'is-dragging-list' : ''}`}
            aria-label="Selected Reels order"
            onDragOver={(event) => {
              if (!dragId || savingRef.current) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
            }}
            onDrop={handleDrop}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setDragOverId(null);
            }}
          >
            {draftRows.map((item, index) => {
              const thumb = resolveMediaUrl(item.thumbnail_url || item.poster_url || '');
              const isDragging = dragId === item.id;
              const isOver = dragOverId === item.id && dragId !== item.id;
              const atStart = index === 0;
              const atEnd = index === total - 1;
              return (
                <li
                  key={item.id}
                  className={`rop__row ${isDragging ? 'is-dragging' : ''} ${isOver ? 'is-over' : ''} ${!item.published ? 'is-draft' : ''} ${saving ? 'is-locked' : ''}`}
                  draggable={!saving}
                  onDragStart={(event) => handleDragStart(event, item.id)}
                  onDragOver={(event) => handleDragOver(event, item.id)}
                  onDragEnd={handleDragEnd}
                  data-testid="reels-order-row"
                  data-project-id={item.id}
                  data-position={index + 1}
                >
                  <span className="rop__grip" aria-hidden="true" title="Drag to reorder">
                    <GripVertical size={16} />
                  </span>

                  <span className="rop__num" aria-label={`Position ${index + 1}`} data-testid="reels-order-position">
                    {String(index + 1).padStart(2, '0')}
                  </span>

                  <div className="rop__thumb">
                    {thumb ? (
                      <img src={thumb} alt="" loading="lazy" draggable={false} />
                    ) : (
                      <span className="rop__thumb-empty" aria-hidden="true">
                        <ImageOff size={16} />
                      </span>
                    )}
                    <span className="rop__ratio">{item.orientation === 'landscape' ? '16:9' : '9:16'}</span>
                  </div>

                  <div className="rop__info">
                    <strong className="rop__name">{item.title}</strong>
                    <span className="rop__meta">
                      {item.duration_label || '00:00'}
                      {!item.published && <em className="rop__draft">Draft — hidden until published</em>}
                    </span>
                  </div>

                  <div className="rop__actions">
                    <button
                      type="button"
                      className="adm-btn adm-btn--ghost adm-btn--sm rop__arrow"
                      onClick={() => move(index, -1)}
                      disabled={saving || atStart}
                      aria-label={`Move ${item.title} up`}
                      title="Move up"
                      data-action="up"
                      data-testid="reels-order-up"
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      className="adm-btn adm-btn--ghost adm-btn--sm rop__arrow"
                      onClick={() => move(index, 1)}
                      disabled={saving || atEnd}
                      aria-label={`Move ${item.title} down`}
                      title="Move down"
                      data-action="down"
                      data-testid="reels-order-down"
                    >
                      <ArrowDown size={15} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          <footer className="rop__foot">
            <div className="rop__status-slot" aria-live="polite">
              {status === 'saving' && (
                <span className="rop__status rop__status--saving" data-testid="reels-order-status" data-state="saving">
                  <Loader2 size={15} className="adm-spin" aria-hidden="true" />
                  Saving order…
                </span>
              )}
              {status === 'saved' && (
                <span className="rop__status rop__status--saved" role="status" data-testid="reels-order-status" data-state="saved">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  {message}
                </span>
              )}
              {status === 'error' && (
                <span className="rop__status rop__status--error" role="alert" data-testid="reels-order-status" data-state="error">
                  <AlertCircle size={15} aria-hidden="true" />
                  Could not save the order. {message}
                </span>
              )}
              {status === 'idle' && dirty && (
                <span className="rop__status rop__status--dirty" data-testid="reels-order-status" data-state="dirty">
                  <AlertCircle size={15} aria-hidden="true" />
                  Unsaved changes — press Save Order to publish this order.
                </span>
              )}
              {status === 'idle' && !dirty && (
                <span className="rop__status rop__status--clean" data-testid="reels-order-status" data-state="clean">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  Order is saved and live.
                </span>
              )}
            </div>

            <div className="rop__buttons">
              <button
                type="button"
                className="adm-btn adm-btn--ghost"
                onClick={handleReset}
                disabled={saving || !dirty}
                title={dirty ? 'Discard the draft and restore the saved order' : 'Nothing to reset'}
                data-testid="reels-order-reset"
              >
                <RotateCcw size={15} aria-hidden="true" /> Reset Order
              </button>
              <button
                type="button"
                className="adm-btn adm-btn--primary"
                onClick={handleSave}
                disabled={saving || !dirty}
                aria-busy={saving}
                data-testid="reels-order-save"
              >
                {saving ? <Loader2 size={15} className="adm-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                {saving ? 'Saving…' : 'Save Order'}
              </button>
            </div>
          </footer>
        </>
      )}
    </section>
  );
}
