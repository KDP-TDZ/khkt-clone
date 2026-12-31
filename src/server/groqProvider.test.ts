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
  decryptSecretPayload,
  encryptSecretPayload,
  maskApiKey,
  validateApiKeyInput,
} from './singleKeyService.js';
import { DEFAULT_TASK_MODELS, MODEL_CATALOG, TASK_MODELS_SCHEMA_VERSION } from './modelDefaults.js';
import { executeGeminiChatCompletion, GEMINI_PRIMARY_MODEL, GEMINI_VISION_MODEL } from './geminiProvider.js';
import { llmAttempts, llmDeadline } from './llmAttempt.js';
import { testModelConnectivity } from './modelRouter.js';

test('Groq model IDs, vision support and prefix stripping', () => {
  assert.equal(isGroqModelId('groq:openai/gpt-oss-120b'), true);
  assert.equal(isGroqModelId('GROQ:openai/gpt-oss-20b'), true);
  assert.equal(isGroqModelId('mistral:mistral-small-latest'), false);
  assert.equal(stripGroqPrefix('groq:openai/gpt-oss-120b'), 'openai/gpt-oss-120b');
  assert.equal(isGroqVisionModelId('groq:qwen/qwen3.8-27b'), true);
  assert.equal(isGroqVisionModelId('groq:meta-llama/llama-4-scout-17b-16e-instruct'), true);
  assert.equal(isGroqVisionModelId('groq:openai/gpt-oss-120b'), false);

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

test('Catalog and task defaults only use Gemini and Groq', () => {
  assert.equal(MODEL_CATALOG[0].provider, 'gemini');
  assert.equal(MODEL_CATALOG[0].modelId, 'gemini:gemini-4-hydrogen');
  assert.doesNotMatch(MODEL_CATALOG[0].displayName, /Mặc định/);
  assert.match(MODEL_CATALOG[0].strengths, /chậm.*20 yêu cầu\/ngày/i);
  assert.equal(GEMINI_PRIMARY_MODEL, 'gemini:gemini-3.1-flash-lite');
  assert.equal(GEMINI_VISION_MODEL, GEMINI_PRIMARY_MODEL);
  assert.equal(MODEL_CATALOG.find((m) => m.modelId === GEMINI_VISION_MODEL)?.supportsMultimodal, true);
  const ids = MODEL_CATALOG.map((m) => m.modelId);
  assert.ok(ids.includes('gemini:gemini-4-hydrogen'));
  assert.ok(ids.includes('gemini:gemini-3.6-flash'));
  assert.ok(ids.includes('gemini:gemini-3.1-flash-lite'));
  assert.deepEqual([...new Set(MODEL_CATALOG.map((m) => m.provider))].sort(), ['gemini', 'groq']);
  assert.ok(ids.every((id) => /^(gemini|groq):/.test(id)));
  assert.ok(ids.includes('groq:openai/gpt-oss-120b'));
  assert.ok(ids.includes('groq:qwen/qwen3.8-27b'));
  assert.ok(ids.includes('groq:openai/gpt-oss-20b'));
  assert.equal(
    MODEL_CATALOG.find((m) => m.modelId === 'gemini:gemini-4-hydrogen')?.supportsMultimodal,
    true
  );
  assert.equal(
    MODEL_CATALOG.find((m) => m.modelId === 'groq:qwen/qwen3.8-27b')?.supportsMultimodal,
    true
  );
  const primaryVerificationTasks = [
    'curriculum_extraction',
    'knowledge_analysis',
    'completeness_analysis',
  ] as const;
  for (const t of primaryVerificationTasks) {
    assert.equal(DEFAULT_TASK_MODELS[t].defaultModel, 'gemini:gemini-3.1-flash-lite');
    assert.equal(DEFAULT_TASK_MODELS[t].fallbackModel, 'groq:openai/gpt-oss-120b');
    assert.equal(DEFAULT_TASK_MODELS[t].promptVersion, TASK_MODELS_SCHEMA_VERSION);
    assert.equal(DEFAULT_TASK_MODELS[t].enableFallback, true);
  }
  assert.equal(DEFAULT_TASK_MODELS.claim_validation.defaultModel, 'groq:openai/gpt-oss-120b');
  assert.equal(DEFAULT_TASK_MODELS.claim_validation.fallbackModel, 'gemini:gemini-3.1-flash-lite');
  assert.equal(DEFAULT_TASK_MODELS.claim_validation.enableFallback, true);

  // Quiz and fast tasks use Groq -> Flash Lite.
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
    assert.equal(DEFAULT_TASK_MODELS[t].fallbackModel, 'gemini:gemini-3.1-flash-lite');
    assert.equal(DEFAULT_TASK_MODELS[t].promptVersion, TASK_MODELS_SCHEMA_VERSION);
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
    { provider: 'gemini', model: 'gemini-4-hydrogen', attempt: 1, status: 429, finishReason: null, clusterId: null, maxTokens: 8192 },
    { provider: 'gemini', model: 'gemini-4-hydrogen', attempt: 2, status: 429, finishReason: null, clusterId: null, maxTokens: 8192 },
    { provider: 'groq', model: 'openai/gpt-oss-120b', attempt: 3, status: 200, finishReason: 'stop', clusterId: null, maxTokens: 2048 },
    { provider: 'groq', model: 'openai/gpt-oss-120b', attempt: 1, status: 'timeout', finishReason: null, clusterId: null, maxTokens: 2048 },
  ]);
});

