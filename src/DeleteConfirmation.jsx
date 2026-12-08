import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

export default function DeleteConfirmation({ details, busy = false, error = '', onCancel, onConfirm }) {
  const [processing, setProcessing] = useState(false);
  const processingRef = useRef(false);
  const cancelRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    cancelRef.current?.focus();
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busyRef.current && !processingRef.current) onCancelRef.current();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  async function confirm() {
    if (busy || processingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    try {
      await onConfirm();
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  }

  const isBusy = busy || processing;

  return <div className="delete-confirmation-backdrop">
    <section className="delete-confirmation" role="alertdialog" aria-modal="true" aria-labelledby="delete-confirmation-title" aria-describedby="delete-confirmation-message">
      <div className="delete-confirmation-icon"><AlertTriangle size={25} aria-hidden="true" /></div>
      <h2 id="delete-confirmation-title">Are you sure you want to delete this record?</h2>
      <p id="delete-confirmation-message">This action cannot be undone.</p>
      {details?.length > 0 && <dl className="delete-confirmation-details">
        {details.map((detail) => <React.Fragment key={detail.label}>
          <dt>{detail.label}</dt><dd>{detail.value || '—'}</dd>
        </React.Fragment>)}
      </dl>}
      {error && <p className="delete-confirmation-error" role="alert">{error}</p>}
      <div className="delete-confirmation-actions">
        <button ref={cancelRef} type="button" className="button button-quiet" disabled={isBusy} onClick={onCancel}>Cancel</button>
        <button type="button" className="button button-danger" disabled={isBusy} onClick={confirm}>{isBusy ? 'Deleting…' : 'Yes, Delete'}</button>
      </div>
    </section>
  </div>;
}
