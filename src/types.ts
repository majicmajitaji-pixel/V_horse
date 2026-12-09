export type ExpressionMode = 'normal' | 'happy' | 'thinking';

export type AspectRatio = '9:16' | '16:9';

export type BackgroundMode = 'turf' | 'chroma' | 'custom' | 'transparent';

export type CustomImageFit = 'cover' | 'contain';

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

export interface PredictionData {
  visible: boolean;
  raceName: string;
  honmei: string; // ◎ 本命
  taikou: string; // ○ 対抗
  tanana: string; // ▲ 単穴
}
