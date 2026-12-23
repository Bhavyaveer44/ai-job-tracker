import test from 'node:test';
import assert from 'node:assert/strict';
import { appliedDate, isAlreadyTracked, parseAppliedDate } from '../src/utils/applications.js';

test('reads common spreadsheet dates, day first when ambiguous', () => {
  const expected = '2026-06-05T00:00:00.000Z';
  for (const text of ['2026-06-05', '2026/6/5', '2026-06-05T10:00:00Z', '05/06/2026', '5-6-2026', '5 June 2026', '05-Jun-2026', 'Jun 5, 2026']) {
    assert.equal(parseAppliedDate(text), expected, text);
  }
  assert.equal(parseAppliedDate('05/23/2026'), '2026-05-23T00:00:00.000Z');
});

test('rejects text that is not a real date', () => {
  for (const text of ['', null, 'last week', '31/02/2026', '2026-13-01', '5 Foo 2026']) {
    assert.equal(parseAppliedDate(text), null, String(text));
  }
});

test('skips rows already on the board, but only when their date is known', () => {
  const tracked = [{ company: 'Acme', role: 'AI Internship', applied_at: '2026-06-05T09:00:00Z' }];
  const row = { company: 'ACME', role: 'AI Intern', applied_at: '2026-06-05T00:00:00Z' };
  assert.equal(isAlreadyTracked(row, tracked), true);
  assert.equal(isAlreadyTracked({ ...row, applied_at: '2026-10-05T00:00:00Z' }, tracked), false);
  assert.equal(isAlreadyTracked({ ...row, role: 'Web Intern' }, tracked), false);
  assert.equal(isAlreadyTracked({ ...row, applied_at: null }, tracked), false);
});

test('prefers the applied date over the date a job was added', () => {
  assert.equal(appliedDate({ applied_at: 'a', created_at: 'b' }), 'a');
  assert.equal(appliedDate({ applied_at: null, created_at: 'b' }), 'b');
});
