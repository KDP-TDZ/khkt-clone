import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyProviderFailure,
  clearAiResponseCache,
  clearProviderCooldown,
  DEFAULT_TASK_MODELS,
  executeRoutedAiTask,
  getProviderHealthSnapshot,
  isProviderCoolingDown,
  type RoutedAttemptTrace,
} from './modelRouter.js';
import type { ReferenceChunk, SubjectId, SystemAiConfig } from '../core/types.js';
import { getAuthoritativeAiConfigSnapshot, mergeTaskModels, updateAuthoritativeAiConfig } from './aiGuardService.js';
import { llmDeadline, MIN_HOP_MS } from './llmAttempt.js';
import {
  DocumentExtractionService,
  KnowledgeAnalysisService,
  LITE_GRADING_HOP_TIMEOUT_MS,
  MAX_GRADING_CLUSTER_JOBS,
  MAX_GRADING_SPLIT_DEPTH,
  OCR_FAST_TIMEOUT_MS,
} from './geminiPipeline.js';
import { callGeminiChatCompletion } from './geminiProvider.js';
import { callGroqChatCompletion } from './groqProvider.js';

function createBaseConfig(primary = 'gemini:gemini-4-hydrogen', fallback = 'groq:openai/gpt-oss-120b'): SystemAiConfig {
  const taskModels = { ...DEFAULT_TASK_MODELS };
  for (const key of Object.keys(taskModels) as Array<keyof typeof taskModels>) {
    taskModels[key] = {
      ...taskModels[key],
      defaultModel: primary,
      fallbackModel: fallback,
      enableFallback: true,
    };
  }
  return {
    enabled: true,
    disabledReason: '',
    maintenanceMessage: '',
    allowedOrigins: [],
    activeModel: primary,
    adaptiveLongTextThresholdChars: 1500,
    configVersion: 1,
    rateLimitConfig: {
      requestsPerMinute: 20,
      requestsPerHour: 120,
      analysesPerDay: 50,
      cooldownSeconds: 5,
      maximumConcurrentJobs: 3,
      maximumPagesPerAnalysis: 25,
      maximumFileSizeMb: 20,
    },
    taskModels,
    updatedAt: new Date().toISOString(),
    updatedBy: 'test',
  };
}

test('legacy unified routes and retired providers reset to task defaults without mutating saved settings', () => {
  const saved = createBaseConfig('gemini:gemini-3.6-flash').taskModels;
  assert.equal(Object.keys(saved).length, 11);
  for (const task of Object.values(saved)) task.promptVersion = 'v8.1_gemini4_hydrogen';
  assert.deepEqual(mergeTaskModels(DEFAULT_TASK_MODELS, saved, true), DEFAULT_TASK_MODELS);
  assert.equal(saved.claim_validation.defaultModel, 'gemini:gemini-3.6-flash');

  for (const id of ['mistral:mistral-small-latest', 'bear:legacy', 'cf:@cf/legacy']) {
    for (const field of ['defaultModel', 'fallbackModel', 'oneTimeOverrideModel']) {
      const current = { ...DEFAULT_TASK_MODELS, claim_validation: {
        ...DEFAULT_TASK_MODELS.claim_validation, [field]: id, enableFallback: false,
      } };
      assert.deepEqual(mergeTaskModels(DEFAULT_TASK_MODELS, current, true), DEFAULT_TASK_MODELS);
    }
  }
  const custom = { ...DEFAULT_TASK_MODELS, quiz_generation: {
    ...DEFAULT_TASK_MODELS.quiz_generation, defaultModel: 'gemini:gemini-3.6-flash',
  } };
  assert.deepEqual(mergeTaskModels(DEFAULT_TASK_MODELS, custom, true), custom);
});

test('v10 task routes reset to v11; manual Hydrogen remains selectable on v11', () => {
  const saved = structuredClone(DEFAULT_TASK_MODELS);
  for (const task of Object.values(saved)) task.promptVersion = 'v10_task_routes_by_task';
  const hydrogen = 'gemini:gemini-4-hydrogen';
  saved.curriculum_extraction.defaultModel = hydrogen;
  saved.knowledge_analysis.defaultModel = hydrogen;
  saved.completeness_analysis.defaultModel = hydrogen;
  saved.claim_validation.fallbackModel = hydrogen;
  const migrated = mergeTaskModels(DEFAULT_TASK_MODELS, saved, true);
  assert.deepEqual(migrated, DEFAULT_TASK_MODELS);
  for (const task of Object.values(migrated)) assert.equal(task.promptVersion, 'v11_task_routes_by_task');
  assert.equal(saved.knowledge_analysis.defaultModel, hydrogen);
  migrated.knowledge_analysis.defaultModel = hydrogen;
  assert.deepEqual(mergeTaskModels(DEFAULT_TASK_MODELS, migrated, true), migrated);
});

