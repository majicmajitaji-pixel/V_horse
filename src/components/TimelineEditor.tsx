import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Download,
  Film,
  GripVertical,
  Loader2,
  Music,
  Play,
  RotateCcw,
  Scissors,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { TimelineClip } from '../types';

interface TimelineEditorProps {
  clips: TimelineClip[];
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  onRenameClip: (id: string, title: string) => void;
  onUpdateClipTrim: (id: string, trimStart: number, trimEnd: number) => void;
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
  onBgmFileChange: (file: File | null) => void;
  onBgmVolumeChange: (volume: number) => void;
  // Merged export controls
  isExporting: boolean;
  exportProgress: number;
  exportStatus: string;
  exportError: string | null;
  mergedVideoUrl: string | null;
  mergedVideoExt: string;
  onExportMerged: () => void;
  onCancelExport: () => void;
  // Layout collapse (desktop)
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  isMobileVisible: boolean;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatShortSec(sec: number): string {
  return `${Math.max(0, sec).toFixed(1)}秒`;
}

export function TimelineEditor({
  clips,
  selectedClipId,
  onSelectClip,
  onRenameClip,
  onUpdateClipTrim,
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
  onBgmFileChange,
  onBgmVolumeChange,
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
}: TimelineEditorProps) {
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => {
    if (clips.length === 0) setConfirmClear(false);
  }, [clips.length]);

