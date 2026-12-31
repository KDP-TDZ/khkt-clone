import { llmAttempts } from './llmAttempt.js';
import { BEAR_PRIMARY_MODEL, callBearChatCompletion, isBearConfigured, isBearModelId, normalizeBearModelId } from './bearProvider.js';
import crypto from 'node:crypto';
import { BoundedTtlCache, buildDeterministicCacheKey } from '../core/cache.js';
import { isWeakGradingOrVerifyModel } from '../core/adaptiveApiPlan.js';
import type {
  AiExecutionLog,
  AiProviderId,
  AiTaskType,
  SystemAiConfig,
} from '../core/types.js';
import {
  callGeminiChatCompletion,
  GEMINI_FAST_MODEL,
  GEMINI_PRIMARY_MODEL,
  isGeminiConfigured,
  isGeminiModelId,
  normalizeGeminiModelId,
} from './geminiProvider.js';
import {
  callMistralChatCompletion,
  isMistralConfigured,
  isMistralModelId,
  MISTRAL_FAST_MODEL,
  MISTRAL_LARGE_MODEL,
  MISTRAL_PRIMARY_MODEL,
  normalizeMistralModelId,
} from './mistralProvider.js';
import {
  callGroqChatCompletion,
  GROQ_RESCUE_MODEL_FAST,
  GROQ_RESCUE_MODEL_STRONG,
  GROQ_VISION_MODEL,
  isGroqConfigured,
  isGroqModelId,
  isGroqVisionModelId,
  normalizeGroqModelId,
} from './groqProvider.js';
import {
  callCloudflareChatCompletion,
  CF_RESCUE_MODEL_FAST,
  CF_RESCUE_MODEL_STRONG,
  isCloudflareConfigured,
  isCloudflareModelId,
} from './cloudflareProvider.js';
import {
  DEFAULT_TASK_MODELS,
  MODEL_CATALOG,
  UNIFIED_FALLBACK_MODEL,
  UNIFIED_PRIMARY_MODEL,
  type ModelCatalogItem,
} from './modelDefaults.js';

export { DEFAULT_TASK_MODELS, MODEL_CATALOG, type ModelCatalogItem };

/**
 * Core Verification tasks (Tab Kiểm định: Quét -> Chấm -> Dò) prioritize official Gemini -> Mistral -> Groq.
 * Auxiliary tasks (Trắc nghiệm, Flashcard, Nhận diện môn, Giải thích, Phản hồi)
 * prioritize Groq -> Gemini -> Mistral -> Cloudflare.
 */
export const VERIFICATION_CORE_TASKS = new Set<AiTaskType>([
  'curriculum_extraction',
  'knowledge_analysis',
  'completeness_analysis',
  'claim_validation',
]);

export const STRICT_STRONG_GRADING_TASKS = new Set<AiTaskType>([
  'knowledge_analysis',
  'completeness_analysis',
  'claim_validation',
]);

export function isVerificationCoreTask(taskType: AiTaskType): boolean {
  return VERIFICATION_CORE_TASKS.has(taskType);
}

export function isStrictStrongGradingTask(taskType: AiTaskType): boolean {
  return STRICT_STRONG_GRADING_TASKS.has(taskType);
}

export function sanitizeStrongModelForTask(taskType: AiTaskType, modelId: string): string {
  const normalized = normalizeSupportedModelId(modelId);
  if (!isStrictStrongGradingTask(taskType) || !isWeakGradingOrVerifyModel(normalized)) {
    return normalized;
  }
  if (isGeminiModelId(normalized)) return GEMINI_PRIMARY_MODEL;
  if (isGroqModelId(normalized)) return GROQ_RESCUE_MODEL_STRONG;
  if (isMistralModelId(normalized)) return MISTRAL_LARGE_MODEL;
  // Cloudflare or unknown weak model -> upgrade to strongest configured grading provider
  if (isGeminiConfigured()) return GEMINI_PRIMARY_MODEL;
  if (isGroqConfigured()) return GROQ_RESCUE_MODEL_STRONG;
  if (isMistralConfigured()) return MISTRAL_LARGE_MODEL;
  return GEMINI_PRIMARY_MODEL;
}

function isProviderConfiguredForTask(
  provider: 'mistral' | 'groq' | 'cloudflare' | 'bearapi'
): boolean {
  if (provider === 'bearapi') return isBearConfigured();
  if (provider === 'mistral') return isMistralConfigured();
  if (provider === 'groq') return isGroqConfigured();
  return isCloudflareConfigured();
}

function defaultGeminiModelForTask(taskType: AiTaskType): string {
  switch (taskType) {
    case 'curriculum_extraction':
    case 'knowledge_analysis':
    case 'completeness_analysis':
    case 'claim_validation':
      return GEMINI_PRIMARY_MODEL;
    default:
      return GEMINI_FAST_MODEL;
  }
}

function defaultMistralRescueModelForTask(taskType: AiTaskType): string {
  switch (taskType) {
    case 'knowledge_analysis':
    case 'completeness_analysis':
    case 'claim_validation':
      return MISTRAL_LARGE_MODEL;
    case 'subject_classification':
    case 'quiz_validation':
    case 'flashcard_generation':
    case 'feedback_analysis':
      return MISTRAL_FAST_MODEL;
    default:
      return MISTRAL_PRIMARY_MODEL;
  }
}