test('a maintenance patch from an older admin client preserves the per-task routes', async () => {
  const before = getAuthoritativeAiConfigSnapshot();
  const updated = await updateAuthoritativeAiConfig({
    activeModel: before.activeModel, maintenanceMessage: before.maintenanceMessage, enabled: before.enabled,
  }, 'test', 'admin@example.test', '');
  assert.deepEqual(updated.taskModels, before.taskModels);
  assert.equal(updated.taskModels.claim_validation.defaultModel, 'groq:openai/gpt-oss-120b');
});

test('Hydrogen timeout reserves a Groq hop; an exhausted deadline skips retry and fallback', async (t) => {
  const { GEMINI_API_KEY, GROQ_API_KEY } = process.env;
  process.env.GEMINI_API_KEY = 'test_gemini_budget';
  process.env.GROQ_API_KEY = 'gsk_test_budget';
  clearProviderCooldown();
  t.after(() => {
    if (GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = GEMINI_API_KEY;
    if (GROQ_API_KEY === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = GROQ_API_KEY;
    clearProviderCooldown();
  });
  const opts = { taskType: 'knowledge_analysis' as const, config: createBaseConfig(),
    bypassCache: true, overallTimeoutMs: 4_000 };
  const calls: string[] = [];
  const result = await executeRoutedAiTask({ ...opts, runWithModel: async (model) => {
    calls.push(model);
    const hop = llmDeadline.getStore()!;
    if (model.startsWith('gemini:')) {
      return new Promise<never>((_, reject) => {
        hop.signal.addEventListener('abort', () => reject(new Error('timed out')), { once: true });
      });
    }
    assert.ok(hop.deadline - Date.now() >= MIN_HOP_MS);
    return { ok: true };
  } });
  assert.equal(result.usedFallback, true);
  assert.deepEqual(calls, ['gemini:gemini-4-hydrogen', 'groq:openai/gpt-oss-120b']);

  const start = Date.now();
  const clock = t.mock.method(Date, 'now', () => start);
  const exhausted: string[] = [];
  await assert.rejects(executeRoutedAiTask({ ...opts, taskType: 'subject_classification',
    config: { ...opts.config, taskModels: DEFAULT_TASK_MODELS }, primary429RetryBackoffMs: 10,
    runWithModel: async (model) => {
      exhausted.push(model);
      clock.mock.mockImplementation(() => start + opts.overallTimeoutMs - 178);
      throw new Error('429 RESOURCE_EXHAUSTED');
    },
  }));
  assert.deepEqual(exhausted, ['groq:openai/gpt-oss-20b']);
});

test('classifyProviderFailure detects Gemini HTTP 402 subscription errors for billing cooldown', () => {
  const c1 = classifyProviderFailure(
    new Error('Gemini 402 PROVIDER_BILLING_REQUIRED (gemini-4-hydrogen): You need a subscription to access this API.')
  );
  assert.equal(c1.code, 'PROVIDER_BILLING_REQUIRED');
  assert.equal(c1.shouldCooldown, true);
  assert.equal(c1.cooldownStatus, 'billing_blocked');

  const c2 = classifyProviderFailure(
    new Error('Gemini HTTP 402 (gemini-4-hydrogen): You need a subscription to access this API.')
  );
  assert.equal(c2.code, 'PROVIDER_BILLING_REQUIRED');
  assert.equal(c2.shouldCooldown, true);

  const c3 = classifyProviderFailure(new Error('Gemini 429 RESOURCE_EXHAUSTED (gemini-4-hydrogen): rate limit'));
  assert.equal(c3.code, 'PROVIDER_QUOTA_EXCEEDED');
  assert.equal(c3.shouldCooldown, false);
});

test('CHAM sends Flash Lite and DO falls back from Groq 120B to Flash Lite', async (t) => {
  const env = process.env;
  process.env = { ...env, GEMINI_API_KEY: 'test_gemini', GROQ_API_KEY: 'gsk_test', AI_VERIFY_MODE: 'on' };
  clearAiResponseCache();
  clearProviderCooldown();
  t.after(() => {
    process.env = env;
    clearAiResponseCache();
    clearProviderCooldown();
  });

  const rawText = 'The sum of two and three is five.';
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const { model } = JSON.parse(String(init?.body));
    calls.push(model);
    if (model === 'openai/gpt-oss-120b') return new Response('unavailable', { status: 503 });
    const content = JSON.stringify(calls.length === 1 ? {
      claims: [{ blockId: 'p1_b1', sourcePage: 1, sourceText: rawText, evaluationStatus: 'CORRECT' }],
      coverageItems: [],
    } : { adjustments: [] });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });

  const { gradingAudit } = await KnowledgeAnalysisService.runFullVerification({
    pages: [{ pageNumber: 1, rawText, blocks: [], ocrAverageConfidence: 1 }],
    grade: '10', subject: 'toan', textbookReferenceId: '', textbookTitle: '',
    selectedChapters: [], scope: '', referenceChunks: [], enableWebGrounding: false,
    tokensOut: { promptTokens: 0, candidateTokens: 0, totalTokens: 0 },
  });
  assert.deepEqual(calls, ['gemini-3.1-flash-lite', 'openai/gpt-oss-120b', 'gemini-3.1-flash-lite']);
  assert.deepEqual(gradingAudit.adaptiveApiPlan?.gradeModels, ['gemini:gemini-3.1-flash-lite']);
  assert.deepEqual(gradingAudit.adaptiveApiPlan?.verifyModels, ['gemini:gemini-3.1-flash-lite']);
});

