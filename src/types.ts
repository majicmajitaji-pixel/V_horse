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

export const AVATAR_SPRITES: Record<AvatarSpriteKey, string> = {
  neutral_closed: '/avatar/neutral_closed.png',
  neutral_open: '/avatar/neutral_open.png',
  blink_closed: '/avatar/blink_closed.png',
  blink_open: '/avatar/blink_open.png',
  happy_open: '/avatar/happy_open.png',
  thinking_closed: '/avatar/thinking_closed.png',
};

export interface PredictionData {
  visible: boolean;
  raceName: string;
  honmei: string; // ◎ 本命
  taikou: string; // ○ 対抗
  tanana: string; // ▲ 単穴
}
