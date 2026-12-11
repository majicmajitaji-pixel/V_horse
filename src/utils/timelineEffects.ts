import type { TimelineClip, TransitionType } from '../types';

export interface V1SpanLayout {
  clip: TimelineClip;
  index: number;
  trimStart: number;
  trimEnd: number;
  span: number;
  timelineStart: number;
  timelineEnd: number;
}

export interface LayerVisualTransform {
  opacity: number; // 0..1
  translateXPct: number; // % of stage width
  scale: number; // 1.0 = normal
}

export interface EvaluatedV1Frame {
  primary: {
    span: V1SpanLayout;
    videoTimeSec: number;
    transform: LayerVisualTransform;
  } | null;
  secondary: {
    span: V1SpanLayout;
    videoTimeSec: number;
    transform: LayerVisualTransform;
  } | null;
  veilColor: string | null; // '#000000' or '#ffffff'
  veilOpacity: number; // 0..1
  activeTransitionType: TransitionType;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeInOutQuad(t: number): number {
  const p = clamp01(t);
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}

function easeOutCubic(t: number): number {
  const p = clamp01(t);
  return 1 - Math.pow(1 - p, 3);
}

/**
 * Compute sequential V1 timeline spans (shared identically by TimelineEditor,
 * ProgramMonitor, TimelinePreviewModal, and videoExporter).
 */
export function buildV1SpanLayouts(clips: TimelineClip[]): V1SpanLayout[] {
  let cursor = 0;
  return clips.map((clip, index) => {
    const trimStart = Math.max(0, Math.min(clip.trimStart, Math.max(0, clip.duration - 0.1)));
    const trimEnd = Math.max(trimStart + 0.1, Math.min(clip.trimEnd, clip.duration));
    const span = Number(Math.max(0.2, trimEnd - trimStart).toFixed(3));
    const timelineStart = Number(cursor.toFixed(3));
    const timelineEnd = Number((cursor + span).toFixed(3));
    cursor = timelineEnd;
    return {
      clip,
      index,
      trimStart,
      trimEnd,
      span,
      timelineStart,
      timelineEnd,
    };
  });
}

/**
 * Compute per-clip video fade multiplier (0..1) for both V1 and V2 clips.
 */
export function computeVideoFadeFactor(
  elapsedInClip: number,
  clipSpan: number,
  fadeInSec = 0,
  fadeOutSec = 0,
): number {
  const safeSpan = Math.max(0.1, clipSpan);
  const effIn = Math.max(0, Math.min(fadeInSec || 0, safeSpan * 0.5));
  const effOut = Math.max(0, Math.min(fadeOutSec || 0, safeSpan * 0.5));

  let factor = 1;
  if (effIn > 0.01 && elapsedInClip < effIn) {
    factor *= clamp01(elapsedInClip / effIn);
  }
  const remain = safeSpan - elapsedInClip;
  if (effOut > 0.01 && remain < effOut) {
    factor *= clamp01(remain / effOut);
  }
  return clamp01(factor);
}

/**
 * Effective clamped transition duration between adjacent V1 spans (prev -> next).
 */
export function getEffectiveCutTransition(
  prevSpan: V1SpanLayout,
  nextSpan: V1SpanLayout,
): { type: TransitionType; duration: number } {
  const raw = nextSpan.clip.transitionIn;
  if (!raw || raw.type === 'none') {
    return { type: 'none', duration: 0 };
  }
  const maxAllowed = Math.min(1.0, prevSpan.span * 0.85, nextSpan.span * 0.85);
  const duration = Math.max(0.15, Math.min(raw.duration || 0.4, maxAllowed));
  return { type: raw.type, duration: Number(duration.toFixed(3)) };
}

/**
 * Evaluate exact V1 visual state (primary clip, optional transition partner clip,
 * per-clip video fade in/out, and dip-to-black/white veil) at any timeline timestamp.
 *
 * Uses symmetric cut-point transitions centered on T_cut ([T_cut - D/2, T_cut + D/2])
 * so clip boundary timing stays 100% locked with A1 voice and V2 overlays.
 */
export function evaluateV1FrameAtTime(
  v1Spans: V1SpanLayout[],
  timelineSec: number,
): EvaluatedV1Frame {
  if (v1Spans.length === 0) {
    return {
      primary: null,
      secondary: null,
      veilColor: null,
      veilOpacity: 0,
      activeTransitionType: 'none',
    };
  }

  // 1. Check if timelineSec falls inside any active cut-point transition window
  for (let i = 1; i < v1Spans.length; i += 1) {
    const prevSpan = v1Spans[i - 1];
    const nextSpan = v1Spans[i];
    const trans = getEffectiveCutTransition(prevSpan, nextSpan);
    if (trans.type === 'none' || trans.duration <= 0) continue;

    const cutTime = nextSpan.timelineStart;
    const halfD = trans.duration / 2;
    const winStart = cutTime - halfD;
    const winEnd = cutTime + halfD;

    if (timelineSec >= winStart && timelineSec <= winEnd) {
      const p = clamp01((timelineSec - winStart) / trans.duration);
      const eased = easeInOutQuad(p);
      const snappy = easeOutCubic(p);

      // Clip A plays up to cutTime then holds its last frame briefly across D/2
      const prevElapsed = Math.max(0, Math.min(prevSpan.span, timelineSec - prevSpan.timelineStart));
      const prevVideoTime = Math.min(prevSpan.trimEnd - 0.02, prevSpan.trimStart + prevElapsed);

      // Clip B holds its first frame briefly across D/2 then starts playing at cutTime
      const nextElapsed = Math.max(0, Math.min(nextSpan.span, timelineSec - nextSpan.timelineStart));
      const nextVideoTime = Math.min(nextSpan.trimEnd - 0.02, nextSpan.trimStart + nextElapsed);

      // Preserve outer fade-in on prev clip (if short) & outer fade-out on next clip
      const prevFadeIn = computeVideoFadeFactor(prevElapsed, prevSpan.span, prevSpan.clip.fadeInSec, 0);
      const nextFadeOut = computeVideoFadeFactor(nextElapsed, nextSpan.span, 0, nextSpan.clip.fadeOutSec);

      if (trans.type === 'dissolve') {
        return {
          primary: {
            span: prevSpan,
            videoTimeSec: prevVideoTime,
            transform: { opacity: (1 - eased) * prevFadeIn, translateXPct: 0, scale: 1 },
          },
          secondary: {
            span: nextSpan,
            videoTimeSec: nextVideoTime,
            transform: { opacity: eased * nextFadeOut, translateXPct: 0, scale: 1 },
          },
          veilColor: null,
          veilOpacity: 0,
          activeTransitionType: 'dissolve',
        };
      }

      if (trans.type === 'dip-black' || trans.type === 'dip-white') {
        const isFirstHalf = p < 0.5;
        const localP = isFirstHalf ? p * 2 : (1 - p) * 2;
        const veilOpacity =
          trans.type === 'dip-white'
            ? clamp01(Math.pow(localP, 1.25))
            : clamp01(easeInOutQuad(localP));
        const activeSpan = isFirstHalf ? prevSpan : nextSpan;
        const activeTime = isFirstHalf ? prevVideoTime : nextVideoTime;
        const outerFade = isFirstHalf ? prevFadeIn : nextFadeOut;

        return {
          primary: {
            span: activeSpan,
            videoTimeSec: activeTime,
            transform: { opacity: outerFade, translateXPct: 0, scale: 1 },
          },
          secondary: null,
          veilColor: trans.type === 'dip-white' ? '#ffffff' : '#000000',
          veilOpacity,
          activeTransitionType: trans.type,
        };
      }

      if (trans.type === 'slide') {
        return {
          primary: {
            span: prevSpan,
            videoTimeSec: prevVideoTime,
            transform: {
              opacity: prevFadeIn,
              translateXPct: -snappy * 100,
              scale: 1,
            },
          },
          secondary: {
            span: nextSpan,
            videoTimeSec: nextVideoTime,
            transform: {
              opacity: nextFadeOut,
              translateXPct: (1 - snappy) * 100,
              scale: 1,
            },
          },
          veilColor: null,
          veilOpacity: 0,
          activeTransitionType: 'slide',
        };
      }

      if (trans.type === 'zoom') {
        // Snappy TikTok/Shorts zoom-in handoff: prev zooms 1.0 -> 1.26, next settles 0.86 -> 1.0
        const crossAlpha = clamp01((p - 0.32) / 0.36);
        const crossEased = easeInOutQuad(crossAlpha);
        const prevScale = 1 + easeInOutQuad(p) * 0.26;
        const nextScale = 0.86 + easeOutCubic(clamp01((p - 0.25) / 0.75)) * 0.14;
        return {
          primary: {
            span: prevSpan,
            videoTimeSec: prevVideoTime,
            transform: {
              opacity: (1 - crossEased) * prevFadeIn,
              translateXPct: 0,
              scale: prevScale,
            },
          },
          secondary: {
            span: nextSpan,
            videoTimeSec: nextVideoTime,
            transform: {
              opacity: crossEased * nextFadeOut,
              translateXPct: 0,
              scale: nextScale,
            },
          },
          veilColor: null,
          veilOpacity: 0,
          activeTransitionType: 'zoom',
        };
      }
    }
  }

  // 2. Normal single-clip playback (outside any cut transition window)
  let activeSpan: V1SpanLayout | null =
    v1Spans.find((s) => timelineSec >= s.timelineStart && timelineSec < s.timelineEnd) ?? null;

  if (!activeSpan) {
    const last = v1Spans[v1Spans.length - 1];
    if (Math.abs(timelineSec - last.timelineEnd) <= 0.08) {
      activeSpan = last;
    }
  }

  if (!activeSpan) {
    return {
      primary: null,
      secondary: null,
      veilColor: null,
      veilOpacity: 0,
      activeTransitionType: 'none',
    };
  }

  const elapsed = Math.max(0, Math.min(activeSpan.span, timelineSec - activeSpan.timelineStart));
  const videoTimeSec = Math.min(activeSpan.trimEnd - 0.02, activeSpan.trimStart + elapsed);
  const fadeFactor = computeVideoFadeFactor(
    elapsed,
    activeSpan.span,
    activeSpan.clip.fadeInSec,
    activeSpan.clip.fadeOutSec,
  );

  return {
    primary: {
      span: activeSpan,
      videoTimeSec,
      transform: { opacity: fadeFactor, translateXPct: 0, scale: 1 },
    },
    secondary: null,
    veilColor: null,
    veilOpacity: 0,
    activeTransitionType: 'none',
  };
}

/**
 * Schedule sample-accurate Web Audio fade-in / fade-out envelope on a GainNode.
 * Handles both full-clip playback from start (offsetInClip = 0) and mid-clip resume/seek!
 */
export function applyAudioFadeEnvelope(
  gainParam: AudioParam,
  baseGain: number,
  startAtCtxTime: number,
  offsetInClip: number,
  fullClipSpan: number,
  fadeInSec = 0,
  fadeOutSec = 0,
): void {
  const safeBase = Math.max(0.0001, baseGain);
  const safeSpan = Math.max(0.05, fullClipSpan);
  const effIn = Math.max(0, Math.min(fadeInSec || 0, safeSpan * 0.5));
  const effOut = Math.max(0, Math.min(fadeOutSec || 0, safeSpan * 0.5));
  const fadeOutStartInClip = Math.max(effIn, safeSpan - effOut);

  // Compute exact gain at offsetInClip
  let initialMult = 1;
  if (effIn > 0.01 && offsetInClip < effIn) {
    initialMult *= clamp01(offsetInClip / effIn);
  }
  if (effOut > 0.01 && offsetInClip > fadeOutStartInClip) {
    initialMult *= clamp01((safeSpan - offsetInClip) / effOut);
  }

  const startVal = Math.max(0.0001, safeBase * initialMult);
  gainParam.setValueAtTime(startVal, startAtCtxTime);

  // Fade-in ramp if we haven't passed effIn yet
  if (effIn > 0.01 && offsetInClip < effIn) {
    const fadeInEndCtx = startAtCtxTime + (effIn - offsetInClip);
    gainParam.linearRampToValueAtTime(safeBase, fadeInEndCtx);
  }

  // Fade-out ramp if fadeOutSec is enabled
  if (effOut > 0.01) {
    const remainingTotal = Math.max(0.02, safeSpan - offsetInClip);
    const clipEndCtx = startAtCtxTime + remainingTotal;
    if (offsetInClip < fadeOutStartInClip) {
      const fadeOutStartCtx = startAtCtxTime + (fadeOutStartInClip - offsetInClip);
      gainParam.setValueAtTime(safeBase, fadeOutStartCtx);
      gainParam.linearRampToValueAtTime(0.0001, clipEndCtx);
    } else {
      gainParam.linearRampToValueAtTime(0.0001, clipEndCtx);
    }
  }
}
