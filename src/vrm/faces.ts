export const faces = {
  neutral: '通常', happy: '笑顔', thinking: '考え顔', doya: 'ドヤ顔',
  surprised: '驚き', jito: 'ジト目', tere: '照れ', blush: '頬染め',
  winkSmile: 'ウインク', sad: '悲しい', angry: '怒り', relaxed: '安心',
} as const;

export type Face = keyof typeof faces;
export const faceKeys = Object.keys(faces) as Face[];