function defaultGroqRescueModelForTask(taskType: AiTaskType): string {
  switch (taskType) {
    case 'knowledge_analysis':
    case 'completeness_analysis':
    case 'claim_validation':
    case 'quiz_generation':
    case 'quiz_blueprint':
      return GROQ_RESCUE_MODEL_STRONG;
    default:
      return GROQ_RESCUE_MODEL_FAST;
  }
}

function defaultCloudflareRescueModelForTask(taskType: AiTaskType): string {
  switch (taskType) {
    case 'knowledge_analysis':
    case 'completeness_analysis':
    case 'quiz_generation':
    case 'quiz_blueprint':
      return CF_RESCUE_MODEL_STRONG;
    default:
      return CF_RESCUE_MODEL_FAST;
  }
}

/**
 * Normalize model IDs across official Gemini / Mistral / Groq, plus optional Cloudflare.
 */
export function normalizeSupportedModelId(modelId: string | null | undefined): string {
  const trimmed = String(modelId || '').trim();
  if (!trimmed) return UNIFIED_PRIMARY_MODEL;
  if (isBearModelId(trimmed)) return normalizeBearModelId(trimmed);
  if (isGeminiModelId(trimmed)) return normalizeGeminiModelId(trimmed);
  if (isGroqModelId(trimmed)) return normalizeGroqModelId(trimmed);
  if (isCloudflareModelId(trimmed)) return trimmed;
  if (trimmed.toLowerCase().startsWith('@cf/')) return `cf:${trimmed}`;
  if (isMistralModelId(trimmed)) return normalizeMistralModelId(trimmed);
  return UNIFIED_PRIMARY_MODEL;
}

interface CachedTaskEnvelope {
  data: unknown;
  requestedModel: string;
  actualModel: string;
  usedFallback: boolean;
  usedOverride: boolean;
  systemFingerprint?: string;
  promptVersion: string;
  configVersion: number;
}

export interface RoutedAiTaskResult<T> {
  data: T;
  modelId: string;
  requestedModel: string;
  actualModel: string;
  usedFallback: boolean;
  usedOverride: boolean;
  cached: boolean;
  systemFingerprint?: string;
  promptVersion: string;
  configVersion: number;
}

const aiResponseCache = new BoundedTtlCache<CachedTaskEnvelope>(320, 6 * 60 * 60 * 1000);
const inFlightTasks = new Map<string, Promise<RoutedAiTaskResult<unknown>>>();
const executionLogs: AiExecutionLog[] = [];

export interface RoutedAttemptTrace {
  provider: AiProviderId;
  modelId: string;
  status: 'success' | 'failed' | 'skipped';
  durationMs: number;
  errorCode?: string;
  error?: string;
}

export interface ProviderHealthSnapshotItem {
  provider: AiProviderId;
  configured: boolean;
  status: 'healthy' | 'unconfigured' | 'billing_blocked' | 'auth_error' | 'cooldown';
  coolingDown: boolean;
  cooldownUntil?: string;
  remainingSeconds: number;
  lastErrorCode?: string;
  lastError?: string;
  failedAt?: string;
}

interface ProviderCooldownEntry {
  provider: AiProviderId;
  status: 'billing_blocked' | 'auth_error' | 'cooldown';
  code: string;
  lastError: string;
  failedAt: string;
  untilMs: number;
}

const providerCooldowns = new Map<AiProviderId, ProviderCooldownEntry>();
const BILLING_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes — auto-cleared when Admin updates/tests key or clicks Reset
const AUTH_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

export function getProviderForModel(modelId: string): AiProviderId {
  if (isBearModelId(modelId)) return 'bearapi';
  if (isGeminiModelId(modelId)) return 'gemini';
  if (isGroqModelId(modelId)) return 'groq';
  if (isCloudflareModelId(modelId)) return 'cloudflare';
  return 'mistral';
}

export function classifyProviderFailure(err: unknown): {
  code: string;
  shouldCooldown: boolean;
  cooldownStatus?: 'billing_blocked' | 'auth_error' | 'cooldown';
  cooldownMs?: number;
} {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (
    msg.includes('MISTRAL_BILLING_REQUIRED') ||
    msg.includes('HTTP 402') ||
    msg.includes(' 402 ') ||
    lower.includes('need a subscription') ||
    lower.includes('payment required')
  ) {
    return {
      code: 'MISTRAL_BILLING_REQUIRED',
      shouldCooldown: true,
      cooldownStatus: 'billing_blocked',
      cooldownMs: BILLING_COOLDOWN_MS,
    };
  }
  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes(' 401 ') ||
    msg.includes('HTTP 401') ||
    msg.includes(' 403 ') ||
    msg.includes('HTTP 403')
  ) {
    return {
      code: 'PROVIDER_AUTH_ERROR',
      shouldCooldown: true,
      cooldownStatus: 'auth_error',
      cooldownMs: AUTH_COOLDOWN_MS,
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { code: 'PROVIDER_QUOTA_EXCEEDED', shouldCooldown: false };
  }
  if (msg.includes('vượt quá thời gian chờ') || msg.includes('AbortError') || msg.includes('timed out')) {
    return { code: 'AI_TIMEOUT', shouldCooldown: false };
  }
  if (msg.includes('UNCONFIGURED')) {
    return { code: 'PROVIDER_UNCONFIGURED', shouldCooldown: false };
  }
  return { code: 'PROVIDER_ERROR', shouldCooldown: false };
}

