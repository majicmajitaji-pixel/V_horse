import { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, Smartphone, Maximize2, X, User, EyeOff, Layers, Sparkles } from 'lucide-react';
import { Live2DRigAvatar } from './Live2DRigAvatar';
import {
  AVATAR_RIG_PARTS,
  AVATAR_SPRITE_KEYS,
  AVATAR_VARIANTS,
  AVATAR_VARIANT_SPRITES,
  OVERLAY_FRAMES,
  RIG_PART_KEYS,
  type AspectRatio,
  type AvatarRenderMode,
  type AvatarSpriteKey,
  type AvatarVariant,
  type BackgroundMode,
  type CustomImageFit,
  type ExpressionMode,
  type FlipCard,
  type FullscreenMode,
  type PredictionData,
  type RigMotionIntensity,
  type RigPartOffsets,
  type StudioMode,
  type TitleTelopSettings,
} from '../types';
import { computeAutoFitCqw, splitMagicalTwoLines } from '../utils/magicalTextFit';

export type FlipAnimDir = 'enter' | 'next' | 'prev';

interface AvatarStageProps {
  studioMode: StudioMode;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  avatarVisible: boolean;
  onToggleAvatarVisible: () => void;
  avatarRenderMode: AvatarRenderMode;
  onAvatarRenderModeChange: (mode: AvatarRenderMode) => void;
  expressionMode: ExpressionMode;
  avatarVariant: AvatarVariant;
  activeSprite: AvatarSpriteKey;
  isTalking: boolean;
  isBlinking: boolean;
  volume: number;
  rigMotionIntensity: RigMotionIntensity;
  rigPartOffsets: RigPartOffsets;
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
}

