#!/usr/bin/env python3
"""The conversation itself: pictures (pick, drop, models that see and models that do not), editing a sent message with versions,
Retry keeping the earlier answer, /compact on any provider, the memory meter. Mocked API. usage: t_conversation.py <abs html> [shotdir]"""
import sys, os, asyncio, json, base64, struct, zlib
from playwright.async_api import async_playwright
fails = []; SHOT = sys.argv[2] if len(sys.argv) > 2 else None
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
def png(w, h):
    raw = b''.join(b'\0' + bytes(v for x in range(w) for v in (x * 255 // w, y * 255 // h, 140)) for y in range(h)); ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b'')
H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}; reqs = []; script = []
def text(t): return 'data: ' + json.dumps({'choices': [{'delta': {'content': t}}]}) + '\n\ndata: [DONE]\n\n'
async def api(route):
    r = route.request
    if r.method == 'OPTIONS': return await route.fulfill(status=204, headers=H)
    if r.url.endswith('/models'): return await route.fulfill(status=200, headers={**H, 'content-type': 'application/json'}, body='{"data":[]}')
    b = json.loads(r.post_data or '{}'); reqs.append(b); step = script.pop(0) if script else text('(no script)'); step = step(b) if callable(step) else step
    if isinstance(step, tuple): return await route.fulfill(status=step[0], headers={**H, 'content-type': 'application/json'}, body=step[1])
    await route.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body=step)
INIT = "() => { const s = DS.store.settings(); s.permission = 'unrestricted'; s.freeFallback = false; s.autoVerify = false; const M = DS.service('forge.models'); M.setKey('groq', 'gsk_test'); M.select('groq', 'mystery-1'); }"
IDLE = "() => !DS.agent.isRunning(DS.store.activeThread())"
TXT = "DS.store.activeThread().messages.map(m => m.role[0] + ':' + (m.role === 'user' ? m.content : m.parts.filter(p => p.type === 'text').map(p => p.text).join('')))"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); cx = await b.new_context(viewport={'width': 390, 'height': 844}); pg = await cx.new_page(); pg.set_default_timeout(8000); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); await cx.route('https://api.groq.com/**', api)
        async def load(): await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.evaluate(INIT)
        async def send(t, steps): reqs.clear(); script[:] = steps; await pg.fill('#cmp-ta', t); await pg.click('#cmp-send'); await pg.wait_for_timeout(60); await pg.wait_for_function(IDLE); await pg.wait_for_timeout(120)
        async def drop(name, mime, data): await pg.evaluate("async ([n, t, d]) => { const b = Uint8Array.from(atob(d), c => c.charCodeAt(0)); await DS.threadView.addFiles([new File([b], n, { type: t })]); }", [name, mime, base64.b64encode(data).decode()])
        await load(); await pg.evaluate("DS.store.newThread()")
        # pictures
        await drop('chart.png', 'image/png', png(2000, 900)); check('a picture shows as a thumbnail before sending', await pg.locator('.ctxchip.pic img').count() == 1)
        if SHOT: os.makedirs(SHOT, exist_ok=True); await pg.screenshot(path=SHOT + '/pic-composer.png')
        await send('What is in this picture?', [text('A colour gradient.')]); um = [m for m in reqs[0]['messages'] if m['role'] == 'user'][-1]; c = um['content']
        check('the model gets the picture', isinstance(c, list) and c[0]['text'].startswith('What is') and c[1]['image_url']['url'].startswith('data:image/'), str(c)[:200])
        dim = await pg.evaluate("u => new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = u; })", c[1]['image_url']['url']) if isinstance(c, list) else []; check('large pictures are scaled down first', dim == [1568, 706], dim)
        check('nothing private leaks into the request', 'images' not in um and 'thumb' not in json.dumps(reqs[0]))
        check('the chat state stays small', await pg.evaluate("JSON.stringify(DS.store.state.threads).length") < 60000)
        check('the picture is in the sent message', await pg.locator('.turn.user .upics img').count() == 1)
        if SHOT: await pg.screenshot(path=SHOT + '/pic-sent.png')
        await send('And the left side?', [text('Darker.')]); check('a follow-up still sees it', any(isinstance(m['content'], list) for m in reqs[0]['messages'] if m['role'] == 'user'))
        await pg.evaluate("DS.service('forge.models').select('groq', 'mystery-2')")
        await send('Look again', [(400, '{"error":{"message":"messages[1].content must be a string"}}'), text('I cannot see pictures.')]); flat = reqs[-1]['messages']
        check('a model that refuses pictures is asked again in words', len(reqs) == 2 and all(isinstance(m['content'], str) for m in flat) and 'cannot see pictures' in json.dumps(flat), len(reqs)); check('the answer says so', 'cannot see pictures' in await pg.locator('.mmeta').last.inner_text())
        await send('Once more', [text('Still blind.')]); check('and it is remembered', len(reqs) == 1 and isinstance(reqs[0]['messages'][1]['content'], str))
        await drop('notes.txt', 'text/plain', b'hello from a file'); await send('Read my notes', [text('Read.')]); check('text files still attach as text', 'hello from a file' in json.dumps(reqs[0]))
        await drop('blob.bin', '', b'\0\1\2\3'); check('other binaries are refused', await pg.locator('.ctxchip').count() == 0)
        await pg.evaluate("DS.store.flush()"); await load(); await pg.evaluate("DS.service('forge.models').select('groq', 'mystery-1')"); await send('After a reload?', [text('Yes.')]); check('pictures survive a reload', any(isinstance(m['content'], list) for m in reqs[0]['messages']))
        await pg.evaluate("DS.shell.show('settings')"); await pg.wait_for_selector('#st-body[data-ready]')
        async with pg.expect_download() as dl: await pg.click('text=Export everything')
        bk = '/tmp/forge-bk.json'; await (await dl.value).save_as(bk); j = json.load(open(bk)); check('a backup holds the pictures but no key', len(j['images']) == 1 and 'gsk_test' not in open(bk).read(), list(j))
        c2 = await b.new_context(viewport={'width': 390, 'height': 844}); p2 = await c2.new_page(); await p2.goto('file://' + os.path.abspath(sys.argv[1])); await p2.wait_for_function('window.DS && DS.ready'); await p2.evaluate("DS.shell.show('settings')"); await p2.wait_for_selector('#st-body[data-ready]')
        async with p2.expect_file_chooser() as fc: await p2.click('button:text-is("Import")')
        async with p2.expect_navigation(): await (await fc.value).set_files(bk)
        await p2.wait_for_function('window.DS && DS.ready'); check('and restores them elsewhere', await p2.evaluate("async () => { const m = DS.store.activeThread().messages.find(x => x.attachments); return (await DS.images.url(m.attachments[0])).startsWith('data:image/'); }")); await c2.close(); await pg.evaluate("DS.shell.show('thread')")
        n = await pg.evaluate("async () => { const a = DS.store.state.meta.images.length; DS.store.removeThread(DS.store.activeThread().id); await DS.images.gc(); return [a, DS.store.state.meta.images.length]; }"); check('deleting the thread frees them', n == [1, 0], n)
        # edit + versions
        await pg.evaluate("DS.store.newThread()"); await send('first question', [text('answer one')]); await send('second question', [text('answer two')])
        u = pg.locator('.turn.user').first; await u.locator('.bubble').click(); await u.locator('[aria-label^="Edit"]').click(); await pg.fill('.uedit textarea', 'first question, better')
        if SHOT: await pg.screenshot(path=SHOT + '/edit.png')
        reqs.clear(); script[:] = [text('answer one b')]; await pg.click('.uedit [data-s]'); await pg.wait_for_timeout(60); await pg.wait_for_function(IDLE); await pg.wait_for_timeout(120); t = await pg.evaluate(TXT); check('an edited message starts a new branch', t == ['u:first question, better', 'a:answer one b'], t)
        check('the model sees only the new wording', 'second question' not in json.dumps(reqs[0]) and 'better' in json.dumps(reqs[0]))
        await pg.click('[aria-label="Earlier version"]'); t = await pg.evaluate(TXT); check('the old version is one tap away, whole', t == ['u:first question', 'a:answer one', 'u:second question', 'a:answer two'], t)
        await pg.click('[aria-label="Later version"]'); t = await pg.evaluate(TXT); check('and back', t == ['u:first question, better', 'a:answer one b'], t)
        if SHOT: await pg.screenshot(path=SHOT + '/versions.png')
        script[:] = [text('answer one c')]; await pg.evaluate("DS.threadView.retry()"); await pg.wait_for_timeout(60); await pg.wait_for_function(IDLE); await pg.wait_for_timeout(120); v = await pg.inner_text('.vn'); t = await pg.evaluate(TXT); check('Retry keeps the earlier answer', v == '3/3' and t[-1] == 'a:answer one c', [v, t])
        await pg.evaluate("DS.store.flush()"); await load(); check('versions survive a reload', await pg.inner_text('.vn') == '3/3')
        script[:] = [(401, '{"error":{"message":"bad key"}}')]; await send('x', [(401, '{"error":{"message":"bad key"}}')]); script[:] = [text('fine')]; await pg.evaluate("DS.threadView.retry()"); await pg.wait_for_timeout(60); await pg.wait_for_function(IDLE); check('a failed attempt is not kept as a version', await pg.evaluate("!DS.store.activeThread().messages.at(-2).vers"))
        # compaction + meter
        await pg.evaluate("DS.store.newThread()")
        for i in range(3): await send('question %d ' % i + 'word ' * 600, [text('long answer %d ' % i + 'text ' * 600)])
        script[:] = [text('SUMMARY: three questions were answered.')]; reqs.clear(); await pg.fill('#cmp-ta', '/compact keep the numbers'); await pg.click('#cmp-send'); await pg.wait_for_selector('.cline'); check('/compact works on any provider', 'keep the numbers' in json.dumps(reqs[0]), reqs[:1])
        await send('next', [text('ok')]); s = json.dumps(reqs[0]); check('the summary replaces the old turns', 'SUMMARY: three' in s and 'question 1' not in s, s[:300])
        await pg.evaluate("DS.store.state.meta.ctxLimits = { 'groq|mystery-1': { chars: 30000, ts: Date.now() } }"); 
        for i in range(2): await send('q%d ' % i + 'word ' * 1100, [text('a%d ' % i + 'text ' * 1100)])
        ring = await pg.evaluate("[document.querySelector('#cmp-ring').hidden, DS.threadView.load(DS.store.activeThread())]"); check('the memory meter appears when it fills up', ring[0] is False and ring[1] > .45, ring)
        await pg.click('#cmp-ring'); await pg.wait_for_selector('.ctxs'); await pg.wait_for_timeout(300)
        if SHOT: await pg.screenshot(path=SHOT + '/memory.png')
        script[:] = [text('SHORT SUMMARY')]; await pg.click('.ctxs [data-n]'); await pg.wait_for_function("DS.store.activeThread().messages.length === 2"); check('a fresh thread can start from the summary', 'SHORT SUMMARY' in (await pg.evaluate(TXT))[0])
        # automatic
        await pg.evaluate("DS.store.newThread()"); seen = []
        def auto(bd): s = json.dumps(bd); seen.append('You summarise' in s); return text('AUTO SUMMARY' if seen[-1] else 'reply ' + 'text ' * 1500)
        for i in range(5): await send('ask %d ' % i + 'word ' * 900, [auto, auto])
        check('a long chat is summarised by itself before it overflows', any(seen) and await pg.evaluate("!!DS.store.activeThread().compact"), seen)
        over = await pg.evaluate("document.documentElement.scrollWidth - innerWidth"); check('no sideways scroll', over <= 0, over); check('no page errors', not errs, errs[:3]); await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
