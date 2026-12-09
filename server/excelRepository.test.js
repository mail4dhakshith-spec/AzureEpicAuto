import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import readExcelFile from 'read-excel-file/node';
import writeExcelFile from 'write-excel-file/node';
import { verifyPassword } from './auth.js';
import { ExcelTreasuryRepository, QUARTERLY_MAINTENANCE_AMOUNT, SHEETS } from './excelRepository.js';
import { EVIDENCE_MODULES } from '../shared/evidenceModules.js';
import { prepareEvidenceUpload } from './evidenceService.js';

const admin = { id: 'admin-1', phone: '+15550000001', app_metadata: { role: 'admin' }, user_metadata: { full_name: 'Treasury Admin' } };
const ownerHeadersWithoutPlotType = SHEETS.owners.headers.filter((header) => !['PlotType', 'Last Modified Date & Time', 'Last Modified By'].includes(header));

async function addEvidence(repository, moduleName, referenceId, user, evidenceType = 'Payment evidence', buffer = Buffer.from('%PDF-1.7\nEvidence\n%%EOF')) {
  const prepared = prepareEvidenceUpload({ originalName: 'proof.pdf', mimeType: 'application/pdf', buffer }, user);
  return repository.addEvidence({
    moduleName,
    referenceId,
    evidenceType,
    prepared: [prepared],
    user,
  });
}

async function withRepository(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-'));
  const repository = new ExcelTreasuryRepository(path.join(directory, 'treasury.xlsx'));
  try {
    await repository.initialize();
    await run(repository, repository.filePath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function ownerInput(name, mobileNumber, phase, plotNumber) {
  return { username: name.toLowerCase().replace(/\s+/g, '.'), password: 'Test-owner-password-1!', name, mobileNumber, email: `${name.split(' ')[0].toLowerCase()}@example.com`, phase, plotNumber, address: 'Community Road', moveInDate: '2026-11-21' };
}

test('creates the required transaction and evidence worksheets with headers', async () => {
  await withRepository(async (repository, filePath) => {
    const sheets = await readExcelFile(filePath);
    assert.deepEqual(sheets.map((sheet) => sheet.sheet), Object.values(SHEETS).map((sheet) => sheet.name));
    for (const [key, definition] of Object.entries(SHEETS)) {
      assert.deepEqual(sheets.find((sheet) => sheet.sheet === definition.name).data[0], definition.headers);
      assert.deepEqual((await repository.read())[key], []);
    }
    assert.ok(SHEETS.owners.headers.some((header) => header === 'Password'));
  });
});

test('migrates audit columns for existing financial-year and bank-balance records', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-audit-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
      {
        sheet: SHEETS.financialYears.name,
        data: [SHEETS.financialYears.headers.slice(0, 7), ['2026-27', '2026-04-01', '2027-03-31', 1500, 'Active', '2026-01-01', 'Treasury Admin']],
      },
      {
        sheet: SHEETS.bankBalance.name,
        data: [SHEETS.bankBalance.headers.slice(0, 3), [12345.67, '2026-01-02T03:04:05.000Z', 'Treasury Admin']],
      },
    ]).toFile(filePath);

    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const data = await repository.read();
    const workbook = await readExcelFile(filePath);

    assert.equal(data.financialYears[0].financialYear, '2026-27');
    assert.equal(data.financialYears[0].createdDate, '2026-01-01');
    assert.equal(data.financialYears[0].createdBy, 'Treasury Admin');
    assert.equal(data.financialYears[0].modifiedDate, '');
    assert.equal(data.bankBalance[0].bankBalance, 12345.67);
    assert.equal(data.bankBalance[0].lastUpdatedDateTime, '2026-01-02T03:04:05.000Z');
    assert.equal(data.bankBalance[0].updatedBy, 'Treasury Admin');
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.financialYears.name).data[0], SHEETS.financialYears.headers);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.bankBalance.name).data[0], SHEETS.bankBalance.headers);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('stores the latest bank balance with timestamp and Admin attribution', async () => {
  await withRepository(async (repository) => {
    const owner = { id: 'owner-1', app_metadata: { role: 'owner', ownerId: 'OWN-00001' } };
    assert.deepEqual(await repository.getBankBalance(admin), {
      bankBalance: null,
      lastUpdatedDateTime: '',
      updatedBy: '',
      createdDate: '',
      createdBy: '',
      modifiedDate: '',
      modifiedBy: '',
    });
    await assert.rejects(repository.getBankBalance(owner), /Admin workspace access is required/);
    await assert.rejects(repository.updateBankBalance({ bankBalance: 1200 }, owner), /Administrator access is required/);
    await assert.rejects(repository.updateBankBalance({ bankBalance: '' }, admin), /valid non-negative bank balance/);
    await assert.rejects(repository.updateBankBalance({ bankBalance: -1 }, admin), /valid non-negative bank balance/);
    await assert.rejects(repository.updateBankBalance({ bankBalance: true }, admin), /valid non-negative bank balance/);

    const updated = await repository.updateBankBalance({ bankBalance: '123456.78' }, admin);
    assert.equal(updated.bankBalance, 123456.78);
    assert.equal(Number.isNaN(Date.parse(updated.lastUpdatedDateTime)), false);
    assert.equal(updated.updatedBy, 'Treasury Admin');
    assert.equal(updated.createdBy, 'Treasury Admin');
    assert.equal(updated.modifiedBy, 'Treasury Admin');
    assert.equal(updated.createdDate, updated.modifiedDate);
    assert.deepEqual((await repository.read()).bankBalance, [updated]);
    const updatedAgain = await repository.updateBankBalance({ bankBalance: '123457.89' }, admin);
    assert.equal(updatedAgain.createdDate, updated.createdDate);
    assert.equal(updatedAgain.createdBy, updated.createdBy);
    assert.ok(Date.parse(updatedAgain.modifiedDate));
    assert.equal(updatedAgain.modifiedBy, 'Treasury Admin');
    const ownerRecord = await repository.createOwner(ownerInput('Owner One', '+15550000009', 'Phase 1', 'A-09'), admin);
    const ownerSession = { id: ownerRecord.id, app_metadata: { role: 'owner', ownerId: ownerRecord.id } };
    assert.equal('bankBalance' in await repository.getData(ownerSession), false);
  });
});

test('validates duplicate owners and serializes concurrent inserts', async () => {
  await withRepository(async (repository) => {
    const first = await repository.createOwner(ownerInput('Sam Lee', '+1 555 100 0001', 'Phase 1', 'A-01'), admin);
    await assert.rejects(repository.createOwner(ownerInput('Sam Other', '+15551000001', 'Phase 2', 'B-01'), admin), /mobile number is already assigned/);
    await assert.rejects(repository.createOwner({ ...ownerInput('Sam Lee', '+15551000009', 'Phase 2', 'B-09'), name: 'Sam Duplicate', username: 'sam.lee' }, admin), /username is already assigned/);
    await assert.rejects(repository.createOwner(ownerInput('Duplicate Plot', '+15551000002', 'Phase 1', 'A-01'), admin), /plot already has an Owner/);
    const concurrent = await Promise.all([
      repository.createOwner(ownerInput('Rae North', '+15551000003', 'Phase 2', 'B-02'), admin),
      repository.createOwner(ownerInput('Kai West', '+15551000004', 'Phase 3', 'C-03'), admin),
    ]);
    const allOwners = await repository.read();
    assert.equal(allOwners.owners.length, 3);
    assert.equal(new Set(allOwners.owners.map((owner) => owner.ownerId)).size, 3);
    assert.equal(first.createdBy, 'Treasury Admin');
    assert.equal('password' in first, false);
    assert.equal(allOwners.owners[0].password, 'Test-owner-password-1!');
    assert.equal(await verifyPassword('Test-owner-password-1!', allOwners.owners[0].password), true);
    assert.equal(allOwners.owners[0].moveInDate, '2026-11-21');
    assert.equal((await repository.findAccountByMobileNumber('+1 555 100 0001'))?.ownerId, first.id);
    assert.equal('password' in (await repository.getData(admin)).owners[0], false);
    assert.equal((await repository.findOwnerByUsername('SAM.LEE'))?.ownerId, first.id);
    assert.equal(concurrent.length, 2);
  });
});

