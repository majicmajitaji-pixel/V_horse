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
} from 'lucide-react';
import type {
  AspectRatio,
  AudioTrackClip,
  OverlayClip,
  TimelineClip,
  TrackMixerState,
} from '../types';

interface ProgramMonitorProps {
  aspectRatio: AspectRatio;
  clips: TimelineClip[];
  overlayClips: OverlayClip[];
  a1Clips: AudioTrackClip[];
  a2Clips: AudioTrackClip[];
  mixer: TrackMixerState;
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

export function ProgramMonitor({
  aspectRatio,
  clips,
  overlayClips,
  a1Clips,
  a2Clips,
  mixer,
  playheadSec,
  totalDuration,
  isPlaying,
  onTogglePlay,
  onRestart,
  isHiddenInSingleMode = false,
}: ProgramMonitorProps) {
  const [showSafeFrame, setShowSafeFrame] = useState(false);

  const v1VideoRef = useRef<HTMLVideoElement | null>(null);
  const v2VideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const loadedV1KeyRef = useRef<string | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Precompute V1 sequential spans (identical to TimelineEditor & videoExporter)
  const v1Spans = useMemo(() => {
    let cursor = 0;
    return clips.map((clip, index) => {
      const start = Math.max(0, Math.min(clip.trimStart, Math.max(0, clip.duration - 0.1)));
      const end = Math.max(start + 0.1, Math.min(clip.trimEnd, clip.duration));
      const span = end - start;
      const timelineStart = cursor;
      const timelineEnd = cursor + span;
      cursor = timelineEnd;
      return { clip, index, start, end, span, timelineStart, timelineEnd };
    });
  }, [clips]);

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

  // Active V1 span at current playhead (hold last frame cleanly at exact V1 end)
  const activeV1Span = useMemo(() => {
    if (v1Spans.length === 0) return null;
    const hit = v1Spans.find(
      (s) => playheadSec >= s.timelineStart && playheadSec < s.timelineEnd,
    );
    if (hit) return hit;
    const last = v1Spans[v1Spans.length - 1];
    if (Math.abs(playheadSec - last.timelineEnd) <= 0.08) {
      return last;
    }
    return null;
  }, [v1Spans, playheadSec]);

  // Sync V1 <video> element for both instant scrubbing and real-time playback
  useEffect(() => {
    const video = v1VideoRef.current;
    if (!video) return;

    if (!activeV1Span || !mixer.v1Visible) {
      if (!video.paused) video.pause();
      if (!activeV1Span && loadedV1KeyRef.current !== null && clips.length === 0) {
        loadedV1KeyRef.current = null;
        video.removeAttribute('src');
        video.load();
      }
      return;
    }

    const url = v1UrlMap.get(activeV1Span.clip.id);
    if (!url) return;

    const rawOffset = Math.max(
      0,
      Math.min(activeV1Span.span, playheadSec - activeV1Span.timelineStart),
    );
    const targetVideoTime = Math.min(activeV1Span.end - 0.02, activeV1Span.start + rawOffset);

    video.muted = !isPlaying || mixer.v1Muted;
    video.volume = Math.max(0, Math.min(1, mixer.v1Volume / 100));

    const clipKey = `${activeV1Span.clip.id}:${url}`;
    if (loadedV1KeyRef.current !== clipKey) {
      loadedV1KeyRef.current = clipKey;
      const seekAndMaybePlay = () => {
        video.removeEventListener('loadedmetadata', seekAndMaybePlay);
        try {
          const maxDur =
            Number.isFinite(video.duration) && video.duration > 0
              ? Math.max(0, video.duration - 0.03)
              : targetVideoTime;
          video.currentTime = Math.max(0, Math.min(targetVideoTime, maxDur));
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
      const drift = Math.abs(video.currentTime - targetVideoTime);
      const maxDur =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(0, video.duration - 0.03)
          : targetVideoTime;
      const clampedTarget = Math.max(0, Math.min(targetVideoTime, maxDur));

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
  }, [
    activeV1Span,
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

  const hasTimelineContent = totalDuration > 0;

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
          {/* V1 Main Video Layer */}
          <video
            ref={v1VideoRef}
            className="program-v1-video"
            style={{
              opacity: hasTimelineContent && mixer.v1Visible && activeV1Span ? 1 : 0,
            }}
            playsInline
            preload="auto"
          />

          {/* V2 Overlay Image / Video Layers */}
          {hasTimelineContent &&
            overlayClips.map((ov) => {
              const url = v2UrlMap.get(ov.id);
              if (!url) return null;
              const span = Math.max(0.2, ov.trimEnd - ov.trimStart);
              const isActive =
                mixer.v2Visible && playheadSec >= ov.startTime && playheadSec <= ov.startTime + span;
              if (ov.mediaType === 'image') {
                if (!isActive) return null;
                return (
                  <img
                    key={ov.id}
                    src={url}
                    alt={ov.title}
                    className="program-v2-overlay"
                    style={{
                      objectFit: ov.fit,
                      opacity: ov.opacity,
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
                    opacity: isActive ? ov.opacity : 0,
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

          {/* Subtle Live Track Activity Pills */}
          {hasTimelineContent && (activeOverlaysNow.length > 0 || activeA1Now || activeA2Now) && (
            <div className="program-track-pills" aria-hidden="true">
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
