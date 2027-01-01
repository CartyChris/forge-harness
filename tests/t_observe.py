#!/usr/bin/env python3
"""Observatory: live agent visibility. Offline: Sim demo builds a canvas game (plan → app_create → app_inspect) and the
Observatory captures spans, thoughts, files and the agent's eye (real frames from the running game); a scripted
provider streams reasoning + calls web_search / web_fetch (tool runs stubbed) → searches, pages, sites, tagged
thoughts, context snapshot; a subagent lane; HUD during a run; replay; export; every tab at 390px w/o overflow.
usage: t_observe.py <abs html> [shotdir]"""
import sys, os, asyncio, json
from playwright.async_api import async_playwright
HTML = os.path.abspath(sys.argv[1]); SHOT = sys.argv[2] if len(sys.argv) > 2 else None
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:500]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
SETUP = """() => new Promise(res => {
  DS.agent.tool('web_search').run = async a => [{ title: 'Canvas game loop basics', url: 'https://developer.mozilla.org/en-US/docs/Games/Anatomy', snippet: 'requestAnimationFrame drives the loop' }, { title: 'Collision detection', url: 'https://example.org/collide', snippet: 'circle vs triangle' }];
  DS.agent.tool('web_fetch').run = async a => ({ url: a.url, status: 200, title: 'Anatomy of a video game', text: 'A game loop updates state then renders. [MDN](https://developer.mozilla.org) Use requestAnimationFrame. Secret sk-or-v1-abcdefabcdefabcdefabcdefabcdefabcdefabcdef should be hidden.', links: 3 });
  DS.plugin({ name: 't.obs', apply(ctx) { ctx.provider({ id: 'scripted', label: 'Scripted', available: () => true, models: ['s'],
    async stream({ messages, onDelta, thread }) { const step = messages.filter(m => m.role === 'assistant').length; const sc = (thread && thread.__script) || window.__script; const r = sc[step] || { content: 'done' };
      if (r.reason) for (const ch of r.reason.match(/.{1,9}/gs)) { onDelta && onDelta({ reasoning: ch }); await new Promise(z => setTimeout(z, 3)); }
      if (r.content) onDelta && onDelta({ content: r.content });
      return { content: r.content || '', reasoning: r.reason || '', toolCalls: (r.calls || []).map((c, i) => ({ id: 'c' + step + i, name: c.name, args: c.args, raw: JSON.stringify(c.args) })), usage: null }; } }); } });
  setTimeout(res, 120); })"""
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file://' + HTML); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const s = DS.store.settings(); s.permission = 'unrestricted'; s.forceSim = true; })()")
        # 1. Sim demo: build + inspect a game
        await pg.evaluate("(async () => { const t = DS.store.newThread(); DS.shell.show('thread'); window.__p = DS.agent.run(t, 'watch an agent build a tiny canvas game'); })()")
        # the demo opens the Observatory itself, so go back to the chat; looked at all through the run: on a busy machine one fixed moment can fall before or after it
        hud = await pg.evaluate("(async () => { let end = false; window.__p.finally(() => { end = true; }); let r = null; while (!end) { await new Promise(q => setTimeout(q, 40)); if (DS.shell.current === 'observe') DS.shell.show('thread'); const h = document.getElementById('ob-hud'); if (h) { r = { on: h.classList.contains('on'), text: h.innerText }; if (r.on && r.text.length > 3 && !end) return r; } } return r; })()")
        await pg.evaluate("window.__p")
        r = await pg.evaluate("""(() => { const O = DS.service('forge.observe'); const run = O.runs().at(-1); const tools = run.spans.filter(s => s.kind === 'tool').map(s => s.label + ':' + s.status);
          return { status: run.status, steps: run.steps, tools, files: [...run.files.keys()], thoughts: run.thoughts.length, eye: run.eye && { path: run.eye.path, snaps: run.eye.snaps, frames: run.eye.frames.length, fps: run.eye.fps, verdict: O.verdict(run.eye).t, canvas: run.eye.stats && run.eye.stats.canvas, errors: run.eye.errors }, last: DS.store.activeThread().messages.at(-1).parts.filter(p => p.type === 'text').map(p => p.text).join('') }; })()""")
        check('HUD pill shows live activity while the agent runs', hud and hud['on'] and len(hud['text']) > 3, hud)
        check('run captured: done, steps and tool spans', r['status'] == 'done' and r['steps'] >= 3 and 'app_create:ok' in r['tools'] and 'app_inspect:ok' in r['tools'], r)
        check('files touched recorded', '/apps/orbit-dodge/index.html' in r['files'], r['files'])
        check('thoughts parsed from the agent text', r['thoughts'] >= 3, r['thoughts'])
        e = r['eye'] or {}
        check('agent\'s eye ran the game: snapshots + real canvas frames', e.get('snaps', 0) >= 2 and e.get('frames', 0) >= 1 and (e.get('canvas') or {}).get('w', 0) > 0, e)
        check('agent\'s eye verdict: animating, no errors', e.get('verdict') == 'animating' and e.get('errors') == 0, e)
        check('app_inspect result reaches the agent (final answer mentions it)', 'animating' in r['last'] and 'fps' in r['last'], r['last'])
        lf = await pg.evaluate("""(async () => { const O = DS.service('forge.observe'); await DS.fs.write('/apps/plain/index.html', '<!doctype html><title>p</title><body><h1>No canvas here</h1><button>ok</button></body>');
          await DS.agent.tool('app_inspect').run({ path: '/apps/plain/', ms: 1200 }, {});
          const f = O.lastFrame('/apps/orbit-dodge/'), any = O.lastFrame(); const dim = f && await new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r(null); i.src = f.img; });
          return { ok: !!f && /^data:image\\/jpeg;base64,/.test(f.img), w: f && f.w, h: f && f.h, path: f && f.path, age: f && Date.now() - f.t, dim, any: any && any.path, plain: O.lastFrame('/apps/plain/index.html'), none: O.lastFrame('/apps/nope/') }; })()""")
        check('lastFrame: real jpeg of the game with true size, path and time', lf['ok'] and lf['dim'] == [lf['w'], lf['h']] and lf['w'] >= 300 and lf['path'] == '/apps/orbit-dodge/index.html' and 0 <= lf['age'] < 60000 and lf['any'] == lf['path'], {k: v for k, v in lf.items() if k != 'img'})
        check('lastFrame: null for an app without a canvas and for an unknown path', lf['plain'] is None and lf['none'] is None, [bool(lf['plain']), bool(lf['none'])])
        # 2. scripted: reasoning + web
        await pg.evaluate(SETUP)
        await pg.evaluate("""(async () => { const s = DS.store.settings(); s.forceSim = false; s.provider = 'scripted';
          window.__script = [
            { reason: 'First, I need to find how game loops work. I will search the web. Maybe requestAnimationFrame is best? ', calls: [{ name: 'web_search', args: { query: 'canvas game loop' } }] },
            { reason: 'The search shows an MDN page. Let me read it.', calls: [{ name: 'web_fetch', args: { url: 'https://developer.mozilla.org/en-US/docs/Games/Anatomy' } }] },
            { reason: 'So I\\'ll go with requestAnimationFrame. ', content: 'Use requestAnimationFrame for the loop.' } ];
          const t = DS.store.newThread(); await DS.agent.run(t, 'research game loops'); })()""")
        w = await pg.evaluate("""(() => { const run = DS.service('forge.observe').runs().at(-1);
          return { searches: run.searches.map(s => s.q + ':' + s.results.length), pages: run.pages.map(p => ({ host: p.host, title: p.title, text: p.text })), sites: [...run.sites.keys()], tags: [...new Set(run.thoughts.map(t => t.tag))], ctx: run.ctx && { total: run.ctx.total, tools: run.ctx.tools.length, msgs: run.ctx.messages.length, model: run.ctx.model } }; })()""")
        check('searches captured with results', w['searches'] == ['canvas game loop:2'], w['searches'])
        check('pages read captured (what the agent got)', w['pages'] and w['pages'][0]['host'] == 'developer.mozilla.org' and 'game loop' in w['pages'][0]['text'], w['pages'])
        check('secrets redacted in captured page text', w['pages'] and 'sk-or-v1-abcdef' not in w['pages'][0]['text'], w['pages'][0]['text'] if w['pages'] else '')
        check('sites mapped (listed + read)', 'developer.mozilla.org' in w['sites'] and 'example.org' in w['sites'], w['sites'])
        check('reasoning parsed into tagged thoughts (plan/intent/question/observation/decision)', {'plan', 'question', 'observation', 'decision'} <= set(w['tags']), w['tags'])
        check('context snapshot of what the model saw', w['ctx'] and w['ctx']['total'] > 100 and w['ctx']['tools'] > 3 and w['ctx']['msgs'] >= 2, w['ctx'])
        # 3. subagent lane
        await pg.evaluate("""(async () => { const parent = DS.store.activeThread(); const ch = DS.store.newThread(); ch.hidden = true; ch.parentId = parent.id; ch.agentRole = 'researcher';
          ch.__script = [{ content: 'child done' }]; DS.store.state.activeThread[DS.store.state.activeWorkspace] = parent.id;
          const pr = DS.agent.run(parent, 'parent again'); const cr = DS.agent.run(ch, 'child task'); await Promise.all([pr, cr]); })()""")
        # 4. views at 390
        await pg.evaluate("DS.shell.show('observe')"); await pg.wait_for_timeout(500)
        sel_ok = await pg.evaluate("(() => { const O = DS.service('forge.observe'); const runs = O.runs().filter(r => !r.parentId); const p = runs.at(-1); O.select(p.id); return !!p; })()")
        await pg.wait_for_timeout(300)
        lanes = await pg.evaluate("[...document.querySelectorAll('.ob-svg text')].map(t => t.textContent).filter(x => x === 'main' || x === 'researcher')")
        check('swimlane shows main + subagent lanes', 'main' in lanes and 'researcher' in lanes, lanes)
        res = {}
        for tb in ['overview', 'mind', 'web', 'eye', 'context', 'tools', 'log']:
            await pg.evaluate("t => document.querySelector('.ob-tabs [data-t=\"' + t + '\"]').click()", tb); await pg.wait_for_timeout(350)
            res[tb] = await pg.evaluate("(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, inner: (() => { const b = document.querySelector('.ob-body'); return b.scrollWidth - b.clientWidth; })(), len: document.querySelector('.ob-body').innerText.length }))()")
            if SHOT: await pg.screenshot(path=os.path.join(SHOT, 'obs-' + tb + '.png'))
        check('all 7 tabs render content', all(v['len'] > 20 for v in res.values()), res)
        check('no horizontal overflow in any tab at 390px', all(v['over'] <= 1 and v['inner'] <= 1 for v in res.values()), res)
        # eye tab on the game run mounts a live frame that reports
        await pg.evaluate("(() => { const O = DS.service('forge.observe'); const g = O.runs().find(r => r.eye && /orbit/.test(r.eye.path)); O.select(g.id); document.querySelector('.ob-tabs [data-t=\"eye\"]').click(); })()")
        await pg.wait_for_timeout(2200)
        live = await pg.evaluate("(() => ({ frame: !!document.querySelector('.ob-stage iframe'), film: document.querySelectorAll('.ob-film img').length, wire: !!document.querySelector('[data-wire] svg'), badges: document.querySelector('[data-badges]').innerText }))()")
        if SHOT: await pg.screenshot(path=os.path.join(SHOT, 'obs-eye-live.png'))
        check('agent\'s eye tab: live iframe + filmstrip + wireframe + badges', live['frame'] and live['film'] >= 1 and live['wire'] and 'animating' in live['badges'], live)
        # replay + export
        await pg.evaluate("document.querySelector('.ob-tabs [data-t=\"overview\"]').click()")
        await pg.evaluate("(() => { const i = document.querySelector('.ob-scrub input'); i.value = 300; i.dispatchEvent(new Event('input')); })()"); await pg.wait_for_timeout(200)
        lbl = await pg.evaluate("document.querySelector('.ob-scrub span').textContent")
        check('replay scrubber moves back in time', lbl.startswith('⏪'), lbl)
        ex = await pg.evaluate("(() => { const O = DS.service('forge.observe'); return JSON.parse(JSON.stringify(O.exportRun(O.selected()))); })()")
        check('export has spans, thoughts and eye summary', ex['spans'] and ex['thoughts'] and ex['eye'] and ex['eye']['verdict'] == 'animating', {k: (len(v) if isinstance(v, list) else v) for k, v in ex.items() if k in ('spans', 'thoughts', 'eye')})
        # links from tool results: only http(s) becomes a link; share replay is inert, escaped, redacted
        rp = await pg.evaluate("""(() => { const O = DS.service('forge.observe'), run = O.runs().find(r => r.searches.length); const X = '<img src=x onerror="window.__pwn=1"></script><script>window.__pwn=1</script>', K = 'sk-or-v1-' + 'abcdef'.repeat(8);
          run.title = 'T ' + X; run.task = 'key ' + K; run.thoughts.push({ t: run.t0 + 5, text: X, tag: 'note', step: 1 }); run.searches.push({ t: run.t0 + 5, q: X + K, engine: X, results: [{ title: X, url: 'javascript:window.__pwn=1', snippet: X }] }); run.pages.push({ t: run.t0 + 5, url: 'javascript:window.__pwn=1', host: 'x', title: X, text: X, chars: 1, links: 0 }); run.events.push({ t: run.t0 + 5, k: 'tool', name: X, args: X, cat: 'other' }); run.says = X;
          O.select(run.id); document.querySelector('.ob-tabs [data-t="web"]').click(); const live = [...document.querySelectorAll('.ob-body a')].map(a => a.getAttribute('href'));
          return { html: O.replayHtml(run), json: JSON.stringify(O.exportRun(run)), live }; })()""")
        check('live view never links to a javascript: URL', not [h for h in rp['live'] if h.lower().startswith('javascript')] and len(rp['live']) > 2, rp['live'])
        open('/tmp/e5_replay.html', 'w').write(rp['html'])
        q = await b.new_page(viewport={'width': 390, 'height': 844}); qe = []; reqs = []
        q.on('pageerror', lambda e: qe.append(str(e))); q.on('console', lambda m: qe.append(m.text) if m.type == 'error' else None); q.on('request', lambda x: reqs.append(x.url))
        await q.goto('file:///tmp/e5_replay.html'); await q.wait_for_timeout(200)
        rs = await q.evaluate("""(() => ({ pwn: !!window.__pwn, scripts: document.scripts.length, badImg: [...document.images].filter(i => !i.src.startsWith('data:')).length, ids: [...document.querySelectorAll('section')].map(s => s.id), js: [...document.links].filter(a => !/^https?:/.test(a.href)).length, shown: document.querySelector('#thoughts').innerText.includes('<img src=x'), over: document.documentElement.scrollWidth - innerWidth, n: document.querySelectorAll('[data-t]').length, svg: !!document.querySelector('#timeline svg rect') }))()""")
        check('share replay opens on its own: sections, timeline, no errors, no network, fits 390px', {'timeline', 'thoughts', 'searches', 'pages', 'log'} <= set(rs['ids']) and rs['svg'] and rs['over'] <= 0 and not qe and len([u for u in reqs if not u.startswith('data:')]) == 1, [rs, qe, reqs[:4]])
        check('share replay has no unescaped user text and no script but its own', not rs['pwn'] and rs['scripts'] == 1 and rs['badImg'] == 0 and rs['js'] == 0 and rs['shown'] and '<img src=x' not in rp['html'], rs)
        check('replay and JSON export hide secrets', 'abcdefabcdef' not in rp['html'] and 'abcdefabcdef' not in rp['json'])
        vis = await q.evaluate("(() => { const s = document.getElementById('s'); s.value = 0; s.oninput(); const a = [...document.querySelectorAll('[data-t]')].filter(e => !e.hidden).length; s.value = s.max; s.oninput(); return [a, [...document.querySelectorAll('[data-t]')].filter(e => !e.hidden).length]; })()")
        check('share replay scrubber hides later items', vis[0] < vis[1] == rs['n'], vis); await q.close()
        async with pg.expect_download() as dl: await pg.click('.ob-top [data-share]')
        check('Share replay downloads an .html file', (await dl.value).suggested_filename.endswith('.html'))
        # mission control, alerts, nudge, stop, usage: two agents that wait until released
        await pg.evaluate("""() => new Promise(res => { window.__seen = []; window.__go = {}; DS.plugin({ name: 't.slow', apply(ctx) { ctx.provider({ id: 'slow', label: 'Slow <b>AI</b>', available: () => true, models: ['s'], async stream({ messages, onDelta, thread, signal }) { const n = thread.__n = (thread.__n || 0) + 1; window.__seen.push([thread.id, n, messages.filter(m => m.role === 'user').map(m => String(m.content)).join('|')]);
              DS.bus.emit('claude:route', { threadId: thread.id, tier: n > 1 ? 'quick' : 'smart', effort: n > 1 ? '' : 'high', why: 'test' }); onDelta({ reasoning: 'I will look at <i>step</i> ' + n + ' now. ' });
              if (n > 3) await new Promise((ok, no) => { window.__go[thread.id] = ok; signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
              return n > 4 ? { content: 'ok', reasoning: '', toolCalls: [], usage: null } : { content: '', reasoning: '', toolCalls: [{ id: 'k' + n, name: 'fs_read', args: { path: '/nope.txt' }, raw: '{"path":"/nope.txt"}' }], usage: null }; } }); } }); setTimeout(res, 120); })""")
        await pg.evaluate("""(() => { DS.store.settings().provider = 'slow'; const A = DS.store.newThread(), B = DS.store.newThread(); B.parentId = A.id; B.hidden = true; B.agentRole = 'scout'; DS.store.state.activeThread[DS.store.state.activeWorkspace] = A.id; window.__A = A; window.__B = B; window.__pa = DS.agent.run(A, 'alpha'); window.__pb = DS.agent.run(B, 'beta'); DS.shell.show('observe'); document.querySelector('.ob-tabs [data-t="overview"]').click(); })()""")
        await pg.wait_for_function("!!(window.__go[__A.id] && window.__go[__B.id])", timeout=15000); await pg.wait_for_timeout(500)
        mc = await pg.evaluate("""(() => { const c = [...document.querySelectorAll('.ob-mc button')], b = document.querySelector('.ob-body').getBoundingClientRect(); return { n: c.length, text: c.map(x => x.innerText).join(' # '), spark: c.every(x => x.querySelector('svg rect')), first: c[0] && c[0].getBoundingClientRect().top < b.top + 60, i: document.querySelectorAll('.ob-mc .th i').length, al: [...document.querySelectorAll('.ob-al')].map(x => x.innerText), over: document.documentElement.scrollWidth - innerWidth }; })()""")
        if SHOT: await pg.screenshot(path=os.path.join(SHOT, 'obs-mission.png'))
        check('mission control: one card per agent at the top (role, thought, tok/s sparkline)', mc['n'] == 2 and 'scout' in mc['text'] and 'main' in mc['text'] and 'I will look at <i>step</i>' in mc['text'] and 'tok/s' in mc['text'] and mc['spark'] and mc['first'] and mc['i'] == 0 and mc['over'] <= 0, mc)
        al = await pg.evaluate("DS.service('forge.observe').alerts().map(x => [x.run.role || 'main', x.a.kind, x.a.text])")
        check('alerts: same call 3 times, and 3 errors in a row', all([r, k] in [a[:2] for a in al] for r in ('main', 'scout') for k in ('loop', 'errors')) and 'fs_read' in str(al) and len(mc['al']) == 2 and 'Errors in a row' in mc['al'][0], [al, mc['al']])
        before = await pg.evaluate("[DS.agent.isRunning(__A), DS.agent.isRunning(__B), window.__seen.some(s => /Note from the user/.test(s[2]))]")
        check('Forge does nothing by itself: both still running, no note sent', before == [True, True, False], before)
        await pg.evaluate("(() => { const r = DS.service('forge.observe').runs().find(r => r.threadId === __B.id); r.lastAct = Date.now() - 46000; })()"); await pg.wait_for_timeout(1300)
        idle = await pg.evaluate("DS.service('forge.observe').alerts().filter(x => x.a.kind === 'idle').map(x => x.run.role)")
        check('alert after 45 s without activity (only the silent agent)', idle == ['scout'], idle)
        await pg.click('.ob-al [data-nudge]'); await pg.evaluate("window.__go[__A.id]()"); await pg.wait_for_timeout(500)
        note = await pg.evaluate("window.__seen.filter(s => /Note from the user/.test(s[2])).map(s => [s[0] === __A.id, s[1]])")
        check('Nudge reaches that agent as a user note at its next step', note == [[True, 5]], note)
        await pg.evaluate("window.__go[__A.id]()"); await pg.wait_for_function("!DS.agent.isRunning(__A)", timeout=8000); await pg.wait_for_timeout(300)
        await pg.evaluate("(() => { const b = document.querySelector('.ob-al [data-stop]'); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; })()"); await pg.wait_for_timeout(500)
        st = await pg.evaluate("({ run: DS.agent.isRunning(__B), s: DS.service('forge.observe').runs().find(r => r.threadId === __B.id).status, left: document.querySelectorAll('.ob-al').length, mc: document.querySelectorAll('.ob-mc button').length })")
        check('Stop ends the run; alerts and mission control clear', st == {'run': False, 's': 'stopped', 'left': 0, 'mc': 0}, st)
        us = await pg.evaluate("(() => { const u = DS.service('forge.observe').usage(), p = document.querySelector('[data-p=use]'); return { slow: u.prov.slow, claude: u.claude, text: p.innerText, b: p.querySelectorAll('b').length }; })()")
        check('usage card: calls by provider, Claude by tier and effort, escaped', us['slow']['n'] == 8 and us['claude'] == {'smart · high': 2, 'quick': 7} and '8 calls' in us['text'] and 'smart · high' in us['text'] and us['b'] == 0, us)
        # nothing changed → nothing painted
        pt = await pg.evaluate("(async () => { const O = DS.service('forge.observe'); O.select(O.selected().id); const n = O.paints(), node = document.querySelector('[data-p=mind]').firstChild; for (let i = 0; i < 5; i++) O.select(O.selected().id); return [O.paints() - n, node === document.querySelector('[data-p=mind]').firstChild]; })()")
        check('unchanged panels are not re-rendered', pt == [0, True], pt)
        # own layout at both widths: tabs inside the view, controls do not overlap
        for w in (390, 930):
            await pg.set_viewport_size({'width': w, 'height': 844}); 
            for v, bar in (('observe', '.ob-tabs'), ('traces', '.u4 .seg')):
                await pg.evaluate("v => DS.shell.show(v)", v); await pg.wait_for_timeout(250)
                bad = await pg.evaluate("""bar => { const el = document.querySelector(bar), view = el.parentElement.getBoundingClientRect(), out = [], cut = []; for (const b of el.children) { const r = b.getBoundingClientRect(); if (r.right > view.right + 1 || r.left < view.left - 1 || b.scrollWidth > b.clientWidth + 1) cut.push(b.textContent); }
                  const bs = [...el.parentElement.querySelectorAll('button,input,select')].filter(b => b.offsetParent && !b.closest('.ob-runs,.ob-mc') && b.getBoundingClientRect().width).map(b => [b, b.getBoundingClientRect()]); for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const [a, p] = bs[i], [c, q] = bs[j]; if (a.contains(c) || c.contains(a)) continue; if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1 && !a.closest('.ob-body,.vscroll') === !c.closest('.ob-body,.vscroll')) out.push((a.textContent || a.className) + ' × ' + (c.textContent || c.className)); } return { cut, out }; }""", bar)
                if SHOT: await pg.screenshot(path=os.path.join(SHOT, f'lay-{v}-{w}.png'))
                check(f'{v} @{w}: no tab cut off, no overlapping controls', not bad['cut'] and not bad['out'], bad)
        check('no page errors', not errs, errs)
        await b.close()
    print('\nFAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
