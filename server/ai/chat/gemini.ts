/**
 * Gemini chat adapter (server-side fallback engine).
 *
 * Uses the Interactions API so structured JSON output stays available even
 * when the primary OpenAI-compatible gateway is not configured.
 */
import { GoogleGenAI } from '@google/genai';
import {
  AIProviderError,
  type ChatCompletionRequest,
  type ChatCompletionResult,
  type ChatMessage,
  type ChatProvider,
} from '../types';
import { truncate } from '../net';

export interface GeminiChatConfig {
  api_key: string;
  model: string;
  label?: string;
  timeout_ms?: number;
}

type GeminiInputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string };

function toInputBlocks(messages: ChatMessage[]): GeminiInputBlock[] {
  const blocks: GeminiInputBlock[] = [];
  for (const message of messages) {
    const content = message.content;
    if (typeof content === 'string') {
      if (content.trim()) blocks.push({ type: 'text', text: content });
      continue;
    }
    for (const part of content) {
      if (part.type === 'text') {
        if (part.text.trim()) blocks.push({ type: 'text', text: part.text });
      } else if (part.type === 'image') {
        blocks.push({ type: 'image', mime_type: part.mime_type, data: part.data });
      }
    }
  }
  return blocks;
}

export function createGeminiChatProvider(cfg: GeminiChatConfig): ChatProvider {
  const model = cfg.model.trim();
  const label = cfg.label?.trim() || 'Gemini（服务端回退）';
  const thinkingLevel =
    model === 'gemini-3.5-flash-lite' || model === 'gemini-helium' ? 'minimal' : 'low';
  // cfg.timeout_ms is accepted for config compatibility; the Gemini SDK uses its own default timeout.

  return {
    id: 'gemini',
    label,
    model,
    base_url: 'https://generativelanguage.googleapis.com',
    supports_vision: true,
    configured: Boolean(cfg.api_key && model),
    async complete(req: ChatCompletionRequest): Promise<ChatCompletionResult> {
      if (!cfg.api_key) {
        throw new AIProviderError('gemini', '服务端未配置 GEMINI_API_KEY，无法调用 Gemini。', 503);
      }

      const started = Date.now();
      const ai = new GoogleGenAI({
        apiKey: cfg.api_key,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const wantJson = req.response_format === 'json_object';
      const responseFormat = wantJson
        ? {
            type: 'text',
            mime_type: 'application/json',
            ...(req.response_schema ? { schema: req.response_schema } : {}),
          }
        : undefined;

      try {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: req.system_instruction,
          input: toInputBlocks(req.messages) as never,
          store: false,
          ...(responseFormat ? { response_format: responseFormat as never } : {}),
          generation_config: { thinking_level: thinkingLevel },
        });

        const text = interaction.output_text?.trim() ?? '';
        if (!text) {
          throw new AIProviderError('gemini', 'Gemini 未返回有效内容。', 502);
        }
        return {
          text,
          provider_id: 'gemini',
          provider_label: label,
          model,
          latency_ms: Date.now() - started,
        };
      } catch (err) {
        if (err instanceof AIProviderError) throw err;
        const reason = err instanceof Error ? err.message : '未知错误';
        throw new AIProviderError('gemini', `Gemini 调用失败：${truncate(reason, 400)}`, 502);
      }
    },
  };
}
