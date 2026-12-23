const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AdzunaError,
  normalizeAdzunaJob,
  searchAdzunaJobs,
} = require('../services/adzuna');

test('normalizes an Adzuna job into the discovery shape', () => {
  const job = normalizeAdzunaJob({
    id: 123,
    title: 'Software Engineer',
    company: { display_name: 'Example Co' },
    location: { display_name: 'Bengaluru' },
    description: 'Build software',
    redirect_url: 'https://example.com/jobs/123',
    created: '2026-11-30T10:00:00Z',
    salary_min: 1000000,
    salary_max: 1500000,
    contract_type: 'permanent',
    contract_time: 'full_time',
  });

  assert.deepEqual(job, {
    source: 'adzuna',
    sourceJobId: '123',
    title: 'Software Engineer',
    company: 'Example Co',
    location: 'Bengaluru',
    description: 'Build software',
    url: 'https://example.com/jobs/123',
    publishedAt: '2026-11-30T10:00:00Z',
    salaryMin: 1000000,
    salaryMax: 1500000,
    contractType: 'permanent',
    contractTime: 'full_time',
  });
});

test('rejects malformed or unsafe listing URLs', () => {
  assert.equal(normalizeAdzunaJob({ id: 1, title: 'Role', redirect_url: 'javascript:alert(1)' }), null);
  assert.equal(normalizeAdzunaJob({ id: 1, title: 'Role', redirect_url: 'not a URL' }), null);
  assert.equal(normalizeAdzunaJob({ id: 1, title: 'Role' }), null);
});

test('searches India jobs with encoded query parameters and maps results', async () => {
  let requestUrl;
  const jobs = await searchAdzunaJobs({
    appId: 'test-app',
    appKey: 'test-key',
    what: 'frontend engineer',
    where: 'Bengaluru, India',
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return {
        ok: true,
        json: async () => ({
          results: [{
            id: 'job-1',
            title: 'Frontend Engineer',
            redirect_url: 'https://example.com/apply',
          }],
        }),
      };
    },
  });

  assert.equal(requestUrl.pathname, '/v1/api/jobs/in/search/1');
  assert.equal(requestUrl.searchParams.get('what'), 'frontend engineer');
  assert.equal(requestUrl.searchParams.get('where'), 'Bengaluru, India');
  assert.equal(requestUrl.searchParams.get('results_per_page'), '20');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sourceJobId, 'job-1');
});

test('rejects invalid search inputs before making an upstream request', async () => {
  let requestMade = false;
  const fetchImpl = async () => {
    requestMade = true;
  };

  await assert.rejects(
    searchAdzunaJobs({ appId: 'id', appKey: 'key', what: ' ', fetchImpl }),
    { statusCode: 400 },
  );
  await assert.rejects(
    searchAdzunaJobs({ appId: 'id', appKey: 'key', what: 'engineer', page: 0, fetchImpl }),
    { statusCode: 400 },
  );
  assert.equal(requestMade, false);
});

test('reports missing credentials without calling the provider', async () => {
  await assert.rejects(
    searchAdzunaJobs({ what: 'engineer', fetchImpl: async () => assert.fail('unexpected request') }),
    (error) => error instanceof AdzunaError && error.statusCode === 503,
  );
});

test('does not expose provider credentials when the provider fails', async () => {
  await assert.rejects(
    searchAdzunaJobs({
      appId: 'private-id',
      appKey: 'private-key',
      what: 'engineer',
      fetchImpl: async () => { throw new Error('network error'); },
    }),
    (error) => {
      assert.equal(error.message, 'Adzuna is temporarily unavailable');
      assert.equal(error.message.includes('private-key'), false);
      return true;
    },
  );
});
