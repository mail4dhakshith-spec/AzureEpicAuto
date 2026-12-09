import { access, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { validatePassword, verifyPassword } from './auth.js';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, readFile as readFileBytes, writeFile as writeFileBytes } from 'node:fs/promises';
import { EVIDENCE_MODULES, EVIDENCE_TYPES, MAX_EVIDENCE_FILES_PER_TRANSACTION } from '../shared/evidenceModules.js';
import { sortByLatestActivity } from '../shared/audit.js';
import { EXPENSE_TYPES, LEGACY_EXPENSE_TYPES } from '../shared/expenseTypes.js';
import { unzipSync, zipSync } from 'fflate';
import readExcelFile from 'read-excel-file/node';
import writeExcelFile from 'write-excel-file/node';

export { EXPENSE_TYPES };

export const QUARTERLY_MAINTENANCE_AMOUNT = 1500;
export const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
export const STATUSES = ['Pending', 'Pending Approval', 'Approved', 'Rejected', 'Paid', 'NA'];
export const PLOT_TYPES = ['Movedin', 'UnderConstruction', 'Movedout'];

function isExpenseTypeAllowed(expenseType) {
  return EXPENSE_TYPES.includes(expenseType) || LEGACY_EXPENSE_TYPES.includes(expenseType);
}

export const SHEETS = {
  owners: {
    name: 'Owner Details',
    headers: ['Owner ID', 'User Name', 'Password', 'Name', 'Mobile Number', 'Email', 'Phase', 'Plot Number', 'Address', 'Secondary Mobile Number', 'Secondary Email', 'Created Date', 'Created By', 'Role', 'Move-In Date', 'PlotType', 'Last Modified Date & Time', 'Last Modified By'],
    fields: ['ownerId', 'username', 'password', 'name', 'mobileNumber', 'email', 'phase', 'plotNumber', 'address', 'secondaryMobileNumber', 'secondaryEmail', 'createdDate', 'createdBy', 'role', 'moveInDate', 'plotType', 'modifiedDate', 'modifiedBy'],
  },
  expenses: {
    name: 'Expense Details',
    headers: ['Expense ID', 'Title', 'Description', 'Comment', 'Amount', 'Approved By', 'Requested By', 'Status', 'Expense Type', 'Financial Year', 'Expense Type Details', 'Payment Number / UPI ID', 'Created Date & Time', 'Created By', 'Last Modified Date & Time', 'Last Modified By'],
    fields: ['expenseId', 'title', 'description', 'comment', 'amount', 'approvedBy', 'requestedBy', 'status', 'expenseType', 'financialYear', 'expenseTypeDetails', 'paymentNumber', 'createdDate', 'createdBy', 'modifiedDate', 'modifiedBy'],
  },
  maintenance: {
    name: 'Maintenance Payment Details',
    headers: ['Owner ID', 'Owner Name', 'Title', 'Quarter', 'Plot Number', 'Phase Number', 'Payment Amount', 'Status', 'Created Date', 'Created By', 'Payment Date', 'Payment Method', 'Reference', 'Financial Year', 'Paid Amount', 'Remarks', 'Last Modified Date & Time', 'Last Modified By'],
    fields: ['ownerId', 'ownerName', 'title', 'quarter', 'plotNumber', 'phaseNumber', 'paymentAmount', 'status', 'createdDate', 'createdBy', 'paymentDate', 'paymentMethod', 'reference', 'financialYear', 'paidAmount', 'remarks', 'modifiedDate', 'modifiedBy'],
  },
  income: {
    name: 'Income Details',
    headers: ['Income ID', 'Income Title', 'Description', 'Income Amount', 'Income Date', 'Financial Year', 'Income Status', 'Requested By', 'Approved By', 'Approved Date', 'Created Date', 'Comments', 'Quarter', 'Approval Comments', 'Created By', 'Last Modified Date & Time', 'Last Modified By'],
    fields: ['incomeId', 'title', 'description', 'amount', 'incomeDate', 'financialYear', 'status', 'requestedBy', 'approvedBy', 'approvedDate', 'createdDate', 'comments', 'quarter', 'approvalComments', 'createdBy', 'modifiedDate', 'modifiedBy'],
  },
  financialYears: {
    name: 'Financial Year Configuration',
    headers: ['Financial Year', 'Start Date', 'End Date', 'Quarterly Amount', 'Status', 'Created Date', 'Created By', 'Last Modified Date & Time', 'Last Modified By'],
    fields: ['financialYear', 'startDate', 'endDate', 'quarterlyAmount', 'status', 'createdDate', 'createdBy', 'modifiedDate', 'modifiedBy'],
  },
  bankBalance: {
    name: 'Bank Balance',
    headers: ['Bank Balance', 'Last Updated Date & Time', 'Updated By', 'Created Date & Time', 'Created By', 'Last Modified Date & Time', 'Last Modified By'],
    fields: ['bankBalance', 'lastUpdatedDateTime', 'updatedBy', 'createdDate', 'createdBy', 'modifiedDate', 'modifiedBy'],
  },
  evidence: {
    name: 'Evidence',
    headers: ['EvidenceId', 'FileName', 'FileExtension', 'MimeType', 'FileSize', 'FileHash', 'IsActive', 'CreatedDate', 'CreatedBy', 'ModifiedDate', 'ModifiedBy'],
    fields: ['evidenceId', 'fileName', 'fileExtension', 'mimeType', 'fileSize', 'fileHash', 'isActive', 'createdDate', 'createdBy', 'modifiedDate', 'modifiedBy'],
  },
  evidenceContent: {
    name: 'EvidenceContent',
    headers: ['EvidenceId', 'ChunkIndex', 'Base64Chunk'],
    fields: ['evidenceId', 'chunkIndex', 'base64Chunk'],
  },
  evidenceMapping: {
    name: 'EvidenceMapping',
    headers: ['MappingId', 'EvidenceId', 'ModuleName', 'ReferenceId', 'EvidenceType', 'Description', 'IsActive', 'CreatedDate', 'CreatedBy', 'ModifiedDate', 'ModifiedBy'],
    fields: ['mappingId', 'evidenceId', 'moduleName', 'referenceId', 'evidenceType', 'description', 'isActive', 'createdDate', 'createdBy', 'modifiedDate', 'modifiedBy'],
  },
};

const PHASES = ['Phase 1', 'Phase 2', 'Phase 3'];

function normalizedPhone(value) {
  return String(value || '').replace(/[\s()+-]/g, '').replace(/^91(?=\d{10}$)/, '');
}

function normalizedText(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizedRole(value) {
  const role = normalizedText(value);
  if (role === 'admin') return 'Admin';
  if (role === 'executive member' || role === 'executive_member') return 'Executive Member';
  return 'Member';
}

function rejectExecutiveMemberWrite(user) {
  if (user?.app_metadata?.role === 'executive_member') {
    throw Object.assign(new Error('Executive Member accounts have read-only access.'), { status: 403 });
  }
}

function clean(value, maxLength = 500) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function isoDate(value = new Date()) {
  return new Date(value).toISOString().slice(0, 10);
}

function stampModified(record, user, timestamp = new Date().toISOString()) {
  record.modifiedDate = timestamp;
  record.modifiedBy = actorName(user);
  return record;
}

function financialYearFromDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim())) return '';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getUTCMonth() >= 3 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  return `${year}-${String(year + 1).slice(-2)}`;
}

function incomeQuarterFromDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim())) return '';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return `Q${Math.floor(((date.getUTCMonth() + 9) % 12) / 3) + 1}`;
}

function incomeDateForQuarter(financialYear, quarter) {
  if (!/^\d{4}-\d{2}$/.test(financialYear) || !QUARTERS.includes(quarter)) return '';
  const startYear = Number(financialYear.slice(0, 4));
  const month = [3, 6, 9, 12][QUARTERS.indexOf(quarter)];
  return isoDate(new Date(Date.UTC(startYear, month, 1)));
}

function maintenanceFinancialYear(record) {
  const financialYear = String(record.financialYear || '').trim();
  if (financialYear) return financialYear;
  const titleFinancialYear = String(record.title || '').match(/FY\s+(\d{4}-\d{2})/i)?.[1];
  return titleFinancialYear || financialYearFromDate(record.paymentDate || record.createdDate);
}

function maintenanceMatchesFinancialYear(record, selectedFinancialYear) {
  return !selectedFinancialYear || maintenanceFinancialYear(record) === selectedFinancialYear;
}

function sumUniqueAmounts(records, identity, amount) {
  const seen = new Set();
  return records.reduce((total, record, index) => {
    const key = identity(record) || `row:${index}`;
    if (seen.has(key)) return total;
    seen.add(key);
    const value = Number(amount(record));
    return Number.isFinite(value) ? total + value : total;
  }, 0);
}

function buildAdminFinancialSummary({ maintenance, income, expenses }, selectedFinancialYear) {
  const matchesYear = (recordYear) => !selectedFinancialYear || recordYear === selectedFinancialYear;
  const maintenanceIncomeAmount = sumUniqueAmounts(
    maintenance.filter((record) => ['Q3', 'Q4'].includes(String(record.quarter || '').trim().toUpperCase())
      && normalizedText(record.status) === 'paid'
      && matchesYear(maintenanceFinancialYear(record))),
    (record) => [record.ownerId, record.title, record.quarter, maintenanceFinancialYear(record)].every(Boolean)
      ? JSON.stringify([record.ownerId, record.title, String(record.quarter).trim().toUpperCase(), maintenanceFinancialYear(record)])
      : '',
    (record) => Number(record.paidAmount) > 0 ? record.paidAmount : record.paymentAmount,
  );
  const otherIncomeAmount = sumUniqueAmounts(
    income.filter((record) => normalizedText(record.status) === 'approved'
      && matchesYear(String(record.financialYear || '').trim() || financialYearFromDate(record.incomeDate))),
    (record) => String(record.incomeId || record.id || ''),
    (record) => record.amount,
  );
  const totalExpenseAmount = sumUniqueAmounts(
    expenses.filter((record) => ['approved', 'paid'].includes(normalizedText(record.status))
      && matchesYear(String(record.financialYear || '').trim() || financialYearFromDate(record.createdDate || record.submittedAt))),
    (record) => String(record.expenseId || record.id || ''),
    (record) => record.amount,
  );
  const totalIncomeAmount = maintenanceIncomeAmount + otherIncomeAmount;
  return {
    maintenanceIncomeAmount,
    otherIncomeAmount,
    totalIncomeAmount,
    totalExpenseAmount,
    currentOutstanding: totalIncomeAmount - totalExpenseAmount,
  };
}

