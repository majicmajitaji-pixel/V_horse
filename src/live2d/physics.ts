import { MultiPendulumChain, clamp } from './bezierWarp';
import type { Live2DParams } from './types';

export interface Live2DPhysicsOutput {
  hairBackMid: number;
  hairBackTip: number;
  hairSideMid: number;
  hairSideTip: number;
  hairBangs: number;
  earringR: number;
  earringL: number;
  hatBounceY: number;
  hatTilt: number;
  eyeJellyX: number;
  eyeJellyY: number;
  lashWiggle: number;
  ribbonSway: number;
  skirtMid: number;
  skirtTip: number;
}

/**
 * Manages 10 coupled Physics3 pendulum chains driven by head/body velocity & acceleration,
 * gaze shifts, and blink impulses — including full-body pleated wrap skirt cloth sway!
 */
export class Live2DPhysicsEngine {
  private readonly hairBack = new MultiPendulumChain([
    { length: 1.0, stiffness: 46, damping: 5.2, reaction: 1.15, scale: 1.0, maxVal: 1.6 },
    { length: 1.25, stiffness: 36, damping: 4.4, reaction: 1.35, scale: 1.25, maxVal: 2.0 },
  ]);

  private readonly hairSide = new MultiPendulumChain([
    { length: 0.9, stiffness: 52, damping: 5.5, reaction: 1.1, scale: 1.0, maxVal: 1.5 },
    { length: 1.15, stiffness: 40, damping: 4.6, reaction: 1.3, scale: 1.3, maxVal: 1.9 },
  ]);

  private readonly hairBangs = new MultiPendulumChain([
    { length: 0.72, stiffness: 66, damping: 6.4, reaction: 0.85, scale: 0.9, maxVal: 1.2 },
  ]);

  private readonly earringR = new MultiPendulumChain([
    { length: 0.75, stiffness: 44, damping: 3.3, reaction: 1.5, scale: 1.1, maxVal: 1.8 },
    { length: 0.85, stiffness: 36, damping: 2.9, reaction: 1.3, scale: 1.0, maxVal: 1.8 },
  ]);

  private readonly earringL = new MultiPendulumChain([
    { length: 0.75, stiffness: 42, damping: 3.2, reaction: 1.55, scale: 1.1, maxVal: 1.8 },
    { length: 0.85, stiffness: 35, damping: 2.8, reaction: 1.3, scale: 1.0, maxVal: 1.8 },
  ]);

  private readonly hatBounce = new MultiPendulumChain([
    { length: 0.65, stiffness: 86, damping: 6.8, reaction: 0.95, scale: 0.8, maxVal: 1.1 },
  ]);

  private readonly eyeJellyX = new MultiPendulumChain([
    { length: 0.45, stiffness: 95, damping: 5.2, reaction: 1.25, scale: 1.0, maxVal: 1.2 },
  ]);

  private readonly eyeJellyY = new MultiPendulumChain([
    { length: 0.45, stiffness: 95, damping: 5.2, reaction: 1.25, scale: 1.0, maxVal: 1.2 },
  ]);

  private readonly lashWiggle = new MultiPendulumChain([
    { length: 0.38, stiffness: 120, damping: 6.5, reaction: 1.4, scale: 1.0, maxVal: 1.2 },
  ]);

  private readonly ribbonSway = new MultiPendulumChain([
    { length: 0.95, stiffness: 48, damping: 4.5, reaction: 1.05, scale: 1.0, maxVal: 1.4 },
  ]);

  private readonly skirtCloth = new MultiPendulumChain([
    { length: 1.35, stiffness: 32, damping: 4.1, reaction: 1.3, scale: 1.0, maxVal: 1.7 },
    { length: 1.55, stiffness: 26, damping: 3.6, reaction: 1.45, scale: 1.25, maxVal: 2.0 },
  ]);

  private prevAngleX = 0;
  private prevAngleY = 0;
  private prevAngleZ = 0;
  private prevBodyX = 0;
  private prevBodyZ = 0;
  private prevEyeX = 0;
  private prevEyeY = 0;
  private prevEyeOpen = 1;
  private initialized = false;

  reset(): void {
    this.hairBack.reset();
    this.hairSide.reset();
    this.hairBangs.reset();
    this.earringR.reset();
    this.earringL.reset();
    this.hatBounce.reset();
    this.eyeJellyX.reset();
    this.eyeJellyY.reset();
    this.lashWiggle.reset();
    this.ribbonSway.reset();
    this.skirtCloth.reset();
    this.initialized = false;
  }

