import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Download, Eye, FileText, Image, LoaderCircle, RotateCw, Trash2, Upload, X } from 'lucide-react';
import DeleteConfirmation from './DeleteConfirmation.jsx';
import { getApiUrl } from './apiUrl.js';
import { formatAuditDateTime, sortByLatestActivity } from '../shared/audit.js';
import { EVIDENCE_MODULES, EVIDENCE_TYPES, MAX_EVIDENCE_FILES_PER_TRANSACTION } from '../shared/evidenceModules.js';
import './evidenceUploader.css';

const API_URL = `${getApiUrl(window.location.hostname, import.meta.env.VITE_API_URL)}/evidence`;
const SESSION_KEY = 'ssn-treasury-session-v1';
const FILE_LIMIT = MAX_EVIDENCE_FILES_PER_TRANSACTION;
const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

function defaultEvidenceType(moduleName, evidenceType) {
  if (evidenceType) return evidenceType;
  if (moduleName === EVIDENCE_MODULES.EXPENSE) return EVIDENCE_TYPES.BILL;
  if (moduleName === EVIDENCE_MODULES.MAINTENANCE) return EVIDENCE_TYPES.PAYMENT;
  return EVIDENCE_TYPES.OTHER;
}

function sessionToken() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')?.access_token || '';
  } catch {
    return '';
  }
}

function formatSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function uploadFile({ file, moduleName, referenceId, evidenceType, onProgress, mappingId = '' }) {
  return new Promise((resolve, reject) => {
    const token = sessionToken();
    if (!token) {
      reject(new Error('Your session has expired. Sign in again.'));
      return;
    }
    const body = new FormData();
    body.append('moduleName', moduleName);
    body.append('referenceId', referenceId);
    body.append('evidenceType', evidenceType);
    body.append('file', file, file.name);
    const request = new XMLHttpRequest();
    request.open(mappingId ? 'PUT' : 'POST', mappingId
      ? `${API_URL}/mapping/${encodeURIComponent(mappingId)}/replace`
      : `${API_URL}/upload`);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onerror = () => reject(new Error('Upload failed because the server could not be reached.'));
    request.onload = () => {
      let result;
      try {
        result = JSON.parse(request.responseText || '{}');
      } catch {
        reject(new Error('The server returned an invalid upload response.'));
        return;
      }
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(result.error || `Evidence upload failed (${request.status}).`));
        return;
      }
      resolve(result);
    };
    request.send(body);
  });
}

const pendingEvidenceCounts = new Map();
const scheduledEvidenceCountFlushes = new Set();

function scheduleEvidenceCountFlush(moduleName) {
  if (scheduledEvidenceCountFlushes.has(moduleName)) return;
  scheduledEvidenceCountFlushes.add(moduleName);
  Promise.resolve().then(async () => {
    scheduledEvidenceCountFlushes.delete(moduleName);
    const requests = pendingEvidenceCounts.get(moduleName);
    if (!requests?.size) return;
    const batch = [...requests.entries()].slice(0, 500);
    for (const [referenceId] of batch) requests.delete(referenceId);
    if (!requests.size) pendingEvidenceCounts.delete(moduleName);

    try {
      const token = sessionToken();
      if (!token) throw new Error('Your session has expired. Sign in again.');
      const response = await fetch(`${API_URL}/counts`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ moduleName, referenceIds: batch.map(([referenceId]) => referenceId) }),
      });
      if (!response.ok) throw new Error('Evidence count unavailable.');
      const result = await response.json();
      for (const [referenceId, waiters] of batch) {
        const count = result.counts?.[referenceId] || 0;
        for (const waiter of waiters) waiter.resolve(count);
      }
    } catch (error) {
      for (const [, waiters] of batch) {
        for (const waiter of waiters) waiter.reject(error);
      }
    } finally {
      if (pendingEvidenceCounts.has(moduleName)) scheduleEvidenceCountFlush(moduleName);
    }
  });
}

function getEvidenceCount(moduleName, referenceId) {
  return new Promise((resolve, reject) => {
    const key = String(referenceId);
    let requests = pendingEvidenceCounts.get(moduleName);
    if (!requests) {
      requests = new Map();
      pendingEvidenceCounts.set(moduleName, requests);
    }
    const waiters = requests.get(key) || [];
    waiters.push({ resolve, reject });
    requests.set(key, waiters);
    scheduleEvidenceCountFlush(moduleName);
  });
}

