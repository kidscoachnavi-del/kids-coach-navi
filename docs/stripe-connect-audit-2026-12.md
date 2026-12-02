# Stripe Connect 二段階検証・本番監査レポート（2026-12 / ACT-08）

- **実施日時**：2026-12-02 23:06〜23:09 JST
- **対象タスク**：`ACT-08`（Stripe Connect 非本番検証＋本番環境/Webhook監査）
- **コード参照**：[src/lib/stripe.ts](file:///Users/shinyoshikodai/kids-coach-navi/src/lib/stripe.ts), [src/lib/kcn-stripe-connect.ts](file:///Users/shinyoshikodai/kids-coach-navi/src/lib/kcn-stripe-connect.ts), [src/app/api/kcn/webhooks/stripe/route.ts](file:///Users/shinyoshikodai/kids-coach-navi/src/app/api/kcn/webhooks/stripe/route.ts), [src/app/api/kcn/coach/connect/route.ts](file:///Users/shinyoshikodai/kids-coach-navi/src/app/api/kcn/coach/connect/route.ts)

---

## 1. 第1段階：非本番テスト環境での検証結果

### 1-1. サンドボックス実 API 検証（`acct_1UcJ4cP3XfyYTaWp` / キッズコーチナビサンドボックス）

検証スクリプト [scripts/verify-stripe-connect-sandbox.ts](file:///Users/shinyoshikodai/kids-coach-navi/scripts/verify-stripe-connect-sandbox.ts)（`sk_test_` キー限定・インメモリ DB アダプター使用で本番 Supabase 書込ゼロ）を実行し、全項目に合格しました。

| 検証項目 | 実行結果 | 実測詳細 |
| :--- | :--- | :--- |
| プラットフォームアカウント確認 | **PASS** | `acct_1UcJ4cP3XfyYTaWp` / `country=JP`, `charges_enabled=true`, `transfers=active` |
| Connected Account 作成（`controller` + 月次10日設定） | **PASS** | `createOrResumeCoachConnectOnboarding` で `acct_1UiEDe17hYW83gGm` を作成。`settings.payouts.schedule` が `monthly` / `monthly_anchor=10` で作成されることを実 API で確認 |
| Account Link 発行 | **PASS** | `https://connect.stripe.com/setup/e/acct_1UiEDe17...` が正常発行 |
| テスト決済（¥5,000 PaymentIntent） | **PASS** | `pi_3UiEDiP3XfyYTaWp0G3FYchY` (`status=succeeded`) |
| 未完了アカウント送金ガード・エラー記録 | **PASS** | `transfers` capability 未有効アカウントへの送金試行時にエラーを捕捉して失敗記録（返金前・再実行可能状態を維持） |
| 送金前全額返金＆空き枠解放 | **PASS** | `refundBookingWithReversalGuard` により全額返金（`re_3UiEDiP3XfyYTaWp0ZMAztep`）および `slot.is_booked=false` を確認 |
| 後片付け（テストアカウント削除） | **PASS** | 作成した `acct_1UiEDe17hYW83gGm` を `stripe.accounts.del()` で削除完了（サンドボックス残留なし） |

### 1-2. Connect E2E シナリオテスト（`tests/stripe-connect.test.ts`）

- モック Stripe / モック DB を用いた 7 本のE2Eシナリオ（承認後オンボーディング → `account.updated` による `active` 化＆公開ガード → 完了報告時即時 Transfer 作成 → 順次・並列二重実行の冪等性 → Transfer 失敗時再実行 → 送金前後 Transfer Reversal + Refund → Reversal 失敗時要手動対応記録 → 未登録コーチの手動振込分岐 → `/coach-recruit` FAQ/JSON-LD 整合）は **7 / 7 PASS**。

### 1-3. サンドボックス環境の補足所見

- サンドボックスアカウント（`acct_1UcJ4cP3XfyYTaWp`）の既存テスト Webhook `we_1UcKHJP3XfyYTaWpIF2xUemL` は現在 `url: https://kids-coach-navi.vercel.app`（パス `/api/kcn/webhooks/stripe` なし・`checkout.session.completed` のみ）になっています。今後 Preview デプロイ等に対してテスト Webhook を受信させる場合は、エンドポイント URL を `/api/kcn/webhooks/stripe` 付きに更新し、`account.updated` と `charge.refunded` も有効化することを推奨します。

---

## 2. 第2段階：本番環境＆Webhook 監査結果（読み取りのみ）

### 2-1. 本番 Stripe アカウント状態（`acct_1UcJ4E23lrzElxXN` / キッズコーチナビ）

| チェック項目 | 実測値 | 判定 |
| :--- | :--- | :--- |
| `charges_enabled` / `payouts_enabled` / `details_submitted` | `true` / `true` / `true` | **OK** |
| `capabilities.card_payments` / `jcb_payments` / `transfers` | `active` / `active` / `active` | **OK** |
| `requirements.currently_due` / `errors` / `disabled_reason` | `[]` / `[]` / `null` | **OK** |
| 本番 Connected Accounts 残留数 | `0 件` | **OK** |

### 2-2. 本番 Webhook エンドポイント設定（Stripe 側）

2本とも `livemode=true`, `status=enabled`, URL `https://kids-coach-navi.com/api/kcn/webhooks/stripe` で有効化されています。

1. **プラットフォームイベント用（`we_1UfxDy23lrzElxXNeTUFbXIn` / `application: null`）**
   - 購読イベント：`checkout.session.completed`, `account.updated`, `charge.refunded`（コード側で処理する全3イベントを網羅）
2. **Connect イベント用（`we_1UiBnQ23lrzElxXNEZh10zlY` / `application: ca_VdaGVvDslrVcJKHInNfTo5jnLAjVteWp`）**
   - 購読イベント：`account.updated`（コード側の `STRIPE_CONNECT_WEBHOOK_SECRET` 検証ループに対応）

### 2-3. 本番アプリケーション・Supabase 実状態

- `POST https://kids-coach-navi.com/api/kcn/webhooks/stripe`（署名なしリクエスト）：
  - 応答：`HTTP/2 400 {"error":"Missing signature"}`
  - 判定：**OK**（503「未設定」ではなく署名チェックまで到達しているため、Vercel Production に Stripe キーおよび少なくとも1つ以上の Webhook シークレットが設定済みと判定）。
- 本番 Supabase（`cqwsymajtfbhpzlvybnl`）件数確認：
  - `kcn_coach_profiles=0`, `kcn_coach_applications=0`, `kcn_bookings=0`, `kcn_service_slots=0`（テストデータ残留ゼロ）。

---

## 3. オーナーによる Vercel Production 最終目視確認（1点のみ）

Stripe API 側と本番ルート疎通（400応答）までは正常ですが、ローカルに Vercel CLI が未導入かつ「2本ある本番 Webhook の**両方**のシークレットが Vercel Production に登録されているか」は署名付きイベントまたはダッシュボード確認が必要です。以下1点のみ Vercel 管理画面でご確認ください：

- [ ] Vercel Project Settings → Environment Variables（**Production**）に以下が揃っていること：
  1. `STRIPE_SECRET_KEY_LIVE`（`sk_live_...` ※`acct_1UcJ4E23lrzElxXN` のライブシークレット）
  2. `STRIPE_WEBHOOK_SECRET`（`we_1UfxDy23lrzElxXNeTUFbXIn` の `whsec_...`）
  3. `STRIPE_CONNECT_WEBHOOK_SECRET`（`we_1UiBnQ23lrzElxXNEZh10zlY` の `whsec_...`）
  4. `NEXT_PUBLIC_APP_URL` = `https://kids-coach-navi.com`
