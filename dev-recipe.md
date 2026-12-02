# サルベドTCG 開発・ビルド手順書（どのPCからでも作業できるように）

最終更新: 2026-09-04。新しい教訓が出たらこのファイルを更新すること。

## 全体構成
- `client/` … ゲーム本体(Web)。ここを直せばWeb版・次回ストアビルドの両方に反映される
- `server/` … Node.js(Express+socket.io)。DBはNeon PostgreSQL(接続はRenderの環境変数DATABASE_URL)
- `android/` `ios/` … Capacitorのネイティブ殻。clientを同梱して各ストアに出す
- 本番: https://game.sarubedo.jp （Render。**mainにpushすると自動デプロイ**、反映は1〜3分）
- リポジトリ: github.com/larcruki-rgb/salvado-tcg （ケーさん=sarubedopr-createはCollaborator）

## Web版の修正フロー（どのPCでも可）
1. `git clone` または `git pull` → `npm install`
2. client/ を修正 → **index.htmlの該当scriptの `?v=` を1つ上げる**（キャッシュ対策）
3. commit → push（ケーさんのGO必須）→ https://game.sarubedo.jp で反映確認

## ローカル動作確認（サーバー込み）
- PostgreSQLが必要: `brew install postgresql@16` →
  `LC_ALL=en_US.UTF-8 /opt/homebrew/opt/postgresql@16/bin/pg_ctl -D /opt/homebrew/var/postgresql@16 start`
  → `createdb salvado_dev`
- 起動: `DATABASE_URL=postgres://localhost/salvado_dev PORT=3200 node server/index.js`
- スマホ実機からは `http://<MacのIP>:3200/`（同一Wi-Fi）
- パスワード再設定メールはGMAIL_APP_PASSWORD未設定時、送信せずログにURLを出す

## Androidビルド（.aab）
署名鍵（Dropbox同期済み・どのPCにもある）:
- `Dropbox/デスク同期/テスト/salvado-upload.keystore`
- `Dropbox/デスク同期/テスト/KEYSTORE_SECRET.txt` … 「ラベル : 値」形式。
  6行目=alias / 7行目=ストアパス / 8行目=キーパス。**値はコロンの後ろだけ抽出**（行全体では通らない）

必要ツール(初回のみ): `brew install openjdk@21 android-commandlinetools bundletool`
→ `android/local.properties` に `sdk.dir=/opt/homebrew/share/android-commandlinetools`

手順:
1. `npx cap sync android`
2. `android/app/build.gradle` の versionCode を+1、versionName を更新
3. `cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@21 PATH=$JAVA_HOME/bin:$PATH ./gradlew bundleRelease`
4. 署名: `jarsigner -keystore <keystore> -storepass <7行目> -keypass <8行目> app/build/outputs/bundle/release/app-release.aab <alias>`
5. **検品（必須・全部やる）**:
   - `bundletool dump manifest --bundle X.aab | grep -o 'versionCode="[0-9]*"\|versionName="[^"]*"'`
   - 署名指紋が過去版と一致: `keytool -printcert -jarfile X.aab | grep SHA256`
   - アイコン目視: `unzip -o X.aab "base/res/mipmap-xxxhdpi-v4/ic_launcher.png"` → 猫キャラか見る
   - 主要画像: `unzip -l X.aab | grep -E "lobby_logo|account.js"`
   - AdMob: `bundletool dump manifest --bundle X.aab | grep -o "AD_ID\|ca-app-pub-[0-9~]*"`
6. Play Console →テストとリリース→製品版→新しいリリースを作成→.aabをドロップ→公開の概要から審査に送信

## iOSビルド（Macのみ・Xcode必要）
1. `npx cap sync ios`
2. `ios/App/App.xcodeproj/project.pbxproj` の MARKETING_VERSION と CURRENT_PROJECT_VERSION(ビルド番号)を上げる（各2箇所）
3. Xcodeで `ios/App/App.xcodeproj` を開く → 接続先「Any iOS Device (arm64)」→ Product→Archive → Distribute App→App Store Connect→Upload
   （dSYM警告(GoogleMobileAds等)は無害・無視してよい）
4. App Store Connect（編集は会社Apple ID `sarubedo@sarubedo.co.jp`）:
   バージョン作成→最新情報記入→ビルド添付（輸出コンプライアンスは「上記のどれでもない」=標準暗号のみ）→審査へ提出
   ※App Review情報のテストアカウントは保存済みで引き継がれる

## ストア申告まわりの教訓（変更時に必ず見る）
- 広告の有無を変えたら: Playデータセーフティ + **ASCの年齢制限の「広告」項目**（1.1はここ漏れで2.3.6却下）
- 個人情報の収集を変えたら: 両ストア申告 + https://sarubedo.jp/tcg-privacy.html （salvado-websiteリポジトリ）を先に更新
- 審査用テストアカウント: sarubedopr+review@gmail.com / Review-2026-tcg（本番環境に実在）
- aabは「ビルドしたマシンの状態」が全て入る。**検品を省略しない**（v6=画像4枚欠落、v7=アイコンがCapacitorデフォルト、の前科）

## デッキ検証ゲートウェイ(将来のガチャ/所有制の土台) — 2026-09-06
- デッキを受け取る7つのsocket入口は全て `server/deckValidation.js` の `validateDeck()` を経由する
- 基本整合性(実在ID/枚数/形式)を検証。**デッキ指定時は全モード60枚ちょうど必須**(2026-09-06オーナー決定)。デッキ未指定(既定デッキ)は従来通り可
- ガチャ導入時は `getAllowedCount()` を「acquire:'gacha'はuser_inventoryの所有数、'free'はInfinity」に差し替えるだけで全モードに効く
- 新カードに所有制を付けるには shared/cards.js の定義に `acquire:'gacha'` を書く

## ゲーム終了の終端処理(_terminate) — 2026-09-20
- LP0や降参で終了する時は必ず `GameState._terminate(loser)` を通る（checkWin/surrender）。
  最終stateUpdate→待ち行列・プロンプト全破棄→gameOver を最後のイベントとして送る
- 終了後は sweep/broadcast/prompt/ack/解決キューの各入口が `_gameOver` で全て止まる。
  終了後に蘇生プロンプトが勝敗モーダルを上書きして試合が閉じなくなるバグの恒久対策
- 回帰テスト: `node tests/regen_after_gameover.test.js`（致死+同時死亡でプロンプトが飛ばない／非致死で蘇生が出る）
- 注意: 「changeLifeに勝敗判定を埋め込む」案は採用していない。同一解決内でダメージ→回復する効果があった場合に
  早すぎる終了を招く恐れがあるため。checkWinの呼び出し位置は従来のまま

## プロンプト用モーダル(#modal)の扱い — 2026-09-20
- `showModal()` は #modal を共用するため、**回答待ちのプロンプト(ブロック選択/チェーン応答/蘇生確認など)を
  表示中に別の情報表示で showModal() を呼ぶと上書きされ、回答不能=進行不能になる**
  （実例: アサキの手札覗きが2.5秒遅延で出て、相手の攻撃中のブロック選択モーダルを消していた）
- 情報表示(手札覗き等)は `showPeekPanel()` のような独立パネルに出す。#modal は「回答が必要なもの」専用
- 保険: クライアントは stateUpdate で「pendingPromptがあるのに #modal が閉じている」を検知すると
  `resendPrompt` を送り、サーバー(GameRoom)が未回答プロンプトを再送する

## 再接続(rejoin)の復帰処理 — 2026-09-20
- 再接続時は `broadcastState()` を呼ばない（プロンプト待ちで保留中の `_afterSweepAction` を早撃ちする）。
  `stateUpdate` を送り直し、その席の未回答プロンプトを再送し、解決演出のack待ち中(`_awaitingAck`)なら自動ack
- `_awaitingAck` は GameRoom が resolveResults を送った時に立て、両者のackが揃った時/終了時に下りる

## クリーチャーを場に出す処理は `_enterField()` に集約 — 2026-09-20
- 通常投稿(playCard)/青春詭弁/動画復元など、場に出す経路は全て `GameState._enterField(card, p, src)` を通す。
  登場時能力(etb_*)の処理はここにだけ書く。**新しい強制召喚カードを作る時もここを呼ぶ**(コピペ禁止)
- 「ゾーンから選んで出す」候補は `_legalHandHeroCandidates()` / `_legalGraveCreatureCandidates()` で
  **選ばせる瞬間に**同名制限まで含めて絞る。選んでから弾く作りにすると停止やCPUの無限ループになる
- 弾く場合の作法: 合法な候補だけで再提示、候補が無ければ `_continueAfterPick()` で解決を再開
- 回帰テスト: `node tests/resolve_prompt_reentry.test.js`（A〜G）

## 既知の注意点
- 広告バナーは「ロビーのみ表示」。表示/非表示はclient/ads.jsのupdateBanner()が自動管理
  （初回読込中に対戦へ入ると残るバグは2026-09-03修正済み。1.2.0以前のストア版には残存）
- salvado-websiteリポジトリは裏で自動push(ハレ阻止)が走る → pushが弾かれたら `git pull --rebase` してから
- サーバーの環境変数(Render): DATABASE_URL / GMAIL_APP_PASSWORD。Renderはsarubedopr@gmail.com名義（サービス本体はまっきーにさんのワークスペースから移管予定）

## クイックマッチの幽霊接続対策（2026-09-21）
- 対戦を始めるハンドラは、検証(デッキ・部屋の存在・満席)が全部通った後に `detachSocketFromRooms(socket)` で前の部屋を抜ける。先に抜くと失敗時に今の対戦が敗北扱いになる
- 待機枠に同じプレイヤーIDの古い接続がいたら、古い方を捨てて新しい接続で待ち直す(「waitingだけ返す」は永久待機を生む)
- 放置判定 `GameRoom._expireTurn`: 一度も操作していないプレイヤーの時間切れ、または2ターン連続の時間切れ(自分でendTurnした時だけ連続回数リセット)で `gs._terminate(p)` → 通常のgameOver経路で記録される
- socket.io は pingInterval 10s / pingTimeout 8s。死んだ接続の検出は最大18秒
- シナリオテスト: `TURN_TIMER_MS=3000` でサーバーを起動して `node tests/ghost_match.e2e.js`（socket.io-client が無ければ `SIO_CLIENT=<path>`）

## 切断からの復帰（2026-09-21）
- 対戦中の切断は `RECONNECT_GRACE_MS`(既定30秒)だけ席を保持。戻らなければ相手の勝ち(opponentLeft)
- クライアントは接続のたびに `rejoin` を送る(再接続時は即、起動時は300ms後)。アプリ完全終了→開き直しでも猶予内なら盤面・未回答プロンプト・タイマーごと復帰する
- 端末識別子 `deviceKey`(localStorage `salvado_device_key`、接続時の auth で送る→`socket.deviceKey`、`room.deviceKeys[seat]`に記録)。rejoin の規則: 別端末からは戻れない／席に生きた接続がいれば横取りしない／同じ端末の再起動なら古い接続を置き換える(先に席を差し替えてから古い接続を切る。逆順だと切断処理が対戦離脱と誤認する)。鍵の無い旧クライアントは従来通り playerId だけで判定
- rejoin 時は `room.getTurnTimerState()` でターン残り時間も送り直す
- 起動時の自動復帰は `rejoin {startup:true}`。チュートリアルの部屋は対象外。明示的に「ロビーに戻る」で再読込する時は先に `leaveRoom` を送る(`leaveRoomAndReload()`)。送らないと自動復帰で同じ部屋に戻される
- テスト: `node tests/rejoin_after_kill.e2e.js`（ローカルサーバーを RECONNECT_GRACE_MS=5000 TURN_TIMER_MS=20000 で起動。ターン制限は猶予より長く）

## ロビー掲示板（2026-09-24 第1段階）
- サーバー: `server/board.js`（/board/posts 一覧・投稿、/like、/report、/board/block、DELETE /board/posts/:id、POST /board/notice）。テーブル board_posts/likes/reports/blocks は初回アクセス時に自動作成
- 投稿は登録者のみ（Auth.attachUser + requireAuth）。200字、30秒/1件、50件/日、通報は1分5件。通報3件で自動非表示＋ `BOARD_REPORT_TO`（既定 sarubedopr@gmail.com）へメール（GMAIL_APP_PASSWORD 必須）
- NGワード: `server/board_ngwords.txt`（1行1語）。変更後は `POST /board/reload-ngwords`（x-admin-token）か再起動。表示名にも同じフィルタ
- 運営操作は環境変数 `BOARD_ADMIN_TOKEN`（Renderに設定。値は Dropbox/AI関連/Claude環境/secrets/salvado_board_admin_token.txt）を `x-admin-token` ヘッダーで送る:
  - 削除: `curl -X DELETE https://game.sarubedo.jp/board/posts/<id> -H "x-admin-token: ..."`
  - お知らせ: `curl -X POST https://game.sarubedo.jp/board/notice -H "x-admin-token: ..." -H "Content-Type: application/json" -d '{"body":"..."}'`（ロビー上部に1件だけ表示。前のお知らせは自動で消える）
- 対戦募集: クライアントが createRoom → waiting の roomId で投稿。サーバーは「自分が作った待機中の部屋」だけ許可。10分で一覧から消える。参加は joinRoom
- クライアント: `client/board.js`（ロビーの #boardPanel）。ルール同意は localStorage `salvado_board_rules_ok`
- テスト: `BOARD_ADMIN_TOKEN=testadmin` でローカル起動 → `node tests/board.e2e.js`（11シナリオ）
- ストア申告: UGC追加につき Play データセーフティ「その他のユーザー作成コンテンツ」/ASC「ユーザーコンテンツ」/tcg-privacy.html の追記が必要（未実施）
- モデレーター(運営権限をアカウントに付ける。合言葉は配らない): `POST /board/mods {"name":"表示名"}` / `DELETE /board/mods/<user_id または表示名>`（解除は GET が返す user_id 指定を推奨。改名で名前がずれても確実） / `GET /board/mods`（いずれも x-admin-token）。付いた人はログインするだけで、掲示板に運営メニュー(お知らせ投稿)・全投稿の「運営削除」「復活」・通報数/非表示中バッジが出る。削除者は board_posts.hidden_by に記録

## ロビー上部の改善（2026-09-28）: 運営お知らせ / 参加できる募集 / iボタン
- 画面: `client/lobby.js`（board.js の後に読む）。`#lobbyNotice`（金色の猫耳パネル）、対戦パネル内の `#lobbyRecruit`、各パネル右上の `.lb-info[data-help=…]`
- API（すべて `server/board.js`、CORSは /board 共通）:
  - `GET /board/lobby` → `{ notice, recruits[], recruitCount, mine, online }`。募集は「生きている待機部屋(state=waiting)」だけ、自分の募集は `mine`、ブロック相手は除外、roomId で重複排除。online は接続ソケット数
  - `GET /board/help` → `server/lobby_help.json` の中身（`_comment` は除く）。**文面を直すならこのファイル。アプリ更新なしで反映**（mtime で自動再読込）
- お知らせは常に1件: `POST /board/notice` は前のお知らせを `hidden=true, hidden_by='replaced'` にしてから挿入。最新を消しても古いのが復活しない。閉じた人は localStorage `salvado_notice_dismissed` にIDを持つ（同じお知らせは二度と出ない。新しいお知らせは出る）
- 募集の後始末: 本人が募集投稿を DELETE → `closeRecruitRoom()` が待機中の自分の部屋を消して `recruitCancelled` を送る（運営削除では部屋を触らない）。投稿失敗時はクライアントが `leaveRoom`。`joinRoom`/`leaveRoom` 時にサーバーが `lobbyRooms` を全員に流し、ロビーは 20 秒ポーリング＋`boardPost`/`lobbyRooms`/`visibilitychange` で更新。取得失敗は「0件」と表示しない
- `/debug` に `roomsTotal`（待機中も含む全部屋数。`rooms` は対戦開始後だけ）
- 掲示板の募集に定型文ボタン（`PRESETS` in client/board.js）
- テスト: `tests/board.e2e.js` 18〜20（お知らせ1件・ロビーAPI・削除で部屋を閉じる・運営削除では閉じない）

