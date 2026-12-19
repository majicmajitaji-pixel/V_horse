import { prepareV1Audio, scheduleV1Audio } from './v1Audio';
import type {
  AspectRatio,
  AudioTrackClip,
  OverlayClip,
  TimelineClip,
  TrackMixerState,
} from '../types';
import {
  applyAudioFadeEnvelope,
  buildV1SpanLayouts,
  computeVideoFadeFactor,
  evaluateV1FrameAtTime,
  type LayerVisualTransform,
} from './timelineEffects';

export interface ExportSettings {
  aspect: AspectRatio;
  resolution: 720 | 1080;
}

export function exportSize({ aspect, resolution }: ExportSettings) {
  const longEdge = resolution === 1080 ? 1920 : 1280;
  return aspect === '9:16' ? { width: resolution, height: longEdge } : { width: longEdge, height: resolution };
}

export interface ExportTimelineOptions {
  settings: ExportSettings;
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

export function pickPreferredVideoMime(resolution: 720 | 1080 = 720): { mimeType: string; ext: string } {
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
  // AVC level 3.0 cannot carry a full HD frame.
  if (resolution === 1080) {
    candidates.splice(0, 2, { mimeType: 'video/mp4;codecs=avc1.4d4028,mp4a.40.2', ext: 'mp4' });
  }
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

function drawTransformedVideo(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  targetW: number,
  targetH: number,
  transform: LayerVisualTransform,
) {
  if (video.readyState < 2 || transform.opacity <= 0.004) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, transform.opacity));
  const tx = (transform.translateXPct / 100) * targetW;
  ctx.translate(targetW / 2 + tx, targetH / 2);
  if (Math.abs(transform.scale - 1) > 0.001) {
    ctx.scale(transform.scale, transform.scale);
  }
  ctx.translate(-targetW / 2, -targetH / 2);
  drawMediaBox(
    ctx,
    video,
    video.videoWidth || targetW,
    video.videoHeight || targetH,
    targetW,
    targetH,
    'contain',
  );
  ctx.restore();
}

interface PreparedV1Clip {
  clip: TimelineClip;
  url: string;
  video: HTMLVideoElement;
  mediaSource: MediaElementAudioSourceNode | null;
  gainNode: GainNode;
  started: boolean;
}

interface PreparedOverlay {
  clip: OverlayClip;
  start: number;
  end: number;
  span: number;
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

function loadVideoElement(url: string, muted: boolean, initialSeekSec = 0): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = url;
    video.muted = muted;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onErr);
      if (err) reject(err);
      else resolve(video);
    };

    const onSeeked = () => finish();
    const onErr = () => finish(new Error('動画素材の読み込みに失敗しました。'));
    const onMeta = () => {
      const target =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(0, Math.min(initialSeekSec, Math.max(0, video.duration - 0.05)))
          : Math.max(0, initialSeekSec);
      if (Math.abs(video.currentTime - target) < 0.02 && video.readyState >= 2) {
        finish();
        return;
      }
      video.addEventListener('seeked', onSeeked, { once: true });
      try {
        video.currentTime = target;
      } catch {
        finish();
      }
    };

    video.addEventListener('loadedmetadata', onMeta, { once: true });
    video.addEventListener('error', onErr, { once: true });
    video.load();

    // Safety timeout in case seeked never fires on short clips
    window.setTimeout(() => {
      if (!settled) finish();
    }, 3500);
  });
}

/**
 * Render and merge all 4 Premiere-style tracks (V2 overlays + V1 main video with
 * cut transitions & video fades + A1 voice clips with audio fades + A2 BGM/SFX clips
 * with audio fades) into a single video Blob.
 */
