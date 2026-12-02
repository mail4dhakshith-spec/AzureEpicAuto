import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { MAX_EVIDENCE_FILES_PER_TRANSACTION } from '../shared/evidenceModules.js';

export const EVIDENCE_CHUNK_SIZE = 30_000;
export const MAX_EVIDENCE_FILES_PER_UPLOAD = MAX_EVIDENCE_FILES_PER_TRANSACTION;

const TYPES = {
  'application/pdf': {
    extensions: ['.pdf'],
    maxBytes: Number(process.env.EVIDENCE_MAX_PDF_BYTES) || 10 * 1024 * 1024,
    matches: (buffer) => buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-',
  },
  'image/jpeg': {
    extensions: ['.jpg', '.jpeg'],
    maxBytes: Number(process.env.EVIDENCE_MAX_IMAGE_BYTES) || 4 * 1024 * 1024,
    matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  'image/png': {
    extensions: ['.png'],
    maxBytes: Number(process.env.EVIDENCE_MAX_IMAGE_BYTES) || 4 * 1024 * 1024,
    matches: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
};

function safeFileName(value, type) {
  const basename = path.basename(String(value || '').replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .trim()
    .slice(0, 160);
  const extension = path.extname(basename).toLowerCase();
  if (!type.extensions.includes(extension)) {
    throw Object.assign(new Error('The evidence file extension does not match its actual content type.'), { status: 400 });
  }
  const stem = basename.slice(0, -extension.length).slice(0, 120 - extension.length);
  return `${stem || 'evidence'}${extension}`;
}

export function prepareEvidenceUpload(upload, user = {}) {
  const mimeType = String(upload?.mimeType || '').toLowerCase();
  const definition = TYPES[mimeType];
  const buffer = Buffer.isBuffer(upload?.buffer) ? upload.buffer : null;
  if (!definition || !buffer?.length || buffer.length > definition.maxBytes || !definition.matches(buffer)) {
    throw Object.assign(new Error('Choose a valid PDF up to 10 MB or a valid JPEG or PNG image up to 4 MB.'), { status: 400 });
  }
  const base64 = buffer.toString('base64');
  const chunks = [];
  for (let offset = 0; offset < base64.length; offset += EVIDENCE_CHUNK_SIZE) {
    chunks.push(base64.slice(offset, offset + EVIDENCE_CHUNK_SIZE));
  }
  const now = new Date().toISOString();
  const actor = String(user.id || user.app_metadata?.ownerId || 'system');
  const extension = path.extname(safeFileName(upload.originalName, definition)).toLowerCase();
  return {
    evidence: {
      evidenceId: randomUUID(),
      fileName: safeFileName(upload.originalName, definition),
      fileExtension: extension,
      mimeType,
      fileSize: buffer.length,
      fileHash: createHash('sha256').update(buffer).digest('hex'),
      isActive: true,
      createdDate: now,
      createdBy: actor,
      modifiedDate: now,
      modifiedBy: actor,
    },
    chunks,
  };
}

export class EvidenceService {
  constructor(repository) {
    this.repository = repository;
  }

  list(moduleName, referenceId, user) {
    return this.repository.getEvidence(moduleName, referenceId, user);
  }

  counts(moduleName, referenceIds, user) {
    return this.repository.getEvidenceCounts(moduleName, referenceIds, user);
  }

  async upload({ moduleName, referenceId, evidenceType, description, files }, user) {
    if (!Array.isArray(files) || files.length > MAX_EVIDENCE_FILES_PER_UPLOAD) {
      throw Object.assign(new Error(`Choose no more than ${MAX_EVIDENCE_FILES_PER_UPLOAD} files at a time.`), { status: 400 });
    }
    if (!files.length) throw Object.assign(new Error('Choose at least one evidence file.'), { status: 400 });
    const prepared = files.map((file) => prepareEvidenceUpload(file, user));
    return this.repository.addEvidence({
      moduleName,
      referenceId,
      evidenceType,
      description,
      prepared,
      user,
    });
  }

  async replace(mappingId, { file, evidenceType, description }, user) {
    const prepared = [prepareEvidenceUpload(file, user)];
    const data = await this.repository.getEvidenceMapping(mappingId, user);
    return this.repository.addEvidence({
      moduleName: data.moduleName,
      referenceId: data.referenceId,
      evidenceType: evidenceType || data.evidenceType,
      description: description ?? data.description,
      prepared,
      replaceMappingId: mappingId,
      user,
    });
  }

  remove(mappingId, user) {
    return this.repository.removeEvidence(mappingId, user);
  }

  content(mappingId, user) {
    return this.repository.readEvidenceMappingContent(mappingId, user);
  }
}
