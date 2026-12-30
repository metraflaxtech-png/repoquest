[English](README.md) | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<h1 align="center"><img src="media/banner.svg" width="900" alt="RepoQuest 標誌，下方是像素風格的村莊與森林"></h1>

<p align="center"><strong>把程式碼變成一場像素冒險，在瀏覽器裡邊探索邊認識專案。</strong><br>適用於 Claude Code、Codex、Gemini CLI、Grok 等程式開發助理。不需要 API 金鑰。</p>

<p align="center"><a href="https://metraflaxtech-png.github.io/repoquest/">試玩</a> · <a href="#quickstart">快速上手</a> · <a href="#mapping">地圖圖例</a> · <a href="#prompts">提示範例</a> · <a href="#gallery">地圖集</a> · <a href="CHANGELOG.md">更新紀錄</a></p>

<table align="center">
<tr>
<td align="center"><img src="media/repoquest.webp" width="400" alt="在像素世界裡探索 RepoQuest"><br><strong>RepoQuest</strong></td>
<td align="center"><img src="media/click.webp" width="400" alt="在像素世界裡探索 Click"><br><strong>Click</strong></td>
</tr>
<tr>
<td align="center"><img src="media/lsd.webp" width="400" alt="在像素世界裡探索 LSD"><br><strong>LSD</strong></td>
<td align="center"><img src="media/color.webp" width="400" alt="在像素世界裡探索 Color"><br><strong>Color</strong></td>
</tr>
</table>

<p align="center"><strong>Click 中實際的三題頭目挑戰</strong><br><img src="media/boss.webp" width="800" alt="答錯時護盾擋下攻擊，答對三種不同的題目後獲勝"></p>

<p align="center"><img src="media/demo.gif" width="800" alt="四個真實儲存庫世界，接著是Click 中實際的三題頭目挑戰與勝利"><br><a href="https://github.com/metraflaxtech-png/repoquest/releases/download/v1.2.0/demo.mp4">觀看完整導覽（MP4）</a></p>

<p align="center"><strong><a href="https://metraflaxtech-png.github.io/repoquest/">不必安裝，直接試玩，或掃描公開 GitHub 儲存庫中最多 80 個符合條件的檔案。</a></strong><br><a href="#demo">在本機執行示範</a></p>

建築造型會隨語言、檔案角色和大小變化，守門人也各有自己的外觀。翻開相依關係簿，沿著已記錄的匯入關係探索。有掃描上限時，原始碼優先於測試、文件和範例。回答取自實際掃描結果的三種不同題目，挑戰頭目。整個世界可儲存成一個 HTML 檔案。

<a id="quickstart"></a>

## 快速上手

在 RepoQuest 原始碼的根目錄執行以下指令，先替工具本身畫一張地圖。需要 Python 3.9 以上版本，不必另外安裝套件。
```sh
python3 cli/repoquest . -o ../repoquest.html
```

用瀏覽器開啟 `../repoquest.html`，即使離線也能玩。搜尋 `scan.py`，傳送過去，翻開它的相依關係簿。反白顯示的路線代表已解析的匯入關係，不是執行時的呼叫軌跡；區域之間的橋則供玩家步行通過。

