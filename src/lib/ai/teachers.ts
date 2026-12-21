export const TEACHERS = [
  'general',
  'math',
  'science',
  'reading',
  'writing',
  'language',
] as const;
export type Teacher = (typeof TEACHERS)[number];

/** The subject teachers: every teacher but General AI. */
export type SubjectTeacher = Exclude<Teacher, 'general'>;
export const SUBJECT_TEACHERS = TEACHERS.filter(
  (teacher): teacher is SubjectTeacher => teacher !== 'general',
);

/**
 * A stored teacher name, read back. Arithmetic and Advanced Math were folded
 * into Math. English, which taught grammar and writing, is now Writing. An
 * unknown or missing name is General AI: so is History, which has no teacher
 * now.
 */
export function toTeacher(value: string | null | undefined): Teacher {
  if (value === 'arithmetic' || value === 'advanced-math') {
    return 'math';
  }
  if (value === 'english') {
    return 'writing';
  }
  return TEACHERS.find((teacher) => teacher === value) ?? 'general';
}

export const TEACHER_NAMES: Record<Teacher, string> = {
  general: 'General AI',
  math: 'Math',
  science: 'Science',
  reading: 'Reading',
  writing: 'Writing',
  language: 'Language',
};

/** What each teacher covers, shown with its card on /learn. */
export const TEACHER_FOCUS: Record<Teacher, string> = {
  general: 'Everyday questions and mixed subjects',
  math: 'Numbers, fractions, algebra, geometry, calculus, and statistics',
  science: 'Physics, chemistry, biology, earth and space',
  reading: 'Understand a story, a poem, an article, or a textbook page',
  writing: 'Essays, stories, reports, emails, and letters',
  language: 'Learn English, Spanish, French, or another language',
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
  science: [
    { label: 'Photosynthesis', subject: 'How does photosynthesis work?' },
    { label: 'Gravity', subject: 'How does gravity work?' },
    { label: 'Rainbows', subject: 'How do rainbows form?' },
  ],
  reading: [
    { label: 'Metaphors', subject: 'What is a metaphor?' },
    { label: 'Main idea', subject: 'How do I find the main idea of a text?' },
    { label: 'Poems', subject: 'How do I understand a poem?' },
  ],
  writing: [
    { label: 'Essays', subject: 'How do I write a strong essay?' },
    {
      label: 'Parts of speech',
      subject: 'What are nouns, verbs and adjectives?',
    },
    { label: 'Commas', subject: 'When should I use commas in a sentence?' },
  ],
  language: [
    { label: 'Spanish hello', subject: 'How do I say hello in Spanish?' },
    { label: 'French verbs', subject: 'How do French verbs change?' },
    {
      label: 'Learn English',
      subject: 'How do I learn English as a second language?',
    },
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
export function suggestTeacher(subject: string): Teacher {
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
