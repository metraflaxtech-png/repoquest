[English](README.md) | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<h1 align="center"><img src="media/banner.svg" width="900" alt="ドット絵の村と森の上に浮かぶ RepoQuest のロゴ"></h1>

<p align="center"><strong>コードベースを、ブラウザーで遊べるドット絵の冒険マップに。</strong><br>Claude Code、Codex、Gemini CLI、Grok などのコーディングエージェント向け。API キーは不要です。</p>

<p align="center"><a href="https://metraflaxtech-png.github.io/repoquest/">デモで遊ぶ</a> · <a href="#quickstart">クイックスタート</a> · <a href="#mapping">マップの見方</a> · <a href="#prompts">頼み方の例</a> · <a href="#gallery">ギャラリー</a> · <a href="CHANGELOG.md">変更履歴</a></p>

<table align="center">
<tr>
<td align="center"><img src="media/repoquest.webp" width="400" alt="RepoQuest のマップを歩く様子"><br><strong>RepoQuest</strong></td>
<td align="center"><img src="media/branchweft.webp" width="400" alt="Branchweft のマップを歩く様子"><br><strong>Branchweft</strong></td>
</tr>
<tr>
<td align="center"><img src="media/lsd.webp" width="400" alt="LSD のマップを歩く様子"><br><strong>LSD</strong></td>
<td align="center"><img src="media/color.webp" width="400" alt="Color のマップを歩く様子"><br><strong>Color</strong></td>
</tr>
</table>

<p align="center"><a href="media/demo.gif">12 秒のマップツアーを見る</a> · <a href="https://github.com/metraflaxtech-png/repoquest/releases/download/v1.0.0/demo.mp4">1 分間のツアーを見る（MP4）</a></p>

<p align="center"><strong><a href="https://metraflaxtech-png.github.io/repoquest/">公開 GitHub リポジトリの URL を貼り付けるだけで遊べます。インストールは不要です。</a></strong><br><a href="#demo">手元でデモを動かす</a></p>

地図でファイルを見つけたら、番人を訪ねて依存関係の台帳を開いてみてください。どのファイルからインポートされているかが分かります。行数が最も多いファイルでは石の番人に挑戦できます。ゲームもファイル索引も、HTML ファイルひとつに収まります。

<a id="quickstart"></a>

## クイックスタート

まずは RepoQuest 自身を地図にしてみましょう。チェックアウトしたリポジトリのルートで次のコマンドを実行します。Python 3.9 以降があれば、追加パッケージは不要です。
```sh
python3 cli/repoquest . -o ../repoquest.html
```

ブラウザーで `../repoquest.html` を開きます。先にネットワークを切ってもかまいません。`scan.py` を検索し、そこへ移動して依存関係の台帳を開いてみてください。強調表示される経路は、解決できたインポートを表します。実行時の呼び出し履歴ではありません。地区を結ぶ橋は歩いて渡れます。