test('GPT-OSS sends a compatible first request for both sizes, even with JSON and seed requested', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if ('response_format' in body || 'reasoning_effort' in body || 'seed' in body) {
      return Response.json({ error: { code: 'unsupported_parameter' } }, { status: 400 });
    }
    assert.match(body.messages[0].content, /JSON/);
    if (body.model.endsWith('20b')) assert.ok(body.max_tokens >= 1024);
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }] });
  });
  for (const size of ['20b', '120b']) {
    await callGroqChatCompletion({ modelId: `groq:openai/gpt-oss-${size}`, apiKeyOverride: 'test',
      prompt: 'test', seed: 1, jsonMode: true, maxOutputTokens: 280 });
  }
  assert.equal(requests.mock.callCount(), 2);
});

test('Groq does not retry invalid requests and logs only allowlisted codes or invalid_json', async (t) => {
  const logs = t.mock.method(console, 'log', () => {});
  const responses = [
    Response.json({ error: { code: 'invalid_parameter', param: 'temperature', message: 'private body' } }, { status: 400 }),
    Response.json({ error: { code: 'private key', param: 'private prompt' } }, { status: 400 }),
    new Response('private malformed JSON'),
  ];
  const requests = t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  const run = () => callGroqChatCompletion({ modelId: 'groq:openai/gpt-oss-20b',
    apiKeyOverride: 'private key', prompt: 'private prompt', jsonMode: true });
  await assert.rejects(run(), /400/);
  await assert.rejects(run(), /400/);
  await assert.rejects(run(), SyntaxError);
  assert.equal(requests.mock.callCount(), 3);
  const rows = logs.mock.calls.map((call) => call.arguments[1]);
  assert.equal(rows[0].errorCode, 'invalid_parameter');
  assert.equal(rows[0].errorParam, 'temperature');
  assert.equal(rows[1].errorCode, undefined);
  assert.equal(rows[1].errorParam, undefined);
  assert.equal(rows[2].status, 'invalid_json');
  assert.doesNotMatch(JSON.stringify(rows), /private/);
});

