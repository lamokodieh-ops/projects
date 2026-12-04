#!/usr/bin/env python3
# Prism helper for Claude Code on macOS and Linux: a Chrome/Edge native messaging host
# (com.prism.claude). Same protocol and rules as prism-claude-host.ps1, the Windows host:
# - stdout carries only framed replies (4-byte native-order length + UTF-8 JSON);
# - claude runs with no tools, no MCP servers, no settings files, no CLAUDE.md and no saved session,
#   in a new empty temp folder that is deleted before the reply is written;
# - the prompt goes to claude on stdin; the only file written is system.txt in that folder;
# - nothing is logged.
# install-posix.sh copies this file and puts the absolute path of python3 on the first line.
import json
import os
import queue
import re
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import threading
import time

HOST_VERSION = '1.0.0'
MAX_FRAME = 4194304
MAX_INPUT = 300000
MAX_REPLY = 1000000
HOST_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_RE = re.compile(r'^[a-z0-9][a-z0-9.-]{0,63}$')
ENV_DROP = ('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'PRISM_ORIGIN')
ENV_SET = ('CLAUDE_CODE_SAFE_MODE', 'CLAUDE_CODE_DISABLE_CLAUDE_MDS', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY',
           'CLAUDE_CODE_SKIP_PROMPT_HISTORY', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC')
# Same flags as the Windows host (see Get-RunArguments there for why each is here).
RUN_ARGS = ['--system-prompt-file', 'system.txt', '--tools', '', '--disallowedTools', '*',
            '--strict-mcp-config', '--mcp-config', 'mcp.json', '--setting-sources', '',
            '--permission-mode', 'dontAsk', '--disable-slash-commands', '--no-session-persistence', '--max-turns', '1']

MESSAGES = {
    'not-installed': "Claude Code isn't installed on this computer, or Prism can't find it. Install it (code.claude.com/docs/en/setup), run claude once to sign in, then try again.",
    'not-signed-in': "Claude Code isn't signed in. Open a terminal, run claude and sign in with your Claude account, then try again.",
    'no-access': "Your Claude account can't use Claude Code. Your plan or school may not include it. The claude.ai route still works.",
    'limit': "You've reached your Claude usage limit for now. Try again later, or use the claude.ai route.",
    'too-large': 'This request is too large for Claude Code through Prism. The limit is 300 KB of text.',
    'reply-too-large': "Claude Code's answer was too large to pass back to Chrome (over 1 MB).",
    'unknown': "The Prism helper didn't understand this request. Update Prism and the helper, then try again.",
    'old': 'Your Claude Code is older than this helper expects. Run claude update in a terminal, then try again.',
}

out = sys.stdout.buffer
inbox = queue.Queue()     # ('frame', bytes) | ('too-large', None) | ('eof', None)
eof = threading.Event()   # set when Chrome closes our stdin: the port is gone


def reader():
    # Reads frames on its own thread, so a run can notice Chrome going away while claude works.
    inp = sys.stdin.buffer
    while True:
        head = inp.read(4)
        if len(head) < 4:
            break
        (n,) = struct.unpack('=I', head)
        if n > MAX_FRAME:
            inbox.put(('too-large', None))   # the body is never read
            break
        body = inp.read(n) if n else b''
        if len(body) < n:
            break
        inbox.put(('frame', body))
    eof.set()
    inbox.put(('eof', None))


def send(obj):
    data = json.dumps(obj, ensure_ascii=False).encode('utf-8', 'replace')
    if len(data) > MAX_REPLY:
        data = json.dumps(failure(obj.get('id'), 'too-large', MESSAGES['reply-too-large'])).encode('utf-8')
    out.write(struct.pack('=I', len(data)) + data)
    out.flush()


def failure(id_, code, message):
    return {'ok': False, 'id': id_, 'error': code, 'message': message}


def path_dirs():
    dirs = []
    for d in os.environ.get('PATH', '').split(os.pathsep):
        d = d.strip()
        if d.startswith('/') and d not in dirs:   # relative entries would resolve against the cwd
            dirs.append(d)
    return dirs


def find_claude():
    # Chrome started from the Dock or a desktop menu has a short PATH, so the usual install folders follow.
    home = os.path.expanduser('~')
    extra = [os.path.join(home, '.local/bin'), os.path.join(home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin']
    for d in path_dirs() + extra:
        p = os.path.join(d, 'claude')
        if os.path.isfile(p) and os.access(p, os.X_OK):
            return p
    return None


def child_env():
    env = {k: v for k, v in os.environ.items() if k not in ENV_DROP}
    for k in ENV_SET:
        env[k] = '1'
    home = os.path.expanduser('~')
    extra = [os.path.join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
    env['PATH'] = os.pathsep.join(path_dirs() + [d for d in extra if d not in path_dirs()])
    return env


def run_claude(exe, args, cwd, stdin_bytes, timeout_s):
    """Returns dict(state=exited|timeout|cancelled, out, err, code)."""
    p = subprocess.Popen([exe] + args, cwd=cwd, env=child_env(), stdin=subprocess.PIPE,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    got = {'out': b'', 'err': b''}

    def pump(stream, key):
        got[key] = stream.read()

    def feed():
        try:
            p.stdin.write(stdin_bytes)
        except OSError:
            pass
        try:
            p.stdin.close()
        except OSError:
            pass

    threads = [threading.Thread(target=pump, args=(p.stdout, 'out'), daemon=True),
               threading.Thread(target=pump, args=(p.stderr, 'err'), daemon=True),
               threading.Thread(target=feed, daemon=True)]
    for t in threads:
        t.start()
    deadline = time.monotonic() + timeout_s
    state = 'exited'
    while p.poll() is None:
        if time.monotonic() >= deadline:
            state = 'timeout'
            break
        if eof.is_set():
            state = 'cancelled'
            break
        time.sleep(0.05)
    if state != 'exited':
        try:
            os.killpg(p.pid, signal.SIGKILL)   # its own session: claude and anything it started
        except OSError:
            pass
        p.wait()
    for t in threads[:2]:
        t.join(5)
    return {'state': state, 'out': got['out'].decode('utf-8', 'replace'), 'err': got['err'].decode('utf-8', 'replace'), 'code': p.returncode}


def new_run_folder():
    return tempfile.mkdtemp(prefix='prism-claude-')


def remove_old_run_folders():
    base = tempfile.gettempdir()
    try:
        for name in os.listdir(base):
            path = os.path.join(base, name)
            if name.startswith('prism-claude-') and os.path.isdir(path) and not os.path.islink(path) \
                    and time.time() - os.path.getmtime(path) > 7200 and os.stat(path).st_uid == os.getuid():
                shutil.rmtree(path, ignore_errors=True)
    except OSError:
        pass


def read_json(text):
    try:
        return json.loads(text)
    except ValueError:
        pass
    for line in reversed((text or '').splitlines()):
        line = line.strip()
        if line.startswith('{'):
            try:
                return json.loads(line)
            except ValueError:
                pass
    return None


def first_line(text, limit):
    for line in (text or '').splitlines():
        line = line.strip()
        if line:
            return line if len(line) <= limit else line[:limit] + '...'
    return ''


def error_kind(text):
    t = text.lower()
    if re.search(r"oauth_org_not_allowed|not allowed for this organi[sz]ation|organi[sz]ation (does not|doesn't) have access|does not have access to claude code|not (available|included) (on|in|with) your (plan|subscription)|account_on_hold|account is on hold|disabled for your organi[sz]ation", t):
        return 'no-access'
    if re.search(r'not logged in|run /login|invalid api key|authentication_failed|authentication failed|oauth token (has )?expired|token (has )?expired|unauthori[sz]ed|\b401\b|please log ?in|log in again|sign in again', t):
        return 'not-signed-in'
    if re.search(r'usage limit|limit reached|hit your limit|rate.?limit|\b429\b|out of (extra )?usage|credit balance|weekly limit|5-hour limit|session limit|billing_error|quota', t):
        return 'limit'
    return 'failed'


class RunLock:
    """One run at a time for this user, across host processes (flock on a file next to the host)."""

    def __init__(self):
        self.f = None

    def acquire(self, deadline):
        import fcntl
        self.f = open(os.path.join(HOST_DIR, 'run.lock'), 'a')
        while True:
            try:
                fcntl.flock(self.f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return 'ok'
            except OSError:
                pass
            if time.monotonic() >= deadline:
                return 'timeout'
            if eof.is_set():
                return 'cancelled'
            time.sleep(0.2)

    def release(self):
        if self.f:
            self.f.close()   # closing drops the lock
            self.f = None


def ping():
    r = {'ok': True, 'type': 'pong', 'host': HOST_VERSION, 'platform': 'posix',
         'claude': {'found': False, 'path': None, 'version': None}, 'signedIn': None, 'auth': None,
         'apiKeyInEnv': bool(os.environ.get('ANTHROPIC_API_KEY') or os.environ.get('ANTHROPIC_AUTH_TOKEN')), 'ready': False}
    exe = find_claude()
    if not exe:
        r.update(error='not-installed', message=MESSAGES['not-installed'])
        return r
    r['claude'].update(found=True, path=exe)
    d = new_run_folder()
    try:
        v = run_claude(exe, ['--version'], d, b'', 20)
        if v['state'] == 'cancelled':
            return 'cancelled'
        if v['state'] == 'exited' and v['code'] == 0:
            r['claude']['version'] = first_line(v['out'], 60)
        a = run_claude(exe, ['auth', 'status'], d, b'', 20)
        if a['state'] == 'cancelled':
            return 'cancelled'
        if a['state'] == 'exited':
            j = read_json(a['out'])
            if isinstance(j, dict) and j.get('authMethod') is not None:
                r['auth'] = str(j['authMethod'])
            if a['code'] == 0:
                r['signedIn'] = True
            elif a['code'] == 1 and isinstance(j, dict):
                r['signedIn'] = False
            if r['auth'] == 'none':
                r['signedIn'] = False
    finally:
        shutil.rmtree(d, ignore_errors=True)
    if r['signedIn'] is False:
        r.update(error='not-signed-in', message=MESSAGES['not-signed-in'])
    else:
        r['ready'] = True
        name = 'Claude Code ' + r['claude']['version'] if r['claude']['version'] else 'Claude Code'
        r['message'] = name + (' is ready.' if r['signedIn'] else " is installed. Prism couldn't check the sign-in; a test run will tell.")
    return r


def get_id(v):
    if isinstance(v, str) and len(v) <= 100:
        return v
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    return None


def run(msg):
    id_ = get_id(msg.get('id'))
    prompt, system, model = msg.get('prompt'), msg.get('system'), msg.get('model')
    bad = failure(id_, 'unknown', MESSAGES['unknown'])
    if not isinstance(prompt, str) or not prompt.strip():
        return bad
    if system is not None and not isinstance(system, str):
        return bad
    if model is None or model == '':
        model = ''
    elif not isinstance(model, str) or not MODEL_RE.match(model):
        return bad
    timeout_s = 180
    if msg.get('timeoutSec') is not None:
        try:
            timeout_s = int(round(float(msg['timeoutSec'])))
        except (TypeError, ValueError):
            return bad
    timeout_s = min(600, max(10, timeout_s))
    if not system or not system.strip():
        system = 'Reply with the text the user asks for, and nothing else.'
    prompt_bytes = prompt.encode('utf-8', 'replace')
    if len(prompt_bytes) + len(system.encode('utf-8', 'replace')) > MAX_INPUT:
        return failure(id_, 'too-large', MESSAGES['too-large'])

    start = time.monotonic()
    deadline = start + timeout_s
    lock = RunLock()
    got = lock.acquire(deadline)
    if got == 'cancelled':
        lock.release()
        return 'cancelled'
    if got == 'timeout':
        lock.release()
        return failure(id_, 'timeout', 'Another Claude Code request was still running. Try again in a moment.')
    try:
        exe = find_claude()
        if not exe:
            return failure(id_, 'not-installed', MESSAGES['not-installed'])
        d = new_run_folder()
        try:
            with open(os.path.join(d, 'system.txt'), 'w', encoding='utf-8') as f:
                f.write(system)
            with open(os.path.join(d, 'mcp.json'), 'w', encoding='utf-8') as f:
                f.write('{"mcpServers":{}}')
            args = ['-p', '--output-format', 'json'] + (['--model', model] if model else []) + RUN_ARGS
            try:
                res = run_claude(exe, args, d, prompt_bytes, max(0.1, deadline - time.monotonic()))
            except OSError as e:
                return failure(id_, 'failed', "Prism couldn't start Claude Code: " + first_line(str(e), 160))
        finally:
            shutil.rmtree(d, ignore_errors=True)
    finally:
        lock.release()

    if res['state'] == 'cancelled':
        return 'cancelled'
    if res['state'] == 'timeout':
        return failure(id_, 'timeout', 'Claude Code took longer than %d seconds, so Prism stopped it. Try again, or allow more time.' % timeout_s)
    j = read_json(res['out'])
    is_result = isinstance(j, dict) and j.get('type') == 'result'
    if is_result and j.get('is_error') is not True and res['code'] == 0 and isinstance(j.get('result'), str) and j['result'].strip():
        reply = {'ok': True, 'id': id_, 'text': j['result'], 'model': model, 'ms': int((time.monotonic() - start) * 1000)}
        if isinstance(j.get('modelUsage'), dict) and j['modelUsage']:
            reply['model'] = str(next(iter(j['modelUsage'])))
        u = j.get('usage')
        if isinstance(u, dict):
            reply['usage'] = {'input_tokens': int(u.get('input_tokens') or 0), 'output_tokens': int(u.get('output_tokens') or 0)}
        if isinstance(j.get('total_cost_usd'), (int, float)):
            reply['costUsd'] = float(j['total_cost_usd'])
        return reply
    said = j['result'] if is_result and isinstance(j.get('result'), str) else ''
    if re.search(r'unknown option|unknown command|unrecognized option', res['err']):
        return failure(id_, 'failed', MESSAGES['old'])
    kind = error_kind(said + '\n' + res['err'] + '\n' + res['out'])
    if kind != 'failed':
        return failure(id_, kind, MESSAGES[kind])
    detail = first_line(said, 160) or first_line(res['err'], 160)
    if is_result and j.get('subtype') == 'error_max_turns':
        detail = 'it stopped after one turn'
    if is_result and j.get('is_error') is not True and res['code'] == 0:
        detail = 'the answer was empty'
    return failure(id_, 'failed', "Claude Code couldn't finish this request" + (': ' + detail if detail else '.'))


def handle(body):
    try:
        msg = json.loads(body.decode('utf-8', 'replace'))
    except ValueError:
        msg = None
    if not isinstance(msg, dict):
        return failure(None, 'unknown', MESSAGES['unknown'])
    if msg.get('type') == 'ping':
        return ping()
    if msg.get('type') == 'run':
        return run(msg)
    return failure(get_id(msg.get('id')), 'unknown', MESSAGES['unknown'])


def origin_allowed(origin):
    # Chrome passes the caller's origin as argv[1] and already checks allowed_origins; this second
    # check keeps any other caller out.
    try:
        with open(os.path.join(HOST_DIR, 'com.prism.claude.json'), encoding='utf-8') as f:
            allowed = json.load(f).get('allowed_origins') or []
        return isinstance(origin, str) and origin in allowed
    except (OSError, ValueError, AttributeError):
        return False


def main():
    if not origin_allowed(sys.argv[1] if len(sys.argv) > 1 else ''):
        return 1
    remove_old_run_folders()
    threading.Thread(target=reader, daemon=True).start()
    while True:
        kind, body = inbox.get()
        if kind == 'eof':
            return 0
        if kind == 'too-large':
            send(failure(None, 'too-large', MESSAGES['too-large']))
            return 0
        reply = handle(body)
        if reply == 'cancelled':
            return 0
        send(reply)


if __name__ == '__main__':
    try:
        code = main()
    except Exception:   # last resort: a framed error, no details (they could hold request text)
        try:
            send(failure(None, 'failed', 'The Prism helper hit an unexpected error.'))
        except Exception:
            pass
        code = 1
    sys.stdout.flush()
    os._exit(code)
