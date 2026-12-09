import { useEffect, useRef } from 'react';
import {
  AVATAR_RIG_PARTS,
  type ExpressionMode,
  type RigMotionIntensity,
  type RigPartOffsets,
} from '../types';
import { createRigPhysicsState, stepRigPhysics } from '../utils/live2dRigPhysics';

interface Live2DRigAvatarProps {
  expressionMode: ExpressionMode;
  isTalking: boolean;
  isBlinking: boolean;
  volume: number;
  intensity: RigMotionIntensity;
  offsets: RigPartOffsets;
}

const EYE_KEYS = ['eyes_open', 'eyes_closed', 'eyes_happy', 'eyes_thinking'] as const;
const MOUTH_KEYS = ['mouth_closed', 'mouth_open', 'mouth_happy'] as const;

function pxToPct(px: number): string {
  return `${(px / 10.24).toFixed(3)}%`;
}

export function Live2DRigAvatar({
  expressionMode,
  isTalking,
  isBlinking,
  volume,
  intensity,
  offsets,
}: Live2DRigAvatarProps) {
  const backHairRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const headGroupRef = useRef<HTMLDivElement | null>(null);
  const eyesRef = useRef<HTMLDivElement | null>(null);
  const mouthRef = useRef<HTMLDivElement | null>(null);
  const frontHairRef = useRef<HTMLDivElement | null>(null);
  const hatRef = useRef<HTMLDivElement | null>(null);

  const liveInputRef = useRef({
    expressionMode,
    isTalking,
    isBlinking,
    volume,
    intensity,
    offsets,
  });
  liveInputRef.current = {
    expressionMode,
    isTalking,
    isBlinking,
    volume,
    intensity,
    offsets,
  };

  // Determine active eye & mouth keys cleanly for React visibility class
  const activeEyesKey =
    expressionMode === 'happy'
      ? 'eyes_happy'
      : expressionMode === 'thinking'
        ? 'eyes_thinking'
        : isBlinking
          ? 'eyes_closed'
          : 'eyes_open';

  const activeMouthKey =
    expressionMode === 'happy'
      ? 'mouth_happy'
      : expressionMode === 'thinking'
        ? 'mouth_closed'
        : isTalking
          ? 'mouth_open'
          : 'mouth_closed';

  // Run 60fps spring-damper physics loop writing directly to DOM transforms (zero React re-renders)
  useEffect(() => {
    const physics = createRigPhysicsState();
    let lastNow = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = (now - lastNow) / 1000;
      lastNow = now;

      const cur = liveInputRef.current;
      const pose = stepRigPhysics(physics, {
        dt,
        expressionMode: cur.expressionMode,
        isTalking: cur.isTalking,
        isBlinking: cur.isBlinking,
        volume: cur.volume,
        intensity: cur.intensity,
      });

      const off = cur.offsets;

      if (backHairRef.current) {
        backHairRef.current.style.transform = `translate3d(${pxToPct(pose.backHairX)}, ${pxToPct(
          pose.backHairY,
        )}, 0) rotate(${pose.backHairAngle.toFixed(3)}deg)`;
      }

      if (bodyRef.current) {
        bodyRef.current.style.transform = `translate3d(0, ${pxToPct(
          pose.bodyY,
        )}, 0) scaleY(${pose.bodyScaleY.toFixed(4)})`;
      }

      if (headGroupRef.current) {
        headGroupRef.current.style.transform = `translate3d(${pxToPct(pose.headX)}, ${pxToPct(
          pose.headY,
        )}, 0) rotate(${pose.headAngle.toFixed(3)}deg)`;
      }

      if (eyesRef.current) {
        eyesRef.current.style.transform = `translate3d(${pxToPct(off.eyes.x)}, ${pxToPct(
          off.eyes.y,
        )}, 0) scaleY(${pose.eyeScaleY.toFixed(4)})`;
      }

      if (mouthRef.current) {
        mouthRef.current.style.transform = `translate3d(${pxToPct(off.mouth.x)}, ${pxToPct(
          off.mouth.y,
        )}, 0) scale(${pose.mouthScaleX.toFixed(4)}, ${pose.mouthScaleY.toFixed(4)})`;
      }

      if (frontHairRef.current) {
        frontHairRef.current.style.transform = `translate3d(${pxToPct(
          pose.frontHairX + off.front_hair.x,
        )}, ${pxToPct(pose.frontHairY + off.front_hair.y)}, 0) rotate(${pose.frontHairAngle.toFixed(
          3,
        )}deg)`;
      }

      if (hatRef.current) {
        hatRef.current.style.transform = `translate3d(${pxToPct(
          pose.hatX + off.hat.x,
        )}, ${pxToPct(pose.hatY + off.hat.y)}, 0) rotate(${pose.hatAngle.toFixed(3)}deg)`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="live2d-rig-root" data-rig-eyes={activeEyesKey} data-rig-mouth={activeMouthKey}>
      {/* Layer 1: Back Hair (delayed spring trail) */}
      <div ref={backHairRef} className="rig-layer rig-pivot-neck">
        <img src={AVATAR_RIG_PARTS.back_hair} alt="" className="rig-part-img" draggable={false} />
      </div>

      {/* Layer 2: Body (breathing motion) */}
      <div ref={bodyRef} className="rig-layer rig-pivot-body">
        <img src={AVATAR_RIG_PARTS.body} alt="" className="rig-part-img" draggable={false} />
      </div>

      {/* Layer 3-5: Hierarchical Head Group (neck pivot -> head_base + eyes + mouth) */}
      <div ref={headGroupRef} className="rig-layer rig-pivot-neck">
        <img src={AVATAR_RIG_PARTS.head_base} alt="" className="rig-part-img" draggable={false} />

        <div ref={eyesRef} className="rig-layer rig-pivot-eyes">
          {EYE_KEYS.map((key) => (
            <img
              key={key}
              src={AVATAR_RIG_PARTS[key]}
              alt=""
              className={`rig-part-img rig-swap-part ${activeEyesKey === key ? 'is-active' : ''}`}
              draggable={false}
            />
          ))}
        </div>

        <div ref={mouthRef} className="rig-layer rig-pivot-mouth">
          {MOUTH_KEYS.map((key) => (
            <img
              key={key}
              src={AVATAR_RIG_PARTS[key]}
              alt=""
              className={`rig-part-img rig-swap-part ${activeMouthKey === key ? 'is-active' : ''}`}
              draggable={false}
            />
          ))}
        </div>
      </div>

      {/* Layer 6: Front Hair (delayed spring follow-through) */}
      <div ref={frontHairRef} className="rig-layer rig-pivot-neck">
        <img src={AVATAR_RIG_PARTS.front_hair} alt="" className="rig-part-img" draggable={false} />
      </div>

      {/* Layer 7: Jockey Hat (springy crown bounce) */}
      <div ref={hatRef} className="rig-layer rig-pivot-neck">
        <img src={AVATAR_RIG_PARTS.hat} alt="" className="rig-part-img" draggable={false} />
      </div>
    </div>
  );
}
