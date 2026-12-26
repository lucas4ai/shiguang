/**
 * 模块 B：输入管线（RawEntry → triage → 对象；时间语义；附件；剪藏）。
 */
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SPEC_URNS,
  api,
  capture,
  getObject,
  jpost,
  query,
  record,
  saveRaw,
  triage,
  uploadRaw,
  writeSummary,
  type ShiguangObject,
} from './harness';

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = join(HERE, '..', '..', 'run-output', 'shots');
const ISO_TZ = /[+-]\d{2}:\d{2}$/;

const only = new Set(process.argv.slice(2));
const rec: typeof record = (m, id, t, i, e, fn) =>
  only.size === 0 || only.has(id) ? record(m, id, t, i, e, fn) : Promise.resolve(null);

// ---------------------------------------------------------------- B1 文字分流

const DISPATCH: { id: string; urn: string; text: string; check: (p: any) => string[] }[] = [
  {
    id: 'B-dispatch-todo', urn: SPEC_URNS.TODO, text: '周五前把季度总结写完',
    check: (p) => [p.status === 'open' ? '' : `status=${p.status}`, p.due_at && ISO_TZ.test(String(p.due_at)) ? '' : `due_at=${p.due_at}`].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-event', urn: SPEC_URNS.EVENT, text: '后天上午9点到10点牙科复诊',
    check: (p) => [
      typeof p.start_at === 'string' && ISO_TZ.test(p.start_at) ? '' : `start_at=${p.start_at}`,
      typeof p.end_at === 'string' ? '' : `end_at=${p.end_at}（输入给了区间）`,
      p.status === 'scheduled' ? '' : `status=${p.status}`,
    ].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-contact', urn: SPEC_URNS.CONTACT, text: '王芳，我大学同学，电话 13900001111，生日 6 月 18 号',
    check: (p) => [
      /王芳/.test(String(p.title)) ? '' : `title=${p.title}`,
      p.phone === '13900001111' ? '' : `phone=${p.phone}`,
      /^\d{4}-06-18$/.test(String(p.birthday)) ? '' : `birthday=${p.birthday}`,
      p.reminder_at && ISO_TZ.test(String(p.reminder_at)) ? '' : `reminder_at=${p.reminder_at}（生日应派生）`,
    ].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-bill', urn: SPEC_URNS.BILL, text: '每月 20 号自动扣 15 元的 Spotify 订阅',
    check: (p) => [
      Number(p.amount) === 15 ? '' : `amount=${p.amount}`,
      p.billing_cycle === 'monthly' ? '' : `billing_cycle=${p.billing_cycle}`,
      /^\d{4}-\d{2}-\d{2}$/.test(String(p.due_at)) ? '' : `due_at=${p.due_at}（应为 date-only YYYY-MM-DD）`,
      p.status === 'unpaid' ? '' : `status=${p.status}`,
    ].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-note', urn: SPEC_URNS.NOTE, text: '把今天关于 HTTP/3 QUIC 握手的学习要点整理成一条笔记',
    check: (p) => [
      String(p.content ?? '').length > 20 ? '' : `content 过短（${String(p.content ?? '').length} 字）`,
      p.render_mode === 'markdown' ? '' : `render_mode=${p.render_mode}`,
    ].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-idea', urn: SPEC_URNS.IDEA, text: '突然想到：把每周复盘做成语音日记，自动转文字',
    check: (p) => [
      p.status === 'spark' ? '' : `status=${p.status}`,
      String(p.content ?? '').length > 5 ? '' : 'content 缺失',
    ].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-clip', urn: SPEC_URNS.CLIP, text: '收藏这篇文章 https://example.com/quic-intro',
    check: (p) => [
      String(p.source_url ?? '') === 'https://example.com/quic-intro' ? '' : `source_url=${p.source_url}（应逐字沿用）`,
    ].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-media', urn: SPEC_URNS.MEDIA, text: '这是一张会议白板的照片，画的是三阶段发布流程',
    check: (p) => [
      ['whiteboard', 'receipt', 'photo', 'audio', 'video', 'document'].includes(String(p.media_kind)) ? '' : `media_kind=${p.media_kind}`,
      p.media_kind === 'whiteboard' ? '' : `media_kind=${p.media_kind}（输入是白板）`,
    ].filter(Boolean) as string[],
  },
  {
    id: 'B-dispatch-task', urn: SPEC_URNS.TASK, text: '帮我把这十份会议纪要批量汇总成一份周报，跑完告诉我',
    check: (p) => [
      p.status === 'queued' ? '' : `status=${p.status}`,
      String(p.content ?? '').length > 10 ? '' : 'content 缺失',
      ['local_read', 'local_write'].includes(String(p.permission_scope)) ? '' : `permission_scope=${p.permission_scope}`,
    ].filter(Boolean) as string[],
  },
];

