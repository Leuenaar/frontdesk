# Frontdesk

An AI front desk for home-service businesses (aircon, plumbing, renovation and similar trades). It sits on the business's website as a small chat, works out the price of a job from the business's own price list, books the visit, and sends the job card to the owner's WhatsApp, Telegram, email or CRM. It answers questions only from the business's own pages, says plainly when it does not know, and shows safety steps first when a visitor describes danger (sparks, gas, a burst pipe).

One engine runs any number of businesses. Each business is one folder: `tenants/<slug>/tenant.json` (services, prices, surcharges, hours, languages, colours) plus a few Markdown pages (`tenants/<slug>/knowledge/*.md`).

Built by Leuenaar (Harva Heru, Leuenaar Labs) with AI-directed development: I designed the system and its rules, directed AI tools to write the code, and tested every flow.

## The problem

A small trade business gets most of its enquiries in the evening, when the owner is on a job or asleep. The same questions come in again and again: how much for 3 units, can you come on Saturday, do you cover my area. Every unanswered message is a customer who books someone else. Generic chatbots make it worse: they guess prices, invent policies, and hand the owner a vague transcript instead of a job.

Frontdesk answers those questions with the business's real prices and pages, turns the conversation into a booking request, and sends the owner a job card they can act on in the morning.

## Demo

> Demo video or GIF goes here: `docs/media/demo.gif` (a visitor getting a price and booking a visit).

| Widget on a demo site | Owner dashboard |
|---|---|
| `docs/media/widget.png` | `docs/media/dashboard.png` |

Run it locally (below) to try all three demo businesses; no API key is needed for the button flows.

## What a visitor gets

- **Buttons first.** "Something's not working", "Get a price", "Ask a question". No typing needed; typing works too.
- **The likely cause, in the business's words.** Each problem lists what it usually means and the services that fix it, best match first.
- **An itemised estimate.** Units and quantity tiers, weekend, evening, same-day and area surcharges, minimum charges, GST included or added. Each surcharge is shown on the option before it is chosen ("This weekend +S$20").
- **A booking in one form.** Name, mobile, WhatsApp or call, a consent tick. A reference number, "what happens next", and a ready WhatsApp message to the business.
- **Five languages.** English, 中文, Bahasa Melayu, தமிழ், Bahasa Indonesia for every fixed text; AI answers follow the visitor's language.
- **Honesty.** The assistant says it is an AI, answers link to their source, and "I don't have that" comes with a one-tap WhatsApp handoff.

## What the owner gets

- Job cards on WhatsApp (customer sends it), Telegram, email, or a signed webhook (n8n, Zapier, HubSpot).
- A dashboard at `/admin?tenant=<slug>`: requests today, this week, estimated value, how many came in after hours, status per job, a 14-day chart, services, languages, and **the questions the website could not answer**.

## How it works

```
Visitor taps a button ──► server applies the choice (code only, free, instant) ──► next question or estimate
Visitor types a message ─► 1. danger words? ──► safety card (fixed text, no AI)
                           2. AI reads the message: language, intent, service, units, day
                           3. code decides:
                                price / book / problem ─► fills the booking, asks the next missing step
                                question ─► search the business's pages ─► AI answers from those pages only
                                            ─► server keeps only real source ids ─► answer + sources
                                            ─► nothing found ─► "I don't have that" + WhatsApp + logged (masked)
                                danger ─► safety card (fixed text), also when it is worded as a question
                                person ─► WhatsApp with the conversation summary
```

**The AI understands, the code decides.** The model never works out a price, a booking step, a surcharge or a safety instruction. Prices come from `packages/core/src/pricing.ts`, which reads the config and counts in cents. The price list the AI reads for questions is generated from the same config. When a visitor asks for a price in words, the AI copies the amount from that list, and the server does not check the copied number yet.

### Repository

