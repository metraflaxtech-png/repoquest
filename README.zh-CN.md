[English](README.md) | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<h1 align="center"><img src="media/banner.svg" width="900" alt="RepoQuest 标志，下方是像素风格的村庄和森林"></h1>

<p align="center"><strong>把代码仓库变成像素冒险，在浏览器里边走边读代码。</strong><br>面向 Claude Code、Codex、Gemini CLI、Grok 等编程助手。无需 API 密钥。</p>

<p align="center"><a href="#demo">试玩</a> · <a href="#quickstart">快速上手</a> · <a href="#mapping">地图图例</a> · <a href="#prompts">提示词</a> · <a href="#gallery">地图集</a> · <a href="CHANGELOG.md">更新日志</a></p>

在地图上找到一个文件，走进去，就能看见哪些文件依赖它。道路对应已解析的导入关系；体量大或被多处引用的文件化身为首领。整个世界和游戏都装在一个 HTML 文件里。

<a id="quickstart"></a>

## 快速上手

在 RepoQuest 仓库的根目录运行下面的命令，先把工具自身做成地图。需要 Python 3.9 或更高版本，不必安装额外的软件包。
```sh
python3 cli/repoquest . -o ../repoquest.html
```

用浏览器打开 `../repoquest.html`，断网也可以玩。搜索 `scan.py`，传送到那里查看文件信息。桥表示扫描器识别出了一条导入关系，并非程序实际运行时的调用轨迹。

先点一下地图，再用方向键或 WASD 行走，按 **E** 查看，按 **/** 搜索。在手机上使用方向键区和 **Inspect** 按钮。打开 **Quests** 可看到任务对应的实际文件；每完成一项获得 25 XP。

想探索旁边的另一个仓库，只需把命令指向它的目录。这个例子使用夜间配色，并省略 Git 历史：
```sh
python3 cli/repoquest ../my-project --theme night --no-history -o ../night.html
```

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

<a id="demo"></a>

## 试玩

要从本地仓库试玩浏览器演示，先准备站点文件，再启动本地服务器：
```sh
python3 web/stage.py --output ../repoquest-site
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../repoquest-site
```

打开 <http://127.0.0.1:8000/>，输入 `owner/repo` 或公开 GitHub 仓库的网址。只有发起新的 GitHub 扫描时才需要访问网络。把独立的 HTML 世界保存下来，即可离线游玩。

<a id="mapping"></a>

## 地图图例

| 仓库中的内容 | 在地图上的含义 |
| --- | --- |
| 顶层目录 | 一个区域；根目录下的文件另成一区。 |
| 文件 | 可以查看的地标，显示路径、语言、行数和已知关联。 |
| 已解析的本地导入 | 连接两个文件的道路，可在两端查看对应路径。 |
| 大文件或被频繁导入的文件 | 首领。查看文件信息，就能了解它为何突出。 |
| 循环导入 | 传送门，对应扫描到的依赖环。 |
| TODO 或 FIXME 标记 | 宝箱，对应该文件中的标记数。 |
| 本地 Git 历史中删除的文件 | 墓碑，保留已删除的路径和提交标题。 |
| 本地 Git 历史中的贡献者 | 雕像，反映近期提交，不代表贡献总量。 |

<a id="prompts"></a>

## 提示词

- 把这个仓库变成冒险地图，告诉我从哪里开始。
- 只为 `src` 目录做一张夜间地图。
- 用秋日配色建图，带我去被最多文件导入的地方。
- 沿一条实际解析出的导入路线走走，告诉我两端的路径。
- 找一个 TODO 宝箱，看看它属于哪个文件。
- 给 README 做一张 PNG 分享卡和一段短 GIF。
- 再建一次地图，这次不包含 Git 历史中的姓名或提交标题。

<a id="gallery"></a>

## 地图集

浏览器演示中的 **World shelf** 从[地图清单](web/gallery.json)读取条目。每张地图都注明对应的提交、已扫描文件数和区域数。游玩预先构建的地图不占用 GitHub 匿名请求额度。

## 工作原理

```text
repository → scan.py → world.json → build.py → repoquest.html
                                      ↑
                                  lore.json
```

扫描器把文件当作数据读取，不执行项目代码。构建器把地图、绘制程序和样式一并写入 HTML。可选的角色台词和任务标题必须对应真实文件及其扫描结果。参见[数据格式](SCHEMA.md)和[台词指南](skills/repoquest/references/lore-guide.md)。

## 客户端与安装目录

| 客户端 | --agent | 项目内的技能目录 |
| --- | --- | --- |
| Claude Code | `claude` | `.claude/skills/repoquest/` |
| Codex | `codex` | `.agents/skills/repoquest/` |
| Gemini CLI | `gemini` | `.gemini/skills/repoquest/` |
| Grok (Terminal UI) | `grok` | `.grok/skills/repoquest/` |
| Grok (Agents Window) | `generic` | `.agents/skills/repoquest/` |
| SKILL.md | `generic` | `.agents/skills/repoquest/` |

表中列的是安装位置，并不意味着每个客户端版本都已实测。如果客户端没找到技能，可按 [SKILL.md](skills/repoquest/SKILL.md) 操作，或直接使用 CLI。

## 环境要求和限制

- **本地扫描：** 最多处理 1,000 个符合条件的源码或文本文件，每个文件不超过 128 KiB，总计不超过 12 MiB。跳过依赖缓存、符号链接和二进制文件。判断地图覆盖范围前，请先查看扫描警告。
- **浏览器扫描：** 每个公开 GitHub 仓库最多读取 40 个文件，共 2 MiB。不读取 Git 历史，也不接受私有仓库令牌。共享网络可能耗尽匿名额度；此时请改用本地仓库或现成地图。
- **关联关系：** 轻量静态规则能识别常见导入，但可能漏掉动态路径、别名和运行时调用。没有路不等于没有关系。
- **隐私：** 地图可能披露文件名、符号名、依赖关系、贡献者姓名及删除文件时的提交标题。分享前请检查。`--no-history` 只移除历史，不会隐藏当前的文件索引。 过滤规则并不保证没有敏感信息：路径和提交标题本身就可能含有敏感文字。
- **Git 边界：** 在普通仓库中，扫描子目录会遵守上层仓库的忽略规则。嵌套仓库会被跳过；遇到关联工作树或无法读取的 Git 元数据时会返回空地图并标明扫描不完整，不会退而读取已忽略的文件。非 Git 目录没有历史；普通仓库最多读取 100 次提交。

**可选导出：** 无界面导出通常使用 Python Playwright 和本机的 Chromium。也可给[导出脚本](skills/repoquest/scripts/export_media.py)传入 `--slicer`，使用已有 3D Slicer 的 Qt WebEngine。导出动画另需 FFmpeg。玩游戏或在游戏内保存分享卡不需要这些工具。请使用新的输出文件名：
```sh
python3 cli/repoquest ../my-project -o ../atlas.html --card ../atlas.png --gif ../tour.gif
```

[导出指南](skills/repoquest/references/export.md) · [贡献指南](CONTRIBUTING.md) · [MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