test('Executive Member accounts can read Admin data and evidence but cannot modify records', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Nia Roe', '+15551000051', 'Phase 2', 'B-51'), admin);
    const executive = await repository.createOwner({
      ...ownerInput('Eli Roe', '+15551000052', '', ''),
      role: 'Executive Member',
      moveInDate: '',
    }, admin);
    const workbook = await readExcelFile(repository.filePath);
    const ownerSheet = workbook.find((sheet) => sheet.sheet === SHEETS.owners.name);
    const plotTypeColumn = ownerSheet.data[0].indexOf('PlotType');
    ownerSheet.data = ownerSheet.data.map((row) => row.filter((_, index) => index !== plotTypeColumn));
    await writeExcelFile(workbook).toFile(repository.filePath);
    await repository.initialize();
    assert.equal((await repository.findAccountByMobileNumber(executive.phone)).role, 'Executive Member');
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const executiveSession = { id: executive.id, app_metadata: { role: 'executive_member', ownerId: executive.id } };
    const generated = await repository.generateQuarterlyMaintenance({
      ownerIds: [owner.id, executive.id],
      quarter: 'Q1',
      financialYear: '2026-27',
    }, admin);
    assert.equal(generated.created.length, 1);
    assert.equal(generated.created[0].ownerId, owner.id);
    await repository.createIncome({
      title: 'Community donation',
      amount: 250,
      financialYear: '2026-27',
      quarter: 'Q1',
    }, ownerSession);
    await repository.updateBankBalance({ bankBalance: 1200 }, admin);
    await addEvidence(repository, EVIDENCE_MODULES.OWNER, owner.id, admin);

    const executiveData = await repository.getData(executiveSession, '2026-27');
    assert.equal(executiveData.ownerCount, 1);
    assert.equal(executiveData.owners.length, 2);
    assert.equal(executiveData.owners.find((item) => item.id === executive.id).role, 'Executive Member');
    assert.equal((await repository.getIncome(executiveSession, '2026-27')).length, 1);
    assert.equal((await repository.getBankBalance(executiveSession)).bankBalance, 1200);
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.OWNER, owner.id, executiveSession)).length, 1);

    await assert.rejects(repository.createOwner(ownerInput('Blocked Owner', '+15550000053', 'Phase 1', 'A-53'), executiveSession), { status: 403 });
    await assert.rejects(repository.updateOwner(owner.id, { ...owner, name: 'Blocked update' }, executiveSession), { status: 403 });
    await assert.rejects(repository.deleteOwner(owner.id, executiveSession), { status: 403 });
    await assert.rejects(repository.createIncome({ title: 'Blocked income', amount: 10, financialYear: '2026-27', quarter: 'Q1' }, executiveSession), { status: 403 });
    await assert.rejects(repository.createExpense({ title: 'Blocked expense', amount: 10 }, executiveSession), { status: 403 });
    await assert.rejects(repository.updateBankBalance({ bankBalance: 900 }, executiveSession), { status: 403 });
    await assert.rejects(repository.addEvidence({
      moduleName: EVIDENCE_MODULES.OWNER,
      referenceId: owner.id,
      evidenceType: 'Payment evidence',
      prepared: [],
      user: executiveSession,
    }), { status: 403 });
  });
});

test('allows owner detail updates when an unchanged username is already duplicated in existing data', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Sam Lee', '+15551000001', 'Phase 1', 'A-01'), admin);
    const duplicate = await repository.createOwner(ownerInput('Sam Other', '+15551000002', 'Phase 2', 'B-02'), admin);
    const anotherOwner = await repository.createOwner(ownerInput('Rae North', '+15551000003', 'Phase 3', 'C-03'), admin);
    await repository.transaction((data) => {
      data.owners.find((item) => item.ownerId === duplicate.id).username = owner.username;
    });

    const updated = await repository.updateOwner(owner.id, { ...owner, name: 'Updated Sam Lee' }, admin);
    assert.equal(updated.name, 'Updated Sam Lee');
    assert.equal(updated.username, owner.username);
    assert.equal(updated.createdDate, owner.createdDate);
    assert.equal(updated.createdBy, owner.createdBy);
    assert.ok(Date.parse(updated.modifiedDate));
    assert.equal(updated.modifiedBy, 'Treasury Admin');
    await assert.rejects(
      repository.updateOwner(owner.id, { ...updated, username: anotherOwner.username }),
      /username is already assigned/,
    );
  });
});

test('loads and updates only the authenticated owner profile without changing linked records', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Nia Roe', '+15551000041', 'Phase 2', 'B-41'), admin);
    const otherOwner = await repository.createOwner(ownerInput('Omar Roe', '+15551000042', 'Phase 3', 'C-42'), admin);
    await repository.transaction((data) => {
      data.owners.find((item) => item.ownerId === otherOwner.id).role = 'Admin';
    });
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const [payment] = (await repository.generateQuarterlyMaintenance({
      ownerId: owner.id, phase: owner.phase, quarter: 'Q1', financialYear: '2026-27',
    }, admin)).created;
    await repository.createExpense({ ownerId: owner.id, title: 'Profile-linked expense', amount: 100, expenseType: 'Road' }, ownerSession);
    const expensesBefore = (await repository.read()).expenses;

    const loaded = await repository.getMyProfile(ownerSession);
    assert.equal(loaded.id, owner.id);
    assert.equal('password' in loaded, false);

    const updated = await repository.updateMyProfile({
      ownerId: otherOwner.id,
      role: 'Admin',
      phase: 'Phase 3',
      plotNumber: 'C-99',
      name: 'Nia Updated',
      mobileNumber: '+15551000043',
      secondaryMobileNumber: '+15551000044',
      email: 'nia.updated@example.com',
      secondaryEmail: 'nia.secondary@example.com',
      address: 'Updated Community Road',
    }, ownerSession);

    assert.equal(updated.id, owner.id);
    assert.equal(updated.name, 'Nia Updated');
    assert.equal(updated.phase, 'Phase 2');
    assert.equal(updated.plotNumber, 'B-41');
    assert.equal(updated.role, 'Member');
    assert.equal(updated.mobileNumber, '+15551000043');
    assert.equal(updated.secondaryMobileNumber, '+15551000044');
    assert.equal(updated.address, 'Updated Community Road');
    const data = await repository.read();
    assert.equal(data.owners.find((item) => item.ownerId === otherOwner.id).name, 'Omar Roe');
    assert.equal(data.maintenance[0].ownerName, 'Nia Updated');
    assert.equal(data.maintenance[0].status, payment.status);
    assert.equal(data.maintenance[0].paymentAmount, payment.paymentAmount);
    assert.deepEqual(data.expenses, expensesBefore);
    await assert.rejects(repository.getMyProfile({ id: owner.id, app_metadata: { role: 'viewer', ownerId: owner.id } }), /Owner or Admin access/);
    const updatedAdminProfile = await repository.updateMyProfile({
      name: 'Omar Admin',
      mobileNumber: '+15551000045',
    }, { id: otherOwner.id, app_metadata: { role: 'admin', ownerId: otherOwner.id } });
    assert.equal(updatedAdminProfile.name, 'Omar Admin');
    assert.equal((await repository.getMyProfile(ownerSession)).name, 'Nia Updated');
    await assert.rejects(repository.updateMyProfile({ mobileNumber: 'bad' }, ownerSession), /valid mobile number/);
    await assert.rejects(repository.updateMyProfile({ secondaryMobileNumber: 'bad' }, ownerSession), /valid secondary mobile number/);
    await assert.rejects(repository.updateMyProfile({ email: 'not-an-email' }, ownerSession), /valid email address/);
  });
});

test('allows an owner or admin to change only their own password after current-password verification', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Password Owner', '+15551000046', 'Phase 1', 'A-46'), admin);
    const adminOwner = await repository.createOwner(ownerInput('Profile Admin', '+15551000047', 'Phase 2', 'B-47'), admin);
    await repository.transaction((data) => {
      data.owners.find((item) => item.ownerId === adminOwner.id).role = 'Admin';
    });
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const adminSession = { id: adminOwner.id, app_metadata: { role: 'admin', ownerId: adminOwner.id } };
    const originalPassword = 'Test-owner-password-1!';
    const newPassword = 'My replacement password 2!';

    await assert.rejects(repository.changeMyPassword({
      currentPassword: 'incorrect password',
      newPassword,
      confirmPassword: newPassword,
    }, ownerSession), /Current password is incorrect/);
    await assert.rejects(repository.changeMyPassword({
      currentPassword: originalPassword,
      newPassword,
      confirmPassword: 'different replacement password',
    }, ownerSession), /do not match/);
    await repository.changeMyPassword({
      currentPassword: originalPassword,
      newPassword,
      confirmPassword: newPassword,
    }, ownerSession);
    const storedOwner = (await repository.read()).owners.find((item) => item.ownerId === owner.id);
    assert.equal(storedOwner.password, newPassword);
    assert.equal(await verifyPassword(originalPassword, storedOwner.password), false);
    assert.equal(await verifyPassword(newPassword, storedOwner.password), true);

    const adminPassword = 'Admin replacement password 3!';
    await repository.changeMyPassword({
      currentPassword: originalPassword,
      newPassword: adminPassword,
      confirmPassword: adminPassword,
    }, adminSession);
    const storedAdmin = (await repository.read()).owners.find((item) => item.ownerId === adminOwner.id);
    assert.equal(storedAdmin.password, adminPassword);
    assert.equal(await verifyPassword(adminPassword, storedAdmin.password), true);
    await assert.rejects(repository.changeMyPassword({
      currentPassword: originalPassword,
      newPassword,
      confirmPassword: newPassword,
    }, { id: 'missing-owner', app_metadata: { role: 'owner', ownerId: 'missing-owner' } }), /Owner profile not found/);
  });
});