  step(dtRaw: number, params: Live2DParams, strengthPct: number): Live2DPhysicsOutput {
    const dt = clamp(dtRaw, 0.001, 0.05);
    const amp = clamp(strengthPct / 100, 0, 1.8);

    if (!this.initialized) {
      this.prevAngleX = params.angleX;
      this.prevAngleY = params.angleY;
      this.prevAngleZ = params.angleZ;
      this.prevBodyX = params.bodyAngleX;
      this.prevBodyZ = params.bodyAngleZ;
      this.prevEyeX = params.eyeBallX;
      this.prevEyeY = params.eyeBallY;
      this.prevEyeOpen = (params.eyeLOpen + params.eyeROpen) * 0.5;
      this.initialized = true;
    }

    const vAngleX = (params.angleX - this.prevAngleX) / dt;
    const vAngleY = (params.angleY - this.prevAngleY) / dt;
    const vAngleZ = (params.angleZ - this.prevAngleZ) / dt;
    const vBodyX = (params.bodyAngleX - this.prevBodyX) / dt;
    const vBodyZ = (params.bodyAngleZ - this.prevBodyZ) / dt;
    const vEyeX = (params.eyeBallX - this.prevEyeX) / dt;
    const vEyeY = (params.eyeBallY - this.prevEyeY) / dt;
    const avgEyeOpen = (params.eyeLOpen + params.eyeROpen) * 0.5;
    const vEyeOpen = (avgEyeOpen - this.prevEyeOpen) / dt;

    this.prevAngleX = params.angleX;
    this.prevAngleY = params.angleY;
    this.prevAngleZ = params.angleZ;
    this.prevBodyX = params.bodyAngleX;
    this.prevBodyZ = params.bodyAngleZ;
    this.prevEyeX = params.eyeBallX;
    this.prevEyeY = params.eyeBallY;
    this.prevEyeOpen = avgEyeOpen;

    const headLateralDrive = -(vAngleX * 0.16 + vAngleZ * 0.34 + vBodyZ * 0.25);
    const gravityBias = -(params.angleZ * 0.045 + params.bodyAngleZ * 0.032);
    const verticalDrive = -(vAngleY * 0.22 + Math.abs(vAngleZ) * 0.06);
    const bodyLateralDrive = -(vBodyZ * 0.42 + vBodyX * 0.32 + vAngleX * 0.06);

    this.hairBack.step(dt, headLateralDrive * 1.15, gravityBias * 1.15);
    this.hairSide.step(dt, headLateralDrive * 1.05, gravityBias * 1.05);
    this.hairBangs.step(dt, headLateralDrive * 0.85, gravityBias * 0.72);
    this.earringR.step(dt, headLateralDrive * 1.35 + vAngleY * 0.08, gravityBias * 1.25);
    this.earringL.step(dt, headLateralDrive * 1.35 - vAngleY * 0.08, gravityBias * 1.25);
    this.hatBounce.step(dt, verticalDrive, -params.angleY * 0.015);
    this.eyeJellyX.step(dt, vEyeX * 2.4 + vAngleX * 0.08, 0);
    this.eyeJellyY.step(dt, vEyeY * 2.4 + vAngleY * 0.08 + vEyeOpen * 0.45, 0);
    this.lashWiggle.step(dt, -vEyeOpen * 1.85, 0);
    this.ribbonSway.step(dt, -vBodyZ * 0.45 - vAngleX * 0.08, -params.bodyAngleZ * 0.04);
    this.skirtCloth.step(dt, bodyLateralDrive * 1.1, -params.bodyAngleZ * 0.055);

    return {
      hairBackMid: this.hairBack.getValue(0) * amp,
      hairBackTip: this.hairBack.getValue(1) * amp,
      hairSideMid: this.hairSide.getValue(0) * amp,
      hairSideTip: this.hairSide.getValue(1) * amp,
      hairBangs: this.hairBangs.getValue(0) * amp,
      earringR: (this.earringR.getValue(0) * 0.65 + this.earringR.getValue(1) * 0.35) * amp,
      earringL: (this.earringL.getValue(0) * 0.65 + this.earringL.getValue(1) * 0.35) * amp,
      hatBounceY: this.hatBounce.getValue(0) * amp,
      hatTilt: this.hairBangs.getValue(0) * 0.45 * amp,
      eyeJellyX: this.eyeJellyX.getValue(0) * amp,
      eyeJellyY: this.eyeJellyY.getValue(0) * amp,
      lashWiggle: this.lashWiggle.getValue(0) * amp,
      ribbonSway: this.ribbonSway.getValue(0) * amp,
      skirtMid: this.skirtCloth.getValue(0) * amp,
      skirtTip: this.skirtCloth.getValue(1) * amp,
    };
  }
}
