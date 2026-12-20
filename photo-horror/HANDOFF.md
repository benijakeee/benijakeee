# 「写真には写っている」制作引き継ぎ / Muse向け

更新日: 2026-12-20  
引き継ぎ時点の基準コミット: `9d8ffd1d8a993992830455e075c233321beac785`

## 0. Museへの依頼

この文書を読んだら、追加の前提確認なしで制作を再開してよい。  
まず現行版をローカルまたはHTTPS環境で起動し、iPhone Safari相当の縦画面でプレイ確認すること。その後、下記「次にやること」の順で改善する。

ゲームの核は変更しない:
- ターン制ではなく完全リアルタイム
- 鍵・探索アイテム・謎解きは不要
- 通常画面では怪異は見えない
- 写真を撮った瞬間だけ怪異の位置が分かる
- 怪異を中央で撮るとフラッシュで押し返せる
- 45秒生存でクリア
- スマホ縦持ちを最優先
- 実カメラ権限は使わない。ゲーム内の仮想カメラのみ

## 1. 現行ソースの起点

### これをSource of Truthにする
Repository: `benijakeee/benijakeee`  
Visibility: public  
Branch: `master`  
Directory: `photo-horror/`

Files:
- `photo-horror/index.html`
- `photo-horror/styles.css`
- `photo-horror/game.js`

基準コミット:
`9d8ffd1d8a993992830455e075c233321beac785`

テスト用URL:
https://raw.githack.com/benijakeee/benijakeee/master/photo-horror/index.html

注意: raw.githack は一時テスト用の第三者配信であり、本番公開先にはしない。

### もう一つ存在するコピー
Repository: `benijakeee/location`  
Visibility: private  
Branch: `main`  
Directory: `game/`

こちらにも同内容があるが、GitHub Pages用workflowが失敗中。今後は二重管理を避けるため、基本は上記public repoの `photo-horror/` を編集すること。正式ホスティングを決めた時点で一本化する。

## 2. GitHub Pages失敗状況

`benijakeee/location` に以下がある:
`.github/workflows/pages.yml`

Actionsは複数回実行されたが失敗。失敗箇所は毎回 `Setup Pages` ステップ。  
`Upload game` と `Deploy to GitHub Pages` までは到達していない。

当時のrepository visibilityはprivate。  
ユーザーが実際に `https://benijakeee.github.io/location/` を開くとGitHubの404ページだった。

正式公開する場合の候補:
1. public repo側でGitHub Pagesを有効化する
2. Cloudflare Pages / Vercel / Firebase Hostingへ切り替える
3. `location` を利用するならSettings > Pagesの設定とprivate repoでのPages利用可否を確認する

公開成功を確認するまで「公開済み」とユーザーへ言わないこと。

## 3. ゲーム仕様

タイトル: **写真には写っている**

キャッチ:
**見えない。写真には写る。45秒、生き残れ。**

### 1プレイの流れ
1. 「始める」
2. 怪異はプレイヤーの周囲360°をリアルタイムで移動しながら接近
3. プレイヤーは画面を左右スワイプしてカメラ方向を回す
4. 通常画面に怪異は表示しない
5. 「撮る」で約0.6秒だけ撮影結果を表示
6. 写真内に怪異が写れば左右位置を判断できる
7. 怪異を画面中央付近で撮影すると FLASH HIT
8. HIT時、怪異との距離が回復する
9. 距離0でGAME OVER
10. 45秒生存すると「朝になった」でCLEAR

### やらないこと
- ターン制
- 左/中央/右の3択操作
- 鍵
- ドア
- アイテム収集
- 謎解き
- 実端末のカメラAPI
- 位置情報
- ログイン

## 4. 現行パラメータ

`game.js` 冒頭:
- DURATION = 45秒
- FOV = 1.02 rad
- HIT_ANGLE = 0.145 rad
- COOLDOWN = 0.62秒

初期state:
- distance = 0.95
- baseSpeed = 0.036
- angularVelocity = ±(0.25〜0.49程度)
- burstIn = 約4.4〜7.4秒

接近速度:
- 時間経過でpressureが最大約1.7倍
- ときどきburstで2.4倍速
- カメラ外にいる場合は1.12倍

FLASH HIT:
- distanceを約 +0.22〜+0.27 回復
- monsterの角速度を反転＋少しランダム化
- 接近burstを解除

スワイプ:
`s.camera=wrap(s.camera+dx*.0068)`

