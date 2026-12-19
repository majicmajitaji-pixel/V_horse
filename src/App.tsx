import { destination, transfer, type Transfer } from './utils/trackTransfer';
import { saveTransfer } from './utils/clipStorage';
import { mouthPercent, type RaceAct } from './vrm/raceActs';
import { directions } from './vrm/pointing';
import { faceKeys, type Face } from './vrm/faces';
import type { FistSide } from './types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Film, Video } from 'lucide-react';
import { AvatarStage, type ActiveMonitorTab, type FlipAnimDir } from './components/AvatarStage';
import { ControlPanel } from './components/ControlPanel';
import { TimelineEditor } from './components/TimelineEditor';
import { TimelinePreviewModal } from './components/TimelinePreviewModal';
import { useAutoBlink } from './hooks/useAutoBlink';
import { useAivisTts } from './hooks/useAivisTts';
import { useMicLipSync } from './hooks/useMicLipSync';
import { useStageRecorder, type RecordedClipPayload } from './hooks/useStageRecorder';
import {
  clearEntireTimelineDb,
  deleteAudioClipFromDb,
  deleteClipFromDb,
  deleteOverlayClipFromDb,
  loadAllAudioClipsFromDb,
  loadAllClipsFromDb,
  loadAllOverlayClipsFromDb,
  saveAllClipsToDb,
  saveAudioClipToDb,
  saveClipToDb,
  saveManyAudioClipsToDb,
  saveOverlayClipToDb,
} from './utils/clipStorage';
import { inspectAudioFile, inspectOverlayFile } from './utils/mediaInspect';
import {
  createDefaultScenePresets,
  loadInitialScenePresets,
  sanitizeAvatarEngine,
  saveScenePresetsToStorage,
} from './utils/scenePresets';
import { ExportDialog } from './components/ExportDialog';
import { exportMergedTimelineVideo, type ExportSettings } from './utils/videoExporter';
import {
  DEFAULT_LIVE2D_NECK_OFFSET,
  DEFAULT_LIVE2D_SETTINGS,
  type Live2DStudioSettings,
} from './live2d/types';
import {
  CAMERA_PRESETS,
  EPISODE_INTRO_DURATION_MS,
  type AivisTimelineInsertMode,
  type AspectRatio,
  type AudioTrackClip,
  type AvatarEngineMode,
  type AvatarPose,
  type AvatarSpriteKey,
  type AvatarVariant,
  type BackgroundMode,
  type CameraPreset,
  type ChannelTitleSettings,
  type CustomImageFit,
  type EpisodeTitleSettings,
  type ExpressionMode,
  type FlipCard,
  type FullscreenMode,
  type MobileMainTab,
  type OverlayClip,
  type PredictionData,
  type ScenePreset,
  type ScenePresetSnapshot,
  type SelectedTimelineItem,
  type StudioMode,
  type TimelineClip,
  type TitleTelopSettings,
  type TrackMixerState,
} from './types';

const TITLE_TELOPS_STORAGE_KEY = 'vhorse_title_telops_v1';
const FLIPS_STORAGE_KEY = 'vhorse_flips_v1';
const PREDICTION_STORAGE_KEY = 'vhorse_prediction_v1';
const MOTION_STRENGTH_STORAGE_KEY = 'vhorse_motion_strength_v1';
const LIVE2D_SETTINGS_STORAGE_KEY = 'vhorse_live2d_settings_v1';
const AVATAR_ENGINE_STORAGE_KEY = 'vhorse_avatar_engine_v1';

function loadInitialAvatarEngine(): AvatarEngineMode {
  if (typeof window === 'undefined') return '2d-pose';
  try {
    const raw = window.localStorage.getItem(AVATAR_ENGINE_STORAGE_KEY);
    if (!raw) return '2d-pose';
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed === 'string') return sanitizeAvatarEngine(parsed);
      if (parsed && typeof parsed === 'object' && 'avatarEngine' in parsed) {
        return sanitizeAvatarEngine((parsed as { avatarEngine?: unknown }).avatarEngine);
      }
      return '2d-pose';
    } catch {
      return sanitizeAvatarEngine(raw);
    }
  } catch {
    return '2d-pose';
  }
}

function loadInitialMotionStrength(): number {
  if (typeof window === 'undefined') return 100;
  try {
    const raw = window.localStorage.getItem(MOTION_STRENGTH_STORAGE_KEY);
    if (!raw) return 100;
    const parsed = JSON.parse(raw) as { motionStrength?: number };
    if (typeof parsed.motionStrength === 'number' && Number.isFinite(parsed.motionStrength)) {
      return Math.max(30, Math.min(160, Math.round(parsed.motionStrength)));
    }
    return 100;
  } catch {
    return 100;
  }
}

function loadInitialLive2DSettings(): Live2DStudioSettings {
  if (typeof window === 'undefined') return DEFAULT_LIVE2D_SETTINGS;
  try {
    const raw = window.localStorage.getItem(LIVE2D_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LIVE2D_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Live2DStudioSettings>;
    return {
      ...DEFAULT_LIVE2D_SETTINGS,
      ...parsed,
      manualAngles: {
        ...DEFAULT_LIVE2D_SETTINGS.manualAngles,
        ...(parsed.manualAngles ?? {}),
      },
      neckOffset: {
        ...DEFAULT_LIVE2D_NECK_OFFSET,
        ...(parsed.neckOffset ?? {}),
      },
    };
  } catch {
    return DEFAULT_LIVE2D_SETTINGS;
  }
}

const DEFAULT_TITLE_TELOPS: TitleTelopSettings = {
  channel: {
    visible: false,
    text: 'V-Horse 競馬予想チャンネル',
    position: 'top-left',
    size: 100,
    fontScale: 100,
    fontStyle: 'rounded',
  },
  episode: {
    visible: false,
    episodeLabel: '第1話',
    mainTitle: '波乱の日本ダービー！\n本命はキミに決めた！',
    position: 'center',
    size: 100,
    fontScale: 100,
    fontStyle: 'rounded',
  },
};

function loadInitialTitleTelops(): TitleTelopSettings {
  if (typeof window === 'undefined') return DEFAULT_TITLE_TELOPS;
  try {
    const raw = window.localStorage.getItem(TITLE_TELOPS_STORAGE_KEY);
    if (!raw) return DEFAULT_TITLE_TELOPS;
    const parsed = JSON.parse(raw) as Partial<TitleTelopSettings>;
    const chFontScale = parsed.channel?.fontScale;
    const epFontScale = parsed.episode?.fontScale;
    return {
      channel: {
        ...DEFAULT_TITLE_TELOPS.channel,
        ...(parsed.channel ?? {}),
        fontScale:
          typeof chFontScale === 'number' && Number.isFinite(chFontScale)
            ? Math.max(70, Math.min(140, Math.round(chFontScale)))
            : 100,
      },
      episode: {
        ...DEFAULT_TITLE_TELOPS.episode,
        ...(parsed.episode ?? {}),
        fontScale:
          typeof epFontScale === 'number' && Number.isFinite(epFontScale)
            ? Math.max(70, Math.min(140, Math.round(epFontScale)))
            : 100,
      },
    };
  } catch {
    return DEFAULT_TITLE_TELOPS;
  }
}

const DEFAULT_PREDICTION: PredictionData = {
  visible: true,
  raceName: '日本ダービー (GⅠ)',
  honmei: 'ターフプリンセス',
  taikou: 'サンデーサンライズ',
  tanana: 'ゴールデンダッシュ',
  fontScale: 100,
};

function loadInitialPrediction(): PredictionData {
  if (typeof window === 'undefined') return DEFAULT_PREDICTION;
  try {
    const raw = window.localStorage.getItem(PREDICTION_STORAGE_KEY);
    if (!raw) return DEFAULT_PREDICTION;
    const parsed = JSON.parse(raw) as Partial<PredictionData>;
    return {
      ...DEFAULT_PREDICTION,
      ...parsed,
      fontScale:
        typeof parsed.fontScale === 'number' && Number.isFinite(parsed.fontScale)
          ? Math.max(75, Math.min(140, Math.round(parsed.fontScale)))
          : 100,
    };
  } catch {
    return DEFAULT_PREDICTION;
  }
}

const INITIAL_FLIPS: FlipCard[] = [
  {
    id: 'flip-1',
    ribbon: '今日の本命！',
    body: '内枠先行＋上がり最速！\n芝2400mの適性がズバ抜け',
    theme: 'turf',
    ribbonFontScale: 100,
    bodyFontScale: 100,
  },
  {
    id: 'flip-2',
    ribbon: '注目ポイント！',
    body: '最終追い切りで自己ベスト更新\n馬体重＋4kgで仕上がり万全！',
    theme: 'pink-gold',
    ribbonFontScale: 100,
    bodyFontScale: 100,
  },
  {
    id: 'flip-3',
    ribbon: '買い目まとめ',
    body: '単勝 ◎ 1点勝負！\n馬連 ◎－○▲ で手堅く狙う！',
    theme: 'turf',
    ribbonFontScale: 100,
    bodyFontScale: 100,
  },
];

function loadInitialFlips(): FlipCard[] {
  if (typeof window === 'undefined') return INITIAL_FLIPS;
  try {
    const raw = window.localStorage.getItem(FLIPS_STORAGE_KEY);
    if (!raw) return INITIAL_FLIPS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return INITIAL_FLIPS;
    const cleaned: FlipCard[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof (item as FlipCard).id === 'string') {
        const card = item as Partial<FlipCard>;
        cleaned.push({
          id: card.id as string,
          ribbon: typeof card.ribbon === 'string' ? card.ribbon : '',
          body: typeof card.body === 'string' ? card.body : '',
          theme: card.theme === 'pink-gold' ? 'pink-gold' : 'turf',
          ribbonFontScale:
            typeof card.ribbonFontScale === 'number' && Number.isFinite(card.ribbonFontScale)
              ? Math.max(60, Math.min(160, Math.round(card.ribbonFontScale)))
              : 100,
          bodyFontScale:
            typeof card.bodyFontScale === 'number' && Number.isFinite(card.bodyFontScale)
              ? Math.max(60, Math.min(160, Math.round(card.bodyFontScale)))
              : 100,
        });
      }
    }
    return cleaned.length > 0 ? cleaned : INITIAL_FLIPS;
  } catch {
    return INITIAL_FLIPS;
  }
}

