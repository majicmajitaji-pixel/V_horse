import { createLipSync, vowels } from './lipSync';
import { faceKeys, type Face } from './faces';
import type { FistSide } from '../types';
// Reference 3D (VRM) avatar canvas for V_horse.
// Same input props as Live2DStageCanvas, so it can be dropped in as a third AvatarEngineMode.
// NOT wired into AvatarStage yet: see docs/VRM_3D_AVATAR.md for the integration steps.
import { directions } from './pointing';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import type { AspectRatio, AvatarPose, CameraPreset, ExpressionMode } from '../types';

const BASE_URL = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;
export const VRM_MODEL_URL = `${BASE_URL}avatar/vrm/V_horse_avatar.vrm`;

// Camera framing per preset: [camera position, look-at target] in metres (model is ~1.65 m tall with the helmet).
const CAMERA_VIEWS: Record<CameraPreset, { pos: [number, number, number]; look: [number, number, number] }> = {
  full: { pos: [0, 0.94, 3.35], look: [0, 0.84, 0] },
  upper: { pos: [0, 1.33, 1.5], look: [0, 1.29, 0] },
  face: { pos: [0, 1.46, 0.92], look: [0, 1.45, 0] },
};

// AvatarPose -> anatomical arm poses (VRM 1.0 normalized bone XYZ euler angles, radians).
// Note: Right arm points along -X (elbow bends forward with +Y); left arm points along +X (elbow bends forward with -Y).
type ArmPose = { lUpper: [number, number, number]; rUpper: [number, number, number]; lLower: [number, number, number]; rLower: [number, number, number] };
const ARM_POSES: Record<AvatarPose, ArmPose> = {
  normal: { lUpper: [0, 0, -1.2], rUpper: [0, 0, 1.2], lLower: [0, -0.15, -0.1], rLower: [0, 0.15, 0.1] },
  point: { lUpper: [0, 0, -1.2], rUpper: [-0.56, -0.31, 1.12], lLower: [0, -0.15, -0.1], rLower: [0, 2.02, 0] },
  // A shallower elbow bend reduces cuff intersections. Raise the shoulder instead.
  guts: { lUpper: [-0.92, 0.12, -1.06], rUpper: [-0.92, -0.12, 1.06], lLower: [0, -1.55, 0], rLower: [0, 1.55, 0] },
  think: { lUpper: [0, 0, -1.2], rUpper: [-0.35, 0.24, 1.35], lLower: [0, -0.15, -0.1], rLower: [0, 2.2, 0] },
};

// R10 normalized joints mirror across the body. Ease unused fingers back to a relaxed curl.
function raised(arm: 'left' | 'right', screenSide: FistSide) {
  return screenSide === 'both' || screenSide !== arm;
}

function articulate(getBone: (name: string) => THREE.Object3D | null, pose: AvatarPose, k: number, pointingSide: number, fistSide: FistSide) {
  for (const side of ['right', 'left'] as const) {
    const sign = side === 'right' ? 1 : -1;
    const point = sign === pointingSide && pose === 'point',
      think = sign === 1 && pose === 'think',
      fist = pose === 'guts' && raised(side, fistSide);
    const set = (name: string, x: number, y: number, z: number) => {
      const joint = getBone(side + name);
      if (!joint) return;
      const r = joint.rotation;
      r.x += k * (x - r.x);
      r.y += k * (y - r.y);
      r.z += k * (z - r.z);
    };
    set(
      'Hand',
      fist ? -0.13 : point ? -0.18 : think ? -0.42 : 0,
      sign * (fist ? -0.09 : point ? -0.12 : think ? 0.24 : 0),
      sign * (think ? 0.16 : fist ? 0.12 : 0),
    );
    ['Index', 'Middle', 'Ring', 'Little'].forEach((finger, i) => {
      // Keep the index near the chin and progressively curl the other fingers.
      const curl = think ? [0.21, 0.52, 0.63, 0.72][i] : point && !i ? 0.03 : fist || point ? 1 : 0.17;
      [0.97, 1.42, 0.91].forEach((a, j) => {
        set(
          finger + ['Proximal', 'Intermediate', 'Distal'][j],
          0,
          j ? 0 : sign * (i - 1.5) * 0.035,
          sign * a * curl * (0.95 + 0.04 * i),
        );
      });
    });
    const thumbCurl = fist ? 1 : point ? 0.56 : think ? 0.54 : 0.13;
    set('ThumbMetacarpal', 1.45 * thumbCurl, sign * (-0.08 * thumbCurl), sign * 0.21 * thumbCurl);
    set('ThumbProximal', 0, -sign * 0.4 * thumbCurl, sign * 0.26 * thumbCurl);
    set('ThumbDistal', 0, -sign * 0.26 * thumbCurl, sign * 0.03 * thumbCurl);
  }
}

function lid(t: number) {
  if (t < 0 || t >= 0.19) return 0;
  const v = Math.min(1, t / 0.063, (0.19 - t) / 0.106);
  return v * v * (3 - 2 * v);
}