export function markProviderUnhealthy(
  provider: AiProviderId,
  code: string,
  errorMessage: string,
  options?: {
    status?: 'billing_blocked' | 'auth_error' | 'cooldown';
    ttlMs?: number;
  }
): void {
  const ttlMs = options?.ttlMs ?? BILLING_COOLDOWN_MS;
  providerCooldowns.set(provider, {
    provider,
    status: options?.status ?? 'cooldown',
    code,
    lastError: errorMessage.slice(0, 320),
    failedAt: new Date().toISOString(),
    untilMs: Date.now() + ttlMs,
  });
}

export function isProviderCoolingDown(provider: AiProviderId): boolean {
  const entry = providerCooldowns.get(provider);
  if (!entry) return false;
  if (Date.now() >= entry.untilMs) {
    providerCooldowns.delete(provider);
    return false;
  }
  return true;
}

export function clearProviderCooldown(provider?: AiProviderId): void {
  if (provider) {
    providerCooldowns.delete(provider);
    return;
  }
  providerCooldowns.clear();
}

export function getProviderHealthSnapshot(): Record<AiProviderId, ProviderHealthSnapshotItem> {
  const now = Date.now();
  const build = (provider: AiProviderId, configured: boolean): ProviderHealthSnapshotItem => {
    const entry = providerCooldowns.get(provider);
    if (entry && now >= entry.untilMs) {
      providerCooldowns.delete(provider);
    }
    const activeEntry = providerCooldowns.get(provider);
    if (!configured) {
      return {
        provider,
        configured: false,
        status: 'unconfigured',
        coolingDown: false,
        remainingSeconds: 0,
      };
    }
    if (activeEntry) {
      return {
        provider,
        configured: true,
        status: activeEntry.status,
        coolingDown: true,
        cooldownUntil: new Date(activeEntry.untilMs).toISOString(),
        remainingSeconds: Math.max(0, Math.ceil((activeEntry.untilMs - now) / 1000)),
        lastErrorCode: activeEntry.code,
        lastError: activeEntry.lastError,
        failedAt: activeEntry.failedAt,
      };
    }
    return {
      provider,
      configured: true,
      status: 'healthy',
      coolingDown: false,
      remainingSeconds: 0,
    };
  };

  return {
    gemini: build('gemini', isGeminiConfigured()),
    mistral: build('mistral', isMistralConfigured()),
    groq: build('groq', isGroqConfigured()),
    cloudflare: build('cloudflare', isCloudflareConfigured()),
    bearapi: build('bearapi', isBearConfigured()),
  };
}

export function clearAiResponseCache(): void {
  aiResponseCache.clear();
  inFlightTasks.clear();
}

export function getRecentExecutionLogs(): AiExecutionLog[] {
  return [...executionLogs];
}

function appendExecutionLog(log: AiExecutionLog): void {
  executionLogs.unshift(log);
  if (executionLogs.length > 120) {
    executionLogs.length = 120;
  }
}

export const AI_REQUEST_TIMEOUT_MS = 45_000;

export async function callWithTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs = AI_REQUEST_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`Yêu cầu AI vượt quá thời gian chờ (${Math.round(timeoutMs / 1000)} giây).`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function isTransientProviderError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('vượt quá thời gian chờ')) {
    return false;
  }
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('ECONNRESET')
  );
}

export async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
  let attempt = 0;
  let lastDelayMs = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      attempt += 1;
      if (attempt > maxRetries || !isTransientProviderError(err)) {
        throw err;
      }
      const baseDelay = attempt === 1 ? 1000 : 2500;
      const jitter = Math.floor(Math.random() * 200);
      const delayMs = Math.max(lastDelayMs + 500, baseDelay + jitter);
      lastDelayMs = delayMs;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export interface ResolvedModelDecision {
  taskType: AiTaskType;
  modelId: string;
  fallbackModelId: string;
  enableFallback: boolean;
  usedOverride: boolean;
  promptVersion: string;
  configVersion: number;
}

function isProviderKeyConfigured(modelId: string): boolean {
  if (isBearModelId(modelId)) return isBearConfigured();
  if (isGeminiModelId(modelId)) return isGeminiConfigured();
  if (isGroqModelId(modelId)) return isGroqConfigured();
  if (isCloudflareModelId(modelId)) return isCloudflareConfigured();
  if (isMistralModelId(modelId)) return isMistralConfigured();
  return false;
}

export function isModelProviderConfigured(modelId: string): boolean {
  if (isBearModelId(modelId)) return isBearConfigured();
  if (isGeminiModelId(modelId)) return isGeminiConfigured();
  if (isGroqModelId(modelId)) return isProviderConfiguredForTask('groq');
  if (isCloudflareModelId(modelId)) return isProviderConfiguredForTask('cloudflare');
  if (isMistralModelId(modelId)) return isProviderConfiguredForTask('mistral');
  return isGeminiConfigured() || isProviderConfiguredForTask('mistral') || isProviderConfiguredForTask('groq');
}

export function isModelProviderHealthy(modelId: string): boolean {
  return (
    isModelProviderConfigured(modelId) &&
    !isProviderCoolingDown(getProviderForModel(modelId))
  );
}

