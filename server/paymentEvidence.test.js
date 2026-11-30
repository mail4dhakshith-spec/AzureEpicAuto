import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  EXCEL_EVIDENCE_CHUNK_CHARS,
  isEvidenceFilename,
  isExcelEvidenceReference,
  MAX_EVIDENCE_IMAGE_BYTES,
  preparePaymentEvidence,
  readPaymentEvidence,
  removePaymentEvidence,
} from './paymentEvidence.js';

test('prepares image evidence as chunked Base64 workbook data', () => {
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pngBuffer = Buffer.concat([pngSignature, Buffer.alloc(EXCEL_EVIDENCE_CHUNK_CHARS)]);
  const prepared = preparePaymentEvidence({
    originalName: 'receipt.png',
    dataBase64: pngBuffer.toString('base64'),
    mediaType: 'image/png',
  });
  assert.equal(isExcelEvidenceReference(prepared.evidenceFile), true);
  assert.equal(prepared.evidenceName, 'receipt.png');
  assert.ok(prepared.chunks.length > 1);
  assert.ok(prepared.chunks.every((chunk) => chunk.length <= EXCEL_EVIDENCE_CHUNK_CHARS));
});

test('rejects unsupported, mismatched, oversized, and unsafe evidence files', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.throws(() => preparePaymentEvidence({ dataBase64: png.toString('base64'), mediaType: 'image/svg+xml' }), /JPEG, PNG, or WebP/);
  assert.throws(() => preparePaymentEvidence({ dataBase64: png.toString('base64'), mediaType: 'image/jpeg' }), /does not match its file type/);
  const oversized = Buffer.alloc(MAX_EVIDENCE_IMAGE_BYTES + 1);
  assert.throws(() => preparePaymentEvidence({ dataBase64: oversized.toString('base64'), mediaType: 'image/png' }), /allowed size/);
  assert.equal(isEvidenceFilename('../secret.png'), false);
});

test('reads chunked workbook evidence and verifies its original file type', async () => {
  const pdf = Buffer.from('%PDF-1.7\nPayment evidence\n%%EOF', 'ascii');
  const prepared = preparePaymentEvidence({
    originalName: 'payment-proof.pdf',
    mediaType: 'application/pdf',
    dataBase64: pdf.toString('base64'),
  });
  const repository = {
    readPaymentEvidenceData: async (evidenceId) => evidenceId === prepared.evidenceId
      ? { fileName: prepared.fileName, mediaType: prepared.mediaType, dataBase64: prepared.chunks.join('') }
      : null,
  };
  const evidence = await readPaymentEvidence(prepared.evidenceFile, repository, '');
  assert.equal(evidence.filename, 'payment-proof.pdf');
  assert.equal(evidence.mediaType, 'application/pdf');
  assert.deepEqual(evidence.buffer, pdf);
});

test('reads and removes legacy Drive evidence references', async () => {
  const pdf = Buffer.from('%PDF-1.7\nPayment evidence\n%%EOF', 'ascii');
  let deletedFileId;
  const drive = { files: {
    get: async (request) => request.alt === 'media'
      ? { data: pdf }
      : { data: { name: 'payment-proof.pdf', mimeType: 'application/pdf' } },
    delete: async (request) => { deletedFileId = request.fileId; },
  } };
  const evidence = await readPaymentEvidence('drive_drive_file_123', null, '', drive);
  assert.equal(evidence.filename, 'payment-proof.pdf');
  assert.equal(evidence.mediaType, 'application/pdf');
  assert.deepEqual(evidence.buffer, pdf);
  await removePaymentEvidence('drive_drive_file_123', null, '', drive);
  assert.equal(deletedFileId, 'drive_file_123');
});

test('continues reading and removing legacy local evidence files', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-payment-evidence-legacy-'));
  const pdf = Buffer.from('%PDF-1.7\nPayment evidence\n%%EOF', 'ascii');
  const filename = '123e4567-e89b-12d3-a456-426614174012.pdf';
  try {
    await writeFile(path.join(directory, filename), pdf);
    const evidence = await readPaymentEvidence(filename, null, directory);
    assert.deepEqual(evidence.buffer, pdf);
    await removePaymentEvidence(filename, null, directory);
    await assert.rejects(readPaymentEvidence(filename, null, directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});