export function AvatarStage({
  studioMode,
  aspectRatio,
  onAspectRatioChange,
  avatarVisible,
  onToggleAvatarVisible,
  avatarRenderMode,
  onAvatarRenderModeChange,
  expressionMode,
  avatarVariant,
  activeSprite,
  isTalking,
  isBlinking,
  volume,
  rigMotionIntensity,
  rigPartOffsets,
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
}: AvatarStageProps) {
  const [bounceTick, setBounceTick] = useState(0);
  const [failedVariants, setFailedVariants] = useState<Partial<Record<AvatarVariant, boolean>>>({});
  const prevTalkingRef = useRef(false);
  const lastBounceAtRef = useRef(0);
  const lastTapAtRef = useRef(0);
  const enteredAtRef = useRef(0);

  const isFullscreen = fullscreenMode !== 'none';
  const effectiveVariant: AvatarVariant =
    avatarRenderMode === 'live2d'
      ? 'closeup'
      : failedVariants[avatarVariant]
        ? 'full'
        : avatarVariant;

  // Eagerly preload all 18 sprites + 12 Live2D rig parts + 2 magical overlay frames
  useEffect(() => {
    const preloaded: HTMLImageElement[] = [];
    AVATAR_VARIANTS.forEach((variant) => {
      AVATAR_SPRITE_KEYS.forEach((key) => {
        const img = new Image();
        img.src = AVATAR_VARIANT_SPRITES[variant][key];
        preloaded.push(img);
      });
    });
    RIG_PART_KEYS.forEach((key) => {
      const img = new Image();
      img.src = AVATAR_RIG_PARTS[key];
      preloaded.push(img);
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

  const motionClass =
    expressionMode === 'happy'
      ? 'motion-happy'
      : expressionMode === 'thinking'
        ? 'motion-thinking'
        : 'motion-idle';

  const flipAnimClass =
    flipAnimDir === 'next'
      ? 'flip-anim-next'
      : flipAnimDir === 'prev'
        ? 'flip-anim-prev'
        : 'flip-anim-enter';

  const debugAssetLabel =
    effectiveVariant === 'full' ? `${activeSprite}.png` : `${effectiveVariant}/${activeSprite}.png`;

  const channelLines = useMemo(
    () => splitMagicalTwoLines(titleTelops.channel.text, 'V-Horse チャンネル', 11.5),
    [titleTelops.channel.text],
  );
  const channelFontCqw = useMemo(
    () => computeAutoFitCqw(channelLines, 71.5, 9.2, 6.6, 3.6),
    [channelLines],
  );

  const episodeLines = useMemo(
    () => splitMagicalTwoLines(titleTelops.episode.mainTitle, '今日の競馬予想！', 11),
    [titleTelops.episode.mainTitle],
  );
  const episodeFontCqw = useMemo(
    () => computeAutoFitCqw(episodeLines, 61, 8.2, 5.8, 3.3),
    [episodeLines],
  );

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
                onClick={() => onAspectRatioChange('9:16')}
              >
                <Smartphone size={15} />
                <span>9:16</span>
              </button>
              <button
                id="btn-aspect-16-9"
                type="button"
                className={`aspect-btn ${aspectRatio === '16:9' ? 'is-active' : ''}`}
                onClick={() => onAspectRatioChange('16:9')}
              >
                <Monitor size={15} />
                <span>16:9</span>
              </button>
            </div>

            <div className="render-mode-toggle" role="group" aria-label="表示方式切替">
              <button
                id="btn-stage-mode-sprite"
                type="button"
                className={`render-mode-btn ${avatarRenderMode === 'sprite' ? 'is-active' : ''}`}
                onClick={() => onAvatarRenderModeChange('sprite')}
                title="1枚絵差分モード（全身・上半身・顔アップ）"
              >
                <Layers size={13} />
                <span>1枚絵</span>
              </button>
              <button
                id="btn-stage-mode-live2d"
                type="button"
                className={`render-mode-btn is-live2d ${avatarRenderMode === 'live2d' ? 'is-active' : ''}`}
                onClick={() => onAvatarRenderModeChange('live2d')}
                title="Live2D風レイヤーモード（首傾げ・髪＆帽子の物理揺れ）"
              >
                <Sparkles size={13} />
                <span>Live2D風</span>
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
            <span className="sprite-debug-pill" title="現在表示中のアセット">
              {!avatarVisible
                ? 'avatar: hidden'
                : avatarRenderMode === 'live2d'
                  ? `rig: live2d (${rigMotionIntensity})`
                  : debugAssetLabel}
            </span>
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

      <div className="stage-viewport">
        <div
          id="vtuber-stage-canvas"
          className={`stage-canvas ratio-${aspectRatio === '9:16' ? '9-16' : '16-9'} ${stageBgClass}`}
          data-studio-mode={studioMode}
          data-expression={expressionMode}
          data-variant={effectiveVariant}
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

          {/* 2.5D Avatar Layer: 1-Sheet Sprite Mode OR Live2D-Style Hierarchical Spring Rig Mode */}
          <div
            className={`avatar-anchor variant-${effectiveVariant} ${
              avatarVisible ? '' : 'is-avatar-hidden'
            }`}
            data-render-mode={avatarRenderMode}
            aria-hidden={!avatarVisible}
          >
            <div
              className={`avatar-transform-layer variant-${effectiveVariant} ${isSliderDragging ? 'is-dragging' : ''}`}
              style={{
                transform: `translateY(${offsetY}%) scale(${scale / 100})`,
              }}
            >
              {avatarRenderMode === 'live2d' ? (
                <Live2DRigAvatar
                  expressionMode={expressionMode}
                  isTalking={isTalking}
                  isBlinking={isBlinking}
                  volume={volume}
                  intensity={rigMotionIntensity}
                  offsets={rigPartOffsets}
                />
              ) : (
                <div className={`avatar-motion-layer variant-${effectiveVariant} ${motionClass}`}>
                  <div
                    key={bounceTick}
                    className={`avatar-bounce-layer ${bounceTick > 0 ? 'trigger-talk-pop' : ''}`}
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
                </div>
              )}
            </div>
          </div>

          {/* TV Variety Style Flip Board Overlay */}
          {showFlip && activeFlip && (
            <div
              id="tv-flip-board-container"
              className={`tv-flip-stage-wrap ${aspectRatio === '16:9' ? 'is-landscape' : ''}`}
            >
              <div
                key={`${activeFlip.id}-${flipAnimKey}`}
                className={`tv-flip-board theme-${activeFlip.theme} ${flipAnimClass}`}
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
    </section>
  );
}
