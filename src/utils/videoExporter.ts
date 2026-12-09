import type { TimelineClip } from '../types';

export interface ExportTimelineOptions {
  clips: TimelineClip[];
  bgmFile: File | null;
  bgmVolume: number; // 0..100
  onProgress: (percent: number, label: string) => void;
  signal?: AbortSignal;
}

export interface ExportTimelineResult {
  blob: Blob;
  ext: string;
  mimeType: string;
}

export function pickPreferredVideoMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1.4d401e,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function drawVideoCoverOrFit(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  targetW: number,
  targetH: number,
) {
  const vw = video.videoWidth || targetW;
  const vh = video.videoHeight || targetH;
  const vRatio = vw / vh;
  const tRatio = targetW / targetH;

  let drawW = targetW;
  let drawH = targetH;
  // Contain cleanly on dark canvas when aspect differs; exact match for 9:16 -> 9:16
  if (Math.abs(vRatio - tRatio) < 0.02) {
    drawW = targetW;
    drawH = targetH;
  } else if (vRatio > tRatio) {
    drawH = targetW / vRatio;
  } else {
    drawW = targetH * vRatio;
  }

  ctx.fillStyle = '#0e1411';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(video, (targetW - drawW) / 2, (targetH - drawH) / 2, drawW, drawH);
}

/**
 * Render and merge all timeline clips (respecting trimStart/trimEnd) + optional looping BGM
 * into a single 9:16 video Blob directly in the browser.
 */
