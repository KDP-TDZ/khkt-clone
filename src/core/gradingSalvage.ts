/**
 * Salvages complete entries from a JSON payload that was cut off mid-generation
 * (`finish_reason: "length"` / max_tokens) during knowledge grading.
 *
 * Why: an AI grader that emits 30 claims and gets cut off on claim 31 still delivered 30 usable,
 * fully-verifiable claims. Throwing them away forces a full (expensive) re-grade and, in the worst
 * case, leaves the student with no report at all. We only ever accept *complete* objects and then
 * re-validate every field, so nothing partial or fabricated can leak into the final report.
 *
 * The hard rule enforced here: salvage is a last resort. Callers must only use the result when it
 * is structurally sound AND covers all student blocks that were assigned to this grading call.
 * Otherwise the payload is still rejected (see `assertSalvagedGradingCoversAssignedBlocks`).
 */

export interface SalvedGradingPayload<T> {
  claims: T[];
  coverageItems: Record<string, unknown>[];
  strengths: Record<string, unknown>[];
  weaknesses: Record<string, unknown>[];
  suggestions: Record<string, unknown>[];
  /** Names of the top-level arrays that were cut off before their closing bracket. */
  truncatedSections: string[];
}

function stripThinkAndFences(raw: string): string {
  const noThink = (raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!noThink) return '';
  const fenced = noThink.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  return (fenced && fenced[1] ? fenced[1] : noThink).trim();
}

/**
 * Extracts every *complete* `{...}` object that appears inside `sectionKey`'s array.
 * Returns what it found plus whether that array actually closed.
 */
function extractSectionObjects(
  body: string,
  sectionKey: string
): { items: Record<string, unknown>[]; present: boolean; closed: boolean } {
  const keyMatch = new RegExp(`"${sectionKey}"\\s*:\\s*\\[`, 'i').exec(body);
  if (!keyMatch) return { items: [], present: false, closed: false };

  const arrayStart = keyMatch.index + keyMatch[0].length - 1;
  const items: Record<string, unknown>[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objStart = -1;
  let closed = false;

  for (let i = arrayStart + 1; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart >= 0) {
        const slice = body.slice(objStart, i + 1);
        try {
          const parsed = JSON.parse(slice) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            items.push(parsed as Record<string, unknown>);
          }
        } catch {
          // Incomplete / invalid object — rest of the array is unusable, stop here.
          return { items, present: true, closed: false };
        }
        objStart = -1;
      }
      continue;
    }
    // A ']' at depth 0 closes the array we started from.
    if (ch === ']' && depth === 0) {
      closed = true;
      break;
    }
    // Malformed structure (e.g. a stray ',' before any object) — bail out cleanly.
    if (depth < 0) break;
  }

  return { items, present: true, closed };
}

function coerceObjectArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)
  );
}

/**
 * Best-effort recovery of a truncated grading payload.
 * Always returns a well-formed envelope (possibly with zero claims) so callers decide what to do.
 */
export function salvageTruncatedGradingPayload(rawText: string): SalvedGradingPayload<Record<string, unknown>> {
  const body = stripThinkAndFences(rawText);
  if (!body) {
    return {
      claims: [],
      coverageItems: [],
      strengths: [],
      weaknesses: [],
      suggestions: [],
      truncatedSections: [],
    };
  }

  // Fast path: the payload may be complete even though the provider flagged `length`
  // (e.g. the cut happened after the closing brace, during trailing whitespace/reasoning).
  const firstBrace = body.indexOf('{');
  const lastBrace = body.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(body.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
      if (Array.isArray(parsed.claims)) {
        return {
          claims: coerceObjectArray(parsed.claims),
          coverageItems: coerceObjectArray(parsed.coverageItems),
          strengths: coerceObjectArray(parsed.strengths),
          weaknesses: coerceObjectArray(parsed.weaknesses),
          suggestions: coerceObjectArray(parsed.suggestions),
          truncatedSections: [],
        };
      }
    } catch {
      // fall through to section-by-section salvage
    }
  }

  const claimsSection = extractSectionObjects(body, 'claims');
  const coverageSection = extractSectionObjects(body, 'coverageItems');
  const strengthsSection = extractSectionObjects(body, 'strengths');
  const weaknessesSection = extractSectionObjects(body, 'weaknesses');
  const suggestionsSection = extractSectionObjects(body, 'suggestions');

  // Only sections that actually appeared but never closed are "truncated".
  // A section the model never emitted at all is simply absent (handled by callers' validation).
  const truncatedSections = [
    claimsSection.present && !claimsSection.closed ? 'claims' : '',
    coverageSection.present && !coverageSection.closed ? 'coverageItems' : '',
    strengthsSection.present && !strengthsSection.closed ? 'strengths' : '',
    weaknessesSection.present && !weaknessesSection.closed ? 'weaknesses' : '',
    suggestionsSection.present && !suggestionsSection.closed ? 'suggestions' : '',
  ].filter(Boolean);

  return {
    claims: claimsSection.items,
    coverageItems: coverageSection.items,
    strengths: strengthsSection.items,
    weaknesses: weaknessesSection.items,
    suggestions: suggestionsSection.items,
    truncatedSections,
  };
}

