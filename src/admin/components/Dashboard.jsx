import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  Clapperboard,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  ImageOff,
  Layers,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORIES, CATEGORY_LABELS } from '../../data/projects';
import { resolveMediaUrl } from '../../lib/media';
import { supabase } from '../../lib/supabase';
import { deleteProjectRow, listAllProjects, reorderProjects, updateProjectRow } from '../lib/adminApi';
import { deleteContactMessage, listContactMessages, playNotificationSound, setContactMessageRead } from '../lib/messages';
import { TIGRIS_MODE } from '../lib/provider';
import { removeMediaObject } from '../lib/storage';
import { formatBytes } from '../lib/upload';
import ProjectEditor from './ProjectEditor';
import StoragePanel from './StoragePanel';
import HeroVideoPanel from './HeroVideoPanel';
import ShowreelPanel from './ShowreelPanel';
import TestimonialsPanel from './TestimonialsPanel';
import MessagesPanel from './MessagesPanel';
import ReelsOrderPanel from './ReelsOrderPanel';
import ConfirmDialog from './ConfirmDialog';
import Toasts from './Toasts';

const MESSAGES_POLL_MS = 20000;
const SOUND_PREF_KEY = 'oy-admin-message-sound';

const CATEGORY_OPTIONS = CATEGORIES.filter((category) => category.id !== 'all');
const BASE = import.meta.env.BASE_URL || '/';

const isInReels = (item) => item.reels_order !== null && item.reels_order !== undefined;

const portfolioSorted = (items) =>
  [...items].sort(
    (a, b) =>
      (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) ||
      String(a.created_at || '').localeCompare(String(b.created_at || '')),
  );

const reelsSorted = (items) => items.filter(isInReels).sort((a, b) => a.reels_order - b.reels_order);

const modeSorted = (items, mode) => (mode === 'reels' ? reelsSorted(items) : portfolioSorted(items));

