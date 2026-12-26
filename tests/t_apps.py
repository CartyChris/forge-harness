#!/usr/bin/env python3
"""Apps: every starter runs clean (app_inspect in the sandbox + standalone at 390/930, real interaction, the platformer
level is finished by a bot), Preview empty state + starter picker, device sizes, error strip and Fix with AI on a broken
app (the exact error and path reach the agent; the preview reloads after the fix).
usage: t_apps.py <abs html> [shotdir]"""
import sys, os, asyncio
from playwright.async_api import async_playwright
HTML = os.path.abspath(sys.argv[1]); SHOT = sys.argv[2] if len(sys.argv) > 2 else None
NAMES = ['arcade', 'scene3d', 'platformer', 'dashboard', 'tasks', 'sequencer']
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def shot(p, n):
            if SHOT: await p.screenshot(path=os.path.join(SHOT, n + '.png'))
        await pg.goto('file://' + HTML); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const s = DS.store.settings(); s.permission = 'unrestricted'; s.forceSim = true; })()")
        # empty state
        await pg.evaluate("DS.shell.show('preview')"); await pg.wait_for_timeout(300)
        n = await pg.evaluate("[...document.querySelectorAll('.pv-new [data-starter]')].map(b => b.dataset.starter)")
        cut = await pg.evaluate("(() => { const w = document.querySelector('.pv-new'); return w.scrollWidth - w.clientWidth; })()"); check('Preview empty state offers the six starters, none cut off', n == NAMES and cut <= 0, [n, cut]); await shot(pg, 'pv-empty')
        await pg.click('.pv-new [data-starter=tasks]'); await pg.wait_for_timeout(500)
        o = await pg.evaluate("(() => ({ path: document.querySelector('.pv-dev iframe')?.dataset.path, pick: document.querySelector('[data-r=pick]').value, err: document.querySelector('[data-r=err]').hidden }))()")
        check('tapping a starter copies it and opens it', o == {'path': '/apps/tasks/index.html', 'pick': '/apps/tasks/index.html', 'err': True}, o)
        # tool + prompt
        t = await pg.evaluate("""(async () => { const T = DS.agent.tool('app_starter'), th = DS.store.activeThread() || DS.store.newThread(); const a = await T.run({ name: 'tasks', slug: 'My List!' }, { thread: th }), b = await T.run({ name: 'tasks', slug: 'My List!' }, { thread: th }); let bad = ''; try { await T.run({ name: 'constructor' }, {}); } catch (e) { bad = e.message; }
          const p = DS.kernel.list('systemPrompt').find(x => x.id === 'starters').text; return { gate: T.gate, desc: T.description, a: a.path, b: b.path, notes: a.notes.length, bad, words: p.trim().split(/\\s+/).length }; })()""")
        check('app_starter: write gate, names in description, never overwrites, rejects unknown names', t['gate'] == 'write' and all(x in t['desc'] for x in NAMES) and t['a'] == '/apps/my-list/index.html' and t['b'] == '/apps/my-list-2/index.html' and t['notes'] > 40 and 'Unknown starter' in t['bad'], t)
        check('starter prompt line is 40 words or fewer', t['words'] <= 40, t['words'])
        for name in NAMES:
            r = await pg.evaluate("""async n => { const p = (await DS.service('forge.starters').create(n, 'chk-' + n)).path; const r = await DS.agent.tool('app_inspect').run({ path: p, ms: 2200 }, {}); const f = DS.service('forge.observe').lastFrame(p); return { errors: r.errors, console: r.console, verdict: r.verdict, title: r.title, snaps: r.snapshots, canvas: r.canvas, frame: !!f }; }""", name)
            canvas = name in ('arcade', 'scene3d', 'platformer')
            check(name + ': runs clean in the sandbox (app_inspect)', r['snaps'] > 0 and not r['errors'] and not r['console'] and r['title'] and (r['verdict'] in ('animating', 'static frame') if canvas else r['verdict'] == 'UI rendered') and r['frame'] == canvas, r)
        # standalone: overflow + interaction
        for name in NAMES:
            html = await pg.evaluate("n => DS.service('forge.starters').html(n)", name); url = 'http://starter.test/' + name
            for w, h in ((390, 844), (930, 640)):
                q = await b.new_page(viewport={'width': w, 'height': h}); log = []
                q.on('pageerror', lambda e: log.append(str(e))); q.on('console', lambda m: log.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text and 'swiftshader' not in m.text.lower() else None)
                await q.route('http://starter.test/**', lambda r, h=html: r.fulfill(status=200, content_type='text/html; charset=utf-8', body=h) if r.request.url == url else r.fulfill(status=204)); await q.goto(url)  # http origin: headless Chromium loses file:// localStorage on some reloads, even for a bare page; await q.wait_for_timeout(500)
                ov = await q.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth")
                if name == 'arcade':
                    await q.click('#go'); await q.keyboard.down('ArrowRight'); await q.wait_for_timeout(900); await q.keyboard.up('ArrowRight'); await shot(q, f'st-{name}-{w}'); await q.keyboard.press('p'); ok = await q.evaluate("__game.state") == 'pause'
                elif name == 'scene3d':
                    a = await q.evaluate("__game.cam.yaw"); await q.mouse.move(w / 2, 300); await q.mouse.down(); await q.mouse.move(w / 2 - 90, 330, steps=4); await q.mouse.up(); await q.wait_for_timeout(700); ok = await q.evaluate("__game.cam.yaw") - a > 0.3; await shot(q, f'st-{name}-{w}')
                elif name == 'platformer':
                    await q.keyboard.down('ArrowRight'); await q.wait_for_timeout(700); await q.keyboard.press('ArrowUp'); await q.wait_for_timeout(150); await q.keyboard.up('ArrowRight'); await shot(q, f'st-{name}-{w}'); ok = await q.evaluate("__game.x") > 3
                    if w == 390:   # a bot that only reads the map must be able to finish the level
                        res = await q.evaluate("""(() => { const G = __game; G.reset(); G.press('right', true); let jt = 0; for (let i = 0; i < 120 * 90 && !G.done; i++) { const j = G.ahead(); if (j && !jt) { G.press('jump', true); jt = 45; } if (jt && --jt === 0) G.press('jump', false); G.step(1 / 120); } G.press('right', false); return { done: G.done, x: G.x, falls: G.falls, cam: G.camera }; })()""")
                        check('platformer: the level can be finished and the camera follows', res['done'] and res['cam'] > 20, res)
                elif name == 'dashboard':
                    await q.click('[data-n="90"]'); await q.hover('#line svg'); ok = await q.evaluate("!document.querySelector('#line .tip').hidden && document.querySelectorAll('#rows tr').length === 90 && document.querySelectorAll('#bars svg path').length === 27"); await shot(q, f'st-{name}-{w}')
                elif name == 'tasks':
                    await q.fill('#in', '<b>x</b> & "y"'); await q.keyboard.press('Enter'); await q.wait_for_timeout(100); await q.reload(); ok = await q.evaluate("__game.count === 4 && [...document.querySelectorAll('#list input')].some(i => i.value === '<b>x</b> & \"y\"') && !document.querySelector('#list b')"); await shot(q, f'st-{name}-{w}')
                else:
                    await q.click('#play'); await q.wait_for_timeout(700); ok = await q.evaluate("__game.playing && __game.step >= 0"); await shot(q, f'st-{name}-{w}'); await q.click('#pads button:nth-child(2)'); ok = ok and await q.evaluate("__game.grid[0][1] === true")
                if name == 'tasks' and not ok: log.append(await q.evaluate("JSON.stringify([__game.count, __game.durable, [...document.querySelectorAll('#list input')].map(i => i.value)])"))
                check(f'{name} @{w}: works, no overflow, clean console', ok and ov <= 0 and not log, {'ok': ok, 'over': ov, 'log': log}); await q.close()
        # map-shaped files (a shape models send)
        m = await pg.evaluate("(async () => { try { const r = await DS.agent.tool('app_create').run({ name: 'mapped', files: { 'index.html': '<h1>m</h1>' }, open: false }, {}); return r.entry; } catch (e) { return String(e); } })()")
        check('app_create accepts files as a {path: content} map', m == '/apps/mapped/index.html', m)
        # fix loop on a broken app
        await pg.evaluate("""(async () => { await DS.fs.write('/apps/broken/index.html', '<!doctype html><html><head><title>B</title></head><body><h1>B</h1><script>console.error("<img src=x onerror=window.__xss=1> tile missing"); setTimeout(() => { nope.go(); }, 30)<\\/script></body></html>');
          await new Promise(res => { DS.plugin({ name: 't.fix', apply(ctx) { ctx.provider({ id: 'fixer', label: 'Fixer', available: () => true, models: ['f'], async stream({ messages, onDelta }) { const last = messages[messages.length - 1]; if (last.role === 'user') { window.__sent = typeof last.content === 'string' ? last.content : JSON.stringify(last.content); const args = { path: '/apps/broken/index.html', content: '<!doctype html><title>Fixed</title><h1>Fixed</h1>' }; return { content: '', reasoning: '', toolCalls: [{ id: 'c1', name: 'fs_write', args, raw: JSON.stringify(args) }], usage: null }; } onDelta && onDelta({ content: 'Fixed.' }); return { content: 'Fixed.', reasoning: '', toolCalls: [], usage: null }; } }); } }); setTimeout(res, 120); });
          const s = DS.store.settings(); s.forceSim = false; s.provider = 'fixer'; await DS.agent.tool('app_preview').run({ path: '/apps/broken/' }, {}); })()""")
        await pg.wait_for_timeout(700)
        S = "(() => { const e = document.querySelector('[data-r=err]'), r = e.getBoundingClientRect(), f = document.querySelector('.pv-dev').getBoundingClientRect(); return { clip: [...e.querySelectorAll('button')].some(b => { const q = b.getBoundingClientRect(); return q.right > r.right || q.bottom > r.bottom; }), hidden: e.hidden, text: e.innerText, over: r.top < f.bottom && r.bottom > f.top, inview: r.left >= 0 && r.right <= innerWidth, xss: !!window.__xss || !!e.querySelector('img'), page: document.documentElement.scrollWidth - innerWidth }; })()"
        s = await pg.evaluate(S); await shot(pg, 'pv-error')
        check('error strip shows over the preview with both messages, escaped', not s['hidden'] and 'nope is not defined' in s['text'] and 'tile missing' in s['text'] and s['over'] and s['inview'] and not s['clip'] and not s['xss'] and s['page'] <= 0, s)
        await pg.click('[data-r=errx]'); check('the strip can be dismissed', (await pg.evaluate(S))['hidden'])
        await pg.click('[data-r=reload]'); await pg.wait_for_timeout(600); check('Reload runs it again and the strip returns', not (await pg.evaluate(S))['hidden'])
        w = await pg.evaluate("""(() => { const o = {}; for (const d of ['390', '768', '0']) { document.querySelector('[data-r=dev] [data-d="' + d + '"]').click(); const f = document.querySelector('.pv-dev iframe'), r = f.getBoundingClientRect(); o[d] = [f.offsetWidth, Math.round(r.right) <= innerWidth]; } return o; })()""")
        check('phone / tablet / full: true CSS width, scaled to fit', w['390'][0] == 390 and w['768'][0] == 768 and all(v[1] for v in w.values()), w)
        await pg.evaluate("document.querySelector('[data-r=dev] [data-d=\"768\"]').click()"); await shot(pg, 'pv-tablet'); await pg.evaluate("document.querySelector('[data-r=dev] [data-d=\"0\"]').click()")
        await pg.click('[data-r=fix]'); await pg.wait_for_function("!DS.agent.isRunning(DS.store.activeThread()) && window.__sent", timeout=15000); await pg.wait_for_timeout(700)
        f = await pg.evaluate("({ sent: window.__sent, doc: document.querySelector('.pv-dev iframe').srcdoc, hidden: document.querySelector('[data-r=err]').hidden })")
        check('Fix with AI sends the exact error and the file path', '/apps/broken/index.html' in f['sent'] and 'ReferenceError: nope is not defined' in f['sent'] and 'tile missing' in f['sent'], f['sent'][:500])
        check('the preview reloads with the repaired file and the strip is gone', '<h1>Fixed</h1>' in f['doc'] and f['hidden'], f['hidden'])
        await pg.evaluate("DS.shell.show('preview')"); await pg.wait_for_timeout(200); await pg.click('[data-r=new]'); await pg.wait_for_timeout(200); await pg.click('.sheet [data-starter=arcade]'); await pg.wait_for_timeout(500)
        c = await pg.evaluate("({ sheet: !!document.querySelector('.sheet .pvst-grid'), path: document.querySelector('.pv-dev iframe').dataset.path })")
        check('the + button starts a new app from a starter', not c['sheet'] and c['path'] == '/apps/arcade/index.html', c)
        check('no page errors in Forge', not [e for e in errs if 'nope is not defined' not in e], errs)
        await b.close()
    print('\nFAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
