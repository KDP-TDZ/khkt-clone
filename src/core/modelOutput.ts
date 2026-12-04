/**
 * Pure helpers for interpreting raw model output (finish reasons / truncation, JSON sanitation).
 *
 * Rationale: when an OpenAI-compatible provider stops generating because it hit
 * `max_tokens`/`max_completion_tokens` (`finish_reason: "length"`), the JSON payload is cut
 * mid-object. Downstream parsers then fail with a generic "GRADING_JSON_INVALID: cắt cụt"
 * message, which makes it impossible to tell a misbehaving model apart from a too-small
 * output-token budget. These helpers make truncation an explicit, machine-readable signal.
 */

export type ModelFinishReason =
  | 'stop'
  | 'length'
  | 'content_filter'
  | 'tool_calls'
  | 'unknown';

const TRUNCATION_FINISH_REASONS = new Set([
  'length',
  'max_tokens',
  'max_output_tokens',
  'max_completion_tokens',
  'token_limit',
  'length_limit',
]);

/**
 * Normalizes the many `finish_reason` spellings used by OpenAI-compatible gateways.
 * Returns 'length' for every variant that means "output token cap reached".
 */
export function normalizeFinishReason(raw: unknown): ModelFinishReason {
  if (typeof raw !== 'string') return 'unknown';
  const clean = raw.trim().toLowerCase();
  if (!clean) return 'unknown';
  if (TRUNCATION_FINISH_REASONS.has(clean)) return 'length';
  if (clean === 'stop' || clean === 'end_turn' || clean === 'eos') return 'stop';
  if (clean === 'content_filter' || clean === 'safety') return 'content_filter';
  if (clean === 'tool_calls' || clean === 'function_call') return 'tool_calls';
  return 'unknown';
}

export function isTruncationFinishReason(raw: unknown): boolean {
  return normalizeFinishReason(raw) === 'length';
}

/**
 * Lightweight structural check on JSON-ish text that could not be parsed.
 * Detects an unterminated object/array/string so we can distinguish
 * "model output was cut off" from "model emitted prose instead of JSON".
 */
export function looksLikeTruncatedJson(text: string): boolean {
  const src = (text || '').trim();
  if (!src) return false;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let sawStructure = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      depth += 1;
      sawStructure = true;
      continue;
    }
    if (ch === '}' || ch === ']') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }

  if (!sawStructure) return false;
  // Unterminated string OR unbalanced brackets both mean the payload never closed.
  return inString || depth > 0;
}

export function truncationSummary(params: {
  finishReason?: unknown;
  maxOutputTokens?: number;
  charCount?: number;
}): string {
  const parts: string[] = [];
  const reason = normalizeFinishReason(params.finishReason);
  if (reason === 'length') parts.push('finish_reason=length');
  if (typeof params.maxOutputTokens === 'number' && params.maxOutputTokens > 0) {
    parts.push(`max_tokens=${params.maxOutputTokens}`);
  }
  if (typeof params.charCount === 'number' && params.charCount >= 0) {
    parts.push(`chars=${params.charCount}`);
  }
  return parts.join(' ');
}

/**
 * Slices a model response down to the JSON document it contains, in a way that is safe for both
 * failure modes:
 *  - Complete payload (possibly preceded by a draft object): returns the LAST balanced object.
 *  - Cut-off payload (`finish_reason: length`): returns everything from the first `{` so the
 *    truncation salvage layer can still recover the complete prefix (never abort early).
 */
/** True when the top-level `{` opened at `startIndex` is eventually closed again. */
function topLevelObjectCloses(text: string, startIndex: number): boolean {
  if (startIndex < 0) return false;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIndex; i < text.length; i += 1) {
    const ch = text[i];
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
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return true;
    }
  }
  return false;
}

export function sliceJsonDocument(raw: string): string {
  const body = (raw || '').trim();
  if (!body) return '{}';

  const firstBrace = body.indexOf('{');
  const fromBrace = firstBrace >= 0 ? body.slice(firstBrace) : body;

  // The top-level document never closes → the model was cut off. Return everything (including the
  // open tail) so the truncation salvage layer can recover the complete prefix.
  if (firstBrace >= 0 && !topLevelObjectCloses(body, firstBrace)) {
    return fromBrace;
  }

  // The top-level document closed: the answer is the LAST balanced object, which also handles
  // "discarded draft object, then the real answer" payloads.
  const lastBalanced = findLastBalancedJsonLikeObject(body);
  if (lastBalanced) return lastBalanced;

  const lastBrace = body.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return body.slice(firstBrace, lastBrace + 1);
  }
  return fromBrace;
}

/**
 * Returns the LAST complete top-level JSON object found in `text`.
 *
 * Models frequently emit a discarded draft followed by the real answer
 * (`{...draft...}\nKết quả cuối: {...final...}`). Naively slicing from the first `{` to the last `}`
 * produces an invalid document and every provider used to fail with GRADING_JSON_INVALID.
 * When no balanced object exists (truncated payload) this returns null so callers can keep their
 * existing truncation-aware behaviour.
 */
export function findLastBalancedJsonObject(text: string): string | null {
  const src = text || '';
  let last: string | null = null;

  for (let start = 0; start < src.length; start += 1) {
    if (src[start] !== '{') continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;

    for (let i = start; i < src.length; i += 1) {
      const ch = src[i];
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
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }

    if (end < 0) continue; // unbalanced from this start → truncated tail
    const slice = src.slice(start, end + 1);
    try {
      const parsed = JSON.parse(slice) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        last = slice;
      }
    } catch {
      // Not valid JSON on its own (e.g. LaTeX backslashes) — let the repair layer try it later.
      continue;
    }
    start = end; // continue scanning after this object for a later answer
  }

  return last;
}

/**
 * Same as `findLastBalancedJsonObject`, but tolerant of the invalid backslash escapes that LLMs
 * routinely emit in LaTeX (`\sqrt`, `\Delta`, ...). Such objects are still structurally complete —
 * the escape repair layer runs later — so returning them preserves the whole payload (including
 * the cut-off tail that the truncation salvage needs) instead of a misleading inner fragment.
 */
export function findLastBalancedJsonLikeObject(text: string): string | null {
  const src = text || '';
  let last: string | null = null;

  for (let start = 0; start < src.length; start += 1) {
    if (src[start] !== '{') continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;

    for (let i = start; i < src.length; i += 1) {
      const ch = src[i];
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
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }

    if (end < 0) continue;
    last = src.slice(start, end + 1);
    start = end;
  }

  return last;
}