export async function exportMergedTimelineVideo({
  clips,
  bgmFile,
  bgmVolume,
  onProgress,
  signal,
}: ExportTimelineOptions): Promise<ExportTimelineResult> {
  if (clips.length === 0) {
    throw new Error('結合するクリップがありません。');
  }
  if (typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) {
    throw new Error(
      'このブラウザは結合書き出し（MediaRecorder）に対応していません。Chrome / Edge / Safari 最新版をお試しください。',
    );
  }

  const W = 720;
  const H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('結合用キャンバスの初期化に失敗しました。');
  }

  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) {
    throw new Error('このブラウザでは Web Audio API が利用できません。');
  }

  const audioCtx = new AudioContextCtor();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }
  const mixDest = audioCtx.createMediaStreamDestination();

  // Keep an ultra-quiet oscillator connected so MediaRecorder audio track stays continuous across clip cuts
  const keepAliveOsc = audioCtx.createOscillator();
  const keepAliveGain = audioCtx.createGain();
  keepAliveGain.gain.value = 0.00001;
  keepAliveOsc.connect(keepAliveGain);
  keepAliveGain.connect(mixDest);
  keepAliveOsc.start();

  // Compute total trimmed duration
  const clipSpans = clips.map((clip) => {
    const start = Math.max(0, Math.min(clip.trimStart, Math.max(0, clip.duration - 0.1)));
    const end = Math.max(start + 0.1, Math.min(clip.trimEnd, clip.duration));
    return { clip, start, end, span: end - start };
  });
  const totalDuration = clipSpans.reduce((acc, s) => acc + s.span, 0);

  // Decode optional BGM
  let bgmSource: AudioBufferSourceNode | null = null;
  let bgmGain: GainNode | null = null;
  if (bgmFile && bgmVolume > 0) {
    onProgress(2, 'BGMを読み込み中...');
    try {
      const bgmBuf = await bgmFile.arrayBuffer();
      const decodedBgm = await audioCtx.decodeAudioData(bgmBuf.slice(0));
      bgmSource = audioCtx.createBufferSource();
      bgmSource.buffer = decodedBgm;
      bgmSource.loop = true;
      bgmGain = audioCtx.createGain();
      const targetVol = Math.max(0, Math.min(1, bgmVolume / 100));
      bgmGain.gain.setValueAtTime(targetVol, audioCtx.currentTime);
      bgmSource.connect(bgmGain);
      bgmGain.connect(mixDest);
    } catch {
      // Continue export even if BGM decode fails
      bgmSource = null;
      bgmGain = null;
    }
  }

  const canvasStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...mixDest.stream.getAudioTracks(),
  ]);

  const { mimeType, ext } = pickPreferredVideoMime();
  const recorder = mimeType
    ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 4_800_000 })
    : new MediaRecorder(combinedStream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const stoppedPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
    recorder.onerror = () => {
      reject(new Error('動画のエンコード中にエラーが発生しました。'));
    };
  });

  const cleanup = () => {
    try {
      bgmSource?.stop();
    } catch {
      // ignore
    }
    try {
      keepAliveOsc.stop();
    } catch {
      // ignore
    }
    canvasStream.getTracks().forEach((t) => t.stop());
    mixDest.stream.getTracks().forEach((t) => t.stop());
    if (audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
  };

  try {
    recorder.start(200);
    if (bgmSource) {
      bgmSource.start(0);
      // Smooth BGM fade-out at the end of the merged video
      if (bgmGain && totalDuration > 0.6) {
        const fadeStart = audioCtx.currentTime + Math.max(0, totalDuration - 0.45);
        bgmGain.gain.setValueAtTime(
          Math.max(0, Math.min(1, bgmVolume / 100)),
          fadeStart,
        );
        bgmGain.gain.linearRampToValueAtTime(0.0001, fadeStart + 0.45);
      }
    }

    let elapsedBeforeClip = 0;

    for (let i = 0; i < clipSpans.length; i += 1) {
      if (signal?.aborted) {
        throw new Error('書き出しをキャンセルしました。');
      }

      const { clip, start, end, span } = clipSpans[i];
      onProgress(
        Math.min(98, Math.round((elapsedBeforeClip / Math.max(0.1, totalDuration)) * 96) + 2),
        `結合中 (${i + 1}/${clipSpans.length}): ${clip.title}`,
      );

      await new Promise<void>((resolveClip, rejectClip) => {
        const video = document.createElement('video');
        const url = URL.createObjectURL(clip.blob);
        video.src = url;
        video.playsInline = true;
        video.preload = 'auto';
        video.crossOrigin = 'anonymous';
        // Keep unmuted so Web Audio MediaElementSource receives audio;
        // audio is routed ONLY to mixDest (not speakers) so export runs quietly.
        video.muted = false;

        let rafId: number | null = null;
        let finished = false;
        let mediaSource: MediaElementAudioSourceNode | null = null;

        const finishClip = (err?: Error) => {
          if (finished) return;
          finished = true;
          if (rafId !== null) cancelAnimationFrame(rafId);
          video.pause();
          try {
            mediaSource?.disconnect();
          } catch {
            // ignore
          }
          video.removeAttribute('src');
          video.load();
          URL.revokeObjectURL(url);
          if (err) rejectClip(err);
          else resolveClip();
        };

        const onAbort = () => finishClip(new Error('書き出しをキャンセルしました。'));
        signal?.addEventListener('abort', onAbort, { once: true });

        video.onerror = () => {
          signal?.removeEventListener('abort', onAbort);
          finishClip(new Error(`クリップ「${clip.title}」の読み込みに失敗しました。`));
        };

        video.onloadedmetadata = () => {
          try {
            mediaSource = audioCtx.createMediaElementSource(video);
            mediaSource.connect(mixDest);
          } catch {
            // Clip might have no audio track; continue video-only cleanly
          }

          const clampedStart =
            Number.isFinite(video.duration) && video.duration > 0
              ? Math.min(start, Math.max(0, video.duration - 0.08))
              : start;
          video.currentTime = clampedStart;
        };

        video.onseeked = () => {
          if (finished) return;

          const startWall = performance.now();
          const renderLoop = () => {
            if (finished) return;
            if (signal?.aborted) {
              finishClip(new Error('書き出しをキャンセルしました。'));
              return;
            }

            drawVideoCoverOrFit(ctx, video, W, H);

            const clipElapsed = Math.max(0, video.currentTime - start);
            const wallElapsed = (performance.now() - startWall) / 1000;
            const currentPos = Math.min(span, Math.max(clipElapsed, wallElapsed));
            const pct = Math.min(
              99,
              Math.round(((elapsedBeforeClip + currentPos) / Math.max(0.1, totalDuration)) * 96) +
                2,
            );
            onProgress(pct, `結合中 (${i + 1}/${clipSpans.length}): ${clip.title}`);

            if (video.ended || video.currentTime >= end - 0.02 || wallElapsed >= span + 0.15) {
              signal?.removeEventListener('abort', onAbort);
              finishClip();
              return;
            }

            rafId = requestAnimationFrame(renderLoop);
          };

          void video
            .play()
            .then(() => {
              rafId = requestAnimationFrame(renderLoop);
            })
            .catch(() => {
              // Fallback muted play if browser autoplay blocks unmuted programmatic play
              video.muted = true;
              void video
                .play()
                .then(() => {
                  rafId = requestAnimationFrame(renderLoop);
                })
                .catch(() => {
                  signal?.removeEventListener('abort', onAbort);
                  finishClip(new Error(`クリップ「${clip.title}」の再生に失敗しました。`));
                });
            });
        };
      });

      elapsedBeforeClip += span;
    }

    onProgress(99, '動画ファイルを仕上げています...');
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    const mergedBlob = await stoppedPromise;
    onProgress(100, '結合書き出しが完了しました！');
    return { blob: mergedBlob, ext, mimeType: mimeType || 'video/webm' };
  } catch (err) {
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    throw err;
  } finally {
    cleanup();
  }
}