export async function exportMergedTimelineVideo({
  settings,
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

  const v1Spans = buildV1SpanLayouts(clips);
  const v1TotalDuration = v1Spans.length > 0 ? v1Spans[v1Spans.length - 1].timelineEnd : 0;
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

  const { width: W, height: H } = exportSize(settings);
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
  const scheduled = mixer.v1Visible && !mixer.v1Muted
    ? await prepareV1Audio(audioCtx, v1Spans, signal) : new Map<string, AudioBuffer>();
  const mixDest = audioCtx.createMediaStreamDestination();

  // Keep an ultra-quiet oscillator connected so MediaRecorder audio track stays continuous
  const keepAliveOsc = audioCtx.createOscillator();
  const keepAliveGain = audioCtx.createGain();
  keepAliveGain.gain.value = 0.00001;
  keepAliveOsc.connect(keepAliveGain);
  keepAliveGain.connect(mixDest);
  keepAliveOsc.start();

  // Master V1 track gain
  const v1MasterGain = audioCtx.createGain();
  v1MasterGain.gain.value = mixer.v1Muted ? 0 : Math.max(0, Math.min(1.5, mixer.v1Volume / 100));
  v1MasterGain.connect(mixDest);

  // Preload all V1 clips so cut transitions (dissolve/slide/zoom) can composite both sides smoothly
  const preparedV1Map = new Map<string, PreparedV1Clip>();
  if (v1Spans.length > 0) {
    onProgress(2, `V1 映像クリップ (${v1Spans.length}件) を準備中...`);
    for (const span of v1Spans) {
      if (signal?.aborted) throw new Error('書き出しをキャンセルしました。');
      const url = URL.createObjectURL(span.clip.blob);
      try {
        const video = await loadVideoElement(url, scheduled.has(span.clip.id), span.trimStart);
        const gainNode = audioCtx.createGain();
        gainNode.gain.value = 0; // Unmuted only when this clip owns playback
        gainNode.connect(v1MasterGain);
        let mediaSource: MediaElementAudioSourceNode | null = null;
        try {
          mediaSource = audioCtx.createMediaElementSource(video);
          mediaSource.connect(gainNode);
        } catch {
          // Video-only clip
        }
        preparedV1Map.set(span.clip.id, {
          clip: span.clip,
          url,
          video,
          mediaSource,
          gainNode,
          started: false,
        });
      } catch {
        URL.revokeObjectURL(url);
      }
    }
  }

  // Prepare V2 overlays
  const preparedOverlays: PreparedOverlay[] = [];
  if (mixer.v2Visible && overlayClips.length > 0) {
    onProgress(5, 'V2 オーバーレイ素材を読み込み中...');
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
            span,
            trimStart: oc.trimStart,
            url,
            img,
          });
        } else {
          const video = await loadVideoElement(url, true, oc.trimStart);
          preparedOverlays.push({
            clip: oc,
            start: oc.startTime,
            end: oc.startTime + span,
            span,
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
    onProgress(8, `A1 / A2 音声トラック (${audioCandidates.length}件) をデコード中...`);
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
        // Skip undecodable clip
      }
    }
  }

  const activeAudioNodes: AudioBufferSourceNode[] = [];

  const syncPreparedV1Slot = (
    clipId: string,
    targetVideoTime: number,
    shouldRoll: boolean,
    audioGain: number,
  ): HTMLVideoElement | null => {
    const entry = preparedV1Map.get(clipId);
    if (!entry) return null;

    entry.gainNode.gain.setTargetAtTime(scheduled.has(clipId) ? 0 : audioGain, audioCtx.currentTime, 0.015);
    const v = entry.video;
    const maxDur =
      Number.isFinite(v.duration) && v.duration > 0
        ? Math.max(0, v.duration - 0.03)
        : targetVideoTime;
    const clampedTarget = Math.max(0, Math.min(targetVideoTime, maxDur));

    if (shouldRoll) {
      if (!entry.started) {
        entry.started = true;
        if (Math.abs(v.currentTime - clampedTarget) > 0.08) {
          try {
            v.currentTime = clampedTarget;
          } catch {
            // ignore
          }
        }
        void v.play().catch(() => {
          v.muted = true;
          void v.play().catch(() => {});
        });
      } else if (Math.abs(v.currentTime - clampedTarget) > 0.3 && !v.seeking) {
        try {
          v.currentTime = clampedTarget;
        } catch {
          // ignore
        }
      }
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - clampedTarget) > 0.05 && !v.seeking) {
        try {
          v.currentTime = clampedTarget;
        } catch {
          // ignore
        }
      }
    }

    return v;
  };

  const drawCompositeFrame = (timelineTimeSec: number) => {
    // Pure black base so per-clip fade-in/out smoothly fades from/to black
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);

    // 1. Evaluate & draw V1 (primary + optional transition partner + dip veil)
    const evalV1 = evaluateV1FrameAtTime(v1Spans, timelineTimeSec);
    const activeIds = new Set<string>();

    if (mixer.v1Visible && evalV1.primary) {
      const pSpan = evalV1.primary.span;
      activeIds.add(pSpan.clip.id);
      const shouldRollPrimary =
        timelineTimeSec >= pSpan.timelineStart && timelineTimeSec <= pSpan.timelineEnd;
      const secondaryOwnsAudio =
        evalV1.secondary !== null && timelineTimeSec >= evalV1.secondary.span.timelineStart;
      const vPrimary = syncPreparedV1Slot(
        pSpan.clip.id,
        evalV1.primary.videoTimeSec,
        shouldRollPrimary,
        shouldRollPrimary && !secondaryOwnsAudio ? 1 : 0,
      );
      if (vPrimary) {
        drawTransformedVideo(ctx, vPrimary, W, H, evalV1.primary.transform);
      }
    }

    if (mixer.v1Visible && evalV1.secondary) {
      const sSpan = evalV1.secondary.span;
      activeIds.add(sSpan.clip.id);
      const shouldRollSecondary =
        timelineTimeSec >= sSpan.timelineStart && timelineTimeSec <= sSpan.timelineEnd;
      const vSecondary = syncPreparedV1Slot(
        sSpan.clip.id,
        evalV1.secondary.videoTimeSec,
        shouldRollSecondary,
        shouldRollSecondary ? 1 : 0,
      );
      if (vSecondary) {
        drawTransformedVideo(ctx, vSecondary, W, H, evalV1.secondary.transform);
      }
    }

    // Pause and silence any inactive V1 clips
    preparedV1Map.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        if (!entry.video.paused) entry.video.pause();
        entry.gainNode.gain.setTargetAtTime(0, audioCtx.currentTime, 0.01);
      }
    });

    // Dip-to-Black / Dip-to-White transition veil
    if (evalV1.veilColor && evalV1.veilOpacity > 0.005) {
      ctx.save();
      ctx.fillStyle = evalV1.veilColor;
      ctx.globalAlpha = Math.max(0, Math.min(1, evalV1.veilOpacity));
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // 2. Draw active V2 overlays on top (respecting per-clip V2 fadeInSec / fadeOutSec)
    if (mixer.v2Visible) {
      for (const ov of preparedOverlays) {
        const isActive = timelineTimeSec >= ov.start && timelineTimeSec <= ov.end;
        const fadeFactor = isActive
          ? computeVideoFadeFactor(
              timelineTimeSec - ov.start,
              ov.span,
              ov.clip.fadeInSec,
              ov.clip.fadeOutSec,
            )
          : 0;
        const effectiveAlpha = Math.max(0, Math.min(1, ov.clip.opacity * fadeFactor));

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
            if (ov.video.readyState >= 2 && effectiveAlpha > 0.004) {
              ctx.save();
              ctx.globalAlpha = effectiveAlpha;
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
        } else if (ov.img && isActive && effectiveAlpha > 0.004) {
          ctx.save();
          ctx.globalAlpha = effectiveAlpha;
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

  const { mimeType, ext } = pickPreferredVideoMime(settings.resolution);
  const recorder = mimeType
    ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: settings.resolution === 1080 ? 9_000_000 : 4_800_000 })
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
    preparedV1Map.forEach((entry) => {
      entry.video.pause();
      try {
        entry.mediaSource?.disconnect();
        entry.gainNode.disconnect();
      } catch {
        // ignore
      }
      entry.video.removeAttribute('src');
      entry.video.load();
      URL.revokeObjectURL(entry.url);
    });
    preparedV1Map.clear();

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
    drawCompositeFrame(0);
    recorder.start(200);

    // Schedule all A1 & A2 audio clips sample-accurately with per-clip fade-in & fade-out envelopes
    const t0 = audioCtx.currentTime;
    activeAudioNodes.push(...scheduleV1Audio(audioCtx, v1MasterGain, v1Spans, scheduled, 0, t0));
    for (const pa of preparedAudios) {
      const src = audioCtx.createBufferSource();
      src.buffer = pa.buffer;
      const g = audioCtx.createGain();
      const startAt = t0 + pa.start;
      const clipEndOnTimeline = Math.min(totalDuration, pa.start + pa.span);
      const effectiveSpan = Math.max(0.05, clipEndOnTimeline - pa.start);

      const userFadeIn = pa.clip.fadeInSec ?? 0;
      const userFadeOut =
        pa.clip.fadeOutSec !== undefined && pa.clip.fadeOutSec > 0
          ? pa.clip.fadeOutSec
          : pa.clip.track === 'a2' && effectiveSpan > 0.6 && clipEndOnTimeline >= totalDuration - 0.5
            ? 0.35
            : 0;

      applyAudioFadeEnvelope(g.gain, pa.gain, startAt, 0, effectiveSpan, userFadeIn, userFadeOut);

      src.connect(g);
      g.connect(mixDest);
      src.start(startAt, pa.trimStart, effectiveSpan);
      activeAudioNodes.push(src);
    }

    // Unified real-time master clock rendering loop (0 -> totalDuration)
    await new Promise<void>((resolveLoop, rejectLoop) => {
      const startWall = performance.now();
      let rafId: number | null = null;

      const onAbort = () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rejectLoop(new Error('書き出しをキャンセルしました。'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const tick = () => {
        if (signal?.aborted) {
          onAbort();
          return;
        }
        const elapsed = (performance.now() - startWall) / 1000;
        const timelineSec = Math.min(totalDuration, elapsed);
        drawCompositeFrame(timelineSec);

        const pct = Math.min(98, Math.round((timelineSec / Math.max(0.1, totalDuration)) * 88) + 10);
        onProgress(pct, `4トラック合成・エフェクト書き出し中 (${timelineSec.toFixed(1)}s / ${totalDuration.toFixed(1)}s)`);

        if (elapsed >= totalDuration) {
          signal?.removeEventListener('abort', onAbort);
          resolveLoop();
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    });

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
