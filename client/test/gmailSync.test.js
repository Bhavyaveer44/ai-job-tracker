import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Buffer } from 'node:buffer';

const code = readFileSync(new URL('../src/gmailSync/Code.gs', import.meta.url), 'utf8');
const manifest = JSON.parse(
  readFileSync(new URL('../src/gmailSync/appsscript.json', import.meta.url), 'utf8'),
);
const DAY = 24 * 60 * 60 * 1000;
const plain = value => JSON.parse(JSON.stringify(value));

// Runs the real script against a pretend Google account.
function createAccount(emails, { respond = () => 200 } = {}) {
  const log = { opened: [], sent: [], searches: [], triggers: [], lines: [] };
  const properties = {};
  const toPart = email => ({
    headers: [
      { name: 'From', value: email.from },
      { name: 'Subject', value: email.subject },
    ],
    mimeType: 'multipart/alternative',
    parts: ['plain', 'html'].filter(type => email[type]).map(type => ({
      mimeType: `text/${type}`, filename: '', body: { data: [...Buffer.from(email[type])] },
    })),
  });

  const context = vm.createContext({
    console: { log: line => log.lines.push(line) },
    Gmail: { Users: { Messages: {
      list: (_, { q }) => {
        log.searches.push(q);
        const since = Number(q.match(/after:(\d+)/)[1]) * 1000;
        // Returns everything recent, so the script's own checks do the filtering.
        return { messages: emails.filter(e => e.date >= since).map(e => ({ id: e.id })) };
      },
      get: (_, id, { format }) => {
        const email = emails.find(e => e.id === id);
        if (format === 'full') log.opened.push(id);
        const part = toPart(email);
        if (format === 'metadata') delete part.parts;
        return { internalDate: String(email.date), payload: part };
      },
    } } },
    Utilities: {
      newBlob: bytes => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') }),
      base64DecodeWebSafe: text => [...Buffer.from(text, 'base64url')],
      sleep: () => {},
    },
    UrlFetchApp: { fetch: (url, options) => {
      const { applications } = JSON.parse(options.payload);
      const status = respond(log.sent.length);
      if (status === 200) log.sent.push(...applications);
      return { getResponseCode: () => status, getContentText: () => '{}' };
    } },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => ({ ...properties }),
      setProperties: values => Object.assign(properties, values),
      setProperty: (name, value) => { properties[name] = value; },
      deleteProperty: (name) => { delete properties[name]; },
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ScriptApp: {
      getProjectTriggers: () => [...log.triggers],
      deleteTrigger: (trigger) => { log.triggers.splice(log.triggers.indexOf(trigger), 1); },
      newTrigger: name => ({ timeBased: () => ({ everyMinutes: () => ({
        create: () => log.triggers.push({ getHandlerFunction: () => name }),
      }) }) }),
    },
  });
  vm.runInContext(code, context);
  return { run: name => vm.runInContext(`${name}()`, context), log, properties, emails };
}

let nextId = 0x1a00000000000000n;
const email = fields => ({ id: (nextId += 1n).toString(16), date: Date.now() - DAY, ...fields });

function detect(fields) {
  const account = createAccount([email(fields)]);
  account.run('checkForApplications');
  const [found] = account.log.sent;
  return found ? [found.company, found.role, found.source] : null;
}

