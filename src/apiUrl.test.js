import assert from 'node:assert/strict';
import test from 'node:test';
import { getApiUrl } from './apiUrl.js';

test('uses a same-origin API on Airo production and preview hosts', () => {
  assert.equal(getApiUrl('psa2lrnjxu.c39.airoapp.ai', 'https://api.example.com/api'), '/api');
  assert.equal(getApiUrl('psa2lrnjxu.preview.c39.airoapp.ai', 'https://api.example.com/api'), '/api');
});

test('preserves the configured API URL on non-Airo hosts', () => {
  assert.equal(getApiUrl('ssn-community-finance.pages.dev', 'https://api.example.com/api'), 'https://api.example.com/api');
  assert.equal(getApiUrl('ssn-community-finance.pages.dev'), '/api');
});

test('uses a same-origin API on ssnowa production domains', () => {
  assert.equal(getApiUrl('ssnowa.in', 'https://psa2lrnjxu.preview.c39.airoapp.ai/api'), '/api');
  assert.equal(getApiUrl('www.ssnowa.in', 'https://psa2lrnjxu.preview.c39.airoapp.ai/api'), '/api');
  assert.equal(getApiUrl('ssnowa.com', 'https://psa2lrnjxu.preview.c39.airoapp.ai/api'), '/api');
  assert.equal(getApiUrl('www.ssnowa.com', 'https://psa2lrnjxu.preview.c39.airoapp.ai/api'), '/api');
});
