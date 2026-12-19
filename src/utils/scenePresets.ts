import type { ScenePreset, ScenePresetSnapshot } from '../types';

export const SCENE_PRESETS_STORAGE_KEY = 'vhorse_scene_presets_v1';

export function createDefaultScenePresets(): ScenePreset[] {
  const now = Date.now();
  return [
    {
      id: 'preset-op-eyecatch',
      name: 'OPアイキャッチ',
      updatedAt: now,
      snapshot: {
        avatarVisible: false,
        avatarEngine: '2d-pose',
        cameraPreset: 'full',
        avatarVariant: 'full',
        scale: 96,
        offsetY: 2,
        avatarPose: 'normal',
        expressionMode: 'normal',
        backgroundMode: 'turf',
        predictionVisible: false,
        flipVisible: false,
        activeFlipIndex: 0,
        channelTitleVisible: false,
        episodeTitleVisible: true,
        episodeTitlePosition: 'center-big',
      },
    },
    {
      id: 'preset-point-explain',
      name: 'ポイント解説',
      updatedAt: now,
      snapshot: {
        avatarVisible: true,
        avatarEngine: '2d-pose',
        cameraPreset: 'upper',
        avatarVariant: 'full',
        scale: 132,
        offsetY: 16,
        avatarPose: 'point',
        expressionMode: 'normal',
        backgroundMode: 'turf',
        predictionVisible: false,
        flipVisible: true,
        activeFlipIndex: 0,
        flipRibbonFontScale: 100,
        flipBodyFontScale: 100,
        channelTitleVisible: false,
        episodeTitleVisible: false,
      },
    },
    {
      id: 'preset-prediction-board',
      name: '予想印発表',
      updatedAt: now,
      snapshot: {
        avatarVisible: true,
        avatarEngine: '2d-pose',
        cameraPreset: 'upper',
        avatarVariant: 'full',
        scale: 126,
        offsetY: 20,
        avatarPose: 'think',
        expressionMode: 'thinking',
        backgroundMode: 'turf',
        predictionVisible: true,
        predictionFontScale: 100,
        flipVisible: false,
        activeFlipIndex: 0,
        channelTitleVisible: false,
        episodeTitleVisible: false,
      },
    },
    {
      id: 'preset-bet-announce',
      name: '買い目発表',
      updatedAt: now,
      snapshot: {
        avatarVisible: true,
        avatarEngine: '2d-pose',
        cameraPreset: 'upper',
        avatarVariant: 'full',
        scale: 130,
        offsetY: 16,
        avatarPose: 'guts',
        expressionMode: 'happy',
        backgroundMode: 'turf',
        predictionVisible: false,
        flipVisible: true,
        activeFlipIndex: 2,
        flipRibbonFontScale: 115,
        flipBodyFontScale: 125,
        channelTitleVisible: false,
        episodeTitleVisible: false,
      },
    },
    {
      id: 'preset-outro-promo',
      name: '締め・告知',
      updatedAt: now,
      snapshot: {
        avatarVisible: true,
        avatarEngine: '2d-pose',
        cameraPreset: 'upper',
        avatarVariant: 'upper',
        scale: 100,
        offsetY: 0,
        avatarPose: 'normal',
        expressionMode: 'happy',
        backgroundMode: 'turf',
        predictionVisible: false,
        flipVisible: false,
        activeFlipIndex: 0,
        channelTitleVisible: true,
        channelTitlePosition: 'top-left',
        episodeTitleVisible: false,
      },
    },
  ];
}

function isValidSnapshot(raw: unknown): raw is ScenePresetSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<ScenePresetSnapshot>;
  return (
    typeof s.avatarVisible === 'boolean' &&
    typeof s.scale === 'number' &&
    typeof s.offsetY === 'number' &&
    typeof s.predictionVisible === 'boolean' &&
    typeof s.flipVisible === 'boolean'
  );
}

export function sanitizeAvatarEngine(raw: unknown): ScenePresetSnapshot['avatarEngine'] {
  if (raw === 'live2d-webgl2' || raw === 'vrm-3d' || raw === '2d-pose') {
    return raw;
  }
  return '2d-pose';
}

