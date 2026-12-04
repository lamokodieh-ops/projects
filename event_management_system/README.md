# Kairos: Personal Event Tracker

A menu-driven **C** terminal application for managing personal events (birthdays, anniversaries, and more) with simple file-based persistence.

## Features

- Create an account and log in
- Add, edit, and delete events
- Filter by category or date
- View events from last month to next month
- Data saved in local binary files (`credentials.bin`, `events.bin`)
- Each save goes to a temp file first, so a failed save never wipes your events
- Every answer is checked: dates must be real days, text must fit, and Ctrl-D saves and exits

## Requirements

A C compiler:

- **Windows:** [MinGW-w64](https://www.mingw-w64.org/) or MSVC
- **macOS:** `xcode-select --install`
- **Linux:** `sudo apt install build-essential` (or equivalent)

## Build & run

```bash
cd event_management_system

# With Make
make
./event_manager        # macOS / Linux
# event_manager.exe    # Windows (MinGW)

# Or compile directly
gcc -Wall -Wextra -std=c11 -o event_manager event_manager.c
./event_manager
```

### First use

1. Run the program and create a username/password
2. Exit, then run again and log in
3. Use the menu (`0`–`6`) to manage events
4. Type dates as `YYYY MM DD` or `YYYY-MM-DD`, for example `2001 03 14`

The login keeps casual users out. It is not encryption: `credentials.bin` holds the password as plain text, so use one you don't use anywhere else.

## Tests

```bash
make test
```

`test.sh` types answers into the real program and checks what it prints and saves: normal use, bad input, Ctrl-D at every question, failed saves and damaged save files. It needs a POSIX shell (Linux, macOS, or Git Bash on Windows). The comments at the top of `test.sh` show how to run the same checks on a build with `-fsanitize=address,undefined`.

## Documentation

| File | Contents |
|------|----------|
| `User Guide Documentation.pdf` | How to use the app |
| `Developer Documentation.pdf` | Modules and design notes |

## Display / demo notes

This is a **CLI app**, not a website. GitHub Pages cannot run the C binary.

**Browser recreation (no setup):** https://lamokodieh-ops.github.io/projects/event_manager/

That page runs the same menus and messages in JavaScript, with `localStorage` in place of the two files. Reviewers can still clone and run the real C app with the commands above.

## Clean build artifacts

```bash
make clean
```

This also deletes `credentials.bin` and `events.bin`, so it resets your account and events.

Generated files (`*.bin`, `event_manager`, `*.exe`) are gitignored.

---

Part of the [lamokodieh-ops/projects](https://github.com/lamokodieh-ops/projects) portfolio.