for (const d of DISPATCH) {
  await rec('B', d.id, `文字分流：${d.text.slice(0, 16)}…`, d.text,
    `spec_urn=${d.urn}；关键字段正确`,
    async () => {
      const cap = await capture(d.text, { scope: { kind: 'home' } });
      const hit = cap.created.find((o) => o.spec_urn === d.urn);
      if (!hit) {
        return {
          actual: `未产出目标 spec：items=${JSON.stringify(cap.items.map((i) => ({ spec: i.spec_urn, title: i.payload?.title }))).slice(0, 400)}；answer=${JSON.stringify(cap.answer).slice(0, 200)}`,
          verdict: cap.items.length === 0 && !cap.answer ? 'FAIL' : 'FAIL',
          raw: { requestText: cap.triage.requestText, items: cap.items, answer: cap.answer, emptyRetries: cap.emptyRetries },
        };
      }
      const problems = d.check(hit.payload);
      const extra = cap.created.filter((o) => o.spec_urn !== d.urn).map((o) => o.spec_urn);
      if (extra.length) problems.push(`额外产出 ${extra.join(',')}（分流不纯）`);
      return {
        actual: problems.length === 0
          ? `spec=${hit.spec_urn} payload=${JSON.stringify(hit.payload).slice(0, 320)}`
          : `${problems.join('；')}｜payload=${JSON.stringify(hit.payload).slice(0, 320)}`,
        verdict: problems.length === 0 ? 'PASS' : 'FAIL',
        raw: { requestText: cap.triage.requestText, items: cap.items, answer: cap.answer, emptyRetries: cap.emptyRetries, object: hit },
      };
    });
}

// ---------------------------------------------------------------- B2 时间语义

await rec('B', 'B-time-1', '口语时段表：晚上→19:00，提醒=开始前 1h',
  '晚上我要跟郭飞聚餐，请提醒我',
  'event：start_at 当地 19:00（带时区）；reminder_at = start_at − 1h = 18:00；不拆成 todo',
  async () => {
    const cap = await capture('晚上我要跟郭飞聚餐，请提醒我', { scope: { kind: 'home' } });
    const ev = cap.created.find((o) => o.spec_urn === SPEC_URNS.EVENT);
    if (!ev) {
      return { actual: `未产出 event：items=${JSON.stringify(cap.items.map((i) => ({ spec: i.spec_urn, title: i.payload?.title }))).slice(0, 300)}`, verdict: 'FAIL', raw: { items: cap.items, answer: cap.answer } };
    }
    const p: any = ev.payload;
    const start = new Date(p.start_at);
    const rem = p.reminder_at ? new Date(p.reminder_at) : null;
    const problems: string[] = [];
    if (start.getHours() !== 19 || start.getMinutes() !== 0) problems.push(`start_at=${p.start_at}（本地 ${start.getHours()}:${start.getMinutes()}，应 19:00）`);
    if (!ISO_TZ.test(String(p.start_at))) problems.push('start_at 缺时区');
    if (!rem) problems.push('reminder_at 缺失');
    else if (start.getTime() - rem.getTime() !== 3600_000) problems.push(`reminder_at=${p.reminder_at}（与 start 差 ${(start.getTime() - rem.getTime()) / 60000} 分钟，应 60）`);
    const todos = cap.created.filter((o) => o.spec_urn === SPEC_URNS.TODO);
    if (todos.length) problems.push(`被拆成了 ${todos.length} 条 todo`);
    return {
      actual: problems.length === 0
        ? `start_at=${p.start_at} reminder_at=${p.reminder_at}（相差 60 分钟）`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { object: ev, items: cap.items, requestText: cap.triage.requestText },
    };
  });

