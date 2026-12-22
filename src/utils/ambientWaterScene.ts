export interface WaterRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  hue: 'teal' | 'amber' | 'violet';
}

export interface LightMote {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vx: number;
  vy: number;
  size: number;
  phase: number;
  speed: number;
  colorIndex: number;
}

export interface SkiffActor {
  t: number;
  x: number;
  y: number;
  heading: number; // radians, +1 facing right, -1 facing left via cos
  wakeCooldown: number;
}

export interface AmbientSceneState {
  elapsed: number;
  dropCooldown: number;
  ripples: WaterRipple[];
  motes: LightMote[];
  skiff: SkiffActor;
}

const MOTE_COUNT = 13;

export function createAmbientSceneState(): AmbientSceneState {
  const motes: LightMote[] = [];
  for (let i = 0; i < MOTE_COUNT; i += 1) {
    // Deterministic seeded distribution so initial frame is balanced and serene
    const seed = (i * 0.61803398875) % 1;
    const seedY = ((i * 0.38196601125 + 0.17) % 1);
    motes.push({
      x: 0.12 + seed * 0.82,
      y: 0.14 + seedY * 0.72,
      vx: (i % 2 === 0 ? 1 : -1) * (0.008 + (i % 4) * 0.003),
      vy: -0.004 - (i % 3) * 0.0025,
      size: 1.5 + (i % 3) * 0.75,
      phase: i * 1.15,
      speed: 1.4 + (i % 4) * 0.45,
      colorIndex: i % 4,
    });
  }

  return {
    elapsed: 0,
    dropCooldown: 1.2,
    ripples: [
      { x: 0.72, y: 0.64, radius: 8, maxRadius: 46, alpha: 0.42, hue: 'teal' },
      { x: 0.46, y: 0.48, radius: 14, maxRadius: 38, alpha: 0.28, hue: 'amber' },
    ],
    motes,
    skiff: {
      t: 0.4,
      x: 0.76,
      y: 0.62,
      heading: 0.1,
      wakeCooldown: 0.35,
    },
  };
}

export function spawnRipple(
  state: AmbientSceneState,
  normX: number,
  normY: number,
  hue: WaterRipple['hue'] = 'teal',
  maxRadius = 56
): void {
  if (state.ripples.length >= 12) {
    state.ripples.shift();
  }
  state.ripples.push({
    x: Math.max(0.05, Math.min(0.95, normX)),
    y: Math.max(0.12, Math.min(0.92, normY)),
    radius: 3,
    maxRadius,
    alpha: 0.5,
    hue,
  });
}

/**
 * Advances the 拾光 water surface, floating paper lantern skiff,
 * expanding ripples, and drifting light motes by `dt` seconds.
 */
export function stepAmbientScene(state: AmbientSceneState, rawDt: number): void {
  const dt = Math.max(0, Math.min(0.05, rawDt));
  state.elapsed += dt;

  // 1. Advance glowing origami paper skiff unhurriedly across the right-hand lagoon
  const prevX = state.skiff.x;
  const prevY = state.skiff.y;
  state.skiff.t += dt * 0.14;
  const t = state.skiff.t;
  state.skiff.x = 0.74 + Math.sin(t) * 0.13 + Math.sin(t * 0.5) * 0.03;
  state.skiff.y = 0.6 + Math.sin(t * 2) * 0.09;
  const dx = state.skiff.x - prevX;
  const dy = state.skiff.y - prevY;
  if (Math.abs(dx) + Math.abs(dy) > 1e-5) {
    state.skiff.heading = Math.atan2(dy, dx);
  }

  state.skiff.wakeCooldown -= dt;
  if (state.skiff.wakeCooldown <= 0) {
    state.skiff.wakeCooldown = 1.25;
    spawnRipple(state, state.skiff.x, state.skiff.y + 0.04, 'amber', 42);
  }

  // 2. Occasional calm dewdrop / light-spark ripple across the surface
  state.dropCooldown -= dt;
  if (state.dropCooldown <= 0) {
    state.dropCooldown = 2.8 + ((Math.sin(state.elapsed * 1.1) + 1) * 0.95);
    const rx = 0.18 + ((Math.sin(state.elapsed * 0.91) + 1) * 0.5) * 0.68;
    const ry = 0.24 + ((Math.cos(state.elapsed * 1.23) + 1) * 0.5) * 0.58;
    const hues: WaterRipple['hue'][] = ['teal', 'amber', 'violet'];
    const hue = hues[Math.floor(state.elapsed) % hues.length];
    spawnRipple(state, rx, ry, hue, 56);
  }

  // 3. Expand and gently fade water ripples at an unhurried natural pace
  for (let i = state.ripples.length - 1; i >= 0; i -= 1) {
    const r = state.ripples[i];
    r.radius += dt * 9.5;
    const progress = r.radius / r.maxRadius;
    r.alpha = Math.max(0, 0.46 * (1 - progress) * (1 - progress * 0.35));
    if (progress >= 1 || r.alpha <= 0.01) {
      state.ripples.splice(i, 1);
    }
  }

  // 4. Drift floating light motes gently upward & across the glass
  for (const mote of state.motes) {
    mote.phase += dt * mote.speed;
    mote.x += mote.vx * dt + Math.sin(mote.phase * 0.7) * 0.004 * dt;
    mote.y += mote.vy * dt + Math.cos(mote.phase * 0.5) * 0.003 * dt;

    if (mote.x < 0.04) mote.x = 0.96;
    if (mote.x > 0.96) mote.x = 0.04;
    if (mote.y < 0.08) {
      mote.y = 0.88;
    } else if (mote.y > 0.92) {
      mote.y = 0.12;
    }
  }
}
