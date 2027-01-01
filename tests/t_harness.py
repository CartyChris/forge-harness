#!/usr/bin/env python3
"""Harness plumbing: forgiving edits, several edits in one step, file patterns, "always allow" rules, per-call gates, a stricter MCP
client (session loss, paging, resources, prompts, slow servers), settings search. usage: t_harness.py <abs html> [shotdir]"""
import sys, os, asyncio, json
from playwright.async_api import async_playwright
fails = []; SHOT = sys.argv[2] if len(sys.argv) > 2 else None
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Mcp-Session-Id'}; log = []; srv = {'sid': 's1', 'forget': False}
async def mcp(route):
    r = route.request
    if r.method == 'OPTIONS': return await route.fulfill(status=204, headers=H)
    b = json.loads(r.post_data); log.append((b['method'], 'id' in b, r.headers.get('mcp-session-id'), r.headers.get('mcp-protocol-version'))); m = b['method']; p = b.get('params') or {}
    if m == 'initialize': srv['sid'] = 's%d' % len(log); srv['forget'] = False; return await route.fulfill(status=200, headers={**H, 'content-type': 'application/json', 'Mcp-Session-Id': srv['sid']}, body=json.dumps({'jsonrpc': '2.0', 'id': b['id'], 'result': {'protocolVersion': '2025-06-18', 'capabilities': {'tools': {}, 'resources': {}, 'prompts': {}}, 'serverInfo': {'name': 'demo'}}}))
    if m.startswith('notifications/'): return await route.fulfill(status=202, headers=H)
    if srv['forget'] or r.headers.get('mcp-session-id') != srv['sid']: return await route.fulfill(status=404, headers=H, body='no session')
    if m == 'tools/list': res = {'tools': [{'name': 'add', 'description': 'Add', 'inputSchema': {'type': 'object', 'properties': {'a': {'type': 'number'}}}, 'annotations': {'readOnlyHint': True}}], 'nextCursor': 'p2'} if not p.get('cursor') else {'tools': [{'name': 'slow', 'description': 'Slow', 'inputSchema': {'type': 'object', 'properties': {}}}]}
    elif m == 'tools/call':
        if p['name'] == 'slow': await asyncio.sleep(3)
        res = {'content': [{'type': 'text', 'text': 'sum is 5'}, {'type': 'image', 'data': 'xx', 'mimeType': 'image/png'}]}
    elif m == 'resources/list': res = {'resources': [{'uri': 'doc://guide', 'name': 'Guide'}]}
    elif m == 'resources/read': res = {'contents': [{'uri': p['uri'], 'text': 'the guide text'}]}
    elif m == 'prompts/list': res = {'prompts': [{'name': 'review', 'description': 'Review', 'arguments': [{'name': 'topic'}]}]}
    elif m == 'prompts/get': res = {'messages': [{'role': 'user', 'content': {'type': 'text', 'text': 'Review this: ' + p['arguments'].get('topic', '')}}]}
    else: return await route.fulfill(status=400, headers=H)
    o = json.dumps({'jsonrpc': '2.0', 'id': b['id'], 'result': res}); body = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: ' + o + '\n\n'
    try: await route.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body=body)
    except Exception: pass
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); cx = await b.new_context(viewport={'width': 390, 'height': 844}); pg = await cx.new_page(); pg.set_default_timeout(8000); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); await cx.route('https://mcp.test/**', mcp)
        await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); await pg.evaluate("DS.store.settings().permission = 'unrestricted'; DS.store.newThread()")
        CALL = "async ([n, a]) => { const th = DS.store.activeThread(); const part = { type: 'tool', id: 'x', name: n, args: a }; const msg = { id: 'm', parts: [part] }; const r = await DS.agent.callTool({ id: 'x', name: n, args: a }, th, msg, part, new AbortController().signal); return { s: part.status, r }; }"
        call = lambda n, a: pg.evaluate(CALL, [n, a])
        src = 'function a() {\n    if (x) {\n        go(1);   \n    }\n}\nfunction b() {\n    go(2);\n}\n'; W = lambda c=src: pg.evaluate("c => DS.fs.write('/t.js', c)", c); R = lambda: pg.evaluate("async () => (await DS.fs.read('/t.js')).content")
        await W(); r = await call('fs_edit', {'path': '/t.js', 'old': 'go(2);', 'new': 'go(3);'}); check('an exact edit still works', r['s'] == 'ok' and 'go(3);' in await R(), r)
        await W(); r = await call('fs_edit', {'path': '/t.js', 'old': 'if (x) {\n  go(1);\n}', 'new': 'if (y) {\n  go(9);\n  more();\n}'}); t = await R(); check('wrong indentation is matched and the new text is re-indented', r['s'] == 'ok' and '    if (y) {\n' in t and t.count('{') == t.count('}'), [r, t])
        await W(src.replace('\n', '\r\n')); r = await call('fs_edit', {'path': '/t.js', 'old': 'function b() {\n    go(2);', 'new': 'function b() {\n    go(7);'}); t = await R(); check('Windows line endings are kept', r['s'] == 'ok' and 'go(7);\r\n' in t and '\n\n' not in t.replace('\r', ''), [r, t])
        await W('const v = "a  b";\n'); r = await call('fs_edit', {'path': '/t.js', 'old': 'const v = "a b";', 'new': 'const v = "c";'}); check('spaces inside a line must match', r['s'] == 'err' and 'a  b' in await R(), r)
        await W('a\nx  \nb\nx\n'); r = await call('fs_edit', {'path': '/t.js', 'old': 'x', 'new': 'y'}); check('two places are never guessed between', r['s'] == 'err' and 'matches 2' in str(r), r)
        await W(); r = await call('fs_edit', {'path': '/t.js', 'old': 'function b(arg) { go(2) }', 'new': ''}); check('a miss shows the closest lines', r['s'] == 'err' and 'line 6' in str(r) and await R() == src, r)
        r = await call('fs_multi_edit', {'path': '/t.js', 'edits': [{'old': 'go(1);', 'new': 'one();'}, {'old': 'go(2);', 'new': 'two();'}]}); t = await R(); check('several edits in one step', r['s'] == 'ok' and 'one();' in t and 'two();' in t, r)
        r = await call('fs_multi_edit', {'path': '/t.js', 'edits': [{'old': 'one();', 'new': 'zzz'}, {'old': 'nope()', 'new': ''}]}); check('all or nothing', r['s'] == 'err' and await R() == t and 'edit 2 of 2' in str(r), r)
        await pg.evaluate("async () => { await DS.fs.write('/src/a/deep.js', '1'); await DS.fs.write('/src/x.css', '1'); }"); g = lambda p, d=None: pg.evaluate("async ([p, d]) => (await DS.fs.glob(p, d || '/')).files", [p, d]); check('file patterns', '/src/a/deep.js' in await g('*.js') and await g('src/**/*.css') == ['/src/x.css'] and '/src/main.js' in await g('src/*.js') and '/src/a/deep.js' not in await g('src/*.js') and await g('*.js', '/src/a') == ['/src/a/deep.js'], [await g('*.js'), await g('src/**/*.css'), await g('src/*.js'), await g('*.js', '/src/a')])
        check('the tools are in every request', await pg.evaluate("(() => { const s = DS.toolkit.scope(DS.agent.toolDefs('act'), null, 'hi').defs.map(d => d.name); return s.includes('fs_multi_edit') && s.includes('fs_glob') && s.length < 40; })()"))
        # rules
        k = await pg.evaluate("[['shell', { cmd: 'npm test -- --watch=false' }], ['shell', { cmd: 'git status' }], ['shell', { cmd: 'git status; rm -rf x' }], ['shell', { cmd: 'rm x' }], ['shell', { cmd: 'python a.py' }], ['shell', { cmd: 'ls $(pwd)' }], ['shell', { cmd: 'git -c alias.x=!sh x' }], ['shell', { cmd: 'npm run build' }], ['shell', { cmd: 'npm exec foo' }], ['shell', { cmd: 'uv run a.py' }], ['shell', { cmd: './x.sh' }], ['shell', { cmd: 'FOO=1 ls' }], ['shell', { cmd: 'ls -la' }], ['net', { args: { url: 'https://example.com/a' } }], ['net', { args: { url: 'http://example.com' } }], ['write', { path: '/a' }]].map(x => DS.guard.ruleKey(x[0], x[1]))"); check('only plain commands and https sites can be remembered', k == ['npm test', 'git status', '', '', '', '', '', 'npm run build', '', '', '', '', 'ls', 'example.com', '', ''], k)
        await pg.evaluate("DS.store.settings().permission = 'supervised'; window.__r = DS.guard.check('shell', { cmd: 'git status' }, DS.store.activeThread(), 'shell_run'); 0"); await pg.wait_for_selector('.appr-rule'); await pg.wait_for_timeout(300)
        if SHOT: os.makedirs(SHOT, exist_ok=True); await pg.screenshot(path=SHOT + '/approve.png')
        await pg.click('.appr-rule'); r = await pg.evaluate("window.__r"); r2 = await pg.evaluate("DS.guard.check('shell', { cmd: 'git status -s' }, DS.store.activeThread(), 'shell_run')"); check('“Always allow” is remembered for that command', r['allowed'] and r2.get('rule'), [r, r2])
        await pg.evaluate("window.__d = 0; DS.guard.check('shell', { cmd: 'git push' }, DS.store.activeThread(), 'shell_run').then(x => window.__d = x); 0"); await pg.wait_for_selector('.appr-rule'); check('other commands still ask', await pg.evaluate("window.__d") == 0); await pg.evaluate("DS.guard.cancelPending()"); await pg.wait_for_timeout(300)
        await pg.evaluate("DS.store.activeThread().taint = 'medium'; window.__d = 0; DS.guard.check('shell', { cmd: 'git status && ls' }, DS.store.activeThread(), 'shell_run').then(x => window.__d = x); 0"); await pg.wait_for_timeout(400); check('a flagged command never uses a rule', await pg.evaluate("window.__d") == 0 and await pg.locator('.appr-rule').count() == 0); await pg.evaluate("DS.guard.cancelPending(); DS.store.activeThread().taint = 'low'"); await pg.wait_for_timeout(300)
        # per-call gate
        r = await pg.evaluate("async () => { const un = DS.kernel.contribute ? null : null; await DS.plugins.install ? 0 : 0; const seen = []; const o = DS.guard.check; DS.guard.check = async (a) => { seen.push(a); return { allowed: true }; }; const t = DS.agent.tool('fs_list'); const g0 = t.gate; t.gate = a => a.path === '/x' ? 'net' : 'none'; const th = DS.store.activeThread(); for (const p of ['/', '/x']) await DS.agent.callTool({ id: 'q', name: 'fs_list', args: { path: p } }, th, { parts: [] }, { args: {} }, new AbortController().signal); t.gate = g0; DS.guard.check = o; return seen; }"); check('a tool can ask per call', r == ['net'], r)
        # MCP
        await pg.evaluate("DS.store.settings().permission = 'unrestricted'; DS.store.settings().mcp = [{ name: 'demo', url: 'https://mcp.test/mcp' }]; DS.plugins.reload('core.mcp-host')"); await pg.wait_for_function("DS.mcp.servers.get('demo') && DS.mcp.servers.get('demo').status === 'ready'")
        check('the handshake follows the protocol', log[0][0] == 'initialize' and log[1][0] == 'notifications/initialized' and log[1][1] is False and log[2][3] == '2025-06-18', log[:3]); ts = await pg.evaluate("DS.agent.tools().map(t => t.name).filter(n => n.startsWith('mcp_'))"); check('every page of tools is read', sorted(ts) == ['mcp_demo_add', 'mcp_demo_resource', 'mcp_demo_slow'], ts)
        r = await call('mcp_demo_add', {'a': 2}); check('a tool answers through a stream', r['s'] == 'ok' and 'sum' in r['r'] and 'picture' in r['r'], r); srv['forget'] = True; r = await call('mcp_demo_add', {'a': 2}); check('a lost session is opened again by itself', r['s'] == 'ok', r)
        r = await call('mcp_demo_resource', {'uri': 'doc://guide'}); check('resources can be read', 'guide' in r['r'] and 'text' in r['r'], r); await pg.fill('#cmp-ta', '/demo-review the login page'); await pg.click('#cmp-send'); await pg.wait_for_function("document.querySelector('#cmp-ta').value.includes('Review this')"); check('server prompts are slash commands', True); await pg.fill('#cmp-ta', '')
        await pg.evaluate("DS.mcp.servers.get('demo').cfg.timeout = 1"); r = await call('mcp_demo_slow', {}); check('a slow server times out with a reason', r['s'] == 'err' and 'did not answer' in str(r), r); check('connected tools are always offered', await pg.evaluate("DS.toolkit.scope(DS.agent.toolDefs('act'), null, 'hi').defs.some(d => d.name === 'mcp_demo_add')"))
        # settings
        await pg.evaluate("DS.shell.show('settings')"); await pg.wait_for_selector('#st-body[data-ready]'); n = await pg.locator('.st-sec').count(); await pg.fill('#st-q', 'always allow'); await pg.wait_for_timeout(80); vis = await pg.locator('.st-sec:visible').count(); check('settings can be searched', 0 < vis < n and 'git status' in await pg.inner_text('#st-body'), [vis, n])
        if SHOT: await pg.fill('#st-q', ''); await pg.screenshot(path=SHOT + '/settings.png')
        await pg.fill('#st-q', 'git status'); await pg.click('.st-sec:visible .li .btn'); check('a rule can be taken back', await pg.evaluate("DS.store.settings().allowRules.length") == 0); await pg.fill('#st-q', ''); await pg.locator('#st-nav .chip', has_text='Bridge').first.click(); await pg.wait_for_timeout(400); y = await pg.evaluate("document.querySelector('.st-sec[data-t=Bridge]').getBoundingClientRect().top - document.querySelector('#st-body').getBoundingClientRect().top"); check('section chips jump', abs(y) < 30, y)
        over = await pg.evaluate("document.documentElement.scrollWidth - innerWidth"); check('no sideways scroll', over <= 0, over); check('no page errors', not errs, errs[:3]); await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
