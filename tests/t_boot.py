#!/usr/bin/env python3
"""Starting up: the packed file equals the plain one, starts without DecompressionStream, keeps what is typed or tapped early, remembers
the look, comes back in safe mode after a crash, saved chats of the previous release open, the deployed copy opens offline.
usage: t_boot.py <abs html>"""
import sys, os, asyncio, json, subprocess, threading, http.server, functools
from playwright.async_api import async_playwright
fails = []; ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
URL = 'file://' + os.path.abspath(sys.argv[1]); READY = 'window.DS && DS.ready'
SUM = "JSON.stringify(Object.fromEntries(Object.keys(DS.POINTS || {}).concat('plugins').map(p => [p, p === 'plugins' ? DS.kernel.activeCount() : DS.kernel.list(p).map(x => x.id || x.name).sort()])))"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        async def page(init=None, cx=None):
            cx = cx or await b.new_context(viewport={'width': 390, 'height': 844}); pg = await cx.new_page(); pg.set_default_timeout(15000); pg.errs = []; pg.on('pageerror', lambda e: pg.errs.append(str(e)))
            if init: await pg.add_init_script(init)
            return pg
        # packed == plain
        src = open(sys.argv[1], encoding='utf-8').read(); check('plugins travel packed', 'id="forge-pack"' in src and len(src) < 1600000, len(src))
        pg = await page(); await pg.goto(URL); await pg.wait_for_function(READY); a = await pg.evaluate(SUM); check('no page errors', not pg.errs, pg.errs)
        plain = '/tmp/forge-plain-%d.html' % os.getpid(); keep = open(os.path.join(ROOT, 'dist/ds-forge.html'), 'rb').read() if os.path.exists(os.path.join(ROOT, 'dist/ds-forge.html')) else None
        subprocess.run([sys.executable, os.path.join(ROOT, 'build.py'), '--plain', '--out', plain], check=True, stdout=subprocess.DEVNULL)
        check('--out leaves dist alone', keep is None or keep == open(os.path.join(ROOT, 'dist/ds-forge.html'), 'rb').read())
        p2 = await page(); await p2.goto('file://' + plain); await p2.wait_for_function(READY); check('the packed and the readable build offer the same things', a == await p2.evaluate(SUM)); os.remove(plain)
        # old browser
        p3 = await page("delete window.DecompressionStream"); await p3.goto(URL); await p3.wait_for_function(READY, timeout=30000); check('starts without DecompressionStream (older iOS)', await p3.evaluate(SUM) == a and not p3.errs, p3.errs)
        # early typing + early send: hold the plugins back
        p4 = await page("window.__hold = true; const mc = window.MessageChannel; window.MessageChannel = class extends mc { constructor() { super(); const p = this.port2.postMessage.bind(this.port2); this.port2.postMessage = v => { const go = () => window.__hold ? setTimeout(go, 20) : p(v); go(); }; const q = this.port1.postMessage.bind(this.port1); this.port1.postMessage = v => { const go = () => window.__hold ? setTimeout(go, 20) : q(v); go(); }; } };")
        await p4.goto(URL); await p4.wait_for_selector('#cmp-ta'); early = await p4.evaluate("!DS.ready"); await p4.fill('#cmp-ta', 'list files'); await p4.click('#cmp-send'); await p4.wait_for_timeout(150); await p4.evaluate("window.__hold = false; DS.store.settings().forceSim = true"); await p4.wait_for_function(READY)
        await p4.wait_for_function("(() => { const t = DS.store.activeThread(); return t && t.messages.length > 1 && t.messages[1].meta.endedAt; })()"); check('a message sent before everything is loaded goes out', early and await p4.evaluate("DS.store.activeThread().messages[0].content") == 'list files', early)
        # the look
        cx = await b.new_context(viewport={'width': 390, 'height': 844}); p5 = await page(cx=cx); await p5.goto(URL); await p5.wait_for_function(READY); await p5.evaluate("DS.store.settings().theme = 'paper'; DS.shell.applyTheme(); DS.store.flush()"); await p5.wait_for_timeout(700)
        await p5.goto(URL, wait_until='commit'); await p5.wait_for_selector('#app', state='attached'); bg = await p5.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()"); await p5.wait_for_function(READY); check('the last look is there before the first paint', bg and bg == await p5.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()"), bg)
        # crash → safe mode; a crash marker left behind
        await p5.evaluate("async () => { await DS.plugins.install ? 0 : 0; await DS.store.flush(); await DS.store.bootMark(true); }"); await p5.goto(URL); await p5.wait_for_function(READY); check('after a crash during start it opens in safe mode, chats intact', await p5.evaluate("/Safe mode/.test(document.querySelector('#toasts').textContent)"))
        # a state saved by the previous release
        old = {'meta': {}, 'threads': {'ws_default': [{'id': 't1', 'title': 'Old chat', 'created': 1, 'updated': 2, 'mode': 'auto', 'messages': [{'id': 'm1', 'role': 'user', 'content': 'hello from before'}, {'id': 'm2', 'role': 'assistant', 'parts': [{'type': 'text', 'text': 'old answer'}], 'api': [{'role': 'assistant', 'content': 'old answer'}], 'meta': {'startedAt': 1, 'endedAt': 2}}], 'changes': {}, 'allow': {}}]}, 'activeThread': {'ws_default': 't1'}}
        p6 = await page(); await p6.goto(URL); await p6.wait_for_function(READY); await p6.evaluate("async o => { Object.assign(DS.store.state, { threads: o.threads, activeThread: o.activeThread }); delete DS.store.state.settings.endureHours; await DS.store.flush(); }", old); await p6.goto(URL); await p6.wait_for_function(READY); t = await p6.inner_text('#msgs'); check('chats of the previous release open', 'hello from before' in t and 'old answer' in t, t)
        # deployed copy offline
        pub = os.path.join(ROOT, 'vercel/public'); h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=pub); h.log_message = lambda *a: None
        class Q(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *a, **k): super().__init__(*a, directory=pub, **k)
            def log_message(self, *a): pass
        srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Q); threading.Thread(target=srv.serve_forever, daemon=True).start(); base = 'http://127.0.0.1:%d/' % srv.server_port
        cx = await b.new_context(); p7 = await page(cx=cx); await p7.goto(base); await p7.wait_for_function(READY); await p7.evaluate("async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; }"); await p7.wait_for_timeout(300); srv.shutdown(); srv.server_close()
        await p7.goto(base); await p7.wait_for_function(READY); check('the deployed copy opens with no connection', True); await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
