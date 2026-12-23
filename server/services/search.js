const { searchAdzunaJobs } = require('./adzuna');
const { searchAtsBoard } = require('./ats');

function dropRepeatedListings(jobs) {
  const seen = new Set();
  return jobs.filter(job => {
    const key = JSON.stringify([job.source, job.sourceJobId]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function searchSources({
  adzuna = null,
  sources,
  what,
  where = '',
  page = 1,
  searchAdzuna = searchAdzunaJobs,
  searchBoard = searchAtsBoard,
}) {
  const searches = [];

  if (adzuna) {
    searches.push({
      provider: 'adzuna',
      sourceName: 'Adzuna',
      run: () => searchAdzuna({ ...adzuna, what, where, page }),
    });
  }

  // Board APIs return every match at once, so later pages come from Adzuna alone.
  const boards = page === 1 ? sources : [];
  for (const source of boards) {
    const sourceName = source.display_name || source.board_identifier;
    searches.push({
      provider: source.provider,
      sourceName,
      run: async () => {
        const boardJobs = await searchBoard({
          provider: source.provider,
          boardIdentifier: source.board_identifier,
          what,
          where,
        });
        return boardJobs.map(job => ({
          ...job,
          company: source.display_name || job.company || source.board_identifier,
        }));
      },
    });
  }

  const results = await Promise.allSettled(searches.map(search => search.run()));
  const jobs = [];
  const sourceErrors = [];
  let hasMore = false;

  results.forEach((result, index) => {
    const { provider, sourceName } = searches[index];
    if (result.status === 'rejected') {
      sourceErrors.push({ provider, sourceName, message: 'Source temporarily unavailable' });
      return;
    }
    jobs.push(...result.value);
    if (provider === 'adzuna') hasMore = result.value.length > 0;
  });

  return { jobs: dropRepeatedListings(jobs), sourceErrors, hasMore };
}

module.exports = { searchSources };
