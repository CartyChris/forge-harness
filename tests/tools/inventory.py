#!/usr/bin/env python3
"""Write a JSON inventory of everything a Forge build offers: plugins, every contribution point (with the fields that matter),
services + their public members, settings + defaults, saved-data keys, core globals and tool schemas.
usage: inventory.py <abs html> <out.json>      then: inventory.py --compare before.json after.json  (exit 1 when anything was removed or narrowed)"""
import sys, os, json
JS = r"""async () => {
  const K = DS.kernel, out = {};
  out.plugins = Object.fromEntries(K.all().map(p => [p.name, { title: p.title, state: p.state }]));
  const pick = { tool: t => ({ gate: t.gate || 'none', params: Object.keys((t.parameters || {}).properties || {}), required: (t.parameters || {}).required || [] }),
    command: c => ({ desc: !!c.desc }), view: v => ({ title: v.title }), shortcut: s => ({}), fence: f => ({ langs: [].concat(f.langs || []) }),
    theme: t => ({ vars: Object.keys(t.vars || {}).length }), provider: p => ({ label: p.label, models: (Array.isArray(p.models) ? p.models : []).map(m => typeof m === 'string' ? m : m.id).filter(Boolean) }), hook: h => ({ event: h.event }) };
  const keyOf = { command: s => '/' + s.name, shortcut: s => s.keys + ' ' + (s.desc || ''), fence: s => [].concat(s.langs || []).join(','), tool: s => s.name, hook: null };
  out.points = {};
  for (const pt of [...K.points.keys()].sort()) {
    const o = {}; const n = {};
    for (const s of K.list(pt)) { let k = keyOf[pt] ? keyOf[pt](s) : pt === 'hook' ? s.__owner + ' ' + s.event : /:\d+$/.test(s.id) ? s.__owner + '#' + (s.label || s.title || pt) : s.id; if (k in o) { n[k] = (n[k] || 1) + 1; k += '~' + n[k]; } o[k] = (pick[pt] || (() => ({})))(s); }
    out.points[pt] = o; }
  out.services = {}; for (const [n, s] of K.services) { try { const ks = new Set(); let p = s.obj; for (let i = 0; p && p !== Object.prototype && p !== Function.prototype && i < 3; i++) { Object.getOwnPropertyNames(p).forEach(k => k[0] !== '_' && k !== 'constructor' && ks.add(k)); p = Object.getPrototypeOf(p); } out.services[n] = [...ks].sort(); } catch (e) { out.services[n] = []; } }
  out.settings = Object.fromEntries(Object.entries(DS.store.defaults().settings).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : v]));
  out.settingsLive = Object.keys(DS.store.settings()).sort();
  out.state = Object.keys(DS.store.state).sort(); out.threadKeys = Object.keys(DS.store.newThread('inv')).sort();
  out.globals = Object.keys(DS).filter(k => k[0] !== '_').sort();
  for (const n of ['util', 'ui', 'fs', 'store', 'agent', 'shell', 'threadView', 'providers', 'toolkit', 'guard', 'render', 'plugins', 'mcp', 'bridge', 'views', 'icons', 'diff']) if (DS[n]) out['DS.' + n] = Object.keys(DS[n]).filter(k => k[0] !== '_').sort();
  out.pluginData = Object.fromEntries(Object.entries(DS.store.state.pluginDataBag).map(([k, v]) => [k, Object.keys(v).sort()]));
  out.toggles = Object.keys(DS.store.state.toggles).sort();
  out.events = null; return out; }"""
def flat(o, pre=''):
    r = {}
    if isinstance(o, dict):
        for k, v in o.items(): r[pre + k] = 1; r.update(flat(v, pre + k + ' › '))
    elif isinstance(o, list):
        for v in o: r[pre + str(v)] = 1
    return r
if sys.argv[1] == '--compare':
    a, b = (json.load(open(p)) for p in sys.argv[2:4]); bad = []
    for sec in a:
        fa, fb = flat(a[sec]), flat(b.get(sec))
        for k in fa:
            if k not in fb and not ('required' in k): bad.append(sec + ' › ' + k)
    for k, v in a['settings'].items():
        if b['settings'].get(k) != v: bad.append('default changed: %s %r → %r' % (k, v, b['settings'].get(k)))
    for n, t in a['points']['tool'].items():
        t2 = b['points']['tool'].get(n)
        if t2 and (set(t2['required']) - set(t['required'])): bad.append('tool %s now requires more: %s' % (n, t2['required']))
        if t2 and t2['gate'] != t['gate']: bad.append('tool %s gate %s → %s' % (n, t['gate'], t2['gate']))
    cnt = lambda d: {k: len(v) for k, v in d['points'].items()}
    ca, cb = cnt(a), cnt(b)
    print('plugins %d → %d' % (len(a['plugins']), len(b['plugins']))); print('  '.join('%s %d→%d' % (k, ca.get(k, 0), cb[k]) for k in cb))
    for x in bad: print('REMOVED/CHANGED', x)
    print('\nFAILS:', len(bad) or 'none'); sys.exit(1 if bad else 0)
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1280, 'height': 800}); pg.goto('file://' + os.path.abspath(sys.argv[1]))
    pg.wait_for_function('window.DS && DS.ready'); pg.wait_for_timeout(1500)
    d = pg.evaluate(JS); json.dump(d, open(sys.argv[2], 'w'), indent=1, sort_keys=True); b.close()
    print('plugins', len(d['plugins']), {k: len(v) for k, v in d['points'].items()}, 'services', len(d['services']))
