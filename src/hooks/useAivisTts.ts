import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AivisSpeakerStyle, AivisTtsSettings } from '../types';
import { encodeAudioBufferToWav } from '../utils/wavEncoder';

const STORAGE_KEY = 'vhorse_aivis_settings_v1';
const AIVIS_CLOUD_ENDPOINT = 'https://api.aivis-project.com/v1/tts/synthesize';

const DEFAULT_SCRIPT = [
  'こんにちは！今週の注目レース予想をお届けします！',
  '本命は内枠先行と上がり最速が魅力のターフプリンセスです！',
  '単勝一点と馬連で的中を狙っていきましょう！',
].join('\n');

const LEGACY_LOCAL_URL = 'http://127.0.0.1:10101';
const LOCAL_PROXY_PATH = '/aivis-api';

function isLocalDevHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function getDefaultLocalBaseUrl(): string {
  return isLocalDevHost() ? LOCAL_PROXY_PATH : LEGACY_LOCAL_URL;
}

const DEFAULT_SETTINGS: AivisTtsSettings = {
  connectionMode: 'local',
  localBaseUrl: LEGACY_LOCAL_URL,
  cloudApiKey: '',
  cloudModelUuid: '',
  cloudStyleId: '',
  selectedStyleId: 0,
  speedScale: 1.0,
  intonationScale: 1.0,
  scriptText: DEFAULT_SCRIPT,
  syncWithFlip: false,
};

function loadInitialSettings(): AivisTtsSettings {
  const defaultLocalUrl = getDefaultLocalBaseUrl();
  const baseDefaults: AivisTtsSettings = {
    ...DEFAULT_SETTINGS,
    localBaseUrl: defaultLocalUrl,
  };
  if (typeof window === 'undefined') return baseDefaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return baseDefaults;
    const parsed = JSON.parse(raw) as Partial<AivisTtsSettings>;
    const merged: AivisTtsSettings = {
      ...baseDefaults,
      ...parsed,
    };
    // When running on localhost via Vite dev server, automatically upgrade the old direct default
    // to /aivis-api so users avoid CORS errors without having to manually clear localStorage.
    if (
      isLocalDevHost() &&
      (!merged.localBaseUrl.trim() ||
        merged.localBaseUrl.trim().replace(/\/+$/, '') === LEGACY_LOCAL_URL)
    ) {
      merged.localBaseUrl = LOCAL_PROXY_PATH;
    }
    return merged;
  } catch {
    return baseDefaults;
  }
}

interface RawVoicevoxSpeaker {
  name: string;
  speaker_uuid?: string;
  styles: Array<{ name: string; id: number }>;
}

export interface SynthesizedWavClip {
  blob: Blob;
  duration: number;
  text: string;
}

export interface UseAivisTtsResult {
  settings: AivisTtsSettings;
  updateSettings: (patch: Partial<AivisTtsSettings>) => void;
  clearSavedCredentials: () => void;
  speakers: AivisSpeakerStyle[];
  isLoadingSpeakers: boolean;
  isSynthesizing: boolean;
  isPlayingTts: boolean;
  analyser: AnalyserNode | null;
  ttsVolume: number; // 0..100
  ttsAudioStream: MediaStream | null;
  ensureAudioStream: () => MediaStream | null;
  ttsError: string | null;
  ttsStatus: string | null;
  scriptLines: string[];
  currentLineIndex: number;
  setCurrentLineIndex: (index: number) => void;
  fetchSpeakers: () => Promise<void>;
  speakFullScript: () => Promise<void>;
  speakNextLine: () => Promise<number | null>;
  speakText: (text: string) => Promise<void>;
  stopSpeaking: () => void;
  saveWav: () => Promise<void>;
  synthesizeToWavClip: (textOverride?: string) => Promise<SynthesizedWavClip | null>;
  synthesizeLinesToWavClips: (lines: string[]) => Promise<SynthesizedWavClip[]>;
  setTtsFeedback: (status: string | null, error?: string | null) => void;
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function buildLocalConnectionError(baseUrl: string): string {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isHttpTarget = baseUrl.startsWith('http://');
  if (isHttpsPage && isHttpTarget) {
    return 'Mac で AivisSpeech が起動しているか、または接続先URLを確認してください（HTTPS公開ページから http:// への接続はブラウザにブロックされるため、Cloudflare Tunnel 等の https:// URL または Aivis Cloud API をご利用ください）。';
  }
  return 'Mac で AivisSpeech が起動しているか、または接続先URLを確認してください（CORS設定やポート番号 10101 もご確認ください）。';
}

export function useAivisTts(): UseAivisTtsResult {
  const [settings, setSettings] = useState<AivisTtsSettings>(loadInitialSettings);
  const [speakers, setSpeakers] = useState<AivisSpeakerStyle[]>([]);
  const [isLoadingSpeakers, setIsLoadingSpeakers] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isPlayingTts, setIsPlayingTts] = useState(false);
  const [ttsVolume, setTtsVolume] = useState(0);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [ttsStatus, setTtsStatus] = useState<string | null>(null);
  const [currentLineIndex, setCurrentLineIndex] = useState(0);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const smoothedVolRef = useRef(0);
  const lastAudioCacheRef = useRef<{
    cacheKey: string;
    buffer: AudioBuffer;
    rawWavBlob: Blob | null;
  } | null>(null);

