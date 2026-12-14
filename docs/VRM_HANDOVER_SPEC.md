# V_horse 3Dアバター(VRM)引き継ぎ仕様書

- 作成日:2026-12-13(2026-12-14 更新:衣装を Blender のコードで作り直し、VRM に焼き込み)
- 対象ブランチ:`feature/vrm-3d-avatar`(main 未マージ)
- 関連ドキュメント:[`docs/VRM_MODEL_SPEC.md`](./VRM_MODEL_SPEC.md)(モデル仕様書)、[`docs/VRM_3D_AVATAR.md`](./VRM_3D_AVATAR.md)(組み込み手順の要約)
- 動作確認用プレビュー(作者のみ閲覧可):https://claude.ai/artifact/UEXNkjHW8JEZMtxmXaGKdZ (VRMファイルをドラッグして表示)

> **最新の方式は「衣装を Blender で作って VRM に焼き込み済み」**。VRoid で衣装を作っていた段階や、アプリ側のコードで衣装を足していた段階の記述・データは削除した。アプリに組み込むときは、`public/avatar/vrm/V_horse_avatar.vrm` を読み込むだけでよい。

---

## 1. 目的と範囲

### 1.1 目的
V_horse(競馬予想VTuber収録アプリ)で使っている Live2D 風アバター(`public/avatar/live2d/`)と同じキャラクターを、3Dモデル(VRM)としても使えるようにする。

### 1.2 このブランチで完了していること
| 項目 | 状態 |
|---|---|
| VRoid Studio でのキャラクター制作(顔・髪・体) | 完了 |
| 衣装一式を Blender の Python コードで生成し、VRM に焼き込み(`tools/blender_outfit/`) | 完了 |
| 完成版 VRM 1.0 のリポジトリへの配置 | 完了 |
| アプリと同じ入力で動く参考コンポーネント | 完了(画面には未接続) |
| 依存ライブラリの追加、ビルド・lint 通過 | 完了 |

### 1.3 引き継ぎ後の作業(未着手)
1. アプリ本体への組み込み(エンジン切り替えに「3D」を追加)
2. ポーズ・表情の数値調整(実画面で Live2D 版と見比べて)
3. 録画・OBS 出力での動作確認
4. (済)ポリゴン数の削減。約 13.1 万 → 約 7.6 万(8.3 参照)

---

## 2. ファイル構成

| パス | 種別 | 説明 |
|---|---|---|
| `public/avatar/vrm/V_horse_avatar.vrm` | モデル | **完成版**(衣装焼き込み済み)VRM 1.0、16,473,096 bytes、MD5 `4f59b57c04a30cfd5f92f36a910f0aab`(軽量化済み) |
| `tools/blender_outfit/*.py` | コード | 衣装を生成して VRM に焼き込む Blender スクリプト(使い方は同フォルダの `README.md`) |
| `src/vrm/VrmStageCanvas.tsx` | コード | 参考実装の描画コンポーネント(未接続) |
| (履歴)コミット `7814378` の `public/avatar/vrm/V_horse_avatar.vrm` | モデル | 衣装を焼き込む前の VRoid 素体(MD5 `0b51b3949eb7d74dedb36fdff2406eb7`)。**衣装ビルドの入力専用で、アプリでは使わない** |
| `docs/VRM_3D_AVATAR.md` | 文書 | 組み込み手順の要約 |
| `docs/VRM_MODEL_SPEC.md` | 文書 | モデル仕様書(形・色・骨・表情・許諾・作り方) |
| `docs/VRM_HANDOVER_SPEC.md` | 文書 | 本書(組み込み) |

リポジトリ外(作者の Mac):
- `書類/V_horse_avatar.vroid`:VRoid Studio のプロジェクト(顔・髪・体を直すときだけ使う。中の衣装は使わない)

---

## 3. 依存ライブラリ

| パッケージ | バージョン | 用途 |
|---|---|---|
| `three` | ^0.160.0 | 3D 描画 |
| `@pixiv/three-vrm` | ^3.1.0 | VRM 読み込み・表情・視線・揺れもの |
| `@types/three`(dev) | ^0.160.0 | 型定義 |

この組み合わせで動作確認済み。three を上げる場合は three-vrm の対応バージョンを確認すること。

---

## 4〜6. モデル仕様 → [`docs/VRM_MODEL_SPEC.md`](./VRM_MODEL_SPEC.md)

形・寸法・メッシュ名・配色・表情・揺れもの・許諾・軽量化・作り直し方は、モデル仕様書にまとめた。組み込みでよく使うのは次の 3 つ。
- 帽子+ゴーグルの表示切り替え:ノード `JockeyHelmet`(モデル仕様書 12 章)
- 追加表情:`jito` `tere` `doya` `thinking` `winkSmile` `blush`(同 10 章)
- 許諾:作者のみ・個人非営利・改変/再配布禁止(同 13 章)

---

## 7. 参考コンポーネント仕様(`src/vrm/VrmStageCanvas.tsx`)

### 7.1 Props
`Live2DStageCanvas` と同じ値を受け取れるようにしてある。

| Prop | 型 | 意味 |
|---|---|---|
| `aspectRatio` | `'9:16' \| '16:9'` | 内部解像度 900×1600 / 1280×720 |
| `avatarPose` | `'normal' \| 'point' \| 'guts' \| 'think'` | 腕のポーズ |
| `cameraPreset` | `'full' \| 'upper' \| 'face'` | カメラ位置 |
| `scale` | number(1 = 既定) | カメラの寄り |
| `offsetY` | number(%) | フレームの上下シフト |
| `expressionMode` | `'normal' \| 'happy' \| 'thinking'` | 表情 |
| `isTalking` / `volume` | boolean / 0〜100 | 口パク(`aa` の開き = volume/60、上限1) |
| `showHat` | boolean(省略時 true) | 帽子+ゴーグル(`JockeyHelmet`)の表示 |
| `onCanvasReady` | (canvas \| null) => void | 録画・出力用に canvas を渡す |

