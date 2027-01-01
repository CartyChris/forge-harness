/* ═══════════════════════════ FS (workspace filesystem: in-browser or via local bridge) ═══════════════════════════ */
function normPath(p) {
  let s = String(p == null || p === '' ? '/' : p).replace(/\\/g, '/').trim(); if (!s.startsWith('/')) s = '/' + s;
  const out = []; for (const part of s.split('/')) { if (!part || part === '.') continue; if (part === '..') { out.pop(); continue; } out.push(part); }
  return '/' + out.join('/');
}
/* find the text a model wants to replace even when it got the whitespace slightly wrong (the most common reason an edit fails).
   exact → same lines ignoring trailing spaces / CRLF → same lines ignoring indentation (the new text is re-indented). Never guesses between two places. */
const patchText = (text, old, neu, all) => {
  if (!old) throw new Error('`old` is empty'); const n = text.split(old).length - 1;
  if (n === 1 || (n > 1 && all)) return { text: all ? text.split(old).join(neu) : text.replace(old, () => neu), count: all ? n : 1, how: 'exact' };
  if (n > 1) throw new Error('`old` matches ' + n + ' places; add context or set replace_all');
  const eol = /\r\n/.test(text) ? '\r\n' : '\n'; const T = text.split(/\r?\n/); let O = String(old).split(/\r?\n/), N = String(neu).split(/\r?\n/);
  while (O.length > 1 && !O[0].trim()) { O.shift(); if (N.length && !N[0].trim()) N.shift(); } while (O.length > 1 && !O[O.length - 1].trim()) { O.pop(); if (N.length > 1 && !N[N.length - 1].trim()) N.pop(); }
  const tries = [['spaces', s => s.replace(/\s+$/, '')], ['indent', s => s.trim().replace(/\s+/g, ' ')]];
  if (O.join('').trim().length > 2) for (const [how, f] of tries) {
    const o = O.map(f), at = []; for (let i = 0; i + o.length <= T.length; i++) { let k = 0; while (k < o.length && f(T[i + k]) === o[k]) k++; if (k === o.length) { at.push(i); i += o.length - 1; } }
    if (at.length > 1 && !all) throw new Error('`old` matches ' + at.length + ' places; add context or set replace_all'); if (!at.length) continue;
    const ind = s => (s.match(/^[ \t]*/) || [''])[0]; const out = T.slice();
    for (const i of at.slice().reverse()) { let ins = N; if (how === 'indent') { const k = O.findIndex(x => x.trim()); const from = ind(O[k]), to = ind(T[i + k]); if (from !== to) ins = N.map(l => !l.trim() ? l : l.startsWith(from) ? to + l.slice(from.length) : to + l.trimStart()); } out.splice(i, O.length, ...ins); }
    return { text: out.join(eol), count: at.length, how };
  }
  /* not there: show the closest line, so the next try can be right */
  const key = (O.map(s => s.trim()).sort((a, b) => b.length - a.length)[0] || '').slice(0, 200); const bag = s => new Set(s.toLowerCase().match(/\w+/g) || []); const kb = bag(key); let best = 0, line = -1; T.forEach((l, i) => { const b = bag(l); let c = 0; b.forEach(w => { if (kb.has(w)) c++; }); const sc = c / Math.sqrt(Math.max(1, kb.size * b.size)); if (sc > best) { best = sc; line = i; } });
  throw new Error('`old` text not found' + (best > 0.45 ? '. The closest part is around line ' + (line + 1) + ':\n' + T.slice(Math.max(0, line - 2), line + 4).join('\n').slice(0, 800) : '; read the file again and copy the text exactly'));
};
const globToRe = g => new RegExp('^' + String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\?/g, '\u0003').replace(/\*\*\//g, '\u0002').replace(/\*\*/g, '\u0001').replace(/\*/g, '[^/]*').replace(/\u0001/g, '.*').replace(/\u0002/g, '(?:.*/)?').replace(/\u0003/g, '[^/]') + '$', 'i');
const FS = DS.fs = {
  norm: normPath,
  backend() { const w = Store.ws(); return (w && w.backend) || { type: 'mem' }; },
  isBridge() { return this.backend().type === 'bridge'; },
  isBinary(content) { return typeof content === 'string' && /^data:[^;,]+(;[^,]*)?,/.test(content.slice(0, 200)); },
  _emit(path, kind) { DS.bus.emit('fs:change', { path, kind }); },
  async list(dir = '/') {
    dir = normPath(dir);
    if (this.isBridge()) { const r = await DS.bridge.call('list', { path: dir }); return r.map(e => ({ name: e.name, path: (dir === '/' ? '' : dir) + '/' + e.name, type: e.type, size: e.size == null ? null : e.size, mtime: e.mtime || 0 })); }
    const prefix = dir === '/' ? '/' : dir + '/'; const by = new Map(); const files = Store.wsFiles();
    for (const p of Object.keys(files)) {
      if (!p.startsWith(prefix)) continue; const rest = p.slice(prefix.length); if (!rest) continue;
      const seg = rest.split('/')[0]; const isDir = rest.includes('/'); const full = prefix + seg;
      if (isDir) by.set(seg, { name: seg, path: full, type: 'dir', size: null, mtime: 0 });
      else if (!by.has(seg)) by.set(seg, { name: seg, path: full, type: 'file', size: new Blob([files[p].content]).size, mtime: files[p].mtime });
    }
    return [...by.values()].sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : (a.type === 'dir' ? -1 : 1));
  },
  async read(p, opts = {}) {
    p = normPath(p);
    if (this.isBridge()) { const r = await DS.bridge.call('read', { path: p }); return { path: p, content: r.content, size: (r.content || '').length, truncated: !!r.truncated, mtime: now() }; }
    const f = Store.wsFiles()[p]; if (!f) throw new Error('no such file: ' + p);
    return { path: p, content: f.content, size: f.content.length, mtime: f.mtime, truncated: false };
  },
  async exists(p) { p = normPath(p); if (this.isBridge()) { try { await DS.bridge.call('read', { path: p }); return true; } catch (_) { return false; } } return p in Store.wsFiles(); },
  async write(p, content) {
    p = normPath(p); if (p === '/') throw new Error('cannot write the filesystem root'); content = String(content == null ? '' : content);
    if (this.isBridge()) { const r = await DS.bridge.call('write', { path: p, content }); this._emit(p, 'update'); return { path: p, bytes: r.bytes, created: false }; }
    const files = Store.wsFiles(); const created = !(p in files);
    files[p] = { path: p, content, mtime: now() }; Store.markFiles(); this._emit(p, created ? 'create' : 'update');
    return { path: p, bytes: new Blob([content]).size, created };
  },
  async remove(p) {
    p = normPath(p); if (p === '/') throw new Error('cannot remove the filesystem root');
    if (this.isBridge()) { await DS.bridge.call('remove', { path: p }); this._emit(p, 'delete'); return 1; }
    const files = Store.wsFiles(); let n = 0; const pre = p + '/';
    for (const k of Object.keys(files)) if (k === p || k.startsWith(pre)) { delete files[k]; n++; }
    Store.markFiles(); this._emit(p, 'delete'); return n;
  },
  async move(a, b) { const f = await this.read(a); await this.write(b, f.content); await this.remove(a); return { from: normPath(a), to: normPath(b) }; },
  async copy(a, b) { const f = await this.read(a); return this.write(b, f.content); },
  /* flat list of every file path under dir (mem: instant; bridge: breadth-limited walk) */
  async walk(dir = '/', limit = 2000) {
    dir = normPath(dir);
    if (!this.isBridge()) { const pre = dir === '/' ? '/' : dir + '/'; return Object.keys(Store.wsFiles()).filter(p => p.startsWith(pre)).sort().slice(0, limit); }
    const out = []; const q = [dir];
    while (q.length && out.length < limit) { const d = q.shift(); let ents = []; try { ents = await this.list(d); } catch (_) {} for (const e of ents) { if (/^(node_modules|\.git)$/.test(e.name)) continue; if (e.type === 'dir') q.push(e.path); else out.push(e.path); } }
    return out;
  },
patch: patchText,
  /* file names by pattern, newest first */
  async glob(pattern, dir = '/', max = 200) { const pat = String(pattern || '*').replace(/^\.?\//, ''); const re = globToRe(pat.includes('/') ? '/' + pat : '**/' + pat); const base = normPath(dir) === '/' ? '' : normPath(dir); const all = await this.walk(dir, 5000); const hit = all.filter(f => re.test(f.slice(base.length)) || (pat.startsWith('**/') && re.test('/x' + f.slice(base.length)))); const t = f => { const x = !this.isBridge() && Store.wsFiles()[f]; return (x && x.mtime) || 0; }; return { files: hit.sort((a, b) => t(b) - t(a)).slice(0, max), total: hit.length }; },
  async search(query, { dir = '/', regex = false, glob = null, max = 80, ci = true } = {}) {
    if (this.isBridge()) { try { return (await DS.bridge.call('grep', { pattern: query, path: normPath(dir), regex, glob, max, ci })).matches; } catch (e) { if (!/unknown op/.test(e.message)) throw e; } }
    let re; try { re = regex ? new RegExp(query, ci ? 'i' : '') : null; } catch (e) { throw new Error('bad regex: ' + e.message); }
    const gre = glob ? globToRe(glob) : null; const q = ci ? String(query).toLowerCase() : String(query); const out = [];
    for (const p of await this.walk(dir)) {
      if (gre && !gre.test(p) && !gre.test(p.split('/').pop())) continue;
      let f; try { f = await this.read(p); } catch (_) { continue; } if (this.isBinary(f.content)) continue;
      const lines = f.content.split('\n');
      for (let i = 0; i < lines.length; i++) { const hit = re ? re.test(lines[i]) : (ci ? lines[i].toLowerCase() : lines[i]).includes(q); if (hit) { out.push({ path: p, line: i + 1, text: lines[i].slice(0, 200) }); if (out.length >= max) return out; } }
    }
    return out;
  },
  async tree(dir = '/', depth = 3, limit = 160) {
    const lines = []; let n = 0;
    const walk = async (d, pre, lvl) => {
      if (lvl > depth || n > limit) return; let ents = []; try { ents = await this.list(d); } catch (_) { return; }
      for (let i = 0; i < ents.length; i++) { if (n++ > limit) { lines.push(pre + '…'); return; } const e = ents[i]; const last = i === ents.length - 1; lines.push(pre + (last ? '└─ ' : '├─ ') + e.name + (e.type === 'dir' ? '/' : '')); if (e.type === 'dir' && !/^(node_modules|\.git)$/.test(e.name)) await walk(e.path, pre + (last ? '   ' : '│  '), lvl + 1); }
    };
    await walk(normPath(dir), '', 1); return lines.join('\n') || '(empty)';
  }
};
