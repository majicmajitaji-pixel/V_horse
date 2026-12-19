import type { Transfer } from '../utils/trackTransfer';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
  Sparkles,
} from 'lucide-react';
import {
  TRANSITION_OPTIONS,
  type AudioTrackClip,
  type ClipTransition,
  type OverlayClip,
  type SelectedTimelineItem,
  type TimelineClip,
  type TrackMixerState,
  type TransitionType,
} from '../types';
import { applyAudioFadeEnvelope } from '../utils/timelineEffects';

type InsertTarget = { id: string; after: boolean };

interface TimelineEditorProps {
  onTransfer: (move: Transfer) => void;
  onInsertRecording: (target: InsertTarget) => void;
  onImportVideo: (file: File, target: InsertTarget) => Promise<void>;
  onInsertCopy: (clip: TimelineClip, target: InsertTarget) => void;
  // Track clips
  clips: TimelineClip[];
  overlayClips: OverlayClip[];
  a1Clips: AudioTrackClip[];
  a2Clips: AudioTrackClip[];
  // Shared playhead, playback, selection & mixer
  seekId: number;
  playheadSec: number;
  onPlaybackFrame: (sec: number) => void;
  onPlayheadChange: (sec: number) => void;
  isPlaying: boolean;
  onIsPlayingChange: (playing: boolean) => void;
  selectedItem: SelectedTimelineItem | null;
  onSelectItem: (item: SelectedTimelineItem | null) => void;
  mixer: TrackMixerState;
  onUpdateMixer: (patch: Partial<TrackMixerState>) => void;
  // V1 handlers
  onRenameClip: (id: string, title: string) => void;
  onUpdateClipTrim: (id: string, trimStart: number, trimEnd: number) => void;
  onUpdateClipMeta: (
    id: string,
    patch: Partial<Pick<TimelineClip, 'fadeInSec' | 'fadeOutSec' | 'transitionIn'>>,
  ) => void;
  onSplitClip: (id: string, splitTimeInClip: number) => void;
  onMoveClip: (fromIndex: number, toIndex: number) => void;
  onDuplicateClip: (id: string) => void;
  onDeleteClip: (id: string) => void;
  onPreviewSingle: (id: string) => void;
  // V2 handlers
  onAddOverlayFile: (file: File, atSec: number) => void;
  onUpdateOverlayClip: (id: string, patch: Partial<OverlayClip>) => void;
  onDuplicateOverlayClip: (id: string) => void;
  onDeleteOverlayClip: (id: string) => void;
  // A1 & A2 handlers
  onAddAudioFile: (track: 'a1' | 'a2', file: File, atSec: number) => void;
  onUpdateAudioClip: (id: string, patch: Partial<AudioTrackClip>) => void;
  onSplitAudioClip: (id: string, splitOffsetInSource: number) => void;
  onDuplicateAudioClip: (id: string) => void;
  onDeleteAudioClip: (id: string) => void;
  // Global timeline actions
  onClearAllClips: () => void;
  onPreviewAll: () => void;
  // Stage clip recording controls
  isVideoRecordSupported: boolean;
  isRecordingVideo: boolean;
  recordedElapsedSec: number;
  onStartClipRecording: () => void;
  onStopClipRecording: () => void;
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
  32, 60, 78, 44, 88, 64, 38, 76, 94, 52, 70, 42, 82, 54, 66, 90, 46, 72, 36, 84, 58, 74, 40, 68,
];

type PositionedDragState =
  | {
      kind: 'v2';
      clipId: string;
      mode: 'move' | 'trim-left' | 'trim-right';
      startX: number;
      origStartTime: number;
      origTrimStart: number;
      origTrimEnd: number;
      duration: number;
      mediaType: 'image' | 'video';
    }
  | {
      kind: 'audio';
      clipId: string;
      mode: 'move' | 'trim-left' | 'trim-right';
      startX: number;
      origStartTime: number;
      origTrimStart: number;
      origTrimEnd: number;
      duration: number;
    };

