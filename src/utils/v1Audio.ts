import { getEffectiveCutTransition, type V1SpanLayout } from './timelineEffects';

type Buffers = Map<string, AudioBuffer>;
const decoded = new WeakMap<Blob, Promise<AudioBuffer | null>>();

export async function prepareV1Audio(ctx: AudioContext, spans: V1SpanLayout[], signal?: AbortSignal) {
  const buffers: Buffers = new Map();
  // Decode only transition neighbours. Other clips keep native streaming playback.
  for (let i = 1; i < spans.length; i++) {
    const pair = [spans[i - 1], spans[i]];
    if (!getEffectiveCutTransition(pair[0], pair[1]).duration) continue;
    for (const {clip} of pair) {
      if (signal?.aborted) return buffers;
      if (clip.still || buffers.has(clip.id)) continue;
      let pending = decoded.get(clip.blob);
      if (!pending) {
        pending = clip.blob.arrayBuffer().then(data => ctx.decodeAudioData(data)).catch(() => null);
        decoded.set(clip.blob, pending);
      }
      const buffer = await pending;
      if (buffer && buffer.duration > clip.trimStart) buffers.set(clip.id, buffer);
    }
  }
  return buffers;
}

// Keep cut points and the total duration fixed. Never expose trimmed-out samples.
export function scheduleV1Audio(ctx: AudioContext, output: AudioNode, spans: V1SpanLayout[],
  buffers: Buffers, from: number, now: number) {
  const nodes: AudioBufferSourceNode[] = [];
  function halfOverlap(i: number) {
    const a = spans[i - 1], b = spans[i];
    if (!a || !b || !getEffectiveCutTransition(a, b).duration) return 0;
    // A split can be reloaded from IndexedDB as two different Blob instances.
    // Compare the PCM around the common cut before skipping the crossfade.
    const prev = buffers.get(a.clip.id), next = buffers.get(b.clip.id);
    if (prev && next && a.trimEnd === b.trimStart && prev.length === next.length &&
        prev.sampleRate === next.sampleRate && prev.numberOfChannels === next.numberOfChannels) {
      const frame = Math.round(a.trimEnd * prev.sampleRate);
      const matches = Array.from({length: prev.numberOfChannels}, (_, channel) => {
        const l = prev.getChannelData(channel), r = next.getChannelData(channel);
        const first = Math.max(0, frame - 256);
        return l.subarray(first, frame + 256).every((sample, j) => sample === r[first + j]);
      });
      if (matches.every(Boolean)) return 0;
    }
    return Math.min(0.012, a.span * 0.005, b.span * 0.005);
  }
  for (const s of spans) {
    const buffer = buffers.get(s.clip.id);
    if (!buffer) continue;
    const left = halfOverlap(s.index), right = halfOverlap(s.index + 1);
    const start = s.timelineStart - left;
    const end = s.timelineEnd + right;
    if (end <= from) continue;
    const elapsed = Math.max(0, from - start);
    const when = now + Math.max(0, start - from);
    const length = end - start;
    // Compensate only for the overlap and small encoder rounding errors.
    const available = Math.min(buffer.duration, s.trimEnd) - s.trimStart;
    if (available <= 0) continue;
    const rate = (available >= s.span - Math.min(0.08, s.span * 0.005) ? available : s.span) / length;
    const offset = s.trimStart + elapsed * rate;
    if (offset >= buffer.duration) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const level = ctx.createGain();
    source.connect(level);
    level.connect(output);
    // Equal-power sine/cosine fades, including seeks into a running fade.
    const gain = (t: number) => Math.sin(Math.PI / 2 * Math.max(0, Math.min(1,
      left ? t / (2 * left) : 1, right ? (length - t) / (2 * right) : 1)));
    level.gain.setValueAtTime(gain(elapsed), when);
    for (const [a,b] of [[0, 2 * left], [length - 2 * right, length]]) {
      if (a === b || elapsed >= b) continue;
      const first = Math.max(a, elapsed);
      if (first > elapsed) level.gain.setValueAtTime(1, when + first - elapsed);
      for (let k = 1; k <= 16; k++) {
        const t = first + (b - first) * k / 16;
        level.gain.linearRampToValueAtTime(gain(t), when + t - elapsed);
      }
    }
    source.onended = () => { source.disconnect(); level.disconnect(); };
    source.start(when, offset);
    source.stop(when + length - elapsed);
    nodes.push(source);
  }
  return nodes;
}
