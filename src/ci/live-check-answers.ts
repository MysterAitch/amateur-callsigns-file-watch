/**
 * What the check of the live site waits for after a look-up on the front page,
 * shared with the callsign page's own tests so that a change to the page which
 * the check would trip over fails before it is merged. On 1 January 2027 the
 * page stopped showing what the check waited for, and only the deploy said so.
 */

// On no page until a look-up has worked.
export const CALLSIGN_ANSWER = { typed: 'M7TEE', selector: '[data-section="fast-answer"]' };

// The only sign that the index of suffixes was built and read: without it the
// page still answers, as it does for any text it holds no record of.
export const SUFFIX_ANSWER = { typed: 'TEE', selector: '.suffix-table' };
