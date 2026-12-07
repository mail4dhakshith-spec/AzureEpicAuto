function parseAuditDate(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T00:00:00+05:30`)
    : new Date(text);
  const timestamp = date.getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function latestActivityTimestamp(record) {
  return parseAuditDate(record?.modifiedDate) ?? parseAuditDate(record?.createdDate) ?? 0;
}

export function compareLatestActivityDescending(left, right) {
  return latestActivityTimestamp(right) - latestActivityTimestamp(left);
}

export function sortByLatestActivity(records) {
  return [...records].sort(compareLatestActivityDescending);
}

export function formatAuditDateTime(value) {
  const timestamp = parseAuditDate(value);
  if (timestamp === null) return '—';

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(timestamp);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  const month = values.month[0].toUpperCase() + values.month.slice(1).toLowerCase();
  return `${values.day}-${month}-${values.year} ${values.hour}:${values.minute} ${values.dayPeriod.toUpperCase()}`;
}
