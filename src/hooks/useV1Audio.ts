import { useEffect, useMemo, useRef, useState } from 'react';
import type { TimelineClip } from '../types';
import { buildV1SpanLayouts } from '../utils/timelineEffects';
import { prepareV1Audio, scheduleV1Audio } from '../utils/v1Audio';

type Engine = { ctx: AudioContext; buffers: Map<string, AudioBuffer>; clips: TimelineClip[] };
export function useV1Audio(clips: TimelineClip[], playing: boolean, time: number, seekId: number, volume: number) {
  const spans = useMemo(() => buildV1SpanLayouts(clips), [clips]);
  const [ready, setReady] = useState<Engine | null>(null);
  const engine = ready?.clips === clips ? ready : null;
  const position = useRef(time);
  position.current = time;
  const master = useRef<GainNode | null>(null);
  useEffect(() => {
    setReady(null);
    if (!window.AudioContext || !clips.some((c,i) => i && c.transitionIn && c.transitionIn.type !== 'none')) return;
    const ctx = new AudioContext();
    const controller = new AbortController();
    void prepareV1Audio(ctx, spans, controller.signal).then(buffers => {
      if (!controller.signal.aborted && buffers.size) setReady({ctx, buffers, clips});
    });
    return () => { controller.abort(); void ctx.close(); };
  }, [clips, spans]);

  // Video is allowed to skip frames. Never interrupt Web Audio to catch up
  // with a late React render or a decoder switch at the end of a dissolve.
  useEffect(() => {
    if (!engine || !playing) return;
    const { ctx, buffers } = engine;
    if (ctx.state === 'suspended') void ctx.resume();
    const gain = ctx.createGain();
    master.current = gain;
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    const nodes = scheduleV1Audio(ctx, gain, spans, buffers, position.current, ctx.currentTime);
    return () => {
      for (const node of nodes) { node.stop(); node.disconnect(); }
      gain.disconnect();
      master.current = null;
    };
  }, [engine, playing, seekId, spans]);

  useEffect(() => {
    const gain = master.current;
    if (gain) gain.gain.setTargetAtTime(volume, gain.context.currentTime, 0.003);
  }, [volume, engine, playing, seekId]);
  return engine?.buffers;
}
