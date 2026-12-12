import test from 'node:test';
import assert from 'node:assert/strict';
import { newToken, payloadFor, hashToken, parsePayload, encryptToken, decryptToken } from '../src/services/qr';
test('QR payload format and parsing', () => {
  const token = newToken();
  const payload = payloadFor('EMP-001', token);
  assert.match(payload, /^SMCHLI:DTR:EMP-001:[0-9a-f]{32}$/);
  const p = parsePayload(payload);
  assert.deepEqual(p, { employeeNumber: 'EMP-001', token });
  assert.equal(parsePayload('SMCHLI:DTR:EMP-001:bad'), null);
  assert.equal(parsePayload('hello'), null);
});
test('QR token hash validates, regenerate invalidates old token', () => {
  const oldToken = newToken(); const newTok = newToken();
  const oldHash = hashToken(oldToken);
  assert.equal(hashToken(oldToken), oldHash);
  assert.notEqual(hashToken(newTok), oldHash); // new token != old hash -> old QR rejected
});
test('QR token encrypt/decrypt round-trips for re-printing', () => {
  const token = newToken();
  assert.equal(decryptToken(encryptToken(token)), token);
});
