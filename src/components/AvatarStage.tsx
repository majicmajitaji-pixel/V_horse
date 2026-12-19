import type { FistSide } from '../types';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Monitor, Smartphone, Maximize2, X, User, EyeOff, Layers, Sparkles, Box } from 'lucide-react';
import { Live2DStageCanvas } from '../live2d/Live2DStageCanvas';
import { VrmStageCanvas } from '../vrm/VrmStageCanvas';
import { ProgramMonitor } from './ProgramMonitor';
import type { Live2DStudioSettings } from '../live2d/types';
import {
  AVATAR_POSE_SPRITES,
  AVATAR_SPRITE_KEYS,
  AVATAR_VARIANTS,
  AVATAR_VARIANT_SPRITES,
  OVERLAY_FRAMES,
  SPECIAL_POSE_KEYS,
  type AspectRatio,
  type AudioTrackClip,
  type AvatarEngineMode,
  type AvatarPose,
  type AvatarSpriteKey,
  type AvatarVariant,
  type BackgroundMode,
  type CameraPreset,
  type CustomImageFit,
  type ExpressionMode,
  type FlipCard,
  type FullscreenMode,
  type OverlayClip,
  type PredictionData,
  type StudioMode,
  type TimelineClip,
  type TitleTelopSettings,
  type TrackMixerState,
} from '../types';
import { computeAvatarSwayMotion } from '../utils/avatarSwayMotion';
import { computeAutoFitCqw, splitMagicalTwoLines } from '../utils/magicalTextFit';

export type FlipAnimDir = 'enter' | 'next' | 'prev';
export type ActiveMonitorTab = 'source' | 'program';

interface AvatarStageProps {
  studioMode: StudioMode;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  avatarVisible: boolean;
  onToggleAvatarVisible: () => void;
  avatarEngine: AvatarEngineMode;
  onAvatarEngineChange: (engine: AvatarEngineMode) => void;
  live2dSettings: Live2DStudioSettings;
  live2dCameraPreset: CameraPreset;
  onLive2DCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  fistSide: FistSide;
  pointDirection: import('../vrm/pointing').PointDirection | null;
  avatarPose: AvatarPose;
  motionStrength: number;
  mouth: number;
  speechAnalyser: AnalyserNode | null;
  vrmFace: import('../vrm/faces').Face | null;
  expressionMode: ExpressionMode;
  avatarVariant: AvatarVariant;
  activeSprite: AvatarSpriteKey;
  isTalking: boolean;
  volume: number;
  scale: number;
  offsetY: number;
  isSliderDragging: boolean;
  backgroundMode: BackgroundMode;
  customBgUrl: string | null;
  customImageFit: CustomImageFit;
  prediction: PredictionData;
  flipVisible: boolean;
  activeFlip: FlipCard | null;
  flipAnimKey: number;
  flipAnimDir: FlipAnimDir;
  titleTelops: TitleTelopSettings;
  isEpisodeIntroPlaying: boolean;
  episodeIntroTick: number;
  fullscreenMode: FullscreenMode;
  onEnterFullscreen: (mode: 'obs' | 'video') => void;
  onExitFullscreen: () => void;
  // Dual-monitor (Source + Program) props
  activeMonitor: ActiveMonitorTab;
  onActiveMonitorChange: (tab: ActiveMonitorTab) => void;
  recordResolution: 720 | 1080;
  isRecordingVideo: boolean;
  timelineClips: TimelineClip[];
  overlayClips: OverlayClip[];
  a1Clips: AudioTrackClip[];
  a2Clips: AudioTrackClip[];
  trackMixer: TrackMixerState;
  seekId: number;
  playheadSec: number;
  timelineTotalDuration: number;
  isTimelinePlaying: boolean;
  onToggleTimelinePlay: () => void;
  onRestartTimelinePlay: () => void;
}

