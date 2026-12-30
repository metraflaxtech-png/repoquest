[English](README.md) | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

<h1 align="center"><img src="media/banner.svg" width="900" alt="픽셀 아트 마을과 숲 위의 RepoQuest 로고"></h1>

<p align="center"><strong>코드 저장소를 브라우저에서 직접 탐험하는 픽셀 아트 지도로 바꿉니다.</strong><br>Claude Code, Codex, Gemini CLI, Grok 등 코딩 에이전트에서 사용할 수 있습니다. API 키는 필요 없습니다.</p>

<p align="center"><a href="https://metraflaxtech-png.github.io/repoquest/">데모 플레이</a> · <a href="#quickstart">빠른 시작</a> · <a href="#mapping">지도 읽는 법</a> · <a href="#prompts">요청 예시</a> · <a href="#gallery">갤러리</a> · <a href="CHANGELOG.md">변경 기록</a></p>

<table align="center">
<tr>
<td align="center"><img src="media/repoquest.webp" width="400" alt="픽셀 월드로 펼쳐진 RepoQuest 둘러보기"><br><strong>RepoQuest</strong></td>
<td align="center"><img src="media/click.webp" width="400" alt="픽셀 월드로 펼쳐진 Click 둘러보기"><br><strong>Click</strong></td>
</tr>
<tr>
<td align="center"><img src="media/lsd.webp" width="400" alt="픽셀 월드로 펼쳐진 LSD 둘러보기"><br><strong>LSD</strong></td>
<td align="center"><img src="media/color.webp" width="400" alt="픽셀 월드로 펼쳐진 Color 둘러보기"><br><strong>Color</strong></td>
</tr>
</table>

<p align="center"><strong>Click의 실제 세 문제 수호자 대결</strong><br><img src="media/boss.webp" width="800" alt="오답은 방패에 막히고 서로 다른 세 문제를 맞히면 승리"></p>

<p align="center"><img src="media/demo.gif" width="800" alt="실제 저장소 네 곳의 지도와 수호자 도전 및 승리"><br><a href="https://github.com/metraflaxtech-png/repoquest/releases/download/v1.2.0/demo.mp4">전체 투어 보기(MP4)</a></p>

<p align="center"><strong><a href="https://metraflaxtech-png.github.io/repoquest/">별도 설치 없이 데모를 즐기거나 공개 GitHub 저장소에서 대상 파일을 최대 80개까지 스캔하세요.</a></strong><br><a href="#demo">로컬에서 데모 실행</a></p>

언어, 파일의 역할과 크기에 따라 건물 모습이 달라지고 관리인마다 개성 있는 외형을 갖습니다. 의존성 장부를 열어 기록된 임포트를 따라가세요. 스캔 한도 내에서 테스트, 문서, 예제보다 소스 코드를 먼저 선택합니다. 실제 스캔 결과에서 나온 서로 다른 세 문제에 답하며 수호자에게 도전하세요. 지도 전체를 HTML 파일 하나로 저장할 수 있습니다.

<a id="quickstart"></a>

## 빠른 시작

먼저 RepoQuest 자체를 지도로 만들어 보세요. 저장소 루트에서 다음 명령을 실행합니다. Python 3.9 이상이면 별도 패키지를 설치할 필요가 없습니다.
```sh
python3 cli/repoquest . -o ../repoquest.html
```

브라우저에서 `../repoquest.html`을 여세요. 인터넷 연결을 끊어도 됩니다. `scan.py`를 검색해 이동한 다음 의존성 장부를 열어 보세요. 강조된 경로는 스캐너가 확인한 임포트 관계이지, 실행 중의 호출 기록이 아닙니다. 구역 사이의 다리는 걸어서 건너는 통로입니다.

