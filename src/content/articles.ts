/**
 * Demo content. Fernhill is an invented invoicing product, and every rule
 * and number below is made up for this project. Invented content also keeps
 * the evals honest: a model cannot answer these questions from memory, only
 * from the article text.
 */
export interface Article {
  slug: string;
  section: string;
  title: string;
  /** Empty for a page a visitor brought. */
  intro: string;
  /** Absent for a page a visitor brought. */
  updated?: string;
  /**
   * A visitor's web page: its writer and publish day (YYYY-MM-DD), from the
   * page's metadata, when found. Shown to the reader; the AI does not get
   * them.
   */
  author?: string;
  published?: string;
  /** A visitor's web page: the page's own audio of the article, an https link. */
  audio?: string;
  /** One-tap questions the article answers. Absent for a visitor's page. */
  suggestions?: string[];
  paragraphs: string[];
}

export const articles: Article[] = [
  {
    slug: 'payment-reminders',
    section: 'Invoices',
    title: 'Set up automatic payment reminders',
    intro:
      'Let Fernhill email your customers before and after an invoice is due.',
    updated: '2026-01-14',
    suggestions: [
      'How do I turn reminders on?',
      'When do reminders stop?',
      'Which plans include automatic reminders?',
    ],
    paragraphs: [
      'Fernhill can email your customers when an invoice is close to or past its due date. Reminders are off by default. To turn them on, go to Settings, then Invoices, then Reminders.',
      'The default schedule sends three reminders: 3 days before the due date, on the due date, and 7 days after it. You can change these dates. An invoice can have at most 5 reminders.',
      'Reminders stop as soon as an invoice is marked paid or void. A partial payment does not stop them. The next email shows the balance that is still due.',
      'Emails go out at 9 a.m. in the time zone of the customer. If a customer has no time zone on file, Fernhill uses the time zone of your account.',
      'Automatic reminders are part of the Standard and Pro plans. On the Free plan you can send reminders manually, up to 10 per month.',
      'To leave one customer out, open the customer profile and turn off the Send reminders switch. The setting applies to every future invoice for that customer.',
    ],
  },
  {
    slug: 'export-data',
    section: 'Account',
    title: 'Export your data',
    intro: 'Download your invoices, customers, and payments as a file.',
    updated: '2026-02-03',
    suggestions: [
      'Who can export data?',
      'How long does the download link work?',
      'How do I get receipt images?',
    ],
    paragraphs: [
      'You can export your invoices, customers, and payments as a CSV or JSON file. Only account owners and admins can start an export.',
      'Go to Settings, then Data, then Export. Pick the records you want and a date range. One export can cover up to 24 months.',
      'A small export is ready in a few minutes. An export from a large account can take up to 2 hours. Fernhill emails you a download link when the file is ready.',
      'The download link works for 7 days. After that Fernhill deletes the file from its servers. You can start a new export at any time.',
      'Each account can run 3 exports per day. Attachments such as receipt images are not part of a CSV or JSON export. To get them, choose Full archive, which produces a ZIP file.',
      'Exports are encrypted while they travel to you. The file itself has no password, so store it in a safe place.',
    ],
  },
  {
    slug: 'refunds-credit-notes',
    section: 'Payments',
    title: 'Refunds and credit notes',
    intro:
      'Give money back to a customer, or give them credit toward a later invoice.',
    updated: '2026-04-21',
    suggestions: [
      'How long does a card refund take?',
      'Can I refund a payment after 180 days?',
      'Is the processing fee returned?',
    ],
    paragraphs: [
      'You can refund a paid invoice in full or in part from the invoice page. A refund always goes back to the payment method the customer used.',
      'A card refund takes 5 to 10 business days to show on the statement of the customer. A refund to a bank account takes 3 business days.',
      'You can refund a payment for up to 180 days after it was made. After that, issue a credit note in its place.',
      'A credit note lowers what the customer owes on future invoices. It does not move any money. Credit notes never expire.',
      'The processing fee on the original payment is not returned when you refund. On a $100 payment with a 2.9 percent fee, you received $97.10, and a full refund takes $100 from your balance.',
      'If your Fernhill balance is lower than the refund, the refund is held as pending until the balance covers it. A refund that is still pending after 14 days is cancelled.',
    ],
  },
  {
    slug: 'team-roles',
    section: 'Team',
    title: 'Invite teammates and set roles',
    intro: 'Add people to your account and choose what each of them can do.',
    updated: '2026-05-09',
    suggestions: [
      'What can a Viewer do?',
      'How long is an invitation valid?',
      'How much does an extra seat cost?',
    ],
    paragraphs: [
      'You add teammates from Settings, then Team. Each person gets an email invitation. The invitation is valid for 72 hours.',
      'Fernhill has four roles: Owner, Admin, Member, and Viewer. Every account has exactly one Owner.',
      'Admins can change billing settings and invite people. Members can create and send invoices but cannot change settings. Viewers can only read.',
      'The Free plan has 2 seats. The Standard plan has 10 seats, and each extra seat costs $8 per month.',
      'To hand the account to someone else, the Owner picks an Admin under Settings, then Team, then Transfer ownership. The new Owner must accept within 7 days.',
      'Removing a teammate does not delete the invoices they created. Those invoices stay in the account and keep the name of the person who made them.',
    ],
  },
];

export function getArticle(slug: string): Article | undefined {
  return articles.find((article) => article.slug === slug);
}

/** The exact text sent to the model. Citations index into this string. */
export function articleText(article: Article): string {
  return article.paragraphs.join('\n\n');
}