この符号は一度修正済み。左右誘導とスワイプ方向が一致するようにした。

## 5. UI / 表示

スマホ縦画面が主。

上部:
- 怪異との距離 %
- 距離バー
- 朝までの残秒

中央ゲーム画面:
- 真っ暗なLIVE CAMERA
- 中央レティクル
- 初回スワイプヒント
- 危険時の赤ビネット
- 撮影結果のCanvas
- 左右方向キュー
- FLASH HIT表示

下部:
- 大きな「撮る」ボタン
- cooldownバー
- SOUND ON/OFF

開始画面:
- ルールを3ステップで説明

結果画面:
- 生存秒数
- 撮影枚数
- リトライ
- 結果シェア

## 6. 実装構成

### index.html
DOM/UIの骨格。外部ライブラリなし。
`styles.css` と `game.js` を読む。

OG:
- og:title
- og:description
は入っているがOG画像はまだない。

### styles.css
完全CSS。
- dark monochrome
- portrait stage: aspect-ratio 9/14
- safe-area対応
- flash / photoReveal / cue / hit / shakeアニメーション
- prefers-reduced-motion対応

### game.js
Vanilla JavaScriptのみ。

主な関数:
- `resetState()`: プレイ状態初期化
- `initAudio()/tone()/noise()`: WebAudio効果音
- `startGame()`: 開始
- `loop()`: requestAnimationFrameによるリアルタイム進行
- `pan(dx)`: スワイプによるカメラ回転
- `shoot()`: 写真/判定/押し返し
- `drawPhoto()`: Canvasへ撮影結果描画
- `drawMonster()`: 現在はCanvasの簡易人型
- `lose()/win()`: 終了
- `shareResult()`: Web Share API、未対応時clipboard

依存ライブラリなし。ビルド不要。静的3ファイルで動く。

## 7. 現在の怪異表現

重要: **現行の怪異グラフィックは仮。**

Canvasで:
- 黒い楕円の頭
- 細長い胴体
- 両腕
- 白い目
を描いているだけ。

距離が近いほどscaleが大きくなる。
distance < .24で口のような線が追加される。

ここはゲームの一番弱い部分。完成版では最優先で怖くする。

ただし写真だけに出現する、というコア演出は残すこと。

## 8. 音

WebAudioでその場生成。
外部音声ファイルなし。

- shutter: noise + square tone
- FLASH HIT: 低音追加
- heartbeat: 低いsineを2回
- death: noise + sawtooth
- clear: 少し明るいtone

開始ボタンのuser gesture後にAudioContextを初期化する設計。

SOUND OFF可能。

## 9. iPhone/Safariについて

実機iPhoneでの最終テストは**まだ完了していない**。

ChatGPT側で行ったこと:
- JavaScript/DOM構成確認
- Canvas/WebAudioを含むゲームループの擬似統合確認
- 開始→操作→撮影→HIT→GAME OVER→CLEAR→RETRYのロジック確認
- 左右操作バグ修正
- 撮影後の方向指示が「写真で探せ」に上書きされる問題を修正
- 初見難易度を若干緩和

できなかったこと:
- ChatGPT実行環境のブラウザでlocalhost/file URLを開くこと
  - `ERR_BLOCKED_BY_ADMINISTRATOR`
- 物理iPhoneの直接操作
- iPhone Safariで音量・スクロール・タッチ感度・Web Shareを最終確認

ユーザーへ渡したsandbox HTMLはiPhoneで「動かない」と報告あり。
これはゲームコードというよりChatGPT sandbox HTMLがiOS上で実行ページとして扱われない問題。

raw.githack版を案内したが、引き継ぎ時点ではユーザーからプレイ結果フィードバックはまだない。

## 10. 既に直したバグ

### A. 左右スワイプ
旧:
`s.camera=wrap(s.camera-dx*.0068)`

修正後:
`s.camera=wrap(s.camera+dx*.0068)`

方向キューとの整合性のため。

### B. 撮影方向ガイドの上書き
旧updateHUDには:
`else if (!s.seen) setDirective('写真で探せ');`

があり、写真を外した直後の「右へ振れ/左へ振れ」がすぐ消えていた。

現在はこの行を削除済み。

### C. 難易度
baseSpeed:
0.042 → **0.036**

HIT push:
約0.20〜0.255 → **0.22〜0.27**

初見即死を少し緩和。

