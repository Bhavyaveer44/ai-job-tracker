const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// The day the user applied, or the day the job was added when that is unknown.
export const appliedDate = job => job.applied_at || job.created_at;

function toIso(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const isReal = date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
  return isReal ? date.toISOString() : null;
}

// Reads the dates people put in spreadsheets. 05/06/2026 is read day first,
// unless that is impossible (05/23/2026). Returns null when it is not a date.
export function parseAppliedDate(value) {
  const text = String(value || '').trim();

  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (match) return toIso(+match[1], +match[2], +match[3]);

  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s.*)?$/);
  if (match) {
    const [first, second, year] = match.slice(1).map(Number);
    return second > 12 ? toIso(year, first, second) : toIso(year, second, first);
  }

  match = text.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?,?[\s-]+(\d{4})$/i);
  if (match) return toIso(+match[3], MONTHS.indexOf(match[2].toLowerCase()) + 1, +match[1]);

  match = text.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i);
  if (match) return toIso(+match[3], MONTHS.indexOf(match[1].toLowerCase()) + 1, +match[2]);

  return null;
}

const simplify = value => String(value || '')
  .toLowerCase()
  .replace(/\binternship\b/g, 'intern')
  .replace(/[^\p{L}\p{N}+#]/gu, '');

// Only rows with an applied date are compared: without one, two applications
// for the same role cannot be told apart from a repeat.
export function isAlreadyTracked(job, trackedJobs) {
  if (!job.applied_at) return false;
  return trackedJobs.some(other => (
    simplify(other.company) === simplify(job.company)
    && simplify(other.role) === simplify(job.role)
    && Math.abs(new Date(appliedDate(other)) - new Date(job.applied_at)) <= 3 * DAY_MS
  ));
}
