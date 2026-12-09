import { useEffect, useRef, useState } from 'react';
import { Monitor, Smartphone, Maximize2, Minimize2 } from 'lucide-react';
import {
  AVATAR_SPRITES,
  type AspectRatio,
  type AvatarSpriteKey,
  type BackgroundMode,
  type CustomImageFit,
  type ExpressionMode,
  type PredictionData,
} from '../types';

interface AvatarStageProps {
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  expressionMode: ExpressionMode;
  isTalking: boolean;
  isBlinking: boolean;
  scale: number;
  offsetY: number;
  backgroundMode: BackgroundMode;
  customBgUrl: string | null;
  customImageFit: CustomImageFit;
  prediction: PredictionData;
  obsCleanMode: boolean;
  onToggleObsCleanMode: () => void;
}

const SPRITE_KEYS = Object.keys(AVATAR_SPRITES) as AvatarSpriteKey[];

export function AvatarStage({
  aspectRatio,
  onAspectRatioChange,
  expressionMode,
  isTalking,
  isBlinking,
  scale,
  offsetY,
  backgroundMode,
  customBgUrl,
  customImageFit,
  prediction,
  obsCleanMode,
  onToggleObsCleanMode,
}: AvatarStageProps) {
  const [bounceTick, setBounceTick] = useState(0);
  const prevTalkingRef = useRef(false);
  const lastBounceAtRef = useRef(0);

  // Trigger a cute pop bounce when speech begins in normal mode
  useEffect(() => {
    const startedTalking = !prevTalkingRef.current && isTalking;
    prevTalkingRef.current = isTalking;

    if (startedTalking && expressionMode === 'normal') {
      const now = performance.now();
      if (now - lastBounceAtRef.current > 420) {
        lastBounceAtRef.current = now;
        setBounceTick((prev) => prev + 1);
      }
    }
  }, [isTalking, expressionMode]);

  const activeSprite: AvatarSpriteKey = (() => {
    if (expressionMode === 'happy') return 'happy_open';
    if (expressionMode === 'thinking') return 'thinking_closed';
    if (isBlinking) return isTalking ? 'blink_open' : 'blink_closed';
    return isTalking ? 'neutral_open' : 'neutral_closed';
  })();

  const hasPredictions =
    prediction.honmei.trim() !== '' ||
    prediction.taikou.trim() !== '' ||
    prediction.tanana.trim() !== '' ||
    prediction.raceName.trim() !== '';

  const showTelop = prediction.visible && hasPredictions;

  const stageBgClass =
    backgroundMode === 'transparent'
      ? obsCleanMode
        ? 'bg-obs-transparent'
        : 'bg-transparent-preview'
      : `bg-mode-${backgroundMode}`;

  const motionClass =
    expressionMode === 'happy'
      ? 'motion-happy'
      : expressionMode === 'thinking'
        ? 'motion-thinking'
        : 'motion-idle';

  return (
    <section
      className={`stage-workspace ${obsCleanMode ? 'is-obs-clean' : ''}`}
      aria-label="VTuber収録ステージ"
    >
      {!obsCleanMode && (
        <div className="stage-toolbar">
          <div className="aspect-toggle" role="group" aria-label="画角切り替え">
            <button
              id="btn-aspect-9-16"
              type="button"
              className={`aspect-btn ${aspectRatio === '9:16' ? 'is-active' : ''}`}
              onClick={() => onAspectRatioChange('9:16')}
            >
              <Smartphone size={15} />
              <span>9:16 縦長</span>
            </button>
            <button
              id="btn-aspect-16-9"
              type="button"
              className={`aspect-btn ${aspectRatio === '16:9' ? 'is-active' : ''}`}
              onClick={() => onAspectRatioChange('16:9')}
            >
              <Monitor size={15} />
              <span>16:9 横長</span>
            </button>
          </div>

          <div className="stage-toolbar-meta">
            <span className="sprite-debug-pill" title="現在表示中の差分アセット">
              {activeSprite}.png
            </span>
            <button
              id="btn-obs-clean-toggle"
              type="button"
              className="btn-ghost-sm"
              onClick={onToggleObsCleanMode}
              title="UIを隠してステージのみを表示（OBS収録・画面キャプチャ向け）"
            >
              <Maximize2 size={14} />
              <span>収録表示</span>
            </button>
          </div>
        </div>
      )}

      {obsCleanMode && (
        <button
          id="btn-obs-clean-exit"
          type="button"
          className="obs-exit-fab"
          onClick={onToggleObsCleanMode}
          title="コントロールパネルに戻る (Esc)"
        >
          <Minimize2 size={14} />
          <span>パネル表示 (Esc)</span>
        </button>
      )}

      <div className="stage-viewport">
        <div
          id="vtuber-stage-canvas"
          className={`stage-canvas ratio-${aspectRatio === '9:16' ? '9-16' : '16-9'} ${stageBgClass}`}
          data-expression={expressionMode}
          data-sprite={activeSprite}
          data-bg-mode={backgroundMode}
        >
          {/* Custom uploaded background (e.g., race card / 出馬表) */}
          {backgroundMode === 'custom' && customBgUrl && (
            <img
              src={customBgUrl}
              alt="カスタム背景"
              className={`stage-custom-bg fit-${customImageFit}`}
            />
          )}

          {backgroundMode === 'custom' && !customBgUrl && (
            <div className="stage-custom-placeholder">
              <span>右パネルから出馬表などの背景画像をアップロードしてください</span>
            </div>
          )}

          {/* Turf course decorative accents */}
          {backgroundMode === 'turf' && (
            <>
              <div className="turf-vignette" aria-hidden="true" />
              <div className="turf-rail" aria-hidden="true" />
            </>
          )}

          {/* Top Horse Racing Prediction Telop */}
          {showTelop && (
            <div
              id="keiba-prediction-telop"
              className={`keiba-telop ${aspectRatio === '16:9' ? 'is-landscape' : ''}`}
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

          {/* 2.5D Avatar Layer */}
          <div className="avatar-anchor">
            <div
              className="avatar-transform-layer"
              style={{
                transform: `translateY(${offsetY}px) scale(${scale / 100})`,
              }}
            >
              <div className={`avatar-motion-layer ${motionClass}`}>
                <div
                  key={bounceTick}
                  className={`avatar-bounce-layer ${bounceTick > 0 ? 'trigger-talk-pop' : ''}`}
                >
                  {SPRITE_KEYS.map((key) => (
                    <img
                      key={key}
                      src={AVATAR_SPRITES[key]}
                      alt={`VTuberアバター (${key})`}
                      draggable={false}
                      className={`avatar-sprite ${activeSprite === key ? 'is-active' : ''}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
