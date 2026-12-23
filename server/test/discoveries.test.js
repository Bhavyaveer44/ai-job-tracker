const test = require('node:test');
const assert = require('node:assert/strict');
const {
  toApplicationRecord,
  toDiscoveryRecord,
} = require('../services/discoveries');

test('maps provider listings to user-owned discovery records without resetting status', () => {
  const record = toDiscoveryRecord({
    source: 'adzuna',
    sourceJobId: 'listing-1',
    title: 'Engineer',
    company: 'Example Co',
    location: 'Pune',
    description: 'Build software',
    url: 'https://example.com/apply',
    publishedAt: null,
    salaryMin: 800000,
    salaryMax: null,
    contractType: 'permanent',
    contractTime: 'full_time',
  }, 'user-1');

  assert.equal(record.user_id, 'user-1');
  assert.equal(record.provider, 'adzuna');
  assert.equal(record.provider_job_id, 'listing-1');
  assert.equal(record.source_url, 'https://example.com/apply');
  assert.equal(record.salary_min, 800000);
  assert.equal(Object.hasOwn(record, 'status'), false);
  assert.equal(Object.hasOwn(record, 'first_seen_at'), false);
});

test('creates an applied job record linked to the discovery with available salary bounds', () => {
  const record = toApplicationRecord({
    id: 'discovery-1',
    user_id: 'user-1',
    provider: 'adzuna',
    title: 'Engineer',
    company: 'Example Co',
    description: 'Build software',
    source_url: 'https://example.com/apply',
    salary_min: 800000,
    salary_max: 1200000,
  }, 'user-1');

  assert.equal(record.status, 'applied');
  assert.equal(record.discovery_id, 'discovery-1');
  assert.equal(record.source, 'adzuna');
  assert.equal(record.salary_range, '800000 - 1200000');
  assert.equal(record.user_id, 'user-1');
});

test('omits salary range when provider has no salary data', () => {
  const record = toApplicationRecord({
    id: 'discovery-2',
    company: 'Example Co',
    title: 'Engineer',
  }, 'user-1');

  assert.equal(record.salary_range, null);
});

test('preserves the original application confirmation time on retries', () => {
  const appliedAt = '2026-11-30T10:00:00.000Z';
  const record = toApplicationRecord({
    id: 'discovery-3',
    company: 'Example Co',
    title: 'Engineer',
  }, 'user-1', appliedAt);

  assert.equal(record.applied_at, appliedAt);
});
