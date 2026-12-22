/**
 * Teachers: what the pages and the prompts need to know about them. The
 * teachers live in the `teachers` table (src/lib/teachers/store.ts), so this
 * module holds only their shape and the rules that use it. It has no
 * database code: the browser uses it too.
 */
import { MAX_FOLLOWUP_CHARS, MAX_SUBJECT_CHARS } from '@/lib/sources/limits';

/** A teacher's slug, such as 'math'. */
export type Teacher = string;

/** The teacher of a session with none: it takes every subject. */
export const GENERAL = 'general';

/**
 * The icons a teacher may have. A teacher made by the AI picks one, so the
 * list is fixed: the page draws only icons it knows.
 */
export const TEACHER_ICONS = [
  'sparkle',
  'geometry',
  'integral',
  'calculator',
  'flask',
  'book',
  'edit',
  'web',
  'landmark',
  'lesson',
  'question',
  'summary',
  'pulse',
  'coin',
  'layers',
  'branch',
  'chain',
  'team',
  'person',
  'clock',
  'home',
] as const;
export type TeacherIcon = (typeof TEACHER_ICONS)[number];

/** The colour pairs of the teacher emblems (src/components/teacher-emblem). */
export const TEACHER_TONES = [
  'rose',
  'violet',
  'green',
  'amber',
  'clay',
  'blue',
  'teal',
  'slate',
  'plum',
  'olive',
] as const;
export type TeacherTone = (typeof TEACHER_TONES)[number];

/** A topic chip on /learn: its label, and the subject it fills in. */
export interface TeacherStarter {
  label: string;
  subject: string;
}

/** What a page shows of a teacher, and what picks it for a subject. */
export interface TeacherCard {
  slug: Teacher;
  name: string;
  /** One line: what the teacher covers. */
  focus: string;
  icon: TeacherIcon;
  tone: TeacherTone;
  starters: TeacherStarter[];
  /**
   * Words or short phrases that mean this teacher's subject. A subject with
   * one of them is suggested to this teacher (`suggestTeacher`).
   */
  keywords: string[];
}

/** A whole teacher: its card and its part of the system prompt. */
export interface TeacherProfile extends TeacherCard {
  role: string;
  /** What the teacher does, in order. */
  steps: string[];
  /** This teacher's own rules. The shared rules are in teacher-prompts.ts. */
  rules: string[];
  /** One worked reply in plain text. */
  example: string;
  /** Goes up with each edit, so the lesson cache does not serve an old one. */
  version: number;
}

/**
 * A stored teacher name, read back. Arithmetic and Advanced Math were folded
 * into Math. English, which taught grammar and writing, is now Writing.
 * History has no teacher of its own any more: its lessons are General AI.
 * A missing name is General AI. Any other name is kept: the teachers table
 * says whether it still exists.
 */
export function toTeacher(value: string | null | undefined): Teacher {
  if (value === 'arithmetic' || value === 'advanced-math') {
    return 'math';
  }
  if (value === 'english') {
    return 'writing';
  }
  if (value === null || value === undefined || value === 'history') {
    return GENERAL;
  }
  return value;
}

/**
 * Old names that `toTeacher` reads as another teacher. A new teacher never
 * gets one of these slugs, or old lessons would change teacher.
 */
export const RETIRED_TEACHER_SLUGS = [
  'arithmetic',
  'advanced-math',
  'english',
  'history',
];

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The teacher whose keyword is in the subject, as a whole word. */
function keywordMatch(
  subject: string,
  teachers: readonly Pick<TeacherCard, 'slug' | 'keywords'>[],
): Teacher | undefined {
  for (const teacher of teachers) {
    if (teacher.slug === GENERAL) {
      continue;
    }
    for (const keyword of teacher.keywords) {
      const word = keyword.trim();
      if (
        word !== '' &&
        new RegExp(
          `(?<![\\p{L}\\p{N}])${escaped(word)}(?![\\p{L}\\p{N}])`,
          'iu',
        ).test(subject)
      ) {
        return teacher.slug;
      }
    }
  }
  return undefined;
}

/**
 * The teacher that fits a subject, among `teachers` (the ones a learner can
 * pick now). First a teacher's own keywords, then the rules for the six
 * built-in teachers. No fit: General AI. A wrong suggestion is worse than
 * none: General AI may switch to it, and the session then keeps it. Only the
 * start of a long subject is read, as for the AI's pick: the form asks on
 * each keystroke.
 */
