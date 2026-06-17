# left-right-tracer

左右の手で同時に操作する練習アプリです。図形のなぞり、ひらがなと小学校1・2年生の漢字の書き順練習、多角形交換、球投げ交換をブラウザ上で動かします。

## 公開サイト

GitHub Pages で公開しています。

```text
https://hazimex.github.io/left-right-tracer/
```

GitHub Pages の公開元は GitHub Actions に設定してください。`main` ブランチへ push すると `.github/workflows/deploy.yml` が `dist` をビルドしてデプロイします。

## ローカル起動

```sh
npm ci
npm run dev
```

開発サーバーは LAN からも確認しやすいように `0.0.0.0` で起動します。

## 検証

```sh
npm test
npm run build
npm run test:e2e
```

## ライセンス

このリポジトリの自作コードは MIT License です。文字ストロークデータは第三者プロジェクト由来のため、各元プロジェクトのライセンスに従います。

- 漢字ストロークデータ: KanjiVG, CC BY-SA 3.0. 詳細は `NOTICE` を参照してください。
- かなストロークデータ: AnimCJK, LGPL v3 or later. 詳細は `THIRD_PARTY_NOTICES.md` を参照してください。
