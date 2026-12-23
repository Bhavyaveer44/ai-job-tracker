const test = require('node:test');
const assert = require('node:assert/strict');
const { searchSources } = require('../services/search');

const adzuna = { appId: 'id', appKey: 'key' };
const board = (overrides = {}) => ({
  provider: 'lever',
  board_identifier: 'acme',
  display_name: '',
  ...overrides,
});

test('names board jobs by display name, then provider company, then board identifier', async () => {
  const companyFor = async (source, company) => {
    const { jobs } = await searchSources({
      sources: [source],
      what: 'engineer',
      searchBoard: async () => [{ title: 'Engineer', company }],
    });
    return jobs[0].company;
  };

  assert.equal(await companyFor(board({ display_name: 'Acme Inc' }), 'Acme Corp'), 'Acme Inc');
  assert.equal(await companyFor(board(), 'Acme Corp'), 'Acme Corp');
  assert.equal(await companyFor(board(), ''), 'acme');
});

test('returns board jobs on the first page only and advances Adzuna', async () => {
  const adzunaPages = [];
  const search = page => searchSources({
    adzuna,
    sources: [board()],
    what: 'engineer',
    page,
    searchAdzuna: async options => {
      adzunaPages.push(options.page);
      return [{ source: 'adzuna', sourceJobId: String(options.page), title: `Adzuna ${options.page}`, company: 'X' }];
    },
    searchBoard: async () => [{ title: 'Board job', company: '' }],
  });

  const first = await search(1);
  const second = await search(2);

  assert.deepEqual(first.jobs.map(job => job.title), ['Adzuna 1', 'Board job']);
  assert.deepEqual(second.jobs.map(job => job.title), ['Adzuna 2']);
  assert.deepEqual(adzunaPages, [1, 2]);
  assert.equal(first.hasMore, true);
});

test('has no further pages without Adzuna or once Adzuna runs out', async () => {
  const boardsOnly = await searchSources({
    sources: [board()],
    what: 'engineer',
    searchBoard: async () => [{ title: 'Board job', company: '' }],
  });
  const exhausted = await searchSources({
    adzuna,
    sources: [],
    what: 'engineer',
    page: 3,
    searchAdzuna: async () => [],
  });

  assert.equal(boardsOnly.hasMore, false);
  assert.equal(exhausted.hasMore, false);
});

test('reports a failed source without losing results from the others', async () => {
  const { jobs, sourceErrors } = await searchSources({
    adzuna,
    sources: [board()],
    what: 'engineer',
    searchAdzuna: async () => { throw new Error('down'); },
    searchBoard: async () => [{ title: 'Board job', company: '' }],
  });

  assert.equal(jobs.length, 1);
  assert.deepEqual(sourceErrors.map(error => error.provider), ['adzuna']);
});

test('searches sources in parallel, keeps their order and drops repeated listings', async () => {
  let active = 0;
  let peak = 0;
  const { jobs } = await searchSources({
    sources: [board({ board_identifier: 'Acme' }), board({ board_identifier: 'acme' }), board({ board_identifier: 'other' })],
    what: 'engineer',
    searchBoard: async ({ boardIdentifier }) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, boardIdentifier === 'other' ? 1 : 10));
      active -= 1;
      return [{ source: 'lever', sourceJobId: boardIdentifier.toLowerCase(), title: 'Engineer', company: '' }];
    },
  });

  assert.equal(peak, 3);
  assert.deepEqual(jobs.map(job => job.company), ['Acme', 'other']);
});
