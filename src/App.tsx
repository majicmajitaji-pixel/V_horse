import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Film, Video } from 'lucide-react';
import { AvatarStage, type FlipAnimDir } from './components/AvatarStage';
import { ControlPanel } from './components/ControlPanel';
import { TimelineEditor } from './components/TimelineEditor';
import { TimelinePreviewModal } from './components/TimelinePreviewModal';
import { useAutoBlink } from './hooks/useAutoBlink';
import { useAivisTts } from './hooks/useAivisTts';
import { useMicLipSync } from './hooks/useMicLipSync';
import { useStageRecorder, type RecordedClipPayload } from './hooks/useStageRecorder';
import {
  clearAllClipsFromDb,
  deleteClipFromDb,
  loadAllClipsFromDb,
  saveAllClipsToDb,
  saveClipToDb,
} from './utils/clipStorage';
import { exportMergedTimelineVideo } from './utils/videoExporter';
import {
  DEFAULT_LIVE2D_NECK_OFFSET,
  DEFAULT_LIVE2D_SETTINGS,
  type Live2DStudioSettings,
} from './live2d/types';
import {
  CAMERA_PRESETS,
  EPISODE_INTRO_DURATION_MS,
  type AspectRatio,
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
  type PredictionData,
  type StudioMode,
  type TimelineClip,
  type TitleTelopSettings,
} from './types';

const TITLE_TELOPS_STORAGE_KEY = 'vhorse_title_telops_v1';
const MOTION_STRENGTH_STORAGE_KEY = 'vhorse_motion_strength_v1';
const LIVE2D_SETTINGS_STORAGE_KEY = 'vhorse_live2d_settings_v1';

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
    fontStyle: 'rounded',
  },
  episode: {
    visible: false,
    episodeLabel: '第1話',
    mainTitle: '波乱の日本ダービー！\n本命はキミに決めた！',
    position: 'center',
    size: 100,
    fontStyle: 'rounded',
  },
};

function loadInitialTitleTelops(): TitleTelopSettings {
  if (typeof window === 'undefined') return DEFAULT_TITLE_TELOPS;
  try {
    const raw = window.localStorage.getItem(TITLE_TELOPS_STORAGE_KEY);
    if (!raw) return DEFAULT_TITLE_TELOPS;
    const parsed = JSON.parse(raw) as Partial<TitleTelopSettings>;
    return {
      channel: {
        ...DEFAULT_TITLE_TELOPS.channel,
        ...(parsed.channel ?? {}),
      },
      episode: {
        ...DEFAULT_TITLE_TELOPS.episode,
        ...(parsed.episode ?? {}),
      },
    };
  } catch {
    return DEFAULT_TITLE_TELOPS;
  }
}

