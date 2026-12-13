// Minimal OpenRouter client. OpenRouter speaks the same API as OpenAI's
// /chat/completions, so this is plain fetch + streaming, no SDK needed.
import { config } from '../config.js';

export class AIError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const IDLE_TIMEOUT_MS = 120_000; // give up if the model produces nothing for 2 minutes
const TOTAL_TIMEOUT_MS = 6 * 60_000; // default overall limit (callers can pass a shorter one)

function friendlyError(status, message = '') {
  if (status === 401) return 'OpenRouter rejected the API key. Check OPENROUTER_API_KEY in server/.env.';
  if (status === 402) return 'OpenRouter says this model needs credits. Pick a model ending in ":free".';
  if (status === 429)
    return 'The free AI model is busy right now (rate limited). Wait a minute and try again, or set another free model in OPENROUTER_MODEL.';
  if (status === 404) return `OpenRouter could not find that model. ${message}`.trim();
  return message || `OpenRouter request failed (${status})`;
}

/**
 * Streams a chat completion. Yields objects like:
 *   { type: 'content', text }    piece of the answer
 *   { type: 'reasoning', text }  "thinking" tokens some free models emit
 *   { type: 'finish', reason }   why the model stopped ("stop", "length", ...)
 */
export async function* streamChat({ messages, maxTokens = 4000, temperature = 0.7, timeoutMs = TOTAL_TIMEOUT_MS, model: modelOverride }) {
  const { apiKey, baseUrl, fallbackModels, appName, appUrl } = config.openrouter;
  const model = modelOverride || config.openrouter.model;
  if (!apiKey) throw new AIError('OPENROUTER_API_KEY is not set in server/.env', 500);

  // reasoning.effort "low": free "thinking" models otherwise sometimes think for minutes.
  // OpenRouter ignores it for models that don't reason.
  const body = { messages, stream: true, max_tokens: maxTokens, temperature, reasoning: { effort: 'low' } };
  if (!modelOverride && fallbackModels.length) body.models = [model, ...fallbackModels].slice(0, 3);
  else body.model = model;

  // Two timers: one resets whenever the model sends real output (idle), one never resets (total).
  // OpenRouter's ": OPENROUTER PROCESSING" keep-alive comments deliberately do NOT count,
  // otherwise a stalled request would only be stopped by the total limit.
  const controller = new AbortController();
  let idleTimer;
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(new Error('idle')), IDLE_TIMEOUT_MS);
  };
  const totalTimer = setTimeout(() => controller.abort(new Error('total')), timeoutMs);
  resetIdle();

  try {
    let res;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': appUrl, // optional OpenRouter attribution headers
          'X-Title': appName,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      throw new AIError(
        controller.signal.aborted
          ? 'The AI model took too long to respond. Try again.'
          : `Could not reach OpenRouter: ${err.message}`,
        502,
      );
    }

    if (!res.ok) {
      const text = await res.text();
      let message = text;
      try {
        message = JSON.parse(text)?.error?.message || text;
      } catch {
        /* body wasn't JSON */
      }
      throw new AIError(friendlyError(res.status, message), res.status);
    }

    // The body is a stream of lines like `data: {...json...}`.
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch {
        throw new AIError('The AI model took too long to respond. Try again.', 504);
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop(); // last piece may be an incomplete line
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue; // skips ": OPENROUTER PROCESSING" keep-alives
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return;

        let json;
        try {
          json = JSON.parse(payload);
        } catch {
          continue;
        }
        if (json.error) {
          throw new AIError(friendlyError(json.error.code, json.error.message), json.error.code || 502);
        }
        const choice = json.choices?.[0];
        const delta = choice?.delta || {};
        if (delta.reasoning || delta.content) resetIdle();
        if (delta.reasoning) yield { type: 'reasoning', text: delta.reasoning };
        if (delta.content) yield { type: 'content', text: delta.content };
        if (choice?.finish_reason) yield { type: 'finish', reason: choice.finish_reason };
      }
    }
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
  }
}
