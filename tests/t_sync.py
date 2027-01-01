#!/usr/bin/env python3
"""Storage: two tabs at once keep each other's chats, files and settings; a lost IndexedDB connection is reopened; a failed storage
can be tried again. usage: t_sync.py <abs html>"""
import sys, os, asyncio, json, threading, http.server, functools
from playwright.async_api import async_playwright
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:700]) if not c else ''), flush=True)
    if not c: fails.append(n)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
async def main():
    f = os.path.abspath(sys.argv[1]); srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=os.path.dirname(f))); threading.Thread(target=srv.serve_forever, daemon=True).start()
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); only = sys.argv[2] if len(sys.argv) > 2 else ''
        for name, url in (('file', 'file://' + f), ('http', 'http://127.0.0.1:%d/%s' % (srv.server_port, os.path.basename(f)))):
            if only and only != name: continue
            ctx = await b.new_context(); errs = []
            async def tab():
                p = await ctx.new_page(); p.set_default_timeout(15000); p.on('pageerror', lambda e: errs.append(str(e))); await p.goto(url); await p.wait_for_function('window.DS && DS.ready'); return p
            A = await tab(); await A.evaluate("""async () => { const s = DS.store; s.settings().forceSim = true; s.settings().permission = 'unrestricted'; for (const n of ['one', 'two', 'three']) { const t = s.newThread(n); t.messages.push({ id: n, role: 'user', content: n, ts: 1 }); } await DS.fs.write('/both.txt', 'v1'); await DS.fs.write('/gone.txt', 'x'); await DS.fs.write('/keep.txt', 'k'); await s.flush(); }""")
            B = await tab(); names = "DS.store.threads().map(t => t.title).sort()"
            check(name + ': the second tab sees everything', await B.evaluate(names) == ['one', 'three', 'two'])
            await A.evaluate("""async () => { const s = DS.store; const t = s.newThread('from A'); await new Promise(r => setTimeout(r, 5)); await DS.fs.write('/a.txt', 'A'); await DS.fs.write('/both.txt', 'v2 by A'); s.settings().maxSteps = 33; DS.store.pluginData('x.a').set('v', 1); await s.flush(); }""")
            await B.evaluate("""async () => { const s = DS.store; s.newThread('from B'); s.removeThread(s.threads().find(t => t.title === 'two').id); const t = s.threads().find(t => t.title === 'three'); t.messages.push({ id: 'n', role: 'user', content: 'more', ts: 2 }); t.updated = Date.now(); await DS.fs.write('/b.txt', 'B'); await DS.fs.remove('/gone.txt'); s.settings().fontScale = 1.1; DS.store.pluginData('x.b').set('v', 2); await s.flush(); }""")
            look = """async () => { await DS.sync.pull(); const s = DS.store; return { t: s.threads().map(t => t.title).sort(), more: (s.threads().find(t => t.title === 'three') || { messages: [] }).messages.length, f: Object.keys(s.wsFiles()).filter(p => p.length < 10).sort(), both: s.wsFiles()['/both.txt'].content, steps: s.settings().maxSteps, font: s.settings().fontScale, pd: [DS.store.pluginData('x.a').get('v'), DS.store.pluginData('x.b').get('v')], n: DS.sync.merges }; }"""
            want = {'t': ['from A', 'from B', 'one', 'three'], 'more': 2, 'both': 'v2 by A', 'steps': 33, 'font': 1.1, 'pd': [1, 2]}
            for who, p in (('B', B), ('A', A)):
                r = await p.evaluate(look); check(name + ': ' + who + ' has the work of both tabs', all(r[k] == v for k, v in want.items()) and '/a.txt' in r['f'] and '/b.txt' in r['f'] and '/gone.txt' not in r['f'] and '/keep.txt' in r['f'], r)
            r = await A.evaluate("async () => { const n = DS.sync.merges; for (let i = 0; i < 5; i++) { DS.store.activeThread().title = 'from A'; await DS.store.flush(); } return DS.sync.merges - n; }"); check(name + ': saving alone needs no merging', r == 0, r)
            r = await A.evaluate("async () => { const s = DS.store; const w = s.addWorkspace('W2'); await s.flush(); return w.id; }"); r2 = await B.evaluate("async id => { await DS.sync.pull(); const ok = DS.store.state.workspaces.some(w => w.id === id); DS.store.removeWorkspace(id); await DS.store.flush(); return ok; }", r); r3 = await A.evaluate("async id => { await DS.sync.pull(); return DS.store.state.workspaces.some(w => w.id === id); }", r); check(name + ': workspaces come and go in both', r2 and not r3, [r2, r3])
            # a chat working in A stays untouched by B, also when B is opened meanwhile
            await A.evaluate("() => { const t = DS.store.newThread('busy'); window.__t = t; window.__p = DS.agent.run(t, 'build a snake game'); }"); await A.wait_for_timeout(150); await A.evaluate("DS.store.flush()"); C = await tab()
            r = await C.evaluate("async () => { const t = DS.store.threads().find(t => t.title.startsWith('build a snake') || t.title === 'busy'); const m = t && t.messages[t.messages.length - 1]; const o = { found: !!t, intr: !!(m && m.meta && m.meta.interrupted) }; DS.store.newThread('from C'); await DS.store.flush(); return o; }"); check(name + ': a chat at work in another tab is not called interrupted' + (' (needs locks)' if name == 'file' else ''), r['found'] and (not r['intr'] or not await A.evaluate("DS.sync.busy().then(s => s.size > 0)")), r)
            r = await A.evaluate("async () => { await window.__p; await DS.store.flush(); const m = window.__t.messages[window.__t.messages.length - 1]; return { here: DS.store.threads().includes(window.__t), ended: !!m.meta.endedAt, intr: !!m.meta.interrupted, n: m.parts.length, c: DS.store.threads().some(t => t.title === 'from C') }; }"); r2 = await C.evaluate("async n => { await DS.sync.pull(); const t = DS.store.threads().find(t => t.title.startsWith('build a snake')); const m = t.messages[t.messages.length - 1]; return [m.parts.length === n, !!m.meta.interrupted, '/apps/snake/index.html' in DS.store.wsFiles() || Object.keys(DS.store.wsFiles()).some(p => /snake/.test(p))]; }", r['n']); check(name + ': the run finishes whole and reaches the other tab', r['here'] and r['ended'] and not r['intr'] and r['c'] and r2 == [True, False, True], [r, r2])
            # iOS loses the connection in the background
            r = await A.evaluate("async () => { const s = DS.store; const t = s.newThread('after the drop'); const I = DS.sync.idb(); I.db.close(); await s.flush(); return { vol: !!s.volatile, kind: s.kind }; }"); D = await tab(); check(name + ': a lost connection is reopened and the save repeated', not r['vol'] and r['kind'] == 'idb' and 'after the drop' in await D.evaluate(names), r)
            r = await A.evaluate("""async () => { const s = DS.store, I = DS.sync.idb(); const open = I.open; I.open = () => Promise.reject(new Error('gone')); I.db.close(); s.newThread('saved later'); await DS.fs.write('/later.txt', 'L'); await s.flush(); const o = { vol: !!s.volatile, bar: !!document.getElementById('volatile'), btn: !!document.querySelector('#volatile [data-x=again]') }; I.open = open; document.querySelector('#volatile [data-x=again]').click(); for (let i = 0; i < 60 && s.volatile; i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 300)); o.after = !!s.volatile; o.bar2 = !!document.getElementById('volatile'); return o; }"""); E = await tab(); r2 = await E.evaluate("[DS.store.threads().some(t => t.title === 'saved later'), '/later.txt' in DS.store.wsFiles()]"); check(name + ': storage that failed can be tried again and nothing is lost', r == {'vol': True, 'bar': True, 'btn': True, 'after': False, 'bar2': False} and r2 == [True, True], [r, r2])
            check(name + ': no page errors', not errs, errs); await ctx.close()
        await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