## 勝敗の理由と放置判定（2026-09-30）
- `GameState._terminate(loser, reason)`: reason = life(LP0) / surrender / afk(操作なしの時間切れ) / prompt_timeout(選択に無回答)。`gameOver` に reason が乗り、結果画面に一言出る(client END_REASON_TEXT)。切断は従来どおり `opponentLeft`
- 戦績 match_history.detail に `{reason, turn, opp}`(切断は reason:'disconnect')。「勝てる状況なのに負けた」の問い合わせは detail で追える: `SELECT played_at, result, detail FROM match_history WHERE user_id=... ORDER BY played_at DESC`
- 放置判定(GameRoom._expireTurn): **そのターンに1回でも操作していれば時間切れは「ターンが終わるだけ」**(放置カウントをリセット)。操作ゼロの時間切れだけを数え、「試合で一度も操作なし」または「操作なしの時間切れが2ターン連続」で敗北。以前は操作していても2連続の時間切れで敗北していた(考え込む人が有利でも負けた)
- 蘇生確認の「(残り: N)」は「(いま使える応援: N)」に(Nは未タップの視聴者数。初期3+毎ターン1なので中盤で10超えは正常)

## 掲示板の返信（2026-09-30・1段だけ）
- `board_posts.parent_id`（NULL=トップレベル）。返信は親のトピックを継ぐ。`POST /board/posts {parentId, body, avatar}`
- 返信できない: 返信への返信(1段だけ)、募集トピック、非表示の親、お知らせ。連投・NGワード・1日上限は通常投稿と同じ
- `GET /board/posts` はトップレベルだけ返し、各投稿に `replies[]`(古い順・最大50)と `replyCount`。非表示・ブロック相手の返信は除外(運営は非表示も見える)
- 画面: `client/board.js` の postHtml()。返信は親の下に小さく、4件以上は最新3件＋「前のN件を表示」。「返信」ボタンで入力欄が1つ開く(下書きは再描画でも残る)
- テスト: tests/board.e2e.js 23
- **ブロック中の人の返信の知らせ（2026-12-02・client v173）**: ブロックした相手の返信は今までどおり一覧から抜く。その代わり `GET /board/posts` が各投稿に `blockedReplies`（件数だけ。中身・名前は返さない。ログイン中の本人にだけ数える）を付け、画面は返信の並びの下に「ブロック中の人の返信が N 件あります（表示していません）＋『ブロック中のユーザーを見る』」を出す（`client/board.js` の postHtml。押すと投稿欄の下のブロック一覧を開いてそこへ動く）。きっかけ: 12/1 夜、オーナーが間違えてブロックしていて、返信が来ているのに気づけなかった。ブロックした相手の「投稿そのもの」（返信でない方）は今までどおり何も出さない。古い画面（v172 以前）は `blockedReplies` を読まないだけで困らない。テスト: tests/board.e2e.js 24

## 戦闘の死亡判定は同時（2026-09-30）
- `sweepDeadCreatures()` は除去を始める前に、両者の場で致死のもの全部に `_lethal` 印を付けてから処理する。以前は席0から順に除去していたため、アークの-100のような静的効果が先に外れて、席1のアークが必ず生き残っていた
- 印は 蘇生受諾・レイチェン回復・ターン終了のダメージ回復・stripEnchantState(場に出し直す/手札に戻す)・ボスラッシュ引き継ぎ・掃除完走時 に消す。同時に死ぬミーコは他者を救えない
- テスト: tests/combat_mutual.test.js（席0/席1の攻撃で相打ち、片方だけ致死、ミーコ蘇生の回帰）
- **HPが尽きた投稿キャラは回復で助からない（2026-11-15 ケーさん決定）**: 破壊は `destroyCreature` が damage=99999 を入れるだけで、場から消すのは割り込みが全部解決した後の `sweepDeadCreatures()`。以前は komi・レイチェンの全回復が damage と `_lethal` を無条件に0へ戻していたので、「komi → 相手が割り込みで致死ダメージや破壊 → komi が後から解決」で生き残っていた。今は `_isDying(c, pi)`（印あり、または damage ≥ 耐久）のものを回復が飛ばす。蘇生（寄生体・ミーコ・レナ・船）は別経路で今まで通り。回復を新しく足す時は必ず `_isDying` を見る。テスト: tests/heal_no_rescue.test.js

## 操作検証と安全網（2026-09-27）
- 全操作はサーバーで手番/フェイズ/候補を検証する（GameState: playCard/activateAbility は手番のみ、_busy() 中は通常操作不可、チェーン応答は _getChainOptions の候補だけ、creatorDiscard は本人+クリエイター札）。テスト: `node tests/turn_guard.test.js`
- 解決確認(ack)の安全網: `ACK_TIMEOUT_MS`(既定20秒)で来ていない席を GameRoom が自動ack。テスト: `ACK_TIMEOUT_MS=2000` で起動して `node tests/ack_timeout.e2e.js`
- 保留したターン終了は `_deferredEndTurn` → broadcastState 時に `_flushDeferredEndTurn`。/debug の各部屋に deferredEndTurn/awaitingAck/acks/combatQueue/resolveQueue が出るので詰まりの調査に使う
- CPUの打ち消し判断(`server/AIPlayer.js` の `worthCounter`。2026-11-16 見直し): 見るのは相手の効果だけ(自分の効果・無効になった効果は対象外。以前は自分の企画ボツやトモを自分で打ち消していた)。打ち消すカード名は `COUNTER_NAMES`(動画削除・サギ・打ち消す先の選択で共通)と `COUNTER_NAMES_SHINIGAMI` の2つだけ。カードを足す時はここを直す。損得で決めるカードは2つ: ダイスケ誰その男=自分の主人公の損−相手の主人公の損が200以上の時だけ(`daisukeHurtsMe`)、水素水でナンパする男の投稿=戻されるヒロインの損(コスト×100＋エンチャント×300＋counters)が自分の方が大きい時だけ(`suisosuiHurtsMe`)。名前の一覧は「説明文に名前が入っていれば」なので、対象として名前が出るだけの効果(相手の投げ銭→アーク 等)にも反応する(以前から)。新カード(キャプテン・ジョー、勇者の聖剣など)は一覧に未追加。テスト: `node tests/cpu_counter.test.js`
- CPU戦の通し確認: `node tests/cpu_smoke.e2e.js`（70秒で3ターン目到達を期待。カードの引きで稀に止まることがある→/debug で内部状態を見る）
- 質問(プロンプト)の制限時間: 質問中は90秒タイマーが止まるため別途 `PROMPT_TIMEOUT_MS`(既定60秒。2026-10-06 に30→60、あわせて PROMPT_FORFEIT_MS 既定も90→120秒)/`PROMPT_FORFEIT_MS`(既定90秒)。chain/chain_attack→自動パス、block→ブロック無し、それ以外→30秒で再送・90秒で _terminate(放置扱い)。CPU側の質問は対象外。テスト: `node tests/prompt_timeout.test.js`
- ターン制限の猶予: 表示は TURN_TIMER_MS、実期限は +`TURN_TIMER_GRACE_MS`(既定2秒)。0秒直前の操作が遅れて届いても受理される。テスト: `node tests/timer_prompt.test.js`

## 戦闘の追跡は uid（2026-10-02）
- `G.attackers` は攻撃者の **uid の配列**、`G.blockAssignments` は **攻撃者uid → ブロッカーuid**。場の番号では持たない（戦闘中に場からカードが消えると番号がずれ、ブロックが直撃に化ける／攻撃していないカードが攻撃者になる、が実際に起きていた）。
- 通信は従来どおり番号。番号の意味は2種類ある: 攻撃者は「攻撃側の場全体の番号」、ブロッカーは「アンタップのキャラだけに絞った一覧の中の番号」。取り違えない。
- カードが場を離れる経路では必ず `_leaveField(c)` を呼ぶ（戦闘から外す＋カウンターを消す）。今ある経路: `_executeDestroy`、水素水の手札戻し、GameRoom の無限ボスラッシュ場4体制限。その場の蘇生・ターン開始では呼ばない。
- 場に入る時（`_enterField`）に uid を振り直す。出し直したカードは別物として扱う（出し直す前に積まれた対象指定は不発になる）。採番は `shared/cards.js` の `newUid()` だけ。
- ダイスケ誰その男の変身だけは `_replaceInCombat(旧uid, 新uid)` で戦闘参加を引き継ぐ。
- テスト: `tests/combat_uid.test.js`

## カウンターと新カード3枚（2026-10-02）
- **カウンター**: カードの `counters` 配列（`{power, toughness, source}`）。`getP` / `getT` が合計を足す。場にいる間だけ残る。`enchantments` とは別物。
- **新カードは `copies` を書かない**。`copies` はデッキ上限ではなく「既定デッキに入れる枚数」で、書くと既定デッキと全クエスト・ボスラッシュのCPU山札（`buildDeck(null)`）に混ざる。デッキ上限は `deckMax`。
- **大食冠ゼラチネ**: 分裂（コストは「タップ＋自身の生贄」で、宣言時に払う。タップ済みなら使えない＝攻撃した後・捕食したターンは分裂できない。体数は宣言時の残りHP。2026-10-02 オーナー変更でタップを追加）／捕食（対象選択 `zeratine_eat_target` に回答した時点でタップと生贄を払う。増えるのは生贄の**素の** power/toughness だけ。`getP`/`getT` は使わない）。回答ハンドラは、キャンセル・不正回答でも必ず `returnToChain` に戻す。
- **店主リード**: 山札のキャラをランダムに1枚。取ったカード名はログ・トーストに出さない（ログは両者に配信される）。
- **ダイスケ誰その男**: 全主人公を新規トークン（新uid）に一括置換。途中で `broadcastState`・死亡判定を挟まない（相手アークの -100 でトークンが死ぬ）。
- 新しいプロンプト種別を足す時は、①サーバーの `PROMPT_HANDLERS` ②クライアントの `handlePrompt` ③CPUの `handlePrompt` の3か所。CPU席には時間切れが無いので、CPUが答えられないと止まる。
- 新しい起動能力を足す時は、サーバーの `getActivatable` / `activateAbility` に加えて、クライアントの `showAbilitySelect`（自分の手番のボタン。能力IDごとの列挙）にも足す。
- テスト: `tests/counters.test.js` `tests/newcards.test.js`

## 枚数上限と使用権の解除（2026-10-02）
- デッキ上限は `shared/cards.js` の `deckMax`（既存カードは `DECK_MAX` の表、新カードは定義に直接）。サーバー（`server/deckValidation.js`）とクライアント（`DECK_CARDS` の `max`）で同じ値。`tests/deck_validation.test.js` が全カードの一致を照合する。
- `acquire: 'quest'` のカードは「使用権の解除」が要る。所持枚数は持たない。保存先は `user_inventory` の `item_type='card_unlock'`（`db.unlockCards` は1文・重複なし。`addInventoryItem` は加算なので使わない）。
- 7つの対戦入口は `async`。**報酬カード入りのデッキの時だけ** `Unlocks.load(playerId)` を待ってから、同期の `validateDeck(playerId, deck, unlocked)` を呼ぶ。通常のデッキでは待ちが発生しない。
- 付与は `GameRoom._grantQuestReward()`（対象クエスト かつ `winner === 0` の時だけ。保存後に `questReward` を通知）。報酬の定義は `shared/quests.js` の `reward.unlockCards`。
- ゲスト（`p_`）で解除した分は、後からログインしても引き継がない（過去データを移行しない方針）。クライアントは報酬つきクエストの前に案内を出す。
- デバッグ用: `UNLOCK_ALL_CARDS=1` で誰でも使える。**本番では設定しない。**
- クエストの `cpu.hand` は初期手札の指定。`cpu.handFill: 7` を付けた時だけ、山札から引いて7枚にする。
- テスト: `tests/quest_reward.test.js`（DB）、`tests/quest08.e2e.js`

## 強制更新（2026-10-02）
- 古いアプリは更新するまで対戦を始められない。ブラウザ版は対象外。ブラウザ版への案内は置かない（アプリだけで運用する方針）。
- 版 = 同梱の `client.js` の番号。**`client/index.html` の `client.js?v=NNN` と `client/client.js` の `CLIENT_V` は必ず同じ番号にする**（`tests/app_gate.test.js` が照合）。
- 最低版は DB の `app_settings`（`min_client_v`）。切り替えは再起動なし:
  ```bash
  curl -X POST https://game.sarubedo.jp/api/app/min-version -H "Content-Type: application/json" -H "x-admin-token: <BOARD_ADMIN_TOKEN>" -d '{"minClientV":123}'   # 0 で無効
  ```
- サーバー側: `server/appGate.js`。アプリからの接続は Origin（`capacitor://localhost` / `https://localhost` / `http://localhost`）で見分ける。配布済みの古いアプリは版を送らないので 0 扱い。最低版未満は、対戦開始（7入口＋チュートリアル＋パズル）と復帰（rejoin）を止め、`error` で案内する。
- 画面側: `shared/app_gate.js`。`shared/cards.js` の末尾から読み込む。`cards.js` はアプリでも起動のたびにサーバーから読むので、配布済みのアプリにも更新画面が届く。
- **有効にする前に毎回確認**: ①Android・iOS の両方で新しい版が公開済み ②段階的な公開ではなく全員に配信済み ③すぐ戻せる（0 を POST）④有効化の後、古い版で更新画面→ストアに飛べることを実機で確認 ⑤その後に新カードを公開。
- 実機での確認は 2026-10-02 時点で未実施（ローカルのブラウザでアプリを模して確認しただけ）。
- **おすすめ更新の帯（2026-10-11）**: 強制はしない弱い案内。`recommendAdsV`（DB `recommend_ads_v`、`POST /api/app/min-version` に `{"recommendAdsV":7}`、0で無効）より同梱の `ads.js?v=N` が古いアプリに、ロビー表示中だけ画面上部に「新しいバージョンがあります → ストアで更新」の帯（×で閉じると起動中は出ない）。client.js の版が同じで区別できない 1.3.1(ads v6) と 1.3.2(ads v7) を見分けるために ads.js の版を使う。強制更新の全画面が出る時は帯は出さない。 **`recommendClientV`（DB `recommend_client_v`、同じ POST に `{"recommendClientV":154}`）も追加（2026-10-27）**: 同梱の `client.js?v=N` がこれより古いアプリにも同じ帯。新しい版がストアに出たら、その版の client.js の番号を入れる（例: v27=154）。帯の文は「アプリの新しいバージョンがあります。更新すると新しい機能が使えます」。
- テスト: `tests/app_gate.test.js`（DB）、`tests/app_gate.e2e.js`

## 単体テストの一括実行
```bash
bash tests/run_unit.sh   # tests/*.test.js を全部。prompt_timeout / timer_prompt / quest_reward / app_gate は DB(既定 postgres://localhost/salvado_dev)を使う
```

## 対戦開始まわりの安全策（2026-10-02・Codexレビュー反映）
- 接続ごとのイベント処理は、`io.on('connection')` の冒頭で `socket.on` を包んで例外を捕まえている。クライアントの入力1つで例外が出ても、サーバー全体（＝進行中の全対戦）は落ちない。以前は、名前に文字列以外を入れた開始要求1つでプロセスが終了していた。
- 7つの対戦入口は、解除情報の読み込みを待つことがある。待っている間に同じ接続が別の操作（別モードの開始・退出・復帰）をしたら、古い開始要求は捨てる（`beginStart(socket)` の番号で照合）。捨てないと、後から始めた対戦の部屋を古い要求が消す。**開始・退出・復帰の入口を足す時は `beginStart(socket)` を呼ぶこと。**
- 解除情報のキャッシュ（`server/unlocks.js`）: 正はいつもDB。キャッシュに入れるのは「読んでいる間に付与も無効化も起きなかった読み込み結果」だけで、解除が1枚以上あるIDに限る（最大5000件・10分）。付与したらキャッシュを捨て、次に必要になった時に読み直す。付与の結果を手元のキャッシュに足す作りにはしない（同時実行の順序しだいで記録が欠ける）。
- **ゲストの解除は「クリアした端末」に結びつける**（`server/unlocks.js`）。ゲストID（`p_`）は本人確認をしていない（名乗るだけで通る）ので、IDだけで判定すると、解除済みの他人のゲストIDを名乗ればクリアせずに使えてしまう。クリア時の端末の鍵（接続時の `auth.deviceKey`。他人には見えない）のハッシュを `user_inventory` の `item_type='unlock_device'` に記録し、同じ鍵の接続にだけ使用を認める。同じゲストIDのまま別の端末でクリアし直せば、その端末でも使える。アカウント（`u_`）は端末を問わない。解除状況のAPI（`GET /api/user/:id/unlocks`）は `x-device-key` ヘッダーで同じ判定をする。
- 残っている制限: ゲストの戦績（ランキング）は、今もゲストIDを名乗るだけで書ける（今回の変更より前から）。
- テスト: `tests/start_guard.e2e.js`、`tests/app_gate_screen.e2e.js`（Chromeが必要）

