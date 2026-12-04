import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findLastBalancedJsonObject,
  isTruncationFinishReason,
  looksLikeTruncatedJson,
  normalizeFinishReason,
  sliceJsonDocument,
  truncationSummary,
} from './modelOutput.js';

test('normalizeFinishReason maps provider-specific token-cap spellings to "length"', () => {
  for (const raw of ['length', 'LENGTH', 'max_tokens', 'max_output_tokens', ' max_completion_tokens ']) {
    assert.equal(normalizeFinishReason(raw), 'length', `expected length for ${raw}`);
    assert.equal(isTruncationFinishReason(raw), true);
  }
  assert.equal(normalizeFinishReason('stop'), 'stop');
  assert.equal(normalizeFinishReason('end_turn'), 'stop');
  assert.equal(normalizeFinishReason('content_filter'), 'content_filter');
  assert.equal(normalizeFinishReason('tool_calls'), 'tool_calls');
  assert.equal(normalizeFinishReason(undefined), 'unknown');
  assert.equal(normalizeFinishReason(null), 'unknown');
  assert.equal(normalizeFinishReason('something-else'), 'unknown');
  assert.equal(isTruncationFinishReason('stop'), false);
});

test('looksLikeTruncatedJson distinguishes cut-off JSON from complete JSON and plain prose', () => {
  // Complete payload never reports truncation, even with braces inside strings
  assert.equal(looksLikeTruncatedJson('{"claims":[{"a":"}{[]"}]}'), false);
  // Cut mid-object
  assert.equal(looksLikeTruncatedJson('{"claims":[{"sourceText":"Gia tốc là'), true);
  // Cut mid-string with trailing backslash escape
  assert.equal(looksLikeTruncatedJson('{"a":"line\\'), true);
  // Cut right after a colon (no closing brace at all)
  assert.equal(looksLikeTruncatedJson('{"claims":'), true);
  // Prose without JSON structure is malformed but not "truncated"
  assert.equal(looksLikeTruncatedJson('Xin chào, tôi không trả về JSON.'), false);
  // Extra closing bracket is malformed, not truncated
  assert.equal(looksLikeTruncatedJson('{"a":1}}'), false);
  // Empty string is not truncation
  assert.equal(looksLikeTruncatedJson(''), false);
});

test('truncationSummary reports the diagnostic fields used in error codes', () => {
  assert.equal(
    truncationSummary({ finishReason: 'length', maxOutputTokens: 3072, charCount: 4096 }),
    'finish_reason=length max_tokens=3072 chars=4096'
  );
  assert.equal(truncationSummary({ finishReason: 'stop' }), '');
});

test('findLastBalancedJsonObject returns the final answer when a model prints a draft first', () => {
  const twoObjects = 'Bản nháp: {"claims":[],"coverageItems":[]}\nKết quả cuối: {"claims":[{"sourceText":"s = v.t"}],"coverageItems":[]}';
  assert.equal(
    findLastBalancedJsonObject(twoObjects),
    '{"claims":[{"sourceText":"s = v.t"}],"coverageItems":[]}'
  );

  // Nested objects inside strings must not confuse the brace counter
  const withBracesInString = '{"a":{"b":"c {not json} d"},"e":1}';
  assert.equal(findLastBalancedJsonObject(withBracesInString), withBracesInString);

  // Truncated payload has no balanced object
  assert.equal(findLastBalancedJsonObject('{"claims":[{"sourceText":"s = v'), null);

  // A JSON object nested inside a top-level array is still a valid balanced object
  assert.equal(findLastBalancedJsonObject('[{"a":1}]'), '{"a":1}');
});

test('sliceJsonDocument keeps the full cut-off payload but picks the final answer when complete', () => {
  // Cut-off payload: must NOT be reduced to the first inner object, otherwise salvage loses data
  const cutOff = '{"claims":[{"blockId":"p1_b1","sourceText":"s = v.t"},{"blockId":"p1_b2","sourceText":"a = (v - v0)';
  assert.equal(sliceJsonDocument(cutOff), cutOff);

  // Complete payload after a draft: last balanced object wins
  const draftThenFinal =
    '{"claims":[]}\nKết quả: {"claims":[{"sourceText":"s = v.t"}],"coverageItems":[]}';
  assert.equal(
    sliceJsonDocument(draftThenFinal),
    '{"claims":[{"sourceText":"s = v.t"}],"coverageItems":[]}'
  );

  // Incomplete backslash escapes inside a truncated payload must not break truncation detection
  const latexCutOff = '{"claims":[{"sourceText":"\\Delta x = v \\cdot t","blockId":"p1_b1"},{"sourceText":"';
  assert.equal(sliceJsonDocument(latexCutOff), latexCutOff);
});

test('sliceJsonDocument prefers a complete answer over prose that merely contains a brace', () => {
  // Complete JSON, then trailing prose containing an unmatched brace → keep the JSON.
  const completeThenProse = '{"claims":[{"sourceText":"s = v.t"}]}\nGhi chú: xem thêm mục {bổ sung';
  assert.equal(sliceJsonDocument(completeThenProse), '{"claims":[{"sourceText":"s = v.t"}]}');

  // Truncated: inner object closes but the outer array does not → keep the full payload.
  const truncated = '{"claims":[{"sourceText":"s = v.t"},{"sourceText":"a = (v -';
  assert.equal(sliceJsonDocument(truncated), truncated);
});
