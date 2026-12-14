# Blender 衣装ビルダー(V_horse 3Dアバター)

VRoid Studio で作った「顔・髪・体」の VRM に、ジョッキー衣装一式を **Blender の Python コードで生成して焼き込み**、完成版の VRM を書き出すスクリプトです。
出力は `public/avatar/vrm/V_horse_avatar.vrm` に置いて使います。

## 何をしているか

1. 元の VRM を読み込む(VRoid の表情・揺れもの・骨・メタデータはそのまま残る)
2. VRoid の服(Tops / Bottoms / Shoes)を体から外す。外した服は `REF_*` として残し、新しい服の「体に合わせた採寸」と「動きの重み(ウェイト)」の元に使い、書き出し前に削除する
3. 段階ごとに衣装を生成して、骨・ウェイトを付ける
4. 軽量化する(段階 6)
5. VRM 1.0 として書き出す

| 段階 | ファイル | 生成するもの |
|---|---|---|
| 1 | `parts_head.py` | キャップ型のジョッキー帽(縫い目入りの白センター・前〜横の3色の帯・ピンクのボタン・前つば・後ろのアーチ状の開きと調整ベルト)、巻き込み型ゴーグル(白フチ・半透明レンズ・ハイライト・オレンジの当て布)。頭の骨に固定、ノード名 `JockeyHelmet` |
| 2 | `parts_top.py` | クロップ丈の上着(菱形柄・たすき・前立て・裾帯をテクスチャ生成)、ひじ丈の袖+フリル、立ち襟、リボン+ブローチ、袖下で欠けている前腕の肌 |
| 3 | `parts_lower.py` | 巻きスカート型のプリーツスカート(前が短く、左わきに斜めの長い布、裾に白いギャザーフリル)、クリーム色のショートパンツ(脚の筒+折り返しカフス+縫い目)、ベルト+蹄鉄バックル、腰のカードケース、太ももの肌の塗り直し |
| 4 | `parts_limbs.py` | 指なし手袋+手首ベルト、ショートブーツ(平らな厚底・ベルト2本・金具・引き手)、靴下のラインを「白・緑・白・茶」に塗り直し(全周) |
| 5 | `parts_finish.py` | イヤリング(花+白い飾り)、表情用のほおの赤み、追加表情 6 つ(`jito` `tere` `doya` `thinking` `winkSmile` `blush`)。最後に `parts_face.py` を呼ぶ |
| 5 | `parts_face.py` | VRoid の顔と髪の描き直し:丸いアニメ目とハイライト、常時のほおの赤み、ハチミツ色の髪と毛の線・ツヤ・影色、髪のふくらみ・毛先のハネ・耳かけ |
| 6 | `parts_light.py` | 軽量化:柄を画像で貼る部品を Decimate(Collapse)で間引く。帽子・イヤリング等は各部品の格子を `L.res()` で粗くしている。`OUTFIT_LIGHT=0` で無効 |

共通の道具は `outfit_lib.py`(MToon マテリアル、共通の陰影 `apply_style`、メッシュ生成、骨への固定、ウェイト転写)。
スカートとフリルは VRoid のスカート用の揺れ骨(18本)を引き継ぎ、脚のウェイトを外してあるため、脚を上げるとコライダーに押されて広がります。

## 実行方法

必要なもの:Python 3.13、Blender の Python モジュール `bpy`(5.x)、[VRM Add-on for Blender](https://github.com/saturday06/VRM-Addon-for-Blender)

```bash
# 1) bpy を入れる(Blender 本体の Python で実行する場合は不要)
python3.13 -m venv .venv && . .venv/bin/activate && pip install bpy

# 2) VRM アドオンを「ユーザースクリプト」として置く
git clone https://github.com/saturday06/VRM-Addon-for-Blender vrm-addon
mkdir -p userscripts/addons && cp -r vrm-addon/src/io_scene_vrm userscripts/addons/
export BLENDER_USER_SCRIPTS=$PWD/userscripts

# 3) 元の VRM(VRoid 書き出しの素体)を用意する
#    衣装を焼き込む前の版はリポジトリの履歴にある(ビルドの入力専用。アプリでは使わない)
git show 7814378:public/avatar/vrm/V_horse_avatar.vrm > base.vrm

# 4) ビルド(最後の数字は段階。省略時 6 = 全部+軽量化)
python -I tools/blender_outfit/build_outfit.py base.vrm out.vrm

# 軽量化前の細かいモデル(比較用)
OUTFIT_LIGHT=0 python -I tools/blender_outfit/build_outfit.py base.vrm out_full.vrm
```

所要時間は 30 秒ほど。生成したテクスチャは `OUTFIT_TEX_DIR`(既定 `/tmp/outfit_tex`)にも PNG で出ます(VRM 内にも埋め込み済み)。

## 直し方のヒント

- 色は `outfit_lib.py` の `PALETTE` と、各 `parts_*.py` の `COL` / `*_pattern()` 関数で決めています
- 位置・寸法は各ファイル冒頭の定数(`HEM_Z`、`SKIRT_TOP`、`SHORTS_HEM`、`BOOT_TOP` など)。座標は Blender 基準(x = モデルの左、-y = 前、z = 上、単位 m)
- 服の形は「VRoid の古い服(REF_*)や体を光線で測って」決めているので、VRoid 側で体型を大きく変えた場合は、各定数の見直しが必要です
- 元 VRM のライセンス設定(作者のみ・個人非営利・改変/再配布禁止)は書き出し後もそのまま引き継がれます
