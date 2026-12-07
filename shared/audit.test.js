import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareLatestActivityDescending,
  formatAuditDateTime,
  latestActivityTimestamp,
  sortByLatestActivity,
} from './audit.js';

test('formats audit timestamps in the requested IST format', () => {
  assert.equal(formatAuditDateTime('2026-12-07T16:00:00.000Z'), '07-Dec-2026 09:30 PM');
  assert.equal(formatAuditDateTime('2026-12-07'), '07-Dec-2026 12:00 AM');
  assert.equal(formatAuditDateTime(''), '—');
});

test('sorts by modification time and falls back to creation time', () => {
  const records = [
    { id: 'old', createdDate: '2026-12-01T00:00:00.000Z' },
    { id: 'modified', createdDate: '2026-11-01T00:00:00.000Z', modifiedDate: '2026-12-03T00:00:00.000Z' },
    { id: 'new', createdDate: '2026-12-05T00:00:00.000Z', modifiedDate: '' },
    { id: 'missing' },
  ];

  assert.deepEqual(sortByLatestActivity(records).map((record) => record.id), ['new', 'modified', 'old', 'missing']);
  assert.equal(latestActivityTimestamp({ modifiedDate: 'invalid', createdDate: '2026-12-01' }), latestActivityTimestamp({ createdDate: '2026-12-01' }));
  assert.ok(compareLatestActivityDescending(records[2], records[0]) < 0);
});
