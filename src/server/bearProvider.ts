import type { AiTaskType } from '../core/types.js';
import { createLlmFetch } from './llmAttempt.js';

export const BEAR_PRIMARY_MODEL = 'bear:gemini-4-neon';
export const BEAR_FAST_MODEL = BEAR_PRIMARY_MODEL;
export type BearEffort = 'low' | 'medium' | 'high';
let runtimeApiKey = '';

export function setBearRuntimeApiKey(key: string): void { runtimeApiKey = key.trim(); }
export function getBearApiKey(): string { return runtimeApiKey || (process.env.BEAR_API_KEY || '').trim(); }
export function isBearConfigured(): boolean { return Boolean(getBearApiKey()); }
export function isBearModelId(modelId: string): boolean { return /^(bear|bearapi):/i.test(modelId.trim()); }
export function normalizeBearModelId(modelId: string): string {
  const raw = modelId.trim().replace(/^(bear|bearapi):/i, '').trim();
  // Keep the supported model pinned: no accidental routing of arbitrary saved IDs.
  return raw === 'gemini-4-neon' ? `bear:${raw}` : BEAR_PRIMARY_MODEL;
}
export function bearEffortForTask(task?: AiTaskType | 'QUET' | 'CHAM' | 'DO'): BearEffort {
  if (['knowledge_analysis', 'completeness_analysis', 'claim_validation', 'CHAM', 'DO'].includes(task || '')) return 'high';
  if (['curriculum_extraction', 'quiz_generation', 'quiz_blueprint', 'answer_explanation', 'QUET'].includes(task || '')) return 'medium';
  return 'low';
}

interface BearMessage { role: string; content: string | Array<Record<string, unknown>> }
interface BearResponse {
  choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
  model?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  system_fingerprint?: string;
}

/** OpenAI-compatible transport; supports both native pipeline and admin connectivity callers. */
export async function callBearChatCompletion(params: {
  model?: string; modelId?: string; messages?: BearMessage[]; prompt?: string;
  images?: Array<{ mimeType: string; base64: string }>;
  temperature?: number; max_tokens?: number; maxOutputTokens?: number;
  response_format?: { type: string }; jsonMode?: boolean; jsonSchemaHint?: string;
  seed?: number; timeoutMs?: number; signal?: AbortSignal;
  reasoning_effort?: BearEffort; taskType?: AiTaskType | 'QUET' | 'CHAM' | 'DO';
}) {
  const key = getBearApiKey();
  if (!key) throw new Error('BEAR_API_KEY chưa được cấu hình.');
  const base = (process.env.BEAR_API_BASE_URL || 'https://api.bearapiai.com/v1').trim().replace(/\/+$/, '');
  const url = new URL(`${base}/chat/completions`);
  if (url.protocol !== 'https:') throw new Error('BEAR_API_BASE_URL phải dùng HTTPS.');
  const modelId = normalizeBearModelId(params.modelId || params.model || BEAR_PRIMARY_MODEL);
  const prompt = `${params.prompt || ''}${params.jsonMode && params.jsonSchemaHint ? `\nTrả về JSON đúng cấu trúc: ${params.jsonSchemaHint}` : ''}`;
  const content: BearMessage['content'] = params.images?.length
    ? [{ type: 'text', text: prompt }, ...params.images.map((image) => ({ type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.base64}` } }))]
    : prompt;
  const timeoutSignal = AbortSignal.timeout(params.timeoutMs ?? 60_000);
  const signal = params.signal ? AbortSignal.any([params.signal, timeoutSignal]) : timeoutSignal;
  const fetchLlm = createLlmFetch('bearapi');
  const { res: response, data: payload } = await fetchLlm(modelId.slice(5), url, {
    method: 'POST', signal,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelId.slice(5), messages: params.messages || [{ role: 'user', content }],
      temperature: params.temperature ?? 0,
      max_tokens: params.max_tokens ?? params.maxOutputTokens ?? 4096,
      reasoning_effort: params.reasoning_effort || bearEffortForTask(params.taskType),
      ...(params.seed !== undefined ? { seed: params.seed } : {}),
      ...(params.response_format || params.jsonMode ? { response_format: params.response_format || { type: 'json_object' } } : {}),
      stream: false,
    }),
  });
  if (!response.ok) {
    // Never include credentials or untrusted response bodies in logs/admin errors.
    await response.body?.cancel();
    throw new Error(`BearAPI HTTP ${response.status}`);
  }
  const data = payload as BearResponse;
  if (data.choices?.[0]?.finish_reason === 'length') throw new Error('BearAPI: output truncated (token limit).');
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('BearAPI trả về nội dung rỗng hoặc không hợp lệ.');
  return {
    ...data, text, resolvedModel: modelId,
    candidateTokens: data.usage?.completion_tokens || 0,
    promptTokens: data.usage?.prompt_tokens || 0,
    completionTokens: data.usage?.completion_tokens || 0,
    totalTokens: data.usage?.total_tokens || 0,
    systemFingerprint: data.system_fingerprint,
  };
}
