import assert from 'node:assert/strict';
import test from 'node:test';
import { enforceExecutiveEvidenceReadOnly, enforceExecutiveReadOnly, requireAdminRead } from './authorization.js';

const executive = { app_metadata: { role: 'executive_member' } };
const admin = { app_metadata: { role: 'admin' } };

test('allows Executive Members only on read-only Treasury API actions', () => {
  for (const action of ['bootstrap', 'getBankBalance', 'getMyMaintenance', 'getIncome', 'getOwnersMaintenance', 'getMyProfile']) {
    assert.doesNotThrow(() => enforceExecutiveReadOnly(executive, action));
  }
  for (const action of [
    'createIncome',
    'updateIncome',
    'updateIncomeStatus',
    'createOwner',
    'importOwners',
    'updateOwner',
    'updateMyProfile',
    'changeMyPassword',
    'deleteOwner',
    'createExpense',
    'updateExpense',
    'updateExpenseStatus',
    'deleteExpense',
    'updateBankBalance',
    'saveFinancialYear',
    'generateQuarterlyMaintenance',
    'updateOwnerMaintenanceDetails',
    'updateAdminMaintenanceDetails',
    'updateMaintenanceStatus',
    'deleteMaintenance',
  ]) {
    assert.throws(() => enforceExecutiveReadOnly(executive, action), { status: 403 });
  }
  assert.doesNotThrow(() => enforceExecutiveReadOnly(admin, 'updateBankBalance'));
});

test('allows Executive Member evidence reads and evidence-count reads but blocks writes', () => {
  assert.doesNotThrow(() => enforceExecutiveEvidenceReadOnly(executive, 'GET', '/api/evidence/module/expense/EXP-1'));
  assert.doesNotThrow(() => enforceExecutiveEvidenceReadOnly(executive, 'POST', '/api/evidence/counts'));
  assert.throws(() => enforceExecutiveEvidenceReadOnly(executive, 'POST', '/api/evidence/upload'), { status: 403 });
  assert.throws(() => enforceExecutiveEvidenceReadOnly(executive, 'PUT', '/api/evidence/mapping/MAP-1/replace'), { status: 403 });
  assert.throws(() => enforceExecutiveEvidenceReadOnly(executive, 'DELETE', '/api/evidence/mapping/MAP-1'), { status: 403 });
});

test('grants Admin workspace read access only to Admin and Executive Member roles', () => {
  assert.doesNotThrow(() => requireAdminRead(admin));
  assert.doesNotThrow(() => requireAdminRead(executive));
  assert.throws(() => requireAdminRead({ app_metadata: { role: 'owner' } }), { status: 403 });
});
