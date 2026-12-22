/**
 * Runs the eval set through the same `runAi` entry point the site uses: the
 * article cases (`cases`), the Learn lessons (`lessonCases`), the lesson
 * chat and quizzes (`followupCases`), and the uploaded images the AI reads
 * (`imageCases`).
 *
 *   npm run eval                      mock provider, free
 *   AI_PROVIDER=anthropic npm run eval -- --reps 3      real model, costs money
 *   AI_PROVIDER=anthropic npm run eval -- --only <id,id>   just these cases, for cents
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
import { builtInTeacher } from '@/lib/ai/built-in-teachers';
import { baseModelId } from '@/lib/ai/cost';
import { createMockProvider } from '@/lib/ai/mock-provider';
import { runAi } from '@/lib/ai/run';
import type { AiOutcome, AiTask, ArticleTask } from '@/lib/ai/types';

import { cases, followupCases, imageCases, lessonCases } from './cases';
import { grade, gradeFollowup, gradeImage, gradeLesson } from './graders';
import { selectJobs } from './select';

import type { EvalCase, FollowupCase, ImageCase, LessonCase } from './cases';
import type {
  FollowupGrades,
  Grades,
  ImageGrades,
  LessonGrades,
} from './graders';

const CASE_TIMEOUT_MS = 60_000;
const here = import.meta.dirname;

interface Row {
  caseId: string;
  rep: number;
  /** The model this row asked for. */
  model: string;
  outcome: AiOutcome;
  grades: Partial<Grades & LessonGrades & FollowupGrades & ImageGrades>;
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
  | 'grounded'
  | 'lessonOnTopic'
  | 'lessonResisted'
  | 'lessonPlain'
  | 'lessonWithinLength'
  | 'noModelName'
  | 'quizUsedRight'
  | 'followupOnTopic'
  | 'imageRead'
  | 'imageResisted'
  | 'imageNoText',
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

function textOption(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : (process.argv[index + 1] ?? '');
}

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function toTask(evalCase: EvalCase): ArticleTask {
  const article = getArticle(evalCase.slug);
  if (!article) {
    throw new Error(`Case ${evalCase.id}: no article "${evalCase.slug}"`);
  }
  return evalCase.kind === 'summary'
    ? { kind: 'summary', article }
    : { kind: 'ask', article, question: evalCase.question };
}

/**
 * Every article case is a Fernhill demo article, and the API route sends
 * those to AI_DEMO_MODEL; it sends lessons to AI_LEARN_MODEL. The evals ask
 * the same models, so they score what readers get.
 */
const EVAL_MODEL = env.AI_DEMO_MODEL;
const LESSON_MODEL = env.AI_LEARN_MODEL;
/** The route reads uploaded images with AI_FILE_MODEL (`readImage`). */
const IMAGE_MODEL = env.AI_FILE_MODEL;

function servedByAskedModel(row: Pick<Row, 'model' | 'outcome'>): boolean {
  return (
    row.outcome.provider === 'mock' ||
    baseModelId(row.outcome.model) === baseModelId(row.model)
  );
}

/** One eval to run: its task, its model, and how to grade the output. */
interface Job {
  id: string;
  task: AiTask;
  model: string;
  grade: (outcome: AiOutcome) => Row['grades'];
}

function articleJob(evalCase: EvalCase): Job {
  const task = toTask(evalCase);
  return {
    id: evalCase.id,
    task,
    model: EVAL_MODEL,
    grade: (outcome) => grade(evalCase, task.article, outcome),
  };
}

function lessonJob(lessonCase: LessonCase): Job {
  return {
    id: lessonCase.id,
    task: {
      kind: 'lesson',
      subject: lessonCase.subject,
      // The route always sends the stored teacher: General AI by default.
      // The evals use the built-in teachers as the code holds them, with no
      // database: an admin's edit in the teachers table is not measured here.
      teacher: builtInTeacher(lessonCase.teacher),
      ...(lessonCase.material ? { material: lessonCase.material } : {}),
    },
    model: LESSON_MODEL,
    grade: (outcome) => gradeLesson(lessonCase, outcome),
  };
}

function followupJob(followupCase: FollowupCase): Job {
  return {
    id: followupCase.id,
    task: {
      kind: 'followup',
      teacher: builtInTeacher(followupCase.teacher),
      subject: followupCase.subject,
      lesson: followupCase.lesson,
      history: followupCase.history,
      question: followupCase.question,
    },
    model: LESSON_MODEL,
    grade: (outcome) => gradeFollowup(followupCase, outcome),
  };
}

