import { useCallback, useEffect, useState } from 'react';
import { Award } from 'lucide-react';
import { AvatarStage } from './components/AvatarStage';
import { ControlPanel } from './components/ControlPanel';
import { useAutoBlink } from './hooks/useAutoBlink';
import { useMicLipSync } from './hooks/useMicLipSync';
import type {
  AspectRatio,
  BackgroundMode,
  CustomImageFit,
  ExpressionMode,
  PredictionData,
} from './types';

const DEFAULT_SCALE = 108;
const DEFAULT_OFFSET_Y = 24;

export default function App() {
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [expressionMode, setExpressionMode] = useState<ExpressionMode>('normal');
  const [threshold, setThreshold] = useState<number>(18);
  const [scale, setScale] = useState<number>(DEFAULT_SCALE);
  const [offsetY, setOffsetY] = useState<number>(DEFAULT_OFFSET_Y);

  const [backgroundMode, setBackgroundMode] = useState<BackgroundMode>('turf');
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [customBgName, setCustomBgName] = useState<string | null>(null);
  const [customImageFit, setCustomImageFit] = useState<CustomImageFit>('cover');
  const [obsCleanMode, setObsCleanMode] = useState<boolean>(false);

  const [prediction, setPrediction] = useState<PredictionData>({
    visible: true,
    raceName: '日本ダービー (GⅠ)',
    honmei: 'ターフプリンセス',
    taikou: 'サンデーサンライズ',
    tanana: 'ゴールデンダッシュ',
  });

  const {
    isMicActive,
    isDemoTalking,
    isTalking,
    volume,
    error: micError,
    startMic,
    stopMic,
    toggleDemoTalk,
    setHoldTestTalking,
  } = useMicLipSync(threshold);

  const isBlinking = useAutoBlink(expressionMode === 'normal');

  // Keyboard shortcuts: 1 / 2 / 3 for expressions, Esc to exit clean OBS view
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && obsCleanMode) {
        setObsCleanMode(false);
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

      if (event.key === '1') {
        setExpressionMode('normal');
      } else if (event.key === '2') {
        setExpressionMode('happy');
      } else if (event.key === '3') {
        setExpressionMode('thinking');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [obsCleanMode]);

  // Make page background fully transparent in OBS clean transparent mode
  useEffect(() => {
    const isObsFullTransparent = obsCleanMode && backgroundMode === 'transparent';
    document.documentElement.classList.toggle('obs-transparent-body', isObsFullTransparent);
    document.body.classList.toggle('obs-transparent-body', isObsFullTransparent);
    return () => {
      document.documentElement.classList.remove('obs-transparent-body');
      document.body.classList.remove('obs-transparent-body');
    };
  }, [obsCleanMode, backgroundMode]);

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

  const handleResetTransform = useCallback(() => {
    setScale(DEFAULT_SCALE);
    setOffsetY(DEFAULT_OFFSET_Y);
  }, []);

  const handleEnableObsCleanTransparent = useCallback(() => {
    setBackgroundMode('transparent');
    setObsCleanMode(true);
  }, []);

  return (
    <div className={`studio-app ${obsCleanMode ? 'is-obs-clean' : ''}`}>
      {!obsCleanMode && (
        <header className="studio-header">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <Award size={18} />
            </div>
            <div className="brand-titles">
              <h1>V-Horse Studio</h1>
              <span className="brand-subtitle">2.5D 競馬予想 VTuber ショート動画収録</span>
            </div>
          </div>

          <div className="header-status-bar">
            <span className={`status-indicator ${isMicActive ? 'is-live' : ''}`}>
              <span className="status-dot" />
              {isMicActive ? 'MIC ON' : isDemoTalking ? 'DEMO TALK' : 'MIC STANDBY'}
            </span>
            <span className="shortcut-hint">
              ショートカット: <kbd>1</kbd>通常 <kbd>2</kbd>笑顔 <kbd>3</kbd>予想中
            </span>
          </div>
        </header>
      )}

      <main className={`studio-main ${obsCleanMode ? 'is-obs-clean' : ''}`}>
        <AvatarStage
          aspectRatio={aspectRatio}
          onAspectRatioChange={setAspectRatio}
          expressionMode={expressionMode}
          isTalking={isTalking}
          isBlinking={isBlinking}
          scale={scale}
          offsetY={offsetY}
          backgroundMode={backgroundMode}
          customBgUrl={customBgUrl}
          customImageFit={customImageFit}
          prediction={prediction}
          obsCleanMode={obsCleanMode}
          onToggleObsCleanMode={() => setObsCleanMode((prev) => !prev)}
        />

        {!obsCleanMode && (
          <ControlPanel
            expressionMode={expressionMode}
            onExpressionChange={setExpressionMode}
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
            scale={scale}
            offsetY={offsetY}
            onScaleChange={setScale}
            onOffsetYChange={setOffsetY}
            onResetTransform={handleResetTransform}
            backgroundMode={backgroundMode}
            onBackgroundModeChange={setBackgroundMode}
            customBgName={customBgName}
            customImageFit={customImageFit}
            onCustomBgUpload={handleCustomBgUpload}
            onClearCustomBg={handleClearCustomBg}
            onCustomImageFitChange={setCustomImageFit}
            onEnableObsCleanTransparent={handleEnableObsCleanTransparent}
            prediction={prediction}
            onPredictionChange={setPrediction}
          />
        )}
      </main>
    </div>
  );
}
