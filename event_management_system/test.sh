#!/bin/sh
# Scripted checks for Kairos. Run them with: make test
#
# Each check starts the real program in its own empty folder, types answers into it,
# then looks at what it printed and what it saved. Nothing outside a temp folder is touched.
#
# To run the same checks against a build with sanitizers (needs gcc or clang):
#   gcc -Wall -Wextra -std=c11 -fsanitize=address,undefined -g -o /tmp/kairos_asan event_manager.c
#   KAIROS=/tmp/kairos_asan sh test.sh
#
# Needs a POSIX shell: Linux, macOS, or Git Bash on Windows.

KAIROS=${KAIROS:-./event_manager}
case "$KAIROS" in
    /*) ;;
    *) KAIROS="$(pwd)/$KAIROS" ;;   # each check runs in its own folder, so use the full path
esac
if [ ! -x "$KAIROS" ]; then
    echo "Build Kairos first (make), or set KAIROS to the program to test."
    exit 1
fi

WORK=$(mktemp -d) || exit 1
trap 'rm -rf "$WORK"' EXIT

# Stop a stuck check after 10 seconds where the timeout command exists
if command -v timeout >/dev/null 2>&1; then LIMIT="timeout 10"; else LIMIT=""; fi

passed=0
failed=0
pass() { passed=$((passed + 1)); }
fail() { failed=$((failed + 1)); echo "FAIL $1"; }

# run NAME INPUT
# Runs Kairos in $WORK/NAME and types INPUT, a printf format where \n means pressing Enter.
# Files already in that folder (an account, saved events) are used as they are.
# Output may not grow past about 500 KB, so a program that loops forever fails the check
# instead of filling the disk.
run() {
    mkdir -p "$WORK/$1"
    printf "$2" > "$WORK/$1/in.txt"
    (cd "$WORK/$1" && ulimit -f 1000 && $LIMIT "$KAIROS" < in.txt > out.txt 2>&1)
    echo $? > "$WORK/$1/status"
    # Builds made with -fsanitize report memory errors and undefined behavior in the output
    if grep -qE 'Sanitizer|runtime error' "$WORK/$1/out.txt"; then
        fail "$1: sanitizer report"
        grep -A12 -E 'Sanitizer|runtime error' "$WORK/$1/out.txt" | sed -n '1,30p'
    fi
}

# account NAME: give check NAME the account made by the first check (tester / secret1)
account() {
    mkdir -p "$WORK/$1"
    cp "$WORK/setup/credentials.bin" "$WORK/$1/"
}

# events NAME FROM: give check NAME the account and saved events from check FROM
events() {
    mkdir -p "$WORK/$1"
    cp "$WORK/$2/credentials.bin" "$WORK/$2/events.bin" "$WORK/$1/"
}

# saw NAME TEXT: check NAME printed TEXT
saw() {
    if grep -qF -- "$2" "$WORK/$1/out.txt"; then pass; else fail "$1: expected to see: $2"; fi
}

# not_saw NAME TEXT: check NAME never printed TEXT
not_saw() {
    if grep -qF -- "$2" "$WORK/$1/out.txt"; then fail "$1: did not expect: $2"; else pass; fi
}

# near NAME HEADING TEXT: TEXT appears within the 3 lines after HEADING
near() {
    if awk -v h="$2" -v t="$3" 'left > 0 { if (index($0, t)) found = 1; left-- }
        index($0, h) { left = 3 } END { exit !found }' "$WORK/$1/out.txt"; then
        pass
    else
        fail "$1: expected '$3' under '$2'"
    fi
}

# count NAME TEXT COUNT: check NAME printed TEXT on exactly COUNT lines
count() {
    count=$(grep -cF -- "$2" "$WORK/$1/out.txt")
    if [ "$count" -eq "$3" ]; then pass; else fail "$1: saw '$2' $count times, expected $3"; fi
}

# exited NAME CODE: check NAME ended with this exit code
exited() {
    code=$(cat "$WORK/$1/status")
    if [ "$code" = "$2" ]; then pass; else fail "$1: exit code $code, expected $2"; fi
}

# size NAME FILE BYTES: a file left by check NAME has this many bytes
size() {
    if [ -f "$WORK/$1/$2" ] && [ "$(wc -c < "$WORK/$1/$2")" -eq "$3" ]; then
        pass
    else
        fail "$1: expected $2 to be $3 bytes"
    fi
}

# same NAME FILE COPY: a file left by check NAME is byte for byte the same as COPY
same() {
    if cmp -s "$WORK/$1/$2" "$3"; then pass; else fail "$1: $2 changed"; fi
}

# zeros COUNT: print COUNT zero bytes
zeros() {
    dd if=/dev/zero bs=1 count="$1" 2>/dev/null
}

LOGIN='tester\nsecret1\n'

# ---------------------------------------------------------------------------
# Normal use
# ---------------------------------------------------------------------------

run setup "$LOGIN"
saw setup 'Account created.'
exited setup 0
size setup credentials.bin 40

account wrong
run wrong 'tester\nnot-it\n'
saw wrong 'Incorrect username or password.'
exited wrong 0

account normal
run normal "${LOGIN}1\n2026 12 20\nbirthday\nfamily\nMom\n1\n2026 11 2\nanniversary\nfriend\nSam and Lee\n4\nfamily\n5\n2026 11 2\n0\n"
count normal 'Event added.' 2
near normal "Events in category 'family':" 'Event name: Mom'
near normal 'Events on 2026-11-02:' 'Event name: Sam and Lee'
saw normal 'Thanks for using Kairos.'
exited normal 0
size normal events.bin 148

events edit normal
run edit "${LOGIN}2\nMom\n2026 12 21\nbirthday\nfamily\nMum\n3\nSam and Lee\n3\nSam and Lee\n4\nfamily\n0\n"
saw edit 'Event updated.'
saw edit 'Event deleted.'
saw edit 'Event not found.'
near edit "Events in category 'family':" 'Event date: 2026-12-21'
exited edit 0
size edit events.bin 76

# An event dated today shows under recent and upcoming events
account recent
run recent "${LOGIN}1\n$(date '+%Y %m %d')\nbirthday\nfamily\nToday\n6\n0\n"
near recent 'Recent and upcoming events:' 'Event name: Today'

# ---------------------------------------------------------------------------
# End of input (Ctrl-D, or the end of a piped file) at every question
# ---------------------------------------------------------------------------

# Before logging in: Kairos stops without making an account
run eof_setup_user ''
run eof_setup_pass 'tester\n'
account eof_login_user
run eof_login_user ''
account eof_login_pass
run eof_login_pass 'tester\n'
for name in eof_setup_user eof_setup_pass eof_login_user eof_login_pass; do
    saw $name 'Exiting'
    exited $name 0
done

# After logging in: Kairos saves and exits the same way as option 0
n=0
for keys in '' '1\n' '1\n2026 12 20\n' '1\n2026 12 20\nbirthday\n' '1\n2026 12 20\nbirthday\nfamily\n' \
            '2\n' '2\nMom\n' '2\nMom\n2026 12 22\n' '2\nMom\n2026 12 22\nparty\n' \
            '2\nMom\n2026 12 22\nparty\nfamily\n' '3\n' '4\n' '5\n'; do
    n=$((n + 1))
    events eof_menu_$n normal
    run eof_menu_$n "${LOGIN}${keys}"
    saw eof_menu_$n 'Thanks for using Kairos.'
    exited eof_menu_$n 0
    # an event that was only half typed in is never added or changed
    same eof_menu_$n events.bin "$WORK/normal/events.bin"
done

# ---------------------------------------------------------------------------
# Bad input: letters, long lines, empty lines, impossible dates
# ---------------------------------------------------------------------------

account letters
run letters "${LOGIN}abc\n99999999999999999999\n3x\n1\nabc\n2026 12 20\nbirthday\nfamily\nMom\n4\nfamily\n0\n"
count letters 'Invalid command.' 3
saw letters 'That is not a real date.'
near letters "Events in category 'family':" 'Event name: Mom'
not_saw letters 'Event name: family'

LONG=$(printf '%5000s' '' | tr ' ' x)
account long
run long "${LOGIN}1\n2026 12 20\n${LONG}\nbirthday\nfamily\n${LONG}\nabcdefghijklmnopqrs\n4\nfamily\n${LONG}\n0\n"
count long 'Too long. Use up to 19 characters.' 2
near long "Events in category 'family':" 'Event name: abcdefghijklmnopqrs'
saw long 'Event type: birthday'
count long 'Invalid command.' 1

account empty
run empty "${LOGIN}\n1\n2026 12 20\n\nbirthday\n   \nfamily\nMom\n4\nfamily\n0\n"
count empty 'Please type something.' 2
count empty 'Invalid command.' 1
near empty "Events in category 'family':" 'Event name: Mom'

account dates
run dates "${LOGIN}1\n2026 2 30\n2025 2 29\n2026 13 1\n0 1 1\n2026 12\n2026 -5 1\n2024 2 29\nbirthday\nleap\nLeap Day\n1\n2026-05-01\nbirthday\nfamily\nMay Day\n5\n2026/05/01\n4\nleap\n0\n"
count dates 'That is not a real date.' 6
near dates "Events in category 'leap':" 'Event date: 2024-02-29'
near dates 'Events on 2026-05-01:' 'Event name: May Day'

# ---------------------------------------------------------------------------
# Saving and loading
# ---------------------------------------------------------------------------

# The account file holds the username, the password and zeros, never leftover memory
{ printf 'tester'; zeros 14; printf 'secret1'; zeros 13; } > "$WORK/expected_credentials.bin"
same setup credentials.bin "$WORK/expected_credentials.bin"

# The events file holds KRS1, then for each event the year, month and day as 4 byte numbers
# (low byte first, as on x86 and ARM) and the three texts, each padded with zeros to 20 bytes
account bytes
run bytes "${LOGIN}1\n2026 12 20\nbirthday\nfamily\nMom\n0\n"
{ printf 'KRS1\352\007\000\000\014\000\000\000\024\000\000\000birthday'; zeros 12
  printf 'family'; zeros 14; printf 'Mom'; zeros 17; } > "$WORK/expected_events.bin"
same bytes events.bin "$WORK/expected_events.bin"

# After a restart, edit still changes the newest of two events with the same name
account order
run order "${LOGIN}1\n2026 1 1\nbirthday\nold\nParty\n1\n2026 1 2\nbirthday\nnew\nParty\n0\n"
events order2 order
run order2 "${LOGIN}2\nParty\n2026 3 3\nbirthday\nedited\nParty\n4\nold\n4\nnew\n0\n"
near order2 "Events in category 'old':" 'Event date: 2026-01-01'
near order2 "Events in category 'new':" 'No events found'

# A save that cannot be written keeps the last saved events and says so
events savefail normal
mkdir "$WORK/savefail/events.bin.tmp"
run savefail "${LOGIN}1\n2026 12 25\nholiday\nfamily\nDinner\n0\n"
count savefail 'Could not save database' 2
same savefail events.bin "$WORK/normal/events.bin"
exited savefail 1

# A new account that cannot be saved is not reported as made
mkdir -p "$WORK/credfail/credentials.bin.tmp"
run credfail "$LOGIN"
saw credfail 'Could not access credentials'
not_saw credfail 'Account created.'

# The same on a full disk, where the file opens but nothing can be written to it.
# A file size limit of 0 stands in for the full disk, where the shell supports one.
if (ulimit -f 0) 2>/dev/null; then
    events fulldisk normal
    printf "${LOGIN}4\nfamily\n0\n" > "$WORK/fulldisk/in.txt"
    # The output goes through a pipe, which the limit does not cover
    (cd "$WORK/fulldisk" && trap '' XFSZ && ulimit -f 0 && "$KAIROS" < in.txt 2>&1; echo "exit code $?") \
        | cat > "$WORK/fulldisk/out.txt"
    saw fulldisk 'Could not save database'
    saw fulldisk 'exit code 1'
    same fulldisk events.bin "$WORK/normal/events.bin"
fi

# ---------------------------------------------------------------------------
# Damaged save files
# ---------------------------------------------------------------------------

# An empty or cut off account file asks for a new account instead of refusing every login
for kind in empty short; do
    mkdir -p "$WORK/cred_$kind"
    if [ $kind = short ]; then
        dd if="$WORK/setup/credentials.bin" bs=1 count=10 2>/dev/null > "$WORK/cred_$kind/credentials.bin"
    else
        : > "$WORK/cred_$kind/credentials.bin"
    fi
    run cred_$kind "$LOGIN"
    saw cred_$kind 'Could not read credentials.bin.'
    saw cred_$kind 'Account created.'
    size cred_$kind credentials.bin 40
done

# An events file that stops part way through an event is left alone, and Kairos says why
mkdir -p "$WORK/cut"
cp "$WORK/setup/credentials.bin" "$WORK/cut/"
dd if="$WORK/normal/events.bin" bs=1 count=100 2>/dev/null > "$WORK/cut/events.bin"
cp "$WORK/cut/events.bin" "$WORK/cut_copy.bin"
run cut "${LOGIN}0\n"
saw cut 'Could not read events.bin.'
exited cut 1
same cut events.bin "$WORK/cut_copy.bin"

# So is a file that is not a Kairos file at all
account junk
printf '%100s' '' | tr ' ' '#' > "$WORK/junk/events.bin"
run junk "${LOGIN}0\n"
saw junk 'Could not read events.bin.'
exited junk 1

# An empty events file just means no events
account none
: > "$WORK/none/events.bin"
run none "${LOGIN}4\nfamily\n0\n"
saw none 'No events found'
exited none 0

# Text with no end marker stops at 19 characters instead of running into the next field
account noend
{ printf 'KRS1\352\007\000\000\014\000\000\000\024\000\000\000'
  printf '%20s' '' | tr ' ' T; printf '%20s' '' | tr ' ' C; printf '%20s' '' | tr ' ' N; } > "$WORK/noend/events.bin"
run noend "${LOGIN}5\n2026 12 20\n0\n"
saw noend 'Event name: NNNNNNNNNNNNNNNNNNN'
not_saw noend 'NNNNNNNNNNNNNNNNNNNN'
not_saw noend 'TC'

# ---------------------------------------------------------------------------
# Messages
# ---------------------------------------------------------------------------

account messages
run messages "${LOGIN}9\n0\n"
saw messages 'Kairos: Personal Event Tracker'
# No em dash: the Windows console and some other terminals show it as junk characters
not_saw messages "$(printf '\342\200\224')"
saw messages 'Invalid command.'
# "Exiting....." ends its line, so the shell prompt starts on a new one
if [ "$(tail -c 1 "$WORK/setup/out.txt" | od -An -c | tr -d ' ')" = '\n' ]; then
    pass
else
    fail "setup: the output does not end with a new line"
fi

echo "$passed passed, $failed failed"
[ "$failed" -eq 0 ]
