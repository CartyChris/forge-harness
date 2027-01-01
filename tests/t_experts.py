#!/usr/bin/env python3
"""OpenAI through the Responses API and the Experts team (relay, mixture, stand-ins, review). api.openai.com is mocked with the
documented event shapes. usage: t_experts.py <abs html> [shotdir]"""
import sys, os, asyncio, json
from playwright.async_api import async_playwright
fails = []; SHOT = sys.argv[2] if len(sys.argv) > 2 else None
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'retry-after'}
reqs = []; chat = []; rules = {}
def ev(o): return 'event: %s\ndata: %s\n\n' % (o['type'], json.dumps(o))
def resp(model, text='', calls=(), think=''):
    out, s, i = [], '', 0
    if think or calls:
        it = {'type': 'reasoning', 'id': 'rs_%d' % len(reqs), 'summary': [], 'encrypted_content': 'ENC%d' % len(reqs)}; s += ev({'type': 'response.output_item.added', 'output_index': i, 'item': it})
        if think: s += ev({'type': 'response.reasoning_summary_text.delta', 'output_index': i, 'delta': think})
        s += ev({'type': 'response.output_item.done', 'output_index': i, 'item': it}); out.append(it); i += 1
    if text:
        for w in text.split(' '): s += ev({'type': 'response.output_text.delta', 'output_index': i, 'delta': w + ' '})
        it = {'type': 'message', 'id': 'm1', 'role': 'assistant', 'status': 'completed', 'content': [{'type': 'output_text', 'text': text}]}; s += ev({'type': 'response.output_item.done', 'output_index': i, 'item': it}); i += 1
    for n, a in calls:
        it = {'type': 'function_call', 'id': 'fc_%d' % i, 'call_id': 'call_%d_%d' % (len(reqs), i), 'name': n, 'arguments': json.dumps(a), 'status': 'completed'}
        s += ev({'type': 'response.output_item.added', 'output_index': i, 'item': {**it, 'arguments': ''}}) + ev({'type': 'response.function_call_arguments.delta', 'output_index': i, 'item_id': it['id'], 'delta': it['arguments']}) + ev({'type': 'response.output_item.done', 'output_index': i, 'item': it}); i += 1
    return s + ev({'type': 'response.completed', 'response': {'model': model + '-2026', 'status': 'completed', 'usage': {'input_tokens': 100, 'output_tokens': 20, 'total_tokens': 120, 'input_tokens_details': {'cached_tokens': 60}}}})
