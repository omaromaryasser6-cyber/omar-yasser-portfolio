import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

/**
 * Small accessible confirmation dialog used before permanently deleting a project.
 */
export default function ConfirmDialog({ title, body, confirmLabel = 'Delete', busy = false, error = '', onConfirm, onCancel }) {
  const cancelRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onCancel]);

  const handleConfirm = async () => {
    if (submitting || busy) return;
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  };

  const working = busy || submitting;

  return (
    <div className="adm-overlay adm-overlay--center" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !working && onCancel()}>
      <div className="adm-confirm" role="alertdialog" aria-modal="true" aria-labelledby="adm-confirm-title" aria-describedby="adm-confirm-body">
        <span className="adm-confirm__icon" aria-hidden="true">
          <AlertTriangle size={22} />
        </span>
        <h2 id="adm-confirm-title">{title}</h2>
        <p id="adm-confirm-body">{body}</p>
        {error && (
          <p className="adm-alert adm-alert--error" role="alert">
            {error}
          </p>
        )}
        <div className="adm-confirm__actions">
          <button ref={cancelRef} type="button" className="adm-btn adm-btn--ghost" onClick={onCancel} disabled={working}>
            Cancel
          </button>
          <button type="button" className="adm-btn adm-btn--danger" onClick={handleConfirm} disabled={working}>
            {working ? 'Deleting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
