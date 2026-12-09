export type StudioMode = 'live' | 'video';

export type FullscreenMode = 'none' | 'obs' | 'video';

export type ExpressionMode = 'normal' | 'happy' | 'thinking';

export type AspectRatio = '9:16' | '16:9';

export type CameraPreset = 'full' | 'upper' | 'face';

export type AvatarVariant = 'full' | 'upper' | 'closeup';

export type BackgroundMode =
  | 'turf'
  | 'chroma'
  | 'chroma-blue'
  | 'solid-white'
  | 'solid-black'
  | 'custom'
  | 'transparent';

export type CustomImageFit = 'cover' | 'contain';

export type FlipTheme = 'turf' | 'pink-gold';

export interface FlipCard {
  id: string;
  ribbon: string;
  body: string;
  theme: FlipTheme;
}

export type AvatarSpriteKey =
  | 'neutral_closed'
  | 'neutral_open'
  | 'blink_closed'
  | 'blink_open'
  | 'happy_open'
  | 'thinking_closed';

export const AVATAR_SPRITE_KEYS: AvatarSpriteKey[] = [
  'neutral_closed',
  'neutral_open',
  'blink_closed',
  'blink_open',
  'happy_open',
  'thinking_closed',
];

export const AVATAR_VARIANTS: AvatarVariant[] = ['full', 'upper', 'closeup'];

const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

function buildSpriteMap(subDir: string): Record<AvatarSpriteKey, string> {
  const prefix = subDir ? `${BASE_URL}avatar/${subDir}/` : `${BASE_URL}avatar/`;
  return {
    neutral_closed: `${prefix}neutral_closed.png`,
    neutral_open: `${prefix}neutral_open.png`,
    blink_closed: `${prefix}blink_closed.png`,
    blink_open: `${prefix}blink_open.png`,
    happy_open: `${prefix}happy_open.png`,
    thinking_closed: `${prefix}thinking_closed.png`,
  };
}

export const AVATAR_VARIANT_SPRITES: Record<AvatarVariant, Record<AvatarSpriteKey, string>> = {
  full: buildSpriteMap(''),
  upper: buildSpriteMap('upper'),
  closeup: buildSpriteMap('closeup'),
};

export interface CameraFraming {
  scale: number; // % (55..220)
  offsetY: number; // % (-35..45)
}

export const CAMERA_PRESETS: Record<
  CameraPreset,
  {
    label: string;
    keyHint: string;
    description: string;
    variant: AvatarVariant;
    framing: CameraFraming;
  }
> = {
  full: {
    label: '全身',
    keyHint: 'Q',
    description: '帽子〜ブーツ全体',
    variant: 'full',
    framing: { scale: 96, offsetY: 2 },
  },
  upper: {
    label: '上半身',
    keyHint: 'W',
    description: '高画質バストアップ',
    variant: 'upper',
    framing: { scale: 100, offsetY: 0 },
  },
  face: {
    label: '顔アップ',
    keyHint: 'E',
    description: '超高精細アップ',
    variant: 'closeup',
    framing: { scale: 100, offsetY: 0 },
  },
};

export interface PredictionData {
  visible: boolean;
  raceName: string;
  honmei: string; // ◎ 本命
  taikou: string; // ○ 対抗
  tanana: string; // ▲ 単穴
}

export type AivisConnectionMode = 'local' | 'cloud';

export interface AivisSpeakerStyle {
  id: number;
  speakerName: string;
  styleName: string;
  label: string;
}

export interface AivisTtsSettings {
  connectionMode: AivisConnectionMode;
  localBaseUrl: string;
  cloudApiKey: string;
  cloudModelUuid: string;
  cloudStyleId: string;
  selectedStyleId: number;
  speedScale: number; // 0.5 .. 2.0
  intonationScale: number; // 0.0 .. 2.0
  scriptText: string;
  syncWithFlip: boolean;
}