test('creates unique expenses and records approvals, rejection history, and payment status', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Ari Nair', '+15551000010', 'Phase 1', 'A-10'), admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    await assert.rejects(repository.createExpense({ ownerId: owner.id, title: 'Other expense', amount: 100, expenseType: 'Other' }, ownerSession), /Enter details for the Other/);
    const expense = await repository.createExpense({ ownerId: owner.id, title: 'Water pump repair', description: 'Replace motor', amount: 12500, expenseType: 'Phase 1' }, ownerSession);
    assert.match(expense.id, /^EXP-/);
    assert.equal(expense.status, 'Pending');
    assert.ok(Date.parse(expense.createdDate));
    assert.equal(expense.createdBy, owner.id);
    assert.equal('attachmentFile' in expense, false);
    const otherExpense = await repository.createExpense({
      title: 'Special purchase', description: 'Custom equipment', amount: 850, expenseType: 'Other',
      expenseTypeDetails: 'Special equipment for the clubhouse', paymentNumber: 'treasury@example',
      financialYear: '2026-27',
    }, ownerSession);
    assert.equal(otherExpense.expenseTypeDetails, 'Special equipment for the clubhouse');
    assert.equal(otherExpense.paymentNumber, 'treasury@example');
    await assert.rejects(repository.updateExpense(otherExpense.id, {
      title: 'Edited purchase', amount: 900, expenseType: 'Other', expenseTypeDetails: '',
      financialYear: '2026-27',
    }, admin), /Enter details for the Other/);
    const editedExpense = await repository.updateExpense(otherExpense.id, {
      title: 'Edited purchase', description: 'Updated custom equipment', amount: 900, expenseType: 'Other',
      expenseTypeDetails: 'Replacement equipment', paymentNumber: '9876543210@upi', financialYear: '2026-27',
    }, admin);
    assert.equal(editedExpense.expense.expenseTypeDetails, 'Replacement equipment');
    assert.equal(editedExpense.expense.paymentNumber, '9876543210@upi');
    assert.equal(editedExpense.expense.createdDate, otherExpense.createdDate);
    assert.equal(editedExpense.expense.createdBy, otherExpense.createdBy);
    assert.ok(Date.parse(editedExpense.expense.modifiedDate));
    assert.equal(editedExpense.expense.modifiedBy, 'Treasury Admin');
    const persistedOtherExpense = (await repository.read()).expenses.find((item) => item.expenseId === otherExpense.id);
    assert.equal(persistedOtherExpense.expenseTypeDetails, 'Replacement equipment');
    assert.equal(persistedOtherExpense.paymentNumber, '9876543210@upi');
    await assert.rejects(repository.updateExpense(otherExpense.id, {
      title: 'Unauthorized update', amount: 1000, expenseType: 'Road', financialYear: '2026-27',
    }, ownerSession), /Administrator access is required/);
    const updatedExpense = await repository.updateExpense(expense.id, {
      title: 'Revised water pump repair', description: 'Updated description', amount: 12600,
      expenseType: 'Phase 1', financialYear: '2026-27',
    }, admin);
    assert.equal('attachmentFile' in updatedExpense.expense, false);
    const rejected = await repository.updateExpenseStatus(expense.id, 'Rejected', 'Missing invoice', admin);
    assert.equal(rejected.status, 'Rejected');
    assert.match(rejected.approvedBy, /^Rejected by:/);
    const next = await repository.createExpense({ ownerId: owner.id, title: 'Gate repair', amount: 3000, expenseType: 'Road' }, ownerSession);
    await repository.updateExpenseStatus(next.id, 'Approved', '', admin);
    await addEvidence(repository, EVIDENCE_MODULES.EXPENSE, next.id, admin);
    const paid = await repository.updateExpenseStatus(next.id, 'Paid', '', admin);
    assert.equal(paid.status, 'Paid');
    assert.equal((await repository.read()).expenses.length, 3);
  });
});

test('associates centralized expense evidence without exposing content in transaction data', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Payment Evidence Owner', '+15551000061', 'Phase 1', 'A-61'), admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const expense = await repository.createExpense({
      ownerId: owner.id,
      title: 'Water pump repair',
      amount: 12500,
      expenseType: 'Road',
      paymentNumber: 'treasury@example',
    }, ownerSession);
    const emptyExpense = await repository.createExpense({
      ownerId: owner.id,
      title: 'Community supplies',
      amount: 500,
      expenseType: 'Road',
    }, ownerSession);
    const [evidence] = await addEvidence(repository, EVIDENCE_MODULES.EXPENSE, expense.id, ownerSession, 'Invoice');
    assert.equal(evidence.fileName, 'proof.pdf');
    const [listedEvidence] = await repository.getEvidence(EVIDENCE_MODULES.EXPENSE, expense.id, ownerSession);
    assert.equal(listedEvidence.mappingId, evidence.mappingId);
    assert.ok(Date.parse(listedEvidence.createdDate));
    assert.ok(Date.parse(listedEvidence.modifiedDate));
    const updatedExpense = (await repository.read()).expenses.find((item) => item.expenseId === expense.id);
    assert.ok(Date.parse(updatedExpense.modifiedDate));
    assert.equal(updatedExpense.modifiedBy, owner.id);
    assert.deepEqual(await repository.getEvidenceCounts(EVIDENCE_MODULES.EXPENSE, [expense.id, emptyExpense.id], ownerSession), {
      [expense.id]: 1,
      [emptyExpense.id]: 0,
    });
    assert.equal(JSON.stringify(await repository.getData(ownerSession)).includes(evidence.evidenceId), false);
    await assert.rejects(repository.getEvidence(EVIDENCE_MODULES.EXPENSE, expense.id, {
      id: 'another-owner', app_metadata: { role: 'owner', ownerId: 'another-owner' },
    }), /access to this transaction evidence/);
    await assert.rejects(repository.removeEvidence(evidence.mappingId, {
      id: 'another-owner', app_metadata: { role: 'owner', ownerId: 'another-owner' },
    }), /access to this transaction evidence/);
    await assert.equal((await repository.readEvidenceByEvidenceId(evidence.evidenceId, ownerSession)).buffer.toString('ascii'), '%PDF-1.7\nEvidence\n%%EOF');
    const data = await repository.read();
    assert.equal(data.evidenceContent.length, 0);
  });
});

test('allows an owner to access only their own income evidence', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Income Evidence Owner', '+15551000051', 'Phase 1', 'A-51'), admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const income = await repository.createIncome({
      title: 'Community event', amount: 2500, incomeDate: '2026-11-22', financialYear: '2026-27',
    }, ownerSession);
    const [evidence] = await addEvidence(repository, EVIDENCE_MODULES.INCOME, income.id, ownerSession, 'Receipt');
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.INCOME, income.id, ownerSession))[0].mappingId, evidence.mappingId);
    assert.equal('evidenceFile' in income, false);

    const updated = await repository.updateIncome(income.id, {
      title: 'Community event updated', amount: 2600, incomeDate: '2026-11-23', financialYear: '2026-27',
    }, ownerSession);
    assert.equal('evidenceFile' in updated, false);
    await assert.rejects(repository.getEvidence(EVIDENCE_MODULES.INCOME, income.id, {
      id: 'another-owner', app_metadata: { role: 'owner', ownerId: 'another-owner' },
    }), /access to this transaction evidence/);
  });
});

test('creates and updates income records by financial quarter', async () => {
  await withRepository(async (repository) => {
    const income = await repository.createIncome({
      title: 'Community event', description: 'Ticket sales', amount: 2500,
      financialYear: '2026-27', quarter: 'Q2', comments: 'Collected at the event',
    }, admin);
    assert.equal(income.quarter, 'Q2');
    assert.equal(income.incomeDate, '2026-07-01');
    assert.equal(income.description, 'Ticket sales');
    assert.equal(income.comments, 'Collected at the event');
    assert.ok(Date.parse(income.createdDate));
    assert.ok(income.createdBy);

    const updated = await repository.updateIncome(income.id, {
      title: income.title, description: income.description, amount: income.amount,
      financialYear: income.financialYear, quarter: 'Q4', comments: income.comments,
    }, admin);
    assert.equal(updated.quarter, 'Q4');
    assert.equal(updated.incomeDate, '2027-01-01');
    assert.equal(updated.createdDate, income.createdDate);
    assert.equal(updated.createdBy, income.createdBy);
    assert.ok(Date.parse(updated.modifiedDate));
    const approved = await repository.updateIncomeStatus(income.id, 'Approved', 'Verified receipt', admin);
    assert.equal(approved.comments, 'Collected at the event');
    assert.equal(approved.approvalComments, 'Verified receipt');
    await assert.rejects(repository.createIncome({
      title: 'Invalid quarter', amount: 100, financialYear: '2026-27', quarter: 'Q5',
    }, admin), /valid financial quarter/);
  });
});

test('associates an Admin-created expense with the logged-in Admin profile', async () => {
  await withRepository(async (repository) => {
    const adminOwner = await repository.createOwner(ownerInput('Expense Admin', '+15551000048', 'Phase 1', 'A-48'), admin);
    const otherOwner = await repository.createOwner(ownerInput('Other Owner', '+15551000049', 'Phase 2', 'B-49'), admin);
    await repository.transaction((data) => {
      data.owners.find((item) => item.ownerId === adminOwner.id).role = 'Admin';
    });
    const adminSession = { id: adminOwner.id, app_metadata: { role: 'admin', ownerId: adminOwner.id } };
    const expense = await repository.createExpense({
      ownerId: otherOwner.id,
      title: 'Admin office expense',
      amount: 900,
      expenseType: 'Road',
    }, adminSession);

    assert.equal(expense.requestedBy, '15551000048');
    assert.notEqual(expense.requestedBy, otherOwner.mobileNumber.replace(/\D/g, ''));
  });
});

test('deletes an Owner and their linked expenses and maintenance records', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Lee Park', '+15551000030', 'Phase 1', 'A-30'), admin);
    await repository.createExpense({ ownerId: owner.id, title: 'Water filter', amount: 800, expenseType: 'EB Work' }, { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } });
    await repository.generateQuarterlyMaintenance({ ownerId: owner.id, phase: owner.phase, quarter: 'Q3', financialYear: '2026-27' }, admin);
    const deleted = await repository.deleteOwner(owner.id);
    assert.deepEqual(deleted, { owner: { id: owner.id, name: owner.name }, deletedExpenses: 1, deletedMaintenance: 1 });
    const remaining = await repository.read();
    assert.equal(remaining.owners.length, 0);
    assert.equal(remaining.expenses.length, 0);
    assert.equal(remaining.maintenance.length, 0);
    await assert.rejects(repository.deleteOwner(owner.id), /Owner not found/);
  });
});

test('deletes individual expense and maintenance records by identifier', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Ari Cole', '+15551000031', 'Phase 2', 'B-31'), admin);
    const expense = await repository.createExpense({ ownerId: owner.id, title: 'Gate repair', amount: 1800, expenseType: 'Road' }, { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } });
    const { created } = await repository.generateQuarterlyMaintenance({ ownerId: owner.id, phase: owner.phase, quarter: 'Q4', financialYear: '2026-27' }, admin);
    assert.equal((await repository.deleteExpense(expense.id)).id, expense.id);
    assert.equal((await repository.deleteMaintenance({ ownerId: owner.id, title: created[0].title, quarter: 'Q4' }, admin)).ownerId, owner.id);
    assert.equal((await repository.read()).expenses.length, 0);
    assert.equal((await repository.read()).maintenance.length, 0);
    await assert.rejects(repository.deleteExpense(expense.id), /Expense request not found/);
    await assert.rejects(repository.deleteMaintenance({ ownerId: owner.id, title: created[0].title, quarter: 'Q4' }, admin), /Maintenance record not found/);
  });
});

