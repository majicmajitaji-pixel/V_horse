import { useEffect, useRef, useState } from 'react';
import { clamp, lerp } from './bezierWarp';
import { Live2DPhysicsEngine } from './physics';
import {
  DEFAULT_LIVE2D_PARAMS,
  LIVE2D_CAMERA_VIEWS,
  type Live2DCameraState,
  type Live2DParams,
  type Live2DStudioSettings,
} from './types';
import { WebGL2Live2DRenderer } from './webglRenderer';
import type { AspectRatio, AvatarPose, CameraPreset, ExpressionMode } from '../types';

const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

const BODY_CROSSFADE_MS = 175;
const POSE_POP_MS = 260;

interface Live2DStageCanvasProps {
  aspectRatio: AspectRatio;
  avatarPose: AvatarPose;
  cameraPreset: CameraPreset;
  scale: number;
  offsetY: number;
  expressionMode: ExpressionMode;
  isTalking: boolean;
  volume: number; // 0..100
  settings: Live2DStudioSettings;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

export function Live2DStageCanvas({
  aspectRatio,
  avatarPose,
  cameraPreset,
  scale,
  offsetY,
  expressionMode,
  isTalking,
  volume,
  settings,
  onCanvasReady,
}: Live2DStageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const backingW = aspectRatio === '9:16' ? 900 : 1280;
  const backingH = aspectRatio === '9:16' ? 1600 : 720;

  const liveInputRef = useRef({
    avatarPose,
    cameraPreset,
    scale,
    offsetY,
    expressionMode,
    isTalking,
    volume,
    settings,
  });
  liveInputRef.current = {
    avatarPose,
    cameraPreset,
    scale,
    offsetY,
    expressionMode,
    isTalking,
    volume,
    settings,
  };

  // Track body-only pose crossfade + pop-in without disturbing continuous head animation
  const prevPoseRef = useRef<AvatarPose>(avatarPose);
  const fadeFromPoseRef = useRef<AvatarPose | null>(null);
  const poseChangedAtRef = useRef(-10000);

  useEffect(() => {
    if (prevPoseRef.current !== avatarPose) {
      fadeFromPoseRef.current = prevPoseRef.current;
      prevPoseRef.current = avatarPose;
      poseChangedAtRef.current = performance.now();
    }
  }, [avatarPose]);

  // Normalized cursor target in [-1..1, -1..1]
  const cursorTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.34;
      const nx = clamp((e.clientX - cx) / (window.innerWidth * 0.42), -1, 1);
      const ny = clamp((e.clientY - cy) / (window.innerHeight * 0.42), -1, 1);
      cursorTargetRef.current.x = nx;
      cursorTargetRef.current.y = ny;
    };

