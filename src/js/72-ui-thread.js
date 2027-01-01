/* ═══════════════════════════ THREAD VIEW + COMPOSER ═══════════════════════════ */
const ST_ICON = { ok: DS.icons.check, err: DS.icons.x, denied: DS.icons.x, aborted: DS.icons.stop, running: '<span class="spin">' + DS.icons.redo + '</span>', pending: '<span class="spin">' + DS.icons.redo + '</span>' };
const TV = DS.threadView = {
  root: null, msgsEl: null, nodes: new Map(), ctx: [], stick: true, ac: { items: [], idx: 0, kind: null, range: null },
  mount(root) {
    this.root = root; root.innerHTML = '<div class="thread-v"><div id="msgs"><div class="msgs-in" id="msgs-in"></div></div><div id="planbar"></div><div id="composer"></div></div>';
    this.msgsEl = $('#msgs', root); this.inEl = $('#msgs-in', root); this.buildComposer();
    this.jumpEl = el('button', { id: 'jump', type: 'button', hidden: '' }); $('#composer', root).appendChild(this.jumpEl); this.jumpEl.onclick = () => { this.scroll(true); };
    this.msgsEl.addEventListener('scroll', () => { this.stick = this.msgsEl.scrollHeight - this.msgsEl.scrollTop - this.msgsEl.clientHeight < 90; if (this.stick) this._new = false; this.syncJump(); }, { passive: true });
    for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) this.msgsEl.addEventListener(ev, () => { this._hold = null; }, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => { const th = Store.activeThread(); if (this.stick && th && th.messages.length) this.msgsEl.scrollTop = this.msgsEl.scrollHeight; }).observe(this.inEl); /* late growth (images, plugin buttons) keeps the bottom pinned */
    const b = DS.bus;
    b.on('thread:switch', () => { this.renderAll(); if (this.ta) this.syncSend(); }); b.on('workspace:switch', () => this.renderAll());
    /* coalesce streaming updates: at most one render per frame (and ≥ 80 ms apart for very long answers) instead of one per token */
    this._pend = new Map(); this._raf = 0; this._last = 0;
    const flush = () => { this._raf = 0; this._last = performance.now(); const ms = [...this._pend.values()]; this._pend.clear(); for (const m of ms) { try { this.updateMsg(m); } catch (e) { console.error(e); } } };
    this.flushUpdates = () => { if (this._raf) { cancelAnimationFrame(this._raf); clearTimeout(this._raf); } flush(); };
    b.on('msg:update', ({ thread, msg }) => {
      if (thread !== Store.activeThread()) return; this._pend.set(msg.id, msg); if (this._raf) return;
      const big = msg.parts && msg.parts.reduce((n, p) => n + ((p.text && p.text.length) || 0), 0) > 20000; const wait = big ? Math.max(0, 80 - (performance.now() - this._last)) : 0;
      if (document.hidden) { this._raf = setTimeout(flush, 250); return; }
      this._raf = wait ? setTimeout(() => { this._raf = requestAnimationFrame(flush); }, wait) : requestAnimationFrame(flush);
    });
    b.on('run:end', () => this.flushUpdates());
    b.on('run:start', ({ thread }) => { if (thread === Store.activeThread()) { this.renderAll(); this.syncSend(); } });
    b.on('run:end', ({ thread }) => { if (thread === Store.activeThread()) { this.renderAll(); this.syncSend(); } });
    b.on('plan:update', ({ }) => this.renderPlan()); { let pills = false, all = false; b.on('contrib:change', e => { if (DS._loading || !['composerPill', 'composerAction', 'suggestion'].includes(e.point)) return; if (!pills) queueMicrotask(() => { const a = all; pills = all = false; this.renderPills(); if (a) { const th = Store.activeThread(); if (!th || !th.messages.length) this.renderAll(); } }); pills = true; if (e.point === 'suggestion') all = true; }); }
    this.renderAll();
  },
  onShow() { this.renderAll(); setTimeout(() => { const th = Store.activeThread(); if (!th || !th.messages.length) this.msgsEl.scrollTop = 0; else if (this.stick) this.scroll(true); }, 30); },
  topTurn() { const y = this.msgsEl.getBoundingClientRect().top; for (const n of this.inEl.children) { const b = n.getBoundingClientRect(); if (b.bottom > y && n.dataset.id) return { id: n.dataset.id, y: b.top }; } return null; },
  /* estimated heights of off-screen turns turn real over a few frames after a rebuild: keep the turn being read in place until they settle */
  hold(k) {
    this._hold = k; let n = 0; const step = () => { if (this._hold !== k) return; const r = this.nodes.get(k.id); if (!r || this.stick && n) { this._hold = null; return; } const d = r.el.getBoundingClientRect().top - k.y; if (d) this.msgsEl.scrollTop += d; if (++n < 12) requestAnimationFrame(step); else { this._hold = null; this.syncJump(); } }; step(); this.syncJump();
  },
  scroll(force) {
    if (this._bulk) return; /* one scroll after the whole list is built, not one layout per message */
    if (force) { this._hold = null; this.stick = true; this._new = false; } if (!this.stick) { if (DS.agent.isRunning(Store.activeThread())) this._new = true; return this.syncJump(); }
    this.msgsEl.scrollTop = this.msgsEl.scrollHeight; this.syncJump();
  },
  syncJump() { const j = this.jumpEl; if (!j) return; const th = Store.activeThread(); j.hidden = this.stick || !th || !th.messages.length; const k = this._new ? 'New text' : 'Jump to latest'; if (j._k !== k) { j._k = k; j.innerHTML = DS.icons.chev + '<span>' + k + '</span>'; j.classList.toggle('new', !!this._new); } },
  /* ---------- message list ---------- */
  renderAll() {
    if (!this.inEl) return; const th = Store.activeThread(); const keep = !this.stick && th && this._thId === th.id ? this._hold || this.topTurn() : null; this._thId = th && th.id; this.nodes.clear(); /* a reader who scrolled up stays where they are */ this.inEl.innerHTML = '';
    if (!th || !th.messages.length) { this.renderEmpty(); this.renderPlan(); return; }
    this._bulk = true; const fr = document.createDocumentFragment(); try { const cf = DS.agent._compactFrom(th); th.messages.forEach((m, i) => { if (cf && i === cf) fr.appendChild(this.compactLine(th)); fr.appendChild(this.buildMsg(m, th)); }); if (cf && cf === th.messages.length) fr.appendChild(this.compactLine(th)); } finally { this._bulk = false; } this.inEl.appendChild(fr); this.inEl.classList.toggle('long', th.messages.length > 30); this.renderPlan();
    if (keep && this.nodes.get(keep.id)) this.hold(keep); else this.scroll(true);
  },
  renderEmpty() {
    const sugg = DS.kernel.list('suggestion'); const live = DS.providers.isLive();
    const e = el('div', { class: 'empty' }, '<svg style="width:54px;height:54px" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="var(--card)"/><path d="M14 44h36l-6-10H30l-4-8h-6z" fill="var(--accent)"/><rect x="20" y="46" width="24" height="5" rx="2" fill="#ff8a3d"/></svg><h1>What are we forging?</h1><p>' + (live ? 'Using <b>' + esc(DS.shell.modelLabel(Store.activeThread())) + '</b>' : DS.shell.engine() === 'free fallback' ? 'No key set, so Forge uses the <b>free fallback</b> models and drops to the offline demo if none answer' : 'Running the <b>offline demo</b>; add a key in Settings for live models') + '. Everything here is a plugin.</p><div class="sugg"></div>');
    const box = $('.sugg', e); const LIM = 6; let more = null; sugg.forEach((s, i) => { const b = el('button', { class: 'sg' }, '<span class="em">' + esc(s.emoji || '✦') + '</span><span><b>' + esc(s.title) + '</b><span class="s">' + esc(s.sub || '') + '</span></span>'); b.onclick = () => { if (s.run) s.run(); else this.submit(s.prompt); }; if (i >= LIM) { b.style.display = 'none'; b.dataset.more = '1'; } box.appendChild(b); }); if (sugg.length > LIM) { more = el('button', { class: 'sg more', style: 'justify-content:center;opacity:.85' }, '<span><b>More ideas</b><span class="s">+' + (sugg.length - LIM) + ' starters</span></span>'); more.onclick = () => { box.querySelectorAll('[data-more]').forEach(x => { x.style.display = ''; }); more.remove(); }; box.appendChild(more); }
    this.inEl.appendChild(e);
  },
  buildMsg(m, th) {
    const n = el('div', { class: 'turn ' + m.role, 'data-id': m.id }); this.nodes.set(m.id, { el: n, parts: [] });
    if (m.role === 'user') this.fillUser(n, m, th);
    else this.updateMsg(m, n);
    return n;
  },
  /* a sent message: its pictures, its text, and Edit / Copy / earlier versions */
  fillUser(n, m, th) {
    const pics = (m.attachments || []).filter(a => a && a.type === 'image');
    n.innerHTML = (m.ctx ? '<div class="ctxline">+ context attached</div>' : '') + (pics.length ? '<div class="upics"></div>' : '') + '<div class="bubble"></div><div class="uacts"></div>'; const bub = $('.bubble', n); bub.textContent = m.content; if (pics.length && m.content === '(see attached pictures)') bub.remove();
    pics.forEach(a => { const b = el('button', { type: 'button', 'aria-label': 'Open ' + a.name }); const im = new Image(); im.src = a.thumb || a.url || ''; im.alt = a.name; im.loading = 'lazy'; if (a.w) { im.width = a.w; im.height = a.h; } b.appendChild(im); b.onclick = () => DS.images.open(a); $('.upics', n).appendChild(b); });
    /* the buttons are built when first needed (hover, tap, newest message or several versions), so a long chat stays light */
    const fill = () => { if (n._acts) return; n._acts = 1; this.userActs(n, m, th); DS.bus.emit('msg:acts', { thread: th, msg: m, node: $('.uacts', n) }); }; n._fill = fill;
    if ((m.vers && m.vers.length > 1) || th.messages.length - th.messages.indexOf(m) <= 2) fill(); n.addEventListener('pointerenter', fill); const bub2 = $('.bubble', n); if (bub2) { bub2.tabIndex = 0; bub2.addEventListener('focus', fill); bub2.onclick = () => { fill(); if (String(getSelection()).length) return; n.classList.toggle('show'); }; }
  },
  userActs(n, m, th) {
    const acts = $('.uacts', n); const V = m.vers; const btn = (ic, label, fn, off) => { const b = el('button', { type: 'button', title: label, 'aria-label': label }, DS.icons[ic]); b.disabled = !!off; b.onclick = e => { e.stopPropagation(); fn(); }; acts.appendChild(b); return b; };
    const idle = () => !DS.agent.isRunning(th) || (ui.toast('Wait until this run ends', 'warn'), false);
    btn('copy', 'Copy message', () => util.copy(m.content)); btn('edit', 'Edit and send again', () => { if (idle()) this.editUser(n, m, th); });
    if (V && V.length > 1) { const i = m.ver || 0; btn('chev', 'Earlier version', () => { if (idle()) this.showVersion(th, m, i - 1); }, i < 1).classList.add('vl'); acts.appendChild(el('span', { class: 'vn' }, (i + 1) + '/' + V.length)); btn('chev', 'Later version', () => { if (idle()) this.showVersion(th, m, i + 1); }, i >= V.length - 1).classList.add('vr'); n.classList.add('hasv'); }
  },
  /* Versions: a user message keeps every way the thread went on from it. The one on screen lives in thread.messages; the others wait in
     m.vers[i] = {content, ctx, attachments, tail}. Files in the workspace are not rolled back (that is what checkpoints are for). */
  branch(th, m) { const i = th.messages.indexOf(m); if (i < 0) return -1; const tail = th.messages.slice(i + 1); const V = m.vers || (m.vers = [{}]); const k = m.ver || 0; V[k] = { content: m.content, ctx: m.ctx, attachments: m.attachments, tail, ts: now() }; if (V.length >= 12) { const old = V.findIndex((x, j) => j !== k); V.splice(old, 1); if (old < k) m.ver = k - 1; } return i; },
  showVersion(th, m, j) { const i = this.branch(th, m); const v = m.vers && m.vers[j]; if (i < 0 || !v) return; m.content = v.content; m.ctx = v.ctx; m.attachments = v.attachments; m.ver = j; th.messages.splice(i + 1, Infinity, ...(v.tail || [])); m.vers[j] = { ts: v.ts }; if (th.compact && !th.messages.some(x => x.id === th.compact.upto)) delete th.compact; Store.save(); const keep = this.nodes.get(m.id); const y = keep && keep.el.getBoundingClientRect().top; this.stick = false; this.renderAll(); if (y != null) this.hold({ id: m.id, y }); const ms = this.msgsEl; this.stick = ms.scrollHeight - ms.scrollTop - ms.clientHeight < 90; this.syncJump(); DS.bus.emit('thread:version', { thread: th, msg: m }); },
  editUser(n, m, th) {
    if ($('.uedit', n)) return; n.classList.add('editing'); const box = el('div', { class: 'uedit' }, '<textarea aria-label="Edit message"></textarea><div class="row"><span class="xs muted">The old version stays available.</span><span class="sp"></span><button class="btn" data-c>Cancel</button><button class="btn pri" data-s>Send</button></div>'); const ta = $('textarea', box); ta.value = m.content;
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(360, ta.scrollHeight + 2) + 'px'; }; ta.oninput = fit; const end = () => { box.remove(); n.classList.remove('editing'); };
    $('[data-c]', box).onclick = end; $('[data-s]', box).onclick = () => { const t = ta.value.trim(); if (!t && !(m.attachments || []).length) return; end(); this.resend(th, m, t); };
    ta.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); end(); } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('[data-s]', box).click(); } };
    n.appendChild(box); fit(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  },
  async resend(th, m, text) { if (DS.agent.isRunning(th)) return; const at = th.messages.indexOf(m); if (at < 0) return; const said = th.messages.slice(at + 1).some(x => x.role === 'user' || (x.parts || []).some(p => p.type === 'tool' || (p.type === 'text' && p.text.trim()))); const i = text == null && !said ? at : this.branch(th, m); if (i < 0) return; if (i === at && (text != null || said)) { m.vers.push({}); m.ver = m.vers.length - 1; } /* an attempt that failed before saying anything is not worth keeping */ if (text != null) m.content = text; m.ts = now(); th.messages.splice(i + 1); if (th.compact && !th.messages.some(x => x.id === th.compact.upto)) delete th.compact; this.stick = true; const p = DS.agent.run(th, m.content, { silentUser: true, ctx: m.ctx }); this.renderAll(); this.syncSend(); try { await p; } catch (e) { ui.toast(e.message, 'err'); } this.syncSend(); },
  updateMsg(m, nodeOverride) {
    const rec = this.nodes.get(m.id); let n = nodeOverride || (rec && rec.el);
    if (!n) { const th = Store.activeThread(); if (!th) return; n = this.buildMsg(m, th); this.inEl.appendChild(n); const e0 = $('.empty', this.inEl); if (e0) e0.remove(); }
    const th = Store.activeThread(); const running = DS.agent.isRunning(th) && th.messages[th.messages.length - 1] === m;
    if (!n._built) { n._built = true; n.innerHTML = '<div class="wk"></div><div class="steps"></div><div class="final"></div><div class="tail"></div>'; n._open = null; $('.wk', n).onclick = () => { n._open = !n.classList.contains('steps-open'); this.updateMsg(m); }; }
    const wk = $('.wk', n), steps = $('.steps', n), fin = $('.final', n), tail = $('.tail', n);
    const parts = m.parts; let lastTool = -1; parts.forEach((p, i) => { if (p.type === 'tool') lastTool = i; });
    const stepParts = [], finParts = [], tailParts = [];
    parts.forEach((p, i) => { if (p.type === 'critic' || p.type === 'error') tailParts.push([p, i]); else if (p.type === 'tool' || (i < lastTool && p.type !== 'steer')) stepParts.push([p, i]); else finParts.push([p, i]); });
    const hasSteps = stepParts.length > 0; const open = n._open != null ? n._open : running; n.classList.toggle('steps-open', open);
    const dur = (m.meta.endedAt || now()) - m.meta.startedAt; const nTools = parts.filter(p => p.type === 'tool').length;
    wk.className = 'wk' + (hasSteps ? ' worked' + (open ? ' open' : '') : ''); wk.style.display = hasSteps ? 'flex' : 'none';
    wk.innerHTML = hasSteps ? '<span>' + (running ? '<span class="spin">' + DS.icons.redo + '</span> Working for ' + DS.fmtDur(dur) : 'Worked for ' + DS.fmtDur(dur)) + (nTools ? ' · ' + nTools + ' tool call' + (nTools > 1 ? 's' : '') : '') + '</span><i class="ln"></i>' + DS.icons.chev : '';
    steps.className = 'steps' + (open ? '' : ' hide');
    this.syncParts(steps, stepParts, m); this.syncParts(fin, finParts, m); this.syncParts(tail, tailParts, m);
    if (running && !parts.length) { if (!n._typing) { n._typing = el('div', { class: 'typing' }, '<i></i><i></i><i></i>'); } fin.appendChild(n._typing); } else if (n._typing) { n._typing.remove(); n._typing = null; }
    let foot = $('.foot', n);
    if (!running && (m.meta.endedAt)) { if (!foot) { foot = el('div', { class: 'foot' }); n.appendChild(foot); } this.renderFoot(foot, m, th); } else if (foot) foot.remove();
    if (m.meta.error && !n._err) { n._err = true; } if (m.meta.error) { let eb = $('.errbox', n); if (!eb) { eb = el('div', { class: 'errbox' }); n.insertBefore(eb, foot || null); } eb.textContent = m.meta.error; const f = m.meta.offer, th = Store.activeThread(); if (f && DS.agent.canResume(th)) { const b = el('button', { class: 'btn sm', 'data-offer': '1', style: 'display:flex;margin-top:8px;min-height:40px;white-space:normal;text-align:left' }); b.textContent = f.label; b.title = f.text; b.onclick = () => { const s = DS.service(f.service); if (s && s.accept) s.accept(); DS.agent.resume(th).catch(e => ui.toast(e.message, 'err')); }; eb.appendChild(b); } }
    this.scroll();
  },
  syncParts(host, list, m) {
    const keep = new Set();
    list.forEach(([p, i], k) => {
      const key = m.id + ':' + i; keep.add(key); let node = host.querySelector('[data-k="' + key + '"]');
      const kind = p.type; if (node && node._kind !== kind) { node.remove(); node = null; }
      if (!node) { node = el('div', { 'data-k': key }); node._kind = kind; host.appendChild(node); }
      if (host.children[k] !== node) host.insertBefore(node, host.children[k] || null);
      this.renderPart(node, p, m);
    });
    [...host.children].forEach(c => { if (c.dataset && c.dataset.k && !keep.has(c.dataset.k)) c.remove(); });
  },
  renderPart(node, p, m) {
    if (p.type === 'text') { if (node._t !== p.text) { node._t = p.text; DS.render.into(node, p.text, { msg: m, streaming: !m.meta.endedAt }); } return; }
    if (p.type === 'reasoning') {
      if (!p.text || !String(p.text).trim()) { node.className = ''; node.innerHTML = ''; node._b = false; return; } /* render only when reasoning actually arrived */
      if (!p.t0) p.t0 = m.meta.startedAt || now(); const done = !!m.meta.endedAt || m.parts.some(q => q !== p && q.type === 'text' && q.text && m.parts.indexOf(q) > m.parts.indexOf(p)); if (done && !p.t1) p.t1 = Math.min(now(), m.meta.endedAt || now());
      if (!node._b) { node._b = true; node.className = 'reason'; node.innerHTML = '<details' + (done ? '' : ' open') + '><summary role="button"></summary><div class="rt" aria-live="off"></div></details>'; const d = $('details', node); d.addEventListener('toggle', () => { node._user = true; }); }
      const d = $('details', node); if (!done) { if (!node._user) d.open = true; } else if (!node._closed && !node._user) { node._closed = true; d.open = false; }
      $('.rt', node).textContent = p.text; const secs = Math.max(1, Math.round(((p.t1 || now()) - p.t0) / 1000));
      $('summary', node).innerHTML = done ? DS.icons.atom.replace('<svg', '<svg style="width:13px;height:13px;vertical-align:-2px;margin-right:4px"') + 'Thought for ' + secs + 's' : '<span class="spin" style="width:13px;height:13px;margin-right:4px;vertical-align:-2px">' + DS.icons.atom.replace('<svg', '<svg style="width:13px;height:13px"') + '</span>Thinking… ' + secs + 's';
      if (!done) { const rt = $('.rt', node); rt.scrollTop = rt.scrollHeight; } return;
    }
    if (p.type === 'critic') { node.className = 'crit'; node.innerHTML = '<b>Critic</b><div></div>'; $('div', node).innerHTML = DS.render.inline(p.text); return; }
    if (p.type === 'tool') return this.renderTool(node, p, m);
    if (p.type === 'wait') return this.renderWait(node, p, m);
    if (p.type === 'steer') { if (!node._b) { node._b = true; node.className = 'steered'; node.innerHTML = '<div class="bubble"></div><span class="xs muted"></span>'; $('.bubble', node).textContent = p.text; } $('span', node).textContent = p.unused ? 'not read: the run had ended' : p.seen ? 'read by the agent' : 'will be read before the next step'; return; }
    const own = DS.kernel.list('messagePart').find(x => x.type === p.type); if (own) { try { own.render(node, p, m, Store.activeThread()); } catch (e) { node.textContent = ''; DS.kernel.log('error', own.__owner || 'part', p.type + ' part: ' + e.message); } }
  },
  /* a pause the person can see, shorten or end */
  renderWait(node, p, m) {
    if (p.done || m.meta.endedAt) { if (node._s === 'd') return; node._s = 'd'; clearInterval(node._iv); const ms = (p.done || m.meta.endedAt) - p.from; node.className = 'waited'; node.textContent = ms > 1500 ? 'Waited ' + DS.fmtDur(ms) + ' (' + ({ quota: p.offer ? 'quota' : 'free quota', retry: 'provider busy', drop: 'connection dropped' }[p.kind] || 'pause') + '), then went on.' : ''; return; }
    if (node._s === 'w') return; node._s = 'w'; node.className = 'waiting'; node.setAttribute('role', 'status');
    node.innerHTML = '<div><b>' + ({ quota: p.offer ? 'This model is out of quota for now' : 'Free quota used up for now', retry: 'The provider is not answering', drop: 'The connection dropped' }[p.kind] || 'Paused') + '</b><span data-t></span></div><p></p><div class="row"><button class="btn sm pri" data-now>Try now</button><button class="btn sm" data-models>Pick another model</button></div>';
    if (p.offer) { const b = el('button', { class: 'btn sm', 'data-offer': '1' }); b.textContent = p.offer.label; b.title = p.offer.text; b.onclick = () => { const s = DS.service(p.offer.service); if (s && s.accept) s.accept(); DS.endure.wake(Store.activeThread()); }; $('.row', node).insertBefore(b, $('[data-models]', node)); $('.row', node).style.flexWrap = 'wrap'; }
    $('p', node).textContent = p.kind === 'drop' ? '' : p.reason; const tick = () => { const s = Math.max(0, Math.ceil((p.until - now()) / 1000)); const t = $('[data-t]', node); if (t) t.textContent = s > 3600 ? 'goes on at ' + new Date(p.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'goes on in ' + (s >= 60 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : s + ' s'); if (!node.isConnected) clearInterval(node._iv); };
    tick(); node._iv = setInterval(tick, 1000); $('[data-now]', node).onclick = () => DS.endure.wake(Store.activeThread()); $('[data-models]', node).onclick = () => { const M = DS.service('forge.models'); if (M) M.openPicker(); else DS.shell.show('settings'); };
  },
  renderTool(node, p, m) {
    const def = DS.agent.tool(p.name) || {}; if (!node._b) { node._b = true; node.className = 'tcall'; node.innerHTML = '<div class="tc-h"><span class="st"></span><span class="nm"></span><span class="sm"></span><span class="ico muted">' + DS.icons.chev + '</span></div><div class="tc-b"></div>'; $('.tc-h', node).onclick = () => { node.classList.toggle('open'); node._open = node.classList.contains('open'); if (node._open) this.fillTool(node, p, def); }; }
    const st = $('.st', node); st.className = 'st ' + p.status; st.innerHTML = ST_ICON[p.status] || ''; node.classList.remove('st-ok', 'st-err', 'st-denied', 'st-running', 'st-pending', 'st-aborted'); node.classList.add('st-' + p.status);
    $('.nm', node).textContent = def.label || p.name; $('.sm', node).textContent = p.summary || (p.status === 'denied' ? (p.result && p.result.error) : '') || ((p.args && (p.args.path || p.args.cmd || p.args.query || p.args.prompt || p.args.question)) || '');
    if (p.status === 'running' && p.live) { let lv = $('.tc-live', node); if (!lv) { lv = el('div', { class: 'tc-live' }); node.appendChild(lv); } lv.textContent = p.live; } else { const lv = $('.tc-live', node); if (lv) lv.remove(); }
    if (p.ask) this.renderAsk(node, p);
    if (node._open) this.fillTool(node, p, def); if (def.inline && p.status === 'ok') { try { let ib = $('.tc-inline', node); if (!ib) { ib = el('div', { class: 'tc-inline', style: 'padding:6px 8px' }); node.appendChild(ib); } def.inline(p, ib); } catch (_) {} }
  },
  fillTool(node, p, def) {
    const b = $('.tc-b', node); const j = v => { try { return JSON.stringify(v, null, 2); } catch (_) { return String(v); } };
    b.innerHTML = '';
    if (def.render) { try { def.render(p, b); return; } catch (e) { b.textContent = 'render failed: ' + e.message; } }
    const a = p.args || {}; let html = '';
    if (p.name === 'fs_edit' && a.old != null) html += '<div class="lbl">' + esc(a.path) + '</div><div class="diffbox">' + DS.diff.html(a.old, a.new || '', 2) + '</div>';
    else if (p.name === 'fs_write') html += '<div class="lbl">' + esc(a.path) + ' · ' + DS.fmtBytes((a.content || '').length) + '</div><div class="diffbox">' + DS.diff.html('', String(a.content || '').slice(0, 6000), 0) + '</div>';
    else html += '<div class="lbl">arguments</div>' + esc(j(a));
    if (p.result != null) html += '<div class="lbl">result</div>' + esc(typeof p.result === 'string' ? p.result : j(p.result).slice(0, 5000));
    b.innerHTML = html;
  },
  renderAsk(node, p) {
    let box = $('.askc', node); if (!box) { box = el('div', { class: 'askc' }); node.appendChild(box); }
    if (p.ask.answer != null) { box.innerHTML = '<b>' + esc(p.ask.question) + '</b><div class="muted sm" style="margin-top:4px">You: ' + esc(p.ask.answer) + '</div>'; return; }
    if (box._shown) return; box._shown = true; box.innerHTML = '<b></b><div class="opts"></div><div class="row" style="margin-top:8px"><input class="inp" placeholder="Type an answer…"><button class="btn pri">Send</button></div>'; $('b', box).textContent = p.ask.question;
    const send = t => { if (t) DS.agent.answer(p.id, t); }; const o = $('.opts', box); (p.ask.options || []).forEach(x => { const b = el('button', { class: 'btn sm' }); b.textContent = x; b.onclick = () => send(x); o.appendChild(b); });
    const inp = $('input', box); $('.btn.pri', box).onclick = () => send(inp.value.trim()); inp.onkeydown = e => { if (e.key === 'Enter') send(inp.value.trim()); };
  },
  renderFoot(foot, m, th) {
    foot.innerHTML = '<div class="mactions"></div><div class="mmeta"></div>'; const bar = $('.mactions', foot);
    const add = (icon, label, fn) => { const b = el('button', { title: label }, DS.icons[icon] + '<span>' + esc(label) + '</span>'); b.onclick = fn; b.setAttribute('aria-label', label); bar.appendChild(b); };
    const text = m.parts.filter(p => p.type === 'text').map(p => p.text).join('\n\n');
    if (text) add('copy', 'Copy', () => util.copy(text));
    const last = th.messages[th.messages.length - 1] === m; if (last && DS.agent.canResume(th)) { add('play', 'Continue', () => this.resume()); bar.lastChild.classList.add('go'); }
    if (last && !DS.agent.isRunning(th)) add('redo', 'Retry', () => this.retry());
    /* plugin actions live behind one ⋯ button so the row never wraps */
    const extra = []; for (const a of DS.kernel.list('messageAction')) { try { if (a.when && !a.when(m)) continue; extra.push({ icon: a.icon && DS.icons[a.icon] ? a.icon : 'sparkle', label: a.label, run: () => a.run(m, { thread: th, toast: ui.toast }) }); } catch (_) {} }
    if (extra.length) { const b = el('button', { class: 'm-more', title: 'More actions', 'aria-label': 'More actions', 'aria-haspopup': 'dialog' }, DS.icons.more); b.onclick = () => ui.menu(extra, 'Message actions'); bar.appendChild(b); }
    const u = m.meta || {}; const mm = $('.mmeta', foot); mm.textContent = '';
    if (u.provider || u.model || u.route) { const route = u.route || (u.provider === 'sim' ? 'sim' : ''); const chip = el('span', { class: 'mchip', title: 'provider · model · route' + (u.gateway ? ' · gateway ' + u.gateway : '') }); chip.textContent = [u.provider === 'sim' ? 'offline sim' : (u.providerName || u.provider), u.provider === 'sim' ? '' : (u.resolvedModel || u.model), route].filter(Boolean).join(' · '); mm.appendChild(chip); }
    mm.appendChild(document.createTextNode(' ' + [u.blind ? 'this model cannot see pictures' : '', DS.fmtDur((u.endedAt || now()) - (u.startedAt || now())), u.aborted ? 'stopped' : '', u.interrupted ? (u.resumeAt > now() ? 'goes on at ' + new Date(u.resumeAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'cut off when the page closed') : ''].filter(Boolean).join(' · ')));
  },
  async resume() { const th = Store.activeThread(); if (!DS.agent.canResume(th)) return; this.stick = true; const p = DS.agent.resume(th); this.syncSend(); try { await p; } catch (e) { ui.toast(e.message, 'err'); } this.syncSend(); },
  retry() {
    const th = Store.activeThread(); if (!th || DS.agent.isRunning(th)) return; let i = th.messages.length - 1; while (i >= 0 && th.messages[i].role !== 'user') i--; if (i < 0) return; this.resend(th, th.messages[i]); /* the answer being replaced stays as an earlier version */
  },
  compactLine(th) { const n = el('details', { class: 'cline' }, '<summary><span>Earlier messages are summarised for the model</span></summary><div class="ct"></div>'); $('.ct', n).textContent = th.compact.text; return n; },
  /* ---------- plan bar ---------- */
  renderPlan() {
    const pb = $('#planbar', this.root); if (!pb) return; const th = Store.activeThread(); const p = th && th.plan; if (!p || !p.steps || !p.steps.length) { pb.innerHTML = ''; return; }
    const done = p.steps.filter(s => s.status === 'done').length; const collapsed = this._planCollapsed != null ? this._planCollapsed : p.status !== 'proposed';
    pb.innerHTML = '<div style="padding:0 10px"><div class="plan" style="max-width:820px;margin:0 auto"><h5 data-t style="cursor:pointer"><span class="grow">Plan · ' + done + '/' + p.steps.length + (p.status === 'proposed' ? ' · awaiting approval' : '') + '</span>' + DS.icons.chev + '</h5><div class="pb"' + (collapsed ? ' style="display:none"' : '') + '>' + (p.goal ? '<div class="sm muted" style="margin-bottom:4px">' + esc(p.goal) + '</div>' : '') + '<ul>' + p.steps.map(s => '<li class="' + s.status + '"><span class="bx">' + (s.status === 'done' ? '✓' : '') + '</span><span>' + esc(s.text) + '</span></li>').join('') + '</ul>' + (p.status === 'proposed' ? '<div class="row" style="margin-top:8px"><button class="btn pri" data-ap>Approve & run</button><button class="btn" data-rj>Dismiss</button></div>' : '') + '</div></div></div>';
    $('[data-t]', pb).onclick = () => { this._planCollapsed = !collapsed; this.renderPlan(); };
    const ap = $('[data-ap]', pb); if (ap) ap.onclick = () => { this._planCollapsed = true; DS.agent.approvePlan(th); this.renderAll(); };
    const rj = $('[data-rj]', pb); if (rj) rj.onclick = () => { th.plan = null; Store.save(); this.renderPlan(); };
  },
  /* ---------- composer ---------- */
  buildComposer() {
    const c = $('#composer', this.root);
    c.innerHTML = '<div class="cmp"><div class="ac" id="ac"></div><div class="cmp-box"><div class="ctxbar" id="ctxbar"></div><textarea id="cmp-ta" rows="1" placeholder="' + (innerWidth < 480 ? 'Ask Forge…  / or @' : 'Ask Forge…  ( / commands · @ files )') + '" enterkeyhint="send" autocapitalize="sentences"></textarea><div class="cmp-bar"><button class="cmp-btn" id="cmp-plus" aria-label="Add">' + DS.icons.plusChat.replace('M12 9v6M9 12h6', 'M12 9v6M9 12h6') + '</button><span id="pills" class="row wrap" style="gap:6px"></span><span class="sp"></span><button class="cmp-ring" id="cmp-ring" hidden></button><button class="cmp-send stop" id="cmp-stop" aria-label="Stop" hidden>' + DS.icons.stop + '</button><button class="cmp-send" id="cmp-send" aria-label="Send" disabled>' + DS.icons.up + '</button></div></div></div>';
    this.ta = $('#cmp-ta', c); this.hint = this.ta.placeholder; this.sendBtn = $('#cmp-send', c); this.acEl = $('#ac', c);
    const grow = () => { this.ta.style.height = 'auto'; this.ta.style.height = Math.min(200, this.ta.scrollHeight) + 'px'; this.syncSend(); this.autocomplete(); };
    this.ta.addEventListener('input', grow);
    this.ta.addEventListener('keydown', e => {
      if (this.acEl.classList.contains('on')) { if (e.key === 'ArrowDown') { e.preventDefault(); this.acMove(1); return; } if (e.key === 'ArrowUp') { e.preventDefault(); this.acMove(-1); return; } if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); this.acPick(); return; } if (e.key === 'Escape') { this.acClose(); return; } }
      const es = Store.settings().enterToSend; const desktop = !DS.isNarrow() && !('ontouchstart' in window); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); this.submit(); return; } if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (es === 'always' || (es !== 'never' && desktop))) { e.preventDefault(); this.submit(); }
    });
    this.sendBtn.onclick = () => { const th = Store.activeThread(); if (th && DS.agent.isRunning(th) && !this.ta.value.trim()) DS.agent.stop(th); else this.submit(); };
    $('#cmp-stop', c).onclick = () => { const th = Store.activeThread(); if (th) DS.agent.stop(th); };
    DS.bus.on('run:end', ({ thread, left }) => { if (left && left.length && thread === Store.activeThread() && !this.ta.value.trim()) { this.ta.value = left.map(q => q.text).join('\n\n'); this.ta.dispatchEvent(new Event('input')); } }); /* typed too late to be read: back into the box, not lost */
    /* paste a picture, or drop files anywhere on the chat */
    this.ta.addEventListener('paste', e => { const fl = [...((e.clipboardData && e.clipboardData.files) || [])]; if (fl.length) { e.preventDefault(); this.addFiles(fl); } });
    const tv = $('.thread-v', this.root); let deep = 0; const has = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files'); const off = () => { deep = 0; tv.classList.remove('dropping'); };
    tv.addEventListener('dragenter', e => { if (has(e)) { e.preventDefault(); deep++; tv.classList.add('dropping'); } }); tv.addEventListener('dragover', e => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }); tv.addEventListener('dragleave', e => { if (has(e) && --deep <= 0) off(); }); tv.addEventListener('drop', e => { if (!has(e)) return; e.preventDefault(); off(); this.addFiles([...e.dataTransfer.files]); });
    $('#cmp-plus', c).onclick = () => this.plusMenu(); this.renderPills(); this.renderCtx();
  },
  /* how full the model's memory was at the last request; shown once it is worth knowing */
  load(th) { const L = th && th.load; if (!L || !L.limit) return 0; const fresh = th.compact && th.compact.ts > L.ts; return fresh ? 0 : Math.min(1, L.used / L.limit); },
  syncRing() { const b = $('#cmp-ring', this.root); if (!b) return; const th = Store.activeThread(); const p = this.load(th); b.hidden = p < 0.45; if (b.hidden) return; const pc = Math.round(p * 100); b.setAttribute('aria-label', 'Model memory ' + pc + ' percent full'); b.title = 'Model memory ' + pc + '% full'; b.className = 'cmp-ring' + (p > 0.85 ? ' hot' : ''); b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle class="v" cx="12" cy="12" r="9" stroke-dasharray="' + (p * 56.5).toFixed(1) + ' 57"/></svg>'; b.onclick = () => this.contextSheet(); },
  contextSheet() {
    const th = Store.activeThread(); const L = th && th.load; const n = el('div', { class: 'ctxs' });
    if (!L) { n.innerHTML = '<p class="sm muted">Send a message to a live model first. Then this shows how much of its memory the chat takes.</p>'; return ui.sheet({ title: 'Model memory', node: n }); }
    const conv = Math.max(0, L.used - L.sys - L.tools); const k = c => Math.max(1, Math.round(c / 3400)) + 'k'; const row = (c, t, v) => '<div class="cx"><i class="' + c + '"></i><span>' + t + '</span><b>' + k(v) + '</b></div>';
    n.innerHTML = '<div class="cxb"><i class="a" style="width:' + (L.sys / L.limit * 100) + '%"></i><i class="b" style="width:' + (L.tools / L.limit * 100) + '%"></i><i class="c" style="width:' + Math.min(100, conv / L.limit * 100) + '%"></i></div>' + row('a', 'Instructions and skills', L.sys) + row('b', 'Tool descriptions', L.tools) + row('c', 'This conversation', conv) + row('', 'Room this model has', L.limit) + '<p class="xs muted">Estimated in tokens. When it fills up, older messages are summarised by themselves.</p><div class="row wrap" style="gap:8px"><button class="btn pri" data-c>Summarise now</button><button class="btn" data-n>Start fresh with a summary</button></div>';
    const sh = ui.sheet({ title: 'Model memory', node: n }); const go = async fresh => { sh.close(); ui.toast('Summarising…', 'info'); try { const had = th.compact && { ...th.compact }; await DS.agent.compactNow(th); if (fresh) { const text = th.compact.text; if (had) th.compact = had; else delete th.compact; const t = Store.newThread(th.title + ' (continued)'); t.titled = true; t.messages.push({ id: uid('m'), role: 'user', content: 'Summary of our earlier conversation, to go on from:\n\n' + text, ts: now() }, { id: uid('m'), role: 'assistant', parts: [{ type: 'text', text: 'Got it. What is next?' }], api: [{ role: 'assistant', content: 'Got it. What is next?' }], ts: now(), meta: { startedAt: now(), endedAt: now(), provider: 'local' } }); Store.save(); DS.bus.emit('sidebar:refresh'); } this.renderAll(); this.syncSend(); ui.toast(fresh ? 'New thread, same knowledge' : 'Summarised', 'ok'); } catch (e) { ui.toast(e.message, 'err', 5000); } };
    $('[data-c]', n).onclick = () => go(false); $('[data-n]', n).onclick = () => go(true);
  },
  syncSend() { this.syncRing(); const th = Store.activeThread(); const going = th && DS.agent.isRunning(th), run = going && !this.ta.value.trim(); $('#cmp-stop', this.root).hidden = !going || run; this.ta.placeholder = going ? 'Add something while it works…' : this.hint; this.sendBtn.classList.toggle('stop', !!run); this.sendBtn.innerHTML = run ? DS.icons.stop : DS.icons.up; this.sendBtn.disabled = !run && !this.ta.value.trim() && !this.ctx.length; this.sendBtn.setAttribute('aria-label', run ? 'Stop' : 'Send'); },
  renderPills() {
    const box = $('#pills', this.root); if (!box) return; box.innerHTML = ''; const tg = Store.state.toggles;
    for (const p of DS.kernel.list('composerPill')) { if (!(p.id in tg)) tg[p.id] = !!p.default; const b = el('button', { class: 'pill' + ((p.on ? p.on() : tg[p.id] && !p.run) ? ' on' : ''), 'data-pill': p.id, 'aria-pressed': p.run && !p.on ? null : String(!!(p.on ? p.on() : tg[p.id])), title: p.title || '' }, (p.icon ? DS.icon(p.icon) : '') + esc(p.label)); b.onclick = () => { if (typeof p.run === 'function') { try { p.run(); } catch (e) { DS.kernel.log('error', p.__owner || 'pill', e.message); } if (p.on) this.renderPills(); return; } tg[p.id] = !tg[p.id]; Store.save(); this.renderPills(); DS.bus.emit('pill:toggle', { id: p.id, on: tg[p.id] }); }; box.appendChild(b); }
  },
  plusMenu() {
    const th = Store.activeThread() || Store.newThread(); const items = DS.kernel.list('composerAction').map(a => ({ icon: a.icon, label: a.label + (a.desc ? ' — ' + a.desc : ''), run: () => a.run(this.cctx()) }));
    if (!items.length) items.push({ icon: 'file', label: 'Nothing here yet — plugins can add actions', run() {} }); ui.menu(items, 'Add to message');
  },
  cctx() { return { thread: Store.activeThread(), addContext: (name, text) => { this.ctx.push({ name, text }); this.renderCtx(); this.syncSend(); }, insert: t => { this.ta.value += (this.ta.value && !/\s$/.test(this.ta.value) ? ' ' : '') + t; this.ta.dispatchEvent(new Event('input')); this.ta.focus(); }, send: t => this.submit(t), reply: md => this.replyLocal(md), focus: () => this.ta.focus() }; },
  /* pictures, text files and .gguf models, from the picker, the clipboard or a drop */
  async addFiles(files) {
    const gg = files.filter(f => /\.gguf$/i.test(f.name)); if (gg.length) { const G = DS.service('forge.gguf'), L = DS.service('forge.localai'); if (G && L) { DS.shell.show('localai'); ui.toast('Adding ' + gg[0].name + '…', 'info'); try { const r = await G.add(gg); L.use(r.id); ui.toast(r.name + ' is ready. Chat now uses it.', 'ok', 4000); } catch (e) { ui.toast(e.message, e.name === 'AbortError' ? 'info' : 'err', 6000); } } }
    for (const f of files) {
      if (gg.includes(f)) continue;
      if (DS.images.is(f)) { if (this.ctx.filter(c => c.image).length >= 8) { ui.toast('Up to 8 pictures in one message', 'warn'); continue; } try { const a = await DS.images.add(f); this.ctx.push({ name: a.name, image: a }); } catch (e) { ui.toast(e.message, 'err', 5000); } continue; }
      const D = DS.service('forge.documents');
      if (D && D.supports(f.name)) { try { for (const c of await D.toContext(f)) this.ctx.push(c); } catch (e) { ui.toast(e.message, 'err', 6000); } this.renderCtx(); continue; }
      if (f.size > (D ? 3e6 : 400000)) { ui.toast(f.name + ' is too large (' + (D ? '3 MB' : '400 KB') + ' max)', 'warn'); continue; }
      const t = await f.text(); if (/\u0000/.test(t.slice(0, 4000))) { ui.toast(f.name + ' is not a text file or a picture', 'warn', 4000); continue; } this.ctx.push(D ? await D.attach(f.name, t) : { name: f.name, text: t });
    }
    this.renderCtx(); this.syncSend(); if (!gg.length) this.ta.focus();
  },
  renderCtx() { const bar = $('#ctxbar', this.root); bar.innerHTML = ''; this.ctx.forEach((c, i) => { const ch = el('span', { class: 'ctxchip' + (c.image ? ' pic' : '') }, (c.image ? '<img alt="' + esc(c.name) + '" src="' + esc(c.image.thumb) + '">' : esc(c.name)) + '<button aria-label="Remove">' + DS.icons.x + '</button>'); $('button', ch).onclick = () => { this.ctx.splice(i, 1); this.renderCtx(); this.syncSend(); }; bar.appendChild(ch); }); },
  replyLocal(md) { const th = Store.activeThread() || Store.newThread(); const m = { id: uid('m'), role: 'assistant', parts: [{ type: 'text', text: md }], api: [], ts: now(), meta: { startedAt: now(), endedAt: now(), provider: 'local' } }; th.messages.push(m); Store.save(); this.renderAll(); },
  /* ---------- autocomplete (/commands, @mentions) ---------- */
  autocomplete() {
    const v = this.ta.value, pos = this.ta.selectionStart; const before = v.slice(0, pos);
    const cm = before.match(/^\/(\S*)$/); const mm = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (cm) { const q = cm[1].toLowerCase(); const items = DS.kernel.list('command').filter(c => c.name.toLowerCase().startsWith(q)).map(c => ({ label: '/' + c.name, desc: (c.args ? c.args + ' · ' : '') + (c.desc || ''), apply: () => { this.ta.value = '/' + c.name + ' '; this.ta.focus(); this.ta.dispatchEvent(new Event('input')); } })); return this.acOpen(items); }
    if (mm) { const q = mm[1]; const run = async () => { let items = []; for (const p of DS.kernel.list('mention')) { try { const r = await p.search(q); (r || []).slice(0, 8).forEach(it => items.push({ label: it.label, desc: it.desc || it.hint || p.id, apply: () => { const start = pos - mm[1].length - 1; this.ta.value = v.slice(0, start) + (it.attach ? '' : (it.insert || it.label) + ' ') + v.slice(pos); if (it.attach) { Promise.resolve(typeof it.attach.text === 'function' ? it.attach.text() : it.attach.text).then(t => { this.ctx.push({ name: it.attach.name || it.label, text: t }); this.renderCtx(); this.syncSend(); }); } this.ta.focus(); this.ta.dispatchEvent(new Event('input')); } })); } catch (e) { DS.kernel.log('error', p.__owner || 'mention', e.message); } } if (this.ta.value.slice(0, this.ta.selectionStart).match(/(?:^|\s)@([^\s@]*)$/)) this.acOpen(items); }; run(); return; }
    this.acClose();
  },
  acOpen(items) { this.ac.items = items.slice(0, 40); this.ac.idx = 0; if (!items.length) return this.acClose(); this.acEl.innerHTML = ''; this.ac.items.forEach((it, i) => { const r = el('div', { class: 'ac-i' + (i === 0 ? ' sel' : '') }, '<b>' + esc(it.label) + '</b><span>' + esc(it.desc || '') + '</span>'); r.onpointerdown = e => { e.preventDefault(); this.ac.idx = i; this.acPick(); }; this.acEl.appendChild(r); }); this.acEl.classList.add('on'); },
  acClose() { this.acEl.classList.remove('on'); this.ac.items = []; },
  acMove(d) { const n = this.ac.items.length; this.ac.idx = (this.ac.idx + d + n) % n; [...this.acEl.children].forEach((c, i) => c.classList.toggle('sel', i === this.ac.idx)); this.acEl.children[this.ac.idx].scrollIntoView({ block: 'nearest' }); },
  acPick() { const it = this.ac.items[this.ac.idx]; this.acClose(); if (it) it.apply(); },
  /* ---------- submit ---------- */
  async submit(textOverride) {
    const th0 = Store.activeThread(); const text = (textOverride != null ? textOverride : this.ta.value).trim(); if (!text && !this.ctx.length) return;
    if (!DS.ready) { if (this._early) return; this._early = true; this.sendBtn.classList.add('wait'); await DS.whenReady; this._early = false; this.sendBtn.classList.remove('wait'); } /* sent while plugins are still arriving: waits for them, then goes out */
    if (th0 && DS.agent.isRunning(th0)) { /* the agent is busy: pass this on before its next step */
      if (textOverride != null || /^\/\S/.test(text)) { if (textOverride == null) ui.toast('Commands wait until this run ends. Plain text is passed to the agent right away.', 'warn'); return; }
      if (this.ctx.some(c => c.image)) { ui.toast('Pictures wait until this run ends', 'warn'); return; }
      const ctx = this.ctx.length ? this.ctx.map(c => '### Attached: ' + c.name + '\n```\n' + String(c.text).slice(0, 30000) + '\n```').join('\n\n') : undefined;
      if (this._steering) return; this._steering = true; let ok = false; const was = this.ta.value; try { ok = await DS.agent.steer(th0, text || '(see attached context)', ctx); } catch (e) { ui.toast(e.message, 'warn', 5000); } finally { this._steering = false; }
      if (ok) { this.ta.value = this.ta.value.startsWith(was) ? this.ta.value.slice(was.length).trimStart() : this.ta.value; this.ta.style.height = 'auto'; this.ctx = []; this.renderCtx(); this.stick = true; this.acClose(); this.syncSend(); } return;
    }
    const th = th0 || Store.newThread(); this.acClose(); const pics = this.ctx.filter(c => c.image).map(c => c.image), docs = this.ctx.filter(c => !c.image);
    const cm = text.match(/^\/(\S+)\s*([\s\S]*)$/);
    if (cm) { const cmd = DS.kernel.list('command').find(c => c.name === cm[1]); if (cmd) { if (textOverride == null) { this.ta.value = ''; this.ta.style.height = 'auto'; } this.syncSend(); try { await cmd.run(cm[2], this.cctx()); } catch (e) { ui.toast('/' + cmd.name + ' failed: ' + e.message, 'err'); DS.kernel.log('error', cmd.__owner || 'command', e.message); } return; } }
    const ctx = docs.length ? docs.map(c => '### Attached: ' + c.name + '\n```\n' + String(c.text).slice(0, 30000) + '\n```').join('\n\n') : undefined;
    if (textOverride == null) { this.ta.value = ''; this.ta.style.height = 'auto'; } this.ctx = []; this.renderCtx(); this.stick = true;
    const p = DS.agent.run(th, text || (pics.length && !docs.length ? '(see attached pictures)' : '(see attached context)'), { ctx, attachments: pics.length ? pics : undefined }); this.renderAll(); this.syncSend(); await p; this.syncSend();
  }
};
