import type { OverlayClip, TimelineClip } from '../types';
import { buildV1SpanLayouts } from './timelineEffects';

export type Transfer = { from: 'v1' | 'v2'; id: string; at?: number };

export function destination(clips: TimelineClip[], overlays: OverlayClip[], move: Transfer) {
  const spans = buildV1SpanLayouts(clips);
  if (move.from === 'v1') {
    const span = spans.find(s => s.clip.id === move.id);
    if (!span) return null;
    return { clip: span.clip, time: move.at ?? span.timelineStart, index: span.index };
  }
  const clip = overlays.find(c => c.id === move.id);
  if (!clip) return null;
  const at = move.at ?? clip.startTime;
  const cuts = [0, ...spans.map(s => s.timelineEnd)];
  const time = cuts.reduce((best, t) => Math.abs(t - at) < Math.abs(best - at) ? t : best);
  return { clip, time, index: cuts.indexOf(time) };
}

// V1's playback and export pipeline uses video elements. Keep the source image
// separately so moving it back to V2 restores transparency and editability.
async function stillVideo(blob: Blob, seconds: number) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(2, 2 * Math.round(bitmap.width * scale / 2));
  canvas.height = Math.max(2, 2 * Math.round(bitmap.height * scale / 2));
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const stream = canvas.captureStream(10);
  try {
    const mimeType = ['video/mp4;codecs=avc1.4d4028', 'video/webm;codecs=vp8', 'video/mp4']
      .find(t => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks: Blob[] = [];
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => reject(new Error('画像を動画化できませんでした。'));
      recorder.onstop = () => chunks.length ? resolve(new Blob(chunks, { type: recorder.mimeType }))
        : reject(new Error('画像を動画化できませんでした。'));
    });
    recorder.start();
    const redraw = () => ctx.drawImage(canvas, 0, 0);
    redraw();
    const interval = window.setInterval(redraw, 80);
    const timeout = window.setTimeout(() => recorder.stop(), seconds * 1000 + 120);
    try { return await done; }
    finally { clearInterval(interval); clearTimeout(timeout); }
  } finally { stream.getTracks().forEach(t => t.stop()); }
}

export async function transfer(clips: TimelineClip[], overlays: OverlayClip[], move: Transfer) {
  const target = destination(clips, overlays, move);
  if (!target) throw new Error('移動する素材が見つかりません。');
  const { time, index } = target;
  let main = [...clips], layers = [...overlays];
  if (move.from === 'v1') {
    const [source] = main.splice(index, 1);
    const { order: _order, still, ...rest } = source;
    const duration = source.trimEnd - source.trimStart;
    layers.push({ opacity: 1, fit: 'contain', ...rest, startTime: time,
      mediaType: still ? 'image' : 'video',
      ...(still ? { blob: still.blob, mimeType: still.blob.type, duration: still.duration,
        trimStart: 0, trimEnd: duration } : {}) });
  } else {
    const source = overlays.find(c => c.id === move.id)!;
    const { startTime: _startTime, mediaType, ...rest } = source;
    const duration = source.trimEnd - source.trimStart;
    const blob = mediaType === 'image' ? await stillVideo(source.blob, duration) : source.blob;
    main.splice(index, 0, { ...rest, order: index, blob,
      ext: blob.type.split(';')[0].split('/')[1] || 'mp4',
      ...(mediaType === 'image' ? { still: {blob: source.blob, duration: source.duration},
        duration, trimStart: 0, trimEnd: duration, mimeType: blob.type } : {}) });
    layers = overlays.filter(c => c.id !== move.id);
  }
  main = main.map((clip, order) => clip.order === order ? clip : { ...clip, order });
  return { main, layers, time };
}