export function suggestTeacher(
  wholeSubject: string,
  teachers: readonly Pick<TeacherCard, 'slug' | 'keywords'>[],
): Teacher {
  const subject = wholeSubject.slice(0, MAX_SUBJECT_CHARS);
  const byKeyword = keywordMatch(subject, teachers);
  if (byKeyword !== undefined) {
    return byKeyword;
  }
  const builtIn = builtInSuggestion(subject);
  return teachers.some((teacher) => teacher.slug === builtIn)
    ? builtIn
    : GENERAL;
}

/**
 * The teacher a General AI lesson may switch to, among `teachers`. The one
 * saved when the lesson was made (Jev's pick, `saved`) decides; a lesson
 * with none saved asks the keywords. A saved teacher the learner can no
 * longer pick gives none. The lesson page and the server both use this, so
 * the button and the check agree.
 */
export function lessonSuggestion(
  subject: string,
  saved: Teacher | undefined,
  teachers: readonly Pick<TeacherCard, 'slug' | 'keywords'>[],
): Teacher {
  if (saved === undefined) {
    return suggestTeacher(subject, teachers);
  }
  return saved !== GENERAL && teachers.some((card) => card.slug === saved)
    ? saved
    : GENERAL;
}

/**
 * A subject teacher's whole reply to a follow-up on another subject. The
 * lesson page shows it with a link to start a new session.
 */
export const OTHER_SUBJECT_REPLY =
  'That question is about a different subject. Start a new session to learn it with the right teacher.';

/** True when a reply is the other-subject reply, give or take spaces. */
export function isOtherSubjectReply(answer: string): boolean {
  return answer.trim() === OTHER_SUBJECT_REPLY;
}

/**
 * A message that asks for another teacher, such as "switch to the math
 * teacher". The lesson page answers it itself: a session keeps one teacher.
 * It must read as a request ("Can you…", "I want…", "Switch…") and name the
 * teacher near the verb, so a real question such as "What are the different
 * agents of erosion?" still goes to the AI. A missed request is fine: the
 * teacher then answers it, and stays the same. A long message is a pasted
 * text, which can hold "a new teacher" anywhere: it goes to the AI.
 */
