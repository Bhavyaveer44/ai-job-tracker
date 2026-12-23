function toDiscoveryRecord(job, userId) {
  return {
    user_id: userId,
    provider: job.source,
    provider_job_id: job.sourceJobId,
    title: job.title,
    company: job.company,
    location: job.location,
    description: job.description,
    source_url: job.url,
    published_at: job.publishedAt,
    salary_min: job.salaryMin,
    salary_max: job.salaryMax,
    contract_type: job.contractType,
    contract_time: job.contractTime,
    last_seen_at: new Date().toISOString(),
  };
}

function toApplicationRecord(
  discovery,
  userId,
  appliedAt = discovery.applied_at || new Date().toISOString(),
) {
  const salaryRange = discovery.salary_min == null && discovery.salary_max == null
    ? null
    : [discovery.salary_min, discovery.salary_max]
      .filter(value => value != null)
      .join(' - ');

  return {
    user_id: userId,
    company: discovery.company,
    role: discovery.title,
    status: 'applied',
    job_description: discovery.description,
    skills_required: [],
    salary_range: salaryRange,
    source: discovery.provider,
    source_url: discovery.source_url,
    discovery_id: discovery.id,
    applied_at: appliedAt,
  };
}

module.exports = {
  toApplicationRecord,
  toDiscoveryRecord,
};