### 7.2 動作
| 入力 | 3D での動き | 調整箇所 |
|---|---|---|
| cameraPreset | full: (0,0.95,3.1)→(0,0.85,0) / upper: (0,1.33,1.5)→(0,1.29,0) / face: (0,1.46,0.75)→(0,1.45,0)、画角 30° | `CAMERA_VIEWS` |
| expressionMode | normal: なし / happy: `happy`=1 / thinking: 追加表情 `thinking`=1+首をかしげて上を見る | `EXPRESSIONS` |
| avatarPose | 腕(上腕・前腕)の回転を補間して切り替え | `ARM_POSES`(**仮の値**) |
| 常時 | 自動まばたき(2〜5.5 秒間隔)、呼吸、ゆっくり左右を見る、髪・スカートの揺れ | `frame()` 内 |

- `WebGLRenderer` は `preserveDrawingBuffer: true`(録画で canvas を読むため)。
- 入力値は ref 経由で毎フレーム読むので、props が変わってもレンダラは作り直さない(作り直すのはアスペクト比変更時のみ)。
- アンマウント時に VRM とレンダラを破棄。

---

## 8. 組み込み仕様(引き継ぎ作業)

### 8.1 変更箇所
1. `src/types.ts`:`AvatarEngineMode` に `'vrm-3d'` を追加
2. `src/components/AvatarStage.tsx`:
   - `avatarEngine === 'vrm-3d'` のとき `VrmStageCanvas` を描画(`Live2DStageCanvas` の分岐と同じ位置)
   - エンジン切り替えボタン(`render-mode-btn`)に「3D」を追加
   - `data-variant` などカメラ関連の分岐で `live2dCameraPreset` を 3D にも渡す
3. `src/App.tsx`:エンジン設定の保存・復元(localStorage)に `'vrm-3d'` を許可
4. 録画:`onCanvasReady` で受け取った canvas を、既存の Live2D と同じ経路で録画・OBS 出力に流す

### 8.2 受け入れ条件
- [ ] 表示エンジンを「3D」に切り替えると、帽子付きのキャラクターが表示される
- [ ] 9:16 / 16:9、full / upper / face の全組み合わせで、頭や足が不自然に切れない
- [ ] 話している間(`isTalking`)口が動き、止まると閉じる
- [ ] 表情(normal / happy / thinking)とポーズ(normal / point / guts / think)が切り替わる
- [ ] 録画した動画・OBS 出力に 3D アバターが映る
- [ ] Live2D / 2D ポーズへ切り替えて戻しても、エラーやメモリリークがない
- [ ] `npm run build` と `npm run lint` が通る
- [ ] GitHub Pages(サブパス `/V_horse/`)で VRM が読み込める(`import.meta.env.BASE_URL` 基準のパス)

### 8.3 性能の目安
- VRM 約 17 MB。初回読み込みに数秒かかる(読み込み中の表示あり)。
- 三角形 約 7.6 万、メッシュ 37(詳細はモデル仕様書 5.1・14 章)。主な内訳:帽子+ゴーグル 1.2 万、髪 1.0 万、体 0.9 万、顔 0.75 万、ショートパンツ 0.8 万、スカート 0.27 万+フリル。
- 軽量化の方法(`tools/blender_outfit/parts_light.py` と各部品の格子):
  - 色の境目が格子のマスに沿う部品(帽子・ゴーグル・イヤリング・バックル)は、作るときの格子を粗くした(`L.res(細かい値, 軽い値)`)
  - 柄を画像で貼る部品(髪・スカート・ブーツ・上着・袖など)は Blender の頂点の間引き(Decimate, Collapse)。UV とウェイトは保たれる
  - 顔と表情用の赤みはシェイプキーがあるので触らない
- ビルド時に `OUTFIT_LIGHT=0` を付けると、同じデザインの軽量化前(約 12.1 万)を作れる。比較画像用。

---

## 9. 確認済みの事項

| 確認内容 | 結果 |
|---|---|
| `npm run build`(tsc + vite build) | 通過 |
| `npm run lint`(oxlint) | 新規ファイルの警告なし(既存の `App.tsx` の警告 4 件はそのまま) |
| 一時テストページで `VrmStageCanvas` を表示 | 全身・バストアップ・笑顔+口パク・指差し・ガッツポーズ・考えるの描画を確認(テストページはコミットしていない) |
| 完成版 VRM の再読み込み(Blender / three-vrm) | 表情 14 種・揺れもの 18 組・コライダー 28・メタデータが素体と一致 |
| ポーズ確認(three-vrm) | 笑顔+手振り、驚き+脚上げ 30°、体のひねりで衣装が追従。スカートは脚に押されて広がる |
| リポジトリのスクリプトで素体(`7814378`)からビルドし直し | 配置した VRM と同じサイズのファイルができることを確認 |
| 前・横・後ろ・斜めから設定画と見比べ | 目・髪・耳かけ・イヤリング・背中の柄・靴下の色を確認 |

---

## 10. 既知の制約・注意点

1. **ポーズの値は仮**:`ARM_POSES` は動作確認用の概算。
2. モデルそのものの制約(衣装はこの体専用、ヒールなし、髪の毛束は VRoid の形のまま など)は、モデル仕様書 16 章を参照。

---

## 11. モデルを更新するときの手順 / 12. 経緯

モデル仕様書の 15 章(手順)と 17 章(経緯)に移した。