## 11. 既知の課題 / 未完成

優先度高:
1. **物理iPhone Safariでのプレイテスト**
2. **怪異ビジュアルが弱い**
3. 写真背景もCanvasの簡易線画なので没入感が弱い
4. ゲームが「画面上の数字を管理するゲーム」に寄りすぎる可能性
5. 距離バーが明快すぎてホラー感を弱める可能性
6. 45秒のテンポが本当に適切か未検証
7. raw.githackは本番利用不可
8. 正式公開URLなし
9. OG画像なし
10. アクセス解析なし

確認が必要:
- iOS SafariでPointer Eventsのスワイプ体感
- 画面スクロールが完全に抑止されるか
- iOSのAudioContext挙動
- navigator.share
- navigator.vibrate
  - 未対応環境でも無害にスキップする設計
- 小さいiPhoneで開始画面が窮屈でないか

## 12. 次にやること（推奨順）

### Phase 1: 本物の端末で触れる環境を作る
最優先。
GitHub Pages / Cloudflare Pages / VercelのどれかにHTTPSでdeploy。

要件:
- 1 URLで即プレイ
- ログイン不要
- iPhone Safari対応
- pushで自動deploy

### Phase 2: iPhone実機QA
最低以下を確認:
- 初回ロード
- 始める
- 右スワイプ/左スワイプ
- 連続高速スワイプ
- 撮影連打
- 写真に怪異が出る
- 左右指示が正しい
- 中央HIT
- 音ON/OFF
- 45秒CLEAR
- GAME OVER
- RETRY
- SHARE
- Safari戻る/アプリ切替後の復帰
- 縦画面小型端末

### Phase 3: 怖さを作る
最大の改善ポイント。

方向性:
- 人型を「何か分からない」形にする
- 写真ごとに姿勢を微妙に変える
- 近距離写真だけ顔の情報量が増える
- ごく低確率で予想外の位置に映る
- 画面外ぎりぎりに一部分だけ写る
- 最後の写真専用演出
- クリア後に1枚だけ不穏な写真を入れる

ただし理不尽なランダム即死は避ける。

### Phase 4: 数字UIを減らす検討
現行は距離%がゲームとしては分かりやすい。
一方ホラーとしては説明的すぎる。

候補:
- %を消して波形/ノイズだけにする
- heartbeatで距離を伝える
- 赤いビネットだけで危険度を伝える
- 初回数プレイのみ距離表示

ユーザーと相談して決める。

### Phase 5: SNS拡散仕様
狙いは無料ブラウザゲームとしてXで共有されること。

追加候補:
- 結果画面を画像化
- 「最後の写真」をシェア画像にする
- 生存秒数/撮影枚数/命中回数
- OGP画像
- X投稿用短文
- 1プレイ30〜45秒を維持

## 13. 制作意図

元々、最近Xで回っている短時間・無料・ブラウザ系ホラーの文脈で企画した。

重要なのは規模ではなく:
- URLを開いて即遊べる
- 説明が短い
- 1つの強いギミック
- スクショ/動画で意味が伝わる
- 配信者やX投稿でリアクションが出る
- リトライが速い

このゲームの一文企画:
**「暗闇では見えない怪異を、写真を撮りながら追い、近づかれる前にフラッシュで押し返す。」**

ここから外れる複雑な機能は優先度を下げる。

## 14. Museが作業開始するときのチェックリスト

1. `benijakeee/benijakeee` をcheckout
2. `master` のHEADが少なくとも `9d8ffd1d8a993992830455e075c233321beac785` 以降であることを確認
3. `photo-horror/index.html` を静的serverで起動
4. DevTools mobile viewportで確認
5. 可能なら即HTTPS deploy
6. iPhone Safariで実機プレイ
7. console errorを0にする
8. 現行ゲーム性を壊さずvisual/UXから改善
9. commitは小さく分ける
10. 公開URLとcommit SHAを毎回残す

## 15. ユーザーの直近意向

ユーザーの判断:
- ターン制はやめる
- 鍵などの要素はいらない
- 「写真撮りながら」のリアルタイム性を重視
- 現状のゲーム性については「まぁこんな感じか」と許容
- その後「本実装して」
- 現在はMuseに制作を引き継ぐ

したがって次工程では、ゲームルールを再発明するより、
**実機で触れる状態 → 怖さ/完成度 → 正式公開**
の順が適切。

---
End of handoff.
