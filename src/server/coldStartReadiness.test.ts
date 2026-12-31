import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildColdStartReadinessReport,
  detectProviderFromModelId,
  getColdStartEnvTemplate,
} from './singleKeyService.js';
import { executeRoutedAiTask } from './modelRouter.js';
import { DEFAULT_TASK_MODELS } from './modelDefaults.js';
import type { SystemAiConfig } from '../core/types.js';

function makeTestConfig(activeModel: string, fallbackModel: string): SystemAiConfig {
  const taskModels = { ...DEFAULT_TASK_MODELS };
  for (const key of Object.keys(taskModels) as Array<keyof typeof taskModels>) {
    taskModels[key] = {
      ...taskModels[key],
      defaultModel: activeModel,
      fallbackModel,
      enableFallback: true,
    };
  }
  return {
    enabled: true,
    disabledReason: '',
    maintenanceMessage: '',
    updatedAt: new Date().toISOString(),
    updatedBy: 'admin@example.com',
    rateLimitConfig: {
      requestsPerMinute: 15,
      requestsPerHour: 120,
      analysesPerDay: 35,
      cooldownSeconds: 2,
      maximumConcurrentJobs: 3,
      maximumPagesPerAnalysis: 25,
      maximumFileSizeMb: 20,
    },
    activeModel,
    configVersion: 1,
    allowedOrigins: [],
    taskModels,
  };
}

test('detectProviderFromModelId identifies Gemini and Groq', () => {
  assert.equal(detectProviderFromModelId('gemini:gemini-4-hydrogen'), 'gemini');
  assert.equal(detectProviderFromModelId('gemini:gemini-3.6-flash'), 'gemini');
  assert.equal(detectProviderFromModelId('gemini-3.8-flash'), 'gemini');
  assert.equal(detectProviderFromModelId('groq:openai/gpt-oss-120b'), 'groq');
});

test('buildColdStartReadinessReport returns ready_24_7 when only GEMINI_API_KEY and KEY_ENCRYPTION_SECRET are configured', () => {
  const report = buildColdStartReadinessReport({
    activeModel: 'gemini:gemini-4-hydrogen',
    runtimePlatform: 'vercel',
    encryptionSecretConfigured: true,
    geminiEnvConfigured: true,
    groqEnvConfigured: false,
    groqAdminOverrideActive: false,
  });

  assert.equal(report.overallStatus, 'ready_24_7');
  assert.equal(report.activeProvider, 'gemini');
  assert.equal(report.activeModelCoveredByEnv, true);
  assert.equal(report.providers.gemini?.survivesColdStartWhenAdminOffline, true);
  assert.equal(report.warnings.length, 0);
});

test('buildColdStartReadinessReport flags at_risk when only Admin UI keys exist without server env vars', () => {
  const report = buildColdStartReadinessReport({
    activeModel: 'groq:openai/gpt-oss-120b',
    runtimePlatform: 'vercel',
    encryptionSecretConfigured: false,
    geminiEnvConfigured: false,
    groqEnvConfigured: false,
    groqAdminOverrideActive: true,
  });

  assert.equal(report.overallStatus, 'at_risk');
  assert.equal(report.anyProviderCoveredByEnv, false);
  assert.equal(report.activeModelCoveredByEnv, false);
  assert.equal(report.providers.groq.survivesColdStartWhenAdminOffline, false);
  assert.ok(report.warnings.length >= 2);
});

