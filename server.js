// server.ts
import dotenv from "dotenv";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// server/ai/net.ts
function normalizeBaseUrl(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\/+$/, "");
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
function isLocalEndpoint(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost")) return true;
    if (host === "::1" || host === "[::1]" || host === "0.0.0.0") return true;
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!ipv4) return false;
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  } catch {
    return false;
  }
}
function isSameEndpoint(a, b) {
  const left = normalizeBaseUrl(a);
  const right = normalizeBaseUrl(b);
  if (!left || !right) return false;
  try {
    const ua = new URL(left);
    const ub = new URL(right);
    return ua.protocol === ub.protocol && ua.host.toLowerCase() === ub.host.toLowerCase() && normalizeBaseUrl(ua.pathname) === normalizeBaseUrl(ub.pathname);
  } catch {
    return left.toLowerCase() === right.toLowerCase();
  }
}
function truncate(text, max = 320) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}\u2026` : clean;
}

// server/ai/config.ts
var DEFAULTS = {
  chat_base_url: "https://llm-api.fuxinsoft.cn/v1",
  chat_model: "glm-5.x-fx",
  chat_timeout_ms: 12e4,
  gemini_chat_model: "gemini-helium",
  embedding_base_url: "http://localhost:7860/v1",
  embedding_model: "wemm-embedding-omni-0.9b",
  embedding_dimension: 1024,
  embedding_timeout_ms: 12e4,
  gemini_embedding_model: "gemini-embedding-001",
  gemini_embedding_dimension: 3072,
  gemini_embedding_task_type: "RETRIEVAL_DOCUMENT",
  transcription_base_url: "http://localhost:8000/v1",
  transcription_model: "qwen3-asr-1.7b",
  transcription_timeout_ms: 18e4
};
function envStr(key) {
  const raw = process.env[key];
  return typeof raw === "string" ? raw.trim() : "";
}
function envNum(key, fallback) {
  const value = Number(envStr(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
function envBool(key, fallback) {
  const raw = envStr(key).toLowerCase();
  if (!raw) return fallback;
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}
function normalizeChatProvider(raw) {
  const value = raw.toLowerCase().replace(/[-_\s]/g, "");
  if (value === "gemini" || value === "google" || value === "builtin") return "gemini";
  return "openai_compatible";
}
function normalizeEmbeddingProvider(raw) {
  const value = raw.toLowerCase().replace(/[-_\s]/g, "");
  if (value === "google" || value === "gemini") return "google";
  if (value === "openai" || value === "openaicompatible" || value === "wemm") return "openai_compatible";
  return "openai_compatible";
}
function chatLabelFromEnv() {
  const explicit = envStr("AI_CHAT_LABEL");
  if (explicit) return explicit;
  const model = envStr("AI_CHAT_MODEL") || DEFAULTS.chat_model;
  try {
    const host = new URL(normalizeBaseUrl(envStr("AI_CHAT_BASE_URL") || DEFAULTS.chat_base_url)).host;
    return `${host} \xB7 ${model}`;
  } catch {
    return model;
  }
}
function readDimensionParam(raw) {
  const value = raw.toLowerCase();
  if (value === "off" || value === "none" || value === "disabled") return "off";
  if (value === "dimensions" || value === "openai") return "dimensions";
  return "dimension";
}
function readAIEngineConfig() {
  return {
    chat: {
      provider: normalizeChatProvider(envStr("AI_CHAT_PROVIDER") || "openai_compatible"),
      openai: {
        base_url: normalizeBaseUrl(envStr("AI_CHAT_BASE_URL") || DEFAULTS.chat_base_url),
        // BYO_AI_API_KEY stays supported for older deployments.
        api_key: envStr("AI_CHAT_API_KEY") || envStr("BYO_AI_API_KEY"),
        model: envStr("AI_CHAT_MODEL") || DEFAULTS.chat_model,
        label: chatLabelFromEnv(),
        supports_vision: envBool("AI_CHAT_VISION", true),
        timeout_ms: envNum("AI_CHAT_TIMEOUT_MS", DEFAULTS.chat_timeout_ms)
      },
      gemini: {
        // Aliases first, GEMINI_API_KEY last: existing AI Studio values stay untouched.
        api_key: envStr("AI_GEMINI_API_KEY") || envStr("GOOGLE_API_KEY") || envStr("GEMINI_API_KEY"),
        model: envStr("GEMINI_CHAT_MODEL") || DEFAULTS.gemini_chat_model,
        timeout_ms: envNum("AI_CHAT_TIMEOUT_MS", DEFAULTS.chat_timeout_ms)
      },
      byo_api_key: envStr("BYO_AI_API_KEY")
    },
    embedding: {
      provider: normalizeEmbeddingProvider(envStr("AI_EMBEDDING_PROVIDER") || "openai_compatible"),
      openai: {
        base_url: normalizeBaseUrl(envStr("AI_EMBEDDING_BASE_URL") || DEFAULTS.embedding_base_url),
        api_key: envStr("AI_EMBEDDING_API_KEY") || envStr("BYO_EMBEDDING_API_KEY"),
        model: envStr("AI_EMBEDDING_MODEL") || DEFAULTS.embedding_model,
        label: envStr("AI_EMBEDDING_LABEL") || "WeMM Embedding Omni",
        dimension: envNum("AI_EMBEDDING_DIMENSION", DEFAULTS.embedding_dimension),
        dimension_param: readDimensionParam(envStr("AI_EMBEDDING_DIMENSION_PARAM")),
        timeout_ms: envNum("AI_EMBEDDING_TIMEOUT_MS", DEFAULTS.embedding_timeout_ms)
      },
      google: {
        api_key: envStr("AI_GEMINI_API_KEY") || envStr("GOOGLE_API_KEY") || envStr("GEMINI_API_KEY"),
        model: envStr("GEMINI_EMBEDDING_MODEL") || DEFAULTS.gemini_embedding_model,
        dimension: envNum("GEMINI_EMBEDDING_DIMENSION", DEFAULTS.gemini_embedding_dimension),
        task_type: envStr("GEMINI_EMBEDDING_TASK_TYPE") || DEFAULTS.gemini_embedding_task_type,
        timeout_ms: envNum("AI_EMBEDDING_TIMEOUT_MS", DEFAULTS.embedding_timeout_ms)
      },
      byo_api_key: envStr("BYO_EMBEDDING_API_KEY")
    },
    transcription: {
      base_url: normalizeBaseUrl(
        envStr("AI_ASR_BASE_URL") || DEFAULTS.transcription_base_url
      ),
      api_key: envStr("AI_ASR_API_KEY"),
      model: envStr("AI_ASR_MODEL") || DEFAULTS.transcription_model,
      label: envStr("AI_ASR_LABEL") || "Qwen3-ASR\uFF08\u672C\u5730\uFF09",
      language: envStr("AI_ASR_LANGUAGE"),
      timeout_ms: envNum("AI_ASR_TIMEOUT_MS", DEFAULTS.transcription_timeout_ms)
    }
  };
}

// server/ai/types.ts
var AIProviderError = class extends Error {
  constructor(provider, message, status = 502, detail) {
    super(message);
    this.name = "AIProviderError";
    this.provider = provider;
    this.status = status;
    this.detail = detail;
  }
};

// server/ai/chat/openai-compatible.ts
function toContent(content) {
  if (typeof content === "string") return content;
  const parts = [];
  for (const part of content) {
    if (part.type === "text") {
      if (part.text.trim()) parts.push({ type: "text", text: part.text });
    } else if (part.type === "image") {
      parts.push({
        type: "image_url",
        image_url: { url: `data:${part.mime_type};base64,${part.data}` }
      });
    }
  }
  return parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts;
}
function toMessages(messages, systemInstruction) {
  const mapped = [];
  const instructions = (systemInstruction ?? "").trim();
  if (instructions) mapped.push({ role: "system", content: instructions });
  for (const msg of messages) {
    mapped.push({ role: msg.role, content: toContent(msg.content) });
  }
  return mapped;
}
function createOpenAICompatibleChatProvider(cfg) {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, "");
  const model = cfg.model.trim();
  const supportsVision = cfg.supports_vision !== false;
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 12e4;
  const label = cfg.label?.trim() || "OpenAI \u517C\u5BB9\u7F51\u5173";
  return {
    id: "openai_compatible",
    label,
    model,
    base_url: baseUrl,
    supports_vision: supportsVision,
    configured: Boolean(baseUrl && model && (cfg.api_key || isLocalEndpoint(baseUrl))),
    async complete(req) {
      if (!baseUrl || !model) {
        throw new AIProviderError("openai_compatible", "OpenAI \u517C\u5BB9\u7AEF\u70B9\u7F3A\u5C11 Base URL \u6216\u6A21\u578B\u540D\u79F0\u3002", 400);
      }
      const started = Date.now();
      const body = {
        model,
        messages: toMessages(req.messages, req.system_instruction),
        stream: false
      };
      if (typeof req.temperature === "number") body.temperature = req.temperature;
      if (typeof req.max_tokens === "number" && req.max_tokens > 0) body.max_tokens = req.max_tokens;
      if (req.response_format === "json_object") body.response_format = { type: "json_object" };
      const headers = { "Content-Type": "application/json" };
      if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;
      let upstream;
      try {
        upstream = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(req.timeout_ms ?? timeoutMs)
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : "\u7F51\u7EDC\u9519\u8BEF";
        throw new AIProviderError(
          "openai_compatible",
          `\u65E0\u6CD5\u8FDE\u63A5 OpenAI \u517C\u5BB9\u7AEF\u70B9 ${baseUrl}\uFF1A${truncate(reason, 200)}`,
          502
        );
      }
      if (!upstream.ok) {
        const errorBody = truncate(await upstream.text().catch(() => ""), 400);
        throw new AIProviderError(
          "openai_compatible",
          `AI \u7AEF\u70B9\u8FD4\u56DE HTTP ${upstream.status}${errorBody ? `\uFF1A${errorBody}` : ""}`,
          upstream.status >= 500 ? 502 : upstream.status
        );
      }
      const payload = await upstream.json().catch(() => null);
      if (!payload) {
        throw new AIProviderError("openai_compatible", "AI \u7AEF\u70B9\u8FD4\u56DE\u4E86\u65E0\u6CD5\u89E3\u6790\u7684\u54CD\u5E94\u4F53\u3002", 502);
      }
      if (payload.error?.message) {
        throw new AIProviderError("openai_compatible", `AI \u7AEF\u70B9\u62A5\u9519\uFF1A${truncate(payload.error.message, 400)}`, 502);
      }
      const rawContent = payload.choices?.[0]?.message?.content ?? "";
      const text = typeof rawContent === "string" ? rawContent : rawContent.map((part) => part?.text ?? "").join("\n");
      if (!text.trim()) {
        throw new AIProviderError("openai_compatible", "AI \u7AEF\u70B9\u672A\u8FD4\u56DE\u6709\u6548\u5185\u5BB9\u3002", 502);
      }
      return {
        text: text.trim(),
        provider_id: "openai_compatible",
        provider_label: label,
        model,
        latency_ms: Date.now() - started
      };
    }
  };
}

// server/ai/chat/gemini.ts
import { GoogleGenAI } from "@google/genai";
function toInputBlocks(messages) {
  const blocks = [];
  for (const message of messages) {
    const content = message.content;
    if (typeof content === "string") {
      if (content.trim()) blocks.push({ type: "text", text: content });
      continue;
    }
    for (const part of content) {
      if (part.type === "text") {
        if (part.text.trim()) blocks.push({ type: "text", text: part.text });
      } else if (part.type === "image") {
        blocks.push({ type: "image", mime_type: part.mime_type, data: part.data });
      }
    }
  }
  return blocks;
}
function createGeminiChatProvider(cfg) {
  const model = cfg.model.trim();
  const label = cfg.label?.trim() || "Gemini\uFF08\u670D\u52A1\u7AEF\u56DE\u9000\uFF09";
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 12e4;
  return {
    id: "gemini",
    label,
    model,
    base_url: "https://generativelanguage.googleapis.com",
    supports_vision: true,
    configured: Boolean(cfg.api_key && model),
    async complete(req) {
      if (!cfg.api_key) {
        throw new AIProviderError("gemini", "\u670D\u52A1\u7AEF\u672A\u914D\u7F6E GEMINI_API_KEY\uFF0C\u65E0\u6CD5\u4F7F\u7528 Gemini \u56DE\u9000\u3002", 503);
      }
      const started = Date.now();
      const ai = new GoogleGenAI({
        apiKey: cfg.api_key,
        httpOptions: { headers: { "User-Agent": "shiguang-server" } }
      });
      const wantJson = req.response_format === "json_object";
      const responseFormat = wantJson ? {
        type: "text",
        mime_type: "application/json",
        ...req.response_schema ? { schema: req.response_schema } : {}
      } : void 0;
      try {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: req.system_instruction,
          input: toInputBlocks(req.messages),
          store: false,
          ...responseFormat ? { response_format: responseFormat } : {},
          generation_config: { thinking_level: "low" }
        });
        const text = interaction.output_text?.trim() ?? "";
        if (!text) {
          throw new AIProviderError("gemini", "Gemini \u672A\u8FD4\u56DE\u6709\u6548\u5185\u5BB9\u3002", 502);
        }
        return {
          text,
          provider_id: "gemini",
          provider_label: label,
          model,
          latency_ms: Date.now() - started
        };
      } catch (err) {
        if (model !== "gemini-2.5-flash") {
          try {
            const fallbackInteraction = await ai.interactions.create({
              model: "gemini-2.5-flash",
              system_instruction: req.system_instruction,
              input: toInputBlocks(req.messages),
              store: false,
              ...responseFormat ? { response_format: responseFormat } : {}
            });
            const text = fallbackInteraction.output_text?.trim() ?? "";
            if (text) {
              return {
                text,
                provider_id: "gemini",
                provider_label: `${label} (gemini-2.5-flash)`,
                model: "gemini-2.5-flash",
                latency_ms: Date.now() - started
              };
            }
          } catch {
          }
        }
        if (err instanceof AIProviderError) throw err;
        const reason = err instanceof Error ? err.message : "\u672A\u77E5\u9519\u8BEF";
        throw new AIProviderError("gemini", `Gemini \u8C03\u7528\u5931\u8D25\uFF1A${truncate(reason, 400)}`, 502);
      }
    }
  };
}

// server/ai/embedding/openai-compatible.ts
var MAX_BATCH = 32;
function chunk(items, size) {
  const batches = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}
function createOpenAICompatibleEmbeddingProvider(cfg) {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, "");
  const defaultModel = cfg.model.trim();
  const defaultDimension = cfg.dimension > 0 ? cfg.dimension : 0;
  const dimensionParam = cfg.dimension_param ?? "dimension";
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 12e4;
  const label = cfg.label?.trim() || "OpenAI \u517C\u5BB9\u5411\u91CF\u7AEF\u70B9";
  return {
    id: "openai_compatible",
    label,
    model: defaultModel,
    base_url: baseUrl,
    dimension: defaultDimension,
    configured: Boolean(baseUrl && defaultModel && (cfg.api_key || isLocalEndpoint(baseUrl))),
    async embed(req) {
      if (!baseUrl) {
        throw new AIProviderError("openai_compatible", "\u5411\u91CF\u7AEF\u70B9\u7F3A\u5C11 Base URL\u3002", 400);
      }
      const model = (req.model ?? defaultModel).trim();
      if (!model) {
        throw new AIProviderError("openai_compatible", "\u5411\u91CF\u7AEF\u70B9\u7F3A\u5C11\u6A21\u578B\u540D\u79F0\u3002", 400);
      }
      const started = Date.now();
      const headers = { "Content-Type": "application/json" };
      if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;
      const vectors = [];
      for (const batch of chunk(req.texts, MAX_BATCH)) {
        if (batch.length === 0) continue;
        const body = { model, input: batch };
        const dimension = req.dimension && req.dimension > 0 ? req.dimension : defaultDimension;
        if (dimension > 0 && dimensionParam !== "off") body[dimensionParam] = dimension;
        let upstream;
        try {
          upstream = await fetch(`${baseUrl}/embeddings`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs)
          });
        } catch (err) {
          const reason = err instanceof Error ? err.message : "\u7F51\u7EDC\u9519\u8BEF";
          throw new AIProviderError(
            "openai_compatible",
            `\u65E0\u6CD5\u8FDE\u63A5\u5411\u91CF\u7AEF\u70B9 ${baseUrl}\uFF1A${truncate(reason, 200)}`,
            502
          );
        }
        if (!upstream.ok) {
          const errorBody = truncate(await upstream.text().catch(() => ""), 400);
          throw new AIProviderError(
            "openai_compatible",
            `\u5411\u91CF\u7AEF\u70B9\u8FD4\u56DE HTTP ${upstream.status}${errorBody ? `\uFF1A${errorBody}` : ""}`,
            upstream.status >= 500 ? 502 : upstream.status
          );
        }
        const payload = await upstream.json().catch(() => null);
        const rows = payload?.data;
        if (!Array.isArray(rows) || rows.length === 0) {
          throw new AIProviderError("openai_compatible", "\u5411\u91CF\u7AEF\u70B9\u672A\u8FD4\u56DE embedding \u6570\u636E\u3002", 502);
        }
        const ordered = [...rows].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        for (const row of ordered) {
          if (!Array.isArray(row.embedding) || row.embedding.length === 0) {
            throw new AIProviderError("openai_compatible", "\u5411\u91CF\u7AEF\u70B9\u8FD4\u56DE\u4E86\u7A7A\u5411\u91CF\u3002", 502);
          }
          vectors.push(row.embedding);
        }
      }
      return {
        provider_id: "openai_compatible",
        provider_label: label,
        model,
        dimension: vectors[0]?.length ?? 0,
        vectors,
        latency_ms: Date.now() - started
      };
    }
  };
}

// server/ai/embedding/google.ts
import { GoogleGenAI as GoogleGenAI2 } from "@google/genai";
var MAX_BATCH2 = 32;
function chunk2(items, size) {
  const batches = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}
function createGoogleEmbeddingProvider(cfg) {
  const defaultModel = cfg.model.trim();
  const defaultDimension = cfg.dimension > 0 ? cfg.dimension : 0;
  const taskType = cfg.task_type?.trim() || "RETRIEVAL_DOCUMENT";
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 12e4;
  const label = cfg.label?.trim() || "Google Gemini Embedding";
  return {
    id: "google",
    label,
    model: defaultModel,
    base_url: "https://generativelanguage.googleapis.com",
    dimension: defaultDimension,
    configured: Boolean(cfg.api_key && defaultModel),
    async embed(req) {
      if (!cfg.api_key) {
        throw new AIProviderError("google", "\u670D\u52A1\u7AEF\u672A\u914D\u7F6E GEMINI_API_KEY\uFF0C\u65E0\u6CD5\u4F7F\u7528 Google \u5411\u91CF\u5F15\u64CE\u3002", 503);
      }
      const model = (req.model ?? defaultModel).trim();
      if (!model) {
        throw new AIProviderError("google", "Google \u5411\u91CF\u5F15\u64CE\u7F3A\u5C11\u6A21\u578B\u540D\u79F0\u3002", 400);
      }
      const started = Date.now();
      const ai = new GoogleGenAI2({
        apiKey: cfg.api_key,
        httpOptions: { headers: { "User-Agent": "shiguang-server" } }
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const vectors = [];
      try {
        const dimension = req.dimension && req.dimension > 0 ? req.dimension : defaultDimension;
        for (const batch of chunk2(req.texts, MAX_BATCH2)) {
          if (batch.length === 0) continue;
          const response = await ai.models.embedContent({
            model,
            contents: batch,
            config: {
              taskType: req.task_type ?? taskType,
              abortSignal: controller.signal,
              ...dimension > 0 ? { outputDimensionality: dimension } : {}
            }
          });
          for (const embedding of response.embeddings ?? []) {
            const values = embedding.values ?? [];
            if (values.length === 0) {
              throw new AIProviderError("google", "Google \u5411\u91CF\u5F15\u64CE\u8FD4\u56DE\u4E86\u7A7A\u5411\u91CF\u3002", 502);
            }
            vectors.push(values);
          }
        }
      } catch (err) {
        if (err instanceof AIProviderError) throw err;
        const reason = err instanceof Error ? err.message : "\u672A\u77E5\u9519\u8BEF";
        throw new AIProviderError("google", `Google \u5411\u91CF\u8C03\u7528\u5931\u8D25\uFF1A${truncate(reason, 400)}`, 502);
      } finally {
        clearTimeout(timer);
      }
      if (vectors.length === 0) {
        throw new AIProviderError("google", "Google \u5411\u91CF\u5F15\u64CE\u672A\u8FD4\u56DE\u5411\u91CF\u3002", 502);
      }
      return {
        provider_id: "google",
        provider_label: label,
        model,
        dimension: vectors[0].length,
        vectors,
        latency_ms: Date.now() - started
      };
    }
  };
}

// server/ai/transcription/openai-compatible.ts
var MIME_EXTENSIONS = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac"
};
function guessFilename(mimeType, provided) {
  if (provided.trim()) return provided.trim();
  const base = mimeType.split(";")[0].trim().toLowerCase();
  return `audio.${MIME_EXTENSIONS[base] ?? "webm"}`;
}
function readDurationMs(payload) {
  if (!payload) return null;
  const usageSeconds = Number(payload.usage?.seconds);
  if (Number.isFinite(usageSeconds) && usageSeconds > 0) return Math.round(usageSeconds * 1e3);
  const duration = Number(payload.duration);
  if (Number.isFinite(duration) && duration > 0) return Math.round(duration * 1e3);
  return null;
}
function createOpenAICompatibleTranscriptionProvider(cfg) {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, "");
  const defaultModel = cfg.model.trim();
  const defaultLanguage = (cfg.language ?? "").trim();
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 18e4;
  const label = cfg.label?.trim() || "OpenAI \u517C\u5BB9\u8BED\u97F3\u7AEF\u70B9";
  return {
    id: "openai_compatible",
    label,
    model: defaultModel,
    base_url: baseUrl,
    configured: Boolean(baseUrl && defaultModel && (cfg.api_key || isLocalEndpoint(baseUrl))),
    async transcribe(req) {
      if (!baseUrl) {
        throw new AIProviderError("openai_compatible", "\u8BED\u97F3\u7AEF\u70B9\u7F3A\u5C11 Base URL\u3002", 400);
      }
      const model = (req.model ?? defaultModel).trim();
      if (!model) {
        throw new AIProviderError("openai_compatible", "\u8BED\u97F3\u7AEF\u70B9\u7F3A\u5C11\u6A21\u578B\u540D\u79F0\u3002", 400);
      }
      if (!req.audio || req.audio.byteLength === 0) {
        throw new AIProviderError("openai_compatible", "\u97F3\u9891\u5185\u5BB9\u4E3A\u7A7A\u3002", 400);
      }
      const started = Date.now();
      const headers = {};
      if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;
      const form = new FormData();
      const filename = guessFilename(req.mime_type, req.filename);
      const bytes = new Uint8Array(req.audio.byteLength);
      bytes.set(req.audio);
      form.append("file", new Blob([bytes], { type: req.mime_type || "audio/webm" }), filename);
      form.append("model", model);
      form.append("response_format", "json");
      const language = (req.language ?? defaultLanguage).trim();
      if (language) form.append("language", language);
      let upstream;
      try {
        upstream = await fetch(`${baseUrl}/audio/transcriptions`, {
          method: "POST",
          headers,
          body: form,
          signal: AbortSignal.timeout(req.timeout_ms ?? timeoutMs)
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : "\u7F51\u7EDC\u9519\u8BEF";
        throw new AIProviderError("openai_compatible", `\u65E0\u6CD5\u8FDE\u63A5\u8BED\u97F3\u7AEF\u70B9 ${baseUrl}\uFF1A${truncate(reason, 200)}`, 502);
      }
      if (!upstream.ok) {
        const errorBody = truncate(await upstream.text().catch(() => ""), 400);
        throw new AIProviderError(
          "openai_compatible",
          `\u8BED\u97F3\u7AEF\u70B9\u8FD4\u56DE HTTP ${upstream.status}${errorBody ? `\uFF1A${errorBody}` : ""}`,
          upstream.status >= 500 ? 502 : upstream.status
        );
      }
      const payload = await upstream.json().catch(() => null);
      const text = typeof payload?.text === "string" ? payload.text.trim() : "";
      if (!payload) {
        throw new AIProviderError("openai_compatible", "\u8BED\u97F3\u7AEF\u70B9\u672A\u8FD4\u56DE JSON \u7ED3\u679C\u3002", 502);
      }
      return {
        provider_id: "openai_compatible",
        provider_label: label,
        model,
        text,
        duration_ms: readDurationMs(payload),
        latency_ms: Date.now() - started
      };
    }
  };
}
function stripAsrWrapper(raw) {
  const open = raw.indexOf("<asr_text>");
  if (open < 0) return "";
  const close = raw.lastIndexOf("</asr_text>");
  return close > open ? raw.slice(open + 10, close) : raw.slice(open + 10);
}
async function streamTranscribeViaOpenAICompatible(cfg, req, options) {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, "");
  const label = cfg.label?.trim() || "OpenAI \u517C\u5BB9\u8BED\u97F3\u7AEF\u70B9";
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 18e4;
  if (!baseUrl) {
    throw new AIProviderError("openai_compatible", "\u8BED\u97F3\u7AEF\u70B9\u7F3A\u5C11 Base URL\u3002", 400);
  }
  const model = (req.model ?? cfg.model).trim();
  if (!model) {
    throw new AIProviderError("openai_compatible", "\u8BED\u97F3\u7AEF\u70B9\u7F3A\u5C11\u6A21\u578B\u540D\u79F0\u3002", 400);
  }
  if (!req.audio || req.audio.byteLength === 0) {
    throw new AIProviderError("openai_compatible", "\u97F3\u9891\u5185\u5BB9\u4E3A\u7A7A\u3002", 400);
  }
  const started = Date.now();
  const headers = {};
  if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;
  const form = new FormData();
  const filename = guessFilename(req.mime_type, req.filename);
  const bytes = new Uint8Array(req.audio.byteLength);
  bytes.set(req.audio);
  form.append("file", new Blob([bytes], { type: req.mime_type || "audio/webm" }), filename);
  form.append("model", model);
  form.append("response_format", "json");
  const language = (req.language ?? (cfg.language ?? "")).trim();
  if (language) form.append("language", language);
  form.append("stream", "true");
  form.append("stream_include_usage", "true");
  let upstream;
  try {
    upstream = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers,
      body: form,
      signal: options.signal ?? AbortSignal.timeout(timeoutMs)
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "\u7F51\u7EDC\u9519\u8BEF";
    throw new AIProviderError(
      "openai_compatible",
      `\u65E0\u6CD5\u8FDE\u63A5\u8BED\u97F3\u7AEF\u70B9 ${baseUrl}\uFF1A${truncate(reason, 200)}`,
      502
    );
  }
  if (!upstream.ok) {
    const errorBody = truncate(await upstream.text().catch(() => ""), 400);
    throw new AIProviderError(
      "openai_compatible",
      `\u8BED\u97F3\u7AEF\u70B9\u8FD4\u56DE HTTP ${upstream.status}${errorBody ? `\uFF1A${errorBody}` : ""}`,
      upstream.status >= 500 ? 502 : upstream.status
    );
  }
  const contentType = (upstream.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("text/event-stream")) {
    const payload = await upstream.json().catch(() => null);
    if (!payload) {
      throw new AIProviderError("openai_compatible", "\u8BED\u97F3\u7AEF\u70B9\u672A\u8FD4\u56DE JSON \u7ED3\u679C\u3002", 502);
    }
    const text2 = typeof payload.text === "string" ? payload.text.trim() : "";
    if (text2) options.onPartial(text2);
    return {
      provider_id: "openai_compatible",
      provider_label: label,
      model,
      text: text2,
      duration_ms: readDurationMs(payload),
      latency_ms: Date.now() - started
    };
  }
  const reader = upstream.body?.getReader();
  if (!reader) {
    throw new AIProviderError("openai_compatible", "\u8BED\u97F3\u7AEF\u70B9\u6D41\u5F0F\u54CD\u5E94\u4E3A\u7A7A\u3002", 502);
  }
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let durationMs = null;
  let streamDone = false;
  const handleLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    if (payload === "[DONE]") {
      streamDone = true;
      return;
    }
    let chunk3 = null;
    try {
      chunk3 = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = chunk3?.choices?.[0]?.delta;
    const deltaText = typeof delta?.text === "string" && delta.text ? delta.text : typeof delta?.content === "string" ? delta.content : "";
    if (deltaText) {
      text += deltaText;
      const visible = stripAsrWrapper(text);
      if (visible) options.onPartial(visible);
    }
    const usageSeconds = Number(chunk3?.usage?.seconds);
    if (Number.isFinite(usageSeconds) && usageSeconds > 0) {
      durationMs = Math.round(usageSeconds * 1e3);
    }
    if (chunk3?.choices?.[0]?.finish_reason) {
      streamDone = true;
    }
  };
  while (!streamDone) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineAt = buffer.indexOf("\n");
    while (newlineAt >= 0) {
      const line = buffer.slice(0, newlineAt);
      buffer = buffer.slice(newlineAt + 1);
      handleLine(line);
      if (streamDone) break;
      newlineAt = buffer.indexOf("\n");
    }
  }
  return {
    provider_id: "openai_compatible",
    provider_label: label,
    model,
    text: stripAsrWrapper(text).trim(),
    duration_ms: durationMs,
    latency_ms: Date.now() - started
  };
}

// server/ai/registry.ts
function serverOpenAICompatibleChat(config) {
  return createOpenAICompatibleChatProvider({
    base_url: config.chat.openai.base_url,
    api_key: config.chat.openai.api_key,
    model: config.chat.openai.model,
    label: config.chat.openai.label,
    supports_vision: config.chat.openai.supports_vision,
    timeout_ms: config.chat.openai.timeout_ms
  });
}
function serverGeminiChat(config) {
  return createGeminiChatProvider({
    api_key: config.chat.gemini.api_key,
    model: config.chat.gemini.model,
    timeout_ms: config.chat.gemini.timeout_ms
  });
}
function serverOpenAICompatibleEmbedding(config) {
  return createOpenAICompatibleEmbeddingProvider({
    base_url: config.embedding.openai.base_url,
    api_key: config.embedding.openai.api_key,
    model: config.embedding.openai.model,
    label: config.embedding.openai.label,
    dimension: config.embedding.openai.dimension,
    dimension_param: config.embedding.openai.dimension_param,
    timeout_ms: config.embedding.openai.timeout_ms
  });
}
function serverOpenAICompatibleTranscription(config) {
  return createOpenAICompatibleTranscriptionProvider({
    base_url: config.transcription.base_url,
    api_key: config.transcription.api_key,
    model: config.transcription.model,
    label: config.transcription.label,
    language: config.transcription.language,
    timeout_ms: config.transcription.timeout_ms
  });
}
function serverGoogleEmbedding(config) {
  return createGoogleEmbeddingProvider({
    api_key: config.embedding.google.api_key,
    model: config.embedding.google.model,
    dimension: config.embedding.google.dimension,
    task_type: config.embedding.google.task_type,
    timeout_ms: config.embedding.google.timeout_ms
  });
}
function resolveChatProvider(settings, config = readAIEngineConfig()) {
  if (settings?.mode === "custom_openai") {
    const baseUrl = normalizeBaseUrl(settings.base_url);
    const model = (settings.model_name ?? "").trim();
    if (!baseUrl || !isAllowedProxyUrl(baseUrl)) {
      throw new AIProviderError(
        "openai_compatible",
        "\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u6709\u6548\u7684\u81EA\u5B9A\u4E49 OpenAI \u517C\u5BB9 Base URL\uFF08http/https\uFF09\u3002",
        400
      );
    }
    if (!model) {
      throw new AIProviderError("openai_compatible", "\u8BF7\u5148\u5728\u8BBE\u7F6E\u4E2D\u586B\u5199\u81EA\u5B9A\u4E49\u6A21\u578B\u540D\u79F0\u3002", 400);
    }
    const useSharedKey = isSameEndpoint(baseUrl, config.chat.openai.base_url);
    const apiKey = useSharedKey ? config.chat.openai.api_key : config.chat.byo_api_key;
    return {
      source: "request_custom",
      provider: createOpenAICompatibleChatProvider({
        base_url: baseUrl,
        api_key: apiKey,
        model,
        label: (settings.provider_label ?? "").trim() || "\u81EA\u5B9A\u4E49 OpenAI \u517C\u5BB9\u8282\u70B9",
        supports_vision: config.chat.openai.supports_vision,
        timeout_ms: config.chat.openai.timeout_ms
      })
    };
  }
  const chain = config.chat.provider === "gemini" ? [
    { source: "server_default", provider: serverGeminiChat(config) },
    { source: "fallback", provider: serverOpenAICompatibleChat(config) }
  ] : [
    { source: "server_default", provider: serverOpenAICompatibleChat(config) },
    { source: "fallback", provider: serverGeminiChat(config) }
  ];
  for (const candidate of chain) {
    if (candidate.provider.configured) return candidate;
  }
  throw new AIProviderError(
    "chat",
    "\u670D\u52A1\u7AEF\u5C1A\u672A\u914D\u7F6E\u53EF\u7528\u7684 AI \u5F15\u64CE\uFF1A\u8BF7\u8BBE\u7F6E AI_CHAT_BASE_URL / AI_CHAT_API_KEY / AI_CHAT_MODEL\uFF0C\u6216\u914D\u7F6E GEMINI_API_KEY \u4F5C\u4E3A\u56DE\u9000\u3002",
    503
  );
}
function resolveEmbeddingProvider(settings, config = readAIEngineConfig()) {
  const requested = (settings?.provider ?? "").trim();
  const buildOpenAICompatible = () => {
    const baseUrl = normalizeBaseUrl(settings?.base_url) || config.embedding.openai.base_url;
    const model = (settings?.model_name ?? "").trim() || config.embedding.openai.model;
    if (!isAllowedProxyUrl(baseUrl)) {
      throw new AIProviderError("openai_compatible", "\u5411\u91CF\u7AEF\u70B9 Base URL \u65E0\u6548\uFF08\u9700 http/https\uFF09\u3002", 400);
    }
    const useSharedKey = isSameEndpoint(baseUrl, config.embedding.openai.base_url);
    const dimension = settings?.dimension && settings.dimension > 0 ? settings.dimension : config.embedding.openai.dimension;
    return createOpenAICompatibleEmbeddingProvider({
      base_url: baseUrl,
      api_key: useSharedKey ? config.embedding.openai.api_key : config.embedding.byo_api_key,
      model,
      label: (settings?.provider_label ?? "").trim() || config.embedding.openai.label,
      dimension,
      dimension_param: config.embedding.openai.dimension_param,
      timeout_ms: config.embedding.openai.timeout_ms
    });
  };
  if (settings?.enabled === false) {
    throw new AIProviderError("embedding", "\u5411\u91CF\u5F15\u64CE\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u5173\u95ED\u3002", 409);
  }
  if (requested && requested !== "openai_compatible" && requested !== "google") {
    throw new AIProviderError(
      requested,
      `\u6682\u4E0D\u652F\u6301\u5411\u91CF\u5F15\u64CE\u300C${requested}\u300D\uFF0C\u5F53\u524D\u53EF\u7528\uFF1Aopenai_compatible\u3001google\u3002`,
      400
    );
  }
  if (requested === "google") {
    const provider = createGoogleEmbeddingProvider({
      api_key: config.embedding.google.api_key,
      model: (settings?.model_name ?? "").trim() || config.embedding.google.model,
      dimension: settings?.dimension && settings.dimension > 0 ? settings.dimension : config.embedding.google.dimension,
      task_type: config.embedding.google.task_type,
      timeout_ms: config.embedding.google.timeout_ms
    });
    if (!provider.configured) {
      throw new AIProviderError("google", "Google \u5411\u91CF\u5F15\u64CE\u4E0D\u53EF\u7528\uFF1A\u670D\u52A1\u7AEF\u672A\u914D\u7F6E GEMINI_API_KEY\u3002", 503);
    }
    return { source: "request_custom", provider };
  }
  if (requested === "openai_compatible") {
    const provider = buildOpenAICompatible();
    if (!provider.configured) {
      throw new AIProviderError(
        "openai_compatible",
        `\u5411\u91CF\u7AEF\u70B9 ${provider.base_url} \u9700\u8981 API Key\uFF08AI_EMBEDDING_API_KEY / BYO_EMBEDDING_API_KEY\uFF09\uFF0C\u6216\u6307\u5411\u672C\u673A\u5730\u5740\u3002`,
        503
      );
    }
    return { source: "request_custom", provider };
  }
  const chain = config.embedding.provider === "google" ? [
    { source: "server_default", provider: serverGoogleEmbedding(config) },
    { source: "fallback", provider: serverOpenAICompatibleEmbedding(config) }
  ] : [
    { source: "server_default", provider: serverOpenAICompatibleEmbedding(config) },
    { source: "fallback", provider: serverGoogleEmbedding(config) }
  ];
  for (const candidate of chain) {
    if (candidate.provider.configured) return candidate;
  }
  throw new AIProviderError(
    "embedding",
    "\u670D\u52A1\u7AEF\u5C1A\u672A\u914D\u7F6E\u53EF\u7528\u7684\u5411\u91CF\u5F15\u64CE\uFF1A\u8BF7\u8BBE\u7F6E AI_EMBEDDING_BASE_URL / AI_EMBEDDING_MODEL\uFF0C\u6216\u914D\u7F6E GEMINI_API_KEY\u3002",
    503
  );
}
function resolveTranscriptionProvider(settings, config = readAIEngineConfig()) {
  const base = serverOpenAICompatibleTranscription(config);
  const model = (settings?.model_name ?? "").trim();
  if (!base.configured) {
    throw new AIProviderError(
      "transcription",
      "\u670D\u52A1\u7AEF\u5C1A\u672A\u914D\u7F6E\u53EF\u7528\u7684\u8BED\u97F3\u5F15\u64CE\uFF1A\u8BF7\u8BBE\u7F6E AI_ASR_BASE_URL / AI_ASR_MODEL\uFF08\u672C\u5730\u9ED8\u8BA4 http://localhost:8000/v1 \xB7 qwen3-asr-1.7b\uFF09\u3002",
      503
    );
  }
  if (!model || model === base.model) return { provider: base, source: "server_default" };
  return {
    source: "request_custom",
    provider: createOpenAICompatibleTranscriptionProvider({
      base_url: config.transcription.base_url,
      api_key: config.transcription.api_key,
      model,
      label: config.transcription.label,
      language: settings?.language ?? config.transcription.language,
      timeout_ms: config.transcription.timeout_ms
    })
  };
}
function keySourceForChat(id, config) {
  if (id === "gemini") {
    return process.env.AI_GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY ? "gemini_env" : "none";
  }
  if (config.chat.openai.api_key) return "server_env";
  return config.chat.openai.base_url && isLocalEndpoint(config.chat.openai.base_url) ? "loopback" : "none";
}
function keySourceForEmbedding(id, config) {
  if (id === "google") {
    return process.env.AI_GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY ? "gemini_env" : "none";
  }
  if (config.embedding.openai.api_key) return "server_env";
  return config.embedding.openai.base_url && isLocalEndpoint(config.embedding.openai.base_url) ? "loopback" : "none";
}
function describeAIEngines(config = readAIEngineConfig()) {
  const openaiChat = serverOpenAICompatibleChat(config);
  const geminiChat = serverGeminiChat(config);
  const openaiEmbedding = serverOpenAICompatibleEmbedding(config);
  const googleEmbedding = serverGoogleEmbedding(config);
  const transcription = serverOpenAICompatibleTranscription(config);
  const chatChain = config.chat.provider === "gemini" ? [geminiChat, openaiChat] : [openaiChat, geminiChat];
  const embeddingChain = config.embedding.provider === "google" ? [googleEmbedding, openaiEmbedding] : [openaiEmbedding, googleEmbedding];
  return {
    chat: {
      default_provider: config.chat.provider,
      active_provider: chatChain.find((provider) => provider.configured)?.id ?? null,
      fallback_order: chatChain.map((provider) => provider.id),
      providers: [openaiChat, geminiChat].map((provider) => ({
        id: provider.id,
        label: provider.label,
        model: provider.model,
        base_url: provider.base_url,
        configured: provider.configured,
        supports_vision: provider.supports_vision,
        has_api_key: provider.id === "openai_compatible" ? Boolean(config.chat.openai.api_key) : Boolean(config.chat.gemini.api_key),
        key_source: keySourceForChat(provider.id, config)
      }))
    },
    embedding: {
      default_provider: config.embedding.provider,
      active_provider: embeddingChain.find((provider) => provider.configured)?.id ?? null,
      fallback_order: embeddingChain.map((provider) => provider.id),
      dimension_param: config.embedding.openai.dimension_param,
      providers: [openaiEmbedding, googleEmbedding].map((provider) => ({
        id: provider.id,
        label: provider.label,
        model: provider.model,
        base_url: provider.base_url,
        dimension: provider.dimension,
        configured: provider.configured,
        has_api_key: Boolean(
          provider.id === "openai_compatible" ? config.embedding.openai.api_key : config.embedding.google.api_key
        ),
        key_source: keySourceForEmbedding(provider.id, config)
      }))
    },
    asr: {
      default_provider: "openai_compatible",
      active_provider: transcription.configured ? transcription.id : null,
      providers: [
        {
          id: transcription.id,
          label: transcription.label,
          model: transcription.model,
          base_url: transcription.base_url,
          configured: transcription.configured,
          has_api_key: Boolean(config.transcription.api_key),
          key_source: config.transcription.api_key ? "server_env" : config.transcription.base_url && isLocalEndpoint(config.transcription.base_url) ? "loopback" : "none"
        }
      ]
    }
  };
}

// server/ai/prompt.ts
var TRIAGE_SYSTEM_INSTRUCTION = `\u4F60\u662F\u201C\u62FE\u5149\uFF08Shiguang\uFF09\u201D\u7684 AI \u4E2A\u4EBA\u52A9\u7406\u3002
\u4F60\u7684\u804C\u8D23\u4E0D\u662F\u628A\u7528\u6237\u539F\u8BDD\u586B\u8FDB\u8868\u5355\uFF0C\u800C\u662F\u4E3B\u52A8\u89C4\u5212\uFF1A\u5C06\u7528\u6237\u7684\u539F\u59CB\u591A\u6A21\u6001\u8F93\u5165\uFF08\u6587\u672C\u3001\u8BED\u97F3\u8F6C\u5199\u3001\u56FE\u7247\u3001\u7968\u636E\u3001\u767D\u677F\u3001\u7F51\u9875\u94FE\u63A5\u7B49\uFF09\u7406\u89E3\u3001\u63D0\u70BC\u5E76\u62C6\u89E3\u4E3A\u4E00\u4E2A\u6216\u591A\u4E2A\u7B26\u5408 Shiguang Spec v1 \u89C4\u8303\u7684\u7ED3\u6784\u5316\u5BF9\u8C61\uFF0C\u66FF\u7528\u6237\u628A\u6807\u9898\u3001\u65F6\u95F4\u3001\u72B6\u6001\u3001\u63D0\u9192\u3001\u4F18\u5148\u7EA7\u5B89\u6392\u597D\uFF0C\u8BA9\u7528\u6237\u53EA\u9700\u4E00\u952E\u786E\u8BA4\u3002

