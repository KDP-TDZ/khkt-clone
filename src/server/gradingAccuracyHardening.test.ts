import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enforceClaimStatusConsistency,
  normalizeClaimEvaluationStatus,
  shouldRunIndependentVerifier,
  GRADING_CLUSTER_OUTPUT_TOKENS,
  GRADING_COMPENSATION_OUTPUT_TOKENS,
  STRICT_GRADING_MIN_OUTPUT_TOKENS,
} from './geminiPipeline.js';
import {
  executeGeminiChatCompletion,
  GEMINI_INTERNAL_FALLBACK_MODELS,
  GEMINI_STRONG_INTERNAL_FALLBACK_MODELS,
} from './geminiProvider.js';
import { sanitizeStrongModelForTask } from './modelRouter.js';
import {
  GROQ_GRADE_FALLBACK_MODEL,
  GEMINI_STRONG_VERIFY_MODEL,
  selectCrossProviderVerifierModel,
} from '../core/adaptiveApiPlan.js';

test('Parser normalizes lowercase "incorrect" -> INCORRECT, maps aliases, and catches CORRECT contradictions', () => {
  assert.equal(normalizeClaimEvaluationStatus('incorrect'), 'INCORRECT');
  assert.equal(normalizeClaimEvaluationStatus('  Incorrect  '), 'INCORRECT');
  assert.equal(normalizeClaimEvaluationStatus('wrong'), 'INCORRECT');
  assert.equal(normalizeClaimEvaluationStatus('partial'), 'PARTIALLY_CORRECT');
  assert.equal(normalizeClaimEvaluationStatus('partially-correct'), 'PARTIALLY_CORRECT');

  // Contradiction guard: CORRECT with error-indicating explanation or non-empty errorSpan must not stay CORRECT
  assert.equal(
    enforceClaimStatusConsistency({
      evaluationStatus: 'CORRECT',
      explanation: 'Công thức s = v + t là sai, phải là s = v * t.',
    }),
    'INCORRECT'
  );
  assert.equal(
    enforceClaimStatusConsistency({
      evaluationStatus: 'correct',
      explanation: 'Đúng ý chính nhưng thiếu điều kiện chuyển động thẳng đều.',
    }),
    'PARTIALLY_CORRECT'
  );
  assert.equal(
    enforceClaimStatusConsistency({
      evaluationStatus: 'CORRECT',
      explanation: 'Đúng chuẩn.',
      errorSpan: 's = v + t',
    }),
    'INCORRECT'
  );

  // Negated safe Vietnamese phrasing must NOT falsely downgrade genuinely CORRECT claims
  assert.equal(
    enforceClaimStatusConsistency({
      evaluationStatus: 'CORRECT',
      explanation: 'Không có lỗi sai nào, không thiếu điều kiện, trình bày đúng chuẩn.',
    }),
    'CORRECT'
  );
});

test('Grading token budgets keep cluster, compensation, CHAM and DO above production floors', () => {
  assert.ok(GRADING_CLUSTER_OUTPUT_TOKENS >= 6144);
  assert.ok(GRADING_COMPENSATION_OUTPUT_TOKENS >= 4096);
  assert.ok(STRICT_GRADING_MIN_OUTPUT_TOKENS >= 4096);
});

test('Does not skip runVerifySlice when all claims are CORRECT and coverageItems has PARTIALLY_COVERED or MISSING', () => {
  const decision = shouldRunIndependentVerifier({
    claims: [
      { evaluationStatus: 'CORRECT' },
      { evaluationStatus: 'CORRECT' },
    ],
    coverageItems: [
      { status: 'COVERED' },
      { status: 'PARTIALLY_COVERED' },
    ],
  });
  assert.equal(decision.shouldRun, true);
  assert.equal(decision.allClaimsCorrectWithCoverageGap, true);

  const decisionMissing = shouldRunIndependentVerifier({
    claims: [{ evaluationStatus: 'CORRECT' }],
    coverageItems: [{ status: 'MISSING' }],
  });
  assert.equal(decisionMissing.shouldRun, true);
  assert.equal(decisionMissing.allClaimsCorrectWithCoverageGap, true);

  // Cross-provider verifier selection when Gemini graded -> Groq 120B first, Flash Lite fallback
  const verifierChoice = selectCrossProviderVerifierModel({
    gradedByProvider: 'gemini',
    gradedByProviders: ['gemini'],
    slot: 1,
    configuredProviders: {
      gemini: true,
      groq: true,
    },
  });
  assert.equal(verifierChoice.primaryProvider, 'groq');
  assert.equal(verifierChoice.primaryModel, GROQ_GRADE_FALLBACK_MODEL);
  assert.equal(verifierChoice.fallbackModel, GEMINI_STRONG_VERIFY_MODEL);
});

test('Grading preserves requested Gemini Lite models, upgrades Groq 20B and retries 429 once', async () => {
  assert.equal(
    sanitizeStrongModelForTask('knowledge_analysis', 'gemini:gemini-2.5-flash-lite'),
    'gemini:gemini-2.5-flash-lite'
  );
  assert.equal(
    sanitizeStrongModelForTask('claim_validation', 'groq:openai/gpt-oss-20b'),
    'groq:openai/gpt-oss-120b'
  );
  assert.equal(
    sanitizeStrongModelForTask('knowledge_analysis', 'gemini:gemini-3.1-flash-lite'),
    'gemini:gemini-3.1-flash-lite'
  );

  const originalFetch = globalThis.fetch;
  const calledModels: string[] = [];
  globalThis.fetch = (async (_input: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body || '{}'));
    assert.equal(body.max_tokens, 1024);
    calledModels.push(String(body.model || ''));
    return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
      status: 429,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;

  try {
    const outcome = await executeGeminiChatCompletion({
      modelId: 'gemini:gemini-4-hydrogen',
      prompt: 'test',
      apiKeyOverride: 'test_gemini_key_123456',
      disallowLiteFallback: true,
      maxOutputTokens: 512,
      retry429BackoffMs: 15,
    });
    assert.equal(outcome.ok, false);
    // Only the primary model retries on 429.
    assert.deepEqual(calledModels, [
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
    ]);
    assert.equal(
      calledModels.some((m) => m.includes('flash-lite')),
      false
    );
    assert.deepEqual(GEMINI_STRONG_INTERNAL_FALLBACK_MODELS, []);
    assert.deepEqual(GEMINI_INTERNAL_FALLBACK_MODELS, ['gemini-3.5-flash-lite']);
    const lite = {
      modelId: 'gemini:gemini-3.1-flash-lite', prompt: 'test',
      apiKeyOverride: 'test_gemini_key_123456', maxOutputTokens: 512,
    };
    assert.equal((await executeGeminiChatCompletion({ ...lite, disallowLiteFallback: true })).ok, false);
    assert.deepEqual(calledModels.slice(2), ['gemini-3.1-flash-lite']);
    assert.equal((await executeGeminiChatCompletion({ ...lite, retry429BackoffMs: 15 })).ok, false);
    assert.deepEqual(calledModels.slice(3), [
      'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