export function asksForAnotherTeacher(message: string): boolean {
  if (message.length > MAX_FOLLOWUP_CHARS) {
    return false;
  }
  const request =
    /^\s*(?:please|can|could|would|will|may|i|i'd|i'm|let|let's|switch|change|swap|replace|use|give|get)\b/i;
  const switchTo =
    /\b(?:switch|change|swap|replace)\b(?:\s+[\w']+){0,3}\s+(?:teacher|tutor)s?\b/i;
  const another =
    /\b(?:another|different|new|other)\s+(?:[\w']+\s+)?(?:teacher|tutor)\b/i;
  return (
    request.test(message) && (switchTo.test(message) || another.test(message))
  );
}

const LANGUAGES =
  'spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|arabic|russian|hindi|latin|greek';

/**
 * A subject about learning a language. A language name alone is not enough:
 * "the French Revolution" and "Latin America" are not language lessons.
 */
function asksAboutLanguage(subject: string): boolean {
  const learn = new RegExp(
    `\\b(?:learn(?:ing)?|speak(?:ing)?|practi[cs]e)\\s+(?:to speak\\s+|some\\s+|basic\\s+)?(?:english|${LANGUAGES})\\b(?!\\s+(?:history|culture|food|art|literature))`,
    'i',
  );
  const part = new RegExp(
    `\\b(?:${LANGUAGES})\\s+(?:words?|verbs?|nouns?|adjectives?|grammar|vocabulary|phrases?|lessons?|language|alphabet|pronunciation|sentences?|numbers|greetings|tenses?|accents?)\\b`,
    'i',
  );
  const inLanguage = new RegExp(
    `\\bin\\s+(?:${LANGUAGES})\\s*(?:[?.!,]|$)`,
    'i',
  );
  return (
    learn.test(subject) ||
    part.test(subject) ||
    inLanguage.test(subject) ||
    /\b(how do (?:you|i|we) say|(?:foreign|second|new) language|learn(?:ing)? (?:a|another) language|esl|english (?:pronunciation|phrases?|lessons?)|verb conjugations?|conjugat(?:e|ing) (?:\w+ )?verbs?)\b/i.test(
      subject,
    ) ||
    // In biology, cells translate RNA: that is a science question.
    (/\btranslat(?:e|ing)\b/i.test(subject) &&
      !/\b(m?rna|dna|proteins?|ribosomes?|codons?|genes?)\b/i.test(subject))
  );
}

// Match the skill first. A poem about the moon is still a writing lesson.
// A new language comes before writing ("Spanish verbs"), and the words that
// mean writing come before reading ("Write a poem"). Then the past: it has
// no teacher, and its words must not go to science ("the Iron Age", "the
// Moon landing"). Then words that mean one subject only, then science, and
// last the math words that everyday questions also use ("the area of a
// cell", "cells divide"). A wrong suggestion is worse than none: General AI
// may switch to it, and the session then keeps that teacher.
function builtInSuggestion(subject: string): string {
  if (asksAboutLanguage(subject)) {
    return 'language';
  }
  if (
    /\b(write|writing|rewrite|proofread|essays?|grammar|punctuation|commas?|apostrophes?|spelling|spell|parts of speech|cover letter|book report|thesis statement)\b/i.test(
      subject,
    )
  ) {
    return 'writing';
  }
  if (
    /\b(reading (?:skills?|comprehension|aloud|books?|a book)|learn(?:ing)? to read|phonics|comprehension|main idea|metaphors?|similes?|figurative language|poems?|poetry|rhymes?|syllables?|vocabulary|synonyms?|antonyms?|pronounce|pronunciation|what does (?:this|that|the) (?:word|sentence|passage|poem|text|paragraph|story|line|phrase) mean|understand (?:a|an|this|the|my) (?:poem|story|article|passage|text|book|chapter|textbook))\b/i.test(
      subject,
    )
  ) {
    return 'reading';
  }
  if (
    /\b(sentences?|paragraphs?|verbs?|adjectives?|adverbs?|nouns?|pronouns?|past tense)\b/i.test(
      subject,
    )
  ) {
    return 'writing';
  }
  if (
    /\b(history|historical|historians?|ancient|medieval|middle ages|renaissance|civilizations?|empires?|dynast(?:y|ies)|colonies|colonization|revolutions?|wars?|ww[12]|wwii?|battles?|treaties|civil rights|abolition|slavery|great depression|berlin wall|silk road|magna carta|declaration of independence|primary sources?|roman republic|moon landing|stone age|bronze age|iron age)\b/i.test(
      subject,
    )
  ) {
    return 'general';
  }
  if (
    /\b(math|maths|mathematics|advanced math|algebra|calculus|proofs?|prove|theorems?|derivatives?|differentiate|integrals?|integrate|limits? of|matrices|matrix|vectors?|quadratics?|polynomials?|logarithms?|trigonometry|solve for|(?:linear|quadratic|exponential|inverse|trigonometric) functions?|(?<!chemical )equations?|linear systems|factorization|fractions?|decimals?|percent(?:age)?s?|ratios?|probability|statistics|geometry|perimeter|triangles?|word problems?|compound interest|square roots?|arithmetic|addition|subtraction|multiplication|times tables?|long division|place value|regrouping|number lines?)\b|\bf\(x\)|(?:\d|[=+\-*/])\s*[xyz]\b(?!\s*\d)|\b[xyz]\s*[=+^*/²-]|%|\d+\/\d+.*\d+\/\d+|\d\s*[-+×÷*/x]\s*\d|\d+\s+(?:plus|minus|times|divided by)\s+\d+/i.test(
      subject,
    )
  ) {
    return 'math';
  }
  if (
    /\b(science|biology|chemistry|chemicals?|periodic table|chemical elements?|compounds?|metals?|iron|oxygen|hydrogen|carbon|acids?|reactions?|protons?|electrons?|neutrons?|human body|heart|temperature|thermometers?|blood|bones?|brain|lungs?|liver|organs?|muscles?|physics|astronomy|geology|photosynthesis|plants?|leaves|animals?|cells?|dna|evolution|vaccines?|germs?|atoms?|molecules?|gravity|energy|electricity|magnets?|light|sound|water|weather|rainbows?|rain|clouds?|sky|tides?|moon|sun|earth|planets?|stars?|black holes?|volcano(?:es)?|earthquakes?|glaciers?)\b/i.test(
      subject,
    )
  ) {
    return 'science';
  }
  if (
    /\b(area|angles?|circles?|averages?|proportions?|add|adding|subtract|subtracting|multiply|multiplying|divide|dividing|division|counting)\b/i.test(
      subject,
    )
  ) {
    return 'math';
  }
  return 'general';
}
