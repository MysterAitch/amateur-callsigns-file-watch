/**
 * Puts a built block in the place a hand-written page keeps for it.
 *
 * Stops the build where the page does not have that place: left alone, it would
 * be published saying that the block is yet to be generated.
 *
 * The block goes in as it is. `String.replace` with a string reads `$&`, `$'`,
 * and the like in it as instructions, and these blocks quote what Ofcom's files
 * hold, which can be any text.
 */
export function fillPlaceholder(html: string, placeholder: string, block: string, page: string): string {
  if (!html.includes(placeholder)) throw new Error(`placeholder not found in ${page}: ${placeholder}`);
  return html.replaceAll(placeholder, () => block);
}
