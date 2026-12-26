#!/usr/bin/env python3
"""Free/keyless provider reliability: tolerant streaming, tools fallback, health ranking, hedged start, status panel.
All endpoints are mocked. usage: t_providers.py <abs html>"""
import sys, os, asyncio, json
from playwright.async_api import async_playwright
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS'}
KILO, LLM7, BLOCK, OVH = 'ai-gateway.kilo.ai', 'api.llm7.io', 'blockrun.ai', 'oai.endpoints.kepler.ai.cloud.ovh.net'
def ev(text): return 'data: ' + json.dumps({'choices': [{'delta': {'content': text}}]}) + '\n\n'
# feeds exact byte chunks through the real reader; returns text, streamed text, tool calls, or the error
READ = """async ({ chunks, ct }) => { const core = DS.service('forge.providers.core'); let shown = '';
  const st = new ReadableStream({ start(c) { chunks.forEach(b => c.enqueue(new Uint8Array(b))); c.close(); } });
  try { const r = await core.readSSE(new Response(st, { headers: { 'content-type': ct || 'text/event-stream' } }), d => { if (d.content) shown += d.content; }, {});
    return { content: r.content, reasoning: r.reasoning, shown, calls: r.toolCalls.map(c => [c.name, c.args]) }; } catch (e) { return { err: e.message, status: e.status, shown }; } }"""