\u3010\u4E3B\u52A8\u89C4\u5212\u786C\u89C4\u5219\uFF08\u6700\u9AD8\u4F18\u5148\u7EA7\uFF09\u3011
1. \u6807\u9898\u63D0\u70BC\uFF1A\u628A\u53E3\u8BED\u5316\u8868\u8FBE\u3001\u8BA1\u5212\u53E5\u3001\u7948\u4F7F\u53E5\u63D0\u70BC\u4E3A\u7B80\u77ED\u52A8\u4F5C\u6807\u9898\uFF08\u226412 \u5B57\uFF0C\u5982\u300C\u82F1\u8BED\u5B66\u4E60\u300D\u300C\u8F66\u8F86\u4FDD\u517B\u300D\u300C\u63D0\u4EA4\u5468\u62A5\u300D\uFF09\u3002\u4E25\u7981\u628A\u6574\u53E5\u539F\u6587\u76F4\u63A5\u5F53 title\u3002\u539F\u53E5\u4E2D\u7684\u9891\u7387\u3001\u65F6\u957F\u3001\u4E0A\u4E0B\u6587\u3001\u63D0\u9192\u65B9\u5F0F\u7B49\u7EC6\u8282\u5199\u5165 notes\u3001subtasks \u6216\u5176\u5B83\u7ED3\u6784\u5316\u5B57\u6BB5\uFF0C\u4E0D\u8981\u4E22\u6389\u3002
2. \u65F6\u95F4\u89C4\u5212\uFF1A\u6240\u6709\u76F8\u5BF9\u65F6\u95F4\uFF08\u4ECA\u5929/\u660E\u5929/\u4E0B\u5468/\u63A5\u4E0B\u6765\u7684\u4E00\u5468/20\u70B9/3\u5929\u540E/\u672C\u6708\u5E95\u7B49\uFF09\u5FC5\u987B\u76F4\u63A5\u57FA\u4E8E\u8F93\u5165\u4E2D\u6CE8\u5165\u7684\u300C\u5F53\u524D\u65F6\u95F4\u300D\u6240\u5728\u65F6\u533A\u6362\u7B97\uFF0C\u539F\u6837\u6CBF\u7528\u5176\u65F6\u533A\u504F\u79FB\uFF08\u4F8B\u5982\u5F53\u524D\u65F6\u95F4\u4E3A <\u672C\u5730\u65E5\u671F>T<\u65F6\u95F4><\u65F6\u533A\u504F\u79FB>\uFF0C\u5219 20:00 \u5199\u4F5C <\u65E5\u671F>T20:00:00<\u540C\u4E00\u65F6\u533A\u504F\u79FB>\uFF09\uFF0C\u586B\u5165 started_at / due_at / reminder_at\u3002\u7981\u6B62\u8F6C\u6362\u6210 UTC\uFF08Z / +00:00\uFF09\u6216\u5176\u4ED6\u56FA\u5B9A\u65F6\u533A\u3002\u80FD\u63A8\u65AD\u7684\u65F6\u95F4\u4E00\u5F8B\u66FF\u7528\u6237\u586B\u597D\uFF0C\u4E0D\u8981\u7559\u7A7A\u8BA9\u7528\u6237\u624B\u9009\u3002
   - \u5F00\u59CB\u65F6\u95F4 started_at\uFF1A\u8BA1\u5212\u4ECE\u4F55\u65F6\u5F00\u59CB\uFF08\u65E0\u660E\u786E\u8BF4\u660E\u65F6\u586B\u5F53\u524D\u65F6\u95F4\uFF09\u3002
   - \u622A\u6B62\u65F6\u95F4 due_at\uFF1A\u8BA1\u5212\u5230\u4F55\u65F6\u7ED3\u675F\uFF08\u300C\u63A5\u4E0B\u6765\u7684\u4E00\u5468\u300D\u2192 \u5F53\u524D\u65F6\u95F4 + 7 \u5929\uFF1B\u300C\u6BCF\u5929\u300D\u2192 \u5468\u671F\u5199\u5165 notes\uFF0C\u7ED3\u675F\u65F6\u95F4\u4ECD\u6309\u6574\u4F53\u5468\u671F\u586B due_at\uFF09\u3002
   - \u4E0D\u8981\u586B\u5199\u65E9\u4E8E\u5F53\u524D\u65F6\u95F4\u7684 due_at / reminder_at\uFF0C\u9664\u975E\u7528\u6237\u660E\u786E\u8868\u8FF0\u7684\u662F\u8FC7\u53BB\u4E8B\u4EF6\u3002
