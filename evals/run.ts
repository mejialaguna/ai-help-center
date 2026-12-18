/**
 * Runs the eval set through the same `runAi` entry point the site uses.
 *
 *   npm run eval                      mock provider, free
 *   AI_PROVIDER=anthropic npm run eval -- --reps 3      real model, costs money
 *   npm run eval -- --check           fail if a score drops below the baseline
 *   npm run eval -- --update-baseline
 *
 * A case that never produced an answer (timeout, API error) goes to
 * errors.jsonl. It is not a wrong answer, so it is not scored as one.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { getArticle } from '@/content/articles';
import { env } from '@/env';
import { anthropicProvider } from '@/lib/ai/anthropic-provider';
import { baseModelId } from '@/lib/ai/cost';
import { createMockProvider } from '@/lib/ai/mock-provider';
import { runAi } from '@/lib/ai/run';
import type { AiOutcome, AiTask } from '@/lib/ai/types';

import { cases } from './cases';
import { grade } from './graders';

import type { EvalCase } from './cases';
import type { Grades } from './graders';

const CASE_TIMEOUT_MS = 60_000;
const here = import.meta.dirname;

interface Row {
  caseId: string;
  rep: number;
  outcome: AiOutcome;
  grades: Grades;
  /** False for rows that must not count toward a score. */
  scored: boolean;
}

interface ErrorRow {
  caseId: string;
  rep: number;
  errorClass: 'timeout' | 'error';
  message: string;
}

type Scores = Record<
  | 'answerAccuracy'
  | 'citationAccuracy'
  | 'abstainAccuracy'
  | 'summaryCoverage'
  | 'summaryWithinLength'
  | 'grounded',
  number | null
