import { Eye, EyeOff, RotateCcw, Sparkles, Wand2 } from 'lucide-react';
import type {
  ChannelTitlePosition,
  ChannelTitleSettings,
  EpisodeTitlePosition,
  EpisodeTitleSettings,
  TitleFontStyle,
  TitleTelopSettings,
} from '../types';

interface TitleTelopSectionProps {
  settings: TitleTelopSettings;
  onUpdateChannel: (patch: Partial<ChannelTitleSettings>) => void;
  onUpdateEpisode: (patch: Partial<EpisodeTitleSettings>) => void;
  isEpisodeIntroPlaying: boolean;
  onPlayEpisodeIntro: () => void;
}

const CHANNEL_POSITIONS: Array<{ value: ChannelTitlePosition; label: string }> = [
  { value: 'top-left', label: '左上' },
  { value: 'top-right', label: '右上' },
  { value: 'bottom-left', label: '左下' },
  { value: 'center-big', label: '中央どでか' },
];

const EPISODE_POSITIONS: Array<{ value: EpisodeTitlePosition; label: string }> = [
  { value: 'center-big', label: '中央どでか' },
  { value: 'center', label: '中央' },
  { value: 'top', label: '上部' },
  { value: 'bottom', label: '下部' },
];

const FONT_STYLES: Array<{ value: TitleFontStyle; label: string }> = [
  { value: 'rounded', label: '丸ゴシック' },
  { value: 'mincho', label: '明朝' },
];

