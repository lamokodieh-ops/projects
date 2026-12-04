#!/bin/sh
# Scripted sessions for Merit, run by `make test`.
#
# Each tests/cases/NAME.in is typed into Merit, one line per Enter, in a fresh
# folder. What Merit prints must match NAME.out exactly, it must print nothing
# to stderr, and it must exit with status 0. The session then runs again with
# its input cut after each line, and wherever input ends Merit must say so
# once and exit with status 0. Optional files for a case:
#   NAME.data   a save file, copied to merit_data.txt before the run
#   NAME.setup  shell commands run in the case's folder before the run
#               ($CASES is the folder that holds the cases)
#   NAME.err    what Merit must print to stderr (instead of nothing)
#   NAME.saved  what merit_data.txt must hold after the run
#   NAME.csv    what export.csv must hold after the run
#   NAME.backup what the merit_data.txt.backup.* copy must hold after the run
#
# Backup file names hold the time, so digits after "backup." read as TIME.
# MERIT_BIN picks another build to test, such as one made with
# -fsanitize=address,undefined.

set -u
HERE=$(cd "$(dirname "$0")" && pwd)
BIN=${MERIT_BIN:-$HERE/../merit}
case $BIN in /*) ;; *) BIN=$(pwd)/$BIN ;; esac
WORK=$(mktemp -d 2>/dev/null || mktemp -d -t merit)
trap 'rm -rf "$WORK"' EXIT

# A run that never ends is stopped by time where `timeout` exists, and always
# by cutting its output, which ends a program stuck printing in a loop.
TIMEOUT=""
command -v timeout >/dev/null 2>&1 && TIMEOUT="timeout 10"
MAX_LINES=5000

pass=0
fail=0

# run_session INPUT DIR: run Merit in DIR with INPUT as the keyboard
run_session() {
    ( cd "$2" && $TIMEOUT "$BIN" < "$1" 2> stderr.txt; echo $? > status.txt ) \
        | head -n $MAX_LINES > "$2/stdout.txt"
}

# prepare NAME DIR: fill a fresh case folder with the save file and setup
prepare() {
    rm -rf "$2"
    mkdir -p "$2"
    [ -f "$HERE/cases/$1.data" ] && cp "$HERE/cases/$1.data" "$2/merit_data.txt"
    [ -f "$HERE/cases/$1.setup" ] && (cd "$2" && CASES="$HERE/cases" sh "$HERE/cases/$1.setup")
    return 0
}

# same EXPECTED ACTUAL LABEL: say what differs if the two files do not match
same() {
    if diff -u "$1" "$2" > "$WORK/diff.txt" 2>&1; then
        return 0
    fi
    echo "FAIL $3"
    head -n 40 "$WORK/diff.txt"
    return 1
}

for input in "$HERE"/cases/*.in; do
    name=$(basename "$input" .in)
    dir=$WORK/$name
    prepare "$name" "$dir"
    run_session "$input" "$dir"

    ok=1
    sed 's/backup\.[0-9][0-9]*/backup.TIME/g' "$dir/stdout.txt" > "$dir/screen.txt"
    same "$HERE/cases/$name.out" "$dir/screen.txt" "$name: screen" || ok=0
    if [ -f "$HERE/cases/$name.err" ]; then
        sed 's/backup\.[0-9][0-9]*/backup.TIME/g' "$dir/stderr.txt" > "$dir/errors.txt"
        same "$HERE/cases/$name.err" "$dir/errors.txt" "$name: stderr" || ok=0
    elif [ -s "$dir/stderr.txt" ]; then
        echo "FAIL $name: printed to stderr"
        head -n 20 "$dir/stderr.txt"
        ok=0
    fi
    status=$(cat "$dir/status.txt")
    if [ "$status" != 0 ]; then
        echo "FAIL $name: exit status $status"
        ok=0
    fi
    if [ -f "$HERE/cases/$name.saved" ]; then
        same "$HERE/cases/$name.saved" "$dir/merit_data.txt" "$name: merit_data.txt" || ok=0
    fi
    if [ -f "$HERE/cases/$name.csv" ]; then
        same "$HERE/cases/$name.csv" "$dir/export.csv" "$name: export.csv" || ok=0
    fi
    if [ -f "$HERE/cases/$name.backup" ]; then
        backup=$(ls "$dir"/merit_data.txt.backup.* 2>/dev/null | head -n 1)
        same "$HERE/cases/$name.backup" "${backup:-$dir/no-backup-made}" "$name: backup" || ok=0
    fi

    # Replay with the input cut after each line, as if the user pressed Ctrl+D there
    total=$(( $(wc -l < "$input") ))
    cut=0
    while [ $cut -lt $total ]; do
        head -n $cut "$input" > "$WORK/cut.in"
        prepare "$name" "$dir/cut"
        run_session "$WORK/cut.in" "$dir/cut"
        ended=$(grep -c "Input ended, so Merit is closing." "$dir/cut/stdout.txt")
        quiet=1
        [ ! -f "$HERE/cases/$name.err" ] && [ -s "$dir/cut/stderr.txt" ] && quiet=0
        if [ "$(cat "$dir/cut/status.txt")" != 0 ] || [ $quiet = 0 ] || [ "$ended" != 1 ]; then
            echo "FAIL $name: input ending after line $cut"
            tail -n 4 "$dir/cut/stdout.txt"
            ok=0
            break
        fi
        cut=$((cut + 1))
    done

    if [ $ok = 1 ]; then
        pass=$((pass + 1))
        echo "ok   $name"
    else
        fail=$((fail + 1))
    fi
done

echo "$pass passed, $fail failed"
[ $fail = 0 ]