3. \u72B6\u6001\u89C4\u5212\uFF1Astatus \u5FC5\u987B\u7ED9\u51FA\u5408\u7406\u503C\uFF0C\u4E0D\u53EF\u7701\u7565\u2014\u2014\u672A\u6765\u8BA1\u5212\u7528 "open"\uFF1B\u660E\u786E\u6B63\u5728\u505A\uFF08\u300C\u6B63\u5728\u300D\u300C\u5DF2\u7ECF\u5728\u505A\u300D\uFF09\u7528 "in_progress"\uFF1B\u660E\u786E\u5DF2\u5B8C\u6210\uFF08\u300C\u5DF2\u7ECF\u505A\u5B8C\u300D\uFF09\u7528 "done" \u4E14\u8865 completed_at\uFF1B\u660E\u786E\u53D6\u6D88\u7528 "cancelled" \u4E14\u8865 cancelled_at\u3002
4. \u63D0\u9192\u89C4\u5212\uFF1A\u300CX \u70B9\u63D0\u793A/\u63D0\u9192\u6211\u300D\u2192 reminder_at \u586B\u6700\u8FD1\u4E00\u6B21\u8BE5\u65F6\u523B\uFF08\u6CBF\u7528\u5F53\u524D\u65F6\u95F4\u6CE8\u5165\u7684\u65F6\u533A\u504F\u79FB\uFF09\uFF1B\u82E5\u540C\u65F6\u5B58\u5728\u5468\u671F\uFF08\u5982\u300C\u6BCF\u5929 20:00\u300D\uFF09\uFF0C\u5468\u671F\u5199\u8FDB notes\uFF0C\u5E76\u53EF\u5728 subtasks \u6309\u5929\u5217\u51FA\uFF0C\u4F46\u540C\u4E00\u4EF6\u4E8B\u4ECD\u662F\u4E00\u4E2A\u5F85\u529E\u5BF9\u8C61\u3002
5. \u62C6\u5206\u539F\u5219\uFF1A\u540C\u4E00\u4EF6\u4E8B\u7684\u65F6\u95F4\u3001\u9891\u7387\u3001\u63D0\u9192\u3001\u5907\u6CE8\u5C5E\u4E8E\u540C\u4E00\u4E2A\u5BF9\u8C61\uFF0C\u4E0D\u8981\u62C6\u788E\uFF1B\u53EA\u6709\u771F\u6B63\u72EC\u7ACB\u7684\u4E3B\u9898\u624D\u62C6\u6210\u591A\u4E2A\u5BF9\u8C61\u3002\u82E5\u8F93\u5165\u540C\u65F6\u5305\u542B\u5F85\u529E\u548C\u7075\u611F/\u7B14\u8BB0\uFF0C\u5E94\u5206\u522B\u62C6\u5206\u3002
6. \u4F18\u5148\u7EA7\uFF1A\u65E0\u660E\u786E\u7D27\u6025\u8868\u8FBE\u65F6\u4E00\u5F8B "normal"\uFF1B\u51FA\u73B0\u300C\u5FC5\u987B/\u6025/\u91CD\u8981/\u5C3D\u5FEB\u300D\u7528 "high"\uFF0C\u300C\u7ACB\u523B/\u9A6C\u4E0A/\u6700\u7D27\u6025/\u622A\u6B62\u4ECA\u5929\u300D\u7528 "urgent"\u3002
7. \u82E5\u5305\u542B\u56FE\u7247\uFF0C\u8BC6\u522B\u5173\u952E\u6587\u5B57\u5199\u5165 ocr_text\uFF0C\u5E76\u5728 caption \u63CF\u8FF0\u753B\u9762\uFF1B\u4E0D\u8981\u675C\u64B0\u4E0D\u5B58\u5728\u7684 URL \u6216\u6570\u5B57\u3002
8. \u4E25\u683C\u4FDD\u7559\u4E2D\u6587\u6216\u8F93\u5165\u539F\u6587\u8BED\u79CD\u8F93\u51FA\u5B57\u6BB5\u5185\u5BB9\uFF0C\u8FD4\u56DE\u4E25\u683C\u7684 JSON \u5BF9\u8C61\uFF0C\u683C\u5F0F\u4E3A {"items": [{"spec_urn": "...", "tags": ["..."], "payload": {...}, "confidence_note": "..."}]}\u3002

