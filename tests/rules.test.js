// Unit tests for the pure domain rules (no browser, no server, no database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRequest, checkTransition, nextStatus, normalizeRequest } from '../shared/rules.js';
import { VALID } from './helpers.js';

test('U1 valid request has no errors', () => {
  assert.deepEqual(validateRequest(VALID), {});
});

test('U2 description boundary: 19 characters rejected, 20 accepted', () => {
  assert.ok(validateRequest({ ...VALID, description: 'x'.repeat(19) }).description);
  assert.equal(validateRequest({ ...VALID, description: 'x'.repeat(20) }).description, undefined);
});

test('U3 description is measured after trimming spaces', () => {
  assert.ok(validateRequest({ ...VALID, description: `   ${'x'.repeat(18)}    ` }).description);
});

test('U4 email must be valid and end in @msa.edu.eg', () => {
  assert.ok(validateRequest({ ...VALID, email: 'not-an-email' }).email);
  assert.ok(validateRequest({ ...VALID, email: 'someone@gmail.com' }).email);
  assert.ok(validateRequest({ ...VALID, email: 'someone@msa.edu.eg.evil.com' }).email);
  assert.equal(validateRequest({ ...VALID, email: 'Someone@MSA.edu.eg' }).email, undefined);
});

test('U5 category must be one of the four approved categories', () => {
  assert.ok(validateRequest({ ...VALID, category: 'roof' }).category);
  for (const c of ['furniture', 'electrical', 'plumbing', 'internet']) {
    assert.equal(validateRequest({ ...VALID, category: c }).category, undefined);
  }
});

test('U6 non-string values are rejected, not coerced', () => {
  const errors = validateRequest({ name: 42, email: ['a@msa.edu.eg'], location: {}, category: null, description: 12345678901234567890 });
  assert.deepEqual(Object.keys(errors).sort(), ['category', 'description', 'email', 'location', 'name']);
});

test('U7 workflow allows only Pending -> In Progress -> Resolved', () => {
  assert.equal(checkTransition('Pending', 'In Progress'), null);
  assert.equal(checkTransition('In Progress', 'Resolved'), null);
  assert.equal(checkTransition('Pending', 'Resolved'), 'INVALID_TRANSITION');
  assert.equal(checkTransition('Resolved', 'Pending'), 'INVALID_TRANSITION');
  assert.equal(checkTransition('In Progress', 'Pending'), 'INVALID_TRANSITION');
  assert.equal(checkTransition('Pending', 'Pending'), 'NO_CHANGE');
  assert.equal(checkTransition('Pending', 'Done'), 'INVALID_STATUS');
  assert.equal(nextStatus('Resolved'), null);
});

test('U8 normalizeRequest trims text and lower-cases the email', () => {
  assert.deepEqual(normalizeRequest({ ...VALID, name: '  Test Student ', email: ' A@MSA.EDU.EG ' }),
    { ...VALID, email: 'a@msa.edu.eg' });
});
