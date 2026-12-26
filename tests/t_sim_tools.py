"""Every built-in offline prompt must run with no failed tool call; the plan tool accepts the common shapes."""
import asyncio, os, sys
from playwright.async_api import async_playwright

PROMPTS = ['build a todo app', 'make a snake game', 'build a calculator', 'list files', 'read /AGENTS.md',
           'create a note file hello.md', 'audit the workspace', 'write a forge plugin: hello counter']

async def main():
    bad = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page()
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.wait_for_timeout(300)
        await pg.evaluate("DS.store.settings().permission = 'unrestricted'")
        for prompt in PROMPTS:
            errs = await pg.evaluate("""async (p) => { DS.store.newThread(); const t = DS.store.activeThread(); t.mode = 'act';
              const done = await Promise.race([DS.agent.run(t, p).then(() => true), new Promise(r => setTimeout(() => r(false), 20000))]);
              const parts = t.messages.flatMap(m => m.parts || []).filter(x => x.type === 'tool');
              return { n: parts.length, done, bad: parts.filter(x => x.status !== 'done' && x.status !== 'ok').map(x => x.name + ':' + x.status + ' ' + JSON.stringify(x.result).slice(0, 160)) }; }""", prompt)
            ok = errs['done'] and errs['n'] > 0 and not errs['bad']; bad += not ok
            print(('PASS' if ok else 'FAIL'), prompt, errs['n'], 'calls', '' if errs['done'] else 'TIMEOUT', errs['bad'][:2], flush=True)
        r = await pg.evaluate("""async () => { const t = DS.store.newThread(); const def = DS.agent.tool('update_plan');
          const v = DS.toolkit.validate(def, { plan: [{ step: 'a', status: 'in_progress' }, { step: 'b', status: 'completed' }] });
          await def.run(v.args, { thread: t }); return [v.errors.length, t.plan.steps.map(s => s.text + ':' + s.status).join()]; }""")
        ok = r == [0, 'a:doing,b:done']; bad += not ok; print('PASS' if ok else 'FAIL', 'plan accepts plan/step shape', r)
        await b.close()
    print('FAILS:', bad or 'none'); sys.exit(1 if bad else 0)

asyncio.run(main())