test('Lite grading and OCR hops are capped at 8s and a Lite timeout fails over to Groq', async (t) => {
  assert.equal(LITE_GRADING_HOP_TIMEOUT_MS, 8_000);
  assert.equal(OCR_FAST_TIMEOUT_MS, 8_000);
  const previous = process.env;
  process.env = { ...previous, GEMINI_API_KEY: 'test_gemini', GROQ_API_KEY: 'gsk_test' };
  clearAiResponseCache();
  clearProviderCooldown();
  t.after(() => {
    process.env = previous;
    clearAiResponseCache();
    clearProviderCooldown();
  });

  const calls: string[] = [];
  const result = await executeRoutedAiTask({
    taskType: 'subject_classification',
    config: createBaseConfig('gemini:gemini-3.1-flash-lite', 'groq:openai/gpt-oss-120b'),
    bypassCache: true,
    overallTimeoutMs: 4_000,
    runWithModel: async (modelId) => {
      calls.push(modelId);
      if (modelId.startsWith('gemini:')) throw new Error('AI_TIMEOUT: timed out');
      return { ok: true, modelId };
    },
  });

  assert.equal(result.usedFallback, true);
  assert.deepEqual(calls, ['gemini:gemini-3.1-flash-lite', 'groq:openai/gpt-oss-120b']);
});

test('broken Lite HTTP 200 logs only its rejection code and a Groq 429 retry preserves the cluster', async (t) => {
  const previous = process.env;
  process.env = { ...previous, GEMINI_API_KEY: 'test_gemini', GROQ_API_KEY: 'gsk_test', AI_VERIFY_MODE: 'off' };
  clearAiResponseCache();
  clearProviderCooldown();
  t.after(() => {
    process.env = previous;
    clearAiResponseCache();
    clearProviderCooldown();
  });

  const warnings = t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'log', () => {});
  let liteCalls = 0;
  let groqCalls = 0;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const { model } = JSON.parse(String(init?.body));
    if (model === 'gemini-3.1-flash-lite') {
      liteCalls += 1;
      if (liteCalls === 1) {
        return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'not-json' } }] });
      }
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"adjustments":[]}' } }] });
    }
    groqCalls += 1;
    if (groqCalls === 1) {
      return Response.json(
        { error: { code: 'rate_limit_exceeded' } },
        { status: 429, headers: { 'Retry-After': '46' } }
      );
    }
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        claims: [{ blockId: 'p1_b1', sourceText: 'The sum is five.', evaluationStatus: 'CORRECT' }],
      }) } }],
    });
  });

  const result = await KnowledgeAnalysisService.runFullVerification({
    pages: [{ pageNumber: 1, rawText: 'The sum is five.', blocks: [], ocrAverageConfidence: 1 }],
    config: createBaseConfig('gemini:gemini-3.1-flash-lite', 'groq:openai/gpt-oss-120b'),
    grade: '10', subject: 'toan', textbookReferenceId: '', textbookTitle: '',
    selectedChapters: [], scope: '', referenceChunks: [], enableWebGrounding: false,
    tokensOut: { promptTokens: 0, candidateTokens: 0, totalTokens: 0 },
  });

  const rejection = warnings.mock.calls.find((call) => call.arguments[0] === '[ai-json-rejection]');
  assert.equal((rejection?.arguments[1] as { code?: string })?.code, 'invalid_json');
  assert.doesNotMatch(JSON.stringify(rejection?.arguments || []), /not-json|test_gemini|The sum is five/);
  assert.ok(result.claims.length > 0, 'the broken Lite response must not lose the cluster');
  assert.equal(groqCalls, 2, 'Groq must retry one 429 within the grading backoff budget');
});

