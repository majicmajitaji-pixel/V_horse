import { useV1Audio } from '../hooks/useV1Audio';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { AudioLines, Film, Layers, Music, Pause, Play, RotateCcw, X } from 'lucide-react';
import type {
  AudioTrackClip,
  OverlayClip,
  TimelineClip,
  TrackMixerState,
} from '../types';
import { applyAudioFadeEnvelope } from '../utils/timelineEffects';

interface TimelinePreviewModalProps {
  clips: TimelineClip[];
  overlayClips: OverlayClip[];
  a1Clips: AudioTrackClip[];
  a2Clips: AudioTrackClip[];
  mixer: TrackMixerState;
  mode: 'single' | 'all';
  onClose: () => void;
}

function formatSec(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

interface DecodedAudioEntry {
  clip: AudioTrackClip;
  buffer: AudioBuffer;
  start: number;
  trimStart: number;
  span: number;
}

export function TimelinePreviewModal({
  clips,
  overlayClips,
  a1Clips,
  a2Clips,
  mixer,
  mode,
  onClose,
}: TimelinePreviewModalProps) {
  const [currentSec, setCurrentSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isFinished, setIsFinished] = useState(false);

  const [seekId, markSeek] = useState(0);
  const audio = useV1Audio(clips, isPlaying && !isFinished, currentSec, seekId,
    mode === 'single' ? 1 : mixer.v1Muted ? 0 : Math.min(1, mixer.v1Volume / 100));
  const currentSecRef = useRef(0);
  const isPlayingRef = useRef(true);
  isPlayingRef.current = isPlaying;

  const v1VideoRef = useRef<HTMLVideoElement | null>(null);
  const v2VideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const loadedV1IndexRef = useRef<number>(-1);

  // Web Audio playback engine for sample-accurate A1 + A2 sync
  const audioCtxRef = useRef<AudioContext | null>(null);
  const decodedAudioRef = useRef<DecodedAudioEntry[]>([]);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const [audioReadyTick, setAudioReadyTick] = useState(0);

  // Precompute V1 sequential timeline spans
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

  const activeOverlays = useMemo(() => (mode === 'all' ? overlayClips : []), [mode, overlayClips]);
  const activeA1 = useMemo(() => (mode === 'all' ? a1Clips : []), [mode, a1Clips]);
  const activeA2 = useMemo(() => (mode === 'all' ? a2Clips : []), [mode, a2Clips]);

  const totalDuration = useMemo(() => {
    const v1End = v1Spans.length > 0 ? v1Spans[v1Spans.length - 1].timelineEnd : 0;
    if (mode === 'single') return v1End;
    const v2End = activeOverlays.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    const a1End = activeA1.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    const a2End = activeA2.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    return Math.max(v1End, v2End, a1End, a2End);
  }, [v1Spans, mode, activeOverlays, activeA1, activeA2]);

  // Object URLs for V1 & V2 media
  const v1Urls = useMemo(() => clips.map((c) => URL.createObjectURL(c.blob)), [clips]);
  const v2UrlMap = useMemo(() => {
    const map = new Map<string, string>();
    activeOverlays.forEach((ov) => {
      map.set(ov.id, URL.createObjectURL(ov.blob));
    });
    return map;
  }, [activeOverlays]);

  useEffect(() => {
    return () => {
      const urls = [...v1Urls];
      window.setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000);
    };
  }, [v1Urls]);

  useEffect(() => {
    return () => {
      const urls = Array.from(v2UrlMap.values());
      window.setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000);
    };
  }, [v2UrlMap]);

  // Pre-decode all A1 & A2 audio clips for tight Web Audio synchronization
  useEffect(() => {
    if (mode !== 'all' || (activeA1.length === 0 && activeA2.length === 0)) {
      decodedAudioRef.current = [];
      return;
    }

    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;

    let cancelled = false;
    const ctx = new AudioContextCtor();
    audioCtxRef.current = ctx;

    const allAudio = [...activeA1, ...activeA2];
    void (async () => {
      const entries: DecodedAudioEntry[] = [];
      for (const clip of allAudio) {
        if (cancelled) break;
        try {
          const arr = await clip.blob.arrayBuffer();
          const buffer = await ctx.decodeAudioData(arr.slice(0));
          const trimStart = Math.max(0, Math.min(clip.trimStart, Math.max(0, buffer.duration - 0.05)));
          const trimEnd = Math.max(trimStart + 0.05, Math.min(clip.trimEnd, buffer.duration));
          entries.push({
            clip,
            buffer,
            start: Math.max(0, clip.startTime),
            trimStart,
            span: trimEnd - trimStart,
          });
        } catch {
          // Skip undecodable clip
        }
      }
      if (!cancelled) {
        decodedAudioRef.current = entries;
        setAudioReadyTick((t) => t + 1);
      }
    })();

    return () => {
      cancelled = true;
      activeSourcesRef.current.forEach((s) => {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // ignore
        }
      });
      activeSourcesRef.current = [];
      decodedAudioRef.current = [];
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
      audioCtxRef.current = null;
    };
  }, [mode, activeA1, activeA2]);

  const stopScheduledAudio = useCallback(() => {
    activeSourcesRef.current.forEach((s) => {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
  }, []);

  const scheduleAudioFrom = useCallback(
    (fromSec: number) => {
      stopScheduledAudio();
      const ctx = audioCtxRef.current;
      if (!ctx || decodedAudioRef.current.length === 0) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      for (const entry of decodedAudioRef.current) {
        const isA1 = entry.clip.track === 'a1';
        const trackMuted = isA1 ? mixer.a1Muted : mixer.a2Muted;
        const trackVol = isA1 ? mixer.a1Volume : mixer.a2Volume;
        if (trackMuted || trackVol <= 0) continue;

        const clipEnd = entry.start + entry.span;
        if (clipEnd <= fromSec + 0.02) continue;

        const gainValue = Math.max(0, Math.min(2.5, (trackVol / 100) * (entry.clip.volume / 100)));
        if (gainValue <= 0) continue;

        const src = ctx.createBufferSource();
        src.buffer = entry.buffer;
        const g = ctx.createGain();
        src.connect(g);
        g.connect(ctx.destination);

        if (fromSec <= entry.start) {
          const delay = entry.start - fromSec;
          applyAudioFadeEnvelope(
            g.gain,
            gainValue,
            now + delay,
            0,
            entry.span,
            entry.clip.fadeInSec ?? 0,
            entry.clip.fadeOutSec ?? 0,
          );
          src.start(now + delay, entry.trimStart, entry.span);
        } else {
          const passed = fromSec - entry.start;
          const remaining = entry.span - passed;
          if (remaining > 0.03) {
            applyAudioFadeEnvelope(
              g.gain,
              gainValue,
              now,
              passed,
              entry.span,
              entry.clip.fadeInSec ?? 0,
              entry.clip.fadeOutSec ?? 0,
            );
            src.start(now, entry.trimStart + passed, remaining);
          }
        }
        activeSourcesRef.current.push(src);
      }
    },
    [stopScheduledAudio, mixer.a1Muted, mixer.a1Volume, mixer.a2Muted, mixer.a2Volume],
  );

  // Sync V1 and V2 <video> elements to timeline time
  const syncVideosToTime = useCallback(
    (sec: number, playing: boolean, forceSeek = false) => {
      // 1. V1 main video
      const v1El = v1VideoRef.current;
      if (v1El) {
        const span = v1Spans.find((s) => sec >= s.timelineStart && sec < s.timelineEnd);
        if (!span) {
          if (!v1El.paused) v1El.pause();
        } else {
          const targetVideoTime = span.start + (sec - span.timelineStart);
          v1El.muted = Boolean(audio?.has(span.clip.id)) || (mode === 'all' && mixer.v1Muted);
          v1El.volume =
            mode === 'all'
              ? Math.max(0, Math.min(1, mixer.v1Volume / 100))
              : 1;

          if (loadedV1IndexRef.current !== span.index) {
            loadedV1IndexRef.current = span.index;
            const url = v1Urls[span.index];
            v1El.src = url;
            const onMeta = () => {
              v1El.removeEventListener('loadedmetadata', onMeta);
              try {
                v1El.currentTime = Math.min(
                  targetVideoTime,
                  Math.max(0, (v1El.duration || targetVideoTime) - 0.05),
                );
              } catch {
                // ignore
              }
              if (isPlayingRef.current) {
                void v1El.play().catch(() => {});
              }
            };
            v1El.addEventListener('loadedmetadata', onMeta);
            v1El.load();
          } else {
            if (forceSeek || Math.abs(v1El.currentTime - targetVideoTime) > 0.25) {
              try {
                v1El.currentTime = Math.min(
                  targetVideoTime,
                  Math.max(0, (v1El.duration || targetVideoTime) - 0.05),
                );
              } catch {
                // ignore
              }
            }
            if (playing && v1El.paused && v1El.readyState >= 2) {
              void v1El.play().catch(() => {});
            } else if (!playing && !v1El.paused) {
              v1El.pause();
            }
          }
        }
      }

      // 2. V2 overlay videos
      activeOverlays.forEach((ov) => {
        if (ov.mediaType !== 'video') return;
        const vid = v2VideoRefs.current.get(ov.id);
        if (!vid) return;
        const ovSpan = Math.max(0.2, ov.trimEnd - ov.trimStart);
        const isActive = mixer.v2Visible && sec >= ov.startTime && sec <= ov.startTime + ovSpan;
        if (!isActive) {
          if (!vid.paused) vid.pause();
          return;
        }
        const targetT = ov.trimStart + (sec - ov.startTime);
        if (forceSeek || Math.abs(vid.currentTime - targetT) > 0.25) {
          try {
            vid.currentTime = Math.min(targetT, Math.max(0, (vid.duration || targetT) - 0.05));
          } catch {
            // ignore
          }
        }
        if (playing && vid.paused && vid.readyState >= 2) {
          void vid.play().catch(() => {});
        } else if (!playing && !vid.paused) {
          vid.pause();
        }
      });
    },
    [audio, v1Spans, v1Urls, mode, mixer.v1Muted, mixer.v1Volume, mixer.v2Visible, activeOverlays],
  );

  // Reschedule audio once decoded buffers finish loading
  useEffect(() => {
    if (isPlaying && !isFinished && audioReadyTick > 0) {
      scheduleAudioFrom(currentSecRef.current);
    }
  }, [audioReadyTick, isPlaying, isFinished, scheduleAudioFrom]);

  // Master RAF clock loop
  useEffect(() => {
    if (!isPlaying || isFinished || totalDuration <= 0) {
      stopScheduledAudio();
      syncVideosToTime(currentSecRef.current, false, false);
      return;
    }

    scheduleAudioFrom(currentSecRef.current);
    syncVideosToTime(currentSecRef.current, true, true);

    const origin = performance.now() - currentSecRef.current * 1000;
    let rafId = 0;

    const tick = () => {
      const next = (performance.now() - origin) / 1000;

      if (next >= totalDuration) {
        currentSecRef.current = totalDuration;
        setCurrentSec(totalDuration);
        setIsPlaying(false);
        setIsFinished(true);
        stopScheduledAudio();
        syncVideosToTime(totalDuration, false, false);
        return;
      }

      currentSecRef.current = next;
      setCurrentSec(next);
      syncVideosToTime(next, true, false);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      stopScheduledAudio();
    };
  }, [seekId, isPlaying, isFinished, totalDuration, scheduleAudioFrom, stopScheduledAudio, syncVideosToTime]);

  // Close on Escape
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const seekTo = useCallback(
    (targetSec: number, autoPlay = true) => {
      const clamped = Math.max(0, Math.min(totalDuration, targetSec));
      markSeek(id => id + 1);
      currentSecRef.current = clamped;
      setCurrentSec(clamped);
      setIsFinished(false);
      syncVideosToTime(clamped, autoPlay, true);
      if (autoPlay) {
        setIsPlaying(true);

      } else {
        setIsPlaying(false);
        stopScheduledAudio();
      }
    },
    [totalDuration, syncVideosToTime, scheduleAudioFrom, stopScheduledAudio],
  );

  const handleTogglePlay = () => {
    if (isFinished || currentSecRef.current >= totalDuration - 0.05) {
      seekTo(0, true);
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleRestart = () => {
    seekTo(0, true);
  };

  const handleProgressClick = (ev: MouseEvent<HTMLDivElement>) => {
    if (totalDuration <= 0) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    seekTo(ratio * totalDuration, isPlaying);
  };

  const activeV1Span = useMemo(
    () => v1Spans.find((s) => currentSec >= s.timelineStart && currentSec <= s.timelineEnd) ?? null,
    [v1Spans, currentSec],
  );

  const visibleOverlaysNow = useMemo(
    () =>
      mixer.v2Visible
        ? activeOverlays.filter((ov) => {
            const span = Math.max(0.2, ov.trimEnd - ov.trimStart);
            return currentSec >= ov.startTime && currentSec <= ov.startTime + span;
          })
        : [],
    [mixer.v2Visible, activeOverlays, currentSec],
  );

  const playingA1Now = useMemo(
    () =>
      !mixer.a1Muted
        ? activeA1.find((c) => {
            const span = Math.max(0.2, c.trimEnd - c.trimStart);
            return currentSec >= c.startTime && currentSec <= c.startTime + span;
          }) ?? null
        : null,
    [mixer.a1Muted, activeA1, currentSec],
  );

  const playingA2Now = useMemo(
    () =>
      !mixer.a2Muted
        ? activeA2.find((c) => {
            const span = Math.max(0.2, c.trimEnd - c.trimStart);
            return currentSec >= c.startTime && currentSec <= c.startTime + span;
          }) ?? null
        : null,
    [mixer.a2Muted, activeA2, currentSec],
  );

  const progressPct = totalDuration > 0 ? Math.min(100, (currentSec / totalDuration) * 100) : 0;

  return (
    <div
      className="preview-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'all' ? '4トラック通しプレビュー' : 'クリッププレビュー'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="preview-modal">
        <div className="preview-modal-header">
          <div className="preview-modal-title">
            <Film size={16} />
            <h3>{mode === 'all' ? '4トラック通しプレビュー' : '個別プレビュー'}</h3>
            {activeV1Span && (
              <span className="preview-cut-badge">
                V1 {activeV1Span.index + 1}/{v1Spans.length}：{activeV1Span.clip.title}
              </span>
            )}
          </div>
          <button
            id="btn-preview-close"
            type="button"
            className="btn-icon-subtle"
            onClick={onClose}
            aria-label="プレビューを閉じる"
          >
            <X size={16} />
          </button>
        </div>

        <div className="preview-video-stage">
          {/* V1 Video Layer */}
          <video
            ref={v1VideoRef}
            className="preview-video-el"
            style={{
              opacity: (mode === 'single' || mixer.v1Visible) && activeV1Span ? 1 : 0,
            }}
            playsInline
          />

          {/* V2 Overlay Layers */}
          {activeOverlays.map((ov) => {
            const url = v2UrlMap.get(ov.id);
            if (!url) return null;
            const span = Math.max(0.2, ov.trimEnd - ov.trimStart);
            const isActive =
              mixer.v2Visible && currentSec >= ov.startTime && currentSec <= ov.startTime + span;
            if (ov.mediaType === 'image') {
              if (!isActive) return null;
              return (
                <img
                  key={ov.id}
                  src={url}
                  alt={ov.title}
                  className="preview-v2-overlay"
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
                className="preview-v2-overlay"
                style={{
                  objectFit: ov.fit,
                  opacity: isActive ? ov.opacity : 0,
                }}
              />
            );
          })}

          {/* Live Track Activity Pills */}
          {mode === 'all' && (
            <div className="preview-track-pills">
              {visibleOverlaysNow.length > 0 && (
                <div className="preview-pill is-v2">
                  <Layers size={11} />
                  <span>V2: {visibleOverlaysNow[visibleOverlaysNow.length - 1].title}</span>
                </div>
              )}
              {playingA1Now && (
                <div className="preview-pill is-a1">
                  <AudioLines size={11} />
                  <span>A1: {playingA1Now.title}</span>
                </div>
              )}
              {playingA2Now && (
                <div className="preview-pill is-a2">
                  <Music size={11} />
                  <span>
                    A2: {playingA2Now.title} ({mixer.a2Volume}%)
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="preview-controls">
          <div className="preview-progress-row">
            <span className="mono-val">{formatSec(currentSec)}</span>
            <div
              className="preview-progress-track is-clickable"
              onClick={handleProgressClick}
              title="クリックして任意の位置へシーク"
            >
              <div className="preview-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="mono-val">{formatSec(totalDuration)}</span>
          </div>

          <div className="preview-action-row">
            <button
              id="btn-preview-play-pause"
              type="button"
              className="btn-primary"
              onClick={handleTogglePlay}
            >
              {isPlaying ? <Pause size={15} /> : <Play size={15} />}
              <span>{isFinished ? 'もう一度再生' : isPlaying ? '一時停止' : '再生'}</span>
            </button>
            <button
              id="btn-preview-restart"
              type="button"
              className="btn-secondary"
              onClick={handleRestart}
            >
              <RotateCcw size={14} />
              <span>最初から</span>
            </button>
          </div>

          {mode === 'all' && v1Spans.length > 1 && (
            <div className="preview-cut-pills" aria-label="V1カット切り替え">
              {v1Spans.map((s) => (
                <button
                  key={s.clip.id}
                  type="button"
                  className={`preview-cut-pill ${activeV1Span?.index === s.index ? 'is-active' : ''}`}
                  onClick={() => seekTo(s.timelineStart, true)}
                >
                  <span className="mono-val">{s.index + 1}.</span>
                  <span>{s.clip.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
