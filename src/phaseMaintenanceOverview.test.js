import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPhaseMaintenanceOverview, getCurrentFinancialQuarter, isMovedInOwner } from './phaseMaintenanceOverview.js';

const movedInOwner = (id, name, phase, plotNumber, plotType = 'MovedIn') => ({ id, name, phase, plotNumber, plotType });

test('returns the financial quarter containing the given date', () => {
  assert.deepEqual(
    [3, 6, 9, 0].map((month) => getCurrentFinancialQuarter(new Date(2026, month, 1))),
    ['Q1', 'Q2', 'Q3', 'Q4'],
  );
});

test('identifies moved-in owners regardless of plot type casing or surrounding spaces', () => {
  assert.equal(isMovedInOwner({ plotType: 'Movedin' }), true);
  assert.equal(isMovedInOwner({ plotType: ' movedin ' }), true);
  assert.equal(isMovedInOwner({ plotType: 'Movedout' }), false);
  assert.equal(isMovedInOwner({ plotType: 'UnderConstruction' }), false);
});

test('builds unique phase and overall quarter summaries from moved-in owners', () => {
  const overview = buildPhaseMaintenanceOverview({
    owners: [
      movedInOwner('OWN-1', 'Owner One', 'Phase 1', 'A-1'),
      movedInOwner('OWN-1', 'Owner One Duplicate', 'Phase 1', 'A-1'),
      movedInOwner('OWN-2', 'Owner Two', 'Phase 2', 'B-2'),
      movedInOwner('OWN-7', 'Owner Seven', 'Phase 1', 'A-7', 'movedin'),
      movedInOwner('OWN-3', 'Owner Three', 'Phase 1', 'A-3', 'Movedout'),
      movedInOwner('OWN-4', 'Owner Four', 'Phase 1', 'A-4', 'UnderConstruction'),
      movedInOwner('OWN-5', 'Vacant plot', 'Phase 3', 'C-5'),
      movedInOwner('OWN-6', 'Owner Six', 'Phase 3', ''),
    ],
    maintenance: [
      { ownerId: 'OWN-1', quarter: 'Q1', status: 'Paid', paymentAmount: 1200, paidAmount: 1200 },
      { ownerId: 'OWN-1', quarter: 'Q1', status: 'Pending Approval', paymentAmount: 1200 },
      { ownerId: 'OWN-7', quarter: 'Q1', status: 'Approved', paymentAmount: 1500 },
      { ownerId: 'OWN-1', quarter: 'Q2', status: 'Pending Approval', paymentAmount: 1500 },
      { ownerId: 'OWN-7', quarter: 'Q2', status: 'Pending', paymentAmount: 1500 },
    ],
    financialYear: '2026-27',
    quarterlyAmount: 1500,
    today: new Date(2026, 10, 30),
  });

  assert.equal(overview.totalMovedInOwners, 3);
  assert.deepEqual(overview.phaseCounts, [
    { phase: 'Phase 1', count: 2 },
    { phase: 'Phase 2', count: 1 },
    { phase: 'Phase 3', count: 0 },
  ]);
  assert.deepEqual(overview.quarters.map(({ quarter, range }) => [quarter, range]), [
    ['Q1', 'April – June'],
    ['Q2', 'July – September'],
    ['Q3', 'October – December'],
    ['Q4', 'January – March'],
  ]);

  const q1 = overview.quarters[0];
  assert.equal(q1.eligibleOwnerCount, 3);
  assert.equal(q1.paidOwners.length, 2);
  assert.equal(q1.pendingOwners.length, 1);
  assert.equal(q1.awaitingApprovalOwners.length, 0);
  assert.equal(q1.expectedAmount, 4200);
  assert.equal(q1.collectedAmount, 2700);
  assert.equal(q1.pendingAmount, 1500);
  assert.equal(q1.phases[0].paidOwners.length, 2);
  assert.equal(q1.phases[0].expectedAmount, 2700);

  const q2 = overview.quarters[1];
  assert.equal(q2.pendingOwners.length, 2);
  assert.equal(q2.awaitingApprovalOwners.length, 1);
  assert.equal(q2.phases[0].pendingOwners.length, 1);
  assert.equal(q2.phases[0].awaitingApprovalOwners.length, 1);

  const q4 = overview.quarters[3];
  assert.equal(q4.isUpcoming, true);
  assert.equal(q4.upcomingOwners.length, 3);
  assert.equal(q4.pendingOwners.length, 0);
  assert.equal(q4.pendingAmount, 0);
  assert.equal(q4.expectedAmount, 4500);
});

test('marks every quarter upcoming for a future financial year', () => {
  const overview = buildPhaseMaintenanceOverview({
    owners: [movedInOwner('OWN-1', 'Owner One', 'Phase 1', 'A-1')],
    financialYear: '2027-28',
    today: new Date(2026, 10, 30),
  });

  assert.equal(overview.quarters.every((quarter) => quarter.isUpcoming), true);
  assert.equal(overview.quarters.every((quarter) => quarter.upcomingOwners.length === 1), true);
  assert.equal(overview.quarters.every((quarter) => quarter.pendingOwners.length === 0), true);
});

test('treats confirmed payments as collected', () => {
  const overview = buildPhaseMaintenanceOverview({
    owners: [movedInOwner('OWN-1', 'Owner One', 'Phase 1', 'A-1')],
    maintenance: [{ ownerId: 'OWN-1', quarter: 'Q1', status: 'confirmed', paymentAmount: 1500 }],
    financialYear: '2026-27',
    today: new Date(2026, 10, 30),
  });

  assert.equal(overview.quarters[0].paidOwners.length, 1);
  assert.equal(overview.quarters[0].pendingOwners.length, 0);
  assert.equal(overview.quarters[0].collectedAmount, 1500);
});

test('excludes NA maintenance records from phase outstanding and owner counts', () => {
  const overview = buildPhaseMaintenanceOverview({
    owners: [
      movedInOwner('OWN-1', 'Owner One', 'Phase 1', 'A-1'),
      movedInOwner('OWN-2', 'Owner Two', 'Phase 1', 'A-2'),
    ],
    maintenance: [
      { ownerId: 'OWN-1', quarter: 'Q1', status: 'NA', paymentAmount: 1500 },
      { ownerId: 'OWN-2', quarter: 'Q1', status: 'Pending', paymentAmount: 900 },
    ],
    financialYear: '2026-27',
    today: new Date(2026, 10, 30),
  });

  const q1 = overview.quarters[0];
  assert.equal(overview.totalMovedInOwners, 2);
  assert.equal(q1.eligibleOwnerCount, 1);
  assert.equal(q1.pendingOwners.length, 1);
  assert.equal(q1.expectedAmount, 900);
  assert.equal(q1.pendingAmount, 900);
  assert.equal(q1.phases[0].eligibleOwnerCount, 1);
});
