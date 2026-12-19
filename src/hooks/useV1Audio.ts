import { useEffect, useMemo, useRef, useState } from 'react';
import type { TimelineClip } from '../types';
import { buildV1SpanLayouts } from '../utils/timelineEffects';
import { prepareV1Audio, scheduleV1Audio } from '../utils/v1Audio';

type Engine = { ctx: AudioContext; buffers: Map<string, AudioBuffer>; clips: TimelineClip[] };
export function useV1Audio(clips: TimelineClip[], playing: boolean, time: number, volume: number) {
  const spans = useMemo(() => buildV1SpanLayouts(clips), [clips]);
  const [ready, setReady] = useState<Engine | null>(null);
  const engine = ready?.clips === clips ? ready : null;
  const clock = useRef<number | null>(null);
  const gain = useRef<GainNode | null>(null);
  const nodes = useRef<AudioBufferSourceNode[]>([]);
  function stop() {
    for (const node of nodes.current) { node.stop(); node.disconnect(); }
    gain.current?.disconnect();
    gain.current = null;
    nodes.current = [];
    clock.current = null;
  }
  useEffect(() => {
    setReady(null);
    if (!window.AudioContext || !clips.some((c,i) => i && c.transitionIn && c.transitionIn.type !== 'none')) return;
    const ctx = new AudioContext();
    const controller = new AbortController();
    void prepareV1Audio(ctx, spans, controller.signal).then(buffers => {
      if (!controller.signal.aborted && buffers.size) setReady({ctx, buffers, clips});
    });
    return () => { controller.abort(); stop(); void ctx.close(); };
  }, [clips, spans]);

  useEffect(() => {
    if (!engine || !playing || !volume) return;
    const { ctx } = engine;
    if (ctx.state === 'suspended') void ctx.resume();
    return stop;
  }, [engine, playing, volume]);

  useEffect(() => {
    if (!engine || !playing || !volume) return;
    const { ctx, buffers } = engine;
    if (clock.current !== null && Math.abs(ctx.currentTime - clock.current - time) < 0.08) return;
    stop();
    const master = ctx.createGain();
    gain.current = master;
    master.gain.value = volume;
    master.connect(ctx.destination);
    const now = ctx.currentTime;
    clock.current = now - time;
    nodes.current = scheduleV1Audio(ctx, master, spans, buffers, time, now);
  }, [engine, playing, time, volume, spans]);
  return engine?.buffers;
}