/**
 * Normalizes one salvaged claim into the grading contract.
 * Returns null when the object is too malformed to be trusted (no verbatim source text).
 */
export function normalizeSalvagedClaim(
  raw: Record<string, unknown>
): {
  blockId?: string;
  sourcePage: number;
  sourceText: string;
  chapter: string;
  concept: string;
  importanceWeight: number;
  evaluationStatus: string;
  explanation: string;
  correctKnowledge: string;
  errorSpan?: string;
  shortFix?: string;
  matchedChunkId?: string;
} | null {
  const sourceText = typeof raw.sourceText === 'string' ? raw.sourceText.trim() : '';
  if (!sourceText) return null;

  const status = typeof raw.evaluationStatus === 'string' ? raw.evaluationStatus.trim().toUpperCase() : '';
  if (!status) return null;

  const pageRaw = Number(raw.sourcePage);
  const weightRaw = Number(raw.importanceWeight);
  const blockId = typeof raw.blockId === 'string' && raw.blockId.trim() ? raw.blockId.trim() : undefined;

  return {
    ...(blockId ? { blockId } : {}),
    sourcePage: Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1,
    sourceText,
    chapter: typeof raw.chapter === 'string' ? raw.chapter : '',
    concept: typeof raw.concept === 'string' ? raw.concept : '',
    importanceWeight: weightRaw === 3 ? 3 : weightRaw === 1 ? 1 : 2,
    evaluationStatus: status,
    explanation: typeof raw.explanation === 'string' ? raw.explanation : '',
    correctKnowledge: typeof raw.correctKnowledge === 'string' ? raw.correctKnowledge : '',
    ...(typeof raw.errorSpan === 'string' && raw.errorSpan.trim()
      ? { errorSpan: raw.errorSpan.trim() }
      : {}),
    ...(typeof raw.shortFix === 'string' && raw.shortFix.trim() ? { shortFix: raw.shortFix.trim() } : {}),
    ...(typeof raw.matchedChunkId === 'string' && raw.matchedChunkId.trim()
      ? { matchedChunkId: raw.matchedChunkId.trim() }
      : {}),
  };
}

/**
 * A salvaged (cut-off) grading may only be accepted when it covered *every* block that was assigned
 * to the call. Otherwise the student would silently receive a report describing only the first N
 * blocks of their document — worse than an honest "please retry".
 *
 * `coverageProbe` should be the block-list coverage checker (`findUncoveredGradableBlocks`), which
 * also matches claims that omit `blockId` via verbatim-text overlap — models very often do that.
 */
export function findUncoveredAssignedBlockIds(
  assignedBlockIds: string[],
  claims: Array<{ blockId?: string; blockIds?: string[] }>,
  coverageProbe?: (claimList: Array<{ blockId?: string; blockIds?: string[] }>) => string[]
): string[] {
  if (coverageProbe) {
    return coverageProbe(claims);
  }
  const covered = new Set<string>();
  for (const claim of claims) {
    if (claim.blockId) covered.add(claim.blockId);
    for (const id of claim.blockIds || []) covered.add(id);
  }
  return assignedBlockIds.filter((id) => !covered.has(id));
}
