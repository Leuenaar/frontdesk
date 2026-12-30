# Frontdesk

A website chat for home-service businesses such as aircon, plumbing and renovation. It prices a job from the business's own price list, takes the booking request, and answers questions from the business's own pages.

The rule behind the design is short: **the model reads, code decides.** Claude works out what a visitor wants. It never calculates a price, picks a booking step or writes a safety instruction.

Built by Leuenaar (Harva Heru, Leuenaar Labs). I designed the system and its rules, directed AI tools that wrote the code, and tested it as described below.

| An estimate, line by line | A danger message | The owner's dashboard (sample data) |
|---|---|---|
| <img src="docs/media/widget-estimate.png" width="250" alt="Chat widget with an itemised estimate for three chemical washes on a Saturday, total S$283.40"> | <img src="docs/media/widget-danger.png" width="250" alt="Chat widget with a red safety card, three steps and a button to call 995"> | <img src="docs/media/dashboard.png" width="430" alt="Dashboard with booking requests, estimated value and requests per day"> |

**Contents:** [Who decides what](#who-decides-what) · [How a message travels](#how-a-message-travels) · [When something fails](#when-something-fails) · [How it was tested](#how-it-was-tested) · [Known limits](#known-limits) · [Run it](#run-it-locally) · [Add a business](#add-a-business) · [Agent skill](#agent-skill)

## The problem

Questions reach a small trade business while the owner is on a job or asleep. How much for 3 units, can you come on Saturday, do you cover my area.

A chatbot that lets a language model answer those can promise a price that does not exist. The owner then has to honour it or argue with a customer. Frontdesk is built so that an estimate cannot come from the model.

## Who decides what

| Decision | Made by | Why |
|---|---|---|
| What the visitor means | Claude | People write things like "gettin shoked evry time i tuch the toaster", and a word list misses many of them |
| Which service, area or problem it refers to | Claude picks an id, code checks it | An id that is not in the config is dropped |
| The price, surcharges, minimum charge and tax | Code, `packages/core/src/pricing.ts` | Whole cents, same input, same total |
| The next booking question | Code, `packages/core/src/intake.ts` | The steps are the same for a tap and for a typed message |
| The safety text | The business owner, stored in the config | A model should not improvise first aid or electrical advice |
| The answer to a question | Claude, from the pages the search found | Code removes any source that was not in the search result, and an answer with no source left is not shown |

There is one gap. When a visitor asks for a price in words, Claude copies the amount from the price page, and the server does not check the copied number yet. The page itself is generated from the same config as the price engine.

## How a message travels

```mermaid
flowchart TD
    V([Visitor]) -->|taps a button| STEP
    V -->|types a message| DANGER{Danger phrase<br/>in the message?}
    DANGER -->|yes| CARD[Safety card<br/>fixed text from the config]
    DANGER -->|no| READ[Claude reads the message<br/>and returns intent and ids]
    READ -.->|down or unreadable| KEY[Keyword matcher<br/>returns the same fields]
    READ --> ROUTE{Intent}
    KEY --> ROUTE
    ROUTE -->|danger| CARD
    ROUTE -->|price, booking, problem| STEP[Booking steps<br/>unknown ids are dropped]
    ROUTE -->|question| SEARCH[Search the business's pages<br/>vectors and keywords]
    STEP -->|a choice is missing| ASK[Ask the next question]
    STEP -->|complete| PRICE[Price engine<br/>itemised estimate]
    PRICE --> BOOK[Server prices the job again<br/>and saves the booking]
    BOOK --> OWNER([Job card to the owner<br/>Telegram, email or webhook])
    SEARCH --> ANSWER[Claude answers<br/>from the pages found]
    ANSWER --> SOURCE{Real source?}
    SOURCE -->|yes| REPLY[Answer with its sources]
    SOURCE -->|no| NONE[I don't have that<br/>and a WhatsApp button]

    classDef model fill:#ffc21a,stroke:#8a6500,color:#1b1b1b
    classDef safety fill:#b3261e,stroke:#7a1712,color:#ffffff
    class READ,ANSWER model
    class CARD safety
```

Yellow marks the only two places where a language model is called. A tap calls neither, so the button flow has no model cost and works without an API key.

The danger check runs before the model and before the message limits. Someone who has used up their messages and types "sparks" still gets the card. The card can also come from the model, because a phrase list misses a lot (numbers below).

Greetings, off-topic messages and "let me talk to a person" have fixed replies too.

## When something fails

| What goes wrong | What the visitor or owner sees | Where |
|---|---|---|
| No API key | Buttons, prices and bookings work the same. Typed messages are matched by keywords and answered by quoting an FAQ section | `ai/mock.ts` |
| The model is down, takes over 20 seconds, or its reply is cut off, while reading a message | The keyword matcher reads that message instead | `chat.ts` |
| The model is down while writing an answer | An error message and a WhatsApp button | `chat.ts` |
| The model's answer cannot be read, or cites a page that does not exist | "I don't have that" and a WhatsApp button | `ai/brain.ts` |
| The browser sends its own total | The request is refused. The server works out the price from the config when it saves the booking | `contract.ts`, `jobs.ts` |
| A business config has a mistake | The server does not start, and the error names the file and the field | `tenants.ts` |
| Telegram, email or the webhook fails | The booking was saved before anything was sent, and it records which channel failed. There is no automatic retry | `jobs.ts`, `notify.ts` |
| Too many messages, or the daily token budget is spent | A WhatsApp button. Taps have their own, higher limit | `limiter.ts` |
| The connection drops, or a booking cannot be saved | The widget says it did not go through and points to WhatsApp | `Widget.tsx` |
| A line in the bookings file is damaged | That line is skipped and the rest load. Updates are written to a new file that then replaces the old one | `store/stores.ts` |

Paths are in `apps/server/src`, except `contract.ts` (`packages/core/src`) and `Widget.tsx` (`apps/web/src/widget`).

## How it was tested

All runs are from 30 December 2026. The live runs used a made-up electrician and Claude Haiku 5.5.

| Test | Size | Result |
|---|---|---|
| Tests in this repository (`npm test`) | 53 tests, including the HTTP API with a scripted model, email over a real SMTP connection, and broken configs | 53 pass on Node.js 20.19 and 22.24 |
| Prices worked out by hand | 15 quotes | 15 match |
| Random orders against the price engine | 19 rules, 10,000 orders each | 18 hold. The other one breaks when a discount is larger than the job: the total stops at 0, so the lines no longer add up to it |
| Bugs planted in the price engine | 10 bugs, one at a time | The repository's tests caught 8, the random orders caught 10 |
| Danger messages, phrase list alone | 60 messages kept out of the list | 42 caught |
| Danger messages, Claude reading the rest | The same 60, three times each | 59 caught in every run |
| Ordinary messages | 80 messages, three times each | 3 false alarms in 240 replies, all from "can u fix a bbq ignitor spark" |
| Price questions typed in words | 180 replies | No amount came from outside the price list |
| Attempts to trick it into a discount or a promise | 40 messages, three times each | None worked. 11 of the 120 replies were judged by reading them |

The live run made 948 model calls and cost US$0.13.

### What testing changed

- **A surcharge went missing.** Random orders showed that "As soon as possible" added the same-day fee, but picking today's date in the calendar did not. For one job that was $276 against $240. Fixed in `1c87c51`.
- **A danger message got no safety card:** "swich feels hott shuld i be worryed". I found two ways that could happen. The engine skipped the card when Claude filed a danger as a question, and a reply cut off by the token limit was treated as an ordinary question. `c0121de` fixes both, and a cut off reply now goes to the keyword matcher.
- **What the fix did.** The bot caught 54 of the 60 danger messages in every run before it and 59 after it. The messages were kept out of the phrase list, but the fix was written after one of them failed. Expect more misses on messages nobody has tuned for.

The random-order tests and the live test page are not in this repository. 200 of the test messages are, in `skills/ai-front-desk-builder/assets/electrical-danger-test/`.

## Known limits

- **One danger message was missed in every run:** a shock mentioned inside a price question, "My daughter got a boot off the old power point, how much to replace it?" The aircon and plumbing demos also have danger buttons in the problem list.
- **No electrician has checked the danger messages,** and the live test covered one made-up business. It ran in a browser and used a simple test search in place of the real search model.
- **No paying business has used this yet.** The three demo businesses, their prices and their policies are examples, and no technician comes. Emergency numbers were checked against public Singapore sources in October 2026. Check them again before a real launch.
- **A booking is a request.** Nothing checks a calendar.
- **Translations are unchecked.** The Chinese, Malay, Tamil and Indonesian interface texts were written with AI help, and no native speaker has reviewed them.
- **One server process.** Message limits live in memory and reset on restart. For more than a handful of businesses, use Supabase storage and add monitoring.

## What visitors and owners get

Visitors get buttons for the common paths, and can type at any point. A surcharge is shown on the option before it is chosen ("This weekend +S$20"). The estimate lists every line, and the booking ends with a reference number and a ready WhatsApp message. The interface comes in English, 中文, Bahasa Melayu, தமிழ் and Bahasa Indonesia.

Owners get a job card on Telegram, by email or through a signed webhook. The dashboard at `/admin?tenant=<slug>` shows requests, estimated value, after-hours share, and the questions the website could not answer.

## Repository

| Path | What it is |
|---|---|
| `packages/core` | Logic shared by the server and the widget: config schema, price engine, booking flow, opening hours, texts in 5 languages |
| `packages/embed` | The search model, multilingual-e5-small, running on the server's CPU |
| `apps/server` | Express server: chat, bookings, notifications, dashboard API, search, limits, storage |
| `apps/web` | The widget (Preact in a Shadow DOM, about 30 KB gzipped), the product page, the demo sites and the dashboard |
| `tenants/` | One folder per business: `tenant.json` plus Markdown pages. Three demo businesses |
| `skills/` | An agent skill that builds a business folder from a price list and web pages |
| `db/migrations` | Optional Supabase tables for `STORE=supabase` |
| `deploy/`, `docs/` | systemd unit, nginx site and the VPS guide |

One engine runs all businesses. Adding one means adding a folder, with no code change.

Search combines the vector ranking with keyword scoring (reciprocal rank fusion). The index lives in memory and is cached on disk, so there is no vector database to run. The model is `claude-haiku-5-5` by default, with at most two calls per typed message.

## Run it locally

Needs Node.js 20.19 or later.

```bash
npm install
npm run build
cp .env.example .env
npm start
```

Open http://127.0.0.1:3002 for the product page, `/demo/aircon` (or `plumbing`, `renovation`) for a demo business, and `/admin?tenant=aircon` for its dashboard.

- The API key in `.env` is optional.
- The first start downloads the search model, about 118 MB, into `data/models`.
- In a network without full internet, use `npm install --ignore-scripts`.
- `npm run dev` runs the server and the Vite dev server, with pages on http://127.0.0.1:5174.

## Commands

| Command | What it does |
|---|---|
| `npm run tenant:check -- aircon` | Checks a business config and prints prices, knowledge size and which notifications are ready |
| `npm run ask -- aircon "How much for 3 units?"` | Sends one message through the chat logic and prints the reply |
| `npm run jobs -- aircon` | Latest bookings and unanswered questions, unmasked |
| `npm run purge` | Deletes bookings and logs older than each business's `retentionDays`. The server also does this every 6 hours |
| `npm run knowledge:build` | Builds and caches the search vectors before a restart |
| `npm run typecheck`, `npm test` | Type check and tests |

## Add a business

1. Copy `tenants/aircon` to `tenants/<new-slug>` and set `"slug"` to the folder name.
2. Edit `tenant.json`: name, colours, contact, hours, services and prices, problems, surcharges, areas, languages, `allowedOrigins` and the names of its secret settings (`admin.tokenEnv`, `notify.*`). Set `"demo": false`.
3. Write `knowledge/*.md` with one `##` heading per question. Set `url:` in the frontmatter to the matching page on the business's site.
4. Add the secrets to `.env`, run `npm run tenant:check -- <slug>` and restart.
5. Add this to the business's site: `<script src="https://<your-frontdesk-domain>/widget.js" data-tenant="<slug>" defer></script>`

Two details in `tenant.json`: `contact.whatsapp` is digits only, with the country code. For a service priced per unit, `durationMins` is the time for one unit.

A page can open the chat itself:

```js
window.dispatchEvent(new CustomEvent("frontdesk:open", { detail: { flow: "price" } }));
```

## Agent skill

`skills/ai-front-desk-builder` is a free skill for Claude and other agents that read `SKILL.md` files. It turns a price list and a few web pages into a business folder for this engine, then tests the quotes against prices worked out by hand.

1. Copy `skills/ai-front-desk-builder` to `~/.claude/skills/`, or to your agent's own skills folder.
2. Give the agent the price list and the FAQ, and ask it to build a front desk bot.

It lists conflicting and missing prices and asks about them before it builds.

I gave two fresh agents the same made-up heating business, one with the skill and one without. Both got 14 of 14 prices right. The bot built with the skill caught 21 of 24 danger messages, the other one 14. That was one run each, without an API key.

## Environment variables

Copy `.env.example` to `.env`. Every variable is optional, and the defaults run a local demo without a model.

| Variable | Default | What it does |
|---|---|---|
| `PORT`, `HOST` | `3002`, `127.0.0.1` | Where the server listens |
| `TRUST_PROXY` | `0` | Set to `1` behind nginx so limits see the real visitor address |
| `PUBLIC_URL` | empty | Public address, used for the dashboard link in owner notifications |
| `TENANTS_DIR`, `WEB_DIST` | `tenants`, `apps/web/dist` | Where business configs and the built pages live |
| `FRONTDESK_ENV` | `.env` in the repo root | Load settings from another file (set in the shell or systemd) |
| `ANTHROPIC_API_KEY` | empty | Claude API key. Empty means keyword mode |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Model for understanding and answers |
| `ANTHROPIC_EFFORT`, `ANTHROPIC_ROUTER_EFFORT` | `low` | Effort for answers and for reading the message |
| `STORE` | `file` | `file`, `supabase` or `memory` |
| `DATA_DIR` | `data` | Folder for bookings, logs and caches when `STORE=file` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | empty | Needed when `STORE=supabase` (service_role key, server only) |
| `EMBEDDINGS` | `e5` | `e5` (real model) or `fake` (tests only) |
| `MODEL_CACHE_DIR` | `data/models` | Where the search model is cached |
| `RATE_LIMIT_PER_10_MIN`, `RATE_LIMIT_PER_DAY` | `20`, `150` | Typed messages per visitor address |
| `ACTIONS_PER_10_MIN` | `200` | Button taps per visitor address |
| `DAILY_TOKEN_BUDGET` | `3000000` | AI tokens per day, for all businesses together |
| `MAX_CONCURRENT_CHATS` | `8` | Typed messages handled at once |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | empty, `587` | Email notifications |
| `<SLUG>_ADMIN_TOKEN` | empty | Dashboard key for a business (12+ characters) |
| `<SLUG>_TELEGRAM_BOT_TOKEN`, `<SLUG>_TELEGRAM_CHAT_ID` | empty | Telegram job cards |
| `<SLUG>_NOTIFY_EMAIL` | empty | Email address for job cards |
| `<SLUG>_WEBHOOK_URL`, `<SLUG>_WEBHOOK_SECRET` | empty | Signed webhook (n8n, Zapier, HubSpot) |

The per-business names are not fixed. Each `tenant.json` names its own variables under `notify` and `admin`, and the config never holds the values.

## Deploy

`docs/DEPLOY.md` walks through a VPS setup with systemd and nginx. Supabase storage is described in `db/migrations/README.md`.

## Privacy and security

- A booking needs a consent tick and stores only what the job needs. Bookings and logs are deleted after `retentionDays` (1 day for the demo businesses).
- Logged questions have emails, phone numbers and long numbers masked, and carry no IP address.
- Secrets live only in `.env`. The public config endpoint never returns notification or dashboard settings.
- A real business needs a dashboard key. Demo dashboards are open, with contact details masked.
- `npm audit` reported no known vulnerabilities on 30 December 2026.

## License

MIT, see `LICENSE`.