function FadeRampOverlays({
  fadeInSec = 0,
  fadeOutSec = 0,
  spanSec,
  pxPerSec,
  clipWidthPx,
  variant = 'video',
}: {
  fadeInSec?: number;
  fadeOutSec?: number;
  spanSec: number;
  pxPerSec: number;
  clipWidthPx: number;
  variant?: 'video' | 'audio';
}) {
  const maxHalfPx = Math.floor(clipWidthPx * 0.48);
  const inPx =
    fadeInSec > 0.01
      ? Math.min(maxHalfPx, Math.max(8, Math.round(Math.min(fadeInSec, spanSec * 0.5) * pxPerSec)))
      : 0;
  const outPx =
    fadeOutSec > 0.01
      ? Math.min(maxHalfPx, Math.max(8, Math.round(Math.min(fadeOutSec, spanSec * 0.5) * pxPerSec)))
      : 0;

  if (inPx === 0 && outPx === 0) return null;

  return (
    <>
      {inPx > 0 && (
        <svg
          className={`nle-fade-ramp is-in is-${variant}`}
          style={{ width: `${inPx}px` }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon points="0,0 100,0 0,100" className="nle-fade-fill" />
          <line x1="0" y1="100" x2="100" y2="0" className="nle-fade-stroke" />
        </svg>
      )}
      {outPx > 0 && (
        <svg
          className={`nle-fade-ramp is-out is-${variant}`}
          style={{ width: `${outPx}px` }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon points="0,0 100,0 100,100" className="nle-fade-fill" />
          <line x1="0" y1="0" x2="100" y2="100" className="nle-fade-stroke" />
        </svg>
      )}
    </>
  );
}

export function TimelineEditor({
  clips,
  overlayClips,
  a1Clips,
  a2Clips,
  seekId,
  playheadSec,
  onPlaybackFrame,
  onPlayheadChange,
  isPlaying,
  onIsPlayingChange,
  selectedItem,
  onSelectItem,
  mixer,
  onUpdateMixer,
  onRenameClip,
  onUpdateClipTrim,
  onUpdateClipMeta,
  onSplitClip,
  onTransfer, onMoveClip,
  onDuplicateClip,
  onDeleteClip,
  onPreviewSingle,
  onAddOverlayFile,
  onUpdateOverlayClip,
  onDuplicateOverlayClip,
  onDeleteOverlayClip,
  onAddAudioFile,
  onUpdateAudioClip,
  onSplitAudioClip,
  onDuplicateAudioClip,
  onDeleteAudioClip,
  onClearAllClips,
  onPreviewAll,
  isVideoRecordSupported,
  isRecordingVideo,
  recordedElapsedSec,
  onStartClipRecording, onInsertRecording, onImportVideo, onInsertCopy,
  onStopClipRecording,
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
  const insertDialog = useRef<HTMLDialogElement>(null);
  const [after, setAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [insertError, setInsertError] = useState('');
  const dockSectionRef = useRef<HTMLElement | null>(null);
  const v2InputRef = useRef<HTMLInputElement | null>(null);
  const a1InputRef = useRef<HTMLInputElement | null>(null);
  const a2InputRef = useRef<HTMLInputElement | null>(null);
  const lanesScrollRef = useRef<HTMLDivElement | null>(null);
  const lanesContentRef = useRef<HTMLDivElement | null>(null);

  // Lightweight Web Audio audition engine for timeline playhead playback & single audio clip preview
  const auditionCtxRef = useRef<AudioContext | null>(null);
  const auditionSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const decodedCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const auditionSingleRef = useRef<HTMLAudioElement | null>(null);

  const [pxPerSec, setPxPerSec] = useState<number>(84);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [isResizingDock, setIsResizingDock] = useState<boolean>(false);
  const [openTransitionClipId, setOpenTransitionClipId] = useState<string | null>(null);
  const [customDockHeight, setCustomDockHeight] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem('vhorse_nle_dock_height_v1');
      if (!raw) return null;
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 165 && parsed <= 520) {
        return Math.round(parsed);
      }
      return null;
    } catch {
      return null;
    }
  });
  const resizeDragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const customDockHeightRef = useRef<number | null>(customDockHeight);
  customDockHeightRef.current = customDockHeight;

  const playheadRef = useRef(playheadSec);
  playheadRef.current = playheadSec;

  const v1TrimDragRef = useRef<{
    clipId: string;
    edge: 'left' | 'right';
    startX: number;
    origTrimStart: number;
    origTrimEnd: number;
    duration: number;
  } | null>(null);

  const [overlayDrag, setOverlayDrag] = useState<{id: string; time: number} | null>(null);
  const posDragRef = useRef<PositionedDragState | null>(null);

  // Sequential V1 layout
  const v1Layouts = useMemo(() => {
    let cursor = 0;
    return clips.map((clip, index) => {
      const span = Math.max(0.2, Number((clip.trimEnd - clip.trimStart).toFixed(2)));
      const startSec = cursor;
      const endSec = cursor + span;
      cursor = endSec;
      return { clip, index, startSec, endSec, span };
    });
  }, [clips]);

  const v1TotalDuration = useMemo(
    () => (v1Layouts.length > 0 ? v1Layouts[v1Layouts.length - 1].endSec : 0),
    [v1Layouts],
  );

  const totalDuration = useMemo(() => {
    const v2End = overlayClips.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    const a1End = a1Clips.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    const a2End = a2Clips.reduce(
      (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
      0,
    );
    return Number(Math.max(v1TotalDuration, v2End, a1End, a2End).toFixed(2));
  }, [v1TotalDuration, overlayClips, a1Clips, a2Clips]);

  const totalItemsCount = clips.length + overlayClips.length + a1Clips.length + a2Clips.length;

  // Clamp playhead when totalDuration shrinks
  useEffect(() => {
    if (totalDuration <= 0) {
      if (playheadRef.current !== 0) onPlayheadChange(0);
      onIsPlayingChange(false);
    } else if (playheadRef.current > totalDuration) {
      onPlayheadChange(totalDuration);
    }
  }, [totalDuration, onPlayheadChange, onIsPlayingChange]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => {
    if (totalItemsCount === 0) setConfirmClear(false);
  }, [totalItemsCount]);

  // Resolve selected item objects across all 4 tracks
  const selectedV1Layout = useMemo(() => {
    if (selectedItem?.track !== 'v1') return null;
    return v1Layouts.find((l) => l.clip.id === selectedItem.id) ?? null;
  }, [selectedItem, v1Layouts]);

  const selectedV2Clip = useMemo(() => {
    if (selectedItem?.track !== 'v2') return null;
    return overlayClips.find((c) => c.id === selectedItem.id) ?? null;
  }, [selectedItem, overlayClips]);

  const selectedAudioClip = useMemo(() => {
    if (!selectedItem || (selectedItem.track !== 'a1' && selectedItem.track !== 'a2')) return null;
    const pool = selectedItem.track === 'a1' ? a1Clips : a2Clips;
    return pool.find((c) => c.id === selectedItem.id) ?? null;
  }, [selectedItem, a1Clips, a2Clips]);

  const hasValidSelection = Boolean(selectedV1Layout || selectedV2Clip || selectedAudioClip);

  // Determine razor-splittable clip under playhead (supports V1, A1, and A2)
  const splittableTarget = useMemo(() => {
    const checkAudio = (pool: AudioTrackClip[]) => {
      for (const c of pool) {
        const span = Math.max(0.2, c.trimEnd - c.trimStart);
        const offset = playheadSec - c.startTime;
        if (offset >= 0.2 && span - offset >= 0.2) {
          return {
            kind: 'audio' as const,
            clipId: c.id,
            splitSourceSec: Number((c.trimStart + offset).toFixed(1)),
          };
        }
      }
      return null;
    };

    const checkV1 = () => {
      for (const item of v1Layouts) {
        const offset = playheadSec - item.startSec;
        if (offset >= 0.2 && item.span - offset >= 0.2) {
          return {
            kind: 'v1' as const,
            clipId: item.clip.id,
            splitSourceSec: Number((item.clip.trimStart + offset).toFixed(1)),
          };
        }
      }
      return null;
    };

    if (selectedItem?.track === 'a1') {
      const hit = checkAudio(a1Clips.filter((c) => c.id === selectedItem.id));
      if (hit) return hit;
    }
    if (selectedItem?.track === 'a2') {
      const hit = checkAudio(a2Clips.filter((c) => c.id === selectedItem.id));
      if (hit) return hit;
    }
    return checkV1() ?? checkAudio(a1Clips) ?? checkAudio(a2Clips);
  }, [selectedItem, v1Layouts, a1Clips, a2Clips, playheadSec]);

  // Stop Web Audio audition sources
  const auditionRun = useRef(0);
  const stopAuditionAudio = useCallback(() => {
    auditionRun.current++;
    auditionSourcesRef.current.forEach((s) => {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // ignore
      }
    });
    auditionSourcesRef.current = [];
  }, []);

  const startAuditionAudioFrom = useCallback(
    async (fromSec: number) => {
      stopAuditionAudio();
      const run = auditionRun.current;
      const allAudio = [...a1Clips, ...a2Clips];
      if (allAudio.length === 0) return;

      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;

      if (!auditionCtxRef.current || auditionCtxRef.current.state === 'closed') {
        auditionCtxRef.current = new AudioContextCtor();
      }
      const ctx = auditionCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }

      const now = ctx.currentTime;
      for (const clip of allAudio) {
        const isA1 = clip.track === 'a1';
        const trackMuted = isA1 ? mixer.a1Muted : mixer.a2Muted;
        const trackVol = isA1 ? mixer.a1Volume : mixer.a2Volume;
        if (trackMuted || trackVol <= 0) continue;

        const span = Math.max(0.2, clip.trimEnd - clip.trimStart);
        if (clip.startTime + span <= fromSec + 0.02) continue;

        let buffer = decodedCacheRef.current.get(clip.id);
        if (!buffer) {
          try {
            const arr = await clip.blob.arrayBuffer();
            buffer = await ctx.decodeAudioData(arr.slice(0));
            decodedCacheRef.current.set(clip.id, buffer);
          } catch {
            continue;
          }
        }

        if (run !== auditionRun.current) return;
        const gainVal = Math.max(0, Math.min(2.5, (trackVol / 100) * (clip.volume / 100)));
        if (gainVal <= 0) continue;

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const g = ctx.createGain();
        src.connect(g);
        g.connect(ctx.destination);

        if (fromSec <= clip.startTime) {
          const startAt = now + (clip.startTime - fromSec);
          applyAudioFadeEnvelope(
            g.gain,
            gainVal,
            startAt,
            0,
            span,
            clip.fadeInSec ?? 0,
            clip.fadeOutSec ?? 0,
          );
          src.start(startAt, clip.trimStart, span);
        } else {
          const passed = fromSec - clip.startTime;
          const remaining = span - passed;
          if (remaining > 0.03) {
            applyAudioFadeEnvelope(
              g.gain,
              gainVal,
              now,
              passed,
              span,
              clip.fadeInSec ?? 0,
              clip.fadeOutSec ?? 0,
            );
            src.start(now, clip.trimStart + passed, remaining);
          }
        }
        auditionSourcesRef.current.push(src);
      }
    },
    [stopAuditionAudio, a1Clips, a2Clips, mixer.a1Muted, mixer.a1Volume, mixer.a2Muted, mixer.a2Volume],
  );

  // Clean up audio context & cache on unmount
  useEffect(() => {
    const cache = decodedCacheRef.current;
    return () => {
      stopAuditionAudio();
      if (auditionSingleRef.current) {
        auditionSingleRef.current.pause();
        auditionSingleRef.current = null;
      }
      if (auditionCtxRef.current && auditionCtxRef.current.state !== 'closed') {
        void auditionCtxRef.current.close().catch(() => {});
      }
      cache.clear();
    };
  }, [stopAuditionAudio]);

  // Quick single-clip audition for A1/A2 audio clips
  const handleAuditionSingleAudio = useCallback((clip: AudioTrackClip) => {
    if (auditionSingleRef.current) {
      auditionSingleRef.current.pause();
      auditionSingleRef.current = null;
    }
    const url = URL.createObjectURL(clip.blob);
    const audio = new Audio(url);
    auditionSingleRef.current = audio;
    const endTime = clip.trimEnd;
    audio.onloadedmetadata = () => {
      try {
        audio.currentTime = Math.min(clip.trimStart, Math.max(0, (audio.duration || 1) - 0.05));
      } catch {
        // ignore
      }
      void audio.play().catch(() => {});
    };
    audio.ontimeupdate = () => {
      if (audio.currentTime >= endTime - 0.03) {
        audio.pause();
        URL.revokeObjectURL(url);
      }
    };
    audio.onended = () => URL.revokeObjectURL(url);
  }, []);

  // Playhead real-time playback RAF loop (drives Program Monitor + A1/A2 Web Audio sync)
  useEffect(() => {
    if (!isPlaying || totalDuration <= 0) {
      stopAuditionAudio();
      return;
    }
    void startAuditionAudioFrom(playheadRef.current);

    const origin = performance.now() - playheadRef.current * 1000;
    let rafId = 0;

    // The audio clock advances even while a video frame stalls.
    const tick = () => {
      const next = (performance.now() - origin) / 1000;
      if (next >= totalDuration) {
        onPlaybackFrame(totalDuration);
        onIsPlayingChange(false);
        return;
      }
      onPlaybackFrame(next);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      stopAuditionAudio();
    };
  }, [
    isPlaying,
    totalDuration,
    seekId,
    onPlaybackFrame,
    onIsPlayingChange,
    startAuditionAudioFrom,
    stopAuditionAudio,
  ]);

  const handleTogglePlay = useCallback(() => {
    if (totalDuration <= 0) return;
    if (isPlaying) {
      onIsPlayingChange(false);
      return;
    }
    if (playheadRef.current >= totalDuration - 0.05) {
      onPlayheadChange(0);
    }
    onIsPlayingChange(true);
  }, [totalDuration, isPlaying, onPlayheadChange, onIsPlayingChange]);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!splittableTarget || isExporting) return;
    if (splittableTarget.kind === 'v1') {
      onSplitClip(splittableTarget.clipId, splittableTarget.splitSourceSec);
    } else {
      onSplitAudioClip(splittableTarget.clipId, splittableTarget.splitSourceSec);
    }
  }, [splittableTarget, isExporting, onSplitClip, onSplitAudioClip]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedItem || isExporting) return;
    if (selectedItem.track === 'v1') onDuplicateClip(selectedItem.id);
    else if (selectedItem.track === 'v2') onDuplicateOverlayClip(selectedItem.id);
    else onDuplicateAudioClip(selectedItem.id);
  }, [selectedItem, isExporting, onDuplicateClip, onDuplicateOverlayClip, onDuplicateAudioClip]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedItem || isExporting) return;
    if (selectedItem.track === 'v1') onDeleteClip(selectedItem.id);
    else if (selectedItem.track === 'v2') onDeleteOverlayClip(selectedItem.id);
    else onDeleteAudioClip(selectedItem.id);
  }, [selectedItem, isExporting, onDeleteClip, onDeleteOverlayClip, onDeleteAudioClip]);

  // Keyboard shortcuts: Space (Play/Pause) & Backspace/Delete (Delete selected item)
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

      if (ev.code === 'Space' && totalDuration > 0) {
        ev.preventDefault();
        handleTogglePlay();
      } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && hasValidSelection && !isExporting) {
        ev.preventDefault();
        handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsEnabled,
    totalDuration,
    hasValidSelection,
    isExporting,
    handleTogglePlay,
    handleDeleteSelected,
  ]);

  // Ruler & playhead scrubbing (0.02s precision for smooth Program Monitor frame tracking)
  const seekFromClientX = useCallback(
    (clientX: number) => {
      const contentEl = lanesContentRef.current;
      if (!contentEl) return;
      const rect = contentEl.getBoundingClientRect();
      const relX = Math.max(0, clientX - rect.left);
      const maxHorizon = Math.max(totalDuration, 15);
      const nextSec = Number(Math.min(maxHorizon, relX / pxPerSec).toFixed(2));
      onPlayheadChange(nextSec);
    },
    [pxPerSec, totalDuration, onPlayheadChange],
  );

  const handleRulerPointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    ev.preventDefault();
    ev.stopPropagation();
    onIsPlayingChange(false);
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

  // V1 Edge Trim Dragging
  const handleV1TrimDown = (
    ev: ReactPointerEvent<HTMLDivElement>,
    clip: TimelineClip,
    edge: 'left' | 'right',
  ) => {
    if (isExporting) return;
    ev.stopPropagation();
    ev.preventDefault();
    onSelectItem({ track: 'v1', id: clip.id });
    ev.currentTarget.setPointerCapture(ev.pointerId);
    v1TrimDragRef.current = {
      clipId: clip.id,
      edge,
      startX: ev.clientX,
      origTrimStart: clip.trimStart,
      origTrimEnd: clip.trimEnd,
      duration: clip.duration,
    };
  };

  const handleV1TrimMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const drag = v1TrimDragRef.current;
    if (!drag) return;
    ev.stopPropagation();
    const deltaSec = (ev.clientX - drag.startX) / pxPerSec;
    if (drag.edge === 'left') {
      const nextStart = Math.max(0, Math.min(drag.origTrimEnd - 0.2, drag.origTrimStart + deltaSec));
      onUpdateClipTrim(drag.clipId, Number(nextStart.toFixed(1)), drag.origTrimEnd);
    } else {
      const nextEnd = Math.min(drag.duration, Math.max(drag.origTrimStart + 0.2, drag.origTrimEnd + deltaSec));
      onUpdateClipTrim(drag.clipId, drag.origTrimStart, Number(nextEnd.toFixed(1)));
    }
  };

  const handleV1TrimUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!v1TrimDragRef.current) return;
    ev.stopPropagation();
    v1TrimDragRef.current = null;
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    }
  };

  // Positioned Track Dragging (V2, A1, A2: move startTime or trim left/right edges)
  const handleV2PointerDown = (
    ev: ReactPointerEvent<HTMLDivElement>,
    clip: OverlayClip,
    mode: 'move' | 'trim-left' | 'trim-right',
  ) => {
    if (isExporting) return;
    ev.stopPropagation();
    ev.preventDefault();
    onSelectItem({ track: 'v2', id: clip.id });
    ev.currentTarget.setPointerCapture(ev.pointerId);
    posDragRef.current = {
      kind: 'v2',
      clipId: clip.id,
      mode,
      startX: ev.clientX,
      origStartTime: clip.startTime,
      origTrimStart: clip.trimStart,
      origTrimEnd: clip.trimEnd,
      duration: clip.duration,
      mediaType: clip.mediaType,
    };
  };

  const handleAudioPointerDown = (
    ev: ReactPointerEvent<HTMLDivElement>,
    clip: AudioTrackClip,
    mode: 'move' | 'trim-left' | 'trim-right',
  ) => {
    if (isExporting) return;
    ev.stopPropagation();
    ev.preventDefault();
    onSelectItem({ track: clip.track, id: clip.id });
    ev.currentTarget.setPointerCapture(ev.pointerId);
    posDragRef.current = {
      kind: 'audio',
      clipId: clip.id,
      mode,
      startX: ev.clientX,
      origStartTime: clip.startTime,
      origTrimStart: clip.trimStart,
      origTrimEnd: clip.trimEnd,
      duration: clip.duration,
    };
  };

  const handlePosDragMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const drag = posDragRef.current;
    if (!drag) return;
    ev.stopPropagation();
    const deltaSec = (ev.clientX - drag.startX) / pxPerSec;

    if (drag.mode === 'move') {
      if (drag.kind === 'v2' && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.nle-lane-v1')) return;
      const nextStart = Number(Math.max(0, drag.origStartTime + deltaSec).toFixed(1));
      if (drag.kind === 'v2') {
        setOverlayDrag({ id: drag.clipId, time: nextStart });
      } else {
        onUpdateAudioClip(drag.clipId, { startTime: nextStart });
      }
      return;
    }

    if (drag.mode === 'trim-right') {
      const nextTrimEnd = Number(
        Math.min(drag.duration, Math.max(drag.origTrimStart + 0.2, drag.origTrimEnd + deltaSec)).toFixed(1),
      );
      if (drag.kind === 'v2') {
        onUpdateOverlayClip(drag.clipId, { trimEnd: nextTrimEnd });
      } else {
        onUpdateAudioClip(drag.clipId, { trimEnd: nextTrimEnd });
      }
      return;
    }

    // trim-left: anchor the clip's right edge on timeline while moving startTime + trimStart/length
    if (drag.kind === 'v2' && drag.mediaType === 'image') {
      const origSpan = Math.max(0.2, drag.origTrimEnd - drag.origTrimStart);
      const origEndOnTimeline = drag.origStartTime + origSpan;
      const nextStartTime = Number(
        Math.max(0, Math.min(origEndOnTimeline - 0.2, drag.origStartTime + deltaSec)).toFixed(1),
      );
      const nextSpan = Number(
        Math.min(drag.duration, Math.max(0.2, origEndOnTimeline - nextStartTime)).toFixed(1),
      );
      onUpdateOverlayClip(drag.clipId, {
        startTime: nextStartTime,
        trimStart: 0,
        trimEnd: nextSpan,
      });
    } else {
      const maxRightDelta = drag.origTrimEnd - drag.origTrimStart - 0.2;
      const minLeftDelta = Math.max(-drag.origTrimStart, -drag.origStartTime);
      const clampedDelta = Math.max(minLeftDelta, Math.min(maxRightDelta, deltaSec));
      const nextStartTime = Number(Math.max(0, drag.origStartTime + clampedDelta).toFixed(1));
      const nextTrimStart = Number(Math.max(0, drag.origTrimStart + clampedDelta).toFixed(1));
      if (drag.kind === 'v2') {
        onUpdateOverlayClip(drag.clipId, { startTime: nextStartTime, trimStart: nextTrimStart });
      } else {
        onUpdateAudioClip(drag.clipId, { startTime: nextStartTime, trimStart: nextTrimStart });
      }
    }
  };

  const handlePosDragUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!posDragRef.current) return;
    ev.stopPropagation();
    const drag = posDragRef.current;
    if (drag.kind === 'v2' && drag.mode === 'move') {
      setOverlayDrag(null);
      if (ev.type === 'pointerup') {
        const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.nle-lane-v1');
        if (lane && !isRecordingVideo && !isExporting) {
          const at = Math.max(0, (ev.clientX - lane.getBoundingClientRect().left) / pxPerSec);
          onTransfer({ from: 'v2', id: drag.clipId, at });
        } else if (Math.abs(ev.clientX - drag.startX) > 1) {
          const time = drag.origStartTime + (ev.clientX - drag.startX) / pxPerSec;
          onUpdateOverlayClip(drag.clipId, { startTime: Number(Math.max(0, time).toFixed(1)) });
        }
      }
    }
    posDragRef.current = null;
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    }
  };

  // File input handlers
  const handleV2UploadChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (file) onAddOverlayFile(file, playheadSec);
    ev.target.value = '';
  };

  const handleA1UploadChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (file) onAddAudioFile('a1', file, playheadSec);
    ev.target.value = '';
  };

  const handleA2UploadChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (file) onAddAudioFile('a2', file, playheadSec);
    ev.target.value = '';
  };

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    onIsPlayingChange(false);
    onPlayheadChange(0);
    onClearAllClips();
  };

  // Ruler ticks
  const timelineHorizonSec = Math.max(15, Math.ceil(totalDuration + 5));
  const trackPixelWidth = Math.max(720, Math.round(timelineHorizonSec * pxPerSec));
  const majorStepSec = pxPerSec >= 130 ? 1 : pxPerSec >= 75 ? 2 : 5;
  const rulerTicks = useMemo(() => {
    const list: Array<{ sec: number; major: boolean }> = [];
    for (let s = 0; s <= timelineHorizonSec; s += 1) {
      list.push({ sec: s, major: s % majorStepSec === 0 });
    }
    return list;
  }, [timelineHorizonSec, majorStepSec]);

  const playheadLeftPx = Math.round(playheadSec * pxPerSec);

  // Premiere Pro-style vertical dock resize handle (drag up/down, double-click to reset)
  const handleDockResizeDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (isCollapsed) return;
    ev.preventDefault();
    ev.stopPropagation();
    const currentH = dockSectionRef.current?.getBoundingClientRect().height ?? 202;
    resizeDragRef.current = { startY: ev.clientY, startHeight: currentH };
    setIsResizingDock(true);
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };

  const handleDockResizeMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag) return;
    ev.preventDefault();
    const maxAllowed = Math.min(520, Math.max(240, Math.round(window.innerHeight * 0.62)));
    const nextH = Math.round(
      Math.max(165, Math.min(maxAllowed, drag.startHeight + (drag.startY - ev.clientY))),
    );
    customDockHeightRef.current = nextH;
    setCustomDockHeight(nextH);
  };

  const handleDockResizeUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizeDragRef.current) return;
    resizeDragRef.current = null;
    setIsResizingDock(false);
    if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    }
    const finalH = customDockHeightRef.current;
    if (finalH !== null) {
      try {
        window.localStorage.setItem('vhorse_nle_dock_height_v1', String(finalH));
      } catch {
        // Ignore storage errors
      }
    }
  };

  const handleDockResizeReset = () => {
    customDockHeightRef.current = null;
    setCustomDockHeight(null);
    try {
      window.localStorage.removeItem('vhorse_nle_dock_height_v1');
    } catch {
      // Ignore storage errors
    }
  };

  const hasExportBanner = Boolean(isExporting || exportError || mergedVideoUrl);
  const dockInlineStyle = useMemo(() => {
    const vars: Record<string, string> = {};
    if (customDockHeight !== null && !isCollapsed) {
      vars['--nle-custom-dock-height'] = `${customDockHeight}px`;
      const overhead =
        6 + 34 + (hasValidSelection ? 32 : 0) + (hasExportBanner ? 42 : 0) + 20 + 8;
      const dynamicRowH = Math.max(30, Math.min(64, Math.floor((customDockHeight - overhead) / 4)));
      vars['--nle-row-h'] = `${dynamicRowH}px`;
    }
    return vars as CSSProperties;
  }, [customDockHeight, isCollapsed, hasValidSelection, hasExportBanner]);

  return (
    <section
      ref={dockSectionRef}
      id="timeline-editor-dock"
      className={`nle-dock ${isCollapsed ? 'is-collapsed' : ''} ${
        isMobileVisible ? 'is-mobile-active' : ''
      } ${customDockHeight !== null && !isCollapsed ? 'has-custom-height' : ''} ${
        isResizingDock ? 'is-resizing' : ''
      }`}
      style={dockInlineStyle}
      aria-label="Premiere Pro風 4トラックタイムライン編集"
    >
      {/* Premiere Pro Style Vertical Resize Handle (Desktop Only) */}
      {!isCollapsed && (
        <div
          id="nle-resize-handle"
          className={`nle-resize-handle ${isResizingDock ? 'is-dragging' : ''}`}
          role="separator"
          aria-orientation="horizontal"
          aria-label="タイムラインの高さ調整（上下ドラッグ／ダブルクリックでリセット）"
          title="上下にドラッグしてタイムラインの高さを調整（ダブルクリックでデフォルトに戻す）"
          onPointerDown={handleDockResizeDown}
          onPointerMove={handleDockResizeMove}
          onPointerUp={handleDockResizeUp}
          onPointerCancel={handleDockResizeUp}
          onDoubleClick={handleDockResizeReset}
        >
          <span className="nle-resize-grip" aria-hidden="true" />
        </div>
      )}

      <dialog className="export-dialog" ref={insertDialog} id="insert-dialog"
        onKeyDown={e => e.stopPropagation()} onCancel={e => { if (busy) e.preventDefault(); }}
        aria-label="V1に素材を挿入">
        {selectedV1Layout && <>
          <h2>V1に素材を挿入</h2>
          <p>#{selectedV1Layout.index + 1}　{selectedV1Layout.clip.title}</p>
          <fieldset disabled={busy}>
            <legend>挿入位置</legend>
            <button type="button" aria-pressed={!after} onClick={() => setAfter(false)}>このカットの前</button>
            <button type="button" aria-pressed={after} onClick={() => setAfter(true)}>このカットの後</button>
          </fieldset>
          <p>後続のV1映像だけが移動します。V2・音声・BGMの開始位置は変わりません。</p>
          <fieldset disabled={busy} style={{flexDirection:'column'}}>
            <legend>挿入する素材</legend>
            <input type="file" hidden accept="video/*" id="insert-file" onChange={async e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setBusy(true);
              setInsertError('');
              try {
                await onImportVideo(file, {id: selectedV1Layout.clip.id, after});
                insertDialog.current?.close();
              } catch (err) {
                setInsertError(err instanceof Error ? err.message : '動画を読み込めませんでした。');
              } finally { setBusy(false); }
            }} />
            <button type="button" onClick={() => document.getElementById('insert-file')?.click()}>
              {busy ? '読み込み中…' : '動画ファイルを選ぶ'}
            </button>
            <button type="button" id="insert-rec" onClick={() => {
              insertDialog.current?.close();
              onInsertRecording({id: selectedV1Layout.clip.id, after});
            }}>新しく録画して挿入</button>
            <select aria-label="既存カットをコピーして挿入" value="" style={{padding:10}} onChange={e => {
              const clip = clips.find(c => c.id === e.target.value);
              if (!clip) return;
              insertDialog.current?.close();
              onInsertCopy(clip, {id: selectedV1Layout.clip.id, after});
            }}>
              <option value="" disabled>既存カットをコピーして挿入…</option>
              {clips.map((clip,i) => <option key={clip.id} value={clip.id}>#{i+1} {clip.title}</option>)}
            </select>
          </fieldset>
          {insertError && <p role="alert">{insertError}</p>}
          <footer><button type="button" disabled={busy} onClick={() => insertDialog.current?.close()}>キャンセル</button></footer>
        </>}
      </dialog>
      {/* Hidden file inputs anchored cleanly inside .nle-dock */}
      <input
        ref={v2InputRef}
        id="input-v2-overlay-file"
        type="file"
        accept="image/*,video/*,.png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov"
        className="sr-only"
        onChange={handleV2UploadChange}
      />
      <input
        ref={a1InputRef}
        id="input-a1-audio-file"
        type="file"
        accept="audio/*,.wav,.mp3,.m4a,.ogg"
        className="sr-only"
        onChange={handleA1UploadChange}
      />
      <input
        ref={a2InputRef}
        id="input-a2-bgm-file"
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg"
        className="sr-only"
        onChange={handleA2UploadChange}
      />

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
            <span className="nle-tc-cuts">
              (V1:{clips.length} V2:{overlayClips.length} A1:{a1Clips.length} A2:{a2Clips.length})
            </span>
          </div>

          <div className="nle-tool-divider" />

          <button
            id="btn-timeline-play-toggle"
            type="button"
            className={`nle-icon-btn ${isPlaying ? 'is-active' : ''}`}
            onClick={handleTogglePlay}
            disabled={totalDuration <= 0 || isExporting}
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
            title="再生ヘッドの位置で V1 / A1 / A2 クリップを分割（レーザーツール）"
          >
            <Scissors size={13} />
            <span>分割</span>
          </button>

          <button
            id="btn-timeline-duplicate"
            type="button"
            className="nle-icon-btn"
            onClick={handleDuplicateSelected}
            disabled={!hasValidSelection || isExporting}
            title="選択クリップを複製"
            aria-label="選択クリップを複製"
          >
            <Copy size={13} />
          </button>

          <button
            id="btn-timeline-delete"
            type="button"
            className="nle-icon-btn is-danger"
            onClick={handleDeleteSelected}
            disabled={!hasValidSelection || isExporting}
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
            disabled={totalDuration <= 0 || isExporting}
          >
            <Play size={12} />
            <span>通しプレビュー</span>
          </button>

          <button
            id="btn-timeline-export"
            type="button"
            className="btn-timeline-export"
            onClick={onExportMerged}
            disabled={totalDuration <= 0 || isExporting || isRecordingVideo}
          >
            {isExporting ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
            <span>
              {isExporting ? `書き出し中 ${exportProgress}%` : '書き出し設定…'}
            </span>
          </button>

          {totalItemsCount > 0 && (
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
                <span className="export-status-text">{exportStatus || '4トラック結合書き出し中...'}</span>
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

      {/* 2. 4-Track Multi-Track NLE Workspace (V2 / V1 / A1 / A2) */}
      {!isCollapsed && (
        <>
          <div className="nle-workspace nle-workspace-4track">
            {/* Left Track Headers Column */}
            <div className="nle-track-headers">
              <div className="nle-ruler-corner">
                <span>TIMELINE • 4TR</span>
              </div>

              {/* V2 Header (Overlay Image / Video) */}
              <div className="nle-track-header nle-row-h nle-header-v2">
                <span className="nle-track-badge badge-v2">V2</span>
                <span className="nle-track-name" title="オーバーレイ画像・動画">
                  重ね
                </span>
                <button
                  id="btn-track-v2-eye"
                  type="button"
                  className={`nle-hdr-toggle ${mixer.v2Visible ? 'is-on' : 'is-off'}`}
                  onClick={() => onUpdateMixer({ v2Visible: !mixer.v2Visible })}
                  title={mixer.v2Visible ? 'V2トラックを非表示' : 'V2トラックを表示'}
                  aria-label="V2トラック表示切替"
                >
                  {mixer.v2Visible ? <Eye size={11} /> : <EyeOff size={11} />}
                </button>
                <button
                  id="btn-v2-upload"
                  type="button"
                  className="nle-hdr-upload is-v2"
                  onClick={() => v2InputRef.current?.click()}
                  disabled={isExporting}
                  title="V2 に画像（出馬表・馬柱・ロゴ）または動画を追加"
                  aria-label="V2素材を追加"
                >
                  <Plus size={11} />
                </button>
              </div>

              {/* V1 Header (Main Video) */}
              <div className="nle-track-header nle-row-h nle-header-v1">
                <span className="nle-track-badge badge-v1">V1</span>
                <span className="nle-track-name" title="メイン映像">
                  映像
                </span>
                <button
                  id="btn-track-v1-eye"
                  type="button"
                  className={`nle-hdr-toggle ${mixer.v1Visible ? 'is-on' : 'is-off'}`}
                  onClick={() => onUpdateMixer({ v1Visible: !mixer.v1Visible })}
                  title={mixer.v1Visible ? 'V1映像を非表示' : 'V1映像を表示'}
                  aria-label="V1映像表示切替"
                >
                  {mixer.v1Visible ? <Eye size={11} /> : <EyeOff size={11} />}
                </button>
                <button
                  id="btn-track-v1-mute"
                  type="button"
                  className={`nle-hdr-toggle ${mixer.v1Muted ? 'is-muted' : 'is-on'}`}
                  onClick={() => onUpdateMixer({ v1Muted: !mixer.v1Muted })}
                  title={mixer.v1Muted ? 'V1音声ミュート解除' : 'V1音声ミュート'}
                  aria-label="V1音声ミュート切替"
                >
                  {mixer.v1Muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                </button>
                <input
                  id="slider-v1-volume"
                  type="range"
                  className="nle-mini-vol is-v1"
                  min={0}
                  max={100}
                  step={5}
                  value={mixer.v1Volume}
                  disabled={isExporting}
                  onChange={(e) => onUpdateMixer({ v1Volume: Number(e.target.value) })}
                  title={`V1 音量: ${mixer.v1Volume}%`}
                  aria-label="V1 音量"
                />
              </div>

              {/* A1 Header (Voice / AivisSpeech) */}
              <div className="nle-track-header nle-row-h nle-header-a1">
                <span className="nle-track-badge badge-a1">A1</span>
                <span className="nle-track-name" title="セリフ・AivisSpeech音声">
                  音声
                </span>
                <button
                  id="btn-track-a1-mute"
                  type="button"
                  className={`nle-hdr-toggle ${mixer.a1Muted ? 'is-muted' : 'is-on'}`}
                  onClick={() => onUpdateMixer({ a1Muted: !mixer.a1Muted })}
                  title={mixer.a1Muted ? 'A1セリフミュート解除' : 'A1セリフミュート'}
                  aria-label="A1セリフミュート切替"
                >
                  {mixer.a1Muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                </button>
                <input
                  id="slider-a1-volume"
                  type="range"
                  className="nle-mini-vol is-a1"
                  min={0}
                  max={150}
                  step={5}
                  value={mixer.a1Volume}
                  disabled={isExporting}
                  onChange={(e) => onUpdateMixer({ a1Volume: Number(e.target.value) })}
                  title={`A1 音量: ${mixer.a1Volume}%`}
                  aria-label="A1 セリフ音量"
                />
                <button
                  id="btn-a1-upload"
                  type="button"
                  className="nle-hdr-upload is-a1"
                  onClick={() => a1InputRef.current?.click()}
                  disabled={isExporting}
                  title="A1 に音声ファイル (WAV / MP3) を追加"
                  aria-label="A1に音声を追加"
                >
                  <Plus size={11} />
                </button>
              </div>

              {/* A2 Header (BGM / SFX) */}
              <div className="nle-track-header nle-row-h nle-header-a2">
                <span className="nle-track-badge badge-a2">A2</span>
                <span className="nle-track-name" title="BGM・効果音">
                  BGM
                </span>
                <button
                  id="btn-track-a2-mute"
                  type="button"
                  className={`nle-hdr-toggle ${mixer.a2Muted ? 'is-muted' : 'is-on'}`}
                  onClick={() => onUpdateMixer({ a2Muted: !mixer.a2Muted })}
                  title={mixer.a2Muted ? 'A2 BGMミュート解除' : 'A2 BGMミュート'}
                  aria-label="A2 BGMミュート切替"
                >
                  {mixer.a2Muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                </button>
                <input
                  id="slider-a2-volume"
                  type="range"
                  className="nle-mini-vol is-a2"
                  min={0}
                  max={100}
                  step={1}
                  value={mixer.a2Volume}
                  disabled={isExporting}
                  onChange={(e) => onUpdateMixer({ a2Volume: Number(e.target.value) })}
                  title={`A2 音量: ${mixer.a2Volume}%`}
                  aria-label="A2 BGM音量"
                />
                <button
                  id="btn-a2-upload"
                  type="button"
                  className="nle-hdr-upload is-a2"
                  onClick={() => a2InputRef.current?.click()}
                  disabled={isExporting}
                  title="A2 に BGM / 効果音 (MP3 / WAV / M4A) を追加"
                  aria-label="A2にBGMを追加"
                >
                  <Plus size={11} />
                </button>
              </div>
            </div>

            {/* Right Horizontally Scrollable Ruler + 4 Lanes */}
            <div ref={lanesScrollRef} className="nle-lanes-scroll">
              <div
                ref={lanesContentRef}
                className="nle-lanes-content"
                style={{ width: `${trackPixelWidth}px` }}
              >
                {/* Sticky Time Ruler */}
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

                {/* V2 Overlay Track Lane (Purple) */}
                <div
                  className={`nle-lane nle-lane-compact nle-lane-v2 ${
                    mixer.v2Visible ? '' : 'is-track-dimmed'
                  }`}
                  role="list"
                  aria-label="V2 オーバーレイ映像・画像トラック"
                  onDragOver={e => { if (dragIndex !== null && !isRecordingVideo && !isExporting) e.preventDefault(); }}
                  onDrop={e => {
                    if (dragIndex === null || !clips[dragIndex]) return;
                    e.preventDefault();
                    const at = Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / pxPerSec);
                    onTransfer({from:'v1', id: clips[dragIndex].id, at: Number(at.toFixed(1))});
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                >
                  {overlayClips.length === 0 ? (
                    <button
                      type="button"
                      className="nle-lane-cta is-v2"
                      onClick={() => v2InputRef.current?.click()}
                      disabled={isExporting}
                    >
                      <Layers size={11} />
                      <span>+ V2 に重ね画像（出馬表・馬柱・ロゴ）や動画を追加（横ドラッグで位置調整）</span>
                    </button>
                  ) : (
                    overlayClips.map((ov) => {
                      const span = Math.max(0.2, ov.trimEnd - ov.trimStart);
                      const leftPx = Math.round((overlayDrag?.id === ov.id ? overlayDrag.time : ov.startTime) * pxPerSec);
                      const widthPx = Math.max(52, Math.round(span * pxPerSec));
                      const isSelected = selectedItem?.track === 'v2' && selectedItem.id === ov.id;

                      return (
                        <div
                          key={ov.id}
                          role="listitem"
                          className={`nle-pos-bar is-v2 ${isSelected ? 'is-selected' : ''}`}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          onPointerDown={(e) => handleV2PointerDown(e, ov, 'move')}
                          onPointerMove={handlePosDragMove}
                          onPointerUp={handlePosDragUp}
                          onPointerCancel={handlePosDragUp}
                          title={`V2: ${ov.title} (${ov.startTime.toFixed(1)}s〜 / ${span.toFixed(1)}秒) — ドラッグで移動・左右端で長さ調整`}
                        >
                          <FadeRampOverlays
                            fadeInSec={ov.fadeInSec}
                            fadeOutSec={ov.fadeOutSec}
                            spanSec={span}
                            pxPerSec={pxPerSec}
                            clipWidthPx={widthPx}
                            variant="video"
                          />

                          <div
                            className="nle-trim-handle nle-trim-handle-left"
                            onPointerDown={(e) => handleV2PointerDown(e, ov, 'trim-left')}
                            onPointerMove={handlePosDragMove}
                            onPointerUp={handlePosDragUp}
                            onPointerCancel={handlePosDragUp}
                            title="左端ドラッグで開始位置と長さを調整"
                          />

                          <div className="nle-pos-inner">
                            {ov.thumbnailUrl ? (
                              <img
                                src={ov.thumbnailUrl}
                                alt={ov.title}
                                className="nle-pos-thumb"
                                draggable={false}
                              />
                            ) : (
                              <ImageIcon size={11} className="nle-pos-icon" />
                            )}
                            <span className="nle-pos-title">{ov.title}</span>
                            <span className="nle-pos-dur">{span.toFixed(1)}s</span>
                          </div>

                          <div
                            className="nle-trim-handle nle-trim-handle-right"
                            onPointerDown={(e) => handleV2PointerDown(e, ov, 'trim-right')}
                            onPointerMove={handlePosDragMove}
                            onPointerUp={handlePosDragUp}
                            onPointerCancel={handlePosDragUp}
                            title="右端ドラッグで表示長さを調整"
                          />
                        </div>
                      );
                    })
                  )}
                </div>

                {/* V1 Main Video Track Lane (Blue) + Cut-Point Transitions */}
                <div
                  className={`nle-lane nle-lane-compact nle-lane-v1 ${
                    mixer.v1Visible ? '' : 'is-track-dimmed'
                  }`}
                  role="list"
                  aria-label="V1 メイン映像トラック"
                >
                  {v1Layouts.length === 0 ? (
                    <div className="nle-empty-lane-hint">
                      <span>上部の「クリップ録画」で映像を V1 に収録（端ドラッグでトリミング・再生ヘッドで分割）</span>
                    </div>
                  ) : (
                    <>
                      {v1Layouts.map(({ clip, index, startSec, span }) => {
                        const widthPx = Math.max(54, Math.round(span * pxPerSec));
                        const leftPx = Math.round(startSec * pxPerSec);
                        const isSelected = selectedItem?.track === 'v1' && selectedItem.id === clip.id;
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
                              onSelectItem({ track: 'v1', id: clip.id });
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              onPreviewSingle(clip.id);
                            }}
                            className={`nle-clip-bar nle-clip-compact ${isSelected ? 'is-selected' : ''} ${
                              isDragging ? 'is-dragging' : ''
                            } ${isDragOver ? 'is-drag-over' : ''}`}
                            style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                            title={`V1 #${index + 1}: ${clip.title} (${span.toFixed(1)}秒)`}
                          >
                            <FadeRampOverlays
                              fadeInSec={clip.fadeInSec}
                              fadeOutSec={clip.fadeOutSec}
                              spanSec={span}
                              pxPerSec={pxPerSec}
                              clipWidthPx={widthPx}
                              variant="video"
                            />

                            <div
                              className="nle-trim-handle nle-trim-handle-left"
                              onPointerDown={(e) => handleV1TrimDown(e, clip, 'left')}
                              onPointerMove={handleV1TrimMove}
                              onPointerUp={handleV1TrimUp}
                              onPointerCancel={handleV1TrimUp}
                              title="左端ドラッグでイン点をトリミング"
                            />

                            <div className="nle-pos-inner">
                              {clip.thumbnailUrl && (
                                <img
                                  src={clip.thumbnailUrl}
                                  alt={clip.title}
                                  className="nle-pos-thumb"
                                  draggable={false}
                                />
                              )}
                              <span className="nle-pos-title">
                                <span className="nle-clip-idx">#{index + 1}</span>
                                {clip.title}
                              </span>
                              <span className="nle-pos-dur">{span.toFixed(1)}s</span>
                            </div>

                            <div
                              className="nle-trim-handle nle-trim-handle-right"
                              onPointerDown={(e) => handleV1TrimDown(e, clip, 'right')}
                              onPointerMove={handleV1TrimMove}
                              onPointerUp={handleV1TrimUp}
                              onPointerCancel={handleV1TrimUp}
                              title="右端ドラッグでアウト点をトリミング"
                            />
                          </div>
                        );
                      })}

                      {/* Cut-Point Transition Badges between adjacent V1 clips */}
                      {v1Layouts.slice(1).map(({ clip, index, startSec }) => {
                        const cutPx = Math.round(startSec * pxPerSec);
                        const trans = clip.transitionIn;
                        const transType: TransitionType = trans?.type ?? 'none';
                        const transDur = trans?.duration ?? 0.4;
                        const hasActive = transType !== 'none';
                        const meta = TRANSITION_OPTIONS.find((t) => t.type === transType);
                        const isOpen = openTransitionClipId === clip.id;
                        const spanPx = hasActive ? Math.max(20, Math.round(transDur * pxPerSec)) : 0;

                        return (
                          <div
                            key={`cut-trans-${clip.id}`}
                            className="nle-cut-trans-anchor"
                            style={{ left: `${cutPx}px` }}
                          >
                            {hasActive && (
                              <div
                                className={`nle-cut-trans-span is-type-${transType}`}
                                style={{ width: `${spanPx}px` }}
                                aria-hidden="true"
                              />
                            )}
                            <button
                              id={`btn-cut-transition-${index}`}
                              type="button"
                              className={`nle-cut-trans-btn ${
                                hasActive ? `is-active is-type-${transType}` : ''
                              } ${isOpen ? 'is-open' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenTransitionClipId((cur) => (cur === clip.id ? null : clip.id));
                              }}
                              disabled={isExporting}
                              title={
                                hasActive
                                  ? `トランジション: ${meta?.label ?? transType} (${transDur.toFixed(1)}s) — クリックして変更`
                                  : `カット点 #${index}→#${index + 1} に映像トランジションを追加`
                              }
                              aria-label={`カット点 ${index} と ${index + 1} のトランジション設定`}
                              aria-expanded={isOpen}
                            >
                              <Sparkles size={9} />
                              {hasActive && (
                                <span className="nle-cut-trans-label">
                                  {meta?.shortLabel ?? transType}
                                </span>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>

                {/* A1 Voice / AivisSpeech Track Lane (Emerald / Cyan) */}
                <div
                  className={`nle-lane nle-lane-compact nle-lane-a1-voice ${
                    mixer.a1Muted ? 'is-track-dimmed' : ''
                  }`}
                  role="list"
                  aria-label="A1 セリフ・AivisSpeech音声トラック"
                >
                  {a1Clips.length === 0 ? (
                    <button
                      type="button"
                      className="nle-lane-cta is-a1"
                      onClick={() => a1InputRef.current?.click()}
                      disabled={isExporting}
                    >
                      <AudioLines size={11} />
                      <span>
                        + 右パネルの「A1へ直出し」またはここをクリックしてセリフ音声 (WAV/MP3) を配置
                      </span>
                    </button>
                  ) : (
                    a1Clips.map((ac) => {
                      const span = Math.max(0.2, ac.trimEnd - ac.trimStart);
                      const leftPx = Math.round(ac.startTime * pxPerSec);
                      const widthPx = Math.max(52, Math.round(span * pxPerSec));
                      const isSelected = selectedItem?.track === 'a1' && selectedItem.id === ac.id;

                      return (
                        <div
                          key={ac.id}
                          role="listitem"
                          className={`nle-pos-bar is-a1 ${isSelected ? 'is-selected' : ''}`}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          onPointerDown={(e) => handleAudioPointerDown(e, ac, 'move')}
                          onPointerMove={handlePosDragMove}
                          onPointerUp={handlePosDragUp}
                          onPointerCancel={handlePosDragUp}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            handleAuditionSingleAudio(ac);
                          }}
                          title={`A1: ${ac.title} (${ac.startTime.toFixed(1)}s〜 / ${span.toFixed(1)}秒) — ドラッグで移動 / ダブルクリックで試聴`}
                        >
                          <div className="nle-mini-waveform" aria-hidden="true">
                            {WAVEFORM_BARS.map((h, i) => (
                              <span key={i} style={{ height: `${h}%` }} />
                            ))}
                          </div>

                          <FadeRampOverlays
                            fadeInSec={ac.fadeInSec}
                            fadeOutSec={ac.fadeOutSec}
                            spanSec={span}
                            pxPerSec={pxPerSec}
                            clipWidthPx={widthPx}
                            variant="audio"
                          />

                          <div
                            className="nle-trim-handle nle-trim-handle-left"
                            onPointerDown={(e) => handleAudioPointerDown(e, ac, 'trim-left')}
                            onPointerMove={handlePosDragMove}
                            onPointerUp={handlePosDragUp}
                            onPointerCancel={handlePosDragUp}
                            title="左端ドラッグで開始位置とイン点を調整"
                          />

                          <div className="nle-pos-inner">
                            <AudioLines size={11} className="nle-pos-icon" />
                            <span className="nle-pos-title">{ac.title}</span>
                            <span className="nle-pos-dur">{span.toFixed(1)}s</span>
                          </div>

                          <div
                            className="nle-trim-handle nle-trim-handle-right"
                            onPointerDown={(e) => handleAudioPointerDown(e, ac, 'trim-right')}
                            onPointerMove={handlePosDragMove}
                            onPointerUp={handlePosDragUp}
                            onPointerCancel={handlePosDragUp}
                            title="右端ドラッグでアウト点を調整"
                          />
                        </div>
                      );
                    })
                  )}
                </div>

                {/* A2 BGM / SFX Track Lane (Green) */}
                <div
                  className={`nle-lane nle-lane-compact nle-lane-a2-bgm ${
                    mixer.a2Muted ? 'is-track-dimmed' : ''
                  }`}
                  role="list"
                  aria-label="A2 BGM・効果音トラック"
                >
                  {a2Clips.length === 0 ? (
                    <button
                      type="button"
                      className="nle-lane-cta is-a2"
                      onClick={() => a2InputRef.current?.click()}
                      disabled={isExporting}
                    >
                      <Music size={11} />
                      <span>+ A2 トラックに BGM / 効果音 (MP3 / WAV / M4A) を読み込む</span>
                    </button>
                  ) : (
                    a2Clips.map((ac) => {
                      const span = Math.max(0.2, ac.trimEnd - ac.trimStart);
                      const leftPx = Math.round(ac.startTime * pxPerSec);
                      const widthPx = Math.max(56, Math.round(span * pxPerSec));
                      const isSelected = selectedItem?.track === 'a2' && selectedItem.id === ac.id;

                      return (
                        <div
                          key={ac.id}
                          role="listitem"
                          className={`nle-pos-bar is-a2 ${isSelected ? 'is-selected' : ''}`}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          onPointerDown={(e) => handleAudioPointerDown(e, ac, 'move')}
                          onPointerMove={handlePosDragMove}
                          onPointerUp={handlePosDragUp}
                          onPointerCancel={handlePosDragUp}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            handleAuditionSingleAudio(ac);
                          }}
                          title={`A2: ${ac.title} (${ac.startTime.toFixed(1)}s〜 / ${span.toFixed(1)}秒) — ドラッグで開始位置移動 / ダブルクリックで試聴`}
                        >
                          <div className="nle-mini-waveform" aria-hidden="true">
                            {WAVEFORM_BARS.map((h, i) => (
                              <span key={i} style={{ height: `${h}%` }} />
                            ))}
                          </div>

                          <FadeRampOverlays
                            fadeInSec={ac.fadeInSec}
                            fadeOutSec={ac.fadeOutSec}
                            spanSec={span}
                            pxPerSec={pxPerSec}
                            clipWidthPx={widthPx}
                            variant="audio"
                          />

                          <div
                            className="nle-trim-handle nle-trim-handle-left"
                            onPointerDown={(e) => handleAudioPointerDown(e, ac, 'trim-left')}
                            onPointerMove={handlePosDragMove}
                            onPointerUp={handlePosDragUp}
                            onPointerCancel={handlePosDragUp}
                            title="左端ドラッグで開始位置とイン点を調整"
                          />

                          <div className="nle-pos-inner">
                            <Music size={11} className="nle-pos-icon" />
                            <span className="nle-pos-title">{ac.title}</span>
                            <span className="nle-pos-dur">{span.toFixed(1)}s</span>
                          </div>

                          <div
                            className="nle-trim-handle nle-trim-handle-right"
                            onPointerDown={(e) => handleAudioPointerDown(e, ac, 'trim-right')}
                            onPointerMove={handlePosDragMove}
                            onPointerUp={handlePosDragUp}
                            onPointerCancel={handlePosDragUp}
                            title="右端ドラッグで終了位置を調整"
                          />
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Playhead Needle across Ruler + V2 + V1 + A1 + A2 */}
                <div
                  id="nle-playhead"
                  className="nle-playhead"
                  style={{ left: `${playheadLeftPx}px` }}
                >
                  <div
                    className="nle-playhead-head"
                    onPointerDown={handleRulerPointerDown}
                    onPointerMove={handleRulerPointerMove}
                    onPointerUp={handleRulerPointerUp}
                    onPointerCancel={handleRulerPointerUp}
                    title="左右にドラッグして再生ヘッドをスクラブ（右モニターに即座に反映）"
                  />
                  <div className="nle-playhead-line" aria-hidden="true" />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Adaptive Compact Selected-Clip Inspector Strip (hidden when no clip selected) */}
          {hasValidSelection && (
            <div className="nle-inspector-strip">
              {selectedV1Layout ? (
              <>
                <div className="nle-insp-left">
                  <span className="nle-insp-badge badge-v1">V1 #{selectedV1Layout.index + 1}</span>
                  <button type="button" className="nle-mini-btn" id="move-v1" disabled={isRecordingVideo || isExporting}
                    style={{whiteSpace:'nowrap',background:'#6945ac',color:'white'}}
                    onClick={() => onTransfer({from:'v1', id: selectedV1Layout.clip.id})}>V2へ移動</button>
                  <button type="button" className="nle-mini-btn" id="btn-insert-v1"
                    style={{whiteSpace:'nowrap',background:'#145b40',color:'white'}}
                    disabled={isRecordingVideo || isExporting}
                    onClick={() => {
                      setAfter(true);
                      setInsertError('');
                      insertDialog.current?.showModal();
                    }}>＋ 挿入</button>
                  <input
                    id="input-selected-clip-title"
                    type="text"
                    className="nle-insp-title-input"
                    value={selectedV1Layout.clip.title}
                    onChange={(e) => onRenameClip(selectedV1Layout.clip.id, e.target.value)}
                    aria-label="V1 クリップタイトル"
                  />
                  <button
                    id="btn-clip-move-left"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => onMoveClip(selectedV1Layout.index, selectedV1Layout.index - 1)}
                    disabled={selectedV1Layout.index === 0 || isExporting}
                    title="前へ移動"
                  >
                    <ArrowLeft size={12} />
                  </button>
                  <button
                    id="btn-clip-move-right"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => onMoveClip(selectedV1Layout.index, selectedV1Layout.index + 1)}
                    disabled={selectedV1Layout.index === clips.length - 1 || isExporting}
                    title="後へ移動"
                  >
                    <ArrowRight size={12} />
                  </button>
                  <button
                    id="btn-clip-single-preview"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => onPreviewSingle(selectedV1Layout.clip.id)}
                    title="このクリップのみ再生"
                  >
                    <Play size={11} />
                  </button>
                </div>

                <div className="nle-insp-trim">
                  <label htmlFor="slider-trim-start">
                    IN <span className="mono-val">{selectedV1Layout.clip.trimStart.toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-trim-start"
                    type="range"
                    min={0}
                    max={Math.max(0, Number((selectedV1Layout.clip.duration - 0.2).toFixed(1)))}
                    step={0.1}
                    value={selectedV1Layout.clip.trimStart}
                    disabled={isExporting || selectedV1Layout.clip.duration <= 0.3}
                    onChange={(e) => {
                      const nextStart = Number(e.target.value);
                      const clamped = Math.min(
                        nextStart,
                        Math.max(0, Number((selectedV1Layout.clip.trimEnd - 0.2).toFixed(1))),
                      );
                      onUpdateClipTrim(selectedV1Layout.clip.id, clamped, selectedV1Layout.clip.trimEnd);
                    }}
                  />
                  <label htmlFor="slider-trim-end">
                    OUT <span className="mono-val">{selectedV1Layout.clip.trimEnd.toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-trim-end"
                    type="range"
                    min={0.2}
                    max={Math.max(0.2, Number(selectedV1Layout.clip.duration.toFixed(1)))}
                    step={0.1}
                    value={selectedV1Layout.clip.trimEnd}
                    disabled={isExporting || selectedV1Layout.clip.duration <= 0.3}
                    onChange={(e) => {
                      const nextEnd = Number(e.target.value);
                      const clamped = Math.max(
                        nextEnd,
                        Math.min(
                          selectedV1Layout.clip.duration,
                          Number((selectedV1Layout.clip.trimStart + 0.2).toFixed(1)),
                        ),
                      );
                      onUpdateClipTrim(selectedV1Layout.clip.id, selectedV1Layout.clip.trimStart, clamped);
                    }}
                  />
                  <label htmlFor="slider-v1-fade-in">
                    フェードIN <span className="mono-val">{(selectedV1Layout.clip.fadeInSec ?? 0).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-v1-fade-in"
                    type="range"
                    className="nle-insp-fade-range"
                    min={0}
                    max={2.0}
                    step={0.1}
                    value={selectedV1Layout.clip.fadeInSec ?? 0}
                    disabled={isExporting}
                    onChange={(e) =>
                      onUpdateClipMeta(selectedV1Layout.clip.id, {
                        fadeInSec: Number(e.target.value),
                      })
                    }
                  />
                  <label htmlFor="slider-v1-fade-out">
                    フェードOUT <span className="mono-val">{(selectedV1Layout.clip.fadeOutSec ?? 0).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-v1-fade-out"
                    type="range"
                    className="nle-insp-fade-range"
                    min={0}
                    max={2.0}
                    step={0.1}
                    value={selectedV1Layout.clip.fadeOutSec ?? 0}
                    disabled={isExporting}
                    onChange={(e) =>
                      onUpdateClipMeta(selectedV1Layout.clip.id, {
                        fadeOutSec: Number(e.target.value),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => {
                      onUpdateClipTrim(selectedV1Layout.clip.id, 0, selectedV1Layout.clip.duration);
                      onUpdateClipMeta(selectedV1Layout.clip.id, { fadeInSec: 0, fadeOutSec: 0 });
                    }}
                    disabled={isExporting}
                    title="トリミングとフェードをリセット"
                  >
                    <RotateCcw size={11} />
                    <span>戻す</span>
                  </button>
                </div>
              </>
            ) : selectedV2Clip ? (
              <>
                <div className="nle-insp-left">
                  <span className="nle-insp-badge badge-v2">V2</span>
                  <button type="button" className="nle-mini-btn" id="move-v2" disabled={isRecordingVideo || isExporting}
                    style={{whiteSpace:'nowrap',background:'#2255ac',color:'white'}}
                    onClick={() => onTransfer({from:'v2', id: selectedV2Clip.id})}>V1へ移動</button>
                  <input
                    id="input-selected-v2-title"
                    type="text"
                    className="nle-insp-title-input"
                    value={selectedV2Clip.title}
                    onChange={(e) => onUpdateOverlayClip(selectedV2Clip.id, { title: e.target.value })}
                    aria-label="V2 クリップタイトル"
                  />
                  <button
                    type="button"
                    className="nle-mini-btn"
                    onClick={() =>
                      onUpdateOverlayClip(selectedV2Clip.id, {
                        fit: selectedV2Clip.fit === 'contain' ? 'cover' : 'contain',
                      })
                    }
                    title="画面フィット方法を切替"
                  >
                    <span>{selectedV2Clip.fit === 'contain' ? '全体表示' : '画面埋め'}</span>
                  </button>
                </div>

                <div className="nle-insp-trim">
                  <label htmlFor="input-v2-start">開始(s)</label>
                  <input
                    id="input-v2-start"
                    type="number"
                    className="nle-insp-num"
                    min={0}
                    step={0.1}
                    value={selectedV2Clip.startTime}
                    onChange={(e) =>
                      onUpdateOverlayClip(selectedV2Clip.id, {
                        startTime: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  <label htmlFor="slider-v2-len">
                    長さ <span className="mono-val">{(selectedV2Clip.trimEnd - selectedV2Clip.trimStart).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-v2-len"
                    type="range"
                    min={0.3}
                    max={Math.max(1, Number((selectedV2Clip.duration - selectedV2Clip.trimStart).toFixed(1)))}
                    step={0.1}
                    value={Number((selectedV2Clip.trimEnd - selectedV2Clip.trimStart).toFixed(1))}
                    onChange={(e) => {
                      const nextSpan = Number(e.target.value);
                      onUpdateOverlayClip(selectedV2Clip.id, {
                        trimEnd: Number(
                          Math.min(selectedV2Clip.duration, selectedV2Clip.trimStart + nextSpan).toFixed(1),
                        ),
                      });
                    }}
                  />
                  <label htmlFor="slider-v2-opacity">
                    不透明 <span className="mono-val">{Math.round(selectedV2Clip.opacity * 100)}%</span>
                  </label>
                  <input
                    id="slider-v2-opacity"
                    type="range"
                    min={15}
                    max={100}
                    step={5}
                    value={Math.round(selectedV2Clip.opacity * 100)}
                    onChange={(e) =>
                      onUpdateOverlayClip(selectedV2Clip.id, {
                        opacity: Number(e.target.value) / 100,
                      })
                    }
                  />
                  <label htmlFor="slider-v2-fade-in">
                    フェードIN <span className="mono-val">{(selectedV2Clip.fadeInSec ?? 0).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-v2-fade-in"
                    type="range"
                    className="nle-insp-fade-range"
                    min={0}
                    max={2.0}
                    step={0.1}
                    value={selectedV2Clip.fadeInSec ?? 0}
                    onChange={(e) =>
                      onUpdateOverlayClip(selectedV2Clip.id, {
                        fadeInSec: Number(e.target.value),
                      })
                    }
                  />
                  <label htmlFor="slider-v2-fade-out">
                    フェードOUT <span className="mono-val">{(selectedV2Clip.fadeOutSec ?? 0).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-v2-fade-out"
                    type="range"
                    className="nle-insp-fade-range"
                    min={0}
                    max={2.0}
                    step={0.1}
                    value={selectedV2Clip.fadeOutSec ?? 0}
                    onChange={(e) =>
                      onUpdateOverlayClip(selectedV2Clip.id, {
                        fadeOutSec: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </>
            ) : selectedAudioClip ? (
              <>
                <div className="nle-insp-left">
                  <span
                    className={`nle-insp-badge ${
                      selectedAudioClip.track === 'a1' ? 'badge-a1' : 'badge-a2'
                    }`}
                  >
                    {selectedAudioClip.track.toUpperCase()}
                  </span>
                  <input
                    id="input-selected-audio-title"
                    type="text"
                    className="nle-insp-title-input"
                    value={selectedAudioClip.title}
                    onChange={(e) =>
                      onUpdateAudioClip(selectedAudioClip.id, { title: e.target.value })
                    }
                    aria-label="選択音声クリップのタイトル"
                  />
                  <button
                    id="btn-audio-single-preview"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => handleAuditionSingleAudio(selectedAudioClip)}
                    title="この音声クリップを試聴"
                  >
                    <Play size={11} />
                    <span>試聴</span>
                  </button>
                </div>

                <div className="nle-insp-trim">
                  <label htmlFor="input-audio-start">開始(s)</label>
                  <input
                    id="input-audio-start"
                    type="number"
                    className="nle-insp-num"
                    min={0}
                    step={0.1}
                    value={selectedAudioClip.startTime}
                    onChange={(e) =>
                      onUpdateAudioClip(selectedAudioClip.id, {
                        startTime: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  <label htmlFor="slider-audio-in">
                    IN <span className="mono-val">{selectedAudioClip.trimStart.toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-audio-in"
                    type="range"
                    min={0}
                    max={Math.max(0, Number((selectedAudioClip.duration - 0.2).toFixed(1)))}
                    step={0.1}
                    value={selectedAudioClip.trimStart}
                    onChange={(e) => {
                      const nextIn = Math.min(
                        Number(e.target.value),
                        Math.max(0, Number((selectedAudioClip.trimEnd - 0.2).toFixed(1))),
                      );
                      onUpdateAudioClip(selectedAudioClip.id, { trimStart: nextIn });
                    }}
                  />
                  <label htmlFor="slider-audio-out">
                    OUT <span className="mono-val">{selectedAudioClip.trimEnd.toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-audio-out"
                    type="range"
                    min={0.2}
                    max={Math.max(0.2, Number(selectedAudioClip.duration.toFixed(1)))}
                    step={0.1}
                    value={selectedAudioClip.trimEnd}
                    onChange={(e) => {
                      const nextOut = Math.max(
                        Number(e.target.value),
                        Math.min(
                          selectedAudioClip.duration,
                          Number((selectedAudioClip.trimStart + 0.2).toFixed(1)),
                        ),
                      );
                      onUpdateAudioClip(selectedAudioClip.id, { trimEnd: nextOut });
                    }}
                  />
                  <label htmlFor="slider-audio-vol">
                    音量 <span className="mono-val">{selectedAudioClip.volume}%</span>
                  </label>
                  <input
                    id="slider-audio-vol"
                    type="range"
                    min={0}
                    max={150}
                    step={5}
                    value={selectedAudioClip.volume}
                    onChange={(e) =>
                      onUpdateAudioClip(selectedAudioClip.id, { volume: Number(e.target.value) })
                    }
                  />
                  <label htmlFor="slider-audio-fade-in">
                    フェードIN <span className="mono-val">{(selectedAudioClip.fadeInSec ?? 0).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-audio-fade-in"
                    type="range"
                    className="nle-insp-fade-range"
                    min={0}
                    max={3.0}
                    step={0.1}
                    value={selectedAudioClip.fadeInSec ?? 0}
                    onChange={(e) =>
                      onUpdateAudioClip(selectedAudioClip.id, {
                        fadeInSec: Number(e.target.value),
                      })
                    }
                  />
                  <label htmlFor="slider-audio-fade-out">
                    フェードOUT <span className="mono-val">{(selectedAudioClip.fadeOutSec ?? 0).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-audio-fade-out"
                    type="range"
                    className="nle-insp-fade-range"
                    min={0}
                    max={3.0}
                    step={0.1}
                    value={selectedAudioClip.fadeOutSec ?? 0}
                    onChange={(e) =>
                      onUpdateAudioClip(selectedAudioClip.id, {
                        fadeOutSec: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </>
            ) : null}

              <button
                id="btn-inspector-close"
                type="button"
                className="nle-mini-btn nle-insp-close-btn"
                onClick={() => onSelectItem(null)}
                title="詳細バーを閉じる（選択解除）"
                aria-label="詳細バーを閉じる"
              >
                <X size={11} />
              </button>
            </div>
          )}

          {/* Floating Cut-Point Transition Picker Popover */}
          {(() => {
            const targetLayout = openTransitionClipId
              ? v1Layouts.find((l) => l.clip.id === openTransitionClipId && l.index > 0) ?? null
              : null;
            if (!targetLayout) return null;
            const prevClip = v1Layouts[targetLayout.index - 1]?.clip;
            const curTrans: ClipTransition = targetLayout.clip.transitionIn ?? {
              type: 'none',
              duration: 0.4,
            };

            return (
              <div
                id="nle-transition-popover"
                className="nle-transition-popover"
                role="dialog"
                aria-label="カット点トランジション設定"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="nle-trans-pop-header">
                  <div className="nle-trans-pop-title">
                    <Sparkles size={13} />
                    <span>
                      カット点トランジション（#{targetLayout.index}{' '}
                      {prevClip?.title.slice(0, 10) ?? ''} → #{targetLayout.index + 1}{' '}
                      {targetLayout.clip.title.slice(0, 10)}）
                    </span>
                  </div>
                  <button
                    id="btn-trans-popover-close"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => setOpenTransitionClipId(null)}
                    aria-label="閉じる"
                  >
                    <X size={12} />
                  </button>
                </div>

                <div className="nle-trans-options-grid">
                  {TRANSITION_OPTIONS.map((opt) => {
                    const isActive = curTrans.type === opt.type;
                    return (
                      <button
                        key={opt.type}
                        id={`btn-trans-opt-${opt.type}`}
                        type="button"
                        className={`nle-trans-opt-btn is-type-${opt.type} ${isActive ? 'is-active' : ''}`}
                        onClick={() => {
                          onUpdateClipMeta(targetLayout.clip.id, {
                            transitionIn: {
                              type: opt.type,
                              duration: curTrans.duration || 0.4,
                            },
                          });
                        }}
                      >
                        <span className="nle-trans-opt-name">{opt.label}</span>
                        <span className="nle-trans-opt-desc">{opt.description}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="nle-trans-dur-row">
                  <label htmlFor="slider-trans-duration">
                    トランジション長さ{' '}
                    <span className="mono-val">{(curTrans.duration || 0.4).toFixed(1)}s</span>
                  </label>
                  <input
                    id="slider-trans-duration"
                    type="range"
                    min={0.2}
                    max={1.0}
                    step={0.1}
                    value={curTrans.duration || 0.4}
                    disabled={curTrans.type === 'none'}
                    onChange={(e) => {
                      onUpdateClipMeta(targetLayout.clip.id, {
                        transitionIn: {
                          type: curTrans.type,
                          duration: Number(e.target.value),
                        },
                      });
                    }}
                  />
                  <button
                    id="btn-trans-preview-cut"
                    type="button"
                    className="nle-mini-btn"
                    onClick={() => {
                      const previewStart = Math.max(0, Number((targetLayout.startSec - 0.8).toFixed(2)));
                      onPlayheadChange(previewStart);
                      onIsPlayingChange(true);
                      setOpenTransitionClipId(null);
                    }}
                    title="カット点の少し手前から再生してトランジションを確認"
                  >
                    <Play size={11} />
                    <span>この境界を確認再生</span>
                  </button>
                </div>
              </div>
            );
          })()}
        </>
      )}
    </section>
  );
}
