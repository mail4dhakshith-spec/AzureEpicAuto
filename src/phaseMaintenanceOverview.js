const PHASES = ['Phase 1', 'Phase 2', 'Phase 3'];
const QUARTERS = [
  { quarter: 'Q1', range: 'April – June' },
  { quarter: 'Q2', range: 'July – September' },
  { quarter: 'Q3', range: 'October – December' },
  { quarter: 'Q4', range: 'January – March' },
];
const COLLECTED_STATUSES = ['approved', 'confirmed', 'paid'];

function normalizedPhase(value) {
  const phaseNumber = String(value || '').match(/\d+/)?.[0];
  return phaseNumber ? `Phase ${phaseNumber}` : '';
}

export function isMovedInOwner(owner) {
  return String(owner?.plotType || '').trim().toLowerCase() === 'movedin';
}

function isCollected(record) {
  return COLLECTED_STATUSES.includes(String(record?.status || '').trim().toLowerCase());
}

export function isMaintenanceNotApplicable(record) {
  return String(record?.status || '').trim().toLowerCase() === 'na';
}

function isAwaitingApproval(record) {
  return String(record?.status || '').trim().toLowerCase() === 'pending approval';
}

function recordPriority(record) {
  if (isCollected(record)) return 3;
  if (isAwaitingApproval(record)) return 2;
  return 1;
}

function currentFinancialYearStart(date) {
  return date.getFullYear() - (date.getMonth() < 3 ? 1 : 0);
}

function currentQuarterIndex(date) {
  const month = date.getMonth();
  if (month >= 3 && month <= 5) return 0;
  if (month >= 6 && month <= 8) return 1;
  if (month >= 9 && month <= 11) return 2;
  return 3;
}

export function getCurrentFinancialQuarter(date = new Date()) {
  return QUARTERS[currentQuarterIndex(date)].quarter;
}

function isUpcomingQuarter(financialYear, quarter, today) {
  const selectedStart = Number(String(financialYear).slice(0, 4));
  if (!Number.isFinite(selectedStart)) return false;
  const currentStart = currentFinancialYearStart(today);
  if (selectedStart > currentStart) return true;
  if (selectedStart < currentStart) return false;
  return QUARTERS.findIndex((item) => item.quarter === quarter) > currentQuarterIndex(today);
}

function summarizeOwners(owners, quarter, upcoming, quarterlyAmount) {
  const ownerRows = owners.map((owner) => {
    const record = owner.record;
    const recordAmount = Number(record?.paymentAmount ?? record?.amount);
    const notApplicable = isMaintenanceNotApplicable(record);
    const expectedAmount = notApplicable ? 0
      : Number.isFinite(recordAmount) && recordAmount > 0 ? recordAmount : quarterlyAmount;
    const paidAmount = Number(record?.paidAmount);
    const collectedAmount = isCollected(record)
      ? Math.min(expectedAmount, Math.max(0, paidAmount > 0 ? paidAmount : recordAmount || expectedAmount))
      : 0;
    const status = notApplicable ? 'NA'
      : isCollected(record) ? 'Paid'
      : isAwaitingApproval(record) ? 'Pending Approval'
        : upcoming ? 'Upcoming' : 'Pending';
    const pendingAmount = status === 'Upcoming' ? 0 : Math.max(0, expectedAmount - collectedAmount);
    return { owner: owner.owner, quarter, status, expectedAmount, collectedAmount, pendingAmount };
  });
  const expectedAmount = ownerRows.reduce((total, item) => total + item.expectedAmount, 0);
  const collectedAmount = ownerRows.reduce((total, item) => total + item.collectedAmount, 0);
  return {
    quarter,
    isUpcoming: upcoming,
    eligibleOwnerCount: ownerRows.filter((item) => item.status !== 'NA').length,
    paidOwners: ownerRows.filter((item) => item.status === 'Paid'),
    pendingOwners: ownerRows.filter((item) => item.status === 'Pending'),
    awaitingApprovalOwners: ownerRows.filter((item) => item.status === 'Pending Approval'),
    upcomingOwners: ownerRows.filter((item) => item.status === 'Upcoming'),
    expectedAmount,
    collectedAmount,
    pendingAmount: ownerRows.reduce((total, item) => total + item.pendingAmount, 0),
    collectionPercent: expectedAmount > 0 ? Math.min(100, collectedAmount / expectedAmount * 100) : 0,
  };
}

export function buildPhaseMaintenanceOverview({
  owners = [],
  maintenance = [],
  financialYear,
  quarterlyAmount = 1500,
  today = new Date(),
}) {
  const configuredAmount = Number(quarterlyAmount) > 0 ? Number(quarterlyAmount) : 1500;
  const movedInOwnersById = new Map();

  for (const owner of owners) {
    const id = String(owner.id ?? owner.ownerId ?? '').trim();
    const name = String(owner.name || '').trim();
    const plotNumber = String(owner.plotNumber || '').trim();
    const phase = normalizedPhase(owner.phase);
    if (!id || !name || !plotNumber || /^vacant\b/i.test(name)
      || !isMovedInOwner(owner) || !PHASES.includes(phase)) continue;
    if (!movedInOwnersById.has(id)) movedInOwnersById.set(id, { ...owner, id, name, plotNumber, phase });
  }

  const recordsByOwnerQuarter = new Map();
  for (const record of maintenance) {
    const ownerId = String(record.ownerId || '').trim();
    const recordQuarter = String(record.quarter || '').trim().toUpperCase();
    if (!movedInOwnersById.has(ownerId) || !QUARTERS.some((item) => item.quarter === recordQuarter)) continue;
    const key = `${ownerId}:${recordQuarter}`;
    const current = recordsByOwnerQuarter.get(key);
    if (!current || recordPriority(record) > recordPriority(current)
      || (recordPriority(record) === recordPriority(current) && String(record.createdDate || '') > String(current.createdDate || ''))) {
      recordsByOwnerQuarter.set(key, record);
    }
  }

  const eligibleOwners = [...movedInOwnersById.values()].map((owner) => ({
    owner,
    recordForQuarter: (quarter) => recordsByOwnerQuarter.get(`${owner.id}:${quarter}`) || null,
  }));
  const overallQuarterly = QUARTERS.map(({ quarter, range }) => {
    const upcoming = isUpcomingQuarter(financialYear, quarter, today);
    const overall = summarizeOwners(eligibleOwners.map((item) => ({
      owner: item.owner,
      record: item.recordForQuarter(quarter),
    })), quarter, upcoming, configuredAmount);
    const phases = PHASES.map((phase) => {
      const phaseOwners = eligibleOwners.filter((item) => item.owner.phase === phase);
      return {
        phase,
        ...summarizeOwners(phaseOwners.map((item) => ({
          owner: item.owner,
          record: item.recordForQuarter(quarter),
        })), quarter, upcoming, configuredAmount),
      };
    });
    return { ...overall, range, phases };
  });

  return {
    totalMovedInOwners: eligibleOwners.length,
    phaseCounts: PHASES.map((phase) => ({
      phase,
      count: eligibleOwners.filter((item) => item.owner.phase === phase).length,
    })),
    quarters: overallQuarterly,
  };
}