async def api(route):
    r = route.request
    if r.method == 'OPTIONS': return await route.fulfill(status=204, headers=H)
    if r.url.endswith('/models'): return await route.fulfill(status=200, headers={**H, 'content-type': 'application/json'}, body=json.dumps({'data': [{'id': x} for x in ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-4o', 'text-embedding-3-large', 'whisper-1', 'gpt-image-2', 'gpt-realtime-3']]}))
    b = json.loads(r.post_data or '{}')
    if r.url.endswith('/chat/completions'):
        chat.append(b); return await route.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body='data: ' + json.dumps({'choices': [{'delta': {'content': 'from chat completions'}}]}) + '\n\ndata: [DONE]\n\n')
    reqs.append({'auth': r.headers.get('authorization'), **b}); res = rules['fn'](b)
    if isinstance(res, tuple): return await route.fulfill(status=res[0], headers={**H, 'content-type': 'application/json', **(res[2] if len(res) > 2 else {})}, body=json.dumps(res[1]))
    await route.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body=res)
RUN = "async ([t, fresh]) => { if (fresh) { const r = (DS.store.activeThread() || {}).route; const n = DS.store.newThread(); if (r) n.route = r; } const m = await DS.agent.run(DS.store.activeThread(), t); return { text: m.parts.filter(p => p.type === 'text').map(p => p.text).join(''), think: m.parts.filter(p => p.type === 'reasoning').map(p => p.text).join(''), tools: m.parts.filter(p => p.type === 'tool').map(p => p.name + ':' + p.status), parts: m.parts.map(p => p.type), err: m.meta.error, ex: m.meta.experts, native: m.api.some(a => a.native), usage: DS.store.activeThread().usage, model: m.meta.resolvedModel }; }"
def has_tool_out(b): return sum(1 for i in b['input'] if i.get('type') == 'function_call_output')
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); pg = await b.new_page(viewport={'width': 390, 'height': 844}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); await pg.route('https://api.openai.com/**', api)
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready')
        await pg.evaluate("() => { const s = DS.store.settings(); s.permission = 'unrestricted'; s.freeFallback = false; DS.service('forge.models').setKey('openai-api', 'sk-test'); }")
        await pg.evaluate("DS.service('forge.models').discover('openai-api')")
        ids = await pg.evaluate("DS.service('forge.models').catalog().filter(m => m.provider === 'openai-api').map(m => m.id)")
        check('only chat models are listed after discovery', set(ids) == {'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-sol', 'gpt-6-luna', 'gpt-4o'}, ids)
        # ---- Responses API, one model
        await pg.evaluate("DS.service('forge.models').select('openai-api', 'gpt-6.2-sol')")
        rules['fn'] = lambda q: resp(q['model'], 'Saved it.') if has_tool_out(q) else resp(q['model'], 'On it.', [('fs_write', {'path': '/o.md', 'content': 'hi'})], think='Planning the note')
        r = await pg.evaluate(RUN, ['Write the note o.md', True]); q = reqs[0]
        check('tools run through /v1/responses', r['tools'] == ['fs_write:ok'] and 'Saved it.' in r['text'] and not r['err'] and not chat, r)
        check('request shape follows the docs', q['auth'] == 'Bearer sk-test' and q['input'][0]['role'] == 'developer' and q['tools'][0]['type'] == 'function' and 'name' in q['tools'][0] and q['store'] is False and 'temperature' not in q and 'messages' not in q, {k: q[k] for k in q if k not in ('input', 'tools')})
        types = [i.get('type') or i.get('role') for i in reqs[1]['input']]
        check('reasoning goes back with its tool call', 'reasoning' in types and types.index('reasoning') < types.index('function_call') < types.index('function_call_output') and any(i.get('encrypted_content') == 'ENC1' for i in reqs[1]['input']), types)
        check('reasoning summary shown, usage counted, nothing large stored', 'Planning the note' in r['think'] and r['usage'] == {'in': 200, 'out': 40} and not r['native'], r)
        # account without reasoning summaries
        reqs.clear(); rules['fn'] = lambda q: (400, {'error': {'message': 'Your organization must be verified to generate reasoning summaries.', 'param': 'reasoning.summary'}}) if (q.get('reasoning') or {}).get('summary') else resp(q['model'], 'Fine without.')
        r = await pg.evaluate(RUN, ['Explain this please', True]); check('an unverified account still works', 'Fine without.' in r['text'] and len(reqs) == 2, (len(reqs), r))
        await pg.evaluate("DS.service('forge.models').select('openai-api', 'gpt-4o')"); r = await pg.evaluate(RUN, ['Explain this please', True]); check('older models stay on Chat Completions', 'from chat completions' in r['text'] and chat, r)
        # ---- the team
        team = await pg.evaluate("DS.service('forge.experts').team().map(m => [m.name, m.model, m.jobs.join()])")
        check('OpenAI team picked from the key: Astra leads, newest Sol works, Luna is quick', [t[1:] for t in team] == [['gpt-6.2-astra', 'lead'], ['gpt-6.2-sol', 'work'], ['gpt-6-luna', 'fast']], team)
        await pg.evaluate("() => { const t = DS.store.newThread(); DS.service('forge.experts').use(true, t); }")
        def relay(q):
            n = has_tool_out(q)
            return resp(q['model'], 'Here is the plan.', [('fs_write', {'path': '/t%d.md' % n, 'content': str(n)})]) if n < 3 else resp(q['model'], 'All done by the team.')
        reqs.clear(); rules['fn'] = relay; r = await pg.evaluate(RUN, ['Build three files for me', False])
        check('relay: the Lead starts, the Worker carries on, one chat', [x['model'] for x in reqs] == ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.2-sol', 'gpt-6.2-sol'] and 'All done by the team.' in r['text'] and len(r['tools']) == 3, ([x['model'] for x in reqs], r))
        check('efforts differ by job', reqs[0]['reasoning'].get('effort') == 'high' and reqs[1].get('reasoning', {}).get('effort') != 'high', [x.get('reasoning') for x in reqs[:2]])
        check('the answer says who did what', r['ex'] and [(e['name'], e['steps']) for e in r['ex']] == [('GPT-6.2 Astra', 1), ('GPT-6.2 Sol', 3)] and 'Sol ×3' in r['model'], (r['ex'], r['model']))
        sysm = reqs[1]['input'][0]['content']; check('each member knows its place', 'You are GPT-6.2 Sol, the Worker' in sysm and 'GPT-6.2 Astra (Lead)' in sysm, sysm[-500:])
        reqs.clear(); r = await pg.evaluate(RUN, ['thanks!', False]); check('small talk goes to the Fast one', reqs[0]['model'] == 'gpt-6-luna', [x['model'] for x in reqs])
        # stand-in on quota
        reqs.clear(); rules['fn'] = lambda q: (429, {'error': {'message': 'Rate limit reached'}}, {'retry-after': '40'}) if q['model'] == 'gpt-6.2-sol' else relay(q)
        await pg.evaluate("DS.shell.show('thread')"); run = asyncio.ensure_future(pg.evaluate(RUN, ['Build three files again', True])); await pg.wait_for_selector('.waiting [data-offer]', timeout=8000); ms = [x['model'] for x in reqs]
        check('a paid teammate never steps in unasked', ms == ['gpt-6.2-astra', 'gpt-6.2-sol'] and not await pg.evaluate("DS.service('forge.experts').config().standIn"), ms)
        t = await pg.inner_text('.waiting'); o = await pg.evaluate("(() => { const b = document.querySelector('.waiting [data-offer]').getBoundingClientRect(); return [b.height, document.documentElement.scrollWidth - innerWidth]; })()"); check('the offer names who would take over and fits the phone', 'Let GPT-6.2 Astra (paid) take over' in t and o[0] >= 32 and o[1] <= 0, [t, o])
        if SHOT: os.makedirs(SHOT, exist_ok=True); await pg.screenshot(path=SHOT + '/offer.png')
        await pg.click('.waiting [data-offer]'); r = await run; ms = [x['model'] for x in reqs]
        check('after a yes the task goes on and the empty one rests', not r['err'] and len(r['tools']) == 3 and ms.count('gpt-6.2-sol') == 1 and ms.count('gpt-6.2-astra') > 2, (ms, r))
        # nothing answered yet: the offer stands under the error, and a free model helps without being asked
        await pg.evaluate("DS.service('forge.experts').wake(); DS.service('forge.experts').set({ standIn: false })"); reqs.clear(); rules['fn'] = lambda q: (429, {'error': {'message': 'Rate limit reached'}}, {'retry-after': '90'}) if q['model'] == 'gpt-6-luna' else resp(q['model'], 'Hello from ' + q['model'])
        r = await pg.evaluate(RUN, ['hi there', True]); ms = [x['model'] for x in reqs]; check('a short question does not move to a dearer model either', r['err'] and ms == ['gpt-6-luna'], (ms, r))
        await pg.wait_for_selector('.errbox [data-offer]'); await pg.click('.errbox [data-offer]'); await pg.wait_for_function("(() => { const m = DS.store.activeThread().messages.at(-1); return m.meta.endedAt && !m.meta.error && !DS.agent.isRunning(DS.store.activeThread()); })()", timeout=8000); check('and goes on from the error after a yes', len(reqs) == 2 and reqs[1]['model'] != 'gpt-6-luna', [x['model'] for x in reqs])
        groq = []
        async def g(route):
            if route.request.method == 'OPTIONS': return await route.fulfill(status=204, headers=H)
            if route.request.url.endswith('/models'): return await route.fulfill(status=200, headers=H, body='{"data":[{"id":"qwen/qwen3-32b"}]}')
            groq.append(route.request.url); await route.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body='data: ' + json.dumps({'choices': [{'delta': {'content': 'free help'}}]}) + '\n\ndata: [DONE]\n\n')
        await pg.route('https://api.groq.com/**', g); ds = []; await pg.route('https://api.deepseek.com/**', lambda r: (ds.append(r.request.url), r.abort())[1])
        await pg.evaluate("async () => { const E = DS.service('forge.experts'); E.wake(); E.set({ standIn: false }); DS.service('forge.models').setKey('groq', 'k'); DS.service('forge.models').setKey('deepseek', 'k'); await DS.service('forge.models').discover('groq'); DS.store.settings().freeFallback = true; E.set({ members: E.presets('openai') }); }"); reqs.clear()
        r = await pg.evaluate(RUN, ['hi there', True]); check('a free model steps in by itself, a paid DeepSeek key is left alone', 'free help' in r['text'] and [x['model'] for x in reqs] == ['gpt-6-luna'] and not [u for u in ds if 'completions' in u], (r, ds, [x['model'] for x in reqs]))
        await pg.evaluate("() => { const M = DS.service('forge.models'); M.setKey('groq', ''); M.setKey('deepseek', ''); DS.store.settings().freeFallback = false; DS.service('forge.experts').set({ members: null }); }")
        await pg.evaluate("DS.service('forge.experts').wake()")
        # mixture
        await pg.evaluate("DS.service('forge.experts').set({ mode: 'mixture' })"); reqs.clear()
        def mix(q):
            if not q.get('tools'): return (500, {'error': {'message': 'boom'}}) if q['model'] == 'gpt-6-luna' else resp(q['model'], 'Draft by ' + q['model'])
            return resp(q['model'], 'Merged answer.')
        rules['fn'] = mix; r = await pg.evaluate(RUN, ['Compare two ways to cache data and pick one', True]); final = reqs[-1]
        check('mixture: everyone drafts, the Lead answers with the drafts in hand', len(reqs) == 4 and final['model'] == 'gpt-6.2-astra' and 'Draft by gpt-6.2-sol' in json.dumps(final['input']) and r['text'].strip() == 'Merged answer.' and 'experts' in r['parts'], ([x['model'] for x in reqs], r))
        await pg.evaluate("DS.shell.show('thread'); DS.threadView.renderAll()"); d = await pg.inner_text('.xp-d'); check('drafts can be opened, failures named', '2 drafts compared' in d, d)
        await pg.evaluate("DS.service('forge.experts').wake()")
        ans = await pg.evaluate("async () => { const t = DS.agent.tool('experts_ask'); return t.run({ question: 'Which?' }, { signal: new AbortController().signal }); }")
        check('experts_ask collects every opinion', sum(1 for a in ans['answers'] if a.get('answer')) == 2, ans)
        # review
        await pg.evaluate("DS.service('forge.experts').wake(); DS.service('forge.experts').set({ mode: 'relay', review: true })"); reqs.clear()
        def rev(q): return resp(q['model'], 'The file name is wrong: use /t.md.') if 'You review a teammate' in json.dumps(q['input'][0]) else (resp(q['model'], '', [('fs_write', {'path': '/r.md', 'content': '1'})]) if not has_tool_out(q) else resp(q['model'], 'I wrote the file as /r.md, as you asked me to.'))
        rules['fn'] = rev; r = await pg.evaluate(RUN, ['Write the file t.md', True]); check('the Lead can check finished work', 'checked this' in r['text'] and 'use /t.md' in r['text'], r)
        # view
        for w, h in ((390, 844), (1280, 800)):
            await pg.set_viewport_size({'width': w, 'height': h}); await pg.evaluate("DS.shell.show('experts')"); await pg.wait_for_timeout(250)
            o = await pg.evaluate("(() => { const v = document.querySelector('#v-experts .vscroll'); const small = [...v.querySelectorAll('button')].filter(b => b.offsetWidth && b.getBoundingClientRect().height < 36).map(b => b.textContent); return { x: v.scrollWidth - v.clientWidth, page: document.documentElement.scrollWidth - innerWidth, small }; })()"); check('team screen fits %dx%d' % (w, h), o['x'] <= 0 and o['page'] <= 0 and not o['small'], o)
            if SHOT: os.makedirs(SHOT, exist_ok=True); await pg.screenshot(path='%s/experts-%d.png' % (SHOT, w))
        n0 = await pg.evaluate("DS.service('forge.experts').team().length"); await pg.click('#v-experts [data-rm]'); t = await pg.evaluate("DS.service('forge.experts').team().map(m => m.model)"); check('removing a member removes that member', n0 == 3 and t == ['gpt-6.2-sol', 'gpt-6-luna'], t)
        check('no page errors', not errs, errs[:3]); await b.close()
    print('\nFAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