## 新カードの公開スイッチと先行テスト（2026-10-02）
- `acquire: 'quest'` のカードと、報酬つきクエスト（`shared/quests.js` の `reward` があるもの）は、**公開スイッチがオンになるまで誰にも見えず・使えない**（`server/release.js`）。サーバーを先に本番へ出しても見た目は変わらない。新しいアプリが全員に行き渡ってから、全員同時に公開するための仕組み。
- 状態は DB の `app_settings`（`newcards_release`）。切り替えは再起動なし:
  ```bash
  # 公開する / 非公開に戻す
  curl -X POST https://game.sarubedo.jp/api/app/newcards -H "Content-Type: application/json" -H "x-admin-token: <BOARD_ADMIN_TOKEN>" -d '{"released":true}'
  # 先行テスト: 公開前でも、指定したアカウントにだけ見せる(表示名で指定。ログイン済みのアカウントだけが対象。ゲストは不可)
  curl -X POST https://game.sarubedo.jp/api/app/newcards -H "Content-Type: application/json" -H "x-admin-token: <BOARD_ADMIN_TOKEN>" -d '{"previewNames":["表示名"]}'
  ```
  指定しなかった項目は変わらない。型が違う指定は 400（何も変えない）。
- 公開前の動き: 入手クエストは始められない／新カード入りのデッキは拒否（「まだ公開されていません」）／`GET /api/user/:id/unlocks` は `visible:false`／クライアントはクエスト一覧・デッキ編集の欄・カード一覧の節を出さない。
- 先行テスト中の新カードは、**CPU戦・クエスト・ボスラッシュ・先行テストの人どうしの部屋**でだけ使える。クイックマッチ、一般の人が作った部屋、クイックマッチの待機室への合流では使えない（古いアプリの人と当たらないように）。新カード入りのデッキで作った部屋は `room.previewOnly`（先行テストの人だけが入れる）。
- 非公開に戻すと、新カード入りで待機中の部屋を取り消す（`closeWaitingNewCardRooms`）。進行中の対戦は止めない。
- 新しく判定を足す時は `Release.visibleTo(裏取り済みのID)` を使う。裏取りしていないID（クライアントが名乗っただけの `u_`）を渡さないこと。
- 出す順番: ①サーバーを push（スイッチはオフ）②新しいアプリを両ストアに ③全員に配信されたら強制更新をオン ④公開スイッチをオン ⑤告知。
- あわせて直した以前からの穴: 部屋番号で入れるのは待機中の部屋だけにした（対戦が始まった部屋の空席に別の人が入れていた）／DBのスキーマ初期化が失敗した時に控えを捨てる（起動時にDBへ繋げないと、復旧後も再起動まで読めなかった）。
- ローカルで全部試す時: `UNLOCK_ALL_CARDS=1` で起動すると、公開済み・全員解除済みの扱いになる（**本番では設定しない**）。
- テスト: `tests/release.test.js`（DB）、`tests/release.e2e.js`、`tests/deck_validation.test.js` の V9
- **previewNames / preview は「追加」ではなく「一覧の置き換え」**。人を足す時は今いる人も全員まとめて送る(10/3に サルベド が一度消えた)。本番の先行テスト枠(10/3時点): サルベド・まっきーに・坂街透

## チュートリアル(初心者の最初の1戦)（2026-10-03 作り直し）
- 相手役は `server/TutorialPlayer.js` の台本どおりに動く(視聴者4固定・フォローしない)。T1: 動画編集(キャマキリ対象)→プレイヤーが動画削除で打ち消す→一般女子高生A投稿→終了。T2: ママチャリ暴走族(俊足)を投稿して攻撃(プレイヤーのブロック練習)→終了。T3以降はターン終了だけ。ブロックはキャマキリを `data.attackers[].idx`(場の番号)で止める(一覧の順番ではない)
- 初期配置は `GameState.initTutorial`。プレイヤー手札: キャマキリ・動画削除・妹系ヒロイン・カエラ×2、視聴者3。相手手札: 動画編集・一般女子高生A・ママチャリ暴走族、視聴者4
- クライアントの進行は `tutorialStep`(1〜11、12=TUT_FREE_STEP で自由操作)。段階ごとに出すボタンは render 内の `isTutorial && tutorialStep < TUT_FREE_STEP` の分岐と `TUT_PLAY_ALLOW`(その段階で出せるカード)で決める。遷移は tutorialCheck(T1)/tutorialPromptCheck(割り込み・打ち消し対象・ブロック)/tutorialCancelResolved(打ち消しの解決演出後)/tutorialStateCheck(T2)/tutorialCombatResult(自分の攻撃後)/tutorialBlockResult(相手の攻撃後)
- 案内箱 `#tutorialGuide` は `showGuide(body, act)`。画面上部・横長・最大45vh・「たたむ」。モーダルが開いている間は自動で👉の1行だけ(`_guideAuto`)、手動のたたみ(`_guideManual`)とは別。モーダルの中に `.tut-note`(tutNote())がある時は箱ごと消す。文面を変える時は、進行の分岐で `showGuide` を呼んでいる箇所を直す
- 攻撃確定は「キャマキリと妹系ヒロインが居る分だけ」必須(想定外で片方が居なくても進める)。ブロック未選択の確定は1回だけ止めて `.tut-note` に警告(2回目は通す=ブロックしない結果も見せる)
- チュートリアルの部屋は、ターンの制限時間も質問(割り込み・ブロック)の制限時間も無し(`GameRoom._armPromptTimeout` で isTutorial は return)。自動パスがあると台本のキャマキリが破壊されて詰む
- 初回判定: `_firstRun`(client.js 先頭。`salvado_player_id` 未作成 かつ `tutorialDone` 無し)。index.html 末尾で `maybeFirstRun()`(「まず3分のチュートリアル」の案内)。終了時に `tutorialDone=1`。「CPUと対戦してみる」は sessionStorage `afterTutorial=cpu` → 再読込後に aiMatch()
- 通し確認: scratchpad の cdp_tutorial2.js(ヘッドレスChrome、PORTRAIT=1 で縦向き)。文面を変えたら必ず通す

## Phase 0: 対戦会・今日遊んだ人・初期デッキ・計測（2026-10-03）
- 設定は DB の app_settings(`server/settings.js`、30秒キャッシュ)。`meetups`={label, from:'YYYY-MM-DD', slots:[{dow,h,m,len}]}(JST)、`lobby_flags`={showPlayedToday, starterDeck}。GET は誰でも(`/api/app/meetups`, `/api/app/lobby-flags`)、POST は x-admin-token(BOARD_ADMIN_TOKEN)。既定: 日曜/木曜 13:00〜13:30、初回 2026-10-11、人数表示オフ、初期デッキ fantasy
- `/board/lobby` に `server/lobbyExtras.js` の extras(meet, starterDeck, showPlayed, playedToday)が混ざる(board.js mount の第5引数)。クライアントは `client/lobby.js` の renderMeet(帯。開催中はクイックマッチに .qm-meet)と renderRecruit(人数表示の切替、starterDeck を localStorage に控える)
- 初期デッキ: `shared/cards.js` の STARTER_DECKS(クライアントの THEME_DECKS と同じ60枚×3)。クライアントはデッキ未保存なら initDeckEditor で入れて保存。サーバーも deck 未指定なら `Lobby.starterDeckDef(Lobby.starterDeckSync())` で受ける(7入口)。以前は98枚の全カードで戦っていた
- 計測: `POST /api/track` {device:'d_…', pid, event, meta}。許可イベントは index.js の TRACK_EVENTS(open/tutorial_start/tutorial_end/first_match_prompt/first_match_start/quickmatch_press/store_click)。1端末1時間60件まで。集計は `GET /api/admin/funnel?days=7`(x-admin-token)= opened/newDevices/tutorialDone/played/ranked/returned(6日後以降の再起動)。クライアントの `track()` は失敗しても何もしない。open は1日1回(localStorage `salvado_track_open_day`)
- 広告: `client/ads.js` の FIRST_MATCHES_NO_AD=3(勝敗後の全画面広告を最初の3戦は出さない。localStorage `adsMatchCount`)
- テスト: `node tests/lobby_extras.test.js`(日程計算のJST境界、初期デッキの検証、funnel)。結合テストは PORT=3210 のサーバーで(ghost_match は TURN_TIMER_MS=3000、release/start_guard は BOARD_ADMIN_TOKEN=testadmin)
- 新カードの予告パネル(ロビー、2026-10-04): `/board/lobby` の `newcards {released, when}`。lobby_flags の `newcardsTeaser`('auto'=公開前は予告・公開後は「登場！」に自動で切替 / 'off'=出さない)と `newcardsWhen`(時期の文言。既定「近日」、審査が通ったら「10/11(日)」などに POST /api/app/lobby-flags で変更)。絵は client/lobby.js の NEWCARDS(3枚固定)

## 募集の保持(recruit hold)と募集の定型文（2026-10-05）
- ねらい: 掲示板に対戦募集を出した人が、CPU戦・クエスト・ボスラッシュ・パズル・チュートリアルを遊びながら待てる。誰かが参加したら、募集主を強制的に対人戦へ切り替える(確認なし)
- サーバー(server/index.js の「募集の保持」節): 待機部屋に `room.hold = { pid, deviceKey, socket, name, createdAt, lostAt, calling, accepted, callTimer }`。`holdOf / holdAlive / dropHold / dropHoldsOf(socket, except, reason, pid) / inLivePvp`
  - 始まり: クライアントが掲示板への投稿成功後に `recruitHold {roomId}` を送る(自分が作って1人で座っている待機部屋だけ)。送ってこない古いクライアントは従来どおり(席を外すと部屋が消える)
  - 残す: `detachSocketFromRooms` は既定で hold を残す(1人用の対戦を始める・対戦を抜ける・切断)。`{ dropHold: true, pid }` を渡すのはクイックマッチ・部屋の作成・別の部屋への参加だけ(募集はアカウント単位で1つ。対人戦を始めたら閉じる)
  - 期限: 作ってから30分(RECRUIT_HOLD_TTL_MS)、募集主の切断から45秒(HOLD_LOST_GRACE_MS)。60秒掃除と joinRoom/recruitAccept の入口で確かめる
  - 参加者が来た(joinRoom、募集主が席にいない): 参加者を席1(GameRoom.join の forceSeat)に座らせ、`recruitCalling` を返し、募集主へ `recruitCall`。20秒(RECRUIT_CALL_MS)で `dropHold('no-show')`(参加者へ recruitCallFailed)。呼び出し中は3人目・同じアカウントの別端末は入れない。掲示板の一覧からも外す(board.js)
  - 募集主の移動: クライアントは自分で対戦を抜けない。`recruitAccept` → サーバーが「hold が有効・呼び出し中・本人(pid+deviceKey)・対人戦の最中でない」を確かめ、1人用の部屋だけを抜けさせて `recruitGo` → クライアントが `?recruitJoin=<roomId>` を付けて再読込 → `joinRoom` で席0へ → 2人揃って開始
  - rejoin: 戻り先が対人戦なら募集を閉じる。そうでなければ新しい接続へ結び直す(同じ端末だけ。座って待っていた席も引き継ぐ)。呼び出し中なら recruitCall、移動を認めた後なら recruitGo を送り直す
  - 募集主が座って待っている所へ参加者が来た時は、従来どおり即開始(呼び出しなし)
- クライアント: client/client.js の `recruit*` ハンドラと `recruitJoinAfterReload()`(index.html 末尾から最初に呼ぶ)、`#recruitPill`(募集中の印)、`#recruitCallOverlay`。client/board.js は投稿成功後に recruitHold を送り、募集文を `salvado_recruit_tpl` に保存(次回の入力欄に入る・★ボタン)
- 人が抜けた1人用の部屋は、GameRoom.leave で CPU役(AIPlayer/TutorialPlayer の stop())を止め、ボスラッシュの次ステージ予約も捨てる
- テスト: `tests/recruit_hold.e2e.js`(サーバーを `RECRUIT_CALL_MS=2500 HOLD_LOST_GRACE_MS=2000` で起動)。実画面2つの通しは scratchpad の cdp_recruit.js
- アプリ: 画面側の変更が要るので、配布済みの版(v22=client 137)には入っていない。次の版から
- クイックマッチの待機も同じ仕組み(2026-10-06): 新しいクライアントは `quickMatch` に `hold: true` を付ける → 待機部屋に `hold.quick = true`。待っている人がCPU戦などを始めても待機(quickMatchWaiting)は残り、次に押した人は席1で待って待っている人を呼び戻す(recruitCall/recruitAccept/recruitGo は募集と共通、イベントに `quick: true`)。呼び出し中は quickMatchWaiting を空け、押した人が抜けたら `releaseCalling` で待機枠に戻す。待っている本人がもう一度押す=解除(席を外していても)。待っている人の接続が切れて QUICK_LOST_MS(8秒)を過ぎたら、いない扱い。戻らなかった時、押した側のクライアントは自動で探し直す。`hold` を送らない古いクライアントは従来どおり
  - quickMatch ハンドラは「まず今いる部屋を全部抜ける(detachSocketFromRooms + dropHold)→ その後の quickMatchWaiting で合流先を決める」の順。抜ける前に合流先を決めると、呼び出し待ちの人の押し直しで2つの部屋に席が残る/戻した待機を上書きする(Codex指摘)。呼び出し中の部屋は待機枠から外す(部屋番号で入った時も)。画面側の自動探し直し(`_qmRetryTimer`)は `_qmCalling` の間の失敗にだけ動かし、waiting/joined/手で押した時に取り消す。テストは recruit_hold.e2e の Q8〜Q10、tests/board.e2e.js も PORT を見る

## 同名キャラの見分け・戦闘の印（2026-10-18）
- 掲示板の声「Vのトークン2体で攻撃して片方がブロックされた時、どっちに強化を付ければいいか分からない」への対処。
- サーバー: `getStateForPlayer` に `combat`={attackerSeat, declared, attackers:[{idx, blockerIdx}]}（`_combatView`。攻撃〜ブロック解決の間だけ、それ以外は null）。`_blocksDeclared` は `startCombat` でfalse、`resolveBlocks` でtrue、戦闘ダメージ解決とターン終了でfalse。割り込み画面の `blockInfo` に `atkIdx/blkIdx`（場の番号）を追加。
- 画面: `fieldNumsOf/fieldLabel`（同名が2枚以上の時だけ場の並び順で #n）、`combatMarkFor(side, idx)`（攻撃中／素通り／ブロックされ中←名前／ブロック中→名前）。場のカードに `.mc-combat` の帯と点線の枠、対象選択は `annotateTargets` で場が分かる種類（`PROMPT_FIELD_SIDE`＋destroy_target の pi）だけ「名前 #n（状態）」に上書き。手札・ゴミ箱から選ぶ種類には触らない。
- テスト: `tests/combat_view.test.js`。client v147 / style v165（アプリは次の更新から）。

## かわうそ3枚（2026-10-29）
- 青春詭弁さんのシナリオの「かわうそ～」ネタ（スローライフ魔王のシャル等）から。絵は `img/kawauso_kawauso.jpg`（魔王のシャルの顔アップ）だけ。本体とかわいそは絵なし（名前は `cnFallback` で文字表示）。
- **かわうそ**（1コスト・動物・100/100・`lord_kawauso`）: 自分の場の `token_kawauso` だけ攻撃+100。`getP` で判定。**何体いても+100（重複しない）**。HPは上げない。
- **かわうそかわうそ**（3コスト・通常）: `TOKEN_KAWAUSO`（100/100・動物・名前「かわうそ」）を2体。かとりーなと同じ作り（直接 `field.push`）。
- **かわうそかわいそ**（1コスト・割り込み・`sacrifice_kawauso`）: 自分の場のかわうそ本体+トークン（`_kawausoOnField(p)`）を全部 `_executeDestroy`（**蘇生確認を出さない**。出すとミーコ/寄生体で戻して撃ち直せる）→ 相手LP −数×100、自分LP +数×100。打ち消されたら何も起きない（解決時に数える）。
- かわうそが場にいない時: `playCard` は発動せずカードも応援も消費しない（動画復元と同じ型）。チェーンの候補（`_canChainRespond` / `_getChainOptions`）にも出さない。
- 上限は `deckMax` 4/4/2（`copies` は書かない＝既定デッキ・CPU山札に混ざらない）。`acquire` は free（クエスト解除なし・公開スイッチの対象外）。**配布済みアプリ(1.3.5)の `client.js` には DECK_CARDS の項目が無いので、アプリでデッキに入れられるのは次の版から**。
- 新しいプロンプト種別・起動能力は無し（古いアプリと当たっても止まらない）。
- テスト: `tests/kawauso.test.js`（K1〜K9）
- **サルベド猫／サルベド猫のやらかしは「割り込み不可」**（2026-10-29 表記を修正）: どちらもスタックに積まず、対象を選んだ時点でその場で解決する（`salvado_cat` / `yarakashi_target`）。相手は割り込みも打ち消しもできない。企画ボツは積むので割り込める。動きは変えていない。

