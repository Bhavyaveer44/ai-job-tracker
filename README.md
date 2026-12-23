# AI-Powered Job Tracker

Track job applications and use AI tools to tailor resumes, prepare for interviews, and manage application materials.

## Live demo

[ai-job-tracker-dun.vercel.app](https://ai-job-tracker-dun.vercel.app/)

## Features

- Kanban board for tracking applications across Applied, Interview, Offer, and Rejected
- AI extraction of company, role, salary, and skills from a job description
- Resume-to-job skill matching and ATS scoring
- AI-generated cover letters and interview questions
- Resume Agent that analyzes a PDF resume against a job description and iteratively rewrites sections
- Resume Vault for saving resume versions and attaching them to jobs
- Analytics dashboard for application trends and status breakdowns
- JWT authentication and full job-application CRUD
- Job discovery from public ATS boards and aggregators, with user-confirmed application tracking
- Automatic tracking of applications from Gmail confirmation emails, with read-only access
- CSV import with application dates, sources, and duplicate skipping

## Tech stack

- Frontend: React, Vite, React Router
- Backend: Node.js, Express
- Database: PostgreSQL via Supabase
- AI: OpenRouter (`openai/gpt-oss-120b`)
- Deployment: Vercel (frontend) and Render (backend)

## Run locally

### Backend

```sh
cd server
npm install
```

Copy `server/.env.example` to `server/.env` and set:

| Variable | Description |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_KEY` | Server-only Supabase service-role key; never expose it in the frontend |
| `JWT_SECRET` | Secret used to sign application JWTs |
| `OPENROUTER_API_KEY` | API key for AI features |
| `ADZUNA_APP_ID` | Adzuna API application ID used for job discovery |
| `ADZUNA_APP_KEY` | Adzuna API key used for job discovery |
| `PORT` | Optional; defaults to `5000` |

Start the API:

```sh
node index.js
```

### Job discovery API

Before using job discovery, run `server/migrations/create_job_discoveries.sql` in the Supabase SQL Editor.

The authenticated `GET /api/discovery/search` endpoint searches configured Greenhouse, Lever, and Ashby company boards, plus Adzuna when API credentials are configured. It requires a `what` query parameter and accepts optional `where` and `page` parameters. Company boards return all their matches on page 1; later pages contain Adzuna results only. Results are normalized and saved in a per-user discovery inbox. This endpoint does not submit applications.

Connect public company boards using the authenticated `/api/discovery/sources` endpoints. Add a provider (`greenhouse`, `lever`, or `ashby`), the board identifier from the company’s job-board URL (not the full URL), and an optional display name. Searches use each provider’s public postings API and the original listing/application URLs.

Example:

```text
GET /api/discovery/search?what=frontend%20engineer&where=Bengaluru
Authorization: Bearer <application-jwt>
```

Register with Adzuna to obtain API credentials if you want aggregator results. Keep them in `server/.env` or the backend hosting environment; never put them in the frontend. ATS company boards can be connected without API credentials.

The Adzuna connector uses the India endpoint (`in`). A live Adzuna search still needs verification with valid credentials.

In the discovery inbox, save or dismiss listings, open the original application page, and confirm an application after submitting it yourself. Confirmation adds the application to the tracker with its source and original listing link; discovery results alone do not count as applications. Cover-letter drafts are generated only when requested. Your name and skills are stored in this browser, and are sent with the job description to the configured AI service for that draft. Review and edit the result before using it.

The inbox can also be narrowed by company, source, employment type, work arrangement, listing date, and minimum listed salary, then sorted by source order, newest, or salary. These filters apply to listings already loaded in the inbox; source data may omit salary, date, work arrangement, or employment type, so filtering on those fields can hide jobs with missing details.

Run the client-side filter tests from the client directory with `npm test`.

### Track applications from Gmail

Run `server/migrations/create_gmail_sync.sql` in the Supabase SQL Editor (after `create_job_discoveries.sql`), then open **Track from Gmail** on the deployed board and follow the steps. Google cannot reach a tracker running on localhost.

- A Google Apps Script in the user's own account searches for application confirmations, about every 15 minutes. The first run covers the last two years. It is free and needs no Google Cloud project.
- Its Gmail permission is `gmail.readonly`: it cannot send, change, or delete email. Google has no narrower permission for reading only some emails, so the job-only limit is in the script: it searches for confirmations, checks the sender and subject, and opens an email only if both match.
- It sends the company, role, date, source, and Gmail message id. Email text stays in the Google account.
- The sync key can only add applications. The server stores a hash of it, and it can be replaced or turned off from the same screen.
- Confirmations of the same company and role within three days count as one application. Deleted jobs are not added again.

Only applications that send a confirmation email are found. Internshala sends none that name the job, so add those by hand or by CSV. The script and its permissions file are in `client/src/gmailSync`.

### Frontend

In another terminal:

```sh
cd client
npm install
```

Copy `client/.env.example` to `client/.env` and set the backend URL:

```env
VITE_API_URL=http://localhost:5000
```

Start the frontend:

```sh
npm run dev
```
