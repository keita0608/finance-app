# Firebase セキュリティ設定

帳簿・証憑・AIのAPIキーはすべて Firebase（Firestore / Storage）の `users/{uid}/...` 配下に保存される。
Firebase の接続設定（apiKey 等）はビルド後の JS に埋め込まれて公開されるため、
**アクセス制御はセキュリティルールと Authentication の設定だけで担保される**。

## 1. セキュリティルールのデプロイ

ルールはリポジトリの `firestore.rules` / `storage.rules` で管理する（本人のデータ以外は全拒否）。

```bash
firebase login
firebase use <プロジェクトID>          # GitHub Secrets の VITE_FIREBASE_PROJECT_ID と同じ
firebase deploy --only firestore:rules,storage
```

デプロイ前に、Firebase コンソールで現在のルールを控えておくこと。

## 2. 新規登録（サインアップ）を止める

アプリにはログイン画面しかないが、Firebase Authentication は公開 apiKey から誰でもアカウントを作れる設定が既定。
自分専用で使う場合は止めておく。

- Firebase コンソール → Authentication → 設定 → ユーザーアクション
  - 「作成（登録）を有効にする」をオフ
  - 「メール列挙保護」をオン

## 3. 確認

- 別のアカウント（または未ログイン）から `users/<自分のuid>/...` を読めないこと
- 自分のアカウントでは従来どおり読み書きできること