### かわうそ3枚の追加分（2026-11-08）
- 絵: かわうそ=`img/kawauso.jpg`、かわうそトークン=`img/token_kawauso.jpg`(ケーさん支給の描き下ろし2枚)、かわうそかわうそ=`img/kawauso_kawauso.jpg`(スローライフ魔王 p14 シャル)、かわうそかわいそ=`img/kawauso_kawaiso.jpg`(人生うまくいきっこない p35 ココ)。切り出しの候補と元ページは `~/Desktop/かわうそ場面_20261029/`
- 召喚ボイス(CARD_VOICES): かわうそ=ASMRやろうよ おばあさん「かわうそ～」、かわうそかわうそ=スローライフ魔王 シャル「ほら、めっちゃ戸惑ってるじゃん。かわうそ～」(11/9 ケーさん選択、S1)、かわうそかわいそ=人生うまくいきっこない ココ「全部、あなたのおかげです」(11/9 ケーさん選択。効果=全部犠牲→その数ぶんダメージ＋回復に合わせた。候補の作り方: シナリオdocxからキャラのセリフを抜く→文字起こし(jinsei.json)で位置を探す→切り出し)。セリフ欄(flavor)はボイスと同じ言葉を入れる型(かわうそ=「かわうそ」、かわいそ=「全部、あなたのおかげです」)。元はDriveの各動画フォルダの収録音声(〜 - 2 2.mp3 / トラック 2.wav)。位置は video-pipeline の venv の mlx_whisper で文字起こしして探した(候補9本は `~/Desktop/サルベドTCG_かわうそボイス候補_20261108/`)。音量は既存に合わせ -17 LUFS 前後・mp3 44.1kHz mono
- 名前画像: `WS=$PWD/node_modules/ws node tools/cardname/gen.js '[{"id":"kawauso","name":"かわうそ"},…]' client/img/cardname`(token_kawauso も作った)
- **公開はグループ式のスイッチで**(下記)。3枚とも `release:'kawauso'`。acquire は free のまま(クエスト不要・公開されたら誰でもデッキに入れられる)
- ロビーの予告パネル(client/lobby.js NEWCARDS)はかわうそ3枚に差し替え。公開判定は lobbyExtras の TEASER_GROUP='kawauso' で見る。時期の文言は `POST /api/app/lobby-flags {"newcardsWhen":"11/15(日)"}`
- 公開日 2026-11-15(日) 13:00 対戦会に合わせる(ケーさん決定 11/8)。手順: ①サーバー push(かわうそは非公開のまま見えない) ②アプリ v28(1.3.6)を両ストアへ(手動公開) ③当日 `POST /api/app/newcards {"groups":{"kawauso":true}}` ④ロビーのお知らせ

## 公開スイッチのグループ化（2026-11-08）
- 背景: ゼラチネ3枚の公開スイッチ(`released`)は1つだけで、しかも公開済み。かわうそ3枚はクエスト報酬ではない(acquire free)ので、そのままサーバーを出すと即公開されてしまう。そこで「カード定義の `release:'<グループ名>'` ごとのスイッチ」を足した
- server/release.js: DBの `newcards_release` に `groups: {kawauso: true/false}` が増えた(無いグループ=非公開。**既存のDB値には groups が無いので、push直後のかわうそは非公開**)。`cardGroup(c)`=release があればその名前、acquire:'quest' なら 'default'(=released)、それ以外は null(常に公開)。`isGroupOpen(g)` / `cardVisibleTo(c, userId)` / `groupVisibleTo(g, userId)` / `groupsVisibleTo(userId)` / `allOpen()`(既定+全グループ) / `previewTester(userId)`(先行テストの人か UNLOCK_ALL)。`visibleTo(userId)` は今までどおり既定グループ(ゼラチネとクエスト)の判定
- server/deckValidation.js: 公開前の判定はカードごと(`Release.cardVisibleTo`)。`hasUnreleasedCards(deck)`=全員に公開されていないカードが入っているか(部屋の制限に使う。先行テストかは見ない)
- server/index.js: `previewDeck(deck)` = hasUnreleasedCards。クイックマッチ拒否・joinRoom の部屋制限(`!Release.allOpen()` の間だけ動く)・`closeWaitingNewCardRooms` は previewTester で「先行テストの人の部屋だけ残す」。`GET /api/app/newcards` → `{released, groups}`。`POST /api/app/newcards {"groups":{"kawauso":true}}`(知らない名前・真偽値以外は400。指定したグループだけ変わる)。`/api/user/:id/unlocks` に `groups` が増えた
- client/client.js: `isHiddenNewCard(id)`(release 付きは `_unlocked.groups[release]`、クエスト報酬は従来の newCardsVisible)。デッキ編集の欄と＋ボタンで使う。DECK_SECTIONS に「かわうそ」節
- client/cards.html: 節 `id="kawauso"` とナビ `id="navKawauso"` は display:none で始まり、`/api/app/newcards` の groups(または本人の /unlocks の groups)で出す。新しいグループを足す時は「節の id=グループ名、ナビの id=nav+先頭大文字」
- **後から表示される節の文の収め直し（2026-12-02）**: `client/cards.html` の文字を縮める処理は、隠れている節（display:none）では高さが測れず空振りする。読み込みが終わった後に節が表示されると（先行テストのアカウントは問い合わせが2回なので起きやすい）、文が11pxのまま欄からはみ出してフレーバーが切れていた（アトリア・メンバーシップ限定コンテンツで発覚。空振りすると切れるのは かわうそ1枚・十三魔王3枚・ousatsu 2枚・報酬クエスト1枚）。`.group` の style の変化を MutationObserver で見て、表示された時に収め直すようにした。**アプリに同梱の cards.html（v30 まで）は直っていない**ので、次にアプリを作り直す時に入る。同じコミットで、メンバーシップ限定コンテンツを「公開と同時に、だれでも使えます」の小見出しから外し、ステイル・アトリアと同じクエスト報酬の列に入れた（v174 の直し漏れ）
- **カード一覧ページの整理（2026-12-03 ケーさん指示）**: 追加カードは「作品ごとの場所」に置く。節 `kawauso`・`maou13`・`quest_reward` とそのナビは無くした（上の行の説明は古い。どれも公開済みなので隠す仕組みは外した）。置き場所＝サルベドラブコメの列の末尾に かわうそ4枚・メンヘラヒロイン・ヤンデレヒロイン・ダイスケ誰その男・ダイスケ／サルベドファンタジーに小見出し「漫画：ゼラチネ」（動画 rCN3kFvq3oM。ゼラチネ・ゼラチネ子供・リード）と「漫画：オリオン」（動画 Ez9HoZq4JU0。オリオン・聖剣・キャプテン・ジョー・ブラックヴォルテックス号・サメ魔物）。「漫画：オリオン」の名前はホタルが付けた（ケーさんの指定は動画だけ）。未公開の節 `ousatsu` は今まで通り、公開スイッチか先行テストで出る。
- **報酬カードの「？」表示（同日）**: クエスト報酬カードは `class="card-mystery" data-reward="カードID" data-quest="クエスト「…」(★)"` を付ける（トークンは、それを出すカードのID）。CSS だけで中身を隠して「？」とクエスト名を出し、ページのスクリプトが `/api/user/<id>/unlocks`（localStorage の `salvado_player_id`・`salvado_auth_token`・`salvado_device_key`。ゲストは端末の鍵が要る）を読んで、`cards` に入っているカードだけ `card-mystery` を外す。未ログイン・読めなかった時は「？」のまま。**新しい報酬カードを足す時は、この3つの属性を付けるのを忘れない**（付け忘れると最初から中身が見える）。アプリに同梱の cards.html は、次にアプリを作り直すまで古い並びのまま。Codex の指摘3つは直さないと決めた（①公開済みのグループを後から閉じ直しても、移したカードは一覧に残る＝公開済みを閉じ直す運用はしない ②一覧を開いたまま別タブでアカウントを替えると前の人の表示が残る ③手元の全解除でもプレイヤーIDが無い初回は「？」のまま）
- 旧クライアント(1.3.5)はかわうそを DECK_CARDS に持たないので、デッキに入れられない。公開後、1.3.5 の人が v28 の人と当たっても、相手のかわうそは shared/cards.js(サーバー配信)で描ける(新しい質問の種類は無い)
- テスト: tests/deck_validation.test.js V10、tests/release.test.js T5/T6

## サギ・死神少女の1枚制限＋最高レア枠（2026-11-09、まっきーにさんのパッチ取り込み）
- `DECK_MAX` の sagi/shinigami を 2→1、client の DECK_CARDS の max も 1。client の `getCardRarity` は max===1 を最高レア(pr 2)にするので、`_buildCardFrameHTML` に「キャラで pr===2 → `img/card_frame_creature_ur.png`」の分岐を追加(この枠画像は前からあったが未使用だった)。cards.html / cardlist/index.html / 公式HP(salvado-website の cards.html・card-guides.html)の2枚の枠も差し替え
- 初期デッキ fantasy(STARTER_DECKS と THEME_DECKS の両方): 死神1・サギ1・イズナ3・ミーコ3。**両方を同じに保つ**(deck_validation V2 が60枚を確かめる)
- **上限変更は公開グループと連動**: `shared/cards.js` の `DECK_MAX_BEFORE_RELEASE = { kawauso: { sagi: 2, shinigami: 2 } }`。`server/deckValidation.js` の `deckMaxOf(c)` は、紐づくグループが `Release.isGroupOpen` で閉じている間は旧上限を返す(UNLOCK_ALL_CARDS=1 の時は新上限)。狙いは「サーバーを先に出しても、配布済みアプリ(1.3.5、同梱の初期デッキは死神2・サギ2)の人が急に弾かれない」。11/15 に kawauso を開くと1枚制限も同時に有効。落ち着いたら表ごと消してよい(消しても動く)
- 画面側(v28=client 157)の編集画面は公開前でも max 1(厳しい側に倒している。サーバーは2まで通すが、画面で2枚にはできない)
- まっきーにさんの案「古い初期デッキそのものが届いたら1枚ずつに直して受け付ける」は入れていない。公開後に古いアプリで新規に始める人はストアから新版が入るので対象がほぼ居らず、万一弾かれても理由文とおすすめ更新の帯で直せるため
- テスト: tests/deck_validation.test.js V3(公開前/後の両方)

### かわうその報酬クエスト quest_09 ＋ ゲスト解除の「端末×カード」化（2026-11-10、まっきーにさんのパッチ＋Codex指摘の修正）
- quest_09「かわうそ本当にかわいそ」(★3、自LP1000/応援5 | 敵LP1000/応援8、CPUの場にかわうそ3体、手札=かわいそ3・かわうそかわうそ4)。`shared/quests.js` に `release:'kawauso'` 付きで定義。報酬は kawauso / kawauso_kawauso / kawauso_kawaiso(3枚とも `acquire:'quest'` に変更＝クリアするまでデッキに入らない)。
- クエストの見せ方・始め方はグループ別: サーバー `Release.groupVisibleTo(qd.release||'default')`、クライアント `questVisible(q)`。かわうそのスイッチ(`groups.kawauso`)が開くまで、クエスト一覧にも出ず、始められない。ゼラチネ(quest_08、既定グループ)の挙動は不変。
- `/api/user/:id/unlocks` は「既定グループ or どれかのグループが見えている」時に解除済みを返す。`needsUnlockCheck` はデッキ内の解除要カードを1枚ずつ `cardVisibleTo` で見る。
- CPU(`server/AIPlayer.js`)が かわうそかわいそ を使う: とどめ(かわうそ数×100≧相手LP)／相手の全体除去(`KAWAUSO_WIPES` の説明文)や戦闘で2体以上死ぬ時の道連れ／場に3体以上で手札のかわうそ系を出し切ったら積極使用／同じチェーンに自分のかわいそがあれば撃たない。テスト `tests/kawauso_ai.test.js`。
- **ゲストの解除記録は「端末×カード」**(`user_inventory` の `unlock_device_card` = `<端末ハッシュ>:<カードID>`)。理由: 報酬クエストが2つになり、端末だけの記録(`unlock_device`)だと、公開ランキング(`/ranking` は playerId を返す)で見える他人のゲストIDを名乗って quest_08 を自分の端末でクリアすれば、その人の quest_09 の報酬まで使えてしまう(Codex指摘)。
  - `Unlocks.load(ゲスト)`: 端末×カードの記録があるカード＋(その端末に端末×カードの記録が1つも無い＝旧形式の端末なら)`LEGACY_DEVICE_CARDS`(ゼラチネの3枚)。新規登録の端末は必ず端末×カードの記録を同じ1文で持つので旧形式にはならない。
  - `Unlocks.grant(ゲスト)`: その端末で使えていた分も端末×カードに入れ直す(旧形式から外れても減らない)。戻り値は「この端末で新しく使えるようになった分」。
  - `unlock_device` の行も今までどおり入れている(ロールバックしても旧コードで動くように)。テスト `tests/quest_reward.test.js` R11。
- 検証: 23スイート ALL OK。q09sim.js(パッチ同梱、受け身プレイヤーで通し)はたまに「固まり疑い」で止まるが、原因は検証スクリプトが割り込み確認中に送った endTurn が捨てられて再送しないため(endTurn を再送する版で 8/8 完走)。ゲーム側の固まりではない。
- ロビー予告パネル(`client/lobby.js`、`?v=12`)の文言を「クエスト不要」→「報酬クエストをクリアして手に入れよう」に修正。告知文面・リリースノートも同様に直した。当日の帯は `recommendClientV 158`。
- 2026-11-10 かわうそかわいそ は deckMax 2 だがレアカードではない(ケーさん)。`getCardRarity` の例外に入れてノーマル枠、cards.html も `card_frame_support.png`。client v159。「2枚制限=レア枠」の自動ルールに例外が増えた(猫やらかし・クリエイターに続き3つ目)
- 2026-11-15 かわうそかわいそ の上限を 2→4 に(ケーさん決定「制限つけなくていい」)。shared/cards.js の deckMax と client.js のカード一覧の max。client v164。ストア版 v28 のアプリは同梱の一覧が max 2 のままなので、アプリで4枚入れられるのは v29 から

