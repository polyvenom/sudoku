# Sudoku (ad-free)

Installable web app (PWA) for iPhone. No ads, no tracking, works offline. Progress lives in the phone's local storage.

## Features
- 6 difficulties: Easy, Medium, Hard, Expert, Master, Extreme. Graded by the solving techniques each puzzle needs (singles → locked candidates → pairs/triples → X-wing/XY-wing → swordfish/XYZ-wing → beyond)
- Daily challenge: same puzzle for everyone on a given date. Calendar, streaks, monthly trophies
- Notes, undo, erase, hints, mistake limit with free second chance, timer with pause, score
- Highlights: row/column/box, matching numbers, duplicates; notes clear themselves automatically
- Stats for each difficulty: win rate, best and average time, streaks, best score
- Light and dark themes, backup and restore to a file
- Kitchen tab: placeholder for game mode 2 (conveyor food orders)

## Layout
- `index.html`, `css/app.css`: UI
- `js/engine.js`: seeded RNG, solver, generator, technique grader (no DOM, runs in Node too)
- `js/app.js`: game state, screens, persistence
- `sw.js`: offline cache. **Bump `VERSION` on every deploy.**

## Run locally
    python3 -m http.server 8765   # then open http://localhost:8765

## Install on iPhone
Open the hosted URL in Safari → Share → Add to Home Screen.