async function gradePages(
  t: TestContext, texts: string[], intercept?: (ids: string[], model: string) => Response | undefined,
  referenceChunks: ReferenceChunk[] = [], subject: SubjectId = 'toan',
) {
  const env = process.env;
  process.env = { ...env, GEMINI_API_KEY: 'test_gemini', GROQ_API_KEY: 'gsk_test', AI_VERIFY_MODE: 'off' };
  clearAiResponseCache();
  clearProviderCooldown();
  t.after(() => {
    process.env = env;
    clearAiResponseCache();
    clearProviderCooldown();
  });
  const logs = t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const { messages, model } = JSON.parse(String(init?.body));
    const prompt: string = messages.at(-1).content;
    const blocks = [...prompt.matchAll(/\[(?:blockId=)?(p\d+_b\d+)(?: [^\]]+)?\] ([^\n]+)/g)];
    const response = intercept?.(blocks.map((m) => m[1]), model);
    if (response) return response;
    const claims = blocks.filter((m) => !m[2].startsWith('Phần ')).map(([, blockId, sourceText]) => ({
      blockId, sourceText, evaluationStatus: 'CORRECT',
    }));
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ claims }) } }] });
  });
  const result = await KnowledgeAnalysisService.runFullVerification({
    pages: texts.map((rawText, i) => ({ pageNumber: i + 1, rawText, blocks: [], ocrAverageConfidence: 1 })),
    config: createBaseConfig('groq:openai/gpt-oss-120b', 'gemini:gemini-3.1-flash-lite'),
    grade: '10', subject, textbookReferenceId: '', textbookTitle: '',
    selectedChapters: [], scope: '', referenceChunks, enableWebGrounding: false,
    tokensOut: { promptTokens: 0, candidateTokens: 0, totalTokens: 0 },
  });
  const attempts = logs.mock.calls.filter((c) => c.arguments[0] === '[llm-attempt]').map((c) => c.arguments[1]);
  return { ...result, attempts };
}

test('one-page grading stays within the cluster-job and split-depth caps', async (t) => {
  const result = await gradePages(t, ['Quỹ đạo là đường tròn. Vận tốc tiếp tuyến thay đổi theo thời gian.']);
  assert.ok(result.attempts.length <= 4);
  assert.ok(result.attempts.every((attempt) => String(attempt.clusterId).split('.').length - 1 <= 2));
});

test('recursive cluster splitting stops at the hard job and depth budgets', async (t) => {
  const result = await gradePages(t, [`First ${'word '.repeat(6000)}last.`]);
  assert.ok(result.attempts.length <= MAX_GRADING_CLUSTER_JOBS);
  assert.ok(result.attempts.every((attempt) => String(attempt.clusterId).split('.').length - 1 <= MAX_GRADING_SPLIT_DEPTH));
});
test('Gemini 429 fails over to Groq without a second Gemini attempt', async () => {
  const previous = process.env;
  process.env = { ...previous, GEMINI_API_KEY: 'test_gemini', GROQ_API_KEY: 'gsk_test' };
  clearAiResponseCache();
  clearProviderCooldown();
  try {
    const calls: string[] = [];
    const result = await executeRoutedAiTask({
      taskType: 'knowledge_analysis',
      config: createBaseConfig('gemini:gemini-4-hydrogen', 'groq:openai/gpt-oss-120b'),
      bypassCache: true,
      runWithModel: async (modelId) => {
        calls.push(modelId);
        if (modelId.startsWith('gemini:')) throw new Error('Gemini API error (HTTP 429): rate limit');
        return { ok: true };
      },
    });
    assert.equal(result.usedFallback, true);
    assert.deepEqual(calls, ['gemini:gemini-4-hydrogen', 'groq:openai/gpt-oss-120b']);
  } finally {
    process.env = previous;
    clearAiResponseCache();
    clearProviderCooldown();
  }
});

const motionDefinitions = 's là quãng đường (m); v là vận tốc (m/s); t là thời gian';

