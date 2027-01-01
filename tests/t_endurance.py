#!/usr/bin/env python3
"""Long tasks that finish: quota waits with a countdown, dropped streams continued, too-long requests shortened and the limit learned,
loops stopped, messages added mid-run, Continue after a stop / error / closed page, Long run past the step limit. Everything is mocked.
usage: t_endurance.py <abs html>"""
import sys, os, asyncio, json
from playwright.async_api import async_playwright
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:500]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'retry-after'}
def text(t): return 'data: ' + json.dumps({'choices': [{'delta': {'content': t}}]}) + '\n\n'
def tool(name, args, i=0): return 'data: ' + json.dumps({'choices': [{'delta': {'tool_calls': [{'index': i, 'id': 'c%d' % (len(reqs) * 10 + i), 'function': {'name': name, 'arguments': json.dumps(args)}}]}}]}) + '\n\n'
DONE = 'data: [DONE]\n\n'; reqs = []; script = []
async def api(route):
    r = route.request
    if r.method == 'OPTIONS': return await route.fulfill(status=204, headers=H)
    if r.url.endswith('/models'): return await route.fulfill(status=200, headers={**H, 'content-type': 'application/json'}, body='{"data":[]}')
    b = json.loads(r.post_data or '{}'); reqs.append(b); step = script.pop(0) if script else text('(no script)') + DONE
    if callable(step): step = step(b)
    if isinstance(step, tuple): st, body, extra = step; return await route.fulfill(status=st, headers={**H, 'content-type': 'application/json', **extra}, body=body)
    await route.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body=step)
