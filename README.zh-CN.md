[English](README.md) | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<h1 align="center"><a href="https://metraflaxtech-png.github.io/repoquest/"><img src="media/demo.gif" width="768" alt="RepoQuest：探索 Click 的地图，挑战守护者"></a></h1>

<p align="center"><strong>把代码仓库变成能逛的像素世界：文件是建筑，导入关系是道路。</strong></p>

<h2 align="center"><a href="https://metraflaxtech-png.github.io/repoquest/">在线试玩</a></h2>

<p align="center"><a href="#quickstart">快速上手</a> · <a href="#gallery">地图集</a> · <a href="CHANGELOG.md">更新日志</a></p>

### 试试你的仓库

打开 [Click 的地图](https://metraflaxtech-png.github.io/repoquest/?repo=pallets/click)。要探索其他公开仓库，在链接末尾加上 `?repo=owner/name`。想在 README 里分享自己的地图，可复制下面的徽章并替换 `owner/name`：

随机知名仓库及 Next.js 的 **复制链接** 会使用对应仓库的专属插画预览，例如 [Next.js](https://metraflaxtech-png.github.io/repoquest/r/vercel/next.js/)。每个世界拥有自己的地貌风格，并从十二种守护者造型中分配角色。

[![Explore in RepoQuest](https://metraflaxtech-png.github.io/repoquest/badge.svg)](https://metraflaxtech-png.github.io/repoquest/?repo=metraflaxtech-png/repoquest)

```md
[![Explore in RepoQuest](https://metraflaxtech-png.github.io/repoquest/badge.svg)](https://metraflaxtech-png.github.io/repoquest/?repo=owner/name)
```

<a id="gallery"></a>

## 地图集

任选一张地图开始探索。这八张地图都已建好，打开时不会消耗 GitHub API 配额。

<table>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/repoquest/index.html"><img src="media/repoquest.webp" width="270" alt="探索 RepoQuest"><br><strong>RepoQuest</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/branchweft/index.html"><img src="media/branchweft.webp" width="270" alt="探索 Branchweft"><br><strong>Branchweft</strong></a></td>
</tr>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/click/index.html"><img src="media/click.webp" width="270" alt="探索 Click"><br><strong>Click</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/giget/index.html"><img src="media/giget.webp" width="270" alt="探索 Giget"><br><strong>Giget</strong></a></td>
</tr>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/lsd/index.html"><img src="media/lsd.webp" width="270" alt="探索 LSD"><br><strong>LSD</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/color/index.html"><img src="media/color.webp" width="270" alt="探索 Color"><br><strong>Color</strong></a></td>
</tr>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/pipenv/index.html"><img src="media/pipenv.webp" width="270" alt="探索 Pipenv"><br><strong>Pipenv</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/pytest-xdist/index.html"><img src="media/pytest-xdist.webp" width="270" alt="探索 pytest-xdist"><br><strong>pytest-xdist</strong></a></td>
</tr>
</table>

<details>
<summary>文件数和离线 HTML 下载</summary>

| 世界 | 文件数 | 区域数 | 离线 HTML |
| --- | ---: | ---: | --- |
| [RepoQuest](https://metraflaxtech-png.github.io/repoquest/worlds/repoquest/index.html) | 66 | 7 | [HTML](web/worlds/repoquest/index.html) |
| [Branchweft](https://metraflaxtech-png.github.io/repoquest/worlds/branchweft/index.html) | 57 | 6 | [HTML](web/worlds/branchweft/index.html) |
| [Click](https://metraflaxtech-png.github.io/repoquest/worlds/click/index.html) | 80 | 2 | [HTML](web/worlds/click/index.html) |
| [Giget](https://metraflaxtech-png.github.io/repoquest/worlds/giget/index.html) | 32 | 5 | [HTML](web/worlds/giget/index.html) |
| [LSD](https://metraflaxtech-png.github.io/repoquest/worlds/lsd/index.html) | 73 | 6 | [HTML](web/worlds/lsd/index.html) |
| [Color](https://metraflaxtech-png.github.io/repoquest/worlds/color/index.html) | 79 | 4 | [HTML](web/worlds/color/index.html) |
| [Pipenv](https://metraflaxtech-png.github.io/repoquest/worlds/pipenv/index.html) | 972 | 10 | [HTML](web/worlds/pipenv/index.html) |
| [pytest-xdist](https://metraflaxtech-png.github.io/repoquest/worlds/pytest-xdist/index.html) | 62 | 7 | [HTML](web/worlds/pytest-xdist/index.html) |

</details>

<p align="center"><strong>Click 中真实的首领挑战</strong><br><img src="media/boss.webp" width="800" alt="答错后护盾挡下攻击，答对三种不同的问题后获胜"></p>

<p align="center"><a href="https://github.com/metraflaxtech-png/repoquest/releases/download/v1.3.6/demo.mp4">观看 v1.3.6 导览（MP4）</a> · <a href="#demo">在本地运行演示</a></p>

<a id="quickstart"></a>

## 快速上手

在 RepoQuest 仓库的根目录运行下面的命令，先把工具自身做成地图。需要 Python 3.9 或更高版本，不必安装额外的软件包。
```sh
python3 cli/repoquest . -o ../repoquest.html
```

离线打开 `../repoquest.html`，搜索 `web/app.mjs`，沿着一条导入路径走一走。道路表示静态解析出的导入关系，不是运行时调用。

点击地图，用 WASD 或方向键移动，按 **E** 调查，按 **/** 搜索。点击地面可步行，点击小地图可快速前往其他区域。触屏上用摇杆和 **Inspect**。**Quests** 记录访问的区域、交谈过的看守人和打败的首领。声音默认关闭。

<details>
<summary>更多 CLI 示例及可选的技能安装步骤</summary>

想探索旁边的另一个仓库，只需把命令指向它的目录。这个例子使用夜间配色，并省略 Git 历史：
```sh
python3 cli/repoquest ../my-project --theme night --no-history -o ../night.html
```

在 macOS 或 Linux 上，可先在 RepoQuest 仓库根目录把 CLI 加入当前终端的搜索路径，然后到旁边的项目里建图：
```sh
export PATH="$PWD/cli:$PATH"
(cd ../my-project && repoquest .)
```

在装有 Python 启动器的 Windows 上，可在 RepoQuest 根目录运行 `py -3 cli/repoquest . -o ../repoquest.html`。如果地图内容有变化，请用新文件名重新构建。

**在项目中安装技能。** 将 `../my-project` 换成已有的项目目录。第一条命令只预览，第二条才复制文件。各客户端的参数见下表。
```sh
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project --dry-run
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project
```

**Claude Code 插件：** 在 `repoquest` 目录的上一级启动 Claude Code，在客户端内运行：

```text
/plugin marketplace add ./repoquest
/plugin install repoquest@repoquest-tools
```

在目标项目中开启新会话，然后说：**把这个仓库变成一场冒险。** 直接使用上面的 CLI 不需要编程助手。

</details>

## 工作原理

1. **扫描：**读取公开 GitHub 仓库或本地检出的文件，不运行项目代码。
2. **排序：**优先保留入口和实现代码。浏览器扫描大型仓库时，会先从各主要源码区域均衡选取文件，再读取内容；大文件可按有限的开头片段建图。
3. **布局：**把目录变成区域、文件变成建筑，已解析的导入关系变成道路。
4. **绘制：**漫游地图、拜访看守人、挑战首领，并将地图保存为一个 HTML 文件。

本地 CLI 生成 `world.json`，由 `build.py` 打包成 HTML。可选的角色台词和任务标题必须符合真实扫描结果。参见[数据格式](SCHEMA.md)和[台词指南](skills/repoquest/references/lore-guide.md)。

## 常见问题

- **代码会发到哪里？** 浏览器直接向 GitHub 请求文件。对于部分大型仓库，浏览器只对已验证与所请求版本一致的文件使用演示站点的静态索引。源代码不会上传到 RepoQuest。可选访问令牌仅保存在当前浏览器会话中，并且只发送到 `api.github.com`。浏览器只扫描公开仓库；CLI 在本机运行。导出的地图可能包含文件路径、符号、简短文件头文字和本地 Git 历史，分享前请检查。
- **能扫描多大？** 浏览器最多映射 80 个文件。实时读取的源码每个文件最多 128 KiB，解码后合计不超过 2 MiB。超大目录树采用抽样，仅读取部分内容的文件会有标记。若时间用尽，部分文件可能只有路径和大小，地图也可能缺少一些连线。CLI 的上限为 1,000 个符合条件的文件和 12 MiB。
- **支持哪些语言？** 包括 Python、JavaScript/TypeScript、Go、Rust、Java、C/C++、Ruby、Shell、Markdown 和配置文件等。仅根据所支持的静态语法识别导入关系，不分析运行时调用。
- **能分享某个文件吗？** 点击 **Copy link** 分享地图；查看建筑时也可使用 **Copy building link** 或打开 GitHub 上对应固定版本的源文件。已预构建的地图无须重新扫描。浏览器可使用分支、标签和子目录网址缩小扫描范围。

[完整扫描限制和隐私说明](SCHEMA.md#scan-limits-and-privacy)。

## 其他用法和参考

<a id="mapping"></a>

<details>
<summary>地图图例</summary>

| 仓库中的内容 | 在地图上的含义 | 实景 |
| --- | --- | --- |
| 顶层目录 | 一个区域；根目录下的文件另成一区。 | <img src="media/legend/region.png" width="96" height="54" alt=""> |
| 文件 | 可以查看的地标，显示路径、语言、行数和已知关联。 | <img src="media/legend/file.png" width="96" height="54" alt=""> |
| 已解析的本地导入 | 连接两个文件的道路，可在两端查看对应路径。 | <img src="media/legend/import.png" width="96" height="54" alt=""> |
| 部分大文件或被频繁导入的文件 | 以真实扫描结果出题；有足够的真实备选答案时，每题提供四个选项。 | <img src="media/legend/boss.png" width="96" height="54" alt=""> |
| 循环导入 | 传送门，对应扫描到的依赖环。 | <img src="media/legend/cycle.png" width="96" height="54" alt=""> |
| TODO 或 FIXME 标记 | 宝箱，对应该文件中的标记数。 | <img src="media/legend/todo.png" width="96" height="54" alt=""> |
| 本地 Git 历史中删除的文件 | 墓碑，保留已删除的路径和提交标题。 | <img src="media/legend/grave.png" width="96" height="54" alt=""> |
| 本地 Git 历史中的贡献者 | 雕像，反映近期提交，不代表贡献总量。 | <img src="media/legend/statue.png" width="96" height="54" alt=""> |

</details>

<a id="prompts"></a>

<details>
<summary>提问示例</summary>

- 把这个仓库变成冒险地图，告诉我从哪里开始。
- 沿一条实际解析出的导入路线走走，告诉我两端的路径。
- 找一个 TODO 宝箱，看看它属于哪个文件。

</details>

<a id="demo"></a>

<details>
<summary>本地运行浏览器演示</summary>

要从本地仓库试玩浏览器演示，先准备站点文件，再启动本地服务器：
```sh
python3 web/stage.py --output ../repoquest-site
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../repoquest-site
```

打开 <http://127.0.0.1:8000/>，输入 `owner/repo` 或公开 GitHub 仓库的网址。地图打开后，点击 **Download offline HTML** 即可保存。新扫描需要连接 GitHub，下载后的文件可离线游玩。

</details>

<details>
<summary>客户端安装目录</summary>

| 客户端 | --agent | 项目内的技能目录 |
| --- | --- | --- |
| Claude Code | `claude` | `.claude/skills/repoquest/` |
| Codex | `codex` | `.agents/skills/repoquest/` |
| Gemini CLI | `gemini` | `.gemini/skills/repoquest/` |
| Grok (Terminal UI) | `grok` | `.grok/skills/repoquest/` |
| Grok (Agents Window) | `generic` | `.agents/skills/repoquest/` |
| SKILL.md | `generic` | `.agents/skills/repoquest/` |

表中列的是安装位置，并不意味着每个客户端版本都已实测。如果客户端没找到技能，可按 [SKILL.md](skills/repoquest/SKILL.md) 操作，或直接使用 CLI。

</details>

<details>
<summary>可选的媒体导出</summary>

**可选导出：** 无界面导出通常使用 Python Playwright 和本机的 Chromium。也可给[导出脚本](skills/repoquest/scripts/export_media.py)传入 `--slicer`，使用已有 3D Slicer 的 Qt WebEngine。导出动画另需 FFmpeg。玩游戏或在游戏内保存分享卡不需要这些工具。请使用新的输出文件名：
```sh
python3 cli/repoquest ../my-project -o ../atlas.html --card ../atlas.png --gif ../tour.gif
```

</details>

<details>
<summary>GitHub 星标记录</summary>

![实际查得的 GitHub 公开星标数](media/star-history.svg)

每个点都是一次实际查得的 GitHub 公开星标数，不代表安装量或使用人数。 [在 GitHub 上为 RepoQuest 加星标](https://github.com/metraflaxtech-png/repoquest).

</details>

[导出指南](skills/repoquest/references/export.md) · [贡献指南](CONTRIBUTING.md) · [MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

## 隐私

在线演示会将匿名的 JavaScript 错误报告给 Sentry。约 10% 的页面加载还会发送匿名的耗时数据。命令行工具和 RepoQuest 生成的文件不会发送任何数据。

<div align="center">
<a href="https://sentry.io/for/open-source/"><picture><source media="(prefers-color-scheme: dark)" srcset="media/sentry-wordmark-dark-theme.svg"><source media="(prefers-color-scheme: light)" srcset="media/sentry-wordmark-light-theme.svg"><img alt="Sentry" src="media/sentry-wordmark-light-theme.svg" width="122" height="27"></picture></a>

在线演示的错误监控由 [Sentry for Open Source](https://sentry.io/for/open-source/) 提供。

</div>