const INITIAL_FLIPS: FlipCard[] = [
  {
    id: 'flip-1',
    ribbon: '今日の本命！',
    body: '内枠先行＋上がり最速！\n芝2400mの適性がズバ抜け',
    theme: 'turf',
  },
  {
    id: 'flip-2',
    ribbon: '注目ポイント！',
    body: '最終追い切りで自己ベスト更新\n馬体重＋4kgで仕上がり万全！',
    theme: 'pink-gold',
  },
  {
    id: 'flip-3',
    ribbon: '買い目まとめ',
    body: '単勝 ◎ 1点勝負！\n馬連 ◎－○▲ で手堅く狙う！',
    theme: 'turf',
  },
];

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
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [avatarVisible, setAvatarVisible] = useState<boolean>(true);
  const [avatarEngine, setAvatarEngine] = useState<AvatarEngineMode>('2d-pose');
  const [live2dSettings, setLive2DSettings] = useState<Live2DStudioSettings>(
    loadInitialLive2DSettings,
  );
  const [live2dCameraPreset, setLive2DCameraPreset] = useState<CameraPreset>('full');
  const live2dCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [avatarPose, setAvatarPose] = useState<AvatarPose>('normal');
  const [motionStrength, setMotionStrength] = useState<number>(loadInitialMotionStrength);
  const [expressionMode, setExpressionMode] = useState<ExpressionMode>('normal');
  const [threshold, setThreshold] = useState<number>(18);

  // 3-Angle Camera Preset + Native Asset Variant + Fine Tuning
  const [activeCameraPreset, setActiveCameraPreset] = useState<CameraPreset | null>('full');
  const [avatarVariant, setAvatarVariant] = useState<AvatarVariant>(CAMERA_PRESETS.full.variant);
  const [scale, setScale] = useState<number>(CAMERA_PRESETS.full.framing.scale);
  const [offsetY, setOffsetY] = useState<number>(CAMERA_PRESETS.full.framing.offsetY);
  const [isSliderDragging, setIsSliderDragging] = useState<boolean>(false);

  // Backgrounds & Fullscreen
  const [backgroundMode, setBackgroundMode] = useState<BackgroundMode>('turf');
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [customBgName, setCustomBgName] = useState<string | null>(null);
  const [customImageFit, setCustomImageFit] = useState<CustomImageFit>('cover');
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenMode>('none');
  const wasInNativeFullscreenRef = useRef<boolean>(false);
  const enteredFsAtRef = useRef<number>(0);

  // Prediction Telop
  const [prediction, setPrediction] = useState<PredictionData>({
    visible: true,
    raceName: '日本ダービー (GⅠ)',
    honmei: 'ターフプリンセス',
    taikou: 'サンデーサンライズ',
    tanana: 'ゴールデンダッシュ',
  });

  // TV Variety Flip Board State
  const [flipVisible, setFlipVisible] = useState<boolean>(false);
  const [flips, setFlips] = useState<FlipCard[]>(INITIAL_FLIPS);
  const [activeFlipIndex, setActiveFlipIndex] = useState<number>(0);
  const [flipAnimKey, setFlipAnimKey] = useState<number>(0);
  const [flipAnimDir, setFlipAnimDir] = useState<FlipAnimDir>('enter');
  const nextFlipIdRef = useRef<number>(4);

  // Magical Girl Title Telops (persisted in localStorage) + OP Intro Playback State
  const [titleTelops, setTitleTelops] = useState<TitleTelopSettings>(loadInitialTitleTelops);
  const [episodeIntroStartedAt, setEpisodeIntroStartedAt] = useState<number | null>(null);
  const [isEpisodeIntroPlaying, setIsEpisodeIntroPlaying] = useState<boolean>(false);
  const [episodeIntroTick, setEpisodeIntroTick] = useState<number>(0);
  const episodeIntroTimerRef = useRef<number | null>(null);

  // Timeline Studio State (IndexedDB persisted clips + BGM + Export + Preview)
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const clipsRef = useRef<TimelineClip[]>(clips);
  clipsRef.current = clips;
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [bgmFile, setBgmFile] = useState<File | null>(null);
  const [bgmVolume, setBgmVolume] = useState<number>(15);
  const [isBgmMuted, setIsBgmMuted] = useState<boolean>(false);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<MobileMainTab>('studio');
  const [previewState, setPreviewState] = useState<
    null | { mode: 'all' } | { mode: 'single'; clipId: string }
  >(null);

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

  // Load persisted timeline clips from IndexedDB on initial mount
  useEffect(() => {
    let active = true;
    void loadAllClipsFromDb()
      .then((loaded) => {
        if (!active) return;
        setClips(loaded);
        if (loaded.length > 0) {
          setSelectedClipId(loaded[0].id);
        }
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

  const handleClipRecorded = useCallback((payload: RecordedClipPayload) => {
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
    const next = [...prev, newClip];
    clipsRef.current = next;
    setClips(next);
    setSelectedClipId(newClip.id);
    setIsTimelineCollapsed(false);
    void saveClipToDb(newClip).catch(() => {});
  }, []);

  // Persist magical title telops to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(TITLE_TELOPS_STORAGE_KEY, JSON.stringify(titleTelops));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [titleTelops]);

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

  const handleAvatarEngineChange = useCallback(
    (engine: AvatarEngineMode) => {
      setAvatarEngine(engine);
      if (engine === 'live2d-webgl2') {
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
    };
    const partB: TimelineClip = {
      ...src,
      id: createClipId(),
      title: `${baseTitle} (後半)`,
      trimStart: splitPoint,
      createdAt: Date.now(),
    };
    const next = [...prev];
    next.splice(idx, 1, partA, partB);
    const reindexed = next.map((clip, i) => ({ ...clip, order: i }));
    clipsRef.current = reindexed;
    setClips(reindexed);
    setSelectedClipId(partB.id);
    void saveAllClipsToDb(reindexed).catch(() => {});
  }, []);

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
    setSelectedClipId(copy.id);
    void saveAllClipsToDb(reindexed).catch(() => {});
  }, []);

  const handleDeleteClip = useCallback((id: string) => {
    const prev = clipsRef.current;
    const filtered = prev.filter((c) => c.id !== id);
    const reindexed = filtered.map((clip, i) => ({ ...clip, order: i }));
    clipsRef.current = reindexed;
    setClips(reindexed);
    setSelectedClipId((cur) => (cur !== id ? cur : reindexed[0]?.id ?? null));
    void deleteClipFromDb(id)
      .then(() => saveAllClipsToDb(reindexed))
      .catch(() => {});
  }, []);

  const handleClearAllClips = useCallback(() => {
    clipsRef.current = [];
    setClips([]);
    setSelectedClipId(null);
    setPreviewState(null);
    setExportError(null);
    setMergedVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    void clearAllClipsFromDb().catch(() => {});
  }, []);

  const handleExportMergedVideo = useCallback(async () => {
    if (clips.length === 0 || isExporting) return;
    setExportError(null);
    setExportProgress(1);
    setExportStatus('結合書き出しの準備中...');
    setIsExporting(true);

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const result = await exportMergedTimelineVideo({
        clips,
        bgmFile,
        bgmVolume: isBgmMuted ? 0 : bgmVolume,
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
      a.download = `v-horse-short-${formatExportTimestamp()}.${result.ext}`;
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
  }, [clips, bgmFile, bgmVolume, isBgmMuted, isExporting]);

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
      if (avatarEngine === 'live2d-webgl2') {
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
    const id = `flip-${nextFlipIdRef.current++}`;
    const nextCard: FlipCard = {
      id,
      ribbon: `ポイント ${flips.length + 1}`,
      body: 'ここにフリップの本文を入力',
      theme: flips.length % 2 === 0 ? 'turf' : 'pink-gold',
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
    (patch: Partial<Pick<FlipCard, 'ribbon' | 'body' | 'theme'>>) => {
      setFlips((prev) =>
        prev.map((card, idx) => (idx === activeFlipIndex ? { ...card, ...patch } : card)),
      );
    },
    [activeFlipIndex],
  );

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

  const previewClips = useMemo(() => {
    if (!previewState) return [];
    if (previewState.mode === 'all') return clips;
    const single = clips.find((c) => c.id === previewState.clipId);
    return single ? [single] : [];
  }, [previewState, clips]);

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
            <span className="mobile-tab-count">{clips.length}</span>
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
          avatarVisible={avatarVisible}
          onToggleAvatarVisible={() => setAvatarVisible((prev) => !prev)}
          avatarEngine={avatarEngine}
          onAvatarEngineChange={handleAvatarEngineChange}
          live2dSettings={live2dSettings}
          live2dCameraPreset={live2dCameraPreset}
          onLive2DCanvasReady={handleLive2DCanvasReady}
          avatarPose={avatarPose}
          motionStrength={motionStrength}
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
        />

        {!isFullscreen && (
          <ControlPanel
            studioMode={studioMode}
            onStudioModeChange={setStudioMode}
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
            motionStrength={motionStrength}
            onMotionStrengthChange={setMotionStrength}
            expressionMode={expressionMode}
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
            onStartVideoRecording={startVideoRecording}
            onStopVideoRecording={stopVideoRecording}
            clipCount={clips.length}
            onOpenTimeline={handleOpenTimeline}
            tts={tts}
            onSpeakNextWithSync={handleSpeakNextWithSync}
          />
        )}
      </main>

      {!isFullscreen && (
        <TimelineEditor
          clips={clips}
          selectedClipId={selectedClipId}
          onSelectClip={setSelectedClipId}
          onRenameClip={handleRenameClip}
          onUpdateClipTrim={handleUpdateClipTrim}
          onSplitClip={handleSplitClip}
          onMoveClip={handleMoveClip}
          onDuplicateClip={handleDuplicateClip}
          onDeleteClip={handleDeleteClip}
          onClearAllClips={handleClearAllClips}
          onPreviewSingle={(clipId) => setPreviewState({ mode: 'single', clipId })}
          onPreviewAll={() => {
            if (clips.length > 0) setPreviewState({ mode: 'all' });
          }}
          isVideoRecordSupported={isVideoRecordSupported}
          isRecordingVideo={isRecordingVideo}
          recordedElapsedSec={recordedElapsedSec}
          onStartClipRecording={startVideoRecording}
          onStopClipRecording={stopVideoRecording}
          bgmFile={bgmFile}
          bgmVolume={bgmVolume}
          isBgmMuted={isBgmMuted}
          onBgmFileChange={setBgmFile}
          onBgmVolumeChange={setBgmVolume}
          onToggleBgmMuted={() => setIsBgmMuted((prev) => !prev)}
          isExporting={isExporting}
          exportProgress={exportProgress}
          exportStatus={exportStatus}
          exportError={exportError}
          mergedVideoUrl={mergedVideoUrl}
          mergedVideoExt={mergedVideoExt}
          onExportMerged={() => void handleExportMergedVideo()}
          onCancelExport={handleCancelExport}
          isCollapsed={isTimelineCollapsed}
          onToggleCollapsed={() => setIsTimelineCollapsed((prev) => !prev)}
          isMobileVisible={mobileTab === 'timeline'}
          shortcutsEnabled={!isFullscreen && previewState === null}
        />
      )}

      {previewState && previewClips.length > 0 && (
        <TimelinePreviewModal
          clips={previewClips}
          mode={previewState.mode}
          bgmFile={bgmFile}
          bgmVolume={isBgmMuted ? 0 : bgmVolume}
          onClose={() => setPreviewState(null)}
        />
      )}
    </div>
  );
}