RUN = """async (txt) => { const t = DS.store.newThread(); const t0 = performance.now(); await DS.agent.run(t, txt); const m = t.messages.at(-1);
  const text = (m.parts || []).filter(p => p.type === 'text').map(p => p.text).join('') || m.content || ''; const r = DS.service('forge.router').last();
  return { text, ms: performance.now() - t0, used: r && r.used, tried: r && r.tried }; }"""
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        async def fresh(mode):
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}); pg = await ctx.new_page(); errs = []; hits = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            async def handler(route):
                req = route.request; u = req.url; host = u.split('/')[2]
                try:
                    if req.method == 'OPTIONS': return await route.fulfill(status=204, headers=CORS)
                    if req.method == 'GET': return await route.fulfill(status=200, headers=CORS, content_type='application/json', body='{"data":[]}')
                    body = json.loads(req.post_data or '{}'); hits.append({'host': host, 'body': body, 'auth': req.headers.get('authorization')})
                    m = mode.get(host, 'abort')
                    if callable(m): m = m(body)
                    delay = 0
                    if isinstance(m, tuple): delay, m = m
                    if delay: await asyncio.sleep(delay)
                    if m == 'abort': return await route.abort()
                    if isinstance(m, int): return await route.fulfill(status=m, headers=CORS, content_type='application/json', body='{"error":{"message":"test %d"}}' % m)
                    if isinstance(m, dict): return await route.fulfill(status=m['s'], headers=CORS, content_type='application/json', body=m['b'])
                    return await route.fulfill(status=200, headers=dict(CORS, **{'content-type': 'text/event-stream'}), body=ev(m) + 'data: [DONE]\n\n' if m else '')
                except Exception: pass
            await pg.route(lambda u: not u.startswith('file:'), handler)
            await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(300)
            return ctx, pg, errs, hits
        # ---- 1 stream robustness
        ctx, pg, errs, hits = await fresh({})
        async def read(raw, size=None, ct=None):
            raw = raw if isinstance(raw, bytes) else raw.encode()
            ch = [list(raw)] if not size else [list(raw[i:i + size]) for i in range(0, len(raw), size)]
            return await pg.evaluate(READ, {'chunks': ch, 'ct': ct})
        r = await read((': ping\n\nevent: message\n' + ev('héllo ') + ev('wörld 🎉') + 'data: [DONE]\n\n').replace('\n', '\r\n').encode().replace(b'\\u00e9', 'é'.encode()), 1)
        check('CRLF + comment + event lines, one byte per chunk', r.get('content') == 'héllo wörld 🎉' == r.get('shown'), r)
        raw = 'data: {"choices":[{"delta":{"content":"日本 🎉"}}]}\n\n'
        r = await read(raw, 3); check('UTF-8 characters split across chunks', r.get('content') == '日本 🎉', r)
        r = await read('data: {"choices":\ndata: [{"delta":{"content":"multi"}}]}\n\n'); check('several data: lines form one event', r.get('content') == 'multi', r)
        r = await read('data: {"choices":[{"delta":{"content":"a"}}]}\ndata: {"choices":[{"delta":{"content":"b"}}]}'); check('no blank lines, no [DONE], no last newline', r.get('content') == 'ab', r)
        r = await read('data: {"error":{"message":"Rate limit exceeded","code":429}}\n\n'); check('error object inside a 200 stream is an error', r.get('status') == 429 and 'Rate limit' in r['err'], r)
        r = await read('event: error\ndata: {"message":"upstream died"}\n\n'); check('event: error is an error', r.get('status') == 502 and 'upstream died' in r['err'], r)
        body = json.dumps({'choices': [{'message': {'content': 'plain', 'tool_calls': [{'id': 'a', 'function': {'name': 'x', 'arguments': '{"p":1}'}}, {'id': 'b', 'function': {'name': 'y', 'arguments': '{"q":2}'}}]}}]}, indent=1)
        for ct in ('application/json', 'text/event-stream'):
            r = await read(body, 7, ct); check('plain JSON body although a stream was asked (%s)' % ct, r.get('content') == 'plain' and r.get('calls') == [['x', {'p': 1}], ['y', {'q': 2}]], r)
        r = await read(ev('<think>pl') + ev('an</thi') + ev('nk>answer')); check('<think> tags split across events', r.get('content') == 'answer' and r.get('reasoning') == 'plan', r)
        await ctx.close()
        ctx, pg, errs, hits = await fresh({KILO: '', BLOCK: 'from blockrun'})
        r = await pg.evaluate(RUN, 'say hi'); check('empty 200 reply moves on to the next free model', r['text'].strip() == 'from blockrun', r)
        check('no page errors (1)', not errs, errs); await ctx.close()
        # ---- 2 tools fallback
        for st, msg in ((404, 'No endpoints found that support tool use'), (422, 'function calling is not supported')):
            ctx, pg, errs, hits = await fresh({KILO: lambda bd: {'s': st, 'b': json.dumps({'error': {'message': msg}})} if bd.get('tools') else 'prompt mode ok'})
            r = await pg.evaluate(RUN, 'say hi'); n1 = len([h for h in hits if h['host'] == KILO]); r2 = await pg.evaluate(RUN, 'say hi again'); k = [h for h in hits if h['host'] == KILO]
            check('%d about tools → one retry in prompt mode' % st, 'prompt mode ok' in r['text'] and n1 == 2 and 'tools' in k[0]['body'] and 'tools' not in k[1]['body'] and 'TOOL_PROTOCOL' in json.dumps(k[1]['body']), {'r': r, 'n': n1})
            check('%d: remembered for the session' % st, len(k) > 2 and all('tools' not in h['body'] for h in k[1:]), [sorted(h['body']) for h in k])
            await ctx.close()
        # ---- 3 health ranking
        ctx, pg, errs, hits = await fresh({})
        chain = "DS.service('forge.router').chain().map(c => c.provider)"
        c0 = await pg.evaluate(chain); check('unknown entries keep the default order', c0[:3] == ['kilo', 'blockrun', 'ovh'], c0)
        await pg.evaluate("(() => { const R = DS.service('forge.router'); R.chain().filter(c => c.provider === 'blockrun').forEach(c => { for (let i = 0; i < 4; i++) R.noteHealth('blockrun', c.model, false); }); DS.service('forge.providers.core').spec('blockrun').models.forEach(m => { for (let i = 0; i < 4; i++) R.noteHealth('blockrun', m.id, false); }); })()")
        c1 = await pg.evaluate(chain); check('a failing provider sinks', c1.index('blockrun') > c1.index('ovh') and c1[0] == 'kilo', c1)
        await pg.evaluate("(() => { const R = DS.service('forge.router'); const o = R.chain().find(c => c.provider === 'ovh'); for (let i = 0; i < 5; i++) R.noteHealth('ovh', o.model, true, 200); const k = R.chain().find(c => c.provider === 'kilo'); for (let i = 0; i < 5; i++) R.noteHealth('kilo', k.model, true, 6000); })()")
        c2 = await pg.evaluate(chain); check('a fast provider passes a slow one', c2[0] == 'ovh', c2)
        await pg.evaluate("DS.store.flush && DS.store.flush()"); await pg.wait_for_timeout(1200); await pg.reload(); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(300)
        c3 = await pg.evaluate(chain); check('ranking survives a reload', c3[0] == 'ovh', c3)
        await pg.evaluate("(() => { const d = Date.now; Date.now = () => d() + 6 * 3600e3; })()")
        c4 = await pg.evaluate(chain); check('ranking recovers over time', c4[:3] == ['kilo', 'blockrun', 'ovh'], c4)
        await ctx.close()
        # ---- 4 hedged start
        ctx, pg, errs, hits = await fresh({KILO: (3, 'SLOW-LOSER'), BLOCK: 'fast winner'})
        await pg.evaluate("DS.store.settings().freeHedgeMs = 600"); r = await pg.evaluate(RUN, 'hi'); await pg.wait_for_timeout(3000)
        txt = await pg.evaluate("document.body.innerText + JSON.stringify(DS.store.activeThread().messages)")
        check('silent first model: the next one starts beside it and wins', r['text'] == 'fast winner' and 500 < r['ms'] < 2800 and len(hits) == 2, {'r': r, 'n': len(hits)})
        check('no text from the loser is ever shown', 'SLOW-LOSER' not in txt); await ctx.close()
        ctx, pg, errs, hits = await fresh({KILO: (1.5, 'first wins'), BLOCK: (4, 'LATE'), OVH: 'THIRD'})
        await pg.evaluate("DS.store.settings().freeHedgeMs = 500"); r = await pg.evaluate(RUN, 'hi')
        check('the first model can still win, and at most two run', r['text'] == 'first wins' and [h['host'] for h in hits] == [KILO, BLOCK], {'r': r, 'h': [h['host'] for h in hits]}); await ctx.close()
        ctx, pg, errs, hits = await fresh({KILO: (1.5, 'only one'), BLOCK: 'x'})
        await pg.evaluate("Object.assign(DS.store.settings(), { freeHedgeMs: 300, freeHedge: false })"); r = await pg.evaluate(RUN, 'hi')
        check('freeHedge=false never starts a second model', r['text'] == 'only one' and len(hits) == 1, {'r': r, 'n': len(hits)}); await ctx.close()
        ctx, pg, errs, hits = await fresh({KILO: (9, 'x'), BLOCK: (9, 'y')})
        r = await pg.evaluate("""async () => { DS.store.settings().freeHedgeMs = 200; const ac = new AbortController(); setTimeout(() => ac.abort(), 700); const t0 = performance.now();
          try { await DS.providers.pick().stream({ messages: [{ role: 'user', content: 'x' }], tools: [], signal: ac.signal }); return 'answered'; } catch (e) { return [e.name, performance.now() - t0 < 2000]; } }""")
        check('Stop cancels both runs at once', r == ['AbortError', True], r); check('no page errors (4)', not errs, errs); await ctx.close()
        # ---- 5 status panel
        ctx, pg, errs, hits = await fresh({KILO: 'pong', BLOCK: 429, OVH: 401, LLM7: 404, 'api.z.ai': (12, 'late')})
        await pg.evaluate("DS.service('forge.models').setKey('zai', 'gsk_SECRETKEY'); DS.shell.show('freeai')"); await pg.wait_for_timeout(400)
        check('opening the view sends nothing', not hits, [h['host'] for h in hits])
        await pg.click('[data-chk]'); await pg.wait_for_function("/Test again/.test(document.querySelector('[data-chk]').textContent)", timeout=15000)
        st = await pg.evaluate("Object.fromEntries([...document.querySelectorAll('.fx-sr')].map(n => [n.dataset.sp, n.dataset.state + '|' + n.innerText]))")
        got = {k: v.split('|')[0] for k, v in st.items()}
        check('per-provider verdicts', got.get('kilo') == 'ok' and got.get('blockrun') == 'rate' and got.get('ovh') == 'key' and got.get('llm7') == 'gone' and got.get('pollinations') == 'blocked' and got.get('zai') == 'slow', st)
        if len(sys.argv) > 2: await pg.screenshot(path=sys.argv[2])
        check('working row shows latency', ' s' in st['kilo'].split('Working')[-1], st['kilo'])
        geo = await pg.evaluate("({ over: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('.fx-st, .fx-st *')].filter(n => n.getBoundingClientRect().right > innerWidth + 1).length, h: document.querySelector('[data-chk]').getBoundingClientRect().height })")
        check('no overflow at 390px, button at least 40px', geo['over'] <= 1 and geo['wide'] == 0 and geo['h'] >= 40, geo)
        c = await pg.evaluate("DS.service('forge.router').health()"); check('results feed the ranking', any(k.startswith('kilo|') and v['ok'] > .7 for k, v in c.items()) and any(k.startswith('blockrun|') and v['ok'] < .7 for k, v in c.items()), c)
        check('keyless calls carry no Authorization header', all(h['auth'] is None for h in hits if h['host'] != 'api.z.ai'))
        check('the saved key is not shown', 'SECRETKEY' not in await pg.evaluate("document.body.innerText")); check('no page errors (5)', not errs, errs); await ctx.close()
        await b.close()
    print('\nFAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
