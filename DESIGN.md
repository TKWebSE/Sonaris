# 見た目の決まり

暗いガラス調。Material Design 3 の考え方（役割で決める色、4/8 px の余白、状態の重ね方、44 px 以上のタッチ範囲）を土台にし、面だけを半透明にしています。主役は「曲を探す・再生する・容量を見る」で、装飾は操作の結果が分かる場所にだけ使います。

## Emerald Nocturne（Web）

曲名と操作を優先し、強い光は外周と再生ボタンに限定します。ジャケットは曲IDから色を決めた円盤です。外部の画像や音声解析は使いません。Web の配色は `src/player.css` の `html:root`、従来の共通基準色は `:root` にあります。ネイティブ版は `mobile/theme.ts` の基準色を維持しています。

| 役割 | 値 | 使う場所 |
| --- | --- | --- |
| 背景 | `#05120F` | 左上に `#0D9488`、右下に `#34D399` の光 |
| 文字 / 補助文字 | `#E6FFF5` / `#A6C6BC` | 本文 / 説明、時刻、未選択タブ |
| 強調 | `#34D399` → `#77F4D3` | 再生、進捗、容量 |
| 警告 | `#ff9aa8` | 削除、エラー |
| ガラス面 | `rgb(9 36 30 / 0.84)`＋上辺の光 | ライブラリ、再生・譜面、プレイヤー |
| 縁 / 光沢 | `rgb(230 255 245 / 0.16)` / 同色 26% | 面の境界 / 上端の1 px |
| 余白 | 4, 8, 12, 16, 24 px | すべて |
| 角丸 | 20 / 14 px | 面 / ボタン・入力欄 |
| 動き | 120〜160 ms | 操作の強調、曲カード、パネルの表示 |

## 操作の状態

- 触れる（マウスのみ）: 縁が緑に光る
- 押す: 1 px 沈み、内側に影
- 選択: 緑の面と縁。`aria-pressed` / `aria-selected` / `aria-current` と必ず一致
- キーボード: ミント色の枠
- 動きを減らす設定では、変化の動きと自動スクロールの滑らかさを止める。透明度を下げる設定では、不透明な面にする

## 部品とライセンス

外部の部品、書体、画像、CDN は使っていません。アイコンと曲の目印（曲ごとに色が決まる円盤）は、このリポジトリのために描いたものです。考え方の参考: [Material Design 3](https://m3.material.io/)、[Apple HIG](https://developer.apple.com/design/human-interface-guidelines/)。コードや図版の転用はありません。

## 背景と操作の比較

| 案 | 特徴 | 採否 |
| --- | --- | --- |
| 静止グラデーション | 描画を更新せず、動きが苦手な場合にも使える | 手動停止・動きの軽減時 |
| CSS の環境光 | 1枚の光を片道26秒で移動。背面の連続ぼかしを避ける | 通常時。非表示時は休止 |
| WebGL の流体 | 入力に反応できるが、常時描画と描画資源の管理が必要 | 見送り |

[Bencho](https://bencho.dev/) の Cover player と Drip slider、[Arc UI](https://uiarc.dev/docs/introduction) の Slider と Filter toolbar を操作の比較に使いました。独自の弾性や遅延は加えず、音量・速度は操作中に明るさを変え、進捗は音声の現在時刻を直接使います。曲カードの登場は先頭8件までです。

[Motion](https://github.com/motiondivision/motion)、[Ola](https://github.com/franciscop/ola)、[WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation)、[cinemaESP32](https://github.com/kyoro/cinemaESP32) の公開リポジトリは MIT 表示を確認しました。今回は CSS のみで表現でき、外部ライブラリの商用再配布や React の追加はありません。Bencho・Arc UI の部品も複製しません。[第三者のプレイヤー分析](https://getdesign.md/spotify/design-md) と [DESIGN.md の事例集](https://github.com/VoltAgent/awesome-design-md) は情報の優先順位を考える参考にしました。