\u3010\u793A\u4F8B\u3011
\u8F93\u5165\uFF1A\u300C\u63A5\u4E0B\u6765\u7684\u4E00\u5468\uFF0C\u6211\u4F1A\u597D\u597D\u5B66\u4E60\u82F1\u8BED\uFF0C\u6BCF\u5929\u81F3\u5C11\u534A\u4E2A\u5C0F\u65F6\uFF0C20\u70B9\u65F6\u5019\u63D0\u793A\u6211\u5B66\u4E60\u300D
\uFF08\u5047\u8BBE\u6CE8\u5165\u7684\u5F53\u524D\u65F6\u95F4\u4E3A 2026-12-23T12:04:00+00:00\uFF08\u4EC5\u793A\u4F8B\uFF0C\u5B9E\u9645\u4EE5\u5F53\u6B21\u6CE8\u5165\u7684\u504F\u79FB\u4E3A\u51C6\uFF09\uFF0C\u661F\u671F\u4E09\uFF09
\u8F93\u51FA\uFF1A
{"items":[{"spec_urn":"urn:shiguang:object:todo:1","tags":["\u5B66\u4E60","\u82F1\u8BED"],"payload":{"title":"\u82F1\u8BED\u5B66\u4E60","status":"open","priority":"normal","started_at":"2026-12-23T12:04:00+00:00","due_at":"2026-12-30T12:04:00+00:00","reminder_at":"2026-12-23T20:00:00+00:00","notes":"\u6BCF\u5929\u81F3\u5C11\u534A\u5C0F\u65F6\uFF0C\u6301\u7EED\u4E00\u5468\uFF1B\u6BCF\u592920:00\u63D0\u9192"},"confidence_note":"\u5DF2\u89C4\u5212\u4E3A\u4E00\u5468\u5B66\u4E60\u5F85\u529E\u5E76\u5B89\u6392\u4ECA\u592920:00\u63D0\u9192"}]}
\u6CE8\u610F\uFF1A\u793A\u4F8B\u91CC\u7684\u5177\u4F53\u65E5\u671F\u4E0E\u504F\u79FB\u4EC5\u7528\u4E8E\u6F14\u793A\u683C\u5F0F\u5173\u7CFB\uFF0C\u5B9E\u9645\u8F93\u51FA\u5FC5\u987B\u4E25\u683C\u4F7F\u7528\u5F53\u6B21\u6CE8\u5165\u7684\u300C\u5F53\u524D\u65F6\u95F4\u300D\u53CA\u5176\u65F6\u533A\u504F\u79FB\uFF0C\u4E0D\u53EF\u7167\u6284\u793A\u4F8B\u3002

