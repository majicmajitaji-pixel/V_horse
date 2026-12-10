/**
 * Pure TypeScript 2.5D geometric deformation math & Physics3 coupled pendulum solver.
 * Clean-room implementation for V-Horse Studio WebGL2 Live2D engine.
 */

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Cubic Bernstein basis polynomials B_0..B_3 at parameter t in [0, 1] */
function bernstein3(t: number, out: [number, number, number, number]): void {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  out[0] = u2 * u;
  out[1] = 3 * u2 * t;
  out[2] = 3 * u * t2;
  out[3] = t2 * t;
}

const _bu: [number, number, number, number] = [0, 0, 0, 0];
const _bv: [number, number, number, number] = [0, 0, 0, 0];

/**
 * Evaluate a 1D Cubic Bézier curve (used for brows, upper lashes, and AIUEO mouth contours).
 */
export function evalCubicBezier1D(
  t: number,
  p0: number,
  p1: number,
  p2: number,
  p3: number,
): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/**
 * Evaluate a 4x4 Cubic Bézier Surface FFD offset at normalized UV (u, v) in [0, 1]^2.
 * Control point displacement grids `dx` and `dy` are 16-element row-major Float32Arrays.
 */
export function evalCubicBezierSurfaceOffset(
  u: number,
  v: number,
  dxGrid: Float32Array,
  dyGrid: Float32Array,
  out: [number, number],
): void {
  bernstein3(clamp(u, 0, 1), _bu);
  bernstein3(clamp(v, 0, 1), _bv);
  let ox = 0;
  let oy = 0;
  for (let row = 0; row < 4; row += 1) {
    const bv = _bv[row];
    const base = row * 4;
    for (let col = 0; col < 4; col += 1) {
      const w = _bu[col] * bv;
      ox += dxGrid[base + col] * w;
      oy += dyGrid[base + col] * w;
    }
  }
  out[0] = ox;
  out[1] = oy;
}

export interface PendulumLinkSpec {
  length: number;
  stiffness: number;
  damping: number;
  reaction: number;
  scale: number;
  maxVal?: number;
}

interface PendulumLinkState {
  angle: number;
  velocity: number;
}

/**
 * Coupled multi-link damped spring-pendulum ODE chain (Live2D Physics3 style).
 * Each child link inherits parent angular velocity/acceleration for silky hair S-waves,
 * dangling earrings, glossy eye jelly, and cloth inertia.
 */
export class MultiPendulumChain {
  private readonly specs: PendulumLinkSpec[];
  private readonly links: PendulumLinkState[];

  constructor(specs: PendulumLinkSpec[]) {
    this.specs = specs;
    this.links = specs.map(() => ({ angle: 0, velocity: 0 }));
  }

  reset(): void {
    for (const link of this.links) {
      link.angle = 0;
      link.velocity = 0;
    }
  }

  step(dtRaw: number, driveAccel: number, gravityBias = 0): void {
    const dt = clamp(dtRaw, 0.001, 0.05);
    let parentAccel = driveAccel;

    for (let i = 0; i < this.specs.length; i += 1) {
      const spec = this.specs[i];
      const st = this.links[i];
      const invLen = 1 / Math.max(0.15, spec.length);
      const restTarget = gravityBias * spec.scale;

      // Coupled spring-pendulum restoring force + parent acceleration excitation
      const springForce = (restTarget - st.angle) * spec.stiffness * invLen;
      const dampForce = -st.velocity * spec.damping;
      const driveForce = parentAccel * spec.reaction * invLen;

      const accel = springForce + dampForce + driveForce;
      st.velocity += accel * dt;
      st.angle += st.velocity * dt;

      const lim = spec.maxVal ?? 2.2;
      if (st.angle > lim) {
        st.angle = lim;
        if (st.velocity > 0) st.velocity *= -0.25;
      } else if (st.angle < -lim) {
        st.angle = -lim;
        if (st.velocity < 0) st.velocity *= -0.25;
      }

      // Pass scaled tip acceleration down to child segment (creates S-wave lag)
      parentAccel = accel * 0.52 + st.velocity * 1.45;
    }
  }

  getValue(linkIndex: number): number {
    const st = this.links[linkIndex];
    const spec = this.specs[linkIndex];
    if (!st || !spec) return 0;
    return st.angle * spec.scale;
  }
}
