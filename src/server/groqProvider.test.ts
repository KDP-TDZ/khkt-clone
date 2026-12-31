import assert from 'node:assert/strict';
import test from 'node:test';
import {
  callGroqChatCompletion,
  extractJsonStringFromModelOutput,
  isGroqChatModelId,
  isGroqModelId,
  isGroqVisionModelId,
  normalizeGroqModelId,
  pickBestAvailableGroqModel,
  stripGroqPrefix,
} from './groqProvider.js';
import {
  buildCloudflareChatEndpoint,
  isCloudflareModelId,
  stripCloudflarePrefix,
} from './cloudflareProvider.js';
import {
  isMistralModelId,
  stripMistralPrefix,
} from './mistralProvider.js';
import {
  decryptSecretPayload,
  encryptSecretPayload,
  maskCloudflareIdentifier,
  validateApiKeyInput,
  validateCloudflareAccountId,
  validateCloudflareToken,
} from './singleKeyService.js';
import { DEFAULT_TASK_MODELS, MODEL_CATALOG, UNIFIED_VERIFY_MODEL } from './modelDefaults.js';
import { executeGeminiChatCompletion } from './geminiProvider.js';
import { llmAttempts } from './llmAttempt.js';

test('isMistralModelId, isGroqModelId, isCloudflareModelId, and prefix strippers handle 3-provider IDs cleanly', () => {
  assert.equal(isMistralModelId('mistral:mistral-small-latest'), true);
  assert.equal(isMistralModelId('MISTRAL:ministral-8b-latest'), true);
  assert.equal(isMistralModelId('groq:openai/gpt-oss-120b'), false);
  assert.equal(stripMistralPrefix('mistral:mistral-small-latest'), 'mistral-small-latest');

  assert.equal(isGroqModelId('groq:openai/gpt-oss-120b'), true);
  assert.equal(isGroqModelId('GROQ:openai/gpt-oss-20b'), true);
  assert.equal(isGroqModelId('mistral:mistral-small-latest'), false);
  assert.equal(stripGroqPrefix('groq:openai/gpt-oss-120b'), 'openai/gpt-oss-120b');
  assert.equal(isGroqVisionModelId('groq:qwen/qwen3.8-27b'), true);
  assert.equal(isGroqVisionModelId('groq:meta-llama/llama-4-scout-17b-16e-instruct'), true);
  assert.equal(isGroqVisionModelId('groq:openai/gpt-oss-120b'), false);

  assert.equal(isCloudflareModelId('cf:@cf/meta/llama-3.3-70b-instruct-fp8-fast'), true);
  assert.equal(isCloudflareModelId('CF:@cf/meta/llama-3.1-8b-instruct-fast'), true);
  assert.equal(isCloudflareModelId('mistral:mistral-small-latest'), false);
  assert.equal(
    stripCloudflarePrefix('cf:@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
  );
  assert.match(buildCloudflareChatEndpoint('acc_123'), /accounts\/acc_123\/ai\/v1\/chat\/completions/);
});

test('normalizeGroqModelId upgrades retired/legacy Groq IDs and preserves active models', () => {
  assert.equal(normalizeGroqModelId('groq:llama3-70b-8192'), 'groq:openai/gpt-oss-120b');
  assert.equal(normalizeGroqModelId('groq:llama3-8b-8192'), 'groq:openai/gpt-oss-20b');
  const scout = 'groq:meta-llama/llama-4-scout-17b-16e-instruct';
  const maverick = 'groq:meta-llama/llama-4-maverick-17b-128e-instruct';
  assert.equal(normalizeGroqModelId(scout), scout);
  assert.equal(normalizeGroqModelId(maverick), maverick);
  assert.equal(normalizeGroqModelId('groq:llama-3.3-70b-versatile'), 'groq:llama-3.3-70b-versatile');
  assert.equal(normalizeGroqModelId('groq:llama-3.1-8b-instant'), 'groq:llama-3.1-8b-instant');
  assert.equal(normalizeGroqModelId('groq:openai/gpt-oss-120b'), 'groq:openai/gpt-oss-120b');
  assert.equal(normalizeGroqModelId('mistral:mistral-small-latest'), 'mistral:mistral-small-latest');
});

test('isGroqChatModelId and pickBestAvailableGroqModel filter non-chat models and select preferred fallback', () => {
  assert.equal(isGroqChatModelId('whisper-large-v3'), false);
  assert.equal(isGroqChatModelId('playai-tts'), false);
  assert.equal(isGroqChatModelId('meta-llama/llama-guard-4-12b'), false);
  assert.equal(isGroqChatModelId('openai/gpt-oss-120b'), true);
  assert.equal(isGroqChatModelId('qwen/qwen3-32b'), true);

  assert.equal(
    pickBestAvailableGroqModel(['qwen/qwen3-32b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b']),
    'openai/gpt-oss-120b'
  );
  assert.equal(
    pickBestAvailableGroqModel(['qwen/qwen3-32b', 'openai/gpt-oss-20b'], 'openai/gpt-oss-20b'),
    'qwen/qwen3-32b'
  );
});

test('extractJsonStringFromModelOutput strips markdown fences and surrounding prose', () => {
  assert.equal(
    extractJsonStringFromModelOutput('```json\n{"ok":true,"count":3}\n```'),
    '{"ok":true,"count":3}'
  );
  assert.equal(
    extractJsonStringFromModelOutput('Đây là kết quả:\n{"suggestedGrade":"10"}\nXong.'),
    '{"suggestedGrade":"10"}'
  );
  assert.equal(extractJsonStringFromModelOutput(''), '{}');
});

test('MODEL_CATALOG prioritizes official Gemini + Mistral + Groq trio and keeps optional Cloudflare entries', () => {
  assert.equal(MODEL_CATALOG[0].provider, 'gemini');
  assert.equal(MODEL_CATALOG[0].modelId, 'gemini:gemini-4-hydrogen');
  const ids = MODEL_CATALOG.map((m) => m.modelId);
  assert.ok(ids.includes('gemini:gemini-4-hydrogen'));
  assert.ok(ids.includes('gemini:gemini-3.6-flash'));
  assert.ok(ids.includes('mistral:mistral-small-latest'));
  assert.ok(ids.includes('mistral:ministral-8b-latest'));
  assert.ok(ids.includes('groq:openai/gpt-oss-120b'));
  assert.ok(ids.includes('groq:qwen/qwen3.8-27b'));
  assert.ok(ids.includes('groq:openai/gpt-oss-20b'));
  assert.ok(ids.includes('cf:@cf/meta/llama-3.3-70b-instruct-fp8-fast'));
  assert.ok(ids.includes('cf:@cf/qwen/qwen3.8-27b'));
  assert.ok(ids.includes('cf:@cf/meta/llama-3.1-8b-instruct-fast'));

  // Vision models exist on Gemini, Mistral, Groq, Cloudflare
  assert.equal(
    MODEL_CATALOG.find((m) => m.modelId === 'gemini:gemini-4-hydrogen')?.supportsMultimodal,
    true
  );
  assert.equal(
    MODEL_CATALOG.find((m) => m.modelId === 'mistral:mistral-small-latest')?.supportsMultimodal,
    true
  );
  assert.equal(
    MODEL_CATALOG.find((m) => m.modelId === 'groq:qwen/qwen3.8-27b')?.supportsMultimodal,
    true
  );
  assert.equal(
    MODEL_CATALOG.find((m) => m.modelId === 'cf:@cf/qwen/qwen3.8-27b')?.supportsMultimodal,
    true
  );

  // Core Kiểm định & OCR tasks default to Gemini 4 Hydrogen -> Gemini 3.6 Flash
  const primaryVerificationTasks = [
    'curriculum_extraction',
    'knowledge_analysis',
    'completeness_analysis',
  ] as const;
  for (const t of primaryVerificationTasks) {
    assert.equal(DEFAULT_TASK_MODELS[t].defaultModel, 'gemini:gemini-4-hydrogen');
    assert.equal(DEFAULT_TASK_MODELS[t].fallbackModel, 'gemini:gemini-3.6-flash');
    assert.equal(DEFAULT_TASK_MODELS[t].promptVersion, 'v8.1_gemini4_hydrogen');
    assert.equal(DEFAULT_TASK_MODELS[t].enableFallback, true);
  }
  assert.equal(DEFAULT_TASK_MODELS.claim_validation.defaultModel, UNIFIED_VERIFY_MODEL);
  assert.equal(DEFAULT_TASK_MODELS.claim_validation.fallbackModel, 'gemini:gemini-3.6-flash');

  // Quiz & fast tasks default to Groq -> Gemini 3.6 Flash
  const auxiliaryTasks = [
    'subject_classification',
    'quiz_blueprint',
    'quiz_generation',
    'quiz_validation',
    'answer_explanation',
    'flashcard_generation',
    'feedback_analysis',
  ] as const;
  for (const t of auxiliaryTasks) {
    assert.equal(DEFAULT_TASK_MODELS[t].defaultModel.startsWith('groq:'), true);
    assert.equal(DEFAULT_TASK_MODELS[t].fallbackModel, 'gemini:gemini-3.6-flash');
    assert.equal(DEFAULT_TASK_MODELS[t].promptVersion, 'v8.1_gemini4_hydrogen');
    assert.equal(DEFAULT_TASK_MODELS[t].enableFallback, true);
  }
});

test('LLM attempts count HTTP retries and provider switches without logging request or response text', async (t) => {
  const logs = t.mock.method(console, 'log', () => {});
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    if (requests <= 2) return new Response('private error', { status: 429 });
    if (requests === 3) return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'private answer' } }] });
    throw new DOMException('private error', 'TimeoutError');
  });
  const params = { prompt: 'private question', apiKeyOverride: 'private key', strictModelLock: true };
  const groq = { ...params, modelId: 'groq:openai/gpt-oss-120b' };
  await llmAttempts.run({ count: 0 }, async () => {
    await executeGeminiChatCompletion({ ...params, modelId: 'gemini:gemini-4-hydrogen', retry429BackoffMs: 1 });
    await callGroqChatCompletion(groq);
  });
  await assert.rejects(callGroqChatCompletion(groq), { name: 'TimeoutError' });
  const rows = logs.mock.calls.map(({ arguments: args }) => {
    assert.equal(args[0], '[llm-attempt]');
    const { durationMs, ...row } = args[1];
    assert.ok(Number.isFinite(durationMs) && durationMs >= 0);
    return row;
  });
  assert.deepEqual(rows, [
    { provider: 'gemini', model: 'gemini-4-hydrogen', attempt: 1, status: 429, finishReason: null },
    { provider: 'gemini', model: 'gemini-4-hydrogen', attempt: 2, status: 429, finishReason: null },
    { provider: 'groq', model: 'openai/gpt-oss-120b', attempt: 3, status: 200, finishReason: 'stop' },
    { provider: 'groq', model: 'openai/gpt-oss-120b', attempt: 1, status: 'timeout', finishReason: null },
  ]);
});

