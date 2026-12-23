const ATS_PROVIDERS = new Set(['greenhouse', 'lever', 'ashby']);
const BOARD_IDENTIFIER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;

// Large boards return several megabytes, so allow time for slow connections.
const BOARD_TIMEOUT_MS = 30000;

class AtsProviderError extends Error {
  constructor(provider, message) {
    super(message);
    this.name = 'AtsProviderError';
    this.provider = provider;
  }
}

function isValidBoardIdentifier(identifier) {
  return typeof identifier === 'string'
    && BOARD_IDENTIFIER_PATTERN.test(identifier.trim());
}

// Decode &amp; last so double-escaped text loses only one level of escaping.
function decodeEntities(text) {
  return String(text || '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&[lr]squo;/gi, "'")
    .replace(/&[lr]dquo;/gi, '"')
    .replace(/&[mn]dash;/gi, '-')
    .replace(/&amp;/gi, '&');
}

function cleanDescription(description) {
  return decodeEntities(String(description || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePublishedAt(value) {
  if (!value) return null;
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeAtsJob(provider, job) {
  if (!job) return null;

  let title;
  let company = '';
  let location;
  let description;
  let url;
  let publishedAt;
  let contractType = null;
  let contractTime = null;
  let sourceJobId = job.id;

  if (provider === 'greenhouse') {
    title = job.title;
    company = job.company_name || '';
    location = job.location?.name || '';
    // Greenhouse returns its HTML entity-escaped.
    description = cleanDescription(decodeEntities(job.content));
    url = job.absolute_url;
    publishedAt = job.updated_at;
  } else if (provider === 'lever') {
    title = job.text;
    location = job.categories?.location || '';
    description = cleanDescription(job.descriptionPlain || job.description);
    url = job.applyUrl || job.hostedUrl;
    publishedAt = normalizePublishedAt(job.createdAt);
    contractType = job.categories?.commitment || null;
    contractTime = job.workplaceType || null;
  } else if (provider === 'ashby') {
    title = job.title;
    location = job.location || '';
    description = cleanDescription(job.descriptionPlain || job.descriptionHtml);
    url = job.applyUrl || job.jobUrl;
    publishedAt = job.publishedAt;
    contractType = job.employmentType || null;
    contractTime = job.workplaceType || null;
    sourceJobId = job.id || job.jobUrl || job.applyUrl;
  } else {
    return null;
  }

  if (sourceJobId == null || !title || !url) return null;

  let safeUrl;
  try {
    safeUrl = new URL(url);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(safeUrl.protocol)) return null;

  return {
    source: provider,
    sourceJobId: String(sourceJobId),
    title: String(title),
    company: String(company),
    location: String(location),
    description,
    url: safeUrl.toString(),
    publishedAt: normalizePublishedAt(publishedAt),
    salaryMin: null,
    salaryMax: null,
    contractType,
    contractTime,
  };
}

function jobMatchesSearch(job, what, where) {
  const jobText = `${job.title} ${job.description}`.toLowerCase();
  const keywords = what.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!keywords.every(keyword => jobText.includes(keyword))) return false;

  if (!where.trim()) return true;
  const locationText = job.location.toLowerCase();
  const locationTerms = where.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return locationTerms.every(term => locationText.includes(term));
}

async function fetchJson(url, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(BOARD_TIMEOUT_MS),
    });
  } catch {
    throw new Error('Provider request failed');
  }

  if (!response.ok) {
    throw new Error(`Provider returned HTTP ${response.status}`);
  }

  try {
    return await response.json();
  } catch {
    throw new Error('Provider returned invalid JSON');
  }
}

function getProviderUrl(provider, boardIdentifier) {
  const identifier = encodeURIComponent(boardIdentifier);
  if (provider === 'greenhouse') {
    return `https://boards-api.greenhouse.io/v1/boards/${identifier}/jobs?content=true`;
  }
  if (provider === 'lever') {
    return `https://api.lever.co/v0/postings/${identifier}?mode=json`;
  }
  if (provider === 'ashby') {
    return `https://api.ashbyhq.com/posting-api/job-board/${identifier}?includeCompensation=true`;
  }
  throw new AtsProviderError(provider, 'Unsupported ATS provider');
}

async function searchAtsBoard({
  provider,
  boardIdentifier,
  what,
  where = '',
  fetchImpl = globalThis.fetch,
}) {
  if (!ATS_PROVIDERS.has(provider)) {
    throw new AtsProviderError(provider, 'Unsupported ATS provider');
  }
  if (!isValidBoardIdentifier(boardIdentifier)) {
    throw new AtsProviderError(provider, 'Invalid company board identifier');
  }
  if (typeof fetchImpl !== 'function') {
    throw new AtsProviderError(provider, 'This server does not support outbound API requests');
  }

  try {
    const payload = await fetchJson(getProviderUrl(provider, boardIdentifier.trim()), fetchImpl);
    const listings = provider === 'greenhouse' ? payload?.jobs
      : provider === 'lever' ? payload
        : payload?.jobs;

    if (!Array.isArray(listings)) {
      throw new Error('Provider returned an unexpected response');
    }

    return listings
      .map(job => normalizeAtsJob(provider, job))
      .filter(Boolean)
      .filter(job => jobMatchesSearch(job, what, where));
  } catch (error) {
    throw new AtsProviderError(provider, error.message);
  }
}

module.exports = {
  ATS_PROVIDERS,
  AtsProviderError,
  cleanDescription,
  isValidBoardIdentifier,
  jobMatchesSearch,
  normalizeAtsJob,
  searchAtsBoard,
};
