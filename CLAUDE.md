# Project guide for Claude

> Project rules for Claude Code and for the Claude GitHub workflows.

## Stack

Next.js (App Router) · React 19 · TypeScript (strict) · Tailwind 4 · Jest +
React Testing Library · ESLint 9 flat config + Prettier.

## Commands

- `npm run dev` — dev server
- `npm run check` — typecheck + lint + test. **Run this before saying a change is done.**
- `npm test` — Jest once · `npm run test:watch` — watch
- `npm run lint:fix` / `npm run format` — autofix / format

## Conventions

- **Env vars**: add to `src/env.ts` and import `env` from there. Never read
  `process.env` directly. Client-exposed vars need the `NEXT_PUBLIC_` prefix.
- **Path alias**: `@/` → `src/`.
- **Tests** live next to the code as `*.test.tsx`.
- Code style is enforced by ESLint + Prettier — match the existing files:
  single quotes, semicolons, explicit return types on exported functions,
  ordered imports. Don't fight the linter; run `lint:fix`.
- No `any`, no non-null assertions (`!`), no floating promises — these are lint errors.

## AI features

- All AI work goes through `runAi` in `src/lib/ai/run.ts`. The API route and
  the evals both call it. Don't call a provider from anywhere else.
- `AI_PROVIDER=mock` is the default and needs no key. Tests, CI, and
  `npm run eval` use it. Never make a live API call from a test.
- A live eval (`AI_PROVIDER=anthropic npm run eval`) costs money. Ask first.
- Changed a grader, an eval case, the mock provider, or `runAi`? Run
  `npm run eval:check`. If a score should change, say why, then
  `npm run eval -- --update-baseline`.
- Changed a prompt or the Claude request? The mock eval cannot see it. Say
  so in your final comment, and ask a person for a live eval run.
- New eval case: add it to `evals/cases.ts` with the paragraph that holds the
  answer. `evals/graders.test.ts` checks the expected facts are in it.
- The reader's question is untrusted input. Keep it out of the system prompt.

## Working from a GitHub issue

The `claude-implement` workflow starts you on an issue with the `ai-task`
label. `docs/ai-workflow.md` describes the whole loop.

- Do what "Done when" asks and stay out of what "Out of scope" names. If the
  issue is unclear or too large for one pull request, say so in a comment
  and stop. Don't guess.
- Keep the change small. Don't refactor code the issue doesn't mention.
- Don't edit `.github/workflows/`, `evals/baseline.json`, or this file
  unless the issue asks for it. A lower eval score is a finding to report,
  not a baseline to update.
- Add or update a test for the behaviour you changed.
- In your final comment, say what you changed, which commands you ran, and
  what a person should check by hand.

## Definition of done

A change isn't done until `npm run check` and `npm run eval:check` pass.
