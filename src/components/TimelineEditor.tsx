import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TimelineClip } from '../types';

interface TimelineEditorProps {
  clips: TimelineClip[];
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  onRenameClip: (id: string, title: string) => void;
  onUpdateClipTrim: (id: string, trimStart: number, trimEnd: number) => void;
  onSplitClip: (id: string, splitTimeInClip: number) => void;
  onMoveClip: (fromIndex: number, toIndex: number) => void;
  onDuplicateClip: (id: string) => void;
  onDeleteClip: (id: string) => void;
  onClearAllClips: () => void;
  onPreviewSingle: (id: string) => void;
  onPreviewAll: () => void;
  // Stage clip recording controls
  isVideoRecordSupported: boolean;
  isRecordingVideo: boolean;
  recordedElapsedSec: number;
  onStartClipRecording: () => void;
  onStopClipRecording: () => void;
  // BGM controls
  bgmFile: File | null;
  bgmVolume: number;
  isBgmMuted: boolean;
  onBgmFileChange: (file: File | null) => void;
  onBgmVolumeChange: (volume: number) => void;
  onToggleBgmMuted: () => void;
  // Merged export controls
  isExporting: boolean;
  exportProgress: number;
  exportStatus: string;
  exportError: string | null;
  mergedVideoUrl: string | null;
  mergedVideoExt: string;
  onExportMerged: () => void;
  onCancelExport: () => void;
  // Layout & shortcut guards
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  isMobileVisible: boolean;
  shortcutsEnabled: boolean;
}

function formatRecTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSec = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSec) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${tenths}`;
}

function formatRulerTick(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const WAVEFORM_BARS = [
  34, 58, 72, 46, 85, 62, 40, 76, 92, 54, 68, 44, 80, 52, 64, 88, 48, 70, 38, 82, 60, 74, 42, 66,
  90, 50, 58, 78, 46, 62, 84, 56,
];

export function TimelineEditor({
  clips,
  selectedClipId,
  onSelectClip,
  onRenameClip,
  onUpdateClipTrim,
  onSplitClip,
  onMoveClip,
  onDuplicateClip,
  onDeleteClip,
  onClearAllClips,
  onPreviewSingle,
  onPreviewAll,
  isVideoRecordSupported,
  isRecordingVideo,
  recordedElapsedSec,
  onStartClipRecording,
  onStopClipRecording,
  bgmFile,
  bgmVolume,
  isBgmMuted,
  onBgmFileChange,
  onBgmVolumeChange,
  onToggleBgmMuted,
  isExporting,
  exportProgress,
  exportStatus,
  exportError,
  mergedVideoUrl,
  mergedVideoExt,
  onExportMerged,
  onCancelExport,
  isCollapsed,
  onToggleCollapsed,
  isMobileVisible,
  shortcutsEnabled,
}: TimelineEditorProps) {
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const lanesScrollRef = useRef<HTMLDivElement | null>(null);
  const lanesContentRef = useRef<HTMLDivElement | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);

  const [pxPerSec, setPxPerSec] = useState<number>(88);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isV1Visible, setIsV1Visible] = useState<boolean>(true);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);

  const trimDragRef = useRef<{
    clipId: string;
    edge: 'left' | 'right';
    startX: number;
    origTrimStart: number;
    origTrimEnd: number;
    duration: number;
  } | null>(null);

  // Compute sequential clip timeline spans
  const clipLayouts = useMemo(() => {
    let cursor = 0;
    return clips.map((clip, index) => {
      const span = Math.max(0.2, Number((clip.trimEnd - clip.trimStart).toFixed(2)));
      const startSec = cursor;
      const endSec = cursor + span;
      cursor = endSec;
      return { clip, index, startSec, endSec, span };
    });
  }, [clips]);

  const totalDuration = useMemo(
    () => (clipLayouts.length > 0 ? clipLayouts[clipLayouts.length - 1].endSec : 0),
    [clipLayouts],
  );

  // Clamp playhead when clips shrink or clear
  useEffect(() => {
    setPlayheadSec((prev) => {
      if (totalDuration <= 0) return 0;
      return Math.min(prev, totalDuration);
    });
    if (totalDuration <= 0) setIsPlaying(false);
  }, [totalDuration]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => {
    if (clips.length === 0) setConfirmClear(false);
  }, [clips.length]);

  const selectedLayout = useMemo(
    () => clipLayouts.find((l) => l.clip.id === selectedClipId) ?? clipLayouts[0] ?? null,
    [clipLayouts, selectedClipId],
  );
  const selectedClip = selectedLayout?.clip ?? null;

  // Clip directly under playhead that can be razor-split (>= 0.2s from either edge)
  const splittableTarget = useMemo(() => {
    for (const item of clipLayouts) {
      const offsetInSpan = playheadSec - item.startSec;
      if (offsetInSpan >= 0.2 && item.span - offsetInSpan >= 0.2) {
        return {
          clip: item.clip,
          splitTimeInClip: Number((item.clip.trimStart + offsetInSpan).toFixed(1)),
        };
      }
    }
    return null;
  }, [clipLayouts, playheadSec]);

  // BGM preview audio URL synced with timeline Play / Pause
  const bgmPreviewUrl = useMemo(() => (bgmFile ? URL.createObjectURL(bgmFile) : null), [bgmFile]);
  useEffect(() => {
    return () => {
      if (bgmPreviewUrl) {
        const toRevoke = bgmPreviewUrl;
        window.setTimeout(() => URL.revokeObjectURL(toRevoke), 150);
      }
    };
  }, [bgmPreviewUrl]);

  useEffect(() => {
    const audio = bgmAudioRef.current;
    if (!audio) return;
    audio.volume = isBgmMuted ? 0 : Math.max(0, Math.min(1, bgmVolume / 100));
    if (isPlaying && bgmPreviewUrl && totalDuration > 0) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [isPlaying, isBgmMuted, bgmVolume, bgmPreviewUrl, totalDuration]);

  // Playhead real-time playback RAF loop
  useEffect(() => {
    if (!isPlaying || totalDuration <= 0) return;
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setPlayheadSec((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setIsPlaying(false);
          return totalDuration;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration]);

  const handleTogglePlay = useCallback(() => {
    if (clips.length === 0 || totalDuration <= 0) return;
    setIsPlaying((prev) => {
      if (prev) return false;
      setPlayheadSec((cur) => {
        const startPos = cur >= totalDuration - 0.05 ? 0 : cur;
        if (bgmAudioRef.current) {
          try {
            bgmAudioRef.current.currentTime = startPos;
          } catch {
            // ignore
          }
        }
        return startPos;
      });
      return true;
    });
  }, [clips.length, totalDuration]);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!splittableTarget || isExporting) return;
    onSplitClip(splittableTarget.clip.id, splittableTarget.splitTimeInClip);
  }, [splittableTarget, isExporting, onSplitClip]);

  // Keyboard shortcuts: Space (Play/Pause) & Backspace/Delete (Delete selected clip)
  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable || ev.metaKey || ev.ctrlKey || ev.altKey) return;

      if (ev.code === 'Space' && clips.length > 0) {
        ev.preventDefault();
        handleTogglePlay();
      } else if (
        (ev.key === 'Delete' || ev.key === 'Backspace') &&
        selectedClip &&
        !isExporting
      ) {
        ev.preventDefault();
        onDeleteClip(selectedClip.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsEnabled, clips.length, selectedClip, isExporting, handleTogglePlay, onDeleteClip]);

  // Ruler Scrubbing
  const seekFromClientX = useCallback(
    (clientX: number) => {
      const contentEl = lanesContentRef.current;
      if (!contentEl) return;
      const rect = contentEl.getBoundingClientRect();
      const relX = Math.max(0, clientX - rect.left);
      const maxSec = Math.max(totalDuration, 0);
      const rawSec = relX / pxPerSec;
      const clamped = maxSec > 0 ? Math.min(maxSec, rawSec) : 0;
      const nextSec = Number(clamped.toFixed(1));
      setPlayheadSec(nextSec);

      // Select clip under playhead automatically while scrubbing
      const hit = clipLayouts.find((l) => nextSec >= l.startSec && nextSec <= l.endSec);
      if (hit) {
        onSelectClip(hit.clip.id);
      }
      if (bgmAudioRef.current) {
        try {
          bgmAudioRef.current.currentTime = nextSec;
        } catch {
          // ignore
        }
      }
    },
    [pxPerSec, totalDuration, clipLayouts, onSelectClip],
  );

  const handleRulerPointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    ev.preventDefault();
    setIsPlaying(false);
    setIsScrubbing(true);
    ev.currentTarget.setPointerCapture(ev.pointerId);
    seekFromClientX(ev.clientX);
  };

  const handleRulerPointerMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    seekFromClientX(ev.clientX);
  };

  const handleRulerPointerUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    setIsScrubbing(false);
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    }
  };

  // Edge Trim Dragging on V1 Clip Bars
  const handleTrimPointerDown = (
    ev: ReactPointerEvent<HTMLDivElement>,
    clip: TimelineClip,
    edge: 'left' | 'right',
  ) => {
    if (isExporting) return;
    ev.stopPropagation();
    ev.preventDefault();
    onSelectClip(clip.id);
    ev.currentTarget.setPointerCapture(ev.pointerId);
    trimDragRef.current = {
      clipId: clip.id,
      edge,
      startX: ev.clientX,
      origTrimStart: clip.trimStart,
      origTrimEnd: clip.trimEnd,
      duration: clip.duration,
    };
  };

  const handleTrimPointerMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const drag = trimDragRef.current;
    if (!drag) return;
    ev.stopPropagation();
    const deltaSec = (ev.clientX - drag.startX) / pxPerSec;
    if (drag.edge === 'left') {
      const nextStart = Math.max(
        0,
        Math.min(drag.origTrimEnd - 0.2, drag.origTrimStart + deltaSec),
      );
      onUpdateClipTrim(drag.clipId, Number(nextStart.toFixed(1)), drag.origTrimEnd);
    } else {
      const nextEnd = Math.min(
        drag.duration,
        Math.max(drag.origTrimStart + 0.2, drag.origTrimEnd + deltaSec),
      );
      onUpdateClipTrim(drag.clipId, drag.origTrimStart, Number(nextEnd.toFixed(1)));
    }
  };

  const handleTrimPointerUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!trimDragRef.current) return;
    ev.stopPropagation();
    trimDragRef.current = null;
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    }
  };

  const handleBgmInputChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0] ?? null;
    if (file) onBgmFileChange(file);
    ev.target.value = '';
  };

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    setIsPlaying(false);
    setPlayheadSec(0);
    onClearAllClips();
  };

  // Ruler ticks configuration
  const timelineHorizonSec = Math.max(15, Math.ceil(totalDuration + 4));
  const trackPixelWidth = Math.max(680, Math.round(timelineHorizonSec * pxPerSec));
  const majorStepSec = pxPerSec >= 130 ? 1 : pxPerSec >= 75 ? 2 : 5;
  const rulerTicks = useMemo(() => {
    const list: Array<{ sec: number; major: boolean }> = [];
    for (let s = 0; s <= timelineHorizonSec; s += 1) {
      list.push({ sec: s, major: s % majorStepSec === 0 });
    }
    return list;
  }, [timelineHorizonSec, majorStepSec]);

  const playheadLeftPx = Math.round(playheadSec * pxPerSec);

  return (
    <section
      id="timeline-editor-dock"
      className={`nle-dock ${isCollapsed ? 'is-collapsed' : ''} ${
        isMobileVisible ? 'is-mobile-active' : ''
      }`}
      aria-label="Premiere Pro風 タイムライン編集"
    >
      {bgmPreviewUrl && <audio ref={bgmAudioRef} src={bgmPreviewUrl} loop />}

      {/* 1. Premiere Pro Style Top NLE Toolbar */}
      <div className="nle-toolbar">
        <div className="nle-toolbar-left">
          <div className="nle-brand">
            <Film size={14} />
            <h2>タイムライン</h2>
          </div>

          <div id="timeline-stats-badge" className="nle-timecode-display" title="現在位置 / 合計尺">
            <span className="nle-tc-current">{formatTimecode(playheadSec)}</span>
            <span className="nle-tc-sep">/</span>
            <span className="nle-tc-total">{formatTimecode(totalDuration)}</span>
            <span className="nle-tc-cuts">({clips.length}カット)</span>
          </div>

          <div className="nle-tool-divider" />

          <button
            id="btn-timeline-play-toggle"
            type="button"
            className={`nle-icon-btn ${isPlaying ? 'is-active' : ''}`}
            onClick={handleTogglePlay}
            disabled={clips.length === 0 || isExporting}
            title="再生 / 一時停止 (Space)"
            aria-label={isPlaying ? '一時停止' : '再生'}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
          </button>

          <button
            id="btn-timeline-split"
            type="button"
            className="nle-tool-btn"
            onClick={handleSplitAtPlayhead}
            disabled={!splittableTarget || isExporting}
            title="再生ヘッドの位置でクリップを2つに分割（レーザーツール）"
          >
            <Scissors size={13} />
            <span>分割</span>
          </button>

          <button
            id="btn-timeline-duplicate"
            type="button"
            className="nle-icon-btn"
            onClick={() => selectedClip && onDuplicateClip(selectedClip.id)}
            disabled={!selectedClip || isExporting}
            title="選択クリップを複製"
            aria-label="選択クリップを複製"
          >
            <Copy size={13} />
          </button>

          <button
            id="btn-timeline-delete"
            type="button"
            className="nle-icon-btn is-danger"
            onClick={() => selectedClip && onDeleteClip(selectedClip.id)}
            disabled={!selectedClip || isExporting}
            title="選択クリップを削除 (Delete / Backspace)"
            aria-label="選択クリップを削除"
          >
            <Trash2 size={13} />
          </button>

          <button
            id="btn-timeline-clip-rec"
            type="button"
            className={`btn-timeline-rec ${isRecordingVideo ? 'is-recording' : ''}`}
            onClick={isRecordingVideo ? onStopClipRecording : onStartClipRecording}
            disabled={(!isVideoRecordSupported && !isRecordingVideo) || isExporting}
          >
            {isRecordingVideo ? <Square size={11} /> : <Circle size={11} />}
            <span>
              {isRecordingVideo
                ? `REC ${formatRecTimer(recordedElapsedSec)} 停止・保存`
                : 'クリップ録画'}
            </span>
          </button>
        </div>

        <div className="nle-toolbar-right">
          <div className="nle-zoom-control" title="タイムライン横幅ズーム">
            <ZoomOut size={13} />
            <input
              id="slider-timeline-zoom"
              type="range"
              min={45}
              max={220}
              step={5}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              aria-label="タイムラインズーム"
            />
            <ZoomIn size={13} />
          </div>

          <button
            id="btn-timeline-preview"
            type="button"
            className="nle-tool-btn"
            onClick={onPreviewAll}
            disabled={clips.length === 0 || isExporting}
          >
            <Play size={12} />
            <span>通しプレビュー</span>
          </button>

          <button
            id="btn-timeline-export"
            type="button"
            className="btn-timeline-export"
            onClick={onExportMerged}
            disabled={clips.length === 0 || isExporting || isRecordingVideo}
          >
            {isExporting ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
            <span>
              {isExporting
                ? `書き出し中 ${exportProgress}%`
                : '1本の動画に結合して書き出し'}
            </span>
          </button>

          {clips.length > 0 && (
            <button
              id="btn-timeline-clear-all"
              type="button"
              className={`btn-timeline-clear ${confirmClear ? 'is-confirming' : ''}`}
              onClick={handleClearClick}
              disabled={isExporting}
            >
              <Trash2 size={12} />
              <span>{confirmClear ? '本当に全消去' : 'すべてクリア'}</span>
            </button>
          )}

          <button
            id="btn-timeline-collapse"
            type="button"
            className="btn-timeline-collapse"
            onClick={onToggleCollapsed}
            aria-label={isCollapsed ? 'タイムラインを開く' : 'タイムラインを折りたたむ'}
          >
            {isCollapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {/* Export Progress / Result / Error Banner */}
      {(isExporting || exportError || mergedVideoUrl) && (
        <div className="timeline-export-banner nle-export-banner">
          {isExporting && (
            <div className="export-progress-wrap">
              <div className="export-progress-meta">
                <span className="export-status-text">{exportStatus || '結合書き出し中...'}</span>
                <div className="export-progress-right">
                  <span className="mono-val">{exportProgress}%</span>
                  <button
                    id="btn-export-cancel"
                    type="button"
                    className="btn-link-reset"
                    onClick={onCancelExport}
                  >
                    <X size={12} />
                    <span>中止</span>
                  </button>
                </div>
              </div>
              <div
                className="export-progress-track"
                role="progressbar"
                aria-valuenow={exportProgress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="export-progress-fill" style={{ width: `${exportProgress}%` }} />
              </div>
            </div>
          )}

          {exportError && !isExporting && (
            <p className="mic-error export-inline-msg" role="alert">
              {exportError}
            </p>
          )}

          {mergedVideoUrl && !isExporting && (
            <a
              id="link-merged-download"
              href={mergedVideoUrl}
              download={`v-horse-short-merged.${mergedVideoExt}`}
              className="download-rec-link export-download-ready"
            >
              <Download size={14} />
              <span>結合済みのショート動画を再ダウンロード (.{mergedVideoExt})</span>
            </a>
          )}
        </div>
      )}

      {/* 2. Multi-Track NLE Workspace */}
      {!isCollapsed && (
        <>
          <div className="nle-workspace">
            {/* Left Track Headers Column */}
            <div className="nle-track-headers">
              <div className="nle-ruler-corner">
                <span>SEQ 9:16</span>
              </div>

              {/* V1 Header */}
              <div className="nle-track-header nle-header-v1">
                <span className="nle-track-badge badge-v1">V1</span>
                <span className="nle-track-name">映像</span>
                <button
                  id="btn-track-v1-eye"
                  type="button"
                  className={`nle-hdr-toggle ${isV1Visible ? 'is-on' : 'is-off'}`}
                  onClick={() => setIsV1Visible((prev) => !prev)}
                  title={isV1Visible ? 'V1トラックを非表示' : 'V1トラックを表示'}
                  aria-label="V1トラック表示切替"
                >
                  {isV1Visible ? <Eye size={12} /> : <EyeOff size={12} />}
                </button>
              </div>

              {/* A1 Header */}
              <div className="nle-track-header nle-header-a1">
                <div className="nle-a1-top">
                  <span className="nle-track-badge badge-a1">A1</span>
                  <span className="nle-track-name">BGM</span>
                  <button
                    id="btn-track-a1-mute"
                    type="button"
                    className={`nle-hdr-toggle ${isBgmMuted ? 'is-muted' : 'is-on'}`}
                    onClick={onToggleBgmMuted}
                    title={isBgmMuted ? 'BGMミュート解除' : 'BGMミュート'}
                    aria-label="A1 BGMミュート切替"
                  >
                    {isBgmMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                  </button>
                  <input
                    ref={bgmInputRef}
                    id="input-bgm-file"
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.ogg"
                    className="sr-only"
                    onChange={handleBgmInputChange}
                  />
                  <button
                    id="btn-bgm-upload"
                    type="button"
                    className="nle-hdr-upload"
                    onClick={() => bgmInputRef.current?.click()}
                    disabled={isExporting}
                    title="BGM (MP3 / WAV) を読み込み"
                    aria-label="BGMを読み込み"
                  >
                    <Upload size={11} />
                  </button>
                </div>
                <div className="nle-a1-vol">
                  <input
                    id="slider-bgm-volume"
                    type="range"
                    min={0}
                    max={50}
                    step={1}
                    value={bgmVolume}
                    disabled={isExporting}
                    onChange={(e) => onBgmVolumeChange(Number(e.target.value))}
                    aria-label="BGM音量"
                  />
                  <span className="mono-val">{bgmVolume}%</span>
                </div>
              </div>
            </div>

            {/* Right Horizontally Scrollable Ruler + Lanes */}
            <div ref={lanesScrollRef} className="nle-lanes-scroll">
              <div
                ref={lanesContentRef}
                className="nle-lanes-content"
                style={{ width: `${trackPixelWidth}px` }}
              >
                {/* Time Ruler */}
                <div
                  id="nle-time-ruler"
                  className="nle-ruler"
                  onPointerDown={handleRulerPointerDown}
                  onPointerMove={handleRulerPointerMove}
                  onPointerUp={handleRulerPointerUp}
                  onPointerCancel={handleRulerPointerUp}
                  title="ドラッグまたはクリックで再生ヘッドを移動"
                >
                  {rulerTicks.map((tick) => (
                    <div
                      key={tick.sec}
                      className={`nle-tick ${tick.major ? 'is-major' : ''}`}
                      style={{ left: `${tick.sec * pxPerSec}px` }}
                    >
                      {tick.major && <span className="nle-tick-label">{formatRulerTick(tick.sec)}</span>}
                    </div>
                  ))}
                </div>

                {/* V1 Video Track Lane */}
                <div
                  className={`nle-lane nle-lane-v1 ${isV1Visible ? '' : 'is-track-dimmed'}`}
                  role="list"
                  aria-label="V1 映像クリップトラック"
                >
                  {clipLayouts.length === 0 ? (
                    <div className="nle-empty-lane-hint">
                      <span>
                        上部の「クリップ録画」を押すと、録画した9:16素材が V1 トラックに並びます（端ドラッグでトリミング・再生ヘッド位置で分割可能）
                      </span>
                    </div>
                  ) : (
                    clipLayouts.map(({ clip, index, startSec, span }) => {
                      const widthPx = Math.max(58, Math.round(span * pxPerSec));
                      const leftPx = Math.round(startSec * pxPerSec);
                      const isSelected = selectedClip?.id === clip.id;
                      const isDragging = dragIndex === index;
                      const isDragOver =
                        dragOverIndex === index && dragIndex !== null && dragIndex !== index;

                      return (
                        <div
                          key={clip.id}
                          role="listitem"
                          draggable={!isExporting}
                          onDragStart={(e) => {
                            setDragIndex(index);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', String(index));
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverIndex !== index) setDragOverIndex(index);
                          }}
                          onDragLeave={() => {
                            if (dragOverIndex === index) setDragOverIndex(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragIndex !== null && dragIndex !== index) {
                              onMoveClip(dragIndex, index);
                            }
                            setDragIndex(null);
                            setDragOverIndex(null);
                          }}
                          onDragEnd={() => {
                            setDragIndex(null);
                            setDragOverIndex(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectClip(clip.id);
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onPreviewSingle(clip.id);
                          }}
                          className={`nle-clip-bar ${isSelected ? 'is-selected' : ''} ${
                            isDragging ? 'is-dragging' : ''
                          } ${isDragOver ? 'is-drag-over' : ''}`}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          title={`${clip.title} (${span.toFixed(1)}秒) - 左右端ドラッグでトリミング / ダブルクリックで再生`}
                        >
                          {/* Left Trim Handle */}
                          <div
                            className="nle-trim-handle nle-trim-handle-left"
                            onPointerDown={(e) => handleTrimPointerDown(e, clip, 'left')}
                            onPointerMove={handleTrimPointerMove}
                            onPointerUp={handleTrimPointerUp}
                            onPointerCancel={handleTrimPointerUp}
                            title="左端をドラッグして開始位置（イン点）をトリミング"
                          />

                          {/* Thumbnail + Clip Info */}
                          <div className="nle-clip-inner">
                            {clip.thumbnailUrl && (
                              <img
                                src={clip.thumbnailUrl}
                                alt={clip.title}
                                className="nle-clip-thumb"
                                draggable={false}
                              />
                            )}
                            <div className="nle-clip-text">
                              <span className="nle-clip-name">
                                <span className="nle-clip-idx">#{index + 1}</span>
                                {clip.title}
                              </span>
                              <span className="nle-clip-dur">{span.toFixed(1)}s</span>
                            </div>
                          </div>

                          {/* Right Trim Handle */}
                          <div
                            className="nle-trim-handle nle-trim-handle-right"
                            onPointerDown={(e) => handleTrimPointerDown(e, clip, 'right')}
                            onPointerMove={handleTrimPointerMove}
                            onPointerUp={handleTrimPointerUp}
                            onPointerCancel={handleTrimPointerUp}
                            title="右端をドラッグして終了位置（アウト点）をトリミング"
                          />
                        </div>
                      );
                    })
                  )}
                </div>

                {/* A1 Audio BGM Track Lane */}
                <div className="nle-lane nle-lane-a1" aria-label="A1 BGMオーディオトラック">
                  {bgmFile ? (
                    <div
                      className={`nle-bgm-bar ${isBgmMuted ? 'is-muted' : ''}`}
                      style={{
                        width: `${Math.max(180, Math.round(Math.max(totalDuration, 5) * pxPerSec))}px`,
                      }}
                    >
                      <div className="nle-bgm-waveform" aria-hidden="true">
                        {WAVEFORM_BARS.map((h, i) => (
                          <span key={i} style={{ height: `${h}%` }} />
                        ))}
                      </div>
                      <div className="nle-bgm-bar-label">
                        <Music size={12} />
                        <span className="file-name-truncate">{bgmFile.name}</span>
                        <span className="nle-bgm-vol-tag">
                          {isBgmMuted ? 'MUTE' : `${bgmVolume}%`}
                        </span>
                        <button
                          id="btn-bgm-clear"
                          type="button"
                          className="nle-bgm-clear-btn"
                          onClick={() => onBgmFileChange(null)}
                          disabled={isExporting}
                          aria-label="BGMを削除"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="nle-bgm-empty-cta"
                      onClick={() => bgmInputRef.current?.click()}
                      disabled={isExporting}
                    >
                      <Music size={12} />
                      <span>+ A1 トラックに BGM (MP3 / WAV) を読み込む</span>
                    </button>
                  )}
                </div>

                {/* Playhead Needle across Ruler + V1 + A1 */}
                <div
                  id="nle-playhead"
                  className="nle-playhead"
                  style={{ left: `${playheadLeftPx}px` }}
                  aria-hidden="true"
                >
                  <div className="nle-playhead-head" />
                  <div className="nle-playhead-line" />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Compact Selected-Clip Fine-Tune Inspector Strip */}
          <div className="nle-inspector-strip">
            {selectedClip && selectedLayout ? (
              <>
                <div className="nle-insp-left">
                  <span className="nle-insp-badge">#{selectedLayout.index + 1}</span>
                  <input
                    id="input-selected-clip-title"
                    type="text"
                    className="nle-insp-title-input"
                    value={selectedClip.title}
                    onChange={(e) => onRenameClip(selectedClip.id, e.target.value)}
                    aria-label="選択クリップのタイトル"
                  />
                  <button
                    id="btn-clip-move-left"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => onMoveClip(selectedLayout.index, selectedLayout.index - 1)}
                    disabled={selectedLayout.index === 0 || isExporting}
                    title="前へ移動"
                    aria-label="前へ移動"
                  >
                    <ArrowLeft size={12} />
                  </button>
                  <button
                    id="btn-clip-move-right"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => onMoveClip(selectedLayout.index, selectedLayout.index + 1)}
                    disabled={selectedLayout.index === clips.length - 1 || isExporting}
                    title="後へ移動"
                    aria-label="後へ移動"
                  >
                    <ArrowRight size={12} />
                  </button>
                  <button
                    id="btn-clip-single-preview"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => onPreviewSingle(selectedClip.id)}
                    title="このクリップのみ再生"
                  >
                    <Play size={11} />
                  </button>
                </div>

                <div className="nle-insp-trim">
                  <label htmlFor="slider-trim-start">
                    IN <span className="mono-val">{selectedClip.trimStart.toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-trim-start"
                    type="range"
                    min={0}
                    max={Math.max(0, Number((selectedClip.duration - 0.2).toFixed(1)))}
                    step={0.1}
                    value={selectedClip.trimStart}
                    disabled={isExporting || selectedClip.duration <= 0.3}
                    onChange={(e) => {
                      const nextStart = Number(e.target.value);
                      const clamped = Math.min(
                        nextStart,
                        Math.max(0, Number((selectedClip.trimEnd - 0.2).toFixed(1))),
                      );
                      onUpdateClipTrim(selectedClip.id, clamped, selectedClip.trimEnd);
                    }}
                  />

                  <label htmlFor="slider-trim-end">
                    OUT <span className="mono-val">{selectedClip.trimEnd.toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-trim-end"
                    type="range"
                    min={Math.min(
                      selectedClip.duration,
                      Number((selectedClip.trimStart + 0.2).toFixed(1)),
                    )}
                    max={selectedClip.duration}
                    step={0.1}
                    value={selectedClip.trimEnd}
                    disabled={isExporting || selectedClip.duration <= 0.3}
                    onChange={(e) => {
                      const nextEnd = Number(e.target.value);
                      const clamped = Math.max(
                        nextEnd,
                        Math.min(
                          selectedClip.duration,
                          Number((selectedClip.trimStart + 0.2).toFixed(1)),
                        ),
                      );
                      onUpdateClipTrim(selectedClip.id, selectedClip.trimStart, clamped);
                    }}
                  />

                  <button
                    id="btn-trim-reset"
                    type="button"
                    className="btn-link-reset"
                    onClick={() => onUpdateClipTrim(selectedClip.id, 0, selectedClip.duration)}
                    disabled={
                      selectedClip.trimStart === 0 &&
                      Math.abs(selectedClip.trimEnd - selectedClip.duration) < 0.05
                    }
                  >
                    <RotateCcw size={11} />
                    <span>戻す</span>
                  </button>
                </div>
              </>
            ) : (
              <span className="nle-insp-empty">
                V1 のクリップをクリックして選択すると、タイトル編集・IN/OUT微調整・分割（再生ヘッド位置）ができます。
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
