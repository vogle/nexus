# Requirements register: jp-enterprise sample

Worked example for the invented RFP in rfp.md, made with the rules for jp-enterprise in rfp-kinds.md. The ids F-001 and N-001 are the RFP's own and are kept. The 将来 item stays a design requirement; the matrix would say `not covered: future phase` if the design leaves it out. The three items of the proposal instructions and the evaluation have no id and get generated ones.

| id | generated | source file | page or section | category | priority | statement | design requirement | reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-001 | no | rfp.md | 2. 機能要件 | 機能要件 | 必須 | 倉庫ごとの在庫数を、一覧で確認できること。 | yes | |
| F-002 | no | rfp.md | 2. 機能要件 | 機能要件 | 必須 | 入庫と出庫の実績を、バーコードリーダーで読み取って登録できること。 | yes | |
| F-003 | no | rfp.md | 2. 機能要件 | 機能要件 | 希望 | 在庫が発注点を下回った品目を、担当者にメールで通知できること。 | yes | |
| F-004 | no | rfp.md | 2. 機能要件 | 機能要件 | 将来 | 複数の拠点の在庫を、地図の上に表示できること。 | yes | |
| N-001 | no | rfp.md | 3.1 可用性 | 可用性 | 必須 | 平日の8時から22時までの停止時間は、月に合計1時間を超えないこと。 | yes | |
| N-002 | no | rfp.md | 3.2 性能・拡張性 | 性能・拡張性 | 必須 | 在庫一覧は、10万品目で3秒以内に表示されること。 | yes | |
| N-003 | no | rfp.md | 3.3 セキュリティ | セキュリティ | 必須 | 利用者は、社内の認証基盤で認証すること。 | yes | |
| R-1 | yes | rfp.md | 4.1 記載内容と分量 | 提案書作成要領 | | 提案書は、A4判で40ページ以内にまとめること。 | no | bidder instruction: how to write the proposal |
| R-2 | yes | rfp.md | 4.2 提出方法 | 提案書作成要領 | | 提案書は、締切日の17時までに電子メールで提出すること。 | no | bidder instruction: how and when to submit the proposal |
| R-3 | yes | rfp.md | 5.1 評価項目と配点 | 評価基準 | | 技術評価を70点、価格評価を30点とし、合計点の高い提案者を選定する。 | no | evaluation-only: points used to choose the bidder |
