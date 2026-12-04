export function getApiUrl(hostname, configuredApiUrl = '') {
  const normalizedHostname = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (
    normalizedHostname.endsWith('.airoapp.ai')
    || normalizedHostname === 'ssnowa.in'
    || normalizedHostname === 'www.ssnowa.in'
    || normalizedHostname === 'ssnowa.com'
    || normalizedHostname === 'www.ssnowa.com'
  ) return '/api';
  return configuredApiUrl || '/api';
}