export function loadInitialScenePresets(): ScenePreset[] {
  if (typeof window === 'undefined') return createDefaultScenePresets();
  try {
    const raw = window.localStorage.getItem(SCENE_PRESETS_STORAGE_KEY);
    if (!raw) return createDefaultScenePresets();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return createDefaultScenePresets();

    const sanitized: ScenePreset[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as ScenePreset).id === 'string' &&
        typeof (item as ScenePreset).name === 'string' &&
        isValidSnapshot((item as ScenePreset).snapshot)
      ) {
        sanitized.push({
          id: (item as ScenePreset).id,
          name: (item as ScenePreset).name.trim() || '無題の演出',
          snapshot: {
            avatarVisible: (item as ScenePreset).snapshot.avatarVisible,
            avatarEngine: sanitizeAvatarEngine((item as ScenePreset).snapshot.avatarEngine),
            cameraPreset: (item as ScenePreset).snapshot.cameraPreset ?? null,
            avatarVariant: (item as ScenePreset).snapshot.avatarVariant ?? 'full',
            scale: Math.max(55, Math.min(220, Math.round((item as ScenePreset).snapshot.scale))),
            offsetY: Math.max(-35, Math.min(45, Math.round((item as ScenePreset).snapshot.offsetY))),
            avatarPose: (item as ScenePreset).snapshot.avatarPose ?? 'normal',
            mouth: (item as ScenePreset).snapshot.mouth,
            fistSide: (item as ScenePreset).snapshot.fistSide,
            pointDirection: (item as ScenePreset).snapshot.pointDirection,
            vrmFace: (item as ScenePreset).snapshot.vrmFace,
            expressionMode: (item as ScenePreset).snapshot.expressionMode ?? 'normal',
            backgroundMode: (item as ScenePreset).snapshot.backgroundMode ?? 'turf',
            predictionVisible: (item as ScenePreset).snapshot.predictionVisible,
            predictionPosition: (item as ScenePreset).snapshot.predictionPosition,
            predictionFontScale: (item as ScenePreset).snapshot.predictionFontScale,
            flipVisible: (item as ScenePreset).snapshot.flipVisible,
            activeFlipIndex: Math.max(0, Math.floor((item as ScenePreset).snapshot.activeFlipIndex ?? 0)),
            flipRibbonFontScale: (item as ScenePreset).snapshot.flipRibbonFontScale,
            flipBodyFontScale: (item as ScenePreset).snapshot.flipBodyFontScale,
            channelTitleVisible: Boolean((item as ScenePreset).snapshot.channelTitleVisible),
            channelTitlePosition: (item as ScenePreset).snapshot.channelTitlePosition,
            episodeTitleVisible: Boolean((item as ScenePreset).snapshot.episodeTitleVisible),
            episodeTitlePosition: (item as ScenePreset).snapshot.episodeTitlePosition,
          },
          updatedAt:
            typeof (item as ScenePreset).updatedAt === 'number'
              ? (item as ScenePreset).updatedAt
              : Date.now(),
        });
      }
    }
    return sanitized;
  } catch {
    return createDefaultScenePresets();
  }
}

export function saveScenePresetsToStorage(presets: ScenePreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCENE_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

export function summarizeScenePreset(snap: ScenePresetSnapshot): string[] {
  const tags: string[] = [];
  if (!snap.avatarVisible) {
    tags.push('キャラOFF');
  } else {
    if (snap.avatarEngine === 'live2d-webgl2') tags.push('Live2D');
    else if (snap.avatarEngine === 'vrm-3d') tags.push('3D');
    const poseLabel: Record<ScenePresetSnapshot['avatarPose'], string> = {
      normal: snap.expressionMode === 'happy' ? '笑顔' : snap.expressionMode === 'thinking' ? '考え顔' : '通常',
      point: '指差し',
      guts: 'ガッツ',
      think: '考えポーズ',
    };
    tags.push(poseLabel[snap.avatarPose]);
  }
  if (snap.episodeTitleVisible) tags.push('回タイトル');
  if (snap.channelTitleVisible) tags.push('CH名');
  if (snap.predictionVisible) tags.push('予想ボード');
  if (snap.flipVisible) tags.push(`フリップ#${snap.activeFlipIndex + 1}`);
  return tags.slice(0, 3);
}