지도를 클릭한 뒤 방향키나 WASD로 걷고, **E**로 조사하거나 **/**로 검색하세요. 휴대폰에서는 방향 패드와 **Inspect** 버튼을 사용합니다. **Quests**에는 실제 파일을 대상으로 한 목표가 표시되며, 하나를 완료할 때마다 25 XP를 얻습니다.

다른 프로젝트를 탐험하려면 해당 디렉터리를 지정하세요. 다음 예시는 밤 테마를 적용하고 Git 이력은 제외합니다.
```sh
python3 cli/repoquest ../my-project --theme night --no-history -o ../night.html
```

macOS 또는 Linux에서는 RepoQuest 루트에서 CLI를 현재 셸의 검색 경로에 추가할 수 있습니다. 그런 다음 이웃 프로젝트에서 지도를 만들 수 있습니다.
```sh
export PATH="$PWD/cli:$PATH"
(cd ../my-project && repoquest .)
```

Windows에 Python 실행기가 설치되어 있다면 RepoQuest 루트에서 `py -3 cli/repoquest . -o ../repoquest.html`을 실행하세요. 내용이 바뀐 지도는 새 파일 이름으로 저장하세요.

**프로젝트에 스킬 설치:** `../my-project`를 기존 프로젝트 디렉터리로 바꾸세요. 첫 번째 명령은 변경 사항을 미리 보여 주며, 두 번째 명령이 파일을 복사합니다. 클라이언트별 옵션은 아래 표에 있습니다.
```sh
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project --dry-run
python3 skills/repoquest/scripts/install_skills.py --agent codex --project ../my-project
```

**Claude Code 플러그인:** `repoquest`가 있는 상위 디렉터리에서 Claude Code를 시작한 후 다음 명령을 입력하세요.

```text
/plugin marketplace add ./repoquest
/plugin install repoquest@repoquest-tools
```

이제 대상 프로젝트에서 새 세션을 열고 **이 저장소를 탐험할 수 있는 지도로 만들어 줘**라고 요청하세요. 앞에서 설명한 CLI만 사용한다면 에이전트는 필요 없습니다.

<a id="demo"></a>

## 데모 플레이

로컬에서 브라우저 데모를 실행하려면 사이트 파일을 준비하고 서버를 시작하세요.
```sh
python3 web/stage.py --output ../repoquest-site
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../repoquest-site
```

<http://127.0.0.1:8000/>를 열고 `owner/repo`나 공개 GitHub 저장소 URL을 입력하세요. 지도가 열리면 **Download offline HTML**을 눌러 저장하세요. 새로 스캔할 때는 GitHub에 연결해야 하지만, 내려받은 파일은 오프라인에서도 플레이할 수 있습니다.

<a id="mapping"></a>

## 지도 읽는 법

| 저장소의 요소 | 지도에서 보이는 모습 | 지도 예시 |
| --- | --- | --- |
| 최상위 폴더 | 하나의 지역이 됩니다. 루트에 있는 파일은 별도 지역에 모입니다. | <img src="media/legend/region.png" width="96" height="54" alt=""> |
| 파일 | 조사할 수 있는 지형지물입니다. 경로, 언어, 줄 수, 확인된 연결 관계를 보여 줍니다. | <img src="media/legend/file.png" width="96" height="54" alt=""> |
| 경로가 확인된 로컬 임포트 | 파일 사이를 연결하는 길입니다. 양쪽에서 각각의 경로를 확인할 수 있습니다. | <img src="media/legend/import.png" width="96" height="54" alt=""> |
| 일부 대형 파일 또는 임포트가 많은 파일 | 실제 스캔 결과에서 나온 서로 다른 세 문제로 수호자에게 도전합니다. | <img src="media/legend/boss.png" width="96" height="54" alt=""> |
| 순환 임포트 | 스캔한 의존성 그래프의 순환을 나타내는 포털입니다. | <img src="media/legend/cycle.png" width="96" height="54" alt=""> |
| TODO 또는 FIXME 표시 | 파일에 남은 표시 수에 대응하는 보물 상자입니다. | <img src="media/legend/todo.png" width="96" height="54" alt=""> |
| 로컬 Git 이력에서 삭제된 파일 | 삭제된 경로와 커밋 제목을 적은 묘비입니다. | <img src="media/legend/grave.png" width="96" height="54" alt=""> |
| 로컬 Git 이력의 기여자 | 최근 커밋을 나타내는 동상입니다. 전체 기여도를 평가한 점수가 아닙니다. | <img src="media/legend/statue.png" width="96" height="54" alt=""> |

<a id="prompts"></a>

## 요청 예시

- 이 저장소를 탐험 지도로 만들고 어디서 시작하면 좋을지 알려 줘.
- `src` 폴더만 밤 테마로 만들어 줘.
- 가을 테마로 만들고 가장 많은 파일에서 임포트하는 파일로 데려가 줘.
- 확인된 임포트 하나를 따라가면서 양쪽 파일의 경로를 알려 줘.
- TODO 상자를 하나 찾아서 어느 파일에 속하는지 보여 줘.
- README에 넣을 PNG 공유 카드와 짧은 GIF를 만들어 줘.
- Git 이력의 이름이나 커밋 제목을 빼고 같은 지도를 만들어 줘.

<a id="gallery"></a>

## 갤러리

특정 커밋으로 만든 지도이므로 GitHub를 다시 스캔할 필요가 없습니다. 오프라인으로 플레이하려면 마지막 열의 HTML 파일을 내려받아 브라우저에서 여세요.

| 지도 | 파일 수 | 구역 수 | 오프라인 HTML |
| --- | ---: | ---: | --- |
| [RepoQuest](https://metraflaxtech-png.github.io/repoquest/worlds/repoquest/index.html) | 66 | 7 | [HTML](web/worlds/repoquest/index.html) |
| [Branchweft](https://metraflaxtech-png.github.io/repoquest/worlds/branchweft/index.html) | 56 | 6 | [HTML](web/worlds/branchweft/index.html) |
| [Click](https://metraflaxtech-png.github.io/repoquest/worlds/click/index.html) | 80 | 2 | [HTML](web/worlds/click/index.html) |
| [Giget](https://metraflaxtech-png.github.io/repoquest/worlds/giget/index.html) | 32 | 5 | [HTML](web/worlds/giget/index.html) |
| [LSD](https://metraflaxtech-png.github.io/repoquest/worlds/lsd/index.html) | 73 | 6 | [HTML](web/worlds/lsd/index.html) |
| [Color](https://metraflaxtech-png.github.io/repoquest/worlds/color/index.html) | 79 | 4 | [HTML](web/worlds/color/index.html) |
| [Pipenv](https://metraflaxtech-png.github.io/repoquest/worlds/pipenv/index.html) | 967 | 10 | [HTML](web/worlds/pipenv/index.html) |
| [pytest-xdist](https://metraflaxtech-png.github.io/repoquest/worlds/pytest-xdist/index.html) | 62 | 7 | [HTML](web/worlds/pytest-xdist/index.html) |

## 동작 방식

```text
repository → scan.py → world.json → build.py → repoquest.html
                                      ↑
                                  lore.json
```

스캐너는 파일을 데이터로 읽을 뿐 프로젝트 코드를 실행하지 않습니다. 빌더가 지도, 렌더러, 스타일을 HTML에 넣습니다. 추가할 대사와 퀘스트 제목은 실제 경로의 스캔 결과와 일치해야 합니다. 자세한 내용은 [데이터 형식](SCHEMA.md)과 [대사 가이드](skills/repoquest/references/lore-guide.md)를 참고하세요.

## 클라이언트별 설치 경로

| 클라이언트 | --agent | 프로젝트 안의 스킬 디렉터리 |
| --- | --- | --- |
| Claude Code | `claude` | `.claude/skills/repoquest/` |
| Codex | `codex` | `.agents/skills/repoquest/` |
| Gemini CLI | `gemini` | `.gemini/skills/repoquest/` |
| Grok (Terminal UI) | `grok` | `.grok/skills/repoquest/` |
| Grok (Agents Window) | `generic` | `.agents/skills/repoquest/` |
| SKILL.md | `generic` | `.agents/skills/repoquest/` |

표는 설치 프로그램이 사용하는 경로입니다. 모든 클라이언트 버전을 테스트했다는 뜻은 아닙니다. 스킬이 인식되지 않으면 [SKILL.md](skills/repoquest/SKILL.md)의 절차를 따르거나 CLI를 사용하세요.

## 요구 사항과 한계

- **브라우저:** 대상 파일 최대 80개, 파일당 128 KiB, 디코딩 후 총 2 MiB까지입니다. 지도에 스캔 범위를 표시하며, 더 큰 오프라인 지도는 CLI로 만드세요.
- **로컬:** 대상 소스·텍스트 파일 최대 1,000개, 총 12 MiB까지입니다. 정적 임포트, 선택적인 짧은 파일 헤더 요약과 이력은 수집 범위에 한계가 있으므로 공유 전에 지도를 확인하세요.
- 자세한 내용은 [스캔 한계 및 개인정보 보호](SCHEMA.md#scan-limits-and-privacy)를 참고하세요.

**선택적 내보내기:** 헤드리스 캡처에는 보통 Python용 Playwright와 이미 설치된 Chromium을 사용합니다. [내보내기 스크립트](skills/repoquest/scripts/export_media.py)에 `--slicer`를 지정하면 설치된 3D Slicer의 Qt WebEngine을 대신 쓸 수 있습니다. 애니메이션에는 FFmpeg도 필요합니다. 게임을 하거나 게임 안에서 공유 카드를 저장하는 데는 이 도구들이 필요하지 않습니다. 새 출력 파일 이름을 지정하세요.
```sh
python3 cli/repoquest ../my-project -o ../atlas.html --card ../atlas.png --gif ../tour.gif
```

[내보내기 가이드](skills/repoquest/references/export.md) · [기여 안내](CONTRIBUTING.md) · [MIT 라이선스](LICENSE) · [제3자 고지](THIRD_PARTY_NOTICES.md)

## GitHub 스타 기록

![실제로 확인한 GitHub 공개 스타 수](media/star-history.svg)

각 점은 확인 시점의 GitHub 공개 스타 수입니다. 설치 수나 이용자 수를 뜻하지 않습니다. [GitHub 스타 목록](https://github.com/metraflaxtech-png/repoquest/stargazers).
