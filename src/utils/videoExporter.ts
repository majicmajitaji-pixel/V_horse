import type {
  AudioTrackClip,
  OverlayClip,
  TimelineClip,
  TrackMixerState,
} from '../types';

export interface ExportTimelineOptions {
  clips: TimelineClip[];
  overlayClips: OverlayClip[];
  a1Clips: AudioTrackClip[];
  a2Clips: AudioTrackClip[];
  mixer: TrackMixerState;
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

function drawMediaBox(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  fit: 'contain' | 'cover',
) {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const sRatio = safeW / safeH;
  const tRatio = targetW / targetH;

  let drawW = targetW;
  let drawH = targetH;

  if (Math.abs(sRatio - tRatio) < 0.02) {
    drawW = targetW;
    drawH = targetH;
  } else if (fit === 'cover') {
    if (sRatio > tRatio) {
      drawH = targetH;
      drawW = targetH * sRatio;
    } else {
      drawW = targetW;
      drawH = targetW / sRatio;
    }
  } else {
    // contain
    if (sRatio > tRatio) {
      drawW = targetW;
      drawH = targetW / sRatio;
    } else {
      drawH = targetH;
      drawW = targetH * sRatio;
    }
  }

  ctx.drawImage(source, (targetW - drawW) / 2, (targetH - drawH) / 2, drawW, drawH);
}

interface PreparedOverlay {
  clip: OverlayClip;
  start: number;
  end: number;
  trimStart: number;
  url: string;
  img?: HTMLImageElement;
  video?: HTMLVideoElement;
  videoStarted?: boolean;
}

interface PreparedAudio {
  clip: AudioTrackClip;
  buffer: AudioBuffer;
  start: number;
  trimStart: number;
  span: number;
  gain: number;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('V2オーバーレイ画像の読み込みに失敗しました。'));
    img.src = url;
  });
}

function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    const onMeta = () => {
      cleanup();
      resolve(video);
    };
    const onErr = () => {
      cleanup();
      reject(new Error('V2オーバーレイ動画の読み込みに失敗しました。'));
    };
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('error', onErr);
    };
    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('error', onErr);
    video.load();
  });
}

/**
 * Render and merge all 4 Premiere-style tracks (V2 overlays + V1 main video +
 * A1 voice/AivisSpeech clips + A2 BGM/SFX clips) into a single 9:16 video Blob.
 */
