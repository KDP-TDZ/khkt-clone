import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enforceClaimStatusConsistency,
  normalizeClaimEvaluationStatus,
  shouldRunIndependentVerifier,
} from './geminiPipeline.js';
import { executeGeminiChatCompletion } from './geminiProvider.js';
import { sanitizeStrongModelForTask } from './modelRouter.js';
import {
  GROQ_GRADE_FALLBACK_MODEL,
  MISTRAL_VERIFY_MODEL,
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

  // Cross-provider verifier selection when Gemini graded -> Groq 120B first, Mistral Large fallback
  const verifierChoice = selectCrossProviderVerifierModel({
    gradedByProvider: 'gemini',
    gradedByProviders: ['gemini'],
    slot: 1,
    configuredProviders: {
      gemini: true,
      groq: true,
      mistral: true,
      cloudflare: true,
    },
  });
  assert.equal(verifierChoice.primaryProvider, 'groq');
  assert.equal(verifierChoice.primaryModel, GROQ_GRADE_FALLBACK_MODEL);
  assert.equal(verifierChoice.fallbackModel, MISTRAL_VERIFY_MODEL);
});

test('Strong-model guard upgrades weak models and blocks flash-lite fallback with 429 single-retry backoff', async () => {
  assert.equal(
    sanitizeStrongModelForTask('knowledge_analysis', 'gemini:gemini-2.5-flash-lite'),
    'gemini:gemini-4-hydrogen'
  );
  assert.equal(
    sanitizeStrongModelForTask('claim_validation', 'groq:openai/gpt-oss-20b'),
    'groq:openai/gpt-oss-120b'
  );
  assert.equal(
    sanitizeStrongModelForTask('knowledge_analysis', 'mistral:mistral-small-latest'),
    'mistral:mistral-large-latest'
  );

  const originalFetch = globalThis.fetch;
  const calledModels: string[] = [];
  globalThis.fetch = (async (_input: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body || '{}')) as { model?: string };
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
      retry429BackoffMs: 15,
    });
    assert.equal(outcome.ok, false);
    // Each strong Gemini model retried at most once, and flash-lite was NEVER called
    assert.deepEqual(calledModels, [
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.8-flash',
    ]);
    assert.equal(
      calledModels.some((m) => m.includes('flash-lite')),
      false
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