test('full grading anchors only the missing seconds on the formula, not the velocity unit', async (t) => {
  const result = await gradePages(t, [motionDefinitions, 's=v.t'], undefined, [], 'vat_ly');
  const formula = result.claims.find((c) => c.blockId === 'p2_b1');
  assert.equal(formula?.evaluationStatus, 'PARTIALLY_CORRECT');
  assert.equal(formula?.shortFix, 'Cần bổ sung: t: (s)');
  assert.deepEqual(result.annotations.map((a) => [a.annotationKind, a.errorSpan, a.locationStatus]),
    [['partial', 's=v.t', 'verified']]);
});

test('full grading keeps the original operation correction even when seconds are missing', async (t) => {
  const shortFix = 'Sai phép toán: sửa s=v+t thành s=v.t';
  const result = await gradePages(t, [motionDefinitions, 's=v+t'], (ids) => {
    if (!ids.includes('p2_b1')) return;
    const claims = [{ blockId: 'p2_b1', sourceText: 's=v+t', evaluationStatus: 'INCORRECT',
      errorSpan: 's=v+t', shortFix, correctKnowledge: 's=v.t' }];
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ claims }) } }] });
  }, [], 'vat_ly');
  const formula = result.claims.find((c) => c.blockId === 'p2_b1');
  assert.equal(formula?.evaluationStatus, 'INCORRECT');
  assert.equal(formula?.shortFix, shortFix);
  assert.equal(formula?.correctKnowledge, 's=v.t');
  assert.match(formula?.explanation ?? '', /Cần bổ sung: t: \(s\)/);
  assert.deepEqual(result.annotations.map((a) => [a.annotationColor, a.errorSpan]), [['red', 's=v+t']]);
});

test('full grading marks explicitly wrong seconds as a knowledge error', async (t) => {
  const result = await gradePages(t, [`${motionDefinitions} (m/s).`, 's=v.t'], undefined, [], 'vat_ly');
  const formula = result.claims.find((c) => c.blockId === 'p2_b1');
  assert.equal(formula?.evaluationStatus, 'INCORRECT');
  assert.equal(formula?.shortFix, 'Sai đơn vị: t: m/s → s');
  assert.deepEqual(result.annotations.map((a) => a.annotationColor), ['red']);
});

test('full grading does not borrow mol/L from another quantity', async (t) => {
  const result = await gradePages(t, ['n là số mol (mol); V là thể tích (L); [H+] (mol/L).', 'C_M = n/V'], undefined, [], 'hoa_hoc');
  const formula = result.claims.find((c) => c.blockId === 'p2_b1');
  assert.equal(formula?.evaluationStatus, 'PARTIALLY_CORRECT');
  assert.equal(formula?.shortFix, 'Cần bổ sung: nồng độ mol (mol/L)');
  assert.deepEqual(result.annotations.map((a) => a.annotationKind), ['partial']);
});

for (const [subject, definitions, formula] of [
  ['vat_ly', `${motionDefinitions} (s).`, 's=v.t'],
  ['hoa_hoc', 'C_M là nồng độ mol (mol/L); n là số mol (mol); V là thể tích (L).', 'C_M = n/V'],
] as const) {
  test(`full grading accepts ${formula} with all definitions on the preceding page`, async (t) => {
    const result = await gradePages(t, [definitions, formula], undefined, [], subject);
    assert.deepEqual(result.claims.map((c) => c.evaluationStatus), ['CORRECT', 'CORRECT']);
    assert.deepEqual(result.annotations, []);
  });
}

test('failed definition cluster still supplies OCR units and cannot cause a false MISSING', async (t) => {
  const result = await gradePages(t, [`${motionDefinitions} (s).`, 's=v.t'], (ids) => {
    if (ids.includes('p1_b1')) return new Response('unavailable', { status: 503 });
    const content = JSON.stringify({
      claims: [
        { blockId: 'p2_b1', sourceText: 's=v.t', evaluationStatus: 'CORRECT' },
        { blockId: 'p2_b1', sourceText: 'Đơn vị thời gian', evaluationStatus: 'MISSING' },
      ],
      coverageItems: [{ concept: 'Đơn vị thời gian', status: 'MISSING' }],
    });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  }, [], 'vat_ly');
  assert.deepEqual(result.gradingAudit.incompleteClusters, ['cluster_1']);
  assert.deepEqual(result.claims.map((c) => [c.sourceText, c.evaluationStatus]), [['s=v.t', 'CORRECT']]);
  assert.equal(result.coverageItems.some((c) => c.status === 'MISSING'), false);
  assert.deepEqual(result.annotations, []);
});

