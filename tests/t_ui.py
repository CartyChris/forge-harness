#!/usr/bin/env python3
"""UI layout audit: every view, the sidebar, rail, header, status bar, sheets/menus and composer at five sizes, visited in sequence
so problems between already-mounted views show too. Fails on: more than one visible view, sideways overflow, covered controls,
clipped or off-screen text, squashed tab strips.
usage: t_ui.py <abs html> [shotdir]"""
import sys, os, asyncio
from playwright.async_api import async_playwright
HTML = os.path.abspath(sys.argv[1]); SHOT = sys.argv[2] if len(sys.argv) > 2 else None
SIZES = [(320, 640), (390, 844), (844, 390), (930, 920), (1440, 900)]
fails = []
def check(n, c, i=''):
    print(('PASS ' if c else 'FAIL ') + n + ((' — ' + str(i)[:1500]) if i and not c else ''), flush=True)
    if not c: fails.append(n)
AUDIT = r"""(scope) => {
  const out = [], W = innerWidth, H = innerHeight, root = document.querySelector(scope); if (!root) return ['missing ' + scope];
  const nm = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const lab = e => nm(e) + ' "' + (e.textContent || e.placeholder || e.getAttribute('aria-label') || '').trim().slice(0, 24) + '"';
  const cs = new Map(), S = e => { let c = cs.get(e); if (!c) cs.set(e, c = getComputedStyle(e)); return c; };
  const vis = e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  /* visible box after every clipping ancestor; scroll = some ancestor can scroll it into view on that axis */
  const clip = (e, r) => { let l = 0, t = 0, R = W, B = H, sx = false, sy = false, hx = null, hy = null, ell = false;
    for (let p = e; p && p !== document.documentElement; p = p.parentElement) { const c = S(p), b = p.getBoundingClientRect();
      if (c.textOverflow === 'ellipsis' || c.webkitLineClamp !== 'none') ell = true;
      const L = b.left + p.clientLeft, T = b.top + p.clientTop;
      if (c.display !== 'inline' && c.overflowX !== 'visible') { if (/auto|scroll/.test(c.overflowX)) sx = sx || p.scrollWidth > p.clientWidth; else if (!sx && (r.left < L - 2 || r.right > L + p.clientWidth + 2)) hx = hx || p; l = Math.max(l, L); R = Math.min(R, L + p.clientWidth); }
      if (c.display !== 'inline' && c.overflowY !== 'visible') { if (/auto|scroll/.test(c.overflowY)) sy = sy || p.scrollHeight > p.clientHeight; else if (!sy && (r.top < T - 3 || r.bottom > T + p.clientHeight + 3)) hy = hy || p; t = Math.max(t, T); B = Math.min(B, T + p.clientHeight); }
      if (c.position === 'fixed') break; }
    if (!sx && !hx && (r.left < -2 || r.right > W + 2)) hx = document.body; if (!sy && !hy && (r.top < -3 || r.bottom > H + 3)) hy = document.body;
    return { l, t, R, B, hx, hy, ell }; };
  const all = [root, ...root.querySelectorAll('*')].filter(e => !e.closest('svg') && vis(e));
  if (document.documentElement.scrollWidth > W || document.body.scrollWidth > W) out.push('PAGE overflows sideways');
  for (const e of all) { const c = S(e), ox = e.scrollWidth - e.clientWidth, oy = e.scrollHeight - e.clientHeight; if (!e.clientWidth || /^(TEXTAREA|INPUT|SELECT|PRE|TABLE|IFRAME|CANVAS)$/.test(e.tagName)) continue;
    if (/auto|scroll/.test(c.overflowX) && ox > 1) {
      const strip = c.overflowY === 'hidden' || oy <= 1, code = /pre/.test(c.whiteSpace) || e.querySelector(':scope > table, :scope > pre') || e.matches('.diffbox');
      if (!code && (oy > 1 && e.clientHeight > 70 || e.matches('.vscroll,.side-body,.sheet-b,#msgs') || !strip)) { const w = [...e.querySelectorAll('*')].filter(x => vis(x) && x.getBoundingClientRect().right > e.getBoundingClientRect().left + e.clientWidth + 1).pop(); out.push('HSCROLL ' + nm(e) + ' +' + ox + (w ? ' by ' + lab(w) : '')); } }
    if (/auto|scroll|hidden/.test(c.overflowX) && c.display.includes('flex') && c.flexDirection === 'row' && e.clientHeight < 60 && oy > 3 && e.querySelector('button')) out.push('SQUASHED ' + nm(e) + ' h=' + e.clientHeight + ' needs ' + e.scrollHeight); }
  for (const e of all) { if (!e.matches('button,a[href],input,select,textarea,[role=button],[role=tab],[data-click]')) continue; const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || S(e).pointerEvents === 'none') continue;
    const k = clip(e.parentElement, r); const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; if (k.hx && !k.ell) out.push('CUT-X ' + lab(e) + ' by ' + nm(k.hx)); if (k.hy) out.push('CUT-Y ' + lab(e) + ' by ' + nm(k.hy));
    if (e.tagName === 'BUTTON' && !/hidden|auto|scroll/.test(S(e).overflowX) && e.scrollWidth > e.clientWidth + 2) out.push('SPILL ' + lab(e) + ' +' + (e.scrollWidth - e.clientWidth));
    const card = e.parentElement.closest('.card,.li'); if (card && S(e).position !== 'absolute' && r.right > card.getBoundingClientRect().right + 1 && !k.hx && !(() => { for (let p = e.parentElement; p && p !== card; p = p.parentElement) if (S(p).overflowX !== 'visible') return true; })()) out.push('OUT-OF-CARD ' + lab(e));
    if (x < k.l || x > k.R || y < k.t || y > k.B - 1) continue; const h = document.elementFromPoint(x, y);
    if (h && h !== e && !e.contains(h) && !h.contains(e) && !(h.closest('label') && h.closest('label').contains(e)) && !h.closest('#toasts')) out.push('COVERED ' + lab(e) + ' by ' + lab(h)); }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; const rg = document.createRange();
  while ((n = w.nextNode())) { const p = n.parentElement; if (!n.data.trim() || !p || p.closest('svg,style,script,textarea,option') || !vis(p)) continue; rg.selectNodeContents(n); const r = rg.getBoundingClientRect(); if (r.width < 2) continue; const k = clip(p, r);
    if (k.hx && !k.ell) out.push('TEXT-X "' + n.data.trim().slice(0, 30) + '" in ' + nm(p) + ' cut by ' + nm(k.hx)); if (k.hy && !k.ell) out.push('TEXT-Y "' + n.data.trim().slice(0, 30) + '" in ' + nm(p) + ' cut by ' + nm(k.hy)); }
  return [...new Set(out)];
}"""
ONE = "() => [...document.querySelectorAll('#views > .view')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.id)"
LONG = "https://example.com/" + "averylongsegment" * 30
async def size(b, w, h):
    tag = f'{w}x{h}'; ctx = await b.new_context(viewport={'width': w, 'height': h}, has_touch=w < 900, is_mobile=w < 900, reduced_motion='reduce')
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto('file://' + HTML); await pg.wait_for_function('window.DS && DS.ready', timeout=30000); await pg.wait_for_timeout(300)
    async def shot(n):
        if SHOT: os.makedirs(SHOT, exist_ok=True); await pg.screenshot(path=f'{SHOT}/{tag}-{n}.png')
    check(f'{tag} welcome', not (r := await pg.evaluate(AUDIT, '#col')), r); await shot('welcome')
    await pg.evaluate("async () => { const s = DS.store.settings(); s.forceSim = true; s.permission = 'unrestricted'; await DS.agent.run(DS.store.newThread(), 'list the files'); }")
    await pg.evaluate("""L => { const t = DS.store.activeThread(); t.messages.push({ id: 'ux', role: 'user', content: 'see ' + L, ts: Date.now() }, { id: 'ax', role: 'assistant', ts: Date.now(), meta: { startedAt: 1, endedAt: 2 }, parts: [
      { type: 'tool', id: 'tx', name: 'tool_call', args: { q: L }, status: 'ok', result: { url: L } }, { type: 'text', text: L + '\\n\\n| a | b | c |\\n|---|---|---|\\n| ' + L + ' | y | z |\\n\\n```js\\nconst u = "' + L + '";\\n```' }] }); DS.threadView.renderAll();
      for (const n of ['Refactor the authentication middleware and write migration notes for the whole team', L]) { const q = DS.store.newThread(); q.title = n; q.messages.push({ id: 'q' + n.length, role: 'user', content: n, ts: Date.now() }); } DS.store.ws().name = 'my-quite-long-workspace-name-for-the-monorepo'; DS.store.setActive(t.id); DS.shell.renderSide(); DS.shell.renderHeader(); }""", LONG)
    await pg.wait_for_timeout(250); check(f'{tag} chat', not (r := await pg.evaluate(AUDIT, '#col')), r); await shot('chat')
    acts = await pg.evaluate("[...document.querySelectorAll('.turn.assistant .mactions')].map(b => b.children.length)")
    check(f'{tag} message row shows at most Copy, Retry and ⋯', acts and max(acts) <= 3, acts)
    await pg.evaluate("[...document.querySelectorAll('.m-more')].pop().click()"); n = await pg.locator('.sheet-wrap .menu button').count(); check(f'{tag} other actions reachable in the ⋯ sheet', n >= 3, n)
    check(f'{tag} message sheet', not (r := await pg.evaluate(AUDIT, '.sheet-wrap')), r); await pg.evaluate("document.querySelectorAll('.sheet-wrap').forEach(x => x.remove())")
    check(f'{tag} rail', not (r := await pg.evaluate(AUDIT, '#rail')), r)
    ids = await pg.evaluate("DS.shell.views().map(v => v.id)"); multi = []
    for rnd in (0, 1):
        for v in ids:
            await pg.evaluate("v => DS.shell.show(v)", v); await pg.wait_for_timeout(220 if rnd == 0 else 30)
            on = await pg.evaluate(ONE)
            if on != ['v-' + v]: multi.append(f'{v}: {on}')
            if rnd == 0 and v != 'thread': check(f'{tag} view {v}', not (r := await pg.evaluate(AUDIT, '#col')), r); await shot('v-' + v)
    check(f'{tag} exactly one view visible, always', not multi, multi)
    await pg.evaluate("DS.shell.show('thread'); DS.shell.side(true)"); await pg.wait_for_timeout(350)
    check(f'{tag} sidebar', not (r := await pg.evaluate(AUDIT, '#side')), r); await shot('side')
    await pg.evaluate("DS.shell.closeDrawer()"); await pg.wait_for_timeout(300)
    for n, js in {'plus menu': "DS.threadView.plusMenu()", 'tier sheet': "DS.views.tierSheet()", 'bridge sheet': "DS.views.bridgeSheet()", 'workspace sheet': "DS.views.workspaceSheet()", 'model picker': "DS.kernel.service('forge.models').openPicker()", 'theme picker': "DS.kernel.service('forge.themes').openPicker()", 'rail more': "document.querySelector('#rail [data-r=\"core:more\"]')?.click()"}.items():
        try: await pg.evaluate('() => { ' + js + ' }')
        except Exception as e: check(f'{tag} {n} opens', False, e); continue
        await pg.wait_for_timeout(300)
        if await pg.locator('.sheet-wrap').count(): check(f'{tag} {n}', not (r := await pg.evaluate(AUDIT, '.sheet-wrap')), r); await shot(n.replace(' ', '-'))
        await pg.evaluate("document.querySelectorAll('.sheet-wrap').forEach(x => x.remove())")
    j = await pg.evaluate("""async () => { const t = DS.store.newThread(), W = ms => new Promise(r => setTimeout(r, ms)), el = document.querySelector('#msgs'); for (let i = 0; i < 220; i++) t.messages.push({ id: 'lu' + i, role: 'user', content: 'q ' + i, ts: 1 }, { id: 'la' + i, role: 'assistant', ts: 1, meta: { startedAt: 1, endedAt: 2 }, parts: [{ type: 'text', text: 'answer ' + i + ' ' + 'lorem ipsum '.repeat(40) }] });
      DS.shell.show('thread'); DS.threadView.renderAll(); await W(200); const gap = () => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight), J = document.querySelector('#jump'), o = { bottom: gap(), hid0: J.hidden, cv: getComputedStyle(document.querySelector('.turn')).contentVisibility };
      el.scrollTop -= 2000; await W(100); o.shown = !J.hidden; const top = DS.threadView.topTurn(); const p = DS.agent.run(t, 'list the files', {}); await p; await W(200); o.moved = Math.round(Math.abs(document.querySelector('[data-id=' + top.id + ']').getBoundingClientRect().top - top.y)); o.up = gap() > 500; J.click(); await W(200); o.back = gap(); o.hid1 = J.hidden;
      document.querySelector('[data-id=la3]').scrollIntoView(); await W(150); const r = document.querySelector('[data-id=la3]').getBoundingClientRect(); o.anchor = r.top > -50 && r.top < innerHeight; return o; }""")
    check(f'{tag} 440-message thread: bottom exact, reader not dragged, jump button works, anchors land', j['bottom'] <= 2 and j['hid0'] and j['cv'] == 'auto' and j['shown'] and j['moved'] < 40 and j['up'] and j['back'] <= 2 and j['hid1'] and j['anchor'], j)
    check(f'{tag} no page errors', not errs, errs[:3]); await ctx.close()
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); only = os.environ.get('UI_SIZE')
        for s in SIZES:
            if not only or only == '%dx%d' % s: await size(b, *s)
        await b.close()
asyncio.run(main()); print('\nFAILS:', fails or 'none'); sys.exit(1 if fails else 0)
