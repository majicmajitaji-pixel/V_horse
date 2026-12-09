import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AVATAR_SPRITE_KEYS,
  AVATAR_VARIANTS,
  AVATAR_VARIANT_SPRITES,
  type AspectRatio,
  type AvatarSpriteKey,
  type AvatarVariant,
  type BackgroundMode,
  type CustomImageFit,
  type ExpressionMode,
  type FlipCard,
  type PredictionData,
} from '../types';

export interface StageRecorderState {
  aspectRatio: AspectRatio;
  backgroundMode: BackgroundMode;
  customBgUrl: string | null;
  customImageFit: CustomImageFit;
  avatarVariant: AvatarVariant;
  activeSprite: AvatarSpriteKey;
  expressionMode: ExpressionMode;
  isTalking: boolean;
  scale: number;
  offsetY: number;
  prediction: PredictionData;
  flipVisible: boolean;
  activeFlip: FlipCard | null;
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

function pickSupportedMimeType(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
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

export function useStageRecorder(
  state: StageRecorderState,
  micStream: MediaStream | null,
  ttsAudioStream?: MediaStream | null,
): UseStageRecorderResult {
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [lastRecordedUrl, setLastRecordedUrl] = useState<string | null>(null);
  const [lastRecordedExt, setLastRecordedExt] = useState<string>('webm');

  const isSupported =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype;

  const stateRef = useRef(state);
  stateRef.current = state;

  const micStreamRef = useRef(micStream);
  micStreamRef.current = micStream;

  const ttsStreamRef = useRef(ttsAudioStream ?? null);
  ttsStreamRef.current = ttsAudioStream ?? null;

  const spritesMapRef = useRef<
    Record<AvatarVariant, Partial<Record<AvatarSpriteKey, HTMLImageElement>>>
  >({
    full: {},
    upper: {},
    closeup: {},
  });
  const customBgImgRef = useRef<HTMLImageElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const prevTalkingRef = useRef(false);
  const bounceStartRef = useRef(0);

  // Preload all 18 avatar sprites (full / upper / closeup x 6 expressions) for instant canvas compositing
  useEffect(() => {
    AVATAR_VARIANTS.forEach((variant) => {
      AVATAR_SPRITE_KEYS.forEach((key) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = AVATAR_VARIANT_SPRITES[variant][key];
        spritesMapRef.current[variant][key] = img;
      });
    });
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

      const drawFrame = (now: number) => {
        const cur = stateRef.current;
        const t = (now - startTime) / 1000;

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
          grad.addColorStop(1, 'rgba(8, 30, 17, 0.52)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = 'rgba(255,255,255,0.75)';
          ctx.fillRect(0, H - 10, W, 10);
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
          // Transparent mode falls back to dark neutral in non-alpha containers
          ctx.fillStyle = '#00ff00';
          ctx.fillRect(0, 0, W, H);
        }

        // 2. Avatar with 2.5D alive motion & variant-native framing
        const variantSprites = spritesMapRef.current[cur.avatarVariant];
        const sprite =
          variantSprites[cur.activeSprite] ?? spritesMapRef.current.full[cur.activeSprite];
        if (sprite && sprite.complete && sprite.naturalWidth > 0) {
          const isLandscape = W > H;
          const isFull = cur.avatarVariant === 'full';
          const baseH = isFull
            ? H * 0.82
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
            ? H * 0.16 + (cur.offsetY / 100) * H + motionY
            : H - scaledH + (cur.offsetY / 100) * H + motionY;
          const centerX = W / 2;

          ctx.save();
          ctx.translate(centerX, topY + scaledH / 2);
          ctx.rotate(motionRot);
          ctx.drawImage(sprite, -scaledW / 2, -scaledH / 2, scaledW, scaledH);
          ctx.restore();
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

        rafRef.current = requestAnimationFrame(drawFrame);
      };

      rafRef.current = requestAnimationFrame(drawFrame);

      const canvasStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      const liveAudioTracks: MediaStreamTrack[] = [];
      if (micStreamRef.current) {
        micStreamRef.current.getAudioTracks().forEach((track) => {
          if (track.readyState === 'live') liveAudioTracks.push(track);
        });
      }
      if (ttsStreamRef.current) {
        ttsStreamRef.current.getAudioTracks().forEach((track) => {
          if (track.readyState === 'live') liveAudioTracks.push(track);
        });
      }

      if (liveAudioTracks.length > 0) {
        tracks.push(...liveAudioTracks);
      }

      const combinedStream = new MediaStream(tracks);
      const { mimeType, ext } = pickSupportedMimeType();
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
        const blob = new Blob(chunksRef.current, {
          type: mimeType || 'video/webm',
        });
        const url = URL.createObjectURL(blob);
        setLastRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setLastRecordedExt(ext);

        // Trigger automatic download
        const now = new Date();
        const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
          now.getDate(),
        ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(
          now.getMinutes(),
        ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
        const a = document.createElement('a');
        a.href = url;
        a.download = `v-horse-${stamp}.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setElapsedSec(0);
      setIsRecordingVideo(true);

      timerRef.current = window.setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
    } catch {
      stopVideoRecording();
      setRecorderError(
        'ブラウザ録画の開始に失敗しました。スマホの画面収録機能をお試しください。',
      );
    }
  }, [isSupported, stopVideoRecording]);

  useEffect(() => {
    return () => {
      stopVideoRecording();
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