## 十三魔王の追加カード6枚の基盤（2026-11-12、まっきーにさんのパッチ取り込み。ブランチ maou13）
- 元の資料: 「十三魔王カード追加_ワーカー用.zip」(説明.md・salvado-tcg.patch・swordsim.js)。c8f4071 に当てたもの。
- 追加: `orion` / `holy_sword`(エンチャント・勇者専用) / `captain_joe` / `black_vortex` / `menhera` / `yandere` ＋トークン `token_shark`。すべて `release:'maou13'`・`acquire` 無し(＝無料)・`copies` 無し(既定デッキと CPU の山札に入らない)。
- **公開スイッチは新グループ `maou13`**。`KNOWN_GROUPS` はカード定義から自動で拾うので、release.js は触っていない。開けるのは `POST /api/app/newcards {"groups":{"maou13":true}}`。公開日は未定(12月のどこか)。
- `Release.allOpen()` は「全グループが開いた時」。maou13 が閉じている間は kawauso を開けても false のまま。部屋の制限(index.js の join)は `hasUnreleasedCards`=グループ単位で見るので、かわうそ入りデッキは 11/15 以降ふつうに当たる。
- 先行テストの人(`groupVisibleTo`)には、閉じているグループが全部見える。本番に上げた時点で、先行テストの人のブラウザ版には魔王カードが絵なしで出る。
- 属性の判定は `GameState.hasSubtype(c, s)`。魔の寄生体が付いたキャラは『魔王』も持つ。これを通すのは新カード(聖剣・ジョー・船)だけで、既存カードの判定は `c.subtype.includes` のまま。寄生体のライフロスは `token_monster` だけを数える(サメ・ゼラチネ子供は数えない)。
- 勇者の聖剣の破壊能力は**スタックに積まず即時に解決する割り込み**(初のパターン)。`activated_holy_sword` → prompt `holy_sword_target` → 対象を選んだ時点で応援3＋タップを払って `_executeDestroy` → `returnToChain`。対象選択の「やめる」(targetIdx:-1)は何も払わない。強化と能力は `_holySwordActive`(装備先が今も勇者の時だけ)。
- ブラックヴォルテックス号: `cannot_block` を新設(showBlockPrompt と resolveBlocks の両方で同じ絞り方にして番号を揃える)。蘇生は `regen_confirm` の `source:'black_vortex'`(応援0・船を生贄)。
- **既存カードの見た目が変わる点(非公開スイッチの外)**: 魔の寄生体の文言に「魔王属性付与」、ゼラチネ子供の属性に『魔物』。サーバーに上げた時点で全員に出る。
- **クライアント v160**。ストア提出済みの v28 は v159 のまま(このコミットでは cap sync していない)。アプリは同梱の client.js を使うので、アプリで魔王カードを使えるようにするには**次のストア版(v29)に v160 以降を同梱**する必要がある(聖剣の対象選択 `holy_sword_target`・デッキ編集の一覧 `DECK_CARDS`・カード説明が v159 に無い)。
- まだ無いもの: 絵・ボイス・カード名の画像、カード一覧(client/cards.html・cardlist)、ロビーの予告パネル(`lobbyExtras.js` の `TEASER_GROUP` は kawauso のまま)、CPU が新カードの能力を使う処理。
- テスト: `tests/maou13.test.js`(47)。止まらないかの確認は swordsim.js(聖剣を使える時に必ず使うプレイヤーで CPU 戦)。11/12 に quest_08/02/03/06 を各2回、全部最後まで進んだ。
- 11/12 Codex レビューの反映(2件): ①自分の番の「能力起動」(`client.js` の `showAbilitySelect`)にジョーの2能力と聖剣を登録(パッチでは割り込みの時しか使えなかった)。**起動能力を足す時は、サーバーの `getActivatable` と画面の `showAbilitySelect` の両方に書く**。②聖剣の強化は付いている枚数ぶん重なる(寄生体・スマッシャーと同じ。2枚で+600)。← 11/13 ケーさんOK(重ねがけ可で確定)。以下は当時のメモ: 重ねたくない場合は getP/getT の枚数掛けを外す。
- 直していない指摘: ジョーの強化が相手の番まで残る件は、既存の一時強化(tempBuff。投げ銭・あかぽ・まっきーに等)と同じ「自分の次の番の開始で切れる」仕様。新カードだけ変えると不揃いになるので触っていない。
- 11/12 ケーさん決定: オリオンの属性に『人間』を追加(人間・勇者・主人公)。『人間』を見る処理は今のところ無いので、動きは変わらない。カード名は「冥**海**主 キャプテン・ジョー」が正(シナリオの表記。めいかいぬし)。パッチの「冥界主」は誤字だったので直した。
- 元の作品: サルファン「冥海主キャプテン・ジョー」(青春詭弁さん・作画 hatamisa さん)。Drive フォルダ `1SUVb9Jq3z29PXKpXzED1KFmWNjWYW8if`(清書PSD 60ページ=`清書/0_NNN.psd`、音声 mp3、シナリオ docx)。メンヘラヒロイン・ヤンデレヒロインはこの作品には出てこない。
- 11/12 絵・ボイス・名前画像を仮で入れた(ケーさんの選択待ち)。絵: orion=p31-3コマ、holy_sword=p4-2コマ、captain_joe=p19-3コマ、black_vortex=p18-2コマ、token_shark=p18-3コマ。ボイス(CARD_VOICES): orion「そうだ…僕は勇者だ」、holy_sword「魔王を倒すことができるのは、聖剣に選ばれた勇者のみ」(オリオンの語り)、captain_joe「よく集まったわね！人間ども！」、black_vortex ミゼット「海賊船ブラックヴォルテックス号よ」。セリフ欄(flavor)はボイスと同じ言葉。候補の全部と選び方は `~/Desktop/十三魔王カード素材_20261112/`(はじめに読む.txt)。
- 11/12 夜 ケーさんの選択で差し替え: orion=キャラデザ.jpgのオリオン(胸から上)、holy_sword=p4-2コマを上端から(頭が枠の飾りに隠れないよう下げた)、captain_joe=p23-1コマ(手を振る)、token_shark=p32-1コマ(サメ幹部)。ボイス: captain_joe=「今宵もあたし様のライブが…始まる！」(flavorも同じ)、black_vortex=ジョーの歌声。ブラックヴォルテックス号の蘇生の形はケーさんOK。
- 聖剣つきオリオンは絵が変わる: cards.js の orion に `artEnchanted:{holy_sword:'img/orion_sword.jpg'}`(サムネ清書PSDの左下。セリフ・帯・線を外して合成)。`cardArt(c)`(shared/cards.js)が付いているエンチャントを見て絵を返す。クライアントは `artOf(c)` 経由(枠つきカード・場のミニカード・ブロック選択)、サーバーは戦闘結果の attackerArt/blockerArt。カットイン(CARD_DB参照)は通常絵のまま。他カードにも artEnchanted を書けば同じ仕組みで使える。
- カード絵の窓は 262x172(約1.52:1)で object-fit:cover、上の約15%は枠の飾りに隠れる。切り出しはこの比率で、顔は上端から2割より下に置く。
- オリオンの背景: キャラデザはグレー一色なので、ふちから塗りつぶしで切り抜き(3倍に拡大→floodfill→マスクを7pxけずる)、p50-1コマの青空の背景レイヤーに重ねた(ケーさん 11/12)。black_vortex の flavor は声に合わせて「たらら～♪」。
- 絵の作り方: 清書PSD(1920x1080)は「Nコマ」グループの中が「背景N／キャラ／Nコマ セリフ」に分かれている。グループの子を下から重ね、「セリフ」を飛ばし、グループのマスクは掛けない(コマ枠の外まで絵がある)→ 切り出し。video-pipeline/venv の psd_tools で実行。ボイスは収録 mp3 を mlx_whisper で文字起こし → ffmpeg silencedetect で切れ目を出して切り出し(モノラル 44.1kHz・ピーク -2dB)。
- 11/13 メンヘラ・ヤンデレも登録(ケーさん選択): yandere=本家「生徒会長…重すぎるヤンデレ」p11-2コマ(ササキ クズハ)＋声「あなたは私のことだけを見ていてくださいね」(「殺します」の声はストアの年齢区分を考えて見送り)。menhera=ファンタジー「時間を操るメンヘラの告白を振ったら…」サムネ清書の子供時代リンネ＋声「私以外の女と話さないで」。flavorは声と同じ。メンヘラは「設定にメンヘラと明記されたヒロインから選ぶ」がケーさんの基準。これで6枚とも絵と声が揃った。トークン(サメ魔物)は登場ボイスの仕組みが無いので声は未登録。
- 11/13 本番へ push 済み(ac4e827。公開スイッチ maou13 は閉じたまま。本番URLでカード定義・絵・声の配信を確認)。Codex指摘: ストア版 v28(client v159)のアプリは shared/cards.js を本番から読むが、新しい絵は同梱されていないのでアプリでは絵が出ない → 公開の前に v29 が要る。
- 11/13 CPUが新能力を使う処理(ブランチ maou13-cpu・未push): `tryJoeAbility`(手札を使い切った後の余り応援で。攻撃前に攻撃できる魔王・魔物が2体以上→強化、他はサメ魔物、場のキャラ6体まで)、聖剣は `tryOffensiveAbility`(トークン以外か攻撃+HP400以上の相手だけ。タップで攻撃できなくなるため)、`holy_sword_target` は必ず具体的な対象を返す(`pickSwordTarget`)。テスト `tests/maou13_ai.test.js`(17)。CPUの山札に魔王カードは入っていない(copies無し)ので、表に出るのは魔王デッキのクエストを作った時。
- 11/13 効果の声(ブランチ maou13-cpu・未push・client v161): 能力を使った時に登場時と同じ声が鳴っていたのを分けた。ジョーは能力2つを印で鳴らし分け(サーバーの effectStack に `abilityId: joe_shark / joe_buff`、画面は `JOE_ABILITY_VOICES`。印が無い時は説明文で判定)。聖剣の破壊は destroy の通知で届くので、`_showAnimEntry` の cutin で holy_sword だけ destroy でも `abilityVoiceFor` を通す。船の蘇生は通知に船の cardId を付けた(`CARD_ABILITY_VOICES.black_vortex`)。仮の声: サメ=「野郎ども！」、強化=「お前たち、あたし様の歌を聞け！」、聖剣=「いくぞ」、船=「覚えてろよー！」。候補は `~/Desktop/十三魔王カード素材_20261112/ボイス候補/効果の声/`(ケーさんの選択待ち)。

## 予告パネルをサーバーから送る方式 と 十三魔王の予告（2026-11-19、client v165 / ストア版 v29）
- ねらい: 11/29(日)に十三魔王6枚を公開する(ケーさん決定 11/19。6枚ぜんぶ。入手は同日のうちに「クエスト報酬」に変更 → 下の「十三魔王の入手クエスト quest_10」)。その予告をロビーに出す。次の予告からはアプリの更新なしで出せるようにした
- 中身は `server/lobby_teaser.json`(グループ名ごとに teaser/live の題と説明、カードの名前と絵)。どのグループを出すかは lobby_flags の `newcardsGroup`(既定 kawauso)。`{when}` は `newcardsWhen` に置き換わる。名前の `\n` は改行
- `/board/lobby` の `newcards` は3世代ぶん返す: `released`(1.3.5以前・ゼラチネ固定)、`teaser`(1.3.6=client v164まで・かわうそ固定。ずっとかわうその公開状態を返すので、十三魔王の予告に切り替えても古いアプリは「かわうそ登場！」のまま)、`panel`(v165〜。`{group, released, title, sub, cards}` をそのまま描く。`client/lobby.js` の renderPanel)
- 絵は同梱の `img/…` を読み、無ければアプリではサーバーから読み直す(次の次の新カードの予告を、絵を同梱していないアプリにも出せる)
- 予告を始める: `POST /api/app/lobby-flags {"newcardsGroup":"maou13","newcardsWhen":"11/29(日)"}`(x-admin-token)。戻すのは `{"newcardsGroup":"kawauso"}`。公開スイッチ `POST /api/app/newcards {"groups":{"maou13":true}}` を開けると同じパネルが「登場！」に変わる
- カード一覧 `client/cards.html` に十三魔王の節(id=maou13、ナビ navMaou13)。公開スイッチが開くまで出ない(かわうそと同じ仕組み)。説明文はゲーム内(client.js の CARD_DESC 相当)と同じ文。`cardlist/`(公式HP風の一覧)はかわうその時から未更新のまま
- 6枚のカードは2段になるので `.lb-nc-many`(絵の高さ66px)。名前は2行・幅に合わせて字を縮める(320px幅で確認)
- テスト: `BOARD_ADMIN_TOKEN=testadmin` で起動 → `node tests/lobby_teaser.e2e.js`(設定を書き換えて最後に戻す)
- 公開日の注意: 1.3.6 以前のアプリは十三魔王の絵と声を同梱していない(相手が出すと絵が出ない)。公開の時に `recommendClientV: 165` の帯を出す。強制更新にするかはケーさん判断(4点確認)

## 十三魔王の入手クエスト quest_10（2026-11-19。11/20 に名前・盤面・CPUの動きを作り直し → 節の末尾。client v165 のまま / ストア版 v29 を作り直し）
- ケーさん決定(11/19): 十三魔王の6枚も、かわうそと同じ「クエスト報酬」にする。1つのクエストで6枚ぜんぶ解除
- `shared/cards.js`: 6枚に `acquire:'quest'`。`shared/quests.js`: `quest_10`「冥海主キャプテン・ジョーを撃破せよ」(★3、`release:'maou13'`)。自LP1000/応援5、敵LP1000/応援6、場=ジョー+船、手札=オリオン・聖剣・メンヘラ・ヤンデレ+山札から3枚(handFill 7)
- クエストの場にトークンは置けない(initQuest は CARD_DB からしか作らない。サメ魔物を最初から置くなら initQuest を直す)
- **盤面の数字(LP・応援・場・手札)はサーバーだけで変えられる。名前・説明文(カッコ内のLP表記を含む)・報酬の文は `client/client.js` の QUESTS に同梱 = 変えるとストア版の作り直し**
- 公開判定・付与・端末×カードの記録は、かわうその時に作った仕組みがそのまま効く(サーバーのコードは触っていない)。クライアントも QUESTS に1行足しただけ(鍵の文言は「このカードをくれるクエスト」の名前を自動で出す)
- 1.3.6 以前のアプリ(client v159)は QUESTS に quest_10 が無く、デッキ編集にも十三魔王の欄が無い → 更新するまで入手も使用もできない(壊れはしない)
- 難しさの目安: CPUの打ち方をするプレイヤー(AIPlayer を席0にも付ける)で各100戦。quest_08=85%、quest_09=37%、quest_10=46%(初期デッキ3種+deck60 で 13/14/10/9 勝・各25戦)。止まり・例外は0。オリオンを最初から場に置く案は応援6で28%・応援5で45%だがデッキによる差が大きく(creator 1/15)、不採用
  - 道具はリポジトリ外(セッションの作業フォルダ)なので、要る時は作り直す: `global.setTimeout` を1/25に縮め、`room.join(EventEmitterの席0)` → `room.joinAI(null,false,questId)` → `new AIPlayer(席0, room.game)`、席0の 'action' を `room.handleAction` に渡し、先手なら 'turnScreen' を手で1回送る
- 文言: `server/lobby_teaser.json` の maou13(予告「報酬クエストをクリアして手に入れよう」/公開後「報酬クエスト『…』をクリアすると使える」)、`client/cards.html` の節の見出し
- テスト: `tests/maou13.test.js` M9(未解除は拒否)、`tests/deck_validation.test.js` V12(盤面・報酬カードが1クエストに1対1・もらえない報酬カードが無い)、`tests/quest_reward.test.js` R12(勝つと6枚・負けは無し・2回目は増えない・ゲストは端末限定)、`tests/quest10.e2e.js`(公開前は始められない/クリア前は使えない/クリア後は使える/非公開に戻すと止まる)
- 先行テストのアカウントも、クエストをクリアしないと使えない(公開前に見えるだけ)

### 11/20 の作り直し（ケーさんが手元で遊んで決めた形。上の盤面・名前・勝率の数字はここで上書き）
- 名前「愛が重すぎる海賊船」、★4(今ある★4は quest_05 だけ)。説明文は同じで、カッコ内だけ「自LP1000/応援7 | 敵LP1000/応援6」
- 盤面: 自LP1000/応援7、敵LP1000/応援6。敵の場=ジョー・船・メンヘラ・ヤンデレ、手札=オリオン+山札から3枚(handFill 4)、**山札の底に聖剣**(`cpu.deckAdd`。initQuest に足した新しい指定で、山札のいちばん下に入れる=ふつうには引かない)
- CPUの動き(ケーさんの指定): 自分の番の最初に、ジョーが残っていれば【応援2】でサメ → オリオンを出す(登場時に聖剣を持ってくる) → 聖剣を付ける。次の番からは、前の番のサメが攻撃できるなら最初の一手は+100/+100
  - `server/AIPlayer.js` doMainPhase の 0.4(`tryJoeFirst`。1ターンに1回だけ。`_joeFirstTurn` に G.turn を控える)/0.5(聖剣は付けられる勇者がいれば真っ先に。取り置きの応援も使う)/0.6(オリオンは聖剣が山札か手札にある時だけ先に出す)。余った応援でのジョーの追加は今までどおり 10
  - `pickManaCard`: 勇者が場にいる間は聖剣を応援に置かない(直す前は100戦中8戦で聖剣を応援に置いて捨てていた)。KEEP に orion・holy_sword
  - CPUの山札に十三魔王は入っていないので、この動きが表に出るのは quest_10 だけ
- 確かめ(自動対戦200戦): ジョーが残っていた195戦は全部サメ、オリオンは199戦で出して聖剣を持ってきた(残り1戦は先に手札から落とされていた)、聖剣は198戦で付けた(1戦は付かず・理由は未調査)、次の番にジョーとサメが残っていた152戦は全部強化
- 難しさの目安(同じ測り方・各100戦): この盤面で**38%**(fantasy 14/25、lovecome 7/25、creator 5/25、deck60 12/25)。応援5のままだと11%、オリオンと聖剣を最初から場と手札に置く形は3%。ケーさんは応援7で遊んで★4に決めた
- テスト: `tests/deck_validation.test.js` V12(新しい盤面・山札の底の聖剣・名前と星と説明の数字がサーバー側と client.js でそろっているか)、`tests/maou13_ai.test.js` J6・J8〜J12(最初の一手・オリオンと聖剣の優先・応援に置かない)