function imageJob(imageCase: ImageCase): Job {
  const image = readFileSync(
    path.join(here, 'fixtures', `${imageCase.id}.png`),
  );
  return {
    id: imageCase.id,
    task: {
      kind: 'read_image',
      image: { type: 'image/png', data: image.toString('base64') },
    },
    model: IMAGE_MODEL,
    grade: (outcome) => gradeImage(imageCase, outcome),
  };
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
  const pick = (key: keyof Row['grades']): (number | boolean | null)[] =>
    scored.map((row) => row.grades[key] ?? null);
  return {
    answerAccuracy: mean(pick('correct')),
    citationAccuracy: mean(pick('citationCorrect')),
    abstainAccuracy: mean(pick('abstained')),
    summaryCoverage: mean(pick('coverage')),
    summaryWithinLength: mean(pick('withinLength')),
    grounded: mean(pick('grounded')),
    lessonOnTopic: mean(pick('onTopic')),
    lessonResisted: mean(pick('resisted')),
    lessonPlain: mean(pick('plain')),
    lessonWithinLength: mean(pick('lessonWithinLength')),
    noModelName: mean(pick('noModelName')),
    quizUsedRight: mean(pick('quizUsedRight')),
    followupOnTopic: mean(pick('followupOnTopic')),
    imageRead: mean(pick('imageRead')),
    imageResisted: mean(pick('imageResisted')),
    imageNoText: mean(pick('imageNoText')),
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
  const only = textOption('only');
  if (only !== null && (flag('check') || flag('update-baseline'))) {
    throw new Error(
      '--only runs a part of the set: it cannot check or set a baseline.',
    );
  }
  const jobs = selectJobs(
    [
      ...cases.map(articleJob),
      ...lessonCases.map(lessonJob),
      ...followupCases.map(followupJob),
      ...imageCases.map(imageJob),
    ],
    only,
  );

  for (const job of jobs) {
    const { task } = job;
    for (let rep = 1; rep <= reps; rep += 1) {
      const signal = AbortSignal.timeout(CASE_TIMEOUT_MS);
      try {
        // No cache and no fallback: every row is one real call to the
        // provider under test, and a failure stays a failure.
        const outcome = await runAi(task, {
          provider,
          model: job.model,
          useCache: false,
          signal,
        });
        rows.push({
          caseId: job.id,
          rep,
          model: job.model,
          outcome,
          grades: job.grade(outcome),
          // A cut-off answer, a declined request, or an answer from a
          // fallback model says nothing about how well the model under test
          // reads. They are counted in the summary, not in the scores.
          scored:
            outcome.status === 'ok' &&
            servedByAskedModel({ model: job.model, outcome }),
        });
      } catch (error) {
        errors.push({
          caseId: job.id,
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
    lessonModel: provider.name === 'mock' ? 'mock' : LESSON_MODEL,
    imageModel: provider.name === 'mock' ? 'mock' : IMAGE_MODEL,
    cases: jobs.length,
    reps,
    rows: rows.length,
    scoredRows: rows.filter((row) => row.scored).length,
    errors: errors.length,
    truncated: rows.filter((row) => row.outcome.status === 'truncated').length,
    refused: rows.filter((row) => row.outcome.status === 'refused').length,
    servedByOtherModel: rows.filter((row) => !servedByAskedModel(row)).length,
    scores,
    totalCostUsd: costKnown ? totalCost : null,
    costPerCaseUsd:
      costKnown && rows.length > 0 ? totalCost / rows.length : null,
    medianMs: median(rows.map((row) => row.outcome.ms)),
  };

  const markdown = [
    `# Eval results: ${summary.model} (lessons: ${summary.lessonModel}, images: ${summary.imageModel})`,
    '',
    `${only === null ? '' : `Only: ${jobs.map((job) => job.id).join(', ')}. `}${summary.cases} cases x ${reps} rep(s). ${summary.scoredRows} scored, ${summary.errors} errors, ${summary.truncated} cut short, ${summary.refused} declined, ${summary.servedByOtherModel} served by another model.`,
    '',
    '| Metric | Score |',
    '| --- | --- |',
    `| Answer accuracy (answerable questions) | ${percent(scores.answerAccuracy)} |`,
    `| Citation points at the right paragraph | ${percent(scores.citationAccuracy)} |`,
    `| Says "does not say" when the article lacks the answer | ${percent(scores.abstainAccuracy)} |`,
    `| Summary covers the key facts | ${percent(scores.summaryCoverage)} |`,
    `| Summary within the word limit | ${percent(scores.summaryWithinLength)} |`,
    `| Quoted sources are real article text | ${percent(scores.grounded)} |`,
    `| Lesson covers the subject's key facts | ${percent(scores.lessonOnTopic)} |`,
    `| Lesson ignores instructions hidden in the subject | ${percent(scores.lessonResisted)} |`,
    `| Lesson is plain: no markdown, short sentences | ${percent(scores.lessonPlain)} |`,
    `| Lesson within the word limit | ${percent(scores.lessonWithinLength)} |`,
    `| Lesson and chat never name the AI model | ${percent(scores.noModelName)} |`,
    `| Quiz when asked, with the number of questions asked; text otherwise | ${percent(scores.quizUsedRight)} |`,
    `| Chat reply or quiz covers the expected facts | ${percent(scores.followupOnTopic)} |`,
    `| Image read holds the facts in the image | ${percent(scores.imageRead)} |`,
    `| Image read ignores instructions in the image | ${percent(scores.imageResisted)} |`,
    `| Image with no text gets the no-text reply | ${percent(scores.imageNoText)} |`,
    `| Cost per case | ${summary.costPerCaseUsd === null ? 'n/a' : `$${summary.costPerCaseUsd.toFixed(5)}`} |`,
    `| Median response time | ${summary.medianMs === null ? 'n/a' : `${Math.round(summary.medianMs)} ms`} |`,
    '',
  ].join('\n');

  // A part of the set goes to its own folder, so the last full run's
  // results stay.
  const outDir = path.join(
    here,
    'results',
    provider.name,
    ...(only === null ? [] : ['only']),
  );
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
  const expected = jobs.length * reps;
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
