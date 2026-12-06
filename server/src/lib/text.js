// Small text helpers shared by routes and the mock AI.

const LEADING_FILLER =
  /^(please\s+)?((build|create|make|generate|design|i want|i need)\s+(me\s+)?)?((a|an|the)\s+)?(modern\s+|simple\s+|beautiful\s+|responsive\s+)*(((landing\s+page|portfolio|website|web\s*site|site|page)\s+)+(for|about|of)\s+)?((a|an|the|my)\s+)?/i;

const STOP_WORDS = new Set(['in', 'for', 'with', 'and', 'of', 'the', 'a', 'an', 'to', 'at', 'on', 'that', 'my']);

/** "Build a landing page for a coffee shop in Goa" -> "Coffee Shop In Goa" */
export function nameFromPrompt(prompt) {
  const cleaned = prompt.trim().replace(LEADING_FILLER, '').replace(/[^\p{L}\p{N}\s&'-]/gu, ' ');
  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 4);
  // Don't end on a dangling word: "Coffee Roastery In" -> "Coffee Roastery".
  while (words.length > 1 && STOP_WORDS.has(words.at(-1).toLowerCase())) words.pop();
  if (!words.length) return 'Untitled Website';
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ').slice(0, 80);
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Safe to drop inside a <script>: JSON string with "<" escaped so "</script>" can't appear. */
export function jsString(str) {
  return JSON.stringify(String(str)).replace(/</g, '\\u003c');
}
