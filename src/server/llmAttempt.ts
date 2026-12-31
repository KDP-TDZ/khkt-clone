import { AsyncLocalStorage } from 'node:async_hooks';
import type { AiProviderId } from '../core/types.js';

// Share numbering across provider changes, but not across parallel grading slots.
export const llmAttempts = new AsyncLocalStorage<{ count: number }>();

export function createLlmFetch(provider: AiProviderId) {
  const attempts = llmAttempts.getStore() ?? { count: 0 };
  return async (model: string, url: string | URL, init: RequestInit) => {
    const attempt = ++attempts.count;
    const start = performance.now();
    let status: number | string = 'network_error';
    let finishReason: string | null = null;
    try {
      const res = await fetch(url, init);
      status = res.status;
      // Leave error bodies to the provider's existing retry and error handling.
      if (!res.ok) return { res, data: undefined };
      const data = await res.json();
      const reason = data?.choices?.[0]?.finish_reason;
      if (typeof reason === 'string' && /^[a-zA-Z_]{1,40}$/.test(reason)) finishReason = reason;
      return { res, data };
    } catch (err) {
      if (init.signal?.aborted || (err instanceof Error && /^(Abort|Timeout)Error$/.test(err.name))) {
        status = 'timeout';
      } else if (!(err instanceof SyntaxError)) {
        status = 'network_error';
      }
      throw err;
    } finally {
      const durationMs = Math.round(performance.now() - start);
      console.log('[llm-attempt]', { provider, model, attempt, status, durationMs, finishReason });
    }
  };
}