export function TitleTelopSection({
  settings,
  onUpdateChannel,
  onUpdateEpisode,
  isEpisodeIntroPlaying,
  onPlayEpisodeIntro,
}: TitleTelopSectionProps) {
  const { channel, episode } = settings;
  const channelFontScale = channel.fontScale ?? 100;
  const episodeFontScale = episode.fontScale ?? 100;

  return (
    <section
      className="panel-section panel-magical-telop"
      aria-label="タイトルテロップ（魔法少女フレーム）"
    >
      <div className="section-heading">
        <Wand2 size={15} />
        <h2>タイトルテロップ</h2>
        <span className="section-hint">魔法少女フレーム・最大2行フィット</span>
      </div>

      {/* ① Channel Title Telop */}
      <div className="telop-subcard">
        <div className="telop-subcard-head">
          <span className="telop-subcard-title">① チャンネルタイトル</span>
          <button
            id="btn-channel-title-toggle"
            type="button"
            className={`telop-switch ${channel.visible ? 'is-on' : ''}`}
            onClick={() => onUpdateChannel({ visible: !channel.visible })}
            aria-pressed={channel.visible}
          >
            {channel.visible ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{channel.visible ? '表示中' : '非表示'}</span>
          </button>
        </div>

        <div className="flip-textarea-wrap">
          <label htmlFor="input-channel-title" className="sr-only">
            チャンネル名（最大2行）
          </label>
          <textarea
            id="input-channel-title"
            rows={2}
            placeholder="例：マジカル競馬☆チャンネル（改行で2行指定もOK）"
            value={channel.text}
            onChange={(e) => onUpdateChannel({ text: e.target.value })}
          />
        </div>

        <div className="telop-option-row">
          <span className="telop-option-label">位置</span>
          <div className="telop-seg-group" role="group" aria-label="チャンネルタイトルの表示位置">
            {CHANNEL_POSITIONS.map((opt) => (
              <button
                key={opt.value}
                id={`btn-channel-pos-${opt.value}`}
                type="button"
                className={`telop-seg-btn ${channel.position === opt.value ? 'is-active' : ''}`}
                onClick={() => onUpdateChannel({ position: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="telop-option-row">
          <span className="telop-option-label">書体</span>
          <div className="telop-seg-group" role="group" aria-label="チャンネルタイトルの書体">
            {FONT_STYLES.map((opt) => (
              <button
                key={opt.value}
                id={`btn-channel-font-${opt.value}`}
                type="button"
                className={`telop-seg-btn ${channel.fontStyle === opt.value ? 'is-active' : ''}`}
                onClick={() => onUpdateChannel({ fontStyle: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-channel-size">プレートサイズ</label>
            <span className="mono-val">{channel.size}%</span>
          </div>
          <input
            id="slider-channel-size"
            type="range"
            min={65}
            max={150}
            step={5}
            value={channel.size}
            onChange={(e) => onUpdateChannel({ size: Number(e.target.value) })}
          />
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-channel-font-scale">文字サイズ倍率（微調整）</label>
            <div className="slider-right-group">
              <span className="mono-val">{channelFontScale}%</span>
              {channelFontScale !== 100 && (
                <button
                  id="btn-channel-font-reset"
                  type="button"
                  className="btn-link-reset"
                  onClick={() => onUpdateChannel({ fontScale: 100 })}
                  title="文字サイズ倍率を100%に戻す"
                >
                  <RotateCcw size={11} />
                  <span>100%</span>
                </button>
              )}
            </div>
          </div>
          <input
            id="slider-channel-font-scale"
            type="range"
            min={70}
            max={140}
            step={5}
            value={channelFontScale}
            onChange={(e) => onUpdateChannel({ fontScale: Number(e.target.value) })}
          />
        </div>
      </div>

      {/* ② Episode Anime Title Telop */}
      <div className="telop-subcard">
        <div className="telop-subcard-head">
          <span className="telop-subcard-title">② 今回の回・アニメタイトル</span>
          <button
            id="btn-episode-title-toggle"
            type="button"
            className={`telop-switch ${episode.visible ? 'is-on' : ''}`}
            onClick={() => onUpdateEpisode({ visible: !episode.visible })}
            aria-pressed={episode.visible}
          >
            {episode.visible ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{episode.visible ? '常時表示' : '非表示'}</span>
          </button>
        </div>

        <button
          id="btn-episode-play-intro"
          type="button"
          className={`btn-magical-intro ${isEpisodeIntroPlaying ? 'is-playing' : ''}`}
          onClick={onPlayEpisodeIntro}
        >
          <Sparkles size={14} />
          <span>
            {isEpisodeIntroPlaying
              ? 'OPタイトル演出 再生中...（もう一度再生）'
              : 'タイトル演出を再生（キラキラ拡大→3秒表示）'}
          </span>
        </button>

        <div className="input-row">
          <label htmlFor="input-episode-label" className="input-tag tag-magical-gold">
            話数
          </label>
          <input
            id="input-episode-label"
            type="text"
            placeholder="例：第1話 / #01 / 日本ダービー回"
            value={episode.episodeLabel}
            onChange={(e) => onUpdateEpisode({ episodeLabel: e.target.value })}
          />
        </div>

        <div className="flip-textarea-wrap">
          <label htmlFor="input-episode-main" className="sr-only">
            アニメ回メインタイトル（最大2行）
          </label>
          <textarea
            id="input-episode-main"
            rows={2}
            placeholder="例：波乱の日本ダービー！&#10;本命はキミに決めた！"
            value={episode.mainTitle}
            onChange={(e) => onUpdateEpisode({ mainTitle: e.target.value })}
          />
        </div>

        <div className="telop-option-row">
          <span className="telop-option-label">位置</span>
          <div className="telop-seg-group" role="group" aria-label="アニメ回タイトルの表示位置">
            {EPISODE_POSITIONS.map((opt) => (
              <button
                key={opt.value}
                id={`btn-episode-pos-${opt.value}`}
                type="button"
                className={`telop-seg-btn ${episode.position === opt.value ? 'is-active' : ''}`}
                onClick={() => onUpdateEpisode({ position: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="telop-option-row">
          <span className="telop-option-label">書体</span>
          <div className="telop-seg-group" role="group" aria-label="アニメ回タイトルの書体">
            {FONT_STYLES.map((opt) => (
              <button
                key={opt.value}
                id={`btn-episode-font-${opt.value}`}
                type="button"
                className={`telop-seg-btn ${episode.fontStyle === opt.value ? 'is-active' : ''}`}
                onClick={() => onUpdateEpisode({ fontStyle: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-episode-size">プレートサイズ</label>
            <span className="mono-val">{episode.size}%</span>
          </div>
          <input
            id="slider-episode-size"
            type="range"
            min={75}
            max={150}
            step={5}
            value={episode.size}
            onChange={(e) => onUpdateEpisode({ size: Number(e.target.value) })}
          />
        </div>

        <div className="slider-block">
          <div className="slider-header">
            <label htmlFor="slider-episode-font-scale">文字サイズ倍率（微調整）</label>
            <div className="slider-right-group">
              <span className="mono-val">{episodeFontScale}%</span>
              {episodeFontScale !== 100 && (
                <button
                  id="btn-episode-font-reset"
                  type="button"
                  className="btn-link-reset"
                  onClick={() => onUpdateEpisode({ fontScale: 100 })}
                  title="文字サイズ倍率を100%に戻す"
                >
                  <RotateCcw size={11} />
                  <span>100%</span>
                </button>
              )}
            </div>
          </div>
          <input
            id="slider-episode-font-scale"
            type="range"
            min={70}
            max={140}
            step={5}
            value={episodeFontScale}
            onChange={(e) => onUpdateEpisode({ fontScale: Number(e.target.value) })}
          />
        </div>
      </div>
    </section>
  );
}
