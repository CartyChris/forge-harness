#!/usr/bin/env python3
"""While it works: screen lock, tab title, notifications; several models per provider in the free route; list prices; a model that
sees gets a picture of the app it checked. All network mocked. usage: t_longruns.py <abs html>"""
import sys, os, asyncio, json
from playwright.async_api import async_playwright
fails = []; H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i != '' and not c else ''), flush=True)
    if not c: fails.append(n)
GAME = "<!doctype html><canvas id=c width=200 height=200></canvas><script>let n=0;const x=c.getContext('2d');(function f(){x.fillStyle='#f'+(n++%10)+'0';x.fillRect(0,0,200,200);x.fillStyle='#fff';x.fillRect(n%200,50,40,40);requestAnimationFrame(f)})()</script>"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); pg = await b.new_page(viewport={'width': 390, 'height': 844}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); reqs = []; script = []
        async def api(r):
            if r.request.method == 'OPTIONS': return await r.fulfill(status=204, headers=H)
            if r.request.url.endswith('/models'): return await r.fulfill(status=200, headers=H, body='{"data":[{"id":"llama-3.3-70b-versatile"},{"id":"openai/gpt-oss-120b"},{"id":"whisper-large-v3"},{"id":"qwen/qwen3-32b"}]}')
            reqs.append(json.loads(r.request.post_data)); t = script.pop(0) if script else {'content': 'finished text'}
            if t.pop('_slow', 0): await asyncio.sleep(1.2)
            await r.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body='data: ' + json.dumps({'choices': [{'delta': t}]}) + '\n\ndata: [DONE]\n\n')
        await pg.route('https://api.groq.com/**', api)
        await pg.add_init_script("""window.__l = { on: 0, off: 0, notes: [] }; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { __l.on++; const t = new EventTarget(); t.release = async () => { __l.off++; }; return t; } } });
          window.Notification = class { constructor(t, o) { __l.notes.push([t, o.body]); } static get permission() { return 'granted'; } static async requestPermission() { return 'granted'; } close() {} }; let hid = false; Object.defineProperty(document, 'hidden', { get: () => hid }); window.__hide = v => { hid = v; document.dispatchEvent(new Event('visibilitychange')); };""")
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready')
        await pg.evaluate("() => { const s = DS.store.settings(); s.permission = 'unrestricted'; const M = DS.service('forge.models'); M.setKey('groq', 'k'); M.select('groq', 'm'); DS.store.state.toggles.marathon = true; DS.service('forge.longruns').set({ notify: true, after: 0.5 }); }")
        script[:] = [{'content': 'finished text', '_slow': 1}]
        r = await pg.evaluate("""async () => { const t = DS.store.newThread(); const t0 = document.title; const p = DS.agent.run(t, 'hi'); await new Promise(r => setTimeout(r, 500)); const o = { busy: document.title, on: __l.on, locked: DS.service('forge.longruns').locked() }; __hide(true); await new Promise(r => setTimeout(r, 50)); o.hiddenOff = __l.off; await p; await new Promise(r => setTimeout(r, 50)); o.done = document.title; o.notes = __l.notes.slice(); __hide(false); o.back = document.title === t0; o.still = DS.service('forge.longruns').locked(); return o; }""")
        check('the screen stays awake only while a long task runs in view', r['on'] == 1 and r['locked'] and r['hiddenOff'] == 1 and not r['still'], r); check('the tab shows working, then done, then its name again', r['busy'].startswith('● ') and r['done'].startswith('✓ ') and r['back'], r); check('a notification says what came out', len(r['notes']) == 1 and 'finished text' in r['notes'][0][1], r['notes'])
        r = await pg.evaluate("""async () => { __l.notes.length = 0; __hide(true); DS.store.settings().permission = 'confirm'; const t = DS.store.newThread(); const part = { type: 'tool', id: 'z', name: 'shell', args: { cmd: 'npm test' } }; const p = DS.agent.callTool({ id: 'z', name: 'shell', args: part.args }, t, { id: 'm', parts: [part] }, part, new AbortController().signal); for (let i = 0; i < 40 && !DS.guard._openClose; i++) await new Promise(r => setTimeout(r, 25)); await new Promise(r => setTimeout(r, 50)); const o = { notes: __l.notes.slice(), title: document.title }; DS.guard._openClose && DS.guard._openClose('deny'); await Promise.race([p, new Promise(r => setTimeout(r, 2000))]); __hide(false); DS.store.settings().permission = 'unrestricted'; return o; }""")
        check('a waiting approval notifies too', len(r['notes']) == 1 and 'OK' in r['notes'][0][0] and r['title'].startswith('! '), r)
        r = await pg.evaluate("async () => { await DS.service('forge.providers.core').discover('groq'); const R = DS.service('forge.router'); const c = R.defaultChain ? R.defaultChain() : R.chain(); const g = c.map((x, i) => [x.provider, i, !!x.extra]).filter(x => x[0] === 'groq'); return { g, firstExtra: c.findIndex(x => x.extra), lastMain: c.map(x => !x.extra).lastIndexOf(true) }; }")
        
        r2 = await pg.evaluate("() => { const M = DS.service('forge.models'), R = DS.service('forge.router'); M.setKey('deepseek', 'k'); M.setKey('openrouter', 'k'); const x = R.chain().filter(x => x.extra).map(x => x.provider + '|' + x.model); const f = (p, m) => R.isFree({ provider: p, model: m }); M.setKey('deepseek', ''); M.setKey('openrouter', ''); return { x, paid: [f('deepseek', 'deepseek-v4-pro'), f('openai-api', 'gpt-6-luna'), f('openrouter', 'openai/gpt-6'), f('gemini', 'gemini-3-pro'), f('nobody', 'x')], free: [f('openrouter', 'a/b:free'), f('groq', 'qwen/qwen3-32b'), f('wllama', 'x')] }; }"); check('the extra models added by themselves are never paid ones', r2['x'] and not any(x.startswith('deepseek') or (x.startswith('openrouter') and 'free' not in x) for x in r2['x']) and not any(r2['paid']) and all(r2['free']), r2)
        check('a provider\'s other models come after every first pick', len(r['g']) >= 2 and r['firstExtra'] > r['lastMain'], r)
        await pg.evaluate("g => { DS.service('forge.providers.core').learnSight && 0; }", GAME); script[:] = [{'tool_calls': [{'index': 0, 'id': 'a', 'function': {'name': 'fs_write', 'arguments': json.dumps({'path': '/g/index.html', 'content': GAME})}}]}, {'tool_calls': [{'index': 0, 'id': 'b', 'function': {'name': 'app_inspect', 'arguments': '{"path":"/g/index.html","seconds":2}'}}]}, {'content': 'looks fine'}]; reqs.clear()
        r = await pg.evaluate("""async () => { const C = DS.service('forge.providers.core'); const see = (C.visionModels && C.visionModels('groq')) || []; DS.service('forge.models').select('groq', 'meta-llama/llama-4-scout-17b-16e-instruct'); const t = DS.store.newThread(); await DS.agent.run(t, 'make a game'); return { sees: C.sees('groq', 'meta-llama/llama-4-scout-17b-16e-instruct'), frame: !!DS.service('forge.observe').lastFrame('/g'), hist: JSON.stringify(t.messages).includes('data:image') }; }""")
        last = json.dumps(reqs[2]['messages'][-1]) if len(reqs) > 2 else ''; check('a model that sees gets a picture of the app it checked', (r['sees'] is True) and 'data:image/jpeg' in last, [r, len(reqs), last[:200]]); check('and the picture is not kept in the chat', not r['hist'])
        check('no page errors', not errs, errs); await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
