import { createLlmFetch, hasLlmBudget } from './llmAttempt.js';
import { extractJsonStringFromModelOutput } from './groqProvider.js';

export const GEMINI_API_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

export const GEMINI_PRIMARY_MODEL = 'gemini:gemini-4-hydrogen';
export const GEMINI_FAST_MODEL = 'gemini:gemini-3.1-flash-lite';
export const GEMINI_VISION_MODEL = 'gemini:gemini-4-hydrogen';

export const GEMINI_INTERNAL_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
] as const;

export const GEMINI_STRONG_INTERNAL_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
] as const;

export function isGeminiLiteModel(modelId: string | null | undefined): boolean {
  return /flash-lite/i.test(String(modelId || ''));
}

export interface GeminiImageInput {
  mimeType: string;
  base64Data?: string;
  base64?: string;
}

export interface GeminiCallParams {
  modelId: string;
  prompt: string;
  documentChars?: number;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  jsonSchemaHint?: string;
  strictModelLock?: boolean;
  /** When true, strictly excludes any `*-flash-lite` models from internal Gemini fallback. */
  disallowLiteFallback?: boolean;
  /** Optional single-retry backoff delay (ms) on HTTP 429 before sliding to the next model/provider. */
  retry429BackoffMs?: number;
  seed?: number;
  images?: GeminiImageInput[];
  signal?: AbortSignal;
  apiKeyOverride?: string;
}

export interface GeminiCallResult {
  text: string;
  modelUsed: string;
  resolvedModel: string;
  promptTokens: number;
  candidateTokens: number;
  totalTokens: number;
  systemFingerprint?: string;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

export type GeminiExecutionOutcome =
  | { ok: true; result: GeminiCallResult }
  | { ok: false; retryable: boolean; status?: number; error: string };

export function isGeminiModelId(modelId: string | null | undefined): boolean {
  if (!modelId) return false;
  const clean = modelId.trim().toLowerCase();
  return clean.startsWith('gemini:');
}

export function stripGeminiPrefix(modelId: string): string {
  let trimmed = String(modelId || '').trim();
  while (trimmed.toLowerCase().startsWith('gemini:')) {
    trimmed = trimmed.slice('gemini:'.length).trim();
  }
  return trimmed;
}

export function normalizeGeminiModelId(modelId: string): string {
  const raw = stripGeminiPrefix(modelId);
  if (!raw) return GEMINI_PRIMARY_MODEL;
  return `gemini:${raw}`;
}

export function getGeminiApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  if (!raw || raw === 'YOUR_GEMINI_API_KEY') return null;
  return raw;
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

function buildUserContent(
  prompt: string,
  images?: GeminiImageInput[]
): string | Array<Record<string, unknown>> {
  if (!images || images.length === 0) return prompt;
  const parts: Array<Record<string, unknown>> = [];
  for (const img of images) {
    const rawB64 = img.base64Data ?? img.base64 ?? '';
    const cleanBase64 = rawB64.replace(/^data:[^;]+;base64,/, '');
    if (!cleanBase64) continue;
    const mime = img.mimeType || 'image/jpeg';
    parts.push({
      type: 'image_url',
      image_url: {
        url: `data:${mime};base64,${cleanBase64}`,
      },
    });
  }
  parts.push({ type: 'text', text: prompt });
  return parts;
}

function extractTextFromContentField(rawContent: unknown): string {
  if (typeof rawContent === 'string') return rawContent;
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

export async function executeGeminiChatCompletion(
  params: GeminiCallParams
): Promise<GeminiExecutionOutcome> {
  const apiKey = params.apiKeyOverride?.trim() || getGeminiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      retryable: true,
      error: 'GEMINI_API_KEY_UNCONFIGURED: Máy chủ chưa cấu hình biến môi trường GEMINI_API_KEY.',
    };
  }

  const rawModelInput =
    stripGeminiPrefix(params.modelId || GEMINI_PRIMARY_MODEL)
      .replace(/^gemini:/i, '')
      .trim() || 'gemini-4-hydrogen';
  const rawModel =
    params.disallowLiteFallback && isGeminiLiteModel(rawModelInput)
      ? 'gemini-4-hydrogen'
      : rawModelInput;
  const messages: Array<{
    role: 'system' | 'user';
    content: string | Array<Record<string, unknown>>;
  }> = [];

  if (params.systemInstruction && params.systemInstruction.trim()) {
    messages.push({ role: 'system', content: params.systemInstruction.trim() });
  }

