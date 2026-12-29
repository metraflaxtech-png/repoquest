# Field notes and extra quests

Lore adds wording, not new facts. Start with a saved world. List the valid lines and quest titles for an exact, scanned file:

```sh
python3 -I scripts/build.py world.json --lore-options src/main.py
```

Pick one NPC line per path and at most 8 extra quests. Copy strings exactly. For a world that contains `src/main.py`:

```json
{
  "npc": {"src/main.py": "My sign reads src/main.py."},
  "quests": [{"path": "src/main.py", "title": "Inspect src/main.py"}]
}
```

Build with `python3 -I scripts/build.py world.json --lore lore.json -o repoquest.html`. Each line refers to an observed path, line count, symbol, marker or import edge. Changed scan facts invalidate old options. The builder rejects notes about unknown files and unsupported statements rather than presenting guesses as project facts. It does not infer what a module is responsible for from its name.