test('Groq and Gemini reject length-limited JSON even when it looks complete', async () => {
  const originalFetch = globalThis.fetch;
  const params = { prompt: 'test', apiKeyOverride: 'test', jsonMode: true, strictModelLock: true };
  let body: Record<string, unknown> = {};
  globalThis.fetch = async (_, init) => {
    body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }));
  };
  try {
    await assert.rejects(callGroqChatCompletion({ ...params, modelId: 'groq:openai/gpt-oss-120b' }), /truncated/i);
    assert.equal(body.reasoning_effort, 'medium');
    const result = await executeGeminiChatCompletion({
      ...params, modelId: 'gemini:gemini-4-hydrogen', maxOutputTokens: 4096, documentChars: 20_000,
    });
    assert.equal(body.max_tokens, 10_000);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /truncated/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('executeGeminiChatCompletion strips gemini: prefix and sends clean OpenAI-compatible payload', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers as Record<string, string>) || {};
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({
        model: 'gemini-4-hydrogen',
        choices: [{ message: { content: '{"ok":true}' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const outcome = await executeGeminiChatCompletion({
      modelId: 'gemini:gemini-4-hydrogen',
      prompt: 'Test JSON',
      jsonMode: true,
      apiKeyOverride: 'AIzaTestKey123456',
    });

    assert.equal(outcome.ok, true);
    assert.equal(
      capturedUrl,
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    );
    assert.equal(capturedHeaders.Authorization, 'Bearer AIzaTestKey123456');
    assert.equal(capturedHeaders['Content-Type'], 'application/json');
    assert.equal(capturedBody.model, 'gemini-4-hydrogen');
    assert.equal(String(capturedBody.model).includes('gemini:'), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('provider secret encryption, validation, and Firestore maskedIdentifier constraints hold', () => {
  const samplePayload = JSON.stringify({
    accountId: '0123456789abcdef0123456789abcdef',
    apiToken: 'cf_test_token_1234567890abcdef',
  });
  const enc = encryptSecretPayload(samplePayload);
  assert.ok(enc.ciphertext.length >= 16 && enc.ciphertext.length <= 1024);
  assert.ok(enc.iv.length >= 8 && enc.iv.length <= 64);
  assert.ok(enc.authTag.length >= 16 && enc.authTag.length <= 64);
  assert.equal(decryptSecretPayload(enc), samplePayload);

  const masked = maskCloudflareIdentifier(
    '0123456789abcdef0123456789abcdef',
    'cf_test_token_1234567890abcdef'
  );
  assert.ok(masked.length > 0 && masked.length <= 40);

  assert.equal(validateApiKeyInput('gsk_1234567890abcdefghij').valid, true);
  assert.equal(validateApiKeyInput('short').valid, false);
  assert.equal(validateApiKeyInput('gsk_1234567890 abcdefghij').valid, false);

  assert.equal(validateCloudflareAccountId('0123456789abcdef0123456789abcdef').valid, true);
  assert.equal(validateCloudflareAccountId('../etc/passwd123456').valid, false);
  assert.equal(validateCloudflareAccountId('short').valid, false);

  assert.equal(validateCloudflareToken('cf_token_1234567890').valid, true);
  assert.equal(validateCloudflareToken('bad token with spaces 12345').valid, false);
});

