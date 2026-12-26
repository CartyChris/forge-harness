#!/usr/bin/env python3
"""Run every tests/t_*.py against a built HTML in parallel and print one line per suite.
usage: run_all.py [abs html] [-j N] [--only a,b] [--monaco DIR]   exit 1 if any suite fails"""
import sys, os, glob, subprocess, time, concurrent.futures as cf
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = sys.argv[1:]
def opt(name, d=None):
    if name in args:
        i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
    return d
J = int(opt('-j', str(max(2, (os.cpu_count() or 2)))))
only = opt('--only'); monaco = opt('--monaco', os.environ.get('MONACO_PKG', ''))
html = os.path.abspath(args[0]) if args else os.path.join(ROOT, 'dist', 'ds-forge.html')
tests = sorted(glob.glob(os.path.join(ROOT, 'tests', 't_*.py')))
if only: tests = [t for t in tests if os.path.basename(t)[:-3] in only.split(',')]
# slow / GPU suites first so the pool stays full
tests.sort(key=lambda t: (0 if any(k in t for k in ('shaders', 'wallpapers', 'observe', 'apps', 'freefallback')) else 1, t))
def run(t):
    n = os.path.basename(t)[:-3]; cmd = [sys.executable, t, html] + ([monaco] if n == 't_ide_ghost' and monaco else [])
    t0 = time.time()
    for attempt in (1, 2):   # one retry: timing-sensitive suites can lose a race on a busy 2-core box; a retry is always reported
        try: p = subprocess.run(cmd, capture_output=True, text=True, timeout=240); out = p.stdout + p.stderr; rc = p.returncode
        except subprocess.TimeoutExpired as e: out = (e.stdout or b'').decode() if isinstance(e.stdout, bytes) else (e.stdout or ''); out += '\nTIMEOUT'; rc = 124
        if rc == 0: break
    bad = [l for l in out.splitlines() if l.startswith('FAIL ') or 'TIMEOUT' in l or 'Error' in l][:6]
    return n, rc, attempt, time.time() - t0, sum(l.startswith('PASS') for l in out.splitlines()), bad, 'SKIP' in out
t0 = time.time(); failed = []
with cf.ThreadPoolExecutor(J) as ex:
    for n, rc, att, dt, ok, bad, skip in ex.map(run, tests):
        print(('ok  ' if rc == 0 else 'FAIL') + ' %-18s %3d checks %5.1fs%s%s' % (n, ok, dt, ' (retried)' if att > 1 else '', ' (skipped)' if skip else ''), flush=True)
        for b in bad if rc else []: print('      ' + b[:260], flush=True)
        if rc: failed.append(n)
print('\n%d suites in %.0fs — FAILED: %s' % (len(tests), time.time() - t0, ', '.join(failed) or 'none')); sys.exit(1 if failed else 0)
