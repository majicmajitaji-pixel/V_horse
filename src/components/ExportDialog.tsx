import { useEffect, useRef, useState } from 'react';
import type { AspectRatio, OverlayClip, TimelineClip } from '../types';
import { exportSize, pickPreferredVideoMime, type ExportSettings } from '../utils/videoExporter';
import './ExportDialog.css';

interface Props {
  clips: TimelineClip[];
  overlays: OverlayClip[];
  fallback: AspectRatio;
  duration: number;
  onCancel: () => void;
  onStart: (settings: ExportSettings) => void;
}

export function ExportDialog({ clips, overlays, fallback, duration, onCancel, onStart }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ratio, setRatio] = useState<AspectRatio | 'auto'>('auto');
  const [resolution, setResolution] = useState<720 | 1080>(720);
  const [source, setSource] = useState<{ width: number; height: number } | null>();
  const firstOverlay = overlays.reduce<OverlayClip | undefined>(
    (first, item) => !first || item.startTime < first.startTime ? item : first, undefined);
  const clip = clips[0] ?? firstOverlay;
  const image = !clips.length && firstOverlay?.mediaType === 'image';

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    if (!clip) {
      setSource(null);
      return;
    }
    setSource(undefined);
    const media = image ? new Image() : document.createElement('video');
    const url = URL.createObjectURL(clip.blob);
    const finish = () => {
      const [width, height] = media instanceof HTMLVideoElement
        ? [media.videoWidth, media.videoHeight] : [media.naturalWidth, media.naturalHeight];
      setSource(width && height ? { width, height } : null);
      clearTimeout(timer);
    };
    const timer = window.setTimeout(finish, 5000);
    media.onerror = finish;
    if (media instanceof HTMLVideoElement) {
      media.preload = 'metadata';
      media.onloadedmetadata = finish;
    } else media.onload = finish;
    media.src = url;
    return () => {
      clearTimeout(timer);
      media.onerror = media.onload = media.onloadedmetadata = null;
      media.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [clip, image]);

  const detected = !source || source.width === source.height ? fallback
    : source.width > source.height ? '16:9' : '9:16';
  const aspect = ratio === 'auto' ? detected : ratio;
  const settings = { aspect, resolution };
  const { width, height } = exportSize(settings);
  const format = pickPreferredVideoMime(resolution).ext.toUpperCase();
  const pending = ratio === 'auto' && source === undefined;

  return (
    <dialog ref={dialog} className="export-dialog" aria-labelledby="export-title"
      onCancel={onCancel} onKeyDown={e => e.stopPropagation()}>
      <h2 id="export-title">書き出し設定</h2>
      <p>{source === undefined ? '素材を確認中…' : source
        ? `${clips.length ? 'V1' : 'V2'} 先頭素材　${source.width} × ${source.height}${source.width === source.height ? '（正方形のため画面設定を使用）' : ''}`
        : '素材の向きを取得できないため画面設定を使用'}</p>
      <fieldset>
        <legend>画面の向き</legend>
        {(['auto', '9:16', '16:9'] as const).map(value => (
          <button key={value} type="button" data-ratio={value} aria-pressed={ratio === value}
            onClick={() => setRatio(value)}>
            {value === 'auto' ? '自動判定' : value === '9:16' ? '縦 9:16' : '横 16:9'}
          </button>
        ))}
      </fieldset>
      <fieldset>
        <legend>解像度</legend>
        {([720, 1080] as const).map(value => (
          <button key={value} type="button" data-resolution={value} aria-pressed={resolution === value}
            onClick={() => setResolution(value)}>{value}p</button>
        ))}
      </fieldset>
      <output aria-live="polite">
        <b>{pending ? '判定中…' : `${aspect === '9:16' ? '縦' : '横'} ${aspect}　${width} × ${height}`}</b>
        {format} ・ 30 fps ・ 約{duration.toFixed(1)}秒
      </output>
      <p>V1の映像は全体を収め、向きが異なる場合は黒い余白を付けます。V2は各素材の配置設定を使います。</p>
      {source && (width > source.width || height > source.height) &&
        <p>元の素材より大きい出力サイズです。拡大しても元の細部は増えません。</p>}
      <footer>
        <button type="button" onClick={onCancel}>戻る</button>
        <button type="button" id="btn-export-start" disabled={pending}
          onClick={() => onStart(settings)}>書き出し開始</button>
      </footer>
    </dialog>
  );
}
