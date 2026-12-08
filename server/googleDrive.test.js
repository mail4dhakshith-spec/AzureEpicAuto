import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import readExcelFile from 'read-excel-file/node';
import writeExcelFile from 'write-excel-file/node';
import { ExcelTreasuryRepository, SHEETS } from './excelRepository.js';
import { GoogleDriveExcelRepository } from './googleDriveExcelRepository.js';
import { EVIDENCE_MODULES } from '../shared/evidenceModules.js';
import { EvidenceService } from './evidenceService.js';

const admin = { id: 'admin-1', app_metadata: { role: 'admin' }, user_metadata: { full_name: 'Treasury Admin' } };

test('downloads the Drive workbook and uploads repository changes', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-drive-workbook-'));
  const sourcePath = path.join(directory, 'source.xlsx');
  const cachePath = path.join(directory, 'cache.xlsx');
  const source = new ExcelTreasuryRepository(sourcePath);
  await source.initialize();
  let remoteWorkbook = await readFile(sourcePath);
  let mediaDownloads = 0;
  const drive = {
    files: {
      get: async (params) => {
        if (params.alt === 'media') mediaDownloads += 1;
        return { data: remoteWorkbook };
      },
      update: async ({ media }) => { remoteWorkbook = Buffer.from(media.body); },
    },
  };
  try {
    const repository = new GoogleDriveExcelRepository(cachePath, { drive, fileId: 'drive-file-id' });
    await repository.initialize();
    assert.equal(mediaDownloads, 1);
    const owner = await repository.createOwner({
      username: 'drive.owner', password: 'Test-owner-password-1!', name: 'Drive Owner',
      mobileNumber: '+15551000031', email: 'drive@example.invalid', phase: 'Phase 1', plotNumber: 'A-31',
    }, admin);
    assert.equal(mediaDownloads, 2);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const expense = await repository.createExpense({
      title: 'Drive evidence test', amount: 125, expenseType: 'Road',
    }, ownerSession);
    const [evidence] = await new EvidenceService(repository).upload({
      moduleName: EVIDENCE_MODULES.EXPENSE,
      referenceId: expense.id,
      evidenceType: 'Receipt',
      files: [{ originalName: 'drive-proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\nDrive content\n%%EOF') }],
    }, ownerSession);
    const downloaded = await repository.readEvidenceByEvidenceId(evidence.evidenceId, ownerSession);
    assert.equal(downloaded.buffer.toString('ascii'), '%PDF-1.7\nDrive content\n%%EOF');

    await writeFile(sourcePath, remoteWorkbook);
    const sheets = await readExcelFile(sourcePath);
    const ownerRows = sheets.find((sheet) => sheet.sheet === SHEETS.owners.name).data;
    assert.equal(ownerRows[1][0], owner.id);
    assert.equal(ownerRows[1][13], 'Member');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('backs up a legacy Drive workbook before uploading schema cleanup', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-drive-evidence-migration-'));
  const sourcePath = path.join(directory, 'legacy.xlsx');
  const cachePath = path.join(directory, 'cache.xlsx');
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers.slice(0, 8)] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers.slice(0, 10)] },
    ]).toFile(sourcePath);
    const original = await readFile(sourcePath);
    let remoteWorkbook = original;
    const drive = {
      files: {
        get: async () => ({ data: remoteWorkbook }),
        update: async ({ media }) => { remoteWorkbook = Buffer.from(media.body); },
      },
    };
    const repository = new GoogleDriveExcelRepository(cachePath, {
      drive,
      fileId: 'legacy-drive-file-id',
      backupDirectory: directory,
    });
    await repository.initialize();
    const backupName = (await readdir(directory)).find((name) => name.startsWith('cache.before-evidence-cleanup-'));
    assert.ok(backupName);
    assert.deepEqual(await readFile(path.join(directory, backupName)), original);
    assert.equal((await repository.read()).evidenceContent.length, 0);
    await writeFile(sourcePath, remoteWorkbook);
    assert.deepEqual((await readExcelFile(sourcePath)).map((sheet) => sheet.sheet), Object.values(SHEETS).map((sheet) => sheet.name));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

