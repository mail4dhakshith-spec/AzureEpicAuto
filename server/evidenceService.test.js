import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import readExcelFile from 'read-excel-file/node';
import { createHash } from 'node:crypto';
import { EVIDENCE_MODULES, EVIDENCE_TYPES } from '../shared/evidenceModules.js';
import { ExcelTreasuryRepository } from './excelRepository.js';
import { EvidenceService, EVIDENCE_CHUNK_SIZE, prepareEvidenceUpload } from './evidenceService.js';

const admin = { id: 'admin-1', app_metadata: { role: 'admin' }, user_metadata: { full_name: 'Treasury Admin' } };

async function withRepository(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'evidence-service-'));
  const repository = new ExcelTreasuryRepository(path.join(directory, 'treasury.xlsx'));
  try {
    await repository.initialize();
    await run(repository, repository.filePath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function ownerInput(name, phone, plotNumber) {
  return {
    username: name.toLowerCase().replace(/\s+/g, '.'),
    password: 'Test-owner-password-1!',
    name,
    mobileNumber: phone,
    email: `${name.split(' ')[0].toLowerCase()}@example.com`,
    phase: 'Phase 1',
    plotNumber,
    address: 'Community Road',
  };
}

function pdf(content = 'sample evidence') {
  return Buffer.from(`%PDF-1.7\n${content}\n%%EOF`, 'ascii');
}

test('validates actual file type, extension, size, hash, and 30,000-character chunks', () => {
  const buffer = Buffer.concat([pdf(), Buffer.alloc(40_000, 0x61)]);
  const prepared = prepareEvidenceUpload({ originalName: 'invoice.pdf', mimeType: 'application/pdf', buffer }, admin);
  assert.equal(prepared.evidence.fileHash, createHash('sha256').update(buffer).digest('hex'));
  assert.equal(prepared.evidence.fileSize, buffer.length);
  assert.ok(prepared.chunks.length > 1);
  assert.ok(prepared.chunks.every((chunk) => chunk.length <= EVIDENCE_CHUNK_SIZE));
  assert.throws(() => prepareEvidenceUpload({
    originalName: 'invoice.png',
    mimeType: 'image/png',
    buffer: pdf(),
  }, admin), /valid PDF/);
});

test('stores content in chunks, returns metadata only, deduplicates per owner, and soft-deletes mappings', async () => {
  await withRepository(async (repository, filePath) => {
    const service = new EvidenceService(repository);
    const firstOwner = await repository.createOwner(ownerInput('Nia Roe', '+15550000001', 'A-01'), admin);
    const secondOwner = await repository.createOwner(ownerInput('Omar Roe', '+15550000002', 'A-02'), admin);
    const firstSession = { id: firstOwner.id, app_metadata: { role: 'owner', ownerId: firstOwner.id } };
    const secondSession = { id: secondOwner.id, app_metadata: { role: 'owner', ownerId: secondOwner.id } };
    const expense = await repository.createExpense({
      title: 'Water pump repair', amount: 125, expenseType: 'Road',
    }, firstSession);
    const income = await repository.createIncome({
      title: 'Community event', amount: 250, financialYear: '2026-27', quarter: 'Q2',
    }, firstSession);
    const otherIncome = await repository.createIncome({
      title: 'Other community event', amount: 350, financialYear: '2026-27', quarter: 'Q2',
    }, secondSession);
    const buffer = Buffer.concat([pdf(), Buffer.alloc(40_000, 0x62)]);
    const upload = (referenceId, moduleName, user) => service.upload({
      moduleName,
      referenceId,
      evidenceType: EVIDENCE_TYPES.RECEIPT,
      files: [{ originalName: 'receipt.pdf', mimeType: 'application/pdf', buffer }],
    }, user);
    const [expenseEvidence] = await upload(expense.id, EVIDENCE_MODULES.EXPENSE, firstSession);
    const [incomeEvidence] = await upload(income.id, EVIDENCE_MODULES.INCOME, firstSession);
    const [otherOwnerEvidence] = await upload(otherIncome.id, EVIDENCE_MODULES.INCOME, secondSession);

    assert.equal(expenseEvidence.evidenceId, incomeEvidence.evidenceId);
    assert.notEqual(expenseEvidence.evidenceId, otherOwnerEvidence.evidenceId);
    assert.equal('base64' in expenseEvidence, false);
    assert.equal('buffer' in expenseEvidence, false);
    const storedFile = await repository.readEvidenceByEvidenceId(expenseEvidence.evidenceId, firstSession);
    assert.deepEqual(storedFile.buffer, buffer);
    const rows = (await readExcelFile(filePath)).find((sheet) => sheet.sheet === 'EvidenceContent').data.slice(1);
    assert.ok(rows.length > 1);
    assert.ok(rows.every((row) => row[2].length <= EVIDENCE_CHUNK_SIZE));
    assert.equal((await repository.read()).evidenceContent.length, 0);
    assert.equal((await repository.getEvidenceCounts(EVIDENCE_MODULES.EXPENSE, [expense.id], firstSession))[expense.id], 1);
    await assert.rejects(service.list(EVIDENCE_MODULES.INCOME, otherIncome.id, firstSession), /access to this transaction evidence/);
    await assert.rejects(repository.readEvidenceByEvidenceId(otherOwnerEvidence.evidenceId, firstSession), /Evidence not found/);

    const beforeReplace = (await repository.getEvidence(EVIDENCE_MODULES.EXPENSE, expense.id, firstSession))[0];
    await assert.rejects(service.replace(beforeReplace.mappingId, {
      file: { originalName: 'bad.png', mimeType: 'image/png', buffer: pdf() },
    }, firstSession), /valid PDF/);
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.EXPENSE, expense.id, firstSession))[0].mappingId, beforeReplace.mappingId);

    const [replacement] = await service.replace(beforeReplace.mappingId, {
      file: { originalName: 'replacement.pdf', mimeType: 'application/pdf', buffer: pdf('replacement') },
    }, firstSession);
    assert.notEqual(replacement.evidenceId, expenseEvidence.evidenceId);
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.EXPENSE, expense.id, firstSession))[0].evidenceId, replacement.evidenceId);
    const removed = await service.remove(replacement.mappingId, firstSession);
    assert.equal(removed.count, 0);
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.INCOME, income.id, firstSession)).length, 1);
    assert.equal((await repository.getEvidenceMetadata(expenseEvidence.evidenceId, admin)).evidenceId, expenseEvidence.evidenceId);
    await service.remove(incomeEvidence.mappingId, firstSession);
    await assert.rejects(repository.getEvidenceMetadata(expenseEvidence.evidenceId, admin), /Evidence not found/);
    await assert.rejects(repository.getEvidenceMetadata(replacement.evidenceId, admin), /Evidence not found/);
  });
});

