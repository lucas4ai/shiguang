/**
 * OpenAI-compatible chat adapter.
 *
 * Covers OpenAI itself, LiteLLM gateways (e.g. the fuxinsoft endpoint),
 * vLLM, LM Studio and Ollama's /v1 route. It supports text + image content
 * parts and JSON response format.
 */
import {
  AIProviderError,
  type ChatCompletionRequest,
  type ChatCompletionResult,
  type ChatMessage,
  type ChatProvider,
} from '../types';
import { isLocalEndpoint, truncate } from '../net';

export interface OpenAICompatibleChatConfig {
  base_url: string;
  api_key: string;
  model: string;
  label?: string;
  supports_vision?: boolean;
  timeout_ms?: number;
}

type OpenAIContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAIContentPart[];
}

function toContent(content: ChatMessage['content']): string | OpenAIContentPart[] {
  if (typeof content === 'string') return content;
  const parts: OpenAIContentPart[] = [];
  for (const part of content) {
    if (part.type === 'text') {
      if (part.text.trim()) parts.push({ type: 'text', text: part.text });
    } else if (part.type === 'image') {
      parts.push({
        type: 'image_url',
        image_url: { url: `data:${part.mime_type};base64,${part.data}` },
      });
    }
  }
  return parts.length === 1 && parts[0].type === 'text' ? parts[0].text : parts;
}

function toMessages(messages: ChatMessage[], systemInstruction?: string): OpenAIMessage[] {
  const mapped: OpenAIMessage[] = [];
  const instructions = (systemInstruction ?? '').trim();
  if (instructions) mapped.push({ role: 'system', content: instructions });
  for (const msg of messages) {
    mapped.push({ role: msg.role, content: toContent(msg.content) });
  }
  return mapped;
}

export function createOpenAICompatibleChatProvider(
  cfg: OpenAICompatibleChatConfig
): ChatProvider {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, '');
  const model = cfg.model.trim();
  const supportsVision = cfg.supports_vision !== false;
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 120_000;
  const label = cfg.label?.trim() || 'OpenAI 兼容网关';

  return {
    id: 'openai_compatible',
    label,
    model,
    base_url: baseUrl,
    supports_vision: supportsVision,
    configured: Boolean(baseUrl && model && (cfg.api_key || isLocalEndpoint(baseUrl))),
    async complete(req: ChatCompletionRequest): Promise<ChatCompletionResult> {
      if (!baseUrl || !model) {
        throw new AIProviderError('openai_compatible', 'OpenAI 兼容端点缺少 Base URL 或模型名称。', 400);
      }

      const started = Date.now();
      const body: Record<string, unknown> = {
        model,
        messages: toMessages(req.messages, req.system_instruction),
        stream: false,
      };
      if (typeof req.temperature === 'number') body.temperature = req.temperature;
      if (typeof req.max_tokens === 'number' && req.max_tokens > 0) body.max_tokens = req.max_tokens;
      if (req.response_format === 'json_object') body.response_format = { type: 'json_object' };

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;

      let upstream: Response;
      try {
        upstream = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(req.timeout_ms ?? timeoutMs),
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : '网络错误';
        const timedOut = err instanceof Error &&
          (err.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(err.message));
        throw new AIProviderError(
          'openai_compatible',
          timedOut
            ? `OpenAI 兼容端点请求超时（${req.timeout_ms ?? timeoutMs}ms）：${baseUrl}`
            : `无法连接 OpenAI 兼容端点 ${baseUrl}：${truncate(reason, 200)}`,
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

      const payload = (await upstream.json().catch(() => null)) as {
        choices?: Array<{
          message?: { content?: string | Array<{ type?: string; text?: string }> };
        }>;
        error?: { message?: string };
      } | null;

      if (!payload) {
        throw new AIProviderError('openai_compatible', 'AI 端点返回了无法解析的响应体。', 502);
      }
      if (payload.error?.message) {
        throw new AIProviderError('openai_compatible', `AI 端点报错：${truncate(payload.error.message, 400)}`, 502);
      }

      const rawContent = payload.choices?.[0]?.message?.content ?? '';
      const text =
        typeof rawContent === 'string'
          ? rawContent
          : rawContent.map((part) => part?.text ?? '').join('\n');
      if (!text.trim()) {
        throw new AIProviderError('openai_compatible', 'AI 端点未返回有效内容。', 502);
      }

      return {
        text: text.trim(),
        provider_id: 'openai_compatible',
        provider_label: label,
        model,
        latency_ms: Date.now() - started,
      };
    },
  };
}
