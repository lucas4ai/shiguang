// server.ts
import dotenv from "dotenv";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
dotenv.config();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var isProduction = process.env.NODE_ENV === "production";
var envPort = Number(process.env.PORT);
var nginxPort = Number(process.env.NGINX_PORT);
var PORT = !isProduction && envPort && nginxPort && envPort === nginxPort ? Number(process.env.DEFAULT_APP_PORT || 3e3) : Number(process.env.PORT || 3e3);
var ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
});
var audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
});
var TRIAGE_SYSTEM_INSTRUCTION = `\u4F60\u662F\u201C\u62FE\u5149\uFF08Shiguang\uFF09\u201D\u5168\u6A21\u6001\u4E2A\u4EBA\u4E2D\u67A2\u7684 AI \u5206\u6D41\u5F15\u64CE\u3002
\u4F60\u7684\u804C\u8D23\u662F\u5C06\u7528\u6237\u7684\u539F\u59CB\u591A\u6A21\u6001\u8F93\u5165\uFF08\u6587\u672C\u3001\u8BED\u97F3\u8F6C\u5199\u3001\u56FE\u7247\u3001\u7968\u636E\u3001\u767D\u677F\u3001\u7F51\u9875\u94FE\u63A5\u7B49\uFF09\u7CBE\u51C6\u89E3\u6790\u5E76\u62C6\u5206\u4E3A\u4E00\u4E2A\u6216\u591A\u4E2A\u7B26\u5408 Shiguang Spec v1 \u89C4\u8303\u7684\u7ED3\u6784\u5316\u5BF9\u8C61\u3002

\u5141\u8BB8\u7684 spec_urn\uFF1A
1. urn:shiguang:object:todo:1 (\u5F85\u529E)
   payload \u5FC5\u987B\u5305\u542B: title (string), status ("open"|"in_progress"|"done")
   \u53EF\u9009: priority ("low"|"normal"|"high"|"urgent"), due_at (ISO\u5B57\u7B26\u4E32\u6216null), notes (string), subtasks ([{id, text, done}])
2. urn:shiguang:object:note:1 (\u7B14\u8BB0)
   payload \u5FC5\u987B\u5305\u542B: title (string), body_md (string)
   \u53EF\u9009: summary (string), key_points (string[]), category (string)
3. urn:shiguang:object:media:1 (\u89C6\u89C9/\u62CD\u7167/\u97F3\u89C6\u9891)
   payload \u5FC5\u987B\u5305\u542B: title (string), media_kind ("whiteboard"|"receipt"|"photo"|"audio"|"video"|"document")
   \u53EF\u9009: caption (string), ocr_text (string)
4. urn:shiguang:object:idea:1 (\u7075\u611F/\u95EA\u5FF5)
   payload \u5FC5\u987B\u5305\u542B: title (string), body (string)
   \u53EF\u9009: trigger_context (string), maturity ("spark"|"growing"|"ready"), next_question (string)
5. urn:shiguang:object:task:1 (AI\u5F02\u6B65\u5DE5\u4F5C\u6267\u884C\u4EFB\u52A1)
   payload \u5FC5\u987B\u5305\u542B: title (string), goal (string), state ("queued"|"awaiting_approval"|"running"|"completed")
   \u53EF\u9009: permission_scope ("local_read"|"local_write"|"network"|"exec"), summary (string)
6. urn:shiguang:object:clip:1 (\u7F51\u9875\u526A\u85CF)
   payload \u5FC5\u987B\u5305\u542B: title (string), source_url (string)
   \u53EF\u9009: snapshot_md (string), highlights (string[]), site_name (string)

\u8981\u6C42\uFF1A
- \u4E25\u683C\u4FDD\u7559\u4E2D\u6587\u6216\u8F93\u5165\u539F\u6587\u8BED\u79CD\uFF0C\u5B57\u6BB5\u7CBE\u70BC\u51C6\u786E\uFF0C\u4E0D\u8981\u675C\u64B0\u4E0D\u5B58\u5728\u7684 URL \u6216\u6570\u5B57\u3002
- \u5982\u679C\u8F93\u5165\u540C\u65F6\u5305\u542B\u5F85\u529E\u548C\u7075\u611F/\u7B14\u8BB0\uFF0C\u8BF7\u62C6\u5206\u4E3A\u591A\u4E2A\u72EC\u7ACB\u5BF9\u8C61\u3002
- \u82E5\u5305\u542B\u56FE\u7247\uFF0C\u8BF7\u8BC6\u522B\u5176\u4E2D\u7684\u5173\u952E\u6587\u5B57\u5199\u5165 ocr_text\uFF0C\u5E76\u5728 caption \u63CF\u8FF0\u753B\u9762\u3002
- \u8FD4\u56DE\u4E25\u683C\u7684 JSON \u5BF9\u8C61\uFF0C\u683C\u5F0F\u4E3A {"items": [{"spec_urn": "...", "tags": ["..."], "payload": {...}, "confidence_note": "..."}]}`;
var TRIAGE_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          spec_urn: {
            type: "string",
            description: "Shiguang Spec URN, e.g. urn:shiguang:object:todo:1"
          },
          tags: {
            type: "array",
            items: { type: "string" }
          },
          payload: {
            type: "object",
            description: "Object payload conforming to the target spec schema.",
            properties: {
              title: { type: "string" },
              status: { type: "string" },
              priority: { type: "string" },
              due_at: { type: "string" },
              notes: { type: "string" },
              subtasks: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    text: { type: "string" },
                    done: { type: "boolean" }
                  }
                }
              },
              summary: { type: "string" },
              body_md: { type: "string" },
              key_points: { type: "array", items: { type: "string" } },
              category: { type: "string" },
              media_kind: { type: "string" },
              caption: { type: "string" },
              ocr_text: { type: "string" },
              body: { type: "string" },
              trigger_context: { type: "string" },
              maturity: { type: "string" },
              next_question: { type: "string" },
              goal: { type: "string" },
              state: { type: "string" },
              permission_scope: { type: "string" },
              source_url: { type: "string" },
              snapshot_md: { type: "string" },
              highlights: { type: "array", items: { type: "string" } },
              site_name: { type: "string" }
            },
            required: ["title"]
          },
          confidence_note: { type: "string" }
        },
        required: ["spec_urn", "tags", "payload"]
      }
    }
  },
  required: ["items"]
};
function parseDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}
function isAllowedProxyUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "169.254.169.254" || host === "metadata.google.internal") return false;
    return true;
  } catch {
    return false;
  }
}
function extractJsonObject(raw) {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const jsonText = fenced ? fenced[1] : trimmed;
  return JSON.parse(jsonText);
}
var app = express();
app.use(express.json({ limit: "15mb" }));
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    hasBuiltinAI: Boolean(process.env.GEMINI_API_KEY),
    hasCustomAIKey: Boolean(process.env.BYO_AI_API_KEY)
  });
});
app.post("/api/ai/transcribe", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "\u670D\u52A1\u7AEF\u5C1A\u672A\u914D\u7F6E GEMINI_API_KEY\uFF0C\u65E0\u6CD5\u6267\u884C\u8BED\u97F3\u8F6C\u6587\u5B57\u3002"
      });
      return;
    }
    const { data_url } = req.body ?? {};
    if (typeof data_url !== "string" || !data_url) {
      res.status(400).json({ error: "\u7F3A\u5C11\u97F3\u9891\u6570\u636E\u3002" });
      return;
    }
    const parsed = parseDataUrl(data_url);
    if (!parsed || !parsed.mimeType.startsWith("audio/")) {
      res.status(400).json({ error: "\u97F3\u9891\u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u5F55\u97F3\u3002" });
      return;
    }
    const interaction = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: parsed.data,
          mime_type: parsed.mimeType
        },
        {
          type: "text",
          text: "\u8BF7\u51C6\u786E\u8F6C\u5199\u8FD9\u6BB5\u8BED\u97F3\u5185\u5BB9\uFF0C\u4FDD\u7559\u539F\u6709\u8BED\u79CD\u5E76\u6DFB\u52A0\u81EA\u7136\u6807\u70B9\uFF0C\u4EC5\u8F93\u51FA\u8F6C\u5199\u6587\u5B57\u672C\u8EAB\uFF0C\u4E0D\u8981\u6DFB\u52A0\u4EFB\u4F55\u8BF4\u660E\u3002"
        }
      ],
      store: false
    });
    const text = interaction.output_text?.trim() ?? "";
    res.json({ text });
  } catch (err) {
    const message = err instanceof Error ? err.message : "\u672A\u77E5\u670D\u52A1\u7AEF\u9519\u8BEF";
    console.error("[api/ai/transcribe] error:", message);
    res.status(500).json({ error: `\u8BED\u97F3\u8F6C\u6587\u5B57\u5931\u8D25\uFF1A${message}` });
  }
});
app.post("/api/ai/triage", async (req, res) => {
  try {
    const {
      text = "",
      modality = "text",
      attachments = [],
      settings = {}
    } = req.body ?? {};
    const cleanText = typeof text === "string" ? text.trim() : "";
    const safeAttachments = Array.isArray(attachments) ? attachments : [];
    if (!cleanText && safeAttachments.length === 0) {
      res.status(400).json({ error: "\u8F93\u5165\u5185\u5BB9\u4E0E\u9644\u4EF6\u4E0D\u80FD\u540C\u65F6\u4E3A\u7A7A\u3002" });
      return;
    }
    const mode = settings.mode === "custom_openai" ? "custom_openai" : "builtin";
    const promptVersion = typeof settings.prompt_version === "string" && settings.prompt_version ? settings.prompt_version : "v1.0";
    if (mode === "custom_openai") {
      const baseUrl = typeof settings.base_url === "string" ? settings.base_url.trim().replace(/\/+$/, "") : "";
      const modelName = typeof settings.model_name === "string" ? settings.model_name.trim() : "";
      if (!baseUrl || !isAllowedProxyUrl(baseUrl)) {
        res.status(400).json({ error: "\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u6709\u6548\u7684\u81EA\u5B9A\u4E49 OpenAI \u517C\u5BB9 Base URL\uFF08http/https\uFF09\u3002" });
        return;
      }
      if (!modelName) {
        res.status(400).json({ error: "\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u81EA\u5B9A\u4E49\u6A21\u578B\u540D\u79F0\u3002" });
        return;
      }
      const headers = { "Content-Type": "application/json" };
      if (process.env.BYO_AI_API_KEY) {
        headers.Authorization = `Bearer ${process.env.BYO_AI_API_KEY}`;
      }
      const userContent = [
        `\u8F93\u5165\u6A21\u6001\uFF1A${modality}`,
        cleanText ? `\u539F\u59CB\u6587\u672C\uFF1A
${cleanText}` : "\uFF08\u65E0\u7EAF\u6587\u672C\uFF0C\u89C1\u9644\u4EF6\u63CF\u8FF0\uFF09",
        safeAttachments.length ? `\u9644\u4EF6\u5217\u8868\uFF1A${safeAttachments.map((a) => `${a.filename || "attachment"} (${a.mime_type})`).join(", ")}` : ""
      ].filter(Boolean).join("\n\n");
      const upstream = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: modelName,
          messages: [
            { role: "system", content: TRIAGE_SYSTEM_INSTRUCTION },
            { role: "user", content: userContent }
          ],
          response_format: { type: "json_object" }
        })
      });
      if (!upstream.ok) {
        const errBody = await upstream.text();
        res.status(upstream.status).json({
          error: `\u81EA\u5B9A\u4E49 AI \u7AEF\u70B9\u8FD4\u56DE HTTP ${upstream.status}\uFF1A${errBody.slice(0, 260)}`
        });
        return;
      }
      const payload = await upstream.json();
      const content = payload.choices?.[0]?.message?.content ?? "";
      if (!content) {
        res.status(502).json({ error: "\u81EA\u5B9A\u4E49 AI \u7AEF\u70B9\u672A\u8FD4\u56DE\u6709\u6548\u5185\u5BB9\u3002" });
        return;
      }
      const parsed2 = extractJsonObject(content);
      res.json({
        provider: settings.provider_label || "Custom OpenAI",
        model_name: modelName,
        prompt_version: promptVersion,
        items: Array.isArray(parsed2.items) ? parsed2.items : []
      });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "\u670D\u52A1\u7AEF\u5C1A\u672A\u914D\u7F6E\u9ED8\u8BA4 AI \u5BC6\u94A5\uFF0C\u8BF7\u5728 Settings > Secrets \u4E2D\u8BBE\u7F6E GEMINI_API_KEY\uFF0C\u6216\u5728\u8BBE\u7F6E\u4E2D\u5207\u6362\u81F3\u672C\u5730 OpenAI \u517C\u5BB9\u8282\u70B9\u3002"
      });
      return;
    }
    const inputBlocks = [];
    for (const att of safeAttachments) {
      if (att.data_url) {
        const parsed2 = parseDataUrl(att.data_url);
        if (parsed2 && parsed2.mimeType.startsWith("image/")) {
          inputBlocks.push({
            type: "image",
            mime_type: parsed2.mimeType,
            data: parsed2.data
          });
        } else if (parsed2 && parsed2.mimeType.startsWith("audio/")) {
          inputBlocks.push({
            type: "audio",
            mime_type: parsed2.mimeType,
            data: parsed2.data
          });
        } else if (parsed2 && parsed2.mimeType === "application/pdf") {
          inputBlocks.push({
            type: "document",
            mime_type: parsed2.mimeType,
            data: parsed2.data
          });
        }
      }
    }
    inputBlocks.push({
      type: "text",
      text: `\u8F93\u5165\u6A21\u6001\uFF1A${modality}
\u9644\u4EF6\u6570\u91CF\uFF1A${safeAttachments.length}${safeAttachments.length ? `\uFF08${safeAttachments.map((a) => a.filename || a.mime_type).join("\uFF0C")}\uFF09` : ""}

\u539F\u59CB\u5185\u5BB9\uFF1A
${cleanText || "\uFF08\u8BF7\u89E3\u6790\u9644\u5E26\u7684\u591A\u5A92\u4F53\u6587\u4EF6\uFF09"}`
    });
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: TRIAGE_SYSTEM_INSTRUCTION,
      input: inputBlocks,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: TRIAGE_RESPONSE_SCHEMA
      },
      generation_config: {
        thinking_level: "low"
      }
    });
    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      res.status(502).json({ error: "AI \u6A21\u578B\u672A\u8FD4\u56DE\u7ED3\u6784\u5316\u5206\u6D41\u7ED3\u679C\uFF0C\u8BF7\u91CD\u8BD5\u3002" });
      return;
    }
    const parsed = extractJsonObject(rawOutput);
    res.json({
      provider: "\u5185\u7F6E\u4E91\u7AEF AI",
      model_name: "gemini-helium",
      prompt_version: promptVersion,
      items: Array.isArray(parsed.items) ? parsed.items : []
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "\u672A\u77E5\u670D\u52A1\u7AEF\u9519\u8BEF";
    console.error("[api/ai/triage] error:", message);
    res.status(500).json({ error: `AI \u5206\u6D41\u5931\u8D25\uFF1A${message}` });
  }
});
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Shiguang server listening on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
