import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import type { AiProviderId } from '../core/types.js';

// Share numbering across provider changes, but not across parallel grading slots.
export const llmAttempts = new AsyncLocalStorage<{ count: number }>();
export const llmDeadline = new AsyncLocalStorage<{ deadline: number; signal: AbortSignal }>();
export const MIN_HOP_MS = 1_000;

export function hasLlmBudget(signal?: AbortSignal, delayMs = 0): boolean {
  const limit = llmDeadline.getStore();
  return !signal?.aborted && (!limit || (!limit.signal.aborted && limit.deadline - Date.now() >= delayMs + MIN_HOP_MS));
}

// Only emit known diagnostic identifiers, never free-form provider fields.
const safeParams = new Set(['response_format', 'reasoning_effort', 'seed', 'temperature', 'max_tokens', 'messages', 'model']);
const safeCodes = new Set([
  'invalid_request_error', 'invalid_value', 'invalid_parameter', 'unsupported_parameter',
  'unsupported_value', 'json_validate_failed', 'json_generation_failed', 'model_not_found',
  'model_decommissioned', 'context_length_exceeded', 'rate_limit_exceeded', 'invalid_api_key',
  'insufficient_quota', 'billing_required', 'bad_request', 'invalid_argument', 'resource_exhausted',
  'permission_denied', 'not_found', 'unavailable', 'internal', 'server_error', 'authentication_error',
]);

function groqBackoffMs(header: string | null): number {
  if (!header) return 1500;
  const ms = Number.isFinite(Number(header)) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.max(1000, Math.ceil(ms)) : 1500;
}

export function createLlmFetch(provider: AiProviderId) {
  const attempts = llmAttempts.getStore() ?? { count: 0 };
  const fetchOnce = async (model: string, url: string | URL, init: RequestInit) => {
    const attempt = ++attempts.count;
    const start = performance.now();
    let status: number | string = 'network_error';
    let finishReason: string | null = null;
    let errorCode: string | undefined;
    let errorParam: string | undefined;
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    try {
      const limit = llmDeadline.getStore();
      const signal = limit && init.signal && init.signal !== limit.signal
        ? AbortSignal.any([init.signal, limit.signal]) : limit?.signal ?? init.signal;
      const res = await fetch(url, { ...init, signal });
      status = res.status;
      const data = res.ok ? await res.json() : await res.clone().json().catch(() => null);
      if (Number.isFinite(data?.usage?.prompt_tokens)) promptTokens = data.usage.prompt_tokens;
      if (Number.isFinite(data?.usage?.completion_tokens)) completionTokens = data.usage.completion_tokens;
      if (!res.ok) {
        const error = data?.error ?? data;
        if (safeParams.has(error?.param)) errorParam = error.param;
        for (const field of [error?.code, error?.status, error?.type]) {
          const code = typeof field === 'string' ? field.toLowerCase() : '';
          if (safeCodes.has(code)) { errorCode = code; break; }
          if (field === res.status) errorCode = String(field);
        }
        return { res, data: undefined };
      }
      const reason = data?.choices?.[0]?.finish_reason;
      if (typeof reason === 'string' && /^[a-zA-Z_]{1,40}$/.test(reason)) finishReason = reason;
      return { res, data };
    } catch (err) {
      if (init.signal?.aborted || llmDeadline.getStore()?.signal.aborted ||
          (err instanceof Error && /^(Abort|Timeout)Error$/.test(err.name))) {
        status = 'timeout';
      } else if (err instanceof SyntaxError) {
        status = 'invalid_json';
      } else {
        status = 'network_error';
      }
      throw err;
    } finally {
      const durationMs = Math.round(performance.now() - start);
      console.log('[llm-attempt]', { provider, model, attempt, status, durationMs, finishReason,
        ...(promptTokens !== undefined ? { promptTokens } : {}),
        ...(completionTokens !== undefined ? { completionTokens } : {}),
        ...(errorCode ? { errorCode } : {}),
        ...(errorParam ? { errorParam } : {}),
      });
    }
  };

  // Keep the doubled budget across Gemini's optional-field and 429 retries for this model.
  let doubledFor: string | undefined;
  return async (model: string, url: string | URL, init: Omit<RequestInit, 'body'> & { body: Record<string, unknown> }) => {
    const signal = init.signal ?? llmDeadline.getStore()?.signal;
    let retried429 = false;
    while (true) {
      const body = doubledFor === model ? { ...init.body, max_tokens: Number(init.body.max_tokens) * 2 } : init.body;
      const response = await fetchOnce(model, url, { ...init, body: JSON.stringify(body) });
      if (response.data?.choices?.[0]?.finish_reason === 'length' && doubledFor !== model && hasLlmBudget(signal)) {
        doubledFor = model;
        continue;
      }
      if (provider !== 'groq' || response.res.status !== 429 || retried429) return response;
      const delay = groqBackoffMs(response.res.headers.get('retry-after'));
      if (delay > 2_147_483_647 || !hasLlmBudget(signal, delay)) return response;
      retried429 = true;
      await sleep(delay, undefined, { signal });
      if (!hasLlmBudget(signal)) return response;
    }
  };
}
