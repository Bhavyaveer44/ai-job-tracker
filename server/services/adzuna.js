const ADZUNA_SEARCH_URL = 'https://api.adzuna.com/v1/api/jobs/in/search';
const RESULTS_PER_PAGE = 20;

class AdzunaError extends Error {
  constructor(message, statusCode = 502) {
    super(message);
    this.name = 'AdzunaError';
    this.statusCode = statusCode;
  }
}

function normalizeAdzunaJob(job) {
  if (!job || job.id == null || !job.title || !job.redirect_url) {
    return null;
  }

  let url;
  try {
    url = new URL(job.redirect_url);
  } catch {
    return null;
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    return null;
  }

  return {
    source: 'adzuna',
    sourceJobId: String(job.id),
    title: job.title,
    company: job.company?.display_name || '',
    location: job.location?.display_name || '',
    description: job.description || '',
    url: url.toString(),
    publishedAt: job.created || null,
    salaryMin: Number.isFinite(job.salary_min) ? job.salary_min : null,
    salaryMax: Number.isFinite(job.salary_max) ? job.salary_max : null,
    contractType: job.contract_type || null,
    contractTime: job.contract_time || null,
  };
}

async function searchAdzunaJobs({
  appId,
  appKey,
  what,
  where = '',
  page = 1,
  fetchImpl = globalThis.fetch,
}) {
  if (!appId || !appKey) {
    throw new AdzunaError('Adzuna API credentials are not configured', 503);
  }

  if (typeof what !== 'string' || !what.trim() || what.trim().length > 120) {
    throw new AdzunaError('A search query of 1 to 120 characters is required', 400);
  }

  if (typeof where !== 'string' || where.trim().length > 100) {
    throw new AdzunaError('Location must be 100 characters or fewer', 400);
  }

  if (!Number.isInteger(page) || page < 1 || page > 100) {
    throw new AdzunaError('Page must be an integer between 1 and 100', 400);
  }

  if (typeof fetchImpl !== 'function') {
    throw new AdzunaError('This server does not support outbound API requests', 500);
  }

  const url = new URL(`${ADZUNA_SEARCH_URL}/${page}`);
  url.searchParams.set('app_id', appId);
  url.searchParams.set('app_key', appKey);
  url.searchParams.set('what', what.trim());
  url.searchParams.set('results_per_page', String(RESULTS_PER_PAGE));
  url.searchParams.set('content-type', 'application/json');
  if (where.trim()) {
    url.searchParams.set('where', where.trim());
  }

  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new AdzunaError('Adzuna is temporarily unavailable');
  }

  if (!response.ok) {
    throw new AdzunaError(`Adzuna request failed with status ${response.status}`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new AdzunaError('Adzuna returned an invalid response');
  }

  if (!Array.isArray(payload?.results)) {
    throw new AdzunaError('Adzuna returned an unexpected response');
  }

  return payload.results
    .map(normalizeAdzunaJob)
    .filter(Boolean);
}

module.exports = {
  AdzunaError,
  normalizeAdzunaJob,
  searchAdzunaJobs,
};