| Path | What it is |
|---|---|
| `packages/core` | Browser-safe logic shared by server and widget: config schema, price engine, booking flow, opening hours, summaries, texts in 5 languages |
| `packages/embed` | Multilingual embedding model (multilingual-e5-small, 384 dimensions) for search |
| `apps/server` | Express server: chat, bookings, notifications, dashboard API, knowledge search, limits, stores |
| `apps/web` | The widget (`widget.js`, Preact in a Shadow DOM), the product page, the demo business sites and the dashboard |
| `tenants/` | One folder per business. Three demo businesses under the Leuenaar Labs name (example prices, policies and placeholder contact numbers): Leuenaar Labs Aircon, Leuenaar Labs Plumbing, Leuenaar Labs Renovation |
| `skills/` | An agent skill that builds a business folder from a price list and web pages |
| `db/migrations` | Optional Supabase tables when `STORE=supabase` |
| `deploy/` | systemd unit and nginx site for a VPS (guide in `docs/DEPLOY.md`) |
| `docs/` | Deploy guide and media for this README |

## Tools and models

- **Language understanding and answers:** Anthropic Claude (`claude-haiku-5-5` by default, `ANTHROPIC_MODEL` to change), called with plain `fetch`. Two small calls per typed question at most; button taps call no model.
- **Search:** multilingual-e5-small (quantized, runs on the server's CPU) plus keyword scoring, merged with reciprocal rank fusion. The index lives in memory and is cached on disk; no vector database.
- **Server:** Node.js 20+, TypeScript, Express, zod.
- **Widget and pages:** Preact, Vite. The widget is one script (about 30 KB gzipped) and renders in a Shadow DOM so it never clashes with the host site.
- **Storage:** JSON-lines files (default) or Supabase (PostgREST).
- **Notifications:** Telegram Bot API, SMTP (nodemailer), HMAC-signed webhooks.

Without an Anthropic key the server runs in **mock mode**: buttons, prices, bookings, notifications and the dashboard work fully; typed messages are understood by keywords and answered by quoting the best matching FAQ section.

## Run it locally

Needs Node.js 20 or later.

```bash
npm install            # in a network without full internet: npm install --ignore-scripts
npm run build          # widget + pages into apps/web/dist
cp .env.example .env   # optional: add ANTHROPIC_API_KEY
npm start              # http://127.0.0.1:3002
```

- `/` product page with a live demo, `/demo/aircon` (and `plumbing`, `renovation`) demo business sites, `/admin?tenant=aircon` dashboard.
- `npm run dev` runs the server and the Vite dev server (pages on http://127.0.0.1:5174 with `/api` proxied).

The first start downloads the embedding model (about 118 MB) into `data/models`.

## Commands

| Command | What it does |
|---|---|
| `npm run tenant:check -- aircon` | Checks a business config and prints prices, knowledge size and which notifications are ready |
| `npm run ask -- aircon "How much for 3 units?"` | One message through the real pipeline, printed in the terminal |
| `npm run jobs -- aircon` | Latest bookings and unanswered questions (unmasked) |
| `npm run purge` | Deletes bookings and logs older than each business's `retentionDays` (also runs every 6 hours) |
| `npm run knowledge:build` | Builds and caches search vectors before a restart |
| `npm run typecheck`, `npm test` | Type check and tests |

## Add a business

1. Copy `tenants/aircon` to `tenants/<new-slug>` and set `"slug"` to the folder name.
2. Edit `tenant.json`: name, colours, contact (the demo folders use placeholder numbers, so set the real WhatsApp number here), hours, services and prices, problems, surcharges, areas, languages, `allowedOrigins` (the business's website), and the names of its secret settings (`admin.tokenEnv`, `notify.*`). Set `"demo": false`.
3. Write `knowledge/*.md`: one `##` heading per question or topic. Set `url:` in the frontmatter to the matching page on the business's site.
4. Add the secrets to `.env`, run `npm run tenant:check -- <slug>`, restart.
5. On the business's site: `<script src="https://<your-frontdesk-domain>/widget.js" data-tenant="<slug>" defer></script>`.

## Agent skill

`skills/ai-front-desk-builder` is a free skill for Claude and other agents that read `SKILL.md` files. It turns a price list and a few web pages into a business folder for this engine, then tests the quotes against prices worked out by hand.

1. Copy `skills/ai-front-desk-builder` to `~/.claude/skills/`, or to your agent's own skills folder.
2. Give the agent the price list and the FAQ, and ask it to build a front desk bot.

The agent lists conflicting and missing prices and asks about them before it builds. Test results and known limits are in the skill's `SKILL.md`.

## Environment variables

Copy `.env.example` to `.env`. Every variable is optional; the defaults run a local demo in mock mode.

| Variable | Default | What it does |
|---|---|---|
| `PORT`, `HOST` | `3002`, `127.0.0.1` | Where the server listens |
| `TRUST_PROXY` | `0` | Set to `1` behind nginx so limits see the real visitor address |
| `PUBLIC_URL` | empty | Public address, used for the dashboard link in owner notifications |
| `TENANTS_DIR`, `WEB_DIST` | `tenants`, `apps/web/dist` | Where business configs and the built pages live |
| `FRONTDESK_ENV` | `.env` in the repo root | Load settings from another file (set in the shell or systemd) |
| `ANTHROPIC_API_KEY` | empty | Claude API key. Empty means mock mode |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Model for understanding and answers |
| `ANTHROPIC_EFFORT`, `ANTHROPIC_ROUTER_EFFORT` | `low` | Effort for answers and for reading the message |
| `STORE` | `file` | `file`, `supabase` or `memory` |
| `DATA_DIR` | `data` | Folder for bookings, logs and caches when `STORE=file` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | empty | Needed when `STORE=supabase` (service_role key, server only) |
| `EMBEDDINGS` | `e5` | `e5` (real model) or `fake` (tests only) |
| `MODEL_CACHE_DIR` | `data/models` | Where the embedding model is cached |
| `RATE_LIMIT_PER_10_MIN`, `RATE_LIMIT_PER_DAY` | `20`, `150` | Typed messages per visitor address |
| `ACTIONS_PER_10_MIN` | `200` | Button taps per visitor address |
| `DAILY_TOKEN_BUDGET` | `3000000` | AI tokens per business per day |
| `MAX_CONCURRENT_CHATS` | `8` | AI calls running at once |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | empty, `587` | Email notifications |
| `<SLUG>_ADMIN_TOKEN` | empty | Dashboard key for a business (12+ characters) |
| `<SLUG>_TELEGRAM_BOT_TOKEN`, `<SLUG>_TELEGRAM_CHAT_ID` | empty | Telegram job cards |
| `<SLUG>_NOTIFY_EMAIL` | empty | Email address for job cards |
| `<SLUG>_WEBHOOK_URL`, `<SLUG>_WEBHOOK_SECRET` | empty | Signed webhook (n8n, Zapier, HubSpot) |

The per-business names are not fixed: each `tenant.json` names its own variables under `notify` and `admin`, and the config never holds the values.

## Deploy

`docs/DEPLOY.md` walks through a VPS setup with systemd and nginx (`deploy/`). Supabase storage is described in `db/migrations/README.md`.

## Privacy and limits

- A booking stores only what the job needs, after a consent tick. Bookings and logs are deleted after `retentionDays` (demo businesses: 1 day). Logged questions are masked (emails, phone numbers, long numbers) and carry no IP address.
- Per-visitor and per-business limits, a daily token budget and a concurrency cap protect the AI bill. Button taps have their own, much higher limit; safety messages are never blocked.
- Secrets live only in `.env`; configs name the variables, never the values. The public config endpoint never returns notification or dashboard settings.
- Real businesses need a dashboard key; demo dashboards are open with contact details masked.

## Honest limits

- The interface texts in 中文, Bahasa Melayu, தமிழ் and Bahasa Indonesia were written with AI help and have not been checked by native speakers.
- The three demo businesses use the Leuenaar Labs name; their prices and policies are examples, and their booking requests reach no technician. Emergency numbers (995, PUB, gas emergency line) were checked against public Singapore sources in October 2026; check them again before a real launch.
- On 30 December 2026 the chat logic ran against the live Claude API (Claude Haiku 5.5) with 330 messages for a made-up electrician, three times each. It showed the safety card for 59 of 60 danger messages in every run and raised 3 false alarms in 240 ordinary replies. In 180 replies to price questions, no amount came from outside the price list.
- Those 60 danger messages were kept out of the phrase list, but the engine and the AI's instructions were improved after one of them failed. Before that change the bot caught 54 of the 60 in every run. Expect more misses on messages nobody has tuned for.
- That test missed one danger message in every run: a shock mentioned inside a price question. It ran in a browser, without the HTTP server. The HTTP server is tested end to end with a scripted stand-in model.
- Search vectors in the tests come from a fake embedder; real ranking quality depends on the e5 model on the server.
- One server process keeps limits in memory (they reset on restart). For more than a handful of businesses, move to Supabase storage and add monitoring.

## License

MIT, see `LICENSE`.