    const onPointerLeave = () => {
      cursorTargetRef.current.x = 0;
      cursorTargetRef.current.y = 0;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('blur', onPointerLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('blur', onPointerLeave);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let renderer: WebGL2Live2DRenderer | null = null;
    let rafId = 0;
    const physics = new Live2DPhysicsEngine();
    const curParams: Live2DParams = { ...DEFAULT_LIVE2D_PARAMS };
    const initialCam = LIVE2D_CAMERA_VIEWS[liveInputRef.current.cameraPreset];
    const curCam: Live2DCameraState = {
      focusY: initialCam.focusY,
      visibleWorldH: initialCam.visibleWorldH,
    };

    let nextBlinkIn = 2.6 + Math.random() * 2.2;
    let blinkTimer = -1;
    const BLINK_DURATION = 0.15;

    const rigUrl = `${BASE_URL}avatar/live2d/rig.json`;
    setStatus('loading');
    setErrorMsg(null);

    void WebGL2Live2DRenderer.create(canvas, rigUrl)
      .then((created) => {
        if (cancelled) {
          created.dispose();
          return;
        }
        renderer = created;
        setStatus('ready');
        onCanvasReady?.(canvas);

        const startNow = performance.now();
        let lastNow = startNow;

        const tick = (now: number) => {
          if (cancelled || !renderer) return;
          const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
          lastNow = now;
          const t = (now - startNow) / 1000;

          const input = liveInputRef.current;
          const {
            avatarPose: pose,
            cameraPreset: camPreset,
            scale: userScale,
            offsetY: userOffsetY,
            expressionMode: expr,
            isTalking: talking,
            volume: vol,
            settings: cfg,
          } = input;

          // 1. Smooth GPU Camera Glide between Full / Upper / Face presets
          const targetCam = LIVE2D_CAMERA_VIEWS[camPreset];
          const kCam = 1 - Math.exp(-9.5 * dt);
          curCam.focusY = lerp(curCam.focusY, targetCam.focusY, kCam);
          curCam.visibleWorldH = lerp(curCam.visibleWorldH, targetCam.visibleWorldH, kCam);

          // 2. Organic auto-blink (only in normal expression; happy keeps arched closed smile)
          if (expr === 'normal') {
            if (blinkTimer >= 0) {
              blinkTimer += dt;
              if (blinkTimer >= BLINK_DURATION) {
                blinkTimer = -1;
                nextBlinkIn = 2.4 + Math.random() * 2.6;
              }
            } else {
              nextBlinkIn -= dt;
              if (nextBlinkIn <= 0) {
                blinkTimer = 0;
              }
            }
          } else {
            blinkTimer = -1;
          }

          let blinkFactor = 1;
          if (blinkTimer >= 0) {
            const p = clamp(blinkTimer / BLINK_DURATION, 0, 1);
            blinkFactor = p < 0.42 ? 1 - p / 0.42 : (p - 0.42) / 0.58;
          }

          // 3. Target Head/Body/Gaze Angles
          const breath = 0.5 + 0.5 * Math.sin(t * 1.85);
          let targetAngleX = 0;
          let targetAngleY = 0;
          let targetAngleZ = 0;
          let targetBodyX = 0;
          let targetBodyZ = 0;
          let targetEyeX = 0;
          let targetEyeY = 0;

          if (cfg.controlMode === 'manual') {
            targetAngleX = clamp(cfg.manualAngles.angleX, -22, 22);
            targetAngleY = clamp(cfg.manualAngles.angleY, -15, 15);
            targetAngleZ = clamp(cfg.manualAngles.angleZ, -13, 13);
            targetBodyZ = clamp(cfg.manualAngles.bodyAngleZ, -10, 10);
            targetBodyX = targetAngleX * 0.25;
            targetEyeX = clamp(targetAngleX / 24, -1, 1);
            targetEyeY = clamp(targetAngleY / 16, -1, 1);
          } else if (cfg.controlMode === 'demo') {
            targetAngleX = Math.sin(t * 0.85) * 14 + Math.sin(t * 1.9) * 3.5;
            targetAngleY = Math.sin(t * 0.62 + 0.7) * 8.5 + Math.cos(t * 1.4) * 2.2;
            targetAngleZ = Math.sin(t * 0.75 + 1.2) * 7.5;
            targetBodyZ = Math.sin(t * 0.75 + 0.5) * 5.2;
            targetBodyX = Math.sin(t * 0.85) * 4.2;
            targetEyeX = clamp(Math.sin(t * 1.25) * 0.65, -0.85, 0.85);
            targetEyeY = clamp(Math.sin(t * 0.9 + 0.4) * 0.42, -0.65, 0.65);
          } else {
            const cx = cursorTargetRef.current.x;
            const cy = cursorTargetRef.current.y;
            const idleX = Math.sin(t * 0.65) * 2.8;
            const idleY = Math.sin(t * 0.95 + 0.5) * 1.8;
            const idleZ = Math.sin(t * 0.8) * 2.4;

            targetAngleX = clamp(cx * 18 + idleX, -20, 20);
            targetAngleY = clamp(cy * 12 + idleY, -14, 14);
            targetAngleZ = clamp(cx * 5.2 + idleZ, -12, 12);
            targetBodyZ = clamp(cx * 3.8 + Math.sin(t * 0.8) * 2.2, -9, 9);
            targetBodyX = clamp(cx * 3.5, -7, 7);
            targetEyeX = clamp(cx * 0.92 + Math.sin(t * 0.5) * 0.08, -0.95, 0.95);
            targetEyeY = clamp(cy * 0.75, -0.75, 0.75);
          }

          // Subtle pose-tailored life accents (when not in strict manual angle lock)
          if (cfg.controlMode !== 'manual') {
            if (pose === 'guts') {
              targetBodyZ += Math.sin(t * 3.4) * 3.2;
              targetAngleZ += Math.sin(t * 3.4) * 2.5;
            } else if (pose === 'point') {
              targetBodyZ += Math.sin(t * 1.8) * 1.8 - 1.5;
              targetAngleZ += 1.5;
            } else if (pose === 'think') {
              targetAngleZ -= 4.2;
              targetAngleY -= 2.4;
              targetBodyZ -= 1.8;
            }
          }

          if (talking) {
            const voiceNorm = clamp(0.35 + (vol / 100) * 0.65, 0.35, 1);
            targetAngleY += Math.sin(t * 8.2) * 2.0 * voiceNorm;
            targetAngleZ += Math.sin(t * 4.3) * 1.5 * voiceNorm;
          }
          if (expr === 'happy') {
            targetAngleZ += Math.sin(t * 3.4) * 3.0;
            targetBodyZ += Math.sin(t * 3.4) * 2.0;
          } else if (expr === 'thinking' && cfg.controlMode !== 'manual') {
            targetAngleZ -= 4.0;
            targetAngleY -= 2.8;
            targetEyeX = clamp(targetEyeX + 0.36, -0.9, 0.9);
            targetEyeY = clamp(targetEyeY - 0.24, -0.7, 0.7);
          }

          // 4. Expression Targets (eyes, brows, mouth, cheeks)
          let targetEyeOpen = blinkFactor;
          let targetEyeSmile = 0;
          let targetBrowY = 0;
          let targetBrowForm = 0.15;
          let targetMouthForm = 0.28;
          let targetCheekPuff = 0;

          if (expr === 'happy') {
            targetEyeOpen = 0;
            targetEyeSmile = 1;
            targetBrowY = 0.42;
            targetBrowForm = 0.85;
            targetMouthForm = 0.92;
            targetCheekPuff = 0.25;
          } else if (expr === 'thinking') {
            targetEyeOpen = 0.88;
            targetEyeSmile = 0;
            targetBrowY = -0.32;
            targetBrowForm = -0.82;
            targetMouthForm = -0.38;
            targetCheekPuff = 0;
          }

          let targetMouthOpen = 0;
          if (talking) {
            const audioLevel = vol > 0 ? clamp(vol / 72, 0.28, 1.0) : 0.72;
            const syllablePulse = 0.72 + 0.28 * Math.sin(t * 17.5);
            targetMouthOpen = clamp(audioLevel * syllablePulse, 0.22, 1.0);
            if (expr === 'normal') {
              targetMouthForm = 0.22 + Math.sin(t * 9.5) * 0.35;
            }
          } else if (expr === 'happy') {
            targetMouthOpen = 0.62;
          }

          const kPose = 1 - Math.exp(-8.5 * dt);
          const kEye = 1 - Math.exp(-26 * dt);
          const kMouth = 1 - Math.exp(-22 * dt);

          curParams.angleX = lerp(curParams.angleX, targetAngleX, kPose);
          curParams.angleY = lerp(curParams.angleY, targetAngleY, kPose);
          curParams.angleZ = lerp(curParams.angleZ, targetAngleZ, kPose);
          curParams.bodyAngleX = lerp(curParams.bodyAngleX, targetBodyX, kPose);
          curParams.bodyAngleZ = lerp(curParams.bodyAngleZ, targetBodyZ, kPose);
          curParams.breath = breath;

          curParams.eyeLOpen = lerp(curParams.eyeLOpen, targetEyeOpen, kEye);
          curParams.eyeROpen = lerp(curParams.eyeROpen, targetEyeOpen, kEye);
          curParams.eyeSmile = lerp(curParams.eyeSmile, targetEyeSmile, kPose);
          curParams.eyeBallX = lerp(curParams.eyeBallX, targetEyeX, 1 - Math.exp(-14 * dt));
          curParams.eyeBallY = lerp(curParams.eyeBallY, targetEyeY, 1 - Math.exp(-14 * dt));

          curParams.browLY = lerp(curParams.browLY, targetBrowY, kPose);
          curParams.browRY = lerp(curParams.browRY, targetBrowY, kPose);
          curParams.browForm = lerp(curParams.browForm, targetBrowForm, kPose);

          curParams.mouthOpenY = lerp(curParams.mouthOpenY, targetMouthOpen, kMouth);
          curParams.mouthForm = lerp(curParams.mouthForm, targetMouthForm, kMouth);
          curParams.cheekPuff = lerp(curParams.cheekPuff, targetCheekPuff, kPose);

          // 5. Compute smooth body pose crossfade & subtle pop-in bounce
          const poseElapsedMs = now - poseChangedAtRef.current;
          const bodyCrossfadeT =
            poseElapsedMs >= 0 && poseElapsedMs < BODY_CROSSFADE_MS
              ? poseElapsedMs / BODY_CROSSFADE_MS
              : 1;
          let posePopScale = 1;
          let posePopY = 0;
          if (poseElapsedMs >= 0 && poseElapsedMs < POSE_POP_MS) {
            const p = poseElapsedMs / POSE_POP_MS;
            const pop = Math.sin(p * Math.PI) * (1 - p * 0.35);
            posePopScale = 1 + pop * 0.022 - (1 - p) * (1 - p) * 0.014;
            posePopY = -pop * 14;
          }

          // Extra upbeat hop when in guts pose or happy expression
          if (pose === 'guts' || expr === 'happy') {
            posePopY -= Math.abs(Math.sin(t * Math.PI * 1.45)) * 10 * (cfg.physicsStrength / 100);
          }

          const physOut = physics.step(dt, curParams, cfg.physicsStrength);
          renderer.render(curParams, physOut, {
            bodyPose: pose,
            prevBodyPose: fadeFromPoseRef.current,
            bodyCrossfadeT,
            posePopScale,
            posePopY,
            camera: curCam,
            userScalePct: userScale,
            userOffsetYPct: userOffsetY,
            neckOffset: cfg.neckOffset,
            showWireframe: cfg.showWireframe,
          });

          rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStatus('error');
        setErrorMsg(
          err instanceof Error ? err.message : 'Live2D (WebGL2) モデルの初期化に失敗しました。',
        );
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      onCanvasReady?.(null);
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
    };
  }, [onCanvasReady]);

  return (
    <div
      className="live2d-webgl-stage-layer"
      data-live2d-status={status}
      data-live2d-control={settings.controlMode}
      data-live2d-pose={avatarPose}
      data-live2d-camera={cameraPreset}
      data-live2d-wireframe={settings.showWireframe ? 'true' : 'false'}
    >
      <canvas
        ref={canvasRef}
        id="live2d-webgl2-canvas"
        className="live2d-webgl-full-canvas"
        width={backingW}
        height={backingH}
      />
      {status === 'loading' && (
        <div className="live2d-status-overlay" aria-live="polite">
          <span>Live2D (WebGL2) 全身ハイブリッド読込中...</span>
        </div>
      )}
      {status === 'error' && errorMsg && (
        <div className="live2d-status-overlay is-error" role="alert">
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
