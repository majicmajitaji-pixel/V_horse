import type { AvatarPose, ExpressionMode } from '../types';

export interface AvatarSwaySample {
  /** Horizontal gentle sway in % of avatar width */
  xPct: number;
  /** Vertical breathing + bounce in % of avatar height */
  yPct: number;
  /** Gentle body sway rotation in degrees (pivoted around bottom center) */
  rotDeg: number;
  /** Subtle horizontal squash/stretch for pop-in & talk bounce */
  scaleX: number;
  /** Subtle vertical breathing + pop-in stretch */
  scaleY: number;
}

export interface AvatarSwayInput {
  /** Elapsed time in seconds */
  t: number;
  pose: AvatarPose;
  expressionMode: ExpressionMode;
  isTalking: boolean;
  volume: number; // 0..100
  motionStrength: number; // 30..160 (%)
  /** Seconds elapsed since the last pose change (or >= 1 if settled) */
  posePopElapsedSec: number;
  /** Seconds elapsed since the last talk-start bounce (or >= 1 if settled) */
  talkBounceElapsedSec: number;
}

export const POSE_CROSSFADE_MS = 165;

/**
 * Shared 60fps organic motion curve used identically by both the live DOM stage
 * and the Canvas recorder / timeline export so every pose breathes, sways softly,
 * pops smoothly on pose switch, and bounces naturally when speaking.
 */
export function computeAvatarSwayMotion(input: AvatarSwayInput): AvatarSwaySample {
  const {
    t,
    pose,
    expressionMode,
    isTalking,
    volume,
    motionStrength,
    posePopElapsedSec,
    talkBounceElapsedSec,
  } = input;

  const amp = Math.max(0.25, Math.min(1.8, motionStrength / 100));
  const talkEnergy = isTalking ? Math.min(1, 0.35 + (volume / 100) * 0.85) : 0;

  // Base breathing + gentle idol sway tailored to each pose
  let xPct = 0;
  let yPct = 0;
  let rotDeg = 0;
  let scaleX = 1;
  let scaleY = 1;

  if (pose === 'guts' || (pose === 'normal' && expressionMode === 'happy')) {
    // Upbeat victory / happy idol rhythm
    const hop = Math.abs(Math.sin(t * Math.PI * 1.45));
    const sway = Math.sin(t * Math.PI * 1.45);
    xPct = sway * 0.55 * amp;
    yPct = (-hop * 1.55 - Math.sin(t * 1.7) * 0.25) * amp;
    rotDeg = sway * 2.1 * amp;
    scaleY = 1 + hop * 0.014 * amp;
    scaleX = 1 - hop * 0.006 * amp;
  } else if (pose === 'point') {
    // Lively, bright presenter sway ("ここがポイント！")
    const breath = Math.sin(t * 2.1);
    const sway = Math.sin(t * 1.55);
    xPct = sway * 0.48 * amp;
    yPct = (-breath * 0.65 - (isTalking ? Math.abs(Math.sin(t * 7.5)) * 0.45 * talkEnergy : 0)) * amp;
    rotDeg = (sway * 1.65 + (isTalking ? Math.sin(t * 5.2) * 0.6 * talkEnergy : 0)) * amp;
    scaleY = 1 + breath * 0.008 * amp;
  } else if (pose === 'think' || (pose === 'normal' && expressionMode === 'thinking')) {
    // Calm, thoughtful slow sway
    const breath = Math.sin(t * 1.45);
    const sway = Math.sin(t * 0.95);
    xPct = sway * 0.3 * amp;
    yPct = -breath * 0.42 * amp;
    rotDeg = (sway * 1.15 - 0.4) * amp;
    scaleY = 1 + breath * 0.006 * amp;
  } else {
    // Normal idol breathing + gentle organic sway
    const breath = Math.sin(t * 1.8);
    const sway = Math.sin(t * 1.15);
    xPct = sway * 0.42 * amp;
    yPct = -breath * 0.58 * amp;
    rotDeg = sway * 1.35 * amp;
    scaleY = 1 + breath * 0.008 * amp;
  }

  // Subtle voice-reactive lift & energy while actively talking
  if (isTalking) {
    const voicePulse = (0.5 + 0.5 * Math.sin(t * 10.5)) * talkEnergy;
    yPct -= voicePulse * 0.45 * amp;
    scaleY += voicePulse * 0.006 * amp;
  }

  // Snappy talk-start pop bounce (~260ms)
  if (talkBounceElapsedSec >= 0 && talkBounceElapsedSec < 0.26) {
    const p = talkBounceElapsedSec / 0.26;
    const bell = Math.sin(p * Math.PI);
    yPct -= bell * 1.35 * Math.min(1.25, amp);
    scaleY += bell * 0.018 * Math.min(1.25, amp);
    scaleX -= bell * 0.009 * Math.min(1.25, amp);
  }

  // Smooth pop-in spring bounce when switching poses (~260ms)
  if (posePopElapsedSec >= 0 && posePopElapsedSec < 0.26) {
    const p = posePopElapsedSec / 0.26;
    // Quick slight dip -> joyful pop overshoot -> settle
    const pop = Math.sin(p * Math.PI) * (1 - p * 0.35);
    const settleScale = 1 + pop * 0.026 - (1 - p) * (1 - p) * 0.016;
    yPct -= pop * 1.5;
    scaleX *= settleScale;
    scaleY *= settleScale + pop * 0.008;
  }

  return { xPct, yPct, rotDeg, scaleX, scaleY };
}
