/**
 * OpenAI *Responses* API chat adapter (`POST /v1/responses`).
 *
 * Why this exists (ADR-019): the official foxit gateway accepts images only on
 * `/v1/responses`; its `/v1/chat/completions` route rejects any image content
 * part with `messages.content.type only support the value in ['text']`. The
 * request/response shapes differ, so image traffic gets its own adapter while
 * text-only traffic keeps the `/chat/completions` adapter.
 *
 * Wire mapping:
 * - `{role, content}` messages → `input: [{role, content: [{type:"input_text"|"input_image"}]}]`
 * - text is read back from `output[].type === "message"` → `content[].type === "output_text"`
 * - `response_format: 'json_object'` → `text: { format: { type: 'json_object' } }`
 *   (the JSON-only instruction still lives in the system text: the gateway may
 *   silently fall back to another upstream model).
 */
import {
  AIProviderError,
  type ChatCompletionRequest,
  type ChatCompletionResult,
  type ChatMessage,
  type ChatProvider,
} from '../types';
import { isLocalEndpoint, truncate } from '../net';

export interface OpenAIResponsesChatConfig {
  base_url: string;
  api_key: string;
  model: string;
  label?: string;
  supports_vision?: boolean;
  timeout_ms?: number;
}

type ResponsesContentPart =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string };

interface ResponsesInputItem {
  role: 'system' | 'user' | 'assistant';
  content: ResponsesContentPart[];
}

function toInput(messages: ChatMessage[], systemInstruction?: string): ResponsesInputItem[] {
  const items: ResponsesInputItem[] = [];
  const instructions = (systemInstruction ?? '').trim();
  if (instructions) items.push({ role: 'system', content: [{ type: 'input_text', text: instructions }] });
  for (const message of messages) {
    const parts: ResponsesContentPart[] = [];
    if (typeof message.content === 'string') {
      if (message.content.trim()) parts.push({ type: 'input_text', text: message.content });
    } else {
      for (const part of message.content) {
        if (part.type === 'text') {
          if (part.text.trim()) parts.push({ type: 'input_text', text: part.text });
        } else if (part.type === 'image') {
          parts.push({
            type: 'input_image',
            image_url: `data:${part.mime_type};base64,${part.data}`,
          });
        }
      }
    }
    if (parts.length === 0) continue;
    items.push({ role: message.role, content: parts });
  }
  return items;
}

interface ResponsesOutputPart {
  type?: string;
  text?: string;
}

interface ResponsesOutputItem {
  type?: string;
  content?: ResponsesOutputPart[];
}

/** Joins every `message` output's `output_text` parts; `reasoning` output is skipped. */
export function extractResponsesText(payload: {
  output?: ResponsesOutputItem[];
  output_text?: unknown;
}): string {
  const chunks: string[] = [];
  for (const item of payload.output ?? []) {
    if (item?.type !== 'message') continue;
    for (const part of item.content ?? []) {
      if (part?.type === 'output_text' && typeof part.text === 'string' && part.text.trim()) {
        chunks.push(part.text);
      }
    }
  }
  if (chunks.length === 0 && typeof payload.output_text === 'string' && payload.output_text.trim()) {
    chunks.push(payload.output_text);
  }
  return chunks.join('\n').trim();
}

export function createOpenAIResponsesChatProvider(
  cfg: OpenAIResponsesChatConfig
): ChatProvider {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, '');
  const model = cfg.model.trim();
  const supportsVision = cfg.supports_vision !== false;
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 120_000;
  const label = cfg.label?.trim() || 'OpenAI Responses 网关';

  return {
    id: 'openai_compatible',
    label,
    model,
    base_url: baseUrl,
    supports_vision: supportsVision,
    configured: Boolean(baseUrl && model && (cfg.api_key || isLocalEndpoint(baseUrl))),
    async complete(req: ChatCompletionRequest): Promise<ChatCompletionResult> {
      if (!baseUrl || !model) {
        throw new AIProviderError('openai_compatible', '视觉端点缺少 Base URL 或模型名称。', 400);
      }

      const started = Date.now();
      const body: Record<string, unknown> = {
        model,
        input: toInput(req.messages, req.system_instruction),
        stream: false,
      };
      if (typeof req.temperature === 'number') body.temperature = req.temperature;
      if (typeof req.max_tokens === 'number' && req.max_tokens > 0) {
        body.max_output_tokens = req.max_tokens;
      }
      if (req.response_format === 'json_object') {
        body.text = { format: { type: 'json_object' } };
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;

      let upstream: Response;
      try {
        upstream = await fetch(`${baseUrl}/responses`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(req.timeout_ms ?? timeoutMs),
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : '网络错误';
        const timedOut =
          err instanceof Error && (err.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(err.message));
        throw new AIProviderError(
          'openai_compatible',
          timedOut
            ? `视觉端点请求超时（${req.timeout_ms ?? timeoutMs}ms）：${baseUrl}`
            : `无法连接视觉端点 ${baseUrl}：${truncate(reason, 200)}`,
          timedOut ? 504 : 502
        );
      }

      if (!upstream.ok) {
        const errorBody = truncate(await upstream.text().catch(() => ''), 400);
        throw new AIProviderError(
          'openai_compatible',
          `AI 端点返回 HTTP ${upstream.status}${errorBody ? `：${errorBody}` : ''}`,
          upstream.status >= 500 ? 502 : upstream.status
        );
      }

      const payload = (await upstream.json().catch(() => null)) as
        | { output?: ResponsesOutputItem[]; output_text?: unknown; error?: { message?: string } }
        | null;
      if (!payload) {
        throw new AIProviderError('openai_compatible', 'AI 端点返回了无法解析的响应体。', 502);
      }
      if (payload.error?.message) {
        throw new AIProviderError(
          'openai_compatible',
          `AI 端点报错：${truncate(payload.error.message, 400)}`,
          502
        );
      }

      const text = extractResponsesText(payload);
      if (!text) {
        throw new AIProviderError('openai_compatible', 'AI 端点未返回有效内容。', 502);
      }

      return {
        text,
        provider_id: 'openai_compatible',
        provider_label: label,
        model,
        latency_ms: Date.now() - started,
      };
    },
  };
}