test('reads each platform and employer format', () => {
  const cases = [
    [{
      from: 'LinkedIn <jobs-noreply@linkedin.com>',
      subject: 'Asha, your application was sent to Acme International',
      plain: 'Your application was sent to Acme International\r\n\r\nIntern- AI Engineer\r\nAcme International\r\nMumbai\r\nView job: https://x\r\n\r\nView similar jobs\r\n\r\nData Intern\r\nOther Co',
    }, ['Acme International', 'Intern- AI Engineer', 'LinkedIn']],
    [{
      from: 'Unstop <noreply@emails.unstop.com>',
      subject: 'Your Application for Web Developer Internship at Globex Pvt. Ltd. successfully submitted',
    }, ['Globex Pvt. Ltd.', 'Web Developer Internship', 'Unstop']],
    [{
      from: 'Indeed Apply <indeedapply@indeed.com>',
      subject: 'Indeed Application: AI/ML Intern',
      plain: 'Your application has been submitted. Good luck!',
      html: '<style>p{}</style><div>Application submitted</div><p>AI/ML Intern</p><p>R&amp;D PVT LTD</p><p>- Remote</p><p>The following items were sent to R&amp;D PVT LTD. Good luck!</p>',
    }, ['R&D PVT LTD', 'AI/ML Intern', 'Indeed']],
    [{
      from: 'Wellfound <team@hi.wellfound.com>',
      subject: 'Application to Initech successfully submitted',
      plain: "Your application has been submitted!\n\n If there's a match, we will make an email introduction.\n\n * AI Engineer Intern\n<https://wellfound.com/jobs/1>\n * Initech · Remote",
    }, ['Initech', 'AI Engineer Intern', 'Wellfound']],
    [{
      from: 'globexinc@myworkday.com', subject: 'Thank You for Applying',
      plain: ' Hello,\n\nThank you for your application! We’ve received your information for the position of Software Trainee-1\n\nOur Recruiting Team is reviewing it.\n\nThank you,\n\nGLOBEX Global Talent Acquisition\n\nDo not reply.',
    }, ['GLOBEX', 'Software Trainee-1', 'Company site']],
    [{
      from: 'megamart@myworkday.com', subject: 'Thank you for Applying!',
      plain: 'Hi Asha,\n\nThank you for applying to our (IND) Grad Intern - No Work Experience position. Your application will be reviewed.\n\nThanks again!\nYour Megamart Hiring Team',
    }, ['Megamart', '(IND) Grad Intern - No Work Experience', 'Company site']],
    [{
      from: 'initrock@myworkday.com',
      subject: 'Thank you for applying for Technology-Intern, InitRock at InitRock', plain: 'Hi',
    }, ['InitRock', 'Technology-Intern', 'Company site']],
    [{
      from: 'NorthBankHR <northbankworkday@northbank.com>',
      subject: 'North Bank Careers: Thank you for applying',
      plain: 'Dear Asha,\n\nWe have received your application for the following position:\n\nR-557386 2027 Technology Program Intern\n\nWe appreciate the time',
    }, ['North Bank', '2027 Technology Program Intern', 'Company site']],
    [{
      from: 'Contoso Careers <donotreply@email.careers.contoso.com>',
      subject: 'Thank you for your application!',
      plain: '| ﻿ Hi Asha, Thank you for taking the time to submit your application for Technology Consulting INTERN (Job number: 200046593). We’re glad you’re interested in a career at Contoso.',
    }, ['Contoso', 'Technology Consulting INTERN', 'Company site']],
    [{
      from: 'Careers Fabrikam <careers@talent.fabrikam.com>',
      subject: 'Asha, we have received your application',
      plain: 'Hello Asha,\n\nThank you for your application for the Software Engineer Intern role and for your interest in\njoining our team.',
    }, ['Fabrikam', 'Software Engineer Intern', 'Company site']],
    [{
      from: 'Umbra Careers <careers@recruitment.umbra.com>',
      subject: 'Thank you for applying to Campus Internship | Software Engineering | 2027 - 26011852', plain: 'Hello',
    }, ['Umbra', 'Campus Internship | Software Engineering | 2027', 'Company site']],
    [{
      from: 'Hooli <no-reply@hire.lever.co>',
      subject: 'Your application is in good hands @ Hooli, Asha',
      plain: 'Hi Asha,\n\nThank you for taking the time to apply for the AI Implementation Intern position at Hooli.',
    }, ['Hooli', 'AI Implementation Intern', 'Company site']],
    [{
      from: 'BrainCo <notification@smartrecruiters.com>', subject: 'Thank you for applying to BrainCo',
      plain: 'Dear Asha,\n\nCongratulations on taking the first step to build a career with BrainCo as a AI Intern .',
    }, ['BrainCo', 'AI Intern', 'Company site']],
    [{
      from: 'cloudforce@myworkday.com',
      subject: 'Great News! We’ve Received Your Application for the Summer 2027 Intern - Software Engineer Position',
      plain: 'Hi Asha,\n\nYou have officially applied.',
    }, ['Cloudforce', 'Summer 2027 Intern - Software Engineer', 'Company site']],
    [{
      from: 'Vandelay Recruiting <VRecruiting@oracle.com>', subject: 'Thank You for Applying to Vandelay',
      plain: 'Hi Asha,\n\nThank you for your application. A member of our recruiting team will reach out.',
    }, ['Vandelay', '', 'Company site']],
  ];
  for (const [fields, expected] of cases) {
    assert.deepEqual(detect(fields), expected, fields.subject);
  }
});

