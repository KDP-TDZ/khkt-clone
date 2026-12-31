import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BEAR_PRIMARY_MODEL, bearEffortForTask, callBearChatCompletion,
  isBearConfigured, normalizeBearModelId, setBearRuntimeApiKey,
} from './bearProvider.js';
import { detectProviderIdFromModel, selectCrossProviderVerifierModel, selectSecondGraderModel } from '../core/adaptiveApiPlan.js';
import { getProviderForModel, normalizeSupportedModelId, resolveModelForTask, getProviderHealthSnapshot, clearProviderCooldown } from './modelRouter.js';
import { DEFAULT_TASK_MODELS } from './modelDefaults.js';
import type { SystemAiConfig } from '../core/types.js';
import { DocumentExtractionService, FeedbackAnalysisService } from './geminiPipeline.js';

test('BearAPI pins model, chooses effort by task, and is recognized independently', () => {
  assert.equal(normalizeBearModelId('bearapi:gemini-4-neon'), BEAR_PRIMARY_MODEL);
  assert.equal(normalizeSupportedModelId('bearapi:gemini-4-neon'), BEAR_PRIMARY_MODEL);
  assert.equal(getProviderForModel(BEAR_PRIMARY_MODEL), 'bearapi');
  assert.equal(detectProviderIdFromModel(BEAR_PRIMARY_MODEL), 'bearapi');
  for (const task of ['knowledge_analysis', 'claim_validation', 'CHAM', 'DO'] as const) assert.equal(bearEffortForTask(task), 'high');
  assert.equal(bearEffortForTask('QUET'), 'medium');
  assert.equal(bearEffortForTask('quiz_generation'), 'medium');
  assert.equal(bearEffortForTask('subject_classification'), 'low');
});

test('BearAPI is eligible for independent verification and second grading', () => {
  const configuredProviders = { gemini: true, groq: false, mistral: false, cloudflare: false, bearapi: true };
  const result = selectCrossProviderVerifierModel({ gradedByProvider: 'gemini', configuredProviders, slot: 1 });
  assert.equal(result.primaryProvider, 'bearapi');
  assert.equal(result.primaryModel, BEAR_PRIMARY_MODEL);
  assert.equal(selectSecondGraderModel({ slot1Provider: 'gemini', configuredProviders }).primaryProvider, 'bearapi');
  const reverse = selectCrossProviderVerifierModel({ gradedByProvider: 'bearapi', configuredProviders, slot: 1 });
  assert.equal(reverse.primaryProvider, 'gemini');
});

test('BearAPI transport sends auth/model/effort/images/JSON and reports token usage', async () => {
  const oldFetch = globalThis.fetch;
  const oldBase = process.env.BEAR_API_BASE_URL;
  setBearRuntimeApiKey('test-secret');
  process.env.BEAR_API_BASE_URL = 'https://example.test/v1/';
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), 'https://example.test/v1/chat/completions');
      assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer test-secret');
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, 'gemini-4-neon');
      assert.equal(body.reasoning_effort, 'high');
      assert.equal(body.temperature, 0);
      assert.equal(body.max_tokens, 500);
      assert.equal(body.response_format.type, 'json_object');
      assert.equal(body.messages[0].content[1].image_url.url, 'data:image/png;base64,AAAA');
      return Response.json({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 } });
    };
    const result = await callBearChatCompletion({ prompt: 'Check', taskType: 'claim_validation', jsonMode: true, maxOutputTokens: 500, images: [{ mimeType: 'image/png', base64: 'AAAA' }] });
    assert.equal(result.text, '{"ok":true}');
    assert.equal(result.candidateTokens, 5);
    assert.equal(result.totalTokens, 17);
    assert.equal(result.resolvedModel, BEAR_PRIMARY_MODEL);
    assert.equal(isBearConfigured(), true);
    assert.equal(getProviderHealthSnapshot().bearapi.configured, true);
  } finally {
    globalThis.fetch = oldFetch;
    setBearRuntimeApiKey('');
    if (oldBase === undefined) delete process.env.BEAR_API_BASE_URL; else process.env.BEAR_API_BASE_URL = oldBase;
  }
});