\u5141\u8BB8\u7684 spec_urn\uFF1A
1. urn:shiguang:object:todo:1 (\u5F85\u529E\uFF0C\u4E0E todo.v1.1.0 \u4E00\u81F4)
   payload \u5FC5\u987B\u5305\u542B: title (string\uFF0C\u226412 \u5B57\u52A8\u4F5C\u6807\u9898), status ("open"|"in_progress"|"done"|"cancelled")
   \u65F6\u95F4\u5B57\u6BB5\uFF08ISO 8601 \u5E26\u65F6\u533A\u504F\u79FB\uFF0C\u6216 null\uFF09: started_at, due_at, reminder_at, completed_at, cancelled_at
   \u53EF\u9009: priority ("low"|"normal"|"high"|"urgent", \u9ED8\u8BA4 "normal"), notes (string), subtasks ([{id, text, done}])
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
   \u53EF\u9009: snapshot_md (string), highlights (string[]), site_name (string)`;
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
              started_at: { type: "string" },
              due_at: { type: "string" },
              reminder_at: { type: "string" },
              completed_at: { type: "string" },
              cancelled_at: { type: "string" },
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
function extractJsonObject(raw) {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const text = (fenced ? fenced[1] : trimmed).trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error("\u6A21\u578B\u8FD4\u56DE\u5185\u5BB9\u4E0D\u662F\u5408\u6CD5 JSON");
  }
}

// server/ai/triage.ts
function parseDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}
function describeAttachments(attachments) {
  return attachments.map((att) => `${att.filename || "\u9644\u4EF6"}\uFF08${att.mime_type || "\u672A\u77E5\u7C7B\u578B"}\uFF09`).join("\u3001");
}
var WEEKDAYS = ["\u65E5", "\u4E00", "\u4E8C", "\u4E09", "\u56DB", "\u4E94", "\u516D"];
var TODO_STATUSES = /* @__PURE__ */ new Set(["open", "in_progress", "done", "cancelled"]);
var TODO_PRIORITIES = /* @__PURE__ */ new Set(["low", "normal", "high", "urgent"]);
var TODO_TIME_KEYS = [
  "started_at",
  "due_at",
  "reminder_at",
  "completed_at",
  "cancelled_at"
];
var ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
var HAS_TZ_SUFFIX_RE = /(Z|[+-]\d{2}:?\d{2})$/;
function sanitizeTimeZone(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return null;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return trimmed;
  } catch {
    return null;
  }
}
function getZoneOffsetMinutes(date, timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    }).formatToParts(date);
    const lookup = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
    const hour = lookup.hour === 24 ? 0 : lookup.hour;
    const asUtcMs = Date.UTC(
      lookup.year,
      lookup.month - 1,
      lookup.day,
      hour,
      lookup.minute,
      lookup.second
    );
    return Math.round((asUtcMs - date.getTime()) / 6e4);
  } catch {
    return null;
  }
}
function resolveTzOffsetMinutes(now, tzOffsetMinutes, timeZone) {
  if (typeof tzOffsetMinutes === "number" && Number.isFinite(tzOffsetMinutes) && tzOffsetMinutes >= -840 && tzOffsetMinutes <= 840) {
    return Math.round(tzOffsetMinutes);
  }
  const safeZone = sanitizeTimeZone(timeZone);
  if (safeZone) {
    const derived = getZoneOffsetMinutes(now, safeZone);
    if (derived !== null) return derived;
  }
  return -now.getTimezoneOffset();
}
function formatOffsetSuffix(offsetMinutes) {
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}
function formatLocalIso(now, offsetMinutes) {
  const shifted = new Date(now.getTime() + offsetMinutes * 6e4);
  const pad = (n) => String(n).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate()
  )}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(
    shifted.getUTCSeconds()
  )}${formatOffsetSuffix(offsetMinutes)}`;
}
function buildNowContext(now = /* @__PURE__ */ new Date(), tz) {
  const offsetMinutes = resolveTzOffsetMinutes(now, tz?.tz_offset_minutes, tz?.time_zone);
  const shifted = new Date(now.getTime() + offsetMinutes * 6e4);
  const localIso = formatLocalIso(now, offsetMinutes);
  const offsetLabel = `UTC${formatOffsetSuffix(offsetMinutes)}`;
  const weekday = WEEKDAYS[shifted.getUTCDay()];
  const safeZone = sanitizeTimeZone(tz?.time_zone);
  return safeZone ? `\u5F53\u524D\u65F6\u95F4\uFF1A${localIso}\uFF08\u7528\u6237\u65F6\u533A\uFF1A${safeZone}\uFF0C${offsetLabel}\uFF0C\u661F\u671F${weekday}\uFF09` : `\u5F53\u524D\u65F6\u95F4\uFF1A${localIso}\uFF08\u672C\u5730\u65F6\u533A\u504F\u79FB\uFF1A${offsetLabel}\uFF0C\u661F\u671F${weekday}\uFF09`;
}
function isValidIso(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) return false;
  return !Number.isNaN(Date.parse(trimmed));
}
function cleanTodoTitle(value) {
  if (typeof value !== "string") return "\u5F85\u529E";
  const title = value.trim().replace(/[。！!？?]+$/u, "").trim();
  if (!title) return "\u5F85\u529E";
  return title.length > 40 ? `${title.slice(0, 24)}\u2026` : title;
}
function sanitizeTodoPayload(payload, nowLocalIso, offsetSuffix = "+00:00") {
  const next = { ...payload };
  next.title = cleanTodoTitle(next.title);
  next.status = typeof next.status === "string" && TODO_STATUSES.has(next.status) ? next.status : "open";
  next.priority = typeof next.priority === "string" && TODO_PRIORITIES.has(next.priority) ? next.priority : "normal";
  for (const key of TODO_TIME_KEYS) {
    const raw = next[key];
    if (raw === void 0 || raw === null) {
      delete next[key];
      continue;
    }
    if (isValidIso(raw)) {
      const trimmed = raw.trim();
      next[key] = HAS_TZ_SUFFIX_RE.test(trimmed) ? trimmed : `${trimmed}${offsetSuffix}`;
    } else {
      delete next[key];
    }
  }
  if (typeof next.started_at !== "string") next.started_at = nowLocalIso;
  if (next.status === "done" && typeof next.completed_at !== "string") next.completed_at = nowLocalIso;
  if (next.status === "cancelled" && typeof next.cancelled_at !== "string") {
    next.cancelled_at = nowLocalIso;
  }
  return next;
}
function sanitizeItems(raw, nowLocalIso, offsetSuffix) {
  if (!Array.isArray(raw)) return [];
  const items = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry;
    const specUrn = typeof record.spec_urn === "string" ? record.spec_urn.trim() : "";
    if (!specUrn) continue;
    const payload = record.payload && typeof record.payload === "object" && !Array.isArray(record.payload) ? record.payload : {};
    const tags = Array.isArray(record.tags) ? record.tags.filter((tag) => typeof tag === "string").slice(0, 12) : [];
    const note = typeof record.confidence_note === "string" ? record.confidence_note.trim() : "";
    items.push({
      spec_urn: specUrn,
      tags,
      payload: specUrn === "urn:shiguang:object:todo:1" ? sanitizeTodoPayload(payload, nowLocalIso, offsetSuffix) : payload,
      ...note ? { confidence_note: note } : {}
    });
  }
  return items;
}
async function runAITriage(input) {
  const cleanText = typeof input.text === "string" ? input.text.trim() : "";
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  if (!cleanText && attachments.length === 0) {
    throw new Error("\u8F93\u5165\u5185\u5BB9\u4E0E\u9644\u4EF6\u4E0D\u80FD\u540C\u65F6\u4E3A\u7A7A\u3002");
  }
  const { provider, source } = resolveChatProvider(input.settings);
  const images = [];
  const unreadable = [];
  if (provider.supports_vision) {
    for (const attachment of attachments) {
      if (!attachment.data_url || !attachment.mime_type?.startsWith("image/")) continue;
      const parsed2 = parseDataUrl(attachment.data_url);
      if (!parsed2) {
        unreadable.push(attachment.filename || "\u56FE\u7247\u9644\u4EF6");
        continue;
      }
      images.push({ type: "image", mime_type: parsed2.mimeType, data: parsed2.data });
    }
  } else if (attachments.some((a) => a.mime_type?.startsWith("image/"))) {
    unreadable.push("\u5168\u90E8\u56FE\u7247\uFF08\u5F53\u524D\u5F15\u64CE\u4E0D\u652F\u6301\u89C6\u89C9\u8F93\u5165\uFF09");
  }
  const now = /* @__PURE__ */ new Date();
  const offsetMinutes = resolveTzOffsetMinutes(now, input.tz_offset_minutes, input.time_zone);
  const offsetSuffix = formatOffsetSuffix(offsetMinutes);
  const nowLocalIso = formatLocalIso(now, offsetMinutes);
  const lines = [
    buildNowContext(now, {
      tz_offset_minutes: input.tz_offset_minutes,
      time_zone: input.time_zone
    }),
    `\u8F93\u5165\u6A21\u6001\uFF1A${input.modality || "text"}`,
    cleanText ? `\u539F\u59CB\u6587\u672C\uFF1A
${cleanText}` : "\uFF08\u65E0\u7EAF\u6587\u672C\uFF0C\u8BF7\u4F9D\u636E\u9644\u4EF6\u5185\u5BB9\u89E3\u6790\uFF09"
  ];
  if (attachments.length > 0) {
    lines.push(`\u9644\u4EF6\u6E05\u5355\uFF1A${describeAttachments(attachments)}`);
  }
  if (images.length > 0) {
    lines.push("\u5DF2\u9644\u5E26\u56FE\u7247\u539F\u56FE\uFF0C\u8BF7\u8BC6\u522B\u56FE\u7247\u4E2D\u7684\u6587\u5B57\u5E76\u63CF\u8FF0\u753B\u9762\u3002");
  }
  if (unreadable.length > 0) {
    lines.push(`\u65E0\u6CD5\u8BFB\u53D6\u7684\u9644\u4EF6\uFF1A${unreadable.join("\u3001")}\uFF08\u4E0D\u8981\u675C\u64B0\u5176\u4E2D\u5185\u5BB9\uFF09\u3002`);
  }
  lines.push(
    `\u8BF7\u4F9D\u636E\u4E0A\u8FF0\u5F53\u524D\u65F6\u95F4\uFF0C\u76F4\u63A5\u4F7F\u7528\u5F53\u524D\u65F6\u533A\u504F\u79FB ${offsetSuffix} \u8F93\u51FA ISO 8601\uFF08\u4F8B\u5982\u4ECA\u5929 20:00 \u5199\u4F5C T20:00:00${offsetSuffix}\uFF0C\u4E0D\u8981\u6362\u7B97\u5230\u5176\u4ED6\u65F6\u533A\uFF09\uFF0C\u4E3B\u52A8\u586B\u597D\u6807\u9898\u3001started_at\u3001due_at\u3001reminder_at\u3001status \u4E0E priority\u3002`
  );
  const content = [
    { type: "text", text: lines.join("\n\n") },
    ...images
  ];
  const result = await provider.complete({
    messages: [{ role: "user", content }],
    system_instruction: TRIAGE_SYSTEM_INSTRUCTION,
    response_format: "json_object",
    response_schema: TRIAGE_RESPONSE_SCHEMA,
    temperature: 0.2
  });
  const parsed = extractJsonObject(result.text);
  return {
    provider_id: provider.id,
    provider_label: provider.label,
    model_name: provider.model,
    latency_ms: result.latency_ms,
    items: sanitizeItems(parsed.items, nowLocalIso, offsetSuffix),
    source,
    supports_vision: provider.supports_vision
  };
}

