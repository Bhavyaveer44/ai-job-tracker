/**
 * Job Tracker: finds job application confirmations in your Gmail.
 *
 * - Its Gmail permission is read-only: it cannot send, change or delete email.
 * - It searches only for application confirmations, checks each result's sender
 *   and subject, and opens the email only if both look like a job application.
 * - It sends your tracker the company, role, date, source and Gmail message id.
 *   Email text never leaves your Google account.
 *
 * Run previewApplications to see what it finds without sending anything.
 * Run startTracking to import those and check for new ones every 15 minutes.
 * Run stopTracking to turn it off.
 */
const API_URL = '__API_URL__';
const SYNC_KEY = '__SYNC_KEY__';

const FIRST_LOOKBACK_DAYS = 730;
const OVERLAP_DAYS = 2;
const BATCH_SIZE = 25;
const MAX_RUN_MS = 4.5 * 60 * 1000; // Google stops a run after 6 minutes
const DAY = 24 * 60 * 60 * 1000;

// Hiring systems that send confirmations on behalf of employers.
const HIRING_DOMAINS = [
  'myworkday.com', 'smartrecruiters.com', 'lever.co', 'greenhouse.io', 'greenhouse-mail.io',
  'ashbyhq.com', 'icims.com', 'workablemail.com', 'jobvite.com', 'taleo.net',
  'successfactors.com', 'successfactors.eu', 'eightfold.ai', 'bamboohr.com', 'zohorecruit.com',
];
// Bulk senders whose "your application" emails are adverts.
const BLOCKED_DOMAINS = ['foundjobs.in', 'talentsjobs.in'];
// Applications that are not for jobs. Emails like these are never opened.
const NOT_JOBS = [
  'loan', 'credit', 'card', 'account', 'bank', 'insurance', 'policy', 'visa', 'passport',
  'scholarship', 'admission', 'admissions', 'university', 'college', 'school', 'course',
  'mortgage', 'rental', 'tenancy', 'benefits', 'medical', 'hackathon', 'summer of code',
];

const CONFIRMATION_PHRASES = [
  'thank you for applying', 'thanks for applying', 'thank you for your application',
  'thanks for your application', 'received your application', 'application received',
  'your application for', 'application is in good hands',
];

const quoteAll = (field, words) => '{' + words.map(w => field + ':"' + w + '"').join(' ') + '}';

const SEARCHES = [
  'from:jobs-noreply@linkedin.com subject:"application was sent"',
  'from:unstop.com subject:"successfully submitted"',
  'from:indeedapply@indeed.com subject:"indeed application"',
  'from:wellfound.com subject:"successfully submitted"',
  quoteAll('from', HIRING_DOMAINS.concat(['careers', 'recruiting', 'recruitment', 'talent', 'jobs'])) +
    ' ' + quoteAll('subject', CONFIRMATION_PHRASES),
  '{subject:"thank you for applying" subject:"thanks for applying"} -' + quoteAll('subject', NOT_JOBS),
];

/* ---------- Run these ---------- */

function previewApplications() {
  const found = [];
  scanGmail_({ since: Date.now() - FIRST_LOOKBACK_DAYS * DAY, seen: {} }, batch => {
    batch.forEach(entry => { if (entry.application) found.push(entry.application); });
  });
  found.sort((a, b) => (a.appliedAt < b.appliedAt ? 1 : -1));
  found.forEach(a => console.log(
    [a.appliedAt.slice(0, 10), a.company, a.role || '(role not stated)', a.source].join('  |  ')
  ));
  console.log(found.length + ' confirmation emails found. Nothing was sent to your tracker.');
}

function startTracking() {
  sendToTracker_([]); // stops here if the key or address is wrong
  stopTracking();
  ScriptApp.newTrigger('checkForApplications').timeBased().everyMinutes(15).create();
  checkForApplications();
  console.log('Tracking is on. New applications are picked up about every 15 minutes.');
}

function stopTracking() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'checkForApplications')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

