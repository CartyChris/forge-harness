/* ═══════════════════════════ STORAGE THAT SURVIVES ═══════════════════════════
   Two things used to lose work:
   · iOS Safari drops the IndexedDB connection while the page is in the background; every later save failed and the session went on in memory only.
     Now a lost connection is opened again and the save is repeated.
   · two open tabs overwrote each other's chats and files (last save wins). Now a save first looks whether another tab saved since, and merges:
     newer chats and files win, additions are kept, deletions are respected. A chat that is running here is never touched.            */
const TAB = uid('tab');
Object.assign(IDB, {
  async again(fn) {
    for (let i = 0; ; i++) {
      try { if (!this.db) { this.db = await Promise.race([this.open(), sleep(4000).then(() => { throw new Error('idb timeout'); })]); this.watch(); } return await fn(); }
      catch (e) { if (i >= 2 || (e && /Quota|DataClone/.test(e.name))) throw e; if (this.db) { try { this.db.close(); } catch (_) {} this.db = null; } await sleep(60 + i * 400); DS.kernel && DS.kernel.log('info', 'store', 'storage connection reopened (' + ((e && e.message) || e) + ')'); }
    }
  },
  watch() { const d = this.db; d.onclose = () => { if (this.db === d) this.db = null; }; d.onversionchange = () => { d.close(); if (this.db === d) this.db = null; }; }
});
for (const k of ['get', 'set', 'del']) { const raw = IDB[k]; IDB[k] = function (...a) { return this.again(() => raw.apply(this, a)); }; }

