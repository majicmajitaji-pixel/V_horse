import type { ExpressionMode, RigMotionIntensity, RigPartKey } from '../types';

export interface Spring1D {
  value: number;
  velocity: number;
}

export interface RigPhysicsState {
  t: number;
  headAngle: Spring1D;
  headY: Spring1D;
  headX: Spring1D;
  backHairAngle: Spring1D;
  backHairX: Spring1D;
  backHairY: Spring1D;
  frontHairAngle: Spring1D;
  frontHairX: Spring1D;
  frontHairY: Spring1D;
  hatAngle: Spring1D;
  hatX: Spring1D;
  hatY: Spring1D;
  mouthOpenness: Spring1D;
  eyeScaleY: Spring1D;
  talkPop: Spring1D;
  wasTalking: boolean;
}

export interface RigPose {
  // Coordinates expressed in 1024x1024 rig canvas space (degrees for angles, px for translations)
  bodyY: number;
  bodyScaleY: number;
  headAngle: number;
  headX: number;
  headY: number;
  backHairAngle: number;
  backHairX: number;
  backHairY: number;
  frontHairAngle: number;
  frontHairX: number;
  frontHairY: number;
  hatAngle: number;
  hatX: number;
  hatY: number;
  eyeScaleY: number;
  mouthScaleX: number;
  mouthScaleY: number;
  eyesKey: Extract<RigPartKey, 'eyes_open' | 'eyes_closed' | 'eyes_happy' | 'eyes_thinking'>;
  mouthKey: Extract<RigPartKey, 'mouth_closed' | 'mouth_open' | 'mouth_happy'>;
}

export interface RigStepInput {
  dt: number; // seconds
  expressionMode: ExpressionMode;
  isTalking: boolean;
  isBlinking: boolean;
  volume: number; // 0..100
  intensity: RigMotionIntensity;
}

// Pivot points in 1024x1024 rig space
export const RIG_PIVOTS = {
  body: { x: 512, y: 920 }, // 50%, 89.8%
  neck: { x: 512, y: 595 }, // 50%, 58.1% (neck base / collar)
  eyes: { x: 512, y: 404 }, // 50%, 39.5%
  mouth: { x: 512, y: 525 }, // 50%, 51.3%
} as const;

const INTENSITY_MULTIPLIER: Record<RigMotionIntensity, number> = {
  subtle: 0.55,
  normal: 1.0,
  lively: 1.55,
};

function makeSpring(initial = 0): Spring1D {
  return { value: initial, velocity: 0 };
}

function stepSpring(s: Spring1D, target: number, stiffness: number, damping: number, dt: number) {
  const force = (target - s.value) * stiffness;
  const accel = force - s.velocity * damping;
  s.velocity += accel * dt;
  s.value += s.velocity * dt;
}

export function createRigPhysicsState(): RigPhysicsState {
  return {
    t: 0,
    headAngle: makeSpring(0),
    headY: makeSpring(0),
    headX: makeSpring(0),
    backHairAngle: makeSpring(0),
    backHairX: makeSpring(0),
    backHairY: makeSpring(0),
    frontHairAngle: makeSpring(0),
    frontHairX: makeSpring(0),
    frontHairY: makeSpring(0),
    hatAngle: makeSpring(0),
    hatX: makeSpring(0),
    hatY: makeSpring(0),
    mouthOpenness: makeSpring(0),
    eyeScaleY: makeSpring(1),
    talkPop: makeSpring(0),
    wasTalking: false,
  };
}

