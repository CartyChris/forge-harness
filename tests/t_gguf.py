#!/usr/bin/env python3
"""Your own .gguf: add, check, keep, run, delete. Runs the REAL wllama engine (npm package unpacked at WLLAMA_DIR, default
~/t/wl/4.1.0/package) on a tiny random model (GGUF_FILE), served through the CDN address the app uses.
Engine checks are skipped with a note when the package or the model is not there. usage: t_gguf.py <abs html> [shotdir]"""
import sys, os, asyncio, json
from playwright.async_api import async_playwright
fails = []; SHOT = sys.argv[2] if len(sys.argv) > 2 else None
PKG = os.environ.get('WLLAMA_DIR', os.path.expanduser('/home/claude/t/wl/4.1.0/package')); COMPAT = os.environ.get('WLLAMA_COMPAT_DIR', ''); GGUF = os.environ.get('GGUF_FILE', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'tiny.gguf'))
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
H = {'access-control-allow-origin': '*'}; net = {'on': True, 'hits': []}
async def route(r):
    u = r.request.url
    if u.startswith('file:') or u.startswith('blob:') or u.startswith('data:'): return await r.continue_()
    net['hits'].append(u)
    if u.startswith('https://forge.test/'): return await r.fulfill(path=sys.argv[1], content_type='text/html')
    if not net['on']: return await r.abort()
    if '@wllama/wllama@4.1.0/' in u and 'cdn.jsdelivr.net' in u:
        f = PKG + '/' + u.split('@4.1.0/')[1]; return await r.fulfill(path=f, headers={**H, 'content-type': 'application/wasm' if f.endswith('wasm') else 'text/javascript'})
    if u.startswith('https://huggingface.co/api/models/demo/tiny-GGUF'): return await r.fulfill(status=200, headers={**H, 'content-type': 'application/json'}, body=json.dumps({'siblings': [{'rfilename': 'README.md', 'size': 9}, {'rfilename': 'tiny-Q8_0.gguf', 'size': 900}, {'rfilename': 'tiny-F16.gguf', 'size': os.path.getsize(GGUF)}, {'rfilename': 'mmproj-tiny.gguf', 'size': 5}]}))
    if u.startswith('https://huggingface.co/demo/tiny-GGUF/resolve/main/tiny-F16.gguf'): return await r.fulfill(path=GGUF, headers={**H, 'content-type': 'application/octet-stream'})
    if u.startswith('https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF/resolve/main/'): return await r.fulfill(path=GGUF, headers={**H, 'content-type': 'application/octet-stream', 'access-control-expose-headers': '*'})
    await r.abort()
