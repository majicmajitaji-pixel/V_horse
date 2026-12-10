import type { AvatarPose, CameraPreset } from '../types';

export type Live2DStencilRole = 'none' | 'write' | 'clip';

export interface RigPartManifest {
  id: string;
  group: 'hair' | 'body' | 'accessory' | 'head' | 'face';
  zIndex: number;
  src: string;
  bounds: { x: number; y: number; w: number; h: number };
  pivot: { x: number; y: number };
  pivotCanvas: { x: number; y: number };
  meshCols: number;
  meshRows: number;
  parallax: number;
  stencilRole: Live2DStencilRole;
  stencilRef: number;
}

export interface RigManifest {
  version: number;
  character: string;
  canvas: { width: number; height: number };
  anchors: {
    bodyPivot: { x: number; y: number };
    neckPivot: { x: number; y: number };
    headPivot: { x: number; y: number };
    faceCenter: { x: number; y: number };
    eyeRCenter: { x: number; y: number };
    eyeLCenter: { x: number; y: number };
    mouthCenter: { x: number; y: number };
  };
  parts: RigPartManifest[];
}

export interface Live2DParams {
  // Head & Body rotation (degrees, clamped to natural anime ranges)
  angleX: number; // -24..24 (yaw left/right)
  angleY: number; // -16..16 (pitch up/down)
  angleZ: number; // -14..14 (roll tilt)
  bodyAngleX: number; // -10..10
  bodyAngleZ: number; // -10..10
  breath: number; // 0..1

  // Eyes
  eyeLOpen: number; // 0..1
  eyeROpen: number; // 0..1
  eyeSmile: number; // 0..1 (happy curved eye / lower lid lift)
  eyeBallX: number; // -1..1
  eyeBallY: number; // -1..1

  // Brows
  browLY: number; // -1..1
  browRY: number; // -1..1
  browForm: number; // -1 (furrowed/thinking) .. 0 (neutral) .. 1 (cheerful arch)

  // Mouth & Cheeks
  mouthOpenY: number; // 0..1
  mouthForm: number; // -1 (pout/tense) .. 0 (neutral) .. 1 (bright smile)
  cheekPuff: number; // 0..1
}

export type Live2DControlMode = 'cursor' | 'demo' | 'manual';

export interface Live2DManualAngles {
  angleX: number;
  angleY: number;
  angleZ: number;
  bodyAngleZ: number;
}

export interface Live2DNeckOffset {
  x: number; // -20..20 (full-body px)
  y: number; // -20..20 (full-body px)
  headScalePct: number; // 88..112 (%)
}

export interface Live2DStudioSettings {
  controlMode: Live2DControlMode;
  physicsStrength: number; // 0..180 (%)
  showWireframe: boolean;
  manualAngles: Live2DManualAngles;
  neckOffset: Live2DNeckOffset;
}

export interface Live2DCameraState {
  /** World-space center Y in 832x1248 full-body coordinates that maps to canvas vertical center */
  focusY: number;
  /** How many world-height units span the full vertical viewport (smaller = zoomed in closer) */
  visibleWorldH: number;
}

export const FULL_BODY_CANVAS = { width: 832, height: 1248 } as const;

export const LIVE2D_CAMERA_VIEWS: Record<CameraPreset, Live2DCameraState> = {
  // Full body: cap (y=38) to boots (y=1217) with clean top room for prediction telop
  full: { focusY: 545, visibleWorldH: 1520 },
  // Upper body: cap (y=38) to waist/skirt top (y=670), showing pointing hand & double guts fists cleanly
  upper: { focusY: 360, visibleWorldH: 760 },
  // Face close-up: cap (y=28) to horseshoe brooch (y=415), razor-sharp 1024x1024 head textures!
  face: { focusY: 222, visibleWorldH: 470 },
};

const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export const LIVE2D_BODY_TEXTURES: Record<AvatarPose, string> = {
  normal: `${BASE_URL}avatar/live2d_bodies/body_default.png`,
  point: `${BASE_URL}avatar/live2d_bodies/body_point.png`,
  guts: `${BASE_URL}avatar/live2d_bodies/body_guts.png`,
  think: `${BASE_URL}avatar/live2d_bodies/body_think.png`,
};

export const DEFAULT_LIVE2D_PARAMS: Live2DParams = {
  angleX: 0,
  angleY: 0,
  angleZ: 0,
  bodyAngleX: 0,
  bodyAngleZ: 0,
  breath: 0.5,
  eyeLOpen: 1,
  eyeROpen: 1,
  eyeSmile: 0,
  eyeBallX: 0,
  eyeBallY: 0,
  browLY: 0,
  browRY: 0,
  browForm: 0.15,
  mouthOpenY: 0,
  mouthForm: 0.25,
  cheekPuff: 0,
};

export const DEFAULT_LIVE2D_NECK_OFFSET: Live2DNeckOffset = {
  x: 0,
  y: 0,
  headScalePct: 100,
};

export const DEFAULT_LIVE2D_SETTINGS: Live2DStudioSettings = {
  controlMode: 'cursor',
  physicsStrength: 100,
  showWireframe: false,
  manualAngles: {
    angleX: 0,
    angleY: 0,
    angleZ: 0,
    bodyAngleZ: 0,
  },
  neckOffset: { ...DEFAULT_LIVE2D_NECK_OFFSET },
};
