#!/usr/bin/env python3
"""Claude (built into this artifact) provider. window.claude is mocked with the artifact runtime contract
(use('sample') / use('downloads')): default provider inside an artifact, prompt-mode tool calls run through the agent loop,
streaming via onText, tiers per role, not_granted handled honestly, downloads routed through the capability,
and outside an artifact nothing changes. usage: t_claude_artifact.py <abs html>"""
import json, sys, os, asyncio
from playwright.async_api import async_playwright
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:500]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
MOCK = r"""
(() => {
  window.__calls = []; window.__saves = []; window.__mode = 'ok';
  const sample = async (input, opts) => {
    window.__calls.push({ input: JSON.parse(JSON.stringify(input)), tier: opts && opts.modelTier, effort: opts && opts.effort, cache: opts && opts.cache, images: ((opts && opts.images) || []).map(b => b.type + ':' + b.size) });
    const q = window.__queue && window.__queue.length ? window.__queue.shift() : null;  /* scripted replies: {text, truncated} | {code, reason, partial} */
    if (q) { if (q.wait) await new Promise(r => setTimeout(r, q.wait)); if (q.partial) opts.onText({ text: q.partial, delta: q.partial }); if (q.code) throw { code: q.code, reason: q.reason, message: 'mock' }; if (opts && opts.onText) opts.onText({ text: q.text, delta: q.text }); return { text: q.text, truncated: !!q.truncated, modelTierApplied: opts.modelTier || 'default' }; }
    if (window.__mode === 'deny') throw { code: 'not_granted', message: 'viewer declined' };
    const last = input[input.length - 1].content;
    let text;
    if (/fail twice/i.test(input.map(t => t.content).join(' ')) && input.filter(t => t.role === 'assistant' && /nope-/.test(t.content)).length < 2) text = 'Trying.\n```tool_call\n{"name":"fs_read","arguments":{"path":"/nope-' + window.__calls.length + '.txt"}}\n```';
    else if (/\[TOOL_RESULT/.test(last)) text = 'Saved the note. Done.';
    else if (/write a note/i.test(last)) text = 'I will save it.\n```tool_call\n{"name":"fs_write","arguments":{"path":"/notes/claude.md","content":"hello from claude"}}\n```';
    else text = 'Hello from Claude (mock), tier ' + (opts && opts.modelTier);
    let acc = '';
    for (const ch of text.match(/.{1,12}/gs)) { await new Promise(r => setTimeout(r, 5)); acc += ch; opts && opts.onText && opts.onText({ text: acc, delta: ch }); }
    return { text, truncated: false, modelTierApplied: opts && opts.modelTier || 'default' };
  };
  sample.limits = async () => ({ maxPromptBytes: 262144, modelTiers: ['default', 'complex', 'quick', 'inherit'], tools: { maxCount: 10 }, ...(window.__noImages ? {} : { images: { maxCount: 5, maxInputBytes: 20971520, mediaTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] } }) });
  const api = { sample, downloads: { save: async (o) => { window.__saves.push({ filename: o.filename, size: o.data && o.data.size }); } }, permissions: { manage: async () => {}, state: async () => ({}) } };
  window.claude = { use: name => Promise.resolve(api[name] || null) };
})();
"""
RUN = """async (txt) => { const t = DS.store.newThread(); await DS.agent.run(t, txt); const m = t.messages.at(-1);
  return { text: (m.parts || []).filter(p => p.type === 'text').map(p => p.text).join(''), tools: (m.parts || []).filter(p => p.type === 'tool').map(p => p.name + ':' + p.status), meta: m.meta, err: m.meta && m.meta.error }; }"""
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        # inside an artifact
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); await ctx.add_init_script(MOCK)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        net = []; pg.on('request', lambda r: net.append(r.url) if not r.url.startswith(('file:', 'data:', 'blob:')) else None)
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(600)
        s = await pg.evaluate("(() => { const s = DS.store.settings(); return { provider: s.provider, models: s.models, pick: DS.providers.pick().id, live: DS.providers.isLive() }; })()")
        check('inside an artifact Claude (built in) is the default provider', s['provider'] == 'claude_artifact' and s['pick'] == 'claude_artifact' and s['live'], s)
        check('agent/trainer/judge: executor auto, planner complex·high, critic quick', s['models'].get('executor') == 'claude-auto' and s['models'].get('planner') == 'claude-complex-high' and s['models'].get('critic') == 'claude-quick', s['models'])
        note = await pg.evaluate("document.body.innerText.includes('No API key needed')")
        check('the "No API key needed" notice is shown', note)
        r = await pg.evaluate(RUN, 'hi there')
        c = await pg.evaluate("window.__calls.at(-1)")
        check('chat answered by Claude via sample (streamed)', 'Hello from Claude (mock), tier quick' in r['text'], r)
        check('instructions sent as a leading user turn, ends on user, cache off', c['input'][0]['role'] == 'user' and '[INSTRUCTIONS' in c['input'][0]['content'] and c['input'][-1]['role'] == 'user' and c['cache'] is False, c['input'][0]['content'][:200])
        check('message tagged with the real provider', r['meta'].get('provider') == 'claude_artifact', r['meta'])
        await pg.evaluate("DS.store.settings().permission = 'unrestricted'")
        r2 = await pg.evaluate(RUN, 'please write a note')
        f = await pg.evaluate("DS.fs.read('/notes/claude.md')")
        check('prompt-mode tool call runs through the agent loop (fs_write), fence not shown', 'fs_write:ok' in r2['tools'] and (f or {}).get('content') == 'hello from claude' and 'Done' in r2['text'] and 'tool_call' not in r2['text'], {'r': r2, 'f': f})
        tool_turn = await pg.evaluate("window.__calls.at(-1).input.at(-1).content")
        check('tool result returned to Claude as a [TOOL_RESULT] user turn', '[TOOL_RESULT' in tool_turn, tool_turn[:200])
        # auto tier/effort: hard first step → complex·high, follow-up → default, failures → escalate
        await pg.evaluate("window.__calls.length = 0")
        await pg.evaluate(RUN, 'please build a small snake game app')
        cs = await pg.evaluate("window.__calls.map(c => c.tier + '/' + (c.effort || ''))")
        check('auto: first step of a hard task runs on complex · high effort', cs and cs[0] == 'complex/high', cs)
        await pg.evaluate("window.__calls.length = 0")
        await pg.evaluate(RUN, 'please fail twice')
        cs2 = await pg.evaluate("window.__calls.map(c => c.tier + '/' + (c.effort || ''))")
        check('auto: escalates to complex after two tool failures', len(cs2) >= 3 and cs2[2].startswith('complex'), cs2)
        roles = await pg.evaluate("(() => { const r = DS.service('forge.agents').roles(); return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.provider + ':' + v.model])); })()")
        check('self-orchestration: Claude team roles on cheaper/stronger tiers', roles.get('orchestrator') == 'claude_artifact:claude-complex-high' and roles.get('fast') == 'claude_artifact:claude-quick' and roles.get('coder') == 'claude_artifact:claude-default', roles)
        head = await pg.evaluate("window.__calls.at(-1).input[0].content")
        check('Claude is told it may delegate to cheaper copies of itself', 'DELEGATION' in head and 'spawn_subagent' in head, head[-400:])
        await pg.evaluate("DS.service('forge.claudeArtifact').applyTeam('mixed')")
        rm = await pg.evaluate("DS.service('forge.agents').roles().researcher.provider")
        check('team preset: Claude lead + free workers', rm == 'auto', rm)
        await pg.evaluate("DS.shell.show('settings')"); await pg.wait_for_timeout(300)
        opt = await pg.evaluate("[...document.querySelectorAll('[data-exec] option')].map(o => o.value)")
        check('model picker offers auto, inherit (when the viewer supports it) and tiers', 'claude-auto' in opt and 'claude-inherit' in opt and 'claude-complex-high' in opt, opt)
        await pg.evaluate("DS.shell.show('thread')")
        await pg.evaluate("DS.util.download('x.txt', 'abc')"); await pg.wait_for_timeout(100)
        sv = await pg.evaluate("window.__saves")
        check('downloads go through the artifact downloads capability', sv and sv[0]['filename'] == 'x.txt' and sv[0]['size'] == 3, sv)
        await pg.evaluate("DS.shell.show('settings')"); await pg.wait_for_timeout(500)
        ov = await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        sec = await pg.evaluate("document.body.innerText.includes('Claude (built into this artifact)')")
        check('settings section present, no horizontal overflow at 390', sec and ov <= 1, {'sec': sec, 'ov': ov})
        ext = [u for u in net if 'fonts.googleapis' not in u and 'fonts.gstatic' not in u]
        check('no network requests needed for Claude answers', not ext, ext[:5])
        # ---- scripted replies: length limit, temporary errors, images, long threads, Deep
        await pg.evaluate("DS.shell.show('thread')")
        q = lambda script, txt, opts='{}', pre='': pg.evaluate("""async ([script, txt]) => { window.__calls.length = 0; window.__queue = script; const t = DS.store.newThread(); %s; const t0 = performance.now(); await DS.agent.run(t, txt, %s); const m = t.messages.at(-1); window.__t = t;
          return { text: m.parts.filter(p => p.type === 'text').map(p => p.text).join(''), reason: m.parts.filter(p => p.type === 'reasoning').map(p => p.text).join(''), tools: m.parts.filter(p => p.type === 'tool').map(p => p.name + ':' + p.status), ms: performance.now() - t0, provider: m.meta.provider, err: m.meta.error, aborted: m.meta.aborted, left: window.__queue.length,
            calls: window.__calls.map(c => ({ tier: c.tier, effort: c.effort, images: c.images, n: c.input.length, last: c.input.at(-1).content, prev: (c.input.at(-2) || {}), roles: c.input.map(i => i.role[0]).join('') })) }; }""" % (pre, opts), [script, txt])
        r = await q([{'text': 'The first half and ', 'truncated': True}, {'text': 'the second half.'}], 'say it')
        check('truncated answer: continued and stitched, partial sent back as the assistant turn', r['text'] == 'The first half and the second half.' and len(r['calls']) == 2 and r['calls'][1]['prev'] == {'role': 'assistant', 'content': 'The first half and '} and 'Continue exactly' in r['calls'][1]['last'], r)
        r = await q([{'text': 'Saving.\n```tool_call\n{"name":"fs_write","arguments":{"path":"/cut.txt","content":"alpha ', 'truncated': True}, {'text': 'beta"}}\n```'}, {'text': 'Saved.'}], 'save it')
        f = await pg.evaluate("DS.fs.read('/cut.txt').then(f => f.content).catch(e => String(e))")
        check('cut inside a tool call: stitched into one valid call, fence never shown', r['tools'] == ['fs_write:ok'] and f == 'alpha beta' and 'tool_call' not in r['text'] and 'alpha' not in r['text'] and len(r['calls']) == 3, {'r': r, 'f': f})
        r = await q([{'text': '```tool_call\n{"name":"fs_write","arguments":{"path":"/cut2.txt",', 'truncated': True}, {'text': '```tool_call\n"content":"gamma"}}\n```'}, {'text': 'Saved.'}], 'save it')
        f = await pg.evaluate("DS.fs.read('/cut2.txt').then(f => f.content).catch(e => String(e))")
        check('a fence opener repeated by the continuation is dropped', r['tools'] == ['fs_write:ok'] and f == 'gamma', {'r': r, 'f': f})
        r = await q([{'text': 'p%d ' % i, 'truncated': True} for i in range(6)], 'say it')
        check('at most 3 continuations', len(r['calls']) == 4 and r['text'].strip() == 'p0 p1 p2 p3', r)
        r = await q([{'text': 'Part one.', 'truncated': True}, {'code': 'prompt_too_large'}], 'say it')
        check('failed continuation keeps the partial answer', r['text'] == 'Part one.' and not r['err'], r)
        r = await q([{'code': 'rate_limited'}, {'code': 'upstream_error'}, {'text': 'recovered'}], 'say it')
        check('temporary errors: two retries with backoff, then the answer', r['text'] == 'recovered' and len(r['calls']) == 3 and r['ms'] > 2500 and r['provider'] == 'claude_artifact', r)
        r = await q([{'code': 'upstream_error'}] * 3 + [{'text': 'never'}], 'say it')
        check('gives up after two retries', len(r['calls']) == 3 and 'never' not in r['text'], r)
        r = await q([{'code': 'rate_limited', 'reason': 'usage_limit'}, {'text': 'never'}], 'say it')
        check('own usage limit is not retried', len(r['calls']) == 1, r)
        r = await q([{'partial': 'Some visible words here ' * 2, 'code': 'upstream_error'}, {'text': 'never'}], 'say it')
        check('once text was shown, only the rest is asked for', len(r['calls']) == 2 and r['text'].startswith('Some visible words here') and 'Continue exactly' in json.dumps(r['calls'][1]), r)
        r = await q([{'code': 'upstream_error'}, {'text': 'never'}], 'say it', pre="setTimeout(() => DS.agent.stop(t), 300)")
        check('stop during the backoff ends at once', len(r['calls']) == 1 and r['aborted'] and r['ms'] < 850, r)
        PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        r = await q([{'text': 'seen'}], 'look', opts="{ attachments: [{ dataUrl: '%s' }, { dataUrl: 'data:image/png;base64,@@bad@@' }, 'nonsense', null] }" % PX)
        check('attached image sent as a Blob and mentioned; bad data URLs ignored', len(r['calls'][0]['images']) == 1 and r['calls'][0]['images'][0].startswith('image/png:') and '1 image(s) attached' in r['calls'][0]['last'] and r['text'] == 'seen', r)
        r = await q([{'code': 'image_rejected'}, {'text': 'text only'}], 'look', opts="{ attachments: [{ dataUrl: '%s' }] }" % PX)
        check('rejected image: same question again without it', r['text'] == 'text only' and r['calls'][1]['images'] == [] and 'could not be sent' in r['calls'][1]['last'], r)
        await pg.evaluate("(px) => { const o = DS.service('forge.observe'); window.__frames = []; window.__hadLF = o.lastFrame; o.lastFrame = p => { window.__frames.push(p); return { img: px }; }; }", PX)
        html = '<!doctype html><title>x</title><h1>Hello</h1><p>a</p><button>b</button>'
        W = '```tool_call\n' + __import__('json').dumps({'name': 'fs_write', 'arguments': {'path': '/vis/index.html', 'content': html}}) + '\n```'
        I = '```tool_call\n{"name":"app_inspect","arguments":{"path":"/vis/","ms":1000}}\n```'
        r = await q([{'text': W}, {'text': I}, {'text': '```tool_call\n{"name":"fs_list","arguments":{"path":"/"}}\n```'}, {'text': 'ok'}], 'say it')
        fr = await pg.evaluate("window.__frames")
        check('newest app frame goes with the call after app_inspect, once', [len(c['images']) for c in r['calls']] == [0, 0, 1, 0] and 'screenshot of the running app /vis/index.html' in r['calls'][2]['last'] and fr == ['/vis/index.html'], {'r': r, 'fr': fr})
        await pg.evaluate("DS.service('forge.observe').lastFrame = window.__hadLF")
        # same path with the real Observatory (no stub): a real frame of a running canvas app reaches the model
        anim = '<!doctype html><title>anim</title><canvas id="c" width="320" height="480"></canvas><script>const x=document.getElementById("c").getContext("2d");let n=0;(function f(){n+=4;x.fillStyle="#123";x.fillRect(0,0,320,480);x.fillStyle="#fc0";x.fillRect(n%280,200,60,60);x.fillStyle="#4af";x.beginPath();x.arc(160,n%440,30,0,7);x.fill();requestAnimationFrame(f)})()</script>'
        C = '```tool_call\n' + __import__('json').dumps({'name': 'app_create', 'arguments': {'name': 'anim', 'html': anim, 'open': False}}) + '\n```'
        I = '```tool_call\n{"name":"app_inspect","arguments":{"path":"/apps/anim/","ms":2000}}\n```'
        r = await q([{'text': C}, {'text': I}, {'text': 'ok'}], 'say it')
        im = r['calls'][2]['images'] if len(r['calls']) > 2 else []
        check('real app frame (no stub) reaches the model as a jpeg Blob', r['tools'] == ['app_create:ok', 'app_inspect:ok'] and len(im) == 1 and im[0].startswith('image/jpeg:') and int(im[0].split(':')[1]) > 500, r)
        r = await q([{'text': 'SUMMARY'}, {'text': 'answer'}], 'say it', pre="for (let i = 0; i < 10; i++) { const c = 'A' + i + 'y'.repeat(9000); t.messages.push({ id: 'u' + i, role: 'user', content: 'Q' + i + 'x'.repeat(9000), ts: 1 }, { id: 'a' + i, role: 'assistant', parts: [{ type: 'text', text: c }], api: [{ role: 'assistant', content: c }], ts: 1, meta: {} }); }")
        check('long thread: quick tier writes the summary, then the real call', r['calls'][0]['tier'] == 'quick' and 'Q0' in r['calls'][0]['last'] and r['text'] == 'answer' and len(r['calls']) == 2 and r['calls'][1]['n'] < 21, {**r, 'calls': [(c['tier'], c['n']) for c in r['calls']]})
        await pg.evaluate("DS.store.state.toggles.deep = true")
        r = await q([{'text': 'plan-A', 'wait': 150}, {'text': 'plan-B', 'wait': 150}, {'text': 'MERGED-PLAN'}, {'text': '```tool_call\n{"name":"fs_list","arguments":{"path":"/"}}\n```'}, {'text': 'built'}], 'please build a small app')
        c = r['calls']
        check('Deep: two default-tier plans, complex tier merges, plan reused in every step', [x['tier'] for x in c[:3]] == ['default', 'default', 'complex'] and 'plan-A' in c[2]['last'] and 'plan-B' in c[2]['last'] and len(c) == 5 and 'MERGED-PLAN' in c[3]['last'] and 'MERGED-PLAN' in c[4]['last'] and r['text'] == 'built' and 'MERGED-PLAN' in r['reason'], r)
        r = await q([{'text': 'hey'}], 'hi there')
        check('Deep leaves simple messages alone', len(r['calls']) == 1, r)
        await pg.evaluate("DS.store.state.toggles.deep = false; window.__queue = null")
        # declined consent → honest error, then free fallback/Sim path still answers
        await pg.evaluate("window.__mode = 'deny'")
        r3 = await pg.evaluate(RUN, 'hi again')
        avail = await pg.evaluate("DS.kernel.list('provider').find(p => p.id === 'claude_artifact').available()")
        check('declined consent: provider marked unavailable and the run still gets an answer (fallback)', avail is False and (len(r3['text']) > 0 or r3['err']), {'r': r3, 'avail': avail})
        check('no page errors (artifact)', not errs, errs)
        await ctx.close()
        # outside an artifact: nothing changes
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(400)
        s2 = await pg.evaluate("(() => ({ provider: DS.store.settings().provider, avail: DS.kernel.list('provider').find(p => p.id === 'claude_artifact').available(), note: document.body.innerText.includes('No API key needed') }))()")
        check('outside an artifact: default stays OpenRouter, provider unavailable, no notice', s2['provider'] == 'openai' and s2['avail'] is False and not s2['note'], s2)
        check('no page errors (file://)', not errs, errs)
        await b.close()
    print('\nFAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