  const totalTrimmedSec = useMemo(
    () =>
      clips.reduce((acc, c) => {
        const span = Math.max(0.1, c.trimEnd - c.trimStart);
        return acc + span;
      }, 0),
    [clips],
  );

  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) ?? clips[0] ?? null,
    [clips, selectedClipId],
  );

  const handleBgmInputChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0] ?? null;
    if (file) {
      onBgmFileChange(file);
    }
    ev.target.value = '';
  };

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    onClearAllClips();
  };

  const selectedStartPct =
    selectedClip && selectedClip.duration > 0
      ? (selectedClip.trimStart / selectedClip.duration) * 100
      : 0;
  const selectedEndPct =
    selectedClip && selectedClip.duration > 0
      ? (selectedClip.trimEnd / selectedClip.duration) * 100
      : 100;

  return (
    <section
      id="timeline-editor-dock"
      className={`timeline-dock ${isCollapsed ? 'is-collapsed' : ''} ${
        isMobileVisible ? 'is-mobile-active' : ''
      }`}
      aria-label="簡易タイムライン編集"
    >
      {/* Top Bar */}
      <div className="timeline-header">
        <div className="timeline-header-left">
          <div className="timeline-title-group">
            <Film size={15} />
            <h2>タイムライン編集</h2>
            <span id="timeline-stats-badge" className="timeline-stats-badge">
              {clips.length}カット / 合計 {formatShortSec(totalTrimmedSec)}
            </span>
          </div>

          <button
            id="btn-timeline-clip-rec"
            type="button"
            className={`btn-timeline-rec ${isRecordingVideo ? 'is-recording' : ''}`}
            onClick={isRecordingVideo ? onStopClipRecording : onStartClipRecording}
            disabled={(!isVideoRecordSupported && !isRecordingVideo) || isExporting}
          >
            {isRecordingVideo ? <Square size={12} /> : <Circle size={12} />}
            <span>
              {isRecordingVideo
                ? `REC ${formatTimer(recordedElapsedSec)} 停止・保存`
                : 'クリップ録画'}
            </span>
          </button>
        </div>

        <div className="timeline-header-actions">
          <button
            id="btn-timeline-preview"
            type="button"
            className="btn-secondary btn-timeline-action"
            onClick={onPreviewAll}
            disabled={clips.length === 0 || isExporting}
          >
            <Play size={13} />
            <span>通しプレビュー</span>
          </button>

          <button
            id="btn-timeline-export"
            type="button"
            className="btn-timeline-export"
            onClick={onExportMerged}
            disabled={clips.length === 0 || isExporting || isRecordingVideo}
          >
            {isExporting ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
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
              title="保存済みの全クリップをクリア"
            >
              <Trash2 size={13} />
              <span>{confirmClear ? '本当にすべてクリア' : 'すべてクリア'}</span>
            </button>
          )}

          <button
            id="btn-timeline-collapse"
            type="button"
            className="btn-timeline-collapse"
            onClick={onToggleCollapsed}
            aria-label={isCollapsed ? 'タイムラインを開く' : 'タイムラインを折りたたむ'}
            title={isCollapsed ? 'タイムラインを展開' : 'タイムラインを折りたたむ'}
          >
            {isCollapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {/* Export Progress / Result / Error Banner */}
      {(isExporting || exportError || mergedVideoUrl) && (
        <div className="timeline-export-banner">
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
              <div className="export-progress-track" role="progressbar" aria-valuenow={exportProgress} aria-valuemin={0} aria-valuemax={100}>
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

      {/* Collapsible Editor Body */}
      {!isCollapsed && (
        <div className="timeline-body">
          {/* Clip Strip */}
          {clips.length === 0 ? (
            <div className="timeline-empty-state">
              <p>
                まだクリップがありません。ステージを整えて<strong>「クリップ録画」</strong>
                を押すと、カットごとに自動保存（IndexedDB）され、ここで並べ替え・トリミング・BGM付き結合書き出しができます。
              </p>
            </div>
          ) : (
            <div className="timeline-clip-strip" role="list" aria-label="収録クリップ一覧">
              {clips.map((clip, idx) => {
                const trimmedLen = Math.max(0.1, clip.trimEnd - clip.trimStart);
                const isSelected = selectedClip?.id === clip.id;
                const isDragging = dragIndex === idx;
                const isDragOver = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;

                return (
                  <div
                    key={clip.id}
                    role="listitem"
                    draggable={!isExporting}
                    onDragStart={(e) => {
                      setDragIndex(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverIndex !== idx) setDragOverIndex(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverIndex === idx) setDragOverIndex(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null && dragIndex !== idx) {
                        onMoveClip(dragIndex, idx);
                      }
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    onClick={() => onSelectClip(clip.id)}
                    className={`clip-card ${isSelected ? 'is-selected' : ''} ${
                      isDragging ? 'is-dragging' : ''
                    } ${isDragOver ? 'is-drag-over' : ''}`}
                  >
                    <div className="clip-card-thumb-wrap">
                      {clip.thumbnailUrl ? (
                        <img
                          src={clip.thumbnailUrl}
                          alt={clip.title}
                          className="clip-card-thumb"
                          draggable={false}
                        />
                      ) : (
                        <div className="clip-card-thumb-placeholder">
                          <Film size={18} />
                        </div>
                      )}
                      <span className="clip-order-badge">#{idx + 1}</span>
                      <span className="clip-drag-handle" title="ドラッグで順番を入れ替え">
                        <GripVertical size={12} />
                      </span>
                      <span className="clip-duration-badge">{trimmedLen.toFixed(1)}s</span>
                      <button
                        type="button"
                        className="clip-play-overlay"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPreviewSingle(clip.id);
                        }}
                        title="このクリップを個別プレビュー"
                        aria-label={`${clip.title} を再生`}
                      >
                        <Play size={13} />
                      </button>
                    </div>

                    <div className="clip-card-meta">
                      <input
                        type="text"
                        className="clip-title-input"
                        value={clip.title}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onRenameClip(clip.id, e.target.value)}
                        aria-label={`クリップ${idx + 1}のタイトル`}
                      />

                      <div className="clip-card-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="clip-mini-btn"
                          onClick={() => onMoveClip(idx, idx - 1)}
                          disabled={idx === 0 || isExporting}
                          title="前へ移動"
                          aria-label="前へ移動"
                        >
                          <ArrowLeft size={12} />
                        </button>
                        <button
                          type="button"
                          className="clip-mini-btn"
                          onClick={() => onMoveClip(idx, idx + 1)}
                          disabled={idx === clips.length - 1 || isExporting}
                          title="後へ移動"
                          aria-label="後へ移動"
                        >
                          <ArrowRight size={12} />
                        </button>
                        <button
                          type="button"
                          className="clip-mini-btn"
                          onClick={() => onDuplicateClip(clip.id)}
                          disabled={isExporting}
                          title="クリップを複製"
                          aria-label="クリップを複製"
                        >
                          <Copy size={12} />
                        </button>
                        <button
                          type="button"
                          className="clip-mini-btn is-danger"
                          onClick={() => onDeleteClip(clip.id)}
                          disabled={isExporting}
                          title="クリップを削除"
                          aria-label="クリップを削除"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Utility Bar: Trim Inspector + BGM Track */}
          <div className="timeline-tools-row">
            {/* Trim Inspector */}
            <div className="trim-inspector">
              <div className="trim-header">
                <span className="trim-title">
                  <Scissors size={13} />
                  <span>
                    前後トリミング
                    {selectedClip ? `：${selectedClip.title}` : ''}
                  </span>
                </span>
                {selectedClip && (
                  <div className="trim-meta-right">
                    <span className="mono-val">
                      有効 {(selectedClip.trimEnd - selectedClip.trimStart).toFixed(1)}秒 / 元{' '}
                      {selectedClip.duration.toFixed(1)}秒
                    </span>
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
                )}
              </div>

              {selectedClip ? (
                <>
                  <div className="trim-range-bar" aria-hidden="true">
                    <div
                      className="trim-range-active"
                      style={{
                        left: `${Math.max(0, Math.min(100, selectedStartPct))}%`,
                        width: `${Math.max(2, Math.min(100, selectedEndPct - selectedStartPct))}%`,
                      }}
                    />
                  </div>
                  <div className="trim-sliders-grid">
                    <div className="trim-slider-item">
                      <label htmlFor="slider-trim-start">
                        開始 <span className="mono-val">{selectedClip.trimStart.toFixed(1)}s</span>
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
                    </div>
                    <div className="trim-slider-item">
                      <label htmlFor="slider-trim-end">
                        終了 <span className="mono-val">{selectedClip.trimEnd.toFixed(1)}s</span>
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
                    </div>
                  </div>
                </>
              ) : (
                <p className="trim-empty-hint">
                  クリップを選択すると開始・終了位置（秒）をスライダーでカットできます。
                </p>
              )}
            </div>

            {/* BGM Track */}
            <div className="bgm-track-bar">
              <div className="bgm-header">
                <span className="trim-title">
                  <Music size={13} />
                  <span>BGMトラック（任意）</span>
                </span>
                <span className="mono-val">音量 {bgmVolume}%</span>
              </div>

              <div className="bgm-controls-row">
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
                  className="btn-secondary btn-bgm-pick"
                  onClick={() => bgmInputRef.current?.click()}
                  disabled={isExporting}
                >
                  <Upload size={13} />
                  <span>{bgmFile ? 'BGMを変更' : 'MP3/WAVを読込'}</span>
                </button>

                {bgmFile ? (
                  <div className="bgm-file-pill">
                    <span className="file-name-truncate" title={bgmFile.name}>
                      {bgmFile.name}
                    </span>
                    <button
                      id="btn-bgm-clear"
                      type="button"
                      className="bgm-remove-btn"
                      onClick={() => onBgmFileChange(null)}
                      disabled={isExporting}
                      aria-label="BGMを削除"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <span className="bgm-empty-label">未設定（音声のみ）</span>
                )}
              </div>

              <div className="bgm-vol-row">
                <label htmlFor="slider-bgm-volume">BGM音量</label>
                <input
                  id="slider-bgm-volume"
                  type="range"
                  min={0}
                  max={50}
                  step={1}
                  value={bgmVolume}
                  disabled={isExporting}
                  onChange={(e) => onBgmVolumeChange(Number(e.target.value))}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