マップをクリックしてから、矢印キーか WASD で移動します。**E** で調査、**/** で検索できます。スマートフォンでは方向パッドと **Inspect** を使います。**Quests** には実在するファイルを対象にした目標があり、ひとつ達成するごとに 25 XP を獲得できます。

別のプロジェクトを探索するには、そのディレクトリを指定します。次の例では夜の配色を選び、Git の履歴を含めません。
```sh
python3 cli/repoquest ../my-project --theme night --no-history -o ../night.html
```

macOS または Linux では、RepoQuest のルートで CLI を今のシェルの検索パスに追加できます。次の例では隣のプロジェクトでマップを作成します。
```sh
export PATH="$PWD/cli:$PATH"
(cd ../my-project && repoquest .)
```

Windows で Python ランチャーを使用する場合は、RepoQuest のルートで `py -3 cli/repoquest . -o ../repoquest.html` を実行します。内容が変わったマップは新しいファイル名で保存してください。

**プロジェクトにスキルを追加する場合：** `../my-project` を既存のプロジェクトディレクトリに置き換えてください。1 行目は確認のみ、2 行目でコピーします。クライアント別の指定は下の表を参照してください。
```sh
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project --dry-run
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project
```

**Claude Code のプラグインとして使う場合：** `repoquest` の親ディレクトリから Claude Code を起動し、次のコマンドを入力します。

```text
/plugin marketplace add ./repoquest
/plugin install repoquest@repoquest-tools
```

対象プロジェクトで新しいセッションを開き、**このリポジトリを冒険マップにして**と頼んでみてください。CLI だけで使う場合、エージェントは必要ありません。

<a id="demo"></a>

## デモで遊ぶ

チェックアウトしたソースからブラウザー版を試すには、サイトを組み立ててからローカルサーバーを起動します。
```sh
python3 web/stage.py --output ../repoquest-site
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../repoquest-site
```

<http://127.0.0.1:8000/> を開き、`owner/repo` または公開 GitHub リポジトリの URL を入力します。マップが開いたら **Download offline HTML** を選んで保存してください。スキャン時は GitHub への接続が必要ですが、保存したファイルはオフラインで遊べます。

<a id="mapping"></a>

## マップの見方

| リポジトリにあるもの | マップ上の姿 | マップ上の例 |
| --- | --- | --- |
| トップレベルのフォルダー | ひとつのエリア。ルート直下のファイルにも専用エリアがあります。 | <img src="media/legend/region.png" width="96" height="54" alt=""> |
| ファイル | 調べられる目印。パス、言語、行数、既知のつながりを表示します。 | <img src="media/legend/file.png" width="96" height="54" alt=""> |
| 解決できたローカルインポート | ファイル同士を結ぶ道。両端でパスを確認できます。 | <img src="media/legend/import.png" width="96" height="54" alt=""> |
| 大きなファイル、または参照元の多いファイル | ボス。ファイル情報を見ると、目立つ理由が分かります。 | <img src="media/legend/boss.png" width="96" height="54" alt=""> |
| 循環インポート | スキャンで見つかった循環を表すポータル。 | <img src="media/legend/cycle.png" width="96" height="54" alt=""> |
| TODO・FIXME マーカー | そのファイルのマーカー数に対応する宝箱。 | <img src="media/legend/todo.png" width="96" height="54" alt=""> |
| ローカルの Git 履歴で削除されたファイル | 削除されたパスとコミットの件名を刻んだ墓石。 | <img src="media/legend/grave.png" width="96" height="54" alt=""> |
| ローカルの Git 履歴に登場する貢献者 | 最近のコミットを表す像。貢献度全体の評価ではありません。 | <img src="media/legend/statue.png" width="96" height="54" alt=""> |

<a id="prompts"></a>

## 頼み方の例

- このリポジトリを冒険マップにして、最初に見る場所を教えて。
- `src` フォルダーだけを夜のマップにして。
- 秋の配色で、いちばん多くのファイルからインポートされている場所に案内して。
- 確認できたインポートをひとつたどって、両端のパスを見せて。
- TODO の宝箱をひとつ探して、どのファイルのものか教えて。
- README 用に PNG のシェアカードと短い GIF を作って。
- Git 履歴の名前とコミット件名を含めずに、同じマップを作って。

<a id="gallery"></a>

## ギャラリー

特定のコミットから作ったマップは、GitHub を再スキャンせずに遊べます。オフラインで遊ぶには、右端の HTML ファイルをダウンロードしてブラウザーで開いてください。

| マップ | ファイル数 | エリア数 | オフライン HTML |
| --- | ---: | ---: | --- |
| [RepoQuest](https://metraflaxtech-png.github.io/repoquest/worlds/repoquest/index.html) | 50 | 7 | [HTML](web/worlds/repoquest/index.html) |
| [Branchweft](https://metraflaxtech-png.github.io/repoquest/worlds/branchweft/index.html) | 56 | 6 | [HTML](web/worlds/branchweft/index.html) |
| [Giget](https://metraflaxtech-png.github.io/repoquest/worlds/giget/index.html) | 32 | 5 | [HTML](web/worlds/giget/index.html) |
| [LSD](https://metraflaxtech-png.github.io/repoquest/worlds/lsd/index.html) | 73 | 6 | [HTML](web/worlds/lsd/index.html) |
| [Color](https://metraflaxtech-png.github.io/repoquest/worlds/color/index.html) | 79 | 4 | [HTML](web/worlds/color/index.html) |
| [Pipenv](https://metraflaxtech-png.github.io/repoquest/worlds/pipenv/index.html) | 967 | 10 | [HTML](web/worlds/pipenv/index.html) |
| [pytest-xdist](https://metraflaxtech-png.github.io/repoquest/worlds/pytest-xdist/index.html) | 62 | 7 | [HTML](web/worlds/pytest-xdist/index.html) |

## 仕組み

```text
repository → scan.py → world.json → build.py → repoquest.html
                                      ↑
                                  lore.json
```

スキャナーはファイルをデータとして読み、対象プロジェクトのコードを実行しません。ビルダーはマップ、描画処理、スタイルを HTML にまとめます。追加のセリフやクエスト名には、実在するパスのスキャン結果に合うものだけを使えます。[データ形式](SCHEMA.md)と[セリフのガイド](skills/repoquest/references/lore-guide.md)を参照してください。

## クライアント別の設置先

| クライアント | --agent | プロジェクト内のスキル配置先 |
| --- | --- | --- |
| Claude Code | `claude` | `.claude/skills/repoquest/` |
| Codex | `codex` | `.agents/skills/repoquest/` |
| Gemini CLI | `gemini` | `.gemini/skills/repoquest/` |
| Grok (Terminal UI) | `grok` | `.grok/skills/repoquest/` |
| Grok (Agents Window) | `generic` | `.agents/skills/repoquest/` |
| SKILL.md | `generic` | `.agents/skills/repoquest/` |

表はインストーラーの配置先を示したもので、クライアントの全バージョンでの動作を保証するものではありません。スキルが見つからない場合は [SKILL.md](skills/repoquest/SKILL.md) の手順か CLI を使用してください。

## 必要な環境と制限

- **ローカル：** 対象のソース・テキストファイルは最大 1,000 件、1 ファイル 128 KiB、合計 12 MiB までです。依存パッケージのキャッシュ、シンボリックリンク、バイナリは対象外です。リポジトリ全体について判断する前に、スキャン時の警告を確認してください。
- **ブラウザー：** 公開 GitHub リポジトリから最大 40 ファイル、合計 2 MiB を読みます。非公開リポジトリ用のトークンや Git 履歴は使用しません。共用回線で匿名リクエスト枠を使い切った場合は、手元のチェックアウトか作成済みのマップを使ってください。
- **つながり：** 軽量な静的ルールで一般的なインポートを検出します。動的なパス、エイリアス、実行時の呼び出しを見落とすことがあり、道がないことは関係がない証拠にはなりません。
- **プライバシー：** マップにはファイル名、シンボル名、依存関係、貢献者名や削除時のコミット件名が含まれます。共有前に内容を確認してください。`--no-history` を付けても、現在のファイル一覧は残ります。フィルターで機密情報をすべて取り除けるわけではありません。パスやコミットの件名自体に機密情報が含まれることもあります。
- **Git の境界：** 通常のチェックアウト内では、サブフォルダーを指定しても親リポジトリの除外ルールに従います。入れ子のチェックアウトはスキップします。リンクされたワークツリーなど、Git のメタデータを安全に読み取れない場合は、除外ファイルを読み込む代わりに不完全な空のマップを返します。Git の外では履歴はなく、通常のチェックアウトでも直近 100 コミットまでです。対象に合えば未追跡ファイルもスキャンされます。リポジトリの除外ルールは適用されますが、Git のグローバル除外ファイルは適用されません。コミット済みの内容だけを載せるには、新しくチェックアウトしたクリーンな作業ツリーを使い、共有前に結果を確認してください。

**任意の書き出し：** ヘッドレスキャプチャーには通常、Python 版 Playwright とインストール済みの Chromium を使います。[書き出しスクリプト](skills/repoquest/scripts/export_media.py)に `--slicer` を指定して、手元の 3D Slicer の Qt WebEngine を使うこともできます。アニメーションの書き出しには FFmpeg も必要です。プレイやゲーム画面からのカード保存には不要です。出力先には新しいファイル名を指定してください。
```sh
python3 cli/repoquest ../my-project -o ../atlas.html --card ../atlas.png --gif ../tour.gif
```

[書き出しガイド](skills/repoquest/references/export.md) · [コントリビューション](CONTRIBUTING.md) · [MIT ライセンス](LICENSE) · [第三者の権利表記](THIRD_PARTY_NOTICES.md)

## GitHub スターの記録

![確認した GitHub の公開スター数](media/star-history.svg)

各点は確認時点の GitHub の公開スター数です。インストール数や利用者数を表すものではありません。 [GitHub のスター一覧](https://github.com/metraflaxtech-png/repoquest/stargazers).
