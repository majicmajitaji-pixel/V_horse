import { useV1Audio } from '../hooks/useV1Audio';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Film,
  Grid,
  Layers,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  TRANSITION_OPTIONS,
  type AspectRatio,
  type AudioTrackClip,
  type OverlayClip,
  type TimelineClip,
  type TrackMixerState,
} from '../types';
import {
  buildV1SpanLayouts,
  computeVideoFadeFactor,
  evaluateV1FrameAtTime,
  type V1SpanLayout,
} from '../utils/timelineEffects';

interface ProgramMonitorProps {
  aspectRatio: AspectRatio;
  clips: TimelineClip[];
  overlayClips: OverlayClip[];
  a1Clips: AudioTrackClip[];
  a2Clips: AudioTrackClip[];
  mixer: TrackMixerState;
  seekId: number;
  playheadSec: number;
  totalDuration: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  isHiddenInSingleMode?: boolean;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSec = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSec) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${tenths}`;
}

function syncVideoElementSlot(
  video: HTMLVideoElement | null,
  loadedKeyRef: { current: string | null },
  slot: { span: V1SpanLayout; videoTimeSec: number } | null,
  v1UrlMap: Map<string, string>,
  isPlaying: boolean,
  isPlayingRef: { current: boolean },
  isVisible: boolean,
  allowAudio: boolean,
  v1Volume: number,
  clearWhenEmpty: boolean,
) {
  if (!video) return;

  if (!slot || !isVisible) {
    if (!video.paused) video.pause();
    video.muted = true;
    if (!slot && clearWhenEmpty && loadedKeyRef.current !== null) {
      loadedKeyRef.current = null;
      video.removeAttribute('src');
      video.load();
    }
    return;
  }

  const url = v1UrlMap.get(slot.span.clip.id);
  if (!url) return;

  video.muted = !isPlaying || !allowAudio;
  video.volume = Math.max(0, Math.min(1, v1Volume / 100));

  const clipKey = `${slot.span.clip.id}:${url}`;
  if (loadedKeyRef.current !== clipKey) {
    loadedKeyRef.current = clipKey;
    const seekAndMaybePlay = () => {
      video.removeEventListener('loadedmetadata', seekAndMaybePlay);
      try {
        const maxDur =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.max(0, video.duration - 0.03)
            : slot.videoTimeSec;
        video.currentTime = Math.max(0, Math.min(slot.videoTimeSec, maxDur));
      } catch {
        // ignore seek error before metadata ready
      }
      if (isPlayingRef.current) {
        void video.play().catch(() => {});
      } else {
        video.pause();
      }
    };
    video.addEventListener('loadedmetadata', seekAndMaybePlay);
    video.src = url;
    video.load();
    return;
  }

  if (video.readyState >= 1) {
    const maxDur =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.max(0, video.duration - 0.03)
        : slot.videoTimeSec;
    const clampedTarget = Math.max(0, Math.min(slot.videoTimeSec, maxDur));
    const drift = Math.abs(video.currentTime - clampedTarget);

    if (!isPlaying) {
      if (!video.paused) video.pause();
      if (drift > 0.03 && !video.seeking) {
        try {
          video.currentTime = clampedTarget;
        } catch {
          // ignore
        }
      }
    } else {
      if (drift > 0.28 && !video.seeking) {
        try {
          video.currentTime = clampedTarget;
        } catch {
          // ignore
        }
      }
      if (video.paused && video.readyState >= 2) {
        void video.play().catch(() => {});
      }
    }
  }
}

export function ProgramMonitor({
  aspectRatio,
  clips,
  overlayClips,
  a1Clips,
  a2Clips,
  mixer,
  seekId,
  playheadSec,
  totalDuration,
  isPlaying,
  onTogglePlay,
  onRestart,
  isHiddenInSingleMode = false,
}: ProgramMonitorProps) {
  const audio = useV1Audio(clips, isPlaying, playheadSec, seekId,
    mixer.v1Muted || !mixer.v1Visible ? 0 : Math.min(1, mixer.v1Volume / 100));
  const [showSafeFrame, setShowSafeFrame] = useState(false);

  const v1PrimaryRef = useRef<HTMLVideoElement | null>(null);
  const v1SecondaryRef = useRef<HTMLVideoElement | null>(null);
  const loadedPrimaryKeyRef = useRef<string | null>(null);
  const loadedSecondaryKeyRef = useRef<string | null>(null);
  const v2VideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Precompute V1 sequential spans via unified timelineEffects helper
  const v1Spans = useMemo(() => buildV1SpanLayouts(clips), [clips]);

  // Evaluate exact V1 visual state (primary, optional transition partner, fade, veil)
  const evaluatedV1 = useMemo(
    () => evaluateV1FrameAtTime(v1Spans, playheadSec),
    [v1Spans, playheadSec],
  );

  // Object URLs for V1 & V2 media blobs
  const v1UrlMap = useMemo(() => {
    const map = new Map<string, string>();
    clips.forEach((c) => map.set(c.id, URL.createObjectURL(c.blob)));
    return map;
  }, [clips]);

  const v2UrlMap = useMemo(() => {
    const map = new Map<string, string>();
    overlayClips.forEach((ov) => map.set(ov.id, URL.createObjectURL(ov.blob)));
    return map;
  }, [overlayClips]);

  useEffect(() => {
    return () => {
      const urls = Array.from(v1UrlMap.values());
      window.setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000);
    };
  }, [v1UrlMap]);

  useEffect(() => {
    return () => {
      const urls = Array.from(v2UrlMap.values());
      window.setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000);
    };
  }, [v2UrlMap]);

  // Sync primary & secondary V1 <video> elements (supports cut transitions + instant scrubbing)
  useEffect(() => {
    const hasSecondary = Boolean(evaluatedV1.secondary);
    const secondaryOwnsAudio =
      hasSecondary &&
      evaluatedV1.secondary !== null &&
      playheadSec >= evaluatedV1.secondary.span.timelineStart;

    const primaryAllowAudio = !mixer.v1Muted && !secondaryOwnsAudio &&
      !audio?.has(evaluatedV1.primary?.span.clip.id ?? '');
    const secondaryAllowAudio = !mixer.v1Muted && secondaryOwnsAudio &&
      !audio?.has(evaluatedV1.secondary?.span.clip.id ?? '');

    syncVideoElementSlot(
      v1PrimaryRef.current,
      loadedPrimaryKeyRef,
      evaluatedV1.primary,
      v1UrlMap,
      isPlaying,
      isPlayingRef,
      mixer.v1Visible,
      primaryAllowAudio,
      mixer.v1Volume,
      clips.length === 0,
    );

    syncVideoElementSlot(
      v1SecondaryRef.current,
      loadedSecondaryKeyRef,
      evaluatedV1.secondary,
      v1UrlMap,
      isPlaying,
      isPlayingRef,
      mixer.v1Visible,
      secondaryAllowAudio,
      mixer.v1Volume,
      clips.length === 0,
    );
  }, [
    audio,
    evaluatedV1.primary,
    evaluatedV1.secondary,
    clips.length,
    v1UrlMap,
    playheadSec,
    isPlaying,
    mixer.v1Visible,
    mixer.v1Muted,
    mixer.v1Volume,
  ]);

  // Sync V2 video overlay elements to playheadSec & isPlaying
  useEffect(() => {
    overlayClips.forEach((ov) => {
      if (ov.mediaType !== 'video') return;
      const vid = v2VideoRefs.current.get(ov.id);
      if (!vid) return;
      const span = Math.max(0.2, ov.trimEnd - ov.trimStart);
      const isActive =
        mixer.v2Visible && playheadSec >= ov.startTime && playheadSec <= ov.startTime + span;
      if (!isActive) {
        if (!vid.paused) vid.pause();
        return;
      }
      const targetT = ov.trimStart + Math.max(0, playheadSec - ov.startTime);
      if (vid.readyState >= 1) {
        const drift = Math.abs(vid.currentTime - targetT);
        const clampedT = Math.min(
          targetT,
          Math.max(0, (Number.isFinite(vid.duration) ? vid.duration : targetT) - 0.03),
        );
        if (!isPlaying) {
          if (!vid.paused) vid.pause();
          if (drift > 0.04 && !vid.seeking) {
            try {
              vid.currentTime = clampedT;
            } catch {
              // ignore
            }
          }
        } else {
          if (drift > 0.28 && !vid.seeking) {
            try {
              vid.currentTime = clampedT;
            } catch {
              // ignore
            }
          }
          if (vid.paused && vid.readyState >= 2) {
            void vid.play().catch(() => {});
          }
        }
      }
    });
  }, [overlayClips, mixer.v2Visible, playheadSec, isPlaying]);

  // Active overlay & audio indicators at current playhead
  const activeOverlaysNow = useMemo(
    () =>
      mixer.v2Visible
        ? overlayClips.filter((ov) => {
            const span = Math.max(0.2, ov.trimEnd - ov.trimStart);
            return playheadSec >= ov.startTime && playheadSec <= ov.startTime + span;
          })
        : [],
    [mixer.v2Visible, overlayClips, playheadSec],
  );

  const activeA1Now = useMemo(
    () =>
      !mixer.a1Muted
        ? a1Clips.find((c) => {
            const span = Math.max(0.2, c.trimEnd - c.trimStart);
            return playheadSec >= c.startTime && playheadSec <= c.startTime + span;
          }) ?? null
        : null,
    [mixer.a1Muted, a1Clips, playheadSec],
  );

  const activeA2Now = useMemo(
    () =>
      !mixer.a2Muted
        ? a2Clips.find((c) => {
            const span = Math.max(0.2, c.trimEnd - c.trimStart);
            return playheadSec >= c.startTime && playheadSec <= c.startTime + span;
          }) ?? null
        : null,
    [mixer.a2Muted, a2Clips, playheadSec],
  );

  const activeTransitionLabel = useMemo(() => {
    if (evaluatedV1.activeTransitionType === 'none') return null;
    return (
      TRANSITION_OPTIONS.find((t) => t.type === evaluatedV1.activeTransitionType)?.shortLabel ?? null
    );
  }, [evaluatedV1.activeTransitionType]);

  const hasTimelineContent = totalDuration > 0;

  const primaryStyle = useMemo(() => {
    if (!hasTimelineContent || !mixer.v1Visible || !evaluatedV1.primary) {
      return { opacity: 0, transform: 'none' };
    }
    const { opacity, translateXPct, scale } = evaluatedV1.primary.transform;
    return {
      opacity,
      transform: `translate3d(${translateXPct.toFixed(2)}%, 0, 0) scale(${scale.toFixed(4)})`,
    };
  }, [hasTimelineContent, mixer.v1Visible, evaluatedV1.primary]);

  const secondaryStyle = useMemo(() => {
    if (!hasTimelineContent || !mixer.v1Visible || !evaluatedV1.secondary) {
      return { opacity: 0, transform: 'none' };
    }
    const { opacity, translateXPct, scale } = evaluatedV1.secondary.transform;
    return {
      opacity,
      transform: `translate3d(${translateXPct.toFixed(2)}%, 0, 0) scale(${scale.toFixed(4)})`,
    };
  }, [hasTimelineContent, mixer.v1Visible, evaluatedV1.secondary]);

  return (
    <div
      id="monitor-pane-program"
      className={`monitor-pane monitor-program ${isHiddenInSingleMode ? 'is-monitor-hidden' : ''}`}
      aria-label="タイムライン出力（完成プレビュー）モニター"
    >
      {/* Monitor Header */}
      <div className="monitor-header is-program">
        <div className="monitor-header-left">
          <span className="monitor-badge badge-program">PROGRAM</span>
          <span className="monitor-title">タイムライン出力</span>
          {isPlaying && (
            <span className="monitor-live-pill is-playing" aria-label="再生中">
              <span className="monitor-live-dot" />
              PLAY
            </span>
          )}
        </div>

        <div className="monitor-header-right">
          <span id="program-timecode" className="monitor-timecode" title="現在位置 / 合計尺">
            <span className="tc-cur">{formatTimecode(playheadSec)}</span>
            <span className="tc-sep">/</span>
            <span className="tc-tot">{formatTimecode(totalDuration)}</span>
          </span>

          <button
            id="btn-program-play"
            type="button"
            className={`monitor-ctrl-btn ${isPlaying ? 'is-active' : ''}`}
            onClick={onTogglePlay}
            disabled={!hasTimelineContent}
            title="タイムラインを再生 / 一時停止 (Space)"
            aria-label={isPlaying ? 'タイムラインを一時停止' : 'タイムラインを再生'}
          >
            {isPlaying ? <Pause size={11} /> : <Play size={11} />}
          </button>

          <button
            id="btn-program-restart"
            type="button"
            className="monitor-ctrl-btn"
            onClick={onRestart}
            disabled={!hasTimelineContent}
            title="先頭 (00:00.0) から通し再生"
            aria-label="先頭から再生"
          >
            <RotateCcw size={11} />
          </button>

          <button
            id="btn-program-safe-frame"
            type="button"
            className={`monitor-ctrl-btn ${showSafeFrame ? 'is-safe-on' : ''}`}
            onClick={() => setShowSafeFrame((prev) => !prev)}
            aria-pressed={showSafeFrame}
            title="YouTube Shorts / TikTok セーフ枠ガイドを表示・非表示"
          >
            <Grid size={11} />
            <span className="monitor-ctrl-label">セーフ枠</span>
          </button>
        </div>
      </div>

      {/* Monitor Canvas Slot (matches left Source monitor height & aspect ratio 1:1) */}
      <div className="monitor-canvas-slot">
        <div
          id="program-monitor-canvas"
          className={`stage-canvas program-canvas ratio-${aspectRatio === '9:16' ? '9-16' : '16-9'} ${
            hasTimelineContent ? 'has-content' : 'is-empty'
          }`}
          onClick={hasTimelineContent ? onTogglePlay : undefined}
          title={hasTimelineContent ? 'クリックで再生 / 一時停止' : undefined}
        >
          {/* V1 Primary Video Layer */}
          <video
            ref={v1PrimaryRef}
            className="program-v1-video"
            style={primaryStyle}
            playsInline
            preload="auto"
          />

          {/* V1 Secondary Video Layer (for Dissolve / Slide / Zoom Cut Transitions) */}
          <video
            ref={v1SecondaryRef}
            className="program-v1-video is-secondary"
            style={secondaryStyle}
            playsInline
            preload="auto"
          />

          {/* Dip-to-Black / Dip-to-White Transition Veil */}
          {hasTimelineContent && evaluatedV1.veilColor && evaluatedV1.veilOpacity > 0.005 && (
            <div
              id="program-transition-veil"
              className="program-transition-veil"
              style={{
                backgroundColor: evaluatedV1.veilColor,
                opacity: evaluatedV1.veilOpacity,
              }}
              aria-hidden="true"
            />
          )}

          {/* V2 Overlay Image / Video Layers (with per-clip video fade in/out) */}
          {hasTimelineContent &&
            overlayClips.map((ov) => {
              const url = v2UrlMap.get(ov.id);
              if (!url) return null;
              const span = Math.max(0.2, ov.trimEnd - ov.trimStart);
              const isActive =
                mixer.v2Visible && playheadSec >= ov.startTime && playheadSec <= ov.startTime + span;
              const fadeFactor = isActive
                ? computeVideoFadeFactor(
                    playheadSec - ov.startTime,
                    span,
                    ov.fadeInSec,
                    ov.fadeOutSec,
                  )
                : 0;
              const effectiveOpacity = ov.opacity * fadeFactor;

              if (ov.mediaType === 'image') {
                if (!isActive || effectiveOpacity <= 0.004) return null;
                return (
                  <img
                    key={ov.id}
                    src={url}
                    alt={ov.title}
                    className="program-v2-overlay"
                    style={{
                      objectFit: ov.fit,
                      opacity: effectiveOpacity,
                    }}
                  />
                );
              }
              return (
                <video
                  key={ov.id}
                  ref={(el) => {
                    if (el) v2VideoRefs.current.set(ov.id, el);
                    else v2VideoRefs.current.delete(ov.id);
                  }}
                  src={url}
                  muted
                  playsInline
                  preload="auto"
                  className="program-v2-overlay"
                  style={{
                    objectFit: ov.fit,
                    opacity: isActive ? effectiveOpacity : 0,
                  }}
                />
              );
            })}

          {/* Empty Timeline Placeholder */}
          {!hasTimelineContent && (
            <div className="program-empty-state">
              <div className="program-empty-icon" aria-hidden="true">
                <Film size={24} />
              </div>
              <p className="program-empty-text">
                タイムラインにクリップを追加すると
                <br />
                ここに完成プレビューが表示されます
              </p>
              <span className="program-empty-sub">V1 + V2 合成映像 / A1 + A2 同期再生</span>
            </div>
          )}

          {/* Optional YouTube Shorts / TikTok Safe-Frame Overlay */}
          {showSafeFrame && (
            <div
              id="program-safe-frame-overlay"
              className={`program-safe-frame ${aspectRatio === '16:9' ? 'is-landscape' : ''}`}
              aria-hidden="true"
            >
              <div className="safe-zone-top">
                <span>SAFE TOP</span>
              </div>
              {aspectRatio === '9:16' && (
                <div className="safe-zone-right">
                  <span>UI</span>
                </div>
              )}
              <div className="safe-zone-bottom">
                <span>{aspectRatio === '9:16' ? 'CAPTION / SHORTS UI' : 'SAFE BOTTOM'}</span>
              </div>
              <div className="safe-center-frame" />
              <div className="safe-crosshair-v" />
              <div className="safe-crosshair-h" />
            </div>
          )}

          {/* Subtle Live Track & Transition Activity Pills */}
          {hasTimelineContent &&
            (activeTransitionLabel || activeOverlaysNow.length > 0 || activeA1Now || activeA2Now) && (
              <div className="program-track-pills" aria-hidden="true">
                {activeTransitionLabel && (
                  <span className="preview-pill is-transition">
                    <Sparkles size={10} />
                    <span>TR: {activeTransitionLabel}</span>
                  </span>
                )}
                {activeOverlaysNow.length > 0 && (
                  <span className="preview-pill is-v2">
                    <Layers size={10} />
                    <span>V2: {activeOverlaysNow[activeOverlaysNow.length - 1].title}</span>
                  </span>
                )}
                {activeA1Now && (
                  <span className="preview-pill is-a1">
                    <AudioLines size={10} />
                    <span>A1: {activeA1Now.title}</span>
                  </span>
                )}
                {activeA2Now && (
                  <span className="preview-pill is-a2">
                    <Music size={10} />
                    <span>A2: {activeA2Now.title}</span>
                  </span>
                )}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
