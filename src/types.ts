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
  ribbonFontScale?: number; // 60..160 (%)
  bodyFontScale?: number; // 60..160 (%)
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
  position?: 'top' | 'center' | 'bottom';
  visible: boolean;
  raceName: string;
  honmei: string; // ◎ 本命
  taikou: string; // ○ 対抗
  tanana: string; // ▲ 単穴
  fontScale?: number; // 75..140 (%)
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

export type TransitionType =
  | 'none'
  | 'dissolve'
  | 'dip-black'
  | 'dip-white'
  | 'slide'
  | 'zoom';

export interface ClipTransition {
  type: TransitionType;
  duration: number; // 0.2..1.0 seconds (default 0.4)
}

export const TRANSITION_OPTIONS: Array<{
  type: TransitionType;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { type: 'none', label: 'なし（ハードカット）', shortLabel: 'なし', description: '通常のカット切り替え' },
  { type: 'dissolve', label: 'クロスディゾルブ', shortLabel: 'ディゾルブ', description: '前後が滑らかに溶け合う' },
  { type: 'dip-black', label: '暗転フェード', shortLabel: '暗転', description: '黒に落ちて次カットへ' },
  { type: 'dip-white', label: 'ホワイトフラッシュ', shortLabel: '白フラッシュ', description: '白く光って決めカットへ' },
  { type: 'slide', label: 'スライド', shortLabel: 'スライド', description: '右から左へ勢いよく切替' },
  { type: 'zoom', label: 'ズーム切り替え', shortLabel: 'ズーム', description: 'ショート動画向けズーム切替' },
];

export interface TimelineClip {
  still?: { blob: Blob; duration: number };
  id: string;
  order: number;
  title: string;
  createdAt: number;
  duration: number; // full recorded duration in seconds
  trimStart: number; // seconds
  trimEnd: number; // seconds
  fadeInSec?: number; // 0.0..2.0 seconds
  fadeOutSec?: number; // 0.0..2.0 seconds
  transitionIn?: ClipTransition; // transition entering this clip from previous V1 clip
  mimeType: string;
  ext: string;
  thumbnailUrl: string; // JPEG data URL
  blob: Blob;
}

export type TimelineTrackKind = 'v2' | 'v1' | 'a1' | 'a2';

export interface OverlayClip {
  id: string;
  title: string;
  createdAt: number;
  mediaType: 'image' | 'video';
  startTime: number; // seconds on timeline (>= 0)
  duration: number; // full source duration (video) or max editable duration (image)
  trimStart: number; // seconds
  trimEnd: number; // seconds (display span = trimEnd - trimStart)
  fadeInSec?: number; // 0.0..2.0 seconds
  fadeOutSec?: number; // 0.0..2.0 seconds
  opacity: number; // 0.1..1.0
  fit: 'contain' | 'cover';
  mimeType: string;
  thumbnailUrl: string;
  blob: Blob;
}

export interface AudioTrackClip {
  id: string;
  track: 'a1' | 'a2';
  title: string;
  createdAt: number;
  startTime: number; // seconds on timeline (>= 0)
  duration: number; // full decoded audio duration in seconds
  trimStart: number; // seconds
  trimEnd: number; // seconds
  fadeInSec?: number; // 0.0..3.0 seconds
  fadeOutSec?: number; // 0.0..3.0 seconds
  volume: number; // per-clip multiplier % (0..150, default 100)
  source: 'aivis' | 'upload';
  mimeType: string;
  blob: Blob;
}

export type SelectedTimelineItem =
  | { track: 'v1'; id: string }
  | { track: 'v2'; id: string }
  | { track: 'a1'; id: string }
  | { track: 'a2'; id: string };

export interface TrackMixerState {
  v2Visible: boolean;
  v1Visible: boolean;
  v1Muted: boolean;
  v1Volume: number; // 0..100
  a1Muted: boolean;
  a1Volume: number; // 0..150
  a2Muted: boolean;
  a2Volume: number; // 0..100
}

export type AivisTimelineInsertMode = 'playhead' | 'a1-end';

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
  fontScale?: number; // 70..140 (%) fine-tune multiplier on auto-fit text
  fontStyle: TitleFontStyle;
}

export interface EpisodeTitleSettings {
  visible: boolean;
  episodeLabel: string;
  mainTitle: string;
  position: EpisodeTitlePosition;
  size: number; // 75..150 (%)
  fontScale?: number; // 70..140 (%) fine-tune multiplier on auto-fit text
  fontStyle: TitleFontStyle;
}

export interface TitleTelopSettings {
  channel: ChannelTitleSettings;
  episode: EpisodeTitleSettings;
}

export const EPISODE_INTRO_DURATION_MS = 4000;

export type AvatarEngineMode = '2d-pose' | 'live2d-webgl2' | 'vrm-3d';

export type AvatarPose = 'normal' | 'point' | 'guts' | 'think';

export type SpecialPoseKey = Exclude<AvatarPose, 'normal'>;

export const SPECIAL_POSE_KEYS: SpecialPoseKey[] = ['point', 'guts', 'think'];

export const AVATAR_POSE_OPTIONS: Array<{
  pose: AvatarPose;
  label: string;
  sub: string;
  keyHint: string;
}> = [
  { pose: 'normal', label: '通常', sub: '自動まばたき＋口パク', keyHint: 'Z' },
  { pose: 'point', label: '指差し解説', sub: 'ここがポイント！', keyHint: 'X' },
  { pose: 'guts', label: 'ガッツポーズ', sub: '的中！本命はコレ！', keyHint: 'C' },
  { pose: 'think', label: '考えポーズ', sub: 'うーん、展開は…', keyHint: 'V' },
];

export const AVATAR_POSE_SPRITES: Record<SpecialPoseKey, { closed: string; open: string }> = {
  point: {
    closed: `${BASE_URL}avatar/poses/point_closed.png`,
    open: `${BASE_URL}avatar/poses/point_open.png`,
  },
  guts: {
    closed: `${BASE_URL}avatar/poses/guts_closed.png`,
    open: `${BASE_URL}avatar/poses/guts_open.png`,
  },
  think: {
    closed: `${BASE_URL}avatar/poses/think_closed.png`,
    open: `${BASE_URL}avatar/poses/think_open.png`,
  },
};

export interface ScenePresetSnapshot {
  avatarVisible: boolean;
  avatarEngine: AvatarEngineMode;
  cameraPreset: CameraPreset | null;
  avatarVariant: AvatarVariant;
  scale: number;
  offsetY: number;
  avatarPose: AvatarPose;
  mouth?: number;
  fistSide?: FistSide;
  pointDirection?: import('./vrm/pointing').PointDirection | null;
  vrmFace?: import('./vrm/faces').Face | null;
  expressionMode: ExpressionMode;
  backgroundMode: BackgroundMode;
  predictionVisible: boolean;
  predictionPosition?: PredictionData['position'];
  predictionFontScale?: number;
  flipVisible: boolean;
  activeFlipIndex: number;
  flipRibbonFontScale?: number;
  flipBodyFontScale?: number;
  channelTitleVisible: boolean;
  channelTitlePosition?: ChannelTitlePosition;
  episodeTitleVisible: boolean;
  episodeTitlePosition?: EpisodeTitlePosition;
}

export interface ScenePreset {
  id: string;
  name: string;
  snapshot: ScenePresetSnapshot;
  updatedAt: number;
}




// Viewer-relative side for the 3D celebration pose.
export type FistSide = 'both' | 'left' | 'right';
