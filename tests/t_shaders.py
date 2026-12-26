#!/usr/bin/env python3
"""GPU shader wallpapers (73-shaders): every scene compiles+links on SwiftShader, renders non-blank, pointer changes output,
<=1 live pack context after 10 switches, reduced-motion still frame, gallery GPU tab at 390px w/o overflow. usage: t_shaders.py <abs html>"""
import sys, os, asyncio
from playwright.async_api import async_playwright
HTML = os.path.abspath(sys.argv[1]); fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:400]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file://' + HTML); await pg.wait_for_function('window.DS && DS.ready', timeout=20000); await pg.wait_for_timeout(300)
        ids = await pg.evaluate("DS.service('forge.shaders').ids()")
        reg = await pg.evaluate("DS.kernel.list('backdrop').filter(b=>b.group==='gpu').map(b=>b.id)")
        check('16 gpu scenes registered', len(ids) == 16 and sorted(reg) == sorted(ids), reg)
        ce = await pg.evaluate("DS.service('forge.shaders').compileErrors()")
        check('all shaders compile + link', ce == {}, ce)
        for i in ids:
            r = await pg.evaluate("id => { const S = DS.service('forge.shaders'); return [S.probe(id, {mouse:[0,0]}), S.probe(id, {mouse:[.9,.7]})]; }", i)
            a, m = r
            check(i + ' renders non-blank', a.get('ok') and a.get('variance', 0) > 2 and a.get('mean', 0) > 1, a)
            check(i + ' pointer changes output', a.get('hash') != m.get('hash'), [a, m])
            e = await pg.evaluate("id => { const S = DS.service('forge.shaders'); return [S.probe(id), S.probe(id, {energy:.8, mood:[1,.1,.1]}), S.probe(id, {energy:.8, mood:[.1,.3,1]})].map(r => r.hash); }", i)
            check(i + ' energy + mood change output', len(set(e)) == 3, e)
        # live switching
        for k in range(10):
            await pg.evaluate("id => DS.service('forge.backdrops').set(id, {force:true, reduced:false})", ids[k % 10]); await pg.wait_for_timeout(120)
        await pg.wait_for_timeout(400)
        st = await pg.evaluate("DS.service('forge.shaders').stats()")
        check('<=1 live shader context after 10 switches', st['live'] <= 1 and st['starts'] >= 10, st)
        smp = await pg.evaluate("DS.service('forge.shaders').sampleLive()")
        check('live scene renders lit pixels', smp and smp['variance'] > 2, smp)
        canv = await pg.evaluate("document.querySelectorAll('#fx-bd canvas.fx-shader').length")
        check('one shader canvas in host', canv == 1, canv)
        await pg.evaluate("DS.service('forge.backdrops').set('none')"); await pg.wait_for_timeout(100)
        st = await pg.evaluate("DS.service('forge.shaders').stats()")
        check('switching to none frees the context', st['live'] == 0 and await pg.evaluate("document.querySelectorAll('canvas.fx-shader').length") == 0, st)
        # agent hooks drive the live scene: colour + energy rise, are held, and ease back
        R = await pg.evaluate("""async () => { const S = DS.service('forge.shaders'), B = DS.service('forge.backdrops'), K = DS.kernel, th = {id:'t-e4'}, w = ms => new Promise(r => setTimeout(r, ms)), o = {};
          B.set('gl-ink', {force:true, reduced:false}); await w(400); o.idle = S.stats();
          await K.hooks('run:start', {thread:th, text:'x'}); await w(900); o.think = S.stats();
          for (const [k, n] of [['web','web_fetch'],['file','fs_search'],['app','app_create']]) { await K.hooks('beforeTool', {name:n, args:{}, thread:th}); await K.hooks('afterTool', {name:n, args:{}, result:{}, thread:th}); await w(250); o[k] = S.stats(); }
          DS.bus.emit('msg:update', {thread:th, msg:{id:'m', role:'assistant', parts:[{id:'p', type:'tool', status:'err'}]}}); await w(60); o.error = S.stats();
          DS.bus.emit('approval:open', {tool:'x', thread:th}); await w(60); o.wait = S.stats();
          DS.bus.emit('approval:result', {allowed:true, thread:th}); await w(60); await K.hooks('run:end', {thread:th, msg:{}}); await w(5500); o.end = S.stats();
          S.options({react:false}); await K.hooks('run:start', {thread:th, text:'x'}); await w(700); o.off = S.stats(); await K.hooks('run:end', {thread:th, msg:{}}); S.options({react:true}); return o; }""")
        check('energy: 0 idle, rises in a run, returns to ~0', R['idle']['energy'] == 0 and R['think']['energy'] > .15 and R['end']['energy'] < .05, [R['idle'], R['think'], R['end']])
        for k in ['think', 'web', 'file', 'app', 'error', 'wait']: check('mood ' + k, R[k]['mood'] == k, R[k])
        check('mood returns to neutral', R['end']['mood'] == 'neutral', R['end'])
        check('React to agents off = no energy', R['off']['energy'] == 0, R['off'])
        rp = await pg.evaluate("""() => { const S = DS.service('forge.shaders'), rip = new Float32Array(16); rip.set([0,0,.4,1]); const all = S.ids(); return all.filter(i => S.probe(i).hash === S.probe(i, {rip}).hash); }""")
        check('ripple changes every scene', rp == [], rp)
        hit = await pg.evaluate("""() => { let n = 0; const b = document.createElement('button'); b.style.cssText = 'position:fixed;left:40px;top:300px;width:90px;height:50px;z-index:9999'; b.id = 'e4b'; b.onclick = () => window.__e4 = (window.__e4 || 0) + 1; document.body.appendChild(b); return getComputedStyle(document.getElementById('fx-bd')).pointerEvents; }""")
        await pg.touchscreen.tap(80, 320)
        check('wallpaper never takes a UI click', hit == 'none' and await pg.evaluate("window.__e4") == 1, hit)
        # fully covered -> drawing stops; uncovered -> resumes
        cv = await pg.evaluate("""async () => { document.getElementById('e4b').remove(); const S = DS.service('forge.shaders'), w = ms => new Promise(r => setTimeout(r, ms)); const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;background:rgb(0,0,0);z-index:99999'; document.body.appendChild(d); await w(1500);
          const a = S.current().frames; await w(700); const b = S.current().frames; d.remove(); await w(1800); return [a, b, S.current().frames]; }""")
        check('covered: stops drawing, then resumes', cv[0] == cv[1] and cv[2] > cv[1], cv)
        await pg.evaluate("DS.service('forge.backdrops').set('none')")
        # reduced-motion still
        await pg.emulate_media(reduced_motion='reduce')
        r = await pg.evaluate("""async () => { const h = document.createElement('div'); h.style.cssText='position:fixed;inset:0;width:200px;height:120px'; document.body.appendChild(h);
          const S = DS.service('forge.shaders'); const stop = S.start('gl-aurora', h, {quality:'low', dpr:1}); const s = await S.sampleLive(); await new Promise(r=>setTimeout(r,300));
          const f = S.current().frames; stop(); h.remove(); return {s, f}; }""")
        check('reduced-motion renders exactly one still frame', r['f'] == 1 and r['s'] and r['s']['variance'] > 1, r)
        await pg.emulate_media(reduced_motion='no-preference')
        # gallery
        await pg.evaluate("DS.shell.show('wallpapers')"); await pg.wait_for_timeout(500)
        tab = pg.locator('.wp-cats button[data-c=gpu]')
        check('GPU shaders tab exists', await tab.count() == 1)
        if await tab.count(): await tab.click(); await pg.wait_for_timeout(1500)
        n = await pg.evaluate("document.querySelectorAll('.wp-grid .wp-card[data-group=gpu]').length")
        check('gallery shows 16 gpu tiles', n == 16, n)
        lit = await pg.evaluate("""() => [...document.querySelectorAll('.wp-card[data-group=gpu] canvas')].filter(c => { const d = c.getContext('2d').getImageData(0,0,c.width,c.height).data; let s=0; for (let i=0;i<d.length;i+=400) s+=d[i]+d[i+1]+d[i+2]; return s>500; }).length""")
        check('gpu thumbs are real rendered frames', lit >= 8, lit)
        ov = await pg.evaluate("document.documentElement.scrollWidth - innerWidth")
        check('no horizontal overflow at 390px', ov <= 1, ov)
        st = await pg.evaluate("DS.service('forge.shaders').stats()")
        check('thumbs share one context', st['thumbContext'] and st['live'] <= 1, st)
        await pg.evaluate("document.querySelector('.wp-ctl').open = true"); small = await pg.evaluate("[...document.querySelectorAll('.wp-wrap button,.wp-wrap summary,.wp-wrap .wp-tg')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 40).map(e => e.className)")
        check('settings open: every target >=40px', small == [], small); await pg.evaluate("document.querySelector('.wp-ctl').open = false")
        top = await pg.evaluate("""() => { const r = s => document.querySelector(s).getBoundingClientRect(); const c = document.querySelector('.wp-hero canvas'), d = c.getContext('2d').getImageData(0,0,c.width,c.height).data; let s = 0; for (let i=0;i<d.length;i+=4000) s += d[i]+d[i+1]+d[i+2];
          return { order: r('.wp-hero').top < r('.wp-act').top && r('.wp-act').top < r('.wp-cats').top, lit: s > 500, chips: r('.wp-cats').bottom < innerHeight, small: [...document.querySelectorAll('.wp-wrap button,.wp-wrap summary,.wp-wrap .wp-tg')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 40).length }; }""")
        check('gallery: lit hero on top, chips on first screen, targets >=40px', top == {'order': True, 'lit': True, 'chips': True, 'small': 0}, top)
        await pg.locator('.wp-shuf').click(); await pg.wait_for_timeout(300)
        check('Shuffle applies a wallpaper', (await pg.evaluate("DS.service('forge.backdrops').wanted()")).startswith('gl-'))
        await pg.locator('.wp-day').check(); await pg.wait_for_timeout(300); d1 = await pg.evaluate("DS.service('forge.backdrops').wanted()")
        await pg.evaluate("DS.service('forge.backdrops').apply('gl-ink')"); await pg.evaluate("DS.store.flush()"); await pg.reload(); await pg.wait_for_function('window.DS && DS.ready', timeout=20000); await pg.wait_for_timeout(2000)
        d2 = await pg.evaluate("DS.service('forge.backdrops').wanted()")
        check('daily pick is a gpu scene and does not override a manual choice today', d1.startswith('gl-') and d2 == 'gl-ink', [d1, d2])
        await pg.evaluate("DS.service('forge.shaders').probe('gl-ink')"); await pg.wait_for_timeout(6000)
        st = await pg.evaluate("DS.service('forge.shaders').stats()")
        check('idle thumb context is freed (<=1 GL context for the pack)', not st['thumbContext'] and st['live'] <= 1, st)
        check('no page errors', not errs, errs)
        await b.close()
    print('FAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
