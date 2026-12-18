// Directions are relative to the viewer, independent of the avatar's anatomical sides.
export const directions = {
  upperLeft: [-1, 1, '↖ 左上'], upperRight: [1, 1, '↗ 右上'],
  left: [-1, 0, '← 左'], right: [1, 0, '→ 右'],
  lowerLeft: [-1, -1, '↙ 左下'], lowerRight: [1, -1, '↘ 右下'],
} as const;

export type PointDirection = keyof typeof directions;