interface VrmStageCanvasProps {
  fullHD: boolean;
  recording: boolean;
  aspectRatio: AspectRatio;
  fistSide: FistSide;
  pointDirection: import('../vrm/pointing').PointDirection | null;
  avatarPose: AvatarPose;
  cameraPreset: CameraPreset;
  scale: number; // 1 = default framing
  offsetY: number; // percent of frame height, same meaning as Live2D
  mouth: number;
  speechAnalyser: AnalyserNode | null;
  vrmFace: Face | null;
  expressionMode: ExpressionMode;
  isTalking: boolean;
  volume: number; // 0..100
  showHat?: boolean;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

export function VrmStageCanvas(props: VrmStageCanvasProps) {
  const { aspectRatio, onCanvasReady } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const liveRef = useRef(props);
  liveRef.current = props;

  const backingW = aspectRatio === '9:16' ? 900 : 1280;
  const backingH = aspectRatio === '9:16' ? 1600 : 720;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setStatus('loading');
    setErrorMsg(null);
    // preserveDrawingBuffer lets the recorder (canvas.captureStream / drawImage) read frames.
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(backingW, backingH, false);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, backingW / backingH, 0.1, 20);
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.6, 1.4, 1.8);
    scene.add(sun);
    const lookTarget = new THREE.Object3D();
    scene.add(lookTarget);

    let vrm: VRM | null = null;
    let hat: THREE.Object3D | null = null;
    let disposed = false;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    loader.load(
      VRM_MODEL_URL,
      (gltf) => {
        if (disposed) {
          VRMUtils.deepDispose(gltf.scene);
          return;
        }
        vrm = gltf.userData.vrm as VRM;
        VRMUtils.removeUnnecessaryVertices(gltf.scene);
        VRMUtils.rotateVRM0(vrm);
        vrm.scene.traverse((o) => { o.frustumCulled = false; });
        scene.add(vrm.scene);
        if (vrm.lookAt) vrm.lookAt.target = lookTarget;
        // The whole outfit (helmet, goggles, clothes, accessories) is baked into the VRM.
        // The helmet + goggles are one node under the head bone, so showHat can toggle it.
        hat = vrm.scene.getObjectByName('JockeyHelmet') ?? null;
        setStatus('ready');
      },
      undefined,
      (err) => {
        if (disposed) return;
        setStatus('error');
        setErrorMsg(err instanceof Error ? err.message : String(err));
      },
    );

    const camPos = new THREE.Vector3();
    const camLook = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    let first = true;
    const faceW: Record<string, number> = {};
    let gazeX = 0, gazeY = 0, reflection = 0;
    const lipSync = createLipSync();
    let t = 0, nextBlink = 1.5, blinkT = -1, raf = 0;
    const clock = new THREE.Clock();

    let nextRender = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Match the capture cadence without slowing the normal OBS preview.
      if (liveRef.current.recording) {
        if (now + 1 < nextRender) return;
        nextRender = Math.max(nextRender + 1000 / 30, now + 1000 / 60);
      } else nextRender = 0;
      const hd = liveRef.current.fullHD;
      const width = hd ? (aspectRatio === '9:16' ? 1080 : 1920) : backingW;
      const height = hd ? (aspectRatio === '9:16' ? 1920 : 1080) : backingH;
      if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
      const dt = Math.min(clock.getDelta(), 0.05);
      t += dt;
      const p = liveRef.current;
      const k = (rate: number) => 1 - Math.exp(-dt * rate);

      // camera (scale zooms toward the target, offsetY shifts the frame like the Live2D stage)
      const view = CAMERA_VIEWS[p.cameraPreset];
      const aim = p.avatarPose === 'point' && p.pointDirection ? directions[p.pointDirection] : null;
      // Leave room for extended fingertips in a portrait full-body shot.
      const framing = aim && p.cameraPreset === 'full' && aspectRatio === '9:16' ? 1.16 : 1;
      const zoom = framing / Math.max(0.2, p.scale);
      tmp.set(view.pos[0], view.pos[1], view.look[2] + (view.pos[2] - view.look[2]) * zoom);
      const shift = (p.offsetY / 100) * 2 * Math.tan(THREE.MathUtils.degToRad(15)) * (tmp.z - view.look[2]);
      tmp.y -= shift;
      if (first) camPos.copy(tmp); else camPos.lerp(tmp, k(4));
      tmp.set(view.look[0], view.look[1] - shift, view.look[2]);
      if (first) camLook.copy(tmp); else camLook.lerp(tmp, k(4));
      first = false;
      camera.position.copy(camPos);
      camera.lookAt(camLook);

      if (vrm) {
        const bone = (n: Parameters<VRM['humanoid']['getNormalizedBoneNode']>[0]) => vrm!.humanoid.getNormalizedBoneNode(n)!;
        // idle sway + arm pose
        const x = aim?.[0] ?? 0;
        const y = aim?.[1] ?? 0;
        gazeX += (x - gazeX) * k(7);
        gazeY += (y - gazeY) * k(7);
        const pose = aim ? ARM_POSES.normal : ARM_POSES[p.avatarPose];
        const pondering = p.avatarPose === 'think';
        reflection += ((pondering ? 1 : 0) - reflection) * k(6);
        const cheering = p.avatarPose === 'guts';
        const left = cheering && !raised('left', p.fistSide) ? ARM_POSES.normal : pose;
        const right = cheering && !raised('right', p.fistSide) ? ARM_POSES.normal : pose;
        for (const arm of ['left', 'right'] as const) {
          const shoulder = bone(`${arm}Shoulder`);
          if (!shoulder) continue;
          const lift = cheering && raised(arm, p.fistSide) ? 0.14 : 0;
          shoulder.rotation.z += ((arm === 'left' ? lift : -lift) - shoulder.rotation.z) * k(6);
        }
        // Mirror the reach, keeping the opposite arm relaxed.
        const upper: ArmPose['lUpper'] = [0, -x * 0.48, x * y * 0.58];
        const lower: ArmPose['lLower'] = [0, -x * 0.58, 0];
        const lerpRot = (o: THREE.Object3D, e: [number, number, number]) => {
          o.rotation.x += (e[0] - o.rotation.x) * k(8);
          o.rotation.y += (e[1] - o.rotation.y) * k(8);
          o.rotation.z += (e[2] - o.rotation.z) * k(8);
        };
        lerpRot(bone('leftUpperArm'), x > 0 ? upper : left.lUpper);
        lerpRot(bone('rightUpperArm'), x < 0 ? upper : right.rUpper);
        lerpRot(bone('leftLowerArm'), x > 0 ? lower : left.lLower);
        lerpRot(bone('rightLowerArm'), x < 0 ? lower : right.rLower);
        articulate((name) => vrm!.humanoid.getNormalizedBoneNode(name as Parameters<typeof bone>[0]), p.avatarPose, k(8), -x || 1, p.fistSide);
        const sway = Math.sin(t * 0.55) * 0.5;
        bone('spine').rotation.set(Math.sin(t * 1.6) * 0.015, sway * 0.06, 0);
        const automaticFace = pondering ? 'thinking' : cheering ? 'happy' : 'neutral';
        const selected = p.vrmFace ?? (p.expressionMode === 'normal' ? automaticFace : p.expressionMode);
        const thinking = Math.max(reflection, faceW.thinking ?? 0);
        bone('neck').rotation.set(-thinking * 0.08 - gazeY * 0.09,
          sway * 0.12 + gazeX * 0.17 + reflection * 0.06, reflection * 0.06);
        bone('head').rotation.set(-gazeY * 0.15, sway * 0.15 + gazeX * 0.28,
          thinking * 0.12 - sway * 0.03 * (1 - thinking));
        const hips = bone('hips');
        hips.userData.y0 ??= hips.position.y;
        hips.position.y = hips.userData.y0 + Math.sin(t * 1.6) * 0.003;
        lookTarget.position.set(sway * 0.6 + gazeX * 1.45 + reflection * 0.85,
          1.4 + gazeY * 0.98 + thinking * 0.4 + reflection * 0.35, 1.5);

        // expressions, blink, lip sync
        const em = vrm.expressionManager!;
        for (const name of faceKeys) {
          const previous = faceW[name] ?? 0;
          const weight = previous + ((selected === name ? 1 : 0) - previous) * k(9);
          // R10 blocks blinking while any wink or closed-eye expression remains active.
          faceW[name] = weight < 0.001 ? 0 : weight;
          em.setValue(name, faceW[name]);
        }
        let blink = 0;
        if (blinkT < 0 && t > nextBlink) blinkT = 0;
        if (blinkT >= 0) {
          blinkT += dt;
          if (blinkT > 0.19) { blinkT = -1; nextBlink = t + 2 + Math.random() * 3.5; } else blink = lid(blinkT);
        }
        em.setValue('blink', blink * (1 - (faceW.happy ?? 0)) * (1 - 0.075 * (faceW.thinking ?? 0)));
        const mouth = lipSync(p.speechAnalyser, p.isTalking ? p.volume : 0, selected, dt);
        for (let i = 0; i < vowels.length; i++) em.setValue(vowels[i], Math.min(1, mouth[i] * p.mouth / 100));
        if (hat) hat.visible = p.showHat ?? true;
        vrm.update(dt);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);
    onCanvasReady?.(canvas);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      onCanvasReady?.(null);
      if (vrm) VRMUtils.deepDispose(vrm.scene);
      renderer.dispose();
    };
    // Recreate only when the backing size changes; live inputs are read from liveRef.
  }, [backingW, backingH, onCanvasReady]);

  return (
    <div className="vrm-stage" style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas ref={canvasRef} width={backingW} height={backingH} style={{ width: '100%', height: '100%', display: 'block' }} />
      {status !== 'ready' && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontWeight: 700 }}>
          {status === 'loading' ? '3Dモデルを読み込み中…' : `3Dモデルを読み込めませんでした: ${errorMsg ?? ''}`}
        </div>
      )}
    </div>
  );
}
