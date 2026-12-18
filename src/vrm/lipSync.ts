import type { Face } from './faces';

export const vowels = ['aa', 'ih', 'ou', 'ee', 'oh'] as const;

// Approximate spectral envelopes in dB relative to the loudest band.
// 11 bands, each 300 Hz wide starting at 150 Hz. These are visual cues,
// not a speech recognizer. Include alternatives for different voice registers.
const envelopes = [
  [-8,-12,-5,-2,-5,-6,-16,-24,-32,-35,-36],
  [0,-9,-17,-30,-31,-35,-32,-26,-27,-22,-12],
  [0,-10,-10,-19,-19,-22,-29,-34,-36,-36,-36],
  [0,-7,-6,-20,-24,-30,-25,-18,-21,-20,-22],
  [-1,-5,-3,-9,-20,-29,-35,-36,-36,-36,-36],
  [-2,-6,-3,-4,-16,-15,-31,-35,-36,-36,-36],
  [0,-10,-12,-32,-31,-36,-36,-36,-36,-36,-31],
  [0,-6,-11,-21,-24,-30,-35,-34,-36,-36,-36],
  [0,-7,-6,-22,-26,-33,-34,-28,-26,-28,-30],
  [0,-3,-5,-12,-24,-32,-36,-36,-36,-36,-36],
];

const openness: Record<Face, number> = {
  neutral: 1, happy: 0.59, thinking: 0.85, doya: 0.8, surprised: 0.64,
  jito: 0.78, tere: 0.77, blush: 0.95, winkSmile: 0.59,
  sad: 0.78, angry: 0.88, relaxed: 0.85,
};

export function createLipSync() {
  const weights = new Float32Array(5);
  const bands = new Float32Array(11);
  let spectrum = new Float32Array(512);
  return (source: AnalyserNode | null, volume: number, face: Face, dt: number) => {
    let selected = 0; // Keep the original open-mouth cue for demo/hold without audio.
    let strength = Math.min(1, volume / 60);
    if (source && volume > 0) {
      if (spectrum.length !== source.frequencyBinCount) spectrum = new Float32Array(source.frequencyBinCount);
      source.getFloatFrequencyData(spectrum);
      bands.fill(-120);
      let peak = -120;
      const step = source.context.sampleRate / source.fftSize;
      for (let i = Math.ceil(150 / step); i < spectrum.length && i * step < 3450; i++) {
        const band = Math.floor((i * step - 150) / 300);
        bands[band] = Math.max(bands[band], spectrum[i]);
        peak = Math.max(peak, spectrum[i]);
      }
      let best = Infinity;
      for (let i = 0; i < envelopes.length; i++) {
        let distance = 0;
        for (let j = 0; j < bands.length; j++) {
          distance += (Math.max(-36, bands[j] - peak) - envelopes[i][j]) ** 2;
        }
        if (distance < best) {
          best = distance;
          selected = i % vowels.length;
        }
      }
      // Suppress residual analyser noise during the voice gate's release hold.
      strength = Math.min(1, volume / 43) * Math.max(0, Math.min(1, (peak + 65) / 22));
    }
    const blend = 1 - Math.exp(-dt * (strength ? 28 : 35));
    for (let i = 0; i < weights.length; i++) {
      const target = selected === i ? strength * openness[face] * 0.88 : 0;
      weights[i] += (target - weights[i]) * blend;
      if (weights[i] < 0.001) weights[i] = 0;
    }
    return weights;
  };
}
