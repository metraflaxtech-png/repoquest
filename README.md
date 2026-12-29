[English](README.md) | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<h1 align="center"><img src="media/banner.svg" width="900" alt="RepoQuest wordmark above a pixel-art village and forest"></h1>

<p align="center"><strong>Turn a codebase into a pixel-art quest you can play in your browser.</strong><br>For Claude Code, Codex, Gemini CLI, Grok and other coding agents. No API key needed.</p>

<p align="center"><a href="#demo">Play a demo</a> · <a href="#quickstart">Quickstart</a> · <a href="#mapping">What it makes</a> · <a href="#prompts">Prompts</a> · <a href="#gallery">Gallery</a> · <a href="CHANGELOG.md">Changelog</a></p>

Find a file on the map, step inside and see which files depend on it. Roads follow resolved imports. Bosses mark large or heavily referenced files. The map and the game fit in one HTML file.

<a id="quickstart"></a>

## Quickstart

From the root of a RepoQuest checkout, try the tool on itself. You need Python 3.9+; no package install is needed.
```sh
python3 cli/repoquest . -o ../repoquest.html
```

Open `../repoquest.html` in a browser. You can disconnect first. Find `scan.py` with search, travel to it and inspect its file facts. A bridge means the scanner resolved an import, not that it traced a running program.

Click the map to focus it. Walk with the arrow keys or WASD; press **E** to inspect and **/** to search. On a phone, use the direction pad and **Inspect**. Open **Quests** to see actual file targets. Each completed objective earns 25 XP.

To explore a neighboring checkout instead, point the command at its directory. This example uses the night palette and omits Git history:
```sh
python3 cli/repoquest ../my-project --theme night --no-history -o ../night.html
```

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

<a id="demo"></a>

## Play a demo

To try the browser demo from a checkout, stage the site and start a local server:
```sh
python3 web/stage.py --output ../repoquest-site
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../repoquest-site
```

Open <http://127.0.0.1:8000/> and enter `owner/repo` or a public GitHub repository URL. Only a fresh GitHub scan uses the network. Download or copy a standalone world to play it offline.

<a id="mapping"></a>

## What it makes

| In the repository | In the world |
| --- | --- |
| Top-level folder | A region; files at the root share a region of their own. |
| File | An inspectable landmark with its path, language, line count and known connections. |
| Resolved local import | A route between files. Inspect either end to read the paths. |
| Large or frequently imported file | A boss. Open its file facts to see why it stands out. |
| Circular imports | A portal marking a cycle in the scanned graph. |
| TODO or FIXME markers | A chest tied to that file's marker count. |
| Deleted file in local Git history | A gravestone with the deleted path and a commit subject. |
| Contributor in local Git history | A statue representing recent commits, not a total contribution score. |

<a id="prompts"></a>

## Prompts

- Turn this repo into a quest. Show me where to start.
- Build a night map of just the `src` folder.
- Make an autumn world and take me to the file with the most incoming imports.
- Follow one resolved import. Tell me the two paths it connects.
- Find a TODO chest and show me which file it belongs to.
- Make a PNG share card and a short GIF for the README.
- Build the same world without names or subjects from Git history.

<a id="gallery"></a>

## Gallery

The browser demo's **World shelf** reads the [gallery manifest](web/gallery.json). Each entry records the exact commit, scanned file count and region count. Prebuilt worlds don't use GitHub's anonymous quota.

## How it works

```text
repository → scan.py → world.json → build.py → repoquest.html
                                      ↑
                                  lore.json
```

The scanner reads files as data. It does not run the project's code. The builder packs the map, renderer and styles into the HTML. Optional NPC lines and quest titles must match facts for an actual path. See the [data format](SCHEMA.md) and [lore guide](skills/repoquest/references/lore-guide.md).

## Works with

| Client | --agent | Project-local skill directory |
| --- | --- | --- |
| Claude Code | `claude` | `.claude/skills/repoquest/` |
| Codex | `codex` | `.agents/skills/repoquest/` |
| Gemini CLI | `gemini` | `.gemini/skills/repoquest/` |
| Grok (Terminal UI) | `grok` | `.grok/skills/repoquest/` |
| Grok (Agents Window) | `generic` | `.agents/skills/repoquest/` |
| SKILL.md | `generic` | `.agents/skills/repoquest/` |

These are installer destinations, not a certification of every client version. If a client doesn't discover the skill, follow [SKILL.md](skills/repoquest/SKILL.md) or use the CLI.

## Requirements and limits

- **Local scan:** up to 1,000 eligible text/source files, 128 KiB per file, 12 MiB in total. Dependency caches, symlinks and binary files are skipped. Read the scan's warnings before drawing conclusions about a whole repository.
- **Browser scan:** up to 40 files and 2 MiB from a public GitHub repository. No private-repo token or history. A shared network may exhaust GitHub's anonymous quota; use a local checkout or a prebuilt world instead.
- **Connections:** lightweight static rules find common imports. Dynamic paths, aliases and runtime calls can be missed; a missing route does not prove two files are unrelated.
- **Privacy:** a world can reveal names of files and symbols, dependency edges, contributor names and deleted-file commit subjects. Inspect it before sharing. `--no-history` removes the history, not the current file index. Filtering isn't a guarantee: paths and commit subjects can themselves contain sensitive text.
- **Git boundaries:** in an ordinary checkout, subfolder scans respect the parent repository's ignore rules. Nested checkouts are skipped. Linked worktrees and inaccessible Git metadata produce an empty, partial map rather than scanning ignored files. Outside Git there is no history; in an ordinary checkout, history covers at most 100 commits.

**Optional capture:** headless export normally uses Python Playwright and an installed Chromium. The [export script](skills/repoquest/scripts/export_media.py) can instead use an existing 3D Slicer Qt WebEngine with `--slicer`. Animation also needs FFmpeg. None of these are needed to play a world or save a card from the game. Pick new output filenames:
```sh
python3 cli/repoquest ../my-project -o ../atlas.html --card ../atlas.png --gif ../tour.gif
```

[Export guide](skills/repoquest/references/export.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
