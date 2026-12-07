# 保護者向けLIFF化 仕様書（2026-12-07確定）

> 💡 オーナー承認済み（2026-12-07）：対象範囲はチャットのみ。未連携ユーザーへの連携案内は LIFF 内に出す。正本は docs/parent-liff-chat-spec-2026-12.md（リポジトリ）と本ページ。

## 1. 目的

保護者のチャット入口と通知を LINE に寄せ、応答率と利便性を上げる。コーチ側は現行 Web のまま変更しない。チャットの実体（データ・安全ルール）はサイト側に維持し、会話を個人 LINE アカウント間のやり取りへ移さない。

## 2. 現行基盤（task-20261204-012 で実装済み）

- LINE ログイン（認可コードフロー）：/api/auth/line/start・callback。line_user_id 照合→メール一致で紐付け→Supabase SSR セッション発行（issueSupabaseSsrSessionCookies）
- kcn_users.line_user_id（UNIQUE・NULL 可）
- チャット新着通知：メール即時有効。LINE push は連携済みの場合のみ（env 設定後）
- チャット画面 /chat（ルーム一覧＋ルーム表示）。?room= で対象ルームを直接開ける

## 3. 設計

### 3-1. LIFF チャネル

- 同一プロバイダー（キッズコーチナビ）配下に LIFF チャネルを追加。エンドポイントは https://kids-coach-navi.com/chat/liff（新規エントリーページ）
- サイズ Full。スコープ profile（ID トークン検証に openid を使用）

### 3-2. 認証ブリッジ（新規 API）

- LIFF 起動 → liff.getIDToken() を POST /api/auth/liff/session へ → サーバーが LINE 検証エンドポイントで検証し line_user_id を取得 → kcn_users 照合 → LINE ログイン callback と共通の仕組みでセッション発行 → /chat（room 指定時は /chat?room=<id>）へ遷移
- セッション発行ロジックは callback と共通化し二重実装しない。失敗時は LIFF 内エラー画面＋Web 版チャットへの案内

### 3-3. 未連携ユーザー

- 照合できない場合は LIFF 内に連携案内画面を表示し、既存の /api/auth/line/start（redirectTo=/chat/liff）へ liff.openWindow で遷移して連携できるようにする
- メール不一致で新規アカウントになる既存仕様への注意喚起文を添える（文面は実装時に PM が用意）

### 3-4. push からのディープリンク

- チャット新着 LINE push のリンク先を LIFF URL（?room=<room_id>）に変更し、対象ルームを直接開く。メール通知のリンクは現行の /chat?room= を維持

### 3-5. 対象外

- 予約・決済（Stripe Checkout）は LIFF 内で扱わない。保護者の予約確認・予約変更も今回は対象外（チャットに限定、将来拡張は別タスク）。コーチ側の全画面は変更なし

### 3-6. 安全設計

- チャットのデータ・API は現行と同一（NG ワード・24h ロック・通報はサーバー側で効く）。ID トークン検証は必ずサーバー側で行い、クライアント申告の userId を信用しない

## 4. 前提条件・オーナー作業

- 【必須・未完】task-20261204-012 のオーナー側セットアップ（LINE Developers のチャネル作成＋Vercel env 3件、手順書 line-setup-owner-procedure.md）。LIFF チャネルの追加と LIFF ID の env 登録も同じ作業に含める

## 5. 実装タスク分割案（承認後に別タスク起票）

1. 認証ブリッジ API（/api/auth/liff/session）＋セッション発行の共通化
2. /chat/liff エントリーページ（LIFF SDK・未連携案内・エラー画面）
3. push 通知のリンク先を LIFF ディープリンクへ変更
4. 実地確認（LINE 内送受信／push からルーム直行／安全機能の同等性／コーチ側 Web への無影響）

## 6. 受け入れ条件

- 保護者が LINE アプリ内でチャットの送受信ができる／push タップで対象ルームが直接開く／未連携の保護者が LIFF 内の案内から連携を完了できる／安全機能が Web と同等に効く／コーチ側 Web に変化がない
