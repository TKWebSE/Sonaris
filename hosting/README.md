# 本人限定ホストの検証手順

Route Insight の Cloudflare Workers + Access 方式を想定。設定は初期状態で配信先なし。自動デプロイ、公開プレビュー、workers.dev、データ用APIは無効。無料枠が利用可能か、カード登録や課金が不要かを管理画面で確認できない場合は中止する。

1. リポジトリ直下で `npm ci --prefix hosting --ignore-scripts`、`node --test hosting/access.test.mjs`、`node hosting/build.mjs`。生成先は hosting/dist。許可した画面資材だけをコピーし、旧出力は別ディレクトリに退避する。配信は専用の新しいHTTPSホストだけ。過去のService Workerがあるドメインを流用しない。
2. 独立レビューと対象headのCI合格後、先にAccessで専用ホスト全パスに本人のメールアドレス1件だけを許可する。Everyone、ドメイン全体、Bypass、別経路を許可しない。TEAM はチーム名、AUD はAccessアプリのAudience、OWNER は許可したメール、HOST は専用ホスト名。管理側のWorker設定にのみ保存し、ログやGitには書かない。
3. まずアプリ資材を置かずに拒否を検証。未認証・別アカウントはルート、index.html、src/main.js、manifest.webmanifest、sw.js、アイコンの全てでログイン要求か拒否。本人のみ通ることを確認。署名・発行元・Audience・期限・本人照合が通らなければWorkerも拒否する。認証後の画面資材はno-storeで、ホスト版はオフライン起動を提供しない。端末内の保存領域や開いたままの画面はAccessでは保護できない。共有端末は避ける。
4. 検証と本番適用の承認後のみ専用ホストに接続し、同じ拒否試験を繰り返す。PCを切り、スマホで本人ログインして起動、ホーム画面追加、合成MP3の端末別保存を確認。DeployDockには確認済みの固定HTTPSリンクだけを登録する。URLに認証情報を含めない。別オリジンへのライブラリ移行やPC音源の転送は行わない。
