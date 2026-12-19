export const TEACHERS = [
  'general',
  'math',
  'english',
  'science',
  'history',
] as const;
export type Teacher = (typeof TEACHERS)[number];

/** The subject teachers: every teacher but General AI. */
export type SubjectTeacher = Exclude<Teacher, 'general'>;
export const SUBJECT_TEACHERS = TEACHERS.filter(
  (teacher): teacher is SubjectTeacher => teacher !== 'general',
);

/**
 * A stored teacher name, read back. Arithmetic and Advanced Math were folded
 * into Math; an unknown or missing name is General AI.
 */
export function toTeacher(value: string | null | undefined): Teacher {
  if (value === 'arithmetic' || value === 'advanced-math') {
    return 'math';
  }
  return TEACHERS.find((teacher) => teacher === value) ?? 'general';
}

export const TEACHER_NAMES: Record<Teacher, string> = {
  general: 'General AI',
  math: 'Math',
  english: 'English',
  science: 'Science',
  history: 'History',
};

/** What each teacher covers, shown with its card on /learn. */
export const TEACHER_FOCUS: Record<Teacher, string> = {
  general: 'Everyday questions and mixed subjects',
  math: 'Arithmetic, algebra, geometry, and calculus',
  english: 'Grammar, writing, and figurative language',
  science: 'Physics, chemistry, biology, and the natural world',
  history: 'Past events, people, and civilizations',
};

/** Topic chips for each teacher on /learn: the label, and the subject. */
export const TEACHER_STARTERS: Record<
  Teacher,
  { label: string; subject: string }[]
> = {
  general: [
    { label: 'Rainbows', subject: 'How do rainbows form?' },
    { label: 'Fractions', subject: 'How do fractions work?' },
    { label: 'Photosynthesis', subject: 'How does photosynthesis work?' },
  ],
  math: [
    { label: 'Long division', subject: 'How does long division work?' },
    { label: 'Fractions', subject: 'How do fractions work?' },
    { label: 'Derivatives', subject: 'What is a derivative?' },
  ],
  english: [
    { label: 'Metaphors', subject: 'What is a metaphor?' },
    {
      label: 'Parts of speech',
      subject: 'What are nouns, verbs and adjectives?',
    },
    { label: 'Commas', subject: 'When should I use commas in a sentence?' },
  ],
  science: [
    { label: 'Photosynthesis', subject: 'How does photosynthesis work?' },
    { label: 'Gravity', subject: 'How does gravity work?' },
    { label: 'Rainbows', subject: 'How do rainbows form?' },
  ],
  history: [
    { label: 'Ancient Rome', subject: 'Why did the Roman Empire fall?' },
    { label: 'The Silk Road', subject: 'What was the Silk Road?' },
    { label: 'The Moon landing', subject: 'How did the Moon landing happen?' },
  ],
};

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
 * teacher then answers it, and stays the same.
 */
export function asksForAnotherTeacher(message: string): boolean {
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

// Match the skill first. A poem about the moon is still a writing lesson.
// Then words that mean one subject only, then science, and last the math
// words that everyday questions also use ("the area of a cell", "cells
// divide"). A wrong suggestion is worse than none: General AI may switch to
// it, and the session then keeps that teacher.
export function suggestTeacher(subject: string): Teacher {
  if (
    /\b(english(?! (?:civil war|history))|grammar|phonics|vocabulary|spelling|pronouns?|pronounce|pronunciation|punctuation|reading (?:skills?|comprehension|aloud|books?|a book)|learn(?:ing)? to read|writing|write a (?:story|letter|paragraph)|sentences?|essays?|poems?|poetry|verbs?|adjectives?|nouns?|syllables?|metaphors?|synonyms?|antonyms?|past tense|rhyme|spell|comprehension)\b/i.test(
      subject,
    )
  ) {
    return 'english';
  }
  if (
    /\b(history|historical|historians?|ancient|medieval|middle ages|renaissance|civilizations?|empires?|dynast(?:y|ies)|colonies|colonization|revolutions?|wars?|ww[12]|wwii?|battles?|treaties|civil rights|abolition|slavery|great depression|berlin wall|silk road|magna carta|declaration of independence|primary sources?|roman republic|moon landing|stone age|bronze age|iron age)\b/i.test(
      subject,
    )
  ) {
    return 'history';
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
