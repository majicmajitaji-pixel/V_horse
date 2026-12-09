export type StudioMode = 'live' | 'video';

export type FullscreenMode = 'none' | 'obs' | 'video';

export type ExpressionMode = 'normal' | 'happy' | 'thinking';

export type AspectRatio = '9:16' | '16:9';

export type CameraPreset = 'full' | 'upper' | 'face';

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

const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export const AVATAR_SPRITES: Record<AvatarSpriteKey, string> = {
  neutral_closed: `${BASE_URL}avatar/neutral_closed.png`,
  neutral_open: `${BASE_URL}avatar/neutral_open.png`,
  blink_closed: `${BASE_URL}avatar/blink_closed.png`,
  blink_open: `${BASE_URL}avatar/blink_open.png`,
  happy_open: `${BASE_URL}avatar/happy_open.png`,
  thinking_closed: `${BASE_URL}avatar/thinking_closed.png`,
};

export interface CameraFraming {
  scale: number; // % (50..360)
  offsetY: number; // % of stage height (-30..50)
}

export const CAMERA_PRESETS: Record<
  CameraPreset,
  { label: string; keyHint: string; description: string; framing: CameraFraming }
> = {
  full: {
    label: '全身',
    keyHint: 'Q',
    description: '帽子〜ブーツ全体',
    framing: { scale: 94, offsetY: 5 },
  },
  upper: {
    label: '上半身',
    keyHint: 'W',
    description: '胸〜腰トーク用',
    framing: { scale: 180, offsetY: 7 },
  },
  face: {
    label: '顔アップ',
    keyHint: 'E',
    description: '決めカット用',
    framing: { scale: 290, offsetY: 9 },
  },
};

export interface PredictionData {
  visible: boolean;
  raceName: string;
  honmei: string; // ◎ 本命
  taikou: string; // ○ 対抗
  tanana: string; // ▲ 単穴
}