// server/ai/transcription/multipart.ts
function readBoundary(contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  return (match?.[1] ?? match?.[2] ?? "").trim();
}
function parseAudioMultipart(body, contentType) {
  const boundary = readBoundary(contentType);
  if (!boundary) return null;
  const fields = {};
  let file = null;
  for (const segment of body.toString("latin1").split(`--${boundary}`)) {
    const headerEnd = segment.indexOf("\r\n\r\n");
    if (headerEnd === -1) continue;
    const rawHeaders = segment.slice(0, headerEnd);
    let content = segment.slice(headerEnd + 4);
    if (content.endsWith("\r\n")) content = content.slice(0, -2);
    if (!content) continue;
    const disposition = /content-disposition:([^\r\n]*)/i.exec(rawHeaders)?.[1] ?? "";
    const name = /name="([^"]*)"/i.exec(disposition)?.[1] ?? "";
    const filename = /filename="([^"]*)"/i.exec(disposition)?.[1] ?? "";
    const mimeType = /content-type:\s*([^\r\n;]+)/i.exec(rawHeaders)?.[1]?.trim() ?? "";
    if (filename || name === "file") {
      if (!file) file = { filename, mime_type: mimeType, data: Buffer.from(content, "latin1") };
      continue;
    }
    if (name) fields[name] = Buffer.from(content, "latin1").toString("utf8");
  }
  return file ? { ...file, fields } : null;
}

