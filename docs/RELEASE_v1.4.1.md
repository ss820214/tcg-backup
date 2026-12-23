# 0バト v1.4.1 公開デッキの制限

## 利用者向け

- 「公開」は管理者を含めて Firebase Auth の UID ごとに3件まで。非公開・限定公開は公開枠に含めない。ゲストの保存上限2件、登録済みの保存上限10件は従来どおり。
- 名前は全員で共通。Unicode NFKC 正規化、小文字化、空白と不可視の書式文字を除いた値で比較する。自分の同じ保存先を更新する場合はその1件を除外する。
- 既存の同名・上限超過は作成日時と ID の順に掲載する。作成日時不明の古い記録は先に扱う。「みんなのデッキ」と CPU 候補から外れても元の公開設定は変わらず、直接アクセスや旧版では見える。名前と枠は公開設定の全件で判定する。非公開・限定公開への切り替えは上限超過中でも可能。

## 運用

- プレビューも本番と同じ Firebase に接続する。テストには下記のローカル環境を推奨する。既存データの一括変更は行わない。
- 編集、設定変更、削除は deck_write.js で処理する。公開時に公開済みデッキをサーバーから取得し、旧データも含めて確認する。公開数に比例して読み取りが増えるため、大規模化前にはバックエンドでの索引管理を検討する。
- 新版で初めて公開保存するとき、decks 内に private の pubName- と pubSlot- で始まる予約レコードを同時作成する。予約には deck が無く、保存枠にも含めない。デッキ本体の publicationSlot は公開中1〜3、それ以外は0または未設定。名前変更時は旧名、公開終了時は両方の予約を同じコミットで解放する。
- これは新版での公開操作の整合性を守る。Hosting の変更だけで Firestore のアクセス規則は変わらない。旧版・独自クライアントからの直接書き込みは予約を経由しないため、重複や予約の取り残しが生じ得る。旧版と新版で同じデッキを並行編集しない。予約の不整合が疑われる場合は publicationClaim が指すデッキ ID と所有者を確認する。厳格な強制には信頼できるサーバーでの検証と直接書き込み制限が必要。

## 再検証

Node 24 で次を実行する。ブラウザ試験は Playwright と Chromium を使用し、通信を模擬する。

```sh
node --test tests/*.test.mjs
node tests/browser/release.cjs
```

Firestore エミュレーター試験はローカル専用。空のエミュレーターで実行する。実プロジェクトを指定しない。FIRESTORE_JAR は cloud-firestore-emulator-v1.19.8.jar の場所に設定する。

```sh
tmp_rules=$(mktemp)
{
  echo "rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { function signedIn() { return request.auth != null; } function isAdmin() { return false; }"
  cat security/v1.2.0_decks.rules.part
  echo '} }'
} > "$tmp_rules"
java -jar "$FIRESTORE_JAR" --host 127.0.0.1 --port 8388 --project_id demo-deck-test --rules "$tmp_rules"
```

起動後に別のターミナルで `node tests/deck_publication.emulator.mjs` を実行する。2人の同名公開、残り1枠への同時公開、3件時の上書き、名前変更、限定公開、削除、枠と名前の再利用を検証する。