test('all eight sections count, including two consecutive empty headings omitted by the model', async (t) => {
  const headings = Array.from({ length: 8 }, (_, i) => `Phần ${i + 1}: Phép cộng`);
  const parts = headings.map((heading, i) => i < 6 ? `${heading}\n${i} + 1 = ${i + 1}` : heading);
  const result = await gradePages(t, [parts.slice(0, 4).join('\n'), parts.slice(4).join('\n')]);
  assert.deepEqual(result.coverageItems.map((c) => c.concept), headings);
  assert.equal(result.completenessBreakdown.missingCount, 2);
  assert.equal(result.completenessScore, 75);
  assert.deepEqual(result.claims.filter((c) => c.evaluationStatus === 'MISSING').map((c) => c.blockId), ['p2_b5', 'p2_b6']);
  assert.equal(result.verificationIncomplete, false);
});

test('large prompts split before the first request, retaining both ends of the same OCR block', async (t) => {
  const large = `First ${'word '.repeat(7000)}last.`;
  const result = await gradePages(t, [large, 'The sum of two and three is five.']);
  const parts = result.claims.filter((c) => c.blockId === 'p1_b1');
  assert.ok(parts.length >= 2);
  assert.ok(parts.some((c) => c.sourceText.startsWith('First')));
  assert.ok(parts.some((c) => c.sourceText.endsWith('last.')));
  assert.ok(!result.attempts.some((a) => a.clusterId === 'cluster_1'));
});

test('length at 6144 splits the failed cluster without replaying it or its successful sibling', async (t) => {
  const result = await gradePages(t, ['Two and three make five.\nFour and three make seven.', 'Five and six make eleven.'],
    (ids) => ids.length === 2 ? Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }],
      usage: { completion_tokens: 6144 } }) : undefined);
  assert.deepEqual(result.attempts.map((a) => a.clusterId).sort(), ['cluster_1', 'cluster_1.1', 'cluster_1.2', 'cluster_2']);
  assert.ok(result.attempts.every((a) => a.maxTokens === 6144));
  assert.equal(result.claims.length, 3);
  assert.equal(result.verificationIncomplete, false);
});

test('a failed cluster reports its ID and preserves the other grade without false rubric omissions', async (t) => {
  const result = await gradePages(t, ['Two and three make five.', 'Five and six make eleven.'], (ids, model) =>
    ids.includes('p2_b1') ? Response.json({ error: { code: 'rate_limit_exceeded' } }, {
      status: model.startsWith('gemini') ? 429 : 413, headers: { 'Retry-After': '46' },
    }) : undefined, [{
      chunkId: 'addition', referenceId: 'math', grade: '10', subject: 'toan', textbookSeries: 'Math',
      chapter: 'Arithmetic', lesson: 'Addition', pageNumber: 1, sectionTitle: 'Addition across ten',
      content: 'Five and six make eleven.', keywords: [], learningObjectives: [], conceptTags: [],
    }]);
  // Cluster 2 gets the initial Lite hop, provider failover, then one bounded Lite short-prompt recovery hop.
  assert.equal(result.attempts.length, 4);
  assert.deepEqual(result.claims.map((c) => c.blockId), ['p1_b1']);
  assert.equal(result.gradingAudit.rubricMode, 'fixed_textbook_rubric');
  assert.equal(result.coverageItems.some((item) => item.status === 'MISSING'), false);
  assert.equal(result.claims.some((claim) => claim.evaluationStatus === 'MISSING'), false);
  assert.equal(result.verificationIncomplete, true);
  assert.deepEqual(result.gradingAudit.incompleteClusters, ['cluster_2']);
});

