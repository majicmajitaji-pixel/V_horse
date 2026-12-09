import type { AvatarSpriteKey, BodyActionMode, BodyRigPartKey, ExpressionMode } from '../types';

export interface Spring1D {
  value: number;
  velocity: number;
}

export interface BodyRigPhysicsState {
  t: number;
  rootX: Spring1D;
  rootY: Spring1D;
  rootScaleY: Spring1D;
  lowerTilt: Spring1D;
  torsoAngle: Spring1D;
  torsoY: Spring1D;
  torsoScaleY: Spring1D;
  armLeftAngle: Spring1D;
  armRightAngle: Spring1D;
  headAngle: Spring1D;
  headY: Spring1D;
  talkPop: Spring1D;
  wasTalking: boolean;
}

export interface BodyRigPose {
  // Coordinates expressed in 832x1248 full-body rig canvas space
  rootX: number;
  rootY: number;
  rootScaleY: number;
  lowerTilt: number;
  torsoAngle: number;
  torsoY: number;
  torsoScaleY: number;
  armLeftAngle: number;
  armRightAngle: number;
  headAngle: number;
  headY: number;
  headKey: Extract<
    BodyRigPartKey,
    | 'head_neutral_closed'
    | 'head_neutral_open'
    | 'head_blink_closed'
    | 'head_blink_open'
    | 'head_happy_open'
    | 'head_thinking_closed'
  >;
}

export interface BodyRigStepInput {
  dt: number; // seconds
  actionMode: BodyActionMode;
  motionStrength: number; // 30..160 (%)
  expressionMode: ExpressionMode;
  activeSprite: AvatarSpriteKey;
  isTalking: boolean;
  volume: number; // 0..100
}

// Exact skeletal joint pivots in 832x1248 full-body rig coordinates
export const BODY_RIG_SIZE = { w: 832, h: 1248 } as const;

export const BODY_RIG_PIVOTS = {
  feet: { x: 416, y: 1210 }, // 50.0%, 96.96%
  waist: { x: 416, y: 496 }, // 50.0%, 39.74%
  neck: { x: 416, y: 274 }, // 50.0%, 21.96%
  shoulderLeft: { x: 504, y: 336 }, // Character's left (viewer's right): 60.58%, 26.92%
  shoulderRight: { x: 328, y: 336 }, // Character's right (viewer's left): 39.42%, 26.92%
} as const;

function makeSpring(initial = 0): Spring1D {
  return { value: initial, velocity: 0 };
}

function stepSpring(s: Spring1D, target: number, stiffness: number, damping: number, dt: number) {
  const force = (target - s.value) * stiffness;
  const accel = force - s.velocity * damping;
  s.velocity += accel * dt;
  s.value += s.velocity * dt;
}

export function createBodyRigPhysicsState(): BodyRigPhysicsState {
  return {
    t: 0,
    rootX: makeSpring(0),
    rootY: makeSpring(0),
    rootScaleY: makeSpring(1),
    lowerTilt: makeSpring(0),
    torsoAngle: makeSpring(0),
    torsoY: makeSpring(0),
    torsoScaleY: makeSpring(1),
    armLeftAngle: makeSpring(0),
    armRightAngle: makeSpring(0),
    headAngle: makeSpring(0),
    headY: makeSpring(0),
    talkPop: makeSpring(0),
    wasTalking: false,
  };
}