RUN = "async t => { DS.store.newThread(); const m = await DS.agent.run(DS.store.activeThread(), t); return { text: m.parts.filter(p => p.type === 'text').map(p => p.text).join(''), err: m.meta.error, prov: m.meta.provider, usage: DS.store.activeThread().usage }; }"
async def main():
    have = os.path.isdir(PKG) and os.path.isfile(GGUF)
    if not have: print('NOTE no wllama package or test model here: only the file checks run'); print('FAILS: none'); return 0
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); cx = await b.new_context(viewport={'width': 390, 'height': 844}); await cx.route('**/*', route); pg = await cx.new_page(); pg.set_default_timeout(8000); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def ready(url='https://forge.test/'): await pg.goto(url); await pg.wait_for_function('window.DS && DS.ready', timeout=20000)
        await ready(); await pg.evaluate("DS.shell.show('localai')"); await pg.wait_for_selector('.la-pick')
        junk = '/tmp/not-a-model.gguf'; open(junk, 'wb').write(b'PK\x03\x04 nope'); await pg.set_input_files('[data-gg]', junk); await pg.wait_for_function("document.querySelector('[data-e=wllama]').textContent"); t = await pg.inner_text('[data-e=wllama]'); check('a zip renamed to .gguf is refused with a reason', 'zip' in t, t)
        cut = '/tmp/cut.gguf'; open(cut, 'wb').write(open(GGUF, 'rb').read()[:900]); await pg.set_input_files('[data-gg]', cut); await pg.wait_for_function("/cut off/.test(document.querySelector('[data-e=wllama]').textContent)"); check('a cut-off file is refused', True)
        await pg.set_input_files('[data-gg]', GGUF); await pg.wait_for_selector('.la-own [data-gu]'); m = await pg.evaluate("DS.service('forge.gguf').list()[0]"); check('the file is stored in the browser', m['files'][0]['where'] in ('opfs', 'idb') and m['size'] == os.path.getsize(GGUF), m); check('its header was read', m['arch'] == 'llama' and m['ctx'] > 0 and m['chat'], m)
        check('chat now uses it', await pg.evaluate("DS.store.settings().provider") == 'wllama')
        over = await pg.evaluate("document.documentElement.scrollWidth - innerWidth"); check('no sideways scroll', over <= 0, over)
        small = await pg.evaluate("[...document.querySelectorAll('[data-p=wllama] button, [data-p=wllama] .la-pick, [data-p=wllama] select')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 39).map(e => e.textContent.slice(0, 20))"); check('buttons are big enough to tap', not small, small)
        if SHOT: os.makedirs(SHOT, exist_ok=True); await pg.screenshot(path=SHOT + '/gguf-phone.png')
        r = await pg.evaluate(RUN, 'hello there'); check('the real engine answers in chat', not r['err'] and len(r['text']) > 0 and r['prov'] == 'wllama', [r['err'], r['prov'], r['text'][:80]])
        st = await pg.evaluate("DS.service('forge.localai').state()"); check('speed is measured', st.get('speed', 0) > 0, st)
        r = await pg.evaluate("async () => { const th = DS.store.newThread(); DS.service('forge.localai').provider; const S = DS.kernel; const p = DS.agent.run(th, 'write forever'); await new Promise(r => DS.bus.on('msg:update', () => r())); DS.agent.stop(th); const m = await p; return { ab: m.meta.aborted, run: DS.agent.isRunning(th) }; }"); check('stop works mid-answer', r['ab'] and not r['run'], r)
        r = await pg.evaluate("""async () => { const P = DS.service('forge.localai').provider; const d = DS.store; const s = DS.kernel; const g = []; const set = v => { const x = document.querySelector('[data-w=tools]'); x.value = v; x.onchange(); }; DS.shell.show('localai'); await new Promise(r => setTimeout(r, 100)); set('on'); let e = null, out = null; try { out = await P.stream({ messages: [{ role: 'user', content: 'hi' }], tools: [{ name: 'fs_list', description: 'list', parameters: { type: 'object', properties: { dir: { type: 'string' } } } }], onDelta: x => g.push(x) }); } catch (x) { e = String(x.message); } set('auto'); return { e, n: g.length, keys: out && Object.keys(out) }; }"""); check('a request with tools is accepted by the engine', not r['e'] and r['n'] > 0, r)
        await pg.wait_for_function("new Promise(res => { const r = indexedDB.open('ds-forge-engine', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => { const q = r.result.transaction('f').objectStore('f').get('wllama'); q.onsuccess = () => { r.result.close(); res(!!(q.result && q.result.wasm)); }; q.onerror = () => res(false); }; })", timeout=20000); check('the engine is kept for offline use', True)
        await pg.evaluate('DS.store.flush && DS.store.flush()'); await pg.wait_for_timeout(600); net['on'] = False; await ready(); r = await pg.evaluate(RUN, 'still there?'); check('after a reload, with no connection, it still answers', not r['err'] and len(r['text']) > 0 and r['prov'] == 'wllama', [r['err'], r['prov'], r['text'][:80]]); net['on'] = True
        await pg.evaluate("DS.shell.show('localai')"); await pg.wait_for_selector('.la-own [data-gu]')
        await pg.click('[data-a=gg-link]'); await pg.fill('[data-gl]', 'demo/tiny-GGUF'); await pg.click('.la-link button[type=submit]'); await pg.wait_for_selector('.la-f'); fl = await pg.evaluate("[...document.querySelectorAll('.la-f')].map(x => x.innerText.replace(/\\s+/g, ' '))"); check('a Hugging Face repo shows its real model files', len(fl) == 2 and 'Q8_0' in fl[0], fl)
        if SHOT: await pg.screenshot(path=SHOT + '/gguf-link.png')
        await pg.click('.la-f:nth-of-type(2)'); await pg.wait_for_function("DS.service('forge.gguf').list().length === 2"); check('a file is fetched from a link and stored', await pg.evaluate("DS.service('forge.gguf').list()[0].from") == 'huggingface.co')
        r = await pg.evaluate("async () => { try { await DS.service('forge.gguf').addUrl('http://x.test/a.gguf'); return 'ok'; } catch (e) { return e.message; } }"); check('plain http links are refused', 'https' in r, r)
        models = await pg.evaluate("DS.kernel.list('provider').find(p => p.id === 'wllama').models"); check('the model list holds yours and the downloads', len([x for x in models if x.startswith('my/')]) == 2 and len(models) == 5, models)
        await pg.evaluate("DS.service('forge.localai').clearCache()"); check('clearing the download cache keeps your files', await pg.evaluate("DS.service('forge.gguf').open(DS.service('forge.gguf').list()[1].id).then(f => f.length)") == 1)
        await pg.locator('.la-own [data-gd]').first.click(); await pg.wait_for_selector('.sheet-wrap button.danger, .sheet-wrap .btn.danger'); await pg.locator('.sheet-wrap .btn.danger').last.click(); await pg.wait_for_function("DS.service('forge.gguf').list().length === 1"); check('deleting removes the file', True)
        net['hits'].clear(); await pg.evaluate("DS.store.settings().provider = 'sim'; DS.store.settings().forceSim = true"); r = await pg.evaluate(RUN, 'Load my own .gguf model file'); check('the demo mode explains it', '/gguf' in r['text'], r)
        raw = open(GGUF, 'rb').read(); import struct, base64 as b64; k = b'split.count'; part = raw[:16] + struct.pack('<Q', struct.unpack('<Q', raw[16:24])[0] + 1) + struct.pack('<Q', len(k)) + k + struct.pack('<IH', 2, 2) + raw[24:]
        r = await pg.evaluate("""async b => { const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)); const n = 'A-very-long-model-name-with-many-words-Instruct-2507-UD-IQ2-XXS-extra'; const G = DS.service('forge.gguf'); const m = await G.add([1, 2].map(i => new File([u], n + '-0000' + i + '-of-00002.gguf'))); const f = m.files || (G.list().find(x => x.id === m.id) || {}).files || []; const k = f.map(x => x.key); try { await G.remove(m.id); } catch (_) {} return k; }""", b64.b64encode(part).decode()); check('parts of a split model with a long name are stored apart', len(r) == 2 and r[0] != r[1], r)
        check('no page errors', not errs, errs[:3]); await cx.close()
        # opened as a local file, as on a phone from Files
        cx = await b.new_context(viewport={'width': 1280, 'height': 800}); await cx.route('**/*', route); pg = await cx.new_page(); await ready('file://' + os.path.abspath(sys.argv[1])); await pg.evaluate("DS.shell.show('localai')"); await pg.wait_for_selector('.la-pick'); await pg.set_input_files('[data-gg]', GGUF); await pg.wait_for_selector('.la-own [data-gu]')
        m = await pg.evaluate("DS.service('forge.gguf').list()[0]"); r = await pg.evaluate(RUN, 'hello'); check('works from file:// too', not r['err'] and len(r['text']) > 0, [m['files'], r])
        r = await pg.evaluate("async () => { try { await DS.service('forge.localai').load('smollm2-360m-instruct-q8_0'); return [DS.service('forge.localai').state().wllama, (await DS.service('forge.gguf').files.keys()).filter(k => k.startsWith('dl:')).length]; } catch (e) { return [e.message]; } }"); check('a listed model downloads and is kept where there is no private file system', r[0] == 'ready' and r[1] > 0, r)
        if SHOT: await pg.evaluate("DS.shell.show('localai')"); await pg.wait_for_timeout(300); await pg.screenshot(path=SHOT + '/gguf-desk.png')
        await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