test('includes Admin-role users in owner counts and quarterly generation', async () => {
  await withRepository(async (repository) => {
    await repository.transaction((data) => {
      data.owners.push({ ownerId: 'ADM-OWNER-0001', username: 'admin.owner', password: 'Test-owner-password-1!', name: 'Admin Owner', mobileNumber: '+15551000022', email: 'admin.owner@example.invalid', phase: 'Phase 1', plotNumber: 'A-22', address: 'Community Road', secondaryMobileNumber: '', secondaryEmail: '', createdDate: '2026-11-21', createdBy: 'Treasury Admin', role: 'Admin', moveInDate: '2026-11-21' });
    });
    const adminOwner = (await repository.read()).owners.find((item) => item.ownerId === 'ADM-OWNER-0001');
    assert.equal(adminOwner.role, 'Admin');
    const adminData = await repository.getData(admin);
    assert.equal(adminData.owners.length, 1);
    assert.equal(adminData.ownerCount, 1);
    const generated = await repository.generateQuarterlyMaintenance({ ownerIds: [adminOwner.ownerId], phase: 'Phase 1', quarter: 'Q1', financialYear: '2026-27' }, admin);
    assert.equal(generated.created.length, 1);
    assert.equal(generated.created[0].ownerId, adminOwner.ownerId);
  });
});

test('denies quarterly management mutations to Owner sessions', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Denied Owner', '+15551000021', 'Phase 1', 'D-21'), admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id }, user_metadata: { full_name: owner.name } };
    await assert.rejects(repository.saveFinancialYear({ financialYear: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31', quarterlyAmount: 1500, status: 'Active' }, ownerSession), /Administrator access is required/);
    await assert.rejects(repository.generateQuarterlyMaintenance({ ownerId: owner.id, phase: 'Phase 1', quarter: 'Q1', financialYear: '2026-27' }, ownerSession), /Administrator access is required/);
  });
});

test('preserves financial-year creation metadata when configuration is updated', async () => {
  await withRepository(async (repository) => {
    const first = (await repository.saveFinancialYear({
      financialYear: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31', quarterlyAmount: 1500, status: 'Active',
    }, admin));
    const updated = await repository.saveFinancialYear({
      financialYear: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31', quarterlyAmount: 1750, status: 'Active',
    }, admin);

    assert.equal(updated.createdDate, first.createdDate);
    assert.equal(updated.createdBy, first.createdBy);
    assert.ok(Date.parse(updated.modifiedDate));
    assert.equal(updated.modifiedBy, 'Treasury Admin');
    assert.equal((await repository.read()).financialYears[0].quarterlyAmount, 1750);
  });
});

test('generates one ₹1,500 quarterly maintenance record for the selected Owner and scopes Owner data', async () => {
  await withRepository(async (repository) => {
    const mia = await repository.createOwner(ownerInput('Mia Park', '+15551000020', 'Phase 1', 'A-20'), admin);
    await repository.createOwner(ownerInput('Noah Ives', '+15551000021', 'Phase 3', 'C-21'), admin);
    await repository.saveFinancialYear({ financialYear: '2026-27', startDate: '2026-04-01', endDate: '2027-03-31', quarterlyAmount: 1500, status: 'Active' }, admin);
    const request = { ownerId: mia.id, phase: mia.phase, quarter: 'Q2', financialYear: '2026-27' };
    const first = await repository.generateQuarterlyMaintenance(request, admin);
    const duplicate = await repository.generateQuarterlyMaintenance(request, admin);
    assert.equal(first.created.length, 1);
    assert.equal(first.created[0].ownerId, mia.id);
    assert.equal(first.created[0].paymentAmount, QUARTERLY_MAINTENANCE_AMOUNT);
    assert.ok(Date.parse(first.created[0].createdDate));
    assert.equal(first.created[0].createdBy, 'Treasury Admin');
    assert.equal(first.quarterlyAmount, 1500);
    assert.equal(duplicate.created.length, 0);
    assert.equal(duplicate.skipped, 1);
    await assert.rejects(repository.generateQuarterlyMaintenance({ ...request, ownerId: 'OWN-99999' }, admin), /Select a valid Owner/);
    await assert.rejects(repository.generateQuarterlyMaintenance({ ...request, phase: 'Phase 2' }, admin), /Selected phase does not match/);
    const noah = (await repository.read()).owners.find((owner) => owner.name === 'Noah Ives');
    const secondOwnerRecord = await repository.generateQuarterlyMaintenance({ ...request, ownerId: noah.ownerId, phase: noah.phase }, admin);
    assert.equal(secondOwnerRecord.created[0].ownerId, noah.ownerId);
    await addEvidence(repository, EVIDENCE_MODULES.MAINTENANCE, first.created[0].id, admin);
    await repository.updateMaintenanceStatus({ ownerId: first.created[0].ownerId, title: first.created[0].title, quarter: 'Q2', status: 'Paid' }, admin);
    const paidRecord = (await repository.read()).maintenance.find((item) => item.ownerId === mia.id && item.quarter === 'Q2');
    assert.equal(paidRecord.status, 'Paid');
    assert.equal(paidRecord.paidAmount, paidRecord.paymentAmount);
    assert.equal(paidRecord.createdDate, first.created[0].createdDate);
    assert.equal(paidRecord.createdBy, first.created[0].createdBy);
    assert.ok(Date.parse(paidRecord.modifiedDate));
    assert.equal(paidRecord.modifiedBy, 'Treasury Admin');
    const miaSession = {
      id: mia.id,
      phone: mia.phone,
      app_metadata: { role: 'owner', ownerId: mia.id },
      user_metadata: { full_name: mia.name },
    };
    await repository.createExpense({ ownerId: mia.id, title: 'Owner submitted expense', amount: 125, expenseType: 'Security Payment' }, miaSession);
    const ownerData = await repository.getData(miaSession);
    const adminData = await repository.getData(admin);
    const miaMaintenance = await repository.getMyMaintenance(miaSession);
    assert.equal(adminData.owners.length, 2);
    assert.equal(adminData.maintenance.length, 2);
    assert.equal(adminData.expenses.length, 1);
    assert.deepEqual(ownerData.owners.map((item) => item.id), [mia.id]);
    assert.equal(ownerData.owners.every((item) => Object.keys(item).sort().join(',') === 'id,name,phase,plotNumber,plotType'), true);
    assert.deepEqual(ownerData.financialYears, [{ financialYear: '2026-27', quarterlyAmount: 1500 }]);
    assert.deepEqual(ownerData.expenses, []);
    assert.equal(ownerData.maintenance.length, 1);
    assert.equal(miaMaintenance.length, 1);
    assert.equal(miaMaintenance[0].ownerId, mia.id);
    assert.equal(ownerData.maintenance[0].paymentAmount, QUARTERLY_MAINTENANCE_AMOUNT);
    assert.equal(ownerData.maintenance[0].status, 'Paid');
    assert.notDeepEqual(ownerData.overview, adminData.overview);
    assert.equal(ownerData.overview.ownerCount, 1);
    assert.equal(ownerData.overview.maintenance.length, 1);
    assert.equal(ownerData.overview.maintenance[0].ownerId, mia.id);
    assert.equal(ownerData.overview.expenses.length, 0);
    assert.equal('evidenceFile' in ownerData.overview.maintenance[0], false);
  });
});