function evidenceReference(data, moduleName, referenceId) {
  const reference = String(referenceId || '');
  const record = {
    [EVIDENCE_MODULES.MAINTENANCE]: () => data.maintenance.find((item) => `${item.ownerId}:${item.title}:${item.quarter}` === reference),
    [EVIDENCE_MODULES.EXPENSE]: () => data.expenses.find((item) => item.expenseId === reference),
    [EVIDENCE_MODULES.INCOME]: () => (data.income || []).find((item) => item.incomeId === reference),
    [EVIDENCE_MODULES.OWNER]: () => data.owners.find((item) => item.ownerId === reference),
  }[moduleName];
  if (!record) throw Object.assign(new Error('Choose a supported evidence module.'), { status: 400 });
  return record();
}

function evidenceOwnerId(data, moduleName, record) {
  if (moduleName === EVIDENCE_MODULES.OWNER || moduleName === EVIDENCE_MODULES.MAINTENANCE) return String(record.ownerId);
  if (moduleName === EVIDENCE_MODULES.INCOME) {
    const linkedOwner = data.owners.find((owner) => String(owner.ownerId) === String(record.requestedBy));
    if (linkedOwner) return String(linkedOwner.ownerId);
  }
  const phone = normalizedPhone(record.requestedBy);
  return String(data.owners.find((owner) => normalizedPhone(owner.mobileNumber) === phone)?.ownerId || '');
}

function canWriteModuleEvidence(moduleName, record) {
  if (moduleName === EVIDENCE_MODULES.MAINTENANCE) return ['Pending', 'Rejected'].includes(record.status);
  if (moduleName === EVIDENCE_MODULES.EXPENSE || moduleName === EVIDENCE_MODULES.INCOME) return record.status === 'Pending';
  return false;
}

function evidenceActor(user) {
  return clean(user?.user_metadata?.full_name || user?.user_metadata?.name || user?.phone || user?.id || 'system', 100);
}

function deactivateEvidenceMappings(data, moduleName, referenceId, user) {
  const now = new Date().toISOString();
  const actor = evidenceActor(user);
  const affected = new Set();
  for (const mapping of data.evidenceMapping || []) {
    if (!mapping.isActive || mapping.moduleName !== moduleName || mapping.referenceId !== String(referenceId)) continue;
    mapping.isActive = false;
    mapping.modifiedDate = now;
    mapping.modifiedBy = actor;
    affected.add(mapping.evidenceId);
  }
  for (const evidence of data.evidence || []) {
    if (affected.has(evidence.evidenceId) && !(data.evidenceMapping || []).some((mapping) => mapping.isActive && mapping.evidenceId === evidence.evidenceId)) {
      evidence.isActive = false;
      evidence.modifiedDate = now;
      evidence.modifiedBy = actor;
    }
  }
}

function actorName(user) {
  return clean(user?.user_metadata?.full_name || user?.user_metadata?.name || user?.phone || user?.id || 'system', 100);
}

function storeOwnerPassword(password) {
  if (!password) throw new Error('Set a password for this Owner.');
  validatePassword(password);
  return password;
}

function authenticatedOwnerId(user) {
  if (!['owner', 'admin'].includes(user?.app_metadata?.role)) {
    throw Object.assign(new Error('Owner or Admin access is required.'), { status: 403 });
  }
  const ownerId = String(user.app_metadata.ownerId || user.id || '');
  if (!ownerId) throw Object.assign(new Error('No Owner ID is linked to this account.'), { status: 403 });
  return ownerId;
}

function isOwnMaintenance(record, user) {
  const recordOwnerId = String(record.ownerId || '').trim().toLowerCase();
  return [user?.app_metadata?.ownerId, user?.id]
    .some((ownerId) => ownerId && String(ownerId).trim().toLowerCase() === recordOwnerId);
}

function assertNotOwnMaintenance(record, user) {
  if (isOwnMaintenance(record, user)) {
    throw Object.assign(new Error('You cannot approve or reject your own maintenance payment.'), { status: 403 });
  }
}

function publicOwner(owner) {
  return {
    ...Object.fromEntries(Object.entries(owner).filter(([key]) => key !== 'password')),
    id: owner.ownerId,
    phone: owner.mobileNumber,
    secondaryPhone: owner.secondaryMobileNumber,
    passwordConfigured: Boolean(owner.password),
  };
}

function recordsFromHeaderMappedSheet(definition, rows, requiredFieldCount, aliases = {}) {
  const normalizeHeader = (value) => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const isLegacyAttachmentHeader = (header) => /^(?:payment)?(?:attachment|evidence)\d*(?:filename|filepath|name|file|url|path|base64|data)\d*$/.test(header);
  const fieldByHeader = new Map(definition.headers.map((header, index) => [normalizeHeader(header), definition.fields[index]]));
  Object.entries(aliases).forEach(([header, field]) => fieldByHeader.set(header, field));
  const columnIndexes = new Map();
  const duplicateColumns = [];
  const unknownColumns = [];

  (rows[0] || []).forEach((value, index) => {
    const header = String(value ?? '').trim();
    const normalizedHeader = normalizeHeader(header);
    if (isLegacyAttachmentHeader(normalizedHeader)) return;
    const field = fieldByHeader.get(normalizedHeader);
    if (!field) {
      unknownColumns.push({ header, index });
      return;
    }
    if (columnIndexes.has(field)) duplicateColumns.push(header || `Column ${index + 1}`);
    else columnIndexes.set(field, index);
  });

  const missingHeaders = definition.headers.slice(0, requiredFieldCount).filter((_, index) => !columnIndexes.has(definition.fields[index]));
  if (missingHeaders.length) {
    throw new Error(`The "${definition.name}" worksheet is missing required columns: ${missingHeaders.join(', ')}.`);
  }
  if (duplicateColumns.length) {
    throw new Error(`The "${definition.name}" worksheet has duplicate columns: ${duplicateColumns.join(', ')}.`);
  }

  const unknownWithData = unknownColumns.filter(({ index }) => rows.slice(1).some((row) => {
    const value = row?.[index];
    return value !== null && value !== undefined && String(value).trim() !== '';
  }));
  if (unknownWithData.length) {
    const names = unknownWithData.map(({ header, index }) => header || `Column ${index + 1}`);
    throw new Error(`The "${definition.name}" worksheet has unsupported columns with data: ${names.join(', ')}.`);
  }

  return rows.slice(1).filter((row) => row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')).map((row) => (
    Object.fromEntries(definition.fields.map((field) => {
      const index = columnIndexes.get(field);
      const value = index === undefined ? '' : row[index] ?? '';
      return [field, value instanceof Date ? isoDate(value) : value];
    }))
  ));
}

function cellsToRecords(definition, rows) {
  const [headerRow = []] = rows;
  const actualHeaders = headerRow.map((cell) => String(cell ?? '').trim());
  const normalizeHeader = (value) => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const ownerSheet = definition.name === 'Owner Details';
  const maintenanceSheet = definition.name === 'Maintenance Payment Details';
  const expenseSheet = definition.name === 'Expense Details';
  if (expenseSheet) {
    return recordsFromHeaderMappedSheet(definition, rows, 8, {
      otherexpensedetails: 'expenseTypeDetails',
      otherexpensetype: 'expenseTypeDetails',
    });
  }
  if (maintenanceSheet) return recordsFromHeaderMappedSheet(definition, rows, 10);
  if (definition.name === 'Financial Year Configuration') return recordsFromHeaderMappedSheet(definition, rows, 5);
  if (definition.name === 'Bank Balance') return recordsFromHeaderMappedSheet(definition, rows, 3);
  const ownerHeaderBases = ownerSheet
    ? [
      definition.headers,
      definition.headers.filter((header) => header !== 'PlotType'),
      definition.headers.filter((header) => !['PlotType', 'Move-In Date'].includes(header)),
      definition.headers.filter((header) => !['Last Modified Date & Time', 'Last Modified By'].includes(header)),
      definition.headers.filter((header) => !['PlotType', 'Last Modified Date & Time', 'Last Modified By'].includes(header)),
      definition.headers.filter((header) => !['PlotType', 'Move-In Date', 'Last Modified Date & Time', 'Last Modified By'].includes(header)),
    ]
    : [];
  const ownerHeaderVariants = ownerHeaderBases.flatMap((headers) => {
    const headersWithoutPassword = headers.filter((header) => header !== 'Password');
    const headersWithoutRole = headers.filter((header) => header !== 'Role');
    const headersWithoutPasswordOrRole = headers.filter((header) => !['Password', 'Role'].includes(header));
    return [
      headers,
      headers.filter((header) => !['User Name', 'Password'].includes(header)),
      headersWithoutPassword,
      headersWithoutPassword.map((header) => header === 'User Name' ? 'Username' : header),
      headersWithoutRole,
      headersWithoutPasswordOrRole,
      headersWithoutPasswordOrRole.map((header) => header === 'User Name' ? 'Username' : header),
    ];
  });
  const incomeSheet = definition.name === 'Income Details';
  if (incomeSheet) return recordsFromHeaderMappedSheet(definition, rows, 12);
  const headerVariants = ownerSheet ? ownerHeaderVariants : [];
  const matchingHeaders = headerVariants.find((headers) => headers.length === actualHeaders.length && headers.every((header, index) => actualHeaders[index] === header));
  const expectedHeaders = matchingHeaders || definition.headers;
  const fields = matchingHeaders ? expectedHeaders.map((header) => definition.headers.indexOf(header === 'Username' ? 'User Name' : header)).map((index) => definition.fields[index]) : definition.fields;
  if (expectedHeaders.some((header, index) => actualHeaders[index] !== header) || actualHeaders.length !== expectedHeaders.length) {
    throw new Error(`The "${definition.name}" worksheet has unexpected columns. Keep the template headers unchanged.`);
  }
  return rows.slice(1).filter((row) => row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')).map((row) => (
    Object.fromEntries(fields.map((field, index) => [field, row[index] instanceof Date ? isoDate(row[index]) : row[index] ?? '']))
  ));
}

function recordsToSheet(definition, records) {
  return [definition.headers, ...records.map((record) => definition.fields.map((field) => record[field] ?? ''))];
}

function worksheetPath(archive, sheetName) {
  const workbookXml = new TextDecoder().decode(archive['xl/workbook.xml'] || new Uint8Array());
  const escapedName = sheetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const relationId = workbookXml.match(new RegExp(`<sheet\\b(?=[^>]*\\bname="${escapedName}")(?=[^>]*\\br:id="([^"]+)")[^>]*\\/?>`))?.[1];
  if (!relationId) return '';
  const relationships = new TextDecoder().decode(archive['xl/_rels/workbook.xml.rels'] || new Uint8Array());
  const target = relationships.match(new RegExp(`<Relationship\\b(?=[^>]*\\bId="${relationId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}")(?=[^>]*\\bTarget="([^"]+)")[^>]*/>`))?.[1];
  if (!target) return '';
  return path.posix.normalize(target.startsWith('/') ? target.slice(1) : path.posix.join('xl', target));
}

function evidenceContentWorksheetPath(archive) {
  return worksheetPath(archive, 'EvidenceContent');
}

