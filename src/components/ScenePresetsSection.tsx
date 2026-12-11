import { useState, type FormEvent } from 'react';
import {
  Bookmark,
  Check,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { ScenePreset } from '../types';
import { summarizeScenePreset } from '../utils/scenePresets';

interface ScenePresetsSectionProps {
  presets: ScenePreset[];
  activePresetId: string | null;
  onApplyPreset: (preset: ScenePreset) => void;
  onRegisterCurrentAsPreset: (name: string) => void;
  onOverwritePreset: (id: string) => void;
  onRenamePreset: (id: string, name: string) => void;
  onDeletePreset: (id: string) => void;
  onRestoreDefaultPresets: () => void;
}

export function ScenePresetsSection({
  presets,
  activePresetId,
  onApplyPreset,
  onRegisterCurrentAsPreset,
  onOverwritePreset,
  onRenamePreset,
  onDeletePreset,
  onRestoreDefaultPresets,
}: ScenePresetsSectionProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [justUpdatedId, setJustUpdatedId] = useState<string | null>(null);

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onRegisterCurrentAsPreset(trimmed);
    setNewName('');
    setIsAdding(false);
  };

  const handleStartRename = (preset: ScenePreset) => {
    setRenamingId(preset.id);
    setRenameDraft(preset.name);
  };

  const handleCommitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenamePreset(id, trimmed);
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleOverwrite = (id: string) => {
    onOverwritePreset(id);
    setJustUpdatedId(id);
    window.setTimeout(() => {
      setJustUpdatedId((cur) => (cur === id ? null : cur));
    }, 1200);
  };

  return (
    <section
      id="section-scene-presets"
      className="panel-section panel-scene-presets"
      aria-label="演出プリセット（シーン登録）"
    >
      <div className="section-heading">
        <Bookmark size={15} />
        <h2>演出プリセット</h2>
        <button
          id="btn-scene-preset-add-open"
          type="button"
          className={`btn-preset-add-trigger ${isAdding ? 'is-open' : ''}`}
          onClick={() => {
            setIsAdding((prev) => !prev);
            setNewName('');
          }}
          title="現在の画面構成（キャラ・ポーズ・画角・背景・ボード・テロップ）を新規プリセットとして登録"
        >
          {isAdding ? <X size={12} /> : <Plus size={12} />}
          <span>{isAdding ? '閉じる' : '現在の画面を登録'}</span>
        </button>
      </div>

      {isAdding && (
        <form className="scene-preset-add-form" onSubmit={handleCreateSubmit}>
          <label htmlFor="input-scene-preset-name" className="sr-only">
            演出プリセット名
          </label>
          <input
            id="input-scene-preset-name"
            type="text"
            placeholder="名前を入力（例：本命発表・買い目ボックス）"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            autoFocus
            maxLength={32}
          />
          <button
            id="btn-scene-preset-save"
            type="submit"
            className="btn-preset-save"
            disabled={!newName.trim()}
          >
            <Check size={13} />
            <span>登録</span>
          </button>
        </form>
      )}

      {presets.length === 0 ? (
        <div className="scene-preset-empty">
          <p>登録されている演出プリセットはありません。</p>
          <button
            id="btn-scene-presets-restore"
            type="button"
            className="btn-secondary"
            onClick={onRestoreDefaultPresets}
          >
            <RotateCcw size={13} />
            <span>初期プリセット（5種）を復元</span>
          </button>
        </div>
      ) : (
        <div className="scene-preset-grid" role="list" aria-label="登録済み演出プリセット一覧">
          {presets.map((preset) => {
            const isActive = activePresetId === preset.id;
            const isRenaming = renamingId === preset.id;
            const isJustUpdated = justUpdatedId === preset.id;
            const tags = summarizeScenePreset(preset.snapshot);

            return (
              <div
                key={preset.id}
                role="listitem"
                className={`scene-preset-card ${isActive ? 'is-active' : ''} ${
                  isRenaming ? 'is-renaming' : ''
                }`}
              >
                {isRenaming ? (
                  <div className="scene-preset-rename-row">
                    <input
                      id={`input-preset-rename-${preset.id}`}
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCommitRename(preset.id);
                        } else if (e.key === 'Escape') {
                          setRenamingId(null);
                        }
                      }}
                      autoFocus
                      maxLength={32}
                      aria-label="プリセット名を変更"
                    />
                    <button
                      id={`btn-preset-rename-ok-${preset.id}`}
                      type="button"
                      className="preset-mini-btn is-confirm"
                      onClick={() => handleCommitRename(preset.id)}
                      title="名前を保存"
                      aria-label="名前を保存"
                    >
                      <Check size={12} />
                    </button>
                    <button
                      type="button"
                      className="preset-mini-btn"
                      onClick={() => setRenamingId(null)}
                      title="キャンセル"
                      aria-label="キャンセル"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      id={`btn-scene-preset-${preset.id}`}
                      type="button"
                      className="scene-preset-apply-btn"
                      onClick={() => onApplyPreset(preset)}
                      title={`「${preset.name}」の画面構成を1クリックで呼び出す`}
                    >
                      <span className="scene-preset-name">{preset.name}</span>
                      <span className="scene-preset-tags">
                        {isJustUpdated ? (
                          <span className="scene-preset-tag is-saved">上書き保存済</span>
                        ) : (
                          tags.map((tag) => (
                            <span key={tag} className="scene-preset-tag">
                              {tag}
                            </span>
                          ))
                        )}
                      </span>
                    </button>
                    <div className="scene-preset-actions">
                      <button
                        id={`btn-preset-overwrite-${preset.id}`}
                        type="button"
                        className="preset-mini-btn"
                        onClick={() => handleOverwrite(preset.id)}
                        title="現在の画面設定で上書き更新"
                        aria-label={`${preset.name}を現在の画面で上書き更新`}
                      >
                        <RefreshCw size={11} />
                      </button>
                      <button
                        id={`btn-preset-rename-${preset.id}`}
                        type="button"
                        className="preset-mini-btn"
                        onClick={() => handleStartRename(preset)}
                        title="名前を変更"
                        aria-label={`${preset.name}の名前を変更`}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        id={`btn-preset-delete-${preset.id}`}
                        type="button"
                        className="preset-mini-btn is-danger"
                        onClick={() => onDeletePreset(preset.id)}
                        title="このプリセットを削除"
                        aria-label={`${preset.name}を削除`}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
