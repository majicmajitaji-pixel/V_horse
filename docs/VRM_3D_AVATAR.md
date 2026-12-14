# 3Dアバター(VRM)導入メモ

Live2D版と同じキャラクター(ジョッキー服)の3Dモデル(VRM)を追加しました。
顔・髪・体は VRoid Studio 製、**衣装はすべて Blender の Python コードで作って VRM に焼き込み済み**です。
このブランチでは **素材・ライブラリ・参考実装まで** を入れてあり、アプリ本体(AvatarStage / App)への組み込みはまだしていません。
詳しい仕様は [`VRM_HANDOVER_SPEC.md`](./VRM_HANDOVER_SPEC.md) を参照してください。
アプリで使うのは `public/avatar/vrm/V_horse_avatar.vrm` の1ファイルだけです(以前の段階のモデルや柄画像は削除済み)。

モデルの詳しい仕様は [`docs/VRM_MODEL_SPEC.md`](./VRM_MODEL_SPEC.md)、組み込みの詳細は [`docs/VRM_HANDOVER_SPEC.md`](./VRM_HANDOVER_SPEC.md)。

## 追加したもの

| パス | 内容 |
|---|---|
| `public/avatar/vrm/V_horse_avatar.vrm` | 完成版 VRM 1.0(衣装込み・軽量化済み、約16MB、約7.6万三角形) |
| `tools/blender_outfit/` | 衣装を生成して VRM に焼き込む Blender スクリプトと使い方(`README.md`) |
| `docs/VRM_MODEL_SPEC.md` | モデル仕様書 |
| `src/vrm/VrmStageCanvas.tsx` | 参考実装。`Live2DStageCanvas` と同じ入力で3Dアバターを描画するコンポーネント(未接続) |
| `package.json` | `three@0.160`、`@pixiv/three-vrm@3.1`、`@types/three@0.160` を追加 |

## モデルに入っているもの

- 顔・髪(ハチミツ色の金髪、耳かけ)・目(緑〜琥珀のグラデーションの丸い目)・表情(blink / aa / happy / relaxed / surprised など標準の表情に加えて、`jito` `tere` `doya` `thinking` `winkSmile` `blush` を追加)
- 衣装一式:キャップ型のジョッキー帽(後ろに開きと調整ベルト)+巻き込み型ゴーグル、クロップ丈の上着(菱形柄・たすき・前立て・立ち襟・リボンとブローチ・ひじ丈の袖とフリル)、巻きスカート型のプリーツスカート(前が短く、左わきに長い布)+白いフリル、クリーム色のショートパンツ(折り返しカフス)、蹄鉄バックルのベルト、腰のカードケース、指なし手袋、平らな厚底のショートブーツ(ベルト2本)、白・緑・白・茶のラインの靴下、花と白い飾りのイヤリング
- 髪・スカート・胸の揺れ(SpringBone)と、脚・腕・体のコライダー

衣装も VRM に入っているので、アプリ側で衣装を足すコードは不要です。VSeeFace など他のアプリでも衣装ごと表示されます。
帽子とゴーグルは `JockeyHelmet` という1つのノードなので、表示の切り替えは `vrm.scene.getObjectByName('JockeyHelmet').visible` で行えます。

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
| `expressionMode` normal / happy / thinking | 表情なし / `happy` / 追加表情 `thinking`+首をかしげて上を見る |
| `isTalking` + `volume` | `aa`(口の開き)を音量に合わせて動かす |
| `avatarPose` normal / point / guts / think | 腕の角度を切り替え(`ARM_POSES` の数値で調整) |
| `cameraPreset` full / upper / face | `CAMERA_VIEWS` のカメラ位置 |
| `scale` / `offsetY` | カメラの寄り / 上下シフト |
| `showHat` | `JockeyHelmet`(帽子+ゴーグル)の表示 |

その他:自動まばたき、呼吸、ゆっくり左右を見る動き、髪とスカートの揺れは常に動きます。
ポーズや表情の数値は仮です。Live2D版の見え方に合わせて調整してください。

## 衣装を直すとき

`tools/blender_outfit/README.md` の手順で、衣装を焼き込む前の VRoid 素体(履歴のコミット `7814378` にある VRM)からビルドし直します。所要時間は30秒ほどです。

## 元データ

- VRoid Studio のプロジェクト(顔・髪・体を直すときだけ使用):作者のMac `書類/V_horse_avatar.vroid`(このリポジトリには入れていません)
- VRM のライセンス設定:作者「おるか」、作者のみ・個人非営利、再配布・改変は「禁止」(作者本人の利用には影響しません)
