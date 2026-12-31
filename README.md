[English](README.md) | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<h1 align="center"><a href="https://metraflaxtech-png.github.io/repoquest/"><img src="media/demo.gif" width="768" alt="RepoQuest: walk through Click and challenge a guardian"></a></h1>

<p align="center"><strong>Explore a codebase as a pixel-art world: files are buildings and imports are roads.</strong></p>

<h2 align="center"><a href="https://metraflaxtech-png.github.io/repoquest/">Try it live</a></h2>

<p align="center"><a href="#quickstart">Quickstart</a> · <a href="#gallery">Gallery</a> · <a href="CHANGELOG.md">Changelog</a></p>

### Try your repo

Open [Click’s world](https://metraflaxtech-png.github.io/repoquest/?repo=pallets/click). To map another public repo, use `?repo=owner/name`. Replace `owner/name` in this badge to share yours:

For the famous-repo picker and Next.js, **Copy link** uses a repository-specific illustrated preview, for example [Next.js](https://metraflaxtech-png.github.io/repoquest/r/vercel/next.js/). Each world has its own native landscape and a roster of twelve guardian designs.

[![Explore in RepoQuest](https://metraflaxtech-png.github.io/repoquest/badge.svg)](https://metraflaxtech-png.github.io/repoquest/?repo=metraflaxtech-png/repoquest)

```md
[![Explore in RepoQuest](https://metraflaxtech-png.github.io/repoquest/badge.svg)](https://metraflaxtech-png.github.io/repoquest/?repo=owner/name)
```

<a id="gallery"></a>

## Gallery

Pick a world to play. These eight maps are already built, so opening one doesn’t use your GitHub API quota.

<table>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/repoquest/index.html"><img src="media/repoquest.webp" width="270" alt="Explore RepoQuest"><br><strong>RepoQuest</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/branchweft/index.html"><img src="media/branchweft.webp" width="270" alt="Explore Branchweft"><br><strong>Branchweft</strong></a></td>
</tr>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/click/index.html"><img src="media/click.webp" width="270" alt="Explore Click"><br><strong>Click</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/giget/index.html"><img src="media/giget.webp" width="270" alt="Explore Giget"><br><strong>Giget</strong></a></td>
</tr>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/lsd/index.html"><img src="media/lsd.webp" width="270" alt="Explore LSD"><br><strong>LSD</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/color/index.html"><img src="media/color.webp" width="270" alt="Explore Color"><br><strong>Color</strong></a></td>
</tr>
<tr>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/pipenv/index.html"><img src="media/pipenv.webp" width="270" alt="Explore Pipenv"><br><strong>Pipenv</strong></a></td>
<td align="center"><a href="https://metraflaxtech-png.github.io/repoquest/worlds/pytest-xdist/index.html"><img src="media/pytest-xdist.webp" width="270" alt="Explore pytest-xdist"><br><strong>pytest-xdist</strong></a></td>
</tr>
</table>

<details>
<summary>File counts and offline HTML downloads</summary>

| World | Files | Regions | Offline HTML |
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

<p align="center"><strong>A real guardian encounter in Click</strong><br><img src="media/boss.webp" width="800" alt="Wrong answer, three different correct answers, then victory"></p>

<p align="center"><a href="https://github.com/metraflaxtech-png/repoquest/releases/download/v1.3.6/demo.mp4">Watch the v1.3.6 tour (MP4)</a> · <a href="#demo">Run the demo locally</a></p>

<a id="quickstart"></a>

## Quickstart

From the root of a RepoQuest checkout, try the tool on itself. You need Python 3.9+; no package install is needed.
```sh
python3 cli/repoquest . -o ../repoquest.html
```

Open `../repoquest.html` offline. Search for `web/app.mjs` and follow one of its imports. Roads represent resolved imports, not runtime calls.

Controls: focus the map, then walk with WASD or the arrow keys. **E** inspects; **/** searches. Click the ground to walk or the minimap to travel. On touchscreens, use the stick and **Inspect**. **Quests** tracks your visits, conversations and battles. Sound starts muted.

<details>
<summary>More CLI examples and optional skill setup</summary>

To explore a neighboring checkout instead, point the command at its directory. This example uses the night palette and omits Git history:
```sh
python3 cli/repoquest ../my-project --theme night --no-history -o ../night.html
```

On macOS or Linux, add the CLI to this shell from the RepoQuest checkout. Then build a world in a neighboring project:
```sh
export PATH="$PWD/cli:$PATH"
(cd ../my-project && repoquest .)
```

On Windows with the Python launcher, run `py -3 cli/repoquest . -o ../repoquest.html` from the RepoQuest checkout. Choose a new output filename when rebuilding a changed world.

**Install the skill in a project.** Replace `../my-project` with an existing project directory. Preview first; the second command copies the skill. Pick a client from the table below.
```sh
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project --dry-run
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project
```

**Claude Code plugin:** from the directory containing the `repoquest` checkout, run these commands inside Claude Code:

```text
/plugin marketplace add ./repoquest
/plugin install repoquest@repoquest-tools
```

Open a new session in the target project and ask: **Turn this repo into a quest.** The CLI route above does not need an agent.

</details>

## How it works

1. **Scan.** Read a public GitHub tree or a local checkout as data; never execute its code.
2. **Rank.** Keep entry points and implementation files first. For large browser scans, choose files across major source areas before fetching their contents. Large files may use a bounded prefix.
3. **Layout.** Turn folders into districts, files into buildings and resolved imports into roads.
4. **Render.** Walk the map, meet keepers, challenge guardians and save a standalone HTML world.

The local CLI produces `world.json` and packs it into HTML with `build.py`. Optional quest titles and keeper lines must match the actual scan. See the [data format](SCHEMA.md) and [lore guide](skills/repoquest/references/lore-guide.md).

## FAQ

- **Where does my code go?** Your browser requests files directly from GitHub. For some large repositories, it also uses the demo’s static index only for files verified at the requested revision. No source code is uploaded to RepoQuest. The optional token is stored only in this browser session and sent only to `api.github.com`. Only public repositories are scanned in the browser. The CLI works locally. Maps may include paths, symbols, brief file-header text and local Git history, so check exported files before sharing.
- **How much is mapped?** The browser maps up to 80 files. Live source reads are limited to 128 KiB per file and 2 MiB of decoded text in total. Huge trees are sampled. Partial files are marked; if time runs out, only the path and size may be known. Routes may be missing. The CLI maps up to 1,000 eligible files within 12 MiB.
- **Which languages work?** Among others, Python, JavaScript/TypeScript, Go, Rust, Java, C/C++, Ruby, shell scripts, Markdown and configuration files. Import links come from supported static syntax, not runtime execution.
- **Can I share a specific file?** Use **Copy link** for the world. Inspect a building for **Copy building link** or its pinned source on GitHub. A known prebuilt map can open without a fresh scan. Use a branch/tag or subfolder URL to narrow a browser scan.

[Full scan limits and privacy notes](SCHEMA.md#scan-limits-and-privacy).

## Optional setup and reference

<a id="mapping"></a>

<details>
<summary>Map legend</summary>

| In the repository | In the world | Field guide |
| --- | --- | --- |
| Top-level folder | A region; files at the root share a region of their own. | <img src="media/legend/region.png" width="96" height="54" alt=""> |
| File | An inspectable landmark with its path, language, line count and known connections. | <img src="media/legend/file.png" width="96" height="54" alt=""> |
| Resolved local import | A route between files. Inspect either end to read the paths. | <img src="media/legend/import.png" width="96" height="54" alt=""> |
| Selected large or heavily imported files | A playable guardian encounter using recorded scan facts and four choices per question, when there are enough real alternatives. | <img src="media/legend/boss.png" width="96" height="54" alt=""> |
| Circular imports | A portal marking a cycle in the scanned graph. | <img src="media/legend/cycle.png" width="96" height="54" alt=""> |
| TODO or FIXME markers | A chest tied to that file's marker count. | <img src="media/legend/todo.png" width="96" height="54" alt=""> |
| Deleted file in local Git history | A gravestone with the deleted path and a commit subject. | <img src="media/legend/grave.png" width="96" height="54" alt=""> |
| Contributor in local Git history | A statue representing recent commits, not a total contribution score. | <img src="media/legend/statue.png" width="96" height="54" alt=""> |

</details>

<a id="prompts"></a>

<details>
<summary>Example prompts</summary>

- Turn this repo into a quest. Show me where to start.
- Follow one resolved import. Tell me the two paths it connects.
- Find a TODO chest and show me which file it belongs to.

</details>

<a id="demo"></a>

<details>
<summary>Run the browser demo locally</summary>

To try the browser demo from a checkout, stage the site and start a local server:
```sh
python3 web/stage.py --output ../repoquest-site
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../repoquest-site
```

Open <http://127.0.0.1:8000/> and enter `owner/repo` or a public GitHub repository URL. When the world opens, choose **Download offline HTML** to keep it. A fresh scan needs a connection to GitHub; the downloaded file does not.

</details>

<details>
<summary>Client install paths</summary>

| Client | --agent | Project-local skill directory |
| --- | --- | --- |
| Claude Code | `claude` | `.claude/skills/repoquest/` |
| Codex | `codex` | `.agents/skills/repoquest/` |
| Gemini CLI | `gemini` | `.gemini/skills/repoquest/` |
| Grok (Terminal UI) | `grok` | `.grok/skills/repoquest/` |
| Grok (Agents Window) | `generic` | `.agents/skills/repoquest/` |
| SKILL.md | `generic` | `.agents/skills/repoquest/` |

These are installer destinations, not a certification of every client version. If a client doesn't discover the skill, follow [SKILL.md](skills/repoquest/SKILL.md) or use the CLI.

</details>

<details>
<summary>Optional media export</summary>

**Optional capture:** headless export normally uses Python Playwright and an installed Chromium. The [export script](skills/repoquest/scripts/export_media.py) can instead use an existing 3D Slicer Qt WebEngine with `--slicer`. Animation also needs FFmpeg. None of these are needed to play a world or save a card from the game. Pick new output filenames:
```sh
python3 cli/repoquest ../my-project -o ../atlas.html --card ../atlas.png --gif ../tour.gif
```

</details>

<details>
<summary>GitHub star history</summary>

![Observed public GitHub star counts](media/star-history.svg)

Each point is a checked public GitHub count, not an install or usage metric. [GitHub stargazers](https://github.com/metraflaxtech-png/repoquest/stargazers).

</details>

[Export guide](skills/repoquest/references/export.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

## Privacy

The hosted demo reports anonymous JavaScript errors to Sentry.  About 10% of page loads also send anonymous timing data. The command-line tool and the files RepoQuest generates send nothing.

<div align="center">
<a href="https://sentry.io/for/open-source/"><picture><source media="(prefers-color-scheme: dark)" srcset="media/sentry-wordmark-dark-theme.svg"><source media="(prefers-color-scheme: light)" srcset="media/sentry-wordmark-light-theme.svg"><img alt="Sentry" src="media/sentry-wordmark-light-theme.svg" width="122" height="27"></picture></a>

Error monitoring for the hosted demo is provided by [Sentry for Open Source](https://sentry.io/for/open-source/).

</div>