test('Groq retries one 429 after backoff before returning success', async (t) => {
  const logs = t.mock.method(console, 'log', () => {});
  const times: number[] = [];
  const requests = t.mock.method(globalThis, 'fetch', async () => {
    times.push(performance.now());
    if (times.length === 1) {
      return Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429 });
    }
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'OK' } }] });
  });

  const result = await callGroqChatCompletion({
    modelId: 'groq:openai/gpt-oss-20b',
    apiKeyOverride: 'test',
    prompt: 'test',
  });
  assert.equal(result.text, 'OK');
  assert.equal(requests.mock.callCount(), 2);
  assert.ok(times[1] - times[0] >= 1000);
  assert.equal(logs.mock.calls[0].arguments[1].errorCode, 'rate_limit_exceeded');
});

test('Retry-After above 3s skips both providers even with ample budget', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json(
    { error: { code: 'rate_limit_exceeded' } },
    { status: 429, headers: { 'Retry-After': '3.1' } }
  ));
  const params = { apiKeyOverride: 'test', prompt: 'test' };
  await assert.rejects(callGroqChatCompletion({ ...params, modelId: 'groq:openai/gpt-oss-120b' }), /429/);
  const result = await executeGeminiChatCompletion({ ...params, modelId: 'gemini:gemini-3.1-flash-lite', retry429BackoffMs: 1 });
  assert.equal(result.ok, false);
  assert.equal(requests.mock.callCount(), 2);
});

test('413 rate limit and 429 share a single retry', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => Response.json(
    { error: { code: 'rate_limit_exceeded' } }, { status: ++calls === 1 ? 413 : 429 }
  ));
  const result = await executeGeminiChatCompletion({ modelId: 'gemini:gemini-3.1-flash-lite', strictModelLock: true,
    apiKeyOverride: 'test', prompt: 'test', retry429BackoffMs: 1 });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, 429);
  assert.equal(calls, 2);
});

test('Groq skips retries when Retry-After or a length retry would exceed the deadline', async (t) => {
  const responses = [
    new Response(null, { status: 429, headers: { 'Retry-After': '60' } }),
    Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }], usage: { completion_tokens: 100 } }),
  ];
  const requests = t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  const run = (ms: number) => llmDeadline.run({ deadline: Date.now() + ms, signal: new AbortController().signal }, () =>
    callGroqChatCompletion({ modelId: 'groq:openai/gpt-oss-120b', apiKeyOverride: 'test', prompt: 'test' }));
  await assert.rejects(run(4000), /429/);
  await assert.rejects(run(178), /truncated/i);
  assert.equal(requests.mock.callCount(), 2);
});

test('LLM attempt logs usage on truncation without prompt, key or response content', async (t) => {
  const logs = t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ finish_reason: 'length', message: { content: 'secret output' } }],
    usage: { prompt_tokens: 17, completion_tokens: 9, total_tokens: 26 },
  }));

  await assert.rejects(callGroqChatCompletion({ modelId: 'groq:openai/gpt-oss-20b', strictModelLock: true,
    apiKeyOverride: 'secret key', prompt: 'secret prompt' }), /truncated/i);
  const row = logs.mock.calls[0].arguments[1] as Record<string, unknown>;
  assert.equal(row.promptTokens, 17);
  assert.equal(row.completionTokens, 9);
  assert.equal(row.finishReason, 'length');
  assert.doesNotMatch(JSON.stringify(logs.mock.calls.map((call) => call.arguments)), /secret/);
});

test('Gemini skips the 429 retry and internal model switch with only 178 ms left', async (t) => {
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const requests = t.mock.method(globalThis, 'fetch', async () => {
    now = start + 1822;
    return Response.json({ error: { code: 'rate_limit_exceeded' } }, { status: 429 });
  });
  const result = await llmDeadline.run({ deadline: start + 2000, signal: new AbortController().signal }, () =>
    executeGeminiChatCompletion({ modelId: 'gemini:gemini-4-hydrogen', prompt: 'test',
      apiKeyOverride: 'test', retry429BackoffMs: 1 }));
  assert.equal(result.ok, false);
  assert.equal(requests.mock.callCount(), 1);
});

