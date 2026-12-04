# Merit: Course and GPA Tracker

A menu-driven **C++17** terminal app for tracking courses, assignments, and credit-weighted GPA. Built with a clean OOP design (`Grade`, `Course`, `GradeManager`) and file-based persistence.

## Features

- Add, view, edit, and delete courses
- Add, edit, and delete assignments / grades (optional weights)
- Automatic course averages (weighted or unweighted)
- Overall GPA on a 4.0 scale with letter-grade conversion
- Save / load session data (`merit_data.txt`)
- Export to CSV for spreadsheets

A grade with weight 0 does not count toward its course's average. Saves go to a temporary file first and then replace
`merit_data.txt`, so a failed save never leaves half a file. If `merit_data.txt` cannot be read, Merit copies it to
`merit_data.txt.backup.<time>` and starts with no courses, so the next save cannot destroy it.

## Requirements

A C++17 compiler:

- **Windows:** [MinGW-w64](https://www.mingw-w64.org/) / MSYS2, Clang, or MSVC
- **macOS:** `xcode-select --install`
- **Linux:** `sudo apt install build-essential` (or equivalent)

## Build & run

```bash
cd merit

# With Make
make
./merit              # macOS / Linux
# merit.exe          # Windows (MinGW)

# Or compile directly
g++ -std=c++17 -Wall -Wextra -o merit main.cpp Grade.cpp Course.cpp GradeManager.cpp
./merit
```

### Tests

```bash
make test
```

`tests/run.sh` types each session in `tests/cases/*.in` into Merit and checks what it prints, the saved file and the
CSV export against the matching files. It also replays every session with the input cut short after each line, to check
that Merit closes cleanly wherever input ends. It needs `sh`, `diff` and `sed`, so on Windows run it from Git Bash or
MSYS2. To test a build with sanitizers:

```bash
g++ -std=c++17 -Wall -Wextra -fsanitize=address,undefined -g -o merit-asan main.cpp Grade.cpp Course.cpp GradeManager.cpp
MERIT_BIN=./merit-asan sh tests/run.sh
```

### First use

1. Add a course (main menu `2`)
2. Select it (`3`) and add grades
3. Check GPA (`5`) or the detailed report (`6`)
4. Save (`7`) before exiting

## GPA scale

| Percentage | Letter | GPA |
|------------|--------|-----|
| 97–100 | A+ | 4.0 |
| 93–96 | A | 4.0 |
| 90–92 | A- | 3.7 |
| 87–89 | B+ | 3.3 |
| 83–86 | B | 3.0 |
| 80–82 | B- | 2.7 |
| … | … | … |
| 0–59 | F | 0.0 |

Overall GPA = Σ(course GPA × credits) / Σ(credits), over the courses that have at least one grade with a weight above 0.

## Display / demo notes

This is a **CLI app**, not a website. GitHub Pages cannot run the C++ binary.

**Browser recreation (no setup):** https://lamokodieh-ops.github.io/projects/merit/

That page runs the same menus and messages in JavaScript and saves to `localStorage` instead of a file (it is not the compiled program). Reviewers can still clone and run the real C++ app with the commands above.

## Clean build artifacts

```bash
make clean
```

Generated files (`merit_data.txt`, binaries, exports, backups) are gitignored. `make clean` also deletes `merit_data.txt` and any `.csv` files in this folder.

---

Part of the [lamokodieh-ops/projects](https://github.com/lamokodieh-ops/projects) portfolio.
