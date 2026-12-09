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
} from 'lucide-react';
import type {
  BackgroundMode,
  CustomImageFit,
  ExpressionMode,
  PredictionData,
} from '../types';

interface ControlPanelProps {
  expressionMode: ExpressionMode;
  onExpressionChange: (mode: ExpressionMode) => void;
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
  scale: number;
  offsetY: number;
  onScaleChange: (value: number) => void;
  onOffsetYChange: (value: number) => void;
  onResetTransform: () => void;
  backgroundMode: BackgroundMode;
  onBackgroundModeChange: (mode: BackgroundMode) => void;
  customBgName: string | null;
  customImageFit: CustomImageFit;
  onCustomBgUpload: (file: File) => void;
  onClearCustomBg: () => void;
  onCustomImageFitChange: (fit: CustomImageFit) => void;
  onEnableObsCleanTransparent: () => void;
  prediction: PredictionData;
  onPredictionChange: (next: PredictionData) => void;
}

export function ControlPanel({
  expressionMode,
  onExpressionChange,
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
  scale,
  offsetY,
  onScaleChange,
  onOffsetYChange,
  onResetTransform,
  backgroundMode,
  onBackgroundModeChange,
  customBgName,
  customImageFit,
  onCustomBgUpload,
  onClearCustomBg,
  onCustomImageFitChange,
  onEnableObsCleanTransparent,
  prediction,
  onPredictionChange,
}: ControlPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onCustomBgUpload(file);
    }
    event.target.value = '';
  };

  return (
    <aside className="control-panel" aria-label="収録コントロールパネル">
      {/* 1. Expression Modes */}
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

      {/* 2. Microphone & Lip-Sync */}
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

      {/* 3. Character Framing */}
      <section className="panel-section">
        <div className="section-heading">
          <Sliders size={15} />
          <h2>キャラクター位置・サイズ</h2>
          <button
            id="btn-reset-transform"
            type="button"
            className="btn-link-reset"
            onClick={onResetTransform}
          >
            <RotateCcw size={13} />
            <span>リセット</span>
          </button>
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-scale">大きさ（ズーム）</label>
            <span className="mono-val">{scale}%</span>
          </div>
          <input
            id="slider-scale"
            type="range"
            min={55}
            max={175}
            step={1}
            value={scale}
            onChange={(e) => onScaleChange(Number(e.target.value))}
          />
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-offset-y">上下位置</label>
            <span className="mono-val">{offsetY > 0 ? `+${offsetY}` : offsetY}px</span>
          </div>
          <input
            id="slider-offset-y"
            type="range"
            min={-220}
            max={220}
            step={2}
            value={offsetY}
            onChange={(e) => onOffsetYChange(Number(e.target.value))}
          />
        </div>
      </section>

      {/* 4. Background Mode */}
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
            className={`bg-choice-btn ${backgroundMode === 'transparent' ? 'is-active' : ''}`}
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

      {/* 5. Horse Racing Prediction Telop */}
      <section className="panel-section">
        <div className="section-heading">
          <Trophy size={15} />
          <h2>競馬予想テロップ</h2>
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
