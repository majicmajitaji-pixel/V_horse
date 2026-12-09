/**
 * Smart max-2-line layout & auto-fit sizing helpers for Magical Girl Title Telops.
 * Shared between DOM rendering (AvatarStage) and HTML5 Canvas recording (useStageRecorder)
 * so preview and exported video match cleanly without awkward 1-character orphan wraps.
 */

const PREFERRED_BREAK_AFTER = new Set([
  '！',
  '!',
  '？',
  '?',
  '☆',
  '★',
  '♪',
  '♡',
  '・',
  '、',
  '。',
  '：',
  ':',
  '／',
  '/',
  '｜',
  '|',
  ' ',
  '　',
  'の',
  'は',
  'が',
  'を',
  'に',
  'で',
  'と',
]);

/** Estimate visual width weight in full-width Japanese character units. */
export function measureCharWeight(text: string): number {
  let weight = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x007e || (code >= 0xff61 && code <= 0xff9f)) {
      weight += ch === ' ' ? 0.38 : 0.58;
    } else {
      weight += 1.0;
    }
  }
  return weight;
}

/**
 * Splits text into at most 2 well-balanced lines:
 * - Always respects explicit user newlines (merging 3+ lines into line 2 so max 2 lines).
 * - Keeps short/medium text on 1 crisp line.
 * - Splits longer single-line text near the visual midpoint at natural Japanese boundaries
 *   so 1-character orphan lines never occur.
 */
export function splitMagicalTwoLines(
  rawText: string,
  fallback: string,
  singleLineWeightLimit: number,
): string[] {
  const cleaned = rawText.trim() || fallback;
  const explicitLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (explicitLines.length >= 2) {
    return [explicitLines[0], explicitLines.slice(1).join(' ')];
  }

  const single = explicitLines[0] ?? fallback;
  const totalWeight = measureCharWeight(single);
  if (totalWeight <= singleLineWeightLimit) {
    return [single];
  }

  const chars = Array.from(single);
  if (chars.length <= 3) {
    return [single];
  }

  const target = totalWeight / 2;
  let bestIdx = Math.ceil(chars.length / 2);
  let bestScore = Number.POSITIVE_INFINITY;

  let accWeight = 0;
  for (let i = 1; i < chars.length - 1; i += 1) {
    accWeight += measureCharWeight(chars[i - 1]);
    const leftLen = i;
    const rightLen = chars.length - i;
    // Never create a 1-character orphan line on either side
    if (leftLen < 2 || rightLen < 2) continue;

    const dist = Math.abs(accWeight - target);
    const prevChar = chars[i - 1];
    const bonus = PREFERRED_BREAK_AFTER.has(prevChar) ? -0.9 : 0;
    const score = dist + bonus;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  const line1 = chars.slice(0, bestIdx).join('').trim();
  const line2 = chars.slice(bestIdx).join('').trim();
  if (!line1 || !line2) return [single];
  return [line1, line2];
}

/**
 * Computes an auto-fit font size in `cqw` (percentage of frame width) so every fitted line
 * renders cleanly on a single non-wrapping row inside the frame's inner plate.
 */
export function computeAutoFitCqw(
  lines: string[],
  innerWidthCqw: number,
  maxSingleLineCqw: number,
  maxTwoLineCqw: number,
  minCqw: number,
): number {
  const longestWeight = Math.max(
    1,
    ...lines.map((l) => measureCharWeight(l)),
  );
  // Reserve slight horizontal breathing room for letter-spacing & double outline stroke
  const widthFit = (innerWidthCqw * 0.92) / (longestWeight * 1.05);
  const cap = lines.length > 1 ? maxTwoLineCqw : maxSingleLineCqw;
  const clamped = Math.max(minCqw, Math.min(cap, widthFit));
  return Number(clamped.toFixed(2));
}