function pickConfiguredProviderModel(
  taskType: AiTaskType,
  preferredModel: string,
  activeModel: string,
  excludeModel?: string
): string {
  const normPreferred = sanitizeStrongModelForTask(taskType, preferredModel);
  const normActive = sanitizeStrongModelForTask(taskType, activeModel);
  const coreVerification = isVerificationCoreTask(taskType);
  const strictStrong = isStrictStrongGradingTask(taskType);

  const pickFromOrder = (
    order: AiProviderId[],
    requireHealthy: boolean
  ): string | null => {
    for (const prov of order) {
      if (strictStrong && prov === 'cloudflare') continue;
      const active =
        prov === 'gemini' ? isGeminiConfigured() : isProviderConfiguredForTask(prov);
      if (!active) continue;
      if (requireHealthy && isProviderCoolingDown(prov)) continue;
      if (prov === 'bearapi') {
        if (BEAR_PRIMARY_MODEL !== excludeModel) return BEAR_PRIMARY_MODEL;
        continue;
      }
      if (prov === 'gemini') {
        const gm = defaultGeminiModelForTask(taskType);
        if (gm !== excludeModel) return gm;
        if (strictStrong) continue;
        return gm === GEMINI_PRIMARY_MODEL ? GEMINI_FAST_MODEL : GEMINI_PRIMARY_MODEL;
      }
      if (prov === 'mistral') {
        const m = defaultMistralRescueModelForTask(taskType);
        if (m !== excludeModel) return m;
        if (strictStrong) continue;
        return m === MISTRAL_PRIMARY_MODEL ? MISTRAL_FAST_MODEL : MISTRAL_PRIMARY_MODEL;
      }
      if (prov === 'groq') {
        const g = defaultGroqRescueModelForTask(taskType);
        if (g !== excludeModel) return g;
        if (strictStrong) continue;
        return g === GROQ_RESCUE_MODEL_STRONG ? GROQ_RESCUE_MODEL_FAST : GROQ_VISION_MODEL;
      }
      const c = defaultCloudflareRescueModelForTask(taskType);
      if (c !== excludeModel) return c;
      return c === CF_RESCUE_MODEL_STRONG ? CF_RESCUE_MODEL_FAST : CF_RESCUE_MODEL_STRONG;
    }
    return null;
  };

  // Official provider order:
  // - Strict strong grading/verifying: Gemini -> Groq (gpt-oss-120b) -> Mistral (mistral-large-latest) (no Cloudflare)
  // - OCR (curriculum_extraction): Gemini -> Mistral -> Groq -> Cloudflare
  // - Auxiliary / Quiz / Fast tasks: Groq -> Gemini -> Mistral -> Cloudflare
  const officialOrder: AiProviderId[] = strictStrong
    ? ['gemini', 'groq', 'mistral', 'bearapi']
    : coreVerification
      ? ['gemini', 'mistral', 'groq', 'bearapi', 'cloudflare']
      : ['groq', 'gemini', 'mistral', 'bearapi', 'cloudflare'];

  if (isModelProviderHealthy(normPreferred) && normPreferred !== excludeModel) {
    return normPreferred;
  }
  if (isModelProviderHealthy(normActive) && normActive !== excludeModel) {
    return normActive;
  }

  const healthyOfficial = pickFromOrder(officialOrder, true);
  if (healthyOfficial) return healthyOfficial;

  const anyOfficial = pickFromOrder(officialOrder, false);
  if (anyOfficial) return anyOfficial;

  return normPreferred;
}

export function resolveModelForTask(
  taskType: AiTaskType,
  config: SystemAiConfig,
  consumeOverride?: () => void
): ResolvedModelDecision {
  const taskCfg = config.taskModels?.[taskType] || DEFAULT_TASK_MODELS[taskType];
  const rawActive = normalizeSupportedModelId(config.activeModel || UNIFIED_PRIMARY_MODEL);
  const activeFallbackDefault = rawActive;

  let modelId = sanitizeStrongModelForTask(
    taskType,
    taskCfg.defaultModel || activeFallbackDefault
  );
  let usedOverride = false;

  if (taskCfg.oneTimeOverrideModel && taskCfg.oneTimeOverrideModel.trim()) {
    modelId = sanitizeStrongModelForTask(taskType, taskCfg.oneTimeOverrideModel);
    usedOverride = true;
    consumeOverride?.();
  }

  let fallbackModelId = sanitizeStrongModelForTask(
    taskType,
    taskCfg.fallbackModel || UNIFIED_FALLBACK_MODEL
  );
  if (isStrictStrongGradingTask(taskType)) {
    modelId = sanitizeStrongModelForTask(taskType, modelId);
    fallbackModelId = sanitizeStrongModelForTask(taskType, fallbackModelId);
  }

  // Bidirectionally route to whichever configured & healthy provider key is available for this task
  if (!isModelProviderHealthy(modelId)) {
    if (isModelProviderHealthy(fallbackModelId)) {
      modelId = fallbackModelId;
    } else {
      modelId = pickConfiguredProviderModel(taskType, modelId, activeFallbackDefault);
    }
  }

  if (!isModelProviderHealthy(fallbackModelId) || fallbackModelId === modelId) {
    fallbackModelId = pickConfiguredProviderModel(
      taskType,
      fallbackModelId,
      activeFallbackDefault,
      modelId
    );
  }

  return {
    taskType,
    modelId,
    fallbackModelId,
    enableFallback: taskCfg.enableFallback !== false,
    usedOverride,
    promptVersion: taskCfg.promptVersion || 'v8.0_gemini_mistral_groq',
    configVersion: config.configVersion || 1,
  };
}