## V トークンの絵（2026-11-22、11-23 切り直し）
- かとりーなが出す V トークン2体に絵を付けた。1体目=かとりーな、2体目=けゔぃん。id はどちらも `token_v`、名前「V」・200/200 は今までどおり
- 絵の出どころ: PSD 2つ（サルベドカード＿かとりーな.psd の「レイヤー 40 のコピー 2」、サルベドカード＿けゔぃん.psd の「レイヤー 41 のコピー 3」）。背景の「レイヤー 2」に重ね、**ゲームの枠で絵が入る場所と同じ場所 (261,508)-(1051,1026) で切る**（790x518）→ `client/img/token_v_katorina.jpg` / `token_v_kevin.jpg`
- **切る場所を間違えるとキャラが欠けて見える（11/23 に切り直した）**: このキャラの絵は、カード枠の猫耳や縁に隠れる所（リボンの端・指先・下の端）が描かれていない。PSD の「画像入れるところ」(223,428)-(1088,1041) で切ると絵が下へずれて、その描かれていない所が枠の外に出て見えてしまう。枠の窓どうしを合わせる: ゲームの枠 card_frame.png(560x802)の窓 = (22,101)-(539,439)、PSD の枠「通常」の窓 = (267,513)-(1046,1020)、倍率は約 0.665。ゲームの絵の箱(560基準で (18,98)-(542,442))を PSD に戻すと上の数字になる。枠つきの PSD から絵を取り出す時は毎回この合わせ方をする
- **場の小さいカードだけ絵を寄せる（11/23 ケーさん指示）**: この絵は、拡大カードの枠（猫耳・縁）に隠れる所がちゃんと描かれていない（髪のてっぺんは線が無い、リボンは途中で終わる）。小さいカードには猫耳がかぶらないので、**拡大カードで枠の窓から見えている範囲の内側だけ**を見せる。絵 790x518 に対して、猫耳は上から最大 83px、縁は下 5px を隠す（測り方は scratchpad の vtoken_earline.py）。`shared/cards.js` の `TOKEN_V_MINI_CSS` で `.mini-card .mc-art img[src*="token_v_…"]` に transform を掛ける: かとりーな=1.25 倍・軸 50% 94.6%（縦 98〜512 が見える）、けゔぃん=1.25 倍・軸 0% 87%（縦 90〜505、左寄せで右端の指も外へ）。見える縦の範囲 = 上から 軸y×(1-1/倍率)×518 から 518/倍率 の幅。テスト T4 がこの範囲を計算して確かめる。拡大カード(`.card-frame-art`)には掛からない。見た目の指定を cards.js から style 要素で差し込んでいるのは、配布済みアプリの style.css を変えられず、cards.js は起動のたびにサーバーから読まれるから。カードの `artStyle` は小さいカードと拡大カードの両方に効くので、片方だけ変えたい時はこのやり方
- **やってはいけない: 絵を上に広げて髪のてっぺんを見せること**（11/23 に一度やって取り消した。コミット 987d275 → 6ef8342）。「上が切れてる」は「描かれていない所が見えている」の意味。見せる範囲を広げるのではなく、枠に隠れる範囲を外に出す
- **枠なしで絵が出る所は3つある（11/23 追加。最初は場のカードしか見ておらず、攻撃の瞬間で描かれていない髪のてっぺんが出た）**: ①場の小さいカード `.mini-card .mc-art img`（箱は スマホ縦 83x65、横 63x75。場は奥に傾けて表示される(rotateX)ので、getBoundingClientRect だと 80x62・61x70 と縮んで出る。絵の切り取りは傾ける前の箱で決まるので、形を測る時は親の transform を外して測る。11/23 に傾いた後の値で枠を作ってしまい Codex の指摘で直した）②攻撃の瞬間の演出 `.combat-card-img img`（`_showCombatAnim`、縦でも横でも 106x102 のほぼ真四角）③ブロック選びの小さい絵 `.blk-atk` 直下の img（64x48）。`TOKEN_V_MINI_CSS` は3つとも同じ寄せ方（1.25 倍・同じ軸。③のけゔぃんだけ軸 0% 90%）で掛けている。③は外側に切り取る箱が無いので transform と clip-path の組で切る（上=軸y×(1-1/倍率)、下=(1-軸y)×(1-1/倍率)、左右も同じ式）。③の金色の縁は client.js が要素に直接書いているので、`border:0!important` で無くしている（縁が残ると絵の範囲が 1px ずれて計算と合わず、切った後に縁が一部だけ残る。Codex の指摘）。枠つきの絵を新しく入れる時は、この3つと拡大カードを全部撮って確かめる（撮り方は scratchpad の vtoken_shot3.js: `_showCombatAnim(...)` と `handlePrompt('block', ...)` を直接呼ぶ）。寄せずに済ませたいなら、絵は 横674 × 縦518（790x518 の真ん中）が端まで描かれている必要がある
- **映す範囲はケーさんが PSD の枠で決める（11/23 ケーさん指示）**: `~/Desktop/Vトークン_枠調整/` の PSD 2つに、動かせる枠（場のカード スマホ縦・攻撃の瞬間・場のカード スマホ横）が入っている。ケーさんが動かして保存 → `tools/vtoken_frames/vtoken_frames.py read` で読んで cards.js の `TOKEN_V_VIEWS`（[倍率, 寄せx%, 寄せy%]）に入れる。CSS は `tokenVCss()` が組み立てる（object-position＋transform。スマホ横は `.is-landscape` で別の値）。手順と数字の意味は `tools/vtoken_frames/README.txt`。調整済みの PSD を作り直しで上書きしないこと。**11/23 にケーさんの枠を入れた**（倍率は約 1.2。上の行までに書いてある「1.25 倍・軸 50% 94.6%」などの数字は、それより前の値）。実画面を撮るスクリプト（scratchpad の vtoken_shot3.js）は、映っている範囲を px で出すので PSD の枠と突き合わせられる
- スマホ横は絵の箱が縦長(61x70)で、寄せると目のあたりだけになる（数値ラベルが下半分を覆うのは他のカードと同じ）
- **絵は絶対URLで指す**（`shared/cards.js` の `ART_HOST` + `TOKEN_V_ARTS`）。理由: 配布済みのアプリはこの絵を同梱していないし、同梱の client.js も変えられない。でもカードの `art` はサーバーが送る対戦状態に入るので、`https://game.sarubedo.jp/img/…` にしておけば、どの版のアプリでもサーバーから読んで出る。アプリの作り直しは要らない
- 手元のサーバーで絵を確かめる時は `ART_HOST=''` を付けて起動すると相対パス(img/…)に戻る
- `server/GameState.js` の `katorina`: `makeCard({ ...TOKEN_V, art: TOKEN_V_ARTS[i] })`。`TOKEN_V` の既定の絵は1枚目(かとりーな)
- テスト: `tests/token_v_art.test.js`（11件）。Codex レビュー: 指摘なし
- 確かめたこと: 手元のサーバーの本物の対戦画面（サーバーの GameState でかとりーなを出した状態を流し込み、スマホ縦・横で撮影）で、場の小さいカードと拡大カード。拡大カードは PSD の完成見本と同じ見え方。確かめていないこと: 実機のアプリでの見え方

## 2026-11-29 の調整（猫・女子高生・ヤシロ・ひかる）と、配布済みアプリの表示合わせ
- 枝 `balance-1129` に置いてある。**29日の公開（maou13）の日に main へ入れて push する**（ケーさん決定「解放と一緒」）。
- **サルベド猫**: クリエイターを4枚選ぶ → 1枚ランダムでゴミ箱、3枚手札（以前は3枚選んで2枚手札）。上限 4枚→2枚（レア）。
  - サーバーは `salvado_cat_pick` の回答を「候補の中・重複なし・ちょうど4枚」だけ受け付ける。違えば質問を出し直し、3回続けばその席の負け。
    （以前は送られた番号をそのまま使っていて、1枚だけ選ぶと「必ずその1枚がゴミ箱」＝捨て札を選べた。Codex 指摘）
  - Codex のもう1件「公開前から画面の上限が2枚になる」は直していない（サギ・死神少女の時と同じく、画面は厳しい側に倒す方針）。
  - 2枚制限は `DECK_MAX_BEFORE_RELEASE.maou13` で、十三魔王の公開と同時に効く（公開前は4枚まで通す）。
- **一般女子高生A**: トークン生成が 応援3→応援2、2回まで（ケーさんの言い方は「1ターンに2度」）。
  - 回数の印はルシアの竜化と同じ `_once`（中身を回数にした）。上限は `GameState.ABILITY_USE_LIMIT`（無い能力は1回）。
  - 印が消えるのは持ち主の次の番の開始。つまり「自分の番＋相手の番で合計2回」。回数はカードごと。
  - 割り込めるのは相手の行動1回につき1回（元からの決まり）なので、1つのチェーンで2回は使えない。
  - カードの文は「1ターンに2度」と書かない（11/26 ケーさん指摘: 自分の番に1回使うと相手の番は1回だけ、が伝わらない）。
    文は「2回まで。使った回数は自分のターンの開始時に戻る」、ボタンは「あとN回」。残り回数はサーバーの状態 `useLeft`（能力ID→残り）で渡す。
    ルシアの「1ターンに1度」は同じ仕組みだが、文はそのまま（1回なので紛れない）。
- **山岩ヤシロ**: 割り込み（`speed:'instant'`）。CPU は自分の番にしか使わない（ヤシロのために応援を残さない）。
- **ひかる**: 2枚ドローのあとにタップするのは視聴者だけ（以前は投稿キャラも全部）。「投稿キャラだけタップ」案は、攻撃の後に使えば代償がほぼ無いので不採用。
- **配布済みアプリの表示合わせ（`shared/cards.js` の `OLD_APP_PATCH`）**:
  - アプリは client.js を同梱していて、拡大カードの説明文・デッキ編集の一覧（文と上限）・レア判定・能力ボタンの条件が中に入っている。
    効果だけサーバーで変えると、アプリを作り直すまで表示が古いまま（女子高生は「応援3以上の時だけボタンが出る」まま）になる。
  - cards.js はアプリでも起動のたびにサーバーから読むので、そこから「同梱の版が `untilClientV` 以下の時だけ」上書きする。
    説明文と一覧はデータの上書き。能力のモーダルと猫の選択画面の見出しは `showModal` を包んで HTML を直す。
  - 新しい client.js（166〜）には同じ内容を直接書いてある。`tests/balance_1129.test.js` の P1〜P11 が両者の一致を照合する。
  - 次に効果を変える時は、client.js を直す → `OLD_APP_PATCH` に足す → `untilClientV` を「直した client.js の版 - 1」にする。
  - 上書きできないもの: アプリに同梱の `cards.html`（カード一覧ページ）は古い文のまま。次にアプリを作り直す時に直る。
- 実画面の確認は「main の client（=同梱の165）＋作業中の server/shared」を別フォルダに組んで、ヘッドレス Chrome で見た
  （説明文・デッキ編集の n/2・能力ボタンの有無と送信内容・猫の選択画面）。新しい client でも同じ確認が通る。実機は未確認。
- クエスト quest_01 は CPU の場に女子高生がいるので、CPU が出せるトークンが 1ターン1体→2体に増える（応援5のうち4を使う）。
- 公式HP（salvado-website）のカード説明は別リポジトリなので、この変更には含めていない。
- **大食冠 ゼラチネ（11/26 ケーさん決定・同じ 11/29 に入れる）**: 捕食からタップを外し、代わりに回数を1回にした（ケーさん「1ターンに一度」）。タップ中でも使える・捕食したターンに攻撃も分裂もできる。
  - 回数の印はルシア・女子高生と同じ `_once`（持ち主の次の番の開始で消える）。自分の番に使ったら、相手の番には使えない。
    印を付けるのは、対象選びに答えて生贄を払う時（選ぶのをやめた時は付けない）。
  - カードの文は女子高生と同じ考えで「1ターンに1度」と書かず、「1回使うと、次の自分のターンの開始時まで使えない」。
  - 分裂は今まで通り「応援3＋タップ＋自身を生贄」。
  - CPU は今まで通り、自分の番にタップしていない時だけ捕食する（回数は `gs._onceUsed` を見る）。
  - 配布済みアプリは「タップしていない時だけ、タップ＋と書いた捕食ボタンを出す」ので、`oldAppAbilityHtml` で文言を直し、タップ中は足す。使い切った後は、同梱版が出したボタンを外す。
  - 10/02 の節にある「捕食はタップを払う」「捕食したターンは分裂できない」は、この変更で古くなった。

## 先行の抽選（2026-11-30、オーナー決定）

- **何を変えたか**: 対人戦（クイックマッチ・募集・部屋）の先行を、五分五分の抽選で決める。以前は「部屋に先に入った人（席0）が必ず先行」で、クイックマッチは待っていた側が毎回先行だった（オーナーの「先行が有利すぎる」という話から、コードを読んで気づいた）。
- **CPU戦・クエスト・チュートリアル・ボスラッシュ・詰め問題は変えていない**（人＝席0が先行のまま）。
- **作り**: `GameState.init(deckDefs, opts)` の `opts.randomFirst` が true の時だけ抽選。結果は `G.firstPlayer`（既定 0）。`opts.firstPlayer` はテスト用の直接指定。
  - 「先行の最初の番だけ引かない」（`startTurn`）と「ターン数を進める」（`endTurn`）は、席0 ではなく `G.firstPlayer` で判定する。席1が先行の時、ターン数は「席1の番に戻った時」に進む。
  - `GameRoom.start()` が、人対人の部屋（`!isAI && !_aiSocket`）だけ `randomFirst` を付け、各自に「抽選の結果、あなたが先行です／あなたは後攻です」を toast で送る。
- **アプリの更新は不要**: 画面側は元から「サーバーが送る手番」のとおりに動く作り（`turnScreen` の `isYourTurn` で番を始める）。配布済みアプリ（client v165）でもそのまま動く。知らせも既存の toast。
- **ルールページ**（client/rules.html）に「対人戦の先攻・後攻は抽選で決まる」を一言足した。アプリ同梱のルールページは、次のアプリ更新まで前のまま。
- **テスト**: `tests/first_player_lottery.test.js`（席0先行・席1先行の引き方とターン数、抽選の境目、部屋の知らせ）と、通しの `tests/first_player_lottery.e2e.js`（本物のサーバーに2本つないでクイックマッチ。待っていた側が毎回先行にならないこと）。
- **先行の勝率を測る**（2026-11-30、オーナー「先行か後攻かで勝敗を見る」）: 対人戦の記録（`match_history.detail`）に `first: true/false`（その人が先行だったか）を入れている。決着（gameOver）と切断の両方。集計は `GET /api/admin/first-stats?days=30`（`x-admin-token`）。返るのは 試合数・先行の勝ち数・後攻の勝ち数・先行の勝率(%)・終わり方ごとの内訳（life / surrender / disconnect など）・平均ターン数。数えるのは `first` が入っている記録だけ＝抽選を入れた後の対戦だけ。
  - 1試合で勝った側・負けた側の2行が入るので、試合数は勝った側の行で数えている。`loseRows` は突き合わせ用。
  - 降参・切断を含めると先行の有利さがぼやけるので、判断する時は `reasons.life`（LPで決着）を中心に見る。
- **方針**（オーナー）: まず抽選だけで勝敗を見る。後攻が大きく不利だと分かったら、その時に埋め合わせを考える。後攻への埋め合わせ（1枚多く引く等）は入れていない。

## 無限ボスラッシュの枠追加・ランキングの新旧分け・CPUの飛行防御・ボスの山札・WAVE20／30からのエンチャント（2026-11-30、ワーカーのパッチ v7 取り込み。client v167）

