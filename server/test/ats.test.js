const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AtsProviderError,
  isValidBoardIdentifier,
  jobMatchesSearch,
  normalizeAtsJob,
  searchAtsBoard,
} = require('../services/ats');

test('accepts company board identifiers and rejects URLs or path segments', () => {
  assert.equal(isValidBoardIdentifier('example-company'), true);
  assert.equal(isValidBoardIdentifier('jobs.lever.co/example'), false);
  assert.equal(isValidBoardIdentifier('https://boards.greenhouse.io/example'), false);
  assert.equal(isValidBoardIdentifier('../example'), false);
  assert.equal(isValidBoardIdentifier(''), false);
});

test('normalizes Greenhouse jobs and strips markup from descriptions', () => {
  const job = normalizeAtsJob('greenhouse', {
    id: 42,
    title: 'Backend Engineer',
    location: { name: 'Pune' },
    content: '<p>Build <strong>reliable</strong> services &amp; tools.</p>',
    absolute_url: 'https://boards.greenhouse.io/example/jobs/42',
    updated_at: '2026-11-30T12:00:00Z',
  });

  assert.equal(job.source, 'greenhouse');
  assert.equal(job.sourceJobId, '42');
  assert.equal(job.title, 'Backend Engineer');
  assert.equal(job.location, 'Pune');
  assert.equal(job.description, 'Build reliable services & tools.');
  assert.equal(job.url, 'https://boards.greenhouse.io/example/jobs/42');
  assert.equal(job.publishedAt, '2026-11-30T12:00:00.000Z');
});

test('normalizes Lever jobs and maps the application URL', () => {
  const job = normalizeAtsJob('lever', {
    id: 'lever-42',
    text: 'Product Engineer',
    categories: { location: 'Remote', commitment: 'Full-time' },
    descriptionPlain: 'Build products',
    applyUrl: 'https://jobs.lever.co/example/42/apply',
    createdAt: 1796032800000,
    workplaceType: 'remote',
  });

  assert.equal(job.sourceJobId, 'lever-42');
  assert.equal(job.title, 'Product Engineer');
  assert.equal(job.contractType, 'Full-time');
  assert.equal(job.contractTime, 'remote');
  assert.equal(job.url, 'https://jobs.lever.co/example/42/apply');
  assert.equal(job.publishedAt, new Date(1796032800000).toISOString());
});

test('normalizes Ashby postings that expose URLs but no explicit ID', () => {
  const job = normalizeAtsJob('ashby', {
    title: 'Data Engineer',
    location: 'Bengaluru',
    descriptionPlain: 'Build data pipelines',
    jobUrl: 'https://jobs.ashbyhq.com/example/role-1',
    applyUrl: 'https://jobs.ashbyhq.com/example/role-1/application',
    publishedAt: '2026-11-30T12:00:00Z',
    employmentType: 'FullTime',
    workplaceType: 'Hybrid',
  });

  assert.equal(job.sourceJobId, 'https://jobs.ashbyhq.com/example/role-1');
  assert.equal(job.url, 'https://jobs.ashbyhq.com/example/role-1/application');
  assert.equal(job.contractType, 'FullTime');
  assert.equal(job.contractTime, 'Hybrid');
});

test('filters ATS postings by all requested keywords and location terms', () => {
  const job = {
    title: 'Senior Software Engineer',
    description: 'Build web systems',
    location: 'Bengaluru, India',
  };

  assert.equal(jobMatchesSearch(job, 'software engineer', 'Bengaluru India'), true);
  assert.equal(jobMatchesSearch(job, 'software designer', ''), false);
  assert.equal(jobMatchesSearch(job, 'software engineer', 'Mumbai'), false);
});

test('fetches a board using a fixed provider host and rejects arbitrary URLs', async () => {
  let requestUrl;
  const jobs = await searchAtsBoard({
    provider: 'lever',
    boardIdentifier: 'example',
    what: 'frontend engineer',
    where: 'Remote',
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return {
        ok: true,
        json: async () => [{
          id: '1',
          text: 'Frontend Engineer',
          categories: { location: 'Remote' },
          descriptionPlain: 'Build interfaces',
          applyUrl: 'https://jobs.lever.co/example/1/apply',
        }],
      };
    },
  });

  assert.equal(requestUrl.hostname, 'api.lever.co');
  assert.equal(requestUrl.pathname, '/v0/postings/example');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sourceJobId, '1');

  await assert.rejects(
    searchAtsBoard({
      provider: 'lever',
      boardIdentifier: 'https://attacker.example',
      what: 'engineer',
      fetchImpl: async () => assert.fail('unexpected request'),
    }),
    error => error instanceof AtsProviderError,
  );
});

test('cleans the entity-escaped HTML that Greenhouse returns', () => {
  const job = normalizeAtsJob('greenhouse', {
    id: 7,
    title: 'Engineer',
    company_name: 'Acme Corp',
    absolute_url: 'https://boards.greenhouse.io/acme/jobs/7',
    content: '&lt;p&gt;Build &lt;strong&gt;React&lt;/strong&gt; apps in R&amp;amp;D,&amp;nbsp;with latency &amp;lt; 5ms&lt;/p&gt;',
  });

  assert.equal(job.description, 'Build React apps in R&D, with latency < 5ms');
  assert.equal(job.company, 'Acme Corp');
});