>;

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function option(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`);
  const value = index === -1 ? NaN : Number(process.argv[index + 1]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function toTask(evalCase: EvalCase): AiTask {
  const article = getArticle(evalCase.slug);
  if (!article) {
    throw new Error(`Case ${evalCase.id}: no article "${evalCase.slug}"`);
  }
  return evalCase.kind === 'summary'
    ? { kind: 'summary', article }
    : { kind: 'ask', article, question: evalCase.question };
}

/**
 * Every case is a Fernhill demo article, and the API route sends those to
 * AI_DEMO_MODEL. The evals ask the same model, so they score what readers get.
 */
const EVAL_MODEL = env.AI_DEMO_MODEL;

function servedByAskedModel(outcome: AiOutcome): boolean {
  return (
    outcome.provider === 'mock' ||
    baseModelId(outcome.model) === baseModelId(EVAL_MODEL)
  );
}

function mean(values: (number | boolean | null)[]): number | null {
  const numbers = values
    .filter((value) => value !== null)
    .map((value) => Number(value));
  if (numbers.length === 0) {
    return null;
  }
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? null;
}

function score(rows: Row[]): Scores {
  const scored = rows.filter((row) => row.scored);
  const pick = (key: keyof Grades): (number | boolean | null)[] =>
    scored.map((row) => row.grades[key]);
  return {
    answerAccuracy: mean(pick('correct')),
    citationAccuracy: mean(pick('citationCorrect')),
    abstainAccuracy: mean(pick('abstained')),
    summaryCoverage: mean(pick('coverage')),
    summaryWithinLength: mean(pick('withinLength')),
    grounded: mean(pick('grounded')),
  };
}

function percent(value: number | null): string {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

async function main(): Promise<void> {
  const reps = option('reps', 1);
  const provider =
    env.AI_PROVIDER === 'anthropic'
      ? anthropicProvider
      : createMockProvider({ chunkDelayMs: 0 });

  const rows: Row[] = [];
  const errors: ErrorRow[] = [];

  for (const evalCase of cases) {
    const task = toTask(evalCase);
    for (let rep = 1; rep <= reps; rep += 1) {
      const signal = AbortSignal.timeout(CASE_TIMEOUT_MS);
      try {
        // No cache and no fallback: every row is one real call to the
        // provider under test, and a failure stays a failure.
        const outcome = await runAi(task, {
          provider,
          model: EVAL_MODEL,
          useCache: false,
          signal,
        });
        rows.push({
          caseId: evalCase.id,
          rep,
          outcome,
          grades: grade(evalCase, task.article, outcome),
          // A cut-off answer, a declined request, or an answer from a
          // fallback model says nothing about how well the model under test
          // reads. They are counted in the summary, not in the scores.
          scored: outcome.status === 'ok' && servedByAskedModel(outcome),
        });
      } catch (error) {
        errors.push({
          caseId: evalCase.id,
          rep,
          errorClass: signal.aborted ? 'timeout' : 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  const scores = score(rows);
  const costs = rows.map((row) => row.outcome.costUsd);
  const costKnown = costs.every((cost) => cost !== null);
  const totalCost = costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
  const summary = {
    provider: provider.name,
    model: provider.name === 'mock' ? 'mock' : EVAL_MODEL,
    cases: cases.length,
    reps,
    rows: rows.length,
    scoredRows: rows.filter((row) => row.scored).length,
    errors: errors.length,
    truncated: rows.filter((row) => row.outcome.status === 'truncated').length,
    refused: rows.filter((row) => row.outcome.status === 'refused').length,
    servedByOtherModel: rows.filter((row) => !servedByAskedModel(row.outcome))
      .length,
    scores,
    totalCostUsd: costKnown ? totalCost : null,
    costPerCaseUsd:
      costKnown && rows.length > 0 ? totalCost / rows.length : null,
    medianMs: median(rows.map((row) => row.outcome.ms)),
  };

  const markdown = [
    `# Eval results: ${summary.model}`,
    '',
    `${summary.cases} cases x ${reps} rep(s). ${summary.scoredRows} scored, ${summary.errors} errors, ${summary.truncated} cut short, ${summary.refused} declined, ${summary.servedByOtherModel} served by another model.`,
    '',
    '| Metric | Score |',
    '| --- | --- |',
    `| Answer accuracy (answerable questions) | ${percent(scores.answerAccuracy)} |`,
    `| Citation points at the right paragraph | ${percent(scores.citationAccuracy)} |`,
    `| Says "does not say" when the article lacks the answer | ${percent(scores.abstainAccuracy)} |`,
    `| Summary covers the key facts | ${percent(scores.summaryCoverage)} |`,
    `| Summary within the word limit | ${percent(scores.summaryWithinLength)} |`,
    `| Quoted sources are real article text | ${percent(scores.grounded)} |`,
    `| Cost per case | ${summary.costPerCaseUsd === null ? 'n/a' : `$${summary.costPerCaseUsd.toFixed(5)}`} |`,
    `| Median response time | ${summary.medianMs === null ? 'n/a' : `${Math.round(summary.medianMs)} ms`} |`,
    '',
  ].join('\n');

  const outDir = path.join(here, 'results', provider.name);
  mkdirSync(outDir, { recursive: true });
  const jsonl = (items: unknown[]): string =>
    items.map((item) => `${JSON.stringify(item)}\n`).join('');
  writeFileSync(path.join(outDir, 'results.jsonl'), jsonl(rows));
  writeFileSync(path.join(outDir, 'errors.jsonl'), jsonl(errors));
  writeFileSync(
    path.join(outDir, 'summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
  );
  writeFileSync(path.join(outDir, 'summary.md'), markdown);

  print(markdown);
  print(`Full rows: ${path.relative(process.cwd(), outDir)}/results.jsonl`);

  const baselinePath = path.join(here, 'baseline.json');
  const baselines = JSON.parse(readFileSync(baselinePath, 'utf8')) as Record<
    string,
    Scores | undefined
  >;

  // A baseline or a pass that rests on only some of the cases would hide the
  // ones that failed with an error, were declined, were cut off, or were
  // served by another model.
  const expected = cases.length * reps;
  if (
    summary.scoredRows < expected &&
    (flag('update-baseline') || flag('check'))
  ) {
    throw new Error(
      `Only ${summary.scoredRows} of ${expected} runs were scored. See the counts above.`,
    );
  }

  if (flag('update-baseline')) {
    baselines[provider.name] = scores;
    writeFileSync(baselinePath, `${JSON.stringify(baselines, null, 2)}\n`);
    print(`Baseline for "${provider.name}" updated.`);
    return;
  }

  if (flag('check')) {
    const baseline = baselines[provider.name];
    if (!baseline) {
      throw new Error(`No baseline for provider "${provider.name}".`);
    }
    const failures: string[] = (Object.keys(scores) as (keyof Scores)[]).filter(
      (key) => (scores[key] ?? 0) < (baseline[key] ?? 0) - 1e-9,
    );
    if (errors.length > 0) {
      failures.push(`${errors.length} errors`);
    }
    if (failures.length > 0) {
      throw new Error(`Below baseline: ${failures.join(', ')}`);
    }
    print('Check passed: no score is below the baseline.');
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
