import test from 'node:test';
import assert from 'node:assert/strict';
import { filterDiscoveries } from '../src/utils/jobFilters.js';

const now = Date.parse('2026-12-01T00:00:00Z');
const jobs = [
  {
    id: 'remote-full',
    company: 'Acme Labs',
    provider: 'ashby',
    contract_type: 'FullTime',
    contract_time: 'Remote',
    published_at: '2026-11-30T12:00:00Z',
    salary_min: 1200000,
    salary_max: 1800000,
  },
  {
    id: 'onsite-contract',
    company: 'Northstar',
    provider: 'greenhouse',
    contract_type: 'Contract',
    contract_time: null,
    location: 'On-site, Mumbai',
    published_at: '2026-11-20T12:00:00Z',
    salary_min: null,
    salary_max: null,
  },
  {
    id: 'remote-internship',
    company: 'Acme Labs',
    provider: 'adzuna',
    contract_type: 'internship',
    contract_time: 'part_time',
    description: 'Remote internship',
    published_at: null,
    salary_min: 300000,
    salary_max: 500000,
  },
];

test('default filters preserve listings with missing optional metadata', () => {
  const sparseListing = { id: 'legacy-job', status: 'new' };
  const results = filterDiscoveries([sparseListing], {
    company: '',
    source: 'any',
    employmentType: 'any',
    workMode: 'any',
    postedWithin: '0',
    minimumSalary: '',
    sortBy: 'relevance',
  }, now);

  assert.deepEqual(results, [sparseListing]);
});

test('combines company, source, workplace, and employment filters', () => {
  const results = filterDiscoveries(jobs, {
    company: 'acme',
    source: 'ashby',
    employmentType: 'full_time',
    workMode: 'remote',
    postedWithin: '7',
    minimumSalary: '',
    sortBy: 'relevance',
  }, now);

  assert.deepEqual(results.map(job => job.id), ['remote-full']);
});

test('filters recent listings and excludes missing publication dates', () => {
  const results = filterDiscoveries(jobs, {
    company: '',
    source: 'any',
    employmentType: 'any',
    workMode: 'any',
    postedWithin: '7',
    minimumSalary: '',
    sortBy: 'relevance',
  }, now);

  assert.deepEqual(results.map(job => job.id), ['remote-full']);
});

test('minimum salary keeps matching advertised ranges and excludes unknown pay', () => {
  const results = filterDiscoveries(jobs, {
    company: '',
    source: 'any',
    employmentType: 'any',
    workMode: 'any',
    postedWithin: '0',
    minimumSalary: '1000000',
    sortBy: 'relevance',
  }, now);

  assert.deepEqual(results.map(job => job.id), ['remote-full']);
});

test('sorts by newest or listed salary while keeping unknown values last', () => {
  const filters = {
    company: '',
    source: 'any',
    employmentType: 'any',
    workMode: 'any',
    postedWithin: '0',
    minimumSalary: '',
    sortBy: 'newest',
  };
  assert.deepEqual(filterDiscoveries(jobs, filters, now).map(job => job.id), [
    'remote-full',
    'onsite-contract',
    'remote-internship',
  ]);

  filters.sortBy = 'salary';
  assert.deepEqual(filterDiscoveries(jobs, filters, now).map(job => job.id), [
    'remote-full',
    'remote-internship',
    'onsite-contract',
  ]);
});
