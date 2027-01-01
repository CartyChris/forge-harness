/* ═══════════════════════════ BOOT ═══════════════════════════
   1. saved state + built-in core → the chat is on screen and you can type
   2. the packed plugins (build.py) are unpacked and switched on in short slices, so the page never freezes
   3. DS.ready + the “ready” event: every plugin is in. Nothing is sent to a model before this point.           */
/* gunzip: the browser's own decompressor, or a small inflate for Safari before 16.4 */
DS.gunzip = async function (bytes) {
  if (typeof DecompressionStream === 'function') { try { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); } catch (e) { console.warn('[gunzip] native failed, using the built-in inflate', e); } }
  return DS.inflateRaw(bytes, gzHead(bytes));
};
function gzHead(b) { let p = 10; const f = b[3]; if (f & 4) p += 2 + b[p] + (b[p + 1] << 8); if (f & 8) { while (b[p++]); } if (f & 16) { while (b[p++]); } if (f & 2) p += 2; return p; }
DS.inflateRaw = function (src, pos = 0) {
  let out = new Uint8Array(Math.max(65536, src.length * 4)), n = 0, bit = 0, hold = 0;
  const need = k => { if (n + k > out.length) { const o = new Uint8Array(Math.max(out.length * 2, n + k)); o.set(out); out = o; } };
  const bits = k => { while (bit < k) { hold |= src[pos++] << bit; bit += 8; } const v = hold & ((1 << k) - 1); hold >>>= k; bit -= k; return v; };
  const tree = lens => { const cnt = new Uint16Array(16), off = new Uint16Array(16), sym = new Uint16Array(lens.length); for (const l of lens) cnt[l]++; cnt[0] = 0; for (let i = 1; i < 16; i++) off[i] = off[i - 1] + cnt[i - 1]; lens.forEach((l, i) => { if (l) sym[off[l]++] = i; }); return { cnt, sym }; };
  const dec = t => { let code = 0, first = 0, idx = 0; for (let l = 1; l < 16; l++) { code |= bits(1); const c = t.cnt[l]; if (code - c < first) return t.sym[idx + (code - first)]; idx += c; first = (first + c) << 1; code <<= 1; } throw new Error('inflate: bad code'); };
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const fix = () => { const l = []; for (let i = 0; i < 288; i++) l.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8); return [tree(l), tree(new Array(30).fill(5))]; };
  for (let last = 0; !last;) {
    last = bits(1); const type = bits(2);
    if (type === 0) { hold = 0; bit = 0; const len = src[pos] | (src[pos + 1] << 8); pos += 4; need(len); out.set(src.subarray(pos, pos + len), n); n += len; pos += len; continue; }
    if (type === 3) throw new Error('inflate: bad block');
    let lt, dt;
    if (type === 1) [lt, dt] = fix();
    else {
      const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, cl = new Array(19).fill(0); [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15].slice(0, hc).forEach(i => { cl[i] = bits(3); });
      const ct = tree(cl), lens = []; while (lens.length < hl + hd) { const s = dec(ct); if (s < 16) lens.push(s); else { const v = s === 16 ? lens[lens.length - 1] : 0; let r = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); while (r--) lens.push(v); } }
      lt = tree(lens.slice(0, hl)); dt = tree(lens.slice(hl));
    }
    for (;;) {
      const s = dec(lt); if (s === 256) break; need(258);
      if (s < 256) { out[n++] = s; continue; }
      const len = LB[s - 257] + bits(LX[s - 257]), ds = dec(dt), dist = DB[ds] + bits(DX[ds]); for (let i = 0; i < len; i++, n++) out[n] = out[n - dist];
    }
  }
  return out.subarray(0, n);
};
DS.unb64 = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
/* → [[stem, script text], …] or null when the build is not packed */
DS._unpack = async function () { const n = document.getElementById('forge-pack'); if (!n) return null; const list = JSON.parse(new TextDecoder().decode(await DS.gunzip(DS.unb64(n.textContent)))); n.remove(); return list; };
/* give the browser a turn: paint, touch, typing */
const breathe = () => new Promise(r => { if (!window.MessageChannel) return setTimeout(r, 0); const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
DS.whenReady = new Promise(r => { DS._readyNow = r; });

DS.boot = async function () {
  const t0 = performance.now(); const pack = DS._unpack(); pack.catch(() => {});
  await Store.init();
  let safe = false; try { if (localStorage.getItem('ds-forge:safe')) { safe = true; localStorage.removeItem('ds-forge:safe'); } } catch (_) {} if (window.name === 'ds-forge:safe') { safe = true; window.name = ''; }
  if (Store.state.meta.booting || await Store.bootMark()) { safe = true; DS.kernel.log('warn', 'boot', 'previous boot did not finish — starting in safe mode (user plugins skipped)'); }
  Store.state.meta.booting = false; await Store.bootMark(true); DS.safeMode = safe;
  const enlist = async def => { try { const rec = await DS.kernel.register(def, { origin: 'builtin' }); if (Store.state.disabled.includes(def.name) && !rec.locked) await DS.kernel.disable(def.name); } catch (e) { DS.kernel.log('error', 'boot', 'builtin ' + (def && def.name) + ' failed: ' + e.message); } };
  DS._loading = true; DS.booted = true;
  for (const def of DS._queue.splice(0)) await enlist(def);
  { const vis = Store.threads().filter(t => !t.hidden); if (!Store.activeThread() && vis.length) Store.state.activeThread[Store.state.activeWorkspace] = vis[0].id; }
  await DS.shell.init();
  const b = document.getElementById('boot'); if (b) b.remove();
  DS.usableAt = Math.round(performance.now() - t0);
  /* plugins, in file order, a few milliseconds at a time */
  let list = null; try { list = await pack; } catch (e) { DS.kernel.log('error', 'boot', 'the plugin pack could not be unpacked: ' + e.message); ui.toast('The plugins in this file could not be unpacked (' + e.message + '). The download may be damaged.', 'err', 9000); }
  let slice = performance.now();
  for (const [stem, code] of list || []) {
    try { const s = document.createElement('script'); s.text = code; document.head.appendChild(s); } catch (e) { DS.kernel.log('error', 'boot', 'plugin file ' + stem + ': ' + e.message); }
    for (const def of DS._queue.splice(0)) await enlist(def);
    if (performance.now() - slice > 32) { await breathe(); slice = performance.now(); }
  }
  DS._loading = false;
  (window.__pluginLoadErrors || []).forEach(e => DS.kernel.log('error', 'boot', 'plugin file ' + e.file + ': ' + e.error));
  await DS.plugins.loadUser(safe);
  await DS.agent.recover();
  DS.shell.pluginsReady();
  await Store.bootMark(false); Store.state.meta.first = false; Store.save();
  window.addEventListener('beforeunload', () => Store.flushSync()); window.addEventListener('pagehide', () => Store.flushSync()); document.addEventListener('visibilitychange', () => { if (document.hidden) Store.flush(); });
  if (safe) ui.toast('Safe mode: user plugins were not loaded. Fix or remove them in Plugins.', 'warn', 6000);
  if (Store.settings().autoBridge && Store.settings().bridgeUrl) DS.bridge.connect().catch(() => {});
  DS.kernel.log('info', 'boot', 'chat on screen in ' + DS.usableAt + 'ms · ready in ' + Math.round(performance.now() - t0) + 'ms · ' + DS.kernel.activeCount() + ' plugins');
  /* a deployed copy can be installed and opens without a connection. Only where the site really ships the worker (never on file://, never inside a frame) */
  if (location.protocol === 'https:' && window.top === window && navigator.serviceWorker && location.pathname.replace(/index\.html$/, '') === '/') setTimeout(async () => { try { const r = await fetch('/sw.js', { method: 'HEAD' }); if (!r.ok || !/javascript/.test(r.headers.get('content-type') || '')) return; const m = document.createElement('link'); m.rel = 'manifest'; m.href = '/manifest.webmanifest'; document.head.appendChild(m); await navigator.serviceWorker.register('/sw.js'); } catch (e) { DS.kernel.log('info', 'boot', 'offline copy not available: ' + e.message); } }, 3000);
  setTimeout(() => DS.images.gc().catch(() => {}), 20000);
  DS.ready = true; DS._readyNow(); DS.bus.emit('ready');
};
