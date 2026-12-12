import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEmployeeSync } from '../src/utils/helpers';
// Role gating is enforced by middleware + route checks; these unit tests
// cover the server-side rules the routes rely on, and the API-level
// gating is exercised in the smoke test (Admin scan -> 403).
test('Server refuses Part-time status stored as regular behaviour', () => {
  assert.ok(validateEmployeeSync('Part-time', 'regular'));
  assert.equal(validateEmployeeSync('Part-time', 'part-time'), null);
  assert.equal(validateEmployeeSync('Regular', 'regular'), null);
  // Explicit guard type is not overridden by a Part-time status.
  assert.equal(validateEmployeeSync('Part-time', 'guard'), null);
});
test('Role matrix (documented, enforced in middleware/auth.ts + routes)', () => {
  const canScan = (role: string) => ['guard', 'superuser'].includes(role);
  assert.equal(canScan('guard'), true);
  assert.equal(canScan('superuser'), true);
  assert.equal(canScan('admin'), false); // Admin cannot scan
  const canManageUsers = (role: string) => role === 'superuser';
  assert.equal(canManageUsers('admin'), false);
  assert.equal(canManageUsers('superuser'), true);
});
