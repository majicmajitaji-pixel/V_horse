/**
 * Client-side media inspection helpers for V2 overlay images/videos
 * and A1/A2 audio clips (duration decoding + lightweight thumbnail extraction).
 */

export interface InspectedOverlayMedia {
  mediaType: 'image' | 'video';
  duration: number;
  trimStart: number;
  trimEnd: number;
  thumbnailUrl: string;
  mimeType: string;
}

export interface InspectedAudioMedia {
  duration: number;
  mimeType: string;
}

function makeThumbnailCanvasDataUrl(
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
): string {
  const maxDim = 160;
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const scale = Math.min(1, maxDim / Math.max(safeW, safeH));
  const w = Math.max(1, Math.round(safeW * scale));
  const h = Math.max(1, Math.round(safeH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, w, h);
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

export async function inspectOverlayFile(file: File): Promise<InspectedOverlayMedia> {
  const isImage =
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name);

  if (isImage) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('画像ファイルの読み込みに失敗しました。'));
        el.src = url;
      });
      const thumb = makeThumbnailCanvasDataUrl(
        img,
        img.naturalWidth || 160,
        img.naturalHeight || 160,
      );
      return {
        mediaType: 'image',
        duration: 60, // Images can be freely stretched up to 60s
        trimStart: 0,
        trimEnd: 5.0, // Sensible 5.0s default display span
        thumbnailUrl: thumb,
        mimeType: file.type || 'image/png',
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Video overlay
  const url = URL.createObjectURL(file);
  try {
    const { duration, thumbnailUrl } = await new Promise<{
      duration: number;
      thumbnailUrl: string;
    }>((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;

      let settled = false;
      const done = (dur: number, thumb: string) => {
        if (settled) return;
        settled = true;
        video.removeAttribute('src');
        video.load();
        resolve({ duration: dur, thumbnailUrl: thumb });
      };

      video.onerror = () => {
        if (settled) return;
        settled = true;
        reject(new Error('動画ファイルの読み込みに失敗しました。'));
      };

      video.onloadedmetadata = () => {
        const dur =
          Number.isFinite(video.duration) && video.duration > 0
            ? Number(Math.max(0.3, video.duration).toFixed(2))
            : 5.0;
        if (video.readyState >= 2) {
          done(dur, makeThumbnailCanvasDataUrl(video, video.videoWidth || 160, video.videoHeight || 160));
          return;
        }
        try {
          video.currentTime = Math.min(0.1, dur / 3);
        } catch {
          done(dur, '');
        }
      };

      video.onseeked = () => {
        const dur =
          Number.isFinite(video.duration) && video.duration > 0
            ? Number(Math.max(0.3, video.duration).toFixed(2))
            : 5.0;
        done(dur, makeThumbnailCanvasDataUrl(video, video.videoWidth || 160, video.videoHeight || 160));
      };

      video.src = url;
      window.setTimeout(() => {
        if (!settled) done(5.0, '');
      }, 4500);
    });

    return {
      mediaType: 'video',
      duration,
      trimStart: 0,
      trimEnd: duration,
      thumbnailUrl,
      mimeType: file.type || 'video/mp4',
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function inspectAudioFile(file: File | Blob): Promise<InspectedAudioMedia> {
  const mimeType = file.type || 'audio/wav';

  // Prefer Web Audio decodeAudioData for exact sample-accurate duration
  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (AudioContextCtor) {
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContextCtor();
      const buf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
        return {
          duration: Number(Math.max(0.2, decoded.duration).toFixed(2)),
          mimeType,
        };
      }
    } catch {
      // Fallback to HTMLAudioElement metadata below
    } finally {
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const duration = await new Promise<number>((resolve) => {
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      let settled = false;
      const finish = (val: number) => {
        if (settled) return;
        settled = true;
        audio.removeAttribute('src');
        audio.load();
        resolve(val);
      };
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          finish(Number(Math.max(0.2, audio.duration).toFixed(2)));
        } else {
          finish(5.0);
        }
      };
      audio.onerror = () => finish(5.0);
      audio.src = url;
      window.setTimeout(() => finish(5.0), 4000);
    });
    return { duration, mimeType };
  } finally {
    URL.revokeObjectURL(url);
  }
}
