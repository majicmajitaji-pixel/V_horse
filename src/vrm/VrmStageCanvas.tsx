// Reference 3D (VRM) avatar canvas for V_horse.
// Same input props as Live2DStageCanvas, so it can be dropped in as a third AvatarEngineMode.
// NOT wired into AvatarStage yet: see docs/VRM_3D_AVATAR.md for the integration steps.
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

// ExpressionMode -> VRM expression weights. 'thinking' is a custom expression baked into the model;
// the model also has custom 'jito', 'tere', 'doya', 'winkSmile' and 'blush' (see docs/VRM_HANDOVER_SPEC.md).
const FACE_KEYS = ['happy', 'relaxed', 'surprised', 'thinking'] as const;
type FaceKey = (typeof FACE_KEYS)[number];
const EXPRESSIONS: Record<ExpressionMode, Partial<Record<FaceKey, number>>> = {
  normal: {},
  happy: { happy: 1 },
  thinking: { thinking: 1 },
};

// AvatarPose -> anatomical arm poses (VRM 1.0 normalized bone XYZ euler angles, radians).
// Note: Right arm points along -X (elbow bends forward with +Y); left arm points along +X (elbow bends forward with -Y).
type ArmPose = { lUpper: [number, number, number]; rUpper: [number, number, number]; lLower: [number, number, number]; rLower: [number, number, number] };
const ARM_POSES: Record<AvatarPose, ArmPose> = {
  normal: { lUpper: [0, 0, -1.2], rUpper: [0, 0, 1.2], lLower: [0, -0.15, -0.1], rLower: [0, 0.15, 0.1] },
  point: { lUpper: [0, 0, -1.2], rUpper: [-0.56, -0.31, 1.12], lLower: [0, -0.15, -0.1], rLower: [0, 2.02, 0] },
  guts: { lUpper: [-0.54, 0.31, -1.17], rUpper: [-0.54, -0.31, 1.17], lLower: [0, -2.1, 0], rLower: [0, 2.1, 0] },
  think: { lUpper: [0, 0, -1.2], rUpper: [-0.57, 0.23, 1.23], lLower: [0, -0.15, -0.1], rLower: [0, 2.32, 0] },
};

interface VrmStageCanvasProps {
  aspectRatio: AspectRatio;
  avatarPose: AvatarPose;
  cameraPreset: CameraPreset;
  scale: number; // 1 = default framing
  offsetY: number; // percent of frame height, same meaning as Live2D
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
    let t = 0, nextBlink = 1.5, blinkT = -1, mouth = 0, raf = 0;
    const clock = new THREE.Clock();

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(clock.getDelta(), 0.05);
      t += dt;
      const p = liveRef.current;
      const k = (rate: number) => 1 - Math.exp(-dt * rate);

      // camera (scale zooms toward the target, offsetY shifts the frame like the Live2D stage)
      const view = CAMERA_VIEWS[p.cameraPreset];
      const zoom = 1 / Math.max(0.2, p.scale);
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
        const pose = ARM_POSES[p.avatarPose];
        const lerpRot = (o: THREE.Object3D, e: [number, number, number]) => {
          o.rotation.x += (e[0] - o.rotation.x) * k(8);
          o.rotation.y += (e[1] - o.rotation.y) * k(8);
          o.rotation.z += (e[2] - o.rotation.z) * k(8);
        };
        lerpRot(bone('leftUpperArm'), pose.lUpper);
        lerpRot(bone('rightUpperArm'), pose.rUpper);
        lerpRot(bone('leftLowerArm'), pose.lLower);
        lerpRot(bone('rightLowerArm'), pose.rLower);
        const sway = Math.sin(t * 0.55) * 0.5;
        bone('spine').rotation.set(Math.sin(t * 1.6) * 0.015, sway * 0.06, 0);
        bone('neck').rotation.set(p.expressionMode === 'thinking' ? -0.08 : 0, sway * 0.12, 0);
        bone('head').rotation.set(0, sway * 0.15, p.expressionMode === 'thinking' ? 0.12 : -sway * 0.03);
        const hips = bone('hips');
        hips.userData.y0 ??= hips.position.y;
        hips.position.y = hips.userData.y0 + Math.sin(t * 1.6) * 0.003;
        lookTarget.position.set(sway * 0.6, 1.4 + (p.expressionMode === 'thinking' ? 0.4 : 0), 1.5);

        // expressions, blink, lip sync
        const em = vrm.expressionManager!;
        const target = EXPRESSIONS[p.expressionMode];
        for (const name of FACE_KEYS) {
          faceW[name] = (faceW[name] ?? 0) + ((target[name] ?? 0) - (faceW[name] ?? 0)) * k(8);
          em.setValue(name, faceW[name]);
        }
        let blink = 0;
        if (blinkT < 0 && t > nextBlink) blinkT = 0;
        if (blinkT >= 0) {
          blinkT += dt;
          if (blinkT > 0.16) { blinkT = -1; nextBlink = t + 2 + Math.random() * 3.5; } else blink = Math.sin((blinkT / 0.16) * Math.PI);
        }
        em.setValue('blink', blink * (1 - (faceW.happy ?? 0)));
        const mouthTarget = p.isTalking ? Math.min(1, p.volume / 60) : 0;
        mouth += (mouthTarget - mouth) * k(25);
        em.setValue('aa', mouth * 0.8);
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