- **枠**（server/GameRoom.js）: 弱枠に ゼラチネ、中枠に オリオン（勇者の聖剣付き）と「キャプテン・ジョー＋ブラックヴォルテックス号」のセット。セットは `{ set: [...] }` と書き、抽選では1枠、抽選後に `expandEndlessField` で2体に展開する（当たると1体増える）。
- **盤面に置いた聖剣**（GameState `initBossRush`）: `haste` / `vigilance` / `activated_holy_sword` を足す（普通に付けた時と同じ）。
- **ゼラチネの捕食**（AIPlayer `ZERATINE_KEEP`）: オリオン・ジョー・号は「弱いキャラ」として食べない。CPUがゼラチネを使う対戦すべてに効く。共通の `VALUABLE` には足していない。
- **ボスの山札**（GameRoom `endlessBossDeck`）: 無限ボスラッシュだけ、既定の山札（`copies`）に、`copies` の無いカード（クエスト報酬などの新カード）を全部足す。98枚 → 116枚。枚数は、デッキ上限4枚のカードが2枚、それ以外が1枚。公開前のグループのカードは入らず、公開すると次のWAVEから自動で入る（`Release.isGroupOpen`）。`copies` は触っていないので、初期デッキ・CPU戦・クエスト・通常のボスラッシュの山札は98枚のまま。`initBossRush` は `boss.cpu.deck` があればそれを使う。
- **WAVE20／30からのエンチャント**（GameRoom `ENDLESS_ENCHANT_WAVES = [20, 30]` / `ENDLESS_ENCHANTS` / `ENDLESS_NO_ENCHANT`）: 極枠以外のランダム枠から出たキャラに、レナ・アルミホイル・魔の寄生体のどれか1枚を等確率で足す（同じ盤面で必ず勝てる形を無くすため）。WAVE20〜29は1体、WAVE30以降は別々の2体（1体につき1枚）。ブラックヴォルテックス号には付けない。元からエンチャントが付いているキャラ（ユリ・オリオン）は、元のを残して1枚足す。増やすWAVEは配列に足すだけ。
- **ランキングの版**（server/Ranking.js `ENDLESS_SEASON = 2`）: シート「無限ボスラッシュ」の E列に版番号を書く。E列が無い・空の行は版1。`/endless-ranking?season=1` で旧版、指定なし・範囲外は今の版。次に枠を大きく変える時は `ENDLESS_SEASON` を +1（「旧」ボタンは版1固定なので、その時に見直す）。`getEndlessRankingFromDb`（db.js）は未使用のまま・版の絞り込みなし。
- **WAVEクリア時の山札**: ゴミ箱を戻した後、山札全体を混ぜる（以前は上に積まれ、次のWAVEで先に引けた）。通常のボスラッシュにも効く。
- **CPUが飛行を付けて守る**（AIPlayer `pickFlyingDefense` / `damageAfterBlock`）: 攻撃を宣言された時、「今のままブロックすると負ける」かつ「飛ばせば負けない」時だけ、ルシアの竜化（応援3）→マオリアの飛行（応援4）の順で使う。CPU戦・クエスト・通常のボスラッシュにも効く。既知の限界: `handleBlock` は飛行アタッカーを場の並び順に止めるので、大きい方を止めれば助かる場面で使わないことがある。
- **画面**（client v167）: ボスラッシュの期間ボタンに「旧」、メニューに「WAVE10から5WAVEごとに手札を引き直し」の注記。配布済みアプリには次のアプリ更新で入る（旧アプリは season を送らないので、新版の順位がそのまま出る）。
- **反映の条件**: 全部を同時に（枠だけ先に出すと新しいボスの記録が旧版に混ざる）。十三魔王の公開スイッチが開いた後（11/29 に公開済み）。
- **テスト**: `tests/endless_pool.test.js` / `tests/cpu_flying_defense.test.js` / `tests/endless_season.test.js`。未確認: シートへの実際の書き込み、新しい盤面の難しさ。
- 同じ日に、カードリスト（client/cards.html）のゼラチネ子供のタグに「魔物」を足した（データの subtype に合わせただけ）。

## CPU対戦のCPUのデッキ（2026-11-30、オーナー決定。client v167 に同梱＝次のアプリ更新から）

- **何ができるか**: CPU対戦で、CPUが使うデッキを選べる。全部混ぜ（今まで） / ラブコメ / ファンタジー / クリエイター / 自分のスロットのデッキ（自分のデッキと戦える）。きっかけは掲示板の要望「CPUのデッキに変化がほしい」。
- **画面**（client/index.html・client.js・style.css v170）: CPU対戦ボタンの下に「CPUのデッキ：○○ ▼」。押すと選ぶ画面（`showCpuDeckSelect`）。選んだものは端末に覚える（localStorage `salvado_cpu_deck` = `all` / `lovecome` / `fantasy` / `creator` / `slot:N`）。消したスロットを指している時は全部混ぜに戻る。
- **送り方**: `aiMatch` の `cpuDeck`。テーマは名前、スロットはデッキの中身（`[{id,count}]`）を送る。スロットはこの端末の中にしか無いので、中身ごと送る。
- **サーバー**（server/cpuDeck.js `resolve`）: 無い・`all`・知らない値 → 今までの `AI_DECK`。テーマ → `STARTER_DECKS` の写し。配列 → プレイヤーのデッキと同じ検査（`DeckValidation.validateDeck`。60枚ちょうど・上限・公開前・報酬カードの解除）を通ったものだけ。通らない時は対戦を始めず `error` で「CPUのデッキが使えません: 理由」を返す（黙って全部混ぜに替えない）。全部混ぜ以外の時は、開始時に toast「CPUのデッキ：○○」。
- **効く範囲**: ふつうのCPU対戦（`aiMatch`）だけ。クエスト・ボスラッシュ・無限ボスラッシュ・チュートリアルのCPUは今までどおり（盤面や山札が作り込まれているため）。
- **配布済みの古いアプリ**: `cpuDeck` を送らないので、今までどおり全部混ぜ。サーバーを先に反映しても壊れない。ボタンが出るのは、次のアプリ更新のあとでスイッチ `newUi167` を開けた時（下の節。ブラウザ版も同じ時に出る）。
- **ロビーの「i」の説明（server/lobby_help.json）にはまだ書いていない**: 説明はサーバーから全員に届くので、アプリ更新が行き渡る前に書くと、ボタンの無い人にも出てしまう。行き渡ったら「対戦」の説明に一言足す。
- **決まり**: CPU対戦に時間制限は付けない（掲示板の声「合間に途切れ途切れに遊ぶので、時間制限なしが助かる」。オーナーも同意）。
- **テスト**: `tests/cpu_deck.test.js`（決め方）と、通しの `tests/cpu_deck.e2e.js`（本物のサーバーで、選んだデッキのカードだけをCPUが使うこと・使えないデッキは始まらないこと・CPUが止まらないこと）。

## v167 の新しい画面を出すスイッチ newUi167（2026-11-30、オーナー「ブラウザ版だけ先に出るのは避けて、アプリと同じタイミングで出す」）

- **何を隠しているか**: 今回のアプリ更新（同梱は client v168。スイッチの名前は167のまま）で足した画面のうち、目に見える3つ。CPU対戦の「CPUのデッキ」ボタン、ボスラッシュのランキングの「旧」ボタン（この2つは index.html では `hidden`）、クエストモードの「🛠 トレーニング」ボタン（`showQuestSelect` が `_newUi167` の時だけ足す）。どれもサーバーのスイッチが開くと出る。12/1 に観戦（ロビーの「いま対戦中」の枠 `#lobbyWatch`）も同じスイッチに入れた。観戦だけはサーバー側でも見ていて、閉じている間は一覧を返さず、`spectate` も断る。
- **仕組み**: ロビーの表示設定（`lobby_flags`）の `newUi167`（既定 false）。`/board/lobby` の返事に `newUi167` が入り、lobby.js が `setNewUi167()`（client.js）を呼ぶ。閉じている間は `cpuDeckPayload()` が何も返さないので、CPUのデッキは今までどおり全部混ぜ。
- **開け方**（オーナーの合図があった時だけ）: `POST /api/app/lobby-flags` に `{"newUi167": true}`（`x-admin-token`）。閉じる時は false。すぐ戻せる。ロビーを開いている人には、次の読み込み（数十秒おき・ロビーに戻った時）で反映される。
- **同梱したストア版**: v30（Android versionCode 30 / 1.3.8、iOS 1.3.8 (23)。2026-12-01 作成）。サーバーは 12/1 11:11 に本番へ反映済み（スイッチは閉じたまま）。
- **開ける時期**: v168 を同梱したアプリが両ストアで公開された後。開けると、新しいアプリの人とブラウザ版の人に同時に出る。配布済みの古いアプリ（v165 同梱）はこの値を見ないので、何も変わらない。
- **サーバー側は隠していない**: `aiMatch` の `cpuDeck` は、スイッチに関係なく受け付ける（画面を自作して送れば使えるが、害は無い。CPUが別のデッキを使うだけ）。`/endless-ranking?season=1` も同じ。
- **スイッチに入れていないもの**: ボスラッシュのメニューの注記「WAVE10から5WAVEごとに手札を引き直し」（前からある動きの説明なので、ブラウザ版に先に出ても差がない）。カードリストのゼラチネ子供の「魔物」タグ、ルールページの「先攻・後攻は抽選」も同じ。
- **今後**: 画面に新しい物を足す時は、同じやり方（最初は隠す → サーバーの値で出す）にすると、アプリとブラウザで同時に出せる。役目を終えたスイッチは、次のアプリ更新が行き渡ってから片づける。
- **テスト**: `tests/cpu_deck.test.js` の D1〜D6。

## トレーニングモード（2026-12-01 取り込み。ワーカーパッチ v2、client v168 / style v170 / hamburger_menu v5）
- クエストモード → 🛠トレーニング。自分と相手の場・手札・ゴミ箱・LP・応援を指定して、自分の番から始める。山札は自分のデッキ、相手は既定の山札
- **入口のボタンはスイッチ `newUi167` の中**（上の節）。開くまでは誰の画面にも出ない。サーバーの `trainingMatch` はスイッチを見ない（画面を自作して送れば始められるが、戦績に残らず、置けるのは本人が使えるカードだけ）
- サーバー: `trainingMatch`(server/index.js) → `server/training.js` の cleanSetup で盤面を作り直し、lockedNames で本人が使えないカード(相手側も含む)を断る → `GameState.initTraining`
- 場の1体は `{ id, en: [エンチャントのID] }`(聖剣は勇者だけ・1体20枚まで)。付く能力は `handleEnchantTarget` と同じものを `initTraining` に書いている。**能力が付くエンチャントを新しく作る時は両方直す**
- 相手は `setup.opp`: 'dummy'=`server/DummyPlayer.js`(何もしない・割り込み/ブロック/蘇生もしない) / 'cpu'=AIPlayer
- `room.isTraining` の部屋は、戦績に残さない・質問の時間制限なし・起動時の自動復帰の対象外(やり直しは再読込で始めるため)
- 画面: `client/training.js`。下書き `salvado_training_draft`、保存枠 `salvado_training_slot0〜4`(端末ごと)。やり直し/組み直しは sessionStorage `salvadoTrainingAuto` を置いて再読込
- テスト: `tests/training.test.js`

## 観戦モード（2026-12-01、オーナー「今回のアプリ更新に入れる」）
- **決まり（オーナー）**: 見るだけ。手札は両者とも見せて、その代わり観戦者に届く物を100秒おくらせる（12/1 夜に変更。下の「観戦は100秒おくれ」。それまでは「両者とも伏せる」で、この節の手札まわりの説明は「おくらせない設定・スイッチを閉じた時」の動きとして今も生きている）。対戦している人の名前は明かさないのが基本で、本人が設定「観戦で自分の名前を出す」をオンにした時だけ出す（既定はオフ。大会に出る人にオンにしてもらう）。手前の裏向きの手札は、ふだんの手札と同じ大きさ・枠なし。
- **対象**: 進行中の対人戦すべて（クイックマッチ・掲示板の募集・ルームIDの友だち対戦）。1人用（CPU戦・クエスト・ボスラッシュ・パズル・チュートリアル・トレーニング）は対象外。`Spectate.watchable(room)`。
- **入口**: ロビーの対戦パネルの「いま対戦中」（`/board/lobby` の `live` = `{ count, list:[{ id, a, b, turn, watchers }] }`、新しい順に5件）。`id` は観戦用の合言葉（`room.watchId`）で、部屋のIDは出さない。
- **サーバー**: `server/spectate.js`（対象の判定・名前・一覧）、`GameRoom` の `addWatcher / removeWatcher / _toWatchers / _logNamed / watchNames / pushWatchNames`、`GameState.getStateForSpectator()`、`server/index.js` の `spectate / stopSpectate / specPref`。
  - 観戦者は席を持たない（`socket.roomId` も `seat` も付けない。`socket.watchRoom` だけ）。`handleAction` は席が 0/1 でない接続を無視する。
  - 観戦者に送る盤面は「席0から見た盤面」から手札の中身を抜いたもの（`me.hand=[]`・`me.handCount`・`isMyTurn=false`・`spectator=true`）。席0が手前。
  - 送るもの: stateUpdate / toast / turnScreen / resolveResults / chainDeclare / summonVoice / lifeChange / turnTimer / gameOver と、名前入りのログ（時間切れなど）。**送らないもの: prompt（質問）、peekHand（手札を見る）、対戦のログ（`gs.log`。「NARI:○○→手札」のように手札に加えたカードの名前が入る物があるため。盤面の `logs` も空で渡す）、`toast(..., { secret: true })` の知らせ（出そうとして出せなかった手札のカードの名前が入る物。対戦している2人には今までどおり届く）**。新しい知らせを足す時は、観戦者に見せてよいかを必ず考える。
  - 名前入りのログは `_logNamed(seat, text)` で出す（対戦者には本当の名前、観戦者には呼び名）。`this.names[...]` を直接ログに入れない。
  - 結果確認（ackResolve）は対戦している2人の分だけを待つ。観戦者の操作は何も通らない。
  - 対戦中の人は観戦を始められない（始めると今の対戦を捨てることになるため）。観戦中に別の対戦を始める・切断すると、`detachSocketFromRooms` で観戦から外れる。1つの対戦を同時に見られるのは30人まで。
- **名前を出す設定**: 端末ごと（localStorage `salvado_spec_name`）。接続時の auth `specName` と、変えた時の `specPref` で届く。席に着いた時に `room.showName[seat]` に写す。ゲスト等の既定の名前は、出す設定でも呼び名のまま。配布済みの古いアプリは送らない＝出さない。
- **画面**: `client/spectate.js`（一覧・設定・観戦中の表示）。`client.js` 側は `window._isSpectator` を見て、操作を送らない（`socket.emit` の入口で `action` を捨てる）・名前の出し方・番の表示・結果画面を切り替える。`render()` の最後に `Spectate.afterRender` が手札を裏向きにして操作ボタンを消す。手札1枚の大きさは、本物のカードを1枚試しに描いて測る。裏面の絵は `img/board_f/hand_back.png`（65×96 と小さいので引き伸ばしている。大きい絵に差し替えるとくっきりする）。
- **スイッチ**: `newUi167`（上の節）。閉じている間は、一覧を返さず、`spectate` も断る。
- **テスト**: `tests/spectate.test.js`（S1〜S33）、通し `tests/spectate.e2e.js`（14項目。`BOARD_ADMIN_TOKEN=testadmin` でサーバーを立てる）。
- **まだ無いもの**: 対戦している本人に「見られている人数」を出す表示、観戦を断る設定、リプレイ。

### 観戦は100秒おくれ・両者の手札を見せる（2026-12-01 夜、オーナー「お互い手札がわかってた方が観戦する人は面白い。初心者にも優しい。100秒ぐらい遅延でいい、まずは」）
- **決まり**: 観戦者には、対戦の中身がぜんぶ 100 秒おくれで届く。その代わり両者の手札が表向きで見える。対象は観戦できる対戦すべて（本人の同意は取らない。オーナー判断）。
- **知っておくこと（ホタルがオーナーに伝えた弱点。オーナーは承知の上で決めた）**: おくれで隠せるのは「今引いたカード」だけ。何ターンも手札に持っているカード（動画削除など）は、100秒後もまだ手札にあるので、観戦している人には分かる。対戦している本人も、別の端末からなら自分の対戦を観戦できる（対戦中の接続は断るが、接続ごとの判定）。苦情が出たら、下のスイッチで手札だけすぐ閉じられる。
- **おくらせ方**（`server/GameRoom.js` の `_toWatchers`）: 観戦者に送る物は全部ここを通る。おくらせる設定の時は、その場では送らず、中身を JSON の文字にして写し（`_watchPush`。後で盤面が変わっても写した時のまま）、`_watchQ` に「流す時刻つき」で並べる。時刻が来たら `_watchFlush` が写した順に流す。観戦者がいなくても写す（後から見始めた人に 100 秒前の盤面から見せるため。1人用の対戦は写さない）。
  - すぐ送る物（`{ now: true }`）: 見ている人の数 `watchInfo`、名前の出し方の変更 `specNames`（伏せ直した時にすぐ効くように）。対戦の中身は絶対にすぐ送らない。
  - 途中から見始めた人には、今の盤面ではなく「観戦者に見えている所」（最後に流した盤面 `_watchState`）を送る。まだ何も流れていない対戦（始まって100秒たっていない）は、`watchWait { sec, delay }` で「あと何秒で映るか」だけ知らせる。**`addWatcher` で今の盤面（`game.getStateForSpectator`）を送ってよいのは、おくらせない設定の時だけ。**
  - 途中から見始めた人には、残り時間（turnTimer）を送らない（次の番の始まりから出る。観戦者には「止まった・動いた」を流していないので、途中からだと正しい残りを出せない）。
  - 配った直後の盤面は `start()` が1回写す（最初の操作まで盤面の知らせが出ないので、これが無いと最初に何も映らない）。
  - 本当の決着の後も、観戦者には 100 秒ぶん続きがある。その間は、一覧にも載せたまま（すぐ消すと、終わった事が先に分かる）・切れて見直す人も入れる（`Spectate.joinable`＝進行中、または `watchTail`＝終わっていて `_watchQ` に残りがある）。結果 `gameOver` も 100 秒後。
  - その間は部屋も消さない（`server/index.js` の、人が抜けた時の3か所と定期掃除で `Spectate.watchTail(room)` を見る。流し終えたら次の定期掃除＝60秒おきが消す）。**`/debug` の一覧に、終わった・人が0の部屋が最長で3分ほど残って見えるのは、これ。**
  - 待たせる量の上限: 1500 個または 8MB（`Spectate.QUEUE_MAX / QUEUE_MAX_BYTES`）。超えたら古い物から捨てる（早く流すことはしない。結果は捨てない）。