export function stepBodyRigPhysics(
  state: BodyRigPhysicsState,
  input: BodyRigStepInput,
): BodyRigPose {
  const dt = Math.min(0.05, Math.max(0.001, input.dt));
  state.t += dt;
  const t = state.t;

  // Normalize slider (30..160 -> 0.3..1.6)
  const m = Math.max(0.25, Math.min(1.8, input.motionStrength / 100));
  const volNorm = Math.max(0, Math.min(1, input.volume / 80));

  // Speech onset impulse for cute idol energy
  if (!state.wasTalking && input.isTalking) {
    state.talkPop.velocity -= 85 * m;
  }
  state.wasTalking = input.isTalking;
  stepSpring(state.talkPop, 0, 125, 11.5, dt);

  // Base breathing & idol groove
  const breath = Math.sin(t * 1.85);
  const swayWave = Math.sin(t * 1.25);
  const subWave = Math.sin(t * 2.5 + 0.5);

  let rootXTarget = swayWave * 5.5 * m;
  let rootYTarget = -Math.abs(swayWave) * 5.0 * m + state.talkPop.value * 0.25;
  let rootScaleYTarget = 1 + breath * 0.008 * m + Math.abs(swayWave) * 0.006 * m;
  let lowerTiltTarget = swayWave * 1.4 * m;

  let torsoAngleTarget = swayWave * 3.8 * m + subWave * 0.9 * m;
  let torsoYTarget = -breath * 3.5 * m;
  let torsoScaleYTarget = 1 + breath * 0.014 * m;

  // Delayed trailing arm angles (negative rotates character's LEFT arm UPWARD counterclockwise;
  // positive rotates character's RIGHT arm UPWARD clockwise)
  let armLeftTarget = -swayWave * 6.5 * m - Math.sin(t * 1.25 - 0.55) * 4.5 * m;
  let armRightTarget = -swayWave * 6.5 * m - Math.sin(t * 1.25 - 0.55) * 4.5 * m;

  let headAngleTarget = swayWave * 3.2 * m + Math.sin(t * 0.72) * 2.0 * m;
  let headYTarget = -breath * 2.0 * m;

  // Action Mode choreography!
  if (input.actionMode === 'appeal') {
    // Cheerful idol appeal: character's left arm raised high & waving energetically!
    const wave = Math.sin(t * 7.8);
    const bodyGroove = Math.sin(t * 3.9);
    rootXTarget = bodyGroove * 8 * m;
    rootYTarget = -Math.abs(bodyGroove) * 10 * m;
    rootScaleYTarget = 1 + Math.abs(bodyGroove) * 0.014 * m;
    lowerTiltTarget = bodyGroove * 2.2 * m;

    torsoAngleTarget = (-4.5 + bodyGroove * 3.2) * m;
    torsoYTarget = -4 * m;
    torsoScaleYTarget = 1 + 0.015 * m;

    // Raise character's left arm high (-92 to -118 deg) & wave, poise right arm gently outward
    armLeftTarget = -96 * Math.min(1.18, 0.72 + 0.28 * m) + wave * 18 * m;
    armRightTarget = (18 + bodyGroove * 8) * m;

    headAngleTarget = (-5.2 + wave * 2.6) * m;
    headYTarget = -3.5 * m;
  } else if (input.actionMode === 'guts') {
    // Winning guts pose! Both arms raised high & pumping + joyful idol hop!
    const hop = Math.abs(Math.sin(t * Math.PI * 2.2));
    const pump = Math.sin(t * Math.PI * 2.2);
    rootXTarget = pump * 6 * m;
    rootYTarget = -hop * 28 * m;
    rootScaleYTarget = 1 + (hop - 0.35) * 0.025 * m;
    lowerTiltTarget = pump * 1.8 * m;

    torsoAngleTarget = pump * 2.8 * m;
    torsoYTarget = -hop * 6 * m;
    torsoScaleYTarget = 1 + hop * 0.022 * m;

    const raiseBase = 92 * Math.min(1.16, 0.72 + 0.28 * m);
    armLeftTarget = -raiseBase - hop * 16 * m;
    armRightTarget = raiseBase + hop * 16 * m;

    headAngleTarget = pump * 4.5 * m;
    headYTarget = -hop * 5 * m;
  } else if (input.actionMode === 'bow') {
    // Polite idol bow & warm nod for greetings / closing cuts
    const bowCycle = 0.5 - 0.5 * Math.cos(t * 2.4); // smooth 0..1..0 bow pulse
    rootXTarget = 0;
    rootYTarget = bowCycle * 10 * m;
    rootScaleYTarget = 1 - bowCycle * 0.022 * m;
    lowerTiltTarget = bowCycle * 1.2 * m;

    torsoAngleTarget = (4.0 + bowCycle * 7.5) * m;
    torsoYTarget = bowCycle * 16 * m;
    torsoScaleYTarget = 1 - bowCycle * 0.032 * m;

    // Bring arms neatly inward toward front of skirt
    armLeftTarget = (12 + bowCycle * 10) * m;
    armRightTarget = -(12 + bowCycle * 10) * m;

    headAngleTarget = (4.5 + bowCycle * 8.5) * m;
    headYTarget = bowCycle * 12 * m;
  } else {
    // 'sway': Natural idol sway + expressive voice-reactive talking gestures!
    if (input.expressionMode === 'happy') {
      const cheer = Math.abs(Math.sin(t * Math.PI * 1.7));
      rootYTarget -= cheer * 12 * m;
      torsoAngleTarget += Math.sin(t * Math.PI * 1.7) * 3.5 * m;
      armLeftTarget -= (14 + cheer * 18) * m;
      armRightTarget += (14 + cheer * 18) * m;
      headAngleTarget += Math.sin(t * Math.PI * 1.7) * 3.5 * m;
    } else if (input.expressionMode === 'thinking') {
      torsoAngleTarget = (3.2 + Math.sin(t * 0.8) * 1.2) * m;
      headAngleTarget = (5.2 + Math.sin(t * 0.85) * 1.5) * m;
      armLeftTarget = 10 * m;
      armRightTarget = 22 * m;
    }

    if (input.isTalking) {
      const gestureEnergy = (0.45 + volNorm * 0.9) * m;
      const talkOsc = Math.sin(t * 6.8);
      const talkOpp = Math.sin(t * 5.2 + 0.9);
      // Natural open-arm speaking gestures driven by voice volume!
      armLeftTarget += (-14 - volNorm * 24 + talkOsc * 11) * gestureEnergy;
      armRightTarget += (14 + volNorm * 24 - talkOpp * 11) * gestureEnergy;
      torsoAngleTarget += talkOsc * 1.8 * gestureEnergy;
      headAngleTarget += talkOpp * 2.8 * gestureEnergy;
      headYTarget += (-2.5 - volNorm * 5.5) * m + state.talkPop.value * 0.35;
    }
  }

  // Step all skeletal springs (distinct stiffness/damping for natural physical lag!)
  stepSpring(state.rootX, rootXTarget, 55, 9.5, dt);
  stepSpring(state.rootY, rootYTarget, 85, 11.5, dt);
  stepSpring(state.rootScaleY, rootScaleYTarget, 90, 12, dt);
  stepSpring(state.lowerTilt, lowerTiltTarget, 55, 9.5, dt);

  stepSpring(state.torsoAngle, torsoAngleTarget, 58, 9.2, dt);
  stepSpring(state.torsoY, torsoYTarget, 70, 10.5, dt);
  stepSpring(state.torsoScaleY, torsoScaleYTarget, 80, 11.5, dt);

  // Arms trail torso with softer spring stiffness for authentic Live2D secondary motion!
  stepSpring(state.armLeftAngle, armLeftTarget, 48, 7.2, dt);
  stepSpring(state.armRightAngle, armRightTarget, 48, 7.2, dt);

  // Head trails torso with smooth neck pivot elasticity
  stepSpring(state.headAngle, headAngleTarget, 52, 8.2, dt);
  stepSpring(state.headY, headYTarget, 75, 11, dt);

  const headKey: BodyRigPose['headKey'] = `head_${input.activeSprite}`;

  return {
    rootX: state.rootX.value,
    rootY: state.rootY.value,
    rootScaleY: Math.max(0.92, Math.min(1.08, state.rootScaleY.value)),
    lowerTilt: state.lowerTilt.value,
    torsoAngle: state.torsoAngle.value,
    torsoY: state.torsoY.value,
    torsoScaleY: Math.max(0.92, Math.min(1.08, state.torsoScaleY.value)),
    armLeftAngle: state.armLeftAngle.value,
    armRightAngle: state.armRightAngle.value,
    headAngle: state.headAngle.value,
    headY: state.headY.value,
    headKey,
  };
}