test('buildColdStartReadinessReport flags partial_risk when fallback provider has env but primary or encryption secret is missing', () => {
  const reportMissingPrimary = buildColdStartReadinessReport({
    activeModel: 'groq:openai/gpt-oss-120b',
    runtimePlatform: 'render',
    encryptionSecretConfigured: true,
    geminiEnvConfigured: true,
    groqEnvConfigured: false,
    groqAdminOverrideActive: true,
  });

  assert.equal(reportMissingPrimary.overallStatus, 'partial_risk');
  assert.equal(reportMissingPrimary.anyProviderCoveredByEnv, true);
  assert.equal(reportMissingPrimary.activeModelCoveredByEnv, false);
  assert.equal(reportMissingPrimary.providers.gemini?.survivesColdStartWhenAdminOffline, true);

  const reportMissingEnc = buildColdStartReadinessReport({
    activeModel: 'gemini:gemini-4-hydrogen',
    runtimePlatform: 'vercel',
    encryptionSecretConfigured: false,
    geminiEnvConfigured: true,
    groqEnvConfigured: true,
    groqAdminOverrideActive: false,
  });

  assert.equal(reportMissingEnc.overallStatus, 'partial_risk');
  assert.equal(reportMissingEnc.activeModelCoveredByEnv, true);
  assert.equal(reportMissingEnc.encryptionSecretConfigured, false);
});

test('buildColdStartReadinessReport returns ready_24_7 when active provider env and KEY_ENCRYPTION_SECRET are configured', () => {
  const report = buildColdStartReadinessReport({
    activeModel: 'gemini:gemini-4-hydrogen',
    runtimePlatform: 'vercel',
    encryptionSecretConfigured: true,
    geminiEnvConfigured: true,
    groqEnvConfigured: true,
    groqAdminOverrideActive: false,
  });

  assert.equal(report.overallStatus, 'ready_24_7');
  assert.equal(report.activeModelCoveredByEnv, true);
  assert.equal(report.encryptionSecretConfigured, true);
  assert.equal(report.warnings.length, 0);
});

test('getColdStartEnvTemplate includes only supported providers', () => {
  const tpl = getColdStartEnvTemplate();
  assert.match(tpl, /^GEMINI_API_KEY=$/m);
  assert.doesNotMatch(tpl, /^(MISTRAL_|BEAR_|CLOUDFLARE_|ENABLE_LEGACY_FREE_PROVIDERS)/m);
  assert.match(tpl, /^GROQ_API_KEY=$/m);
  assert.match(tpl, /^KEY_ENCRYPTION_SECRET=$/m);
  assert.match(tpl, /^ALLOWED_ORIGIN=$/m);
});

test('executeRoutedAiTask routes across Gemini and Groq', async () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;

  try {
    process.env.GEMINI_API_KEY = 'gemini_test_key_123456';
    process.env.GROQ_API_KEY = 'gsk_test_key_123456';

    const attemptedModels: string[] = [];
    const cfg: SystemAiConfig = {
      ...makeTestConfig('gemini:gemini-4-hydrogen', 'gemini:gemini-3.6-flash'),
      taskModels: { ...DEFAULT_TASK_MODELS },
    };

    const gradeRes = await executeRoutedAiTask({
      taskType: 'knowledge_analysis',
      config: cfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        attemptedModels.push(modelId);
        return { ok: true, modelId };
      },
    });

    const quizRes = await executeRoutedAiTask({
      taskType: 'quiz_generation',
      config: cfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        attemptedModels.push(modelId);
        return { ok: true, modelId };
      },
    });

    assert.equal(gradeRes.modelId, 'gemini:gemini-3.1-flash-lite');
    assert.equal(quizRes.modelId.startsWith('groq:'), true);
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
  }
});

test('executeRoutedAiTask rescues immediately via env-configured Gemini provider after cold start without needing extra feature flags', async () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;

  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    process.env.GEMINI_API_KEY = 'gemini_test_env_cold_start_key_123456';

    const attemptedModels: string[] = [];
    const cfg = makeTestConfig('groq:openai/gpt-oss-120b', 'groq:qwen/qwen3.8-27b');

    const result = await executeRoutedAiTask({
      taskType: 'knowledge_analysis',
      config: cfg,
      bypassCache: true,
      runWithModel: async (modelId) => {
        attemptedModels.push(modelId);
        return { ok: true, modelId };
      },
    });

    assert.equal(result.modelId.startsWith('gemini:'), true);
    assert.equal(attemptedModels.length, 1);
    assert.equal(attemptedModels[0].startsWith('gemini:'), true);
    assert.equal(attemptedModels.some((m) => m.startsWith('groq:')), false);
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
  }
});