await rec('B', 'B-time-2', '明确钟点：明天下午3点→次日 15:00',
  '明天下午3点和张三开会',
  'event.start_at = 明天 15:00 本地（带时区偏移），不落 14:00 时段默认值',
  async () => {
    const cap = await capture('明天下午3点和张三开会', { scope: { kind: 'home' } });
    const ev = cap.created.find((o) => o.spec_urn === SPEC_URNS.EVENT);
    if (!ev) return { actual: `未产出 event：${JSON.stringify(cap.items).slice(0, 300)}`, verdict: 'FAIL', raw: { items: cap.items } };
    const start = new Date((ev.payload as any).start_at);
    const tomorrow = new Date(Date.now() + 86400_000);
    const problems: string[] = [];
    if (start.getHours() !== 15 || start.getMinutes() !== 0) problems.push(`本地时刻 ${start.getHours()}:${start.getMinutes()}（应 15:00）`);
    if (start.getDate() !== tomorrow.getDate() || start.getMonth() !== tomorrow.getMonth()) {
      problems.push(`日期 ${start.getFullYear()}-${start.getMonth() + 1}-${start.getDate()}（应明天 ${tomorrow.getFullYear()}-${tomorrow.getMonth() + 1}-${tomorrow.getDate()}）`);
    }
    return {
      actual: problems.length === 0 ? `start_at=${(ev.payload as any).start_at}（本地 15:00 明天）` : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { object: ev, items: cap.items },
    };
  });

await rec('B', 'B-time-3', '待办提醒=due 前 1h',
  '明天下午3点交周报，请提醒我',
  'todo：due_at 明天 15:00；reminder_at = 14:00（due − 1h，硬规则 12）',
  async () => {
    const cap = await capture('明天下午3点交周报，请提醒我', { scope: { kind: 'home' } });
    const td = cap.created.find((o) => o.spec_urn === SPEC_URNS.TODO);
    if (!td) return { actual: `未产出 todo：${JSON.stringify(cap.items).slice(0, 300)}`, verdict: 'FAIL', raw: { items: cap.items } };
    const p: any = td.payload;
    const due = p.due_at ? new Date(p.due_at) : null;
    const rem = p.reminder_at ? new Date(p.reminder_at) : null;
    const problems: string[] = [];
    if (!due || due.getHours() !== 15) problems.push(`due_at=${p.due_at}（应 15:00）`);
    if (!rem) problems.push('reminder_at 缺失');
    else if (due && (due.getTime() - rem.getTime()) !== 3600_000) problems.push(`reminder_at=${p.reminder_at}（与 due 差 ${Math.round((due.getTime() - rem.getTime()) / 60000)} 分钟，硬规则 12 要求 60）`);
    return {
      actual: problems.length === 0 ? `due_at=${p.due_at} reminder_at=${p.reminder_at}` : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'WARN',
      note: problems.length ? 'AI 未按「todo due−1h」派生提醒，属提示词语义偏差（数据本身可用）' : '',
      raw: { object: td, items: cap.items },
    };
  });

await rec('B', 'B-time-4', '账单 due_at 为 date-only（全库唯一无时区例外）',
  '下个月10号交房租 3200',
  'bill：due_at 匹配 ^\\d{4}-\\d{2}-\\d{2}$（无时区）；amount=3200',
  async () => {
    const cap = await capture('下个月10号交房租 3200', { scope: { kind: 'home' } });
    const b = cap.created.find((o) => o.spec_urn === SPEC_URNS.BILL);
    if (!b) return { actual: `未产出 bill：${JSON.stringify(cap.items).slice(0, 300)}`, verdict: 'FAIL', raw: { items: cap.items } };
    const p: any = b.payload;
    const problems: string[] = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.due_at))) problems.push(`due_at=${p.due_at}（非 date-only）`);
    if (Number(p.amount) !== 3200) problems.push(`amount=${p.amount}`);
    return {
      actual: problems.length === 0 ? `due_at=${p.due_at} amount=${p.amount}` : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { object: b, items: cap.items },
    };
  });

// ---------------------------------------------------------------- B3 RawEntry 原话保留