先點一下地圖，接著用方向鍵或 WASD 移動，按 **E** 調查、**/** 搜尋。在手機上可用方向鍵盤和 **Inspect** 按鈕。打開 **Quests** 就能查看任務對應的實際檔案；每完成一項可獲得 25 XP。

要探索另一個專案，請把指令指向它的目錄。例如，改用夜間配色，並略過 Git 歷史紀錄：
```sh
python3 cli/repoquest ../my-project --theme night --no-history -o ../night.html
```

在 macOS 或 Linux 上，先從 RepoQuest 儲存庫根目錄將 CLI 加入目前 Shell 的搜尋路徑，再到旁邊的專案建圖：
```sh
export PATH="$PWD/cli:$PATH"
(cd ../my-project && repoquest .)
```

在已安裝 Python 啟動器的 Windows 上，可從 RepoQuest 根目錄執行 `py -3 cli/repoquest . -o ../repoquest.html`。若地圖內容已變更，請使用新檔名重新建置。

**在專案中安裝技能。** 請把 `../my-project` 換成現有的專案目錄。第一行只預覽，第二行才會複製檔案。各用戶端適用的參數請見下表。
```sh
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project --dry-run
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project
```

**Claude Code 外掛：** 在 `repoquest` 的上一層目錄啟動 Claude Code，並在用戶端內輸入：

```text
/plugin marketplace add ./repoquest
/plugin install repoquest@repoquest-tools
```

接著在目標專案中開啟新對話，輸入：**把這個儲存庫變成一場冒險。** 直接使用前面的 CLI 不需要開發助理。

<a id="demo"></a>

## 試玩

想從本機試玩瀏覽器版，可先備妥網站檔案，再啟動本機伺服器：
```sh
python3 web/stage.py --output ../repoquest-site
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../repoquest-site
```

開啟 <http://127.0.0.1:8000/>，輸入 `owner/repo` 或公開 GitHub 儲存庫的網址。地圖開啟後，按 **Download offline HTML** 即可儲存。重新掃描時需要連線到 GitHub，下載後的檔案則可離線遊玩。

<a id="mapping"></a>

## 地圖圖例

| 儲存庫裡的內容 | 在地圖上代表什麼 | 實景 |
| --- | --- | --- |
| 最上層資料夾 | 各自形成區域；根目錄下的檔案則集中為另一區。 | <img src="media/legend/region.png" width="96" height="54" alt=""> |
| 檔案 | 可調查的地標，顯示路徑、語言、行數以及已知關聯。 | <img src="media/legend/file.png" width="96" height="54" alt=""> |
| 已解析的本機匯入 | 連接兩個檔案的道路，兩端都能查到對應路徑。 | <img src="media/legend/import.png" width="96" height="54" alt=""> |
| 部分大型檔案或常被匯入的檔案 | 可以挑戰的頭目，三種不同題目來自實際掃描結果。 | <img src="media/legend/boss.png" width="96" height="54" alt=""> |
| 循環匯入 | 傳送門，標示掃描到的相依循環。 | <img src="media/legend/cycle.png" width="96" height="54" alt=""> |
| TODO 或 FIXME 標記 | 寶箱，對應該檔案裡的標記數。 | <img src="media/legend/todo.png" width="96" height="54" alt=""> |
| 本機 Git 歷史中已刪除的檔案 | 墓碑，記有已刪除的路徑和提交標題。 | <img src="media/legend/grave.png" width="96" height="54" alt=""> |
| 本機 Git 歷史中的貢獻者 | 雕像，反映近期提交，不代表整體貢獻程度。 | <img src="media/legend/statue.png" width="96" height="54" alt=""> |

<a id="prompts"></a>

## 提示範例

- 把這個儲存庫變成一場冒險，告訴我可以從哪裡開始。
- 只替 `src` 資料夾做一張夜間地圖。
- 用秋天的配色建圖，帶我找到被最多其他檔案匯入的那個檔案。
- 沿著一條已解析的匯入路線走，告訴我兩端的路徑。
- 找一個 TODO 寶箱，看看它屬於哪個檔案。
- 替 README 做一張 PNG 分享卡和一小段 GIF 動畫。
- 再建一次地圖，但不要包含 Git 歷史中的姓名和提交標題。

<a id="gallery"></a>

## 地圖集

這些地圖均來自固定版本，遊玩時不必掃描 GitHub。若要離線遊玩，請下載最後一欄的 HTML 檔，並在瀏覽器中開啟。

| 世界 | 檔案數 | 區域數 | 離線 HTML |
| --- | ---: | ---: | --- |
| [RepoQuest](https://metraflaxtech-png.github.io/repoquest/worlds/repoquest/index.html) | 66 | 7 | [HTML](web/worlds/repoquest/index.html) |
| [Branchweft](https://metraflaxtech-png.github.io/repoquest/worlds/branchweft/index.html) | 56 | 6 | [HTML](web/worlds/branchweft/index.html) |
| [Click](https://metraflaxtech-png.github.io/repoquest/worlds/click/index.html) | 80 | 2 | [HTML](web/worlds/click/index.html) |
| [Giget](https://metraflaxtech-png.github.io/repoquest/worlds/giget/index.html) | 32 | 5 | [HTML](web/worlds/giget/index.html) |
| [LSD](https://metraflaxtech-png.github.io/repoquest/worlds/lsd/index.html) | 73 | 6 | [HTML](web/worlds/lsd/index.html) |
| [Color](https://metraflaxtech-png.github.io/repoquest/worlds/color/index.html) | 79 | 4 | [HTML](web/worlds/color/index.html) |
| [Pipenv](https://metraflaxtech-png.github.io/repoquest/worlds/pipenv/index.html) | 967 | 10 | [HTML](web/worlds/pipenv/index.html) |
| [pytest-xdist](https://metraflaxtech-png.github.io/repoquest/worlds/pytest-xdist/index.html) | 62 | 7 | [HTML](web/worlds/pytest-xdist/index.html) |

## 運作方式

```text
repository → scan.py → world.json → build.py → repoquest.html
                                      ↑
                                  lore.json
```

掃描器只把檔案當作資料讀取，不會執行專案的程式碼。建置工具將地圖、繪圖程式與樣式打包進 HTML。自訂的角色對白或任務名稱，必須符合實際路徑的掃描結果。詳見[資料格式](SCHEMA.md)與[對白指南](skills/repoquest/references/lore-guide.md)。

## 用戶端與安裝位置

| 用戶端 | --agent | 專案內的技能目錄 |
| --- | --- | --- |
| Claude Code | `claude` | `.claude/skills/repoquest/` |
| Codex | `codex` | `.agents/skills/repoquest/` |
| Gemini CLI | `gemini` | `.gemini/skills/repoquest/` |
| Grok (Terminal UI) | `grok` | `.grok/skills/repoquest/` |
| Grok (Agents Window) | `generic` | `.agents/skills/repoquest/` |
| SKILL.md | `generic` | `.agents/skills/repoquest/` |

表中列出安裝程式使用的位置，不表示所有用戶端版本都通過實測。如果找不到技能，可依照 [SKILL.md](skills/repoquest/SKILL.md) 操作，或直接使用 CLI。

## 環境需求與限制

- **瀏覽器：** 最多 80 個符合條件的檔案，單檔 128 KiB，解碼後合計 2 MiB。地圖會顯示掃描涵蓋範圍；若需要更大的離線地圖，請使用 CLI。
- **本機：** 最多 1,000 個符合條件的原始碼或文字檔，合計 12 MiB。靜態匯入、選用的簡短檔案標頭摘要與歷史紀錄都有範圍限制；分享前請檢查地圖。
- 詳見 [掃描限制與隱私說明](SCHEMA.md#scan-limits-and-privacy)。

**選用的匯出工具：** 無介面擷取通常使用 Python Playwright 和本機的 Chromium。也可以在[匯出腳本](skills/repoquest/scripts/export_media.py)指定 `--slicer`，改用已安裝的 3D Slicer Qt WebEngine。製作動畫另需 FFmpeg。遊玩或直接在遊戲中儲存分享卡都不需要這些工具。請使用尚未存在的輸出檔名：
```sh
python3 cli/repoquest ../my-project -o ../atlas.html --card ../atlas.png --gif ../tour.gif
```

[匯出指南](skills/repoquest/references/export.md) · [貢獻指南](CONTRIBUTING.md) · [MIT 授權條款](LICENSE) · [第三方聲明](THIRD_PARTY_NOTICES.md)

## GitHub 星標紀錄

![實際查得的 GitHub 公開星標數](media/star-history.svg)

每個點都是一次實際查得的 GitHub 公開星標數，不代表安裝量或使用人數。 [GitHub 星標使用者](https://github.com/metraflaxtech-png/repoquest/stargazers).