test('length below budget retries the same model with double tokens outside grading before fallback', async (t) => {
  const previousEnv = process.env;
  process.env = { ...previousEnv, GEMINI_API_KEY: 'test_gemini', GROQ_API_KEY: 'gsk_test' };
  clearProviderCooldown();
  const calls: Array<{ model: string; maxTokens: number }> = [];
  t.after(() => {
    process.env = previousEnv;
    clearProviderCooldown();
  });
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { model: string; max_tokens: number };
    calls.push({ model: body.model, maxTokens: body.max_tokens });
    if (body.model.startsWith('gemini')) {
      return Response.json({
        choices: [{ finish_reason: 'length', message: { content: '{}' } }],
        usage: { prompt_tokens: 10, completion_tokens: body.max_tokens - 1 },
      });
    }
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: '{"claims":[],"coverageItems":[]}' } }],
    });
  });

  const result = await executeRoutedAiTask({
    taskType: 'knowledge_analysis',
    config: createBaseConfig('gemini:gemini-3.1-flash-lite', 'groq:openai/gpt-oss-120b'),
    bypassCache: true,
    allowCrossProviderRescue: false,
    maxFallbackRetries: 0,
    runWithModel: (modelId) => modelId.startsWith('gemini:')
      ? callGeminiChatCompletion({ modelId, prompt: 'test', jsonMode: true, maxOutputTokens: 4096,
        strictModelLock: true, apiKeyOverride: 'test_gemini' })
      : callGroqChatCompletion({ modelId, prompt: 'test', jsonMode: true, maxOutputTokens: 4096,
        strictModelLock: true, apiKeyOverride: 'gsk_test' }),
  });

  assert.equal(result.usedFallback, true);
  assert.deepEqual(calls, [
    { model: 'gemini-3.1-flash-lite', maxTokens: 4096 },
    { model: 'gemini-3.1-flash-lite', maxTokens: 8192 },
    { model: 'openai/gpt-oss-120b', maxTokens: 4096 },
  ]);
});

test('Manual Hydrogen fails over to Groq 120B; default OCR uses Lite then Qwen; quiz uses Lite without Groq', async (t) => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;

  process.env.GEMINI_API_KEY = 'gemini_unit_test_key_123456';
  process.env.GROQ_API_KEY = 'gsk_free_key_123456';

  clearProviderCooldown();
  clearAiResponseCache();

  try {
    // Knowledge analysis: Hydrogen -> Groq 120B.
    const cfg = createBaseConfig('gemini:gemini-4-hydrogen', 'groq:openai/gpt-oss-120b');
    const calledGrade: string[] = [];

    const gradeRes = await executeRoutedAiTask({
      taskType: 'knowledge_analysis',
      config: cfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        calledGrade.push(modelId);
        if (modelId === 'gemini:gemini-4-hydrogen') {
          throw new Error('503 UNAVAILABLE (Gemini gemini-4-hydrogen): Gemini trả về phản hồi rỗng.');
        }
        return { ok: true, used: modelId };
      },
    });

    assert.equal(gradeRes.usedFallback, true);
    assert.equal(gradeRes.actualModel, 'groq:openai/gpt-oss-120b');
    assert.deepEqual(calledGrade, [
      'gemini:gemini-4-hydrogen',
      'groq:openai/gpt-oss-120b',
    ]);

    const visionModels: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
      const { model } = JSON.parse(String(init?.body));
      visionModels.push(model);
      if (model === 'gemini-3.1-flash-lite') return new Response('unavailable', { status: 503 });
      const content = JSON.stringify({ rawText: 'Sample text for OCR', ocrConfidence: 0.95 });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
    });
    const pages = await DocumentExtractionService.extractFromImageBuffers(
      [{ buffer: Buffer.from('mock image'), mimeType: 'image/png', originalName: 'page.png' }],
      { promptTokens: 0, candidateTokens: 0, totalTokens: 0 },
      { config: { ...cfg, taskModels: DEFAULT_TASK_MODELS } }
    );
    assert.deepEqual(visionModels, ['gemini-3.1-flash-lite', 'qwen/qwen3.8-27b']);
    assert.equal(pages[0].rawText, 'Sample text for OCR');

    // 2) Quiz generation: uses Groq first when configured
    const hybridCfg: SystemAiConfig = {
      ...cfg,
      taskModels: { ...DEFAULT_TASK_MODELS },
    };
    const calledQuizFree: string[] = [];
    const quizFreeRes = await executeRoutedAiTask({
      taskType: 'quiz_generation',
      config: hybridCfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        calledQuizFree.push(modelId);
        return { ok: true, used: modelId };
      },
    });
    assert.equal(quizFreeRes.actualModel.startsWith('groq:'), true);
    assert.equal(calledQuizFree.length, 1);

    // 3) When GROQ_API_KEY is unset, Quiz falls back cleanly to gemini:gemini-3.1-flash-lite
    delete process.env.GROQ_API_KEY;
    const calledQuizGeminiFallback: string[] = [];
    const quizFallbackRes = await executeRoutedAiTask({
      taskType: 'quiz_generation',
      config: hybridCfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        calledQuizGeminiFallback.push(modelId);
        return { ok: true, used: modelId };
      },
    });
    assert.equal(quizFallbackRes.actualModel, 'gemini:gemini-3.1-flash-lite');
    assert.deepEqual(calledQuizGeminiFallback, ['gemini:gemini-3.1-flash-lite']);

    const snap = getProviderHealthSnapshot();
    assert.equal(snap.gemini.configured, true);
    assert.deepEqual(Object.keys(snap).sort(), ['gemini', 'groq']);
    assert.equal(snap.groq.configured, false);
  } finally {
    clearProviderCooldown();
    clearAiResponseCache();
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
  }
});

