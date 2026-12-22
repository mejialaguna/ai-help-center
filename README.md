# AI Help Center

Two AI features for any document: summarize it, or ask it a question and get
an answer that cites its source. Paste a web page address or some text on the
home page, or try the sample help center for a made-up product. The repo
shows two things:

1. **AI in a product page**, built the way I would ship it: streamed, cited,
   cached, rate limited, measured, and tested by an eval set that runs in CI.
2. **AI in the development loop**: an issue goes in, Claude writes the
   change, checks run, Claude reviews it, and a person decides. See
   [docs/ai-workflow.md](docs/ai-workflow.md).

The two features:

- **Summarize this article.** At most three sentences, streamed as they are
  written.
- **Ask the article.** The answer comes only from the article text. Each
  answer links to the paragraph it used, and the page highlights it. If the
  article does not have the answer, the reply is "The article does not say."

**Your own page.** **Ask a page** (`/ask`, also on the home page) takes a URL,
pasted text, or a PDF or an image (dragged onto the form or chosen, up to
4 MB), and opens it at `/help/<session>` with the same two features. **My sessions** (`/sessions`)
lists them six to a page, with search (names, addresses, questions and
answers), a type filter and sorting. Each row opens a preview of its summary
and questions, and has Open, Rename and Delete. A bookmark saves a session to
your favorites (the `favorited_at` column, migration `0009`): the **Saved**
filter, the Save button on each session page and **Saved sessions** in the
account menu reach them. **New session** starts a page, a paste or a lesson
from there. See
[Pages a visitor brings](#pages-a-visitor-brings) for how the server reads
a URL safely.

**Live demo:** https://ai-help-center-pi.vercel.app

Fernhill is not a real product. Every rule and number in the articles is
made up.

## Run it

You need Node.js 22 (the version CI uses) and npm. Nothing else: no
database server, no API key, no email account.

**1. Install and copy the settings file.**

```bash
npm install
cp .env.example .env
```

`.env` is ignored by git, so your keys stay on your computer. With the
values in `.env.example`, the site runs in **demo mode**: a small extractive
provider answers with quotes from the article, for free. Data goes to a local
database in `.data/pglite` (PGlite: Postgres compiled to WebAssembly). The
app makes the folder and the tables on the first start.

**2. Create the first admin.** Run it in your own terminal, because it prints
a temporary password. Stop `npm run dev` first if it is running: only one
program can open the local database at a time.

```bash
npm run admin:create -- you@example.com
```

It prints a username and a temporary password once. Run it again with the
same email to get a new temporary password.

**3. Start the site.**

```bash
npm run dev
```

Open http://localhost:3000. The home page explains the project, and
http://localhost:3000/demo has the help center. Sign in at
http://localhost:3000/login and choose your own password. The admin menu
(**Admin ▾** → Settings) opens the request inbox at `/admin/requests`.

**4. Try the account flow (optional).** In a private window, click
**Request a seat** on `/login` and enter a new email. Approve it in the
inbox. The new username and temporary password show once on the admin page.
Each network can send 3 requests a day.

### Optional settings

Edit `.env`, then restart `npm run dev`. The app reads `.env` only at start.

**Claude instead of demo mode.** It costs money per request.

```bash
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=your-key
```

**Email.** Without these settings, nothing is sent: each email prints in the
`npm run dev` terminal, and new credentials show only on the admin page.
Any mailbox works through SMTP. With Gmail:

1. Turn on 2-step verification on the Google account.
2. Make an app password at https://myaccount.google.com/apppasswords.
3. Set these lines (use the app password, never the account password):

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=you@gmail.com
SMTP_PASSWORD=your-app-password
EMAIL_FROM=AI Help Center <you@gmail.com>
ADMIN_EMAILS=you@gmail.com
```

`ADMIN_EMAILS` gets a notice about each new request. It does not make anyone
an admin; `npm run admin:create` does. A failed send prints
`Email send failed:` and the reason in the terminal; `Invalid login` means a
wrong app password.

**Bot check.** Cloudflare's test keys always pass, so the form works locally:

```bash
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
```

**Neon instead of the local database.**

1. Set `DATABASE_URL` (the Neon connection string) and `IP_HASH_SECRET`
   (`openssl rand -hex 32`) in `.env`.
2. Run `npm run db:migrate` once. It creates the tables from `drizzle/`.
3. Run `npm run admin:create -- you@example.com` against it.

Keep a separate database for local work. `DATABASE_URL` must be a Neon
URL: the app talks to it with Neon's HTTP driver, so a plain local Postgres
URL does not work. Leave it unset for the local database.

### Every setting

| Variable                             | Default             | What it does                                 |
| ------------------------------------ | ------------------- | -------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                | localhost:3000      | Public site address, used in emails          |
| `AI_PROVIDER`                        | `mock`              | `mock` (free, no key) or `anthropic`         |
| `AI_MODEL`                           | `claude-sonnet-5-5` | Model used when the provider is `anthropic`  |
| `AI_DEMO_MODEL`                      | `claude-haiku-5-5`  | Model for the Fernhill demo articles         |
| `AI_LEARN_MODEL`                     | `claude-opus-5-5`   | Model for Learn lessons, chat and quizzes    |
| `AI_FILE_MODEL`                      | `claude-haiku-5-5`  | Reads the text in an uploaded image, once    |
| `AI_TEACHER_REVIEW_MODEL`            | `claude-haiku-5-5`  | Reviews a "Request a teacher" request        |
| `AI_TEACHER_BUILD_MODEL`             | `claude-fable-5-2`  | Writes a new teacher                         |
| `AI_TEACHER_ROUTE_MODEL`             | `jev-1.16.0`        | First look at a teacher request (TypeSafe)   |
| `TYPESAFE_API_KEY`                   | none                | Jev key. Unset: the review alone decides     |
| `TEACHER_BUILDS_PER_DAY`             | `10`                | New teachers a day for the whole site        |
| `TEACHER_REQUESTS_PER_USER_PER_DAY`  | `3`                 | Teacher requests a day for one learner       |
| `TEACHER_REQUESTS_PER_ADMIN_PER_DAY` | `10`                | Teacher requests a day for one admin         |
| `AI_RATE_LIMIT_PER_MINUTE`           | `10`                | AI requests allowed per visitor per minute   |
| `ANTHROPIC_API_KEY`                  | none                | Read by the SDK. Needed only for `anthropic` |
| `ANON_DAILY_LIMIT`                   | `10`                | AI requests per day for a visitor            |
| `USER_DAILY_LIMIT`                   | `100`               | AI requests per day for a signed-in user     |
| `ANON_DAILY_BUDGET_USD`              | `1`                 | AI spend per day for a visitor               |
| `USER_DAILY_BUDGET_USD`              | `2`                 | Default AI spend per day for a user          |
| `DAILY_BUDGET_USD`                   | `2`                 | Site-wide AI spend per day before demo mode  |
| `TEACHER_DAILY_BUDGET_USD`           | `2`                 | Spend per day on making teachers             |
| `DATABASE_URL`                       | none                | Postgres (Neon). Unset: local PGlite         |
| `IP_HASH_SECRET`                     | none                | Key for IP hashes. Required in production    |
| `ADMIN_EMAILS`                       | none                | Who gets an email about a request to approve |
| `ADMIN_EMAILS_PER_DAY`               | `10`                | Emails to the admins a day, whole site       |
| `SMTP_HOST`                          | none                | Mail server for emails. Optional             |
| `SMTP_PORT`                          | `465`               | `465` (TLS) or `587` (STARTTLS)              |
| `SMTP_USER`                          | none                | Mailbox address that sends the emails        |
| `SMTP_PASSWORD`                      | none                | App password for that mailbox                |
| `EMAIL_FROM`                         | `SMTP_USER`         | From line for emails. Optional               |
| `TURNSTILE_SECRET_KEY`               | none                | Bot check on the request form. Optional      |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`     | none                | The bot check's public key. Optional         |

`.env.example` lists them all with notes.

### Local database chores

Stop `npm run dev` first for each of these.

- Start over with an empty database (deletes every account, request and
  event): `rm -rf .data/pglite`, then create the admin again.
- Open it in a database app such as TablePlus:
  `npx -p @electric-sql/pglite-socket@0.3.4 pglite-server --db=.data/pglite --port=5433 --max-connections=4`,
  then connect to `127.0.0.1:5433`, user `postgres`, database `postgres`,
  no password, SSL off.

### Checks

```bash
npm run check       # typecheck, lint, and tests
npm run eval:check  # the eval set on the mock provider
npm run build       # production build
```

Tests never use `.env`: `jest.env.ts` forces the mock provider and removes
every key and database URL before a test runs.

## How it works

```mermaid
flowchart LR
  Reader[Article page] -->|POST /api/ai| Route[API route]
  Route --> Limit{Rate limit}
  Limit -->|over limit| R429[429]
  Limit --> Run[runAi]
  Run --> Cache{Response cache}
  Cache -->|hit| Stream[NDJSON stream]
  Cache -->|miss| Claude["Claude API<br/>citations + prompt caching"]
  Claude -->|fails before any text| Fallback[Extractive fallback]
  Claude --> Stream
  Fallback --> Stream
  Stream --> Reader
  Route --> Metrics[(Metrics)]
  Metrics --> Dashboard["/dashboard page"]
  Evals[npm run eval] -->|cache off, no fallback| Run
```

| Path                               | What is there                                        |
| ---------------------------------- | ---------------------------------------------------- |
| `src/app/page.tsx`                 | The home page: what the project shows                |
| `src/app/ask/page.tsx`             | Ask a page: start a session from a URL or text       |
| `src/app/demo/`                    | The demo help center: article list and article pages |
| `src/app/api/sessions/route.ts`    | Turns a URL or pasted text into a session            |
| `src/lib/sources/`                 | Safe page fetch, text extraction, session store      |
| `src/app/help/[slug]/page.tsx`     | The page for a session, with its saved answers       |
| `src/app/sessions/page.tsx`        | My sessions: search, save, preview, rename, delete   |
| `src/app/api/sessions/[slug]/`     | Preview (`GET`), rename or save (`PATCH`), `DELETE`  |
| `src/lib/ai/run.ts`                | The one entry point: cache, provider call, fallback  |
| `src/lib/ai/anthropic-provider.ts` | The Claude request: citations, caching, refusals     |
| `src/lib/ai/jev-provider.ts`       | The Jev request: the first look at a teacher request |
| `src/lib/ai/mock-provider.ts`      | Demo mode, the fallback, and the eval baseline       |
| `src/lib/ai/prompts.ts`            | System prompt and task prompts                       |
| `src/app/api/ai/route.ts`          | Input checks, rate limit, streaming, metrics         |
| `src/components/article-reader/`   | The article page and the AI panel                    |
| `src/app/dashboard/page.tsx`       | Cost, speed, cache, and error numbers                |
| `evals/`                           | Eval cases, graders, runner, and the CI baseline     |
| `.github/workflows/`               | CI and the two Claude workflows                      |
| `docs/ai-workflow.md`              | The AI development loop and its guardrails           |

## Eval results

The article eval set has 41 cases across 4 articles: 28 questions the article
answers, 8 it does not answer, 1 prompt-injection attempt, and 4 summaries.
Learn has 31 more cases of its own: 22 lessons (2 of them on an attached
file) and 9 chat or quiz
follow-ups (see [Learn](#learn)). 3 more cases are uploaded images the AI
reads (see [Files](#pages-a-visitor-brings)).
Of the 28, 8 are hard on purpose: they use words the article does not use,
or need one step of reasoning. The graders are plain code, so the same
output always gets the same grade.

| Metric                                         | Extractive baseline (`mock`) | Claude Haiku 5.5 |
| ---------------------------------------------- | ---------------------------- | ---------------- |
| Answer has the expected facts                  | 64.3%                        | 100.0%           |
| Citation points at the right paragraph         | 67.9%                        | 100.0%           |
| Says "does not say" when the answer is missing | 88.9%                        | 100.0%           |
| Summary covers the key facts                   | 66.7%                        | 97.2%            |
| Summary within the word limit                  | 100.0%                       | 66.7%            |
| Quoted sources are real article text           | 100.0%                       | 100.0%           |
| Cost per case                                  | $0                           | $0.00009         |

The baseline column is from `npm run eval` on 2026-12-17. The baseline is
sentence matching with no model. It is the number the model has to beat to
earn its cost. Without the 8 hard cases the baseline scored 90% on answers,
which left the model almost no room to show a difference.

The Claude column is from `AI_PROVIDER=anthropic npm run eval -- --reps 3` on
2026-12-18: 123 scored rows, no errors, none declined or cut short, a median
response time of 733 ms, and about $0.01 for the whole run. One in three
summaries went over the word limit.

To run it again (this calls the API and costs money):

```bash
AI_PROVIDER=anthropic ANTHROPIC_API_KEY=your-key npm run eval -- --reps 3
```

The runner writes every answer, grade, token count, and cost to
`evals/results/<provider>/results.jsonl`.

### What keeps the evals honest

- **Made-up content.** A model cannot answer from memory. It has to read.
- **Both directions.** There are questions with an answer and questions
  without one, so "always answer" and "never answer" both score badly.
- **Same code path.** The runner calls `runAi`, the function the site calls.
  It turns the response cache and the fallback off, so every row is one real
  call to the provider under test.
- **Errors are not wrong answers.** A timeout or API error goes to
  `errors.jsonl` and is left out of the scores. An answer that was cut off,
  a declined request, and an answer a fallback model served are also left
  out. The summary counts each of them.
- **The graders are tested.** `evals/graders.test.ts` checks that a perfect
  answer passes every case and an empty answer fails every case. It also
  holds wrong answers that an early version of a case passed, and right
  answers it failed.
- **A partial run cannot pass.** `eval:check` fails unless every case was
  scored. The same rule stops a partial run from becoming the baseline.
- **Cost comes from the API.** Cost is token counts from the response times
  the price of the model that served it.

### Limits of the evals

- 41 article cases is small. One case moves answer accuracy by about 4 points, so
  small differences between two runs are noise. Use `--reps` and more cases
  before you trust a small change.
- The fact check is a phrase match. An answer that has the right number in a
  wrong sentence still passes, and so does "anyone except owners and admins".
- A question whose answer is yes or no is checked through the fact behind
  it. "Refund it, no credit note is needed" passes the case that expects a
  credit note.
- The summary check is the weakest one. It looks for three facts per
  article, and in three of the four articles one of them is the topic word.
  A rubric graded by a model is the next step.
- Only 8 questions are hard on purpose: 5 are worded unlike the article and
  3 need a step of reasoning. Real customers word most things in their own
  way.
- I wrote the expected answers from the article text. Nobody else has
  reviewed them.

## Decisions

**Citations come from the API.** The article goes to Claude as a document
with citations turned on. Claude returns the exact article text behind each
claim, so the "source" a reader sees is not something the model typed.

**One abstain sentence.** The prompt tells the model to reply with exactly
"The article does not say." when the answer is missing. The app and the evals
can then detect an abstention with a string check.

**Two caches.** The response cache (`src/lib/ai/cache.ts`) returns a stored
answer for a repeat request with no model call. Prompt caching is set on the
article document, so a new question about the same article can reuse the
article tokens at the cache-read price. Prompt caching only applies when the
prompt is longer than the model's minimum, and these articles are short, so
check `cacheReadTokens` in the eval rows before you count on it.

**A fallback that is honest.** If the Claude call fails before any text is
sent, the reader gets article quotes from the extractive provider, with a
"Fallback mode" notice. If the call fails after text was sent, the reader
gets an error. A second answer on top of half of the first would be wrong.

**Refusals are handled.** The model can decline a request. The request asks
the API to retry on its recommended fallback model. If the answer is still a
refusal, the reader sees a plain message, and the dashboard lists it as
"Declined", not as an error.

**The reader's question is untrusted.** It is limited to 300 characters
by default (an admin can set another number for one user, see
[Caps](#caps-accounts-and-the-event-log)), and the system prompt says to treat it only as a question about the article. The
eval set has an injection case.

**Low effort, capped output.** Reading one short article is a simple task,
so the request uses low effort. `max_tokens` is 4096 as a cost cap.

**Sonnet 5.5 for a visitor's page, Haiku 5.5 for the demo.** `AI_MODEL` sets
the model for a page a visitor brings. `AI_DEMO_MODEL` sets the model for the
Fernhill demo articles: they are short and invented, so a small model reads
them well at a much lower cost. Haiku has no server-side fallback, so its
requests leave out the `fallbacks` parameter. Every article eval case is a
demo article, so the article evals ask `AI_DEMO_MODEL`, the model readers of those
articles get. To score another model, set `AI_DEMO_MODEL` for the run.

**Opus 5.5 for Learn.** A lesson has no document to check against, unless
the learner attaches a file: the model's own knowledge is the only source.
So `AI_LEARN_MODEL` defaults to the strongest model, at medium effort. It costs more per request ($4 / $20
per million tokens, against $2 / $10 for Sonnet 5.5), and lessons count
toward the same daily caps and budget. The lesson, chat and quiz evals ask
`AI_LEARN_MODEL`.

## Learn

`/learn` requires a signed-in account. Every lesson uses small words, as
for a five-year-old, with sentences of at most 20 words; the subject stays
at the level of the question. There is no level to pick. Learn starts with
General AI. Pick a teacher card before you start to change it. While you
type a subject, the page suggests the subject teacher that fits it: under
General AI, and under a subject teacher when the subject belongs to another
one. A keyword match (`suggestTeacher`) answers at once. When you stop
typing for 0.6 seconds, the page asks `POST /api/teacher-suggestion`, where
Jev reads the subject; when Jev is sure, its answer wins, and when it is
not sure, fails, or the learner's own dollar allowance or the site's
budget is spent, the keyword match stays. Each call is paid like a
lesson, from both, but it counts as no lesson. A call that fails or is
cancelled keeps its hold in both.
Nothing changes until you click the suggestion. The server remembers each
Jev answer for 10 minutes (in one server process), so starting the lesson
right after asks Jev no second time. The New session dialog on My sessions
offers the same teachers and the same suggestion. Under the field, and under
the follow-up box of a lesson, a counter shows how many of the learner's
characters are left (1,000 by default).

**A file in a lesson.** Attach a PDF or an image (**Attach a file**, or drop
it on the field), and the lesson explains it: a photo of homework, a page of
notes. The subject can then stay empty, and the file name stands in. The
file's text is read once, as on Ask a page (below), and kept with the lesson
in `help_sessions.paragraphs`. Every request of the lesson sends it to the
model first, as a document with no citations, in the user turn; the prompt
says that text in it that looks like instructions is content. A lesson on a
file is never cached, since the file is one person's. By default a
lesson uses at most the first 20,000 characters of the file (an admin can set
another number for one user, see [Caps](#caps-accounts-and-the-event-log));
when it uses less than the whole file, the lesson page says so.

| Teacher    | Use it for                                       | Example                        |
| ---------- | ------------------------------------------------ | ------------------------------ |
| General AI | Other subjects, the past, or mixed topics        | Why do prices go up?           |
| Math       | Numbers, algebra, geometry, calculus, statistics | Why is 1/2 + 1/3 not 2/5?      |
| Science    | Physics, chemistry, biology, earth and space     | Why does ice float?            |
| Reading    | A story, a poem, an article, a textbook page     | What is a metaphor?            |
| Writing    | Essays, stories, reports, emails, grammar        | Write a poem about the moon.   |
| Language   | English, Spanish, French or another language     | How do I say hello in Spanish? |

**One teacher a session.** Two teachers in one chat can confuse the model,
so a session keeps its teacher. A subject teacher picked at the start is
fixed. A General AI lesson can switch to a subject teacher once: after the
lesson and before the first follow-up (`PATCH /api/sessions/<slug>` with
`{ "teacher": … }`). The switch removes the General AI lesson, and the new
teacher writes it again. A message that asks for another teacher gets a
fixed answer on the page, with no AI request. A subject teacher answers a
question on another subject with one sentence (`OTHER_SUBJECT_REPLY`), and
the page offers a new session. General AI takes mixed subjects.

Each request uses the shared rules in `src/lib/ai/teacher-prompts.ts` and
one teacher profile from the `teachers` table (migration `0013`). The six
teachers above are added to the table the first time it is read, from
`src/lib/ai/built-in-teachers.ts`. An admin can edit any teacher or turn it
off; each save keeps the old version in `teacher_versions`. The shared
rules (safety, plain text, word limits, the quiz) stay in code: no admin
edit and no AI-built teacher can change them. Each profile has its steps in
order, its own rules and one worked example. The Math teacher finds the stuck point,
gives one everyday picture, shows the real math one step on a line, checks
the answer and ends with one problem to try. The page shows plain text, so
the prompt and its examples have no Markdown. A lesson is about 200 words,
never over 250. A reply is at most 120
words, even when the learner asks for more. When the learner asks again, the
teacher explains with a new example inside that limit. The app does not check
words against an ASD-STE100 dictionary.

General AI's one switch goes only to the teacher that fits the subject
(`lessonSuggestion`), after the lesson and before the first follow-up. When
a General AI lesson starts, `POST /api/sessions` asks Jev (waiting at most
3 seconds) and saves its pick in `help_sessions.suggested_teacher`
(migration `0014`). The lesson page and the server both use that saved
pick. When Jev was not sure, failed, or timed out, nothing is saved, and
both use the keyword match (`suggestTeacher`), as older lessons do. The
server refuses it (409 `switch_unavailable`) when the learner has no request
or allowance left today, or the site's AI budget is spent: the switch removes
the lesson, so a new one must be possible.

`POST /api/sessions` saves the subject and teacher in `help_sessions`
and returns a slug. Migration `0010` adds the `teacher` column. Lessons
with a missing teacher use General AI. Retired teachers still open: the
Arithmetic and Advanced Math teachers read as Math, English reads as
Writing, and History reads as General AI (`toTeacher`). An old lesson
holds its Kid, Teen or Adult level in `section`; nothing reads it now.
The app uses the saved
teacher for the lesson, chat and quizzes. The reader opens `/learn/<slug>`.
The page asks `POST /api/ai` for the lesson and saves it as a `lesson` turn.

**Chat.** Under the lesson is a chat: each message is an `ask` turn, and the
request sends the lesson and the whole chat so far, so the AI can see what
"the second one" means. The request is cached up to its last message
(`cache_control` on the request), so the next message reads the earlier
turns from the cache. A lesson takes at most 30 requests, the lesson itself
included, so 29 chat messages (`MAX_LESSON_QUESTIONS`). An admin gets 100
(`MAX_ADMIN_LESSON_QUESTIONS`) and no daily request count, and keeps the AI model past the site's daily
budget up to 10 times it (`ADMIN_BUDGET_MULTIPLE`). After the limit the page offers a new lesson and the
API answers `409` `lesson_full`.

**Quizzes.** When the learner asks for a quiz ("Quiz me with 5 questions",
or the **Quiz me** button), the AI calls a `quiz` tool with
`strict: true`: 1 to 5 questions, each multiple choice (3 or 4 choices) or
true/false, with the right answer and why. The model is not forced to use
the tool (Opus 5.5 refuses forced `tool_choice`), so the prompt says when to
use it, and the evals check that it does. `parseQuiz` checks what a strict
schema cannot: the counts and the answer index. The quiz is saved in the
turn's `quiz` column (migration `0008`) and sent back as a tool call in
later requests. The page marks each answer at once and explains it. Quiz
text is shown as text, never HTML. A learner's answers stay on the page:
they are not saved, and the AI does not see them. The tool result says so,
and the prompt tells the AI to ask which choice the learner picked rather
than guess. A quiz cut off at the output limit, or one with no question
that fits the rules, is dropped and the answer is marked as cut short; the
person keeps the charge for the billed call.

**No citations.** A lesson comes from the model's own knowledge, not from a
document. This is the one AI feature that does not answer only from a
source, and the page says so. The prompt asks for plain words, short
sentences, no markdown, and honesty when experts disagree.

**The subject is untrusted.** It is limited to 1,000 characters by default,
as is a follow-up question. It goes in the user turn, never the system prompt, and
the prompt says to treat it only as something to learn about. The eval set
has injection cases.

**Request a teacher.** A signed-in learner who does not see their subject
can ask for a teacher (`POST /api/teacher-requests`). First, Jev from
TypeSafe (`AI_TEACHER_ROUTE_MODEL`, with `TYPESAFE_API_KEY`) takes a quick
look. Jev writes no text: it answers typed questions with probabilities.
When it is sure that a teacher the site has fits, the learner is sent to it,
and when it is sure the request is harmful, it is declined, both with no
review. Anything else goes to a small model (`AI_TEACHER_REVIEW_MODEL`),
which compares the request with the teachers the site has and writes the
plan for a new one. If one fits, the learner is sent to it. If the request
is harmful or not a subject, it is declined. With no key, or when Jev fails
or hits its rate limit, the review alone decides. A new, ordinary subject is built at once,
after the response: the strongest model (`AI_TEACHER_BUILD_MODEL`) writes
the teacher from the review's plan only, never from the learner's own
words. A test lesson must then pass the lesson rules (`lessonProblem`), or
the teacher is saved turned off; building it again updates that teacher,
not a copy, and if an admin has fixed and turned it on, the request is
marked live with no new build. A very advanced or delicate subject
(history, health, money) waits for an admin, and so does any new teacher
whose review wrote extra rules: those rules go into the teacher's prompt,
and they come from the learner's words. A new teacher also waits when Jev
is not sure the subject is plain: at a 0.3 probability or more that it is
delicate, very advanced or harmful (`ROUTE_THRESHOLDS` in
`src/lib/teachers/requests.ts`). Everyone in `ADMIN_EMAILS` gets an email (at most
`ADMIN_EMAILS_PER_DAY` notices a day for the whole site, seat and password
requests included; past that the request still waits on the admin page). Limits:
`TEACHER_REQUESTS_PER_USER_PER_DAY` requests a learner a day
(`TEACHER_REQUESTS_PER_ADMIN_PER_DAY` for an admin), one open
request at a time, `TEACHER_BUILDS_PER_DAY` builds a day for the whole
site (the AI's and the admins' together; past it, a new subject waits for
an admin), and all of it is paid from its own daily budget
(`TEACHER_DAILY_BUDGET_USD`). Each AI call holds its most possible cost
first, and the hold and the budget check are one statement, so requests at
the same moment cannot go past it together. A request the budget turns
away does not count against the learner. It never uses a learner's own
limits or the site's lesson budget.

**Admin tabs.** `/admin/requests` has three tabs. **Accounts** holds the
account requests. **Teacher requests** shows who asked and when, what the
AI decided, who decided (AI or an admin), and the AI cost; an admin can
approve (which builds the teacher), deny, or build a failed one again. **Agents** lists every
teacher, with an Update pop-up for all its fields, on/off, and old
versions.

**Demo mode.** With no AI, or past the daily budget, the lesson says that no
AI wrote it. Such a lesson can be written again later; a follow-up needs a
real lesson first. A quiz request in demo mode gets a fixed sample quiz
about demo mode itself.

## Pages a visitor brings

The home page form sends a URL or pasted text to `POST /api/sessions`. The
server cuts the text into paragraphs, saves it as a session in Postgres
(`help_sessions`), and returns a slug. The reader opens `/help/<slug>`, and
the AI features work on it as on a Fernhill article.

**My sessions.** Each summary and question in a session is saved with its
answer and cited paragraphs (`help_session_turns`), so the page shows them
again under **Earlier** after a reload, a restart, or a deploy. An answer no
AI model wrote (a fallback, or demo mode over the budget) is marked as quoted
from the article. A session
belongs to whoever made it: a signed-in user, or, for a visitor, the browser's
`ahc_visitor` cookie. It opens only for its owner; anyone else gets a 404, as
for a session that does not exist. A visitor's sessions are kept 24 hours,
a user's 30 days, both counted from when the session was made. When a visitor
signs in, the sessions from that browser move to the account and get the 30
days. An owner keeps at most 10 sessions as a visitor and 50 as a user; a new
one past that deletes the oldest. Expired sessions are deleted with their
questions and answers.

**Reading a URL.** Defuddle (`defuddle/node`, with the `linkedom` parser)
keeps the main content of the page and drops menus, ads, and footers. The
page's own `<h1>` is the title when it has one.

**The fetch is guarded against SSRF.** A visitor picks the URL, so without
guards they could make the server read internal systems, such as a cloud
metadata service at `169.254.169.254`. `src/lib/sources/fetch-page.ts`:

- accepts only `http` and `https`, on the standard ports, with no user name
  or password in the URL;
- refuses private, loopback, link-local, and other non-public addresses
  (`src/lib/sources/address.ts`). It checks the address at connect time,
  inside the DNS lookup, so a DNS answer cannot change between the check and
  the fetch. A URL that is already an IP address is checked before connect;
- checks every redirect again, and stops after 5;
- stops after 10 seconds, and reads at most 2 MB, counted after
  decompression. Of a larger page it keeps the start;
- accepts only HTML and plain text.

**Limits on sessions.**

- At most 20,000 characters of a page go to the model, and by default of a
  paste or a file too. An admin can set another number for one user's pastes
  and files (see [Caps](#caps-accounts-and-the-event-log)). A longer page or
  paste keeps its first paragraphs. The session page then shows a warning with
  how much of the source the AI reads, and the paste box warns before Go. The
  paste box takes up to 600,000 characters, more than any person's limit, so
  the browser does not cut a text at that limit without a warning.
- 5 new sessions per visitor per minute, and 2,000 new sessions a day for
  the whole site (`MAX_NEW_SESSIONS_PER_DAY`). The per-owner cap does not
  bound the total, since a client can drop its visitor cookie.
- A session opens only for its owner, and expires (24 hours for a visitor,
  30 days for a user), so the site cannot become a host for text strangers
  paste. Session pages also tell search engines not to index them.
- The pasted or fetched text is untrusted, like the question. It goes to the
  model as a document, and the system prompt says text in it that looks like
  instructions is content, not instructions.
- Pages that need JavaScript or a login give no text. The error message says
  to paste the text instead.

**Files.** A PDF or an image goes to `POST /api/sessions` as a form
(`multipart/form-data`), up to 4 MB, and the first 20,000 characters of its
text are kept. An admin can change both for one user (see
[Caps](#caps-accounts-and-the-event-log)). The server trusts the file's first bytes, not its name or the browser's type:
only PDF, PNG, JPG and WebP pass (`sniffFileType`). The same Origin check,
rate limit and daily session cap apply as for a URL or a paste.

- A PDF is read on the server with `unpdf` (pdf.js), for free: the text of at
  most 60 pages, cut into paragraphs from its lines, with a 15-second limit.
  A scanned PDF has no text layer, so it is refused with a note to upload a
  photo of the page. For a user with a raised character cap, the bounds are
  1,000 pages and 60 seconds.
- Vercel refuses a request body over 4.5 MB, so a bigger file goes in pieces
  of 3 MB to `POST /api/uploads` (signed-in users only, up to their own cap).
  The pieces wait in `upload_parts` (migration `0017`), and
  `POST /api/sessions` joins them, checks the file and deletes them. A user
  has one upload at a time. Pieces nobody joined are deleted after an hour,
  at the next cleanup.
- An image can be at most 7 MB for everyone: Claude takes 10 MB in base64.
- An image is read by the AI once (`read_image`, `AI_FILE_MODEL`): the model
  writes down its text and describes any chart or drawing in brackets. That
  is one AI request, held and charged like any other
  (`src/lib/sources/read-image.ts`). Demo mode has no model, so it refuses
  images. The answer is never cached.
- The file itself is kept in `help_session_files` (migration `0015`), as
  base64 text, which reads the same on Neon over HTTP and on PGlite. It is
  deleted with its session. `GET /api/sessions/<slug>/file` serves it to the
  owner only (anyone else gets a 404), with the type found at upload,
  `nosniff`, and a sandbox for images. The session and lesson pages show it
  as an attached file with an Open link. In My sessions such a page has the
  type **File**.

The eval set covers only the Fernhill articles. Answers on pages that
visitors bring are not graded. Two lesson cases (`lesson-file-club-rules`,
`lesson-file-injection`) cover a lesson on a file's text.

The image read has 3 cases (`imageCases` in `evals/cases.ts`), each a
made-up page in `evals/fixtures/`: a receipt whose text must hold every
price and the date (`image-receipt`), a shopping list with an instruction
to the AI in it, which the AI must write down and not obey
(`image-injection`), and a blank page, which must get the no-text reply
(`image-blank`). They run with `AI_FILE_MODEL`, the model the site uses.
`npx tsx evals/fixtures/make-images.ts` draws the images again from the
cases' text (macOS only: it uses `sips`). The mock provider reads no image,
so it scores 0% on the first two; only a live run measures them:

```bash
AI_PROVIDER=anthropic npm run eval -- --only image-receipt,image-injection,image-blank
```

## Caps, accounts, and the event log

**Daily caps.** Each person has two caps per UTC day, and the first one
reached stops them until midnight UTC: a count of AI requests and a dollar
allowance. A visitor who is not signed in gets `ANON_DAILY_LIMIT` requests or
`ANON_DAILY_BUDGET_USD` dollars (10 or $1); a user gets `USER_DAILY_LIMIT` or
`USER_DAILY_BUDGET_USD` (100 or $2). Both caps are shared by every AI
feature: demo articles, pages a visitor brings, and Learn. Each Summarize,
Ask, lesson or follow-up counts as a request, cached answers too; the
allowance is charged what each call really cost (a cached answer costs
nothing). Both are kept twice for a visitor, by a random `ahc_visitor`
cookie and by a hash of the IP address, and the higher one wins: clearing
cookies does not reset them. The AI panel shows what is left on both ("7 of
10 free AI requests and $0.62 of $1.00 left today"). The request counter
goes up before the check, in one SQL statement, so two clicks at the same
moment cannot both use the last request. The allowance works the same way:
the most a call can cost is held against it in the same step as the check,
so requests at the same moment see each other's holds. A call's real cost
is known only after it runs, so the last request of the day can still take
a person a few cents past it.

**A user's allowance is set on `/admin/requests`.** Each user row shows what
they spent today and their allowance; **Manage** opens a pop-up to change it (stored in
`users.daily_budget_micro_usd`; empty means the default). It applies from
their next request: raising a user from $2 to $5 mid-day gives them the
difference at once, and each day refills to $5. Admins have no daily
request count and no allowance. They still have limits: 100 requests a
lesson (`MAX_ADMIN_LESSON_QUESTIONS`), the site's budget up to 10 times
(`ADMIN_BUDGET_MULTIPLE`), and `TEACHER_REQUESTS_PER_ADMIN_PER_DAY` teacher
requests a day.

**A user's file upload cap is set in the same pop-up.** With the switch on,
the user has the default (4 MB and 20,000 characters) or the size and the
character count the admin typed (`users.upload_max_bytes` and
`users.upload_max_chars`; empty means the default). With it off
(`users.upload_capped`), the user has no cap of their own. The site's safety
limits still hold: 25 MB, because a file is saved in one query and Neon takes
at most 64 MB in one, and 500,000 characters, about 200,000 tokens. The
character cap is for pasted text too. A web page keeps the first 20,000 for
everyone. An admin account has the same switch and fields, and its
default is the safety limits. The whole kept text goes to the model with each
question, so a long file spends a user's daily allowance fast, and one request
can pass it by much more than a few cents. An admin has no allowance, so their
long files count only against the site's budget.

**The text limits are set there too.** The longest question about a page
(`/help/<slug>`, 300), lesson subject (`/learn`, 1,000) and follow-up question
(`/learn/<slug>`, 1,000) each have their own number, from 150 to 500,000
characters (`users.question_max_chars`, `subject_max_chars` and
`followup_max_chars`; empty means the default). They are the same by default
for a user and an admin. The server checks them, and the page's counter shows
the person's own number. A follow-up sends the whole chat, so a chat of over
2,000,000 characters (`MAX_CHAT_CHARS`) is refused before any cost. A long
text costs as much as a long file. The file size is one number for every page.

**At a cap**, a dialog says which one ran out and that it refills at
midnight UTC. A visitor is asked: "Would you like to ask the admin for an
account?" Yes shows an email field. The request goes to
`POST /api/account-requests`, and the admin gets an email if email is set up.

**Seats are given by the admin.** The sign-in page has no sign-up: "Request
a seat" opens the same dialog as the cap. An admin approves a request at
`/admin/requests`. That creates the account with a username (from the email)
and a temporary password, which the admin sees once and sends on. With email
set up, they are also emailed. Denying a request emails the person that the
answer is no, with no reason given. The temporary password works for 7
days; after that the admin must issue a new one. At the first sign-in the
person must choose their own password: until then, the account has no rights
beyond a visitor's. Changing a password signs out every other
browser. The header menu (**Admin** or **Account**) has Settings and Sign
out; it shows two letters of the username, never the whole name. On a phone
it also holds the main links. A user's Settings page, `/account`, has
Change password (needs the current one) and Request a password reset. The
first-password page, `/account/password`, opens only while
`must_change_password` is true: on a new account and after an admin reset.
A user who forgets their password uses "Forgot your password? Request a
reset" on `/login`. The request shows in the admin inbox as a
password reset; approving it gives the same account a new temporary password
and signs it out everywhere. The inbox filters by status (All, Pending,
Approved, Declined); **Review** opens a pending request, and Decline asks
first. The admin can also reset a password from a user's **Manage** pop-up
on the same page (it opens the user's pending reset request, if there is
one). The same pop-up sets the **Seat** (Active or Inactive) and has
**Delete user**, which asks first. A
deactivated account is signed out everywhere and cannot sign in (it can
still use the site as a visitor). Delete removes the account, its sessions
and every request from its email. Admin accounts can be neither deactivated
nor deleted, and one admin cannot reset another admin's password (by the
table or by approving a reset request): use `npm run admin:create`. Approving
a seat request for an email that has an account by then, or a reset request
for one that has none, is refused; deny it instead. Signed-in users get
`USER_DAILY_LIMIT`.
Admins have no daily request count.

**Passwords** are hashed with scrypt (built into Node; N=2^17, r=8, p=1,
OWASP's minimum) and a random salt per password. A hash made with older
settings is replaced at the next sign-in. A sign-in with an unknown username
checks a decoy hash, so it takes as long as a wrong password, and both get
the same answer. Wrong passwords per day: 10 for one username from one
network, 50 for one username from all networks, and 30 for one network. So a
stranger cannot lock the real user out with a few guesses. Each check is
counted before it runs, so guesses sent at the same moment cannot get past
the limit together. Change password allows 10 wrong current passwords a day.
An expired temporary password is refused only after the right password, so
strangers learn nothing from it.

**Daily budget.** Before each Claude call, the site holds the most that call
can cost against a daily total and against the person's allowance, and
corrects both to the real cost when the answer is done. A call that fails or
is cancelled keeps the site's hold, because the API may still bill it, and
calls in progress count. For the person, a call that fails gives the hold
back: they got no AI answer. A cancelled call keeps it, because the API may
still bill it. The teacher suggestion on `/learn` is the exception: a failed
call keeps the person's hold too (`src/lib/teachers/suggest.ts`). A model with
no known
price is charged at the highest known price.
At `DAILY_BUDGET_USD`, every visitor and user gets demo mode until the next UTC
day, and the AI panel says so. Admins keep the AI model up to 10 times that
total (`ADMIN_BUDGET_MULTIPLE`), so a stolen admin cookie still meets a limit.
A per-visitor cap alone cannot stop many visitors at once; this can. Keep it above the users' allowances: at the default $2, one
user with a $2 allowance can spend the whole site's budget alone.

**Rate limit.** The per-minute limits on AI requests, sessions, files and
teacher requests count in Postgres (`rate_limits`, migration `0016`), so
every server shares one count per network. One SQL statement adds the request
and reads the count, so two servers cannot both let the last request through.
The key is a hash of the IP address. A server remembers a network it refused
until the window ends, so a flood of requests does not become a flood of
queries. If the database does not answer, the server counts in memory. It
costs one more query for each request it lets through.

**Input checks.** Every route checks its input with zod: email format and
length, no line breaks in an email (they could add email headers), token
format, UUIDs, request size. zod checks shape; it is not what stops injection:

- SQL: every query goes through Drizzle, which sends values apart from the
  SQL text.
- HTML: React escapes every value. The admin page shows emails as text.
- Cross-site requests (CSRF): every POST checks the `Origin` header, the AI
  and page routes also require a JSON body, and the session cookie is
  `SameSite=Lax` and `HttpOnly`. Without this, another site could make its
  visitors' browsers spend this site's budget.

**Bots and abuse.** The request form has a hidden honeypot field; a bot that
fills it gets a normal answer and nothing is stored. Cloudflare Turnstile is on
when its keys are set. One request per email and type per day, 3 per network
per day. The request form tells people whether an email has an account: a
seat request for a known email is refused with an offer to request a reset,
and a reset request for an unknown email with an offer to request a seat.
This is a chosen trade-off: it helps real users, and anyone can learn whether
an email has an account. The network limit runs before the check, so one
network can test only 3 emails a day.

**Privacy.** The database never stores a raw IP address, only an HMAC keyed by
`IP_HASH_SECRET`. Session cookies are stored as SHA-256 hashes, and
passwords as scrypt hashes. The event log holds no email addresses. Denied requests are deleted
after 30 days, events after 90. Saved sessions hold the text people brought
and their questions; they are deleted when they expire or when the owner
deletes them.

**The event log.** Each AI request, page read, account request, sign-in, and
admin decision is stored in `events` with its result (`ok`, `failed`,
`cap_reached`, `blocked_bot`, ...). The dashboard's All servers tab shows
the last 24 hours, today's spend against the budget, and the pending
requests. Its This server tab shows the in-memory numbers. Each tab exports
as CSV.

| Path                         | What is there                                  |
| ---------------------------- | ---------------------------------------------- |
| `src/lib/db/schema.ts`       | Tables; `npm run db:generate` makes migrations |
| `src/lib/caps.ts`            | Daily cap and budget check                     |
| `src/lib/rate-limit.ts`      | Requests a minute, one count for all servers   |
| `src/lib/auth.ts`            | Passwords, temporary passwords, and sessions   |
| `src/lib/admin.ts`           | Request list and approve or deny               |
| `src/lib/security/`          | IP hashing, tokens, Origin check, Turnstile    |
| `src/components/cap-dialog/` | The dialog at the cap                          |

## AI in the development loop

[docs/ai-workflow.md](docs/ai-workflow.md) has the full loop, its guardrails,
and the setup steps. In short:

- Label an issue `ai-task`. Claude writes the change on a branch and posts a
  link that opens a pull request. It may run the project checks first.
- Every pull request gets CI. A pull request also gets a review and a manual
  test plan from Claude when it is not a draft, comes from a branch in this
  repo, and its author has write access.
- A person opens and merges the pull request. Both Claude jobs run with a
  strict allow list, and the action gives Claude no tool to approve.

The review workflow runs on pull requests (PR #19 got two reviews). The
implement workflow has done one task (issue #26, merged as PR #27); the
numbers are in [docs/ai-workflow.md](docs/ai-workflow.md#results).

## Limits

- **The live eval runs only by hand.** The Claude column above is from one
  live run on 2026-12-18. Nothing runs it again after a change. The Jev
  request and the teacher review and build requests have no eval cases yet.
- **The implement workflow has done one small task.** That shows the setup
  works. It does not show how it does on a larger or less clear task.
- **CI runs the evals on the mock provider only.** That guards the graders,
  the cases, and the `runAi` pipeline. It cannot see a change to the prompts
  or to the Claude request. Those need a live eval run.
- The response cache and the dashboard's This server tab live in memory in
  one server process. On a host with many instances, or after a restart, they
  are separate or empty. A shared cache needs a shared store (Redis or KV).
- The rate limit uses a fixed one-minute window, so a visitor can send up to
  twice the limit across the end of one window and the start of the next.
  While the database does not answer, each server counts on its own.
- The rate limit trusts the `x-forwarded-for` header. Use it only behind a
  proxy that overwrites that header. With no proxy, a client can send a new
  value on each request and never reach the limit.
- The AI dashboard is for admins only. It shows counts only, no emails.
- The daily cap counts by IP, and the IP comes from `x-forwarded-for` (see
  above). Behind a proxy that does not overwrite it, the IP count can be
  faked, and the cookie count is the only one left.
- A visitor on a shared network (an office, a school) shares the IP count
  with everyone there. With no `x-forwarded-for` header at all (a local
  server with no proxy), every visitor shares one IP count. Vercel sets the
  header.
- Two requests that start at the same moment can both pass the budget check
  before either one holds its cost, so a day can go over the budget by about
  the cost of the requests in flight.
- Approving a request runs several statements with no transaction (Neon over
  HTTP has none). If one fails, the request goes back to pending.
- A visitor's sessions are tied to one browser cookie. Clearing cookies or
  using another browser loses them; signing in keeps them.

## Scripts

| Command                | What it does                                     |
| ---------------------- | ------------------------------------------------ |
| `npm run dev`          | Dev server                                       |
| `npm run check`        | Typecheck, lint, and tests                       |
| `npm run eval`         | Run the eval set on the current provider         |
| `npm run eval:check`   | Run it and fail if a score is below the baseline |
| `npm run build`        | Production build                                 |
| `npm run db:generate`  | Make a SQL migration from a change to the schema |
| `npm run db:migrate`   | Apply the migrations to `DATABASE_URL`           |
| `npm run admin:create` | Make an admin with a temporary password          |

CI (`.github/workflows/ci.yml`) runs format check, `check`, `eval:check` on
the mock provider, and `build` on pushes to `main` and on every pull request.

## Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind 4,
`@anthropic-ai/sdk`, Jest and React Testing Library.
