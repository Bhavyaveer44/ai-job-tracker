function getWorkMode(job) {
  const explicitMode = String(job.contract_time || '').toLowerCase();
  if (/\bremote\b/.test(explicitMode)) return 'remote';
  if (/\bhybrid\b/.test(explicitMode)) return 'hybrid';
  if (/\bon[\s-]?site\b|\bin[\s-]?office\b/.test(explicitMode)) return 'onsite';

  const listingText = `${job.title || ''} ${job.location || ''} ${job.description || ''}`.toLowerCase();
  if (/\bhybrid\b/.test(listingText)) return 'hybrid';
  if (/\bremote\b|\bwork from home\b|\bwfh\b/.test(listingText)) return 'remote';
  if (/\bon[\s-]?site\b|\bin[\s-]?office\b/.test(listingText)) return 'onsite';
  return '';
}

function matchesEmploymentType(job, filter) {
  if (filter === 'any') return true;

  const type = `${job.contract_type || ''} ${job.contract_time || ''}`.toLowerCase();
  const patterns = {
    full_time: /full[\s_-]?time|permanent/,
    part_time: /part[\s_-]?time/,
    contract: /contract|freelance|temporary|fixed[\s_-]?term/,
    internship: /intern(ship)?|apprentice/,
  };
  return patterns[filter]?.test(type) || false;
}

function matchesPostedWindow(job, days, now) {
  if (!days) return true;
  const publishedAt = Date.parse(job.published_at || '');
  if (!Number.isFinite(publishedAt)) return false;
  return publishedAt >= now - days * 24 * 60 * 60 * 1000 && publishedAt <= now;
}

function getSalary(job) {
  const salaryMin = Number(job.salary_min);
  const salaryMax = Number(job.salary_max);
  if (Number.isFinite(salaryMax) && salaryMax > 0) return salaryMax;
  if (Number.isFinite(salaryMin) && salaryMin > 0) return salaryMin;
  return null;
}

export function filterDiscoveries(jobs, filters, now = Date.now()) {
  const minimumSalary = filters.minimumSalary === '' ? null : Number(filters.minimumSalary);

  const filtered = jobs.filter(job => {
    if (filters.company && !String(job.company || '').toLowerCase().includes(filters.company.toLowerCase())) {
      return false;
    }
    if (filters.source !== 'any' && job.provider !== filters.source) return false;
    if (!matchesEmploymentType(job, filters.employmentType)) return false;
    if (filters.workMode !== 'any' && getWorkMode(job) !== filters.workMode) return false;
    if (!matchesPostedWindow(job, Number(filters.postedWithin), now)) return false;

    if (minimumSalary !== null) {
      const salary = getSalary(job);
      if (!Number.isFinite(minimumSalary) || salary === null || salary < minimumSalary) return false;
    }
    return true;
  });

  if (filters.sortBy === 'newest') {
    filtered.sort((a, b) => (Date.parse(b.published_at || '') || 0) - (Date.parse(a.published_at || '') || 0));
  } else if (filters.sortBy === 'salary') {
    filtered.sort((a, b) => (getSalary(b) ?? -Infinity) - (getSalary(a) ?? -Infinity));
  }

  return filtered;
}
