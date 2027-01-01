#!/usr/bin/env python3
"""The local bridge for real (Node and Python versions): token, folder, search, shell, a stdio MCP server; and the time limit of a
subagent, which ignores waiting. usage: t_bridge.py <abs html>"""
import sys, os, asyncio, json, subprocess, tempfile, shutil, socket, time
from playwright.async_api import async_playwright
fails = []; ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:600]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
MCP = '''import sys, json
for line in sys.stdin:
    m = json.loads(line); 
    if 'id' not in m: continue
    r = {'initialize': {'protocolVersion': '2025-06-18', 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'x'}}, 'tools/list': {'tools': [{'name': 'echo', 'description': 'Echo', 'inputSchema': {'type': 'object', 'properties': {'t': {'type': 'string'}}}}]}}.get(m['method']) or {'content': [{'type': 'text', 'text': 'echo ' + str((m.get('params') or {}).get('arguments', {}).get('t'))}]}
    print(json.dumps({'jsonrpc': '2.0', 'id': m['id'], 'result': r}), flush=True)
'''
def port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p
H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        for name, cmd in (('node', ['node', ROOT + '/bridge/dsh-bridge.js']), ('python', [sys.executable, ROOT + '/bridge/dsh_bridge.py'])):
            if not shutil.which(cmd[0]): print('NOTE no', cmd[0]); continue
            d = tempfile.mkdtemp(prefix='forge-br-'); os.makedirs(d + '/sub'); open(d + '/hello.txt', 'w').write('hello bridge\nsecond line\n'); open(d + '/sub/a.js', 'w').write('let needle = 1;\n'); open(d + '/mcp.py', 'w').write(MCP); os.symlink('/etc', d + '/out')
            p = port(); pr = subprocess.Popen(cmd + ['--root', d, '--port', str(p), '--token', 'tok-123'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                for _ in range(50):
                    try: socket.create_connection(('127.0.0.1', p), .2).close(); break
                    except OSError: time.sleep(.1)
                pg = await b.new_page(); await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready'); u = 'ws://127.0.0.1:%d' % p
                r = await pg.evaluate("u => DS.bridge.connect(u, 'wrong').then(() => 'in', e => 'refused')", u); check(name + ': a wrong token is refused', r == 'refused', r)
                r = await pg.evaluate("u => DS.bridge.connect(u, 'tok-123').then(i => i, e => String(e))", u); check(name + ': connects', isinstance(r, dict) and os.path.realpath(d) == r.get('root'), r)
                r = await pg.evaluate("""async () => { const s = DS.store; s.settings().permission = 'unrestricted'; const w = s.addWorkspace('local', { type: 'bridge' }); s.switchWorkspace(w.id); const o = {}; o.ls = (await DS.fs.list('/')).map(x => x.name); o.read = (await DS.fs.read('/hello.txt')).content; await DS.fs.write('/new/b.txt', 'x'); o.search = await DS.fs.search('needle'); o.glob = (await DS.fs.glob('**/*.js')).files; try { await DS.fs.read('/out/hostname'); o.esc = 'read'; } catch (e) { o.esc = e.message; }
                  s.newThread(); const call = async (n, a) => { const part = { type: 'tool', id: 'q', name: n, args: a }; const r = await DS.agent.callTool({ id: 'q', name: n, args: a }, s.activeThread(), { id: 'm', parts: [part] }, part, new AbortController().signal); return [part.status, JSON.stringify(r)]; }; o.edit = await call('fs_edit', { path: '/hello.txt', old: 'second', new: '2nd' }); o.sh = await call('shell_run', { cmd: 'echo out; cat hello.txt; exit 3' }); o.slow = await call('shell_run', { cmd: 'sleep 5', timeout: 1 });
                  await DS.mcp.connect({ name: 'std', transport: 'stdio', command: 'python3', args: ['mcp.py'] }, { tool: t => DS.kernel.contribute ? 0 : 0 }).catch(() => 0); s.settings().mcp = [{ name: 'std', transport: 'stdio', command: 'python3', args: ['mcp.py'] }]; await DS.plugins.reload('core.mcp-host'); for (let i = 0; i < 60 && !DS.agent.tool('mcp_std_echo'); i++) await new Promise(r => setTimeout(r, 50)); o.mcp = DS.agent.tool('mcp_std_echo') ? await call('mcp_std_echo', { t: 'yo' }) : ['none', String((DS.mcp.servers.get('std') || {}).err)]; return o; }""")
                check(name + ': the folder is the workspace', 'hello.txt' in r['ls'] and r['read'].startswith('hello bridge') and os.path.exists(d + '/new/b.txt'), r); check(name + ': search and patterns work on it', len(r['search']) == 1 and r['glob'] == ['/sub/a.js'], [r['search'], r['glob']]); check(name + ': a link out of the folder is refused', 'escapes' in r['esc'], r['esc'])
                check(name + ': the agent edits a real file', r['edit'][0] == 'ok' and '2nd line' in open(d + '/hello.txt').read(), r['edit']); check(name + ': shell output and exit code', r['sh'][0] == 'ok' and '2nd' in r['sh'][1] and '3' in r['sh'][1], r['sh']); check(name + ': a slow command is cut off', 'timed' in r['slow'][1], r['slow'])
                check(name + ': a stdio MCP server works', r['mcp'][0] == 'ok' and 'yo' in r['mcp'][1], r['mcp']); await pg.close()
            finally: pr.kill(); shutil.rmtree(d, ignore_errors=True)
        # subagent time limit
        pg = await b.new_page(); n = {'c': 0}
        async def api(r):
            if r.request.method == 'OPTIONS': return await r.fulfill(status=204, headers=H)
            if r.request.url.endswith('/models'): return await r.fulfill(status=200, headers=H, body='{"data":[]}')
            n['c'] += 1
            try:
                if n['c'] == 2: return await r.fulfill(status=429, headers={**H, 'retry-after': '3', 'access-control-expose-headers': 'retry-after'}, body='{"error":{"message":"Rate limit"}}')
                if n['c'] > 3: await asyncio.sleep(30)
                t = {'content': 'part'} if n['c'] == 3 else {'tool_calls': [{'index': 0, 'id': 'c%d' % n['c'], 'function': {'name': 'fs_list', 'arguments': '{}'}}]}
                await r.fulfill(status=200, headers={**H, 'content-type': 'text/event-stream'}, body='data: ' + json.dumps({'choices': [{'delta': t}]}) + '\n\ndata: [DONE]\n\n')
            except Exception: pass
        await pg.route('https://api.groq.com/**', api); await pg.goto('file://' + os.path.abspath(sys.argv[1])); await pg.wait_for_function('window.DS && DS.ready')
        r = await pg.evaluate("""async () => { const s = DS.store.settings(); s.permission = 'unrestricted'; s.freeFallback = false; const M = DS.service('forge.models'); M.setKey('groq', 'k'); M.select('groq', 'm'); DS.store.pluginData('forge.agents').set('minutes', 0.03); DS.store.newThread(); const one = async t => { const t0 = performance.now(); const part = { type: 'tool', id: 'q', name: 'spawn_subagent', args: { role: 'coder', task: t } }; const r = await DS.agent.callTool({ id: 'q', name: 'spawn_subagent', args: part.args }, DS.store.activeThread(), { id: 'm', parts: [part] }, part, new AbortController().signal); return [JSON.stringify(r).slice(0, 400), Math.round(performance.now() - t0)]; }; const w = await one('with a quota pause'); const t = await one('never ends'); return { w, t }; }""")
        check('waiting for a quota does not use up a subagent\'s time', 'part' in r['w'][0] and r['w'][1] > 2900 and 'timeout' not in r['w'][0], r['w']); check('a subagent that takes too long is stopped and says so', 'timeout' in r['t'][0] and r['t'][1] < 6000, r['t']); await b.close()
    print('FAILS:', fails or 'none'); return 1 if fails else 0
sys.exit(asyncio.run(main()))
