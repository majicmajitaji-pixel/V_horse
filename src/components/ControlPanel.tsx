import { raceActs, type RaceAct } from '../vrm/raceActs';
import { faces, faceKeys, type Face } from '../vrm/faces';
import type { FistSide } from '../types';
import { directions, type PointDirection } from '../vrm/pointing';
import { useRef, type ChangeEvent } from 'react';
import {
  Mic,
  MicOff,
  Radio,
  RotateCcw,
  Smile,
  Sparkles,
  Brain,
  Image as ImageIcon,
  Trash2,
  Eye,
  EyeOff,
  Sliders,
  Trophy,
  Layers,
  Video,
  Tv,
  Maximize2,
  Circle,
  Square,
  Download,
  ChevronLeft,
  ChevronRight,
  Plus,
  Camera,
  FileText,
  Film,
  SkipForward,
  Box,
} from 'lucide-react';
import { AivisTtsSection } from './AivisTtsSection';
import { ScenePresetsSection } from './ScenePresetsSection';
import { TitleTelopSection } from './TitleTelopSection';
import type { UseAivisTtsResult } from '../hooks/useAivisTts';
import type { Live2DControlMode, Live2DStudioSettings } from '../live2d/types';
import {
  AVATAR_POSE_OPTIONS,
  CAMERA_PRESETS,
  type AivisTimelineInsertMode,
  type AvatarEngineMode,
  type AvatarPose,
  type BackgroundMode,
  type CameraPreset,
  type ChannelTitleSettings,
  type CustomImageFit,
  type EpisodeTitleSettings,
  type ExpressionMode,
  type FlipCard,
  type FlipTheme,
  type PredictionData,
  type ScenePreset,
  type StudioMode,
  type TitleTelopSettings,
} from '../types';

interface ControlPanelProps {
  studioMode: StudioMode;
  onStudioModeChange: (mode: StudioMode) => void;
  // Scene Presets (1-click scene recall & registration)
  scenePresets: ScenePreset[];
  activeScenePresetId: string | null;
  onApplyScenePreset: (preset: ScenePreset) => void;
  onRegisterCurrentAsPreset: (name: string) => void;
  onOverwriteScenePreset: (id: string) => void;
  onRenameScenePreset: (id: string, name: string) => void;
  onDeleteScenePreset: (id: string) => void;
  onRestoreDefaultScenePresets: () => void;
  avatarVisible: boolean;
  onToggleAvatarVisible: () => void;
  avatarEngine: AvatarEngineMode;
  onAvatarEngineChange: (engine: AvatarEngineMode) => void;
  live2dSettings: Live2DStudioSettings;
  live2dCameraPreset: CameraPreset;
  onUpdateLive2DSettings: (patch: Partial<Live2DStudioSettings>) => void;
  onUpdateLive2DManualAngles: (patch: Partial<Live2DStudioSettings['manualAngles']>) => void;
  onResetLive2DManualAngles: () => void;
  onUpdateLive2DNeckOffset: (patch: Partial<Live2DStudioSettings['neckOffset']>) => void;
  onResetLive2DNeckOffset: () => void;
  mouth: number;
  onMouth: (value: number) => void;
  onRaceAct: (act: RaceAct) => void;
  fistSide: FistSide;
  pointDirection: import('../vrm/pointing').PointDirection | null;
  onFistSide: (side: FistSide) => void;
  onPointDirection: (direction: PointDirection) => void;
  avatarPose: AvatarPose;
  onSelectPose: (pose: AvatarPose) => void;
  motionStrength: number;
  onMotionStrengthChange: (value: number) => void;
  vrmFace: Face | null;
  onVrmFace: (face: Face | null) => void;
  expressionMode: ExpressionMode;
  onExpressionChange: (mode: ExpressionMode) => void;
  activeCameraPreset: CameraPreset | null;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  scale: number;
  offsetY: number;
  onScaleChange: (value: number) => void;
  onOffsetYChange: (value: number) => void;
  onSliderDragChange: (dragging: boolean) => void;
  onResetTransform: () => void;
  isMicActive: boolean;
  isDemoTalking: boolean;
  isTalking: boolean;
  volume: number;
  threshold: number;
  micError: string | null;
  onStartMic: () => void;
  onStopMic: () => void;
  onToggleDemoTalk: () => void;
  onHoldTestTalking: (active: boolean) => void;
  onThresholdChange: (value: number) => void;
  backgroundMode: BackgroundMode;
  onBackgroundModeChange: (mode: BackgroundMode) => void;
  customBgName: string | null;
  customImageFit: CustomImageFit;
  onCustomBgUpload: (file: File) => void;
  onClearCustomBg: () => void;
  onCustomImageFitChange: (fit: CustomImageFit) => void;
  onEnableObsCleanTransparent: () => void;
  onEnterVideoFullscreen: () => void;
  prediction: PredictionData;
  onPredictionChange: (next: PredictionData) => void;
  // Flip board props
  flipVisible: boolean;
  onToggleFlipVisible: () => void;
  flips: FlipCard[];
  activeFlipIndex: number;
  onPrevFlip: () => void;
  onNextFlip: () => void;
  onAddFlip: () => void;
  onDeleteCurrentFlip: () => void;
  onUpdateCurrentFlip: (
    patch: Partial<Pick<FlipCard, 'ribbon' | 'body' | 'theme' | 'ribbonFontScale' | 'bodyFontScale'>>,
  ) => void;
  // Magical Title Telops
  titleTelops: TitleTelopSettings;
  onUpdateChannelTitle: (patch: Partial<ChannelTitleSettings>) => void;
  onUpdateEpisodeTitle: (patch: Partial<EpisodeTitleSettings>) => void;
  isEpisodeIntroPlaying: boolean;
  onPlayEpisodeIntro: () => void;
  // Direct video / clip recording props
  isVideoRecordSupported: boolean;
  recordResolution: 720 | 1080;
  recordMbps: number;
  onRecordResolution: (value: 720 | 1080) => void;
  onRecordMbps: (value: number) => void;
  isRecordingVideo: boolean;
  recordedElapsedSec: number;
  recorderError: string | null;
  lastRecordedUrl: string | null;
  lastRecordedExt: string;
  onStartVideoRecording: () => void;
  onStopVideoRecording: () => void;
  clipCount: number;
  onOpenTimeline: () => void;
  // AivisSpeech TTS
  tts: UseAivisTtsResult;
  onSpeakNextWithSync: () => void;
  playheadSec: number;
  aivisInsertMode: AivisTimelineInsertMode;
  onAivisInsertModeChange: (mode: AivisTimelineInsertMode) => void;
  onAddTtsToTimelineSingle: () => void;
  onAddTtsLinesToTimelineBatch: () => void;
}

