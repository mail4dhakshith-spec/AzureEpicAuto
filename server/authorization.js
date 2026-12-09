const EXECUTIVE_READ_ONLY_ACTIONS = new Set([
  'bootstrap',
  'getBankBalance',
  'getMyMaintenance',
  'getIncome',
  'getOwnersMaintenance',
  'getMyProfile',
]);

export function requireAdminRead(user) {
  if (!['admin', 'executive_member'].includes(user.app_metadata.role)) {
    const error = new Error('Admin workspace access is required.');
    error.status = 403;
    throw error;
  }
}

export function enforceExecutiveReadOnly(user, action) {
  if (user.app_metadata.role === 'executive_member' && !EXECUTIVE_READ_ONLY_ACTIONS.has(action)) {
    const error = new Error('Executive Member accounts have read-only access.');
    error.status = 403;
    throw error;
  }
}

export function enforceExecutiveEvidenceReadOnly(user, method, pathname) {
  const isEvidenceCountRead = method === 'POST' && pathname === '/api/evidence/counts';
  if (user.app_metadata.role === 'executive_member' && method !== 'GET' && !isEvidenceCountRead) {
    const error = new Error('Executive Member accounts have read-only access.');
    error.status = 403;
    throw error;
  }
}