function blankEvidenceContentSheet() {
  return new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>EvidenceId</t></is></c><c r="B1" t="inlineStr"><is><t>ChunkIndex</t></is></c><c r="C1" t="inlineStr"><is><t>Base64Chunk</t></is></c></row></sheetData></worksheet>');
}

async function readWorkbook(filePath, { includeEvidenceContent = false } = {}) {
  const bytes = new Uint8Array(await readFileBytes(filePath));
  const metadata = unzipSync(bytes, {
    filter: ({ name }) => name === 'xl/workbook.xml' || name === 'xl/_rels/workbook.xml.rels',
  });
  const contentPath = evidenceContentWorksheetPath(metadata);
  const legacyPaymentEvidencePath = worksheetPath(metadata, 'Payment Evidence');
  const pathsToBlank = new Set([legacyPaymentEvidencePath, includeEvidenceContent ? '' : contentPath].filter(Boolean));
  if (!pathsToBlank.size) return readExcelFile(Buffer.from(bytes));
  const filtered = unzipSync(bytes, { filter: ({ name }) => !pathsToBlank.has(name) });
  for (const sheetPath of pathsToBlank) filtered[sheetPath] = blankEvidenceContentSheet();
  return readExcelFile(Buffer.from(zipSync(filtered)));
}

async function writeWorkbookWithInlineEvidenceContent(filePath) {
  const archive = unzipSync(new Uint8Array(await readFileBytes(filePath)));
  const contentPath = evidenceContentWorksheetPath(archive);
  const sharedStringsPath = 'xl/sharedStrings.xml';
  const sharedStringsXml = new TextDecoder().decode(archive[sharedStringsPath] || new Uint8Array());
  if (!contentPath || !sharedStringsXml) return;

  const sharedStrings = [...sharedStringsXml.matchAll(/<si\b[^>]*>[\s\S]*?<\/si>/g)].map((match) => match[0]);
  const contentXml = new TextDecoder().decode(archive[contentPath] || new Uint8Array());
  const contentCells = [];
  const candidates = new Set();
  const contentCellPattern = /<c\b([^>]*\br="C\d+"[^>]*\bt="s"[^>]*)>([\s\S]*?)<\/c>/g;
  for (const match of contentXml.matchAll(contentCellPattern)) {
    const index = Number(match[2].match(/<v>(\d+)<\/v>/)?.[1]);
    const value = sharedStrings[index]?.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/)?.[1] || '';
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(value) && value.length <= 30_000) {
      contentCells.push({ full: match[0], ref: match[1].match(/\br="([^"]+)"/)?.[1], index, value });
      candidates.add(index);
    }
  }
  if (!contentCells.length) return;

  const outsideReferences = new Set();
  for (const [name, bytes] of Object.entries(archive)) {
    if (!name.startsWith('xl/worksheets/') || !name.endsWith('.xml') || name === contentPath) continue;
    const xml = new TextDecoder().decode(bytes);
    for (const match of xml.matchAll(/<c\b[^>]*\bt="s"[^>]*><v>(\d+)<\/v><\/c>/g)) outsideReferences.add(Number(match[1]));
  }
  const removed = new Set([...candidates].filter((index) => !outsideReferences.has(index)));
  const remap = new Map();
  let nextIndex = 0;
  sharedStrings.forEach((value, index) => {
    if (!removed.has(index)) remap.set(index, nextIndex++);
  });

  for (const [name, bytes] of Object.entries(archive)) {
    if (!name.startsWith('xl/worksheets/') || !name.endsWith('.xml')) continue;
    let xml = new TextDecoder().decode(bytes);
    if (name === contentPath) {
      for (const cell of contentCells) {
        const escaped = cell.value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const replacement = `<c r="${cell.ref}" t="inlineStr"><is><t xml:space="preserve">${escaped}</t></is></c>`;
        xml = xml.replace(cell.full, replacement);
      }
    }
    xml = xml.replace(/<c\b([^>]*\bt="s"[^>]*)><v>(\d+)<\/v><\/c>/g, (cell, attributes, oldIndexText) => {
      const oldIndex = Number(oldIndexText);
      if (name === contentPath && candidates.has(oldIndex)) {
        const contentCell = contentCells.find((item) => item.index === oldIndex);
        if (contentCell) {
          const escaped = contentCell.value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          return `<c r="${contentCell.ref}" t="inlineStr"><is><t xml:space="preserve">${escaped}</t></is></c>`;
        }
      }
      const mappedIndex = remap.get(oldIndex);
      return mappedIndex === undefined ? cell : `<c${attributes.replace(/\bt="s"/, 't="s"')}><v>${mappedIndex}</v></c>`;
    });
    archive[name] = new TextEncoder().encode(xml);
  }

  const keptItems = sharedStrings.filter((_, index) => !removed.has(index));
  const opening = sharedStringsXml.match(/<sst\b[^>]*>/)?.[0] || '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
  const convertedReferences = contentCells.length;
  const updatedOpening = opening
    .replace(/\bcount="(\d+)"/, (_, value) => `count="${Math.max(0, Number(value) - convertedReferences)}"`)
    .replace(/\buniqueCount="(\d+)"/, (_, value) => `uniqueCount="${keptItems.length}"`);
  archive[sharedStringsPath] = new TextEncoder().encode(`${sharedStringsXml.slice(0, sharedStringsXml.indexOf(opening))}${updatedOpening}${keptItems.join('')}</sst>`);
  await writeFileBytes(filePath, Buffer.from(zipSync(archive)));
}

function nextId(prefix, key, records) {
  const max = records.reduce((value, row) => Math.max(value, Number(String(row[key] || '').match(/(\d+)$/)?.[1]) || 0), 0);
  return `${prefix}-${String(max + 1).padStart(5, '0')}`;
}

function publicExpense(record) {
  return {
    ...record,
    id: record.expenseId,
    description: record.title,
    owner: record.requestedBy,
    submittedAt: record.createdDate || '',
    status: record.status === 'Pending' && /^Rejected by:/i.test(record.approvedBy) ? 'Rejected' : record.status,
  };
}

function publicMaintenance(record) {
  return {
    ...record,
    id: `${record.ownerId}:${record.title}:${record.quarter}`,
    owner: record.ownerName,
    amount: Number(record.paymentAmount) || 0,
    date: record.createdDate,
    method: 'Maintenance',
    reference: record.reference || '',
  };
}