test('BearAPI errors redact bodies and reject truncated/empty outputs and aborted calls', async () => {
  const oldFetch = globalThis.fetch;
  setBearRuntimeApiKey('test-secret');
  try {
    globalThis.fetch = async () => new Response('test-secret private detail', { status: 401 });
    await assert.rejects(callBearChatCompletion({ prompt: 'test' }), { message: 'BearAPI HTTP 401' });
    globalThis.fetch = async () => Response.json({ choices: [{ message: { content: '{' }, finish_reason: 'length' }] });
    await assert.rejects(callBearChatCompletion({ prompt: 'test' }), /truncated/);
    globalThis.fetch = async () => Response.json({ choices: [] });
    await assert.rejects(callBearChatCompletion({ prompt: 'test' }), /rỗng/);
    globalThis.fetch = async (_url, init) => { init?.signal?.throwIfAborted(); throw new Error('expected aborted signal'); };
    const controller = new AbortController(); controller.abort();
    await assert.rejects(callBearChatCompletion({ prompt: 'test', signal: controller.signal }), { name: 'AbortError' });
  } finally { globalThis.fetch = oldFetch; setBearRuntimeApiKey(''); }
});

test('router automatically chooses BearAPI when existing providers are unconfigured', () => {
  const names = Object.keys(process.env).filter((n) => /^(GEMINI|GROQ|MISTRAL|CLOUDFLARE|KEY_)/.test(n));
  const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
  for (const name of names) delete process.env[name];
  setBearRuntimeApiKey('test-secret'); clearProviderCooldown();
  try {
    const config = { taskModels: DEFAULT_TASK_MODELS, configVersion: 1 } as SystemAiConfig;
    assert.equal(resolveModelForTask('knowledge_analysis', config).modelId, BEAR_PRIMARY_MODEL);
    assert.equal(resolveModelForTask('subject_classification', config).modelId, BEAR_PRIMARY_MODEL);
  } finally {
    for (const [name, value] of Object.entries(saved)) process.env[name] = value;
    setBearRuntimeApiKey(''); clearProviderCooldown();
  }
});

test('pipeline uses BearAPI for OCR and lightweight text tasks with automatic effort', async () => {
  const oldFetch = globalThis.fetch;
  setBearRuntimeApiKey('test-secret');
  const taskModels = Object.fromEntries(Object.entries(DEFAULT_TASK_MODELS).map(([task, cfg]) => [task, { ...cfg, defaultModel: BEAR_PRIMARY_MODEL, fallbackModel: BEAR_PRIMARY_MODEL }]));
  const config = { activeModel: BEAR_PRIMARY_MODEL, taskModels, configVersion: 83 } as SystemAiConfig;
  const tokensOut = { promptTokens: 0, candidateTokens: 0, totalTokens: 0 };
  try {
    let calls = 0;
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, 'gemini-4-neon');
      calls += 1;
      if (calls === 1) {
        assert.equal(body.reasoning_effort, 'medium');
        assert.equal(body.messages[0].content[1].type, 'image_url');
        return Response.json({ choices: [{ message: { content: JSON.stringify({ rawText: 'Vận tốc là đại lượng vectơ đặc trưng cho chuyển động.' }) } }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
      }
      assert.equal(body.reasoning_effort, 'low');
      return Response.json({ choices: [{ message: { content: 'Cần đối chiếu nội dung với sách giáo khoa.' } }] });
    };
    const pages = await DocumentExtractionService.extractFromImageBuffers([{ buffer: Buffer.from('test-image'), mimeType: 'image/png', originalName: 'test.png' }], tokensOut, { config });
    assert.equal(pages.length, 1);
    assert.match(pages[0].rawText, /Vận tốc/);
    assert.equal(pages[0].ocrAverageConfidence, 0.45);
    assert.equal(tokensOut.totalTokens, 20);
    await FeedbackAnalysisService.classifyFeedback({ targetType: 'analysis', category: 'incorrect', note: 'bear-pipeline-test', config, tokensOut });
    assert.equal(calls, 2);
  } finally { globalThis.fetch = oldFetch; setBearRuntimeApiKey(''); }
});