test('Gemini 402 auto-fails over to Groq, cools down Gemini, and bypasses Gemini until reset', async () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;

  delete process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'gemini_test_key_for_unit_test_123456';
  process.env.GROQ_API_KEY = 'gsk_test_key_for_unit_test_1234567890';

  clearProviderCooldown();
  clearAiResponseCache();

  try {
    const cfg = createBaseConfig();
    const calledModelsRun1: string[] = [];

    const firstResult = await executeRoutedAiTask({
      taskType: 'knowledge_analysis',
      config: cfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        calledModelsRun1.push(modelId);
        if (!modelId.startsWith('groq:')) {
          throw new Error(
            'Gemini 402 PROVIDER_BILLING_REQUIRED (gemini-4-hydrogen): You need a subscription to access this API.'
          );
        }
        return { ok: true, used: modelId };
      },
    });

    assert.equal(firstResult.usedFallback, true);
    assert.ok(firstResult.actualModel.startsWith('groq:'));
    assert.equal(calledModelsRun1.length, 2);
    assert.equal(isProviderCoolingDown('gemini'), true);
    const snapshot = getProviderHealthSnapshot();
    assert.equal(snapshot.gemini.status, 'billing_blocked');
    assert.equal(snapshot.groq.status, 'healthy');

    // Second request must route directly to Groq without calling Gemini again
    const calledModelsRun2: string[] = [];
    const secondResult = await executeRoutedAiTask({
      taskType: 'knowledge_analysis',
      config: cfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        calledModelsRun2.push(modelId);
        return { ok: true, used: modelId };
      },
    });

    assert.equal(calledModelsRun2.length, 1);
    assert.ok(calledModelsRun2[0].startsWith('groq:'));
    assert.ok(secondResult.actualModel.startsWith('groq:'));

    // After Admin resets provider health, Gemini is eligible again
    clearProviderCooldown('gemini');
    assert.equal(isProviderCoolingDown('gemini'), false);
    const calledModelsRun3: string[] = [];
    await executeRoutedAiTask({
      taskType: 'knowledge_analysis',
      config: cfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        calledModelsRun3.push(modelId);
        return { ok: true, used: modelId };
      },
    });
    assert.equal(calledModelsRun3[0], 'gemini:gemini-4-hydrogen');
  } finally {
    clearProviderCooldown();
    clearAiResponseCache();
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
  }
});

test('executeRoutedAiTask attaches multi-hop attemptTrace when all configured providers fail', async () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;

  delete process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'gemini_test_key_for_unit_test_123456';
  process.env.GROQ_API_KEY = 'gsk_test_key_for_unit_test_1234567890';

  clearProviderCooldown();
  clearAiResponseCache();

  try {
    const cfg = createBaseConfig();
    let caught: (Error & { attemptTrace?: RoutedAttemptTrace[] }) | null = null;
    try {
      await executeRoutedAiTask({
        taskType: 'knowledge_analysis',
        config: cfg,
        bypassCache: true,
        runWithModel: async (modelId) => {
          if (modelId.startsWith('groq:')) {
            throw new Error('Groq 401 API_KEY_INVALID (openai/gpt-oss-120b): Invalid API Key');
          }
          throw new Error(
            'Gemini 402 PROVIDER_BILLING_REQUIRED (gemini-4-hydrogen): You need a subscription to access this API.'
          );
        },
      });
    } catch (err) {
      caught = err as Error & { attemptTrace?: RoutedAttemptTrace[] };
    }

    assert.ok(caught);
    assert.ok(Array.isArray(caught.attemptTrace));
    assert.equal(caught.attemptTrace.length, 2);
    assert.equal(caught.attemptTrace[0].provider, 'gemini');
    assert.equal(caught.attemptTrace[0].errorCode, 'PROVIDER_BILLING_REQUIRED');
    assert.equal(caught.attemptTrace[1].provider, 'groq');
    assert.equal(caught.attemptTrace[1].errorCode, 'PROVIDER_AUTH_ERROR');
  } finally {
    clearProviderCooldown();
    clearAiResponseCache();
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
  }
});