export class ExcelTreasuryRepository {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.backupPath = `${this.filePath}.bak`;
    this.tempPath = `${this.filePath}.tmp.xlsx`;
    this.queue = Promise.resolve();
  }

  runExclusive(operation) {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async initialize() {
    return this.runExclusive(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      try {
        await access(this.filePath);
      } catch {
        try {
          await rename(this.backupPath, this.filePath);
        } catch {
          await this.writeFile({ owners: [], expenses: [], maintenance: [], financialYears: [], bankBalance: [], income: [], evidence: [], evidenceContent: [], evidenceMapping: [] });
        }
      }
      await rm(this.tempPath, { force: true });
      const workbook = await readWorkbook(this.filePath);
      const data = await this.readFile();
      const ownerHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.owners.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const maintenanceHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.maintenance.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const expenseHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.expenses.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const financialYearHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.financialYears.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const bankBalanceHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.bankBalance.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const incomeHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.income.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const evidenceHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.evidence.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const evidenceContentHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.evidenceContent.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      const evidenceMappingHeaders = (workbook.find((sheet) => sheet.sheet === SHEETS.evidenceMapping.name)?.data[0] || []).map((value) => String(value ?? '').trim());
      for (const owner of data.owners) {
        owner.role = normalizedRole(owner.role);
      }
      for (const expense of data.expenses) {
        expense.financialYear = String(expense.financialYear || '').trim() || financialYearFromDate(expense.createdDate);
      }
      for (const payment of data.maintenance) {
        payment.financialYear = maintenanceFinancialYear(payment);
        payment.paidAmount = payment.paidAmount ?? '';
        payment.remarks = String(payment.remarks || '').trim();
      }
      for (const income of data.income || []) {
        income.quarter = String(income.quarter || '').trim() || incomeQuarterFromDate(income.incomeDate);
        income.approvalComments = String(income.approvalComments || '').trim();
      }
      const schemaChanged = !SHEETS.owners.headers.every((header, index) => ownerHeaders[index] === header) || ownerHeaders.length !== SHEETS.owners.headers.length;
      const maintenanceSchemaChanged = !SHEETS.maintenance.headers.every((header, index) => maintenanceHeaders[index] === header) || maintenanceHeaders.length !== SHEETS.maintenance.headers.length;
      const expenseSchemaChanged = !SHEETS.expenses.headers.every((header, index) => expenseHeaders[index] === header) || expenseHeaders.length !== SHEETS.expenses.headers.length;
      const financialYearSchemaChanged = financialYearHeaders.length !== SHEETS.financialYears.headers.length || !SHEETS.financialYears.headers.every((header, index) => financialYearHeaders[index] === header);
      const bankBalanceSchemaChanged = bankBalanceHeaders.length !== SHEETS.bankBalance.headers.length || !SHEETS.bankBalance.headers.every((header, index) => bankBalanceHeaders[index] === header);
      const incomeSchemaChanged = incomeHeaders.length !== SHEETS.income.headers.length || !SHEETS.income.headers.every((header, index) => incomeHeaders[index] === header);
      const evidenceSchemaChanged = evidenceHeaders.length !== SHEETS.evidence.headers.length || !SHEETS.evidence.headers.every((header, index) => evidenceHeaders[index] === header);
      const evidenceContentSchemaChanged = evidenceContentHeaders.length !== SHEETS.evidenceContent.headers.length || !SHEETS.evidenceContent.headers.every((header, index) => evidenceContentHeaders[index] === header);
      const evidenceMappingSchemaChanged = evidenceMappingHeaders.length !== SHEETS.evidenceMapping.headers.length || !SHEETS.evidenceMapping.headers.every((header, index) => evidenceMappingHeaders[index] === header);
      const worksheetSchemaChanged = workbook.length !== Object.keys(SHEETS).length;
      const schemaNeedsMigration = worksheetSchemaChanged || schemaChanged || maintenanceSchemaChanged || expenseSchemaChanged || financialYearSchemaChanged || bankBalanceSchemaChanged || incomeSchemaChanged || evidenceSchemaChanged || evidenceContentSchemaChanged || evidenceMappingSchemaChanged;
      if (schemaNeedsMigration) {
        await this.backupBeforeEvidenceMigration();
        const migrationData = await this.readFile(true);
        for (const key of Object.keys(SHEETS)) {
          if (key !== 'evidenceContent') migrationData[key] = data[key];
        }
        await this.writeFile(migrationData);
      }
      return data;
    });
  }

  async backupBeforeEvidenceMigration() {
    const backupDirectory = path.resolve(process.env.EVIDENCE_BACKUP_DIRECTORY || this.evidenceBackupDirectory || path.dirname(this.filePath));
    await mkdir(backupDirectory, { recursive: true });
    const workbookName = path.basename(this.filePath, path.extname(this.filePath));
    const extension = path.extname(this.filePath) || '.xlsx';
    const backupPath = path.join(backupDirectory, `${workbookName}.before-evidence-cleanup-${new Date().toISOString().replace(/[:.]/g, '-')}${extension}`);
    await copyFile(this.filePath, backupPath);
    const [source, backup] = await Promise.all([readFileBytes(this.filePath), readFileBytes(backupPath)]);
    if (source.length !== backup.length || createHash('sha256').update(source).digest('hex') !== createHash('sha256').update(backup).digest('hex')) {
      throw new Error(`Evidence migration backup verification failed: ${backupPath}`);
    }
    return backupPath;
  }

  async readFile(includeEvidenceContent = false) {
    const sheets = await readWorkbook(this.filePath, { includeEvidenceContent });
    const byName = new Map(sheets.map((sheet) => [sheet.sheet, sheet.data]));
    const result = {};
    for (const [key, definition] of Object.entries(SHEETS)) {
      if (key === 'evidenceContent' && !includeEvidenceContent) {
        result[key] = [];
        continue;
      }
      const rows = byName.get(definition.name);
      if (!rows) {
        if (key === 'financialYears' || key === 'bankBalance' || key === 'income' || key === 'evidence' || key === 'evidenceContent' || key === 'evidenceMapping') {
          result[key] = [];
          continue;
        }
        throw new Error(`Required worksheet "${definition.name}" is missing.`);
      }
      result[key] = cellsToRecords(definition, rows);
    }
    for (const owner of result.owners) {
      owner.role = normalizedRole(owner.role);
    }
    if (!SHEETS.owners.name || !SHEETS.expenses.name || !SHEETS.maintenance.name) throw new Error('Required treasury worksheets are missing.');
    return result;
  }

  async writeFile(data) {
    const sheets = Object.entries(SHEETS).map(([key, definition]) => ({
      sheet: definition.name,
      data: recordsToSheet(definition, Array.isArray(data[key]) ? data[key] : []),
      stickyRowsCount: 1,
    }));
    await writeExcelFile(sheets).toFile(this.tempPath);
    await writeWorkbookWithInlineEvidenceContent(this.tempPath);
    try {
      await rename(this.filePath, this.backupPath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    try {
      await rename(this.tempPath, this.filePath);
      await rm(this.backupPath, { force: true });
    } catch (error) {
      try {
        await rename(this.backupPath, this.filePath);
      } catch {
        throw new Error(`Workbook replacement failed. Recovery copy is at ${this.backupPath}.`);
      }
      throw error;
    }
  }

  async read() {
    return this.runExclusive(() => this.readFile());
  }

  evidenceAccess(data, moduleName, referenceId, user, write = false) {
    const record = evidenceReference(data, moduleName, referenceId);
    if (!record) throw Object.assign(new Error('The evidence transaction was not found.'), { status: 404 });
    const role = String(user.app_metadata?.role || '');
    const ownerId = String(user.app_metadata?.ownerId || user.id || '');
    const scopeOwnerId = evidenceOwnerId(data, moduleName, record);
    const hasAdminReadAccess = role === 'admin' || role === 'executive_member';
    if (!hasAdminReadAccess && (role !== 'owner' || !ownerId || ownerId !== scopeOwnerId)) {
      throw Object.assign(new Error('You do not have access to this transaction evidence.'), { status: 403 });
    }
    if (write && role === 'executive_member') {
      throw Object.assign(new Error('Executive Member accounts have read-only access.'), { status: 403 });
    }
    if (write && (role !== 'admin' && !canWriteModuleEvidence(moduleName, record))) {
      throw Object.assign(new Error('Evidence cannot be changed for this transaction in its current status.'), { status: 403 });
    }
    if (write && moduleName === EVIDENCE_MODULES.OWNER && role !== 'admin') {
      throw Object.assign(new Error('Administrator access is required to change Owner evidence.'), { status: 403 });
    }
    return { record, scopeOwnerId };
  }

  async getEvidence(moduleName, referenceId, user) {
    const data = await this.read();
    this.evidenceAccess(data, moduleName, referenceId, user);
    const evidences = new Map((data.evidence || []).map((item) => [String(item.evidenceId), item]));
    return (data.evidenceMapping || [])
      .filter((mapping) => mapping.isActive && mapping.moduleName === moduleName && mapping.referenceId === String(referenceId))
      .map((mapping) => {
        const evidence = evidences.get(String(mapping.evidenceId));
        if (!evidence || !evidence.isActive) throw new Error('An active evidence association is incomplete.');
        return {
          mappingId: mapping.mappingId,
          evidenceId: evidence.evidenceId,
          fileName: evidence.fileName,
          fileExtension: evidence.fileExtension,
          mimeType: evidence.mimeType,
          fileSize: Number(evidence.fileSize),
          evidenceType: mapping.evidenceType,
          description: mapping.description,
          createdDate: mapping.createdDate || evidence.createdDate,
          createdBy: mapping.createdBy || evidence.createdBy,
          modifiedDate: mapping.modifiedDate || evidence.modifiedDate,
          modifiedBy: mapping.modifiedBy || evidence.modifiedBy,
        };
      });
  }

  async getEvidenceMapping(mappingId, user) {
    const data = await this.read();
    const mapping = (data.evidenceMapping || []).find((item) => item.mappingId === String(mappingId) && item.isActive);
    if (!mapping) throw Object.assign(new Error('Evidence association not found.'), { status: 404 });
    this.evidenceAccess(data, mapping.moduleName, mapping.referenceId, user);
    return { ...mapping };
  }

  async getEvidenceMetadata(evidenceId, user) {
    const data = await this.read();
    const evidence = (data.evidence || []).find((item) => item.evidenceId === String(evidenceId) && item.isActive);
    if (!evidence) throw Object.assign(new Error('Evidence not found.'), { status: 404 });
    const mappings = (data.evidenceMapping || []).filter((item) => item.isActive && item.evidenceId === evidence.evidenceId);
    for (const mapping of mappings) {
      try {
        this.evidenceAccess(data, mapping.moduleName, mapping.referenceId, user);
        return {
          evidenceId: evidence.evidenceId,
          fileName: evidence.fileName,
          fileExtension: evidence.fileExtension,
          mimeType: evidence.mimeType,
          fileSize: Number(evidence.fileSize),
        };
      } catch (error) {
        if (error.status !== 403 && error.status !== 404) throw error;
      }
    }
    throw Object.assign(new Error('Evidence not found.'), { status: 404 });
  }

  async getEvidenceCounts(moduleName, referenceIds, user) {
    if (!Array.isArray(referenceIds) || referenceIds.length > 500) {
      throw Object.assign(new Error('Request no more than 500 evidence counts at a time.'), { status: 400 });
    }
    const data = await this.read();
    const counts = {};
    const requestedReferences = new Set(referenceIds.map(String));
    for (const referenceId of requestedReferences) {
      this.evidenceAccess(data, moduleName, referenceId, user);
      counts[referenceId] = 0;
    }
    for (const mapping of data.evidenceMapping || []) {
      if (mapping.isActive && mapping.moduleName === moduleName && requestedReferences.has(String(mapping.referenceId))) {
        counts[String(mapping.referenceId)] += 1;
      }
    }
    return counts;
  }

  async addEvidence({ moduleName, referenceId, evidenceType, description = '', prepared, replaceMappingId = '', user }) {
    return this.transaction((data) => {
      const { record, scopeOwnerId } = this.evidenceAccess(data, moduleName, referenceId, user, true);
      if (!Array.isArray(prepared) || !prepared.length || prepared.length > MAX_EVIDENCE_FILES_PER_TRANSACTION) {
        throw Object.assign(new Error(`Choose between 1 and ${MAX_EVIDENCE_FILES_PER_TRANSACTION} evidence files.`), { status: 400 });
      }
      const previousMapping = replaceMappingId
        ? (data.evidenceMapping || []).find((mapping) => mapping.mappingId === String(replaceMappingId) && mapping.isActive)
        : null;
      if (replaceMappingId && (!previousMapping || previousMapping.moduleName !== moduleName || previousMapping.referenceId !== String(referenceId))) {
        throw Object.assign(new Error('The evidence association to replace was not found.'), { status: 404 });
      }
      const currentCount = (data.evidenceMapping || []).filter((mapping) => mapping.isActive
        && mapping.moduleName === moduleName && mapping.referenceId === String(referenceId)).length;
      if (currentCount - Number(Boolean(previousMapping)) + prepared.length > MAX_EVIDENCE_FILES_PER_TRANSACTION) {
        throw Object.assign(new Error(`This transaction cannot have more than ${MAX_EVIDENCE_FILES_PER_TRANSACTION} active evidence files.`), { status: 400 });
      }
      const selectedType = clean(evidenceType || EVIDENCE_TYPES.SUPPORTING, 80);
      if (!Object.values(EVIDENCE_TYPES).includes(selectedType)) {
        throw Object.assign(new Error('Choose a supported evidence category.'), { status: 400 });
      }
      const now = new Date().toISOString();
      const actor = evidenceActor(user);
      stampModified(record, user, now);
      const metadata = new Map((data.evidence || []).map((item) => [String(item.evidenceId), item]));
      const newMappings = [];
      for (const item of prepared) {
        const candidate = item.evidence;
        if (!candidate?.evidenceId || !/^[a-f0-9-]{36}$/i.test(candidate.evidenceId)
          || !/^[a-f0-9]{64}$/i.test(candidate.fileHash) || Number(candidate.fileSize) < 1
          || !Array.isArray(item.chunks) || !item.chunks.length
          || item.chunks.some((chunk) => typeof chunk !== 'string' || chunk.length > 30_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk))) {
          throw Object.assign(new Error('The evidence upload is incomplete.'), { status: 400 });
        }
        let existingEvidence;
        for (const evidence of data.evidence || []) {
          if (!evidence.isActive || evidence.fileHash !== candidate.fileHash) continue;
          const activeMapping = (data.evidenceMapping || []).find((mapping) => {
            if (!mapping.isActive || mapping.evidenceId !== evidence.evidenceId) return false;
            const linkedRecord = evidenceReference(data, mapping.moduleName, mapping.referenceId);
            return linkedRecord && evidenceOwnerId(data, mapping.moduleName, linkedRecord) === scopeOwnerId;
          });
          if (activeMapping) {
            existingEvidence = evidence;
            break;
          }
        }
        if (!existingEvidence) {
          data.evidence.push(candidate);
          for (const [chunkIndex, base64Chunk] of item.chunks.entries()) {
            data.evidenceContent.push({ evidenceId: candidate.evidenceId, chunkIndex, base64Chunk });
          }
          existingEvidence = candidate;
        }
        const mapping = {
          mappingId: randomUUID(),
          evidenceId: existingEvidence.evidenceId,
          moduleName,
          referenceId: String(referenceId),
          evidenceType: selectedType,
          description: clean(description, 500),
          isActive: true,
          createdDate: now,
          createdBy: actor,
          modifiedDate: now,
          modifiedBy: actor,
        };
        data.evidenceMapping.push(mapping);
        newMappings.push(mapping);
      }
      if (previousMapping) {
        previousMapping.isActive = false;
        previousMapping.modifiedDate = now;
        previousMapping.modifiedBy = actor;
        const priorEvidence = metadata.get(String(previousMapping.evidenceId));
        if (priorEvidence && !(data.evidenceMapping || []).some((mapping) => mapping.isActive && mapping.evidenceId === priorEvidence.evidenceId)) {
          priorEvidence.isActive = false;
          priorEvidence.modifiedDate = now;
          priorEvidence.modifiedBy = actor;
        }
      }
      const evidenceById = new Map((data.evidence || []).map((item) => [String(item.evidenceId), item]));
      return newMappings.map((mapping) => {
        const evidence = evidenceById.get(String(mapping.evidenceId));
        return {
          mappingId: mapping.mappingId,
          evidenceId: evidence.evidenceId,
          fileName: evidence.fileName,
          fileExtension: evidence.fileExtension,
          mimeType: evidence.mimeType,
          fileSize: Number(evidence.fileSize),
          evidenceType: mapping.evidenceType,
          description: mapping.description,
          createdDate: evidence.createdDate,
          createdBy: evidence.createdBy,
        };
      });
    });
  }

  async removeEvidence(mappingId, user) {
    return this.transaction((data) => {
      const mapping = (data.evidenceMapping || []).find((item) => item.mappingId === String(mappingId) && item.isActive);
      if (!mapping) throw Object.assign(new Error('Evidence association not found.'), { status: 404 });
      const { record } = this.evidenceAccess(data, mapping.moduleName, mapping.referenceId, user, true);
      const now = new Date().toISOString();
      const actor = evidenceActor(user);
      stampModified(record, user, now);
      mapping.isActive = false;
      mapping.modifiedDate = now;
      mapping.modifiedBy = actor;
      const evidence = (data.evidence || []).find((item) => item.evidenceId === mapping.evidenceId);
      if (evidence && !(data.evidenceMapping || []).some((item) => item.isActive && item.evidenceId === evidence.evidenceId)) {
        evidence.isActive = false;
        evidence.modifiedDate = now;
        evidence.modifiedBy = actor;
      }
      return { mappingId: mapping.mappingId, count: (data.evidenceMapping || []).filter((item) => item.isActive && item.moduleName === mapping.moduleName && item.referenceId === mapping.referenceId).length };
    });
  }

  async readEvidenceMappingContent(mappingId, user) {
    const data = await this.readFile(true);
    const mapping = (data.evidenceMapping || []).find((item) => item.mappingId === String(mappingId) && item.isActive);
    if (!mapping) throw Object.assign(new Error('Evidence association not found.'), { status: 404 });
    this.evidenceAccess(data, mapping.moduleName, mapping.referenceId, user);
    const evidence = (data.evidence || []).find((item) => item.evidenceId === mapping.evidenceId && item.isActive);
    return this.readEvidenceContentFromData(data, evidence);
  }

  async readEvidenceByEvidenceId(evidenceId, user) {
    const data = await this.readFile(true);
    const evidence = (data.evidence || []).find((item) => item.evidenceId === String(evidenceId) && item.isActive);
    if (!evidence) throw Object.assign(new Error('Evidence not found.'), { status: 404 });
    const mappings = (data.evidenceMapping || []).filter((item) => item.isActive && item.evidenceId === evidence.evidenceId);
    let authorized = false;
    for (const mapping of mappings) {
      try {
        this.evidenceAccess(data, mapping.moduleName, mapping.referenceId, user);
        authorized = true;
        break;
      } catch (error) {
        if (error.status !== 403 && error.status !== 404) throw error;
      }
    }
    if (!authorized) throw Object.assign(new Error('Evidence not found.'), { status: 404 });
    return this.readEvidenceContentFromData(data, evidence);
  }

  readEvidenceContentFromData(data, evidence) {
    if (!evidence) throw new Error('Evidence metadata is missing.');
    const chunks = (data.evidenceContent || [])
      .filter((item) => item.evidenceId === evidence.evidenceId)
      .sort((left, right) => Number(left.chunkIndex) - Number(right.chunkIndex));
    if (!chunks.length || chunks.some((chunk, index) => Number(chunk.chunkIndex) !== index
      || typeof chunk.base64Chunk !== 'string' || chunk.base64Chunk.length > 30_000
      || !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk.base64Chunk))) {
      throw new Error('Stored evidence content is incomplete or invalid.');
    }
    const encoded = chunks.map((chunk) => chunk.base64Chunk).join('');
    const buffer = Buffer.from(encoded, 'base64');
    if (!buffer.length || buffer.length !== Number(evidence.fileSize)
      || buffer.toString('base64') !== encoded
      || createHash('sha256').update(buffer).digest('hex') !== evidence.fileHash) {
      throw new Error('Stored evidence content failed integrity validation.');
    }
    return { fileName: evidence.fileName, mimeType: evidence.mimeType, buffer };
  }

  async transaction(update) {
    return this.runExclusive(async () => {
      const data = await this.readFile(true);
      const result = await update(data);
      await this.writeFile(data);
      return result;
    });
  }

  async getData(user, selectedFinancialYear = '') {
    const data = await this.read();
    const ownerRecords = data.owners;
    const filteredMaintenance = data.maintenance.filter((item) => maintenanceMatchesFinancialYear(item, selectedFinancialYear));
    const filteredExpenses = selectedFinancialYear
      ? data.expenses.filter((item) => String(item.financialYear || '').trim() === selectedFinancialYear || (!item.financialYear && financialYearFromDate(item.createdDate || item.submittedAt) === selectedFinancialYear))
      : data.expenses;
    const isAdmin = ['admin', 'executive_member'].includes(user.app_metadata.role);
    const adminOwnerRecords = ownerRecords.filter((owner) => owner.role !== 'Executive Member');
    const memberData = {
      ...data,
      owners: isAdmin ? sortByLatestActivity(ownerRecords) : ownerRecords,
      maintenance: isAdmin ? sortByLatestActivity(filteredMaintenance) : filteredMaintenance,
      expenses: isAdmin ? sortByLatestActivity(filteredExpenses) : filteredExpenses,
    };
    if (isAdmin) {
      const overview = this.toOverviewData({ ...memberData, owners: adminOwnerRecords });
      const financialSummary = buildAdminFinancialSummary({
        maintenance: filteredMaintenance,
        income: data.income || [],
        expenses: filteredExpenses,
      }, selectedFinancialYear);
      if (selectedFinancialYear) {
        overview.openingBalance = 0;
        overview.approvedIncome = (data.income || []).filter((item) => item.status === 'Approved' && item.financialYear === selectedFinancialYear).reduce((sum, item) => sum + Number(item.amount), 0);
        const previousStart = Number(selectedFinancialYear.slice(0, 4)) - 1;
        const previousFY = `${previousStart}-${String(previousStart + 1).slice(-2)}`;
        const previousMaintenance = data.maintenance.filter((item) => (item.financialYear || '').trim() === previousFY && item.status === 'Paid').reduce((sum, item) => sum + Number(item.paymentAmount), 0);
        overview.previousClosingBalance = (data.income || []).filter((item) => item.status === 'Approved' && item.financialYear === previousFY).reduce((sum, item) => sum + Number(item.amount), 0)
          + previousMaintenance
          - data.expenses.filter((item) => item.financialYear === previousFY && item.status === 'Paid').reduce((sum, item) => sum + Number(item.amount), 0);
        overview.openingBalance = overview.previousClosingBalance;
      }
      return {
        ...this.toClientData(memberData),
        adminAccounts: [],
        ownerCount: adminOwnerRecords.length,
        financialYears: data.financialYears || [],
        financialSummary,
        overview,
      };
    }
    const ownerId = String(user.app_metadata.ownerId || '');
    const ownRecord = ownerRecords.find((owner) => String(owner.ownerId) === ownerId);
    if (!ownRecord) throw new Error('No Owner Details row is linked to this account.');
    const maintenance = data.maintenance.filter((item) => String(item.ownerId) === ownerId && maintenanceMatchesFinancialYear(item, selectedFinancialYear));
    const ownerData = { owners: [ownRecord], expenses: [], maintenance };
    const clientData = this.toClientData(ownerData);
    return {
      ...clientData,
      overview: this.toOverviewData(ownerData),
      financialYears: (data.financialYears || []).map(({ financialYear, quarterlyAmount }) => ({ financialYear, quarterlyAmount })),
      ownerCount: 1,
      owners: clientData.owners.map(({ id, name, phase, plotNumber, plotType }) => ({ id, name, phase, plotNumber, plotType })),
    };
  }

  toOverviewData(data) {
    const clientData = this.toClientData(data);
    const maintenance = clientData.maintenance.map(({ id, ownerId, owner, title, quarter, phaseNumber, createdDate, createdBy, modifiedDate, modifiedBy, status, paymentAmount, amount, date, method, reference }) => ({
      id, ownerId, owner, title, quarter, phaseNumber, createdDate, createdBy, modifiedDate, modifiedBy, status, paymentAmount, amount, date, method, reference,
    }));
    return {
      ownerCount: data.owners.length,
      expenses: clientData.expenses.map(({ id, title, description, expenseType, expenseTypeDetails, paymentNumber, submittedAt, createdDate, createdBy, modifiedDate, modifiedBy, status, amount, owner }) => ({
        id, title, description, expenseType, expenseTypeDetails, paymentNumber, submittedAt, createdDate, createdBy, modifiedDate, modifiedBy, status, amount, owner,
      })),
      maintenance,
      payments: maintenance,
    };
  }

  toClientData(data) {
    const owners = data.owners.map((owner) => ({
      ...Object.fromEntries(Object.entries(owner).filter(([key]) => key !== 'password')),
      id: owner.ownerId,
      username: owner.username,
      phone: owner.mobileNumber,
      secondaryPhone: owner.secondaryMobileNumber,
      passwordConfigured: Boolean(owner.password),
    }));
    const expenses = data.expenses.map((record) => {
      const owner = owners.find((item) => normalizedPhone(item.phone) === normalizedPhone(record.requestedBy));
      return { ...publicExpense(record), owner: owner?.name || record.requestedBy };
    });
    const maintenance = data.maintenance.map(publicMaintenance);
    return { owners, expenses, maintenance, payments: maintenance };
  }

  async createOwner(input, user) {
    rejectExecutiveMemberWrite(user);
    return this.transaction(async (data) => {
      const password = storeOwnerPassword(input.password);
      const role = clean(input.role, 40) === 'Executive Member' ? 'Executive Member' : 'Member';
      const owner = {
        ownerId: nextId('OWN', 'ownerId', data.owners),
        username: clean(input.username, 32).toLowerCase(),
        password,
        name: clean(input.name, 120),
        mobileNumber: clean(input.mobileNumber, 24),
        email: clean(input.email, 160),
        phase: clean(input.phase, 20),
        plotNumber: clean(input.plotNumber, 40),
        address: clean(input.address, 300),
        secondaryMobileNumber: clean(input.secondaryMobileNumber, 24),
        secondaryEmail: clean(input.secondaryEmail, 160),
        moveInDate: clean(input.moveInDate, 10),
        plotType: clean(input.plotType, 40),
        createdDate: new Date().toISOString(),
        createdBy: actorName(user),
        role,
      };
      if (owner.plotType && !PLOT_TYPES.includes(owner.plotType)) throw new Error('Choose Movedin, UnderConstruction, or Movedout as the plot type.');
      this.validateOwner(owner, data.owners);
      data.owners.push(owner);
      return publicOwner(owner);
    });
  }

  async updateOwner(ownerId, input, user = {}) {
    rejectExecutiveMemberWrite(user);
    return this.transaction(async (data) => {
      const index = data.owners.findIndex((owner) => owner.ownerId === String(ownerId));
      if (index < 0) throw new Error('Owner not found.');
      const current = data.owners[index];
      const updated = {
        ...current,
        role: current.role === 'Admin'
          ? 'Admin'
          : clean(input.role, 40) === 'Executive Member' ? 'Executive Member' : 'Member',
        username: clean(input.username, 32).toLowerCase(),
        name: clean(input.name, 120),
        mobileNumber: clean(input.mobileNumber, 24),
        email: clean(input.email, 160),
        phase: clean(input.phase, 20),
        plotNumber: clean(input.plotNumber, 40),
        address: clean(input.address, 300),
        secondaryMobileNumber: clean(input.secondaryMobileNumber, 24),
        secondaryEmail: clean(input.secondaryEmail, 160),
        moveInDate: clean(input.moveInDate, 10),
        plotType: input.plotType === undefined ? current.plotType : clean(input.plotType, 40),
      };
      if (updated.plotType && !PLOT_TYPES.includes(updated.plotType) && updated.plotType !== current.plotType) {
        throw new Error('Choose Movedin, UnderConstruction, or Movedout as the plot type.');
      }
      if (input.password) updated.password = storeOwnerPassword(input.password);
      this.validateOwner(
        updated,
        data.owners.filter((owner) => owner.ownerId !== current.ownerId),
        { skipUsernameDuplicate: normalizedText(updated.username) === normalizedText(current.username) },
      );
      stampModified(updated, user);
      data.owners[index] = updated;
      return publicOwner(updated);
    });
  }

  async getMyProfile(user) {
    const ownerId = authenticatedOwnerId(user);
    const data = await this.read();
    const owner = data.owners.find((item) => item.ownerId === ownerId);
    if (!owner) throw Object.assign(new Error('Owner profile not found.'), { status: 404 });
    return publicOwner(owner);
  }

  async updateMyProfile(input, user) {
    rejectExecutiveMemberWrite(user);
    const ownerId = authenticatedOwnerId(user);
    return this.transaction((data) => {
      const index = data.owners.findIndex((owner) => owner.ownerId === ownerId);
      if (index < 0) throw Object.assign(new Error('Owner profile not found.'), { status: 404 });
      const current = data.owners[index];
      const updated = {
        ...current,
        name: input.name === undefined ? current.name : clean(input.name, 120),
        mobileNumber: input.mobileNumber === undefined ? current.mobileNumber : clean(input.mobileNumber, 24),
        secondaryMobileNumber: input.secondaryMobileNumber === undefined ? current.secondaryMobileNumber : clean(input.secondaryMobileNumber, 24),
        email: input.email === undefined ? current.email : clean(input.email, 160),
        secondaryEmail: input.secondaryEmail === undefined ? current.secondaryEmail : clean(input.secondaryEmail, 160),
        address: input.address === undefined ? current.address : clean(input.address, 300),
      };
      this.validateOwner(updated, data.owners.filter((owner) => owner.ownerId !== ownerId));
      stampModified(updated, user);
      data.owners[index] = updated;
      for (const payment of data.maintenance) {
        if (payment.ownerId === ownerId && payment.ownerName !== updated.name) {
          payment.ownerName = updated.name;
          stampModified(payment, user);
        }
      }
      return publicOwner(updated);
    });
  }

  async changeMyPassword({ currentPassword, newPassword, confirmPassword }, user) {
    rejectExecutiveMemberWrite(user);
    const ownerId = authenticatedOwnerId(user);
    return this.transaction(async (data) => {
      const owner = data.owners.find((item) => item.ownerId === ownerId);
      if (!owner) throw Object.assign(new Error('Owner profile not found.'), { status: 404 });
      if (!await verifyPassword(currentPassword, owner.password)) throw new Error('Current password is incorrect.');
      if (newPassword !== confirmPassword) throw new Error('New password and confirmation do not match.');
      if (await verifyPassword(newPassword, owner.password)) throw new Error('New password must be different from the current password.');
      owner.password = storeOwnerPassword(newPassword);
      stampModified(owner, user);
      return { passwordUpdated: true };
    });
  }

  async deleteOwner(ownerId, user = {}) {
    rejectExecutiveMemberWrite(user);
    return this.transaction((data) => {
      const index = data.owners.findIndex((owner) => owner.ownerId === String(ownerId));
      if (index < 0) throw new Error('Owner not found.');
      if (data.owners[index].role === 'Admin' && data.owners.filter((item) => item.role === 'Admin').length === 1) throw new Error('Admin accounts cannot be deleted as Owners. The last Admin account cannot be deleted.');
      const [owner] = data.owners.splice(index, 1);
      const mobileNumber = normalizedPhone(owner.mobileNumber);
      const expenseCount = data.expenses.length;
      const maintenanceCount = data.maintenance.length;
      for (const expense of data.expenses.filter((item) => normalizedPhone(item.requestedBy) === mobileNumber)) {
        deactivateEvidenceMappings(data, EVIDENCE_MODULES.EXPENSE, expense.expenseId, user);
      }
      for (const payment of data.maintenance.filter((item) => String(item.ownerId) === String(owner.ownerId))) {
        deactivateEvidenceMappings(data, EVIDENCE_MODULES.MAINTENANCE, `${payment.ownerId}:${payment.title}:${payment.quarter}`, user);
      }
      deactivateEvidenceMappings(data, EVIDENCE_MODULES.OWNER, owner.ownerId, user);
      data.expenses = data.expenses.filter((item) => normalizedPhone(item.requestedBy) !== mobileNumber);
      data.maintenance = data.maintenance.filter((item) => String(item.ownerId) !== String(owner.ownerId));
      return {
        owner: { id: owner.ownerId, name: owner.name },
        deletedExpenses: expenseCount - data.expenses.length,
        deletedMaintenance: maintenanceCount - data.maintenance.length,
      };
    });
  }

  async importOwners(inputs, user) {
    rejectExecutiveMemberWrite(user);
    return this.transaction(async (data) => {
      if (!Array.isArray(inputs) || !inputs.length) throw new Error('The workbook contains no owner rows.');
      const imported = [];
      for (const input of inputs) {
        const password = input.password ? storeOwnerPassword(input.password) : '';
        const owner = {
          ownerId: nextId('OWN', 'ownerId', data.owners),
          username: clean(input.username, 32).toLowerCase(),
          password,
          name: clean(input.name, 120),
          mobileNumber: clean(input.mobileNumber, 24),
          email: clean(input.email, 160),
          phase: clean(input.phase, 20),
          plotNumber: clean(input.plotNumber, 40),
          address: clean(input.address, 300),
          secondaryMobileNumber: clean(input.secondaryMobileNumber, 24),
          secondaryEmail: clean(input.secondaryEmail, 160),
          moveInDate: clean(input.moveInDate, 10),
          plotType: clean(input.plotType, 40),
          createdDate: new Date().toISOString(),
          createdBy: actorName(user),
          role: 'Member',
        };
        this.validateOwner(owner, data.owners);
        data.owners.push(owner);
        imported.push(publicOwner(owner));
      }
      return imported;
    });
  }

  validateOwner(owner, others, { skipUsernameDuplicate = false } = {}) {
    const isExecutiveMember = owner.role === 'Executive Member';
    if (!owner.username || !owner.name || !owner.mobileNumber || (!isExecutiveMember && (!owner.phase || !owner.plotNumber))) {
      throw new Error(isExecutiveMember
        ? 'Username, name, and mobile number are required.'
        : 'Username, name, mobile, phase, and plot number are required.');
    }
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(owner.username)) throw new Error('Username must be 3–32 letters, numbers, dots, underscores, or hyphens.');
    if (owner.phase && !PHASES.includes(owner.phase)) throw new Error('Choose Phase 1, Phase 2, or Phase 3.');
    if (!/^\+?[\d\s()-]{8,24}$/.test(owner.mobileNumber)) throw new Error('Enter a valid mobile number.');
    if (owner.secondaryMobileNumber && !/^\+?[\d\s()-]{8,24}$/.test(owner.secondaryMobileNumber)) throw new Error('Enter a valid secondary mobile number.');
    if (owner.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.email)) throw new Error('Enter a valid email address.');
    if (owner.secondaryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.secondaryEmail)) throw new Error('Enter a valid secondary email address.');
    const mobile = normalizedPhone(owner.mobileNumber);
    if (!skipUsernameDuplicate && others.some((item) => normalizedText(item.username) === owner.username)) throw new Error('That username is already assigned to an Owner.');
    if (others.some((item) => normalizedPhone(item.mobileNumber) === mobile)) throw new Error('That mobile number is already assigned to an Owner.');
    const plot = owner.phase && owner.plotNumber ? `${normalizedText(owner.phase)}:${normalizedText(owner.plotNumber)}` : '';
    if (plot && others.some((item) => `${normalizedText(item.phase)}:${normalizedText(item.plotNumber)}` === plot)) throw new Error('That plot already has an Owner record.');
  }

  async findAccountByUsername(username, role) {
    const data = await this.read();
    const lookup = normalizedText(username);
    const expectedRole = role === 'admin' ? 'Admin' : role === 'executive_member' ? 'Executive Member' : 'Member';
    const accounts = data.owners.filter((owner) => owner.role === expectedRole && normalizedText(owner.username) === lookup);
    return accounts.length === 1 ? accounts[0] : null;
  }

  async findOwnerByUsername(username) {
    const data = await this.read();
    const lookup = normalizedText(username);
    const accounts = data.owners.filter((owner) => normalizedText(owner.username) === lookup);
    return accounts.length === 1 ? accounts[0] : null;
  }

  requireAdmin(user) {
    if (user?.app_metadata?.role !== 'admin') throw Object.assign(new Error('Administrator access is required.'), { status: 403 });
  }

  requireAdminRead(user) {
    if (!['admin', 'executive_member'].includes(user?.app_metadata?.role)) {
      throw Object.assign(new Error('Admin workspace access is required.'), { status: 403 });
    }
  }

  async getBankBalance(user) {
    this.requireAdminRead(user);
    const [record] = (await this.read()).bankBalance || [];
    const balance = Number(record?.bankBalance);
    return {
      bankBalance: Number.isFinite(balance) ? balance : null,
      lastUpdatedDateTime: String(record?.lastUpdatedDateTime || ''),
      updatedBy: String(record?.updatedBy || ''),
      createdDate: String(record?.createdDate || ''),
      createdBy: String(record?.createdBy || ''),
      modifiedDate: String(record?.modifiedDate || ''),
      modifiedBy: String(record?.modifiedBy || ''),
    };
  }

  async updateBankBalance(input, user) {
    this.requireAdmin(user);
    const rawBalance = input?.bankBalance;
    const balance = Number(rawBalance);
    if (!['string', 'number'].includes(typeof rawBalance)
      || (typeof rawBalance === 'string' && !rawBalance.trim())
      || !Number.isFinite(balance) || balance < 0 || balance > Number.MAX_SAFE_INTEGER / 100) {
      throw new Error('Enter a valid non-negative bank balance.');
    }
    return this.transaction((data) => {
      const current = (data.bankBalance || [])[0];
      const timestamp = new Date().toISOString();
      const actor = actorName(user);
      const record = {
        bankBalance: Math.round(balance * 100) / 100,
        lastUpdatedDateTime: timestamp,
        updatedBy: actor,
        createdDate: current?.createdDate || '',
        createdBy: current?.createdBy || '',
        modifiedDate: timestamp,
        modifiedBy: actor,
      };
      if (!current) {
        record.createdDate = timestamp;
        record.createdBy = actor;
      }
      data.bankBalance = [record];
      return record;
    });
  }

  async saveFinancialYear(input, user) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      const financialYear = clean(input.financialYear, 9);
      const startDate = clean(input.startDate, 10);
      const endDate = clean(input.endDate, 10);
      const quarterlyAmount = Number(input.quarterlyAmount);
      if (!/^\d{4}-\d{2}$/.test(financialYear)) throw new Error('Enter the financial year as YYYY-YY.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error('Enter valid financial year start and end dates.');
      if (!Number.isFinite(quarterlyAmount) || quarterlyAmount <= 0) throw new Error('Enter a valid quarterly maintenance amount.');
      const existing = (data.financialYears || []).find((item) => item.financialYear === financialYear);
      const status = input.status === 'Inactive' ? 'Inactive' : 'Active';
      const timestamp = new Date().toISOString();
      if (status === 'Active') {
        for (const item of data.financialYears || []) {
          if (item !== existing && item.status !== 'Inactive') {
            item.status = 'Inactive';
            stampModified(item, user, timestamp);
          }
        }
      }
      const record = {
        financialYear,
        startDate,
        endDate,
        quarterlyAmount,
        status,
        createdDate: existing ? existing.createdDate || '' : timestamp,
        createdBy: existing ? existing.createdBy || '' : actorName(user),
        modifiedDate: timestamp,
        modifiedBy: actorName(user),
      };
      data.financialYears = data.financialYears || [];
      if (existing) Object.assign(existing, record);
      else data.financialYears.push(record);
      return record;
    });
  }

  async getMyMaintenance(user, selectedFinancialYear = '') {
    const ownerId = String(user?.app_metadata?.ownerId || user?.id || '');
    if (!ownerId) throw Object.assign(new Error('No Owner ID is linked to this account.'), { status: 403 });
    const data = await this.read();
    const maintenance = data.maintenance.filter((item) => String(item.ownerId) === ownerId
      && maintenanceMatchesFinancialYear(item, selectedFinancialYear));
    return maintenance.map(publicMaintenance);
  }

  async getOwnersMaintenance(selectedFinancialYear = '') {
    const data = await this.read();
    const maintenance = data.maintenance.filter((item) => maintenanceMatchesFinancialYear(item, selectedFinancialYear));
    return maintenance.map(publicMaintenance);
  }

  async getIncome(user, selectedFinancialYear = '') {
    const data = await this.read();
    const hasAdminReadAccess = ['admin', 'executive_member'].includes(user.app_metadata.role);
    const income = data.income.filter((item) => (!selectedFinancialYear || item.financialYear === selectedFinancialYear)
      && (hasAdminReadAccess || item.requestedBy === String(user.app_metadata.ownerId || user.id)));
    const records = income.map((item) => ({ ...item, id: item.incomeId }));
    return hasAdminReadAccess ? sortByLatestActivity(records) : records;
  }

  async createIncome(input, user) {
    rejectExecutiveMemberWrite(user);
    return this.transaction((data) => {
      data.income = data.income || [];
      const title = clean(input.title, 120);
      const amount = Number(input.amount);
      const financialYear = clean(input.financialYear, 9);
      const quarter = clean(input.quarter, 2) || incomeQuarterFromDate(input.incomeDate);
      const incomeDate = clean(input.incomeDate, 10) || incomeDateForQuarter(financialYear, quarter);
      if (!title || !Number.isFinite(amount) || amount <= 0) throw new Error('Enter a title and income amount greater than zero.');
      if (!QUARTERS.includes(quarter)) throw new Error('Choose a valid financial quarter.');
      if (!/^\d{4}-\d{2}$/.test(financialYear)) throw new Error('Enter a valid financial year.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(incomeDate)) throw new Error('Enter a valid income date.');
      const record = {
        incomeId: nextId('INC', 'incomeId', data.income),
        title,
        description: clean(input.description, 1000),
        amount,
        incomeDate,
        financialYear,
        quarter,
        approvalComments: '',
        status: 'Pending',
        requestedBy: String(user.app_metadata.ownerId || user.id || ''),
        approvedBy: '',
        approvedDate: '',
        createdDate: new Date().toISOString(),
        createdBy: actorName(user),
        comments: clean(input.comments, 1000),
      };
      data.income.push(record);
      return { ...record, id: record.incomeId };
    });
  }

  async updateIncome(incomeId, input, user) {
    rejectExecutiveMemberWrite(user);
    return this.transaction((data) => {
      const record = (data.income || []).find((item) => item.incomeId === String(incomeId));
      if (!record) throw new Error('Income record not found.');
      if (record.status !== 'Pending') throw new Error('Only pending income records can be edited.');
      if (user.app_metadata.role !== 'admin' && record.requestedBy !== String(user.app_metadata.ownerId || user.id)) throw new Error('You can edit only your own income requests.');
      record.title = clean(input.title, 120);
      record.description = clean(input.description, 1000);
      record.amount = Number(input.amount);
      record.financialYear = clean(input.financialYear, 9);
      record.quarter = clean(input.quarter, 2) || incomeQuarterFromDate(input.incomeDate) || record.quarter;
      record.incomeDate = clean(input.incomeDate, 10) || incomeDateForQuarter(record.financialYear, record.quarter) || record.incomeDate;
      record.comments = clean(input.comments, 1000);
      if (!record.title || !Number.isFinite(record.amount) || record.amount <= 0) throw new Error('Enter a title and income amount greater than zero.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(record.incomeDate) || !/^\d{4}-\d{2}$/.test(record.financialYear)) throw new Error('Enter a valid income date and financial year.');
      if (!QUARTERS.includes(record.quarter)) throw new Error('Choose a valid financial quarter.');
      stampModified(record, user);
      return { ...record, id: record.incomeId };
    });
  }

  async updateIncomeStatus(incomeId, status, comments, user) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      const record = (data.income || []).find((item) => item.incomeId === String(incomeId));
      if (!record) throw new Error('Income record not found.');
      if (!['Approved', 'Rejected'].includes(status)) throw new Error('Choose Approved or Rejected.');
      record.status = status;
      record.approvedBy = actorName(user);
      record.approvedDate = isoDate();
      record.approvalComments = clean(comments, 1000);
      stampModified(record, user);
      return { ...record, id: record.incomeId };
    });
  }

  async findAccountByMobileNumber(mobileNumber) {
    const data = await this.read();
    const lookup = normalizedPhone(mobileNumber);
    const accounts = data.owners.filter((owner) => normalizedPhone(owner.mobileNumber) === lookup);
    return accounts.length === 1 ? accounts[0] : null;
  }

  async createExpense(input, user) {
    rejectExecutiveMemberWrite(user);
    return this.transaction((data) => {
      const ownerId = authenticatedOwnerId(user);
      const owner = data.owners.find((item) => item.ownerId === ownerId);
      if (!owner) throw Object.assign(new Error('Your account is not linked to an Owner profile.'), { status: 403 });
      const expenseType = clean(input.expenseType, 40);
      if (!isExpenseTypeAllowed(expenseType)) throw new Error('Choose a valid Expense Type.');
      const expenseTypeDetails = expenseType === 'Other' ? clean(input.expenseTypeDetails, 500) : '';
      if (expenseType === 'Other' && !expenseTypeDetails) throw new Error('Enter details for the Other expense type.');
      const amount = Number(input.amount);
      const title = clean(input.title, 120);
      if (!title || !Number.isFinite(amount) || amount <= 0) throw new Error('Enter a title and an amount greater than zero.');
      const recordFinancialYear = clean(input.financialYear, 9) || financialYearFromDate(isoDate());
      if (!/^\d{4}-\d{2}$/.test(recordFinancialYear)) throw new Error('Enter a valid financial year.');
      const expense = {
        expenseId: nextId('EXP', 'expenseId', data.expenses),
        title,
        description: clean(input.description, 1000),
        comment: clean(input.comment, 1000),
        amount,
        approvedBy: '',
        requestedBy: normalizedPhone(owner.mobileNumber),
        status: 'Pending',
        financialYear: recordFinancialYear,
        expenseType,
        expenseTypeDetails,
        paymentNumber: clean(input.paymentNumber, 120),
        createdDate: new Date().toISOString(),
        createdBy: actorName(user),
      };
      data.expenses.push(expense);
      return publicExpense(expense);
    });
  }

  async updateExpense(expenseId, input, user) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      const expense = data.expenses.find((item) => item.expenseId === String(expenseId));
      if (!expense) throw new Error('Expense request not found.');
      if (expense.status !== 'Pending') throw new Error('Only pending expense requests can be edited.');

      const expenseType = clean(input.expenseType, 40);
      if (!isExpenseTypeAllowed(expenseType)) throw new Error('Choose a valid Expense Type.');
      const expenseTypeDetails = expenseType === 'Other' ? clean(input.expenseTypeDetails, 500) : '';
      if (expenseType === 'Other' && !expenseTypeDetails) throw new Error('Enter details for the Other expense type.');
      const amount = Number(input.amount);
      const title = clean(input.title, 120);
      const financialYear = clean(input.financialYear, 9);
      if (!title || !Number.isFinite(amount) || amount <= 0) throw new Error('Enter a title and an amount greater than zero.');
      if (!/^\d{4}-\d{2}$/.test(financialYear)) throw new Error('Enter a valid financial year.');

      expense.title = title;
      expense.description = clean(input.description, 1000);
      expense.comment = clean(input.comment, 1000);
      expense.amount = amount;
      expense.expenseType = expenseType;
      expense.expenseTypeDetails = expenseTypeDetails;
      expense.paymentNumber = clean(input.paymentNumber, 120);
      expense.financialYear = financialYear;
      stampModified(expense, user);
      return { expense: publicExpense(expense) };
    });
  }

  async updateExpenseStatus(expenseId, status, comment, user, preparedEvidence = []) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      const expense = data.expenses.find((item) => item.expenseId === String(expenseId));
      if (!expense) throw new Error('Expense request not found.');
      const actor = actorName(user);
      if (status === 'Paid' && ['Approved', 'Paid'].includes(expense.status)) {
        if (!(data.evidenceMapping || []).some((mapping) => mapping.isActive
          && mapping.moduleName === EVIDENCE_MODULES.EXPENSE
          && mapping.referenceId === String(expense.expenseId)
          && mapping.evidenceType === 'Payment evidence')) {
          throw Object.assign(new Error('Upload payment evidence before marking this expense as paid.'), { status: 400 });
        }
        expense.status = 'Paid';
        stampModified(expense, user);
        return publicExpense(expense);
      }
      if (publicExpense(expense).status !== 'Pending') throw new Error('Only pending expenses can be decided.');
      if (!['Approved', 'Rejected'].includes(status)) throw new Error('Choose Approved, Rejected, or Paid for an approved expense.');
      if (status === 'Rejected') {
        expense.approvedBy = `Rejected by: ${actor}`;
        if (clean(comment, 1000)) expense.comment = clean(comment, 1000);
      } else {
        expense.approvedBy = actor;
        expense.status = 'Approved';
      }
      stampModified(expense, user);
      return publicExpense(expense);
    });
  }

  async deleteExpense(expenseId, user) {
    rejectExecutiveMemberWrite(user);
    return this.transaction((data) => {
      const index = data.expenses.findIndex((item) => item.expenseId === String(expenseId));
      if (index < 0) throw new Error('Expense request not found.');
      const [expense] = data.expenses.splice(index, 1);
      deactivateEvidenceMappings(data, EVIDENCE_MODULES.EXPENSE, expense.expenseId, { id: 'admin', user_metadata: { full_name: 'Administrator' } });
      return { id: expense.expenseId, title: expense.title };
    });
  }

  async generateQuarterlyMaintenance({ ownerIds, ownerId, phase, quarter, financialYear, quarterlyAmount }, user) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      if (!QUARTERS.includes(quarter)) throw new Error('Choose Q1, Q2, Q3, or Q4.');
      const fy = clean(financialYear, 9);
      if (!/^\d{4}-\d{2}$/.test(fy)) throw new Error('Enter the financial year as YYYY-YY.');
      const configured = (data.financialYears || []).find((item) => item.financialYear === fy && item.status === 'Active');
      const amount = Number(configured?.quarterlyAmount || quarterlyAmount || QUARTERLY_MAINTENANCE_AMOUNT);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a valid quarterly maintenance amount.');
      let selected = data.owners.filter((owner) => owner.role !== 'Executive Member');
      if (ownerId) {
        const individual = selected.find((item) => String(item.ownerId) === String(ownerId));
        if (!individual) throw new Error('Select a valid Owner.');
        if (phase && ['Phase 1', 'Phase 2', 'Phase 3'].includes(phase) && individual.phase !== phase) throw new Error('Selected phase does not match this Owner.');
      }
      if (Array.isArray(ownerIds) && ownerIds.length) {
        selected = selected.filter((item) => ownerIds.map(String).includes(String(item.ownerId)));
      } else if (ownerId) {
        selected = selected.filter((item) => String(item.ownerId) === String(ownerId));
      }
      if (phase && phase !== 'All phases') selected = selected.filter((item) => item.phase === phase);
      if (!selected.length) throw new Error('Select a valid Owner.');
      const title = `Quarterly maintenance FY ${fy}`;
      const created = [];
      let skipped = 0;
      for (const owner of selected) {
        const exists = data.maintenance.some((item) => item.ownerId === owner.ownerId && item.title === title && item.quarter === quarter);
        if (exists) { skipped += 1; continue; }
        const phaseMatch = owner.phase.match(/\d+/);
        const record = {
          ownerId: owner.ownerId,
          ownerName: owner.name,
          title,
          quarter,
          plotNumber: owner.plotNumber,
          phaseNumber: phaseMatch ? phaseMatch[0] : owner.phase,
          paymentAmount: amount,
          status: 'Pending',
          createdDate: new Date().toISOString(),
          createdBy: actorName(user),
          paymentDate: '',
          paymentMethod: '',
          reference: '',
          financialYear: fy,
          paidAmount: '',
          remarks: '',
        };
        data.maintenance.push(record);
        created.push(publicMaintenance(record));
      }
      return { created, skipped, quarterlyAmount: amount };
    });
  }

  async updateMaintenanceStatus({ ownerId, title, quarter, status }, user) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      if (!STATUSES.includes(status)) throw new Error('Choose Pending, Pending Approval, Approved, Rejected, Paid, or NA.');
      const record = data.maintenance.find((item) => item.ownerId === String(ownerId) && item.title === String(title) && item.quarter === String(quarter));
      if (!record) throw new Error('Maintenance record not found.');
      assertNotOwnMaintenance(record, user);
      if (status === 'Paid' && !(data.evidenceMapping || []).some((mapping) => mapping.isActive
        && mapping.moduleName === EVIDENCE_MODULES.MAINTENANCE
        && mapping.referenceId === `${record.ownerId}:${record.title}:${record.quarter}`
        && mapping.evidenceType === 'Payment evidence')) {
        throw Object.assign(new Error('Add payment evidence before marking this payment as paid.'), { status: 400 });
      }
      record.status = status;
      if (status === 'Paid' && !(Number(record.paidAmount) > 0)) {
        record.paidAmount = Number(record.paymentAmount) || 0;
      }
      stampModified(record, user);
      return publicMaintenance(record);
    });
  }

  async updateAdminMaintenanceDetails({
    ownerId,
    title,
    quarter,
    paymentDate,
    paymentMethod,
    paidAmount,
    reference,
    remarks,
  }, user) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      const record = data.maintenance.find((item) => item.ownerId === String(ownerId) && item.title === String(title) && item.quarter === String(quarter));
      if (!record) throw new Error('Maintenance record not found.');
      if (record.status === 'Paid') throw new Error('Paid maintenance records are read-only.');
      assertNotOwnMaintenance(record, user);

      const normalizedDate = clean(paymentDate, 10);
      const parsedDate = new Date(`${normalizedDate}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== normalizedDate) {
        throw new Error('Enter a valid payment date.');
      }
      if (!['UPI', 'Bank transfer', 'Cash', 'Other'].includes(paymentMethod)) throw new Error('Choose a valid payment method.');
      const amountInCents = Math.round(Number(paidAmount) * 100);
      const dueInCents = Math.round(Number(record.paymentAmount) * 100);
      if (!Number.isSafeInteger(amountInCents) || amountInCents <= 0 || amountInCents !== dueInCents) {
        throw new Error('Paid amount must equal the full maintenance amount due.');
      }
      const referenceId = `${record.ownerId}:${record.title}:${record.quarter}`;
      if (!(data.evidenceMapping || []).some((mapping) => mapping.isActive
        && mapping.moduleName === EVIDENCE_MODULES.MAINTENANCE
        && mapping.referenceId === referenceId
        && mapping.evidenceType === 'Payment evidence')) {
        throw Object.assign(new Error('Add payment evidence before marking this payment as paid.'), { status: 400 });
      }

      record.paymentDate = normalizedDate;
      record.paymentMethod = paymentMethod;
      record.reference = clean(reference, 120);
      record.paidAmount = amountInCents / 100;
      record.remarks = clean(remarks, 500);
      record.status = 'Paid';
      stampModified(record, user);
      return { payment: publicMaintenance(record) };
    });
  }

  async updateOwnerMaintenanceDetails({
    title,
    quarter,
    paymentDate,
    paymentMethod,
    paidAmount,
    reference,
    remarks,
  }, user) {
    rejectExecutiveMemberWrite(user);
    return this.transaction((data) => {
      const ownerId = String(user.app_metadata.ownerId || user.id || '');
      if (!ownerId) throw Object.assign(new Error('No Owner ID is linked to this account.'), { status: 403 });
      const record = data.maintenance.find((item) => item.ownerId === ownerId && item.title === String(title) && item.quarter === String(quarter));
      if (!record) throw new Error('Maintenance record not found for this Owner.');
      if (record.status === 'Pending Approval') {
        throw Object.assign(new Error('This maintenance payment is awaiting Admin approval. Duplicate submissions are not allowed.'), { status: 409 });
      }
      if (!['Pending', 'Rejected'].includes(record.status)) throw new Error('Only pending or rejected maintenance records can be submitted.');
      const normalizedDate = clean(paymentDate, 10);
      const parsedDate = new Date(`${normalizedDate}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== normalizedDate) {
        throw new Error('Enter a valid payment date.');
      }
      if (!['UPI', 'Bank transfer', 'Cash', 'Other'].includes(paymentMethod)) throw new Error('Choose a valid payment method.');
      const amountInCents = Math.round(Number(paidAmount) * 100);
      const dueInCents = Math.round(Number(record.paymentAmount) * 100);
      if (!Number.isSafeInteger(amountInCents) || amountInCents <= 0 || amountInCents !== dueInCents) {
        throw new Error('Paid amount must equal the full maintenance amount due.');
      }
      const referenceId = `${record.ownerId}:${record.title}:${record.quarter}`;
      if (!(data.evidenceMapping || []).some((mapping) => mapping.isActive
        && mapping.moduleName === EVIDENCE_MODULES.MAINTENANCE
        && mapping.referenceId === referenceId
        && mapping.evidenceType === 'Payment evidence')) {
        throw Object.assign(new Error('Add payment evidence before submitting.'), { status: 400 });
      }
      record.paymentDate = normalizedDate;
      record.paymentMethod = paymentMethod;
      record.reference = clean(reference, 120);
      record.paidAmount = amountInCents / 100;
      record.remarks = clean(remarks, 500);
      record.status = 'Pending Approval';
      stampModified(record, user);
      return { payment: publicMaintenance(record) };
    });
  }

  async deleteMaintenance({ ownerId, title, quarter }, user) {
    this.requireAdmin(user);
    return this.transaction((data) => {
      const index = data.maintenance.findIndex((item) => item.ownerId === String(ownerId) && item.title === String(title) && item.quarter === String(quarter));
      if (index < 0) throw new Error('Maintenance record not found.');
      const [record] = data.maintenance.splice(index, 1);
      deactivateEvidenceMappings(data, EVIDENCE_MODULES.MAINTENANCE, `${record.ownerId}:${record.title}:${record.quarter}`, user);
      return publicMaintenance(record);
    });
  }
}