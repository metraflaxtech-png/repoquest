"""Exercise the installed SKILL.md commands on real local directories, offline.

Usage: python tests/integration/check_installed.py /path/to/a /path/to/b
Add --browser PATH to check desktop and touch play in a local Chromium binary.
The optional playtest uses Python Playwright. No tools or browsers are installed.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from test_cli_world import WorldHTML

ROOT = Path(__file__).resolve().parents[2]


def run(*args):
    subprocess.run([sys.executable, "-I", *map(str, args)], check=True,
                   capture_output=True, text=True, timeout=100)


def play(browser, html, target):
    for width, height, touch in ((1280, 800, False), (390, 844, True)):
        ctx = browser.new_context(viewport={"width": width, "height": height},
                                  has_touch=touch, offline=True)
        try:
            page = ctx.new_page()
            page.set_default_timeout(5500)
            errors = []
            attempted = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)

            def no_network(route):
                if route.request.url == html.as_uri():
                    route.continue_()
                else:
                    attempted.append(route.request.url)
                    route.abort()

            ctx.route("**/*", no_network)
            page.goto(html.as_uri())
            page.wait_for_function("window.repoquestGame?.getState().quests >= 5")
            if touch:
                page.get_by_role("button", name="Walk east").tap()
            else:
                page.locator(".rq-scene").focus()
                page.keyboard.press("ArrowRight")
            page.get_by_role("button", name="Search", exact=True).click()
            page.get_by_role("searchbox").fill(target)
            hit = page.get_by_role("button", name=target, exact=True)
            hit.tap() if touch else hit.click()
            assert page.evaluate("window.repoquestGame.getState().path") == target
            page.get_by_role("button", name="Talk to keeper").click()
            assert page.locator(".rq-dialogue").is_visible()
            page.get_by_role("button", name="Quests", exact=True).click()
            assert page.locator(".rq-quest").count() >= 5
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
            assert not attempted, attempted
            assert not errors, errors
        finally:
            ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs="+", type=Path)
    parser.add_argument("--browser", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        project = temp / "skill-project"
        project.mkdir()
        run(ROOT / "skills/repoquest/scripts/install_skills.py", "--agent", "generic",
            "--project", project)
        scripts = project / ".agents/skills/repoquest/scripts"
        worlds = []
        for i, source in enumerate(args.sources):
            source = source.resolve(strict=True)
            data = temp / f"scan-{i}.json"
            output = temp / f"world-{i}.html"
            run(scripts / "scan.py", source, "-o", data)
            run(scripts / "build.py", data, "-o", output)
            scan = json.loads(data.read_text("utf-8"))
            parsed = WorldHTML()
            parsed.feed(output.read_text("utf-8"))
            assert parsed.world()["world"] == scan
            assert parsed.payloads == 1 and not parsed.resources
            if not scan["files"]:
                raise ValueError("Use a real directory with eligible files for this playtest")
            worlds.append((output, scan["files"][0]["path"]))
            print(f"{source.name}: {len(scan['files'])} files, {len(scan['regions'])} regions,"
                  f" history={'present' if scan['history'] is not None else 'absent'},"
                  f" truncated={scan['repo']['truncated']}")
        if args.browser:
            from playwright.sync_api import sync_playwright
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=str(args.browser))
                try:
                    for html, path in worlds:
                        play(browser, html, path)
                    print(f"Offline desktop and touch checks passed for {len(worlds)} worlds.")
                finally:
                    browser.close()
        else:
            print(f"Validated {len(worlds)} installed-skill builds; browser playtest not requested.")


if __name__ == "__main__":
    main()