  // Persist all settings (including local URL & Cloud API key) strictly in browser localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [settings]);

  const scriptLines = useMemo(
    () =>
      settings.scriptText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    [settings.scriptText],
  );

  // Clamp line cursor when script shrinks
  useEffect(() => {
    if (scriptLines.length === 0) {
      setCurrentLineIndex(0);
    } else if (currentLineIndex >= scriptLines.length) {
      setCurrentLineIndex(0);
    }
  }, [scriptLines.length, currentLineIndex]);

  const updateSettings = useCallback((patch: Partial<AivisTtsSettings>) => {
    if (patch.connectionMode !== undefined) {
      setTtsError(null);
      setTtsStatus(null);
    }
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const clearSavedCredentials = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    setSettings((prev) => ({
      ...prev,
      localBaseUrl: getDefaultLocalBaseUrl(),
      cloudApiKey: '',
      cloudModelUuid: '',
      cloudStyleId: '',
    }));
    setTtsError(null);
    setTtsStatus('ブラウザに保存されていた接続URL・APIキーをクリアしました。');
  }, []);

  // Ensure AudioContext + Analyser + MediaStreamDestination synchronously inside user gesture (iOS Safari safe)
  const ensureAudioGraph = useCallback((): AudioContext => {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextCtor) {
      throw new Error('このブラウザでは Web Audio API がサポートされていません。');
    }

    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const ctx = new AudioContextCtor();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.4;

      analyser.connect(ctx.destination);

      if (typeof ctx.createMediaStreamDestination === 'function') {
        const dest = ctx.createMediaStreamDestination();
        analyser.connect(dest);
        mediaDestRef.current = dest;
      }

      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
    }

    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }

    return audioCtxRef.current;
  }, []);

  const stopSpeaking = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      activeSourceRef.current = null;
    }
    smoothedVolRef.current = 0;
    setIsPlayingTts(false);
    setTtsVolume(0);
  }, []);

  // Fetch speaker/style list from local/tunnel VOICEVOX-compatible API
  const fetchSpeakers = useCallback(async () => {
    const cur = settingsRef.current;
    setTtsError(null);
    setTtsStatus(null);

    if (cur.connectionMode === 'cloud') {
      setTtsStatus(
        'Aivis Cloud API モードでは、AivisHub で確認したモデルUUIDを入力して直接合成できます。',
      );
      return;
    }

    const baseUrl = normalizeBaseUrl(cur.localBaseUrl);
    if (!baseUrl) {
      setTtsError('接続先ベースURLを入力してください（例: http://127.0.0.1:10101）。');
      return;
    }

    setIsLoadingSpeakers(true);
    try {
      const res = await fetch(`${baseUrl}/speakers`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as RawVoicevoxSpeaker[];
      const flattened: AivisSpeakerStyle[] = [];
      for (const sp of data) {
        for (const st of sp.styles || []) {
          flattened.push({
            id: st.id,
            speakerName: sp.name,
            styleName: st.name,
            label: `${sp.name}（${st.name}）`,
          });
        }
      }

      if (flattened.length === 0) {
        setTtsError('話者一覧が空でした。AivisSpeech に音声モデルがインストールされているか確認してください。');
        setSpeakers([]);
        return;
      }

      setSpeakers(flattened);
      const exists = flattened.some((s) => s.id === cur.selectedStyleId);
      if (!exists) {
        setSettings((prev) => ({ ...prev, selectedStyleId: flattened[0].id }));
      }
      setTtsStatus(`${flattened.length} 件の話者スタイルを取得しました。`);
    } catch {
      setTtsError(buildLocalConnectionError(baseUrl));
    } finally {
      setIsLoadingSpeakers(false);
    }
  }, []);

  // Core synthesis routine supporting both Local (VOICEVOX-compatible) and Aivis Cloud API
  const synthesize = useCallback(
    async (
      text: string,
      ctx: AudioContext,
    ): Promise<{ buffer: AudioBuffer; rawWavBlob: Blob | null }> => {
      const cur = settingsRef.current;
      const trimmed = text.trim();
      if (!trimmed) {
        throw new Error('読み上げるセリフを入力してください。');
      }

      const cacheKey = JSON.stringify({
        mode: cur.connectionMode,
        url: normalizeBaseUrl(cur.localBaseUrl),
        uuid: cur.cloudModelUuid.trim(),
        cStyle: cur.cloudStyleId.trim(),
        styleId: cur.selectedStyleId,
        speed: cur.speedScale,
        intonation: cur.intonationScale,
        text: trimmed,
      });

      if (lastAudioCacheRef.current && lastAudioCacheRef.current.cacheKey === cacheKey) {
        return {
          buffer: lastAudioCacheRef.current.buffer,
          rawWavBlob: lastAudioCacheRef.current.rawWavBlob,
        };
      }

      if (cur.connectionMode === 'local') {
        const baseUrl = normalizeBaseUrl(cur.localBaseUrl);
        if (!baseUrl) {
          throw new Error('接続先ベースURLを入力してください（例: http://127.0.0.1:10101）。');
        }

        let speakerId = cur.selectedStyleId;
        // If user hasn't fetched speakers yet and selectedStyleId is still 0, try grabbing first speaker
        if (speakers.length === 0 && speakerId === 0) {
          try {
            const spRes = await fetch(`${baseUrl}/speakers`);
            if (spRes.ok) {
              const spList = (await spRes.json()) as RawVoicevoxSpeaker[];
              const flat: AivisSpeakerStyle[] = [];
              for (const sp of spList) {
                for (const st of sp.styles || []) {
                  flat.push({
                    id: st.id,
                    speakerName: sp.name,
                    styleName: st.name,
                    label: `${sp.name}（${st.name}）`,
                  });
                }
              }
              if (flat.length > 0) {
                setSpeakers(flat);
                speakerId = flat[0].id;
                setSettings((prev) => ({ ...prev, selectedStyleId: flat[0].id }));
              }
            }
          } catch {
            // Proceed to main error handler below
          }
        }

        try {
          const queryRes = await fetch(
            `${baseUrl}/audio_query?text=${encodeURIComponent(trimmed)}&speaker=${encodeURIComponent(
              String(speakerId),
            )}`,
            { method: 'POST' },
          );
          if (!queryRes.ok) {
            throw new Error(`audio_query failed (HTTP ${queryRes.status})`);
          }
          const queryJson = (await queryRes.json()) as Record<string, unknown>;
          queryJson.speedScale = cur.speedScale;
          queryJson.intonationScale = cur.intonationScale;

          const synthRes = await fetch(
            `${baseUrl}/synthesis?speaker=${encodeURIComponent(String(speakerId))}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'audio/wav',
              },
              body: JSON.stringify(queryJson),
            },
          );
          if (!synthRes.ok) {
            throw new Error(`synthesis failed (HTTP ${synthRes.status})`);
          }

          const arrayBuf = await synthRes.arrayBuffer();
          const rawWavBlob = new Blob([arrayBuf], { type: 'audio/wav' });
          const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));

          lastAudioCacheRef.current = { cacheKey, buffer: audioBuffer, rawWavBlob };
          return { buffer: audioBuffer, rawWavBlob };
        } catch (err) {
          if (err instanceof TypeError) {
            throw new Error(buildLocalConnectionError(baseUrl));
          }
          throw new Error(
            `${buildLocalConnectionError(baseUrl)}${
              err instanceof Error ? ` [${err.message}]` : ''
            }`,
          );
        }
      } else {
        // Aivis Cloud API mode
        const apiKey = cur.cloudApiKey.trim();
        const modelUuid = cur.cloudModelUuid.trim();
        if (!apiKey) {
          throw new Error('Aivis Cloud API キーを入力してください（ブラウザ内にのみ保存されます）。');
        }
        if (!modelUuid) {
          throw new Error('AivisHub のモデルUUIDを入力してください。');
        }

        const payload: Record<string, unknown> = {
          model_uuid: modelUuid,
          text: trimmed,
          use_ssml: false,
          speaking_rate: cur.speedScale,
          tempo_dynamics: cur.intonationScale,
          emotional_intensity: cur.intonationScale,
          output_format: 'mp3',
        };

        const styleIdStr = cur.cloudStyleId.trim();
        if (styleIdStr !== '' && !Number.isNaN(Number(styleIdStr))) {
          payload.style_id = Number(styleIdStr);
        }

        try {
          const res = await fetch(AIVIS_CLOUD_ENDPOINT, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
          });

          if (!res.ok) {
            if (res.status === 401 || res.status === 403) {
              throw new Error('Aivis Cloud API の認証に失敗しました。APIキーを確認してください。');
            }
            if (res.status === 404) {
              throw new Error('指定されたモデルUUIDが見つかりません。AivisHub のUUIDを確認してください。');
            }
            if (res.status === 429) {
              throw new Error('リクエスト上限に達しました。少し待ってから再度お試しください。');
            }
            throw new Error(`Aivis Cloud API エラー (HTTP ${res.status})`);
          }

          const arrayBuf = await res.arrayBuffer();
          const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
          lastAudioCacheRef.current = { cacheKey, buffer: audioBuffer, rawWavBlob: null };
          return { buffer: audioBuffer, rawWavBlob: null };
        } catch (err) {
          if (err instanceof TypeError) {
            throw new Error(
              'Aivis Cloud API への接続に失敗しました。ネットワーク環境やAPIキー設定を確認してください。',
            );
          }
          throw err;
        }
      }
    },
    [speakers.length],
  );

  // Play decoded AudioBuffer through AnalyserNode to drive real-time lip-sync & bounce
  const playAudioBuffer = useCallback(
    async (ctx: AudioContext, buffer: AudioBuffer) => {
      stopSpeaking();

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const analyser = analyserRef.current;
      if (!analyser) return;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);
      activeSourceRef.current = source;

      setIsPlayingTts(true);
      const dataArray = new Uint8Array(analyser.fftSize);

      const tick = () => {
        if (!activeSourceRef.current || !analyserRef.current) return;
        analyserRef.current.getByteTimeDomainData(dataArray);

        let sumSquares = 0;
        for (let i = 0; i < dataArray.length; i += 1) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / dataArray.length);
        // Scale TTS clean studio voice RMS to match mic meter sensitivity (0..100)
        const scaled = Math.min(100, rms * 320);
        const smoothed = smoothedVolRef.current * 0.45 + scaled * 0.55;
        smoothedVolRef.current = smoothed;
        setTtsVolume(Math.round(smoothed));

        rafRef.current = requestAnimationFrame(tick);
      };

      source.onended = () => {
        if (activeSourceRef.current === source) {
          stopSpeaking();
        }
      };

      source.start(0);
      rafRef.current = requestAnimationFrame(tick);
    },
    [stopSpeaking],
  );

  const speakText = useCallback(
    async (text: string) => {
      setTtsError(null);
      setTtsStatus(null);

      let ctx: AudioContext;
      try {
        // Synchronously unlock AudioContext inside user gesture before any await
        ctx = ensureAudioGraph();
      } catch (err) {
        setTtsError(err instanceof Error ? err.message : '音声再生の初期化に失敗しました。');
        return;
      }

      setIsSynthesizing(true);
      try {
        const { buffer } = await synthesize(text, ctx);
        await playAudioBuffer(ctx, buffer);
      } catch (err) {
        setTtsError(err instanceof Error ? err.message : '音声の生成に失敗しました。');
      } finally {
        setIsSynthesizing(false);
      }
    },
    [ensureAudioGraph, synthesize, playAudioBuffer],
  );

  const speakFullScript = useCallback(async () => {
    const fullText = settingsRef.current.scriptText.trim();
    await speakText(fullText);
  }, [speakText]);

  const speakNextLine = useCallback(async (): Promise<number | null> => {
    const lines = settingsRef.current.scriptText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) {
      setTtsError('読み上げるセリフを1行以上入力してください。');
      return null;
    }

    const idx = currentLineIndex % lines.length;
    const lineToSpeak = lines[idx];
    setCurrentLineIndex((idx + 1) % lines.length);
    await speakText(lineToSpeak);
    return idx;
  }, [currentLineIndex, speakText]);

  const saveWav = useCallback(async () => {
    setTtsError(null);
    setTtsStatus(null);
    const fullText = settingsRef.current.scriptText.trim();
    if (!fullText) {
      setTtsError('WAV保存するセリフを入力してください。');
      return;
    }

    let ctx: AudioContext;
    try {
      ctx = ensureAudioGraph();
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : '音声コンテキストの初期化に失敗しました。');
      return;
    }

    setIsSynthesizing(true);
    try {
      const { buffer, rawWavBlob } = await synthesize(fullText, ctx);
      const wavBlob = rawWavBlob ?? encodeAudioBufferToWav(buffer);
      const url = URL.createObjectURL(wavBlob);

      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
        now.getDate(),
      ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(
        now.getMinutes(),
      ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

      const a = document.createElement('a');
      a.href = url;
      a.download = `v-horse-voice-${stamp}.wav`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);

      setTtsStatus('WAVファイルを保存しました。');
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : 'WAV保存に失敗しました。');
    } finally {
      setIsSynthesizing(false);
    }
  }, [ensureAudioGraph, synthesize]);

  const setTtsFeedback = useCallback((status: string | null, error?: string | null) => {
    setTtsStatus(status);
    if (error !== undefined) {
      setTtsError(error);
    }
  }, []);

  const synthesizeToWavClip = useCallback(
    async (textOverride?: string): Promise<SynthesizedWavClip | null> => {
      setTtsError(null);
      setTtsStatus(null);
      const targetText = (textOverride ?? settingsRef.current.scriptText).trim();
      if (!targetText) {
        setTtsError('タイムラインに追加するセリフを入力してください。');
        return null;
      }

      let ctx: AudioContext;
      try {
        ctx = ensureAudioGraph();
      } catch (err) {
        setTtsError(err instanceof Error ? err.message : '音声コンテキストの初期化に失敗しました。');
        return null;
      }

      setIsSynthesizing(true);
      try {
        const { buffer, rawWavBlob } = await synthesize(targetText, ctx);
        const wavBlob = rawWavBlob ?? encodeAudioBufferToWav(buffer);
        const duration = Number(Math.max(0.2, buffer.duration).toFixed(2));
        return {
          blob: wavBlob,
          duration,
          text: targetText,
        };
      } catch (err) {
        setTtsError(err instanceof Error ? err.message : '音声の生成に失敗しました。');
        return null;
      } finally {
        setIsSynthesizing(false);
      }
    },
    [ensureAudioGraph, synthesize],
  );

  const synthesizeLinesToWavClips = useCallback(
    async (lines: string[]): Promise<SynthesizedWavClip[]> => {
      setTtsError(null);
      setTtsStatus(null);
      const cleaned = lines.map((l) => l.trim()).filter((l) => l.length > 0);
      if (cleaned.length === 0) {
        setTtsError('タイムラインに配置するセリフを1行以上入力してください。');
        return [];
      }

      let ctx: AudioContext;
      try {
        ctx = ensureAudioGraph();
      } catch (err) {
        setTtsError(err instanceof Error ? err.message : '音声コンテキストの初期化に失敗しました。');
        return [];
      }

      setIsSynthesizing(true);
      const results: SynthesizedWavClip[] = [];
      try {
        for (let i = 0; i < cleaned.length; i += 1) {
          const line = cleaned[i];
          setTtsStatus(`AivisSpeech 連続生成中 (${i + 1}/${cleaned.length})...`);
          const { buffer, rawWavBlob } = await synthesize(line, ctx);
          const wavBlob = rawWavBlob ?? encodeAudioBufferToWav(buffer);
          results.push({
            blob: wavBlob,
            duration: Number(Math.max(0.2, buffer.duration).toFixed(2)),
            text: line,
          });
        }
        return results;
      } catch (err) {
        setTtsError(
          err instanceof Error
            ? err.message
            : `連続生成中にエラーが発生しました（${results.length}/${cleaned.length}件完了）。`,
        );
        return results;
      } finally {
        setIsSynthesizing(false);
      }
    },
    [ensureAudioGraph, synthesize],
  );

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopSpeaking]);

  const ensureAudioStream = useCallback((): MediaStream | null => {
    try {
      ensureAudioGraph();
      return mediaDestRef.current?.stream ?? null;
    } catch {
      return null;
    }
  }, [ensureAudioGraph]);

  return {
    settings,
    updateSettings,
    clearSavedCredentials,
    speakers,
    isLoadingSpeakers,
    isSynthesizing,
    isPlayingTts,
    analyser: isPlayingTts ? analyserRef.current : null,
    ttsVolume,
    ttsAudioStream: mediaDestRef.current?.stream ?? null,
    ensureAudioStream,
    ttsError,
    ttsStatus,
    scriptLines,
    currentLineIndex,
    setCurrentLineIndex,
    fetchSpeakers,
    speakFullScript,
    speakNextLine,
    speakText,
    stopSpeaking,
    saveWav,
    synthesizeToWavClip,
    synthesizeLinesToWavClips,
    setTtsFeedback,
  };
}
