import test from 'node:test';
import assert from 'node:assert/strict';
import { pairEntries, autoNoonOut, daySummary, guardOnDutyAt, isDuplicateScan, nextScanKind, validateSlot, suggestSlot, marksFor, TimeEntry, Slot } from '../src/services/attendance-rules';
import { manilaDateTime } from '../src/utils/time';
const E = (date: string, kind: 'in' | 'out', time: string, slot?: Slot): TimeEntry =>
  ({ employee_id: 'e1', work_date: date, kind, occurred_at: manilaDateTime(date, time), source: 'manual', slot });
const D = '2026-12-03';
// Auto 12:00 out was REMOVED 2026-12-07: a missing Out stays blank.
test('Regular: no auto noon out — AM-only In stays open (no log out yet)', () => {
  assert.equal(autoNoonOut(D, [E(D, 'in', '08:00')]), null);
  const s = daySummary(D, 'regular', [E(D, 'in', '08:00', 'morning_in')]);
  assert.equal(s.presentNoLogout, true); assert.equal(s.totalMinutes, 0);
});
test('Regular: credited hours cap at 8 per day', () => {
  const s = daySummary(D, 'regular', [E(D, 'in', '07:00', 'morning_in'), E(D, 'out', '12:00', 'morning_out'), E(D, 'in', '13:00', 'afternoon_in'), E(D, 'out', '19:00', 'afternoon_out')]);
  assert.equal(s.actualMinutes, 660); assert.equal(s.totalMinutes, 480); // actual 11h, credited 8h
});
test('Regular: HS schedule — 7:00 In is on time, 7:05 is late; 8:00 In on regular schedule is on time', () => {
  assert.equal(marksFor('morning_in', '07:00', 'hs').late, false);
  assert.equal(marksFor('morning_in', '07:05', 'hs').late, true);
  assert.equal(marksFor('morning_in', '08:00', 'regular').late, false);
  assert.equal(marksFor('morning_in', '08:05', 'regular').late, true);
  assert.equal(marksFor('morning_in', '05:30', 'regular').outOfWindow, true); // before 6:00 window
  assert.equal(marksFor('morning_in', '10:30', 'regular').outOfWindow, true); // after 10:00 window
  assert.equal(marksFor('morning_out', '10:00', 'regular').outOfWindow, true); // early out
  assert.equal(marksFor('afternoon_out', '19:00', 'regular').outOfWindow, false); // afternoon out: no red, ever
});
test('Regular: timed-in with no log-out = Present — no log out yet, absent only with no log at all', () => {
  const s = daySummary(D, 'regular', [E(D, 'in', '08:00', 'morning_in'), E(D, 'in', '13:00', 'afternoon_in')]);
  assert.equal(s.countedPresent, true); assert.equal(s.presentNoLogout, true);
  const absent = daySummary(D, 'regular', []);
  assert.equal(absent.status, 'absent'); assert.equal(absent.countedPresent, false);
});
test('Slot validation: duplicate slot rejected, orphan Out rejected, Afternoon In without Morning Out allowed', () => {
  const today = [E(D, 'in', '08:00', 'morning_in')];
  assert.equal(validateSlot('morning_in', today, manilaDateTime(D, '08:30')).ok, false);
  assert.equal(validateSlot('morning_out', [], manilaDateTime(D, '11:00')).ok, false);
  assert.equal(validateSlot('afternoon_in', today, manilaDateTime(D, '13:00')).ok, true);
});
test('Slot validation: Morning Out after 12:30 and Afternoon Out after 5:30 are flagged, not recorded', () => {
  const v1 = validateSlot('morning_out', [E(D, 'in', '08:00', 'morning_in')], manilaDateTime(D, '12:45'));
  assert.equal(v1.ok, false); assert.equal(v1.flagged, true);
  const v2 = validateSlot('afternoon_out', [E(D, 'in', '13:00', 'afternoon_in')], manilaDateTime(D, '18:00'));
  assert.equal(v2.ok, false); assert.equal(v2.flagged, true);
  assert.equal(validateSlot('afternoon_out', [E(D, 'in', '13:00', 'afternoon_in')], manilaDateTime(D, '17:15')).ok, true);
});
test('Slot suggestion: morning before 10:30, afternoon after 12:30', () => {
  assert.equal(suggestSlot([], manilaDateTime(D, '08:00')), 'morning_in');
  assert.equal(suggestSlot([E(D, 'in', '08:00', 'morning_in')], manilaDateTime(D, '13:00')), 'afternoon_in');
});
test('Part-time: multiple in/out pairs, never auto-marked absent', () => {
  const s = daySummary(D, 'part-time', [E(D, 'in', '08:00'), E(D, 'out', '10:00'), E(D, 'in', '12:00'), E(D, 'out', '14:00')]);
  assert.equal(s.pairs.length, 2); assert.equal(s.totalMinutes, 240);
  const empty = daySummary(D, 'part-time', []);
  assert.equal(empty.countedPresent, false);
  assert.notEqual(empty.status, 'absent');
});
test('Guard: slot matching + absent when declared slot has no log; off duty with no slot', () => {
  const slots = [{ employee_id: 'g1', slot_date: D, start_time: '08:00', end_time: '12:00', post: 'Gate 1' }];
  const at = manilaDateTime(D, '09:30');
  assert.equal(guardOnDutyAt(at, slots)?.post, 'Gate 1');
  assert.equal(guardOnDutyAt(manilaDateTime(D, '13:00'), slots), null);
  assert.equal(daySummary(D, 'guard', [], slots).status, 'absent');
  assert.equal(daySummary(D, 'guard', [], []).status, 'off-duty');
  assert.equal(daySummary(D, 'guard', [E(D, 'in', '08:05')], slots).status, 'present');
});
test('Scan: duplicate within 60s, next kind alternates', () => {
  const now = manilaDateTime(D, '08:00');
  const today = [E(D, 'in', '08:00')];
  assert.equal(isDuplicateScan(today, new Date(+now + 30_000)), true);
  assert.equal(isDuplicateScan(today, new Date(+now + 120_000)), false);
  assert.equal(nextScanKind(today).kind, 'out');
  assert.equal(nextScanKind([]).kind, 'in');
});
test('Pairing: trailing open in stays open; slot pairing puts PM pair second even with blank AM out', () => {
  const pairs = pairEntries([E(D, 'in', '08:00', 'morning_in'), E(D, 'in', '13:00', 'afternoon_in'), E(D, 'out', '17:00', 'afternoon_out')]);
  assert.equal(pairs.length, 2); assert.equal(pairs[0].timeOut, null); assert.equal(pairs[1].timeIn, '13:00');
});
