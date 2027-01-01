# Forge worklog / resume note
2027-01-01
- Round 9 on branch upgrade/round-9 (see changelogs/ROUND9_CHANGELOG.md). Main untouched.

2026-12-26
- Stage 1 done: Traces overlap reproduced (Observatory view stayed display:flex) and fixed in src/shell.html.
- Stage 2 next: audit all views at 320/390/844x390/930x920/1440x900 (sidebar h-scroll seen in user screenshot).
- Stage 3: salvage /home/claude/w/E1..E5 (E1: 60-agent + 68-artifact uncommitted; E4: 73-shaders + t_shaders).
- Stage 4: run_all.py, push, build --package, copy dist/ds-forge.html to ../Forge.html, republish artifact
  (slug 72ad479b-f632-4bc8-8b28-701d8e6f87ce, PUBLIC: pass shared_live=public), mirror to ~/Developer on Mac.
35d3ba3870c8c6b2cb5b9a1f4d5cf57fa49e8b3d248f7da087a81cd333bde557  dist/ds-forge.html

2026-12-26 02:00 all five agents merged; all suites pass; packaged. Forge.html sha256:
4a6783b09b977e6c0a4d5e4a2ced08d5e1caf9383e787e2a4084e430a2e0d979
Next: publish artifact (capabilities downloads + sample images), mirror to Mac ~/Developer/forge-harness.
Published artifact version 1798267566-fed1 (sample images on). Mac was unreachable, mirror still pending.