  const effectivePrompt =
    params.jsonMode && params.jsonSchemaHint
      ? `${params.prompt}\n\n[ĐỊNH DẠNG JSON BẮT BUỘC — chỉ trả về JSON hợp lệ, không kèm văn bản thừa]:\n${params.jsonSchemaHint}`
      : params.prompt;

  messages.push({
    role: 'user',
    content: buildUserContent(effectivePrompt, params.images),
  });

  const fetchLlm = createLlmFetch('gemini');
  const doFetch = async (body: Record<string, unknown>) =>
    fetchLlm(String(body.model), GEMINI_API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: params.signal,
    });

  const baseTokens = params.maxOutputTokens || params.maxTokens || 8192;
  const documentTokens = Math.min(16_384, Math.ceil((params.documentChars ?? 0) / 2));
  const attemptSingleModel = async (targetRawModel: string): Promise<GeminiExecutionOutcome> => {
    const baseBody: Record<string, unknown> = {
      model: targetRawModel,
      messages,
      temperature: params.temperature ?? 0,
      max_tokens: Math.max(baseTokens, documentTokens),
      reasoning_effort: 'low',
    };

    if (params.jsonMode) {
      baseBody.response_format = { type: 'json_object' };
    }

    let response;
    try {
      response = await doFetch(baseBody);
      // Retry once without optional fields if the endpoint rejects them on HTTP 400.
      if (response.res.status === 400 && hasLlmBudget(params.signal) && (baseBody.response_format || baseBody.reasoning_effort)) {
        const lowerErr = (await response.res.clone().text()).toLowerCase();
        const fallbackBody = { ...baseBody };
        if (lowerErr.includes('reasoning')) {
          delete fallbackBody.reasoning_effort;
        }
        if (lowerErr.includes('response_format') || lowerErr.includes('json_object') || !lowerErr.includes('reasoning')) {
          delete fallbackBody.response_format;
        }
        if (hasLlmBudget(params.signal)) response = await doFetch(fallbackBody);
      }
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      return {
        ok: false,
        retryable: true,
        status: 503,
        error: `503 UNAVAILABLE (Gemini ${targetRawModel}): Phản hồi không phải JSON hợp lệ.`,
      };
    }

    const { res } = response;
    if (!res.ok) {
      const rawText = await res.text();
      const rawSnippet = rawText.slice(0, 400);
      let errDetail = rawText.slice(0, 320);
      try {
        const parsed = JSON.parse(rawText);
        errDetail = parsed?.error?.message || parsed?.message || parsed?.detail || errDetail;
      } catch {
        // keep raw snippet
      }
      const detailWithRaw =
        rawSnippet && !errDetail.includes(rawSnippet.slice(0, 60))
          ? `${errDetail} | raw: ${rawSnippet.slice(0, 180)}`
          : errDetail;
      if (res.status === 429) {
        return {
          ok: false,
          retryable: true,
          status: 429,
          error: `Gemini 429 RESOURCE_EXHAUSTED (${targetRawModel}): ${detailWithRaw}`,
        };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          retryable: false,
          status: res.status,
          error: `Gemini ${res.status} API_KEY_INVALID (${targetRawModel}): ${detailWithRaw}`,
        };
      }
      if (res.status === 404) {
        return {
          ok: false,
          retryable: true,
          status: 404,
          error: `Gemini 404 NOT_FOUND (${targetRawModel}): ${detailWithRaw}`,
        };
      }
      if (res.status >= 500) {
        return {
          ok: false,
          retryable: true,
          status: res.status,
          error: `Gemini ${res.status} UNAVAILABLE (${targetRawModel}): ${detailWithRaw}`,
        };
      }
      return {
        ok: false,
        retryable: false,
        status: res.status,
        error: `Gemini HTTP ${res.status} (${targetRawModel}): ${detailWithRaw}`,
      };
    }

    const data = response.data as {
      model?: string;
      system_fingerprint?: string;
      choices?: Array<{
        message?: { content?: unknown };
        text?: string;
        finish_reason?: string | null;
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const firstChoice = data?.choices?.[0];
    if (firstChoice?.finish_reason === 'length') {
      return {
        ok: false,
        retryable: true,
        status: 503,
        error: `503 UNAVAILABLE (Gemini ${targetRawModel}): Truncated response (finish_reason=length).`,
      };
    }
    const rawContent =
      extractTextFromContentField(firstChoice?.message?.content) ||
      (typeof firstChoice?.text === 'string' ? firstChoice.text : '');

    const cleanedContent = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!cleanedContent) {
      return {
        ok: false,
        retryable: true,
        status: 503,
        error: `503 UNAVAILABLE (Gemini ${targetRawModel}): Gemini trả về phản hồi rỗng.`,
      };
    }

    const finalText = params.jsonMode
      ? extractJsonStringFromModelOutput(cleanedContent)
      : cleanedContent;

    if (!finalText.trim()) {
      return {
        ok: false,
        retryable: true,
        status: 503,
        error: `503 UNAVAILABLE (Gemini ${targetRawModel}): Gemini trả về nội dung rỗng sau khi trích xuất.`,
      };
    }

    const promptTokens = data.usage?.prompt_tokens ?? 0;
    const candidateTokens = data.usage?.completion_tokens ?? 0;
    const totalTokens = data.usage?.total_tokens ?? promptTokens + candidateTokens;
    const resolvedModel = normalizeGeminiModelId(data.model || targetRawModel);

    return {
      ok: true,
      result: {
        text: finalText,
        modelUsed: resolvedModel,
        resolvedModel,
        ...(typeof data.system_fingerprint === 'string' && data.system_fingerprint.trim()
          ? { systemFingerprint: data.system_fingerprint.trim() }
          : {}),
        promptTokens,
        candidateTokens,
        totalTokens,
        usageMetadata: data.usage
          ? {
              promptTokenCount: promptTokens,
              candidatesTokenCount: candidateTokens,
              totalTokenCount: totalTokens,
            }
          : undefined,
      },
    };
  };

  const candidateModels: string[] = [rawModel];
  if (!params.strictModelLock) {
    const seen = new Set<string>([rawModel.toLowerCase()]);
    const internalPool = params.disallowLiteFallback
      ? GEMINI_STRONG_INTERNAL_FALLBACK_MODELS
      : GEMINI_INTERNAL_FALLBACK_MODELS;
    for (const fallbackModel of internalPool) {
      if (params.disallowLiteFallback && isGeminiLiteModel(fallbackModel)) {
        continue;
      }
      const key = fallbackModel.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        candidateModels.push(fallbackModel);
      }
    }
  }

  const sleepAbortable = async (ms: number): Promise<void> => {
    if (ms <= 0) return;
    if (params.signal?.aborted) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        params.signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      params.signal?.addEventListener('abort', onAbort, { once: true });
    });
  };

  const retry429BackoffMs =
    typeof params.retry429BackoffMs === 'number' && params.retry429BackoffMs > 0
      ? params.retry429BackoffMs
      : 0;

  let lastFailure: Extract<GeminiExecutionOutcome, { ok: false }> | null = null;
  let last429Failure: Extract<GeminiExecutionOutcome, { ok: false }> | null = null;

  for (let i = 0; i < candidateModels.length; i += 1) {
    const candidate = candidateModels[i];
    let outcome = await attemptSingleModel(candidate);
    if (
      i === 0 &&
      !outcome.ok &&
      outcome.status === 429 &&
      retry429BackoffMs > 0 &&
      hasLlmBudget(params.signal, retry429BackoffMs)
    ) {
      console.warn(
        `[GeminiProvider] Model ${candidate} hit 429; waiting ${retry429BackoffMs}ms before retrying once`
      );
      await sleepAbortable(retry429BackoffMs);
      if (hasLlmBudget(params.signal)) {
        outcome = await attemptSingleModel(candidate);
      }
    }

    if (outcome.ok) {
      return outcome;
    }

    lastFailure = outcome;
    if (outcome.status === 429) {
      last429Failure = outcome;
    }

    const canSlideToNext =
      i < candidateModels.length - 1 && hasLlmBudget(params.signal) &&
      (outcome.status === 429 || outcome.status === 404);
    if (!canSlideToNext) {
      return outcome;
    }

    console.warn(
      `[GeminiProvider] Model ${candidate} failed (${outcome.status}); falling back internally to ${candidateModels[i + 1]}`
    );
  }

  if (last429Failure && lastFailure && lastFailure.status !== 429) {
    return {
      ok: false,
      retryable: true,
      status: 429,
      error: `${last429Failure.error} | fallback: ${lastFailure.error}`,
    };
  }

  return (
    lastFailure || {
      ok: false,
      retryable: true,
      status: 429,
      error: `Gemini 429 RESOURCE_EXHAUSTED (${rawModel}): Tất cả model dự phòng nội bộ Gemini đều thất bại.`,
    }
  );
}

export async function callGeminiChatCompletion(
  params: GeminiCallParams
): Promise<GeminiCallResult> {
  const outcome = await executeGeminiChatCompletion(params);
  if (!outcome.ok) {
    const err = new Error(outcome.error) as Error & { retryable?: boolean; status?: number };
    err.retryable = outcome.retryable;
    if (outcome.status !== undefined) err.status = outcome.status;
    throw err;
  }
  return outcome.result;
}