const CAMERA_KEYS: CameraPreset[] = ['full', 'upper', 'face'];

const LIVE2D_CONTROL_OPTIONS: Array<{ mode: Live2DControlMode; label: string }> = [
  { mode: 'cursor', label: 'カーソル追従' },
  { mode: 'demo', label: 'アイドルデモ' },
  { mode: 'manual', label: '手動角度' },
];

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ControlPanel({
  studioMode,
  onStudioModeChange,
  scenePresets,
  activeScenePresetId,
  onApplyScenePreset,
  onRegisterCurrentAsPreset,
  onOverwriteScenePreset,
  onRenameScenePreset,
  onDeleteScenePreset,
  onRestoreDefaultScenePresets,
  avatarVisible,
  onToggleAvatarVisible,
  avatarEngine,
  onAvatarEngineChange,
  live2dSettings,
  live2dCameraPreset,
  onUpdateLive2DSettings,
  onUpdateLive2DManualAngles,
  onResetLive2DManualAngles,
  onUpdateLive2DNeckOffset,
  onResetLive2DNeckOffset,
  mouth, onMouth, onRaceAct,
  fistSide, onFistSide,
  pointDirection, onPointDirection,
  avatarPose,
  onSelectPose,
  motionStrength,
  onMotionStrengthChange,
  vrmFace, onVrmFace,
  expressionMode,
  onExpressionChange,
  activeCameraPreset,
  onSelectCameraPreset,
  scale,
  offsetY,
  onScaleChange,
  onOffsetYChange,
  onSliderDragChange,
  onResetTransform,
  isMicActive,
  isDemoTalking,
  isTalking,
  volume,
  threshold,
  micError,
  onStartMic,
  onStopMic,
  onToggleDemoTalk,
  onHoldTestTalking,
  onThresholdChange,
  backgroundMode,
  onBackgroundModeChange,
  customBgName,
  customImageFit,
  onCustomBgUpload,
  onClearCustomBg,
  onCustomImageFitChange,
  onEnableObsCleanTransparent,
  onEnterVideoFullscreen,
  prediction,
  onPredictionChange,
  flipVisible,
  onToggleFlipVisible,
  flips,
  activeFlipIndex,
  onPrevFlip,
  onNextFlip,
  onAddFlip,
  onDeleteCurrentFlip,
  onUpdateCurrentFlip,
  titleTelops,
  onUpdateChannelTitle,
  onUpdateEpisodeTitle,
  isEpisodeIntroPlaying,
  onPlayEpisodeIntro,
  isVideoRecordSupported,
  recordResolution, recordMbps, onRecordResolution, onRecordMbps,
  isRecordingVideo,
  recordedElapsedSec,
  recorderError,
  lastRecordedUrl,
  lastRecordedExt,
  onStartVideoRecording,
  onStopVideoRecording,
  clipCount,
  onOpenTimeline,
  tts,
  onSpeakNextWithSync,
  playheadSec,
  aivisInsertMode,
  onAivisInsertModeChange,
  onAddTtsToTimelineSingle,
  onAddTtsLinesToTimelineBatch,
}: ControlPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentFlip = flips[activeFlipIndex] ?? null;
  const nextTtsLine =
    tts.scriptLines.length > 0
      ? tts.scriptLines[tts.currentLineIndex % tts.scriptLines.length]
      : null;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onCustomBgUpload(file);
    }
    event.target.value = '';
  };

  return (
    <aside className="control-panel" aria-label="収録コントロールパネル">
      {/* 0. Studio Mode Switcher */}
      <div className="studio-mode-tabs" role="tablist" aria-label="スタジオモード切替">
        <button
          id="btn-studio-live"
          type="button"
          role="tab"
          aria-selected={studioMode === 'live'}
          className={`mode-tab-btn ${studioMode === 'live' ? 'is-active' : ''}`}
          onClick={() => onStudioModeChange('live')}
        >
          <Tv size={15} />
          <span>通常 / OBS配信</span>
        </button>
        <button
          id="btn-studio-video"
          type="button"
          role="tab"
          aria-selected={studioMode === 'video'}
          className={`mode-tab-btn mode-tab-video ${studioMode === 'video' ? 'is-active' : ''}`}
          onClick={() => onStudioModeChange('video')}
        >
          <Video size={15} />
          <span>動画収録モード</span>
        </button>
      </div>

      {/* 0.5. Scene Presets (1-click scene recall & user registration) */}
      <ScenePresetsSection
        presets={scenePresets}
        activePresetId={activeScenePresetId}
        onApplyPreset={onApplyScenePreset}
        onRegisterCurrentAsPreset={onRegisterCurrentAsPreset}
        onOverwritePreset={onOverwriteScenePreset}
        onRenamePreset={onRenameScenePreset}
        onDeletePreset={onDeleteScenePreset}
        onRestoreDefaultPresets={onRestoreDefaultScenePresets}
      />

      {/* Video Recording Mode Dedicated Quick Panel */}
      {studioMode === 'video' && (
        <section className="panel-section panel-video-studio" aria-label="ショート動画素材収録">
          <div className="section-heading">
            <Video size={15} />
            <h2>ショート動画 素材収録</h2>
            {isRecordingVideo ? (
              <span className="rec-timer-badge">
                <span className="rec-dot" />
                REC {formatDuration(recordedElapsedSec)}
              </span>
            ) : (
              <button
                type="button"
                className="clip-count-jump-pill"
                onClick={onOpenTimeline}
                title="タイムライン編集を開く"
              >
                <Film size={12} />
                <span>{clipCount}カット保存済</span>
              </button>
            )}
          </div>

          <fieldset disabled={isRecordingVideo} style={{ border: 0, padding: 0, margin: '8px 0', fontSize: 12 }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label className="tts-field" style={{ flex: 1 }}>収録解像度
                <select id="rec-size" value={recordResolution}
                  onChange={e => onRecordResolution(e.target.value === '1080' ? 1080 : 720)}>
                  <option value="720">720p</option>
                  <option value="1080">1080p</option>
                </select>
              </label>
              <label className="tts-field" style={{ flex: 1 }}>映像ビットレート
                <select id="rec-rate" value={recordMbps} onChange={e => onRecordMbps(Number(e.target.value))}>
                  {[3, 4.5, 6, 9, 12, 16].map(n => <option key={n} value={n}>{n} Mbps</option>)}
                </select>
              </label>
            </div>
            <div style={{ marginTop: 6 }}>30 fps目標 ・ 映像 約{Math.round(recordMbps * 7.5)} MB/分</div>
            <small>長時間は720p・4.5 Mbps推奨。解像度を変えるとビットレートも切り替わります。</small>
          </fieldset>
          <div className="video-studio-actions">
            <button
              id="btn-video-clean-fullscreen"
              type="button"
              className="btn-video-clean"
              onClick={onEnterVideoFullscreen}
            >
              <Maximize2 size={15} />
              <span>全画面収録</span>
            </button>

            <button
              id="btn-direct-video-record"
              type="button"
              className={`btn-video-rec ${isRecordingVideo ? 'is-recording' : ''}`}
              onClick={isRecordingVideo ? onStopVideoRecording : onStartVideoRecording}
              disabled={!isVideoRecordSupported && !isRecordingVideo}
              title={
                isVideoRecordSupported
                  ? 'ステージ映像＋マイク/AivisSpeech音声を録画し、停止すると自動でタイムラインへ保存'
                  : 'このブラウザは直接録画に非対応です（スマホ画面収録をご利用ください）'
              }
            >
              {isRecordingVideo ? <Square size={14} /> : <Circle size={14} />}
              <span>{isRecordingVideo ? '停止してタイムラインへ' : 'クリップ録画 (開始)'}</span>
            </button>
          </div>

          {/* Quick TTS Next-Line Trigger inside Video Recording Mode */}
          <div className="video-tts-quick-bar">
            <button
              id="btn-video-speak-next"
              type="button"
              className={`btn-tts-quick ${tts.isPlayingTts ? 'is-playing' : ''}`}
              onClick={tts.isPlayingTts ? tts.stopSpeaking : onSpeakNextWithSync}
              disabled={tts.isSynthesizing || tts.scriptLines.length === 0}
            >
              {tts.isPlayingTts ? <Square size={13} /> : <SkipForward size={14} />}
              <span>
                {tts.isPlayingTts
                  ? '読み上げ停止'
                  : tts.isSynthesizing
                    ? '音声合成中...'
                    : `次を喋る (${tts.scriptLines.length > 0 ? `${(tts.currentLineIndex % tts.scriptLines.length) + 1}/${tts.scriptLines.length}` : '0'})`}
              </span>
            </button>
            {nextTtsLine && (
              <span className="video-tts-preview" title={nextTtsLine}>
                {nextTtsLine}
              </span>
            )}
          </div>

          {recorderError && (
            <p className="mic-error" role="alert">
              {recorderError}
            </p>
          )}

          {lastRecordedUrl && !isRecordingVideo && (
            <a
              href={lastRecordedUrl}
              download={`v-horse-clip.${lastRecordedExt}`}
              className="download-rec-link"
            >
              <Download size={14} />
              <span>直前の単体クリップをダウンロード (.{lastRecordedExt})</span>
            </a>
          )}

          {/* Layer Independent ON/OFF Quick Toggles */}
          <div className="layer-quick-bar">
            <span className="layer-quick-label">レイヤー表示</span>
            <button
              id="btn-quick-avatar-toggle"
              type="button"
              className={`layer-pill ${avatarVisible ? 'is-on' : ''}`}
              onClick={onToggleAvatarVisible}
              aria-pressed={avatarVisible}
              title="キャラクター表示 ON / OFF"
            >
              {avatarVisible ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>キャラ</span>
            </button>
            <button
              id="btn-quick-telop-toggle"
              type="button"
              className={`layer-pill ${prediction.visible ? 'is-on' : ''}`}
              onClick={() =>
                onPredictionChange({ ...prediction, visible: !prediction.visible })
              }
              aria-pressed={prediction.visible}
            >
              {prediction.visible ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>予想ボード</span>
            </button>
            <button
              id="btn-quick-flip-toggle"
              type="button"
              className={`layer-pill ${flipVisible ? 'is-on' : ''}`}
              onClick={onToggleFlipVisible}
              aria-pressed={flipVisible}
            >
              {flipVisible ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>フリップ</span>
            </button>
            <button
              id="btn-quick-channel-toggle"
              type="button"
              className={`layer-pill ${titleTelops.channel.visible ? 'is-on' : ''}`}
              onClick={() => onUpdateChannelTitle({ visible: !titleTelops.channel.visible })}
              aria-pressed={titleTelops.channel.visible}
            >
              {titleTelops.channel.visible ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>CH名</span>
            </button>
            <button
              id="btn-quick-episode-intro"
              type="button"
              className={`layer-pill layer-pill-magical ${isEpisodeIntroPlaying ? 'is-on' : ''}`}
              onClick={onPlayEpisodeIntro}
              title="アニメ回タイトルのOP演出を再生"
            >
              <Sparkles size={13} />
              <span>OP演出</span>
            </button>
          </div>

          <p className="video-studio-note">
            クリーン全画面では案内文字を一切表示せず収録できます（ダブルタップ・右上×・Escで解除）。
          </p>
        </section>
      )}

      {/* 1. Avatar Engine Switcher (2D Pose Mode vs Live2D WebGL2 Mode) */}
      <section className="panel-section">
        <div className="section-heading">
          <Camera size={15} />
          <h2>キャラ表示・ポーズ・Live2D / 3D</h2>
          <button
            id="btn-panel-avatar-toggle"
            type="button"
            className={`telop-switch ${avatarVisible ? 'is-on' : ''}`}
            onClick={onToggleAvatarVisible}
            aria-pressed={avatarVisible}
            title="キャラクターの表示 ON / OFF（OFFでOPタイトル素材のみ録画可能）"
          >
            {avatarVisible ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{avatarVisible ? 'キャラ表示' : 'キャラOFF'}</span>
          </button>
        </div>

        {/* Independent Engine Switcher: 2D Pose vs Live2D (WebGL2) vs 3D (VRM) */}
        <div className="engine-mode-switch" role="group" aria-label="表示モード切替">
          <button
            id="btn-panel-engine-2d"
            type="button"
            className={`engine-mode-btn ${avatarEngine === '2d-pose' ? 'is-active' : ''}`}
            onClick={() => onAvatarEngineChange('2d-pose')}
          >
            <Layers size={13} />
            <span>2Dポーズ</span>
          </button>
          <button
            id="btn-panel-engine-live2d"
            type="button"
            className={`engine-mode-btn is-live2d ${avatarEngine === 'live2d-webgl2' ? 'is-active' : ''}`}
            onClick={() => onAvatarEngineChange('live2d-webgl2')}
          >
            <Sparkles size={13} />
            <span>Live2D</span>
          </button>
          <button
            id="btn-panel-engine-vrm3d"
            type="button"
            className={`engine-mode-btn is-vrm3d ${avatarEngine === 'vrm-3d' ? 'is-active' : ''}`}
            onClick={() => onAvatarEngineChange('vrm-3d')}
          >
            <Box size={13} />
            <span>3D</span>
          </button>
        </div>

        {avatarEngine === 'vrm-3d' && (
          <section className="rig-controls-box" aria-label="競馬予想の演技">
            <div className="rig-sub-header">
              <strong>競馬予想の演技</strong>
              <span className="section-hint">フリップ・音声は維持</span>
            </div>
            <div className="body-action-grid">
              {raceActs.map(act => {
                const active = avatarVisible && avatarPose === act.pose && vrmFace === act.face
                  && live2dCameraPreset === act.camera && scale === 100 && offsetY === 0
                  && mouth === act.mouth && (act.pose !== 'point' || pointDirection === act.direction)
                  && (act.pose !== 'guts' || fistSide === act.side);
                const gesture = act.pose === 'point' ? directions[act.direction][2]
                  : act.pose === 'guts' ? (act.side === 'both' ? '両手' : '片手')
                  : act.pose === 'think' ? '思案' : act.camera === 'face' ? '顔アップ' : '上半身';
                return (
                  <button key={act.label} type="button" aria-pressed={active}
                    className={`body-action-btn ${active ? 'is-active' : ''}`}
                    onClick={() => onRaceAct(act)}>
                    <span className="body-action-title">{act.label}</span>
                    <span className="body-action-sub">{faces[act.face]} · {gesture}</span>
                  </button>
                );
              })}
            </div>
            <label>口パクの強さ {mouth}%
              <input type="range" min="70" max="120" step="5" value={mouth}
                onChange={event => onMouth(Number(event.target.value))} />
            </label>
          </section>
        )}

        {/* Shared 4-Pose Switcher (Z / X / C / V) — works across 2D Pose, Live2D, and 3D (VRM) */}
        <div className="rig-controls-box">
          <div className="rig-intensity-block">
            <div className="rig-sub-header">
              <span className="rig-sub-label">
                {avatarEngine === 'live2d-webgl2'
                  ? '全身ボディポーズ（顔Live2D維持で切替）'
                  : avatarEngine === 'vrm-3d'
                    ? '3D腕ポーズ切り替え（カメラ・表情維持）'
                    : 'ポーズ切り替え（口パク＆体スウェイ連動）'}
              </span>
              <span className="section-hint">Z / X / C / V</span>
            </div>
            <div className="body-action-grid" role="group" aria-label="ポーズ切り替え">
              {AVATAR_POSE_OPTIONS.map((opt) => (
                <button
                  key={opt.pose}
                  id={`btn-pose-${opt.pose}`}
                  type="button"
                  className={`body-action-btn ${avatarPose === opt.pose ? 'is-active' : ''}`}
                  onClick={() => onSelectPose(opt.pose)}
                >
                  <span className="kbd-chip">{opt.keyHint}</span>
                  <span className="body-action-title">{opt.label}</span>
                  <span className="body-action-sub">{opt.sub}</span>
                </button>
              ))}
            </div>
            {avatarEngine === 'vrm-3d' && (
              <div className="rig-intensity-block">
                <div className="rig-sub-header">指差し方向（画面基準）</div>
                <div className="body-action-grid" role="group" aria-label="指差し方向">
                  {(Object.keys(directions) as PointDirection[]).map(key => {
                    const active = avatarPose === 'point' && pointDirection === key;
                    return (
                      <button key={key} type="button" aria-pressed={active}
                        className={`body-action-btn ${active ? 'is-active' : ''}`}
                        onClick={() => onPointDirection(key)}>
                        <span className="body-action-title">{directions[key][2]}</span>
                      </button>
                    );
                  })}
                </div>
                <small>全身表示を推奨 · X で通常の指差し</small>
                <div className="rig-sub-header">ガッツポーズ（画面基準）</div>
                <div className="body-action-grid" role="group" aria-label="ガッツポーズ"
                  style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                  {(['left', 'both', 'right'] as const).map(side => {
                    const active = avatarPose === 'guts' && fistSide === side;
                    return (
                      <button key={side} type="button" aria-pressed={active}
                        className={`body-action-btn ${active ? 'is-active' : ''}`}
                        onClick={() => onFistSide(side)}>
                        <span className="body-action-title">
                          {{ left: '左だけ', both: '両手', right: '右だけ' }[side]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <small>通常顔なら自動で笑顔 · C で両手</small>
              </div>
            )}
          </div>

          {avatarEngine === 'live2d-webgl2' ? (
            <>
              <div className="rig-intensity-block">
                <div className="rig-sub-header">
                  <span className="rig-sub-label">Live2D 視線・モーション制御</span>
                  <button
                    id="btn-l2d-wireframe"
                    type="button"
                    className={`l2d-wire-pill ${live2dSettings.showWireframe ? 'is-on' : ''}`}
                    onClick={() =>
                      onUpdateLive2DSettings({ showWireframe: !live2dSettings.showWireframe })
                    }
                    aria-pressed={live2dSettings.showWireframe}
                    title="ArtMesh ワイヤーフレーム表示 ON / OFF"
                  >
                    メッシュ線
                  </button>
                </div>
                <div className="l2d-control-tabs" role="group" aria-label="Live2D 動作モード">
                  {LIVE2D_CONTROL_OPTIONS.map((opt) => (
                    <button
                      key={opt.mode}
                      id={`btn-l2d-mode-${opt.mode}`}
                      type="button"
                      className={`l2d-control-btn ${
                        live2dSettings.controlMode === opt.mode ? 'is-active' : ''
                      }`}
                      onClick={() => onUpdateLive2DSettings({ controlMode: opt.mode })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {live2dSettings.controlMode === 'manual' && (
                <div className="l2d-manual-box">
                  <div className="rig-sub-header">
                    <span className="rig-sub-label">手動角度パラメータ</span>
                    <button
                      id="btn-l2d-reset-angles"
                      type="button"
                      className="btn-inline-reset"
                      onClick={onResetLive2DManualAngles}
                    >
                      <RotateCcw size={11} /> 正面に戻す
                    </button>
                  </div>

                  <div className="l2d-angle-grid">
                    <label className="l2d-angle-row">
                      <span>左右 X</span>
                      <input
                        id="slider-l2d-angle-x"
                        type="range"
                        min={-22}
                        max={22}
                        step={1}
                        value={live2dSettings.manualAngles.angleX}
                        onChange={(e) =>
                          onUpdateLive2DManualAngles({ angleX: Number(e.target.value) })
                        }
                      />
                      <span className="mono-val">{live2dSettings.manualAngles.angleX}°</span>
                    </label>
                    <label className="l2d-angle-row">
                      <span>上下 Y</span>
                      <input
                        id="slider-l2d-angle-y"
                        type="range"
                        min={-15}
                        max={15}
                        step={1}
                        value={live2dSettings.manualAngles.angleY}
                        onChange={(e) =>
                          onUpdateLive2DManualAngles({ angleY: Number(e.target.value) })
                        }
                      />
                      <span className="mono-val">{live2dSettings.manualAngles.angleY}°</span>
                    </label>
                    <label className="l2d-angle-row">
                      <span>傾げ Z</span>
                      <input
                        id="slider-l2d-angle-z"
                        type="range"
                        min={-13}
                        max={13}
                        step={1}
                        value={live2dSettings.manualAngles.angleZ}
                        onChange={(e) =>
                          onUpdateLive2DManualAngles({ angleZ: Number(e.target.value) })
                        }
                      />
                      <span className="mono-val">{live2dSettings.manualAngles.angleZ}°</span>
                    </label>
                    <label className="l2d-angle-row">
                      <span>体傾き</span>
                      <input
                        id="slider-l2d-body-z"
                        type="range"
                        min={-10}
                        max={10}
                        step={1}
                        value={live2dSettings.manualAngles.bodyAngleZ}
                        onChange={(e) =>
                          onUpdateLive2DManualAngles({ bodyAngleZ: Number(e.target.value) })
                        }
                      />
                      <span className="mono-val">{live2dSettings.manualAngles.bodyAngleZ}°</span>
                    </label>
                  </div>
                </div>
              )}

              <div className="slider-block">
                <div className="slider-header">
                  <label htmlFor="slider-l2d-physics">
                    Physics3 物理揺れ（髪・スカート・ピアス・瞳）
                  </label>
                  <span className="mono-val">{live2dSettings.physicsStrength}%</span>
                </div>
                <input
                  id="slider-l2d-physics"
                  type="range"
                  min={0}
                  max={180}
                  step={5}
                  value={live2dSettings.physicsStrength}
                  onChange={(e) =>
                    onUpdateLive2DSettings({ physicsStrength: Number(e.target.value) })
                  }
                />
              </div>

              <details id="details-l2d-neck" className="l2d-neck-details">
                <summary>首の接続位置・頭サイズ微調整</summary>
                <div className="l2d-neck-body">
                  <div className="l2d-angle-grid">
                    <label className="l2d-angle-row">
                      <span>接続 X</span>
                      <input
                        id="slider-l2d-neck-x"
                        type="range"
                        min={-20}
                        max={20}
                        step={1}
                        value={live2dSettings.neckOffset.x}
                        onChange={(e) =>
                          onUpdateLive2DNeckOffset({ x: Number(e.target.value) })
                        }
                      />
                      <span className="mono-val">{live2dSettings.neckOffset.x}px</span>
                    </label>
                    <label className="l2d-angle-row">
                      <span>接続 Y</span>
                      <input
                        id="slider-l2d-neck-y"
                        type="range"
                        min={-20}
                        max={20}
                        step={1}
                        value={live2dSettings.neckOffset.y}
                        onChange={(e) =>
                          onUpdateLive2DNeckOffset({ y: Number(e.target.value) })
                        }
                      />
                      <span className="mono-val">{live2dSettings.neckOffset.y}px</span>
                    </label>
                    <label className="l2d-angle-row">
                      <span>頭倍率</span>
                      <input
                        id="slider-l2d-head-scale"
                        type="range"
                        min={88}
                        max={112}
                        step={1}
                        value={live2dSettings.neckOffset.headScalePct}
                        onChange={(e) =>
                          onUpdateLive2DNeckOffset({ headScalePct: Number(e.target.value) })
                        }
                      />
                      <span className="mono-val">{live2dSettings.neckOffset.headScalePct}%</span>
                    </label>
                  </div>
                  <button
                    id="btn-l2d-reset-neck"
                    type="button"
                    className="btn-inline-reset l2d-neck-reset"
                    onClick={onResetLive2DNeckOffset}
                  >
                    <RotateCcw size={11} /> 接続位置をリセット
                  </button>
                </div>
              </details>
            </>
          ) : avatarEngine === 'vrm-3d' ? (
            <div className="vrm-info-box" role="note">
              <span className="vrm-info-badge">3D VRM</span>
              <span>
                まばたき・呼吸・視線・髪/スカート揺れは常時動作中。画角（Q/W/E）・ポーズ（Z/X/C/V）・表情（1/2/3）・口パクと連動します。
              </span>
            </div>
          ) : (
            <div className="slider-block">
              <div className="slider-header">
                <label htmlFor="slider-motion-strength">体スウェイ・動きの強さ</label>
                <span className="mono-val">{motionStrength}%</span>
              </div>
              <input
                id="slider-motion-strength"
                type="range"
                min={30}
                max={160}
                step={5}
                value={motionStrength}
                onChange={(e) => onMotionStrengthChange(Number(e.target.value))}
              />
            </div>
          )}
        </div>

        {/* Shared 3-Angle Camera Presets (Q 全身 / W 上半身 / E 顔アップ) */}
        <div className="camera-preset-grid">
          {CAMERA_KEYS.map((preset) => {
            const meta = CAMERA_PRESETS[preset];
            const isPresetActive =
              avatarEngine !== '2d-pose'
                ? live2dCameraPreset === preset
                : activeCameraPreset === preset && (preset === 'full' || avatarPose === 'normal');
            return (
              <button
                key={preset}
                id={`btn-camera-${preset}`}
                type="button"
                className={`camera-preset-btn ${isPresetActive ? 'is-active' : ''}`}
                onClick={() => onSelectCameraPreset(preset)}
              >
                <span className="kbd-chip">{meta.keyHint}</span>
                <span className="camera-title">{meta.label}</span>
                <span className="camera-sub">{meta.description}</span>
              </button>
            );
          })}
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-scale">
              <Sliders size={12} className="inline-icon" /> 大きさ（ズーム）
            </label>
            <div className="slider-right-group">
              <span className="mono-val">{scale}%</span>
              <button
                id="btn-reset-transform"
                type="button"
                className="btn-link-reset"
                onClick={onResetTransform}
              >
                <RotateCcw size={12} />
                <span>全身に戻す</span>
              </button>
            </div>
          </div>
          <input
            id="slider-scale"
            type="range"
            min={55}
            max={220}
            step={1}
            value={scale}
            onPointerDown={() => onSliderDragChange(true)}
            onPointerUp={() => onSliderDragChange(false)}
            onPointerCancel={() => onSliderDragChange(false)}
            onChange={(e) => onScaleChange(Number(e.target.value))}
          />
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-offset-y">上下位置</label>
            <span className="mono-val">{offsetY > 0 ? `+${offsetY}` : offsetY}%</span>
          </div>
          <input
            id="slider-offset-y"
            type="range"
            min={-35}
            max={45}
            step={1}
            value={offsetY}
            onPointerDown={() => onSliderDragChange(true)}
            onPointerUp={() => onSliderDragChange(false)}
            onPointerCancel={() => onSliderDragChange(false)}
            onChange={(e) => onOffsetYChange(Number(e.target.value))}
          />
        </div>
      </section>

      {/* 2. Expression Modes */}
      <section className="panel-section">
        <div className="section-heading">
          <Sparkles size={15} />
          <h2>表情モード</h2>
          <span className="section-hint">キー 1 / 2 / 3</span>
        </div>
        {avatarEngine === 'vrm-3d' ? (
          <div className="expression-grid" role="group" aria-label="3D表情">
            <button type="button" style={{ gridColumn: '1 / -1' }}
              className={`expr-btn ${!vrmFace && expressionMode === 'normal' ? 'is-active' : ''}`}
              onClick={() => onVrmFace(null)}>1 · ポーズに連動</button>
            {faceKeys.map(face => {
              const active = (vrmFace ?? expressionMode) === face;
              return (
                <button key={face} type="button" data-face={face} aria-pressed={active}
                  className={`expr-btn ${active ? 'is-active' : ''}`}
                  onClick={() => onVrmFace(face)}>
                  <span className="expr-title">{faces[face]}</span>
                </button>
              );
            })}
          </div>
        ) : (
        <div className="expression-grid">
          <button
            id="btn-mode-normal"
            type="button"
            className={`expr-btn ${expressionMode === 'normal' ? 'is-active' : ''}`}
            onClick={() => onExpressionChange('normal')}
          >
            <span className="kbd-chip">1</span>
            <Smile size={16} />
            <span className="expr-title">通常</span>
            <span className="expr-sub">口パク＋まばたき</span>
          </button>

          <button
            id="btn-mode-happy"
            type="button"
            className={`expr-btn expr-happy ${expressionMode === 'happy' ? 'is-active' : ''}`}
            onClick={() => onExpressionChange('happy')}
          >
            <span className="kbd-chip">2</span>
            <Sparkles size={16} />
            <span className="expr-title">ワクワク笑顔</span>
            <span className="expr-sub">的中・歓喜</span>
          </button>

          <button
            id="btn-mode-thinking"
            type="button"
            className={`expr-btn expr-thinking ${expressionMode === 'thinking' ? 'is-active' : ''}`}
            onClick={() => onExpressionChange('thinking')}
          >
            <span className="kbd-chip">3</span>
            <Brain size={16} />
            <span className="expr-title">予想中</span>
            <span className="expr-sub">真剣・分析顔</span>
          </button>
        </div>
        )}
      </section>

      {/* 3. Microphone & Lip-Sync */}
      <section className="panel-section">
        <div className="section-heading">
          <Mic size={15} />
          <h2>マイク連動・口パク</h2>
          <span className={`live-tag ${isTalking ? 'is-talking' : ''}`}>
            {isTalking ? '発話中' : '待機中'}
          </span>
        </div>

        <div className="mic-actions">
          <button
            id="btn-mic-toggle"
            type="button"
            className={`btn-primary ${isMicActive ? 'is-recording' : ''}`}
            onClick={isMicActive ? onStopMic : onStartMic}
          >
            {isMicActive ? <MicOff size={16} /> : <Mic size={16} />}
            <span>{isMicActive ? 'マイクを停止' : 'マイクを開始'}</span>
          </button>

          <button
            id="btn-demo-talk"
            type="button"
            className={`btn-secondary ${isDemoTalking ? 'is-active' : ''}`}
            onClick={onToggleDemoTalk}
            title="マイクなしで口パクとバウンスを自動シミュレーション"
          >
            <Radio size={15} />
            <span>{isDemoTalking ? 'デモ停止' : 'デモ発話'}</span>
          </button>

          <button
            id="btn-hold-talk"
            type="button"
            className="btn-secondary"
            onMouseDown={() => onHoldTestTalking(true)}
            onMouseUp={() => onHoldTestTalking(false)}
            onMouseLeave={() => onHoldTestTalking(false)}
            onTouchStart={() => onHoldTestTalking(true)}
            onTouchEnd={() => onHoldTestTalking(false)}
            title="押している間だけ口を開きます"
          >
            <span>長押しテスト</span>
          </button>
        </div>

        {micError && (
          <p className="mic-error" role="alert">
            {micError}
          </p>
        )}

        <div className="meter-block">
          <div className="slider-header">
            <span>入力音量メーター</span>
            <span className="mono-val">{volume} / 100</span>
          </div>
          <div className="volume-meter-track" aria-label="入力音量メーター">
            <div
              className={`volume-meter-fill ${volume >= threshold ? 'is-over' : ''}`}
              style={{ width: `${Math.min(100, volume)}%` }}
            />
            <div
              className="volume-threshold-marker"
              style={{ left: `${threshold}%` }}
              title={`しきい値: ${threshold}`}
            />
          </div>
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-threshold">口開きしきい値</label>
            <span className="mono-val">{threshold}</span>
          </div>
          <input
            id="slider-threshold"
            type="range"
            min={3}
            max={75}
            step={1}
            value={threshold}
            onChange={(e) => onThresholdChange(Number(e.target.value))}
          />
        </div>
      </section>

      {/* 3.5. AivisSpeech TTS Section */}
      <AivisTtsSection
        settings={tts.settings}
        onUpdateSettings={tts.updateSettings}
        onClearSavedCredentials={tts.clearSavedCredentials}
        speakers={tts.speakers}
        isLoadingSpeakers={tts.isLoadingSpeakers}
        isSynthesizing={tts.isSynthesizing}
        isPlayingTts={tts.isPlayingTts}
        ttsError={tts.ttsError}
        ttsStatus={tts.ttsStatus}
        scriptLines={tts.scriptLines}
        currentLineIndex={tts.currentLineIndex}
        onResetLineIndex={() => tts.setCurrentLineIndex(0)}
        onFetchSpeakers={() => void tts.fetchSpeakers()}
        onSpeakFull={() => void tts.speakFullScript()}
        onSpeakNextLine={onSpeakNextWithSync}
        onStopSpeaking={tts.stopSpeaking}
        onSaveWav={() => void tts.saveWav()}
        playheadSec={playheadSec}
        insertMode={aivisInsertMode}
        onInsertModeChange={onAivisInsertModeChange}
        onAddToTimelineSingle={onAddTtsToTimelineSingle}
        onAddLinesToTimelineBatch={onAddTtsLinesToTimelineBatch}
      />

      {/* 3.8. Magical Girl Channel & Episode Title Telops */}
      <TitleTelopSection
        settings={titleTelops}
        onUpdateChannel={onUpdateChannelTitle}
        onUpdateEpisode={onUpdateEpisodeTitle}
        isEpisodeIntroPlaying={isEpisodeIntroPlaying}
        onPlayEpisodeIntro={onPlayEpisodeIntro}
      />

      {/* 4. TV Variety Flip Board */}
      <section className="panel-section">
        <div className="section-heading">
          <FileText size={15} />
          <h2>TV風フリップボード</h2>
          <button
            id="btn-flip-toggle"
            type="button"
            className={`telop-switch ${flipVisible ? 'is-on' : ''}`}
            onClick={onToggleFlipVisible}
            aria-pressed={flipVisible}
          >
            {flipVisible ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{flipVisible ? '表示中' : '非表示'}</span>
          </button>
        </div>

        <div className="flip-nav-row">
          <button
            id="btn-flip-prev"
            type="button"
            className="btn-secondary flip-nav-btn"
            onClick={onPrevFlip}
            disabled={flips.length <= 1}
            title="前のフリップへめくる (←キー)"
          >
            <ChevronLeft size={15} />
            <span>前へ</span>
          </button>

          <span id="flip-page-indicator" className="flip-page-badge">
            {flips.length > 0 ? `${activeFlipIndex + 1} / ${flips.length}` : '0 / 0'}
          </span>

          <button
            id="btn-flip-next"
            type="button"
            className="btn-secondary flip-nav-btn"
            onClick={onNextFlip}
            disabled={flips.length <= 1}
            title="次のフリップへめくる (→キー)"
          >
            <span>次へ</span>
            <ChevronRight size={15} />
          </button>

          <button
            id="btn-flip-add"
            type="button"
            className="btn-icon-action"
            onClick={onAddFlip}
            title="フリップを1枚追加"
            aria-label="フリップを追加"
          >
            <Plus size={15} />
          </button>

          <button
            id="btn-flip-delete"
            type="button"
            className="btn-icon-danger"
            onClick={onDeleteCurrentFlip}
            disabled={flips.length <= 1}
            title="現在のフリップを削除"
            aria-label="現在のフリップを削除"
          >
            <Trash2 size={14} />
          </button>
        </div>

        {currentFlip && (
          <div className="flip-editor">
            <div className="input-row">
              <label htmlFor="input-flip-ribbon" className="input-tag tag-flip">
                見出し
              </label>
              <input
                id="input-flip-ribbon"
                type="text"
                placeholder="例：今日の本命！"
                value={currentFlip.ribbon}
                onChange={(e) => onUpdateCurrentFlip({ ribbon: e.target.value })}
              />
            </div>

            <div className="flip-textarea-wrap">
              <label htmlFor="input-flip-body" className="sr-only">
                フリップ本文
              </label>
              <textarea
                id="input-flip-body"
                rows={3}
                placeholder="フリップに表示するテキスト（改行OK）"
                value={currentFlip.body}
                onChange={(e) => onUpdateCurrentFlip({ body: e.target.value })}
              />
            </div>

            <div className="flip-theme-row">
              <span className="flip-theme-label">ボード枠カラー</span>
              <div className="flip-theme-toggle">
                {(['turf', 'pink-gold'] as FlipTheme[]).map((theme) => (
                  <button
                    key={theme}
                    id={`btn-flip-theme-${theme}`}
                    type="button"
                    className={currentFlip.theme === theme ? 'is-active' : ''}
                    onClick={() => onUpdateCurrentFlip({ theme })}
                  >
                    <span
                      className={`mini-dot ${theme === 'turf' ? 'dot-turf' : 'dot-pink'}`}
                    />
                    {theme === 'turf' ? 'ターフ緑' : 'ピンク×金'}
                  </button>
                ))}
              </div>
            </div>

            <div className="font-scale-card">
              <div className="font-scale-card-head">
                <span>ページ {activeFlipIndex + 1} の文字サイズ（自動保存）</span>
                <button
                  id="btn-flip-font-reset"
                  type="button"
                  className="btn-link-reset"
                  onClick={() =>
                    onUpdateCurrentFlip({ ribbonFontScale: 100, bodyFontScale: 100 })
                  }
                  disabled={
                    (currentFlip.ribbonFontScale ?? 100) === 100 &&
                    (currentFlip.bodyFontScale ?? 100) === 100
                  }
                  title="このページの文字サイズを100%にリセット"
                >
                  <RotateCcw size={11} />
                  <span>リセット</span>
                </button>
              </div>

              <div className="slider-block">
                <div className="slider-header">
                  <label htmlFor="slider-flip-ribbon-font">見出し文字サイズ</label>
                  <span className="mono-val">{currentFlip.ribbonFontScale ?? 100}%</span>
                </div>
                <input
                  id="slider-flip-ribbon-font"
                  type="range"
                  min={60}
                  max={160}
                  step={5}
                  value={currentFlip.ribbonFontScale ?? 100}
                  onChange={(e) =>
                    onUpdateCurrentFlip({ ribbonFontScale: Number(e.target.value) })
                  }
                />
              </div>

              <div className="slider-block">
                <div className="slider-header">
                  <label htmlFor="slider-flip-body-font">本文文字サイズ</label>
                  <span className="mono-val">{currentFlip.bodyFontScale ?? 100}%</span>
                </div>
                <input
                  id="slider-flip-body-font"
                  type="range"
                  min={60}
                  max={160}
                  step={5}
                  value={currentFlip.bodyFontScale ?? 100}
                  onChange={(e) =>
                    onUpdateCurrentFlip({ bodyFontScale: Number(e.target.value) })
                  }
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 5. Background Mode (7 Presets including OBS Transparent & Chroma Blue / White / Black) */}
      <section className="panel-section">
        <div className="section-heading">
          <Layers size={15} />
          <h2>背景モード</h2>
        </div>

        <div className="bg-mode-grid">
          <button
            id="btn-bg-turf"
            type="button"
            className={`bg-choice-btn ${backgroundMode === 'turf' ? 'is-active' : ''}`}
            onClick={() => onBackgroundModeChange('turf')}
          >
            <span className="bg-swatch swatch-turf" />
            <span>芝コース風</span>
          </button>
          <button
            id="btn-bg-chroma"
            type="button"
            className={`bg-choice-btn ${backgroundMode === 'chroma' ? 'is-active' : ''}`}
            onClick={() => onBackgroundModeChange('chroma')}
          >
            <span className="bg-swatch swatch-chroma" />
            <span>クロマキー緑</span>
          </button>
          <button
            id="btn-bg-chroma-blue"
            type="button"
            className={`bg-choice-btn ${backgroundMode === 'chroma-blue' ? 'is-active' : ''}`}
            onClick={() => onBackgroundModeChange('chroma-blue')}
          >
            <span className="bg-swatch swatch-chroma-blue" />
            <span>クロマキー青</span>
          </button>
          <button
            id="btn-bg-solid-white"
            type="button"
            className={`bg-choice-btn ${backgroundMode === 'solid-white' ? 'is-active' : ''}`}
            onClick={() => onBackgroundModeChange('solid-white')}
          >
            <span className="bg-swatch swatch-white" />
            <span>単色白</span>
          </button>
          <button
            id="btn-bg-solid-black"
            type="button"
            className={`bg-choice-btn ${backgroundMode === 'solid-black' ? 'is-active' : ''}`}
            onClick={() => onBackgroundModeChange('solid-black')}
          >
            <span className="bg-swatch swatch-black" />
            <span>単色黒</span>
          </button>
          <button
            id="btn-bg-custom"
            type="button"
            className={`bg-choice-btn ${backgroundMode === 'custom' ? 'is-active' : ''}`}
            onClick={() => onBackgroundModeChange('custom')}
          >
            <span className="bg-swatch swatch-custom">
              <ImageIcon size={12} />
            </span>
            <span>出馬表・画像</span>
          </button>
          <button
            id="btn-bg-transparent"
            type="button"
            className={`bg-choice-btn bg-choice-wide ${backgroundMode === 'transparent' ? 'is-active' : ''}`}
            onClick={() => onBackgroundModeChange('transparent')}
          >
            <span className="bg-swatch swatch-transparent" />
            <span>OBS完全透過</span>
          </button>
        </div>

        {backgroundMode === 'custom' && (
          <div className="custom-bg-controls">
            <input
              ref={fileInputRef}
              id="input-bg-file"
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={handleFileChange}
            />
            <div className="custom-bg-row">
              <button
                id="btn-upload-bg"
                type="button"
                className="btn-secondary flex-1"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={15} />
                <span>{customBgName ? '画像を変更' : '背景画像をアップロード'}</span>
              </button>
              {customBgName && (
                <button
                  id="btn-clear-bg"
                  type="button"
                  className="btn-icon-danger"
                  onClick={onClearCustomBg}
                  title="アップロード画像を削除"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            {customBgName && (
              <div className="custom-bg-meta">
                <span className="file-name-truncate" title={customBgName}>
                  {customBgName}
                </span>
                <div className="fit-toggle">
                  <button
                    type="button"
                    className={customImageFit === 'cover' ? 'is-active' : ''}
                    onClick={() => onCustomImageFitChange('cover')}
                  >
                    全体表示
                  </button>
                  <button
                    type="button"
                    className={customImageFit === 'contain' ? 'is-active' : ''}
                    onClick={() => onCustomImageFitChange('contain')}
                  >
                    全体収める
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {backgroundMode === 'transparent' && (
          <div className="obs-helper-box">
            <p>
              プレビューでは透過確認用の市松模様を表示しています。OBSブラウザソース収録時は下のボタンで完全透過ステージのみに切り替えられます。
            </p>
            <button
              id="btn-obs-transparent-launch"
              type="button"
              className="btn-secondary full-width"
              onClick={onEnableObsCleanTransparent}
            >
              <span>OBS用・完全透過フルステージを開く</span>
            </button>
          </div>
        )}
      </section>

      {/* 6. Horse Racing Prediction Telop */}
      <section className="panel-section">
        <div className="section-heading">
          <Trophy size={15} />
          <h2>競馬予想ボード</h2>
          <button
            id="btn-telop-toggle"
            type="button"
            className={`telop-switch ${prediction.visible ? 'is-on' : ''}`}
            onClick={() =>
              onPredictionChange({ ...prediction, visible: !prediction.visible })
            }
            aria-pressed={prediction.visible}
          >
            {prediction.visible ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{prediction.visible ? '表示中' : '非表示'}</span>
          </button>
        </div>

        <div className="telop-inputs">
          <div className="input-row" role="group" aria-label="予想ボードの表示位置">
            <span className="input-tag tag-race">位置</span>
            {(['top', 'center', 'bottom'] as const).map(position => (
              <button type="button" key={position} data-board={position}
                className="nle-mini-btn" style={{flex: 1, height: 32,
                  background: (prediction.position ?? 'top') === position ? '#146341' : undefined}}
                aria-pressed={(prediction.position ?? 'top') === position}
                onClick={() => onPredictionChange({ ...prediction, position })}>
                {{top: '上', center: '中央', bottom: '下'}[position]}
              </button>
            ))}
          </div>
          <div className="input-row">
            <label htmlFor="input-race-name" className="input-tag tag-race">
              レース
            </label>
            <input
              id="input-race-name"
              type="text"
              placeholder="例：有馬記念 (GⅠ)"
              value={prediction.raceName}
              onChange={(e) =>
                onPredictionChange({ ...prediction, raceName: e.target.value })
              }
            />
          </div>

          <div className="input-row">
            <label htmlFor="input-honmei" className="input-tag tag-honmei">
              ◎ 本命
            </label>
            <input
              id="input-honmei"
              type="text"
              placeholder="本命の馬名を入力"
              value={prediction.honmei}
              onChange={(e) =>
                onPredictionChange({ ...prediction, honmei: e.target.value })
              }
            />
          </div>

          <div className="input-row">
            <label htmlFor="input-taikou" className="input-tag tag-taikou">
              ○ 対抗
            </label>
            <input
              id="input-taikou"
              type="text"
              placeholder="対抗の馬名を入力"
              value={prediction.taikou}
              onChange={(e) =>
                onPredictionChange({ ...prediction, taikou: e.target.value })
              }
            />
          </div>

          <div className="input-row">
            <label htmlFor="input-tanana" className="input-tag tag-tanana">
              ▲ 単穴
            </label>
            <input
              id="input-tanana"
              type="text"
              placeholder="単穴の馬名を入力"
              value={prediction.tanana}
              onChange={(e) =>
                onPredictionChange({ ...prediction, tanana: e.target.value })
              }
            />
          </div>
        </div>

        <div className="font-scale-card">
          <div className="slider-block">
            <div className="slider-header">
              <label htmlFor="slider-pred-font">予想ボード 文字サイズ</label>
              <div className="slider-right-group">
                <span className="mono-val">{prediction.fontScale ?? 100}%</span>
                <button
                  id="btn-pred-font-reset"
                  type="button"
                  className="btn-link-reset"
                  onClick={() => onPredictionChange({ ...prediction, fontScale: 100 })}
                  disabled={(prediction.fontScale ?? 100) === 100}
                  title="予想ボードの文字サイズを100%にリセット"
                >
                  <RotateCcw size={11} />
                  <span>リセット</span>
                </button>
              </div>
            </div>
            <input
              id="slider-pred-font"
              type="range"
              min={75}
              max={140}
              step={5}
              value={prediction.fontScale ?? 100}
              onChange={(e) =>
                onPredictionChange({ ...prediction, fontScale: Number(e.target.value) })
              }
            />
          </div>
        </div>
      </section>
    </aside>
  );
}
