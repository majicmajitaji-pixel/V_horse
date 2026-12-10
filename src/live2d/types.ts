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

export interface Live2DStudioSettings {
  controlMode: Live2DControlMode;
  physicsStrength: number; // 0..180 (%)
  showWireframe: boolean;
  manualAngles: Live2DManualAngles;
}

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
};
