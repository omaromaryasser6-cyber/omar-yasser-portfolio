import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCheck,
  Inbox,
  Mail,
  MailOpen,
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { formatMessageDate, messageExcerpt } from '../lib/messages';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'read', label: 'Read' },
];

const senderInitial = (name = '') => {
  const clean = String(name).trim();
  return (clean[0] || '?').toUpperCase();
};

/**
 * "Customer messages" panel — private admin inbox for the public contact form.
 *
 * Data + Realtime + polling live in Dashboard so the topbar badge, toast notifications
 * and this list always agree. This component only handles search, filtering, opening,
 * read/unread toggling and deletion.
 */
export default function MessagesPanel({
  messages = [],
  loading = false,
  error = '',
  unreadCount = 0,
  realtimeConnected = false,
  soundEnabled = false,
  onToggleSound,
  onRefresh,
  onMarkRead,
  onDelete,
  pushToast,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [markingId, setMarkingId] = useState('');

  const unread = useMemo(() => messages.filter((message) => !message.is_read).length, [messages]);
  const readCount = messages.length - unread;

  const counts = useMemo(
    () => ({ all: messages.length, unread, read: readCount }),
    [messages.length, unread, readCount],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return messages.filter((message) => {
      if (filter === 'unread' && message.is_read) return false;
      if (filter === 'read' && !message.is_read) return false;
      if (!needle) return true;
      const haystack = `${message.name || ''} ${message.email || ''} ${message.subject || ''} ${message.message || ''}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [messages, query, filter]);

  const selected = useMemo(() => messages.find((message) => message.id === selectedId) || null, [messages, selectedId]);

  // If the open message is deleted (here or by another admin session), close the reader.
  useEffect(() => {
    if (selectedId && !selected && !loading) setSelectedId(null);
  }, [selectedId, selected, loading]);

  useEffect(() => {
    if (!selected) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [selected]);

  const clearFilters = () => {
    setQuery('');
    setFilter('all');
  };

  const openMessage = async (message) => {
    setSelectedId(message.id);
    if (!message.is_read) {
      // Opening a new message marks it as read immediately (also reflected in the topbar badge).
      setMarkingId(message.id);
      try {
        await onMarkRead?.(message.id, true);
      } catch {
        /* Dashboard already shows the error toast; the reader stays usable. */
      } finally {
        setMarkingId('');
      }
    }
  };

  const toggleRead = async (message) => {
    setMarkingId(message.id);
    try {
      await onMarkRead?.(message.id, !message.is_read);
    } catch {
      /* toast handled by Dashboard */
    } finally {
      setMarkingId('');
    }
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    if (!target) return;
    setDeleteError('');
    setBusyId(target.id);
    try {
      await onDelete?.(target.id);
      setDeleteTarget(null);
      if (selectedId === target.id) setSelectedId(null);
      pushToast?.('success', 'Message deleted', `The message from ${target.name || 'a visitor'} was removed.`);
    } catch (err) {
      setDeleteError(err?.message || 'Could not delete the message.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="adm-panel adm-msgs" id="adm-messages" aria-labelledby="adm-msgs-title" data-testid="messages-panel">
      <div className="adm-msgs__head">
        <div className="adm-msgs__heading">
          <span className="adm-msgs__icon" aria-hidden="true">
            <MessageSquare size={18} />
          </span>
          <div>
            <h2 id="adm-msgs-title">
              Customer messages
              {unread > 0 && (
                <span className="adm-msgs__newpill" data-testid="messages-unread-count">
                  {unread} unread
                </span>
              )}
            </h2>
            <p>
              Private enquiries from the “تواصل معي” contact form. New messages appear automatically —{' '}
              {realtimeConnected ? 'Realtime is connected with a 20s polling backup.' : 'polling every 20s (Realtime is reconnecting).'}
            </p>
          </div>
        </div>
        <div className="adm-msgs__head-actions">
          <button
            type="button"
            className={`adm-btn adm-btn--ghost adm-btn--sm adm-msgs__sound ${soundEnabled ? 'is-on' : ''}`}
            onClick={() => onToggleSound?.(!soundEnabled)}
            aria-pressed={soundEnabled}
            title={soundEnabled ? 'Notification sound is on' : 'Notification sound is off'}
            data-testid="messages-sound-toggle"
          >
            {soundEnabled ? <Bell size={14} /> : <BellOff size={14} />}
            <span>Sound {soundEnabled ? 'on' : 'off'}</span>
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--ghost adm-btn--sm"
            onClick={() => onRefresh?.()}
            disabled={loading}
            data-testid="messages-refresh"
          >
            <RefreshCw size={14} className={loading ? 'adm-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <div className="adm-msgs__toolbar">
        <div className="adm-search adm-msgs__search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search by name, email, subject or message…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search customer messages"
            data-testid="messages-search"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="adm-seg adm-msgs__filter" role="group" aria-label="Filter messages" data-testid="messages-filter">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`adm-seg__btn ${filter === item.id ? 'is-active' : ''}`}
              onClick={() => setFilter(item.id)}
              aria-pressed={filter === item.id}
              data-filter={item.id}
            >
              {item.label} <span className="adm-msgs__count">{counts[item.id]}</span>
            </button>
          ))}
        </div>
      </div>

      {error && messages.length > 0 && (
        <p className="adm-hint adm-hint--warn adm-msgs__warn" role="status">
          <AlertTriangle size={13} aria-hidden="true" /> Showing the last loaded messages — refresh failed: {error}
        </p>
      )}

      {loading && messages.length === 0 ? (
        <div className="adm-skeleton" aria-busy="true" aria-label="Loading customer messages">
          {[0, 1].map((key) => (
            <div className="adm-skeleton__row" key={key}>
              <span className="adm-skeleton__thumb" />
              <span className="adm-skeleton__lines">
                <i />
                <i />
              </span>
            </div>
          ))}
        </div>
      ) : messages.length === 0 && error ? (
        <div className="adm-alert adm-alert--error adm-alert--row" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => onRefresh?.()}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : messages.length === 0 ? (
        <div className="adm-empty adm-msgs__empty" data-testid="messages-empty">
          <span className="adm-empty__icon" aria-hidden="true">
            <Inbox size={26} />
          </span>
          <h3>No customer messages yet</h3>
          <p>When a visitor sends the contact form on the portfolio, their message appears here automatically — nothing is shown publicly.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="adm-empty adm-msgs__empty" data-testid="messages-empty-filtered">
          <span className="adm-empty__icon" aria-hidden="true">
            <Search size={24} />
          </span>
          <h3>{filter === 'unread' && !query ? 'No unread messages' : 'Nothing matches these filters'}</h3>
          <p>
            {filter === 'unread' && !query
              ? 'You are all caught up — every customer message has been read.'
              : 'Try a different search or filter to find the message you are looking for.'}
          </p>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      ) : (
        <ul className="adm-msg-list" aria-label="Customer messages, newest first">
          {filtered.map((message) => {
            const unreadRow = !message.is_read;
            const subject = message.subject || '(No subject)';
            const busy = busyId === message.id;
            return (
              <li
                key={message.id}
                className={`adm-msg-row ${unreadRow ? 'is-unread' : ''}`}
                data-testid="messages-row"
                data-message-id={message.id}
                data-unread={unreadRow ? 'true' : 'false'}
              >
                <button
                  type="button"
                  className="adm-msg-row__open"
                  onClick={() => openMessage(message)}
                  aria-label={`Open message from ${message.name || 'visitor'}: ${subject}`}
                  data-testid="messages-open"
                >
                  <span className="adm-msg-row__avatar" aria-hidden="true">
                    {senderInitial(message.name)}
                  </span>
                  <span className="adm-msg-row__main">
                    <span className="adm-msg-row__top">
                      <strong className="adm-msg-row__name">{message.name || 'Unknown visitor'}</strong>
                      {unreadRow && <span className="adm-msg-row__dot" aria-label="Unread" />}
                      <span className="adm-msg-row__date">{formatMessageDate(message.created_at)}</span>
                    </span>
                    <span className="adm-msg-row__subject">{subject}</span>
                    <span className="adm-msg-row__excerpt">{messageExcerpt(message.message)}</span>
                    <span className="adm-msg-row__meta">
                      {message.email ? (
                        <span className="adm-msg-row__email">
                          <Mail size={12} aria-hidden="true" /> {message.email}
                        </span>
                      ) : (
                        <span className="adm-msg-row__email adm-msg-row__email--none">No email provided</span>
                      )}
                      {unreadRow ? (
                        <span className="adm-badge adm-badge--auto">New</span>
                      ) : (
                        <span className="adm-badge adm-badge--draft">
                          <CheckCheck size={10} aria-hidden="true" /> Read
                        </span>
                      )}
                    </span>
                  </span>
                </button>
                <div className="adm-msg-row__actions">
                  <button
                    type="button"
                    className="adm-act"
                    onClick={() => toggleRead(message)}
                    disabled={busy || markingId === message.id}
                    aria-label={unreadRow ? `Mark message from ${message.name} as read` : `Mark message from ${message.name} as unread`}
                    title={unreadRow ? 'Mark as read' : 'Mark as unread'}
                    data-action="toggle-read"
                  >
                    {unreadRow ? <MailOpen size={16} /> : <Mail size={16} />}
                  </button>
                  <button
                    type="button"
                    className="adm-act adm-act--danger"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteTarget(message);
                    }}
                    disabled={busy}
                    aria-label={`Delete message from ${message.name}`}
                    title="Delete message"
                    data-action="delete-message"
                    data-testid="messages-row-delete"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {selected && (
        <div
          className="adm-overlay adm-overlay--center adm-msgdetail-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedId(null);
          }}
        >
          <div className="adm-msgdetail" role="dialog" aria-modal="true" aria-labelledby="adm-msgdetail-title" data-testid="messages-detail">
            <div className="adm-msgdetail__head">
              <div>
                <p className="adm-eyebrow">
                  <span>Customer message</span> {selected.is_read ? 'Read' : 'New'}
                </p>
                <h2 id="adm-msgdetail-title">{selected.subject || '(No subject)'}</h2>
              </div>
              <button type="button" className="adm-icon-btn" onClick={() => setSelectedId(null)} aria-label="Close message" data-testid="messages-detail-close">
                <X size={18} />
              </button>
            </div>

            <dl className="adm-msgdetail__meta">
              <div>
                <dt>From</dt>
                <dd>
                  <strong>{selected.name || 'Unknown visitor'}</strong>
                </dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>
                  {selected.email ? (
                    <a href={`mailto:${selected.email}`} className="adm-msgdetail__mail">
                      {selected.email}
                    </a>
                  ) : (
                    <span className="adm-msgdetail__muted">Not provided</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Received</dt>
                <dd>{formatMessageDate(selected.created_at) || '—'}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  {selected.is_read ? (
                    <span className="adm-badge adm-badge--draft">
                      <CheckCheck size={10} aria-hidden="true" /> Read
                    </span>
                  ) : (
                    <span className="adm-badge adm-badge--auto">Unread</span>
                  )}
                </dd>
              </div>
            </dl>

            <div className="adm-msgdetail__body" data-testid="messages-detail-body" tabIndex={0}>
              {selected.message}
            </div>

            <div className="adm-msgdetail__foot">
              <button
                type="button"
                className="adm-btn adm-btn--ghost adm-btn--sm"
                onClick={() => toggleRead(selected)}
                disabled={markingId === selected.id}
                data-testid="messages-mark-toggle"
              >
                {selected.is_read ? <Mail size={14} /> : <MailOpen size={14} />}
                {selected.is_read ? 'Mark as unread' : 'Mark as read'}
              </button>
              <span className="adm-msgdetail__spacer" />
              <button
                type="button"
                className="adm-btn adm-btn--danger adm-btn--sm"
                onClick={() => {
                  setDeleteError('');
                  setDeleteTarget(selected);
                }}
                disabled={busyId === selected.id}
                data-testid="messages-detail-delete"
              >
                <Trash2 size={14} /> Delete message
              </button>
              <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={() => setSelectedId(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div data-testid="messages-delete-dialog">
          <ConfirmDialog
            title="Delete this customer message?"
            body={`The message from ${deleteTarget.name || 'this visitor'}${deleteTarget.subject ? ` about “${deleteTarget.subject}”` : ''} will be permanently removed from Supabase. It cannot be recovered.`}
            confirmLabel="Delete message"
            error={deleteError}
            busy={busyId === deleteTarget.id}
            onConfirm={confirmDelete}
            onCancel={() => {
              if (!busyId) setDeleteTarget(null);
            }}
          />
        </div>
      )}
    </section>
  );
}
