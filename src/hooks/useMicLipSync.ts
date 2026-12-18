import { useCallback, useEffect, useRef, useState } from 'react';

export interface ExternalAudioLevel {
  isActive: boolean;
  volume: number; // 0..100
}

interface UseMicLipSyncResult {
  analyser: AnalyserNode | null;
  isMicActive: boolean;
  isDemoTalking: boolean;
  isTalking: boolean;
  volume: number; // 0..100
  error: string | null;
  micStream: MediaStream | null;
  startMic: () => Promise<void>;
  stopMic: () => void;
  toggleDemoTalk: () => void;
  setHoldTestTalking: (active: boolean) => void;
}

const RELEASE_HOLD_MS = 95;

export function useMicLipSync(
  threshold: number,
  externalAudio?: ExternalAudioLevel,
): UseMicLipSyncResult {
  const [isMicActive, setIsMicActive] = useState(false);
  const [isDemoTalking, setIsDemoTalking] = useState(false);
  const [isHoldTesting, setIsHoldTesting] = useState(false);
  const [isTalking, setIsTalking] = useState(false);
  const [isExternalTalking, setIsExternalTalking] = useState(false);
  const [volume, setVolume] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const thresholdRef = useRef(threshold);
  thresholdRef.current = threshold;
  const externalReleaseTimerRef = useRef<number | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastAboveThresholdRef = useRef<number>(0);
  const smoothedVolRef = useRef<number>(0);
  const isTalkingRef = useRef<boolean>(false);

  const stopMic = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      sourceRef.current = null;
    }
    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      analyserRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      silentGainRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    smoothedVolRef.current = 0;
    setIsMicActive(false);
    setVolume(0);
    isTalkingRef.current = false;
    setIsTalking(false);
  }, []);

  const startMic = useCallback(async () => {
    setError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError(
        'マイクAPIを利用できません。iPhone / Android では HTTPS（GitHub Pages 等）で開いてください。',
      );
      return;
    }

    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextCtor) {
      setError('このブラウザでは Web Audio API がサポートされていません。');
      return;
    }

    // IMPORTANT (iOS Safari): Create and resume AudioContext SYNCHRONOUSLY inside
    // the button click handler BEFORE any `await` (e.g. getUserMedia) so Safari
    // unlocks the audio session within the active user gesture.
    stopMic();
    setIsDemoTalking(false);

    let audioCtx: AudioContext | null = null;
    try {
      audioCtx = new AudioContextCtor();
      audioCtxRef.current = audioCtx;
      const resumePromise = audioCtx.resume().catch(() => {});

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (constraintErr) {
        // Fallback for older iOS Safari / Android browsers rejecting audio constraint objects
        if (
          constraintErr instanceof DOMException &&
          (constraintErr.name === 'OverconstrainedError' || constraintErr.name === 'TypeError')
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } else {
          throw constraintErr;
        }
      }

      // Guard if stopMic() was called while waiting for permission
      if (audioCtxRef.current !== audioCtx) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      await resumePromise;
      if (audioCtx.state !== 'running') {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.45;

      // IMPORTANT (iOS Safari): Connect through a 0-gain silent GainNode to destination
      // so Safari continuously pulls the audio graph without producing speaker feedback.
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      streamRef.current = stream;
      sourceRef.current = source;
      analyserRef.current = analyser;
      silentGainRef.current = silentGain;
      setIsMicActive(true);

      const dataArray = new Uint8Array(analyser.fftSize);

      const tick = () => {
        if (!analyserRef.current || !audioCtxRef.current) return;

        // Re-attempt resume if iOS temporarily suspended the context
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => {});
        }

        analyserRef.current.getByteTimeDomainData(dataArray);

        let sumSquares = 0;
        for (let i = 0; i < dataArray.length; i += 1) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / dataArray.length);
        const scaled = Math.min(100, rms * 360);
        const smoothed = smoothedVolRef.current * 0.55 + scaled * 0.45;
        smoothedVolRef.current = smoothed;
        setVolume(Math.round(smoothed));

        const now = performance.now();
        if (smoothed >= thresholdRef.current) {
          lastAboveThresholdRef.current = now;
          if (!isTalkingRef.current) {
            isTalkingRef.current = true;
            setIsTalking(true);
          }
        } else if (now - lastAboveThresholdRef.current > RELEASE_HOLD_MS) {
          if (isTalkingRef.current) {
            isTalkingRef.current = false;
            setIsTalking(false);
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopMic();
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setError('マイクへのアクセスが拒否されました。ブラウザの権限設定を確認してください。');
      } else if (err instanceof DOMException && err.name === 'NotFoundError') {
        setError('利用可能なマイクが見つかりませんでした。デモ発話ボタンで動作を確認できます。');
      } else {
        setError('マイクの起動に失敗しました。HTTPS接続とマイク許可を確認してください。');
      }
    }
  }, [stopMic]);

  // Recover AudioContext on mobile Safari after app-switch / screen wake
  useEffect(() => {
    if (!isMicActive) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && audioCtxRef.current) {
        if (audioCtxRef.current.state !== 'running') {
          void audioCtxRef.current.resume().catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isMicActive]);

  // Demo talk simulation
  useEffect(() => {
    if (!isDemoTalking || isMicActive) return;

    let frameId = 0;
    const startTime = performance.now();

    const simulate = (now: number) => {
      const elapsed = (now - startTime) / 1000;
      const phraseGate = Math.sin(elapsed * 2.1) > -0.35 ? 1 : 0;
      const syllable =
        Math.abs(Math.sin(elapsed * 11.5)) * 0.65 +
        Math.abs(Math.sin(elapsed * 7.2 + 0.8)) * 0.35;
      const simulatedVol = phraseGate
        ? Math.round(10 + syllable * 58)
        : Math.round(4 + Math.random() * 4);
      setVolume(simulatedVol);

      const talkingNow = simulatedVol >= thresholdRef.current;
      if (talkingNow !== isTalkingRef.current) {
        isTalkingRef.current = talkingNow;
        setIsTalking(talkingNow);
      }
      frameId = requestAnimationFrame(simulate);
    };

    frameId = requestAnimationFrame(simulate);
    return () => {
      cancelAnimationFrame(frameId);
      setVolume(0);
      isTalkingRef.current = false;
      setIsTalking(false);
    };
  }, [isDemoTalking, isMicActive]);

  // Hold-to-talk test button
  useEffect(() => {
    if (isMicActive || isDemoTalking) return;
    if (isHoldTesting) {
      setVolume(Math.min(100, Math.max(55, thresholdRef.current + 28)));
      isTalkingRef.current = true;
      setIsTalking(true);
    } else {
      setVolume(0);
      isTalkingRef.current = false;
      setIsTalking(false);
    }
  }, [isHoldTesting, isMicActive, isDemoTalking]);

  useEffect(() => {
    return () => {
      stopMic();
    };
  }, [stopMic]);

  const toggleDemoTalk = useCallback(() => {
    if (isMicActive) {
      stopMic();
    }
    setError(null);
    setIsDemoTalking((prev) => !prev);
  }, [isMicActive, stopMic]);

  // Drive automatic lip-sync from external TTS playback even when microphone is OFF
  const extActive = externalAudio?.isActive ?? false;
  const extVol = extActive ? (externalAudio?.volume ?? 0) : 0;

  useEffect(() => {
    if (!extActive) {
      if (externalReleaseTimerRef.current !== null) {
        window.clearTimeout(externalReleaseTimerRef.current);
        externalReleaseTimerRef.current = null;
      }
      setIsExternalTalking(false);
      return;
    }

    if (extVol >= threshold) {
      if (externalReleaseTimerRef.current !== null) {
        window.clearTimeout(externalReleaseTimerRef.current);
        externalReleaseTimerRef.current = null;
      }
      setIsExternalTalking(true);
    } else if (externalReleaseTimerRef.current === null) {
      externalReleaseTimerRef.current = window.setTimeout(() => {
        externalReleaseTimerRef.current = null;
        setIsExternalTalking(false);
      }, RELEASE_HOLD_MS);
    }
  }, [extActive, extVol, threshold]);

  useEffect(() => {
    return () => {
      if (externalReleaseTimerRef.current !== null) {
        window.clearTimeout(externalReleaseTimerRef.current);
      }
    };
  }, []);

  const mergedVolume = Math.max(volume, extVol);
  const mergedTalking = isTalking || isExternalTalking;

  return {
    analyser: isMicActive ? analyserRef.current : null,
    isMicActive,
    isDemoTalking,
    isTalking: mergedTalking,
    volume: mergedVolume,
    error,
    micStream: streamRef.current,
    startMic,
    stopMic,
    toggleDemoTalk,
    setHoldTestTalking: setIsHoldTesting,
  };
}