export interface TimelineClip {
  id: string;
  order: number;
  title: string;
  createdAt: number;
  duration: number; // full recorded duration in seconds
  trimStart: number; // seconds
  trimEnd: number; // seconds
  mimeType: string;
  ext: string;
  thumbnailUrl: string; // JPEG data URL
  blob: Blob;
}

export type MobileMainTab = 'studio' | 'timeline';

export const OVERLAY_FRAMES = {
  channel: `${BASE_URL}overlays/channel_frame_magical.png`,
  episode: `${BASE_URL}overlays/episode_frame_magical.png`,
} as const;

export type TitleFontStyle = 'rounded' | 'mincho';
export type ChannelTitlePosition = 'top-left' | 'top-right' | 'bottom-left' | 'center-big';
export type EpisodeTitlePosition = 'center-big' | 'center' | 'top' | 'bottom';

export interface ChannelTitleSettings {
  visible: boolean;
  text: string;
  position: ChannelTitlePosition;
  size: number; // 65..150 (%)
  fontStyle: TitleFontStyle;
}

export interface EpisodeTitleSettings {
  visible: boolean;
  episodeLabel: string;
  mainTitle: string;
  position: EpisodeTitlePosition;
  size: number; // 75..150 (%)
  fontStyle: TitleFontStyle;
}

export interface TitleTelopSettings {
  channel: ChannelTitleSettings;
  episode: EpisodeTitleSettings;
}

export const EPISODE_INTRO_DURATION_MS = 4000;

export type AvatarRenderMode = 'sprite' | 'live2d';
export type RigMotionIntensity = 'subtle' | 'normal' | 'lively';

export type RigPartKey =
  | 'back_hair'
  | 'body'
  | 'head_base'
  | 'eyes_open'
  | 'eyes_closed'
  | 'eyes_happy'
  | 'eyes_thinking'
  | 'mouth_closed'
  | 'mouth_open'
  | 'mouth_happy'
  | 'front_hair'
  | 'hat';

export const RIG_PART_KEYS: RigPartKey[] = [
  'back_hair',
  'body',
  'head_base',
  'eyes_open',
  'eyes_closed',
  'eyes_happy',
  'eyes_thinking',
  'mouth_closed',
  'mouth_open',
  'mouth_happy',
  'front_hair',
  'hat',
];

export const AVATAR_RIG_PARTS: Record<RigPartKey, string> = {
  back_hair: `${BASE_URL}avatar/rig/back_hair.png`,
  body: `${BASE_URL}avatar/rig/body.png`,
  head_base: `${BASE_URL}avatar/rig/head_base.png`,
  eyes_open: `${BASE_URL}avatar/rig/eyes_open.png`,
  eyes_closed: `${BASE_URL}avatar/rig/eyes_closed.png`,
  eyes_happy: `${BASE_URL}avatar/rig/eyes_happy.png`,
  eyes_thinking: `${BASE_URL}avatar/rig/eyes_thinking.png`,
  mouth_closed: `${BASE_URL}avatar/rig/mouth_closed.png`,
  mouth_open: `${BASE_URL}avatar/rig/mouth_open.png`,
  mouth_happy: `${BASE_URL}avatar/rig/mouth_happy.png`,
  front_hair: `${BASE_URL}avatar/rig/front_hair.png`,
  hat: `${BASE_URL}avatar/rig/hat.png`,
};

export interface RigOffsetXY {
  x: number; // px in 1024x1024 rig canvas (-30..30)
  y: number; // px in 1024x1024 rig canvas (-30..30)
}

export interface RigPartOffsets {
  hat: RigOffsetXY;
  front_hair: RigOffsetXY;
  eyes: RigOffsetXY;
  mouth: RigOffsetXY;
}

export const DEFAULT_RIG_OFFSETS: RigPartOffsets = {
  hat: { x: 0, y: 0 },
  front_hair: { x: 0, y: 0 },
  eyes: { x: 0, y: 0 },
  mouth: { x: 0, y: 0 },
};