test('calculates the selected-year financial summary from unique approved transactions only', async () => {
  await withRepository(async (repository) => {
    const financialYear = '2026-27';
    await repository.transaction((data) => {
      data.maintenance.push(
        { ownerId: 'OWN-00001', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q3', financialYear, status: 'Paid', paymentAmount: 1500, paidAmount: 1250 },
        { ownerId: 'OWN-00001', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q3', financialYear, status: 'Paid', paymentAmount: 1500, paidAmount: 1250 },
        { ownerId: 'OWN-00002', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q4', financialYear, status: 'Paid', paymentAmount: 1500 },
        { ownerId: 'OWN-00003', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q1', financialYear, status: 'Paid', paymentAmount: 1500, paidAmount: 1500 },
        { ownerId: 'OWN-00004', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q2', financialYear, status: 'Paid', paymentAmount: 1500, paidAmount: 1500 },
        { ownerId: 'OWN-00005', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q3', financialYear, status: 'Approved', paymentAmount: 1500, paidAmount: 1500 },
        { ownerId: 'OWN-00006', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q4', financialYear, status: 'Pending Approval', paymentAmount: 1500, paidAmount: 1500 },
        { ownerId: 'OWN-00007', title: `Quarterly maintenance FY ${financialYear}`, quarter: 'Q3', financialYear, status: 'Rejected', paymentAmount: 1500, paidAmount: 1500 },
        { ownerId: 'OWN-00008', title: 'Quarterly maintenance FY 2027-28', quarter: 'Q3', financialYear: '2027-28', status: 'Paid', paymentAmount: 5000, paidAmount: 5000 },
      );
      data.income.push(
        { incomeId: 'INC-00001', title: 'Community hall rental', financialYear, quarter: 'Q1', status: 'Approved', amount: 400 },
        { incomeId: 'INC-00001', title: 'Community hall rental duplicate', financialYear, quarter: 'Q1', status: 'Approved', amount: 400 },
        { incomeId: 'INC-00002', title: 'Pending income', financialYear, status: 'Pending', amount: 900 },
        { incomeId: 'INC-00003', title: 'Rejected income', financialYear, status: 'Rejected', amount: 100 },
        { incomeId: 'INC-00004', title: 'Next year income', financialYear: '2027-28', status: 'Approved', amount: 2000 },
      );
      data.expenses.push(
        { expenseId: 'EXP-00001', title: 'Approved expense', financialYear, status: 'Approved', amount: 300 },
        { expenseId: 'EXP-00001', title: 'Approved expense duplicate', financialYear, status: 'Approved', amount: 300 },
        { expenseId: 'EXP-00002', title: 'Paid expense', financialYear, status: 'Paid', amount: 200 },
        { expenseId: 'EXP-00003', title: 'Pending expense', financialYear, status: 'Pending', amount: 500 },
        { expenseId: 'EXP-00004', title: 'Rejected expense', financialYear, status: 'Rejected', amount: 600 },
        { expenseId: 'EXP-00005', title: 'Next year expense', financialYear: '2027-28', status: 'Paid', amount: 1000 },
      );
    });

    const result = await repository.getData(admin, financialYear);
    assert.deepEqual(result.financialSummary, {
      maintenanceIncomeAmount: 2750,
      otherIncomeAmount: 400,
      totalIncomeAmount: 3150,
      totalExpenseAmount: 500,
      currentOutstanding: 2650,
    });
  });
});

test('allows Admins to approve or reject their own income requests', async () => {
  await withRepository(async (repository) => {
    const adminSession = {
      id: admin.id,
      app_metadata: { role: 'admin', ownerId: admin.id },
      user_metadata: { full_name: 'Treasury Admin' },
    };
    const approvedIncome = await repository.createIncome({
      title: 'Hall rental', description: 'Community hall booking', amount: 5000,
      incomeDate: '2026-11-21', financialYear: '2026-27', comments: 'October booking',
    }, adminSession);
    assert.equal(approvedIncome.status, 'Pending');
    const approved = await repository.updateIncomeStatus(approvedIncome.id, 'Approved', '', adminSession);
    assert.equal(approved.status, 'Approved');
    assert.equal(approved.approvedBy, 'Treasury Admin');

    const rejectedIncome = await repository.createIncome({
      title: 'Event proceeds', amount: 2500, incomeDate: '2026-11-22', financialYear: '2026-27',
    }, adminSession);
    const rejected = await repository.updateIncomeStatus(rejectedIncome.id, 'Rejected', 'Missing receipt', adminSession);
    assert.equal(rejected.status, 'Rejected');
    assert.equal(rejected.approvalComments, 'Missing receipt');

    const owner = await repository.createOwner(ownerInput('Income Owner', '+15551000025', 'Phase 1', 'A-25'), admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    await assert.rejects(repository.updateIncomeStatus(approvedIncome.id, 'Rejected', '', ownerSession), /Administrator access is required/);
  });
});

test('migrates legacy 12-column Income Details rows and preserves values', async () => {
  await withRepository(async (repository, filePath) => {
    const workbook = await readExcelFile(filePath);
    const incomeData = workbook.find((sheet) => sheet.sheet === 'Income Details');
    void incomeData;
  });

  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-income-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
      { sheet: SHEETS.financialYears.name, data: [SHEETS.financialYears.headers] },
      { sheet: SHEETS.income.name, data: [SHEETS.income.headers.slice(0, 12), ['INC-00001', 'Legacy income', 'Old record', 5000, '2026-11-21', '2026-27', 'Pending', 'OWN-00001', '', '', '2026-11-21', 'Legacy note']] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const income = (await repository.read()).income;
    assert.equal(income.length, 1);
    assert.equal(income[0].title, 'Legacy income');
    assert.equal(income[0].quarter, 'Q3');
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.income.name).data[0], SHEETS.income.headers);
    assert.equal('evidenceFile' in income[0], false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('recognizes existing Admin-role accounts without bootstrapping credentials', async () => {
  await withRepository(async (repository) => {
    const member = await repository.createOwner(ownerInput('Mia Park', '+15551000020', 'Phase 1', 'A-20'), admin);
    const password = 'Admin-Test-Password-01!';
    await repository.transaction((data) => {
      data.owners.push({
        ownerId: 'ADM-00001', username: 'treasury.admin', password,
        name: 'Treasury Admin', mobileNumber: '', email: '', phase: '', plotNumber: '',
        address: '', secondaryMobileNumber: '', secondaryEmail: '', createdDate: '2026-11-21',
        createdBy: 'Database', role: ' admin ',
      });
    });
    const stored = (await repository.read()).owners.find((account) => account.role === 'Admin');

    assert.equal(stored.username, 'treasury.admin');
    assert.equal(await verifyPassword(password, stored.password), true);
    assert.equal((await repository.findAccountByUsername('treasury.admin', 'admin')).ownerId, 'ADM-00001');
    assert.equal((await repository.findOwnerByUsername('treasury.admin'))?.ownerId, 'ADM-00001');
    await assert.rejects(repository.deleteOwner('ADM-00001'), /Admin accounts cannot be deleted/);

    const adminData = await repository.getData({ id: 'ADM-00001', app_metadata: { role: 'admin' }, user_metadata: { full_name: 'Treasury Admin' } });
    assert.equal(adminData.owners.length, 2);
    assert.equal(adminData.ownerCount, 2);
    assert.equal(adminData.adminAccounts.length, 0);
    assert.equal(adminData.overview.ownerCount, 2);
    assert.equal(adminData.owners[0].id, member.id);
  });
});

test('shows Admin-role owner maintenance through the FY title fallback', async () => {
  await withRepository(async (repository) => {
    await repository.transaction((data) => {
      data.owners.push({ ownerId: 'ADM-OWNER-0002', username: 'admin.owner2', password: 'Test-owner-password-1!', name: 'Admin Owner Two', mobileNumber: '+15551000023', email: 'admin.owner2@example.invalid', phase: 'Phase 2', plotNumber: 'A-23', address: 'Community Road', secondaryMobileNumber: '', secondaryEmail: '', createdDate: '2026-11-21', createdBy: 'Treasury Admin', role: 'Admin', moveInDate: '2026-11-21' });
      data.maintenance.push({ ownerId: 'ADM-OWNER-0002', ownerName: 'Admin Owner Two', title: 'Quarterly maintenance FY 2026-27', quarter: 'Q1', plotNumber: 'A-23', phaseNumber: '2', paymentAmount: 1500, status: 'Pending', createdDate: '2026-11-21', createdBy: 'Treasury Admin', paymentDate: '', paymentMethod: '', reference: '', financialYear: '' });
    });
    const result = await repository.getData({ id: 'ADM-OWNER-0002', app_metadata: { role: 'admin', ownerId: 'ADM-OWNER-0002' }, user_metadata: { full_name: 'Admin Owner Two' } }, '2026-27');
    assert.equal(result.maintenance.length, 1);
    assert.equal(result.maintenance[0].ownerId, 'ADM-OWNER-0002');
  });
});

test('separates My Maintenance and Owners Maintenance API scopes', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Scoped Owner', '+15551000024', 'Phase 1', 'A-24'), admin);
    await repository.generateQuarterlyMaintenance({ ownerId: owner.id, phase: 'Phase 1', quarter: 'Q1', financialYear: '2026-27' }, admin);
    await repository.generateQuarterlyMaintenance({ ownerId: owner.id, phase: 'Phase 1', quarter: 'Q2', financialYear: '2022-23' }, admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id }, user_metadata: { full_name: owner.name } };
    const mine = await repository.getMyMaintenance(ownerSession, '2026-27');
    assert.equal(mine.length, 1);
    assert.equal(mine[0].ownerId, owner.id);
    assert.equal((await repository.getMyMaintenance(ownerSession)).length, 2);
    const all = await repository.getOwnersMaintenance('2026-27');
    assert.equal(all.length >= 1, true);

    const adminOwner = await repository.createOwner(ownerInput('Admin Owner', '+15551000034', 'Phase 2', 'B-34'), admin);
    await repository.transaction((data) => {
      data.owners.find((item) => item.ownerId === adminOwner.id).role = 'Admin';
    });
    await repository.generateQuarterlyMaintenance({ ownerId: adminOwner.id, phase: adminOwner.phase, quarter: 'Q3', financialYear: '2026-27' }, admin);
    const adminOwnerSession = { id: adminOwner.id, app_metadata: { role: 'admin', ownerId: adminOwner.id } };
    const adminMine = await repository.getMyMaintenance(adminOwnerSession);
    assert.equal(adminMine.length, 1);
    assert.equal(adminMine[0].ownerId, adminOwner.id);
  });
});

test('allows an Owner to submit payment details after attaching their own evidence', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Nia Roe', '+15551000041', 'Phase 2', 'B-41'), admin);
    const otherOwner = await repository.createOwner(ownerInput('Omar Roe', '+15551000042', 'Phase 3', 'C-42'), admin);
    const generated = await repository.generateQuarterlyMaintenance({ ownerId: owner.id, phase: owner.phase, quarter: 'Q1', financialYear: '2026-27' }, admin);
    const payment = generated.created[0];
    const ownerSession = { id: owner.id, phone: owner.phone, app_metadata: { role: 'owner', ownerId: owner.id }, user_metadata: { full_name: owner.name } };
    await assert.rejects(repository.updateOwnerMaintenanceDetails({ title: payment.title, quarter: payment.quarter, paymentDate: '2026-11-09', paymentMethod: 'UPI', paidAmount: 1500 }, ownerSession), /Add payment evidence/);
    const [evidence] = await addEvidence(repository, EVIDENCE_MODULES.MAINTENANCE, payment.id, ownerSession);
    const updated = await repository.updateOwnerMaintenanceDetails({
      title: payment.title,
      quarter: payment.quarter,
      paymentDate: '2026-11-09',
      paymentMethod: 'UPI',
      paidAmount: 1500,
      reference: 'UPI-00041',
      remarks: 'Quarterly maintenance payment',
    }, ownerSession);
    assert.equal('evidenceFile' in updated.payment, false);
    assert.equal(updated.payment.paymentDate, '2026-11-09');
    assert.equal(updated.payment.paymentMethod, 'UPI');
    assert.equal(updated.payment.paidAmount, 1500);
    assert.equal(updated.payment.remarks, 'Quarterly maintenance payment');
    assert.equal(updated.payment.status, 'Pending Approval');
    await assert.rejects(repository.updateOwnerMaintenanceDetails({
      title: payment.title,
      quarter: payment.quarter,
      paymentDate: '2026-11-09',
      paymentMethod: 'UPI',
      paidAmount: 1500,
    }, ownerSession), /awaiting Admin approval/);
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.MAINTENANCE, payment.id, ownerSession))[0].mappingId, evidence.mappingId);
    await assert.rejects(repository.getEvidence(EVIDENCE_MODULES.MAINTENANCE, payment.id, {
      app_metadata: { role: 'owner', ownerId: otherOwner.id },
    }), /access to this transaction evidence/);
    await assert.rejects(repository.updateOwnerMaintenanceDetails({
      title: payment.title,
      quarter: payment.quarter,
      paymentDate: '2026-11-09',
      paymentMethod: 'UPI',
      paidAmount: 1500,
    }, { app_metadata: { role: 'owner', ownerId: otherOwner.id } }), /not found for this Owner/);
    await repository.updateMaintenanceStatus({ ownerId: owner.id, title: payment.title, quarter: payment.quarter, status: 'Paid' }, admin);
    await assert.rejects(repository.updateOwnerMaintenanceDetails({
      title: payment.title,
      quarter: payment.quarter,
      paymentDate: '2026-11-10',
      paymentMethod: 'UPI',
      paidAmount: 1500,
    }, ownerSession), /Only pending/);
  });
});