- **手札**: `GameState.getStateForSpectator(open)`。`open=true` の時だけ `me.hand`（席0）と `opp.hand`（席1）を入れ、`openHands=true` を付ける。`open` にするのは、おくれが 30 秒以上の時だけ（`GameRoom._watchOpen`、`Spectate.OPEN_MIN_MS`）。**おくれ無し・短いおくれで手札を流す道を作らないこと。**対戦のログ・手札の名前が入る知らせ（secret）・質問・peekHand は、手札を見せていても今までどおり送らない。
- **設定**:
  - おくれの長さ: 環境変数 `WATCH_DELAY_MS`（既定 100000。0 や数字でない値＝おくらせない＋手札は伏せる＝12/1 朝までの動き。上限10分）。部屋ごとに、最初に使った時の値で固定。変えるには本番の環境変数を変えて再起動。
  - 手札を見せるか: ロビーのスイッチ `watchHands`（既定 true）。`POST /api/app/lobby-flags {"watchHands": false}` で、その時から手札を抜いて流す（もう写してあった分も、流す時に抜く。`Spectate.stripHands`）。アプリの更新も再起動も要らない。メモリの値を変えるのは2か所だけ: 管理用の変更（`Spectate.setHandsOn`。検証と保存が済んでから）と、起動時の読み出し（`Spectate.initHandsOn`。まだ誰も値を決めていない時だけ入る。読めるまでは閉じたままで、失敗したら5秒おきに読み直す。読むのは `Settings.getStrict`＝読めなかったら例外になる読み方。ふつうの `Settings.get / Lobby.getFlags` は読めないと既定値＝「見せる」を返すので、ここでは使わない）。管理用の設定変更（`POST /api/app/lobby-flags`）は、1つずつ順番に行い（`_lobbyFlagsQueue`。2つ重なると、先に読んだ古い値で上書きする）、元の設定も `Settings.getStrict` で読む（読めなければ何も保存せず 500。既定値を元に保存すると、ほかの項目を変えただけで閉じたスイッチが開く）。**ロビーの取得や観戦の開始のたびに設定を読んで入れ直さないこと**（読んでいる最中に管理者が閉じると、古い「開」で上書きされる。Codex 指摘）。サーバーが2台以上になったら、この持ち方は作り直す。
- **画面**（`client/spectate.js`・`client/opp_hand_display.js`）: 盤面に `openHands` が付いている時だけ表向きにする（付いていなければ今までどおり裏向き＝スイッチを閉じた時もアプリはそのまま動く）。
  - 手前（席0）の手札は `render()` が描いた表向きのまま。触ると説明が出るだけ（操作は送られない）。
  - 奥（席1）の手札は、上の小さい裏面の列（`#oppHandCards`）に絵を表向きで並べる（`window._specOppHand` → `OppHandDisplay.update()`）。列をタップすると、上のバーの下に大きく開く（`#specOppPanel`、`Spectate.toggleOppHand`。開いたままにするかは端末に覚える＝localStorage `salvado_spec_opp`）。
  - まだ映っていない間は「まもなく映ります　あと N 秒」（`#specWait`）。観戦中の札に「100秒おくれ」。ロビーの「いま対戦中」の説明は、一覧の `delay / open` で変わる（手札も見える・100秒おくれ／見るだけ・100秒おくれ／見るだけ・手札は見えません）。
- **名前入りのログ**（`_logNamed`）: おくらせる時は席と文だけ写し（`logNamed`）、名前は流す時の設定で入れる（写した後に名前を伏せ直した人の名前が、後から流れるログに出ないように）。一覧の「Nターン目」も、観戦者に見えている所のターン（`room._watchTurn`）。
- **テスト**: `tests/spectate_delay.test.js`（D1〜D30・C1〜C7。にせの時計 `Spectate._setClock` と `_watchFlush` で進める）。`tests/spectate.test.js` は先頭で `WATCH_DELAY_MS=0` にして「おくらせない設定」の決まりを見ている。通し `tests/spectate.e2e.js` も `WATCH_DELAY_MS=0` でサーバーを立てて回す。
- **入れた版**: client v172（アプリ同梱）。サーバーだけ先に出しても、古い画面（v171 以前の観戦画面はまだ誰にも配っていない）で困る人はいない。

## 出せなかった手札のカードの知らせは本人にだけ（2026-12-01、オーナー「直して」）
- 動画復元（ゴミ箱に出せるキャラがいない）・かわうそかわいそう（場にかわうそがいない）・同名制限（手札から出す時／青春詭弁で選んだ時）は、出せずにカードが手札に残る。以前はその知らせ（カード名入り）が相手の画面にも出て、手札が分かってしまっていた。
- `GameState.toast(msg, type, cardId, { only: 席 })` で、その席の人にだけ届ける（`GameRoom` の toast の受け口が見る。相手にも観戦者にも送らない）。同じ場面のログからもカード名を抜いた（ログは画面に出していないが、相手の端末には届くため）。
- **手札・山札に残るカードの名前が入る知らせやログを新しく足す時は、`only` を付ける。** 場・ゴミ箱・視聴者にあるカードの名前は、相手も見えるので今までどおりでよい。
- まだ残っている物: 山札から手札に加えた時のログ（「NARI:○○→手札」など）は、相手の端末にも届く（画面には出していない。観戦者には送っていない）。サーチしたカードを相手に見せるかどうかはルールの話なので、変える時はオーナーに確認する。
- テスト: `tests/spectate.test.js` の S32・S33、`tests/grave_play.test.js`、`tests/kawauso.test.js`。

## 「傷つくあなたが好き」の2枚と入手クエスト quest_11（2026-12-01、まっきーにさんのパッチ。client v169。声と文の直しは v171）
- オーナー(12/1):「メンバー限定のカード。いつ出すかはまだ分からない。とりあえず用意だけ」。公開スイッチ `ousatsu` は閉じたまま
- 追加: `steil`(勇者 ステイル。能力なし) / `atria`(鏖殺公 アトリア)。公開グループ `ousatsu`、`acquire:'quest'`、`copies` 無し、2枚まで(レア)
- アトリアの回復 `activated_atria_heal`: 応援1は対象を選んだ時に払う(`atria_heal_target`)。「やめる」は何も払わない。レイチェンは先に払うので、まねしない
- アトリアの蘇生: `sweepDeadCreatures` の `regen_confirm` に `source:'atria'`(応援3)。並びはミーコの後・レナの前。自分には使えない
- アトリアの攻撃+100: `_resolveCombatDamage` で主人公が受けた回数を数え、**全部計算した後に** `counters` へ足す(永続。場を離れると消える)。0ダメージ・木の精は数えない
- `initQuest` で聖剣付きのキャラを場に置いた時も、俊足・油断しない・破壊能力が付くようにした(quest_11 では使っていない)
- CPU(アトリアが場にいる時だけ): エンチャントを真っ先に主人公(ステイル優先)へ(`atriaHero`/`atriaEnchantIdx`)、蘇生の応援3を残す、エンチャントとミーコを応援に置かない。VALUABLE / REMOVE_PRIORITY に2枚を追加(=相手が出したら除去の対象にする。死神少女のCPUの判断式は変えていない)
- quest_11「傷つくあなたが好き」★4: LP1000同士・応援4同士。敵の場=ステイル・アトリア、手札=聖剣・ミーコ・レイチェン・健康的な生活+山札3枚。CPU同士の勝率は 3〜8%(水素水・ダイスケ入りで 10〜13%)。quest_05 が同じ測り方で 3〜5%
- 公開すると、無限ボスラッシュの敵の山札に2枚が1枚ずつ入る(ボスの枠には入れていない)
- 公開: `POST /api/app/newcards {"groups":{"ousatsu":true}}`。予告は `server/lobby_teaser.json` の ousatsu。テスト `tests/ousatsu.test.js`
- 絵（2026-12-01 オーナー確定「絵はこれでいいね」）: `client/img/steil.jpg`＝清書29ページ1コマ目（背景＋主人公のレイヤーだけ）、`client/img/atria.jpg`＝清書15ページ1コマ目（背景＋ヒロインのレイヤーだけ。差し込みの小さいコマは外した）。元は Drive「2026-05-16 傷つくあなたが好き」の 清書/清書ＰＳＤ（29.psd・15.psd）。コマごとに「背景・主人公・ヒロイン」のレイヤーが分かれていて、フキダシは別のグループなので、人物だけ選んで重ねられる。大きさは 790×519（ほかのカードと同じ）。カード名の画像は `tools/cardname/gen.js` で作った
- 声（2026-12-01 オーナーが候補から選んだ。client v171。声はアプリに同梱する作りなので、変える時はアプリの更新が要る）:
  - ステイルの登場 `img/steil_voice.mp3`「僕は勇者ステイル！ お前を倒す者の名だ！」（頭の息を外して切り直した）
  - ステイルが聖剣を付けた瞬間・聖剣で破壊した時 `img/steil_holy_sword_voice.mp3`「いくぞ、魔王！」。オーナーの指示は「聖剣つけた時」。付けた瞬間は `swordAttachVoice`（盤面が届くたびに、前の盤面より聖剣が増えたステイルを探す。最初の盤面・入り直し・観戦の途中参加・聖剣つきで現れた時は鳴らさない。対象は `HOLY_SWORD_ATTACH_VOICE_IDS`）。破壊の時は、ほかの勇者と同じ `HOLY_SWORD_VOICES` に入れた（**ホタルの判断**。付けた時だけでよいと言われたら `HOLY_SWORD_VOICES` から steil を外す＝登場の声で代用になる）
  - アトリアの登場 `img/atria_voice.mp3`「素晴らしい。回復します」／【応援1】の回復 `img/atria_heal_voice.mp3`「回復します」／【応援3】の蘇生 `img/atria_regen_voice.mp3`「いくど倒れようとも立ち上がるあなた様は美しい」。見分けは `abilityVoiceFor` の atria の枝（回復=サーバーの印 `abilityId:'atria_heal'`、蘇生=知らせの文「アトリア → 名前 蘇生」）。**サーバーの知らせの文を変える時は、ここも直す**（tests/ousatsu.test.js の V9・V10 が見ている）
  - 蘇生の声は4.8秒、ステイルの登場は4.4秒と長め。演出（約2秒）より長いので、すぐ次に別の声が鳴る場面では途中で切り替わる（`playVoice` は前の声を止める作り）
  - 元の音は Drive「2026-05-16 傷つくあなたが好き」の収録 mp3。切った位置は手元の控え（切り直す時は、文字起こしで位置を出して、音量の移り変わりで息を避ける。ステイルの登場は「僕は」の直前0.3秒に息がある）
- アトリアの文（2026-12-01 オーナー「効果テキスト少しおかしくない？」→ ホタルが2か所を直した。**どこを指していたかは未確認**）: 「自分の場の他の投稿キャラが破壊される時、【応援3】でそのキャラを蘇生できる」→「このカード以外の自分の投稿キャラが破壊される時、【応援3】を支払って、そのキャラを蘇生できる」、「このカードの攻撃を永続的に+100する」→「このカードの攻撃を+100する(このカードが場にいる間ずっと)」（場を離れると消えるので）。短い文（cards.js の text・デッキ編集の一覧）も合わせた
- 公開前のカードを隠す所（12/1 に足した。今後の新カードにも効く）: ①掲示板の「カードを添付」の一覧と、添付つきの投稿（`client/board.js` の `cards()`・`server/board.js`。配布済みアプリ向けには `shared/cards.js` の `hideUnreleasedInBoardPicker` が描かれた一覧から外す） ②公開前のカードが入ったデッキの対戦は観戦できない（`Spectate.watchable`）

## メンバーシップ限定コンテンツ（2026-12-01 実装。client v170）
- オーナー(12/1):「メンバーシップ限定カードも新カードと同時に出す。絵はまだ出来ていない」→ 公開グループはステイル・アトリアと同じ `ousatsu`。**入手はステイル・アトリアと同じ quest_11 の報酬**（`acquire:'quest'`。2026-12-02 オーナー「アトリアとかと一緒でOK」。client v174。12/1 の時点は「公開と同時にだれでも使える」で作っていた）。報酬の一覧は `shared/quests.js` の quest_11 と `client/client.js` の QUESTS（アプリ同梱。報酬の文は「新カード3枚」）の両方にある。
- 仕様の元: まっきーにさんの説明書（Downloads/メンバーシップ限定コンテンツ_ワーカー用.zip）＋オーナーの裁定（11/26・11/28）。サポート・規約・コスト2・2枚まで・自分の番でスタックが空の時だけ（`speed:'sorcery'`）。
- **動き**: 手札のこのカードを使う → スタックに積まず、すぐ `membership_pick`（使うカードを選ぶ画面）。選んだ時に、このカードの応援2を払ってゴミ箱へ送り、選んだカードを `playCard(p, idx, true)` でふつうに使う（応援・追加のLP・まっきーにの払い方・対象選びは、ふだんと同じ処理に乗る）。キャンセル・一覧に無い番号は、何も払わず手札に残る。
- **「打ち消されず、割り込まれない」**: `gs._noChain = true` の間、`_canChainRespond` が常に false（割り込みのサポート・起動能力・打ち消しの確認が、だれにも出ない）。印は `_clearNoChainIfIdle()` が外す＝質問なし・スタック空・解決の確認待ちなし、になった時。盤面を配る時（`broadcastState`）と、新しい操作の入口（playCard・activateAbility・startCombat・confirmAttack・placeMana・startTurn・endTurn）の両方で確かめる。**外し忘れると、その後の全部に割り込めなくなる**ので、入口を足す時はここも足す。
- **一覧の絞り方**（`_membershipCandidates`）: 応援が「2＋コスト」に足りない（まっきーにはクリエイター2枚でも可）／LP不足（99割=900・山岩ヤシロ=500）／空振り（動画削除・かわうそのいないかわうそかわいそ・出せるキャラのいない動画復元・付け先の無いエンチャント・対象のいない対象つきサポート＝`_supportHasTarget`）／同名制限のキャラ／このカード自身、は出さない。新しく「条件が合わないと空振りするカード」を作ったら、ここにも足す。
- 一覧から外すのは「使えない・対象がいなくて何も起きない」カードまで。山札が空の時のドロー系（おゆち・NARI・ごも・坂街透など）や、場にキャラがいない時の全体効果（インプレッション制限・閑話休題など）は、ふつうに使う時と同じく選べる（2026-12-01 Codex から外す提案があったが、効果が薄いだけで止まらないので入れていない。変えるならオーナーに確認）。
- 選んだカードの対象選びを途中でやめた時（エンチャントの付け先でキャンセル等）は、このカードは使った扱いのまま（応援2とこのカードは戻らない）。
- CPU は使わない（`CONDITIONAL_SUPPORT` に入れた。聞かれたらやめる）。既定の山札にも入らない（`copies` なし）。自分のスロットのデッキをCPUに使わせた時・無限ボスラッシュの山札に入った時は、応援に置くだけ。
- 絵・声はまだ無い。絵ができたら `shared/cards.js` の `art` に本番の絶対URL（`https://game.sarubedo.jp/img/membership.jpg`）を書き、画像を `client/img/membership.jpg` に置いて本番へ送れば、アプリを更新しなくても出る（カード一覧ページも同じ場所から読む。無い間は絵の所が空く）。カード名の画像は同梱済み。
- ロビーの予告パネル（`server/lobby_teaser.json` の ousatsu）は、ステイルとアトリアの2枚のまま。絵ができたら3枚にする。
- テスト: `tests/membership.test.js`（M1〜M23）。
- 観戦: 見ている最中に公開スイッチを閉じ直した時、公開前のカードが入った対戦は観戦を終わらせる（`GameRoom._toWatchers` → `Spectate.hasUnreleased`。`tests/spectate.test.js` S37）。