const J = v => JSON.stringify(v === undefined ? null : v); const SHARED = ['plugins', 'disabled', 'toggles'];
const Sync = DS.sync = {
  idb: () => IDB, tab: TAB, rev: null, base: null, merges: 0, bags: new Set(), bc: null,
  snapshot(files) {
    const s = Store.state; const b = { files: Object.assign({}, this.base && this.base.files), threads: {} }; for (const [w, l] of Object.entries(s.threads)) b.threads[w] = new Map(l.map(t => [t.id, t.updated || 0])); b.ws = new Set(s.workspaces.map(w => w.id));
    b.settings = {}; for (const k of Object.keys(s.settings)) b.settings[k] = J(s.settings[k]); for (const k of SHARED) b[k] = J(s[k]);
    for (const id of files || Object.keys(Store.files)) b.files[id] = new Map(Object.entries(Store.files[id] || {}).map(([p, f]) => [p, f.mtime || 0]));
    return b;
  },
  /* three-way merge of their saved state into ours. Returns what changed here. */
  merge(their) {
    const s = Store.state, b = this.base, out = { threads: new Set(), list: false, settings: false }; const running = t => DS.agent && DS.agent.active && DS.agent.active.has(t.id);
    const ids = new Set(s.workspaces.map(w => w.id)), theirIds = new Set(their.workspaces.map(w => w.id));
    for (const w of their.workspaces) if (!ids.has(w.id) && !b.ws.has(w.id)) { s.workspaces.push(w); s.threads[w.id] = []; s.activeThread[w.id] = null; out.list = true; }
    for (const w of s.workspaces.slice()) if (!theirIds.has(w.id) && b.ws.has(w.id) && w.id !== s.activeWorkspace && !(s.threads[w.id] || []).some(running)) { s.workspaces.splice(s.workspaces.indexOf(w), 1); delete s.threads[w.id]; delete Store.files[w.id]; Store._dirty.delete(w.id); out.list = true; }
    for (const w of s.workspaces) {
      const mine = s.threads[w.id] || (s.threads[w.id] = []), other = their.threads[w.id] || [], bt = b.threads[w.id] || new Map(); const M = new Map(mine.map(t => [t.id, t])), O = new Map(other.map(t => [t.id, t]));
      for (const t of other) { const m = M.get(t.id); const was = bt.get(t.id);
        if (!m) { if (was === undefined || (t.updated || 0) > was) { mine.push(t); out.threads.add(t.id); } continue; }
        if (running(m) || (t.updated || 0) <= (m.updated || 0)) continue; for (const k of Object.keys(m)) delete m[k]; Object.assign(m, t); out.threads.add(t.id); }
      for (const m of mine.slice()) if (!O.has(m.id) && bt.has(m.id) && (m.updated || 0) <= bt.get(m.id) && !running(m) && theirIds.has(w.id)) { mine.splice(mine.indexOf(m), 1); if (s.activeThread[w.id] === m.id) s.activeThread[w.id] = null; out.threads.add(m.id); }
      if (out.threads.size) mine.sort((x, y) => (y.updated || 0) - (x.updated || 0));
    }
    for (const k of Object.keys(their.settings)) if (J(s.settings[k]) === (b.settings[k] || 'null') && J(their.settings[k]) !== J(s.settings[k])) { s.settings[k] = their.settings[k]; out.settings = true; }
    for (const k of SHARED) if (J(s[k]) === b[k] && J(their[k]) !== b[k]) s[k] = their[k];
    for (const [k, v] of Object.entries(their.pluginDataBag || {})) if (!this.bags.has(k)) { const mine = s.pluginDataBag[k]; if (!mine) s.pluginDataBag[k] = v; else { for (const x of Object.keys(mine)) if (!(x in v)) delete mine[x]; Object.assign(mine, v); } }
    const im = new Set([...(s.meta.images || []), ...((their.meta || {}).images || [])]); if (im.size) s.meta.images = [...im]; s.meta.ctxLimits = Object.assign({}, (their.meta || {}).ctxLimits, s.meta.ctxLimits);
    return out;
  },
  mergeFiles(id, their) {
    const mine = Store.files[id] || (Store.files[id] = {}), b = this.base.files[id] || new Map(); let n = 0;
    for (const [p, f] of Object.entries(their || {})) { const m = mine[p], was = b.get(p); if (!m) { if (was === undefined || (f.mtime || 0) > was) { mine[p] = f; n++; } } else if ((f.mtime || 0) > (m.mtime || 0)) { mine[p] = f; n++; } }
    for (const [p, m] of Object.entries(mine)) if (!(p in (their || {})) && b.has(p) && (m.mtime || 0) <= b.get(p)) { delete mine[p]; n++; }
    return n;
  },
  /* look at what is stored; merge when another tab wrote it. write: also save ours, in the same transaction, so nobody gets in between */
  exchange(write) {
    return IDB.again(() => new Promise((res, rej) => {
      const t = IDB.db.transaction('kv', write ? 'readwrite' : 'readonly'), kv = t.objectStore('kv'); let out = null, err = null, done = null; /* what this write means for the next comparison counts only once it is really stored */ const fail = e => { err = e; try { t.abort(); } catch (_) {} };
      t.oncomplete = () => { if (done) { this.rev = done.rev; this.base = done.base; } res(out); }; t.onabort = () => { if (done) { done.dirty.forEach(id => Store._dirty.add(id)); done.bags.forEach(k => this.bags.add(k)); } if (out) this.tell(out); rej(err || t.error || new Error('storage transaction aborted')); };
      const put = () => { try {
        const s = Store.state; const dirty = [...Store._dirty].filter(id => Store.files[id] || s.workspaces.some(w => w.id === id)); const r = { by: TAB, n: ((this.rev && this.rev.n) || 0) + 1, f: Object.assign({}, this.rev && this.rev.f) }; for (const id of dirty) r.f[id] = r.n;
        const t0 = performance.now(); if (Store._json) kv.put(JSON.parse(JSON.stringify(s)), 'state'); else try { kv.put(s, 'state'); } catch (e) { if (e.name !== 'DataCloneError') throw e; Store._json = true; kv.put(JSON.parse(JSON.stringify(s)), 'state'); }
        for (const id of dirty) kv.put(Store.files[id] || {}, 'files:' + id); kv.put(r, 'rev'); Store._cost = performance.now() - t0; done = { rev: r, dirty, bags: [...this.bags], base: this.snapshot(dirty) }; dirty.forEach(id => Store._dirty.delete(id)); this.bags.clear();
      } catch (e) { fail(e); } };
      const q = kv.get('rev'); q.onsuccess = () => { try {
        const r = q.result; const seen = this.rev; if (!r || !this.base || this.skip || r.by === TAB || (seen && r.n === seen.n && r.by === seen.by)) { if (!seen && r) this.rev = r; return write ? put() : undefined; }
        const g = kv.get('state'); g.onsuccess = () => { try {
          if (!g.result || !g.result.threads) { this.rev = r; return write ? put() : undefined; } const ch = this.merge(g.result); const need = Store.state.workspaces.filter(w => ((r.f || {})[w.id] || 0) !== ((seen && seen.f || {})[w.id] || 0) || !Store.files[w.id]); let left = need.length; ch.files = 0; this.rev = r; this.merges++; out = ch;
          /* what we just took over is the new common ground; what only we changed stays newer than it */
          const ground = () => { const keep = { s: g.result.settings }; this.base.threads = {}; for (const [w, l] of Object.entries(g.result.threads)) this.base.threads[w] = new Map(l.map(x => [x.id, x.updated || 0])); this.base.ws = new Set(g.result.workspaces.map(w => w.id)); this.base.settings = {}; for (const k of Object.keys(keep.s)) this.base.settings[k] = J(keep.s[k]); for (const k of SHARED) this.base[k] = J(g.result[k]); if (write) put(); };
          if (!left) return ground();
          for (const w of need) { const h = kv.get('files:' + w.id); h.onsuccess = () => { try { const th = h.result || {}; ch.files += this.mergeFiles(w.id, th); this.base.files[w.id] = new Map(Object.entries(th).map(([p, f]) => [p, f.mtime || 0])); if (!--left) ground(); } catch (e) { fail(e); } }; }
        } catch (e) { fail(e); } };
      } catch (e) { fail(e); } };
    }));
  },
  tell(ch) {
    if (!ch || !DS.bus) return; const a = Store.activeThread(); DS.kernel.log('info', 'store', 'took over changes from another tab');
    if (ch.list) DS.bus.emit('workspace:switch', Store.ws()); else if (ch.threads.size) { const id = Store.state.activeThread[Store.state.activeWorkspace]; if (!a || ch.threads.has(id)) DS.bus.emit('thread:switch', a); DS.bus.emit('sidebar:refresh'); }
    if (ch.files) DS.bus.emit('fs:change', { path: '/', kind: 'sync' }); if (ch.settings) { DS.bus.emit('theme:set'); }
  },
  /* which chats are being worked on, in any tab (only where the browser has locks; elsewhere nobody is reported) */
  hold(id) { let free; if (navigator.locks) { try { navigator.locks.request('forge-run-' + id, { ifAvailable: true }, () => new Promise(r => { free = r; })).catch(() => {}); } catch (_) {} } return () => free && free(); },
  async busy() { try { const q = await navigator.locks.query(); return new Set((q.held || []).map(l => l.name).filter(n => n.startsWith('forge-run-')).map(n => n.slice(10))); } catch (_) { return new Set(); } },
  async pull() { if (Store.backend !== IDB || !this.base || this._pulling || this.skip) return; this._pulling = true; try { this.tell(await this.exchange(false)); } catch (e) { DS.kernel.log('warn', 'store', 'could not look for changes: ' + e.message); } finally { this._pulling = false; } },
  start() {
    if (Store.backend !== IDB) return; IDB.watch(); this.base = this.snapshot();
    addEventListener('focus', () => this.pull()); document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (Store._lost) Store.rescue(); else this.pull(); } });
    try { this.bc = new BroadcastChannel('ds-forge'); this.bc.onmessage = e => { if (e.data && e.data.tab !== TAB && !document.hidden) { clearTimeout(this._pt); this._pt = setTimeout(() => this.pull(), 300); } }; } catch (_) {}
  }
};
