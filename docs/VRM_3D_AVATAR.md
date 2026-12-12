# 3Dアバター(VRM)導入メモ

Live2D版と同じキャラクター(ジョッキー服)を、VRoid Studioで3Dモデル化したVRMを追加しました。
このブランチでは **素材・ライブラリ・参考実装まで** を入れてあり、アプリ本体(AvatarStage / App)への組み込みはまだしていません。

## 追加したもの

| パス | 内容 |
|---|---|
| `public/avatar/vrm/V_horse_avatar.vrm` | VRM 1.0 モデル本体(約16MB)。VRoid Studio から書き出し |
| `src/vrm/jockeyOutfit.ts` | VRMに入っていない衣装パーツを実行時に作って骨に付けるコード |
| `src/vrm/VrmStageCanvas.tsx` | 参考実装。`Live2DStageCanvas` と同じ入力で3Dアバターを描画するコンポーネント(未接続) |
| `design/vrm_textures/*.png` | VRoidで衣装に貼った柄の元画像(菱形柄・たすき・リボン・ベルト等) |
| `package.json` | `three@0.160`、`@pixiv/three-vrm@3.1`、`@types/three@0.160` を追加 |

## モデルの中身と、コードで足している部分

VRMファイルに入っているもの:
- 顔・髪・目(緑)・表情(blink / aa / happy / relaxed / surprised など標準の表情)
- 衣装:短い丈のジョッキーシャツ(菱形柄・たすき・リボン・袖の白ライン・白い裾と袖口)、肌色のおへそ部分、茶色ベルトと蹄鉄バックル、ピンクのスカート、緑ラインのニーハイ、ベルト付き白ブーツ
- 髪とスカートの揺れ(SpringBone)

VRMに入っておらず、`jockeyOutfit.ts` で実行時に付けているもの:
- `buildHat()`:ジョッキー帽とゴーグル(頭の骨に attach)
- `buildAccessories(vrm)`:イヤリング、腰のポーチ、手首のフリル
- `buildClothingAddons(vrm)`:白い手袋、白いショートパンツ、スカート下の白いフリル(体・スカートのスキンを複製しているので動きに追従)

**注意**:この3つは VRM を読み込んだ直後、最初の `vrm.update()` より前(初期姿勢のうち)に呼ぶこと。位置はこのモデル専用に合わせてあります。VSeeFace など他アプリでVRMを使うと、これらは表示されません。

## 組み込み手順(案)

1. `src/types.ts` の `AvatarEngineMode` に `'vrm-3d'` を追加
2. `src/components/AvatarStage.tsx` で `avatarEngine === 'vrm-3d'` のときに `VrmStageCanvas` を描画
   - 渡す値は `Live2DStageCanvas` とほぼ同じ:`aspectRatio`, `avatarPose`, `cameraPreset`, `scale`, `offsetY`, `expressionMode`, `isTalking`, `volume`, `onCanvasReady`
   - 録画は `onCanvasReady` で渡す canvas をそのまま使える想定(`preserveDrawingBuffer: true` にしてあります)
3. エンジン切り替えボタン(`render-mode-btn`)に「3D」を追加
4. 必要なら `showHat` を設定UIにつなぐ

## 参考実装(VrmStageCanvas)の対応表

| アプリの値 | 3Dでの動き |
|---|---|
| `expressionMode` normal / happy / thinking | 表情なし / `happy` / `relaxed` 少し+首をかしげて上を見る |
| `isTalking` + `volume` | `aa`(口の開き)を音量に合わせて動かす |
| `avatarPose` normal / point / guts / think | 腕の角度を切り替え(`ARM_POSES` の数値で調整) |
| `cameraPreset` full / upper / face | `CAMERA_VIEWS` のカメラ位置 |
| `scale` / `offsetY` | カメラの寄り / 上下シフト |

その他:自動まばたき、呼吸、ゆっくり左右を見る動き、髪とスカートの揺れは常に動きます。
ポーズや表情の数値は仮です。Live2D版の見え方に合わせて調整してください。

## 確認済みのこと

- `npm run build`(tsc + vite)と `npm run lint` が通ることを確認
- 一時的なテストページで `VrmStageCanvas` を表示し、全身・バストアップ・各ポーズ・笑顔・口パクが描画されることを確認(テストページはコミットしていません)
- three.js / three-vrm はこのバージョン組み合わせで動作確認済み。上げる場合は three-vrm の対応表を確認してください

## 元データ

- VRoid Studio のプロジェクト:作者のMac `書類/V_horse_avatar.vroid`(このリポジトリには入れていません)
- 衣装の変更はVRoid側でカスタムアイテムとして保存済み(トップス・ボトムス・レッグウェア・靴)
- VRM書き出し設定:VRM 1.0、再配布・改変は「禁止」、作者「おるか」
