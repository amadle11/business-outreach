# Anthony Builds

The app behind the **Business Outreach** stream. A small, mostly hands off outreach app. It finds NJ businesses, puts a finished sample or demo in front of Anthony each week, emails the ones he approves, follows up once, and shows who wrote back. Email is the only way anyone is contacted.

## The flow (there is only one)

1. **Lead search, weekdays.** Two of every three searches look for Systems and Automations leads (distributors, printers, clinics, contractors, property managers), the third for a local business that needs a website. A lead with no email address is **parked**: nothing is built for it and nothing is sent.
2. **The weekly batch, about five.** Two Systems, two Automations, one Site, then whatever is available. Systems and Automations leads get their track's demo with their name on it, which costs nothing. Site leads get a website built, and it has to score 8 out of 10 before Anthony sees it.
3. **Monday, in the chat.** Muse takes the finished ones from the home page (a name and a live link each). Anthony answers approve, redesign or skip, and Muse taps his answers on each lead's page.
4. **Sending.** Approved ones are emailed on weekdays 9 to 5. One follow up goes out by itself. Replies show on the home page and Anthony gets a note.

Two switches in Settings, both off until Anthony turns them on: **Live** (off means no business is emailed) and **Autopilot** (off means the batch is started by hand and approved ones wait). Nothing goes out before January 5, 2027 (`lib/clock.ts`).

**Daily limit** (`lib/limit.ts`): 10 emails a day, 15 from January 5, 20 from January 12, New York time. It covers first emails, follow ups and the Send button, because every email leaves through `lib/mail.ts`, which takes one of the day's places first. Notes to Anthony himself don't count. If the count can't be read, nothing is sent.

**Good site or bad site** (`site_call` on each lead): set by the website check. Having no website counts as bad. It stays empty when the site couldn't be opened. It is a label for now: it doesn't change which email a lead gets.

## Tracks and services

`lib/tracks.ts` has the tracks. A lead can fit more than one; the first one is what its email and link are about. `lib/offer.ts` has the four services, the packages, and the rule that prices stay empty until Anthony types them.

| Service | What exists | What it needs |
| --- | --- | --- |
| Reputation on Autopilot | Replies written from each saved Google review, queued on the lead page, approve or skip. Nothing posts. Demo at `/demo/reviews/` | A client with it switched to Live gets new reviews checked daily |
| Always On Chat | `public/widget/chat.js`, one script tag. Answers only from the words on the page, no AI, says so when it doesn't know | An inbox for the messages people leave |
| Never Miss a Call | The flow and a placeholder (`lib/missed-call.ts`) | A phone provider account, which costs money, so Anthony decides |
| Content Every Month | A flag on the lead | Done by the UGC Studio, a separate app |

## Pages

- `/` Home, the pipeline in six numbers (`lib/home.ts`), each with what changed last: leads found, sites built, passed and waiting to send, emails sent, replies waiting, blocked. Then the two tracks (good site or bad site, for every lead with an address). Under it, the reason for anything blocked, replies, what's waiting and what's sent. It only shows state
- `/leads` and `/leads/<id>`: look things up, services and prices, review replies
- `/settings`: Anthony's info, email wording per track, lead search, sending
- `/p/<slug>`: the sample or demo for one business (by link, not indexed)
- `/demo/systems/`, `/demo/automations/`, `/demo/reviews/`, `/offer/`: plain files in `public/`

## Rules for the wording

Tools that run the business better, not AI added to a website. AI is a choice. No dashes, prices, promised results, made up clients, or where Anthony works. `tests/offer.test.ts` checks these.

## Jobs

Actions, **Scheduled jobs**, Run workflow: `batch` picks the week's batch now, `worker` builds what's queued, `report` prints where everything stands (never an address), `health` opens every page on the live app, `rebuild-held` tries held back samples again, `queue` builds chosen website leads, `check-designs`, `publish-designs` and `score-designs` handle the samples made by hand in `content/samples`, `reset-samples` deletes every built sample but no leads.

## Setup

Hosted on Cloudflare Workers (`wrangler.jsonc`), which deploys `main` by itself. The free plan allows 50 database calls per request and a 3 MB worker. Secrets there: `ADMIN_PASSWORD`, `CRON_SECRET`, `DATABASE_URL`, `DATABASE_AUTH_TOKEN` (Turso), `GOOGLE_PLACES_API_KEY`, `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, `APP_URL`. GitHub needs `APP_URL`, `CRON_SECRET`, `ANTHROPIC_API_KEY`.

Locally: `npm install`, set `ADMIN_PASSWORD`, `npm run dev`. Tests: `npm test`.
