import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AVATAR_RIG_PARTS,
  AVATAR_SPRITE_KEYS,
  AVATAR_VARIANTS,
  AVATAR_VARIANT_SPRITES,
  EPISODE_INTRO_DURATION_MS,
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
  type PredictionData,
  type RigMotionIntensity,
  type RigPartKey,
  type RigPartOffsets,
  type TitleFontStyle,
  type TitleTelopSettings,
} from '../types';
import { pickPreferredVideoMime } from '../utils/videoExporter';
import { splitMagicalTwoLines } from '../utils/magicalTextFit';
import { createRigPhysicsState, RIG_PIVOTS, stepRigPhysics } from '../utils/live2dRigPhysics';

export interface StageRecorderState {
  aspectRatio: AspectRatio;
  backgroundMode: BackgroundMode;
  customBgUrl: string | null;
  customImageFit: CustomImageFit;
  avatarVisible: boolean;
  avatarRenderMode: AvatarRenderMode;
  avatarVariant: AvatarVariant;
  activeSprite: AvatarSpriteKey;
  expressionMode: ExpressionMode;
  isTalking: boolean;
  isBlinking: boolean;
  volume: number;
  rigMotionIntensity: RigMotionIntensity;
  rigPartOffsets: RigPartOffsets;
  scale: number;
  offsetY: number;
  prediction: PredictionData;
  flipVisible: boolean;
  activeFlip: FlipCard | null;
  titleTelops: TitleTelopSettings;
  episodeIntroStartedAt: number | null;
}

export interface RecordedClipPayload {
  blob: Blob;
  mimeType: string;
  ext: string;
  duration: number;
  thumbnailUrl: string;
}

interface UseStageRecorderResult {
  isSupported: boolean;
  isRecordingVideo: boolean;
  elapsedSec: number;
  recorderError: string | null;
  lastRecordedUrl: string | null;
  lastRecordedExt: string;
  startVideoRecording: () => void;
  stopVideoRecording: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current.length > 0) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function getMagicalFontFamily(style: TitleFontStyle): string {
  return style === 'mincho'
    ? '"Shippori Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif'
    : '"M PLUS Rounded 1c", "Noto Sans JP", sans-serif';
}

function drawDoubleOutlineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  fontStyle: TitleFontStyle,
) {
  const family = getMagicalFontFamily(fontStyle);
  ctx.font = `800 ${fontSize}px ${family}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  // 1. Outer soft pink contour + subtle drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(155, 22, 74, 0.28)';
  ctx.shadowBlur = Math.max(3, fontSize * 0.16);
  ctx.shadowOffsetY = Math.max(1.5, fontSize * 0.06);
  ctx.strokeStyle = '#f48fb1';
  ctx.lineWidth = Math.max(4, fontSize * 0.22);
  ctx.strokeText(text, x, y, maxWidth);
  ctx.restore();

  // 2. Crisp pure-white inner outline (袋文字)
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2.5, fontSize * 0.13);
  ctx.strokeText(text, x, y, maxWidth);

  // 3. Rich magical rose-magenta fill
  ctx.fillStyle = '#b81d5c';
  ctx.fillText(text, x, y, maxWidth);
}

function drawSparkleStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
) {
  if (alpha <= 0.01 || radius <= 0.5) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = radius * 0.9;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? radius : radius * 0.28;
    const angle = (i * Math.PI) / 4;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function useStageRecorder(
  state: StageRecorderState,
  micStream: MediaStream | null,
  ensureTtsAudioStream?: () => MediaStream | null,
  onClipRecorded?: (payload: RecordedClipPayload) => void,
): UseStageRecorderResult {
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [lastRecordedUrl, setLastRecordedUrl] = useState<string | null>(null);
  const [lastRecordedExt, setLastRecordedExt] = useState<string>('mp4');

  const isSupported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype;

  const stateRef = useRef(state);
  stateRef.current = state;

  const micStreamRef = useRef(micStream);
  micStreamRef.current = micStream;

  const ensureTtsStreamRef = useRef(ensureTtsAudioStream);
  ensureTtsStreamRef.current = ensureTtsAudioStream;

  const onClipRecordedRef = useRef(onClipRecorded);
  onClipRecordedRef.current = onClipRecorded;

  const mixAudioCtxRef = useRef<AudioContext | null>(null);
  const recStartWallRef = useRef<number>(0);
  const capturedThumbRef = useRef<string>('');

  const spritesMapRef = useRef<
    Record<AvatarVariant, Partial<Record<AvatarSpriteKey, HTMLImageElement>>>
  >({
    full: {},
    upper: {},
    closeup: {},
  });
  const rigPartsMapRef = useRef<Partial<Record<RigPartKey, HTMLImageElement>>>({});
  const overlayFramesRef = useRef<{
    channel: HTMLImageElement | null;
    episode: HTMLImageElement | null;
  }>({ channel: null, episode: null });
  const customBgImgRef = useRef<HTMLImageElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const prevTalkingRef = useRef(false);
  const bounceStartRef = useRef(0);

  // Preload all 18 avatar sprites + 12 Live2D rig parts + 2 magical overlay frames
  useEffect(() => {
    AVATAR_VARIANTS.forEach((variant) => {
      AVATAR_SPRITE_KEYS.forEach((key) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = AVATAR_VARIANT_SPRITES[variant][key];
        spritesMapRef.current[variant][key] = img;
      });
    });

    RIG_PART_KEYS.forEach((key) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = AVATAR_RIG_PARTS[key];
      rigPartsMapRef.current[key] = img;
    });

    const chImg = new Image();
    chImg.crossOrigin = 'anonymous';
    chImg.src = OVERLAY_FRAMES.channel;
    overlayFramesRef.current.channel = chImg;

    const epImg = new Image();
    epImg.crossOrigin = 'anonymous';
    epImg.src = OVERLAY_FRAMES.episode;
    overlayFramesRef.current.episode = epImg;
  }, []);

  // Load custom background image when changed
  useEffect(() => {
    if (!state.customBgUrl) {
      customBgImgRef.current = null;
      return;
    }
    const img = new Image();
    img.src = state.customBgUrl;
    img.onload = () => {
      customBgImgRef.current = img;
    };
  }, [state.customBgUrl]);

  // Track speech-start bounce timestamp for canvas animation
  useEffect(() => {
    if (!prevTalkingRef.current && state.isTalking && state.expressionMode === 'normal') {
      const now = performance.now();
      if (now - bounceStartRef.current > 420) {
        bounceStartRef.current = now;
      }
    }
    prevTalkingRef.current = state.isTalking;
  }, [state.isTalking, state.expressionMode]);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (lastRecordedUrl) URL.revokeObjectURL(lastRecordedUrl);
    };
  }, [lastRecordedUrl]);

  const stopVideoRecording = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecordingVideo(false);
  }, []);

  const startVideoRecording = useCallback(() => {
    setRecorderError(null);
    if (!isSupported) {
      setRecorderError(
        'このブラウザは直接動画録画に非対応です。スマホの画面収録機能をご利用ください。',
      );
      return;
    }

    try {
      const s = stateRef.current;
      const W = s.aspectRatio === '9:16' ? 720 : 1280;
      const H = s.aspectRatio === '9:16' ? 1280 : 720;

      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setRecorderError('録画用キャンバスの初期化に失敗しました。');
        return;
      }

      const startTime = performance.now();
      let lastFrameNow = startTime;
      const rigPhysics = createRigPhysicsState();

      const drawFrame = (now: number) => {
        const cur = stateRef.current;
        const t = (now - startTime) / 1000;
        const dt = Math.max(0.001, (now - lastFrameNow) / 1000);
        lastFrameNow = now;

        // 1. Background
        ctx.clearRect(0, 0, W, H);
        if (cur.backgroundMode === 'turf') {
          const stripeW = Math.round(W / 10);
          for (let x = 0; x < W; x += stripeW) {
            ctx.fillStyle = Math.floor(x / stripeW) % 2 === 0 ? '#1e703f' : '#25834a';
            ctx.fillRect(x, 0, stripeW, H);
          }
          const grad = ctx.createLinearGradient(0, 0, 0, H);
          grad.addColorStop(0, 'rgba(10, 42, 24, 0.36)');
          grad.addColorStop(0.3, 'rgba(10, 42, 24, 0)');
          grad.addColorStop(0.75, 'rgba(8, 30, 17, 0)');
          grad.addColorStop(1, 'rgba(8, 30, 17, 0.45)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);
        } else if (cur.backgroundMode === 'chroma') {
          ctx.fillStyle = '#00ff00';
          ctx.fillRect(0, 0, W, H);
        } else if (cur.backgroundMode === 'chroma-blue') {
          ctx.fillStyle = '#0000ff';
          ctx.fillRect(0, 0, W, H);
        } else if (cur.backgroundMode === 'solid-white') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, W, H);
        } else if (cur.backgroundMode === 'solid-black') {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, W, H);
        } else if (cur.backgroundMode === 'custom') {
          ctx.fillStyle = '#141917';
          ctx.fillRect(0, 0, W, H);
          const bgImg = customBgImgRef.current;
          if (bgImg && bgImg.naturalWidth > 0) {
            const imgRatio = bgImg.naturalWidth / bgImg.naturalHeight;
            const canvasRatio = W / H;
            let dw = W;
            let dh = H;
            if (cur.customImageFit === 'cover') {
              if (imgRatio > canvasRatio) {
                dw = H * imgRatio;
              } else {
                dh = W / imgRatio;
              }
            } else if (imgRatio > canvasRatio) {
              dh = W / imgRatio;
            } else {
              dw = H * imgRatio;
            }
            ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
          }
        } else {
          // Transparent mode falls back to chroma green in non-alpha containers
          ctx.fillStyle = '#00ff00';
          ctx.fillRect(0, 0, W, H);
        }

        // 2. Avatar Layer: Live2D-Style 7-Layer Spring Rig OR 1-Sheet Sprite Mode
        if (cur.avatarVisible && cur.avatarRenderMode === 'live2d') {
          const pose = stepRigPhysics(rigPhysics, {
            dt,
            expressionMode: cur.expressionMode,
            isTalking: cur.isTalking,
            isBlinking: cur.isBlinking,
            volume: cur.volume,
            intensity: cur.rigMotionIntensity,
          });

          const isLandscape = W > H;
          const baseSize = isLandscape ? H * 0.86 : W * 1.18;
          const drawSize = baseSize * (cur.scale / 100);
          const rigScale = drawSize / 1024;
          const originX = (W - drawSize) / 2;
          const originY = H - drawSize + (cur.offsetY / 100) * H;
          const parts = rigPartsMapRef.current;
          const off = cur.rigPartOffsets;

          const drawRigImg = (key: RigPartKey) => {
            const im = parts[key];
            if (im && im.complete && im.naturalWidth > 0) {
              ctx.drawImage(im, 0, 0, 1024, 1024);
            }
          };

          const drawWithPivot = (
            pivot: { x: number; y: number },
            tx: number,
            ty: number,
            angleDeg: number,
            sx: number,
            sy: number,
            drawFn: () => void,
          ) => {
            ctx.save();
            ctx.translate(tx, ty);
            ctx.translate(pivot.x, pivot.y);
            if (angleDeg !== 0) ctx.rotate((angleDeg * Math.PI) / 180);
            if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
            ctx.translate(-pivot.x, -pivot.y);
            drawFn();
            ctx.restore();
          };

          ctx.save();
          ctx.translate(originX, originY);
          ctx.scale(rigScale, rigScale);

          // 1. Back hair (delayed spring)
          drawWithPivot(
            RIG_PIVOTS.neck,
            pose.backHairX,
            pose.backHairY,
            pose.backHairAngle,
            1,
            1,
            () => drawRigImg('back_hair'),
          );

          // 2. Body (breathing)
          drawWithPivot(RIG_PIVOTS.body, 0, pose.bodyY, 0, 1, pose.bodyScaleY, () =>
            drawRigImg('body'),
          );

          // 3-5. Hierarchical Head Group (head_base -> eyes -> mouth)
          drawWithPivot(RIG_PIVOTS.neck, pose.headX, pose.headY, pose.headAngle, 1, 1, () => {
            drawRigImg('head_base');
            drawWithPivot(RIG_PIVOTS.eyes, off.eyes.x, off.eyes.y, 0, 1, pose.eyeScaleY, () =>
              drawRigImg(pose.eyesKey),
            );
            drawWithPivot(
              RIG_PIVOTS.mouth,
              off.mouth.x,
              off.mouth.y,
              0,
              pose.mouthScaleX,
              pose.mouthScaleY,
              () => drawRigImg(pose.mouthKey),
            );
          });

          // 6. Front hair (delayed spring)
          drawWithPivot(
            RIG_PIVOTS.neck,
            pose.frontHairX + off.front_hair.x,
            pose.frontHairY + off.front_hair.y,
            pose.frontHairAngle,
            1,
            1,
            () => drawRigImg('front_hair'),
          );

          // 7. Jockey hat (springy bounce)
          drawWithPivot(
            RIG_PIVOTS.neck,
            pose.hatX + off.hat.x,
            pose.hatY + off.hat.y,
            pose.hatAngle,
            1,
            1,
            () => drawRigImg('hat'),
          );

          ctx.restore();
        } else if (cur.avatarVisible) {
          const variantSprites = spritesMapRef.current[cur.avatarVariant];
          const sprite =
            variantSprites[cur.activeSprite] ?? spritesMapRef.current.full[cur.activeSprite];
          if (sprite && sprite.complete && sprite.naturalWidth > 0) {
            const isLandscape = W > H;
            const isFull = cur.avatarVariant === 'full';
            const baseH = isFull
              ? H * 0.78
              : isLandscape
                ? H * 0.86
                : cur.avatarVariant === 'closeup'
                  ? W * 1.18
                  : W * 1.12;
            const baseW = baseH * (sprite.naturalWidth / sprite.naturalHeight);
            const scaledW = baseW * (cur.scale / 100);
            const scaledH = baseH * (cur.scale / 100);

            let motionY = 0;
            let motionRot = 0;
            if (cur.expressionMode === 'happy') {
              motionY = -Math.abs(Math.sin(t * Math.PI * 1.75)) * (H * 0.018);
              motionRot = Math.sin(t * Math.PI * 1.75) * 0.016;
            } else if (cur.expressionMode === 'thinking') {
              motionY = Math.sin(t * 1.4) * (H * 0.004);
              motionRot = Math.sin(t * 1.4) * 0.008;
            } else {
              motionY = -Math.sin(t * 1.65) * (H * 0.006);
            }

            // Talk pop bounce
            const bounceElapsed = (now - bounceStartRef.current) / 1000;
            if (bounceElapsed >= 0 && bounceElapsed < 0.28) {
              motionY -= Math.sin((bounceElapsed / 0.28) * Math.PI) * (H * 0.016);
            }

            const topY = isFull
              ? H * 0.2 + (cur.offsetY / 100) * H + motionY
              : H - scaledH + (cur.offsetY / 100) * H + motionY;
            const centerX = W / 2;

            ctx.save();
            ctx.translate(centerX, topY + scaledH / 2);
            ctx.rotate(motionRot);
            ctx.drawImage(sprite, -scaledW / 2, -scaledH / 2, scaledW, scaledH);
            ctx.restore();
          }
        }

        // 3. Top Prediction Telop
        const hasPred =
          cur.prediction.honmei.trim() ||
          cur.prediction.taikou.trim() ||
          cur.prediction.tanana.trim() ||
          cur.prediction.raceName.trim();

        if (cur.prediction.visible && hasPred) {
          const isLandscape = W > H;
          const padX = isLandscape ? 28 : 22;
          const boxW = isLandscape ? 520 : W - padX * 2;
          const boxX = padX;
          const boxY = isLandscape ? 24 : 34;

          const rows: { mark: string; label: string; name: string; color: string }[] = [];
          if (cur.prediction.honmei.trim()) {
            rows.push({
              mark: '◎',
              label: '本命',
              name: cur.prediction.honmei.trim(),
              color: '#e53e5d',
            });
          }
          if (cur.prediction.taikou.trim()) {
            rows.push({
              mark: '○',
              label: '対抗',
              name: cur.prediction.taikou.trim(),
              color: '#2563eb',
            });
          }
          if (cur.prediction.tanana.trim()) {
            rows.push({
              mark: '▲',
              label: '単穴',
              name: cur.prediction.tanana.trim(),
              color: '#2e9e5b',
            });
          }

          const headerH = 52;
          const rowH = 54;
          const boxH = headerH + rows.length * rowH + 22;

          ctx.save();
          drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 20);
          ctx.fillStyle = 'rgba(13, 35, 23, 0.92)';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(230, 191, 90, 0.78)';
          ctx.stroke();

          // Badge
          drawRoundedRect(ctx, boxX + 18, boxY + 12, 132, 28, 7);
          ctx.fillStyle = '#e6bf5a';
          ctx.fill();
          ctx.fillStyle = '#141a12';
          ctx.font = '700 15px "JetBrains Mono", sans-serif';
          ctx.textBaseline = 'middle';
          ctx.fillText('WINNING PICK', boxX + 27, boxY + 26);

          // Race title
          ctx.fillStyle = '#fffdf5';
          ctx.font = '800 24px "M PLUS Rounded 1c", "Noto Sans JP", sans-serif';
          ctx.fillText(
            cur.prediction.raceName.trim() || '注目レース予想',
            boxX + 164,
            boxY + 26,
            boxW - 184,
          );

          rows.forEach((row, idx) => {
            const ry = boxY + headerH + 10 + idx * rowH;
            drawRoundedRect(ctx, boxX + 16, ry, boxW - 32, rowH - 8, 12);
            ctx.fillStyle = idx === 0 ? 'rgba(255, 92, 122, 0.24)' : 'rgba(255, 255, 255, 0.08)';
            ctx.fill();

            drawRoundedRect(ctx, boxX + 26, ry + 7, 34, 32, 8);
            ctx.fillStyle = row.color;
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.font = '900 20px "Noto Sans JP", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(row.mark, boxX + 43, ry + 23);

            ctx.textAlign = 'left';
            ctx.fillStyle = '#d8e5dd';
            ctx.font = '700 18px "Noto Sans JP", sans-serif';
            ctx.fillText(row.label, boxX + 70, ry + 23);

            ctx.fillStyle = '#ffffff';
            ctx.font = '800 26px "M PLUS Rounded 1c", "Noto Sans JP", sans-serif';
            ctx.fillText(row.name, boxX + 122, ry + 23, boxW - 150);
          });
          ctx.restore();
        }

        // 4. TV Variety Flip Board (Bottom Overlay)
        if (cur.flipVisible && cur.activeFlip) {
          const isLandscape = W > H;
          const boardW = isLandscape ? 500 : W - 56;
          const boardH = isLandscape ? 230 : 270;
          const boardX = isLandscape ? W - boardW - 32 : 28;
          const boardY = H - boardH - (isLandscape ? 28 : 46);
          const isPink = cur.activeFlip.theme === 'pink-gold';
          const borderColor = isPink ? '#ff85a2' : '#2e9e5b';

          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
          ctx.shadowBlur = 24;
          ctx.shadowOffsetY = 10;

          drawRoundedRect(ctx, boardX, boardY, boardW, boardH, 22);
          ctx.fillStyle = '#fcfcf8';
          ctx.fill();

          ctx.shadowColor = 'transparent';
          ctx.lineWidth = 10;
          ctx.strokeStyle = borderColor;
          ctx.stroke();

          drawRoundedRect(ctx, boardX + 10, boardY + 10, boardW - 20, boardH - 20, 14);
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#e6bf5a';
          ctx.stroke();

          // Top ribbon banner
          const ribbonW = Math.min(boardW * 0.72, 390);
          const ribbonH = 50;
          const ribbonX = boardX + (boardW - ribbonW) / 2;
          const ribbonY = boardY - 24;
          drawRoundedRect(ctx, ribbonX, ribbonY, ribbonW, ribbonH, 12);
          ctx.fillStyle = isPink ? '#ff6f94' : '#268a4e';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#f3d277';
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = '800 25px "M PLUS Rounded 1c", "Noto Sans JP", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            cur.activeFlip.ribbon.trim() || '注目ポイント！',
            ribbonX + ribbonW / 2,
            ribbonY + ribbonH / 2 + 1,
            ribbonW - 24,
          );

          // Body text
          ctx.fillStyle = '#1b241f';
          ctx.font = '800 30px "M PLUS Rounded 1c", "Noto Sans JP", sans-serif';
          const lines = wrapLines(
            ctx,
            cur.activeFlip.body.trim() || 'フリップ本文を入力してください',
            boardW - 72,
          ).slice(0, 4);
          const lineH = 44;
          const totalTextH = lines.length * lineH;
          const startY = boardY + 38 + (boardH - 54 - totalTextH) / 2 + lineH / 2;

          lines.forEach((line, idx) => {
            ctx.fillText(line, boardX + boardW / 2, startY + idx * lineH, boardW - 64);
          });
          ctx.restore();
        }

        // 5. Magical Girl Channel Title Overlay (with center-big & max-2-line auto-fit)
        const chCfg = cur.titleTelops.channel;
        if (chCfg.visible) {
          const isLandscape = W > H;
          const isBig = chCfg.position === 'center-big';
          const chImg = overlayFramesRef.current.channel;
          const aspect =
            chImg && chImg.complete && chImg.naturalWidth > 0
              ? chImg.naturalWidth / chImg.naturalHeight
              : 2.37;
          const baseRatio = isBig ? (isLandscape ? 0.72 : 0.96) : isLandscape ? 0.34 : 0.62;
          const maxRatio = isBig ? 1.12 : 0.96;
          const frameW = Math.min(W * maxRatio, W * baseRatio * (chCfg.size / 100));
          const frameH = frameW / aspect;
          const padX = isLandscape ? 24 : 18;
          const padTop = isLandscape ? 22 : 34;
          const padBottom = isLandscape ? 22 : 36;

          let fx = padX;
          let fy = padTop;
          if (chCfg.position === 'center-big') {
            fx = (W - frameW) / 2;
            fy = (H - frameH) / 2;
          } else if (chCfg.position === 'top-right') {
            fx = W - frameW - padX;
            fy = padTop;
          } else if (chCfg.position === 'bottom-left') {
            fx = padX;
            fy = H - frameH - padBottom;
          }

          ctx.save();
          if (chImg && chImg.complete && chImg.naturalWidth > 0) {
            ctx.drawImage(chImg, fx, fy, frameW, frameH);
          }
          const chLines = splitMagicalTwoLines(chCfg.text, 'V-Horse チャンネル', 11.5);
          const textSlotX = fx + frameW * 0.165;
          const textSlotW = frameW * 0.715;
          const textCenterX = textSlotX + textSlotW / 2;
          const plateTop = fy + frameH * 0.23;
          const plateH = frameH * 0.55;

          const chMaxFont = Math.round(
            frameH * (chLines.length > 1 ? 0.2 : 0.28),
          );
          let chFontSize = Math.max(14, chMaxFont);
          const chFamily = getMagicalFontFamily(chCfg.fontStyle);
          while (chFontSize > 12) {
            ctx.font = `800 ${chFontSize}px ${chFamily}`;
            const widest = Math.max(...chLines.map((l) => ctx.measureText(l).width));
            if (widest <= textSlotW * 0.92) break;
            chFontSize -= 1;
          }

          const lineH = Math.round(chFontSize * 1.24);
          const totalH = chLines.length * lineH;
          const startY = plateTop + (plateH - totalH) / 2 + lineH / 2;
          chLines.forEach((line, idx) => {
            drawDoubleOutlineText(
              ctx,
              line,
              textCenterX,
              startY + idx * lineH,
              textSlotW,
              chFontSize,
              chCfg.fontStyle,
            );
          });
          ctx.restore();
        }

        // 6. Magical Girl Anime Episode Title Overlay (Always-on and/or OP 3s Intro Animation)
        const epCfg = cur.titleTelops.episode;
        const introElapsedMs =
          cur.episodeIntroStartedAt !== null ? now - cur.episodeIntroStartedAt : -1;
        const isIntroActive =
          introElapsedMs >= 0 && introElapsedMs < EPISODE_INTRO_DURATION_MS;

        if (epCfg.visible || isIntroActive) {
          const isLandscape = W > H;
          const isBig = epCfg.position === 'center-big';
          const epImg = overlayFramesRef.current.episode;
          const aspect =
            epImg && epImg.complete && epImg.naturalWidth > 0
              ? epImg.naturalWidth / epImg.naturalHeight
              : 2.44;
          const baseRatio = isBig ? (isLandscape ? 0.8 : 1.04) : isLandscape ? 0.64 : 0.92;
          const maxRatio = isBig ? 1.24 : 1.1;
          const frameW = Math.min(W * maxRatio, W * baseRatio * ((epCfg.size || 100) / 100));
          const frameH = frameW / aspect;
          const fx = (W - frameW) / 2;
          let fy = (H - frameH) / 2;
          if (epCfg.position === 'top') {
            fy = isLandscape ? 26 : 56;
          } else if (epCfg.position === 'bottom') {
            fy = H - frameH - (isLandscape ? 30 : 62);
          }

          let alpha = 1;
          let animScale = 1;
          if (isIntroActive) {
            const p = introElapsedMs / EPISODE_INTRO_DURATION_MS; // 0..1 over 4000ms
            if (p < 0.12) {
              const u = p / 0.12;
              alpha = u;
              animScale = 0.8 + 0.23 * (1 - (1 - u) * (1 - u));
            } else if (p < 0.17) {
              const u = (p - 0.12) / 0.05;
              alpha = 1;
              animScale = 1.03 - 0.03 * u;
            } else if (p > 0.86 && !epCfg.visible) {
              const u = (p - 0.86) / 0.14;
              alpha = Math.max(0, 1 - u);
              animScale = 1 + 0.04 * u;
            }
          }

          ctx.save();
          ctx.globalAlpha = alpha;
          const cx = fx + frameW / 2;
          const cy = fy + frameH / 2;
          ctx.translate(cx, cy);
          ctx.scale(animScale, animScale);
          ctx.translate(-cx, -cy);

          if (epImg && epImg.complete && epImg.naturalWidth > 0) {
            ctx.drawImage(epImg, fx, fy, frameW, frameH);
          }

          // Animated golden/pink sparkle stars during OP intro playback
          if (isIntroActive) {
            const spPhase = introElapsedMs / 1000;
            const sparkleOffsets = [
              { dx: 0.08, dy: 0.18, r: 16, c: '#ffe37d', ph: 0 },
              { dx: 0.92, dy: 0.2, r: 15, c: '#ff9ec2', ph: 1.1 },
              { dx: 0.22, dy: 0.06, r: 13, c: '#ffffff', ph: 2.0 },
              { dx: 0.78, dy: 0.07, r: 14, c: '#ffe37d', ph: 0.6 },
              { dx: 0.12, dy: 0.84, r: 13, c: '#ff9ec2', ph: 1.7 },
              { dx: 0.88, dy: 0.83, r: 15, c: '#ffe37d', ph: 2.6 },
            ];
            sparkleOffsets.forEach((sp) => {
              const pulse = 0.45 + 0.55 * Math.sin(spPhase * 6.5 + sp.ph);
              drawSparkleStar(
                ctx,
                fx + frameW * sp.dx,
                fy + frameH * sp.dy,
                sp.r * (0.7 + 0.35 * pulse),
                sp.c,
                pulse,
              );
            });
          }

          // Top gemstone episode label pill
          const epLabel = epCfg.episodeLabel.trim();
          if (epLabel) {
            const labelFontSize = Math.max(15, Math.round(frameH * 0.092));
            ctx.font = `800 ${labelFontSize}px ${getMagicalFontFamily(epCfg.fontStyle)}`;
            const measuredW = ctx.measureText(epLabel).width;
            const pillW = Math.min(frameW * 0.48, Math.max(frameW * 0.18, measuredW + 40));
            const pillH = Math.round(labelFontSize * 1.6);
            const pillX = cx - pillW / 2;
            const pillY = fy + frameH * 0.04;

            const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
            pillGrad.addColorStop(0, '#ff739e');
            pillGrad.addColorStop(1, '#e8437f');
            drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
            ctx.fillStyle = pillGrad;
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#f8d76c';
            ctx.stroke();

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = '#a3154d';
            ctx.lineWidth = 4;
            ctx.strokeText(epLabel, cx, pillY + pillH / 2 + 1, pillW - 18);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(epLabel, cx, pillY + pillH / 2 + 1, pillW - 18);
          }

          // Max-2-line auto-fitted main episode title inside the bright inner plate
          const epLines = splitMagicalTwoLines(epCfg.mainTitle, '今日の競馬予想！', 11);
          const slotW = frameW * 0.6;
          const epFamily = getMagicalFontFamily(epCfg.fontStyle);
          let epFontSize = Math.max(
            16,
            Math.round(frameH * (epLines.length > 1 ? 0.165 : 0.225)),
          );
          while (epFontSize > 14) {
            ctx.font = `800 ${epFontSize}px ${epFamily}`;
            const widest = Math.max(...epLines.map((l) => ctx.measureText(l).width));
            if (widest <= slotW * 0.92) break;
            epFontSize -= 1;
          }

          const lineH = Math.round(epFontSize * 1.3);
          const totalH = epLines.length * lineH;
          const plateTop = fy + frameH * 0.27;
          const plateH = frameH * 0.5;
          const startY = plateTop + (plateH - totalH) / 2 + lineH / 2;

          epLines.forEach((line, idx) => {
            drawDoubleOutlineText(
              ctx,
              line,
              cx,
              startY + idx * lineH,
              slotW,
              epFontSize,
              epCfg.fontStyle,
            );
          });
          ctx.restore();
        }

        // Capture a crisp lightweight thumbnail once the first frame is painted
        if (!capturedThumbRef.current) {
          try {
            const thumbCanvas = document.createElement('canvas');
            const thumbH = 256;
            const thumbW = Math.round((W / H) * thumbH);
            thumbCanvas.width = thumbW;
            thumbCanvas.height = thumbH;
            const tctx = thumbCanvas.getContext('2d');
            if (tctx) {
              tctx.drawImage(canvas, 0, 0, thumbW, thumbH);
              capturedThumbRef.current = thumbCanvas.toDataURL('image/jpeg', 0.78);
            }
          } catch {
            // Ignore thumbnail capture failure
          }
        }

        rafRef.current = requestAnimationFrame(drawFrame);
      };

      capturedThumbRef.current = '';
      // Draw initial frame synchronously so thumbnail & first recorder frame are ready immediately
      drawFrame(performance.now());

      const canvasStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      // Mix microphone + AivisSpeech TTS into a single continuous audio track
      const ttsStream = ensureTtsStreamRef.current ? ensureTtsStreamRef.current() : null;
      const hasMic = Boolean(
        micStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live'),
      );
      const hasTts = Boolean(ttsStream?.getAudioTracks().some((t) => t.readyState === 'live'));

      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if ((hasMic || hasTts) && AudioContextCtor) {
        try {
          if (mixAudioCtxRef.current && mixAudioCtxRef.current.state !== 'closed') {
            void mixAudioCtxRef.current.close().catch(() => {});
          }
          const mixCtx = new AudioContextCtor();
          if (mixCtx.state === 'suspended') {
            void mixCtx.resume().catch(() => {});
          }
          const mixDest = mixCtx.createMediaStreamDestination();
          if (hasMic && micStreamRef.current) {
            const micSrc = mixCtx.createMediaStreamSource(micStreamRef.current);
            micSrc.connect(mixDest);
          }
          if (hasTts && ttsStream) {
            const ttsSrc = mixCtx.createMediaStreamSource(ttsStream);
            ttsSrc.connect(mixDest);
          }
          mixAudioCtxRef.current = mixCtx;
          mixDest.stream.getAudioTracks().forEach((track) => tracks.push(track));
        } catch {
          // Fallback: attach available live audio tracks directly
          if (hasMic && micStreamRef.current) {
            tracks.push(...micStreamRef.current.getAudioTracks());
          } else if (hasTts && ttsStream) {
            tracks.push(...ttsStream.getAudioTracks());
          }
        }
      }

      const combinedStream = new MediaStream(tracks);
      const { mimeType, ext } = pickPreferredVideoMime();
      const recorder = mimeType
        ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 4_500_000 })
        : new MediaRecorder(combinedStream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const duration = Math.max(
          0.3,
          Math.round(((performance.now() - recStartWallRef.current) / 1000) * 10) / 10,
        );

        if (mixAudioCtxRef.current && mixAudioCtxRef.current.state !== 'closed') {
          void mixAudioCtxRef.current.close().catch(() => {});
          mixAudioCtxRef.current = null;
        }
        canvasStream.getTracks().forEach((t) => t.stop());

        const url = URL.createObjectURL(blob);
        setLastRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setLastRecordedExt(ext);

        if (onClipRecordedRef.current) {
          onClipRecordedRef.current({
            blob,
            mimeType: finalMime,
            ext,
            duration,
            thumbnailUrl: capturedThumbRef.current,
          });
        }
      };

      mediaRecorderRef.current = recorder;
      recStartWallRef.current = performance.now();
      recorder.start(250);
      setElapsedSec(0);
      setIsRecordingVideo(true);

      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      stopVideoRecording();
      setRecorderError(
        'クリップ録画の開始に失敗しました。スマホの画面収録機能もお試しいただけます。',
      );
    }
  }, [isSupported, stopVideoRecording]);

  useEffect(() => {
    return () => {
      stopVideoRecording();
      if (mixAudioCtxRef.current && mixAudioCtxRef.current.state !== 'closed') {
        void mixAudioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopVideoRecording]);

  return {
    isSupported,
    isRecordingVideo,
    elapsedSec,
    recorderError,
    lastRecordedUrl,
    lastRecordedExt,
    startVideoRecording,
    stopVideoRecording,
  };
}
