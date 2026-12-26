#!/usr/bin/env python3
"""Output-quality loop: automatic app_inspect after an .html write (real inspect tool, scripted provider), its limits and
opt-outs, and compaction of long threads through provider.summarize(). usage: t_quality.py <abs html>"""
import sys, os, asyncio
from playwright.async_api import async_playwright
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
SETUP = r"""() => new Promise(res => {
  window.BAD = '<!doctype html><title>t</title><h1>Hi</h1><p>text</p><script>throw new Error("boom-42")</' + 'script>';
  window.GOOD = '<!doctype html><title>t</title><h1>Hi</h1><p>text</p><button>Go</button>';
  window.BLANK = '<!doctype html><title>t</title><canvas id="c" width="300" height="300"></canvas>';
  DS.plugin({ name: 't.quality', apply(ctx) {
    ctx.provider({ id: 'scripted', label: 'Scripted', available: () => true, models: ['s'],
      promptLimit: () => 100000,
      async summarize(text) { window.__sums.push(text); if (window.__sumFail) throw new Error('nope'); return 'SUMMARY-' + window.__sums.length; },
      async stream({ messages }) { window.__sent.push(messages); const r = window.__script[window.__sent.length - 1] || { content: 'done' };
        return { content: r.content || '', reasoning: '', toolCalls: (r.calls || []).map((c, i) => ({ id: 'c' + window.__sent.length + i, name: c.name, args: c.args, raw: JSON.stringify(c.args) })), usage: null }; } }); } });
  window.__go = async (script, opts, t) => { window.__script = script; window.__sent = []; window.__sums = window.__sums || []; t = t || DS.store.newThread(); await DS.agent.run(t, 'go', opts || {});
    const m = t.messages.at(-1); return { tools: m.parts.filter(p => p.type === 'tool').map(p => p.name + ':' + p.status), auto: m.parts.filter(p => p.auto).length, calls: window.__sent.length,
      notes: m.api.filter(a => a.role === 'user' && /Automatic check/.test(a.content)).map(a => a.content), text: m.parts.filter(p => p.type === 'text').map(p => p.text).join('|'), err: m.meta.error, aborted: m.meta.aborted }; };
  window.W = (path, content) => ({ calls: [{ name: 'fs_write', args: { path, content } }] });
  const st = DS.store.settings(); st.provider = 'scripted'; st.forceSim = false; st.permission = 'unrestricted'; st.verify = false;
  setTimeout(res, 150); })"""
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); pg = await b.new_page(viewport={'width': 390, 'height': 844})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(300)
        await pg.evaluate(SETUP); ev = pg.evaluate
        r = await ev("__go([W('/q/index.html', BAD), { content: 'finished' }, W('/q/index.html', GOOD), { content: 'fixed' }])")
        check('broken app: inspected automatically, error handed back, fixed, inspected again', r['tools'] == ['fs_write:ok', 'app_inspect:ok', 'fs_write:ok', 'app_inspect:ok'] and len(r['notes']) == 1 and 'boom-42' in r['notes'][0] and r['calls'] == 4, r)
        r = await ev("__go([W('/q2/index.html', GOOD), { content: 'finished' }])")
        check('healthy app: one inspection, no extra model call', r['auto'] == 1 and not r['notes'] and r['calls'] == 2, r)
        r = await ev("__go([W('/q3/index.html', BLANK), { content: 'finished' }, { content: 'I give up' }])")
        check('blank canvas is reported; an unfixed file is not inspected twice', r['auto'] == 1 and len(r['notes']) == 1 and 'blank canvas' in r['notes'][0] and r['calls'] == 3, r)
        r = await ev("__go([1, 2, 3, 4, 5].flatMap(() => [W('/q4/index.html', BAD), { content: 'done?' }]))")
        check('never more than 2 automatic rounds', r['auto'] == 2 and len(r['notes']) == 2 and r['calls'] == 6, r)
        r = await ev("__go([W('/q5/index.html', GOOD), { calls: [{ name: 'app_inspect', args: { path: '/q5/', ms: 1000 } }] }, { content: 'ok' }])")
        check('no automatic run when the model already inspected (folder path)', r['auto'] == 0 and r['tools'] == ['fs_write:ok', 'app_inspect:ok'], r)
        r = await ev("__go([{ calls: [{ name: 'app_create', args: { name: 'qapp', html: BAD, open: false } }] }, { content: 'done' }])")
        check('app_create is covered too', r['auto'] == 1 and len(r['notes']) == 1, r)
        r = await ev("__go([W('/q6.txt', 'x'), { content: 'ok' }])")
        check('other files do not trigger it', r['auto'] == 0, r)
        r = await ev("(async () => { DS.store.settings().autoVerify = false; const r = await __go([W('/q7/index.html', BAD), { content: 'ok' }]); delete DS.store.settings().autoVerify; return r; })()")
        check('autoVerify: false turns it off', r['auto'] == 0 and r['calls'] == 2, r)
        r = await ev("(async () => { const o = DS.agent.tool; DS.agent.tool = function (n) { return n === 'app_inspect' ? undefined : o.call(this, n); }; const r = await __go([W('/q8/index.html', BAD), { content: 'ok' }]); DS.agent.tool = o; return r; })()")
        check('no-op when app_inspect is not registered', r['auto'] == 0 and r['calls'] == 2 and not r['err'], r)
        r = await ev("__go([W('/q9/index.html', BAD), { content: 'plan' }], { mode: 'plan' })")
        check('never in plan mode', r['auto'] == 0, r)
        r = await ev("""(async () => { const t = DS.store.newThread(); const p = __go([W('/q10/index.html', BAD), { content: 'ok' }], {}, t); for (let i = 0; i < 60 && !t.messages.some(m => (m.parts || []).some(p => p.auto && p.status === 'running')); i++) await new Promise(r => setTimeout(r, 50)); DS.agent.stop(t); return p; })()""")
        check('stop during the automatic inspection ends the run', r['aborted'] and r['calls'] == 2 and r['tools'][-1] == 'app_inspect:aborted', r)
        # ---- compaction: provider limit 100000 → threshold 60000; 12 turns × ~8000 chars
        LONG = """window.__long = () => { const t = DS.store.newThread(); for (let i = 0; i < 6; i++) { t.messages.push({ id: 'u' + i, role: 'user', content: 'Q' + i + ' ' + 'x'.repeat(8000), ts: 1 }, { id: 'a' + i, role: 'assistant', parts: [{ type: 'text', text: 'A' + i + ' ' + 'y'.repeat(8000) }], api: [{ role: 'assistant', content: 'A' + i + ' ' + 'y'.repeat(8000) }], ts: 1, meta: {} }); } return t; };"""
        await ev(LONG)
        r = await ev("""(async () => { window.__sums = []; const t = __long(); await __go([{ content: 'one' }], {}, t); const s1 = window.__sent[0]; const n1 = window.__sums.length; await __go([{ content: 'two' }], {}, t); const s2 = window.__sent[0];
          const f = s => s.slice(1).map(m => m.role[0] + ':' + m.content.slice(0, 2) + (/SUMMARY-1$/.test(m.content) ? 'SUM' : '')); return { n1, n2: window.__sums.length, f1: f(s1), f2: f(s2), upto: t.compact && t.compact.upto, kept: t.messages.length, src: (window.__sums[0] || '').slice(0, 12) }; })()""")
        check('long thread: oldest part summarised once, summary first, last turns verbatim', r['n1'] == 1 and r['f1'][0].endswith('SUM') and r['f1'][-3:] == ['u:Q5', 'a:A5', 'u:go'] and 'u:Q0' not in r['f1'] and r['src'].startswith('USER: Q0'), r)
        check('summary is stored with the id it covers, reused, and no message is deleted', r['n2'] == 1 and r['f2'][0].endswith('SUM') and (r['upto'] or '').startswith('a') and r['kept'] == 16, r)
        r = await ev("""(async () => { window.__sums = []; window.__sumFail = true; const t = __long(); const o = await __go([{ calls: [{ name: 'fs_list', args: { path: '/' } }] }, { content: 'one' }], {}, t); window.__sumFail = false; return { o, n: window.__sums.length, sent: window.__sent[0].length, first: window.__sent[0][1].content.slice(0, 2), c: !!t.compact }; })()""")
        check('failed summary: tried once per run, falls back to the plain history', r['n'] == 1 and not r['c'] and r['first'] == 'Q0' and r['sent'] == 14 and not r['o']['err'], r)
        errs = [e for e in errs if 'boom-42' not in e]  # thrown on purpose inside the inspected apps
        check('no page errors', not errs, errs)
        await b.close()
    print('\nFAILS: ' + (', '.join(fails) if fails else 'none')); sys.exit(1 if fails else 0)
asyncio.run(main())
