import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';
const envPort = Number(process.env.PORT);
const nginxPort = Number(process.env.NGINX_PORT);
const PORT =
  !isProduction && envPort && nginxPort && envPort === nginxPort
    ? Number(process.env.DEFAULT_APP_PORT || 3000)
    : Number(process.env.PORT || 3000);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Audio transcription requires v1beta (SDK 3.0+ defaults to v1).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const TRIAGE_SYSTEM_INSTRUCTION = `你是“拾光（Shiguang）”全模态个人中枢的 AI 分流引擎。
你的职责是将用户的原始多模态输入（文本、语音转写、图片、票据、白板、网页链接等）精准解析并拆分为一个或多个符合 Shiguang Spec v1 规范的结构化对象。

允许的 spec_urn：
1. urn:shiguang:object:todo:1 (待办)
   payload 必须包含: title (string), status ("open"|"in_progress"|"done")
   可选: priority ("low"|"normal"|"high"|"urgent"), due_at (ISO字符串或null), notes (string), subtasks ([{id, text, done}])
2. urn:shiguang:object:note:1 (笔记)
   payload 必须包含: title (string), body_md (string)
   可选: summary (string), key_points (string[]), category (string)
3. urn:shiguang:object:media:1 (视觉/拍照/音视频)
   payload 必须包含: title (string), media_kind ("whiteboard"|"receipt"|"photo"|"audio"|"video"|"document")
   可选: caption (string), ocr_text (string)
4. urn:shiguang:object:idea:1 (灵感/闪念)
   payload 必须包含: title (string), body (string)
   可选: trigger_context (string), maturity ("spark"|"growing"|"ready"), next_question (string)
5. urn:shiguang:object:task:1 (AI异步工作执行任务)
   payload 必须包含: title (string), goal (string), state ("queued"|"awaiting_approval"|"running"|"completed")
   可选: permission_scope ("local_read"|"local_write"|"network"|"exec"), summary (string)
6. urn:shiguang:object:clip:1 (网页剪藏)
   payload 必须包含: title (string), source_url (string)
   可选: snapshot_md (string), highlights (string[]), site_name (string)

要求：
- 严格保留中文或输入原文语种，字段精炼准确，不要杜撰不存在的 URL 或数字。
- 如果输入同时包含待办和灵感/笔记，请拆分为多个独立对象。
- 若包含图片，请识别其中的关键文字写入 ocr_text，并在 caption 描述画面。
- 返回严格的 JSON 对象，格式为 {"items": [{"spec_urn": "...", "tags": ["..."], "payload": {...}, "confidence_note": "..."}]}`;

const TRIAGE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          spec_urn: {
            type: 'string',
            description: 'Shiguang Spec URN, e.g. urn:shiguang:object:todo:1',
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
          },
          payload: {
            type: 'object',
            description: 'Object payload conforming to the target spec schema.',
            properties: {
              title: { type: 'string' },
              status: { type: 'string' },
              priority: { type: 'string' },
              due_at: { type: 'string' },
              notes: { type: 'string' },
              subtasks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    text: { type: 'string' },
                    done: { type: 'boolean' },
                  },
                },
              },
              summary: { type: 'string' },
              body_md: { type: 'string' },
              key_points: { type: 'array', items: { type: 'string' } },
              category: { type: 'string' },
              media_kind: { type: 'string' },
              caption: { type: 'string' },
              ocr_text: { type: 'string' },
              body: { type: 'string' },
              trigger_context: { type: 'string' },
              maturity: { type: 'string' },
              next_question: { type: 'string' },
              goal: { type: 'string' },
              state: { type: 'string' },
              permission_scope: { type: 'string' },
              source_url: { type: 'string' },
              snapshot_md: { type: 'string' },
              highlights: { type: 'array', items: { type: 'string' } },
              site_name: { type: 'string' },
            },
            required: ['title'],
          },
          confidence_note: { type: 'string' },
        },
        required: ['spec_urn', 'tags', 'payload'],
      },
    },
  },
  required: ['items'],
};

interface AttachmentInput {
  mime_type: string;
  filename?: string;
  data_url?: string;
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function isAllowedProxyUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block cloud metadata endpoints explicitly
    if (host === '169.254.169.254' || host === 'metadata.google.internal') return false;
    return true;
  } catch {
    return false;
  }
}

function extractJsonObject(raw: string): { items?: unknown[] } {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const jsonText = fenced ? fenced[1] : trimmed;
  return JSON.parse(jsonText);
}

const app = express();
app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    hasBuiltinAI: Boolean(process.env.GEMINI_API_KEY),
    hasCustomAIKey: Boolean(process.env.BYO_AI_API_KEY),
  });
});

app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: '服务端尚未配置 GEMINI_API_KEY，无法执行语音转文字。',
      });
      return;
    }

    const { data_url } = req.body ?? {};
    if (typeof data_url !== 'string' || !data_url) {
      res.status(400).json({ error: '缺少音频数据。' });
      return;
    }

    const parsed = parseDataUrl(data_url);
    if (!parsed || !parsed.mimeType.startsWith('audio/')) {
      res.status(400).json({ error: '音频格式无效，请重新录音。' });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: parsed.data,
          mime_type: parsed.mimeType,
        },
        {
          type: 'text',
          text: '请准确转写这段语音内容，保留原有语种并添加自然标点，仅输出转写文字本身，不要添加任何说明。',
        },
      ],
      store: false,
    });

    const text = interaction.output_text?.trim() ?? '';
    res.json({ text });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知服务端错误';
    console.error('[api/ai/transcribe] error:', message);
    res.status(500).json({ error: `语音转文字失败：${message}` });
  }
});

