import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award } from 'lucide-react';
import { AvatarStage, type FlipAnimDir } from './components/AvatarStage';
import { ControlPanel } from './components/ControlPanel';
import { useAutoBlink } from './hooks/useAutoBlink';
import { useAivisTts } from './hooks/useAivisTts';
import { useMicLipSync } from './hooks/useMicLipSync';
import { useStageRecorder } from './hooks/useStageRecorder';
import {
  CAMERA_PRESETS,
  type AspectRatio,
  type AvatarSpriteKey,
  type AvatarVariant,
  type BackgroundMode,
  type CameraPreset,
  type CustomImageFit,
  type ExpressionMode,
  type FlipCard,
  type FullscreenMode,
  type PredictionData,
  type StudioMode,
} from './types';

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

export default function App() {
  const [studioMode, setStudioMode] = useState<StudioMode>('live');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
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
      avatarVariant,
      activeSprite,
      expressionMode,
      isTalking,
      scale,
      offsetY,
      prediction,
      flipVisible,
      activeFlip,
    },
    micStream,
    tts.ttsAudioStream,
  );

  const selectCameraPreset = useCallback((preset: CameraPreset) => {
    const config = CAMERA_PRESETS[preset];
    setActiveCameraPreset(preset);
    setAvatarVariant(config.variant);
    setScale(config.framing.scale);
    setOffsetY(config.framing.offsetY);
  }, []);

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
      } else if (event.key === 'ArrowRight' && flipVisible) {
        handleNextFlip();
      } else if (event.key === 'ArrowLeft' && flipVisible) {
        handlePrevFlip();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenMode, exitFullscreen, selectCameraPreset, flipVisible, handleNextFlip, handlePrevFlip]);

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
              <span className="brand-subtitle">2.5D 競馬予想 VTuber 配信・動画収録</span>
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
              表情:<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 画角:<kbd>Q</kbd><kbd>W</kbd><kbd>E</kbd>
            </span>
          </div>
        </header>
      )}

      <main className={`studio-main ${isFullscreen ? 'is-fullscreen' : ''}`}>
        <AvatarStage
          studioMode={studioMode}
          aspectRatio={aspectRatio}
          onAspectRatioChange={setAspectRatio}
          expressionMode={expressionMode}
          avatarVariant={avatarVariant}
          activeSprite={activeSprite}
          isTalking={isTalking}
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
          fullscreenMode={fullscreenMode}
          onEnterFullscreen={enterFullscreen}
          onExitFullscreen={exitFullscreen}
        />

        {!isFullscreen && (
          <ControlPanel
            studioMode={studioMode}
            onStudioModeChange={setStudioMode}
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
            isVideoRecordSupported={isVideoRecordSupported}
            isRecordingVideo={isRecordingVideo}
            recordedElapsedSec={recordedElapsedSec}
            recorderError={recorderError}
            lastRecordedUrl={lastRecordedUrl}
            lastRecordedExt={lastRecordedExt}
            onStartVideoRecording={startVideoRecording}
            onStopVideoRecording={stopVideoRecording}
            tts={tts}
            onSpeakNextWithSync={handleSpeakNextWithSync}
          />
        )}
      </main>
    </div>
  );
}
