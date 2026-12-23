import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { generateCoverLetter } from '../api/ai';
import { filterDiscoveries } from '../utils/jobFilters';
import {
  addDiscoverySource,
  confirmDiscoveryApplied,
  deleteDiscoverySource,
  getDiscoveries,
  getDiscoverySources,
  searchDiscoveries,
  updateDiscovery,
} from '../api/discovery';

const cardStyle = {
  background: 'rgba(255, 255, 255, 0.04)',
  border: '1px solid rgba(255, 255, 255, 0.1)',
  borderRadius: 14,
  padding: 20,
};

const buttonStyle = {
  border: '1px solid rgba(255, 255, 255, 0.16)',
  borderRadius: 8,
  padding: '9px 13px',
  background: 'rgba(255, 255, 255, 0.06)',
  color: '#fff',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 600,
};

function getErrorMessage(error, fallback) {
  return error.response?.data?.error || fallback;
}

export default function JobDiscovery() {
  const [jobs, setJobs] = useState([]);
  const [what, setWhat] = useState('');
  const [where, setWhere] = useState('');
  const [sources, setSources] = useState([]);
  const [sourceProvider, setSourceProvider] = useState('greenhouse');
  const [boardIdentifier, setBoardIdentifier] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [candidateName, setCandidateName] = useState(() => localStorage.getItem('userName') || '');
  const [candidateSkills, setCandidateSkills] = useState(() => localStorage.getItem('userSkills') || '');
  const [coverLetters, setCoverLetters] = useState({});
  const [coverLetterLoadingId, setCoverLetterLoadingId] = useState(null);
  const [coverLetterError, setCoverLetterError] = useState('');
  const [coverLetterErrorJobId, setCoverLetterErrorJobId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('active');
  const [companyFilter, setCompanyFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('any');
  const [employmentTypeFilter, setEmploymentTypeFilter] = useState('any');
  const [workModeFilter, setWorkModeFilter] = useState('any');
  const [postedWithinFilter, setPostedWithinFilter] = useState('0');
  const [minimumSalary, setMinimumSalary] = useState('');
  const [sortBy, setSortBy] = useState('relevance');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [savingSource, setSavingSource] = useState(false);
  const [error, setError] = useState('');
  const [sourceError, setSourceError] = useState('');
  const [sourceErrors, setSourceErrors] = useState([]);

  useEffect(() => {
    let active = true;

    getDiscoverySources()
      .then(data => {
        if (active) setSources(data);
      })
      .catch(loadError => {
        if (active) setSourceError(getErrorMessage(loadError, 'Failed to load company boards'));
      });

    getDiscoveries()
      .then(data => {
        if (active) setJobs(data);
      })
      .catch(loadError => {
        if (active) setError(getErrorMessage(loadError, 'Failed to load discovered jobs'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSearch = async (event, nextPage = 1) => {
    event?.preventDefault();
    if (!what.trim()) {
      setError('Enter a job title or keyword to search');
      return;
    }

    setSearching(true);
    setError('');
    try {
      const result = await searchDiscoveries({
        what: what.trim(),
        where: where.trim(),
        page: nextPage,
      });
      setJobs(result.jobs);
      setPage(result.page);
      setHasMore(result.hasMore);
      setSourceErrors(result.sourceErrors || []);
    } catch (searchError) {
      setError(getErrorMessage(searchError, 'Job search failed'));
      setSourceErrors(searchError.response?.data?.sourceErrors || []);
    } finally {
      setSearching(false);
    }
  };

  const handleAddSource = async (event) => {
    event.preventDefault();
    setSavingSource(true);
    setSourceError('');
    try {
      const source = await addDiscoverySource({
        provider: sourceProvider,
        boardIdentifier: boardIdentifier.trim(),
        displayName: displayName.trim(),
      });
      setSources(current => [source, ...current]);
      setBoardIdentifier('');
      setDisplayName('');
      toast.success('Company board connected');
    } catch (addError) {
      setSourceError(getErrorMessage(addError, 'Failed to connect company board'));
    } finally {
      setSavingSource(false);
    }
  };

  const handleDeleteSource = async (source) => {
    try {
      await deleteDiscoverySource(source.id);
      setSources(current => current.filter(item => item.id !== source.id));
      toast.success('Company board removed');
    } catch (deleteError) {
      toast.error(getErrorMessage(deleteError, 'Failed to remove company board'));
    }
  };

  const handleStatusChange = async (job, status) => {
    try {
      const updatedJob = await updateDiscovery(job.id, status);
      setJobs(current => current.map(item => item.id === updatedJob.id ? updatedJob : item));
      toast.success(status === 'saved' ? 'Job saved' : 'Job dismissed');
    } catch (updateError) {
      toast.error(getErrorMessage(updateError, 'Failed to update job'));
    }
  };

  const handleConfirmApplied = async (job) => {
    const confirmed = window.confirm(
      'Have you submitted this application on the employer’s site? Only confirm after submission.',
    );
    if (!confirmed) return;

    try {
      const result = await confirmDiscoveryApplied(job.id);
      setJobs(current => current.map(item => item.id === job.id ? result.discovery : item));
      toast.success('Application added to your tracker');
    } catch (applyError) {
      toast.error(getErrorMessage(applyError, 'Failed to track application'));
    }
  };

  const handleGenerateCoverLetter = async (job) => {
    if (!job.description?.trim()) {
      setCoverLetterError('This source did not provide a job description, so a tailored draft is unavailable.');
      setCoverLetterErrorJobId(job.id);
      return;
    }

    setCoverLetterError('');
    setCoverLetterErrorJobId(null);
    setCoverLetterLoadingId(job.id);
    try {
      const result = await generateCoverLetter({
        jobDescription: job.description,
        jobRole: job.title,
        jobCompany: job.company,
        userSkills: candidateSkills.split(',').map(skill => skill.trim()).filter(Boolean),
        userName: candidateName.trim(),
      });
      setCoverLetters(current => ({ ...current, [job.id]: result.coverLetter }));
    } catch (draftError) {
      setCoverLetterError(getErrorMessage(draftError, 'Could not generate a cover letter'));
      setCoverLetterErrorJobId(job.id);
    } finally {
      setCoverLetterLoadingId(null);
    }
  };

  const handleCopyCoverLetter = async (coverLetter) => {
    try {
      await navigator.clipboard.writeText(coverLetter);
      toast.success('Cover letter copied');
    } catch {
      toast.error('Clipboard access is unavailable in this browser');
    }
  };

  const statusFilteredJobs = jobs.filter(job => {
    if (statusFilter === 'active') return job.status !== 'dismissed';
    return job.status === statusFilter;
  });
  const visibleJobs = filterDiscoveries(statusFilteredJobs, {
    company: companyFilter.trim(),
    source: sourceFilter,
    employmentType: employmentTypeFilter,
    workMode: workModeFilter,
    postedWithin: postedWithinFilter,
    minimumSalary,
    sortBy,
  });
  const hasActiveFilters = Boolean(
    companyFilter.trim()
    || sourceFilter !== 'any'
    || employmentTypeFilter !== 'any'
    || workModeFilter !== 'any'
    || postedWithinFilter !== '0'
    || minimumSalary,
  );

  return (
    <main style={{
      maxWidth: 1100,
      margin: '0 auto',
      padding: '32px 24px',
      color: '#fff',
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    }}>
      <header style={{ marginBottom: 24 }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 28 }}>Discover jobs</h1>
        <p style={{ margin: 0, color: 'rgba(255,255,255,0.62)', fontSize: 14 }}>
          Search India listings, review the employer’s posting, then confirm when you have applied.
        </p>
      </header>

      <form
        onSubmit={handleSearch}
        style={{
          ...cardStyle,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 12,
          marginBottom: 22,
        }}
      >
        <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
          Role or keywords
          <input
            value={what}
            onChange={event => setWhat(event.target.value)}
            maxLength={120}
            placeholder="e.g. frontend engineer"
            style={inputStyle}
          />
        </label>
        <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
          City (optional)
          <input
            value={where}
            onChange={event => setWhere(event.target.value)}
            maxLength={100}
            placeholder="All India"
            style={inputStyle}
          />
        </label>
        <button
          type="submit"
          disabled={searching}
          style={{
            ...buttonStyle,
            alignSelf: 'end',
            border: 'none',
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            opacity: searching ? 0.7 : 1,
          }}
        >
          {searching ? 'Searching…' : 'Search jobs'}
        </button>
      </form>

      {error && (
        <p role="alert" style={{
          ...cardStyle,
          color: '#fecaca',
          borderColor: 'rgba(248, 113, 113, 0.35)',
          marginBottom: 20,
        }}>
          {error}
        </p>
      )}

      <section style={{ ...cardStyle, marginBottom: 22 }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 17 }}>Company ATS boards</h2>
        <p style={{ margin: '0 0 16px', color: 'rgba(255,255,255,0.58)', fontSize: 13, lineHeight: 1.5 }}>
          Connect public company career boards. Use the board identifier from the URL, not the full URL.
          Example: <code>jobs.lever.co/acme</code> → <code>acme</code>.
        </p>
        <form
          onSubmit={handleAddSource}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 10,
            alignItems: 'end',
          }}
        >
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            ATS provider
            <select
              value={sourceProvider}
              onChange={event => setSourceProvider(event.target.value)}
              style={inputStyle}
            >
              <option value="greenhouse">Greenhouse</option>
              <option value="lever">Lever</option>
              <option value="ashby">Ashby</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Board identifier
            <input
              required
              value={boardIdentifier}
              onChange={event => setBoardIdentifier(event.target.value)}
              maxLength={100}
              placeholder="company-name"
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Company display name
            <input
              value={displayName}
              onChange={event => setDisplayName(event.target.value)}
              maxLength={100}
              placeholder="Optional"
              style={inputStyle}
            />
          </label>
          <button type="submit" disabled={savingSource} style={{ ...buttonStyle, alignSelf: 'end' }}>
            {savingSource ? 'Connecting…' : 'Connect board'}
          </button>
        </form>

        {sourceError && (
          <p role="alert" style={{ color: '#fecaca', fontSize: 13 }}>{sourceError}</p>
        )}

        {sources.length > 0 && (
          <ul style={{ listStyle: 'none', margin: '16px 0 0', padding: 0, display: 'grid', gap: 8 }}>
            {sources.map(source => (
              <li
                key={source.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '9px 11px',
                  borderRadius: 8,
                  background: 'rgba(255,255,255,0.04)',
                  color: 'rgba(255,255,255,0.75)',
                  fontSize: 13,
                }}
              >
                <span>
                  {source.display_name || source.board_identifier}
                  <span style={{ color: 'rgba(255,255,255,0.45)' }}>
                    {' '}· {source.provider}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => handleDeleteSource(source)}
                  style={{ ...buttonStyle, padding: '5px 9px', color: '#fca5a5' }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details style={{ ...cardStyle, marginBottom: 22 }}>
        <summary style={{ cursor: 'pointer', color: 'rgba(255,255,255,0.82)', fontWeight: 600, fontSize: 14 }}>
          Candidate details for AI cover-letter drafts
        </summary>
        <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, margin: '10px 0 14px' }}>
          These values stay in this browser. Review every generated draft for accuracy before using it.
        </p>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 10,
        }}>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Your name
            <input
              value={candidateName}
              onChange={event => {
                setCandidateName(event.target.value);
                localStorage.setItem('userName', event.target.value);
              }}
              maxLength={100}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Your skills (comma separated)
            <input
              value={candidateSkills}
              onChange={event => {
                setCandidateSkills(event.target.value);
                localStorage.setItem('userSkills', event.target.value);
              }}
              maxLength={500}
              placeholder="React, Node.js, PostgreSQL"
              style={inputStyle}
            />
          </label>
        </div>
      </details>

      {sourceErrors.length > 0 && (
        <div role="status" style={{ ...cardStyle, marginBottom: 18, color: '#fcd34d', fontSize: 13 }}>
          Some sources could not be refreshed: {sourceErrors.map(source => source.sourceName || source.provider).join(', ')}.
          Other results are still shown.
        </div>
      )}

      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        marginBottom: 16,
        flexWrap: 'wrap',
      }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Your discovery inbox</h2>
        <label style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13 }}>
          Show{' '}
          <select
            value={statusFilter}
            onChange={event => setStatusFilter(event.target.value)}
            style={{ ...inputStyle, width: 'auto', padding: '7px 10px', marginLeft: 6 }}
          >
            <option value="active">Active</option>
            <option value="saved">Saved</option>
            <option value="applied">Applied</option>
            <option value="dismissed">Dismissed</option>
            <option value="new">New</option>
          </select>
        </label>
      </div>

      <section aria-label="Filter discovered jobs" style={{ ...cardStyle, marginBottom: 18 }}>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: 12,
        }}>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Company
            <input
              aria-label="Filter by company"
              value={companyFilter}
              onChange={event => setCompanyFilter(event.target.value)}
              placeholder="Any company"
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Source
            <select
              aria-label="Filter by source"
              value={sourceFilter}
              onChange={event => setSourceFilter(event.target.value)}
              style={inputStyle}
            >
              <option value="any">All sources</option>
              <option value="adzuna">Adzuna</option>
              <option value="greenhouse">Greenhouse</option>
              <option value="lever">Lever</option>
              <option value="ashby">Ashby</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Employment type
            <select
              aria-label="Filter by employment type"
              value={employmentTypeFilter}
              onChange={event => setEmploymentTypeFilter(event.target.value)}
              style={inputStyle}
            >
              <option value="any">Any type</option>
              <option value="full_time">Full-time</option>
              <option value="part_time">Part-time</option>
              <option value="contract">Contract / temporary</option>
              <option value="internship">Internship / apprentice</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Work arrangement
            <select
              aria-label="Filter by work arrangement"
              value={workModeFilter}
              onChange={event => setWorkModeFilter(event.target.value)}
              style={inputStyle}
            >
              <option value="any">Any arrangement</option>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">On-site</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Posted
            <select
              aria-label="Filter by posting date"
              value={postedWithinFilter}
              onChange={event => setPostedWithinFilter(event.target.value)}
              style={inputStyle}
            >
              <option value="0">Any time</option>
              <option value="1">Past 24 hours</option>
              <option value="7">Past 7 days</option>
              <option value="30">Past 30 days</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Minimum listed salary (₹)
            <input
              aria-label="Minimum listed salary in rupees"
              type="number"
              min="0"
              step="50000"
              value={minimumSalary}
              onChange={event => setMinimumSalary(event.target.value)}
              placeholder="Any salary"
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>
            Sort by
            <select
              aria-label="Sort discovered jobs"
              value={sortBy}
              onChange={event => setSortBy(event.target.value)}
              style={inputStyle}
            >
              <option value="relevance">Source order</option>
              <option value="newest">Newest first</option>
              <option value="salary">Highest listed salary</option>
            </select>
          </label>
        </div>
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          marginTop: 12,
        }}>
          <p style={{ margin: 0, color: 'rgba(255,255,255,0.48)', fontSize: 11 }}>
            Filters apply to loaded listings. Unknown salary, type, or work-mode details may not match those filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setCompanyFilter('');
                setSourceFilter('any');
                setEmploymentTypeFilter('any');
                setWorkModeFilter('any');
                setPostedWithinFilter('0');
                setMinimumSalary('');
                setSortBy('relevance');
              }}
              style={{ ...buttonStyle, padding: '6px 10px' }}
            >
              Clear filters
            </button>
          )}
        </div>
      </section>

      <p aria-live="polite" style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, margin: '0 0 12px' }}>
        Showing {visibleJobs.length} of {statusFilteredJobs.length} loaded listings
      </p>

      {loading ? (
        <p style={{ color: 'rgba(255,255,255,0.6)' }}>Loading discovered jobs…</p>
      ) : visibleJobs.length === 0 ? (
        <div style={{ ...cardStyle, color: 'rgba(255,255,255,0.6)', textAlign: 'center', padding: 36 }}>
          {hasActiveFilters
            ? 'No loaded listings match these filters. Clear filters or search for more jobs.'
            : statusFilter === 'active' && what.trim()
              ? 'No listings found for this search. Try another role or location.'
            : statusFilter === 'active'
              ? 'Search for a role to find and save job listings.'
            : `No ${statusFilter} jobs yet.`}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {visibleJobs.map(job => (
            <article key={job.id} style={cardStyle}>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 16,
                flexWrap: 'wrap',
              }}>
                <div style={{ minWidth: 220, flex: 1 }}>
                  <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>{job.title}</h3>
                  <p style={{ margin: '0 0 8px', color: '#c4b5fd', fontSize: 14 }}>
                    {job.company || 'Company not listed'}
                    {job.location ? ` · ${job.location}` : ''}
                  </p>
                  <p style={{
                    margin: 0,
                    color: 'rgba(255,255,255,0.62)',
                    fontSize: 13,
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                  }}>
                    {job.description || 'Open the employer posting for the full job description.'}
                  </p>
                  <p style={{ margin: '10px 0 0', color: 'rgba(255,255,255,0.42)', fontSize: 11 }}>
                    Source: {job.provider}
                    {job.published_at ? ` · Posted ${new Date(job.published_at).toLocaleDateString()}` : ''}
                    {job.status === 'applied' ? ' · Application confirmed' : ''}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <a
                    href={job.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      ...buttonStyle,
                      display: 'inline-flex',
                      alignItems: 'center',
                      textDecoration: 'none',
                      background: 'rgba(99, 102, 241, 0.25)',
                    }}
                  >
                    Open listing
                  </a>
                  <button
                  type="button"
                  disabled={coverLetterLoadingId !== null}
                  onClick={() => handleGenerateCoverLetter(job)}
                  style={{
                    ...buttonStyle,
                    opacity: coverLetterLoadingId === job.id ? 0.65 : 1,
                  }}
                  >
                  {coverLetterLoadingId === job.id ? 'Drafting…' : 'Draft cover letter'}
                  </button>
                  {job.status !== 'applied' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleConfirmApplied(job)}
                        style={buttonStyle}
                      >
                        I submitted it
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(job, job.status === 'saved' ? 'new' : 'saved')}
                        style={buttonStyle}
                      >
                        {job.status === 'saved' ? 'Unsave' : 'Save'}
                      </button>
                      {job.status !== 'dismissed' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(job, 'dismissed')}
                          style={{ ...buttonStyle, color: '#fca5a5' }}
                        >
                          Dismiss
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
              {coverLetterError && coverLetterErrorJobId === job.id && (
                <p role="alert" style={{ color: '#fecaca', fontSize: 12, margin: '14px 0 0' }}>
                  {coverLetterError}
                </p>
              )}
              {coverLetters[job.id] && (
                <div style={{ marginTop: 16 }}>
                  <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, margin: '0 0 8px' }}>
                    AI draft — verify every detail before sending.
                  </p>
                  <textarea
                    aria-label={`Cover letter draft for ${job.title}`}
                    value={coverLetters[job.id]}
                    onChange={event => setCoverLetters(current => ({
                      ...current,
                      [job.id]: event.target.value,
                    }))}
                    rows={8}
                    style={{
                      ...inputStyle,
                      resize: 'vertical',
                      lineHeight: 1.6,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyCoverLetter(coverLetters[job.id])}
                    style={{ ...buttonStyle, marginTop: 8 }}
                  >
                    Copy draft
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {(jobs.length > 0 || page > 1) && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 22 }}>
          <button
            type="button"
            disabled={page <= 1 || searching || !what.trim()}
            onClick={() => handleSearch(null, page - 1)}
            style={{ ...buttonStyle, opacity: page <= 1 ? 0.45 : 1 }}
          >
            Previous
          </button>
          <span style={{ alignSelf: 'center', color: 'rgba(255,255,255,0.55)', fontSize: 13 }}>
            Search page {page}
          </span>
          <button
            type="button"
            disabled={!hasMore || searching || !what.trim() || page >= 100}
            onClick={() => handleSearch(null, page + 1)}
            style={{ ...buttonStyle, opacity: hasMore ? 1 : 0.45 }}
          >
            Next
          </button>
        </div>
      )}
    </main>
  );
}

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid rgba(255,255,255,0.15)',
  background: 'rgba(255,255,255,0.06)',
  color: '#fff',
  fontSize: 14,
  outline: 'none',
};