export function AvatarStage({
  studioMode,
  aspectRatio,
  onAspectRatioChange,
  avatarVisible,
  onToggleAvatarVisible,
  avatarEngine,
  onAvatarEngineChange,
  live2dSettings,
  live2dCameraPreset,
  onLive2DCanvasReady,
  fistSide,
  pointDirection,
  avatarPose,
  motionStrength,
  mouth, speechAnalyser,
  vrmFace,
  expressionMode,
  avatarVariant,
  activeSprite,
  isTalking,
  volume,
  scale,
  offsetY,
  isSliderDragging,
  backgroundMode,
  customBgUrl,
  customImageFit,
  prediction,
  flipVisible,
  activeFlip,
  flipAnimKey,
  flipAnimDir,
  titleTelops,
  isEpisodeIntroPlaying,
  episodeIntroTick,
  fullscreenMode,
  onEnterFullscreen,
  onExitFullscreen,
  activeMonitor,
  onActiveMonitorChange,
  recordResolution, isRecordingVideo,
  timelineClips,
  overlayClips,
  a1Clips,
  a2Clips,
  trackMixer,
  seekId,
  playheadSec,
  timelineTotalDuration,
  isTimelinePlaying,
  onToggleTimelinePlay,
  onRestartTimelinePlay,
}: AvatarStageProps) {
  const [failedVariants, setFailedVariants] = useState<Partial<Record<AvatarVariant, boolean>>>({});
  const motionLayerRef = useRef<HTMLDivElement | null>(null);
  const prevTalkingRef = useRef(false);
  const lastBounceAtRef = useRef(-10000);
  const prevPoseRef = useRef<AvatarPose>(avatarPose);
  const posePopAtRef = useRef(-10000);
  const lastTapAtRef = useRef(0);
  const enteredAtRef = useRef(0);

  const liveMotionInputRef = useRef({
    avatarPose,
    expressionMode,
    isTalking,
    volume,
    motionStrength,
  });
  liveMotionInputRef.current = {
    avatarPose,
    expressionMode,
    isTalking,
    volume,
    motionStrength,
  };

  const isFullscreen = fullscreenMode !== 'none';
  const effectiveVariant: AvatarVariant =
    avatarEngine !== '2d-pose'
      ? 'upper'
      : avatarPose !== 'normal'
        ? 'full'
        : failedVariants[avatarVariant]
          ? 'full'
          : avatarVariant;

  // Eagerly preload all 18 normal sprites + 6 pose sprites + 2 magical overlay frames
  useEffect(() => {
    const preloaded: HTMLImageElement[] = [];
    AVATAR_VARIANTS.forEach((variant) => {
      AVATAR_SPRITE_KEYS.forEach((key) => {
        const img = new Image();
        img.src = AVATAR_VARIANT_SPRITES[variant][key];
        preloaded.push(img);
      });
    });
    SPECIAL_POSE_KEYS.forEach((poseKey) => {
      (['closed', 'open'] as const).forEach((mouthState) => {
        const img = new Image();
        img.src = AVATAR_POSE_SPRITES[poseKey][mouthState];
        preloaded.push(img);
      });
    });
    [OVERLAY_FRAMES.channel, OVERLAY_FRAMES.episode].forEach((src) => {
      const img = new Image();
      img.src = src;
      preloaded.push(img);
    });
    return () => {
      preloaded.length = 0;
    };
  }, []);

  useEffect(() => {
    if (isFullscreen) {
      enteredAtRef.current = performance.now();
      lastTapAtRef.current = 0;
    }
  }, [isFullscreen]);

  // Trigger subtle pop-in bounce whenever the user switches poses
  useEffect(() => {
    if (prevPoseRef.current !== avatarPose) {
      prevPoseRef.current = avatarPose;
      posePopAtRef.current = performance.now();
    }
  }, [avatarPose]);

  // Trigger a cute pop bounce when speech begins
  useEffect(() => {
    const startedTalking = !prevTalkingRef.current && isTalking;
    prevTalkingRef.current = isTalking;

    if (startedTalking) {
      const now = performance.now();
      if (now - lastBounceAtRef.current > 360) {
        lastBounceAtRef.current = now;
      }
    }
  }, [isTalking]);

  // Continuous 60fps organic breathing, gentle sway, talk bounce, and pose pop-in
  useEffect(() => {
    const startAt = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const cur = liveMotionInputRef.current;
      const sample = computeAvatarSwayMotion({
        t: (now - startAt) / 1000,
        pose: cur.avatarPose,
        expressionMode: cur.expressionMode,
        isTalking: cur.isTalking,
        volume: cur.volume,
        motionStrength: cur.motionStrength,
        posePopElapsedSec: (now - posePopAtRef.current) / 1000,
        talkBounceElapsedSec: (now - lastBounceAtRef.current) / 1000,
      });

      if (motionLayerRef.current) {
        motionLayerRef.current.style.transform = `translate3d(${sample.xPct.toFixed(
          3,
        )}%, ${sample.yPct.toFixed(3)}%, 0) rotate(${sample.rotDeg.toFixed(
          3,
        )}deg) scale(${sample.scaleX.toFixed(4)}, ${sample.scaleY.toFixed(4)})`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Double-tap anywhere on the fullscreen stage to exit cleanly
  const handleFullscreenTap = () => {
    if (!isFullscreen) return;
    const now = performance.now();
    if (now - enteredAtRef.current < 260) return;

    if (now - lastTapAtRef.current <= 340) {
      lastTapAtRef.current = 0;
      onExitFullscreen();
    } else {
      lastTapAtRef.current = now;
    }
  };

  const hasPredictions =
    prediction.honmei.trim() !== '' ||
    prediction.taikou.trim() !== '' ||
    prediction.tanana.trim() !== '' ||
    prediction.raceName.trim() !== '';

  const showTelop = prediction.visible && hasPredictions;
  const showFlip = flipVisible && activeFlip !== null;

  const stageBgClass =
    backgroundMode === 'transparent'
      ? isFullscreen
        ? 'bg-obs-transparent'
        : 'bg-transparent-preview'
      : `bg-mode-${backgroundMode}`;

  const flipAnimClass =
    flipAnimDir === 'next'
      ? 'flip-anim-next'
      : flipAnimDir === 'prev'
        ? 'flip-anim-prev'
        : 'flip-anim-enter';

  const debugAssetLabel =
    avatarPose !== 'normal'
      ? `poses/${avatarPose}_${isTalking ? 'open' : 'closed'}.png`
      : effectiveVariant === 'full'
        ? `${activeSprite}.png`
        : `${effectiveVariant}/${activeSprite}.png`;

  const channelLines = useMemo(
    () => splitMagicalTwoLines(titleTelops.channel.text, 'V-Horse チャンネル', 11.5),
    [titleTelops.channel.text],
  );
  const channelFontCqw = useMemo(() => {
    const base = computeAutoFitCqw(channelLines, 71.5, 9.2, 6.6, 3.6);
    const mult = (titleTelops.channel.fontScale ?? 100) / 100;
    return Number(Math.max(2.4, Math.min(14.5, base * mult)).toFixed(2));
  }, [channelLines, titleTelops.channel.fontScale]);

  const episodeLines = useMemo(
    () => splitMagicalTwoLines(titleTelops.episode.mainTitle, '今日の競馬予想！', 11),
    [titleTelops.episode.mainTitle],
  );
  const episodeFontCqw = useMemo(() => {
    const base = computeAutoFitCqw(episodeLines, 61, 8.2, 5.8, 3.3);
    const mult = (titleTelops.episode.fontScale ?? 100) / 100;
    return Number(Math.max(2.2, Math.min(13.5, base * mult)).toFixed(2));
  }, [episodeLines, titleTelops.episode.fontScale]);

  const channelWidthPct = useMemo(() => {
    const isBig = titleTelops.channel.position === 'center-big';
    const base = isBig
      ? aspectRatio === '16:9'
        ? 72
        : 96
      : aspectRatio === '16:9'
        ? 34
        : 62;
    const cap = isBig ? 112 : 96;
    return Math.min(cap, Math.round(base * (titleTelops.channel.size / 100)));
  }, [titleTelops.channel.position, titleTelops.channel.size, aspectRatio]);

  const episodeWidthPct = useMemo(() => {
    const isBig = titleTelops.episode.position === 'center-big';
    const base = isBig
      ? aspectRatio === '16:9'
        ? 80
        : 104
      : aspectRatio === '16:9'
        ? 64
        : 92;
    const cap = isBig ? 124 : 110;
    return Math.min(cap, Math.round(base * (titleTelops.episode.size / 100)));
  }, [titleTelops.episode.position, titleTelops.episode.size, aspectRatio]);

  return (
    <section
      className={`stage-workspace ${isFullscreen ? `is-fullscreen is-fs-${fullscreenMode}` : ''}`}
      aria-label="VTuber収録ステージ"
      onClick={isFullscreen ? handleFullscreenTap : undefined}
    >
      {!isFullscreen && (
        <div className="stage-toolbar">
          <div className="stage-toolbar-left">
            <div className="aspect-toggle" role="group" aria-label="画角切り替え">
              <button
                id="btn-aspect-9-16"
                type="button"
                className={`aspect-btn ${aspectRatio === '9:16' ? 'is-active' : ''}`}
                disabled={isRecordingVideo}
                onClick={() => onAspectRatioChange('9:16')}
              >
                <Smartphone size={15} />
                <span>9:16</span>
              </button>
              <button
                id="btn-aspect-16-9"
                type="button"
                className={`aspect-btn ${aspectRatio === '16:9' ? 'is-active' : ''}`}
                disabled={isRecordingVideo}
                onClick={() => onAspectRatioChange('16:9')}
              >
                <Monitor size={15} />
                <span>16:9</span>
              </button>
            </div>

            <div className="render-mode-toggle" role="group" aria-label="表示エンジン切替">
              <button
                id="btn-engine-2d-pose"
                type="button"
                className={`render-mode-btn ${avatarEngine === '2d-pose' ? 'is-active' : ''}`}
                onClick={() => onAvatarEngineChange('2d-pose')}
                title="2Dポーズ立ち絵モード（通常・指差し・ガッツ・考えポーズ＋顔アップ）"
              >
                <Layers size={13} />
                <span>2Dポーズ</span>
              </button>
              <button
                id="btn-engine-live2d"
                type="button"
                className={`render-mode-btn is-live2d ${avatarEngine === 'live2d-webgl2' ? 'is-active' : ''}`}
                onClick={() => onAvatarEngineChange('live2d-webgl2')}
                title="Live2D (WebGL2) モード（39パーツ Bézier FFD・Stencilマスク・Physics3 物理揺れ）"
              >
                <Sparkles size={13} />
                <span>Live2D (WebGL2)</span>
              </button>
              <button
                id="btn-engine-vrm3d"
                type="button"
                className={`render-mode-btn is-vrm3d ${avatarEngine === 'vrm-3d' ? 'is-active' : ''}`}
                onClick={() => onAvatarEngineChange('vrm-3d')}
                title="3D (VRM) モード（Three.js + three-vrm 3Dアバター）"
              >
                <Box size={13} />
                <span>3D</span>
              </button>
            </div>

            {/* Responsive Single-Monitor Tabs (visible on 16:9 mode or mobile < 1024px) */}
            <div
              className={`monitor-switch-tabs ${aspectRatio === '16:9' ? 'is-force-visible' : ''}`}
              role="tablist"
              aria-label="モニター切り替え"
            >
              <button
                id="btn-monitor-tab-source"
                type="button"
                role="tab"
                aria-selected={activeMonitor === 'source'}
                className={`monitor-tab-btn is-source ${activeMonitor === 'source' ? 'is-active' : ''}`}
                onClick={() => onActiveMonitorChange('source')}
              >
                <span>素材出し</span>
              </button>
              <button
                id="btn-monitor-tab-program"
                type="button"
                role="tab"
                aria-selected={activeMonitor === 'program'}
                className={`monitor-tab-btn is-program ${activeMonitor === 'program' ? 'is-active' : ''}`}
                onClick={() => onActiveMonitorChange('program')}
              >
                <span>タイムライン出力</span>
              </button>
            </div>
          </div>

          <div className="stage-toolbar-meta">
            <button
              id="btn-stage-avatar-toggle"
              type="button"
              className={`stage-avatar-toggle-btn ${avatarVisible ? 'is-on' : 'is-off'}`}
              onClick={onToggleAvatarVisible}
              aria-pressed={avatarVisible}
              title="キャラクターの表示 ON / OFF（OFFにするとタイトル・背景のみのOP素材を収録できます）"
            >
              {avatarVisible ? <User size={13} /> : <EyeOff size={13} />}
              <span>{avatarVisible ? 'キャラ表示中' : 'キャラ非表示'}</span>
            </button>
            <button
              id="btn-recording-mode"
              type="button"
              className={`btn-record-mode ${studioMode === 'video' ? 'is-video-accent' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                onEnterFullscreen(studioMode === 'video' ? 'video' : 'obs');
              }}
              title="UIを隠してクリーンな全画面表示（ダブルタップ・右上×・Escで解除）"
            >
              <Maximize2 size={14} />
              <span>{studioMode === 'video' ? '全画面で収録' : '収録表示'}</span>
            </button>
          </div>
        </div>
      )}

      {isFullscreen && (
        <button
          id="btn-exit-fullscreen"
          type="button"
          className="fs-exit-close-btn"
          onClick={(e) => {
            e.stopPropagation();
            onExitFullscreen();
          }}
          aria-label="全画面を解除"
          title="通常画面に戻る（画面ダブルタップ / Esc でも解除可能）"
        >
          <X size={16} />
        </button>
      )}

      <div className={`stage-viewport ${!isFullscreen ? 'is-dual-host' : ''}`}>
        <div
          className={`stage-monitors-grid ${
            isFullscreen
              ? 'is-fullscreen-single'
              : aspectRatio === '9:16'
                ? 'is-dual'
                : 'is-single'
          }`}
        >
          {/* Left Monitor: SOURCE / 素材出し (Live Recording Stage) */}
          <div
            id="monitor-pane-source"
            className={`monitor-pane monitor-source ${isFullscreen ? 'is-fullscreen-pane' : ''} ${
              !isFullscreen && activeMonitor === 'program' ? 'is-monitor-hidden' : ''
            }`}
            aria-label="素材出し（収録ステージ）モニター"
          >
            {!isFullscreen && (
              <div className="monitor-header is-source">
                <div className="monitor-header-left">
                  <span className="monitor-badge badge-source">SOURCE</span>
                  <span className="monitor-title">素材出し</span>
                  {isRecordingVideo && (
                    <span className="monitor-live-pill is-rec" aria-label="録画中">
                      <span className="monitor-live-dot" />
                      REC
                    </span>
                  )}
                </div>
                <div className="monitor-header-right">
                  <span className="sprite-debug-pill monitor-asset-pill" title="現在表示中のアセット">
                    {!avatarVisible
                      ? 'avatar: hidden'
                      : avatarEngine === 'live2d-webgl2'
                        ? `webgl2: ${avatarPose} / ${live2dCameraPreset}`
                        : avatarEngine === 'vrm-3d'
                          ? `vrm3d: ${avatarPose} / ${live2dCameraPreset}`
                          : debugAssetLabel}
                  </span>
                </div>
              </div>
            )}

            <div className={`monitor-canvas-slot ${isFullscreen ? 'is-fullscreen-slot' : ''}`}>
              <div
                id="vtuber-stage-canvas"
                className={`stage-canvas ratio-${aspectRatio === '9:16' ? '9-16' : '16-9'} ${stageBgClass}`}
                data-studio-mode={studioMode}
                data-engine={avatarEngine}
                data-expression={expressionMode}
                data-pose={avatarPose}
                data-variant={avatarEngine !== '2d-pose' ? live2dCameraPreset : effectiveVariant}
                data-sprite={activeSprite}
                data-bg-mode={backgroundMode}
                data-recording={isFullscreen ? 'true' : 'false'}
                data-fullscreen-mode={fullscreenMode}
              >
          {/* Full-bleed background layer covering 100% x 100% with zero edge gaps */}
          <div className={`stage-bg-layer ${stageBgClass}`} aria-hidden="true" />

          {/* Custom uploaded background (e.g., race card / 出馬表) */}
          {backgroundMode === 'custom' && customBgUrl && (
            <img
              src={customBgUrl}
              alt="カスタム背景"
              className={`stage-custom-bg fit-${customImageFit}`}
            />
          )}

          {/* Never render placeholder helper text during fullscreen recording */}
          {backgroundMode === 'custom' && !customBgUrl && !isFullscreen && (
            <div className="stage-custom-placeholder">
              <span>操作パネルから出馬表などの背景画像をアップロードしてください</span>
            </div>
          )}

          {/* Subtle turf depth vignette (no bottom white line/bar) */}
          {backgroundMode === 'turf' && <div className="turf-vignette" aria-hidden="true" />}

          {/* Horse Racing Prediction Telop */}
          {showTelop && (
            <div
              id="keiba-prediction-telop"
              className={`keiba-telop ${aspectRatio === '16:9' ? 'is-landscape' : ''}`}
              data-position={prediction.position ?? "top"}
              data-font-scale={prediction.fontScale ?? 100}
              style={
                {
                  '--pred-font-scale': (prediction.fontScale ?? 100) / 100,
                } as CSSProperties
              }
            >
              <div className="keiba-telop-header">
                <span className="keiba-telop-badge">WINNING PICK</span>
                <span className="keiba-telop-race">
                  {prediction.raceName.trim() || '注目レース予想'}
                </span>
              </div>
              <div className="keiba-telop-list">
                {prediction.honmei.trim() && (
                  <div className="keiba-telop-row row-honmei">
                    <span className="mark-badge mark-honmei" aria-label="本命">
                      ◎
                    </span>
                    <span className="mark-label">本命</span>
                    <span className="horse-name">{prediction.honmei.trim()}</span>
                  </div>
                )}
                {prediction.taikou.trim() && (
                  <div className="keiba-telop-row row-taikou">
                    <span className="mark-badge mark-taikou" aria-label="対抗">
                      ○
                    </span>
                    <span className="mark-label">対抗</span>
                    <span className="horse-name">{prediction.taikou.trim()}</span>
                  </div>
                )}
                {prediction.tanana.trim() && (
                  <div className="keiba-telop-row row-tanana">
                    <span className="mark-badge mark-tanana" aria-label="単穴">
                      ▲
                    </span>
                    <span className="mark-label">単穴</span>
                    <span className="horse-name">{prediction.tanana.trim()}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Avatar Layer: Live2D (WebGL2) OR 3D (VRM) OR Independent 2D Pose-Swap Mode */}
          {avatarEngine === 'live2d-webgl2' ? (
            <div
              className={`avatar-live2d-stage-wrap ${avatarVisible ? '' : 'is-avatar-hidden'}`}
              data-engine="live2d-webgl2"
              data-pose={avatarPose}
              data-camera={live2dCameraPreset}
              aria-hidden={!avatarVisible}
            >
              <Live2DStageCanvas
                aspectRatio={aspectRatio}
                avatarPose={avatarPose}
                cameraPreset={live2dCameraPreset}
                scale={scale}
                offsetY={offsetY}
                expressionMode={expressionMode}
                isTalking={isTalking}
                volume={volume}
                settings={live2dSettings}
                onCanvasReady={onLive2DCanvasReady}
              />
            </div>
          ) : avatarEngine === 'vrm-3d' ? (
            <div
              className={`avatar-live2d-stage-wrap ${avatarVisible ? '' : 'is-avatar-hidden'}`}
              data-engine="vrm-3d"
              data-pose={avatarPose}
              data-camera={live2dCameraPreset}
              aria-hidden={!avatarVisible}
            >
              <VrmStageCanvas
                fullHD={recordResolution === 1080}
                recording={isRecordingVideo}
                mouth={mouth}
                speechAnalyser={speechAnalyser}
                vrmFace={vrmFace}
                fistSide={fistSide}
                pointDirection={pointDirection}
                aspectRatio={aspectRatio}
                avatarPose={avatarPose}
                cameraPreset={live2dCameraPreset}
                scale={scale / 100}
                offsetY={offsetY}
                expressionMode={expressionMode}
                isTalking={isTalking}
                volume={volume}
                showHat={true}
                onCanvasReady={onLive2DCanvasReady}
              />
            </div>
          ) : (
            <div
              className={`avatar-anchor variant-${effectiveVariant} ${
                avatarVisible ? '' : 'is-avatar-hidden'
              }`}
              data-engine={avatarEngine}
              data-pose={avatarPose}
              aria-hidden={!avatarVisible}
            >
              <div
                className={`avatar-transform-layer variant-${effectiveVariant} ${isSliderDragging ? 'is-dragging' : ''}`}
                style={{
                  transform: `translateY(${offsetY}%) scale(${scale / 100})`,
                }}
              >
                <div
                  ref={motionLayerRef}
                  className={`avatar-motion-layer variant-${effectiveVariant} is-sway-driven`}
                >
                  <div className="avatar-bounce-layer">
                    {/* Normal Pose Group (supports full / upper / closeup + auto-blink + lip-sync) */}
                    <div
                      className={`avatar-pose-layer ${avatarPose === 'normal' ? 'is-active-pose' : ''}`}
                      data-pose-group="normal"
                    >
                      {AVATAR_VARIANTS.map((variant) =>
                        AVATAR_SPRITE_KEYS.map((key) => {
                          const isActive = effectiveVariant === variant && activeSprite === key;
                          return (
                            <img
                              key={`${variant}-${key}`}
                              src={AVATAR_VARIANT_SPRITES[variant][key]}
                              alt={`VTuberアバター (${variant}/${key})`}
                              draggable={false}
                              decoding="async"
                              onError={() => {
                                if (variant !== 'full') {
                                  setFailedVariants((prev) =>
                                    prev[variant] ? prev : { ...prev, [variant]: true },
                                  );
                                }
                              }}
                              className={`avatar-sprite ${isActive ? 'is-active' : ''}`}
                            />
                          );
                        }),
                      )}
                    </div>

                    {/* Special Hand-Drawn Poses (point / guts / think) with Zero-Drift Lip-Sync */}
                    {SPECIAL_POSE_KEYS.map((poseKey) => {
                      const isPoseActive = avatarPose === poseKey;
                      const mouthOpen = isTalking;
                      return (
                        <div
                          key={poseKey}
                          className={`avatar-pose-layer ${isPoseActive ? 'is-active-pose' : ''}`}
                          data-pose-group={poseKey}
                        >
                          <img
                            src={AVATAR_POSE_SPRITES[poseKey].closed}
                            alt={`VTuberポーズ (${poseKey}/closed)`}
                            draggable={false}
                            decoding="async"
                            className={`avatar-sprite ${!mouthOpen ? 'is-active' : ''}`}
                          />
                          <img
                            src={AVATAR_POSE_SPRITES[poseKey].open}
                            alt={`VTuberポーズ (${poseKey}/open)`}
                            draggable={false}
                            decoding="async"
                            className={`avatar-sprite ${mouthOpen ? 'is-active' : ''}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TV Variety Style Flip Board Overlay */}
          {showFlip && activeFlip && (
            <div
              id="tv-flip-board-container"
              className={`tv-flip-stage-wrap ${aspectRatio === '16:9' ? 'is-landscape' : ''}`}
            >
              <div
                key={`${activeFlip.id}-${flipAnimKey}`}
                className={`tv-flip-board theme-${activeFlip.theme} ${flipAnimClass}`}
                data-ribbon-scale={activeFlip.ribbonFontScale ?? 100}
                data-body-scale={activeFlip.bodyFontScale ?? 100}
                style={
                  {
                    '--flip-ribbon-scale': (activeFlip.ribbonFontScale ?? 100) / 100,
                    '--flip-body-scale': (activeFlip.bodyFontScale ?? 100) / 100,
                  } as CSSProperties
                }
              >
                <div className="tv-flip-ribbon">
                  <span>{activeFlip.ribbon.trim() || '注目ポイント！'}</span>
                </div>
                <div className="tv-flip-inner">
                  <p className="tv-flip-body">
                    {activeFlip.body.trim() || 'フリップ本文を入力してください'}
                  </p>
                </div>
                <div className="tv-flip-corner" aria-hidden="true" />
              </div>
            </div>
          )}

          {/* ① Magical Girl Channel Title Frame Overlay */}
          {titleTelops.channel.visible && (
            <div
              id="magical-channel-telop"
              className={`magical-channel-wrap pos-${titleTelops.channel.position} font-${titleTelops.channel.fontStyle} ${
                aspectRatio === '16:9' ? 'is-landscape' : ''
              }`}
              style={{ width: `${channelWidthPct}%` }}
            >
              <div className="magical-channel-frame-box">
                <img
                  src={OVERLAY_FRAMES.channel}
                  alt=""
                  className="magical-frame-img"
                  draggable={false}
                />
                <div className="magical-channel-text-slot">
                  <div
                    className="magical-fitted-lines"
                    style={{ fontSize: `${channelFontCqw}cqw` }}
                  >
                    {channelLines.map((line, i) => (
                      <span key={i} className="magical-text-stack magical-line-row">
                        <span className="magical-text-back" aria-hidden="true">
                          {line}
                        </span>
                        <span className="magical-text-mid" aria-hidden="true">
                          {line}
                        </span>
                        <span className="magical-text-front">{line}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ② Magical Girl Anime Episode Title Frame Overlay */}
          {(titleTelops.episode.visible || isEpisodeIntroPlaying) && (
            <div
              id="magical-episode-telop"
              className={`magical-episode-wrap pos-${titleTelops.episode.position} font-${titleTelops.episode.fontStyle} ${
                aspectRatio === '16:9' ? 'is-landscape' : ''
              }`}
              style={{ width: `${episodeWidthPct}%` }}
            >
              <div
                key={isEpisodeIntroPlaying ? `intro-${episodeIntroTick}` : 'static'}
                className={`magical-episode-card ${
                  isEpisodeIntroPlaying
                    ? titleTelops.episode.visible
                      ? 'is-intro-enter-stay'
                      : 'is-intro-playing'
                    : ''
                }`}
              >
                <img
                  src={OVERLAY_FRAMES.episode}
                  alt=""
                  className="magical-frame-img"
                  draggable={false}
                />

                {isEpisodeIntroPlaying && (
                  <div className="magical-sparkles" aria-hidden="true">
                    <span className="sparkle-star s1">✦</span>
                    <span className="sparkle-star s2">✧</span>
                    <span className="sparkle-star s3">✦</span>
                    <span className="sparkle-star s4">✧</span>
                    <span className="sparkle-star s5">✦</span>
                    <span className="sparkle-star s6">✧</span>
                  </div>
                )}

                {titleTelops.episode.episodeLabel.trim() && (
                  <div className="magical-episode-badge">
                    <span>{titleTelops.episode.episodeLabel.trim()}</span>
                  </div>
                )}

                <div className="magical-episode-text-slot">
                  <div
                    className="magical-fitted-lines"
                    style={{ fontSize: `${episodeFontCqw}cqw` }}
                  >
                    {episodeLines.map((line, i) => (
                      <span key={i} className="magical-text-stack magical-line-row">
                        <span className="magical-text-back" aria-hidden="true">
                          {line}
                        </span>
                        <span className="magical-text-mid" aria-hidden="true">
                          {line}
                        </span>
                        <span className="magical-text-front">{line}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
              </div>
            </div>
          </div>

          {/* Right Monitor: PROGRAM / タイムライン出力 (Real-time 4-Track Timeline Output) */}
          {!isFullscreen && (
            <ProgramMonitor
              aspectRatio={aspectRatio}
              clips={timelineClips}
              overlayClips={overlayClips}
              a1Clips={a1Clips}
              a2Clips={a2Clips}
              mixer={trackMixer}
              seekId={seekId}
              playheadSec={playheadSec}
              totalDuration={timelineTotalDuration}
              isPlaying={isTimelinePlaying}
              onTogglePlay={onToggleTimelinePlay}
              onRestart={onRestartTimelinePlay}
              isHiddenInSingleMode={activeMonitor === 'source'}
            />
          )}
        </div>
      </div>
    </section>
  );
}
