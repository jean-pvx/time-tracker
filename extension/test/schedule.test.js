// Unit tests for the hourly check-in logic (schedule.js).
// Run from the repo root:  node --test extension/test/
const test   = require('node:test');
const assert = require('node:assert/strict');
const {
  nextSlotAfter, brusselsDayHour, brusselsTime, planAlarm, decideAlarm,
} = require('../schedule.js');

const at  = iso => Date.parse(iso);           // ISO with explicit offset
const MIN = 60000;
const WEEKDAYS_10_TO_18 = { days: [1, 2, 3, 4, 5], hours: [10, 11, 12, 13, 14, 15, 16, 17] };

// ── nextSlotAfter ───────────────────────────────────────────────────────────

test('next :03 later in the same hour', () => {
  assert.equal(nextSlotAfter(at('2026-11-16T10:00:00+01:00')), at('2026-11-16T10:03:00+01:00'));
  assert.equal(nextSlotAfter(at('2026-11-16T10:02:59.999+01:00')), at('2026-11-16T10:03:00+01:00'));
});

test('at or after :03, the next one is the following hour', () => {
  assert.equal(nextSlotAfter(at('2026-11-16T10:03:00+01:00')), at('2026-11-16T11:03:00+01:00'));
  assert.equal(nextSlotAfter(at('2026-11-16T10:03:00.001+01:00')), at('2026-11-16T11:03:00+01:00'));
  assert.equal(nextSlotAfter(at('2026-11-16T10:59:00+01:00')), at('2026-11-16T11:03:00+01:00'));
});

test('rolls over midnight', () => {
  assert.equal(nextSlotAfter(at('2026-11-16T23:30:00+01:00')), at('2026-11-17T00:03:00+01:00'));
});

test('stays on :03 Brussels time in summer and across the DST switches', () => {
  assert.equal(nextSlotAfter(at('2026-07-01T10:30:00+02:00')), at('2026-07-01T11:03:00+02:00'));
  // 29 Mar 2026: 02:00 CET jumps to 03:00 CEST
  const spring = nextSlotAfter(at('2026-03-29T01:30:00+01:00'));
  assert.equal(brusselsTime(spring), '03:03');
  // 25 Oct 2026: 03:00 CEST falls back to 02:00 CET
  const autumn = nextSlotAfter(at('2026-10-25T02:30:00+02:00'));
  assert.equal(brusselsTime(autumn), '02:03');
});

test('fired a few seconds early or late, the next alarm is still an hour on, at :03', () => {
  const due = at('2026-11-16T10:03:00+01:00');
  for (const firedAt of [due, due + 400, due + 45 * 1000, due + 37 * MIN]) {
    assert.equal(nextSlotAfter(Math.max(firedAt, due)), at('2026-11-16T11:03:00+01:00'));
  }
});

// ── brusselsDayHour ─────────────────────────────────────────────────────────

test('Brussels weekday and hour, winter and summer', () => {
  assert.deepEqual(brusselsDayHour(at('2026-11-16T09:03:00Z')), { date: '2026-11-16', day: 1, hour: 10 });
  assert.deepEqual(brusselsDayHour(at('2026-07-06T08:03:00Z')), { date: '2026-07-06', day: 1, hour: 10 });
});

test('midnight is hour 0 (not 24), and the date follows Brussels, not UTC', () => {
  assert.deepEqual(brusselsDayHour(at('2026-07-05T22:30:00Z')), { date: '2026-07-06', day: 1, hour: 0 });
  assert.deepEqual(brusselsDayHour(at('2026-11-15T22:59:00Z')), { date: '2026-11-15', day: 0, hour: 23 });
});

// ── planAlarm ───────────────────────────────────────────────────────────────

test('no alarm yet: arm for the next :03', () => {
  const now = at('2026-11-16T10:20:00+01:00');
  assert.equal(planAlarm(null, now), at('2026-11-16T11:03:00+01:00'));
});

test('the old repeating alarm (v1.0) is replaced by a one-shot', () => {
  const now = at('2026-11-16T10:20:00+01:00');
  const old = { name: 'hourly-prompt', scheduledTime: at('2026-11-16T11:03:00+01:00'), periodInMinutes: 60 };
  assert.equal(planAlarm(old, now), at('2026-11-16T11:03:00+01:00'));
});

test('an alarm already set for the next :03 is left alone', () => {
  const now = at('2026-11-16T10:20:00+01:00');
  assert.equal(planAlarm({ scheduledTime: at('2026-11-16T11:03:00+01:00') }, now), null);
});

test('an alarm set too far ahead is pulled back, so no hour is skipped', () => {
  const now = at('2026-11-16T10:20:00+01:00');
  assert.equal(planAlarm({ scheduledTime: at('2026-11-16T12:03:00+01:00') }, now), at('2026-11-16T11:03:00+01:00'));
});

test('an alarm that is due or past due is kept: it is about to fire', () => {
  const due = at('2026-11-16T10:03:00+01:00');
  assert.equal(planAlarm({ scheduledTime: due }, due + 500), null);
  assert.equal(planAlarm({ scheduledTime: due }, due + 30 * MIN), null);
});

// ── decideAlarm ─────────────────────────────────────────────────────────────