test('allows an Admin to save NA without changing other maintenance records', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Nia Roe', '+15551000041', 'Phase 2', 'B-41'), admin);
    const q1 = (await repository.generateQuarterlyMaintenance({
      ownerId: owner.id, phase: owner.phase, quarter: 'Q1', financialYear: '2026-27',
    }, admin)).created[0];
    const q2 = (await repository.generateQuarterlyMaintenance({
      ownerId: owner.id, phase: owner.phase, quarter: 'Q2', financialYear: '2026-27',
    }, admin)).created[0];
    const ownerSession = {
      id: owner.id,
      app_metadata: { role: 'owner', ownerId: owner.id },
    };

    const updated = await repository.updateMaintenanceStatus({
      ownerId: owner.id,
      title: q1.title,
      quarter: q1.quarter,
      status: 'NA',
    }, admin);
    const savedRecords = await repository.getMyMaintenance(ownerSession, '2026-27');

    assert.equal(updated.status, 'NA');
    assert.equal(updated.createdDate, q1.createdDate);
    assert.equal(updated.createdBy, q1.createdBy);
    assert.equal(savedRecords.find((record) => record.quarter === 'Q1').status, 'NA');
    assert.equal(savedRecords.find((record) => record.quarter === 'Q2').status, 'Pending');
    await assert.rejects(repository.updateMaintenanceStatus({
      ownerId: owner.id, title: q1.title, quarter: q1.quarter, status: 'Unknown',
    }, admin), /Choose Pending, Pending Approval, Approved, Rejected, Paid, or NA/);
  });
});

test('allows an Admin to edit payment details and evidence while marking an unpaid record Paid', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Asha Dev', '+15551000045', 'Phase 1', 'A-45'), admin);
    const payment = (await repository.generateQuarterlyMaintenance({
      ownerId: owner.id, phase: owner.phase, quarter: 'Q1', financialYear: '2026-27',
    }, admin)).created[0];
    const details = {
      ownerId: owner.id,
      title: payment.title,
      quarter: payment.quarter,
      paymentDate: '2026-11-12',
      paymentMethod: 'UPI',
      paidAmount: 1500,
      reference: 'UPI-00045',
      remarks: 'Verified by Admin',
    };

    await assert.rejects(repository.updateAdminMaintenanceDetails(details, {
      app_metadata: { role: 'owner', ownerId: owner.id },
    }), /Administrator access is required/);
    await addEvidence(repository, EVIDENCE_MODULES.MAINTENANCE, payment.id, admin);
    const updated = await repository.updateAdminMaintenanceDetails(details, admin);
    assert.equal(updated.payment.paymentDate, '2026-11-12');
    assert.equal(updated.payment.paymentMethod, 'UPI');
    assert.equal(updated.payment.paidAmount, 1500);
    assert.equal(updated.payment.reference, 'UPI-00045');
    assert.equal(updated.payment.remarks, 'Verified by Admin');
    assert.equal(updated.payment.status, 'Paid');
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.MAINTENANCE, payment.id, admin)).length, 1);
    await addEvidence(repository, EVIDENCE_MODULES.MAINTENANCE, payment.id, admin, 'Supporting document', Buffer.from('%PDF-1.7\nAdmin update\n%%EOF'));
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.MAINTENANCE, payment.id, admin)).length, 2);
    await assert.rejects(repository.updateAdminMaintenanceDetails(details, admin), /Paid maintenance records are read-only/);
  });
});

test('allows an owner to resubmit rejected evidence but prevents updates after approval', async () => {
  await withRepository(async (repository) => {
    const owner = await repository.createOwner(ownerInput('Nora Kim', '+15551000043', 'Phase 1', 'A-43'), admin);
    const ownerSession = { id: owner.id, app_metadata: { role: 'owner', ownerId: owner.id } };
    const [payment] = (await repository.generateQuarterlyMaintenance({
      ownerId: owner.id, phase: owner.phase, quarter: 'Q2', financialYear: '2026-27',
    }, admin)).created;
    await addEvidence(repository, EVIDENCE_MODULES.MAINTENANCE, payment.id, ownerSession);
    const submission = {
      title: payment.title,
      quarter: payment.quarter,
      paymentDate: '2026-11-10',
      paymentMethod: 'Bank transfer',
      paidAmount: 1500,
    };
    await repository.updateOwnerMaintenanceDetails(submission, ownerSession);
    await repository.updateMaintenanceStatus({
      ownerId: owner.id, title: payment.title, quarter: payment.quarter, status: 'Rejected',
    }, admin);
    await addEvidence(repository, EVIDENCE_MODULES.MAINTENANCE, payment.id, ownerSession, 'Payment evidence', Buffer.from('%PDF-1.7\nReplacement proof\n%%EOF'));
    const resubmitted = await repository.updateOwnerMaintenanceDetails(submission, ownerSession);
    assert.equal(resubmitted.payment.status, 'Pending Approval');
    assert.equal((await repository.getEvidence(EVIDENCE_MODULES.MAINTENANCE, payment.id, ownerSession)).length, 2);
    await repository.updateMaintenanceStatus({
      ownerId: owner.id, title: payment.title, quarter: payment.quarter, status: 'Paid',
    }, admin);
    await assert.rejects(repository.updateOwnerMaintenanceDetails({
      ...submission,
    }, ownerSession), /Only pending or rejected/);
  });
});

test('allows an Admin to submit only their own maintenance payment and prevents self-approval', async () => {
  await withRepository(async (repository) => {
    const adminOwner = await repository.createOwner(ownerInput('Admin Payment Owner', '+15551000044', 'Phase 1', 'A-44'), admin);
    await repository.transaction((data) => {
      data.owners.find((item) => item.ownerId === adminOwner.id).role = 'Admin';
    });
    const ownerPayment = (await repository.generateQuarterlyMaintenance({
      ownerId: adminOwner.id,
      phase: adminOwner.phase,
      quarter: 'Q1',
      financialYear: '2026-27',
    }, admin)).created[0];
    const otherOwner = await repository.createOwner(ownerInput('Other Payment Owner', '+15551000045', 'Phase 2', 'B-45'), admin);
    const otherPayment = (await repository.generateQuarterlyMaintenance({
      ownerId: otherOwner.id,
      phase: otherOwner.phase,
      quarter: 'Q2',
      financialYear: '2026-27',
    }, admin)).created[0];
    const adminOwnerSession = {
      id: adminOwner.id,
      app_metadata: { role: 'admin', ownerId: adminOwner.id },
    };
    await addEvidence(repository, EVIDENCE_MODULES.MAINTENANCE, ownerPayment.id, adminOwnerSession);
    const submission = {
      title: ownerPayment.title,
      quarter: ownerPayment.quarter,
      paymentDate: '2026-11-10',
      paymentMethod: 'UPI',
      paidAmount: 1500,
    };
    const updated = await repository.updateOwnerMaintenanceDetails(submission, adminOwnerSession);
    assert.equal(updated.payment.status, 'Pending Approval');
    await assert.rejects(repository.updateOwnerMaintenanceDetails({
      ...submission,
      title: otherPayment.title,
      quarter: otherPayment.quarter,
    }, adminOwnerSession), /not found for this Owner/);
    const ownPaymentInput = {
      ownerId: adminOwner.id,
      title: ownerPayment.title,
      quarter: ownerPayment.quarter,
    };
    const staleIdentitySession = {
      ...adminOwnerSession,
      app_metadata: { ...adminOwnerSession.app_metadata, ownerId: 'stale-owner-id' },
    };
    await assert.rejects(repository.updateMaintenanceStatus({
      ...ownPaymentInput,
      status: 'Paid',
    }, staleIdentitySession), /cannot approve or reject your own/);
    await assert.rejects(repository.updateMaintenanceStatus({
      ...ownPaymentInput,
      status: 'Rejected',
    }, staleIdentitySession), /cannot approve or reject your own/);
    await assert.rejects(repository.updateAdminMaintenanceDetails(ownPaymentInput, staleIdentitySession), /cannot approve or reject your own/);
  });
});