export async function executeRoutedAiTask<T>(params: {
  taskType: AiTaskType;
  config: SystemAiConfig;
  consumeOneTimeOverride?: (task: AiTaskType) => Promise<void>;
  cacheInput?: Record<string, unknown>;
  bypassCache?: boolean;
  allowCrossProviderRescue?: boolean;
  /** @deprecated Alias kept for backward compatibility; prefer allowCrossProviderRescue */
  allowGroqRescue?: boolean;
  groqRescueModelId?: string;
  preferredPrimaryModelId?: string;
  preferredFallbackModelId?: string;
  strictModelLock?: boolean;
  /** Hard overall time budget across primary + fallback + cross-provider rescue hops. */
  overallTimeoutMs?: number;
  /** Number of retries per fallback/rescue hop (default 0 to avoid multi-provider timeout cascades). */
  maxFallbackRetries?: number;
  /** Optional single-retry backoff (ms) when a non-Gemini primary model hits HTTP 429 before provider failover. */
  primary429RetryBackoffMs?: number;
  extractExecutionMeta?: (data: T) => { actualModel?: string; systemFingerprint?: string };
  runWithModel: (modelId: string) => Promise<T>;
}): Promise<RoutedAiTaskResult<T>> {
  const {
    taskType,
    config,
    consumeOneTimeOverride,
    cacheInput,
    bypassCache,
    groqRescueModelId,
    preferredPrimaryModelId,
    preferredFallbackModelId,
    strictModelLock = false,
    overallTimeoutMs,
    maxFallbackRetries = 0,
    primary429RetryBackoffMs = 0,
    extractExecutionMeta,
    runWithModel,
  } = params;

  const allowCrossProviderRescue =
    params.allowCrossProviderRescue ?? params.allowGroqRescue ?? true;

  let overrideConsumed = false;
  const decision = resolveModelForTask(taskType, config, () => {
    overrideConsumed = true;
  });

  let requestedModel = preferredPrimaryModelId
    ? sanitizeStrongModelForTask(taskType, preferredPrimaryModelId)
    : decision.modelId;
  let fallbackModelId = preferredFallbackModelId
    ? sanitizeStrongModelForTask(taskType, preferredFallbackModelId)
    : decision.fallbackModelId;

  if (!strictModelLock && !isModelProviderHealthy(requestedModel)) {
    requestedModel = pickConfiguredProviderModel(taskType, requestedModel, decision.modelId);
  }
  if (!strictModelLock && (!isModelProviderHealthy(fallbackModelId) || fallbackModelId === requestedModel)) {
    fallbackModelId = pickConfiguredProviderModel(
      taskType,
      fallbackModelId,
      decision.fallbackModelId,
      requestedModel
    );
  }

  const cacheKey =
    cacheInput && !bypassCache
      ? buildDeterministicCacheKey({
          taskType,
          modelId: requestedModel,
          strictModelLock,
          promptVersion: decision.promptVersion,
          configVersion: decision.configVersion,
          ...cacheInput,
        })
      : null;

  if (cacheKey) {
    const hit = aiResponseCache.get(cacheKey);
    if (hit !== undefined) {
      appendExecutionLog({
        executionId: `exec_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        taskType,
        modelId: hit.actualModel,
        requestedModel: hit.requestedModel,
        actualModel: hit.actualModel,
        ...(hit.systemFingerprint ? { systemFingerprint: hit.systemFingerprint } : {}),
        usedFallback: hit.usedFallback,
        usedOverride: hit.usedOverride,
        promptVersion: hit.promptVersion,
        configVersion: hit.configVersion,
        status: 'success',
        durationMs: 0,
        cached: true,
        timestamp: new Date().toISOString(),
      });
      return {
        data: hit.data as T,
        modelId: hit.actualModel,
        requestedModel: hit.requestedModel,
        actualModel: hit.actualModel,
        usedFallback: hit.usedFallback,
        usedOverride: hit.usedOverride,
        cached: true,
        ...(hit.systemFingerprint ? { systemFingerprint: hit.systemFingerprint } : {}),
        promptVersion: hit.promptVersion,
        configVersion: hit.configVersion,
      };
    }

    const pending = inFlightTasks.get(cacheKey);
    if (pending) {
      const shared = await pending;
      return {
        data: shared.data as T,
        modelId: shared.actualModel,
        requestedModel: shared.requestedModel,
        actualModel: shared.actualModel,
        usedFallback: shared.usedFallback,
        usedOverride: shared.usedOverride,
        cached: true,
        ...(shared.systemFingerprint ? { systemFingerprint: shared.systemFingerprint } : {}),
        promptVersion: shared.promptVersion,
        configVersion: shared.configVersion,
      };
    }
  }

  const canFallback =
    !strictModelLock &&
    decision.enableFallback &&
    Boolean(fallbackModelId) &&
    fallbackModelId !== requestedModel &&
    isModelProviderConfigured(fallbackModelId);

  const primaryUnconfigured = strictModelLock
    ? !isProviderKeyConfigured(requestedModel)
    : !isModelProviderConfigured(requestedModel);

  const finalizeSuccess = (
    result: T,
    executedModel: string,
    usedFallback: boolean,
    startMs: number
  ): RoutedAiTaskResult<T> => {
    const meta = extractExecutionMeta?.(result);
    const actualModel = (meta?.actualModel || executedModel).trim();
    const systemFingerprint = meta?.systemFingerprint;
    const effectiveFallback = usedFallback || actualModel !== requestedModel;

    if (cacheKey) {
      aiResponseCache.set(cacheKey, {
        data: result,
        requestedModel,
        actualModel,
        usedFallback: effectiveFallback,
        usedOverride: decision.usedOverride,
        ...(systemFingerprint ? { systemFingerprint } : {}),
        promptVersion: decision.promptVersion,
        configVersion: decision.configVersion,
      });
    }
    appendExecutionLog({
      executionId: `exec_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      taskType,
      modelId: actualModel,
      requestedModel,
      actualModel,
      ...(systemFingerprint ? { systemFingerprint } : {}),
      usedFallback: effectiveFallback,
      usedOverride: decision.usedOverride,
      promptVersion: decision.promptVersion,
      configVersion: decision.configVersion,
      status: 'success',
      durationMs: Date.now() - startMs,
      cached: false,
      timestamp: new Date().toISOString(),
    });
    return {
      data: result,
      modelId: actualModel,
      requestedModel,
      actualModel,
      usedFallback: effectiveFallback,
      usedOverride: decision.usedOverride,
      cached: false,
      ...(systemFingerprint ? { systemFingerprint } : {}),
      promptVersion: decision.promptVersion,
      configVersion: decision.configVersion,
    };
  };

  const executeTask = async (): Promise<RoutedAiTaskResult<T>> => {
    const start = Date.now();
    const overallDeadline =
      typeof overallTimeoutMs === 'number' && overallTimeoutMs > 0
        ? start + overallTimeoutMs
        : null;
    const isBudgetExhausted = () =>
      overallDeadline !== null && Date.now() >= overallDeadline - 400;
    const attemptTrace: RoutedAttemptTrace[] = [];

    const recordAttemptFailure = (modelId: string, hopStartMs: number, err: unknown) => {
      const provider = getProviderForModel(modelId);
      const rawMsg = err instanceof Error ? err.message : String(err);
      const classified = classifyProviderFailure(err);
      if (classified.shouldCooldown && classified.cooldownStatus) {
        markProviderUnhealthy(provider, classified.code, rawMsg, {
          status: classified.cooldownStatus,
          ttlMs: classified.cooldownMs,
        });
      }
      attemptTrace.push({
        provider,
        modelId,
        status: 'failed',
        durationMs: Date.now() - hopStartMs,
        errorCode: classified.code,
        error: rawMsg.slice(0, 240),
      });
    };

    const primaryStart = Date.now();
    try {
      if (primaryUnconfigured) {
        throw new Error(
          isGeminiModelId(requestedModel)
            ? 'GEMINI_API_KEY_UNCONFIGURED'
            : isGroqModelId(requestedModel)
              ? 'GROQ_API_KEY_UNCONFIGURED'
              : isCloudflareModelId(requestedModel)
                ? 'CLOUDFLARE_CREDENTIALS_UNCONFIGURED'
                : 'MISTRAL_API_KEY_UNCONFIGURED'
        );
      }
      // When fallback is active, transition immediately on transient 429/503 within Vercel's timeout budget,
      // except when an explicit 429 single-retry backoff is requested (Gemini handles per-model 429 retry internally).
      const primaryRetries = canFallback || overallDeadline !== null ? 0 : 1;
      const runPrimaryWithOptional429Retry = async (): Promise<T> => {
        try {
          return await withExponentialBackoff(() => runWithModel(requestedModel), primaryRetries);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const is429 = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
          if (
            is429 &&
            primary429RetryBackoffMs > 0 &&
            !isGeminiModelId(requestedModel) &&
            !isBudgetExhausted()
          ) {
            await new Promise((resolve) => setTimeout(resolve, primary429RetryBackoffMs));
            if (!isBudgetExhausted()) {
              return await runWithModel(requestedModel);
            }
          }
          throw err;
        }
      };
      const result = await runPrimaryWithOptional429Retry();
      if (overrideConsumed && consumeOneTimeOverride) {
        await consumeOneTimeOverride(taskType);
      }
      return finalizeSuccess(result, requestedModel, false, start);
    } catch (primaryErr) {
      let lastErr: unknown = primaryErr;
      recordAttemptFailure(requestedModel, primaryStart, primaryErr);

      if (strictModelLock) {
        const reason =
          primaryErr instanceof Error ? primaryErr.message.slice(0, 220) : String(primaryErr).slice(0, 220);
        appendExecutionLog({
          executionId: `exec_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          taskType,
          modelId: requestedModel,
          requestedModel,
          actualModel: requestedModel,
          usedFallback: false,
          usedOverride: decision.usedOverride,
          promptVersion: decision.promptVersion,
          configVersion: decision.configVersion,
          status: 'failed',
          error: `STRICT_LOCK: ${reason}`.slice(0, 180),
          durationMs: Date.now() - start,
          timestamp: new Date().toISOString(),
        });
        if (
          reason.includes('GRADING_JSON_INVALID') ||
          reason.includes('GEMINI_API_KEY_UNCONFIGURED') ||
          reason.includes('GROQ_API_KEY_UNCONFIGURED') ||
          reason.includes('MISTRAL_API_KEY_UNCONFIGURED') ||
          reason.includes('CLOUDFLARE_CREDENTIALS_UNCONFIGURED') ||
          reason.includes('MISTRAL_BILLING_REQUIRED')
        ) {
          if (primaryErr instanceof Error) {
            (primaryErr as Error & { attemptTrace?: RoutedAttemptTrace[] }).attemptTrace = attemptTrace;
          }
          throw primaryErr;
        }
        const strictErr = new Error(
          `STRICT_GRADING_MODEL_UNAVAILABLE: Model chấm điểm cố định (${requestedModel}) tạm thời không phản hồi và yêu cầu đã bật khóa model. Chi tiết: ${reason}`
        ) as Error & { attemptTrace?: RoutedAttemptTrace[] };
        strictErr.attemptTrace = attemptTrace;
        throw strictErr;
      }

      const triedProviders = new Set<AiProviderId>();
      triedProviders.add(getProviderForModel(requestedModel));

      if (canFallback && !isBudgetExhausted()) {
        const fbProvider = getProviderForModel(fallbackModelId);
        if (!isProviderCoolingDown(fbProvider)) {
          triedProviders.add(fbProvider);
          const fbStart = Date.now();
          try {
            const fbResult = await withExponentialBackoff(
              () => runWithModel(fallbackModelId),
              maxFallbackRetries
            );
            if (overrideConsumed && consumeOneTimeOverride) {
              await consumeOneTimeOverride(taskType);
            }
            return finalizeSuccess(fbResult, fallbackModelId, true, start);
          } catch (fbErr) {
            lastErr = fbErr;
            recordAttemptFailure(fallbackModelId, fbStart, fbErr);
          }
        }
      }

      if (allowCrossProviderRescue && !isBudgetExhausted()) {
        // Automatic failover across official trio (Gemini -> Mistral -> Groq), then optional Cloudflare
        const geminiHop: { provider: AiProviderId; configured: boolean; modelId: string } = {
          provider: 'gemini',
          configured: isGeminiConfigured(),
          modelId: defaultGeminiModelForTask(taskType),
        };
        const mistralHop: { provider: AiProviderId; configured: boolean; modelId: string } = {
          provider: 'mistral',
          configured: isProviderConfiguredForTask('mistral'),
          modelId: defaultMistralRescueModelForTask(taskType),
        };
        const groqHop: { provider: AiProviderId; configured: boolean; modelId: string } = {
          provider: 'groq',
          configured: isProviderConfiguredForTask('groq'),
          modelId: groqRescueModelId || defaultGroqRescueModelForTask(taskType),
        };
        const cloudflareHop: { provider: AiProviderId; configured: boolean; modelId: string } = {
          provider: 'cloudflare',
          configured: isProviderConfiguredForTask('cloudflare'),
          modelId: defaultCloudflareRescueModelForTask(taskType),
        };
        const bearHop = { provider: 'bearapi' as const, configured: isBearConfigured(), modelId: BEAR_PRIMARY_MODEL };
        const rescueHops = isStrictStrongGradingTask(taskType)
          ? [geminiHop, groqHop, mistralHop, bearHop]
          : isVerificationCoreTask(taskType)
            ? [geminiHop, mistralHop, groqHop, bearHop, cloudflareHop]
            : [groqHop, geminiHop, mistralHop, bearHop, cloudflareHop];

        for (const hop of rescueHops) {
          if (isBudgetExhausted()) break;
          if (!hop.configured || triedProviders.has(hop.provider) || isProviderCoolingDown(hop.provider)) {
            continue;
          }
          triedProviders.add(hop.provider);
          const hopStart = Date.now();
          try {
            const rescueResult = await withExponentialBackoff(
              () => runWithModel(hop.modelId),
              maxFallbackRetries
            );
            return finalizeSuccess(rescueResult, hop.modelId, true, start);
          } catch (rescueErr) {
            lastErr = rescueErr;
            recordAttemptFailure(hop.modelId, hopStart, rescueErr);
          }
        }
      }

      const traceSummary = attemptTrace
        .map((t) => `${t.modelId} [${t.errorCode || 'ERR'}]`)
        .join(' -> ');

      appendExecutionLog({
        executionId: `exec_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        taskType,
        modelId: canFallback ? fallbackModelId : requestedModel,
        requestedModel,
        actualModel: canFallback ? fallbackModelId : requestedModel,
        usedFallback: canFallback || attemptTrace.length > 1,
        usedOverride: decision.usedOverride,
        promptVersion: decision.promptVersion,
        configVersion: decision.configVersion,
        status: 'failed',
        error: (
          attemptTrace.length > 1
            ? `${traceSummary} | ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`
            : lastErr instanceof Error
              ? lastErr.message
              : String(lastErr)
        ).slice(0, 240),
        durationMs: Date.now() - start,
        timestamp: new Date().toISOString(),
      });

      const finalErr: Error & { attemptTrace?: RoutedAttemptTrace[] } =
        lastErr instanceof Error ? lastErr : new Error(String(lastErr));
      finalErr.attemptTrace = attemptTrace;
      throw finalErr;
    }
  };

  const task = llmAttempts.run({ count: 0 }, executeTask);
  if (!cacheKey) return task;

  const taskPromise = task.finally(() => {
    inFlightTasks.delete(cacheKey);
  });
  inFlightTasks.set(cacheKey, taskPromise as Promise<RoutedAiTaskResult<unknown>>);
  return taskPromise;
}

export async function testModelConnectivity(modelId: string): Promise<{
  ok: boolean;
  modelId: string;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  const targetModel = normalizeSupportedModelId(modelId);
  try {
    if (isBearModelId(targetModel)) {
      const resp = await callBearChatCompletion({ modelId: targetModel, prompt: 'Trả lời duy nhất: OK', maxOutputTokens: 256, timeoutMs: 20_000 });
      return { ok: Boolean(resp.text.trim()), modelId: resp.resolvedModel, latencyMs: Date.now() - start, message: 'BearAPI · Gemini 4 Neon kết nối thành công.' };
    }
    if (isGeminiModelId(targetModel)) {
      if (!isGeminiConfigured()) {
        return {
          ok: false,
          modelId: targetModel,
          latencyMs: Date.now() - start,
          message:
            'Chưa cấu hình GEMINI_API_KEY trong biến môi trường máy chủ (.env / Vercel Environment Variables).',
        };
      }
      const resp = await callWithTimeout(
        (signal) =>
          callGeminiChatCompletion({
            modelId: targetModel,
            prompt: 'Trả lời duy nhất 1 từ: OK',
            maxOutputTokens: 64,
            signal,
          }),
        20_000
      );
      const text = (resp.text || '').trim();
      const effectiveModel = resp.resolvedModel || targetModel;
      return {
        ok: Boolean(text),
        modelId: effectiveModel,
        latencyMs: Date.now() - start,
        message: text
          ? `Model ${effectiveModel} (Google Gemini Chính hãng) hoạt động bình thường (${Date.now() - start}ms).`
          : `Model ${targetModel} trả về nội dung rỗng.`,
      };
    }

    if (isGroqModelId(targetModel)) {
      if (!isGroqConfigured()) {
        return {
          ok: false,
          modelId: targetModel,
          latencyMs: Date.now() - start,
          message:
            'Chưa cấu hình Groq API Key. Super Admin có thể thêm trực tiếp tại tab "API Key & Bảo mật" trong web.',
        };
      }
      const resp = await callWithTimeout(
        (signal) =>
          callGroqChatCompletion({
            modelId: targetModel,
            prompt: 'Trả lời duy nhất 1 từ: OK',
            maxOutputTokens: 256,
            signal,
          }),
        15_000
      );
      const text = (resp.text || '').trim();
      const effectiveModel = resp.resolvedModel || targetModel;
      const visionHint = isGroqVisionModelId(effectiveModel)
        ? ' (hỗ trợ trực tiếp OCR ảnh)'
        : ` (văn bản OK; tác vụ OCR ảnh sẽ dùng ${GROQ_VISION_MODEL})`;
      return {
        ok: Boolean(text),
        modelId: effectiveModel,
        latencyMs: Date.now() - start,
        message: text
          ? `Model ${effectiveModel} (Groq Cloud Free) hoạt động bình thường (${Date.now() - start}ms)${visionHint}.`
          : `Model ${targetModel} trả về nội dung rỗng.`,
      };
    }

    if (isCloudflareModelId(targetModel)) {
      if (!isCloudflareConfigured()) {
        return {
          ok: false,
          modelId: targetModel,
          latencyMs: Date.now() - start,
          message:
            'Chưa cấu hình Cloudflare Account ID & API Token. Super Admin có thể thêm trực tiếp tại tab "API Key & Bảo mật" trong web.',
        };
      }
      const resp = await callWithTimeout(
        (signal) =>
          callCloudflareChatCompletion({
            modelId: targetModel,
            prompt: 'Trả lời duy nhất 1 từ: OK',
            maxOutputTokens: 128,
            signal,
          }),
        15_000
      );
      const text = (resp.text || '').trim();
      return {
        ok: Boolean(text),
        modelId: resp.resolvedModel || targetModel,
        latencyMs: Date.now() - start,
        message: text
          ? `Model ${resp.resolvedModel || targetModel} (Cloudflare Workers AI Free) hoạt động bình thường (${Date.now() - start}ms).`
          : `Model ${targetModel} trả về nội dung rỗng.`,
      };
    }

    // Default: Mistral AI
    if (!isMistralConfigured()) {
      return {
        ok: false,
        modelId: targetModel,
        latencyMs: Date.now() - start,
        message:
          'Chưa cấu hình Mistral AI API Key. Super Admin có thể thêm trực tiếp tại tab "API Key & Bảo mật" hoặc biến MISTRAL_API_KEY.',
      };
    }
    const resp = await callWithTimeout(
      (signal) =>
        callMistralChatCompletion({
          modelId: targetModel,
          prompt: 'Trả lời duy nhất 1 từ: OK',
          maxOutputTokens: 64,
          signal,
        }),
      15_000
    );
    const text = (resp.text || '').trim();
    return {
      ok: Boolean(text),
      modelId: resp.modelUsed || targetModel,
      latencyMs: Date.now() - start,
      message: text
        ? `Model ${resp.modelUsed || targetModel} (Mistral AI Free) hoạt động bình thường (${Date.now() - start}ms).`
        : `Model ${targetModel} trả về nội dung rỗng.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      modelId: targetModel,
      latencyMs: Date.now() - start,
      message: `Lỗi kết nối model ${targetModel}: ${msg.slice(0, 220)}`,
    };
  }
}