function checkForApplications() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // another check is still running

  try {
    const store = PropertiesService.getScriptProperties();
    const saved = store.getProperties();
    const seen = {};
    Object.keys(saved).forEach(name => {
      if (name.indexOf('seen_') === 0) seen[name.slice(5)] = Number(saved[name]);
    });

    const startedAt = Date.now();
    const since = saved.checkedUntil
      ? Number(saved.checkedUntil) - OVERLAP_DAYS * DAY
      : startedAt - FIRST_LOOKBACK_DAYS * DAY;

    const finished = scanGmail_({ since: since, seen: seen, stopAt: startedAt + MAX_RUN_MS }, batch => {
      const applications = batch.map(entry => entry.application).filter(Boolean);
      if (applications.length) {
        console.log('Tracker: ' + JSON.stringify(sendToTracker_(applications)));
      }
      // Remembered only after the tracker has accepted them.
      const handled = {};
      batch.forEach(entry => { handled['seen_' + entry.id] = String(entry.receivedAt); });
      store.setProperties(handled);
    });

    if (!finished) return; // out of time: the next check carries on from here
    store.setProperty('checkedUntil', String(startedAt));
    Object.keys(seen)
      .filter(id => seen[id] < since - DAY)
      .forEach(id => store.deleteProperty('seen_' + id));
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Gmail ---------- */

function scanGmail_(options, onBatch) {
  const checked = Object.assign({}, options.seen);
  let batch = [];
  const flush = () => {
    if (batch.length) onBatch(batch);
    batch = [];
  };

  for (const search of SEARCHES) {
    let pageToken;
    do {
      const page = Gmail.Users.Messages.list('me', {
        q: search + ' after:' + Math.floor(options.since / 1000),
        maxResults: 100,
        pageToken: pageToken,
      });
      for (const { id } of page.messages || []) {
        if (checked[id]) continue;
        if (options.stopAt && Date.now() > options.stopAt) {
          flush();
          return false;
        }
        checked[id] = 1;
        batch.push(readConfirmation_(id));
        if (batch.length === BATCH_SIZE) flush();
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
  }
  flush();
  return true;
}

function readConfirmation_(id) {
  // Sender and subject only: the email itself is not opened yet.
  const summary = Gmail.Users.Messages.get('me', id, {
    format: 'metadata',
    metadataHeaders: ['From', 'Subject'],
  });
  const receivedAt = Number(summary.internalDate);
  const header = name => {
    const match = (summary.payload.headers || []).find(h => h.name.toLowerCase() === name);
    return match ? match.value : '';
  };
  const from = parseSender_(header('from'));
  const subject = tidy_(header('subject'));
  const kind = classify_(from, subject);
  if (!kind) return { id: id, receivedAt: receivedAt, application: null };

  let text = '';
  if (kind !== 'unstop' && kind !== 'unknown') {
    const message = Gmail.Users.Messages.get('me', id, { format: 'full' });
    text = messageText_(message.payload, kind === 'indeed');
  }

  const details = extract_(kind, from, subject, text);
  if (!details || !details.company) return { id: id, receivedAt: receivedAt, application: null };
  return {
    id: id,
    receivedAt: receivedAt,
    application: {
      messageId: id,
      company: details.company,
      role: details.role || '',
      source: details.source,
      appliedAt: new Date(receivedAt).toISOString(),
    },
  };
}

function messageText_(payload, preferHtml) {
  const parts = { 'text/plain': '', 'text/html': '' };
  const walk = part => {
    if (part.mimeType in parts && !part.filename && part.body && part.body.data) {
      const data = part.body.data;
      const bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
      parts[part.mimeType] += Utilities.newBlob(bytes).getDataAsString('UTF-8');
    }
    (part.parts || []).forEach(walk);
  };
  walk(payload);

  const html = () => htmlToText_(parts['text/html']);
  const plain = parts['text/plain'];
  return cleanLines_(preferHtml ? html() || plain : (plain.trim() ? plain : html()));
}

function htmlToText_(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/<\/(p|div|tr|td|table|h\d|li)>|<br[^>]*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&(rsquo|lsquo|apos);/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&ndash;/gi, '-')
    .replace(/&amp;/gi, '&');
}

/* ---------- Deciding what is a job application ---------- */

function parseSender_(from) {
  const match = from.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>/);
  const address = (match ? match[2] : from).trim().toLowerCase();
  return {
    name: match ? tidy_(match[1]) : '',
    address: address,
    domain: address.split('@').pop(),
  };
}

const isDomain_ = (domain, list) => list.some(d => domain === d || domain.endsWith('.' + d));

function classify_(from, subject) {
  const lower = subject.toLowerCase();
  if (isDomain_(from.domain, BLOCKED_DOMAINS)) return null;
  if (from.address === 'jobs-noreply@linkedin.com') {
    return /your application was sent to /.test(lower) ? 'linkedin' : null;
  }
  if (isDomain_(from.domain, ['unstop.com'])) {
    return /^your application for .+ successfully submitted/.test(lower) ? 'unstop' : null;
  }
  if (isDomain_(from.domain, ['indeed.com'])) {
    return /^indeed application: /.test(lower) ? 'indeed' : null;
  }
  if (isDomain_(from.domain, ['wellfound.com'])) {
    return /^application to .+ successfully submitted/.test(lower) ? 'wellfound' : null;
  }
  if (isDomain_(from.domain, ['internshala.com', 'naukri.com', 'glassdoor.com', 'linkedin.com'])) {
    return null; // only adverts and alerts use these phrases there
  }

  if (!CONFIRMATION_PHRASES.some(phrase => lower.indexOf(phrase) !== -1)) return null;
  if (isDomain_(from.domain, HIRING_DOMAINS)) return 'employer';
  if (/career|recruit|talent|workday|hiring|\bjobs?\b/.test(from.address)) {
    // The employer itself may be a bank or a university, so fewer words rule it out.
    return /\b(loan|credit|mortgage|scholarship|admissions?|hackathon)\b/.test(lower) ? null : 'employer';
  }
  if (new RegExp('\\b(' + NOT_JOBS.join('|') + ')\\b').test(lower)) return null;
  return /appl(y|ying) (to|at|with|for) /.test(lower) ? 'unknown' : null;
}

/* ---------- Reading company and role ---------- */

const LOOKS_LIKE_ROLE =
  /\b(intern|internship|engineer|engineering|developer|analyst|trainee|scientist|associate|manager|designer|graduate|consultant|apprentice|tester|architect)\b/i;

function tidy_(text) {
  return String(text || '')
    .replace(/[\u00ad\u034f\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanLines_(text) {
  return text.replace(/\r/g, '').split('\n').map(tidy_).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function firstMatch_(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1].trim()) return match[1].trim();
  }
  return '';
}

function cleanRole_(role, company) {
  let clean = tidy_(role)
    .replace(/^[*•\-\s]+/, '')
    .replace(/^(the|our) /i, '')
    .replace(/ (position|role|opening)$/i, '')
    .replace(/^(R|JR|REQ)[-_ ]?\d+\s+/i, '')
    .replace(/\s*\((job|req|id)\b[^)]*\)?$/i, '')
    .replace(/\s+-\s+\d{5,}$/, '')
    .replace(/[\s.,:;!]+$/, '');
  if (company && clean.toLowerCase().endsWith(', ' + company.toLowerCase())) {
    clean = clean.slice(0, -company.length - 2);
  }
  return clean.length > 150 ? '' : clean;
}

function extract_(kind, from, subject, text) {
  const lines = text.split('\n').filter(Boolean);

  if (kind === 'linkedin') {
    const company = firstMatch_(subject, [/your application was sent to (.+)$/i]);
    const start = lines.findIndex(line => /^your application was sent to /i.test(line));
    const role = start === -1 ? '' : lines[start + 1];
    return { company: company, role: cleanRole_(role), source: 'LinkedIn' };
  }

  if (kind === 'unstop') {
    const match = subject.match(/^your application for (.+) at (.+?) successfully submitted/i);
    return match && { company: match[2], role: cleanRole_(match[1]), source: 'Unstop' };
  }

  if (kind === 'indeed') {
    const role = cleanRole_(subject.replace(/^indeed application:\s*/i, ''));
    const start = lines.findIndex(line => /^application submitted$/i.test(line));
    const company = firstMatch_(text, [/items were sent to (.+?)\.\s+Good luck/i]) ||
      (start === -1 ? '' : lines[start + 2]);
    return { company: company || 'Company not stated', role: role, source: 'Indeed' };
  }

  if (kind === 'wellfound') {
    const company = firstMatch_(subject, [/^application to (.+) successfully submitted/i]);
    const start = lines.findIndex(line => /email introduction\.?$/i.test(line));
    const role = start === -1 ? '' : lines[start + 1];
    return { company: company, role: cleanRole_(role), source: 'Wellfound' };
  }

  if (kind === 'unknown') {
    // Not a recognised hiring address, so only the subject line is used.
    const inSubject = readSubject_(subject);
    return inSubject.company && { company: inSubject.company, role: inSubject.role, source: 'Company site' };
  }

  // Employer: keep paragraph breaks, join lines wrapped inside a paragraph.
  const body = text.split('\n\n').map(p => p.replace(/\n/g, ' ')).join('\n');
  const inSubject = readSubject_(subject);
  const company = inSubject.company || companyFromSender_(from, body);
  const end = '(?= position\\b| role\\b| opening\\b| at [A-Z]|\\s*\\((?:job|req|id)\\b|[.!]\\s|[.!]?\\n|[.!]?$| (?:Our|We|If|You) )';
  const role = inSubject.role || firstMatch_(body, [
    new RegExp('following (?:position|role):?\\s*(.+?)' + end, 'i'),
    new RegExp('(?:position|role) of (.+?)' + end),
    new RegExp('appl(?:y|ying) (?:for|to) (?:our|the|an?) (.+?) (?:position|role|opening)\\b', 'i'),
    new RegExp('application for (?:the |our )?(?!the\\b|our\\b|following\\b|employment\\b)(.+?)' + end),
    /\bas an? (.+?)\s*[.\n]/,
  ]);
  return { company: company, role: cleanRole_(role, company), source: 'Company site' };
}

function readSubject_(subject) {
  const text = subject.replace(/[\s!.]+$/, '');
  const both = text.match(/(?:applying (?:for|to)|application for) (?:the |our )?(.+) at (.+)$/i);
  if (both) return { role: cleanRole_(both[1], both[2]), company: both[2] };

  const goodHands = text.match(/good hands @ ([^,]+)/i);
  if (goodHands) return { role: '', company: goodHands[1].trim() };

  const single = firstMatch_(text, [/applying (?:to|at|with|for) (?:the |our )?(.+)$/i, /application for (.+)$/i]);
  if (single && LOOKS_LIKE_ROLE.test(single)) return { role: cleanRole_(single), company: '' };
  if (single && /applying (to|at|with) /i.test(text)) return { role: '', company: single };
  return { role: '', company: firstMatch_(text, [/^(.+?) careers\s*[:|-]/i]) };
}

function companyFromSender_(from, body) {
  const name = tidy_(from.name
    .replace(/\b(careers?|recruiting|recruitment|hiring|talent acquisition|talent|team|jobs|no-?reply|notifications?|workday)\b/gi, ' ')
    .replace(/\s*HR$/, '')).replace(/^[\s@|\-]+|[\s@|\-]+$/g, '');
  if (name && name.indexOf('@') === -1) return name;

  const signature = firstMatch_(body, [
    /(?:^|\n)(?:Your |The )?([A-Z][^\n.!?]{1,50}?) (?:Global )?(?:Talent Acquisition|Recruiting|Recruitment|Hiring|Careers)(?: Team)?\s*(?:\n|$)/,
  ]);
  if (signature) return signature;

  // acme@myworkday.com names the employer before the @, others after it.
  const local = from.address.split('@')[0];
  const generic = /^(no-?reply|do-?not-?reply|careers?|jobs?|notifications?|recruiting|recruitment|talent|hr|info)$/;
  const labels = from.domain.split('.').filter(label => !/^(mail|email|careers?|jobs?|talent|recruitment|com|co|in|org|net|io)$/.test(label));
  const word = isDomain_(from.domain, HIRING_DOMAINS)
    ? (generic.test(local) ? '' : local.replace(/inc$/, ''))
    : labels[labels.length - 1] || '';
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : '';
}

/* ---------- Tracker ---------- */

function sendToTracker_(applications) {
  let problem = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) Utilities.sleep(20000); // a sleeping server needs time to wake up
    try {
      const response = UrlFetchApp.fetch(API_URL + '/api/gmail-sync/applications', {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + SYNC_KEY },
        payload: JSON.stringify({ applications: applications }),
        muteHttpExceptions: true,
      });
      const status = response.getResponseCode();
      if (status === 200) return JSON.parse(response.getContentText());
      problem = 'status ' + status + ': ' + response.getContentText().slice(0, 200);
      if (status === 401) break;
    } catch (error) {
      problem = error.message;
    }
  }
  throw new Error('Your tracker did not accept the applications (' + problem + '). ' +
    'They are kept for the next check. If the key is invalid, create a new one in the tracker.');
}