test('adds the Username column to existing workbooks without losing Owner rows', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-legacy-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const oldHeaders = ownerHeadersWithoutPlotType.slice(0, -1).filter((header) => !['User Name', 'Password'].includes(header));
  const legacyOwner = ['OWN-00007', 'Legacy Owner', '+15551000007', 'legacy@example.invalid', 'Phase 2', 'B-07', 'Old road', '', '', '2026-01-02', 'Admin'];
  try {
    await writeExcelFile([
      { sheet: 'Owner Details', data: [oldHeaders, legacyOwner] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const workbook = await readExcelFile(filePath);
    const ownerSheet = workbook.find((sheet) => sheet.sheet === SHEETS.owners.name);
    assert.deepEqual(ownerSheet.data[0], SHEETS.owners.headers);
    assert.equal((await repository.read()).owners[0].ownerId, 'OWN-00007');
    assert.equal((await repository.read()).owners[0].username, '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('renames the intermediate Username header to User Name and preserves its value', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-user-name-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const previousHeaders = ownerHeadersWithoutPlotType.slice(0, -1).filter((header) => header !== 'Password').map((header) => header === 'User Name' ? 'Username' : header);
  const ownerRow = ['OWN-00008', 'legacy.login', 'Prior Username Owner', '+15551000008', 'prior@example.invalid', 'Phase 3', 'C-08', 'Old road', '', '', '2026-01-03', 'Admin'];
  try {
    await writeExcelFile([
      { sheet: 'Owner Details', data: [previousHeaders, ownerRow] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.owners.name).data[0], SHEETS.owners.headers);
    assert.equal((await repository.findOwnerByUsername('LEGACY.LOGIN'))?.ownerId, 'OWN-00008');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('adds the Role column to existing workbooks and defaults existing accounts to Member', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-role-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const previousHeaders = ownerHeadersWithoutPlotType.slice(0, -1).filter((header) => header !== 'Role');
  const ownerRow = ['OWN-00009', 'legacy.member', '', 'Legacy Member', '+15551000009', 'member@example.invalid', 'Phase 1', 'A-09', 'Old road', '', '', '2026-01-04', 'Admin'];
  try {
    await writeExcelFile([
      { sheet: 'Owner Details', data: [previousHeaders, ownerRow] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.owners.name).data[0], SHEETS.owners.headers);
    assert.equal((await repository.read()).owners[0].role, 'Member');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('preserves the existing PlotType column during sign-in reads and owner updates', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-plot-type-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const ownerRow = [
    'OWN-00011', 'plot.type.owner', 'Test-owner-password-1!', 'Plot Type Owner', '+15551000011',
    'plot.type@example.invalid', 'Phase 1', 'A-11', 'Community Road', '', '', '2026-01-05',
    'Treasury Admin', 'Member', '2026-01-01', 'Villa',
  ];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers, ownerRow] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();

    const account = await repository.findAccountByMobileNumber('+15551000011');
    assert.equal(account.plotType, 'Villa');
    await repository.updateOwner(account.ownerId, {
      username: account.username,
      name: 'Updated Plot Type Owner',
      mobileNumber: account.mobileNumber,
      email: account.email,
      phase: account.phase,
      plotNumber: account.plotNumber,
      address: account.address,
      secondaryMobileNumber: '',
      secondaryEmail: '',
      moveInDate: account.moveInDate,
    });

    const updatedAccount = await repository.findAccountByMobileNumber('+15551000011');
    assert.equal(updatedAccount.name, 'Updated Plot Type Owner');
    assert.equal(updatedAccount.plotType, 'Villa');
    await repository.updateOwner(updatedAccount.ownerId, {
      username: updatedAccount.username,
      name: updatedAccount.name,
      mobileNumber: updatedAccount.mobileNumber,
      email: updatedAccount.email,
      phase: updatedAccount.phase,
      plotNumber: updatedAccount.plotNumber,
      address: updatedAccount.address,
      secondaryMobileNumber: updatedAccount.secondaryMobileNumber,
      secondaryEmail: updatedAccount.secondaryEmail,
      moveInDate: updatedAccount.moveInDate,
      plotType: 'Movedout',
    });
    const changedAccount = await repository.findAccountByMobileNumber('+15551000011');
    assert.equal(changedAccount.plotType, 'Movedout');
    await assert.rejects(repository.updateOwner(changedAccount.ownerId, {
      username: changedAccount.username,
      name: changedAccount.name,
      mobileNumber: changedAccount.mobileNumber,
      email: changedAccount.email,
      phase: changedAccount.phase,
      plotNumber: changedAccount.plotNumber,
      address: changedAccount.address,
      secondaryMobileNumber: changedAccount.secondaryMobileNumber,
      secondaryEmail: changedAccount.secondaryEmail,
      moveInDate: changedAccount.moveInDate,
      plotType: 'Invalid',
    }), /Choose Movedin, UnderConstruction, or Movedout/);
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.owners.name).data[0], SHEETS.owners.headers);
    assert.equal(workbook.find((sheet) => sheet.sheet === SHEETS.owners.name).data[1][SHEETS.owners.fields.indexOf('plotType')], 'Movedout');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('adds Owner payment detail columns to existing Maintenance sheets without losing records', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-maintenance-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const legacyHeaders = SHEETS.maintenance.headers.slice(0, 10);
  const paymentRow = ['OWN-00010', 'Legacy Payment Owner', 'Quarterly maintenance FY 2026-27', 'Q1', 'A-10', '1', 1500, 'Pending', '2026-04-01', 'Admin'];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [legacyHeaders, paymentRow] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const workbook = await readExcelFile(filePath);
    const maintenanceSheet = workbook.find((sheet) => sheet.sheet === SHEETS.maintenance.name);
    assert.deepEqual(maintenanceSheet.data[0], SHEETS.maintenance.headers);
    const migratedPayment = (await repository.read()).maintenance[0];
    assert.equal(migratedPayment.ownerId, 'OWN-00010');
    assert.equal(migratedPayment.paymentAmount, 1500);
    assert.equal(migratedPayment.paymentDate, '');
    assert.equal('evidenceFile' in migratedPayment, false);
    assert.equal(migratedPayment.paidAmount, '');
    assert.equal(migratedPayment.remarks, '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('removes legacy maintenance attachment columns while preserving transaction details', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-maintenance-evidence-schema-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const maintenanceHeaders = [
    'Owner ID', 'Owner Name', 'Title', 'Quarter', 'Plot Number', 'Phase Number', 'Payment Amount', 'Status',
    'Created Date', 'Created By', 'Payment Date', 'Payment Method', 'Reference', 'Evidence Name', 'Evidence File', 'Financial Year',
  ];
  const maintenanceRow = [
    'OWN-00010', 'Payment Owner', 'Quarterly maintenance FY 2026-27', 'Q1', 'A-10', '1', 1500, 'Pending Approval',
    '2026-04-01', 'Admin', '2026-04-02', 'UPI', 'UPI-00010', 'payment-proof.jpg',
    'data:image/jpeg;base64,/9j/2Q==', '2026-27',
  ];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [maintenanceHeaders, maintenanceRow] },
      { sheet: SHEETS.income.name, data: [SHEETS.income.headers] },
      { sheet: SHEETS.financialYears.name, data: [SHEETS.financialYears.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const payment = (await repository.read()).maintenance[0];
    assert.equal('evidenceName' in payment, false);
    assert.equal('evidenceFile' in payment, false);
    assert.equal(payment.financialYear, '2026-27');
    assert.equal(payment.paidAmount, '');
    assert.equal(payment.remarks, '');
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.maintenance.name).data[0], SHEETS.maintenance.headers);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('migrates legacy Maintenance sheets where Evidence File replaced the Evidence Name column', async () => {
  for (const includeFinancialYear of [false, true]) {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-maintenance-evidence-header-'));
    const filePath = path.join(directory, 'treasury.xlsx');
    const headers = [
      ...SHEETS.maintenance.headers.slice(0, 13),
      'Evidence File',
      ...(includeFinancialYear ? ['Financial Year'] : []),
    ];
    const paymentRow = [
      'OWN-00012', 'Legacy Evidence Owner', 'Quarterly maintenance FY 2026-27', 'Q1', 'A-12', '1',
      1500, 'Pending Approval', '2026-04-01', 'Admin', '2026-04-02', 'UPI', 'REF-12',
      '123e4567-e89b-12d3-a456-426614174012.jpg',
      ...(includeFinancialYear ? ['2026-27'] : []),
    ];
    try {
      await writeExcelFile([
        { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
        { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
        { sheet: SHEETS.maintenance.name, data: [headers, paymentRow] },
      ]).toFile(filePath);
      const repository = new ExcelTreasuryRepository(filePath);
      await repository.initialize();

      const payment = (await repository.read()).maintenance[0];
      assert.equal(payment.ownerId, 'OWN-00012');
      assert.equal('evidenceName' in payment, false);
      assert.equal('evidenceFile' in payment, false);
      assert.equal(payment.financialYear, '2026-27');
      const workbook = await readExcelFile(filePath);
      assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.maintenance.name).data[0], SHEETS.maintenance.headers);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test('preserves existing plain-text Owner passwords in the Excel database', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-password-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const password = 'legacy-pass';
  const ownerRow = ['OWN-00009', 'legacy.owner', password, 'Legacy Owner', '+15551000009', 'legacy@example.invalid', 'Phase 1', 'A-09', 'Old road', '', '', '2026-01-03', 'Admin'];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers, ownerRow] },
      { sheet: SHEETS.expenses.name, data: [SHEETS.expenses.headers] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const migratedOwner = (await repository.read()).owners[0];
    assert.equal(await verifyPassword(password, migratedOwner.password), true);
    assert.equal(migratedOwner.password, password);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('removes legacy Expense attachment columns without losing records', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-expense-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const legacyHeaders = SHEETS.expenses.headers.slice(0, 8);
  const expenseRow = ['EXP-00010', 'Legacy expense', 'Legacy description', '', 900, '', '+15551000010', 'Pending'];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [legacyHeaders, expenseRow] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.expenses.name).data[0], SHEETS.expenses.headers);
    const migratedExpense = (await repository.read()).expenses[0];
    assert.equal(migratedExpense.expenseId, 'EXP-00010');
    assert.equal(migratedExpense.title, 'Legacy expense');
    assert.equal('attachmentName' in migratedExpense, false);
    assert.equal('attachmentFile' in migratedExpense, false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('preserves Expense Type while discarding legacy attachment values', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-expense-type-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const priorHeaders = ['Expense ID', 'Title', 'Description', 'Comment', 'Amount', 'Approved By', 'Requested By', 'Status', 'Attachment Name', 'Attachment File', 'Expense Type', 'Financial Year'];
  const expenseRow = ['EXP-00011', 'Existing expense', 'Invoice review', '', 450, '', '+15551000011', 'Pending', 'invoice.pdf', '123e4567-e89b-12d3-a456-426614174000.pdf', 'Road', '2026-27'];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [priorHeaders, expenseRow] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.expenses.name).data[0], SHEETS.expenses.headers);
    const migratedExpense = (await repository.read()).expenses[0];
    assert.equal(migratedExpense.expenseId, 'EXP-00011');
    assert.equal('attachmentName' in migratedExpense, false);
    assert.equal('attachmentFile' in migratedExpense, false);
    assert.equal(migratedExpense.expenseType, 'Road');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('removes duplicate legacy attachment headers from Expense Details', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-treasury-expense-duplicate-attachments-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const headers = [
    'Expense ID', 'Title', 'Description', 'Comment', 'Amount', 'Approved By', 'Requested By', 'Status',
    'Attachment Name', 'Attachment Name', 'Attachment 2 Name', 'Attachment 2 File',
    'Payment Evidence Name', 'Payment Evidence File', 'Payment Evidence 2 Name', 'Payment Evidence 2 File',
    'Expense Type', 'Financial Year',
  ];
  const expenseRow = [
    'EXP-00013', 'Existing expense', 'Invoice review', '', 450, '', '+15551000013', 'Pending',
    'receipt.pdf', 'receipt-copy.pdf', 'invoice.pdf', 'legacy-content',
    'payment.pdf', 'payment-content', 'payment-2.pdf', 'payment-2-content',
    'Road', '2026-27',
  ];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [headers, expenseRow] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.expenses.name).data[0], SHEETS.expenses.headers);
    const migratedExpense = (await repository.read()).expenses[0];
    assert.equal(migratedExpense.expenseId, 'EXP-00013');
    assert.equal(migratedExpense.expenseType, 'Road');
    assert.equal(migratedExpense.financialYear, '2026-27');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('migrates Expense Details with reordered headers and empty extra columns', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-expense-reordered-headers-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const headers = [
    'Payment Number / UPI ID', 'Status', 'Other expense type', 'Expense ID', 'Title',
    'Description', 'Comment', 'Amount', 'Approved By', 'Requested By', 'Attachment File',
    'Attachment Name', 'Unused Column',
  ];
  const values = {
    'Payment Number / UPI ID': 'owner@upi',
    Status: 'Pending',
    'Other expense type': 'Community event',
    'Expense ID': 'EXP-00012',
    Title: 'Event supplies',
    Description: 'Shared supplies',
    Comment: '',
    Amount: 650,
    'Approved By': '',
    'Requested By': '+15551000012',
    'Attachment File': '123e4567-e89b-12d3-a456-426614174012.pdf',
    'Attachment Name': 'receipt.pdf',
    'Unused Column': '',
  };
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [headers, headers.map((header) => values[header])] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();

    const migratedExpense = (await repository.read()).expenses[0];
    assert.equal(migratedExpense.expenseId, 'EXP-00012');
    assert.equal(migratedExpense.expenseTypeDetails, 'Community event');
    assert.equal(migratedExpense.paymentNumber, 'owner@upi');
    assert.equal('attachmentFile' in migratedExpense, false);
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.expenses.name).data[0], SHEETS.expenses.headers);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('rejects unknown populated Expense Details columns instead of discarding data', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-expense-unknown-column-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const headers = [...SHEETS.expenses.headers.slice(0, 8), 'Custom Cost Center'];
  const expenseRow = ['EXP-00013', 'Expense', 'Description', '', 900, '', '+15551000013', 'Pending', 'Community'];
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      { sheet: SHEETS.expenses.name, data: [headers, expenseRow] },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
    ]).toFile(filePath);
    const repository = new ExcelTreasuryRepository(filePath);
    await assert.rejects(repository.initialize(), /unsupported columns with data: Custom Cost Center/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('backs up and removes legacy attachment data while preserving transactions', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-two-file-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  const legacyBase64 = Buffer.from('%PDF-1.7 legacy attachment').toString('base64');
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      {
        sheet: SHEETS.expenses.name,
        data: [[
          'Expense ID', 'Title', 'Description', 'Comment', 'Amount', 'Approved By', 'Requested By', 'Status',
          'Attachment Name', 'Attachment File', 'Attachment 2 Name', 'Attachment 2 File', 'Expense Type', 'Financial Year',
        ], [
          'EXP-00061', 'Legacy expense', 'Description', '', 120, '', '+15551000061', 'Pending',
          'receipt.pdf', legacyBase64, 'photo.png', 'another-legacy-file', 'Road', '2026-27',
        ]],
      },
      {
        sheet: SHEETS.maintenance.name,
        data: [[
          ...SHEETS.maintenance.headers, 'Payment Evidence Name', 'Payment Evidence File',
        ], [
          'OWN-00061', 'Legacy owner', 'Quarterly maintenance FY 2026-27', 'Q1', 'A-61', '1',
          1500, 'Pending Approval', '2026-04-01', 'Admin', '2026-04-02', 'UPI', 'REF-61',
          '2026-27', 1500, 'Notes', 'old-proof.pdf', legacyBase64,
        ]],
      },
      { sheet: SHEETS.financialYears.name, data: [SHEETS.financialYears.headers] },
      {
        sheet: SHEETS.income.name,
        data: [[...SHEETS.income.headers, 'Evidence Name', 'Evidence File'], [
          'INC-00061', 'Legacy income', 'Description', 500, '2026-04-02', '2026-27',
          'Pending', 'OWN-00061', '', '', '2026-04-02', 'Notes', 'Q1', '', 'proof.png', legacyBase64,
        ]],
      },
      { sheet: 'Payment Evidence', data: [['Evidence ID', 'Base64 Data'], ['old-id', legacyBase64]] },
    ]).toFile(filePath);
    const original = await readFile(filePath);

    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const migrated = await repository.read();
    assert.equal(migrated.expenses[0].title, 'Legacy expense');
    assert.equal(migrated.expenses[0].expenseType, 'Road');
    assert.equal(migrated.maintenance[0].ownerId, 'OWN-00061');
    assert.equal(migrated.maintenance[0].status, 'Pending Approval');
    assert.equal(migrated.income[0].title, 'Legacy income');
    assert.equal(migrated.evidence.length, 0);
    assert.equal(migrated.evidenceContent.length, 0);
    assert.equal(migrated.evidenceMapping.length, 0);
    for (const record of [...migrated.expenses, ...migrated.maintenance, ...migrated.income]) {
      assert.equal(Object.keys(record).some((key) => /attachment|evidencefile|evidencename/i.test(key)), false);
    }

    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.map((sheet) => sheet.sheet), Object.values(SHEETS).map((sheet) => sheet.name));
    for (const key of ['expenses', 'maintenance', 'income']) {
      assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS[key].name).data[0], SHEETS[key].headers);
    }
    const backupName = (await readdir(directory)).find((name) => name.startsWith('treasury.before-evidence-cleanup-'));
    assert.ok(backupName);
    assert.deepEqual(await readFile(path.join(directory, backupName)), original);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('removes legacy single-file Expense attachment values', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ssn-expense-fields-migration-'));
  const filePath = path.join(directory, 'treasury.xlsx');
  try {
    await writeExcelFile([
      { sheet: SHEETS.owners.name, data: [SHEETS.owners.headers] },
      {
        sheet: SHEETS.expenses.name,
        data: [[
          'Expense ID', 'Title', 'Description', 'Comment', 'Amount', 'Approved By', 'Requested By', 'Status',
          'Attachment Name', 'Attachment File',
        ], [
          'EXP-00071', 'Legacy expense', 'Legacy description', 'Legacy comment', 120, '',
          '+15551000071', 'Pending', 'receipt.pdf', '123e4567-e89b-12d3-a456-426614174071.pdf',
        ]],
      },
      { sheet: SHEETS.maintenance.name, data: [SHEETS.maintenance.headers] },
      { sheet: SHEETS.income.name, data: [SHEETS.income.headers] },
      { sheet: SHEETS.financialYears.name, data: [SHEETS.financialYears.headers] },
    ]).toFile(filePath);

    const repository = new ExcelTreasuryRepository(filePath);
    await repository.initialize();
    const expense = (await repository.read()).expenses[0];
    assert.equal('attachmentFile' in expense, false);
    assert.equal('attachmentName' in expense, false);
    assert.equal(expense.paymentNumber, '');
    const workbook = await readExcelFile(filePath);
    assert.deepEqual(workbook.find((sheet) => sheet.sheet === SHEETS.expenses.name).data[0], SHEETS.expenses.headers);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
