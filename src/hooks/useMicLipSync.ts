import { useCallback, useEffect, useRef, useState } from 'react';

interface UseMicLipSyncResult {
  isMicActive: boolean;
  isDemoTalking: boolean;
  isTalking: boolean;
  volume: number; // 0..100
  error: string | null;
  startMic: () => Promise<void>;
  stopMic: () => void;
  toggleDemoTalk: () => void;
  setHoldTestTalking: (active: boolean) => void;
}

const RELEASE_HOLD_MS = 95;

export function useMicLipSync(threshold: number): UseMicLipSyncResult {
  const [isMicActive, setIsMicActive] = useState(false);
  const [isDemoTalking, setIsDemoTalking] = useState(false);
  const [isHoldTesting, setIsHoldTesting] = useState(false);
  const [isTalking, setIsTalking] = useState(false);
  const [volume, setVolume] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const thresholdRef = useRef(threshold);
  thresholdRef.current = threshold;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastAboveThresholdRef = useRef<number>(0);
  const smoothedVolRef = useRef<number>(0);
  const isTalkingRef = useRef<boolean>(false);

  const stopMic = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    smoothedVolRef.current = 0;
    setIsMicActive(false);
    setVolume(0);
    isTalkingRef.current = false;
    setIsTalking(false);
  }, []);

  const startMic = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('このブラウザではマイク入力がサポートされていません。');
      return;
    }

    try {
      stopMic();
      setIsDemoTalking(false);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioContextCtor();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);

      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      setIsMicActive(true);

      const dataArray = new Uint8Array(analyser.fftSize);

      const tick = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteTimeDomainData(dataArray);

        let sumSquares = 0;
        for (let i = 0; i < dataArray.length; i += 1) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / dataArray.length);
        // Scale conversational mic RMS (~0.01 - 0.35) cleanly to 0..100
        const scaled = Math.min(100, rms * 340);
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
        setError('利用可能なマイクが見つかりませんでした。テスト発話ボタンで動作を確認できます。');
      } else {
        setError('マイクの起動に失敗しました。接続状態を確認してください。');
      }
    }
  }, [stopMic]);

  // Demo talk simulation (for testing lip-sync & bounce without a microphone)
  useEffect(() => {
    if (!isDemoTalking || isMicActive) return;

    let frameId = 0;
    const startTime = performance.now();

    const simulate = (now: number) => {
      const elapsed = (now - startTime) / 1000;
      // Natural conversational cadence with short pauses
      const phraseGate = Math.sin(elapsed * 2.1) > -0.35 ? 1 : 0;
      const syllable =
        Math.abs(Math.sin(elapsed * 11.5)) * 0.65 +
        Math.abs(Math.sin(elapsed * 7.2 + 0.8)) * 0.35;
      const simulatedVol = phraseGate ? Math.round(10 + syllable * 58) : Math.round(4 + Math.random() * 4);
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

  return {
    isMicActive,
    isDemoTalking,
    isTalking,
    volume,
    error,
    startMic,
    stopMic,
    toggleDemoTalk,
    setHoldTestTalking: setIsHoldTesting,
  };
}
