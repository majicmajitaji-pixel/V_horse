import { useState } from 'react';
import {
  Volume2,
  Play,
  Square,
  SkipForward,
  Download,
  RefreshCw,
  Eye,
  EyeOff,
  Trash2,
  Cloud,
  Server,
  Link2,
  RotateCcw,
  ListPlus,
  AudioLines,
} from 'lucide-react';
import type {
  AivisSpeakerStyle,
  AivisTimelineInsertMode,
  AivisTtsSettings,
} from '../types';

interface AivisTtsSectionProps {
  settings: AivisTtsSettings;
  onUpdateSettings: (patch: Partial<AivisTtsSettings>) => void;
  onClearSavedCredentials: () => void;
  speakers: AivisSpeakerStyle[];
  isLoadingSpeakers: boolean;
  isSynthesizing: boolean;
  isPlayingTts: boolean;
  ttsError: string | null;
  ttsStatus: string | null;
  scriptLines: string[];
  currentLineIndex: number;
  onResetLineIndex: () => void;
  onFetchSpeakers: () => void;
  onSpeakFull: () => void;
  onSpeakNextLine: () => void;
  onStopSpeaking: () => void;
  onSaveWav: () => void;
  // Direct-to-timeline (A1) export
  playheadSec: number;
  insertMode: AivisTimelineInsertMode;
  onInsertModeChange: (mode: AivisTimelineInsertMode) => void;
  onAddToTimelineSingle: () => void;
  onAddLinesToTimelineBatch: () => void;
}

