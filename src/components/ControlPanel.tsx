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
} from 'lucide-react';
import { AivisTtsSection } from './AivisTtsSection';
import { TitleTelopSection } from './TitleTelopSection';
import type { UseAivisTtsResult } from '../hooks/useAivisTts';
import {
  CAMERA_PRESETS,
  type AvatarRenderMode,
  type BackgroundMode,
  type CameraPreset,
  type ChannelTitleSettings,
  type CustomImageFit,
  type EpisodeTitleSettings,
  type ExpressionMode,
  type FlipCard,
  type FlipTheme,
  type PredictionData,
  type RigMotionIntensity,
  type RigPartOffsets,
  type StudioMode,
  type TitleTelopSettings,
} from '../types';

interface ControlPanelProps {
  studioMode: StudioMode;
  onStudioModeChange: (mode: StudioMode) => void;
  avatarVisible: boolean;
  onToggleAvatarVisible: () => void;
  avatarRenderMode: AvatarRenderMode;
  onAvatarRenderModeChange: (mode: AvatarRenderMode) => void;
  rigMotionIntensity: RigMotionIntensity;
  onRigMotionIntensityChange: (intensity: RigMotionIntensity) => void;
  rigPartOffsets: RigPartOffsets;
  onUpdateRigPartOffset: (part: keyof RigPartOffsets, axis: 'x' | 'y', value: number) => void;
  onResetRigPartOffsets: () => void;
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
  onUpdateCurrentFlip: (patch: Partial<Pick<FlipCard, 'ribbon' | 'body' | 'theme'>>) => void;
  // Magical Title Telops
  titleTelops: TitleTelopSettings;
  onUpdateChannelTitle: (patch: Partial<ChannelTitleSettings>) => void;
  onUpdateEpisodeTitle: (patch: Partial<EpisodeTitleSettings>) => void;
  isEpisodeIntroPlaying: boolean;
  onPlayEpisodeIntro: () => void;
  // Direct video / clip recording props
  isVideoRecordSupported: boolean;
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
}

const CAMERA_KEYS: CameraPreset[] = ['full', 'upper', 'face'];

const RIG_INTENSITY_OPTIONS: Array<{ value: RigMotionIntensity; label: string }> = [
  { value: 'subtle', label: '控えめ' },
  { value: 'normal', label: '標準' },
  { value: 'lively', label: '活発（アイドル風）' },
];

const RIG_OFFSET_PARTS: Array<{ key: keyof RigPartOffsets; label: string }> = [
  { key: 'hat', label: '帽子' },
  { key: 'front_hair', label: '前髪' },
  { key: 'eyes', label: '目' },
  { key: 'mouth', label: '口' },
];

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ControlPanel({
  studioMode,
  onStudioModeChange,
  avatarVisible,
  onToggleAvatarVisible,
  avatarRenderMode,
  onAvatarRenderModeChange,
  rigMotionIntensity,
  onRigMotionIntensityChange,
  rigPartOffsets,
  onUpdateRigPartOffset,
  onResetRigPartOffsets,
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
                  ? '9:16ステージ映像＋マイク/AivisSpeech音声を録画し、停止すると自動でタイムラインへ保存'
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

      {/* 1. Avatar Render Mode, 3-Angle Presets & Live2D Rig Controls */}
      <section className="panel-section">
        <div className="section-heading">
          <Camera size={15} />
          <h2>キャラ表示方式・画角</h2>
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

        {/* Display Mode Switcher: 1-Sheet Sprite vs Live2D-Style Layered Rig */}
        <div className="rig-mode-switch" role="group" aria-label="表示方式切り替え">
          <button
            id="btn-panel-mode-sprite"
            type="button"
            className={`rig-mode-btn ${avatarRenderMode === 'sprite' ? 'is-active' : ''}`}
            onClick={() => onAvatarRenderModeChange('sprite')}
          >
            <Layers size={13} />
            <span>1枚絵モード</span>
          </button>
          <button
            id="btn-panel-mode-live2d"
            type="button"
            className={`rig-mode-btn is-live2d ${avatarRenderMode === 'live2d' ? 'is-active' : ''}`}
            onClick={() => onAvatarRenderModeChange('live2d')}
          >
            <Sparkles size={13} />
            <span>Live2D風レイヤー</span>
          </button>
        </div>

        {avatarRenderMode === 'live2d' ? (
          <div className="rig-controls-box">
            <div className="rig-intensity-block">
              <span className="rig-sub-label">モーション強さ（物理揺れ・首傾げ）</span>
              <div className="rig-intensity-grid" role="group" aria-label="モーション強さ">
                {RIG_INTENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    id={`btn-rig-intensity-${opt.value}`}
                    type="button"
                    className={`rig-intensity-btn ${rigMotionIntensity === opt.value ? 'is-active' : ''}`}
                    onClick={() => onRigMotionIntensityChange(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <details id="details-rig-offsets" className="rig-offsets-details">
              <summary>パーツ位置微調整（帽子・前髪・目・口）</summary>
              <div className="rig-offsets-body">
                {RIG_OFFSET_PARTS.map((part) => {
                  const xy = rigPartOffsets[part.key];
                  return (
                    <div key={part.key} className="rig-offset-group">
                      <span className="rig-offset-part-label">{part.label}</span>
                      <div className="rig-offset-sliders">
                        <label>
                          <span>X</span>
                          <input
                            id={`slider-rig-${part.key}-x`}
                            type="range"
                            min={-30}
                            max={30}
                            step={1}
                            value={xy.x}
                            onChange={(e) =>
                              onUpdateRigPartOffset(part.key, 'x', Number(e.target.value))
                            }
                          />
                          <span className="mono-val">{xy.x}</span>
                        </label>
                        <label>
                          <span>Y</span>
                          <input
                            id={`slider-rig-${part.key}-y`}
                            type="range"
                            min={-30}
                            max={30}
                            step={1}
                            value={xy.y}
                            onChange={(e) =>
                              onUpdateRigPartOffset(part.key, 'y', Number(e.target.value))
                            }
                          />
                          <span className="mono-val">{xy.y}</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
                <button
                  id="btn-rig-offsets-reset"
                  type="button"
                  className="btn-link-reset rig-offsets-reset"
                  onClick={onResetRigPartOffsets}
                >
                  <RotateCcw size={12} />
                  <span>パーツ微調整を0にリセット</span>
                </button>
              </div>
            </details>
          </div>
        ) : (
          <div className="camera-preset-grid">
            {CAMERA_KEYS.map((preset) => {
              const meta = CAMERA_PRESETS[preset];
              return (
                <button
                  key={preset}
                  id={`btn-camera-${preset}`}
                  type="button"
                  className={`camera-preset-btn ${activeCameraPreset === preset ? 'is-active' : ''}`}
                  onClick={() => onSelectCameraPreset(preset)}
                >
                  <span className="kbd-chip">{meta.keyHint}</span>
                  <span className="camera-title">{meta.label}</span>
                  <span className="camera-sub">{meta.description}</span>
                </button>
              );
            })}
          </div>
        )}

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
      </section>
    </aside>
  );
}