/** Rewrite sort_order (portfolio) or reels_order (reels) so it matches the given id order. */
function applyOrder(items, ids, mode) {
  if (mode === 'reels') {
    const rank = new Map(ids.map((id, index) => [id, index + 1]));
    return items.map((item) => (rank.has(item.id) ? { ...item, reels_order: rank.get(item.id) } : item));
  }
  const rank = new Map(ids.map((id, index) => [id, (index + 1) * 10]));
  return items.map((item) => (rank.has(item.id) ? { ...item, sort_order: rank.get(item.id) } : item));
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function Dashboard({ user, onSignOut }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [orderMode, setOrderMode] = useState('portfolio');

  const [editor, setEditor] = useState(null); // { project: row | null }
  const [deleting, setDeleting] = useState(null); // row | null
  const [deleteError, setDeleteError] = useState('');
  const [busyIds, setBusyIds] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [signingOut, setSigningOut] = useState(false);
  const [storageRefresh, setStorageRefresh] = useState(0);

  const [dragId, setDragId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);

  // Customer messages inbox (private — RLS only lets admins read contact_messages).
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [messagesError, setMessagesError] = useState('');
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return window.localStorage.getItem(SOUND_PREF_KEY) !== 'off';
    } catch {
      return true;
    }
  });

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const messagesLoadedRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const mountedRef = useRef(true);
  const dragSnapshotRef = useRef(null);
  const toastIdRef = useRef(0);

  /* ----------------------------- toasts ----------------------------- */
  const pushToast = useCallback((type, title, detail = '') => {
    const id = ++toastIdRef.current;
    setToasts((list) => [...list.slice(-2), { id, type, title, detail }]);
    window.setTimeout(() => setToasts((list) => list.filter((toast) => toast.id !== id)), type === 'error' ? 8000 : 4800);
  }, []);
  const dismissToast = useCallback((id) => setToasts((list) => list.filter((toast) => toast.id !== id)), []);

  /* -------------------------- customer messages --------------------- */
  // Loads newest-first messages, and when a poll / Realtime event brings a message that was not
  // in the previous list it shows a toast and (if enabled) plays a short beep.
  const loadMessages = useCallback(
    async (silent = false) => {
      if (!silent) setMessagesLoading(true);
      try {
        const rows = await listContactMessages();
        if (!mountedRef.current) return;
        if (messagesLoadedRef.current) {
          const seen = new Set(messagesRef.current.map((message) => message.id));
          const fresh = rows.filter((message) => !seen.has(message.id) && !message.is_read);
          if (fresh.length) {
            const newest = fresh[0];
            pushToast(
              'info',
              fresh.length === 1 ? 'New customer message' : `${fresh.length} new customer messages`,
              `${newest.name || 'A visitor'}${newest.subject ? ` — ${newest.subject}` : ''}`,
            );
            if (soundEnabledRef.current) playNotificationSound();
          }
        }
        messagesRef.current = rows;
        messagesLoadedRef.current = true;
        setMessages(rows);
        setMessagesError('');
      } catch (error) {
        if (mountedRef.current) setMessagesError(error?.message || 'Could not load customer messages.');
      } finally {
        if (mountedRef.current) setMessagesLoading(false);
      }
    },
    [pushToast],
  );

  const handleToggleSound = useCallback((next) => {
    const enabled = Boolean(next);
    setSoundEnabled(enabled);
    soundEnabledRef.current = enabled;
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'on' : 'off');
    } catch {
      /* preference is best effort */
    }
    if (enabled) playNotificationSound();
  }, []);

  const handleRefreshMessages = useCallback(() => loadMessages(true), [loadMessages]);

  const handleMarkRead = useCallback(
    async (id, isRead) => {
      const snapshot = messagesRef.current;
      const optimistic = snapshot.map((message) => (message.id === id ? { ...message, is_read: Boolean(isRead) } : message));
      messagesRef.current = optimistic;
      setMessages(optimistic);
      try {
        const saved = await setContactMessageRead(id, isRead);
        const next = messagesRef.current.map((message) =>
          message.id === id ? { ...message, ...(saved || {}), is_read: saved?.is_read ?? Boolean(isRead) } : message,
        );
        messagesRef.current = next;
        setMessages(next);
      } catch (error) {
        messagesRef.current = snapshot;
        setMessages(snapshot);
        pushToast('error', 'Could not update the message', error?.message || '');
        throw error;
      }
    },
    [pushToast],
  );

  const handleDeleteMessage = useCallback(
    async (id) => {
      try {
        await deleteContactMessage(id);
        const next = messagesRef.current.filter((message) => message.id !== id);
        messagesRef.current = next;
        setMessages(next);
      } catch (error) {
        pushToast('error', 'Could not delete the message', error?.message || '');
        throw error;
      }
    },
    [pushToast],
  );

  const unreadCount = useMemo(() => messages.filter((message) => !message.is_read).length, [messages]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // Realtime gives instant notifications; the 20 s poll is the fallback when the websocket is
  // blocked or reconnecting (and also refreshes when the tab becomes visible again).
  useEffect(() => {
    let channel = null;
    try {
      channel = supabase
        .channel('admin-contact-messages')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_messages' }, () => {
          loadMessages(true);
        })
        .subscribe((status) => {
          if (mountedRef.current) setRealtimeConnected(status === 'SUBSCRIBED');
        });
    } catch {
      if (mountedRef.current) setRealtimeConnected(false);
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadMessages(true);
    }, MESSAGES_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadMessages(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      try {
        supabase.removeChannel(channel);
      } catch {
        /* noop */
      }
    };
  }, [loadMessages]);

  /* ------------------------------ loading --------------------------- */
  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError('');
    }
    try {
      const rows = await listAllProjects();
      itemsRef.current = rows;
      setItems(rows);
      setLoadError('');
    } catch (error) {
      setLoadError(error?.message || 'Could not load projects.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /* ------------------------------ derived --------------------------- */
  const stats = useMemo(
    () => ({
      total: items.length,
      published: items.filter((item) => item.published).length,
      drafts: items.filter((item) => !item.published).length,
      featured: items.filter((item) => item.featured).length,
      reels: items.filter(isInReels).length,
    }),
    [items],
  );

  const modeList = useMemo(() => modeSorted(items, orderMode), [items, orderMode]);

  const positionById = useMemo(() => {
    const map = new Map();
    modeList.forEach((item, index) => map.set(item.id, index));
    return map;
  }, [modeList]);

  const isFiltered = query.trim() !== '' || category !== 'all' || status !== 'all';

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return modeList.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (status === 'published' && !item.published) return false;
      if (status === 'draft' && item.published) return false;
      if (needle) {
        const haystack = `${item.title} ${item.description || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [modeList, query, category, status]);

  const canReorder = !isFiltered && modeList.length > 1;

  const clearFilters = () => {
    setQuery('');
    setCategory('all');
    setStatus('all');
  };

  /* ----------------------------- reorder ---------------------------- */
  const persistOrder = useCallback(
    async (ids, mode, snapshot) => {
      try {
        await reorderProjects(ids, mode);
      } catch (error) {
        itemsRef.current = snapshot;
        setItems(snapshot);
        pushToast('error', 'Could not save the new order', error?.message || '');
      }
    },
    [pushToast],
  );

  const moveBy = useCallback(
    (id, direction) => {
      if (!canReorder) return;
      const list = modeSorted(itemsRef.current, orderMode);
      const index = list.findIndex((item) => item.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= list.length) return;
      const next = [...list];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      const ids = next.map((item) => item.id);
      const snapshot = itemsRef.current;
      const updated = applyOrder(snapshot, ids, orderMode);
      itemsRef.current = updated;
      setItems(updated);
      persistOrder(ids, orderMode, snapshot);
    },
    [canReorder, orderMode, persistOrder],
  );

  const handleDragStart = (event, id) => {
    if (!canReorder) {
      event.preventDefault();
      return;
    }
    dragSnapshotRef.current = itemsRef.current;
    setDragId(id);
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', id);
    } catch {
      /* some browsers restrict setData during dragstart — the id is kept in state */
    }
  };

  const handleDragOverRow = (event, overId) => {
    if (!dragId || !canReorder) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (overId === dragId) return;
    setDragOverId(overId);
    const list = modeSorted(itemsRef.current, orderMode);
    const from = list.findIndex((item) => item.id === dragId);
    const to = list.findIndex((item) => item.id === overId);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    const updated = applyOrder(itemsRef.current, next.map((item) => item.id), orderMode);
    itemsRef.current = updated;
    setItems(updated);
  };

  const handleDragEnd = () => {
    if (!dragId) return;
    const snapshot = dragSnapshotRef.current;
    const ids = modeSorted(itemsRef.current, orderMode).map((item) => item.id);
    setDragId(null);
    setDragOverId(null);
    dragSnapshotRef.current = null;
    if (!snapshot) return;
    const before = modeSorted(snapshot, orderMode).map((item) => item.id).join('|');
    if (before === ids.join('|')) return; // dropped in the same place
    persistOrder(ids, orderMode, snapshot);
  };

  /* --------------------- dedicated reels order panel ---------------- */
  // Called after the Selected Reels panel saves a new order through reorder_projects(ids, 'reels').
  // It mirrors the persisted reels_order values locally so every list in the dashboard updates at once.
  const handleReelsOrderSaved = useCallback((ids) => {
    const rank = new Map(ids.map((id, index) => [id, index + 1]));
    const next = itemsRef.current.map((item) => (rank.has(item.id) ? { ...item, reels_order: rank.get(item.id) } : item));
    itemsRef.current = next;
    setItems(next);
  }, []);

  /* --------------------------- quick actions ------------------------ */
  const patchItem = useCallback(
    async (id, patch, successTitle) => {
      const snapshot = itemsRef.current;
      const optimistic = snapshot.map((item) => (item.id === id ? { ...item, ...patch } : item));
      itemsRef.current = optimistic;
      setItems(optimistic);
      setBusyIds((list) => [...list, id]);
      try {
        const saved = await updateProjectRow(id, patch);
        const next = itemsRef.current.map((item) => (item.id === id ? saved : item));
        itemsRef.current = next;
        setItems(next);
        if (successTitle) pushToast('success', successTitle);
      } catch (error) {
        itemsRef.current = snapshot;
        setItems(snapshot);
        pushToast('error', 'Update failed', error?.message || 'The change was not saved.');
      } finally {
        setBusyIds((list) => list.filter((entry) => entry !== id));
      }
    },
    [pushToast],
  );

  const toggleFeatured = (item) =>
    patchItem(
      item.id,
      { featured: !item.featured },
      item.featured ? `“${item.title}” is no longer featured` : `“${item.title}” is now featured`,
    );

  const togglePublished = (item) =>
    patchItem(
      item.id,
      { published: !item.published },
      item.published
        ? `Moved to drafts — “${item.title}” is hidden from the portfolio`
        : `Published — “${item.title}” is now live on the portfolio`,
    );

  /* ------------------------------ editor ---------------------------- */
  const handleSaved = useCallback(
    (row, { isEdit, compressed } = {}) => {
      const exists = itemsRef.current.some((item) => item.id === row.id);
      const next = exists
        ? itemsRef.current.map((item) => (item.id === row.id ? row : item))
        : [...itemsRef.current, row];
      itemsRef.current = next;
      setItems(next);
      setEditor(null);
      setStorageRefresh((value) => value + 1);
      const compressedNote = compressed
        ? ` Compressed from ${formatBytes(compressed.originalSize)} to ${formatBytes(compressed.size)} before upload.`
        : '';
      if (!isEdit) {
        if (row.published) {
          pushToast(
            'success',
            row.reels_order !== null && row.reels_order !== undefined ? 'Project published to Selected Work + Selected Reels' : 'Project published',
            `“${row.title}” now appears automatically on the portfolio.${compressedNote}`,
          );
        } else {
          pushToast('success', 'Draft saved', `“${row.title}” is hidden until you publish it.${compressedNote}`);
        }
      } else {
        pushToast(
          'success',
          row.published ? 'Changes saved' : 'Draft updated',
          `“${row.title}” was updated.${compressedNote}`,
        );
      }
    },
    [pushToast],
  );

  /* ------------------------------ delete ---------------------------- */
  const confirmDelete = async () => {
    const item = deleting;
    if (!item) return;
    setDeleteError('');
    try {
      await deleteProjectRow(item.id);
      // Delete each stored file from whichever provider holds it (Tigris via tigris-api, or the
      // legacy Supabase buckets for old projects). Bundled media has no path and is skipped.
      const jobs = [];
      if (item.video_path) jobs.push(removeMediaObject(item.video_storage || 'supabase', 'video', item.video_path));
      if (item.thumbnail_path) {
        jobs.push(removeMediaObject(item.thumbnail_storage || 'supabase', 'thumbnail', item.thumbnail_path));
      }
      await Promise.allSettled(jobs);
      const next = itemsRef.current.filter((entry) => entry.id !== item.id);
      itemsRef.current = next;
      setItems(next);
      setDeleting(null);
      setStorageRefresh((value) => value + 1);
      pushToast('success', 'Project deleted', `“${item.title}” was removed from the portfolio.`);
    } catch (error) {
      setDeleteError(error?.message || 'Could not delete the project.');
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  /* ------------------------------- view ----------------------------- */
  const dateLabel = (item) => formatDate(item.created_at);

  return (
    <div className="adm-shell">
      <header className="adm-topbar">
        <div className="adm-topbar__inner">
          <a className="adm-brand" href={BASE}>
            <span className="adm-brand__mark">
              OY<span>.</span>
            </span>
            <span className="adm-brand__text">
              <strong>OMAR YASSER</strong>
              <small>ADMIN STUDIO</small>
            </span>
          </a>

          <div className="adm-topbar__actions">
            <button
              type="button"
              className={`adm-btn adm-btn--ghost adm-btn--sm adm-topbar__msgs ${unreadCount > 0 ? 'has-unread' : ''}`}
              onClick={() => document.getElementById('adm-messages')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              aria-label={unreadCount > 0 ? `Customer messages, ${unreadCount} unread` : 'Customer messages'}
              title={unreadCount > 0 ? `${unreadCount} unread customer message${unreadCount === 1 ? '' : 's'}` : 'Customer messages'}
              data-testid="topbar-messages"
            >
              <Bell size={14} />
              <span>Messages</span>
              {unreadCount > 0 && (
                <span className="adm-topbar__badge" data-testid="topbar-unread-badge">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
            <a className="adm-btn adm-btn--ghost adm-btn--sm" href={BASE} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} /> <span>View site</span>
            </a>
            <span className="adm-user" title={user?.email || ''}>
              <span className="adm-user__dot" aria-hidden="true" />
              <span className="adm-user__email">{user?.email || 'Admin'}</span>
            </span>
            <button
              type="button"
              className="adm-btn adm-btn--ghost adm-btn--sm"
              onClick={handleSignOut}
              disabled={signingOut}
              aria-label="Sign out"
            >
              <LogOut size={14} /> <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="adm-main">
        <section className="adm-hero">
          <div className="adm-hero__text">
            <p className="adm-eyebrow">
              <span>Admin</span> Content studio
            </p>
            <h1 className="adm-title">
              MANAGE YOUR <em className="adm-serif gradient-text">work.</em>
            </h1>
            <p className="adm-sub">
              Upload videos, edit projects, choose what is featured and published. Publish a project and it appears on
              the portfolio automatically — no rebuild or redeploy needed.
            </p>
          </div>
          <div className="adm-hero__actions">
            <button type="button" className="adm-btn adm-btn--ghost" onClick={() => load(true)} disabled={loading}>
              <RefreshCw size={15} className={loading ? 'adm-spin' : ''} /> Refresh
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary adm-btn--lg"
              onClick={() => setEditor({ project: null })}
              data-testid="new-project"
            >
              <Plus size={17} /> New project
            </button>
          </div>
        </section>

        <section className="adm-stats" aria-label="Portfolio statistics">
          <article className="adm-stat">
            <span className="adm-stat__icon" aria-hidden="true">
              <Layers size={17} />
            </span>
            <strong>{String(stats.total).padStart(2, '0')}</strong>
            <span>Total projects</span>
          </article>
          <article className="adm-stat adm-stat--live">
            <span className="adm-stat__icon" aria-hidden="true">
              <Eye size={17} />
            </span>
            <strong>{String(stats.published).padStart(2, '0')}</strong>
            <span>Published</span>
          </article>
          <article className="adm-stat">
            <span className="adm-stat__icon" aria-hidden="true">
              <EyeOff size={17} />
            </span>
            <strong>{String(stats.drafts).padStart(2, '0')}</strong>
            <span>Drafts</span>
          </article>
          <article className="adm-stat">
            <span className="adm-stat__icon" aria-hidden="true">
              <Star size={17} />
            </span>
            <strong>{String(stats.featured).padStart(2, '0')}</strong>
            <span>Featured</span>
          </article>
          <article className="adm-stat">
            <span className="adm-stat__icon" aria-hidden="true">
              <Clapperboard size={17} />
            </span>
            <strong>{String(stats.reels).padStart(2, '0')}</strong>
            <span>In reels carousel</span>
          </article>
        </section>

        <MessagesPanel
          messages={messages}
          loading={messagesLoading}
          error={messagesError}
          unreadCount={unreadCount}
          realtimeConnected={realtimeConnected}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          onRefresh={handleRefreshMessages}
          onMarkRead={handleMarkRead}
          onDelete={handleDeleteMessage}
          pushToast={pushToast}
        />

        <StoragePanel
          items={items}
          refreshKey={storageRefresh}
          onOpenProject={(project) => setEditor({ project })}
          onProjectsChanged={() => load(true)}
          pushToast={pushToast}
        />

        <HeroVideoPanel pushToast={pushToast} />

        <ShowreelPanel pushToast={pushToast} />

        <TestimonialsPanel pushToast={pushToast} />

        <ReelsOrderPanel
          items={items}
          loading={loading}
          onSaved={handleReelsOrderSaved}
          pushToast={pushToast}
        />

        {loadError && (
          <div className="adm-alert adm-alert--error adm-alert--row" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{loadError}</span>
            <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => load()}>
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        )}

        <section className="adm-panel" aria-label="Projects">
          <div className="adm-toolbar">
            <div className="adm-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                placeholder="Search by title, description or tag…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search projects"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="adm-toolbar__selects">
              <select
                className="adm-input adm-select adm-select--compact"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                aria-label="Filter by category"
              >
                <option value="all">All categories</option>
                {CATEGORY_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>

              <select
                className="adm-input adm-select adm-select--compact"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                aria-label="Filter by status"
              >
                <option value="all">All statuses</option>
                <option value="published">Published</option>
                <option value="draft">Drafts</option>
              </select>
            </div>

            <div className="adm-seg adm-seg--order" role="group" aria-label="Ordering mode">
              <button
                type="button"
                className={`adm-seg__btn ${orderMode === 'portfolio' ? 'is-active' : ''}`}
                onClick={() => setOrderMode('portfolio')}
                aria-pressed={orderMode === 'portfolio'}
                data-testid="order-portfolio"
              >
                Portfolio order
              </button>
              <button
                type="button"
                className={`adm-seg__btn ${orderMode === 'reels' ? 'is-active' : ''}`}
                onClick={() => setOrderMode('reels')}
                aria-pressed={orderMode === 'reels'}
                data-testid="order-reels"
              >
                Reels carousel order
              </button>
            </div>
          </div>

          {orderMode === 'reels' && (
            <p className="adm-hint adm-hint--pad">
              Quick list: these are the {stats.reels} {stats.reels === 1 ? 'project' : 'projects'} placed in the Selected Reels
              carousel. Drag or use the arrows here to reorder — this list saves changes automatically. For staged changes with
              Save / Reset, use the Selected Reels order panel above.
            </p>
          )}
          {isFiltered && !loading && visible.length > 1 && (
            <p className="adm-hint adm-hint--pad">
              Search and filters are active — clear them to drag projects into a new order.
            </p>
          )}

          {loading && !items.length ? (
            <div className="adm-skeleton" aria-busy="true" aria-label="Loading projects">
              {[0, 1, 2, 3].map((key) => (
                <div className="adm-skeleton__row" key={key}>
                  <span className="adm-skeleton__thumb" />
                  <span className="adm-skeleton__lines">
                    <i />
                    <i />
                  </span>
                </div>
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="adm-empty">
              <span className="adm-empty__icon" aria-hidden="true">
                <Clapperboard size={26} />
              </span>
              <h2>{items.length === 0 ? 'No projects yet' : 'Nothing matches these filters'}</h2>
              <p>
                {items.length === 0
                  ? 'Upload your first video, add a title and category, and publish it to the portfolio.'
                  : 'Try a different search, category or status — or clear the filters to see everything.'}
              </p>
              {items.length === 0 ? (
                <button type="button" className="adm-btn adm-btn--primary" onClick={() => setEditor({ project: null })}>
                  <Plus size={16} /> New project
                </button>
              ) : (
                <button type="button" className="adm-btn adm-btn--ghost" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <ol className="adm-list" aria-label={orderMode === 'reels' ? 'Reels carousel order' : 'Portfolio order'}>
              {visible.map((item, index) => {
                const position = positionById.get(item.id) ?? index;
                const isBusy = busyIds.includes(item.id);
                const thumb = resolveMediaUrl(item.thumbnail_url || item.poster_url || '');
                const isDragging = dragId === item.id;
                const isOver = dragOverId === item.id && dragId !== item.id;
                return (
                  <li
                    key={item.id}
                    className={`adm-row ${isDragging ? 'is-dragging' : ''} ${isOver ? 'is-over' : ''} ${!item.published ? 'is-draft' : ''}`}
                    draggable={canReorder}
                    onDragStart={(event) => handleDragStart(event, item.id)}
                    onDragOver={(event) => handleDragOverRow(event, item.id)}
                    onDragEnd={handleDragEnd}
                    onDrop={(event) => event.preventDefault()}
                    data-project-id={item.id}
                  >
                    <span
                      className={`adm-row__grip ${canReorder ? '' : 'is-disabled'}`}
                      aria-hidden="true"
                      title={canReorder ? 'Drag to reorder' : 'Clear filters to reorder'}
                    >
                      <GripVertical size={16} />
                    </span>

                    <span className="adm-row__num" aria-hidden="true">
                      {String(position + 1).padStart(2, '0')}
                    </span>

                    <div className="adm-row__thumb">
                      {thumb ? (
                        <img src={thumb} alt="" loading="lazy" draggable={false} />
                      ) : (
                        <span className="adm-row__thumb-empty" aria-hidden="true">
                          <ImageOff size={18} />
                        </span>
                      )}
                      <span className={`adm-row__ratio adm-row__ratio--${item.orientation === 'landscape' ? 'landscape' : 'portrait'}`}>
                        {item.orientation === 'landscape' ? '16:9' : '9:16'}
                      </span>
                    </div>

                    <div className="adm-row__info">
                      <div className="adm-row__titleline">
                        <h3 className="adm-row__title">{item.title}</h3>
                        <span className={`adm-badge ${item.published ? 'adm-badge--live' : 'adm-badge--draft'}`}>
                          {item.published ? 'Published' : 'Draft'}
                        </span>
                        {item.featured && (
                          <span className="adm-badge adm-badge--star">
                            <Star size={10} fill="currentColor" strokeWidth={0} /> Featured
                          </span>
                        )}
                      </div>
                      <p className="adm-row__meta">
                        <span>{CATEGORY_LABELS[item.category] || item.category}</span>
                        <i aria-hidden="true" />
                        <span>{item.duration_label || '00:00'}</span>
                        {isInReels(item) && (
                          <>
                            <i aria-hidden="true" />
                            <span>Reels #{item.reels_order}</span>
                          </>
                        )}
                        {dateLabel(item) && (
                          <>
                            <i aria-hidden="true" />
                            <span>{dateLabel(item)}</span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="adm-row__actions">
                      <button
                        type="button"
                        className={`adm-act ${item.featured ? 'is-on' : ''}`}
                        onClick={() => toggleFeatured(item)}
                        disabled={isBusy}
                        aria-pressed={item.featured}
                        aria-label={item.featured ? `Unfeature ${item.title}` : `Feature ${item.title}`}
                        title={item.featured ? 'Unfeature' : 'Feature'}
                        data-action="feature"
                      >
                        <Star size={16} fill={item.featured ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        className={`adm-act ${item.published ? 'is-live' : ''}`}
                        onClick={() => togglePublished(item)}
                        disabled={isBusy}
                        aria-pressed={item.published}
                        aria-label={item.published ? `Move ${item.title} to drafts` : `Publish ${item.title}`}
                        title={item.published ? 'Unpublish (move to drafts)' : 'Publish'}
                        data-action="publish"
                      >
                        {item.published ? <Eye size={16} /> : <EyeOff size={16} />}
                      </button>
                      <span className="adm-row__sep" aria-hidden="true" />
                      <button
                        type="button"
                        className="adm-act"
                        onClick={() => moveBy(item.id, -1)}
                        disabled={!canReorder || position === 0}
                        aria-label={`Move ${item.title} up`}
                        title="Move up"
                        data-action="up"
                      >
                        <ArrowUp size={16} />
                      </button>
                      <button
                        type="button"
                        className="adm-act"
                        onClick={() => moveBy(item.id, 1)}
                        disabled={!canReorder || position >= modeList.length - 1}
                        aria-label={`Move ${item.title} down`}
                        title="Move down"
                        data-action="down"
                      >
                        <ArrowDown size={16} />
                      </button>
                      <span className="adm-row__sep" aria-hidden="true" />
                      <button
                        type="button"
                        className="adm-act"
                        onClick={() => setEditor({ project: item })}
                        aria-label={`Edit ${item.title}`}
                        title="Edit"
                        data-action="edit"
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className="adm-act adm-act--danger"
                        onClick={() => {
                          setDeleteError('');
                          setDeleting(item);
                        }}
                        aria-label={`Delete ${item.title}`}
                        title="Delete"
                        data-action="delete"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <p className="adm-footnote">
          Projects and customer messages are stored in Supabase (Postgres, with row-level security). Videos and thumbnails
          are stored in {TIGRIS_MODE ? 'Tigris' : 'Supabase Storage'} — legacy files stay where they are until you migrate
          them from the Storage panel. The public portfolio reads the published rows directly, so every change here is live
          on the next page load.
        </p>
      </main>

      {editor && (
        <ProjectEditor
          key={editor.project?.id || 'new'}
          project={editor.project}
          items={items}
          onClose={() => setEditor(null)}
          onSaved={handleSaved}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.title}”?`}
          body={`This permanently removes the project from the portfolio and deletes its uploaded video and thumbnail from ${TIGRIS_MODE ? 'Tigris (and Supabase Storage for any older files)' : 'Storage'}. This cannot be undone.`}
          confirmLabel="Delete project"
          error={deleteError}
          onConfirm={confirmDelete}
          onCancel={() => {
            if (!deleteError) setDeleting(null);
          }}
        />
      )}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