app.post('/api/ai/triage', async (req: Request, res: Response) => {
  try {
    const {
      text = '',
      modality = 'text',
      attachments = [],
      settings = {},
    } = req.body ?? {};

    const cleanText = typeof text === 'string' ? text.trim() : '';
    const safeAttachments: AttachmentInput[] = Array.isArray(attachments) ? attachments : [];

    if (!cleanText && safeAttachments.length === 0) {
      res.status(400).json({ error: '输入内容与附件不能同时为空。' });
      return;
    }

    const mode = settings.mode === 'custom_openai' ? 'custom_openai' : 'builtin';
    const promptVersion = typeof settings.prompt_version === 'string' && settings.prompt_version
      ? settings.prompt_version
      : 'v1.0';

    if (mode === 'custom_openai') {
      const baseUrl = typeof settings.base_url === 'string' ? settings.base_url.trim().replace(/\/+$/, '') : '';
      const modelName = typeof settings.model_name === 'string' ? settings.model_name.trim() : '';
      if (!baseUrl || !isAllowedProxyUrl(baseUrl)) {
        res.status(400).json({ error: '请先在设置中填写有效的自定义 OpenAI 兼容 Base URL（http/https）。' });
        return;
      }
      if (!modelName) {
        res.status(400).json({ error: '请先在设置中填写自定义模型名称。' });
        return;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (process.env.BYO_AI_API_KEY) {
        headers.Authorization = `Bearer ${process.env.BYO_AI_API_KEY}`;
      }

      const userContent = [
        `输入模态：${modality}`,
        cleanText ? `原始文本：\n${cleanText}` : '（无纯文本，见附件描述）',
        safeAttachments.length
          ? `附件列表：${safeAttachments.map((a) => `${a.filename || 'attachment'} (${a.mime_type})`).join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const upstream = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelName,
          messages: [
            { role: 'system', content: TRIAGE_SYSTEM_INSTRUCTION },
            { role: 'user', content: userContent },
          ],
          response_format: { type: 'json_object' },
        }),
      });

      if (!upstream.ok) {
        const errBody = await upstream.text();
        res.status(upstream.status).json({
          error: `自定义 AI 端点返回 HTTP ${upstream.status}：${errBody.slice(0, 260)}`,
        });
        return;
      }

      const payload = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content ?? '';
      if (!content) {
        res.status(502).json({ error: '自定义 AI 端点未返回有效内容。' });
        return;
      }
      const parsed = extractJsonObject(content);
      res.json({
        provider: settings.provider_label || 'Custom OpenAI',
        model_name: modelName,
        prompt_version: promptVersion,
        items: Array.isArray(parsed.items) ? parsed.items : [],
      });
      return;
    }

    // Built-in server-side AI route (Gemini Interactions API)
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: '服务端尚未配置默认 AI 密钥，请在 Settings > Secrets 中设置 GEMINI_API_KEY，或在设置中切换至本地 OpenAI 兼容节点。',
      });
      return;
    }

    const inputBlocks: Array<Record<string, string>> = [];
    for (const att of safeAttachments) {
      if (att.data_url) {
        const parsed = parseDataUrl(att.data_url);
        if (parsed && parsed.mimeType.startsWith('image/')) {
          inputBlocks.push({
            type: 'image',
            mime_type: parsed.mimeType,
            data: parsed.data,
          });
        } else if (parsed && parsed.mimeType.startsWith('audio/')) {
          inputBlocks.push({
            type: 'audio',
            mime_type: parsed.mimeType,
            data: parsed.data,
          });
        } else if (parsed && parsed.mimeType === 'application/pdf') {
          inputBlocks.push({
            type: 'document',
            mime_type: parsed.mimeType,
            data: parsed.data,
          });
        }
      }
    }

    inputBlocks.push({
      type: 'text',
      text: `输入模态：${modality}\n附件数量：${safeAttachments.length}${
        safeAttachments.length
          ? `（${safeAttachments.map((a) => a.filename || a.mime_type).join('，')}）`
          : ''
      }\n\n原始内容：\n${cleanText || '（请解析附带的多媒体文件）'}`,
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: TRIAGE_SYSTEM_INSTRUCTION,
      input: inputBlocks as never,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: TRIAGE_RESPONSE_SCHEMA as never,
      },
      generation_config: {
        thinking_level: 'low',
      },
    });

    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      res.status(502).json({ error: 'AI 模型未返回结构化分流结果，请重试。' });
      return;
    }

    const parsed = extractJsonObject(rawOutput);
    res.json({
      provider: '内置云端 AI',
      model_name: 'gemini-helium',
      prompt_version: promptVersion,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知服务端错误';
    console.error('[api/ai/triage] error:', message);
    res.status(500).json({ error: `AI 分流失败：${message}` });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Shiguang server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