export function EvidenceCount({ moduleName, referenceId }) {
  const [count, setCount] = useState(null);
  useEffect(() => {
    let active = true;
    if (!referenceId) return undefined;
    getEvidenceCount(moduleName, referenceId).then((value) => {
      if (active) setCount(value);
    }).catch(() => {
      if (active) setCount(null);
    });
    return () => { active = false; };
  }, [moduleName, referenceId]);
  return <span className="evidence-count">{count === null ? '—' : `${count} file${count === 1 ? '' : 's'}`}</span>;
}

const EvidenceUploader = forwardRef(function EvidenceUploader({
  moduleName,
  referenceId,
  evidenceType = '',
  deferUpload = false,
  readOnly = false,
  showAudit = false,
  allowMultiple = true,
  maxFileSize = 10 * 1024 * 1024,
  maxFiles = FILE_LIMIT,
  allowedFileTypes = ACCEPTED_TYPES,
  onUploadSuccess,
  onRemoveSuccess,
  onError,
}, ref) {
  const [evidence, setEvidence] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [uploads, setUploads] = useState([]);
  const [pendingFiles, setPendingFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewName, setPreviewName] = useState('');
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [removing, setRemoving] = useState(false);
  const [selectedType, setSelectedType] = useState(() => defaultEvidenceType(moduleName, evidenceType));
  const inputRef = useRef(null);
  const onErrorRef = useRef(onError);
  const usable = Boolean(moduleName && (referenceId || deferUpload));
  const hasReference = Boolean(moduleName && referenceId);

  useEffect(() => { onErrorRef.current = onError; }, [onError]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  useEffect(() => setSelectedType(defaultEvidenceType(moduleName, evidenceType)), [moduleName, evidenceType]);
  useImperativeHandle(ref, () => ({ uploadPending }));

  async function refresh() {
    if (!hasReference) return;
    const token = sessionToken();
    if (!token) throw new Error('Your session has expired. Sign in again.');
    const response = await fetch(`${API_URL}/module/${encodeURIComponent(moduleName)}/${encodeURIComponent(referenceId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Evidence could not be loaded.');
    setEvidence(result.evidence || []);
    setError('');
  }

  useEffect(() => {
    let active = true;
    if (!hasReference) {
      setEvidence([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const token = sessionToken();
    fetch(`${API_URL}/module/${encodeURIComponent(moduleName)}/${encodeURIComponent(referenceId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Evidence could not be loaded.');
      return result;
    }).then((result) => {
      if (active) {
        setEvidence(result.evidence || []);
        setError('');
      }
    }).catch((loadError) => {
      if (active) {
        setError(loadError.message);
        onErrorRef.current?.(loadError);
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [moduleName, referenceId, hasReference]);

  function validate(files, mappingId = '', stagedCount = pendingFiles.length) {
    const fileLimit = Math.min(allowMultiple ? maxFiles : 1, FILE_LIMIT);
    const existingCount = Math.max(0, evidence.length - Number(Boolean(mappingId))) + stagedCount;
    if (files.length + existingCount > fileLimit) throw new Error(`Choose no more than ${fileLimit} files for this transaction.`);
    for (const file of files) {
      const maxBytes = file.type === 'application/pdf' ? maxFileSize : Math.min(maxFileSize, 4 * 1024 * 1024);
      if (!allowedFileTypes.includes(file.type) || file.size > maxBytes) {
        throw new Error(`${file.name}: choose a supported PDF, JPG, JPEG, or PNG file no larger than ${formatSize(maxBytes)}.`);
      }
    }
  }

  async function uploadFiles(files, mappingId = '', targetReferenceId = referenceId) {
    if (!targetReferenceId) throw new Error('Save this transaction before uploading evidence.');
    validate(files, mappingId, 0);
    setError('');
    setIsUploading(true);
    const next = files.map((file) => ({ id: `${file.name}-${file.lastModified}`, name: file.name, file, mappingId, progress: 0, error: '' }));
    setUploads(next);
    const uploadedEvidence = [];
    const uploadedFiles = [];
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        try {
          const result = await uploadFile({
            file,
            moduleName,
            referenceId: targetReferenceId,
            evidenceType: selectedType || (mappingId ? '' : EVIDENCE_TYPES.SUPPORTING),
            mappingId,
            onProgress: (progress) => setUploads((current) => current.map((upload, uploadIndex) => uploadIndex === index ? { ...upload, progress } : upload)),
          });

          uploadedEvidence.push(...(result.evidence || []));
          uploadedFiles.push(file);
          setUploads((current) => current.map((upload, uploadIndex) => uploadIndex === index ? { ...upload, progress: 100, error: '' } : upload));
        } catch (uploadError) {
          setUploads((current) => current.map((upload, uploadIndex) => uploadIndex === index ? { ...upload, error: uploadError.message } : upload));
          setPendingFiles((current) => current.filter((pendingFile) => !uploadedFiles.includes(pendingFile)));
          setEvidence((current) => [
            ...current.filter((item) => !mappingId || item.mappingId !== mappingId),
            ...uploadedEvidence,
          ]);
          setError(uploadError.message);
          onErrorRef.current?.(uploadError);
          throw uploadError;
        }
      }
      setPendingFiles((current) => current.filter((pendingFile) => !uploadedFiles.includes(pendingFile)));
      setEvidence((current) => [
        ...current.filter((item) => !mappingId || item.mappingId !== mappingId),
        ...uploadedEvidence,
      ]);
      setUploads([]);
      onUploadSuccess?.();
      if (!deferUpload) await refresh();
      return uploadedEvidence;
    } finally {
      setIsUploading(false);
    }
  }

  async function uploadPending(targetReferenceId = referenceId) {
    if (!pendingFiles.length) return [];
    return uploadFiles(pendingFiles, '', targetReferenceId);
  }

  async function processUploads(files, mappingId = '') {
    try {
      if (deferUpload && !mappingId) {
        validate(files);
        setPendingFiles((current) => [...current, ...files]);
        setError('');
      } else {
        await uploadFiles(files, mappingId);
      }
    } catch (uploadError) {
      setError(uploadError.message);
      onErrorRef.current?.(uploadError);
    }
    if (inputRef.current) inputRef.current.value = '';
  }

  function remove(item) {
    setError('');
    setDeleteError('');
    setDeleteCandidate(item);
  }

  async function confirmRemove() {
    if (!deleteCandidate || removing) return;
    setRemoving(true);
    setDeleteError('');
    try {
      const token = sessionToken();
      if (!token) throw new Error('Your session has expired. Sign in again.');
      const response = await fetch(`${API_URL}/mapping/${encodeURIComponent(deleteCandidate.mappingId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Evidence could not be removed.');
      setEvidence((current) => current.filter((evidenceItem) => evidenceItem.mappingId !== deleteCandidate.mappingId));
      setDeleteCandidate(null);
      onRemoveSuccess?.();
      try {
        await refresh();
      } catch (refreshError) {
        const message = `Evidence was removed, but the list could not be refreshed: ${refreshError.message}`;
        setError(message);
        onErrorRef.current?.(refreshError);
      }
    } catch (removeError) {
      setDeleteError(removeError.message);
      onErrorRef.current?.(removeError);
    } finally {
      setRemoving(false);
    }
  }

  async function openFile(item, action) {
    try {
      const token = sessionToken();
      const response = await fetch(`${API_URL}/${encodeURIComponent(item.evidenceId)}/${action}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'Evidence could not be opened.');
      }
      const url = URL.createObjectURL(await response.blob());
      if (action === 'download') {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = item.fileName;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        setPreviewUrl(url);
        setPreviewName(item.fileName);
      }
    } catch (openError) {
      setError(openError.message);
      onErrorRef.current?.(openError);
    }
  }

  function acceptFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length) processUploads(files);
  }

  const visibleEvidence = showAudit ? sortByLatestActivity(evidence) : evidence;

  return <section className="evidence-uploader" aria-label="Supporting evidence">
    <header className="evidence-uploader-heading">
      <h4>Supporting evidence</h4>
      <span>{evidence.length + pendingFiles.length}/{FILE_LIMIT} files</span>
    </header>
    {!readOnly && usable && <div
      className={`evidence-dropzone${dragging ? ' is-dragging' : ''}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); acceptFiles(event.dataTransfer.files); }}
    >
      <Upload size={16} />
      <div><strong>Drop files or choose files</strong><small>PDF, JPG, JPEG, PNG · max {formatSize(maxFileSize)}</small></div>
      <label className="evidence-category"><span>Category</span><select aria-label="Evidence category" value={selectedType} onChange={(event) => setSelectedType(event.target.value)}><option value={EVIDENCE_TYPES.BILL}>Bill</option><option value={EVIDENCE_TYPES.PAYMENT}>Payment</option><option value={EVIDENCE_TYPES.OTHER}>Other</option></select></label>
      <button type="button" className="button button-quiet" onClick={() => inputRef.current?.click()} disabled={loading || isUploading}>Choose files</button>
      <input ref={inputRef} className="evidence-file-input" type="file" multiple={allowMultiple} accept={allowedFileTypes.join(',')} onChange={(event) => acceptFiles(event.target.files)} />
    </div>}
    {!usable && <p className="evidence-empty">Save this transaction before attaching evidence.</p>}
    {loading && <p className="evidence-loading"><LoaderCircle size={15} className="evidence-spin" /> Loading evidence…</p>}
    {pendingFiles.length > 0 && <ul className="evidence-list evidence-pending-list">{pendingFiles.map((file, index) => <li key={`${file.name}-${file.lastModified}-${index}`}><FileText size={14} /><span className="evidence-file-details"><strong>{file.name}</strong><small>{formatSize(file.size)} · Pending upload</small></span><button type="button" title={`Remove ${file.name}`} aria-label={`Remove ${file.name}`} onClick={() => setPendingFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))} disabled={isUploading}><X size={14} /></button></li>)}</ul>}
    {uploads.length > 0 && <div className="evidence-uploads">{uploads.map((upload) => <div key={upload.id} className="evidence-upload-progress"><span>{upload.name}</span><progress max="100" value={upload.progress} /><small>{upload.error || `${upload.progress}%`}</small>{upload.error && <button type="button" onClick={() => deferUpload && !upload.mappingId ? uploadPending() : processUploads([upload.file], upload.mappingId)}>Retry</button>}</div>)}</div>}
    {error && <p className="evidence-error" role="alert">{error}</p>}
    {!loading && hasReference && evidence.length === 0 && !error && <p className="evidence-empty">No supporting evidence has been added.</p>}
    {visibleEvidence.length > 0 && <ul className={`evidence-list${showAudit ? ' evidence-list-audit' : ''}`}>{visibleEvidence.map((item) => {
      const ImageIcon = item.mimeType.startsWith('image/') ? Image : FileText;
      return <li key={item.mappingId}>
        <ImageIcon size={18} />
        <span className="evidence-file-details"><strong>{item.fileName}</strong><small>{formatSize(item.fileSize)}</small>{showAudit && <><small>Created Date &amp; Time: {formatAuditDateTime(item.createdDate)} · {item.createdBy || '—'}</small><small>Last Modified Date &amp; Time: {formatAuditDateTime(item.modifiedDate)} · {item.modifiedBy || '—'}</small></>}</span>
        <button type="button" title={`Preview ${item.fileName}`} aria-label={`Preview ${item.fileName}`} onClick={() => openFile(item, 'preview')}><Eye size={16} /></button>
        <button type="button" title={`Download ${item.fileName}`} aria-label={`Download ${item.fileName}`} onClick={() => openFile(item, 'download')}><Download size={16} /></button>
        {!readOnly && <>
          <label className="evidence-replace" title={`Replace ${item.fileName}`} aria-label={`Replace ${item.fileName}`}><RotateCw size={15} /><input type="file" accept={allowedFileTypes.join(',')} onChange={(event) => { const [file] = Array.from(event.target.files || []); if (file) processUploads([file], item.mappingId); event.target.value = ''; }} /></label>
          <button type="button" title={`Remove ${item.fileName}`} aria-label={`Remove ${item.fileName}`} onClick={() => remove(item)}><Trash2 size={16} /></button>
        </>}
      </li>;
    })}</ul>}
    {previewUrl && <div className="evidence-preview-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { URL.revokeObjectURL(previewUrl); setPreviewUrl(''); } }}>
      <section className="evidence-preview" role="dialog" aria-modal="true" aria-label={`Preview ${previewName}`}>
        <header><strong>{previewName}</strong><button type="button" aria-label="Close preview" onClick={() => { URL.revokeObjectURL(previewUrl); setPreviewUrl(''); }}><X size={18} /></button></header>
        <iframe title={`Preview ${previewName}`} src={previewUrl} />
      </section>
    </div>}
    {deleteCandidate && <DeleteConfirmation
      details={[
        { label: 'Record type', value: 'Supporting evidence' },
        { label: 'File name', value: deleteCandidate.fileName },
        { label: 'File size', value: formatSize(deleteCandidate.fileSize) },
        { label: 'Evidence ID', value: deleteCandidate.mappingId },
      ]}
      busy={removing}
      error={deleteError}
      onCancel={() => {
        if (removing) return;
        setDeleteCandidate(null);
        setDeleteError('');
      }}
      onConfirm={confirmRemove}
    />}
  </section>;
});

export default EvidenceUploader;
