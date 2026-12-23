const DAY_MS = 24 * 60 * 60 * 1000;
const DUPLICATE_WINDOW_MS = 3 * DAY_MS;
const UNKNOWN_ROLE = 'Role not stated';
const MAX_BATCH = 50;
const LEGAL_SUFFIXES = /\b(private|pvt|limited|ltd|inc|incorporated|llc|llp|corp|corporation)\b/g;

const cleanText = (value, max) => (
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
);

function normalizeCompany(company) {
  const lower = String(company || '').toLowerCase().replace(/\([^)]*\)/g, ' ');
  const short = lower.replace(LEGAL_SUFFIXES, ' ').replace(/[^\p{L}\p{N}]/gu, '');
  return short || lower.replace(/[^\p{L}\p{N}]/gu, '');
}

function normalizeRole(role) {
  if (!role || role === UNKNOWN_ROLE) return '';
  return String(role)
    .toLowerCase()
    .replace(/\binternship\b/g, 'intern')
    .replace(/[^\p{L}\p{N}+#]/gu, '');
}

// The same application is often confirmed twice (a job site and the employer).
function isSameApplication(a, b) {
  const company = normalizeCompany(a.company);
  if (!company || company !== normalizeCompany(b.company)) return false;

  const roleA = normalizeRole(a.role);
  const roleB = normalizeRole(b.role);
  if (roleA && roleB && roleA !== roleB) return false;

  const dateA = Date.parse(a.applied_at || a.created_at);
  const dateB = Date.parse(b.applied_at || b.created_at);
  return Math.abs(dateA - dateB) <= DUPLICATE_WINDOW_MS;
}

function toImportedJob(item, now = Date.now()) {
  const messageId = typeof item?.messageId === 'string' ? item.messageId.toLowerCase() : '';
  const company = cleanText(item?.company, 200);
  const appliedAt = Date.parse(item?.appliedAt);

  if (!/^[0-9a-f]{8,32}$/.test(messageId) || !company) return null;
  if (Number.isNaN(appliedAt) || appliedAt > now + DAY_MS) return null;

  return {
    messageId,
    job: {
      company,
      role: cleanText(item.role, 200) || UNKNOWN_ROLE,
      status: 'applied',
      skills_required: [],
      source: cleanText(item.source, 50) || 'Email',
      source_url: `https://mail.google.com/mail/#all/${messageId}`,
      applied_at: new Date(appliedAt).toISOString(),
    },
  };
}

async function importApplications(supabase, userId, items) {
  const result = { added: 0, duplicates: 0, alreadyImported: 0, invalid: 0 };
  const valid = items.map(item => toImportedJob(item)).filter(Boolean);
  result.invalid = items.length - valid.length;
  if (valid.length === 0) return result;

  const { data: handled, error: handledError } = await supabase
    .from('application_imports')
    .select('message_id')
    .eq('user_id', userId)
    .in('message_id', valid.map(({ messageId }) => messageId));
  if (handledError) throw handledError;

  const { data: existing, error: jobsError } = await supabase
    .from('jobs')
    .select('company, role, applied_at, created_at')
    .eq('user_id', userId);
  if (jobsError) throw jobsError;

  const handledIds = new Set(handled.map(row => row.message_id));
  const known = [...existing];

  for (const { messageId, job } of valid) {
    if (handledIds.has(messageId)) {
      result.alreadyImported += 1;
      continue;
    }

    const duplicate = known.some(other => isSameApplication(job, other));
    if (!duplicate) {
      const { error } = await supabase.from('jobs').insert({ user_id: userId, ...job });
      if (error) throw error;
      known.push(job);
    }

    // Recorded after the job is saved: if this fails, the retry finds the job
    // and treats it as a duplicate, so nothing is lost or added twice.
    const { error } = await supabase
      .from('application_imports')
      .insert({ user_id: userId, message_id: messageId });
    if (error) throw error;

    handledIds.add(messageId);
    result[duplicate ? 'duplicates' : 'added'] += 1;
  }

  return result;
}

module.exports = {
  MAX_BATCH,
  UNKNOWN_ROLE,
  importApplications,
  isSameApplication,
  toImportedJob,
};