export async function exportMergedTimelineVideo({
  clips,
  overlayClips,
  a1Clips,
  a2Clips,
  mixer,
  onProgress,
  signal,
}: ExportTimelineOptions): Promise<ExportTimelineResult> {
  if (typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) {
    throw new Error(
      'このブラウザは結合書き出し（MediaRecorder）に対応していません。Chrome / Edge / Safari 最新版をお試しください。',
    );
  }

  // Compute V1 sequential timeline spans
  let v1Cursor = 0;
  const v1Spans = clips.map((clip) => {
    const start = Math.max(0, Math.min(clip.trimStart, Math.max(0, clip.duration - 0.1)));
    const end = Math.max(start + 0.1, Math.min(clip.trimEnd, clip.duration));
    const span = end - start;
    const timelineStart = v1Cursor;
    const timelineEnd = v1Cursor + span;
    v1Cursor = timelineEnd;
    return { clip, start, end, span, timelineStart, timelineEnd };
  });

  const v1TotalDuration = v1Cursor;
  const v2MaxEnd = overlayClips.reduce(
    (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
    0,
  );
  const a1MaxEnd = a1Clips.reduce(
    (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
    0,
  );
  const a2MaxEnd = a2Clips.reduce(
    (max, c) => Math.max(max, c.startTime + Math.max(0.2, c.trimEnd - c.trimStart)),
    0,
  );

  const totalDuration = Math.max(v1TotalDuration, v2MaxEnd, a1MaxEnd, a2MaxEnd);
  if (totalDuration <= 0.05) {
    throw new Error('書き出す素材がタイムラインにありません。V1・V2・A1・A2 のいずれかに素材を追加してください。');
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

  // Keep an ultra-quiet oscillator connected so MediaRecorder audio track stays continuous across cuts
  const keepAliveOsc = audioCtx.createOscillator();
  const keepAliveGain = audioCtx.createGain();
  keepAliveGain.gain.value = 0.00001;
  keepAliveOsc.connect(keepAliveGain);
  keepAliveGain.connect(mixDest);
  keepAliveOsc.start();

  // V1 track gain node
  const v1GainNode = audioCtx.createGain();
  v1GainNode.gain.value = mixer.v1Muted ? 0 : Math.max(0, Math.min(1.5, mixer.v1Volume / 100));
  v1GainNode.connect(mixDest);

  // Prepare V2 overlays
  const preparedOverlays: PreparedOverlay[] = [];
  if (mixer.v2Visible && overlayClips.length > 0) {
    onProgress(2, 'V2 オーバーレイ素材を読み込み中...');
    for (const oc of overlayClips) {
      if (signal?.aborted) throw new Error('書き出しをキャンセルしました。');
      const span = Math.max(0.2, oc.trimEnd - oc.trimStart);
      const url = URL.createObjectURL(oc.blob);
      try {
        if (oc.mediaType === 'image') {
          const img = await loadImageElement(url);
          preparedOverlays.push({
            clip: oc,
            start: oc.startTime,
            end: oc.startTime + span,
            trimStart: oc.trimStart,
            url,
            img,
          });
        } else {
          const video = await loadVideoElement(url);
          preparedOverlays.push({
            clip: oc,
            start: oc.startTime,
            end: oc.startTime + span,
            trimStart: oc.trimStart,
            url,
            video,
            videoStarted: false,
          });
        }
      } catch {
        URL.revokeObjectURL(url);
      }
    }
  }

  // Decode A1 & A2 audio clips
  const preparedAudios: PreparedAudio[] = [];
  const audioCandidates: Array<{ clip: AudioTrackClip; trackGain: number }> = [];
  if (!mixer.a1Muted && mixer.a1Volume > 0) {
    for (const c of a1Clips) {
      audioCandidates.push({ clip: c, trackGain: mixer.a1Volume / 100 });
    }
  }
  if (!mixer.a2Muted && mixer.a2Volume > 0) {
    for (const c of a2Clips) {
      audioCandidates.push({ clip: c, trackGain: mixer.a2Volume / 100 });
    }
  }

  if (audioCandidates.length > 0) {
    onProgress(5, `A1 / A2 音声トラック (${audioCandidates.length}件) をデコード中...`);
    for (const item of audioCandidates) {
      if (signal?.aborted) throw new Error('書き出しをキャンセルしました。');
      try {
        const arr = await item.clip.blob.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arr.slice(0));
        const trimStart = Math.max(0, Math.min(item.clip.trimStart, Math.max(0, decoded.duration - 0.05)));
        const trimEnd = Math.max(trimStart + 0.05, Math.min(item.clip.trimEnd, decoded.duration));
        const span = trimEnd - trimStart;
        const gain = Math.max(0, Math.min(2.5, item.trackGain * (item.clip.volume / 100)));
        if (gain > 0 && span > 0.05) {
          preparedAudios.push({
            clip: item.clip,
            buffer: decoded,
            start: Math.max(0, item.clip.startTime),
            trimStart,
            span,
            gain,
          });
        }
      } catch {
        // Skip undecodable audio clip gracefully
      }
    }
  }

  const activeAudioNodes: AudioBufferSourceNode[] = [];

  const drawCompositeFrame = (
    timelineTimeSec: number,
    activeV1Video: HTMLVideoElement | null,
  ) => {
    ctx.fillStyle = '#0e1411';
    ctx.fillRect(0, 0, W, H);

    // 1. Draw V1 main video
    if (mixer.v1Visible && activeV1Video && activeV1Video.readyState >= 2) {
      drawMediaBox(
        ctx,
        activeV1Video,
        activeV1Video.videoWidth || W,
        activeV1Video.videoHeight || H,
        W,
        H,
        'contain',
      );
    }

    // 2. Draw active V2 overlays on top
    if (mixer.v2Visible) {
      for (const ov of preparedOverlays) {
        const isActive = timelineTimeSec >= ov.start && timelineTimeSec <= ov.end;
        if (ov.video) {
          if (isActive) {
            const targetV2Time = ov.trimStart + (timelineTimeSec - ov.start);
            if (!ov.videoStarted) {
              ov.videoStarted = true;
              try {
                ov.video.currentTime = Math.min(
                  targetV2Time,
                  Math.max(0, (ov.video.duration || targetV2Time) - 0.05),
                );
              } catch {
                // ignore
              }
              void ov.video.play().catch(() => {});
            } else if (Math.abs(ov.video.currentTime - targetV2Time) > 0.25) {
              try {
                ov.video.currentTime = targetV2Time;
              } catch {
                // ignore
              }
            }
            if (ov.video.readyState >= 2) {
              ctx.save();
              ctx.globalAlpha = Math.max(0.05, Math.min(1, ov.clip.opacity));
              drawMediaBox(
                ctx,
                ov.video,
                ov.video.videoWidth || W,
                ov.video.videoHeight || H,
                W,
                H,
                ov.clip.fit,
              );
              ctx.restore();
            }
          } else if (ov.videoStarted && !ov.video.paused) {
            ov.video.pause();
          }
        } else if (ov.img && isActive) {
          ctx.save();
          ctx.globalAlpha = Math.max(0.05, Math.min(1, ov.clip.opacity));
          drawMediaBox(
            ctx,
            ov.img,
            ov.img.naturalWidth || W,
            ov.img.naturalHeight || H,
            W,
            H,
            ov.clip.fit,
          );
          ctx.restore();
        }
      }
    }
  };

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
    activeAudioNodes.forEach((node) => {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // ignore
      }
    });
    preparedOverlays.forEach((ov) => {
      if (ov.video) {
        ov.video.pause();
        ov.video.removeAttribute('src');
        ov.video.load();
      }
      URL.revokeObjectURL(ov.url);
    });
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
    // Draw initial frame before starting MediaRecorder
    drawCompositeFrame(0, null);
    recorder.start(200);

    // Schedule all A1 & A2 audio clips sample-accurately against t0
    const t0 = audioCtx.currentTime;
    for (const pa of preparedAudios) {
      const src = audioCtx.createBufferSource();
      src.buffer = pa.buffer;
      const g = audioCtx.createGain();
      const startAt = t0 + pa.start;
      const clipEndOnTimeline = Math.min(totalDuration, pa.start + pa.span);
      const effectiveSpan = Math.max(0.05, clipEndOnTimeline - pa.start);

      g.gain.setValueAtTime(pa.gain, startAt);
      // Gentle fade-out for A2 BGM at end of sequence
      if (pa.clip.track === 'a2' && effectiveSpan > 0.6 && clipEndOnTimeline >= totalDuration - 0.5) {
        const fadeStart = t0 + Math.max(pa.start, clipEndOnTimeline - 0.4);
        g.gain.setValueAtTime(pa.gain, fadeStart);
        g.gain.linearRampToValueAtTime(0.0001, t0 + clipEndOnTimeline);
      }

      src.connect(g);
      g.connect(mixDest);
      src.start(startAt, pa.trimStart, effectiveSpan);
      activeAudioNodes.push(src);
    }

    let elapsedBeforeClip = 0;

    // 1. Render V1 clips sequentially (compositing V2 on top at every frame)
    for (let i = 0; i < v1Spans.length; i += 1) {
      if (signal?.aborted) {
        throw new Error('書き出しをキャンセルしました。');
      }

      const { clip, start, end, span } = v1Spans[i];
      onProgress(
        Math.min(97, Math.round((elapsedBeforeClip / Math.max(0.1, totalDuration)) * 90) + 7),
        `4トラック合成中 (V1 ${i + 1}/${v1Spans.length}): ${clip.title}`,
      );

      await new Promise<void>((resolveClip, rejectClip) => {
        const video = document.createElement('video');
        const url = URL.createObjectURL(clip.blob);
        video.src = url;
        video.playsInline = true;
        video.preload = 'auto';
        video.crossOrigin = 'anonymous';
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
            mediaSource.connect(v1GainNode);
          } catch {
            // Clip might have no audio track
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

            const clipElapsed = Math.max(0, video.currentTime - start);
            const wallElapsed = (performance.now() - startWall) / 1000;
            const currentPos = Math.min(span, Math.max(clipElapsed, wallElapsed));
            const timelineTimeSec = elapsedBeforeClip + currentPos;

            drawCompositeFrame(timelineTimeSec, video);

            const pct = Math.min(
              98,
              Math.round((timelineTimeSec / Math.max(0.1, totalDuration)) * 90) + 7,
            );
            onProgress(pct, `4トラック合成中 (V1 ${i + 1}/${v1Spans.length}): ${clip.title}`);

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

    // 2. Render any remaining tail beyond V1 (when V2 / A1 / A2 extends past V1, or V1 is empty)
    if (totalDuration - elapsedBeforeClip > 0.05) {
      const tailSpan = totalDuration - elapsedBeforeClip;
      await new Promise<void>((resolveTail, rejectTail) => {
        const tailStartWall = performance.now();
        let rafId: number | null = null;

        const onAbort = () => {
          if (rafId !== null) cancelAnimationFrame(rafId);
          rejectTail(new Error('書き出しをキャンセルしました。'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        const tickTail = () => {
          if (signal?.aborted) {
            onAbort();
            return;
          }
          const dt = (performance.now() - tailStartWall) / 1000;
          const timelineTimeSec = Math.min(totalDuration, elapsedBeforeClip + dt);
          drawCompositeFrame(timelineTimeSec, null);

          const pct = Math.min(
            98,
            Math.round((timelineTimeSec / Math.max(0.1, totalDuration)) * 90) + 7,
          );
          onProgress(pct, '4トラック合成中 (V2 / A1 / A2 レンダリング)...');

          if (dt >= tailSpan) {
            signal?.removeEventListener('abort', onAbort);
            resolveTail();
            return;
          }
          rafId = requestAnimationFrame(tickTail);
        };

        rafId = requestAnimationFrame(tickTail);
      });
    }

    onProgress(99, '動画ファイルを仕上げています...');
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    const mergedBlob = await stoppedPromise;
    onProgress(100, '4トラック結合書き出しが完了しました！');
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