const SUGGESTED_CUT_SUFFIXES = ['挨拶', '本命発表', '注目ポイント', '買い目まとめ'];

function buildSuggestedClipTitle(indexOneBased: number): string {
  const suffix = SUGGESTED_CUT_SUFFIXES[indexOneBased - 1];
  return suffix ? `カット${indexOneBased}：${suffix}` : `カット${indexOneBased}`;
}

function createClipId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `clip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatExportTimestamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes(),
  )}${pad(d.getSeconds())}`;
}

export default function App() {
  const [studioMode, setStudioMode] = useState<StudioMode>('live');
  const [recordResolution, setRecordResolution] = useState<720 | 1080>(720);
  const [recordMbps, setRecordMbps] = useState(4.5);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [avatarVisible, setAvatarVisible] = useState<boolean>(true);
  const [avatarEngine, setAvatarEngine] = useState<AvatarEngineMode>(loadInitialAvatarEngine);
  const [live2dSettings, setLive2DSettings] = useState<Live2DStudioSettings>(
    loadInitialLive2DSettings,
  );
  const [live2dCameraPreset, setLive2DCameraPreset] = useState<CameraPreset>('full');
  const live2dCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mouth, setMouth] = useState(100);
  const [fistSide, setFistSide] = useState<FistSide>('both');
  const [pointDirection, setPointDirection] = useState<import('./vrm/pointing').PointDirection | null>(null);
  const [avatarPose, setAvatarPose] = useState<AvatarPose>('normal');
  const [motionStrength, setMotionStrength] = useState<number>(loadInitialMotionStrength);
  const [vrmFace, setVrmFace] = useState<Face | null>(null);
  const [expressionMode, setExpressionMode] = useState<ExpressionMode>('normal');
  const [threshold, setThreshold] = useState<number>(18);

  // 3-Angle Camera Preset + Native Asset Variant + Fine Tuning
  const [activeCameraPreset, setActiveCameraPreset] = useState<CameraPreset | null>('full');
  const [avatarVariant, setAvatarVariant] = useState<AvatarVariant>(CAMERA_PRESETS.full.variant);
  const [scale, setScale] = useState<number>(() =>
    loadInitialAvatarEngine() === '2d-pose' ? CAMERA_PRESETS.full.framing.scale : 100,
  );
  const [offsetY, setOffsetY] = useState<number>(() =>
    loadInitialAvatarEngine() === '2d-pose' ? CAMERA_PRESETS.full.framing.offsetY : 0,
  );
  const [isSliderDragging, setIsSliderDragging] = useState<boolean>(false);

  // Backgrounds & Fullscreen
  const [backgroundMode, setBackgroundMode] = useState<BackgroundMode>('turf');
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [customBgName, setCustomBgName] = useState<string | null>(null);
  const [customImageFit, setCustomImageFit] = useState<CustomImageFit>('cover');
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenMode>('none');
  const wasInNativeFullscreenRef = useRef<boolean>(false);
  const enteredFsAtRef = useRef<number>(0);

  // Prediction Telop (persisted in localStorage including fontScale)
  const [prediction, setPrediction] = useState<PredictionData>(loadInitialPrediction);

  // TV Variety Flip Board State (persisted per-page in localStorage including font scales)
  const [flipVisible, setFlipVisible] = useState<boolean>(false);
  const [flips, setFlips] = useState<FlipCard[]>(loadInitialFlips);
  const [activeFlipIndex, setActiveFlipIndex] = useState<number>(0);
  const [flipAnimKey, setFlipAnimKey] = useState<number>(0);
  const [flipAnimDir, setFlipAnimDir] = useState<FlipAnimDir>('enter');
  const nextFlipIdRef = useRef<number>(100);

  // Scene Presets (1-click scene snapshots, persisted in localStorage)
  const [scenePresets, setScenePresets] = useState<ScenePreset[]>(loadInitialScenePresets);
  const [activeScenePresetId, setActiveScenePresetId] = useState<string | null>(null);

  // Magical Girl Title Telops (persisted in localStorage) + OP Intro Playback State
  const [titleTelops, setTitleTelops] = useState<TitleTelopSettings>(loadInitialTitleTelops);
  const [episodeIntroStartedAt, setEpisodeIntroStartedAt] = useState<number | null>(null);
  const [isEpisodeIntroPlaying, setIsEpisodeIntroPlaying] = useState<boolean>(false);
  const [episodeIntroTick, setEpisodeIntroTick] = useState<number>(0);
  const episodeIntroTimerRef = useRef<number | null>(null);

  // 4-Track Timeline Studio State (IndexedDB persisted V2 / V1 / A1 / A2 + Mixer + Export + Preview)
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const clipsRef = useRef<TimelineClip[]>(clips);
  clipsRef.current = clips;

  const [overlayClips, setOverlayClips] = useState<OverlayClip[]>([]);
  const overlayClipsRef = useRef<OverlayClip[]>(overlayClips);
  overlayClipsRef.current = overlayClips;

  const [audioClips, setAudioClips] = useState<AudioTrackClip[]>([]);
  const audioClipsRef = useRef<AudioTrackClip[]>(audioClips);
  audioClipsRef.current = audioClips;

  const a1Clips = useMemo(
    () => audioClips.filter((c) => c.track === 'a1').sort((a, b) => a.startTime - b.startTime || a.createdAt - b.createdAt),
    [audioClips],
  );
  const a2Clips = useMemo(
    () => audioClips.filter((c) => c.track === 'a2').sort((a, b) => a.startTime - b.startTime || a.createdAt - b.createdAt),
    [audioClips],
  );

  const [playheadSec, setPlaybackFrame] = useState<number>(0);
  // Explicit seeks restart scheduled audio. Rendering a frame never does.
  const [seekId, markSeek] = useState(0);
  const setPlayheadSec = useCallback((seconds: number) => {
    setPlaybackFrame(seconds);
    markSeek(id => id + 1);
  }, []);
  const playheadSecRef = useRef<number>(playheadSec);
  playheadSecRef.current = playheadSec;
  const [isTimelinePlaying, setIsTimelinePlaying] = useState<boolean>(false);
  const [activeMonitor, setActiveMonitor] = useState<ActiveMonitorTab>('source');

  const timelineTotalDuration = useMemo(() => {
    const v1End = clips.reduce(
      (sum, c) => sum + Math.max(0.2, Number((c.trimEnd - c.trimStart).toFixed(2))),
      0,
    );
    const v2End = overlayClips.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    const a1End = a1Clips.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    const a2End = a2Clips.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    return Number(Math.max(v1End, v2End, a1End, a2End).toFixed(2));
  }, [clips, overlayClips, a1Clips, a2Clips]);

  const [selectedItem, setSelectedItem] = useState<SelectedTimelineItem | null>(null);
  const [aivisInsertMode, setAivisInsertMode] = useState<AivisTimelineInsertMode>('playhead');

  const [trackMixer, setTrackMixer] = useState<TrackMixerState>({
    v2Visible: true,
    v1Visible: true,
    v1Muted: false,
    v1Volume: 100,
    a1Muted: false,
    a1Volume: 100,
    a2Muted: false,
    a2Volume: 18,
  });

  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<MobileMainTab>('studio');
  const [previewState, setPreviewState] = useState<
    null | { mode: 'all' } | { mode: 'single'; clipId: string }
  >(null);

  const [confirmExport, setConfirmExport] = useState(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportStatus, setExportStatus] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [mergedVideoUrl, setMergedVideoUrl] = useState<string | null>(null);
  const [mergedVideoExt, setMergedVideoExt] = useState<string>('mp4');
  const exportAbortRef = useRef<AbortController | null>(null);

  const tts = useAivisTts();

  const {
    isMicActive,
    isDemoTalking,
    isTalking,
    volume,
    analyser: micAnalyser,
    error: micError,
    micStream,
    startMic,
    stopMic,
    toggleDemoTalk,
    setHoldTestTalking,
  } = useMicLipSync(threshold, {
    isActive: tts.isPlayingTts,
    volume: tts.ttsVolume,
  });

  const isBlinking = useAutoBlink(expressionMode === 'normal');

  const activeSprite: AvatarSpriteKey = useMemo(() => {
    if (expressionMode === 'happy') return 'happy_open';
    if (expressionMode === 'thinking') return 'thinking_closed';
    if (isBlinking) return isTalking ? 'blink_open' : 'blink_closed';
    return isTalking ? 'neutral_open' : 'neutral_closed';
  }, [expressionMode, isBlinking, isTalking]);

  const activeFlip = flips[activeFlipIndex] ?? null;

  // Load persisted 4-track timeline clips from IndexedDB on initial mount
  useEffect(() => {
    let active = true;
    void Promise.all([
      loadAllClipsFromDb(),
      loadAllOverlayClipsFromDb(),
      loadAllAudioClipsFromDb(),
    ])
      .then(([loadedV1, loadedV2, loadedAudio]) => {
        if (!active) return;
        setClips(loadedV1);
        setOverlayClips(loadedV2);
        setAudioClips(loadedAudio);
      })
      .catch(() => {
        // IndexedDB unavailable in private browsing; operate cleanly in-memory
      });
    return () => {
      active = false;
    };
  }, []);

  // Revoke merged video blob URL on unmount/update
  useEffect(() => {
    return () => {
      if (mergedVideoUrl) URL.revokeObjectURL(mergedVideoUrl);
    };
  }, [mergedVideoUrl]);

  type Destination = { id: string; after: boolean };
  const recordingTarget = useRef<Destination | null>(null);
  const insertV1 = useCallback((payload: RecordedClipPayload, target: Destination | null,
    name?: string, original?: TimelineClip) => {
    const prev = clipsRef.current;
    const nextOrder = prev.length;
    const newClip: TimelineClip = {
      id: createClipId(),
      order: nextOrder,
      title: buildSuggestedClipTitle(nextOrder + 1),
      createdAt: Date.now(),
      duration: payload.duration,
      trimStart: 0,
      trimEnd: payload.duration,
      mimeType: payload.mimeType,
      ext: payload.ext,
      thumbnailUrl: payload.thumbnailUrl,
      blob: payload.blob,
    };
    if (name) newClip.title = name;
    const anchor = target ? prev.findIndex(c => c.id === target.id) : -1;
    const index = anchor < 0 ? prev.length : anchor + Number(target?.after);
    const copy = original ? { ...original, id: newClip.id, title: newClip.title, createdAt: newClip.createdAt } : newClip;
    const list = [...prev];
    list.splice(index, 0, copy);
    const next = list.map((clip, order) => clip.order === order ? clip : { ...clip, order });
    if (target) {
      setIsTimelinePlaying(false);
      setPlayheadSec(prev.slice(0, index).reduce((t, c) => t + Math.max(0.2, c.trimEnd - c.trimStart), 0));
      if (anchor < 0) setExportError('挿入先が削除されたため末尾に追加しました。');
    }
    clipsRef.current = next;
    setClips(next);
    setSelectedItem({ track: 'v1', id: newClip.id });
    setIsTimelineCollapsed(false);
    void (target ? saveAllClipsToDb(next) : saveClipToDb(newClip)).catch(() =>
      setExportError('V1の変更を保存できません。再読み込み前に空き容量を確認してください。'));
  }, []);

  const handleClipRecorded = useCallback((payload: RecordedClipPayload) => {
    insertV1(payload, recordingTarget.current);
    recordingTarget.current = null;
  }, [insertV1]);

  const importVideo = useCallback(async (file: File, target: Destination) => {
    const info = await inspectOverlayFile(file);
    if (info.mediaType !== 'video' || !info.thumbnailUrl) throw new Error('再生可能な動画を選択してください。');
    insertV1({ ...info, blob: file, ext: file.name.split('.').pop() || 'mp4' },
      target, file.name.replace(/\.[^.]+$/, '').slice(0, 48) || '動画');
  }, [insertV1]);



  // Persist magical title telops to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(TITLE_TELOPS_STORAGE_KEY, JSON.stringify(titleTelops));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [titleTelops]);

  // Persist per-page flip cards (including ribbon/body font scales) to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(FLIPS_STORAGE_KEY, JSON.stringify(flips));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [flips]);

  // Persist prediction board (including font scale) to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(PREDICTION_STORAGE_KEY, JSON.stringify(prediction));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [prediction]);

  // Persist user scene presets to localStorage
  useEffect(() => {
    saveScenePresetsToStorage(scenePresets);
  }, [scenePresets]);

  // Clean up OP intro timeout on unmount
  useEffect(() => {
    return () => {
      if (episodeIntroTimerRef.current !== null) {
        window.clearTimeout(episodeIntroTimerRef.current);
      }
    };
  }, []);

  const handleUpdateChannelTitle = useCallback((patch: Partial<ChannelTitleSettings>) => {
    setTitleTelops((prev) => ({
      ...prev,
      channel: { ...prev.channel, ...patch },
    }));
  }, []);

  const handleUpdateEpisodeTitle = useCallback((patch: Partial<EpisodeTitleSettings>) => {
    setTitleTelops((prev) => ({
      ...prev,
      episode: { ...prev.episode, ...patch },
    }));
  }, []);

  const handlePlayEpisodeIntro = useCallback(() => {
    if (episodeIntroTimerRef.current !== null) {
      window.clearTimeout(episodeIntroTimerRef.current);
    }
    setEpisodeIntroStartedAt(performance.now());
    setIsEpisodeIntroPlaying(true);
    setEpisodeIntroTick((prev) => prev + 1);

    episodeIntroTimerRef.current = window.setTimeout(() => {
      setIsEpisodeIntroPlaying(false);
      setEpisodeIntroStartedAt(null);
      episodeIntroTimerRef.current = null;
    }, EPISODE_INTRO_DURATION_MS);
  }, []);

  // Persist organic sway motion strength to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(
        MOTION_STRENGTH_STORAGE_KEY,
        JSON.stringify({ motionStrength }),
      );
    } catch {
      // Ignore storage errors
    }
  }, [motionStrength]);

  // Persist Live2D WebGL2 studio settings to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(LIVE2D_SETTINGS_STORAGE_KEY, JSON.stringify(live2dSettings));
    } catch {
      // Ignore storage errors
    }
  }, [live2dSettings]);

  // Persist selected avatar engine (2d-pose / live2d-webgl2 / vrm-3d) to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(AVATAR_ENGINE_STORAGE_KEY, JSON.stringify(avatarEngine));
    } catch {
      // Ignore storage errors
    }
  }, [avatarEngine]);

  const handleAvatarEngineChange = useCallback(
    (engine: AvatarEngineMode) => {
      setAvatarEngine(engine);
      if (engine === 'live2d-webgl2' || engine === 'vrm-3d') {
        setScale(100);
        setOffsetY(0);
      } else {
        const preset = activeCameraPreset ?? 'full';
        const cfg = CAMERA_PRESETS[preset];
        setAvatarVariant(cfg.variant);
        setScale(cfg.framing.scale);
        setOffsetY(cfg.framing.offsetY);
      }
    },
    [activeCameraPreset],
  );

  const handleUpdateLive2DSettings = useCallback((patch: Partial<Live2DStudioSettings>) => {
    setLive2DSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateLive2DManualAngles = useCallback(
    (patch: Partial<Live2DStudioSettings['manualAngles']>) => {
      setLive2DSettings((prev) => ({
        ...prev,
        manualAngles: { ...prev.manualAngles, ...patch },
      }));
    },
    [],
  );

  const handleResetLive2DManualAngles = useCallback(() => {
    setLive2DSettings((prev) => ({
      ...prev,
      manualAngles: { ...DEFAULT_LIVE2D_SETTINGS.manualAngles },
    }));
  }, []);

  const handleUpdateLive2DNeckOffset = useCallback(
    (patch: Partial<Live2DStudioSettings['neckOffset']>) => {
      setLive2DSettings((prev) => ({
        ...prev,
        neckOffset: { ...prev.neckOffset, ...patch },
      }));
    },
    [],
  );

  const handleResetLive2DNeckOffset = useCallback(() => {
    setLive2DSettings((prev) => ({
      ...prev,
      neckOffset: { ...DEFAULT_LIVE2D_NECK_OFFSET },
    }));
  }, []);

  const handleLive2DCanvasReady = useCallback((canvas: HTMLCanvasElement | null) => {
    live2dCanvasRef.current = canvas;
  }, []);

  const handleSelectPose = useCallback(
    (pose: AvatarPose) => {
      setFistSide('both');
      setPointDirection(null);
      setAvatarPose(pose);
      // In 2D Pose mode, ensure full-body variant is active when picking a special pose;
      // in Live2D mode, keep the user's current Q/W/E camera framing (unless zoomed on face-only)
      if (avatarEngine === '2d-pose' && pose !== 'normal' && avatarVariant !== 'full') {
        setActiveCameraPreset('full');
        setAvatarVariant('full');
        setScale(CAMERA_PRESETS.full.framing.scale);
        setOffsetY(CAMERA_PRESETS.full.framing.offsetY);
      }
    },
    [avatarEngine, avatarVariant],
  );

  const {
    isSupported: isVideoRecordSupported,
    isRecordingVideo,
    elapsedSec: recordedElapsedSec,
    recorderError,
    lastRecordedUrl,
    lastRecordedExt,
    startVideoRecording,
    stopVideoRecording,
  } = useStageRecorder(
    {
      recordResolution, recordMbps,
      aspectRatio,
      backgroundMode,
      customBgUrl,
      customImageFit,
      avatarVisible,
      avatarEngine,
      avatarPose,
      motionStrength,
      avatarVariant,
      activeSprite,
      expressionMode,
      isTalking,
      volume,
      scale,
      offsetY,
      prediction,
      flipVisible,
      activeFlip,
      titleTelops,
      episodeIntroStartedAt,
    },
    micStream,
    tts.ensureAudioStream,
    handleClipRecorded,
    live2dCanvasRef,
  );

  // Timeline CRUD & Reorder Handlers (strictly pure state updates; IndexedDB side-effects outside updaters)
  const handleRenameClip = useCallback((id: string, title: string) => {
    const prev = clipsRef.current;
    let updatedClip: TimelineClip | null = null;
    const next = prev.map((c) => {
      if (c.id !== id) return c;
      updatedClip = { ...c, title };
      return updatedClip;
    });
    clipsRef.current = next;
    setClips(next);
    if (updatedClip) {
      void saveClipToDb(updatedClip).catch(() => {});
    }
  }, []);

  const handleUpdateClipTrim = useCallback((id: string, trimStart: number, trimEnd: number) => {
    const prev = clipsRef.current;
    let updatedClip: TimelineClip | null = null;
    const next = prev.map((c) => {
      if (c.id !== id) return c;
      const safeStart = Math.max(0, Math.min(trimStart, Math.max(0, c.duration - 0.1)));
      const safeEnd = Math.max(safeStart + 0.1, Math.min(trimEnd, c.duration));
      updatedClip = {
        ...c,
        trimStart: Number(safeStart.toFixed(1)),
        trimEnd: Number(safeEnd.toFixed(1)),
      };
      return updatedClip;
    });
    clipsRef.current = next;
    setClips(next);
    if (updatedClip) {
      void saveClipToDb(updatedClip).catch(() => {});
    }
  }, []);

  const handleUpdateClipMeta = useCallback(
    (
      id: string,
      patch: Partial<Pick<TimelineClip, 'fadeInSec' | 'fadeOutSec' | 'transitionIn'>>,
    ) => {
      const prev = clipsRef.current;
      let updatedClip: TimelineClip | null = null;
      const next = prev.map((c) => {
        if (c.id !== id) return c;
        const merged = { ...c, ...patch };
        updatedClip = {
          ...merged,
          fadeInSec:
            merged.fadeInSec !== undefined
              ? Number(Math.max(0, Math.min(2.0, merged.fadeInSec)).toFixed(1))
              : undefined,
          fadeOutSec:
            merged.fadeOutSec !== undefined
              ? Number(Math.max(0, Math.min(2.0, merged.fadeOutSec)).toFixed(1))
              : undefined,
          transitionIn: merged.transitionIn
            ? {
                type: merged.transitionIn.type,
                duration: Number(
                  Math.max(0.2, Math.min(1.0, merged.transitionIn.duration || 0.4)).toFixed(1),
                ),
              }
            : undefined,
        };
        return updatedClip;
      });
      clipsRef.current = next;
      setClips(next);
      if (updatedClip) {
        void saveClipToDb(updatedClip).catch(() => {});
      }
    },
    [],
  );

  const handleSplitClip = useCallback((id: string, splitTimeInClip: number) => {
    const prev = clipsRef.current;
    const idx = prev.findIndex((c) => c.id === id);
    if (idx === -1) return;
    const src = prev[idx];
    const splitPoint = Number(
      Math.max(src.trimStart + 0.2, Math.min(src.trimEnd - 0.2, splitTimeInClip)).toFixed(1),
    );
    if (splitPoint <= src.trimStart + 0.1 || splitPoint >= src.trimEnd - 0.1) return;

    const baseTitle = src.title.replace(/\s*\((前半|後半)\)$/, '');
    const partA: TimelineClip = {
      ...src,
      title: `${baseTitle} (前半)`,
      trimEnd: splitPoint,
      fadeOutSec: 0,
    };
    const partB: TimelineClip = {
      ...src,
      id: createClipId(),
      title: `${baseTitle} (後半)`,
      trimStart: splitPoint,
      fadeInSec: 0,
      transitionIn: undefined,
      createdAt: Date.now(),
    };
    const next = [...prev];
    next.splice(idx, 1, partA, partB);
    const reindexed = next.map((clip, i) => ({ ...clip, order: i }));
    clipsRef.current = reindexed;
    setClips(reindexed);
    setSelectedItem({ track: 'v1', id: partB.id });
    void saveAllClipsToDb(reindexed).catch(() => {});
  }, []);

  const [move, setMove] = useState<Transfer | null>(null);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState('');
  const moveDialog = useRef<HTMLDialogElement>(null);
  const target = move && destination(clips, overlayClips, move);
  const isStill = target && 'mediaType' in target.clip && target.clip.mediaType === 'image';
  const requestMove = (request: Transfer) => {
    if (moving || isExporting || isRecordingVideo) return;
    setIsTimelinePlaying(false);
    setMoveError('');
    setMove(request);
    moveDialog.current?.showModal();
  };
  const confirmMove = async () => {
    if (!move || moving) return;
    setMoving(true);
    setMoveError('');
    try {
      const { main, layers, time } = await transfer(clips, overlayClips, move);
      if (clipsRef.current !== clips || overlayClipsRef.current !== overlayClips)
        throw new Error('素材が変更されました。選び直してください。');
      await saveTransfer(main, layers.find(c => c.id === move.id), move.id);
      clipsRef.current = main;
      overlayClipsRef.current = layers;
      setClips(main);
      setOverlayClips(layers);
      setSelectedItem({track: move.from === 'v1' ? 'v2' : 'v1', id: move.id});
      setPlayheadSec(time);
      setActiveMonitor('program');
      moveDialog.current?.close();
      setMove(null);
    } catch (err) {
      setMoveError('元の素材は維持しました。' + (err instanceof Error ? err.message : '移動できませんでした。'));
    } finally { setMoving(false); }
  };

  const handleMoveClip = useCallback((fromIndex: number, toIndex: number) => {
    const prev = clipsRef.current;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= prev.length ||
      toIndex >= prev.length
    ) {
      return;
    }
    const next = [...prev];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    const reindexed = next.map((clip, idx) => ({ ...clip, order: idx }));
    clipsRef.current = reindexed;
    setClips(reindexed);
    void saveAllClipsToDb(reindexed).catch(() => {});
  }, []);

  const handleDuplicateClip = useCallback((id: string) => {
    const prev = clipsRef.current;
    const idx = prev.findIndex((c) => c.id === id);
    if (idx === -1) return;
    const src = prev[idx];
    const copy: TimelineClip = {
      ...src,
      id: createClipId(),
      title: `${src.title} (コピー)`,
      createdAt: Date.now(),
    };
    const next = [...prev];
    next.splice(idx + 1, 0, copy);
    const reindexed = next.map((clip, i) => ({ ...clip, order: i }));
    clipsRef.current = reindexed;
    setClips(reindexed);
    setSelectedItem({ track: 'v1', id: copy.id });
    void saveAllClipsToDb(reindexed).catch(() => {});
  }, []);

  const handleDeleteClip = useCallback((id: string) => {
    const prev = clipsRef.current;
    const filtered = prev.filter((c) => c.id !== id);
    const reindexed = filtered.map((clip, i) => ({ ...clip, order: i }));
    clipsRef.current = reindexed;
    setClips(reindexed);
    setSelectedItem((cur) => {
      if (cur?.track !== 'v1' || cur.id !== id) return cur;
      return reindexed[0] ? { track: 'v1', id: reindexed[0].id } : null;
    });
    void deleteClipFromDb(id)
      .then(() => saveAllClipsToDb(reindexed))
      .catch(() => {});
  }, []);

  // V2 Overlay Clip Handlers
  const handleAddOverlayFile = useCallback(async (file: File, atSec: number) => {
    try {
      const inspected = await inspectOverlayFile(file);
      const baseTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 36) || 'オーバーレイ';
      const newOv: OverlayClip = {
        id: `v2-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: baseTitle,
        createdAt: Date.now(),
        mediaType: inspected.mediaType,
        startTime: Number(Math.max(0, atSec).toFixed(1)),
        duration: inspected.duration,
        trimStart: inspected.trimStart,
        trimEnd: inspected.trimEnd,
        opacity: 1.0,
        fit: 'contain',
        mimeType: inspected.mimeType,
        thumbnailUrl: inspected.thumbnailUrl,
        blob: file,
      };
      const next = [...overlayClipsRef.current, newOv];
      overlayClipsRef.current = next;
      setOverlayClips(next);
      setSelectedItem({ track: 'v2', id: newOv.id });
      setIsTimelineCollapsed(false);
      void saveOverlayClipToDb(newOv).catch(() => {});
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'V2素材の読み込みに失敗しました。');
    }
  }, []);

  const handleUpdateOverlayClip = useCallback((id: string, patch: Partial<OverlayClip>) => {
    let updated: OverlayClip | null = null;
    const next = overlayClipsRef.current.map((c) => {
      if (c.id !== id) return c;
      const merged = { ...c, ...patch };
      const safeStart = Math.max(0, Number(merged.startTime.toFixed(1)));
      const safeTrimStart = Math.max(0, Math.min(merged.trimStart, Math.max(0, merged.duration - 0.2)));
      const safeTrimEnd = Math.max(safeTrimStart + 0.2, Math.min(merged.trimEnd, merged.duration));
      updated = {
        ...merged,
        startTime: safeStart,
        trimStart: Number(safeTrimStart.toFixed(1)),
        trimEnd: Number(safeTrimEnd.toFixed(1)),
        opacity: Math.max(0.1, Math.min(1, merged.opacity)),
      };
      return updated;
    });
    overlayClipsRef.current = next;
    setOverlayClips(next);
    if (updated) {
      void saveOverlayClipToDb(updated).catch(() => {});
    }
  }, []);

  const handleDuplicateOverlayClip = useCallback((id: string) => {
    const src = overlayClipsRef.current.find((c) => c.id === id);
    if (!src) return;
    const span = Math.max(0.2, src.trimEnd - src.trimStart);
    const copy: OverlayClip = {
      ...src,
      id: `v2-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${src.title} (コピー)`,
      startTime: Number((src.startTime + span).toFixed(1)),
      createdAt: Date.now(),
    };
    const next = [...overlayClipsRef.current, copy];
    overlayClipsRef.current = next;
    setOverlayClips(next);
    setSelectedItem({ track: 'v2', id: copy.id });
    void saveOverlayClipToDb(copy).catch(() => {});
  }, []);

  const handleDeleteOverlayClip = useCallback((id: string) => {
    const next = overlayClipsRef.current.filter((c) => c.id !== id);
    overlayClipsRef.current = next;
    setOverlayClips(next);
    setSelectedItem((cur) => {
      if (cur?.track !== 'v2' || cur.id !== id) return cur;
      return next[0] ? { track: 'v2', id: next[0].id } : null;
    });
    void deleteOverlayClipFromDb(id).catch(() => {});
  }, []);

  // A1 & A2 Audio Clip Handlers
  const handleAddAudioFile = useCallback(async (track: 'a1' | 'a2', file: File, atSec: number) => {
    try {
      const inspected = await inspectAudioFile(file);
      const baseTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || (track === 'a1' ? '音声' : 'BGM');
      const hasTrackClips = audioClipsRef.current.some((c) => c.track === track);
      const defaultStart = track === 'a2' && !hasTrackClips && atSec < 0.2 ? 0 : Math.max(0, atSec);
      const newClip: AudioTrackClip = {
        id: `${track}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        track,
        title: baseTitle,
        createdAt: Date.now(),
        startTime: Number(defaultStart.toFixed(1)),
        duration: inspected.duration,
        trimStart: 0,
        trimEnd: inspected.duration,
        volume: 100,
        source: 'upload',
        mimeType: inspected.mimeType,
        blob: file,
      };
      const next = [...audioClipsRef.current, newClip];
      audioClipsRef.current = next;
      setAudioClips(next);
      setSelectedItem({ track, id: newClip.id });
      setIsTimelineCollapsed(false);
      void saveAudioClipToDb(newClip).catch(() => {});
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '音声ファイルの読み込みに失敗しました。');
    }
  }, []);

  const handleUpdateAudioClip = useCallback((id: string, patch: Partial<AudioTrackClip>) => {
    let updated: AudioTrackClip | null = null;
    const next = audioClipsRef.current.map((c) => {
      if (c.id !== id) return c;
      const merged = { ...c, ...patch };
      const safeStart = Math.max(0, Number(merged.startTime.toFixed(1)));
      const safeTrimStart = Math.max(0, Math.min(merged.trimStart, Math.max(0, merged.duration - 0.2)));
      const safeTrimEnd = Math.max(safeTrimStart + 0.2, Math.min(merged.trimEnd, merged.duration));
      updated = {
        ...merged,
        startTime: safeStart,
        trimStart: Number(safeTrimStart.toFixed(1)),
        trimEnd: Number(safeTrimEnd.toFixed(1)),
        volume: Math.max(0, Math.min(150, Math.round(merged.volume))),
      };
      return updated;
    });
    audioClipsRef.current = next;
    setAudioClips(next);
    if (updated) {
      void saveAudioClipToDb(updated).catch(() => {});
    }
  }, []);

  const handleSplitAudioClip = useCallback((id: string, splitSourceSec: number) => {
    const src = audioClipsRef.current.find((c) => c.id === id);
    if (!src) return;
    const splitPoint = Number(
      Math.max(src.trimStart + 0.2, Math.min(src.trimEnd - 0.2, splitSourceSec)).toFixed(1),
    );
    if (splitPoint <= src.trimStart + 0.1 || splitPoint >= src.trimEnd - 0.1) return;

    const firstSpan = splitPoint - src.trimStart;
    const baseTitle = src.title.replace(/\s*\((前半|後半)\)$/, '');
    const partA: AudioTrackClip = {
      ...src,
      title: `${baseTitle} (前半)`,
      trimEnd: splitPoint,
    };
    const partB: AudioTrackClip = {
      ...src,
      id: `${src.track}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${baseTitle} (後半)`,
      startTime: Number((src.startTime + firstSpan).toFixed(1)),
      trimStart: splitPoint,
      createdAt: Date.now(),
    };

    const next = audioClipsRef.current.flatMap((c) => (c.id === id ? [partA, partB] : [c]));
    audioClipsRef.current = next;
    setAudioClips(next);
    setSelectedItem({ track: src.track, id: partB.id });
    void saveManyAudioClipsToDb([partA, partB]).catch(() => {});
  }, []);

  const handleDuplicateAudioClip = useCallback((id: string) => {
    const src = audioClipsRef.current.find((c) => c.id === id);
    if (!src) return;
    const span = Math.max(0.2, src.trimEnd - src.trimStart);
    const copy: AudioTrackClip = {
      ...src,
      id: `${src.track}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${src.title} (コピー)`,
      startTime: Number((src.startTime + span).toFixed(1)),
      createdAt: Date.now(),
    };
    const next = [...audioClipsRef.current, copy];
    audioClipsRef.current = next;
    setAudioClips(next);
    setSelectedItem({ track: src.track, id: copy.id });
    void saveAudioClipToDb(copy).catch(() => {});
  }, []);

  const handleDeleteAudioClip = useCallback((id: string) => {
    const target = audioClipsRef.current.find((c) => c.id === id);
    const next = audioClipsRef.current.filter((c) => c.id !== id);
    audioClipsRef.current = next;
    setAudioClips(next);
    setSelectedItem((cur) => {
      if (!target || cur?.track !== target.track || cur.id !== id) return cur;
      const sameTrack = next.find((c) => c.track === target.track);
      return sameTrack ? { track: target.track, id: sameTrack.id } : null;
    });
    void deleteAudioClipFromDb(id).catch(() => {});
  }, []);

  // AivisSpeech Direct-to-Timeline (A1 Track) Export Handlers
  const getA1TrackEndSec = useCallback(() => {
    return audioClipsRef.current
      .filter((c) => c.track === 'a1')
      .reduce((max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)), 0);
  }, []);

  const handleAddTtsToTimelineSingle = useCallback(async () => {
    const result = await tts.synthesizeToWavClip();
    if (!result) return;

    const startTime = Number(
      (aivisInsertMode === 'playhead' ? playheadSecRef.current : getA1TrackEndSec()).toFixed(1),
    );
    const cleanLabel = result.text.replace(/\s+/g, ' ').slice(0, 42);
    const newClip: AudioTrackClip = {
      id: `a1-aivis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      track: 'a1',
      title: cleanLabel,
      createdAt: Date.now(),
      startTime,
      duration: result.duration,
      trimStart: 0,
      trimEnd: result.duration,
      volume: 100,
      source: 'aivis',
      mimeType: 'audio/wav',
      blob: result.blob,
    };

    const next = [...audioClipsRef.current, newClip];
    audioClipsRef.current = next;
    setAudioClips(next);
    setSelectedItem({ track: 'a1', id: newClip.id });
    setIsTimelineCollapsed(false);
    setPlayheadSec(Number((startTime + result.duration).toFixed(1)));
    void saveAudioClipToDb(newClip).catch(() => {});
    tts.setTtsFeedback(
      `「${cleanLabel.slice(0, 18)}${cleanLabel.length > 18 ? '…' : ''}」を A1 (${startTime.toFixed(1)}s〜 / ${result.duration.toFixed(1)}秒) へ配置しました！`,
    );
  }, [tts, aivisInsertMode, getA1TrackEndSec]);

  const handleAddTtsLinesToTimelineBatch = useCallback(async () => {
    const lines = tts.scriptLines;
    if (lines.length === 0) return;

    const results = await tts.synthesizeLinesToWavClips(lines);
    if (results.length === 0) return;

    let cursor = Number(
      (aivisInsertMode === 'playhead' ? playheadSecRef.current : getA1TrackEndSec()).toFixed(1),
    );
    const created: AudioTrackClip[] = results.map((item, idx) => {
      const startTime = Number(cursor.toFixed(1));
      cursor += item.duration + 0.15; // Natural 0.15s pause between consecutive lines
      const cleanLabel = item.text.replace(/\s+/g, ' ').slice(0, 42);
      return {
        id: `a1-aivis-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        track: 'a1',
        title: cleanLabel,
        createdAt: Date.now() + idx,
        startTime,
        duration: item.duration,
        trimStart: 0,
        trimEnd: item.duration,
        volume: 100,
        source: 'aivis',
        mimeType: 'audio/wav',
        blob: item.blob,
      };
    });

    const next = [...audioClipsRef.current, ...created];
    audioClipsRef.current = next;
    setAudioClips(next);
    setSelectedItem({ track: 'a1', id: created[created.length - 1].id });
    setIsTimelineCollapsed(false);
    setPlayheadSec(Number(cursor.toFixed(1)));
    void saveManyAudioClipsToDb(created).catch(() => {});
    tts.setTtsFeedback(`${created.length} 行のセリフを A1 トラックへ連続配置・保存しました！`);
  }, [tts, aivisInsertMode, getA1TrackEndSec]);

  const handleUpdateTrackMixer = useCallback((patch: Partial<TrackMixerState>) => {
    setTrackMixer((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleClearAllClips = useCallback(() => {
    clipsRef.current = [];
    overlayClipsRef.current = [];
    audioClipsRef.current = [];
    setClips([]);
    setOverlayClips([]);
    setAudioClips([]);
    setSelectedItem(null);
    setPlayheadSec(0);
    setPreviewState(null);
    setExportError(null);
    setMergedVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    void clearEntireTimelineDb().catch(() => {});
  }, []);

  const handleExportMergedVideo = useCallback(async (settings: ExportSettings) => {
    setConfirmExport(false);
    const hasAnyMaterial =
      clips.length > 0 || overlayClips.length > 0 || a1Clips.length > 0 || a2Clips.length > 0;
    if (!hasAnyMaterial || isExporting) return;
    setExportError(null);
    setExportProgress(1);
    setExportStatus('4トラック結合書き出しの準備中...');
    setIsExporting(true);

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const result = await exportMergedTimelineVideo({
        settings,
        clips,
        overlayClips,
        a1Clips,
        a2Clips,
        mixer: trackMixer,
        signal: controller.signal,
        onProgress: (pct, label) => {
          setExportProgress(pct);
          setExportStatus(label);
        },
      });

      const url = URL.createObjectURL(result.blob);
      setMergedVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setMergedVideoExt(result.ext);

      // Auto-trigger browser download
      const a = document.createElement('a');
      a.href = url;
      a.download = `v-horse-${settings.aspect === '9:16' ? 'portrait' : 'landscape'}-${settings.resolution}p-${formatExportTimestamp()}.${result.ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : '動画の結合書き出し中にエラーが発生しました。';
      setExportError(msg);
    } finally {
      exportAbortRef.current = null;
      setIsExporting(false);
    }
  }, [clips, overlayClips, a1Clips, a2Clips, trackMixer, isExporting]);

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const handleOpenTimeline = useCallback(() => {
    setIsTimelineCollapsed(false);
    setMobileTab('timeline');
  }, []);

  const selectCameraPreset = useCallback(
    (preset: CameraPreset) => {
      setActiveCameraPreset(preset);
      if (avatarEngine === 'live2d-webgl2' || avatarEngine === 'vrm-3d') {
        setLive2DCameraPreset(preset);
        setScale(100);
        setOffsetY(0);
        return;
      }
      const config = CAMERA_PRESETS[preset];
      setAvatarVariant(config.variant);
      setScale(config.framing.scale);
      setOffsetY(config.framing.offsetY);
      if (preset !== 'full') {
        setAvatarPose('normal');
      }
    },
    [avatarEngine],
  );

  function applyRaceAct(act: RaceAct) {
    setAvatarVisible(true);
    selectCameraPreset(act.camera);
    setAvatarPose(act.pose);
    setPointDirection(act.pose === 'point' ? act.direction : null);
    setFistSide(act.pose === 'guts' ? act.side : 'both');
    setExpressionMode('normal');
    setVrmFace(act.face);
    setMouth(act.mouth);
  }

  const handleScaleChange = useCallback((value: number) => {
    setActiveCameraPreset(null);
    setScale(value);
  }, []);

  const handleOffsetYChange = useCallback((value: number) => {
    setActiveCameraPreset(null);
    setOffsetY(value);
  }, []);

  const handleResetTransform = useCallback(() => {
    selectCameraPreset('full');
  }, [selectCameraPreset]);

  const enterFullscreen = useCallback((mode: 'obs' | 'video') => {
    wasInNativeFullscreenRef.current = false;
    enteredFsAtRef.current = performance.now();
    setFullscreenMode(mode);

    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (!document.fullscreenElement) {
      if (docEl.requestFullscreen) {
        void docEl.requestFullscreen().catch(() => {});
      } else if (docEl.webkitRequestFullscreen) {
        try {
          void docEl.webkitRequestFullscreen();
        } catch {
          // Fallback to CSS 100dvh fullscreen (iOS Safari)
        }
      }
    }
  }, []);

  const exitFullscreen = useCallback(() => {
    wasInNativeFullscreenRef.current = false;
    setFullscreenMode('none');
    const doc = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {});
    } else if (doc.webkitExitFullscreen) {
      try {
        void doc.webkitExitFullscreen();
      } catch {
        // Ignore if not in native fullscreen
      }
    }
  }, []);

  // Sync ONLY if native fullscreen stayed active and was then exited by user
  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement) {
        wasInNativeFullscreenRef.current = true;
      } else if (
        wasInNativeFullscreenRef.current &&
        performance.now() - enteredFsAtRef.current > 500
      ) {
        wasInNativeFullscreenRef.current = false;
        setFullscreenMode('none');
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Flip Board Actions
  const handleToggleFlipVisible = useCallback(() => {
    setFlipVisible((prev) => {
      if (!prev) {
        setFlipAnimDir('enter');
        setFlipAnimKey((k) => k + 1);
      }
      return !prev;
    });
  }, []);

  const speakForFlipIndex = useCallback(
    (index: number) => {
      if (!tts.settings.syncWithFlip) return;
      const line = tts.scriptLines[index];
      const flip = flips[index];
      const textToRead =
        line || (flip ? `${flip.ribbon}。${flip.body.replace(/\n+/g, '。')}` : '');
      if (textToRead.trim()) {
        if (tts.scriptLines.length > 0) {
          tts.setCurrentLineIndex((index + 1) % tts.scriptLines.length);
        }
        void tts.speakText(textToRead);
      }
    },
    [tts, flips],
  );

  const handlePrevFlip = useCallback(() => {
    if (flips.length <= 1) return;
    const nextIdx = (activeFlipIndex - 1 + flips.length) % flips.length;
    setActiveFlipIndex(nextIdx);
    setFlipAnimDir('prev');
    setFlipAnimKey((k) => k + 1);
    speakForFlipIndex(nextIdx);
  }, [flips.length, activeFlipIndex, speakForFlipIndex]);

  const handleNextFlip = useCallback(() => {
    if (flips.length <= 1) return;
    const nextIdx = (activeFlipIndex + 1) % flips.length;
    setActiveFlipIndex(nextIdx);
    setFlipAnimDir('next');
    setFlipAnimKey((k) => k + 1);
    speakForFlipIndex(nextIdx);
  }, [flips.length, activeFlipIndex, speakForFlipIndex]);

  const handleSpeakNextWithSync = useCallback(() => {
    const idx =
      tts.scriptLines.length > 0 ? tts.currentLineIndex % tts.scriptLines.length : 0;
    if (tts.settings.syncWithFlip && flips.length > 0) {
      const targetFlipIdx = idx % flips.length;
      if (!flipVisible) {
        setFlipVisible(true);
        setFlipAnimDir('enter');
      } else {
        setFlipAnimDir('next');
      }
      setActiveFlipIndex(targetFlipIdx);
      setFlipAnimKey((k) => k + 1);
    }
    void tts.speakNextLine();
  }, [tts, flips.length, flipVisible]);

  const handleAddFlip = useCallback(() => {
    const id = `flip-${Date.now()}-${nextFlipIdRef.current++}`;
    const nextCard: FlipCard = {
      id,
      ribbon: `ポイント ${flips.length + 1}`,
      body: 'ここにフリップの本文を入力',
      theme: flips.length % 2 === 0 ? 'turf' : 'pink-gold',
      ribbonFontScale: 100,
      bodyFontScale: 100,
    };
    setFlips((prev) => [...prev, nextCard]);
    setActiveFlipIndex(flips.length);
    setFlipAnimDir('next');
    setFlipAnimKey((k) => k + 1);
  }, [flips.length]);

  const handleDeleteCurrentFlip = useCallback(() => {
    if (flips.length <= 1) return;
    setFlips((prev) => prev.filter((_, idx) => idx !== activeFlipIndex));
    setActiveFlipIndex((prev) => Math.max(0, Math.min(prev, flips.length - 2)));
    setFlipAnimDir('prev');
    setFlipAnimKey((k) => k + 1);
  }, [flips.length, activeFlipIndex]);

  const handleUpdateCurrentFlip = useCallback(
    (
      patch: Partial<
        Pick<FlipCard, 'ribbon' | 'body' | 'theme' | 'ribbonFontScale' | 'bodyFontScale'>
      >,
    ) => {
      setFlips((prev) =>
        prev.map((card, idx) => (idx === activeFlipIndex ? { ...card, ...patch } : card)),
      );
    },
    [activeFlipIndex],
  );

  // Scene Presets (1-click scene recall & registration)
  const captureCurrentSceneSnapshot = useCallback((): ScenePresetSnapshot => {
    const curFlip = flips[activeFlipIndex];
    return {
      avatarVisible,
      avatarEngine,
      cameraPreset: avatarEngine !== '2d-pose' ? live2dCameraPreset : activeCameraPreset,
      avatarVariant,
      scale,
      offsetY,
      avatarPose,
      expressionMode,
      ...(avatarEngine === 'vrm-3d' ? { pointDirection, fistSide, mouth } : {}),
      vrmFace: avatarEngine === 'vrm-3d' ? vrmFace : null,
      backgroundMode,
      predictionVisible: prediction.visible,
      predictionPosition: prediction.position ?? 'top',
      predictionFontScale: prediction.fontScale ?? 100,
      flipVisible,
      activeFlipIndex,
      flipRibbonFontScale: curFlip?.ribbonFontScale ?? 100,
      flipBodyFontScale: curFlip?.bodyFontScale ?? 100,
      channelTitleVisible: titleTelops.channel.visible,
      channelTitlePosition: titleTelops.channel.position,
      episodeTitleVisible: titleTelops.episode.visible,
      episodeTitlePosition: titleTelops.episode.position,
    };
  }, [
    avatarVisible,
    avatarEngine,
    live2dCameraPreset,
    activeCameraPreset,
    avatarVariant,
    scale,
    offsetY,
    avatarPose,
    vrmFace,
    pointDirection,
    fistSide,
    mouth,
    expressionMode,
    backgroundMode,
    prediction.visible,
    prediction.position,
    prediction.fontScale,
    flipVisible,
    activeFlipIndex,
    flips,
    titleTelops.channel.visible,
    titleTelops.channel.position,
    titleTelops.episode.visible,
    titleTelops.episode.position,
  ]);

  const handleApplyScenePreset = useCallback(
    (preset: ScenePreset) => {
      const snap = preset.snapshot;
      setAvatarVisible(snap.avatarVisible);
      setAvatarEngine(sanitizeAvatarEngine(snap.avatarEngine));
      if (snap.cameraPreset) {
        setLive2DCameraPreset(snap.cameraPreset);
      }
      setActiveCameraPreset(snap.cameraPreset);
      setAvatarVariant(snap.avatarVariant);
      setScale(snap.scale);
      setOffsetY(snap.offsetY);
      setFistSide(snap.fistSide === 'left' || snap.fistSide === 'right' ? snap.fistSide : 'both');
      setPointDirection(snap.pointDirection && Object.hasOwn(directions, snap.pointDirection)
        ? snap.pointDirection : null);
      setMouth(mouthPercent(snap.mouth));
      setAvatarPose(snap.avatarPose);
      setExpressionMode(snap.expressionMode);
      setVrmFace(snap.vrmFace && faceKeys.includes(snap.vrmFace) ? snap.vrmFace : null);
      setBackgroundMode(snap.backgroundMode);

      setPrediction((prev) => ({
        ...prev,
        visible: snap.predictionVisible,
        position: snap.predictionPosition ?? prev.position,
        ...(typeof snap.predictionFontScale === 'number'
          ? { fontScale: Math.max(75, Math.min(140, Math.round(snap.predictionFontScale))) }
          : {}),
      }));

      const clampedFlipIdx =
        flips.length > 0 ? Math.max(0, Math.min(flips.length - 1, snap.activeFlipIndex)) : 0;
      setActiveFlipIndex(clampedFlipIdx);
      setFlipVisible(snap.flipVisible);
      if (snap.flipVisible) {
        setFlipAnimDir('enter');
        setFlipAnimKey((k) => k + 1);
      }
      if (
        typeof snap.flipRibbonFontScale === 'number' ||
        typeof snap.flipBodyFontScale === 'number'
      ) {
        setFlips((prev) =>
          prev.map((card, idx) =>
            idx === clampedFlipIdx
              ? {
                  ...card,
                  ...(typeof snap.flipRibbonFontScale === 'number'
                    ? {
                        ribbonFontScale: Math.max(
                          60,
                          Math.min(160, Math.round(snap.flipRibbonFontScale)),
                        ),
                      }
                    : {}),
                  ...(typeof snap.flipBodyFontScale === 'number'
                    ? {
                        bodyFontScale: Math.max(
                          60,
                          Math.min(160, Math.round(snap.flipBodyFontScale)),
                        ),
                      }
                    : {}),
                }
              : card,
          ),
        );
      }

      setTitleTelops((prev) => ({
        channel: {
          ...prev.channel,
          visible: snap.channelTitleVisible,
          ...(snap.channelTitlePosition ? { position: snap.channelTitlePosition } : {}),
        },
        episode: {
          ...prev.episode,
          visible: snap.episodeTitleVisible,
          ...(snap.episodeTitlePosition ? { position: snap.episodeTitlePosition } : {}),
        },
      }));

      setActiveScenePresetId(preset.id);
    },
    [flips.length],
  );

  const handleRegisterCurrentAsPreset = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const newPreset: ScenePreset = {
        id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        snapshot: captureCurrentSceneSnapshot(),
        updatedAt: Date.now(),
      };
      setScenePresets((prev) => [...prev, newPreset]);
      setActiveScenePresetId(newPreset.id);
    },
    [captureCurrentSceneSnapshot],
  );

  const handleOverwriteScenePreset = useCallback(
    (id: string) => {
      const snap = captureCurrentSceneSnapshot();
      setScenePresets((prev) =>
        prev.map((p) => (p.id === id ? { ...p, snapshot: snap, updatedAt: Date.now() } : p)),
      );
      setActiveScenePresetId(id);
    },
    [captureCurrentSceneSnapshot],
  );

  const handleRenameScenePreset = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setScenePresets((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: trimmed, updatedAt: Date.now() } : p)),
    );
  }, []);

  const handleDeleteScenePreset = useCallback((id: string) => {
    setScenePresets((prev) => prev.filter((p) => p.id !== id));
    setActiveScenePresetId((cur) => (cur === id ? null : cur));
  }, []);

  const handleRestoreDefaultScenePresets = useCallback(() => {
    setScenePresets(createDefaultScenePresets());
    setActiveScenePresetId(null);
  }, []);

  // Keyboard shortcuts: 1/2/3 expressions, Q/W/E camera presets, ArrowLeft/Right flip turn, Esc exit fullscreen
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && fullscreenMode !== 'none') {
        exitFullscreen();
        return;
      }

      if (previewState !== null) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditable || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const keyLower = event.key.toLowerCase();
      if (['1', '2', '3'].includes(event.key)) setVrmFace(null);
      if (event.key === '1') {
        setExpressionMode('normal');
      } else if (event.key === '2') {
        setExpressionMode('happy');
      } else if (event.key === '3') {
        setExpressionMode('thinking');
      } else if (keyLower === 'q') {
        selectCameraPreset('full');
      } else if (keyLower === 'w') {
        selectCameraPreset('upper');
      } else if (keyLower === 'e') {
        selectCameraPreset('face');
      } else if (keyLower === 'z') {
        handleSelectPose('normal');
      } else if (keyLower === 'x') {
        handleSelectPose('point');
      } else if (keyLower === 'c') {
        handleSelectPose('guts');
      } else if (keyLower === 'v') {
        handleSelectPose('think');
      } else if (event.key === 'ArrowRight' && flipVisible) {
        handleNextFlip();
      } else if (event.key === 'ArrowLeft' && flipVisible) {
        handlePrevFlip();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    fullscreenMode,
    previewState,
    exitFullscreen,
    selectCameraPreset,
    handleSelectPose,
    flipVisible,
    handleNextFlip,
    handlePrevFlip,
  ]);

  // Make page background fully transparent in OBS transparent fullscreen mode
  useEffect(() => {
    const isObsFullTransparent = fullscreenMode !== 'none' && backgroundMode === 'transparent';
    document.documentElement.classList.toggle('obs-transparent-body', isObsFullTransparent);
    document.body.classList.toggle('obs-transparent-body', isObsFullTransparent);
    return () => {
      document.documentElement.classList.remove('obs-transparent-body');
      document.body.classList.remove('obs-transparent-body');
    };
  }, [fullscreenMode, backgroundMode]);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (customBgUrl) {
        URL.revokeObjectURL(customBgUrl);
      }
    };
  }, [customBgUrl]);

  const handleCustomBgUpload = useCallback((file: File) => {
    setCustomBgUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setCustomBgName(file.name);
    setBackgroundMode('custom');
  }, []);

  const handleClearCustomBg = useCallback(() => {
    setCustomBgUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCustomBgName(null);
  }, []);

  const handleEnableObsCleanTransparent = useCallback(() => {
    setBackgroundMode('transparent');
    enterFullscreen('obs');
  }, [enterFullscreen]);

  const isFullscreen = fullscreenMode !== 'none';

  // Stop timeline playback automatically when entering fullscreen recording/OBS mode
  useEffect(() => {
    if (isFullscreen) {
      setIsTimelinePlaying(false);
    }
  }, [isFullscreen]);

  const handleToggleTimelinePlay = useCallback(() => {
    if (timelineTotalDuration <= 0) return;
    setIsTimelinePlaying((prev) => {
      if (prev) return false;
      if (playheadSecRef.current >= timelineTotalDuration - 0.05) {
        setPlayheadSec(0);
      }
      return true;
    });
  }, [timelineTotalDuration]);

  const handleRestartTimelinePlay = useCallback(() => {
    if (timelineTotalDuration <= 0) return;
    setPlayheadSec(0);
    setActiveMonitor('program');
    setMobileTab('studio');
    setIsTimelinePlaying(true);
  }, [timelineTotalDuration]);

  const handleStartSourceRecording = useCallback((target?: Destination) => {
    recordingTarget.current = target ?? null;
    setIsTimelinePlaying(false);
    setActiveMonitor('source');
    startVideoRecording();
  }, [startVideoRecording]);

  const previewClips = useMemo(() => {
    if (!previewState) return [];
    if (previewState.mode === 'all') return clips;
    const single = clips.find((c) => c.id === previewState.clipId);
    return single ? [single] : [];
  }, [previewState, clips]);

  const totalTimelineItemCount =
    clips.length + overlayClips.length + a1Clips.length + a2Clips.length;

  const canOpenPreview =
    previewState !== null &&
    (previewState.mode === 'all' ? totalTimelineItemCount > 0 : previewClips.length > 0);

  return (
    <div className={`studio-app ${isFullscreen ? 'is-fullscreen' : ''}`}>
      {!isFullscreen && (
        <header className="studio-header">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <Award size={18} />
            </div>
            <div className="brand-titles">
              <h1>V-Horse Studio</h1>
              <span className="brand-subtitle">2.5D 競馬予想 VTuber 配信・簡易編集スタジオ</span>
            </div>
          </div>

          <div className="header-status-bar">
            <span className={`status-indicator ${isMicActive || tts.isPlayingTts ? 'is-live' : ''}`}>
              <span className="status-dot" />
              {tts.isPlayingTts
                ? 'AIVIS TTS'
                : isMicActive
                  ? 'MIC ON'
                  : isDemoTalking
                    ? 'DEMO TALK'
                    : 'MIC STANDBY'}
            </span>
            <span className="shortcut-hint">
              ポーズ:<kbd>Z</kbd><kbd>X</kbd><kbd>C</kbd><kbd>V</kbd> 表情:<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 画角:<kbd>Q</kbd><kbd>W</kbd><kbd>E</kbd>
            </span>
          </div>
        </header>
      )}

      {/* Mobile Tab Switcher (Studio <-> Timeline Editor) */}
      {!isFullscreen && (
        <nav className="mobile-main-tabs" aria-label="モバイル画面切替">
          <button
            id="btn-mobile-tab-studio"
            type="button"
            className={`mobile-tab-btn ${mobileTab === 'studio' ? 'is-active' : ''}`}
            onClick={() => setMobileTab('studio')}
          >
            <Video size={15} />
            <span>収録スタジオ</span>
          </button>
          <button
            id="btn-mobile-tab-timeline"
            type="button"
            className={`mobile-tab-btn ${mobileTab === 'timeline' ? 'is-active' : ''}`}
            onClick={() => {
              setMobileTab('timeline');
              setIsTimelineCollapsed(false);
            }}
          >
            <Film size={15} />
            <span>タイムライン編集</span>
            <span className="mobile-tab-count">{totalTimelineItemCount}</span>
          </button>
        </nav>
      )}

      <main
        className={`studio-main ${isFullscreen ? 'is-fullscreen' : ''} ${
          mobileTab === 'timeline' ? 'is-mobile-hidden' : ''
        }`}
      >
        <AvatarStage
          studioMode={studioMode}
          aspectRatio={aspectRatio}
          onAspectRatioChange={setAspectRatio}
          recordResolution={recordResolution}
          avatarVisible={avatarVisible}
          onToggleAvatarVisible={() => setAvatarVisible((prev) => !prev)}
          avatarEngine={avatarEngine}
          onAvatarEngineChange={handleAvatarEngineChange}
          live2dSettings={live2dSettings}
          live2dCameraPreset={live2dCameraPreset}
          onLive2DCanvasReady={handleLive2DCanvasReady}
          fistSide={fistSide}
          pointDirection={pointDirection}
          avatarPose={avatarPose}
          motionStrength={motionStrength}
          mouth={mouth}
          speechAnalyser={tts.analyser && tts.ttsVolume >= volume ? tts.analyser : micAnalyser}
          vrmFace={vrmFace}
          expressionMode={expressionMode}
          avatarVariant={avatarVariant}
          activeSprite={activeSprite}
          isTalking={isTalking}
          volume={volume}
          scale={scale}
          offsetY={offsetY}
          isSliderDragging={isSliderDragging}
          backgroundMode={backgroundMode}
          customBgUrl={customBgUrl}
          customImageFit={customImageFit}
          prediction={prediction}
          flipVisible={flipVisible}
          activeFlip={activeFlip}
          flipAnimKey={flipAnimKey}
          flipAnimDir={flipAnimDir}
          titleTelops={titleTelops}
          isEpisodeIntroPlaying={isEpisodeIntroPlaying}
          episodeIntroTick={episodeIntroTick}
          fullscreenMode={fullscreenMode}
          onEnterFullscreen={enterFullscreen}
          onExitFullscreen={exitFullscreen}
          activeMonitor={activeMonitor}
          onActiveMonitorChange={setActiveMonitor}
          isRecordingVideo={isRecordingVideo}
          timelineClips={clips}
          overlayClips={overlayClips}
          a1Clips={a1Clips}
          a2Clips={a2Clips}
          trackMixer={trackMixer}
          playheadSec={playheadSec}
          seekId={seekId}
          timelineTotalDuration={timelineTotalDuration}
          isTimelinePlaying={isTimelinePlaying}
          onToggleTimelinePlay={handleToggleTimelinePlay}
          onRestartTimelinePlay={handleRestartTimelinePlay}
        />

        {!isFullscreen && (
          <ControlPanel
            recordResolution={recordResolution}
            recordMbps={recordMbps}
            onRecordResolution={value => {
              setRecordResolution(value);
              setRecordMbps(value === 720 ? 4.5 : 9);
            }}
            onRecordMbps={setRecordMbps}
            studioMode={studioMode}
            onStudioModeChange={setStudioMode}
            scenePresets={scenePresets}
            activeScenePresetId={activeScenePresetId}
            onApplyScenePreset={handleApplyScenePreset}
            onRegisterCurrentAsPreset={handleRegisterCurrentAsPreset}
            onOverwriteScenePreset={handleOverwriteScenePreset}
            onRenameScenePreset={handleRenameScenePreset}
            onDeleteScenePreset={handleDeleteScenePreset}
            onRestoreDefaultScenePresets={handleRestoreDefaultScenePresets}
            avatarVisible={avatarVisible}
            onToggleAvatarVisible={() => setAvatarVisible((prev) => !prev)}
            avatarEngine={avatarEngine}
            onAvatarEngineChange={handleAvatarEngineChange}
            live2dSettings={live2dSettings}
            live2dCameraPreset={live2dCameraPreset}
            onUpdateLive2DSettings={handleUpdateLive2DSettings}
            onUpdateLive2DManualAngles={handleUpdateLive2DManualAngles}
            onResetLive2DManualAngles={handleResetLive2DManualAngles}
            onUpdateLive2DNeckOffset={handleUpdateLive2DNeckOffset}
            onResetLive2DNeckOffset={handleResetLive2DNeckOffset}
            avatarPose={avatarPose}
            onSelectPose={handleSelectPose}
            fistSide={fistSide}
            pointDirection={pointDirection}
            onRaceAct={applyRaceAct}
            mouth={mouth}
            onMouth={setMouth}
            onFistSide={(side) => {
              setFistSide(side);
              setPointDirection(null);
              setAvatarPose('guts');
            }}
            onPointDirection={(direction) => {
              setPointDirection(direction);
              setAvatarPose('point');
            }}
            motionStrength={motionStrength}
            onMotionStrengthChange={setMotionStrength}
            expressionMode={expressionMode}
            vrmFace={vrmFace}
            onVrmFace={(face) => {
              setExpressionMode('normal');
              setVrmFace(face);
            }}
            onExpressionChange={setExpressionMode}
            activeCameraPreset={activeCameraPreset}
            onSelectCameraPreset={selectCameraPreset}
            scale={scale}
            offsetY={offsetY}
            onScaleChange={handleScaleChange}
            onOffsetYChange={handleOffsetYChange}
            onSliderDragChange={setIsSliderDragging}
            onResetTransform={handleResetTransform}
            isMicActive={isMicActive}
            isDemoTalking={isDemoTalking}
            isTalking={isTalking}
            volume={volume}
            threshold={threshold}
            micError={micError}
            onStartMic={() => void startMic()}
            onStopMic={stopMic}
            onToggleDemoTalk={toggleDemoTalk}
            onHoldTestTalking={setHoldTestTalking}
            onThresholdChange={setThreshold}
            backgroundMode={backgroundMode}
            onBackgroundModeChange={setBackgroundMode}
            customBgName={customBgName}
            customImageFit={customImageFit}
            onCustomBgUpload={handleCustomBgUpload}
            onClearCustomBg={handleClearCustomBg}
            onCustomImageFitChange={setCustomImageFit}
            onEnableObsCleanTransparent={handleEnableObsCleanTransparent}
            onEnterVideoFullscreen={() => enterFullscreen('video')}
            prediction={prediction}
            onPredictionChange={setPrediction}
            flipVisible={flipVisible}
            onToggleFlipVisible={handleToggleFlipVisible}
            flips={flips}
            activeFlipIndex={activeFlipIndex}
            onPrevFlip={handlePrevFlip}
            onNextFlip={handleNextFlip}
            onAddFlip={handleAddFlip}
            onDeleteCurrentFlip={handleDeleteCurrentFlip}
            onUpdateCurrentFlip={handleUpdateCurrentFlip}
            titleTelops={titleTelops}
            onUpdateChannelTitle={handleUpdateChannelTitle}
            onUpdateEpisodeTitle={handleUpdateEpisodeTitle}
            isEpisodeIntroPlaying={isEpisodeIntroPlaying}
            onPlayEpisodeIntro={handlePlayEpisodeIntro}
            isVideoRecordSupported={isVideoRecordSupported}
            isRecordingVideo={isRecordingVideo}
            recordedElapsedSec={recordedElapsedSec}
            recorderError={recorderError}
            lastRecordedUrl={lastRecordedUrl}
            lastRecordedExt={lastRecordedExt}
            onStartVideoRecording={() => handleStartSourceRecording()}
            onStopVideoRecording={stopVideoRecording}
            clipCount={totalTimelineItemCount}
            onOpenTimeline={handleOpenTimeline}
            tts={tts}
            onSpeakNextWithSync={handleSpeakNextWithSync}
            playheadSec={playheadSec}
            aivisInsertMode={aivisInsertMode}
            onAivisInsertModeChange={setAivisInsertMode}
            onAddTtsToTimelineSingle={() => void handleAddTtsToTimelineSingle()}
            onAddTtsLinesToTimelineBatch={() => void handleAddTtsLinesToTimelineBatch()}
          />
        )}
      </main>

      {!isFullscreen && (
        <TimelineEditor
          clips={clips}
          overlayClips={overlayClips}
          a1Clips={a1Clips}
          a2Clips={a2Clips}
          playheadSec={playheadSec}
          seekId={seekId}
          onPlaybackFrame={setPlaybackFrame}
          onPlayheadChange={setPlayheadSec}
          isPlaying={isTimelinePlaying}
          onIsPlayingChange={setIsTimelinePlaying}
          selectedItem={selectedItem}
          onSelectItem={setSelectedItem}
          mixer={trackMixer}
          onUpdateMixer={handleUpdateTrackMixer}
          onRenameClip={handleRenameClip}
          onUpdateClipTrim={handleUpdateClipTrim}
          onUpdateClipMeta={handleUpdateClipMeta}
          onSplitClip={handleSplitClip}
          onTransfer={requestMove}
          onMoveClip={handleMoveClip}
          onDuplicateClip={handleDuplicateClip}
          onDeleteClip={handleDeleteClip}
          onPreviewSingle={(clipId) => {
            setIsTimelinePlaying(false);
            setPreviewState({ mode: 'single', clipId });
          }}
          onAddOverlayFile={(file, atSec) => void handleAddOverlayFile(file, atSec)}
          onUpdateOverlayClip={handleUpdateOverlayClip}
          onDuplicateOverlayClip={handleDuplicateOverlayClip}
          onDeleteOverlayClip={handleDeleteOverlayClip}
          onAddAudioFile={(track, file, atSec) => void handleAddAudioFile(track, file, atSec)}
          onUpdateAudioClip={handleUpdateAudioClip}
          onSplitAudioClip={handleSplitAudioClip}
          onDuplicateAudioClip={handleDuplicateAudioClip}
          onDeleteAudioClip={handleDeleteAudioClip}
          onClearAllClips={handleClearAllClips}
          onPreviewAll={handleRestartTimelinePlay}
          isVideoRecordSupported={isVideoRecordSupported}
          isRecordingVideo={isRecordingVideo}
          recordedElapsedSec={recordedElapsedSec}
          onStartClipRecording={() => handleStartSourceRecording()}
          onInsertRecording={handleStartSourceRecording}
          onImportVideo={importVideo}
          onInsertCopy={(clip, target) => insertV1(clip, target, clip.title + '（コピー）', clip)}
          onStopClipRecording={stopVideoRecording}
          isExporting={isExporting}
          exportProgress={exportProgress}
          exportStatus={exportStatus}
          exportError={exportError}
          mergedVideoUrl={mergedVideoUrl}
          mergedVideoExt={mergedVideoExt}
          onExportMerged={() => {
            setIsTimelinePlaying(false);
            setConfirmExport(true);
          }}
          onCancelExport={handleCancelExport}
          isCollapsed={isTimelineCollapsed}
          onToggleCollapsed={() => setIsTimelineCollapsed((prev) => !prev)}
          isMobileVisible={mobileTab === 'timeline'}
          shortcutsEnabled={!isFullscreen && previewState === null}
        />
      )}

      <dialog ref={moveDialog} id="move-track" className="export-dialog" aria-label="トラック間の移動"
        onCancel={e => { if (moving) e.preventDefault(); else setMove(null); }}
        onKeyDown={e => e.stopPropagation()}>
        {move && target && <>
          <h2>{move.from === 'v1' ? 'V2に移動' : 'V1に移動'}</h2>
          <p>{target.clip.title}</p>
          <output><b>{move.from === 'v1' ? 'V2に重ねる' : target.index === clips.length ? 'V1の末尾' :
            'V1のカット #' + (target.index + 1) + ' の前'}　{target.time.toFixed(2)} 秒</b></output>
          <p>{move.from === 'v1'
            ? 'V1の空きは詰まります。V2では動画の音声は再生・書き出しされません。'
            : '最も近いカットの境界に挿入し、後続のV1映像を後ろへずらします。'}</p>
          {isStill && <p>画像は表示時間分の動画に変換します。透明部分は黒くなります。V2に戻すと元画像を復元します。</p>}
          <p>A1・A2と他のV2素材の開始位置は変わりません。</p>
          {moveError && <p role="alert">{moveError}</p>}
          <footer>
            <button disabled={moving} onClick={() => { moveDialog.current?.close(); setMove(null); }}>キャンセル</button>
            <button id="confirm-transfer" style={{background:'#146341'}} disabled={moving}
              onClick={confirmMove}>{moving ? (isStill ? '動画に変換中…' : '保存中…') : '移動する'}</button>
          </footer>
        </>}
      </dialog>
      {confirmExport && (
        <ExportDialog clips={clips} overlays={overlayClips} fallback={aspectRatio}
          duration={timelineTotalDuration} onCancel={() => setConfirmExport(false)}
          onStart={settings => void handleExportMergedVideo(settings)} />
      )}

      {canOpenPreview && previewState && (
        <TimelinePreviewModal
          clips={previewClips}
          overlayClips={overlayClips}
          a1Clips={a1Clips}
          a2Clips={a2Clips}
          mixer={trackMixer}
          mode={previewState.mode}
          onClose={() => setPreviewState(null)}
        />
      )}
    </div>
  );
}
