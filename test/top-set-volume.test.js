import test from 'node:test';
import assert from 'node:assert/strict';
import { executeCoachReadTool } from '../src/queries/coach-read-tools.js';

const session = (id, completedAt, reps, volumeSemantics) => ({ id, completedAt, exercises: [{
  name: 'Front Raise', volumeSemantics,
  sets: [{ weight: 3, reps, isComplete: true }, { weight: 2, reps: 20, isComplete: true }]
}] });

const reads = {
  'recent sessions': snapshot => executeCoachReadTool(snapshot, 'get_recent_sessions', { today: '2026-12-07' })
    .rows.map(row => row.exercises[0]),
  'exercise history': snapshot => executeCoachReadTool(snapshot, 'get_exercise_history',
    { exercises: ['Front Raise'], today: '2026-12-07' }).rows,
  'same-weight history': snapshot => executeCoachReadTool(snapshot, 'get_exercise_history',
    { exercises: ['Front Raise'], comparisonMode: 'same_working_weight', today: '2026-12-07' }).rows
};

for (const [name, read] of Object.entries(reads)) {
  test(`${name}: top-set volume matches the same set, including paired loads`, () => {
    for (const [semantics, expected] of [[{ loadMultiplier: 2 }, 72], [{ loadMultiplier: 2, repMultiplier: 2 }, 144], [undefined, 36]]) {
      const rows = read({ sessions: [session('now', '2026-12-05', 12, semantics), session('prior', '2026-12-01', 10, semantics)] });
      assert.equal(rows[0].topSet.volume, expected);
      assert.equal(rows[0].topSet.volume, rows[0].sets[0].volume);
    }
  });
}

test('a local snapshot refuses a completed-week review instead of returning another week', () => {
  assert.throws(() => executeCoachReadTool({ sessions: [] }, 'get_weekly_volume', { reviewWeekEnding: '2026-12-06' }), /signed-in session/);
});