test('length without usage or at the token limit is not retried', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const { model, max_tokens } = JSON.parse(String(init?.body));
    return Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }],
      usage: model.startsWith('gemini') ? { completion_tokens: max_tokens } : undefined });
  });
  const params = { apiKeyOverride: 'test', prompt: 'test', strictModelLock: true };
  await assert.rejects(callGroqChatCompletion({ ...params, modelId: 'groq:openai/gpt-oss-120b' }), /truncated/i);
  const result = await executeGeminiChatCompletion({ ...params, modelId: 'gemini:gemini-3.1-flash-lite' });
  assert.equal(result.ok, false);
  assert.equal(requests.mock.callCount(), 2);
});

test('Groq and Gemini reject length-limited JSON even when it looks complete', async () => {
  const originalFetch = globalThis.fetch;
  const params = { prompt: 'test', apiKeyOverride: 'test', jsonMode: true, strictModelLock: true };
  const groqBodies: Array<Record<string, unknown>> = [];
  const geminiBodies: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (String(body.model).includes('gemini')) geminiBodies.push(body);
    else groqBodies.push(body);
    return Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }],
      usage: { completion_tokens: Number(body.max_tokens) - 1 } });
  };
  try {
    await assert.rejects(callGroqChatCompletion({ ...params, modelId: 'groq:openai/gpt-oss-120b' }), /truncated/i);
    assert.equal(groqBodies.length, 2);
    assert.equal(groqBodies[0].max_tokens, 2048);
    assert.equal(groqBodies[1].max_tokens, 4096);
    assert.equal(groqBodies[0].reasoning_effort, undefined);
    const result = await executeGeminiChatCompletion({
      ...params, modelId: 'gemini:gemini-4-hydrogen', maxOutputTokens: 4096, documentChars: 20_000,
    });
    assert.deepEqual(geminiBodies.map((body) => body.max_tokens), [10_000, 20_000]);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /truncated/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Gemini enforces a 1024-token connectivity floor', async () => {
  const originalFetch = globalThis.fetch;
  let body: Record<string, unknown> = {};
  globalThis.fetch = async (_, init) => {
    body = JSON.parse(String(init?.body));
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'OK' } }] });
  };
  try {
    const result = await executeGeminiChatCompletion({
      modelId: 'gemini:gemini-3.1-flash-lite',
      prompt: 'OK',
      apiKeyOverride: 'test',
      maxOutputTokens: 1,
    });
    assert.equal(result.ok, true);
    assert.equal(body.max_tokens, 1024);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Admin Gemini connectivity probe requests at least 1024 output tokens', async (t) => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test_gemini_key_123456';
  let body: Record<string, unknown> = {};
  t.mock.method(globalThis, 'fetch', async (_: RequestInfo | URL, init?: RequestInit) => {
    body = JSON.parse(String(init?.body));
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'OK' } }] });
  });
  try {
    const result = await testModelConnectivity('gemini:gemini-3.1-flash-lite');
    assert.equal(result.ok, true);
    assert.equal(body.max_tokens, 1024);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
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
    apiKey: 'gsk_test_token_1234567890abcdef',
  });
  const enc = encryptSecretPayload(samplePayload);
  assert.ok(enc.ciphertext.length >= 16 && enc.ciphertext.length <= 1024);
  assert.ok(enc.iv.length >= 8 && enc.iv.length <= 64);
  assert.ok(enc.authTag.length >= 16 && enc.authTag.length <= 64);
  assert.equal(decryptSecretPayload(enc), samplePayload);

  const masked = maskApiKey('gsk_test_token_1234567890abcdef');
  assert.ok(masked.length > 0 && masked.length <= 40);

  assert.equal(validateApiKeyInput('gsk_1234567890abcdefghij').valid, true);
  assert.equal(validateApiKeyInput('short').valid, false);
  assert.equal(validateApiKeyInput('gsk_1234567890 abcdefghij').valid, false);

});

