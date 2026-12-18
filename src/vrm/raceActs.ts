import type { CameraPreset, FistSide } from '../types';
import type { Face } from './faces';
import type { PointDirection } from './pointing';

export type RaceAct = {
  label: string;
  face: Face;
  camera: CameraPreset;
  mouth: number;
} & (
  | { pose: 'point'; direction: PointDirection }
  | { pose: 'guts'; side: FistSide }
  | { pose: 'normal' | 'think' }
);

export const raceActs: RaceAct[] = [
  { label: '本命発表', face: 'doya', pose: 'point', direction: 'right', camera: 'full', mouth: 110 },
  { label: '穴馬紹介', face: 'winkSmile', pose: 'point', direction: 'upperLeft', camera: 'full', mouth: 105 },
  { label: '危険な人気馬', face: 'jito', pose: 'think', camera: 'upper', mouth: 85 },
  { label: '的中報告', face: 'happy', pose: 'guts', side: 'both', camera: 'full', mouth: 115 },
  { label: 'オープニング', face: 'happy', pose: 'normal', camera: 'upper', mouth: 105 },
  { label: 'レース紹介', face: 'neutral', pose: 'point', direction: 'left', camera: 'full', mouth: 100 },
  { label: '展開分析', face: 'thinking', pose: 'think', camera: 'upper', mouth: 90 },
  { label: '注目馬', face: 'happy', pose: 'point', direction: 'upperRight', camera: 'full', mouth: 105 },
  { label: '買い目発表', face: 'neutral', pose: 'point', direction: 'lowerRight', camera: 'full', mouth: 100 },
  { label: '勝負レース', face: 'doya', pose: 'guts', side: 'left', camera: 'full', mouth: 110 },
  { label: '不的中', face: 'sad', pose: 'normal', camera: 'face', mouth: 80 },
  { label: 'エンディング', face: 'winkSmile', pose: 'normal', camera: 'upper', mouth: 100 },
];

export function mouthPercent(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(70, Math.min(120, value)) : 100;
}
