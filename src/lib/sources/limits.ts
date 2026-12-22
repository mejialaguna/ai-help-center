// Shared by the server and the browser form, so this file imports nothing.

/** Bounds the cost of one AI request on a document a visitor brings. */
export const MAX_DOCUMENT_CHARS = 20_000;
/** Less than this is not worth a session. */
export const MIN_DOCUMENT_CHARS = 80;
/**
 * The most text the paste box sends. Text past MAX_DOCUMENT_CHARS is cut on
 * the server, and the page says so.
 */
export const MAX_PASTE_CHARS = 200_000;
/** The longest follow-up question on a Learn lesson. */
export const MAX_FOLLOWUP_CHARS = 1000;
