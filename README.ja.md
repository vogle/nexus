# Nexus

[English](README.md) · [한국어](README.ko.md) · 日本語

Claude Code で使うハブスキルとワークフローパックです。Codex への対応は実験的です。各パックは一種類の作業を、明示的な承認を挟む短いステージの流れに分け、範囲の狭い作業は専任のエージェントに任せます。

Nexus は Claude Code で開発し、確認しています。Codex 対応は実験的です。スキルは Codex で読み込まれますが、動作しない部分がいくつかあり、1.0.0 より後に追加した機能は Codex で試していません。詳しくは [Codex 対応（実験的）](#codex-対応実験的) を参照してください。

## パック

| パック | コマンド | 内容 |
| --- | --- | --- |
| `core` | `/nexus` | すべてのパックが共有する設定（目的、言語、保護パス）、インストール済みのパック、次に実行すること |
| `dev` | `/nexus:dev` | コード変更：setup、plan、spec、build、review、finish |
| `arch` | `/nexus:arch` | RFP から要件一覧、設計書、トレーサビリティ表を作り、DOCX と Excel に書き出す |
| `qa` | `/nexus:qa` | 作成済みの Web アプリのブラウザーテスト：SPEC やトレーサビリティ表から計画を作り、実際のブラウザーで実行してスクリーンショットを証拠に残し、報告書をレビューする |
| `idea` | `/nexus:idea` | 作る前のアイデアの検討とリサーチ：ユーザーが確認した前提、レッドチーム、未解決の質問ごとの出典付きの根拠を経て、`arch` が入力にできるアイデアブリーフで終わる |
| `ui` | `/nexus:ui` | AI が作った感じのしない画面デザイン：互いに違う HTML のスケッチ 3 つ、選んだスケッチをバージョン履歴つきで少しずつ磨くこと、ユーザーが承認する `DESIGN.md`、そのトークンで作る最初の画面、スクリーンショットと決定論的なリントと独立したレビュアーによるレビュー |
| `task` | `/nexus:task` | GitHub の Issue を並列の worktree セッションで進める：Issue をタスクの記録として取り込むか、`push` であなたの言葉を新しい Issue として登録し（全文を先に見せます）、選んだタスクごとに専用の git worktree でバックグラウンドの Claude Code セッションを 1 つ起動し（各セッションは通常の `dev` の流れに従い、承認は自分で行うか、`autonomous` を選べば事前に渡す）、あなたの対応が要るものをまとめたボードを表示し、動いているセッションが何をしているかを一目で見せ（`watch`：ターミナルへの読み取り専用の要約行が既定で、tmux と Rex ではセッションごとにペインを 1 つ）、状態とプルリクエストのリンクを Issue に書き戻す |
| `image` | `/nexus:image` | 外部エンジンで画像を作り、プロジェクトに取り込む：Codex の組み込み画像ツール（既定、キー不要）、OpenAI Images API、Gemini API、Antigravity CLI（`agy`、git の外の個人ファイルで規約上のリスクを確認したときだけ実行）を使い、画像をファイルを上書きせずに（`-v2`、`-v3`）`assets/generated` に保存し、プロンプト・エンジン・モデル・時刻を記録した JSON を横に残し、結果を自分で確認し、有料の API エンジンは枚数とエンジンを示して同意を得てから実行する |

Codex では `/nexus`、`/nexus:dev`、`/nexus:arch`、`/nexus:qa`、`/nexus:idea`、`/nexus:ui`、`/nexus:task`、`/nexus:image` の代わりに `$nexus`、`$nexus:dev`、`$nexus:arch`、`$nexus:qa`、`$nexus:idea`、`$nexus:ui`、`$nexus:task`、`$nexus:image` と入力します。

## インストール

ツールごとにインストール方法は一つだけにしてください。同じツールに二つの方法でインストールすると、すべてのスキルが二重に読み込まれます。その場合は `/nexus status` が警告します。Claude Code は `.agents/skills/` も読むことがあるため、Claude Code プラグインと Codex 用のスキルフォルダーを組み合わせないでください。両方のツールを使う場合は、二つのプラグインを使うか、両方ともスキルフォルダーでインストールしてください。

| ツール | コマンド |
| --- | --- |
| Claude Code（プラグイン） | `/plugin marketplace add vogle/nexus` の後に `/plugin install nexus@vogle`。シェルからは `claude plugin install nexus@vogle --scope project` |
| Codex（プラグイン） | `codex plugin marketplace add vogle/nexus` の後に `codex plugin add nexus@vogle` |
| どちらでも（スキルフォルダー） | `npx skills add vogle/nexus --skill nexus nexus:dev nexus:arch nexus:qa nexus:idea nexus:ui nexus:task -a claude-code -a codex` |

- スキルフォルダーで `image` パックを追加するには、`--skill` の後に `nexus:image` を書きます。例：`npx skills add vogle/nexus --skill nexus nexus:image -a claude-code -a codex`。2 つのプラグインには含まれています。
- Claude Code プラグインが有効な間は、すべての応答に Nexus 出力スタイル（`nexus:Nexus`）が適用され、ユーザーが選んだスタイルより優先されます。インストールまたは更新した後は Claude Code を再起動してください。特定のプロジェクトで自分のスタイルを使いたい場合は、そのプロジェクトで自分だけプラグインを無効にします：`claude plugin disable nexus@vogle --scope local`（`--scope project` にするとリポジトリを使う全員に対して無効になります）。
- Claude Code プラグインにはすべてのパックのエージェント（dev エージェント、`arch-reviewer`、`qa-reviewer`、`idea-researcher`、`idea-reviewer`、`ui-reviewer`）が含まれています。スキルフォルダーでインストールした場合は、各パックの setup（`/nexus:dev setup`、`/nexus:arch setup`、`/nexus:qa setup`、`/nexus:idea setup`、`/nexus:ui setup`）が承認を得てからエージェントをプロジェクトにコピーします。Codex は信頼済みのプロジェクトでのみ `.codex/agents/` を読みます。Codex プラグインでも setup が同じ処理をする想定ですが、その経路はまだ試していません。
- Codex はプラグインのスキル名にプラグイン名をもう一度付けて表示します（`nexus:nexus:dev`）。実行するときは `$nexus:dev` と入力してください。
- `codex plugin add` はすべてのプロジェクトを対象にインストールします。信頼済みのプロジェクト一つだけで無効にするには、そのプロジェクトの `.codex/config.toml` に次を追加します。

  ```toml
  [plugins."nexus@vogle"]
  enabled = false
  ```

## Codex 対応（実験的）

確認したこと：

- 2026-12-11 に Codex CLI 0.175 で、`nexus` と `dev` のスキルが認識されました。2026-12-12 には `$nexus:dev` で `dev` スキルが実行されました。
- 同じ確認で、`.codex/agents/` の `dev-researcher` エージェントファイルがサブエージェントとして実行されました。Codex は信頼済みのプロジェクトでのみこのフォルダーを読みます。
- 2026-12-28 に Codex CLI 0.180.0 へプラグインが警告なしでインストールされました（スキル 8 個とガードフック）。そこでは何も実行していません。

Codex で動作しないもの：

- ファイルを編集する前の確認はありません。ガードフックは、`/hooks` で信頼した後に git コマンドを拒否するだけの想定です。
- エージェントの進行表示、ステータス行、出力スタイルはありません。
- `allowed-tools` は無視されるため、パックのスクリプトは事前に許可されません。
- 読み取り専用のエージェントは強制されません。
- プラグインにエージェントを含められないため、各パックの setup がプロジェクトにコピーする作りになっています。
- `/nexus:task run` と `watch` は Claude Code のセッションだけを起動し、読み取ります。Codex のセッションは起動できません。

試していないもの：

- Codex プラグインでの setup の実行。
- エージェントファイルのモデルと effort が適用されるかどうか。
- `dev` の変更 1 件を plan から finish まで進める全体の流れ。
- ほかのパックの実行と、`task` の `push` など 1.0.0 より後に追加した機能の実行。

新しい機能は Claude Code 向けにのみ開発し、テストします。Codex 対応は 2027 年 1 月末に見直します。使われている様子がなければ、その後のメジャーバージョンで削除します。Codex で Nexus を使っている場合は Issue を作成してください。

Claude Code の中から Codex CLI を使う機能（image パックの `codex` エンジン、別のツールによるレビュー）はこれとは別で、そのまま残ります。

## クイックスタート

```
/nexus setup                         # 共有設定と、選んだパックの設定：.nexus/*.yaml
/nexus:dev plan add payment retries  # 変更を始める
/nexus:arch intake                   # RFP を要件一覧にまとめる
/nexus:qa plan checkout-smoke        # 作成済みの Web アプリのブラウザーテスト計画
/nexus:idea review <idea>            # アイデアを検討する。先に前提を確認してもらう
/nexus:idea research <id>            # ブリーフの未解決の質問ごとに出典を探す
/nexus:ui direction <id>             # ブリーフ、スケッチ 3 つ、選んだ案を磨く、承認する DESIGN.md
/nexus:task pull 12 15               # GitHub の Issue をタスクの記録として取り込む
/nexus:task push <内容>              # 新しい GitHub の Issue を登録。全文を確認して承認してから投稿
/nexus:task run                      # タスクごとに専用の worktree でバックグラウンドセッションを 1 つ起動
                                     # run.approvals が attended（既定）なら計画とコミットの承認はセッションごとに自分で行う（claude attach <id>）、autonomous（.nexus/.local/task.yaml で設定）ならプルリクエストまで進み、レビューはプルリクエストで行う
/nexus:task watch [12 15]            # 動いているセッションの様子を一目で：要約行（既定、読み取り専用）、または tmux・Rex のセッションごとのペイン、閉じるのは /nexus:task watch close
/nexus:image make <内容>             # Codex（既定）で画像を作る。有料の API エンジンは先に確認
/nexus report                        # vogle/nexus にバグ報告や機能要望を投稿する。文面は先に自分で確認する
```

`/nexus setup` を 1 回実行すれば、共有設定とパックの設定をまとめて行えます。インストール済みの各パックに setup が必要かを表示し、どれを設定するかを尋ねてから、1 回のプレビューと 1 回の承認でファイルを書き込みます。エージェントのコピーなど、その後の手順は別に確認します。`task` は setup が必須、`dev` は推奨で、ほかのパックは setup なしでも動きます。`/nexus setup dev qa` のようにパックを指定でき、各パックの setup（`/nexus:dev setup` など）も引き続き単独で使えます。パックを新しくインストールしたとき、または前回の確認時点で設定ファイルがあったパックのテンプレートに設定項目が増えたときは、次の `/nexus setup` か、パックのコマンドで最初にステージを実行するときに 1 回だけ知らせます。

`/nexus:dev` を何も付けずに実行すると、次のステージを選べます。

## dev ワークフロー

`plan` はまずすべての変更の規模を決め、その規模に必要なステージだけを実行します。

| 規模 | 目安 | ステージ |
| --- | --- | --- |
| trivial | ファイル 1 つ、数行 | build → finish |
| small | ファイル 1 つまたは関数 1 つ | plan（短く） → build → review → finish |
| standard | ファイル 2〜5 つ、または実質的な設計判断が一つ | plan → build → review → finish |
| large | 多数のファイル、新しい依存関係、公開 API、または未解決の問いが複数 | plan → spec → build → review → finish |

セキュリティや公開 API に関わる変更は最低でも standard です。データの削除や、権限、デプロイ設定、決済を変える変更は large です。

standard と large の変更は二回止まって承認を求めます。コードを書く前に plan（または SPEC）を、そしてコミットを承認してもらいます。small の変更は plan を示した後、異論がなければ続け、trivial の変更はそのまま build に進みます。すべてのコミットは承認を待ち、push と pull request は常に別途確認します。`.nexus/dev.yaml` に `approvals.plan: auto` を設定すると、standard の plan に人が判断すべきこと（未解決の質問、新しい依存、保護パスやチェック設定ファイル、セキュリティや公開 API の変更）がない場合、待たずに build に進みます。large の変更は従来どおり SPEC の承認で止まります。

範囲の狭い作業はエージェントが担い、`/nexus:dev` を実行したセッションが順序、承認、判定を受け持ちます。

| エージェント | 役割 | 書き込むもの |
| --- | --- | --- |
| `researcher` | 一つの事実の問いに、コードや公式ドキュメントを根拠に、出典付きで答えます | なし |
| `slicer` | 承認済みの plan や SPEC を slice に分けます。slice 一つは一つの振る舞いとそのテスト、コードです | なし |
| `builder` | slice を一つ、テストから先に作り、そのチェックを実行します | その slice のファイル |
| `documenter` | ドキュメントと SPEC の結果を変更内容に合わせます | 指定されたドキュメント |
| `reviewer` | 自分が書いていない変更をレビューし、指摘に等級を付けます | なし |
| `finisher` | コミットメッセージと pull request の本文の下書きを作ります | なし |

## 設定

| ファイル | 作成元 | 内容 |
| --- | --- | --- |
| `.nexus/project.yaml` | `/nexus setup` | 目的、言語、保護パス |
| `.nexus/dev.yaml` | `/nexus:dev setup` または `/nexus setup` | テストとリントのコマンド、git とコミットのルール、エージェントのモデル |

両方のファイルをコミットしてください。setup は書き込む前に、新しいファイルは全体を、既存のファイルは diff を表示します。

## 知っておくこと

| 何 | 内容 | 詳細 |
| --- | --- | --- |
| ガードフック | プラグインでのみ動作します。Claude が保護パスやチェック設定(`.nexus/*.yaml`、CI、git フック、リントとテストの設定)を編集する前に Claude Code が確認します。フックを飛ばす git コマンド(`--no-verify`)と強制 push は拒否されます。必要なときは `! <コマンド>` かターミナルで自分で実行してください。Codex では、`/hooks` でフックを信頼したあと、git コマンドの拒否だけが動作する想定です。 | [guard.md](skills/nexus/references/guard.md) |
| エージェントの進行表示 | Claude Code プラグインでのみ、2.1.287 以降で動作します(サブエージェントごとの行は 2.1.326 以降)。サブエージェントの各行に名前、モデル、effort、経過時間、トークン、状態、現在の作業を表示し、トークンが 3 分間変わらないと `⚠️` を付けます(長いテスト中にも出ます)。入力欄の上には 2 行を表示します。1 行は Nexus のステージと待っている作業(Nexus のステータスラインを入れたプロジェクトでは隠します)、もう 1 行は実行中のエージェントで、ステージがなくても出ます。どちらもなければ行は出ません。実行中のエージェントの行は 2.1.358 で確認しており、古い Claude Code では出ないことがあります。`[-]` か `ctrl+x ctrl+a` でたたみ、`ctrl+x ctrl+a` で再び開きます。`/config` で `agent_rows`、`stage_line`、`agent_line` をオフにできます。サンドボックスなしでユーザーの権限で動きますが、ファイルとエージェント一覧を読んで描画するだけです。 | [register.tsx](hooks/progress/register.tsx) |
| `.nexus/.local/` | セッションの状態とビルドの実行記録が入り、中断したビルドを再開できます。git では自分自身を除外するので、コミットしないでください。 | [run-record.md](skills/nexus-dev/references/run-record.md) |
| 別のツールでレビュー | 既定ではオフです。`.nexus/dev.yaml` で `review.other_host` を `true` にすると、サブエージェントを使えないときに別のツールの CLI(PATH 上の `codex` か `claude`)でレビューし、レビュアーが読むファイルは保護ファイルも含めてそのツールのサービスに送られます。 | [review.md](skills/nexus-dev/workflows/review.md) |
| 文章ルール | `skills/nexus/references/writing/` に韓国語・日本語・英語の文章ルールがあります。文書とコミット文を書くエージェントは `prose-check` を実行し、`hard` の指摘を直します。 | [writing/](skills/nexus/references/writing/) |
| Node 22.18 以上 | チェックスクリプト(`prose-check`、`trace-check`、`report-check`、`brief-check`、`design-check`、`aside-evidence`、`agent-check`、`setup-check`)は Node が直接実行する TypeScript ファイル(`.mts`)なので、Node 22.18 以上が必要です(22.18 と 23.6 から type stripping が既定でオンです)。setup が `node --version` を確認し、上げ方を案内します。フックとステータスラインは JavaScript なので、古い Node でも動きます。 | [nodejs.org](https://nodejs.org/api/typescript.html) |
| RFP ファイル | `arch` は RFP ファイルをお使いのマシン上で読みます。ファイルのテキストはセッションがすでに使っているモデルサービスにだけ送られ、それ以外は何もアップロードしません。Excel ファイルは Node（22.18 以上）だけで読み書きでき、希望すれば CSV でも書き出せます。 | [export.md](skills/nexus-arch/workflows/export.md) |
| ブラウザーツール | `qa` は agent-browser、Aside、Playwright のうち、インストール済みで動く最初のツールで計画を実行します（agent-browser が先頭なのは、ホスト一覧を自分で守り、ユーザー自身が行う手順を見えるウィンドウで行えるためです）。`Kind: debug` のシナリオはバグやコンソールのロジックを調べ、Chrome DevTools MCP があればその上で、なければ agent-browser で実行し、承認済みの計画に書かれた読み取り専用の `js:` 式でのみページの状態を読みます。どれも任意で、足りないツールのインストール方法は `/nexus:qa setup` が案内し、各ツールのバージョンを表示して、古いものは確認のうえでアップグレードします。`perf` チェックは Chrome DevTools MCP サーバーでパフォーマンストレースと Lighthouse 監査（アクセシビリティ、SEO、ベストプラクティスを見るもので、パフォーマンスは見ません）を行い、読み取り専用で、シナリオは実行せず、ツールの順序にも入りません。サインイン済みのブラウザーには個人情報が映ることがあるため、スクリーンショットとログは git の外の `.nexus/.local/qa` に保存されます。 | [browsers.md](skills/nexus-qa/references/browsers.md) |
| デザインチェック | `ui` は決定論的なチェックだけでブロックします。`design-check lint` の Floor ルールは常にブロックし（グラデーションの文字、ダミーテキスト、コントラスト 4.5:1 未満）、Reflex ルールは `DESIGN.md` に理由付きの例外を書かない限りブロックし（フレームワーク既定のインディゴ、同じカード 3 枚、ガラス調パネルなど。`references/lint-rules.md`）、Finish ルールはブロックしません。スケッチは HTML ファイルで、画像は生成せず、デザインサービスには何も送りません。スクリーンショットは git の外の `.nexus/.local/ui` に置きます。 | [lint-rules.md](skills/nexus-ui/references/lint-rules.md) |
| タスクセッション | `task` はタスクごとに `.nexus/task.yaml` のモード（既定は `default`）を `--permission-mode` で指定してセッションを起動します。Issue の文章は信頼できない入力なので、セッションが手元の既定モード（`auto` のことがあります）で起動しないようにするためです。セッションは `run.command`（既定は `auto`：環境をそのままにした `claude` なので、環境変数で分けたアカウントが保たれます。ラッパーを使うなら名前ひとつか、プロジェクトの外の絶対パス）で起動します。`run.command` と `run.approvals` は個人の設定なので、git の外の `.nexus/.local/task.yaml` に置きます。プルリクエストで変えられるコミット済みのファイルが、自分のコンピューターで何を実行するかを決めてはいけないからで、`.nexus/task.yaml` に既定値以外の値があれば拒否します。`run.approvals` は `attended`（既定：承認はセッションごとに自分で行う）か `autonomous`（計画とコミットの承認を事前に渡し、権限モード `auto` で確認なしにプルリクエストまで進み、レビューはプルリクエストで行う）で、作成者がリポジトリの書き込み権限を持ち（`run` が GitHub から読みます）、文章がタスクの外の作業を求めない（モデルの判断なので見落とすことがあります）タスクだけが `autonomous` です。それ以外のタスクは、外部の作成者のものも含めて `attended` と `default` で、設定が与えた以上に引き上げることはありません。起動時にはタスクの記録フォルダー（`.nexus/.local/` の内側）の読み取りだけを許可し、書き込みは許可しません。同時に動くのは `run.max_sessions`（既定は 2）個までで、セッションはタスクの記録をデータとしてだけ読みます。GitHub に書き込むのは `push` と `sync` の 2 つのステージで、どちらも承認のあとにだけ書きます。`push` は、表示したタイトル、本文、ラベル、担当者のとおりに新しい Issue を 1 件作ります。既知の形式のキーは先に伏せ、プロジェクトフォルダーとホームフォルダーのパス、メールアドレスも、残すよう指示しない限り伏せます。ほかの形式のキーやパスワードは見落とすことがあり、会社名や顧客名は判別できないので、本文を読んで確認してください。`sync` は固定テンプレートのコメント（隠しマーカー付き）と設定した状態ラベルだけを書きます。マージ、Issue のクローズ、強制 push、ブランチの削除はしません。非公開リポジトリの Issue の文章がコミットされないよう、タスクの記録は git の外の `.nexus/.local/task` に置きます。`watch` はセッションの会話記録を読むだけで、ステップごとの短い 1 行をターミナルに表示します（何も書き込まず、外部にも送りません）。tmux か Rex のペインを選んだ場合（Orca、Herdr、Warp、iTerm2、Terminal.app、Windows Terminal などほかのターミナルは要約を使います）は、ペインごとにセッションへ接続するため、そこで入力した内容がそのままセッションに入ります。`autonomous` のタスクでは確認なしで実行され、`watch close` は自分が開いたペインだけを閉じます。 `run.watch`（個人設定、既定は `off`、値は `summary` か `panes`、1 回だけ変えるなら `--watch <値>`）を使うと、`run` がセッションを起動した後の見せ方まで決めます。`summary` は tmux か Rex で読み取り専用のペインを 1 つ開き、それ以外のターミナルでは現在の状態と見続けるためのコマンドを 1 回表示します。`panes` は上記のようにセッションごとにペインを開きます。コミットされた `.nexus/task.yaml` に `off` 以外の値を書くと拒否されます。 | [run.md](skills/nexus-task/workflows/run.md) |
| 画像エンジン | `image` はプロンプトだけを、選んだエンジンに送ります：Codex と OpenAI（`codex`、`openai-api`）または Google（`gemini-api`、`agy`）。`openai-api` と `gemini-api` は 1 枚ごとに費用がかかり、環境変数の `OPENAI_API_KEY` または `GEMINI_API_KEY` を読みます。Claude が枚数とエンジンを示して同意を得るまで、スクリプトは何も送らず、キーを表示も保存もしません。`agy` は git の外に置く `.nexus/.local/image.yaml` に `agy.terms_acknowledged: true` があるときだけ有効です。サードパーティのエージェントが Antigravity の画像ツールを呼んでよいか Google が答えておらず、アカウントが停止されるおそれがあるためです。コミット済みの `.nexus/image.yaml` の値は無視します。Codex と `agy` は実行時に自分の hook と設定をそのまま使います。画像ごとにプロンプトを含む JSON が残るので、プロンプトに秘密を入れないでください。既存のファイルは上書きしません。 | [make.md](skills/nexus-image/workflows/make.md) |
| 問題の報告 | `/nexus report` は公開リポジトリ `vogle/nexus` にバグ報告や機能要望を投稿します。文面を下書きし、ホームフォルダーとプロジェクトフォルダー、メールアドレス、キー、`.git/info/private-names` に書いた名前を伏せます。同じエラーで開いている Issue があれば探し、あれば新しい Issue の代わりにそこへコメントすることを提案し、全文を見せて確認を受けてからだけ、`gh` で自分の GitHub アカウントから投稿します。`gh` がなければ、Issue フォームを埋めたリンクを渡します。ほかのワークフローは、Nexus が想定していない失敗（スクリプトの異常終了、Nexus のファイルが無い）のときだけこの報告を提案し、テストの失敗のような想定済みの結果では提案しません。伏せる処理は、エラー行に混ざった会社名やコードの断片までは分からないので、プレビューを読んでください。 | [report.md](skills/nexus/workflows/report.md) |
| リサーチツール | `idea research` は、まずホストの組み込みウェブ検索を使い、setup でオンにした場合だけ Firecrawl（Firecrawl のクレジットを使います）、その実行でユーザーが許可したときだけ Aside を使います。検索語は既定（`search.generalize`）では分野の一般的な言葉だけで、アイデアや自分の製品の名前は入れず、最初の検索の前に検索語を見せます。 | [research.md](skills/nexus-idea/workflows/research.md) |
| aislop | `/nexus:dev setup` は aislop がすでに入っているときだけ提案し、利用統計と履歴ファイルはオフにして実行します。 | [setup.md](skills/nexus-dev/workflows/setup.md) |

## コントリビュート

エージェントのソースは `skills/*/references/agents/*.md` にあります。ソースを変更したら `scripts/render-agents` を実行して生成ファイルを作り直してください。コミットの前に次を実行します。

```bash
scripts/render-agents --check          # 生成されたエージェントファイルが最新か
scripts/check-names                    # スキル名のルールと packs.json
scripts/run-tests                      # スクリプトのテスト(並列実行、ファイルごとに1行を表示、--only <パターン> でファイルを選択)
scripts/typecheck                      # すべての .mts とフックスクリプトの型チェック(npx が必要)
claude plugin validate .               # プラグインとマーケットプレイスのマニフェスト
claude plugin test .                   # エージェント進行表示 mod のテスト
```

[`evals/`](evals/README.md) には、`claude plugin eval` でレビュアーと dev スキルを確かめるケースがあります。ルールの全体は `AGENTS.md` にあります。

## ライセンス

Copyright 2026 vogle. [Apache License 2.0](LICENSE) で提供しています。

パックの一部は他のプロジェクトから取り入れて改変しています。出典、ライセンス、変更点は [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) に、ライセンスの全文は [`licenses/`](licenses/) にあります。