test('allows at most four evidence files per transaction across uploads and defaults an omitted category', async () => {
  await withRepository(async (repository) => {
    const service = new EvidenceService(repository);
    const owner = await repository.createOwner(ownerInput('Nia Roe', '+15550000021', 'A-21'), admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const expense = await repository.createExpense({ title: 'Water pump repair', amount: 125, expenseType: 'Road' }, ownerSession);
    const upload = (files) => service.upload({
      moduleName: EVIDENCE_MODULES.EXPENSE,
      referenceId: expense.id,
      evidenceType: '',
      files,
    }, ownerSession);

    const firstBatch = await upload([
      { originalName: 'receipt-one.pdf', mimeType: 'application/pdf', buffer: pdf('one') },
      { originalName: 'receipt-two.pdf', mimeType: 'application/pdf', buffer: pdf('two') },
    ]);
    const secondBatch = await upload([
      { originalName: 'receipt-three.pdf', mimeType: 'application/pdf', buffer: pdf('three') },
      { originalName: 'receipt-four.pdf', mimeType: 'application/pdf', buffer: pdf('four') },
    ]);
    assert.equal(firstBatch.length + secondBatch.length, 4);
    assert.ok([...firstBatch, ...secondBatch].every((item) => item.evidenceType === EVIDENCE_TYPES.SUPPORTING));
    await assert.rejects(upload([
      { originalName: 'receipt-five.pdf', mimeType: 'application/pdf', buffer: pdf('five') },
    ]), /cannot have more than 4 active evidence files/);
    assert.equal((await service.list(EVIDENCE_MODULES.EXPENSE, expense.id, ownerSession)).length, 4);

    const billExpense = await repository.createExpense({ title: 'Office supplies', amount: 80, expenseType: 'Road' }, ownerSession);
    const [bill] = await service.upload({
      moduleName: EVIDENCE_MODULES.EXPENSE,
      referenceId: billExpense.id,
      evidenceType: EVIDENCE_TYPES.BILL,
      files: [{ originalName: 'office-bill.pdf', mimeType: 'application/pdf', buffer: pdf('bill') }],
    }, ownerSession);
    assert.equal(bill.evidenceType, 'Bill');
  });
});
