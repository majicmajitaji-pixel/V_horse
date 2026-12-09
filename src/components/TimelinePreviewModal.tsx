import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Film, Music, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { TimelineClip } from '../types';

interface TimelinePreviewModalProps {
  clips: TimelineClip[];
  mode: 'single' | 'all';
  bgmFile: File | null;
  bgmVolume: number; // 0..100
  onClose: () => void;
}

function formatSec(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export function TimelinePreviewModal({
  clips,
  mode,
  bgmFile,
  bgmVolume,
  onClose,
}: TimelinePreviewModalProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isFinished, setIsFinished] = useState(false);
  const [clipElapsed, setClipElapsed] = useState(0);
  const [playNonce, setPlayNonce] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgmRef = useRef<HTMLAudioElement | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Build Object URLs for clips and BGM
  const clipUrls = useMemo(() => clips.map((c) => URL.createObjectURL(c.blob)), [clips]);
  const bgmUrl = useMemo(
    () => (mode === 'all' && bgmFile ? URL.createObjectURL(bgmFile) : null),
    [mode, bgmFile],
  );

  useEffect(() => {
    return () => {
      const urlsToRevoke = [...clipUrls];
      window.setTimeout(() => {
        urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
      }, 150);
    };
  }, [clipUrls]);

  useEffect(() => {
    return () => {
      if (bgmUrl) {
        const urlToRevoke = bgmUrl;
        window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 150);
      }
    };
  }, [bgmUrl]);

  // Precompute trimmed spans
  const spans = useMemo(
    () =>
      clips.map((c) => {
        const start = Math.max(0, Math.min(c.trimStart, Math.max(0, c.duration - 0.1)));
        const end = Math.max(start + 0.1, Math.min(c.trimEnd, c.duration));
        return { start, end, length: end - start };
      }),
    [clips],
  );

  const totalDuration = useMemo(() => spans.reduce((sum, s) => sum + s.length, 0), [spans]);

  const elapsedBeforeCurrent = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < currentIndex && i < spans.length; i += 1) {
      sum += spans[i].length;
    }
    return sum;
  }, [currentIndex, spans]);

  const activeClip = clips[currentIndex] ?? null;
  const activeSpan = spans[currentIndex] ?? { start: 0, end: 0, length: 0 };
  const activeUrl = clipUrls[currentIndex] ?? '';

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

  // Sync BGM volume & playback state
  useEffect(() => {
    const bgm = bgmRef.current;
    if (!bgm) return;
    bgm.volume = Math.max(0, Math.min(1, bgmVolume / 100));
    if (isPlaying && !isFinished) {
      void bgm.play().catch(() => {});
    } else {
      bgm.pause();
    }
  }, [isPlaying, isFinished, bgmVolume, bgmUrl]);

  const advanceOrFinish = useCallback(() => {
    if (currentIndex + 1 < clips.length) {
      setClipElapsed(0);
      setCurrentIndex((prev) => prev + 1);
    } else {
      setClipElapsed(activeSpan.length);
      setIsPlaying(false);
      setIsFinished(true);
      if (videoRef.current) videoRef.current.pause();
      if (bgmRef.current) bgmRef.current.pause();
    }
  }, [currentIndex, clips.length, activeSpan.length]);

  // Load current clip and seek to trimStart
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeUrl) return;

    let cancelled = false;
    let rafId: number | null = null;

    const handleLoadedMetadata = () => {
      if (cancelled) return;
      const targetStart =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(activeSpan.start, Math.max(0, video.duration - 0.05))
          : activeSpan.start;
      video.currentTime = targetStart;
    };

    const handleSeeked = () => {
      if (cancelled) return;
      if (isPlayingRef.current) {
        void video.play().catch(() => {
          setIsPlaying(false);
        });
      }
    };

    const handleEnded = () => {
      if (cancelled) return;
      advanceOrFinish();
    };

    const tick = () => {
      if (cancelled) return;
      if (!video.paused && !video.ended) {
        const rel = Math.max(0, video.currentTime - activeSpan.start);
        setClipElapsed(Math.min(activeSpan.length, rel));
        if (video.currentTime >= activeSpan.end - 0.03) {
          video.pause();
          advanceOrFinish();
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('seeked', handleSeeked);
    video.addEventListener('ended', handleEnded);

    video.src = activeUrl;
    video.load();
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('seeked', handleSeeked);
      video.removeEventListener('ended', handleEnded);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [activeUrl, activeSpan.start, activeSpan.end, activeSpan.length, advanceOrFinish, playNonce]);

  const handleTogglePlay = () => {
    const video = videoRef.current;
    if (!video) return;

    if (isFinished) {
      setIsFinished(false);
      setClipElapsed(0);
      setCurrentIndex(0);
      setIsPlaying(true);
      setPlayNonce((n) => n + 1);
      if (bgmRef.current) {
        bgmRef.current.currentTime = 0;
        void bgmRef.current.play().catch(() => {});
      }
      return;
    }

    if (isPlaying) {
      video.pause();
      setIsPlaying(false);
    } else {
      setIsPlaying(true);
      void video.play().catch(() => {
        setIsPlaying(false);
      });
    }
  };

  const handleRestart = () => {
    setIsFinished(false);
    setClipElapsed(0);
    setCurrentIndex(0);
    setIsPlaying(true);
    setPlayNonce((n) => n + 1);
    if (bgmRef.current) {
      bgmRef.current.currentTime = 0;
      void bgmRef.current.play().catch(() => {});
    }
  };

  const handleJumpClip = (idx: number) => {
    setIsFinished(false);
    setClipElapsed(0);
    setCurrentIndex(idx);
    setIsPlaying(true);
    setPlayNonce((n) => n + 1);
  };

  const overallElapsed = Math.min(totalDuration, elapsedBeforeCurrent + clipElapsed);
  const progressPct = totalDuration > 0 ? Math.min(100, (overallElapsed / totalDuration) * 100) : 0;

  return (
    <div
      className="preview-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'all' ? '通しプレビュー' : 'クリッププレビュー'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="preview-modal">
        <div className="preview-modal-header">
          <div className="preview-modal-title">
            <Film size={16} />
            <h3>{mode === 'all' ? '通しプレビュー' : '個別プレビュー'}</h3>
            {activeClip && (
              <span className="preview-cut-badge">
                {currentIndex + 1} / {clips.length}：{activeClip.title}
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
          <video ref={videoRef} className="preview-video-el" playsInline />
          {bgmUrl && <audio ref={bgmRef} src={bgmUrl} loop />}
          {mode === 'all' && bgmFile && (
            <div className="preview-bgm-pill">
              <Music size={12} />
              <span>
                BGM: {bgmFile.name} ({bgmVolume}%)
              </span>
            </div>
          )}
        </div>

        <div className="preview-controls">
          <div className="preview-progress-row">
            <span className="mono-val">{formatSec(overallElapsed)}</span>
            <div className="preview-progress-track">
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

          {mode === 'all' && clips.length > 1 && (
            <div className="preview-cut-pills" aria-label="カット切り替え">
              {clips.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  className={`preview-cut-pill ${idx === currentIndex ? 'is-active' : ''}`}
                  onClick={() => handleJumpClip(idx)}
                >
                  <span className="mono-val">{idx + 1}.</span>
                  <span>{c.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