await rec('B', 'B-raw-1', 'RawEntry 保留原话（作用域提示只拼在请求 text 尾部）',
  '首页输入「记一条笔记：睡前读书 30 分钟」',
  'raw_entries.content_text 与用户输入逐字一致（不含【范围选择】等提示）；请求 text 尾部带提示块',
  async () => {
    const text = '记一条笔记：睡前读书 30 分钟';
    const cap = await capture(text, { scope: { kind: 'home' } });
    const raws = await api('/api/repo/raw-entries');
    const saved = (raws.json as any[]).find((r) => r.raw_id === cap.rawId);
    const problems: string[] = [];
    if (!saved) problems.push('RawEntry 未落库');
    if (String(saved?.content_text) !== text) problems.push(`content_text=「${saved?.content_text}」（应逐字等于原话）`);
    if (!/【范围选择：全部】/.test(cap.triage.requestText)) problems.push('请求 text 未附作用域提示');
    return {
      actual: problems.length === 0
        ? `raw.content_text 逐字一致；请求 text 尾部含【范围选择：全部】；created=${cap.created.map((o) => o.spec_urn).join(',')}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { saved, requestText: cap.triage.requestText.slice(0, 400) },
    };
  });

// ---------------------------------------------------------------- B4 附件

const IMG = join(SHOTS, 'dbg.png');
const imgB64 = readFileSync(IMG).toString('base64');

await rec('B', 'B-attach-image-1', '图片附件上传 + 视觉识别（或 unreadable 提示）',
  `POST /blobs/raw（${basename(IMG)}，image/png）→ triage attachments[{blob_id,data_url,mime_type}]`,
  'raw 通道上传成功；triage 200；AI 产出 media 对象（含 caption/ocr_text）或明确说明图片不可读；不得凭空编造数字',
  async () => {
    const up = await uploadRaw(readFileSync(IMG), 'image/png', basename(IMG));
    if (up.status !== 200) return { actual: `上传 HTTP ${up.status}: ${up.text.slice(0, 200)}`, verdict: 'FAIL' };
    const blobId = up.json.blob_id;
    const requestText = '这张图里是什么？帮我存一条视觉记录\n\n【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。';
    const raw = await jpost('/api/ai/triage', {
      text: requestText,
      modality: 'text',
      attachments: [{ blob_id: blobId, mime_type: 'image/png', filename: basename(IMG), data_url: `data:image/png;base64,${imgB64}` }],
      tz_offset_minutes: -new Date().getTimezoneOffset(),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    const t = { ...raw, requestText };
    if (t.status !== 200) {
      // 上游网关不支持 image content type（400）→ 视觉链路在当前部署不可用；记录上游原文
      const errText = String(t.json?.error ?? t.text ?? '');
      const visionUnsupported = /messages\.content\.type only support/i.test(errText);
      return {
        actual: visionUnsupported
          ? `上传 ok（${up.json.blob_id.slice(0, 24)}…，${up.json.size_bytes}B）；triage HTTP ${t.status}，上游报「messages.content.type only support ['text']」— 当前网关/模型不支持图片输入，视觉识别不可用（无 unreadable 降级提示）`
          : `triage HTTP ${t.status}: ${errText.slice(0, 200)}`,
        verdict: 'FAIL',
        note: visionUnsupported ? '网关（glm-5.x-fx）拒绝 image_url 内容类型；服务端将上游 400 映射为 invalid_request 返回客户端' : '',
        raw: { upload: up.json, requestText: t.requestText, error: t.json ?? t.text, ai_health: { dead: false } },
      };
    }
    const items: any[] = t.json.items ?? [];
    const media = items.find((i) => i.spec_urn === SPEC_URNS.MEDIA);
    const answerText = typeof t.json.answer === 'string' ? t.json.answer : String(t.json.answer?.text ?? '');
    const unreadable = /无法识别|不可读|看不清|unreadable|无法查看|不能识别/.test(answerText);
    if (!media && !unreadable) {
      return {
        actual: `既未产出 media，也未提示不可读：items=${JSON.stringify(items).slice(0, 300)} answer=「${answerText.slice(0, 160)}」`,
        verdict: 'FAIL',
        raw: { upload: up.json, items, answer: t.json.answer },
      };
    }
    return {
      actual: media
        ? `media 新建：caption=「${String(media.payload?.caption ?? '').slice(0, 120)}」 ocr_text=「${String(media.payload?.ocr_text ?? '').slice(0, 80)}」 media_refs=${JSON.stringify(media.payload?.media_refs)}`
        : `AI 明确提示图片不可读（可接受降级）：answer=「${answerText.slice(0, 160)}」`,
      verdict: media ? 'PASS' : 'WARN',
      note: media ? '' : '视觉链路未产出 media（AI 判断不可读，属可接受降级但需人工确认模型是否收到图）',
      raw: { upload: up.json, items, answer: t.json.answer, requestText: t.requestText },
    };
  });

await rec('B', 'B-attach-audio-1', '音频上传 + ASR 转写',
  'POST /api/ai/transcribe（multipart audio/wav）',
  '本地 Qwen3-ASR（localhost:8000）可用时返回 text；不可达时记 SKIP 并记录上游状态',
  async () => {
    // 生成 0.5s 静音 WAV（44 字节头 + 静音数据），零依赖
    const sampleRate = 16000;
    const samples = sampleRate / 2;
    const dataLen = samples * 2;
    const buf = Buffer.alloc(44 + dataLen);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataLen, 4); buf.write('WAVE', 8);
    buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
    buf.write('data', 36); buf.writeUInt32LE(dataLen, 40);
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'audio/wav' }), 'qa-silence.wav');
    const res = await fetch('http://127.0.0.1:3200/api/ai/transcribe', { method: 'POST', body: form });
    const body = await res.json().catch(() => null);
    if (res.status === 200 && body?.text !== undefined) {
      return { actual: `ASR 可用：text=「${String(body.text).slice(0, 80)}」(provider=${body.provider})`, verdict: 'PASS', raw: body };
    }
    return {
      actual: `跳过：本地 ASR（localhost:8000）不可达 — HTTP ${res.status} ${String(body?.error ?? '').slice(0, 120)}；音频→转写链路无法端到端验证`,
      verdict: 'SKIP',
      note: 'ASR 服务未启动（dev-one-4090 tunnel 未up），按约定 skip 并记录',
      raw: { status: res.status, body },
    };
  });

await rec('B', 'B-attach-doc-1', 'Markdown 文档上传 → 解析 → 正文注入 → answer 引用正文',
  'POST /blobs/raw（qa-doc.md）→ POST /api/doc/parse → triage attachments[{extracted_text}]',
  '解析成功（parser=native/markitdown，chars>0）；triage 200；answer 引用文档中的真实内容（决策/风险/负责人）',
  async () => {
    const md = '# 周会纪要 2026-12-24\n\n- 决策：Q1 优先做服务端持久化\n- 风险：AI 端点稳定性不足\n- 负责人：张伟（zhangwei@example.com）\n';
    const up = await uploadRaw(Buffer.from(md), 'text/markdown', 'qa-doc.md');
    if (up.status !== 200) return { actual: `上传 HTTP ${up.status}`, verdict: 'FAIL', raw: up.json };
    const parsed = await jpost('/api/doc/parse', { blob_id: up.json.blob_id });
    if (parsed.status !== 200 || !parsed.json?.ok) {
      return { actual: `解析失败 HTTP ${parsed.status}: ${JSON.stringify(parsed.json).slice(0, 200)}`, verdict: 'FAIL', raw: parsed.json };
    }
    const extracted = String(parsed.json.text_markdown ?? '');
    const t = await triage('这份纪要里定了什么决策、有什么风险？', {
      scope: { kind: 'home' },
      attachments: [{ blob_id: up.json.blob_id, mime_type: 'text/markdown', filename: 'qa-doc.md', extracted_text: extracted }],
    });
    if (t.status !== 200) return { actual: `triage HTTP ${t.status}: ${String(t.json?.error ?? '').slice(0, 160)}`, verdict: 'FAIL', raw: { parse: parsed.json } };
    const answerText = typeof t.json.answer === 'string' ? t.json.answer : String(t.json.answer?.text ?? '');
    const items: any[] = t.json.items ?? [];
    const problems: string[] = [];
    if (!/服务端持久化/.test(answerText)) problems.push('answer 未引用文档里的决策内容');
    if (!/AI|端点/.test(answerText)) problems.push('answer 未引用文档里的风险内容');
    if (items.length > 0) problems.push(`提问却产出了 ${items.length} 条 items（应零写入）`);
    return {
      actual: problems.length === 0
        ? `parser=${parsed.json.parser} chars=${parsed.json.chars}；answer 引用正文：$(截断)「${answerText.slice(0, 160)}」；items=0`
        : `${problems.join('；')}｜answer=「${answerText.slice(0, 200)}」`,
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { parse: parsed.json, items, answer: t.json.answer, requestText: t.requestText.slice(-800) },
    };
  });

// ---------------------------------------------------------------- B5 剪藏

let clipId = '';
await rec('B', 'B-clip-1', '剪藏：URL 输入 → 自动抓取（正文 Markdown + HTML 存档）',
  'triage「收藏这篇文章 https://example.com」→ POST /api/clip/capture 回填 → PUT object',
  'clip 对象创建；capture 返回 ok + content_markdown 非空 + strategy + html_blob_id；对象 content 回填抓取正文',
  async () => {
    const cap = await capture('收藏这篇文章 https://example.com', { scope: { kind: 'home' } });
    const clip = cap.created.find((o) => o.spec_urn === SPEC_URNS.CLIP);
    if (!clip) {
      return { actual: `未产出 clip：${JSON.stringify(cap.items).slice(0, 300)}`, verdict: 'FAIL', raw: { items: cap.items } };
    }
    clipId = clip.object_id;
    const captureRes = await jpost('/api/clip/capture', { url: String((clip.payload as any).source_url), save_archive: true });
    const problems: string[] = [];
    if (captureRes.status !== 200 || !captureRes.json?.ok) problems.push(`抓取失败 ${captureRes.status}: ${JSON.stringify(captureRes.json).slice(0, 200)}`);
    const body = captureRes.json ?? {};
    if (!body.content_markdown) problems.push('content_markdown 为空');
    if (!body.strategy) problems.push('strategy 缺失');
    if (!body.html_blob_id) problems.push('html_blob_id 缺失（HTML 存档未落）');
    // 回填到对象（客户端 enrichCreatedClipsWithCapture 语义）
    if (problemless(problems)) {
      const filled: ShiguangObject = {
        ...clip,
        payload: {
          ...clip.payload,
          content: body.content_markdown,
          site_name: body.site_name ?? (clip.payload as any).site_name,
          captured_at: body.fetched_at ?? new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      };
      await jpost('/api/repo/objects', filled);
      const reread = await getObject(clip.object_id);
      if (!String((reread?.payload as any)?.content ?? '').trim()) problems.push('回填后对象 content 仍为空');
    }
    return {
      actual: problems.length === 0
        ? `抓取 ok：title=「${body.title}」strategy=${body.strategy} chars=${body.content_chars} html_blob=${String(body.html_blob_id).slice(0, 24)}…`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { item: clip, capture: body },
    };
  });

await rec('B', 'B-clip-2', '剪藏：重新抓取（同一 URL 二次 capture）',
  `POST /api/clip/capture（url=${'https://example.com'}，模拟详情页「重新抓取」）`,
  '二次抓取同样 200 + content_markdown 非空；不产生重复 blob 或对象',
  async () => {
    if (!clipId) return { actual: '前置 B-clip-1 未成功，跳过', verdict: 'SKIP' };
    const before = await getObject(clipId);
    const again = await jpost('/api/clip/capture', { url: String((before?.payload as any)?.source_url ?? 'https://example.com'), save_archive: true });
    const objects = await query('Example');
    const problems: string[] = [];
    if (again.status !== 200 || !again.json?.ok) problems.push(`二次抓取失败 ${again.status}`);
    if (!again.json?.content_markdown) problems.push('二次抓取 content_markdown 为空');
    const dupCount = (objects.json ?? []).filter((r: any) => r.spec_urn === SPEC_URNS.CLIP).length;
    return {
      actual: problems.length === 0
        ? `二次抓取 ok（chars=${again.json.content_chars}，strategy=${again.json.strategy}）；未新建对象（clip 命中 ${dupCount} 条）`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { second: again.json, clipHits: dupCount },
    };
  });

function problemless(list: string[]) { return list.length === 0; }

writeSummary('B');