INIT = """() => { const s = DS.store.settings(); s.permission = 'unrestricted'; s.freeFallback = false; s.autoVerify = false; const M = DS.service('forge.models'); M.setKey('groq', 'gsk_test'); M.select('groq', 'test-model'); DS.store.state.toggles.marathon = false; }"""
RUN = "t => { DS.store.newThread(); window.__p = DS.agent.run(DS.store.activeThread(), t); DS.threadView.renderAll(); DS.threadView.syncSend(); return 1; }"
LAST = "(() => { const t = DS.store.activeThread(); const m = t.messages.at(-1); return { text: m.parts.filter(p => p.type === 'text').map(p => p.text).join('|'), parts: m.parts.map(p => p.type + (p.name ? ':' + p.name + ':' + p.status : p.kind ? ':' + p.kind : '')), meta: { error: m.meta.error, aborted: m.meta.aborted, limit: m.meta.limit, interrupted: m.meta.interrupted }, running: DS.agent.isRunning(t), n: t.messages.length, can: DS.agent.canResume(t) }; })()"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); ctx = await b.new_context(viewport={'width': 390, 'height': 844}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); await ctx.route('https://api.groq.com/**', api)
        async def load():
            await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.evaluate(INIT)
        async def run(t, steps, wait=True):
            reqs.clear(); script[:] = steps; await pg.evaluate(RUN, t)
            if wait: await pg.evaluate("async () => { await window.__p; }"); await pg.wait_for_timeout(80)
            return await pg.evaluate(LAST)
        await load()
        # 1. quota in the middle of a task: waits (Retry-After), shows a countdown, goes on from the same step
        await run('Write two notes', [tool('fs_write', {'path': '/notes/a.md', 'content': 'A'}) + DONE, (429, '{"error":{"message":"Rate limit reached"}}', {'retry-after': '3'}), tool('fs_write', {'path': '/notes/b.md', 'content': 'B'}) + DONE, text('Both notes are written.') + DONE], wait=False)
        await pg.wait_for_selector('.waiting', timeout=8000); box = await pg.inner_text('.waiting')
        check('quota pause is shown with a countdown', 'goes on in' in box and 'Try now' in box, box)
        paused = await pg.evaluate("!!DS.store.activeThread().paused"); await pg.evaluate("async () => { await window.__p; }"); r = await pg.evaluate(LAST)
        check('the task finishes after the quota returns', paused and r['text'].endswith('Both notes are written.') and not r['meta']['error'] and r['parts'].count('tool:fs_write:ok') == 2, r)
        check('the earlier step is not done twice', len(reqs) == 4 and sum(1 for m in reqs[3]['messages'] if m['role'] == 'tool') == 2, len(reqs))
        # Try now
        await run('Write one note', [tool('fs_write', {'path': '/notes/c.md', 'content': 'C'}) + DONE, (429, '{"error":{"message":"Rate limit"}}', {'retry-after': '600'}), text('Done now.') + DONE], wait=False)
        await pg.wait_for_selector('.waiting [data-now]'); await pg.click('.waiting [data-now]'); await pg.evaluate("async () => { await window.__p; }"); r = await pg.evaluate(LAST)
        check('“Try now” ends the wait', r['text'].endswith('Done now.'), r)
        # 2. a stream that breaks after text: text kept, rest asked for, one clean answer
        err = 'data: ' + json.dumps({'error': {'message': 'upstream closed', 'code': 502}}) + '\n\n'
        r = await run('Tell me a story please', [text('Once upon ') + text('a time ') + err, text('there was a forge.') + DONE])
        note = reqs[1]['messages'][-2:] if len(reqs) > 1 else []
        check('a dropped answer is continued, not restarted', r['text'] == 'Once upon a time there was a forge.' and not r['meta']['error'] and not any(p.startswith('wait') for p in r['parts']), r)
        check('the model is shown what it already wrote', len(note) == 2 and note[0]['content'] == 'Once upon a time ' and 'Continue exactly' in note[1]['content'], note)
        # 3. request too long: learn the limit, shorten old tool output, succeed
        big = 'x' * 8000
        await pg.evaluate("async b => { for (let i = 0; i < 6; i++) await DS.fs.write('/big' + i + '.txt', b + i); }", big)
        sizes = []
        def toolong(b): sizes.append(len(json.dumps(b))); return (413, json.dumps({'error': {'message': "This model's maximum context length is 12000 tokens. However, your messages resulted in 15230 tokens."}}), {})
        def fits(b): sizes.append(len(json.dumps(b))); return text('Read them all.') + DONE
        r = await run('Read the big files', [''.join(tool('fs_read', {'path': '/big%d.txt' % i}, i) for i in range(6)) + DONE, toolong, fits])
        lim = await pg.evaluate("DS.store.state.meta.ctxLimits")
        check('a too-long request is shortened and retried at once', r['text'].endswith('Read them all.') and len(sizes) == 2 and sizes[1] < sizes[0] * 0.8 and sizes[1] < 42000, (sizes, r))
        check('the model limit is remembered', lim and 20000 < list(lim.values())[0]['chars'] < 36000, lim)
        check('every tool call still has its reply', (lambda ms: all(any(m2.get('tool_call_id') == tc['id'] for m2 in ms) for m in ms for tc in m.get('tool_calls', [])))(reqs[-1]['messages']))
        await pg.evaluate("DS.store.state.meta.ctxLimits = {}")
        # 4. walking in circles
        r = await run('Look around', [tool('fs_list', {'path': '/'}) + DONE] * 9)
        nudged = any('same tool call three times' in str(m.get('content')) for q in reqs for m in q['messages'])
        check('a repeating model is told, then stopped', nudged and r['meta']['limit'] == 'loop' and len(reqs) <= 8, (len(reqs), r))
        # 5. step limit → Continue keeps the same answer
        await pg.evaluate("DS.store.settings().maxSteps = 2")
        r = await run('Make three files', [tool('fs_write', {'path': '/n/%d.md' % i, 'content': str(i)}) + DONE for i in range(3)] + [text('All three are there.') + DONE])
        check('step limit reached, Continue offered', r['meta']['limit'] == 'steps' and r['can'], r)
        await pg.click('.mactions .go'); await pg.wait_for_function("!DS.agent.isRunning(DS.store.activeThread())"); r2 = await pg.evaluate(LAST)
        check('Continue goes on inside the same answer', r2['n'] == 2 and r2['parts'].count('tool:fs_write:ok') == 3 and r2['text'].endswith('All three are there.') and not r2['can'], r2)
        # 6. Long run: past the limit on its own, and until the plan is done
        plan = lambda a, b: {'steps': [{'text': 'one', 'status': a}, {'text': 'two', 'status': b}]}
        await pg.evaluate("DS.store.state.toggles.marathon = true")
        r = await run('Do the plan', [tool('update_plan', plan('doing', 'pending')) + DONE, tool('fs_write', {'path': '/p1', 'content': '1'}) + DONE, tool('update_plan', plan('done', 'doing')) + DONE, text('I think that is enough.') + DONE, tool('update_plan', plan('done', 'done')) + DONE, text('Finished for real.') + DONE])
        check('Long run passes the step limit and finishes the plan', r['text'].endswith('Finished for real.') and not r['meta']['limit'] and len(reqs) == 6 and any('unfinished steps' in str(m.get('content')) for m in reqs[4]['messages']), (len(reqs), r))
        await pg.evaluate("DS.store.state.toggles.marathon = false; DS.store.settings().maxSteps = 14")
        # 7. typing while it works
        await run('Write a note', [(429, '{}', {'retry-after': '2'}), tool('fs_write', {'path': '/s.md', 'content': '1'}) + DONE, text('Done in French.') + DONE], wait=False)
        await pg.wait_for_selector('.waiting'); await pg.fill('#cmp-ta', 'use French please'); stop_visible = await pg.is_visible('#cmp-stop'); await pg.click('#cmp-send')
        await pg.evaluate("async () => { await window.__p; }"); r = await pg.evaluate(LAST)
        check('a message typed mid-run reaches the next step', stop_visible and any('use French please' in str(m.get('content')) for m in reqs[1]['messages']) and 'steer' in r['parts'] and await pg.input_value('#cmp-ta') == '', (stop_visible, r))
        check('it shows as read', 'read by the agent' in await pg.inner_text('.steered'))
        back = await pg.evaluate('DS.store.activeThread().id')
        r2 = await pg.evaluate("""async () => { const A = DS.agent, t = DS.store.newThread('steer'); const msg = { id: 'm', parts: [] }; A.active.set(t.id, { msg, queue: [] }); const o = {}; const real = DS.kernel.hooks; DS.kernel.hooks = async (e, p) => e === 'user:message' ? (/deny/.test(p.text) ? { block: 'policy' } : Object.assign(p, { text: p.text.replace('sk-secret', '[removed]') })) : real.call(DS.kernel, e, p); try { await A.steer(t, 'deny this'); o.deny = 'sent'; } catch (e) { o.deny = e.message; } o.n = msg.parts.length; o.ok = await A.steer(t, 'key sk-secret'); o.q = A.active.get(t.id).queue[0].text; o.part = msg.parts[0].text; DS.kernel.hooks = real; A.active.delete(t.id); return o; }""")
        check('a message typed mid-run passes the same checks as any other', 'policy' in r2['deny'] and r2['n'] == 0 and r2['ok'] is True and r2['q'] == r2['part'] == 'key [removed]', r2)
        await pg.evaluate('id => DS.store.setActive(id)', back)
        # 8. closed page: a quota pause resumes by itself, other cut-off runs offer Continue
        await run('Write a last note', [tool('fs_write', {'path': '/z.md', 'content': '1'}) + DONE, (429, '{}', {'retry-after': '5'}), text('Back again.') + DONE], wait=False)
        await pg.wait_for_selector('.waiting'); await pg.wait_for_timeout(700); await load()
        st = await pg.evaluate(LAST); await pg.wait_for_function("(() => { const t = DS.store.activeThread(); return t.messages.at(-1).parts.some(p => /Back again/.test(p.text || '')) && !DS.agent.isRunning(t); })()", timeout=15000); r = await pg.evaluate(LAST)
        check('a paused task goes on after the page is reopened', r['text'].endswith('Back again.') and r['n'] == 2 and r['parts'].count('tool:fs_write:ok') == 1, (st, r))
        # 9. first message refused: fail fast, do not hide it behind a long wait
        r = await run('hello there friend', [(429, '{"error":{"message":"Rate limit"}}', {'retry-after': '900'})])
        check('a refusal before any work is shown at once', bool(r['meta']['error']) and r['can'], r)
        r = await run('hello there friend', [(401, '{"error":{"message":"bad key"}}', {})]); check('a rejected key never waits', 'key was rejected' in (r['meta']['error'] or ''), r)
        check('no page errors', not errs, errs[:3]); await b.close()
    print('\nFAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
