# How this repo uses AI to build itself

The site shows AI in a product. This page shows AI in the development loop:
an issue goes in, Claude writes the change, checks run, Claude reviews it,
and a person decides.

**Status: both workflows have run.** The review workflow posts a review on
each pull request that is ready for review (PR #19 got two). The implement
workflow has done one task, from label to merge: issue #26, merged as PR #27
on 2026-12-22. A follow-up change through an `@claude` comment has not been
tried yet. The numbers are in [Results](#results).

## The loop

```mermaid
flowchart TD
  Issue["Issue from the 'Task for Claude' form"] -->|a maintainer adds the ai-task label| Implement["claude-implement.yml<br/>Claude writes the change on a new branch.<br/>It may run check and eval:check."]
  Implement --> Link["Claude replies on the issue<br/>with a link that opens a pull request"]
  Link -->|a person opens the pull request| PR[Pull request]
  PR --> CI["ci.yml<br/>format, typecheck, lint, tests,<br/>eval check, build"]
  PR --> Review["claude-review.yml<br/>review comment + manual test plan"]
  CI --> Decide{A person reads<br/>both and decides}
  Review --> Decide
  Decide -->|asks for a change with an @claude comment| Implement
  Decide -->|merges| Main[main]
```

| Step                 | File                                     | What runs it                                   |
| -------------------- | ---------------------------------------- | ---------------------------------------------- |
| Write the task       | `.github/ISSUE_TEMPLATE/ai-task.yml`     | A person                                       |
| Implement            | `.github/workflows/claude-implement.yml` | The `ai-task` label                            |
| Follow-up change     | `.github/workflows/claude-implement.yml` | An `@claude` comment from a maintainer         |
| Checks               | `.github/workflows/ci.yml`               | Every pull request                             |
| Review and test plan | `.github/workflows/claude-review.yml`    | A pull request that is not a draft (see below) |
| Project rules        | `CLAUDE.md`                              | Read by Claude each run                        |

Both Claude workflows use
[`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action).

The review does not run on a draft, on a pull request from a fork, or on a
pull request whose author has no write access. CI runs on all of them.

## What keeps it safe

- **A person opens and merges the pull request.** Claude pushes a branch and
  posts a link. In its default setup the action does not open a pull
  request, and it gives Claude no tool to approve one. Its push command can
  update only the branch it was set up on. Branch protection on `main` is a
  second lock worth having. Turn it on in the repo settings.
- **Both Claude jobs run with a strict allow list.** The implement job may
  edit files and run five named `npm run` commands. The review job may read
  the pull request, write one file (`claude-review.md`, the comment it
  posts) and post comments, and it has a deny rule for `git push`. Its log
  lists each call the allow list denied. A call that no rule covers is denied. The action's default
  mode is looser: a safety review can pass a call outside the list, so both
  jobs set a stricter mode.
- **Only people with write access can start a run.** The action checks this.
  A maintainer must still read an issue from someone else before adding the
  label, because Claude reads the issue body.
- **CI does not trust the author.** A change from Claude passes the same
  format check, typecheck, lint, tests, eval check, and build as any other.
- **The eval check guards the pipeline, and it has a blind spot.** It runs
  on the mock provider, so it needs no key and costs nothing. A change to a
  grader, an eval case, the mock provider, or `runAi` that lowers a score
  fails CI. It cannot see a change to the prompts or to the Claude request,
  because the mock provider does not use the system prompt or the task
  prompts. Those changes need a live eval run, and the pull request template
  asks for the scores.
- **Tests never call the live API.** `CLAUDE.md` says so, and the review
  prompt looks for it.
- **Runs are limited.** The implement job stops after 30 minutes and the
  review job after 15. A new push cancels a review that is still running.
- **The task is written down first.** The issue form asks for the goal, the
  checks that prove it is done, and what is out of scope.

## Set it up

1. Push the repo to GitHub.
2. Install the Claude GitHub app on the repo. In Claude Code, run
   `/install-github-app`. You must be an admin of the repo.
3. Connect the workflows to Anthropic with workload identity federation, so
   no API key is stored in GitHub. Each job trades its GitHub OIDC token for a
   short-lived Anthropic token. It is billed like an API key.
   - In the Anthropic Console, open Workload identity
     (`https://platform.claude.com/keys/workload-identity`), click
     **Connect workload**, and pick **GitHub Actions**. You need the admin
     role in the Anthropic organization.
   - The rule here covers every repository of the owner: GitHub
     organization set to the owner, Repository blank, and the owner's
     numeric ID set. Branch / ref stays blank: reviews run on pull requests
     (`refs/pull/<n>/merge`) and the implement job runs from issues on
     `main`, so a branch filter would block the reviews. To limit it to one
     repository, fill in Repository.
   - An owner-wide rule lets any workflow in any of the owner's repositories,
     now or later, get an Anthropic token, so anyone with write access to
     one of them can spend the credits. Keep it safe:
     - Allowed events: pick **All events**. The Console offers only "Only
       push" or "All events", and no Claude job runs on push.
     - So no workflow in any of the owner's repositories may combine
       `pull_request_target` with `id-token: write`. Such a workflow runs
       with the repository's permissions on a stranger's pull request and
       could get an Anthropic token. GitHub gives normal fork pull requests
       no OIDC token. Check with
       `gh search code "pull_request_target" --owner <owner>`.
     - Set a monthly spend limit, ideally on a workspace used only by
       GitHub.
   - Put the rule id (starts with `fdrl_`, not the issuer's `fdis_`) and
     the organization id in both workflow files
     (`anthropic_federation_rule_id`, `anthropic_organization_id`). They are
     names, not secrets: a token comes only from a GitHub-signed OIDC token
     that the rule accepts, and the rule checks the owner's numeric ID. With
     the ids in the files, another of the owner's repositories needs only
     a copy of the two workflow files: GitHub user accounts have no
     account-wide variables.
   - Do not add an `ANTHROPIC_API_KEY` secret: the SDK prefers a key over
     federation.
4. Create a label named `ai-task`.
5. Protect `main`: require a pull request and a passing CI run.
6. Open an issue with the "Task for Claude" form, then add the label.

Every run that reaches Claude calls the API and costs money.

## Results

From real runs, up to 2026-12-22. One task is one example, not a trend: it
was small, and its issue named the files to look in.

| Measure                                | Value                     |
| -------------------------------------- | ------------------------- |
| Tasks given to Claude                  | 1                         |
| Tasks merged with no human code change | 1                         |
| Median time from label to branch       | 2 min 38 s, to the commit |
| Median API cost per task               | $0.49, without the review |
| Review findings a person agreed with   | 0 (none raised)           |
| Review findings a person rejected      | 0 (none raised)           |

**The task.** `/ask` told a visitor to check their link when a site had
blocked our page reader. Claude Code drafted issue #26 in chat, and a person
approved it and added the label. The workflow changed one route, added 5
tests, ran `check` and `eval:check`, and posted the link. A person opened
PR #27 and merged it as it was. The cost is `total_cost_usd` from the log of
the run.

## How the first version was built

The first version of this repo was built with Claude Code, before the loop
above existed:

- Claude Code wrote the app, the tests, and the eval set from a plan agreed
  in chat.
- A test found the first bug before any review: the mock provider kept
  streaming after the request was cancelled.
- Review agents then checked the work with no knowledge of how it was built.
  One kind compared every claim in the README and in this page with the
  code and with the documentation of the action. The other kind hunted for
  runtime bugs and audited the eval cases.
- The first round found 3 wrong README claims and 6 bugs, all medium or low.
- The second round found that the allow list in the implement workflow was
  ignored in the action's default mode, that several claims on this page
  were stronger than the documentation supports, and that some eval cases
  passed a wrong answer or failed a right one. The workflows, this page, and
  the cases were fixed, and each bad example became a test.
- After that cleanup the no-model baseline scored 90% on answers, so 8
  harder questions were added to give the model room to show a difference.
- The third round found a test that passed only in one order, more eval
  cases with the same two faults, and a way to save a baseline from a run
  where cases had failed. All were fixed. The open risk it named, that the
  strict mode could block Claude's own commit step, was settled by reading
  the source of the action: it adds its own commit tools to the allow list.
- Every round found something. Treat the eval cases as work in progress.