function formatShortTc(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const rem = safe - m * 60;
  const s = Math.floor(rem);
  const t = Math.floor((rem - s) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`;
}

export function AivisTtsSection({
  settings,
  onUpdateSettings,
  onClearSavedCredentials,
  speakers,
  isLoadingSpeakers,
  isSynthesizing,
  isPlayingTts,
  ttsError,
  ttsStatus,
  scriptLines,
  currentLineIndex,
  onResetLineIndex,
  onFetchSpeakers,
  onSpeakFull,
  onSpeakNextLine,
  onStopSpeaking,
  onSaveWav,
  playheadSec,
  insertMode,
  onInsertModeChange,
  onAddToTimelineSingle,
  onAddLinesToTimelineBatch,
}: AivisTtsSectionProps) {
  const [showApiKey, setShowApiKey] = useState(false);

  const nextLinePreview =
    scriptLines.length > 0 ? scriptLines[currentLineIndex % scriptLines.length] : null;

  return (
    <section className="panel-section panel-tts" aria-label="セリフ読み上げ（AivisSpeech）">
      <div className="section-heading">
        <Volume2 size={15} />
        <h2>セリフ読み上げ（AivisSpeech）</h2>
        <span className={`live-tag ${isPlayingTts ? 'is-talking' : ''}`}>
          {isSynthesizing ? '合成中...' : isPlayingTts ? '読み上げ中' : '待機中'}
        </span>
      </div>

      {/* Connection Mode Switch */}
      <div className="tts-mode-switch" role="group" aria-label="AivisSpeech接続モード">
        <button
          id="btn-tts-mode-local"
          type="button"
          className={`tts-mode-btn ${settings.connectionMode === 'local' ? 'is-active' : ''}`}
          onClick={() => onUpdateSettings({ connectionMode: 'local' })}
        >
          <Server size={13} />
          <span>ローカル / トンネル</span>
        </button>
        <button
          id="btn-tts-mode-cloud"
          type="button"
          className={`tts-mode-btn ${settings.connectionMode === 'cloud' ? 'is-active' : ''}`}
          onClick={() => onUpdateSettings({ connectionMode: 'cloud' })}
        >
          <Cloud size={13} />
          <span>Aivis Cloud API</span>
        </button>
      </div>

      {/* Local / Tunnel Connection Inputs */}
      {settings.connectionMode === 'local' ? (
        <div className="tts-conn-box">
          <div className="tts-field">
            <label htmlFor="input-aivis-url">接続先ベースURL（VOICEVOX互換）</label>
            <div className="tts-url-row">
              <input
                id="input-aivis-url"
                type="text"
                inputMode="url"
                placeholder="/aivis-api または https://..."
                value={settings.localBaseUrl}
                onChange={(e) => onUpdateSettings({ localBaseUrl: e.target.value })}
              />
              <button
                id="btn-fetch-speakers"
                type="button"
                className="btn-secondary tts-fetch-btn"
                onClick={onFetchSpeakers}
                disabled={isLoadingSpeakers}
                title="接続先から話者一覧（/speakers）を取得"
              >
                <RefreshCw size={13} className={isLoadingSpeakers ? 'spin' : ''} />
                <span>話者取得</span>
              </button>
            </div>
          </div>

          <div className="tts-field">
            <label htmlFor="select-aivis-speaker">話者 / スタイル</label>
            {speakers.length > 0 ? (
              <select
                id="select-aivis-speaker"
                value={settings.selectedStyleId}
                onChange={(e) => onUpdateSettings({ selectedStyleId: Number(e.target.value) })}
              >
                {speakers.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="tts-speaker-fallback">
                <select id="select-aivis-speaker" disabled value="">
                  <option value="">「話者取得」を押して話者一覧を読み込み</option>
                </select>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="tts-conn-box">
          <div className="tts-field">
            <label htmlFor="input-aivis-api-key">Aivis Cloud APIキー（ブラウザ内保存）</label>
            <div className="tts-secret-row">
              <input
                id="input-aivis-api-key"
                type={showApiKey ? 'text' : 'password'}
                autoComplete="off"
                placeholder="aivis_..."
                value={settings.cloudApiKey}
                onChange={(e) => onUpdateSettings({ cloudApiKey: e.target.value })}
              />
              <button
                type="button"
                className="btn-icon-subtle"
                onClick={() => setShowApiKey((prev) => !prev)}
                aria-label={showApiKey ? 'APIキーを隠す' : 'APIキーを表示'}
              >
                {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div className="tts-cloud-grid">
            <div className="tts-field">
              <label htmlFor="input-aivis-model-uuid">モデルUUID（AivisHub）</label>
              <input
                id="input-aivis-model-uuid"
                type="text"
                autoComplete="off"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={settings.cloudModelUuid}
                onChange={(e) => onUpdateSettings({ cloudModelUuid: e.target.value })}
              />
            </div>
            <div className="tts-field">
              <label htmlFor="input-aivis-style-id">スタイルID</label>
              <input
                id="input-aivis-style-id"
                type="text"
                inputMode="numeric"
                placeholder="任意"
                value={settings.cloudStyleId}
                onChange={(e) => onUpdateSettings({ cloudStyleId: e.target.value })}
              />
            </div>
          </div>
        </div>
      )}

      {/* Speed & Intonation Sliders */}
      <div className="tts-sliders-grid">
        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-tts-speed">話速 (speedScale)</label>
            <span className="mono-val">{settings.speedScale.toFixed(2)}x</span>
          </div>
          <input
            id="slider-tts-speed"
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={settings.speedScale}
            onChange={(e) => onUpdateSettings({ speedScale: Number(e.target.value) })}
          />
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-tts-intonation">抑揚 (intonation)</label>
            <span className="mono-val">{settings.intonationScale.toFixed(2)}</span>
          </div>
          <input
            id="slider-tts-intonation"
            type="range"
            min={0.0}
            max={2.0}
            step={0.05}
            value={settings.intonationScale}
            onChange={(e) => onUpdateSettings({ intonationScale: Number(e.target.value) })}
          />
        </div>
      </div>

      {/* Multi-line Script Input */}
      <div className="tts-field">
        <div className="slider-header">
          <label htmlFor="textarea-tts-script">セリフ入力（1行＝1セリフ）</label>
          <div className="slider-right-group">
            <span className="mono-val">
              {scriptLines.length > 0
                ? `${(currentLineIndex % scriptLines.length) + 1} / ${scriptLines.length}行目`
                : '0行'}
            </span>
            {scriptLines.length > 1 && (
              <button
                type="button"
                className="btn-link-reset"
                onClick={onResetLineIndex}
                title="1行目に戻す"
              >
                <RotateCcw size={11} />
                <span>先頭へ</span>
              </button>
            )}
          </div>
        </div>
        <textarea
          id="textarea-tts-script"
          rows={3}
          placeholder="喋らせたいセリフを入力（複数行で「次を喋る」に対応）"
          value={settings.scriptText}
          onChange={(e) => onUpdateSettings({ scriptText: e.target.value })}
        />
      </div>

      {/* Playback & WAV Export Actions */}
      <div className="tts-actions-grid">
        <button
          id="btn-tts-speak"
          type="button"
          className={`btn-primary ${isPlayingTts ? 'is-recording' : ''}`}
          onClick={isPlayingTts ? onStopSpeaking : onSpeakFull}
          disabled={isSynthesizing}
        >
          {isPlayingTts ? <Square size={14} /> : <Play size={14} />}
          <span>{isPlayingTts ? '停止' : isSynthesizing ? '合成中...' : '喋らせる（再生）'}</span>
        </button>

        <button
          id="btn-tts-next"
          type="button"
          className="btn-secondary"
          onClick={onSpeakNextLine}
          disabled={isSynthesizing || scriptLines.length === 0}
          title={nextLinePreview ? `次: ${nextLinePreview}` : '次の行を再生'}
        >
          <SkipForward size={14} />
          <span>次を喋る</span>
        </button>

        <button
          id="btn-tts-save-wav"
          type="button"
          className="btn-secondary"
          onClick={onSaveWav}
          disabled={isSynthesizing || settings.scriptText.trim() === ''}
          title="入力セリフの音声を WAV ファイルとして保存"
        >
          <Download size={14} />
          <span>WAV保存</span>
        </button>
      </div>

      {/* Direct-to-Timeline (A1 Track) Export */}
      <div className="tts-timeline-direct-box">
        <div className="tts-direct-header">
          <span className="tts-direct-label">
            <AudioLines size={12} />
            <span>A1 タイムライン直出し</span>
          </span>
          <div className="tts-insert-mode-toggle" role="group" aria-label="A1配置位置">
            <button
              id="btn-tts-insert-playhead"
              type="button"
              className={`tts-insert-pill ${insertMode === 'playhead' ? 'is-active' : ''}`}
              onClick={() => onInsertModeChange('playhead')}
              title="タイムラインの現在再生ヘッド位置に配置"
            >
              ヘッド {formatShortTc(playheadSec)}
            </button>
            <button
              id="btn-tts-insert-a1-end"
              type="button"
              className={`tts-insert-pill ${insertMode === 'a1-end' ? 'is-active' : ''}`}
              onClick={() => onInsertModeChange('a1-end')}
              title="A1トラックの末尾に連続して配置"
            >
              A1末尾
            </button>
          </div>
        </div>

        <div className="tts-direct-actions">
          <button
            id="btn-tts-add-timeline"
            type="button"
            className="btn-tts-direct-a1"
            onClick={onAddToTimelineSingle}
            disabled={isSynthesizing || settings.scriptText.trim() === ''}
            title="入力セリフを WAV 生成して A1 トラックに直接配置＆保存"
          >
            <ListPlus size={14} />
            <span>
              {isSynthesizing ? '生成中...' : 'タイムラインに追加（A1へ直出し）'}
            </span>
          </button>

          {scriptLines.length > 1 && (
            <button
              id="btn-tts-add-timeline-lines"
              type="button"
              className="btn-tts-direct-batch"
              onClick={onAddLinesToTimelineBatch}
              disabled={isSynthesizing}
              title={`入力中の ${scriptLines.length} 行を1行ずつ WAV 生成して A1 へ連続配置`}
            >
              <span>1行ずつ連続配置 ({scriptLines.length}行)</span>
            </button>
          )}
        </div>
      </div>

      {/* Sync with Flip Board Toggle */}
      <div className="tts-footer-row">
        <label className="tts-sync-toggle" htmlFor="chk-tts-sync-flip">
          <input
            id="chk-tts-sync-flip"
            type="checkbox"
            checked={settings.syncWithFlip}
            onChange={(e) => onUpdateSettings({ syncWithFlip: e.target.checked })}
          />
          <Link2 size={13} />
          <span>フリップめくりと連動して喋る</span>
        </label>

        <button
          id="btn-tts-clear-storage"
          type="button"
          className="btn-link-reset"
          onClick={onClearSavedCredentials}
          title="localStorageに保存されたURL・APIキーを消去"
        >
          <Trash2 size={11} />
          <span>保存情報クリア</span>
        </button>
      </div>

      {ttsError && (
        <p id="tts-error-banner" className="mic-error" role="alert">
          {ttsError}
        </p>
      )}

      {ttsStatus && !ttsError && (
        <p id="tts-status-banner" className="tts-status-msg">
          {ttsStatus}
        </p>
      )}

      <p className="tts-security-note">
        接続先URL・APIキーはコードに含めず、お使いのブラウザ（localStorage）にのみ保存されます。
      </p>
    </section>
  );
}