export function stepRigPhysics(state: RigPhysicsState, input: RigStepInput): RigPose {
  const dt = Math.min(0.05, Math.max(0.001, input.dt));
  state.t += dt;
  const t = state.t;
  const m = INTENSITY_MULTIPLIER[input.intensity];
  const volNorm = Math.max(0, Math.min(1, input.volume / 85));

  // Detect speech onset impulse for cute pop bounce
  if (!state.wasTalking && input.isTalking && input.expressionMode === 'normal') {
    state.talkPop.velocity -= 65 * m;
  }
  state.wasTalking = input.isTalking;
  stepSpring(state.talkPop, 0, 120, 11, dt);

  // 1. Body breathing cycle (slow natural chest inhale/exhale)
  const breath = Math.sin(t * 1.75);
  const happyBounce =
    input.expressionMode === 'happy' ? -Math.abs(Math.sin(t * Math.PI * 1.65)) * 11 * m : 0;
  const bodyY = -breath * 3.8 * m + happyBounce + state.talkPop.value * 0.25;
  const bodyScaleY = 1 + breath * 0.011 * m + (input.expressionMode === 'happy' ? Math.abs(Math.sin(t * Math.PI * 1.65)) * 0.012 * m : 0);

  // 2. Head group targets (pivoting around neck collar)
  let headAngleTarget = (Math.sin(t * 0.92) * 2.2 + Math.sin(t * 0.43 + 1.1) * 1.3) * m;
  let headXTarget = Math.sin(t * 0.85) * 3.0 * m;
  let headYTarget = bodyY * 1.08 + Math.sin(t * 1.75 - 0.35) * 2.2 * m;

  if (input.expressionMode === 'happy') {
    headAngleTarget = Math.sin(t * Math.PI * 1.65) * 4.8 * m;
    headXTarget = Math.sin(t * Math.PI * 1.65) * 6.0 * m;
    headYTarget = happyBounce * 1.18 - breath * 2.5 * m;
  } else if (input.expressionMode === 'thinking') {
    headAngleTarget = (4.2 + Math.sin(t * 0.78) * 1.1) * m;
    headXTarget = 4.5 * m;
    headYTarget = bodyY + 3.0 * m;
  }

  // Speech energy adds expressive lively nods & slight tilts
  if (input.isTalking) {
    const speechWave = Math.sin(t * 8.4) * (1.2 + volNorm * 2.2) * m;
    headAngleTarget += speechWave;
    headYTarget += (-3.0 - volNorm * 6.5) * m + state.talkPop.value * 0.65;
  }

  stepSpring(state.headAngle, headAngleTarget, 62, 10.5, dt);
  stepSpring(state.headX, headXTarget, 65, 11, dt);
  stepSpring(state.headY, headYTarget, 78, 11.5, dt);

  // 3. Secondary Spring Physics (Delayed follow-through for hair & hat!)
  // Back hair: softer stiffness + slightly exaggerated sway trail
  const backHairTargetAngle = state.headAngle.value * 1.24 - state.headAngle.velocity * 0.045;
  const backHairTargetX = state.headX.value * 1.18 - state.headAngle.value * 0.9;
  const backHairTargetY = state.headY.value * 1.12;
  stepSpring(state.backHairAngle, backHairTargetAngle, 36, 5.8, dt);
  stepSpring(state.backHairX, backHairTargetX, 38, 6.2, dt);
  stepSpring(state.backHairY, backHairTargetY, 44, 6.4, dt);

  // Front hair: medium-soft spring trailing head rotation & vertical bounce
  const frontHairTargetAngle = state.headAngle.value * 1.12 - state.headAngle.velocity * 0.032;
  const frontHairTargetX = state.headX.value * 1.06 + state.headAngle.value * 0.35;
  const frontHairTargetY = state.headY.value * 1.08 + state.headY.velocity * 0.015;
  stepSpring(state.frontHairAngle, frontHairTargetAngle, 56, 7.2, dt);
  stepSpring(state.frontHairX, frontHairTargetX, 60, 7.5, dt);
  stepSpring(state.frontHairY, frontHairTargetY, 64, 7.2, dt);

  // Jockey hat: cute springy bob perched on crown of head
  const hatTargetAngle = state.headAngle.value * 1.16 + state.headAngle.velocity * 0.025;
  const hatTargetX = state.headX.value * 1.08 + state.headAngle.value * 0.45;
  const hatTargetY = state.headY.value * 1.18 - Math.abs(state.headY.velocity) * 0.018;
  stepSpring(state.hatAngle, hatTargetAngle, 52, 6.0, dt);
  stepSpring(state.hatX, hatTargetX, 58, 6.5, dt);
  stepSpring(state.hatY, hatTargetY, 54, 5.6, dt);

  // 4. Smooth mouth openness & blink squash
  const targetOpen =
    input.expressionMode === 'happy'
      ? 0.85 + Math.sin(t * 7.5) * 0.12
      : input.isTalking
        ? Math.max(0.35, Math.min(1, 0.35 + volNorm * 0.85))
        : 0;
  stepSpring(state.mouthOpenness, targetOpen, 220, 18, dt);

  const targetEyeScaleY = input.isBlinking && input.expressionMode === 'normal' ? 0.86 : 1.0;
  stepSpring(state.eyeScaleY, targetEyeScaleY, 260, 20, dt);

  const openClamped = Math.max(0, Math.min(1.25, state.mouthOpenness.value));
  const mouthScaleY =
    input.expressionMode === 'happy' || input.isTalking
      ? 0.78 + openClamped * 0.38
      : 1.0;
  const mouthScaleX =
    input.expressionMode === 'happy' || input.isTalking
      ? 1.04 - openClamped * 0.07
      : 1.0;

  // 5. Select active eye & mouth sprite keys
  let eyesKey: RigPose['eyesKey'] = 'eyes_open';
  if (input.expressionMode === 'happy') eyesKey = 'eyes_happy';
  else if (input.expressionMode === 'thinking') eyesKey = 'eyes_thinking';
  else if (input.isBlinking) eyesKey = 'eyes_closed';

  let mouthKey: RigPose['mouthKey'] = 'mouth_closed';
  if (input.expressionMode === 'happy') mouthKey = 'mouth_happy';
  else if (input.expressionMode === 'thinking') mouthKey = 'mouth_closed';
  else if (input.isTalking) mouthKey = 'mouth_open';

  return {
    bodyY,
    bodyScaleY,
    headAngle: state.headAngle.value,
    headX: state.headX.value,
    headY: state.headY.value,
    backHairAngle: state.backHairAngle.value,
    backHairX: state.backHairX.value,
    backHairY: state.backHairY.value,
    frontHairAngle: state.frontHairAngle.value,
    frontHairX: state.frontHairX.value,
    frontHairY: state.frontHairY.value,
    hatAngle: state.hatAngle.value,
    hatX: state.hatX.value,
    hatY: state.hatY.value,
    eyeScaleY: Math.max(0.75, Math.min(1.08, state.eyeScaleY.value)),
    mouthScaleX,
    mouthScaleY,
    eyesKey,
    mouthKey,
  };
}