test('ignores adverts, alerts, competitions and applications that are not jobs', () => {
  const ignored = [
    ['Internshala <student@updates.internshala.com>', 'Update: AI Internships are here | Confirm your application'],
    ['Internshala <student@internshala.com>', 'Regarding Your Application for AI Internship at Acme'],
    ['Interview Call <noreply@hiring.talentsjobs.in>', 'Your Application has been shortlisted - Final Call'],
    ['HR TEAM <info@foundjobs.in>', 'Thank you for applying to Acme'],
    ['Glassdoor <noreply@glassdoor.com>', 'Application Developer and 9 more jobs'],
    ['Unstop <noreply@emails.unstop.com>', 'Registered successfully for Code Sprint'],
    ['Unstop <updates@unstop.events>', 'Your application has been accepted for the role of Developer'],
    ['Acme <no-reply@acme.com>', 'Update on your application for Software Engineer role at Acme'],
    ['My Bank <alerts@mybank.com>', 'Thank you for applying for a credit card'],
    ['My Bank <careers@mybank.com>', 'We have received your application for a home loan'],
    ['Visa Centre <info@visas.gov>', 'Thanks for applying for your visa'],
    ['State University <admissions@state.edu>', 'Thank you for applying to State University'],
    ['Friend <friend@example.com>', 'Lunch tomorrow?'],
  ];
  const account = createAccount(ignored.map(([from, subject]) => email({ from, subject, plain: 'private' })));
  account.run('checkForApplications');
  assert.deepEqual(account.log.sent, []);
  assert.deepEqual(account.log.opened, [], 'none of these emails may be opened');
});

test('uses only the subject for senders it does not recognise', () => {
  const account = createAccount([email({
    from: 'noreply@hooli.com', subject: 'Thanks for applying to Hooli', plain: 'private text',
  })]);
  account.run('checkForApplications');
  assert.equal(account.log.sent[0].company, 'Hooli');
  assert.deepEqual(account.log.opened, []);
});

test('sends no email text, only the agreed fields', () => {
  const account = createAccount([email({
    from: 'LinkedIn <jobs-noreply@linkedin.com>', subject: 'Asha, your application was sent to Acme',
    plain: 'Your application was sent to Acme\n\nAI Intern\nAcme\nprivate text',
  })]);
  account.run('checkForApplications');
  assert.deepEqual(Object.keys(account.log.sent[0]).sort(),
    ['appliedAt', 'company', 'messageId', 'role', 'source']);
  assert.ok(!JSON.stringify(account.log.sent).includes('private'));
});

const unstop = (company, date) => email({
  from: 'noreply@emails.unstop.com', date,
  subject: `Your Application for Intern at ${company} successfully submitted`,
});

test('imports two years once, then sends only new applications', () => {
  const account = createAccount([
    unstop('Old', Date.now() - 600 * DAY), unstop('TooOld', Date.now() - 800 * DAY),
  ]);
  account.run('checkForApplications');
  account.run('checkForApplications');
  assert.deepEqual(account.log.sent.map(a => a.company), ['Old']);

  account.emails.push(unstop('New', Date.now()));
  account.run('checkForApplications');
  account.run('checkForApplications');
  assert.deepEqual(account.log.sent.map(a => a.company), ['Old', 'New']);
  assert.equal(Object.keys(account.properties).filter(k => k.startsWith('seen_')).length, 1);
});

test('keeps applications for the next check when the tracker is down', () => {
  let status = 500;
  const account = createAccount([unstop('Acme', Date.now())], { respond: () => status });
  assert.throws(() => account.run('checkForApplications'), /did not accept/);
  status = 200;
  account.run('checkForApplications');
  assert.deepEqual(account.log.sent.map(a => a.company), ['Acme']);
});

test('preview sends nothing; start checks the key and never doubles its timer', () => {
  const account = createAccount([unstop('Acme', Date.now())]);
  account.run('previewApplications');
  assert.deepEqual(account.log.sent, []);
  assert.match(account.log.lines[0], /Acme/);

  account.run('startTracking');
  account.run('startTracking');
  assert.equal(account.log.triggers.length, 1);
  assert.equal(account.log.sent.length, 1);

  const wrongKey = createAccount([], { respond: () => 401 });
  assert.throws(() => wrongKey.run('startTracking'), /status 401/);
  assert.equal(wrongKey.log.triggers.length, 0);
});

test('asks Google for read-only Gmail access and nothing wider', () => {
  const gmailScopes = manifest.oauthScopes.filter(scope => /mail/.test(scope));
  assert.deepEqual(gmailScopes, ['https://www.googleapis.com/auth/gmail.readonly']);
  assert.ok(!/GmailApp|MailApp/.test(code), 'these helpers need full mailbox access');
  assert.equal(plain(manifest).dependencies.enabledAdvancedServices[0].serviceId, 'gmail');
});