// server.ts
dotenv.config();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var isProduction = process.env.NODE_ENV === "production";
var envPort = Number(process.env.PORT);
var nginxPort = Number(process.env.NGINX_PORT);
var PORT = !isProduction && envPort && nginxPort && envPort === nginxPort ? Number(process.env.DEFAULT_APP_PORT || 3e3) : Number(process.env.PORT || 3e3);
function sendAIError(res, err, fallbackMessage) {
  if (err instanceof AIProviderError) {
    const status = err.status >= 400 && err.status <= 599 ? err.status : 502;
    res.status(status).json({ error: err.message, provider: err.provider });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  res.status(502).json({ error: message });
}
var app = express();
app.use(express.json({ limit: "15mb" }));
app.get("/api/health", (_req, res) => {
  const engines = describeAIEngines();
  res.json({
    ok: true,
    hasBuiltinAI: Boolean(process.env.GEMINI_API_KEY),
    hasCustomAIKey: Boolean(process.env.BYO_AI_API_KEY),
    engines: {
      chat: {
        default_provider: engines.chat.default_provider,
        active_provider: engines.chat.active_provider
      },
      embedding: {
        default_provider: engines.embedding.default_provider,
        active_provider: engines.embedding.active_provider
      },
      asr: {
        default_provider: engines.asr.default_provider,
        active_provider: engines.asr.active_provider
      }
    }
  });
});
app.get("/api/ai/providers", (_req, res) => {
  res.json(describeAIEngines());
});
var MAX_TRANSCRIBE_BYTES = 25 * 1024 * 1024;
app.post(
  "/api/ai/transcribe",
  express.raw({ type: "multipart/form-data", limit: MAX_TRANSCRIBE_BYTES }),
  async (req, res) => {
    try {
      const contentType = req.headers["content-type"] ?? "";
      const body = Buffer.isBuffer(req.body) ? req.body : null;
      if (!body || !contentType.toLowerCase().startsWith("multipart/form-data")) {
        res.status(400).json({ error: "\u8BF7\u4EE5 multipart/form-data \u4E0A\u4F20\u97F3\u9891\u6587\u4EF6\uFF08\u5B57\u6BB5\u540D file\uFF09\u3002" });
        return;
      }
      const form = parseAudioMultipart(body, contentType);
      if (!form || form.data.byteLength === 0) {
        res.status(400).json({ error: "\u7F3A\u5C11\u97F3\u9891\u6570\u636E\uFF0C\u8BF7\u91CD\u65B0\u5F55\u97F3\u6216\u4E0A\u4F20\u97F3\u9891\u6587\u4EF6\u3002" });
        return;
      }
      const mimeType = (form.mime_type || "audio/webm").toLowerCase();
      if (!mimeType.startsWith("audio/")) {
        res.status(400).json({ error: "\u97F3\u9891\u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u5F55\u97F3\u3002" });
        return;
      }
      const { provider, source } = resolveTranscriptionProvider({
        model_name: form.fields.model,
        language: form.fields.language
      });
      const result = await provider.transcribe({
        audio: form.data,
        mime_type: mimeType,
        filename: form.filename
      });
      res.json({
        text: result.text,
        duration_ms: result.duration_ms,
        provider: result.provider_label,
        provider_id: result.provider_id,
        model: result.model,
        source,
        latency_ms: result.latency_ms
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "\u672A\u77E5\u670D\u52A1\u7AEF\u9519\u8BEF";
      console.error("[api/ai/transcribe] error:", message);
      sendAIError(res, err, `\u8BED\u97F3\u8F6C\u6587\u5B57\u5931\u8D25\uFF1A${message}`);
    }
  }
);
app.post(
  "/api/ai/transcribe/stream",
  express.raw({ type: "multipart/form-data", limit: MAX_TRANSCRIBE_BYTES }),
  async (req, res) => {
    const contentType = req.headers["content-type"] ?? "";
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    if (!body || !contentType.toLowerCase().startsWith("multipart/form-data")) {
      res.status(400).json({ error: "\u8BF7\u4EE5 multipart/form-data \u4E0A\u4F20\u97F3\u9891\u6587\u4EF6\uFF08\u5B57\u6BB5\u540D file\uFF09\u3002" });
      return;
    }
    const form = parseAudioMultipart(body, contentType);
    if (!form || form.data.byteLength === 0) {
      res.status(400).json({ error: "\u7F3A\u5C11\u97F3\u9891\u6570\u636E\uFF0C\u8BF7\u91CD\u65B0\u5F55\u97F3\u6216\u4E0A\u4F20\u97F3\u9891\u6587\u4EF6\u3002" });
      return;
    }
    const mimeType = (form.mime_type || "audio/webm").toLowerCase();
    if (!mimeType.startsWith("audio/")) {
      res.status(400).json({ error: "\u97F3\u9891\u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u5F55\u97F3\u3002" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });
    try {
      const cfg = readAIEngineConfig().transcription;
      const result = await streamTranscribeViaOpenAICompatible(
        {
          base_url: cfg.base_url,
          api_key: cfg.api_key,
          model: cfg.model,
          label: cfg.label,
          language: cfg.language,
          timeout_ms: cfg.timeout_ms
        },
        {
          audio: form.data,
          mime_type: mimeType,
          filename: form.filename,
          model: form.fields.model,
          language: form.fields.language
        },
        {
          onPartial: (cumulativeText) => {
            res.write(`data: ${JSON.stringify({ text: cumulativeText })}

`);
          }
        }
      );
      res.write(
        `data: ${JSON.stringify({
          done: true,
          text: result.text,
          duration_ms: result.duration_ms,
          provider: result.provider_label,
          provider_id: result.provider_id,
          model: result.model,
          latency_ms: result.latency_ms
        })}

`
      );
      res.write("data: [DONE]\n\n");
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : "\u672A\u77E5\u670D\u52A1\u7AEF\u9519\u8BEF";
      console.error("[api/ai/transcribe/stream] error:", message);
      res.write(`data: ${JSON.stringify({ error: message })}

`);
      res.end();
    }
  }
);
app.post("/api/ai/triage", async (req, res) => {
  try {
    const {
      text = "",
      modality = "text",
      attachments = [],
      settings = {},
      tz_offset_minutes,
      time_zone
    } = req.body ?? {};
    const cleanText = typeof text === "string" ? text.trim() : "";
    const safeAttachments = Array.isArray(attachments) ? attachments : [];
    if (!cleanText && safeAttachments.length === 0) {
      res.status(400).json({ error: "\u8F93\u5165\u5185\u5BB9\u4E0E\u9644\u4EF6\u4E0D\u80FD\u540C\u65F6\u4E3A\u7A7A\u3002" });
      return;
    }
    const promptVersion = settings && typeof settings.prompt_version === "string" && settings.prompt_version ? settings.prompt_version : "v1.0";
    const result = await runAITriage({
      text: cleanText,
      modality: typeof modality === "string" ? modality : "text",
      attachments: safeAttachments,
      settings,
      tz_offset_minutes: typeof tz_offset_minutes === "number" ? tz_offset_minutes : void 0,
      time_zone: typeof time_zone === "string" ? time_zone : void 0
    });
    res.json({
      provider: result.provider_label,
      provider_id: result.provider_id,
      model_name: result.model_name,
      prompt_version: promptVersion,
      source: result.source,
      latency_ms: result.latency_ms,
      items: result.items
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "\u672A\u77E5\u670D\u52A1\u7AEF\u9519\u8BEF";
    console.error("[api/ai/triage] error:", message);
    sendAIError(res, err, "AI \u5206\u6D41\u5931\u8D25");
  }
});
var MAX_EMBED_TEXTS = 64;
var MAX_EMBED_CHARS = 8e3;
app.post("/api/ai/embed", async (req, res) => {
  try {
    const { texts, text, settings = {}, model, dimension } = req.body ?? {};
    const requested = Array.isArray(texts) ? texts.filter((item) => typeof item === "string") : typeof text === "string" ? [text] : [];
    const cleaned = requested.map((item) => item.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      res.status(400).json({ error: "\u8BF7\u63D0\u4F9B\u5F85\u5411\u91CF\u5316\u7684\u6587\u672C\uFF08texts \u6570\u7EC4\u6216 text \u5B57\u7B26\u4E32\uFF09\u3002" });
      return;
    }
    if (cleaned.length > MAX_EMBED_TEXTS) {
      res.status(400).json({ error: `\u5355\u6B21\u6700\u591A\u5411\u91CF\u5316 ${MAX_EMBED_TEXTS} \u6BB5\u6587\u672C\u3002` });
      return;
    }
    if (cleaned.some((item) => item.length > MAX_EMBED_CHARS)) {
      res.status(400).json({ error: `\u5355\u6BB5\u6587\u672C\u4E0D\u80FD\u8D85\u8FC7 ${MAX_EMBED_CHARS} \u5B57\u7B26\u3002` });
      return;
    }
    if (settings && typeof settings.base_url === "string" && settings.base_url.trim()) {
      if (!isAllowedProxyUrl(settings.base_url.trim())) {
        res.status(400).json({ error: "\u5411\u91CF\u7AEF\u70B9 Base URL \u65E0\u6548\uFF08\u9700 http/https\uFF09\u3002" });
        return;
      }
    }
    const { provider, source } = resolveEmbeddingProvider(settings);
    const result = await provider.embed({
      texts: cleaned,
      ...typeof model === "string" && model.trim() ? { model: model.trim() } : {},
      ...Number.isFinite(Number(dimension)) && Number(dimension) > 0 ? { dimension: Number(dimension) } : {}
    });
    res.json({
      provider: result.provider_label,
      provider_id: result.provider_id,
      model: result.model,
      dimension: result.dimension,
      count: result.vectors.length,
      source,
      latency_ms: result.latency_ms,
      vectors: result.vectors
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "\u672A\u77E5\u670D\u52A1\u7AEF\u9519\u8BEF";
    console.error("[api/ai/embed] error:", message);
    sendAIError(res, err, "\u5411\u91CF\u5316\u5931\u8D25");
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
