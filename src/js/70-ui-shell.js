/* ═══════════════════════════ UI SHELL: header · sidebar · tabs · bottom nav · status bar · themes · shortcuts ═══════════════════════════ */
const UI = DS.shell = {
  current: 'thread', mounted: new Map(), themeVars: [],
  coreViews() { return [{ id: 'thread', title: 'Thread', icon: 'plusChat', order: -1, core: true }]; },
  views() { return this.coreViews().concat(DS.kernel.list('view')); },
  async init() {
    if (DS.isNarrow()) document.body.classList.remove('side-open'); else document.body.classList.toggle('side-collapsed', !!Store.settings().sideCollapsed);
    this.buildHeader(); this.buildSide(); this.renderNav(); this.renderStatus(); this.bindDrawer(); this.renderVolatile();
    DS.bus.on('store:volatile', () => this.renderVolatile());
    const k = DS.kernel;
    /* a burst of contributions (a plugin switching on adds dozens) is drawn once, at the end of the burst */
    const due = new Set(); const draw = () => { const d = [...due]; due.clear(); const has = x => d.includes(x);
      if (has('view')) { this.pruneViews(); this.renderNav(); } else if (has('railAction') || has('plugin')) this.renderRail();
      if (has('theme')) this.applyTheme(); if (has('statusItem')) this.renderStatus(); if (has('sidebarSection')) this.renderSide(); else if (has('plugin')) this.renderSideFoot(); if (has('shortcut')) this.bindKeys(); };
    const mark = k => { if (DS._loading) return; if (!due.size) queueMicrotask(draw); due.add(k); };
    DS.bus.on('contrib:change', e => mark(e.point)); DS.bus.on('plugin:change', () => mark('plugin'));
    for (const ev of ['thread:switch', 'thread:create', 'sidebar:refresh', 'workspace:switch', 'run:end', 'run:start']) DS.bus.on(ev, () => { this.renderSide(); this.renderHeader(); });
    DS.bus.on('bridge:status', () => { this.renderHeader(); this.renderStatus(); });
    let hq = 0; for (const ev of ['models:change', 'models:identity', 'gguf:change']) DS.bus.on(ev, () => { if (DS._loading || hq) return; hq = 1; requestAnimationFrame(() => { hq = 0; redraw(); }); });
    const redraw = () => { this.renderHeader(); const t = Store.activeThread(); if (DS.ready && (!t || !t.messages.length) && DS.threadView.inEl) DS.threadView.renderAll(); };
    DS.bus.on('mcp:change', () => this.renderStatus()); DS.bus.on('theme:set', () => this.applyTheme());
    setInterval(() => { if (document.hidden) return; this.renderStatus(); this.renderRail(); }, 2000);
    this.applyTheme(); this.bindKeys();
    /* views size themselves by the space they get (sidebar open or not), not by the window */
    if (window.ResizeObserver) new ResizeObserver(e => { const w = e[0].contentRect.width; $('#views').dataset.w = w < 700 ? 'sm' : 'lg'; }).observe($('#views'));
    window.visualViewport && visualViewport.addEventListener('resize', () => { const kb = Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop); document.documentElement.style.setProperty('--kb', kb > 80 ? kb + 'px' : '0px'); });
    this.show('thread');
  },
  /* every plugin is in: draw what they added once, keep what the person was doing */
  pluginsReady() {
    this.pruneViews(); this.applyTheme(); this.renderNav(); this.renderStatus(); this.renderSide(); this.renderHeader(); this.bindKeys();
    const T = DS.threadView; if (T.inEl) { T.renderPills(); T.renderAll(); }
  },
  /* the look of the last session, kept small in localStorage and applied by shell.html before the first paint (no flash of the default theme) */
  rememberLook() {
    if (DS._loading) return; clearTimeout(this._look); this._look = setTimeout(() => { try { const r = document.documentElement; const o = { theme: r.dataset.theme, scheme: r.style.colorScheme, vars: this.themeVars.map(k => [k, r.style.getPropertyValue(k)]), fs: r.style.getPropertyValue('--fs'), rail: DS.isNarrow() ? 'n' : 'w', railHtml: this._railHtml || '', h: innerHeight }; localStorage.setItem('ds-forge:look', JSON.stringify(o)); } catch (_) {} }, 400);
  },
  /* ---------- themes ---------- */
  applyTheme() {
    const s = Store.settings(); const themes = DS.kernel.list('theme'); let t = themes.find(x => x.id === s.theme); const root = document.documentElement;
    if (!t && DS._loading && DS._look) { this.themeVars = DS._look.vars.map(v => v[0]); return; } /* its plugin is not in yet: keep the remembered look */
    t = t || themes[0];
    this.themeVars.forEach(v => root.style.removeProperty(v)); this.themeVars = [];
    if (!t) return; root.dataset.theme = t.id; root.style.colorScheme = t.dark === false ? 'light' : 'dark';
    for (const [k, v] of Object.entries(t.vars || {})) { root.style.setProperty(k, v); this.themeVars.push(k); }
    root.style.setProperty('--fs', s.fontScale || 1); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = (t.vars && t.vars['--bg']) || '#0a0c10';
    this.rememberLook();
  },
  /* what answers right now when no live provider is set: same words in header, status bar and welcome */
  engine() { return DS.providers.pick().id === 'free-fallback' ? 'free fallback' : 'offline sim'; },
  /* the model that will really answer the next message, in the words the person knows it by */
  modelLabel(th) {
    const s = Store.settings(); const short = m => String(m || '').replace(/^.*\//, '').replace(/:free$/, '') || 'auto'; const r = th && th.route; const id = s.forceSim ? 'sim' : (r && r.provider) || s.provider;
    if (id === 'experts') return 'Experts team'; if (id === 'auto') return 'free models, automatic'; if (id === 'sim') return 'offline demo'; if (id === 'chrome_ai') return 'Gemini Nano, on device';
    if (id === 'wllama') { try { const G = DS.service('forge.gguf'), L = Store.pluginData('forge.localai').get('settings', {}); const m = G && G.list().find(x => x.id === L.gguf); return (m ? m.name : short(L.gguf)) + ', on device'; } catch (_) { return 'on device'; } }
    const p = DS.providers.pick(th); if (!p || p.id === 'sim' || p.id === 'free-fallback') return this.engine(); if (p.id === 'openai') return short((r && r.model) || DS.agent.model('executor')); return short(DS.agent.realModel(p, th)) || p.label || p.id;
  },
  /* ---------- header ---------- */
  buildHeader() { this.renderHeader(); },
  renderHeader() {
    const h = $('#hdr'); const s = Store.settings(); const th = Store.activeThread(); const tier = Guard.tier(th); const run = DS.agent.isRunning(th); const mode = (th && th.mode) || s.mode;
    const bridge = DS.bridge.status === 'online';
    h.innerHTML = '<button class="icon-btn menu-btn" data-a="side" aria-label="Toggle sidebar" aria-controls="side">' + DS.icons.sidebar + '</button>' +
      '<div class="grow"><div class="title">' + esc(this.current === 'thread' ? (th ? th.title : 'Forge') : ((this.views().find(v => v.id === this.current) || {}).title || 'Forge')) + '</div><div class="hsub" data-a="model" role="button" tabindex="0" title="Change the model"><span class="hm">' + esc(this.modelLabel(th)) + '</span>' + DS.icons.chev + (Store.state.workspaces.length > 1 || Store.ws().name !== 'default' ? '<span class="hw">' + esc(Store.ws().name) + '</span>' : '') + (run ? '<span class="hr">working…</span>' : '') + '</div></div>' +
      '<button class="hchip" data-a="mode" title="Agent mode"><span class="muted">mode</span><b>' + esc(mode) + '</b></button>' +
      '<button class="hchip hb" data-a="bridge" title="Local bridge: ' + (bridge ? 'connected' : DS.bridge.status === 'connecting' ? 'connecting' : 'not connected (optional)') + '" aria-label="Local bridge ' + (bridge ? 'connected' : 'not connected') + '"><span class="dot' + (bridge ? ' ok' : DS.bridge.status === 'connecting' ? ' warn' : ' off') + '"></span></button>' +
      '<button class="hchip" data-a="tier" title="Permission tier"><b style="color:var(--' + ({ ok: 'ok', acc: 'accent', warn: 'warn', err: 'danger' }[tier.tone]) + ')">' + esc(tier.label) + '</b></button>';
    h.onclick = e => { if (e.target.closest('.title') && this.current === 'thread') { const t = Store.activeThread(); if (t) ui.menu(DS.kernel.list('threadAction').map(a => ({ icon: a.icon, label: a.label, danger: a.id === 'delete', run: () => a.run(t) })), t.title); return; } const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
      if (a === 'model') { const m = DS.service('forge.models'); if (m && m.openPicker) m.openPicker(); else this.show('settings'); } else if (a === 'side') this.side(); else if (a === 'bridge') DS.views.bridgeSheet(); else if (a === 'tier') DS.views.tierSheet(); else if (a === 'mode') { const t = Store.activeThread() || Store.newThread(); const order = ['auto', 'plan', 'act']; t.mode = order[(order.indexOf(t.mode || s.mode) + 1) % 3]; s.mode = t.mode; Store.save(); this.renderHeader(); ui.toast('Mode: ' + t.mode + ' — ' + ({ auto: 'plans then acts', plan: 'plans, then waits for your approval', act: 'acts directly' }[t.mode]), 'ok'); } };
  },
  /* ---------- sidebar: ONE system — overlay drawer (<900px) or collapsible column (>=900px) ---------- */
  buildSide() { this.renderSide(); },
  sideOpen() { return DS.isNarrow() ? document.body.classList.contains('side-open') : !document.body.classList.contains('side-collapsed'); },
  side(open) {
    const want = open == null ? !this.sideOpen() : !!open; const b = document.body;
    if (DS.isNarrow()) { b.classList.toggle('side-open', want); if (want) { if (this._sideDirty || !$('#side').firstChild) this.renderSide(); const f = $('#side button'); if (f) try { f.focus({ preventScroll: true }); } catch (_) {} } }
    else { b.classList.remove('side-open'); b.classList.toggle('side-collapsed', !want); Store.settings().sideCollapsed = !want; Store.save(); }
    this.renderRail();
  },
  closeDrawer() { if (document.body.classList.contains('side-open')) { document.body.classList.remove('side-open'); this.renderRail(); } },
  bindDrawer() {
    if (this._drawerBound) return; this._drawerBound = true;
    $('#backdrop').addEventListener('click', () => this.closeDrawer());
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('side-open') && !document.querySelector('.sheet-wrap')) { e.preventDefault(); this.closeDrawer(); const t = $('#rail [data-r="core:side"]'); if (t) t.focus(); } });
    const side = $('#side'); let x0 = null, y0 = 0;
    side.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
    side.addEventListener('touchend', e => { if (x0 == null) return; const t = e.changedTouches[0]; const dx = t.clientX - x0, dy = t.clientY - y0; x0 = null; if (dx < -50 && Math.abs(dx) > Math.abs(dy) * 1.3) this.closeDrawer(); }, { passive: true });
    let rt = 0; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (!DS.isNarrow()) { document.body.classList.remove('side-open'); if (this._sideDirty) this.renderSide(); } this.renderRail(); }, 120); });
    addEventListener('orientationchange', () => setTimeout(() => this.renderRail(), 250));
  },
  renderVolatile() {
    const old = $('#volatile'); if (!Store.volatile) { if (old) old.remove(); return; } if (old || this._volDismissed) return;
    const n = el('div', { id: 'volatile', role: 'status' }, '<span class="grow" title="This browser blocks IndexedDB and localStorage. Forge keeps working in memory; export before closing.">⚠ <b>Storage is volatile</b> · in-memory only</span>' + (Store._lost ? '<button class="btn sm" data-x="again">Try again</button>' : '') + '<button class="btn sm" data-x="exp">Export</button><button class="icon-btn" data-x="close" aria-label="Dismiss storage notice">' + DS.icons.x + '</button>');
    n.onclick = e => { const b = e.target.closest('[data-x]'); if (!b) return; if (b.dataset.x === 'close') { this._volDismissed = true; n.remove(); } else if (b.dataset.x === 'again') { b.disabled = true; Store.rescue().then(ok => { b.disabled = false; ui.toast(ok ? 'Storage works again. Everything is saved.' : 'Still not available', ok ? 'ok' : 'warn'); }); } else Store.exportData().then(d => util.download('forge-backup.json', JSON.stringify(d, null, 1), 'application/json')); };
    const col = $('#col'); col.insertBefore(n, $('#body'));
  },
  /* ---------- left rail (always visible) ---------- */
  railItems() {
    const svc = n => { try { return DS.kernel.service ? DS.kernel.service(n) : null; } catch (_) { return null; } };
    const contrib = DS.kernel.list('railAction'); const grp = g => contrib.filter(c => (c.group || 'top') === g);
    const isWide = !DS.isNarrow();
    const top = [{ id: 'core:side', icon: 'sidebar', label: this.sideOpen() ? 'Hide sidebar' : 'Show sidebar', run: () => this.side(), active: () => this.sideOpen(), expanded: this.sideOpen() },
      { id: 'core:new', icon: 'plusChat', label: 'New chat', run: () => { Store.newThread(); this.show('thread'); this.closeDrawer(); setTimeout(() => { try { DS.threadView.ta.focus(); } catch (_) {} }, 30); }, active: () => this.current === 'thread' }].concat(grp('top'));
    const coreBottom = { themes: { id: 'core:themes', icon: 'sun', label: 'Themes', run: () => { const t = svc('forge.themes'); if (t && t.openPicker) return t.openPicker(); ui.menu(DS.kernel.list('theme').map(x => ({ icon: 'sun', label: x.label || x.id, run: () => { Store.settings().theme = x.id; Store.save(); this.applyTheme(); } })), 'Theme'); } },
      models: { id: 'core:models', icon: 'atom', label: 'Models', run: () => { const m = svc('forge.models'); if (m && m.openPicker) return m.openPicker(); this.show('settings'); } },
      plugins: { id: 'core:plugins', icon: 'branch', label: 'Plugins', run: () => this.show('plugins'), active: () => this.current === 'plugins' },
      settings: { id: 'core:settings', icon: 'gear', label: 'Settings', run: () => this.show('settings'), active: () => this.current === 'settings' } };
    const bc = grp('bottom'); const key = c => String(c.id || '').toLowerCase().replace(/^.*[.:]/, '');
    const bottom = bc.concat(Object.keys(coreBottom).filter(k => !bc.some(c => key(c) === k)).map(k => coreBottom[k])).sort((a, b) => (a.order || 100) - (b.order || 100));
    const views = this.views().filter(v => !v.core && !['plugins', 'settings'].includes(v.id) && !contrib.some(c => key(c) === v.id) /* a plugin's own rail icon wins over the auto view entry */).map(v => ({ id: 'view:' + v.id, icon: v.icon || 'sparkle', label: v.title, run: () => { this.show(v.id); this.closeDrawer(); }, active: () => this.current === v.id, badge: v.badge }));
    return { top, forge: grp('forge'), bottom, views, isWide };
  },
  renderRail() {
    const r = $('#rail'); if (!r) return;
    if (!r._bound) { this.bindRail(r); if (window.ResizeObserver) { let h = 0; new ResizeObserver(e => { const n = Math.round(e[0].contentRect.height); if (h && n !== h) { this._railIn = null; this.renderRail(); } h = n; }).observe(r); } }
    if (DS._loading && DS._look && DS._look.railHtml && DS._look.rail === (DS.isNarrow() ? 'n' : 'w') && Math.abs(DS._look.h - innerHeight) < 60) { if (this._railHtml !== DS._look.railHtml) r.innerHTML = this._railHtml = DS._look.railHtml; return; } /* last session's rail until the plugins are in */
    const g = this.railItems(); const SLOT = 48;
    /* the rail's own height only changes with the window: reading it after a view was mounted would lay that whole view out on the spot */
    if (this._railIn == null || this._railFor !== innerHeight + 'x' + innerWidth) { const cs = getComputedStyle(r); this._railIn = r.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0); this._railFor = innerHeight + 'x' + innerWidth; if (!this._railIn) this._railIn = null; }
    const H = (this._railIn || 0) - (g.forge.length ? 14 : 0) - 8;
    let forge = g.forge, spill = []; let must = g.top.slice(0, 2).concat(forge); let settings = g.bottom.find(b => /settings/.test(b.id)) || g.bottom[g.bottom.length - 1];
    let cap = Math.max(4, Math.floor((H + 4) / SLOT)); const tight = must.length + 2 > cap; r.classList.toggle('tight', tight);
    if (tight) { cap = Math.max(4, Math.floor((H + 10) / 44)); if (must.length + 2 > cap) { const n = Math.max(0, cap - 4); spill = forge.slice(n); forge = forge.slice(0, n); must = g.top.slice(0, 2).concat(forge); } } /* short screens: extra Forge actions move into More, Settings stays */
    const optional = g.top.slice(2).concat(g.views, g.bottom.filter(b => b !== settings));
    let left = cap - must.length - (settings ? 1 : 0); let shown = optional; let more = [];
    if (optional.length > left || spill.length) { left = Math.max(0, left - 1); shown = optional.slice(0, left); more = spill.concat(optional.slice(left)); }
    const cur = g.views.find(v => v.active()); if (cur && more.includes(cur) && shown.length) { const sw = shown.filter(x => g.views.includes(x)).pop(); if (sw) { shown[shown.indexOf(sw)] = cur; more[more.indexOf(cur)] = sw; } }
    const set = new Set(shown); const topShown = g.top.slice(0, 2).concat(g.top.slice(2).filter(x => set.has(x)), g.views.filter(x => set.has(x)));
    const botShown = g.bottom.filter(b => b === settings || set.has(b));
    this._rail = new Map(); const btn = it => { this._rail.set(it.id, it); let on = false, bd = ''; try { on = !!(it.active && it.active()); } catch (_) {} try { bd = it.badge ? String(it.badge() || '') : ''; } catch (_) {} const ic = /^\s*</.test(it.icon || '') ? it.icon : DS.icon(it.icon || 'sparkle'); return '<button class="rb' + (on ? ' on' : '') + '" data-r="' + esc(it.id) + '" title="' + esc(it.label) + '" aria-label="' + esc(it.label) + (bd ? ' (' + esc(bd) + ')' : '') + '"' + (on ? ' aria-current="true"' : '') + (it.id === 'core:side' ? ' aria-controls="side" aria-expanded="' + (it.expanded ? 'true' : 'false') + '"' : '') + '>' + ic + (bd ? '<i class="bdg">' + esc(bd) + '</i>' : '') + '</button>'; };
    if (more.length) { const mi = { id: 'core:more', icon: 'more', label: 'More', run: () => this.launcher() }; topShown.push(mi); }
    const html = '<div class="rgrp top" role="group" aria-label="Navigation">' + topShown.map(btn).join('') + '</div>' + (forge.length ? '<div class="rgrp forge" role="group" aria-label="Forge actions">' + forge.map(btn).join('') + '</div>' : '') + '<div class="rsp"></div><div class="rgrp bottom" role="group" aria-label="App">' + botShown.map(btn).join('') + '</div>';
    if (html !== this._railHtml) { const fid = document.activeElement && r.contains(document.activeElement) ? document.activeElement.dataset.r : null; r.innerHTML = html; this._railHtml = html; this.rememberLook(); if (fid) { const f = r.querySelector('[data-r="' + fid + '"]'); if (f) f.focus(); } }
  },
  /* everything Forge can open, in one searchable grid */
  launcher() {
    const g = this.railItems(); const n = el('div', { class: 'lx' }, '<input class="inp" type="search" placeholder="Search" aria-label="Search everything" autocapitalize="off" autocomplete="off"><div class="lx-b"></div>'); const q = $('input', n), b = $('.lx-b', n); const sh = ui.sheet({ title: 'Everything in Forge', node: n });
    const groups = [['Forge', g.forge.concat(g.top.slice(2))], ['Workspace', g.views], ['App', g.bottom]]; const cmds = DS.kernel.list('command');
    const draw = () => { const w = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean); const hit = t => w.every(x => t.toLowerCase().includes(x)); b.innerHTML = ''; let first = null;
      for (const [t, l] of groups) { const xs = l.filter(i => hit(i.label)); if (!xs.length) continue; b.appendChild(el('div', { class: 'sec-t' }, t)); const gr = el('div', { class: 'lx-g' }); xs.forEach(i => { let bd = ''; try { bd = i.badge ? String(i.badge() || '') : ''; } catch (_) {} const x = el('button', { type: 'button' }, (/^\s*</.test(i.icon || '') ? i.icon : DS.icon(i.icon || 'sparkle')) + '<span class="l"></span>' + (bd ? '<i class="bdg">' + esc(bd) + '</i>' : '')); $('.l', x).textContent = i.label.split(' — ')[0]; x.title = i.label; x.onclick = () => { sh.close(); i.run(); this.renderRail(); }; gr.appendChild(x); first = first || x; }); b.appendChild(gr); }
      if (w.length) { const cs = cmds.filter(c => hit('/' + c.name + ' ' + (c.desc || ''))).slice(0, 12); if (cs.length) { b.appendChild(el('div', { class: 'sec-t' }, 'Commands')); const m = el('div', { class: 'menu' }); cs.forEach(c => { const x = el('button', { type: 'button' }, '<b class="mono"></b><span class="xs muted"></span>'); x.firstChild.textContent = '/' + c.name; x.lastChild.textContent = c.desc || ''; x.onclick = () => { sh.close(); this.show('thread'); const ta = DS.threadView.ta; ta.value = '/' + c.name + ' '; ta.dispatchEvent(new Event('input')); ta.focus(); }; m.appendChild(x); first = first || x; }); b.appendChild(m); } }
      if (!first) b.innerHTML = '<div class="empty-v">Nothing matches.</div>'; this._lx = first; };
    q.oninput = draw; q.onkeydown = e => { if (e.key === 'Enter' && this._lx) { e.preventDefault(); this._lx.click(); } }; draw(); if (!DS.isNarrow()) setTimeout(() => q.focus(), 60); return sh;
  },
  bindRail(r) {
    r._bound = true; const core = id => { const g = this.railItems(); return g.top.concat(g.bottom, g.views).find(x => x.id === id); };
    r.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b) return; const id = b.dataset.r; const it = (this._rail && this._rail.get(id)) || (DS._loading && core(id));
      if (!it) { if (DS._loading) { b.classList.add('wait'); DS.whenReady.then(() => { const n = r.querySelector('[data-r="' + CSS.escape(id) + '"]'); if (n) n.click(); }); } return; } /* tapped before its plugin arrived: runs as soon as it does */
      try { it.run(); } catch (err) { DS.kernel.log('error', it.__owner || 'rail', err.message); ui.toast(it.label + ' failed: ' + err.message, 'err'); } setTimeout(() => this.renderRail(), 0); });
  },
  renderSide() {
    /* the drawer of a phone is drawn when it opens, not on every message */
    if (DS.isNarrow() && !document.body.classList.contains('side-open')) { this._sideDirty = true; return; } this._sideDirty = false;
    const s = $('#side'); const w = Store.ws(); const th = Store.threads().filter(t => !t.hidden); const act = Store.activeThread(); const oq = $('#side-q', s), typing = oq && document.activeElement === oq ? [oq.selectionStart, oq.selectionEnd] : null, top = ($('#side-body', s) || {}).scrollTop || 0;
    s.innerHTML = '<div class="side-h"><svg class="logo" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#141a23"/><path d="M14 44h36l-6-10H30l-4-8h-6z" fill="var(--accent)"/><rect x="20" y="46" width="24" height="5" rx="2" fill="#ff8a3d"/></svg><span class="brand grow">Forge</span><button class="icon-btn" data-a="new" aria-label="New thread">' + DS.icons.plusChat + '</button></div>' +
      '<div style="padding:0 12px 6px"><button class="hchip" style="width:100%;justify-content:space-between" data-a="ws"><span class="mono">▣ ' + esc(w.name) + '</span><span class="muted">' + (w.backend.type === 'bridge' ? 'local' : 'browser') + ' ▾</span></button></div><div class="side-s"><input class="inp" id="side-q" type="search" placeholder="Search chats" aria-label="Search chats" autocapitalize="off" autocomplete="off"></div>' +
      '<div class="side-body" id="side-body"></div><div class="side-f"><span id="side-kernel"></span><span id="side-plugins"></span></div>';
    { const ic = document.querySelector('link[rel="icon"]'); const lg = s.querySelector('.side-h svg.logo'); if (ic && lg && /^data:image\/png/.test(ic.href)) { const im = document.createElement('img'); im.className = 'logo'; im.alt = ''; im.src = ic.href; im.style.borderRadius = '9px'; lg.replaceWith(im); } }
    const b = $('#side-body', s);
    /* chats first: pinned, then by day; the newest few, the rest behind one tap or the search field */
    const tl = el('div', { class: 'side-sec side-t' }); b.appendChild(tl); const q = $('#side-q', s); q.value = this._q || '';
    const row = (t, sub) => { const r = el('div', { class: 'th-i' }, '<button class="nav-i' + (act && act.id === t.id && this.current === 'thread' ? ' on' : '') + '" data-t="' + esc(t.id) + '"><span class="t">' + (t.pinned ? '<i class="pin">' + DS.icon('pin') + '</i>' : '') + '<span></span></span><span class="b">' + (DS.agent.isRunning(t) ? '<i class="live"></i>' : t.paused ? 'waiting' : util.fmtAgo(t.updated).replace(' ago', '')) + '</span></button><button class="icon-btn x" data-tm="' + esc(t.id) + '" aria-label="Chat actions">' + DS.icons.more + '</button>'); $('.t>span', r).textContent = t.title; if (sub) { const u = el('span', { class: 'ts' }); u.textContent = sub; $('.t', r).appendChild(u); } tl.appendChild(r); };
    const list = () => { tl.innerHTML = ''; const w = q.value.trim().toLowerCase();
      if (w) { const hits = []; for (const t of th) { let sub = ''; if (!t.title.toLowerCase().includes(w)) { for (let i = t.messages.length - 1; i >= 0 && !sub; i--) { const m = t.messages[i]; const x = m.role === 'user' ? String(m.content || '') : (m.parts || []).filter(p => p.type === 'text').map(p => p.text).join(' '); const at = x.toLowerCase().indexOf(w); if (at >= 0) sub = (at > 24 ? '…' : '') + x.slice(Math.max(0, at - 24), at + 60).replace(/\s+/g, ' '); } if (!sub) continue; } hits.push([t, sub]); if (hits.length >= 50) break; } tl.appendChild(el('h4', {}, hits.length + (hits.length === 1 ? ' chat' : ' chats'))); hits.forEach(h => row(h[0], h[1])); return; }
      if (!th.length) { tl.appendChild(el('h4', {}, 'Chats')); tl.appendChild(el('div', { class: 'muted sm', style: 'padding:6px 10px' }, 'No chats yet.')); return; }
      const d0 = new Date(); d0.setHours(0, 0, 0, 0); const day = t => t.pinned ? 'Pinned' : t.updated >= +d0 ? 'Today' : t.updated >= d0 - 864e5 ? 'Yesterday' : t.updated >= d0 - 6 * 864e5 ? 'This week' : 'Older'; const ord = ['Pinned', 'Today', 'Yesterday', 'This week', 'Older'];
      const sorted = th.slice().sort((x, y) => ord.indexOf(day(x)) - ord.indexOf(day(y)) || y.updated - x.updated); const LIM = this._allT ? 400 : 8; let cur = ''; sorted.slice(0, LIM).forEach(t => { const k = day(t); if (k !== cur) { cur = k; tl.appendChild(el('h4', {}, k)); } row(t); });
      if (sorted.length > LIM) { const m = el('button', { class: 'nav-i side-all' }); m.textContent = 'All ' + sorted.length + ' chats'; m.onclick = e => { e.stopPropagation(); this._allT = true; list(); }; tl.appendChild(m); } };
    list(); let st = 0; q.oninput = () => { this._q = q.value; clearTimeout(st); st = setTimeout(list, 120); }; q.onkeydown = e => { if (e.key === 'Escape' && q.value) { e.stopPropagation(); q.value = this._q = ''; list(); } };
    const nav = el('div', { class: 'side-sec side-v' }, '<h4>Workspace</h4>'); const gr = el('div', { class: 'side-g' }); nav.appendChild(gr);
    for (const v of this.views()) { const bd = v.badge ? (() => { try { return v.badge(); } catch (_) { return ''; } })() : ''; gr.appendChild(el('button', { class: 'nav-i' + (this.current === v.id ? ' on' : ''), 'data-v': v.id }, DS.icon(v.icon || 'sparkle') + '<span class="t">' + esc(v.title) + '</span>' + (bd ? '<span class="b">' + esc(bd) + '</span>' : ''))); }
    b.appendChild(nav);
    for (const sec of DS.kernel.list('sidebarSection')) { const box = el('div', { class: 'side-sec' }, sec.title ? '<h4>' + esc(sec.title) + '</h4>' : ''); const body = el('div'); box.appendChild(body); b.appendChild(box); try { sec.render(body); } catch (e) { body.textContent = 'section failed: ' + e.message; } }
    s.onclick = async e => {
      const a = e.target.closest('[data-a]'), v = e.target.closest('[data-v]'), t = e.target.closest('[data-t]'), tm = e.target.closest('[data-tm]');
if (tm) { e.stopPropagation(); const t2 = Store.threads().find(x => x.id === tm.dataset.tm); if (!t2) return; const own = new Set(['rename', 'export', 'delete', 'ck-fork-thread']); ui.menu([{ icon: 'pin', label: t2.pinned ? 'Unpin' : 'Pin to the top', run: () => { t2.pinned = !t2.pinned || undefined; Store.save(); this.renderSide(); } }].concat(DS.kernel.list('threadAction').filter(x => own.has(x.id)).map(x => ({ icon: x.icon, label: x.label, danger: x.id === 'delete', run: async () => { if (x.id === 'delete') { if (await ui.confirm('Delete this thread?', 'Delete')) { if (DS.agent.isRunning(t2)) DS.agent.stop(t2); Store.removeThread(t2.id); } return; } await x.run(t2); this.renderSide(); } }))), t2.title); return; }
      if (t) { Store.setActive(t.dataset.t); this.show('thread'); this.closeDrawer(); return; }
      if (v) { this.show(v.dataset.v); this.closeDrawer(); return; }
      if (a && a.dataset.a === 'new') { Store.newThread(); this.show('thread'); this.closeDrawer(); }
      if (a && a.dataset.a === 'ws') DS.views.workspaceSheet();
    };
    this.renderSideFoot(); if (top) b.scrollTop = top; if (typing) { q.focus({ preventScroll: true }); try { q.setSelectionRange(...typing); } catch (_) {} }
  },
  renderSideFoot() { const k = $('#side-kernel'), p = $('#side-plugins'); if (!k) return; const errs = DS.kernel.all().filter(x => x.state === 'error').length; k.textContent = 'kernel ' + (errs ? errs + ' error' + (errs > 1 ? 's' : '') : 'ok'); k.style.color = errs ? 'var(--danger)' : ''; p.textContent = DS.kernel.activeCount() + ' plugins'; },
  /* ---------- nav (desktop tabs + mobile bottom nav) ---------- */
  renderNav() {
    this.renderRail(); const vs = this.views(); const tabs = $('#tabs'); tabs.innerHTML = vs.map(v => '<button class="tab' + (this.current === v.id ? ' on' : '') + '" data-v="' + v.id + '">' + DS.icon(v.icon || 'sparkle') + esc(v.title) + '</button>').join('');
    tabs.onclick = e => { const b = e.target.closest('[data-v]'); if (b) this.show(b.dataset.v); };
    const bn = $('#bnav'); document.documentElement.dataset.nav = Store.settings().phoneNav === 'bottom' ? 'bottom' : 'rail';
    if (Store.settings().phoneNav === 'bottom') { const it = [['side', 'sidebar', 'Chats'], ['v:thread', 'plusChat', 'Chat'], ['v:' + (this.current !== 'thread' && this.current !== 'settings' ? this.current : this._lastV || (vs[1] || {}).id), null, null], ['more', 'more', 'More'], ['v:settings', 'gear', 'Settings']]; if (this.current !== 'thread' && this.current !== 'settings') this._lastV = this.current; bn.innerHTML = it.map(([k, ic, lb]) => { const v = vs.find(x => 'v:' + x.id === k); return v || ic ? '<button data-b="' + esc(k) + '" class="' + (k === 'v:' + this.current ? 'on' : '') + '">' + DS.icon(ic || v.icon || 'sparkle') + '<span>' + esc(lb || v.title) + '</span></button>' : ''; }).join(''); bn.onclick = e => { const b = e.target.closest('[data-b]'); if (!b) return; const k = b.dataset.b; if (k === 'side') this.side(); else if (k === 'more') this.launcher(); else { this.closeDrawer(); this.show(k.slice(2)); } }; return; }
    const main = vs.slice(0, 4), more = vs.slice(4); const cur = vs.find(v => v.id === this.current);
    if (cur && !main.includes(cur) && more.includes(cur)) { main[3] = cur; more.splice(more.indexOf(cur), 1, vs[3]); }
    bn.innerHTML = main.map(v => { const bd = v.badge ? (() => { try { return v.badge(); } catch (_) { return ''; } })() : ''; return '<button class="' + (this.current === v.id ? 'on' : '') + '" data-v="' + v.id + '">' + DS.icon(v.icon || 'sparkle') + '<span>' + esc(v.title) + '</span>' + (bd ? '<i class="bdg">' + esc(bd) + '</i>' : '') + '</button>'; }).join('') + (more.length ? '<button data-more>' + DS.icon('more') + '<span>More</span></button>' : '');
    bn.onclick = e => { const b = e.target.closest('[data-v]'); if (b) return this.show(b.dataset.v); if (e.target.closest('[data-more]')) ui.menu(more.map(v => ({ icon: v.icon, label: v.title, run: () => this.show(v.id) })), 'More views'); };
  },
  pruneViews() { for (const [id, m] of [...this.mounted]) if (!DS.kernel.list('view').some(v => v.id === id)) { try { m.dispose && m.dispose(); } catch (_) {} m.el.remove(); this.mounted.delete(id); if (this.current === id) this.show('thread'); } },
  show(id) {
    const v = this.views().find(x => x.id === id) || this.views()[0]; this.current = v.id;
    const host = $('#views'); host.querySelectorAll('.view').forEach(n => n.classList.remove('on'));
    let m = this.mounted.get(v.id);
    if (!m) {
      const node = el('div', { class: 'view', id: 'v-' + v.id }); host.appendChild(node); m = { el: node, dispose: null }; this.mounted.set(v.id, m);
      try { if (v.core) { DS.threadView.mount(node); } else { const d = v.mount(node, { show: x => this.show(x), toast: ui.toast, DS }); if (typeof d === 'function') m.dispose = d; } }
      catch (e) { node.innerHTML = '<div class="empty-v"><b style="color:var(--danger)">View “' + esc(v.title) + '” failed to mount</b><br><span class="mono sm">' + esc(e.message) + '</span></div>'; DS.kernel.log('error', v.__owner || 'ui', 'view ' + v.id + ' mount failed: ' + e.message); }
    }
    m.el.classList.add('on'); try { v.onShow && v.onShow(m.el); } catch (_) {}
    if (v.core) DS.threadView.onShow();
    this.renderNav(); this.renderSide(); this.renderHeader(); DS.bus.emit('view:show', v.id);
  },
  /* ---------- status bar ---------- */
  renderStatus() {
    const st = $('#status'); if (!st) return; const items = DS.kernel.list('statusItem'); const mk = side => items.filter(i => (i.align || 'left') === side).map(i => { let t = ''; try { t = i.text(); } catch (_) { t = '!'; } return t === '' || t == null ? '' : '<span class="si" data-id="' + esc(i.id) + '"' + (i.onClick ? ' data-click="1"' : '') + '>' + esc(t) + '</span>'; }).join('');
    st.innerHTML = mk('left') + '<span class="grow"></span>' + mk('right'); st.onclick = e => { const s = e.target.closest('[data-id]'); if (!s) return; const it = items.find(i => i.id === s.dataset.id); if (it && it.onClick) it.onClick(); };
  },
  /* ---------- keyboard shortcuts ---------- */
  bindKeys() {
    if (!this._keys) { this._keys = e => { const parts = []; if (e.metaKey || e.ctrlKey) parts.push('mod'); if (e.altKey) parts.push('alt'); if (e.shiftKey) parts.push('shift'); const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase(); parts.push(k); const combo = parts.join('+'); for (const sc of DS.kernel.list('shortcut')) { if (String(sc.keys).toLowerCase() === combo) { e.preventDefault(); try { sc.run(); } catch (err) { DS.kernel.log('error', sc.__owner || 'shortcut', err.message); } return; } } }; document.addEventListener('keydown', this._keys); }
  }
};
