const test = require('node:test');
const assert = require('node:assert/strict');
const {
  UNKNOWN_ROLE,
  importApplications,
  isSameApplication,
  toImportedJob,
} = require('../services/applicationImport');

const item = (overrides = {}) => ({
  messageId: '1a2b3c4d5e6f7081',
  company: 'Acme',
  role: 'AI Intern',
  source: 'LinkedIn',
  appliedAt: '2026-06-10T09:00:00Z',
  ...overrides,
});

function fakeSupabase(tables, failOn = {}) {
  return {
    from(name) {
      const filters = [];
      const query = {
        select: () => query,
        eq: (key, value) => { filters.push(row => row[key] === value); return query; },
        in: (key, values) => { filters.push(row => values.includes(row[key])); return query; },
        insert: async (row) => {
          if (failOn[name]) return { error: new Error(`${name} is down`) };
          tables[name].push(row);
          return { error: null };
        },
        then: resolve => resolve({
          data: tables[name].filter(row => filters.every(filter => filter(row))),
          error: null,
        }),
      };
      return query;
    },
  };
}

test('keeps the email date, source and a link to the confirmation email', () => {
  const { job } = toImportedJob(item());
  assert.equal(job.applied_at, '2026-06-10T09:00:00.000Z');
  assert.equal(job.source, 'LinkedIn');
  assert.equal(job.source_url, 'https://mail.google.com/mail/#all/1a2b3c4d5e6f7081');
  assert.equal(toImportedJob(item({ role: '' })).job.role, UNKNOWN_ROLE);
});

test('rejects items without a usable id, company or date', () => {
  for (const bad of [
    null,
    item({ messageId: '../x' }),
    item({ company: '  ' }),
    item({ appliedAt: 'yesterday' }),
    item({ appliedAt: '2999-01-01' }),
  ]) {
    assert.equal(toImportedJob(bad), null);
  }
});

test('recognises one application confirmed by two senders', () => {
  const a = { company: 'Acme (YC W21)', role: 'AI Internship', applied_at: '2026-06-10' };
  const same = { company: 'ACME Pvt. Ltd.', role: 'AI Intern', applied_at: '2026-06-11' };
  assert.equal(isSameApplication(a, same), true);
  assert.equal(isSameApplication(a, { ...same, role: UNKNOWN_ROLE }), true);
  assert.equal(isSameApplication(a, { ...same, role: 'Web Developer' }), false);
  assert.equal(isSameApplication(a, { ...same, company: 'Acme Labs' }), false);
  assert.equal(isSameApplication(a, { ...same, applied_at: '2026-10-06' }), false);
  assert.equal(isSameApplication(a, { ...same, applied_at: null, created_at: '2026-06-09' }), true);
});

test('adds new applications once, and never re-adds a deleted job', async () => {
  const tables = { jobs: [], application_imports: [] };
  const db = fakeSupabase(tables);
  const batch = [
    item(),
    item({ messageId: '1a2b3c4d5e6f7082', source: 'Company site' }),
    item({ messageId: '1a2b3c4d5e6f7083', company: 'Globex' }),
    item({ messageId: 'bad!' }),
  ];

  assert.deepEqual(await importApplications(db, 'u1', batch), {
    added: 2, duplicates: 1, alreadyImported: 0, invalid: 1,
  });

  tables.jobs.length = 0; // the user deletes everything
  assert.deepEqual(await importApplications(db, 'u1', batch), {
    added: 0, duplicates: 0, alreadyImported: 3, invalid: 1,
  });
  assert.equal(tables.jobs.length, 0);
});

test("does not compare against another user's jobs", async () => {
  const tables = {
    jobs: [{ user_id: 'u2', company: 'Acme', role: 'AI Intern', applied_at: '2026-06-10' }],
    application_imports: [{ user_id: 'u2', message_id: '1a2b3c4d5e6f7081' }],
  };
  const result = await importApplications(fakeSupabase(tables), 'u1', [item()]);
  assert.equal(result.added, 1);
});

test('a retry after a half-finished import does not add the job twice', async () => {
  const tables = { jobs: [], application_imports: [] };
  await assert.rejects(
    importApplications(fakeSupabase(tables, { application_imports: true }), 'u1', [item()]),
  );
  const result = await importApplications(fakeSupabase(tables), 'u1', [item()]);
  assert.equal(result.duplicates, 1);
  assert.equal(tables.jobs.length, 1);
});
