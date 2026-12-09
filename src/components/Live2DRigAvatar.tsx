import { useEffect, useRef } from 'react';
import {
  AVATAR_BODY_RIG_PARTS,
  AVATAR_SPRITE_KEYS,
  type AvatarSpriteKey,
  type BodyActionMode,
  type ExpressionMode,
} from '../types';
import {
  BODY_RIG_SIZE,
  createBodyRigPhysicsState,
  stepBodyRigPhysics,
} from '../utils/live2dRigPhysics';

interface Live2DRigAvatarProps {
  actionMode: BodyActionMode;
  motionStrength: number; // 30..160 (%)
  expressionMode: ExpressionMode;
  activeSprite: AvatarSpriteKey;
  isTalking: boolean;
  volume: number;
}

function pxToPctX(px: number): string {
  return `${((px / BODY_RIG_SIZE.w) * 100).toFixed(3)}%`;
}

function pxToPctY(px: number): string {
  return `${((px / BODY_RIG_SIZE.h) * 100).toFixed(3)}%`;
}

export function Live2DRigAvatar({
  actionMode,
  motionStrength,
  expressionMode,
  activeSprite,
  isTalking,
  volume,
}: Live2DRigAvatarProps) {
  const rootBoneRef = useRef<HTMLDivElement | null>(null);
  const upperBoneRef = useRef<HTMLDivElement | null>(null);
  const armLeftRef = useRef<HTMLDivElement | null>(null);
  const armRightRef = useRef<HTMLDivElement | null>(null);
  const headBoneRef = useRef<HTMLDivElement | null>(null);

  const liveInputRef = useRef({
    actionMode,
    motionStrength,
    expressionMode,
    activeSprite,
    isTalking,
    volume,
  });
  liveInputRef.current = {
    actionMode,
    motionStrength,
    expressionMode,
    activeSprite,
    isTalking,
    volume,
  };

  useEffect(() => {
    const physics = createBodyRigPhysicsState();
    let lastNow = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = (now - lastNow) / 1000;
      lastNow = now;

      const cur = liveInputRef.current;
      const pose = stepBodyRigPhysics(physics, {
        dt,
        actionMode: cur.actionMode,
        motionStrength: cur.motionStrength,
        expressionMode: cur.expressionMode,
        activeSprite: cur.activeSprite,
        isTalking: cur.isTalking,
        volume: cur.volume,
      });

      if (rootBoneRef.current) {
        rootBoneRef.current.style.transform = `translate3d(${pxToPctX(pose.rootX)}, ${pxToPctY(
          pose.rootY,
        )}, 0) rotate(${pose.lowerTilt.toFixed(3)}deg) scaleY(${pose.rootScaleY.toFixed(4)})`;
      }

      if (upperBoneRef.current) {
        upperBoneRef.current.style.transform = `translate3d(0, ${pxToPctY(
          pose.torsoY,
        )}, 0) rotate(${pose.torsoAngle.toFixed(3)}deg) scaleY(${pose.torsoScaleY.toFixed(4)})`;
      }

      if (armLeftRef.current) {
        armLeftRef.current.style.transform = `rotate(${pose.armLeftAngle.toFixed(3)}deg)`;
      }

      if (armRightRef.current) {
        armRightRef.current.style.transform = `rotate(${pose.armRightAngle.toFixed(3)}deg)`;
      }

      if (headBoneRef.current) {
        headBoneRef.current.style.transform = `translate3d(0, ${pxToPctY(
          pose.headY,
        )}, 0) rotate(${pose.headAngle.toFixed(3)}deg)`;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const activeHeadKey = `head_${activeSprite}` as const;

  return (
    <div
      className="live2d-rig-root is-body-rig"
      data-body-action={actionMode}
      data-rig-head={activeHeadKey}
    >
      {/* Root Bone: Lower Body (Feet Pivot) -> Carries Upper Body Hierarchy */}
      <div ref={rootBoneRef} className="rig-layer rig-pivot-feet">
        <img
          src={AVATAR_BODY_RIG_PARTS.lower_body}
          alt=""
          className="rig-part-img"
          draggable={false}
        />

        {/* Upper Body Bone (Waist Pivot) -> Carries Arms, Torso & Solid Head */}
        <div ref={upperBoneRef} className="rig-layer rig-pivot-waist">
          {/* Character's Left Arm (Viewer's Right, behind torso) */}
          <div ref={armLeftRef} className="rig-layer rig-pivot-shoulder-left">
            <img
              src={AVATAR_BODY_RIG_PARTS.arm_left}
              alt=""
              className="rig-part-img"
              draggable={false}
            />
          </div>

          {/* Character's Right Arm (Viewer's Left, behind torso) */}
          <div ref={armRightRef} className="rig-layer rig-pivot-shoulder-right">
            <img
              src={AVATAR_BODY_RIG_PARTS.arm_right}
              alt=""
              className="rig-part-img"
              draggable={false}
            />
          </div>

          {/* Torso (Jacket, Collar, Ribbon, Brooch) */}
          <img
            src={AVATAR_BODY_RIG_PARTS.torso}
            alt=""
            className="rig-part-img"
            draggable={false}
          />

          {/* Solid Unbroken Head Bone (Neck Pivot, 6 Pixel-Exact Expressions) */}
          <div ref={headBoneRef} className="rig-layer rig-pivot-neck-body">
            {AVATAR_SPRITE_KEYS.map((spriteKey) => {
              const partKey = `head_${spriteKey}` as const;
              return (
                <img
                  key={partKey}
                  src={AVATAR_BODY_RIG_PARTS[partKey]}
                  alt=""
                  className={`rig-part-img rig-swap-part ${
                    activeHeadKey === partKey ? 'is-active' : ''
                  }`}
                  draggable={false}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
