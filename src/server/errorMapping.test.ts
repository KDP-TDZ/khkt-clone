import test from 'node:test';
import assert from 'node:assert/strict';
import { mapGeminiErrorResponse } from './app.js';

test('AI_OUTPUT_TRUNCATED maps to a retryable 503 with truncation-specific guidance', () => {
  const mapped = mapGeminiErrorResponse(
    new Error(
      'AI_OUTPUT_TRUNCATED: Nhà cung cấp AI dừng giữa chừng vì hết ngân sách token đầu ra (finish_reason=length) nên JSON bị cắt cụt.'
    )
  );
  assert.equal(mapped.status, 503);
  assert.equal(mapped.code, 'AI_OUTPUT_TRUNCATED');
  assert.match(mapped.error, /ngân sách token/);
  assert.doesNotMatch(mapped.error, /sai định dạng JSON/);
});

test('GRADING_JSON_INVALID still maps to 502 without the truncation wording', () => {
  const mapped = mapGeminiErrorResponse(
    new Error('GRADING_JSON_INVALID: Phản hồi kiểm định thiếu mảng mệnh đề (claims).')
  );
  assert.equal(mapped.status, 502);
  assert.equal(mapped.code, 'GRADING_JSON_INVALID');
  assert.match(mapped.error, /sai định dạng JSON/);
});

test('super admin debug payload includes technical detail while students get a clean message', () => {
  const student = mapGeminiErrorResponse(new Error('AI_OUTPUT_TRUNCATED: cut'), false);
  const admin = mapGeminiErrorResponse(new Error('AI_OUTPUT_TRUNCATED: cut'), true);
  assert.equal(student.technicalDetail, undefined);
  assert.match(String(admin.technicalDetail), /AI_OUTPUT_TRUNCATED/);
  assert.ok(admin.debug && admin.debug.activeModel !== undefined);
});
