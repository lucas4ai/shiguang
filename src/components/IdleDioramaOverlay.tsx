import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { IdleDioramaPhase } from '../utils/idleDioramaState';
import {
  createAmbientSceneState,
  spawnRipple,
  stepAmbientScene,
  type AmbientSceneState,
} from '../utils/ambientWaterScene';

interface IdleDioramaOverlayProps {
  visible: boolean;
  phase: IdleDioramaPhase;
  onWake: (origin?: { x: number; y: number }, source?: 'hover' | 'click') => void;
  onDismiss?: () => void;
}

const IDLE_INVITATIONS = [
  '输入想法，或拍摄、录音、拖入文件…',
  '移入即可开始记录…',
  '支持拍照拍视频、音频、文档及语音转文字…',
  '记下此刻的灵感…',
];

const MOTE_PALETTE_LIGHT = ['#f59e0b', '#14b8a6', '#8b5cf6', '#f43f5e'];
const MOTE_PALETTE_DARK = ['#fde68a', '#5eead4', '#c4b5fd', '#fda4af'];

function drawWaterLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: AmbientSceneState,
  isDark: boolean
): void {
  ctx.clearRect(0, 0, w, h);

  // 1. Subtle drifting water caustics (two calm overlapping sine ribbons)
  ctx.save();
  const t = scene.elapsed;
  const ribbonColors = isDark
    ? ['rgba(94, 234, 212, 0.08)', 'rgba(253, 224, 155, 0.06)']
    : ['rgba(45, 168, 158, 0.09)', 'rgba(245, 188, 92, 0.08)'];

  for (let band = 0; band < 2; band += 1) {
    ctx.beginPath();
    const baseY = h * (band === 0 ? 0.56 : 0.72);
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 18) {
      const wave =
        Math.sin(x * 0.014 + t * (0.34 + band * 0.14) + band * 1.9) * 6.5 +
        Math.cos(x * 0.025 - t * 0.22) * 3.2;
      ctx.lineTo(x, baseY + wave);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = ribbonColors[band];
    ctx.fill();
  }

  // 2. Soft sunlit / lantern reflection glow near the skiff & jar
  const skiffX = scene.skiff.x * w;
  const skiffY = scene.skiff.y * h + 10;
  const skiffGlow = ctx.createRadialGradient(skiffX, skiffY, 2, skiffX, skiffY, 44);
  skiffGlow.addColorStop(0, isDark ? 'rgba(253, 224, 138, 0.24)' : 'rgba(245, 194, 96, 0.26)');
  skiffGlow.addColorStop(1, 'rgba(245, 194, 96, 0)');
  ctx.fillStyle = skiffGlow;
  ctx.beginPath();
  ctx.ellipse(skiffX, skiffY, 42, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  // 3. Elliptical water-surface ripples from light drops & boat wake
  for (const r of scene.ripples) {
    const cx = r.x * w;
    const cy = r.y * h;
    const rx = r.radius;
    const ry = r.radius * 0.46;

    const strokeRgb =
      r.hue === 'amber'
        ? isDark
          ? '253, 224, 155'
          : '217, 156, 62'
        : r.hue === 'violet'
          ? isDark
            ? '196, 181, 253'
            : '124, 108, 214'
          : isDark
            ? '94, 234, 212'
            : '29, 138, 136';

    ctx.strokeStyle = `rgba(${strokeRgb}, ${(r.alpha * (isDark ? 0.55 : 0.42)).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (rx > 12) {
      ctx.strokeStyle = `rgba(${strokeRgb}, ${(r.alpha * (isDark ? 0.25 : 0.18)).toFixed(3)})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.62, ry * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawActorLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: AmbientSceneState,
  isDark: boolean
): void {
  ctx.clearRect(0, 0, w, h);

  const palette = isDark ? MOTE_PALETTE_DARK : MOTE_PALETTE_LIGHT;

  // 1. Floating memory fireflies across the lagoon
  for (const mote of scene.motes) {
    const mx = mote.x * w;
    const my = mote.y * h;
    const pulse = 0.5 + 0.5 * Math.sin(mote.phase * 2.1);
    const alpha = 0.32 + pulse * 0.58;
    const color = palette[mote.colorIndex];

    ctx.save();
    ctx.globalAlpha = alpha * 0.45;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(mx, my, mote.size * 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(mx, my, mote.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Resting miniature 拾光 glass bottle anchor at bottom-right edge
  const jarX = Math.max(w - 58, w * 0.88);
  const jarY = h - 46;
  ctx.save();
  ctx.translate(jarX, jarY);

  // Subtle jar halo
  const jarGlow = ctx.createRadialGradient(14, 20, 2, 14, 20, 28);
  jarGlow.addColorStop(0, isDark ? 'rgba(253, 224, 155, 0.38)' : 'rgba(253, 210, 120, 0.42)');
  jarGlow.addColorStop(1, 'rgba(94, 234, 212, 0)');
  ctx.fillStyle = jarGlow;
  ctx.beginPath();
  ctx.arc(14, 20, 28, 0, Math.PI * 2);
  ctx.fill();

  // Cork & glass neck
  ctx.fillStyle = isDark ? '#b8926a' : '#c29b70';
  ctx.beginPath();
  ctx.roundRect(9, 0, 10, 4.5, 1.5);
  ctx.fill();

  // Bottle body
  ctx.fillStyle = isDark ? 'rgba(148, 210, 225, 0.16)' : 'rgba(255, 255, 255, 0.56)';
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.34)' : 'rgba(29, 78, 79, 0.24)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(2, 6, 24, 27, 8);
  ctx.fill();
  ctx.stroke();

  // Specular highlight
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(6.5, 11);
  ctx.quadraticCurveTo(5.5, 19, 6.5, 26);
  ctx.stroke();

  // Floating orbs inside the jar
  const orbBob1 = Math.sin(scene.elapsed * 1.9) * 1.8;
  const orbBob2 = Math.cos(scene.elapsed * 1.5 + 1.1) * 1.5;
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(11, 21 + orbBob1, 2.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5eead4';
  ctx.beginPath();
  ctx.arc(18, 24 + orbBob2, 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c4b5fd';
  ctx.beginPath();
  ctx.arc(15, 16 - orbBob2 * 0.7, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. Gently cruising glowing origami paper skiff on the water surface
  const sx = scene.skiff.x * w;
  const sy = scene.skiff.y * h + Math.sin(scene.elapsed * 1.3) * 1.6;
  const dir = Math.cos(scene.skiff.t) >= 0 ? 1 : -1;
  const tilt = Math.sin(scene.elapsed * 1.2) * 0.045;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(dir, 1);
  ctx.rotate(tilt);

  // Soft waterline shadow
  ctx.fillStyle = isDark ? 'rgba(0, 0, 0, 0.25)' : 'rgba(29, 78, 79, 0.14)';
  ctx.beginPath();
  ctx.ellipse(0, 6.5, 14, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Origami boat sail (upper triangle)
  ctx.fillStyle = isDark ? 'rgba(241, 245, 249, 0.88)' : 'rgba(255, 255, 255, 0.94)';
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(29, 78, 79, 0.22)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-2, 0);
  ctx.lineTo(1.5, -13);
  ctx.lineTo(7, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Secondary rear fold
  ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.72)' : 'rgba(232, 244, 244, 0.9)';
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.lineTo(-2.5, -8.5);
  ctx.lineTo(-1, 0);
  ctx.closePath();
  ctx.fill();

  // Paper boat hull
  ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.92)' : 'rgba(255, 255, 255, 0.96)';
  ctx.beginPath();
  ctx.moveTo(-14, -1);
  ctx.lineTo(15, -1);
  ctx.lineTo(9.5, 5.5);
  ctx.lineTo(-9.5, 5.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Warm bow lantern dot
  const lanternPulse = 0.75 + 0.25 * Math.sin(scene.elapsed * 3.4);
  ctx.fillStyle = `rgba(251, 191, 36, ${lanternPulse.toFixed(2)})`;
  ctx.beginPath();
  ctx.arc(10.5, -2.5, 2.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Full-area refractive glass & dual-canvas ambient diorama bespoke to 拾光:
 * - Translucent crystalline lens letting the composer gently breathe underneath
 * - Real-time dual-canvas lagoon caustics, expanding ripples, floating memory fireflies,
 *   glowing origami paper skiff, and the resting 拾光记忆瓶
 * - Exits immediately on focus, settles calmly back in after blur delay
 */
export function IdleDioramaOverlay({ visible, phase, onWake, onDismiss }: IdleDioramaOverlayProps) {
  const [promptIdx, setPromptIdx] = useState(0);
  const hostRef = useRef<HTMLDivElement>(null);
  const waterCanvasRef = useRef<HTMLCanvasElement>(null);
  const actorCanvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<AmbientSceneState>(createAmbientSceneState());
  const sizeRef = useRef<{ w: number; h: number }>({ w: 640, h: 160 });

  useEffect(() => {
    if (!visible) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPromptIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setPromptIdx((prev) => (prev + 1) % IDLE_INVITATIONS.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [visible]);

  // Keep canvas backing resolution crisp via ResizeObserver
  useEffect(() => {
    const host = hostRef.current;
    const waterCanvas = waterCanvasRef.current;
    const actorCanvas = actorCanvasRef.current;
    if (!host || !waterCanvas || !actorCanvas) return;

    const syncSize = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      sizeRef.current = { w: rect.width, h: rect.height };
      for (const c of [waterCanvas, actorCanvas]) {
        c.width = Math.round(rect.width * dpr);
        c.height = Math.round(rect.height * dpr);
      }
      const wCtx = waterCanvas.getContext('2d');
      const aCtx = actorCanvas.getContext('2d');
      wCtx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      aCtx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  // Spawn a calm welcoming ripple whenever the ambient diorama enters
  useEffect(() => {
    if (visible) {
      spawnRipple(sceneRef.current, 0.5, 0.52, 'teal', 58);
    }
  }, [visible]);

  // Run dual-canvas animation loop only while visible (or briefly during exit melt), pausing at 0% CPU once exited
  useEffect(() => {
    const waterCanvas = waterCanvasRef.current;
    const actorCanvas = actorCanvasRef.current;
    if (!waterCanvas || !actorCanvas) return;
    const waterCtx = waterCanvas.getContext('2d');
    const actorCtx = actorCanvas.getContext('2d');
    if (!waterCtx || !actorCtx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const drawFrame = () => {
      const isDark = document.documentElement.classList.contains('dark');
      const { w, h } = sizeRef.current;
      drawWaterLayer(waterCtx, w, h, sceneRef.current, isDark);
      drawActorLayer(actorCtx, w, h, sceneRef.current, isDark);
    };

    if (reducedMotion) {
      if (visible) drawFrame();
      return;
    }

    if (!visible) {
      // Draw final fading frames for 1650ms while radial melt completes, then halt loop completely
      let rafId = 0;
      let last = performance.now();
      const stopAt = last + 1650;
      const fadeTick = (now: number) => {
        const dt = (now - last) / 1000;
        last = now;
        stepAmbientScene(sceneRef.current, dt);
        drawFrame();
        if (now < stopAt) {
          rafId = window.requestAnimationFrame(fadeTick);
        }
      };
      rafId = window.requestAnimationFrame(fadeTick);
      return () => window.cancelAnimationFrame(rafId);
    }

    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (!document.hidden) {
        const dt = (now - last) / 1000;
        stepAmbientScene(sceneRef.current, dt);
        drawFrame();
      }
      last = now;
      rafId = window.requestAnimationFrame(tick);
    };

    drawFrame();
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [visible]);

  return (
    <div
      ref={hostRef}
      data-visible={visible ? 'true' : 'false'}
      data-idle-phase={phase}
      aria-hidden={!visible}
      onMouseEnter={(e) => {
        if (!visible) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const x = Math.round(e.clientX - rect.left);
        const y = Math.round(e.clientY - rect.top);
        spawnRipple(
          sceneRef.current,
          x / Math.max(1, rect.width),
          y / Math.max(1, rect.height),
          'teal',
          56
        );
        onWake({ x, y }, 'hover');
      }}
      onMouseDown={(e) => {
        if (!visible) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        onWake(
          {
            x: Math.round(e.clientX - rect.left),
            y: Math.round(e.clientY - rect.top),
          },
          'click'
        );
      }}
      className={`sg-diorama-overlay ${
        visible ? 'pointer-events-auto cursor-text' : 'pointer-events-none'
      }`}
    >
      {/* Refractive shallow-glass veil allowing the quiet editor to shimmer subtly underneath */}
      <div className="sg-refract-layer" aria-hidden="true" />

      {/* Dual-canvas living water & actor diorama (inspired by refractive lake overlay) */}
      <canvas ref={waterCanvasRef} aria-hidden="true" className="sg-water-canvas" />
      <canvas ref={actorCanvasRef} aria-hidden="true" className="sg-actor-canvas" />

      {/* Clear, welcoming input cue on the left with a gently breathing caret */}
      <div className="sg-diorama-caption">
        <span className="sg-idle-caret" aria-hidden="true" />
        <span key={promptIdx} className="sg-hint-crossfade min-w-0 truncate">
          {IDLE_INVITATIONS[promptIdx]}
        </span>
      </div>

      {onDismiss && (
        <button
          type="button"
          tabIndex={visible ? 0 : -1}
          aria-label="收起动态画面"
          title="收起动态画面"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          className="sg-diorama-dismiss"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
