import test from 'node:test';
import assert from 'node:assert/strict';
import { callGeminiChatCompletion } from './geminiProvider.js';
import { callGroqChatCompletion } from './groqProvider.js';
import { callMistralChatCompletion } from './mistralProvider.js';
import { callCloudflareChatCompletion } from './cloudflareProvider.js';

const TRUNCATED_JSON =
  '{"claims":[{"blockId":"p1_b1","sourcePage":1,"sourceText":"Gia tốc đặc trưng cho sự thay đổi vận tốc","chapter":"C1","concept":"Gia tốc","importanceWeight":3,"evaluationStatus":"CORRECT","explanation":"Đúng chuẩn."},{"blockId":"p1_b2","sourceText":"a = (v - v0)';

test('every provider surfaces finish_reason="length" instead of silently returning cut-off JSON', async () => {
  const originalFetch = globalThis.fetch;
  const jsonResponse = (extra: Record<string, unknown>) =>
    new Response(
      JSON.stringify({
        model: 'test-model',
        choices: [{ message: { content: TRUNCATED_JSON }, finish_reason: 'length' }],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
        ...extra,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  globalThis.fetch = (async () => jsonResponse({})) as typeof fetch;

  try {
    const gemini = await callGeminiChatCompletion({
      modelId: 'gemini:gemini-4-hydrogen',
      prompt: 'Grade',
      jsonMode: true,
      apiKeyOverride: 'AIzaTestKey123456',
    });
    assert.equal(gemini.finishReason, 'length');
    assert.ok(gemini.text.includes('a = (v - v0)'), 'raw text is preserved for salvage');

    const mistral = await callMistralChatCompletion({
      modelId: 'mistral:mistral-small-latest',
      prompt: 'Grade',
      jsonMode: true,
      apiKeyOverride: 'mistral-test-key',
    });
    assert.equal(mistral.finishReason, 'length');

    process.env.GROQ_API_KEY = 'gsk_test_key_1234567890';
    const groq = await callGroqChatCompletion({
      modelId: 'groq:openai/gpt-oss-120b',
      prompt: 'Grade',
      jsonMode: true,
    });
    assert.equal(groq.finishReason, 'length');

    const cf = await callCloudflareChatCompletion({
      modelId: 'cf:@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      prompt: 'Grade',
      jsonMode: true,
      credentialsOverride: {
        accountId: '0123456789abcdef0123456789abcdef',
        apiToken: 'cf_test_token_1234567890abcdef',
      },
    });
    assert.equal(cf.finishReason, 'length');
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.GROQ_API_KEY;
  }
});

test('providers report "stop" when the model finished a complete JSON payload', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        model: 'test-model',
        choices: [
          {
            message: { content: '{"claims":[]}' },
            finish_reason: 'stop',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const gemini = await callGeminiChatCompletion({
      modelId: 'gemini:gemini-4-hydrogen',
      prompt: 'Grade',
      jsonMode: true,
      apiKeyOverride: 'AIzaTestKey123456',
    });
    assert.equal(gemini.finishReason, 'stop');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