const decide = (due, now, sessionStart = at('2026-11-16T08:00:00+01:00'), settings = WEEKDAYS_10_TO_18) =>
  decideAlarm({ dueMs: at(due), nowMs: at(now), sessionStartMs: sessionStart, settings });

test('on time, active day and hour: open', () => {
  assert.deepEqual(decide('2026-11-16T10:03:00+01:00', '2026-11-16T10:03:01+01:00'), { open: true, reason: 'on time' });
});

test('late but still in the same hour (Mac woke up at 10:45): open', () => {
  assert.deepEqual(decide('2026-11-16T10:03:00+01:00', '2026-11-16T10:45:30+01:00'),
    { open: true, reason: '42 min late, same hour' });
  assert.equal(decide('2026-11-16T10:03:00+01:00', '2026-11-16T10:59:59+01:00').open, true);
});

test('fired in a later hour than it was due: skip', () => {
  const d = decide('2026-11-16T10:03:00+01:00', '2026-11-16T11:00:00+01:00');
  assert.equal(d.open, false);
  assert.match(d.reason, /10:03 check-in came in after its hour/);
});

test('yesterday’s alarm firing after the night asleep: skip', () => {
  const d = decide('2026-11-16T17:03:00+01:00', '2026-11-17T17:10:00+01:00');
  assert.equal(d.open, false);
  assert.match(d.reason, /after its hour/);
});

test('missed while Brave was closed (fires when Brave starts): skip, even in the same hour', () => {
  const started = at('2026-11-16T10:20:00+01:00');
  const d = decide('2026-11-16T10:03:00+01:00', '2026-11-16T10:20:01+01:00', started);
  assert.equal(d.open, false);
  assert.match(d.reason, /missed while Brave was closed/);
});

test('the alarm itself started the background a moment after it was due: not a startup leftover', () => {
  const due = '2026-11-16T10:03:00+01:00';
  const started = at(due) + 800;
  assert.equal(decide(due, '2026-11-16T10:03:01+01:00', started).open, true);
});

test('Brave started shortly before the check-in: open', () => {
  const started = at('2026-11-16T09:58:00+01:00');
  assert.equal(decide('2026-11-16T10:03:00+01:00', '2026-11-16T10:03:00.2+01:00', started).open, true);
});

test('unknown session start: decide on the hour alone', () => {
  assert.equal(decide('2026-11-16T10:03:00+01:00', '2026-11-16T10:03:02+01:00', 0).open, true);
});

test('weekend: skip', () => {
  const d = decide('2026-11-15T10:03:00+01:00', '2026-11-15T10:03:01+01:00', at('2026-11-15T08:00:00+01:00'));
  assert.deepEqual(d, { open: false, reason: 'not an active day' });
});

test('Sunday selected: open on Sunday', () => {
  const settings = { days: [0], hours: [10] };
  const d = decide('2026-11-15T10:03:00+01:00', '2026-11-15T10:03:01+01:00', at('2026-11-15T08:00:00+01:00'), settings);
  assert.equal(d.open, true);
});

test('before and after the hours window: skip; first and last hour: open', () => {
  assert.deepEqual(decide('2026-11-16T09:03:00+01:00', '2026-11-16T09:03:01+01:00'), { open: false, reason: 'outside your hours' });
  assert.deepEqual(decide('2026-11-16T18:03:00+01:00', '2026-11-16T18:03:01+01:00'), { open: false, reason: 'outside your hours' });
  assert.equal(decide('2026-11-16T10:03:00+01:00', '2026-11-16T10:03:01+01:00').open, true);
  assert.equal(decide('2026-11-16T17:03:00+01:00', '2026-11-16T17:03:01+01:00').open, true);
});

test('summer time: the 10:03 check-in is matched to hour 10', () => {
  const d = decide('2026-07-06T10:03:00+02:00', '2026-07-06T10:03:01+02:00', at('2026-07-06T08:00:00+02:00'));
  assert.equal(d.open, true);
});

// ── A working day, end to end ───────────────────────────────────────────────

test('a day with the Mac asleep over lunch: every awake hour gets its check-in, at :03', () => {
  // Brave runs all day; the Mac sleeps 12:40–14:20, so the 13:03 and 14:03
  // alarms only fire at 14:20 (Brave fires a missed one-shot alarm on wake).
  const sessionStart = at('2026-11-16T08:55:00+01:00');
  const asleep = [at('2026-11-16T12:40:00+01:00'), at('2026-11-16T14:20:00+01:00')];
  const fireTime = due => (due > asleep[0] && due < asleep[1]) ? asleep[1] : due + 1000;

  let alarm = planAlarm(null, sessionStart);
  const log = [];
  while (alarm < at('2026-11-16T19:00:00+01:00')) {
    const now = fireTime(alarm);
    const d = decideAlarm({ dueMs: alarm, nowMs: now, sessionStartMs: sessionStart, settings: WEEKDAYS_10_TO_18 });
    log.push(`${brusselsTime(alarm)} ${d.open ? 'open' : 'skip'}`);
    alarm = nextSlotAfter(Math.max(now, alarm));   // what background.js re-arms to
  }
  assert.deepEqual(log, [
    '09:03 skip',                    // before the hours window
    '10:03 open', '11:03 open', '12:03 open',
    '13:03 skip',                    // fired at 14:20: its hour was over
    '15:03 open', '16:03 open', '17:03 open',   // back on :03 right after waking
    '18:03 skip',
  ]);
});
