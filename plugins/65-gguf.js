/* forge.gguf — your own .gguf model files, kept in this browser.
   Pick a file from the phone or computer, paste a link, or name a Hugging Face repo and choose from its real file list. The file is
   read straight from storage (never uploaded anywhere), checked first (a GGUF header says what the model is, how long its memory
   is and whether it knows tools), and stays until you delete it. forge.localai runs it. */
DS.plugin({
  name: 'forge.gguf', title: 'My model files (.gguf)', version: '1.0.0', tags: ['local', 'offline', 'models'],
  description: 'Add .gguf language models from your device, a link or a Hugging Face repo. Checked, stored in this browser, usable offline.',
  apply(ctx) {
    const DIR = 'forge-gguf', session = new Map(); let busy = null; /* session: files the browser could not store, usable until the page closes */
    const list = () => ctx.data.get('models', []); const put = l => { ctx.data.set('models', l); ctx.emit('gguf:change', { models: l }); ctx.emit('models:change', {}); };

    /* ---------- storage: OPFS where it can be written, IndexedDB otherwise ---------- */
    const dir = async () => { if (!(navigator.storage && navigator.storage.getDirectory)) return null; try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true }); } catch (_) { return null; } };
    let dbP = null; const db = () => dbP || (dbP = new Promise((res, rej) => { const r = indexedDB.open('ds-forge-gguf', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => res(r.result); r.onerror = () => { dbP = null; rej(r.error); }; }));
    const idb = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('f', mode); const q = fn(t.objectStore('f')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error || new Error('storage failed')); }); };
    /* files in IndexedDB: as a Blob where the browser can keep one, as 16 MB pieces where it cannot (some WebKit contexts) */
    const files = {
      async put(key, blob) {
        try { await idb('readwrite', s => s.put(blob, key)); return; } catch (e) { ctx.log('info', 'gguf: storing ' + key + ' in pieces (' + ((e && e.message) || e) + ')'); }
        const P = 16 << 20, n = Math.ceil(blob.size / P) || 1; try { for (let i = 0; i < n; i++) { const b = await blob.slice(i * P, (i + 1) * P).arrayBuffer(); await idb('readwrite', s => s.put(b, key + '#' + i)); } await idb('readwrite', s => s.put({ parts: n, size: blob.size }, key)); } catch (e) { for (let i = 0; i < n; i++) await idb('readwrite', s => s.delete(key + '#' + i)).catch(() => {}); throw e; }
      },
      async get(key) { const v = await idb('readonly', s => s.get(key)); if (!v || v instanceof Blob) return v || null; const a = []; for (let i = 0; i < v.parts; i++) a.push(new Blob([await idb('readonly', s => s.get(key + '#' + i))])); return new Blob(a); },
      async del(key) { const v = await idb('readonly', s => s.get(key)).catch(() => null); if (v && v.parts) for (let i = 0; i < v.parts; i++) await idb('readwrite', s => s.delete(key + '#' + i)); await idb('readwrite', s => s.delete(key)); },
      async keys() { return (await idb('readonly', s => s.getAllKeys())).filter(k => !/#\d+$/.test(k)); },
      async size(key) { const v = await idb('readonly', s => s.get(key)); return v ? v.size : -1; }
    };
    async function store(key, stream, size, onProgress, signal) {
      const d = await dir(); let n = 0; const count = () => new TransformStream({ transform(c, k) { n += c.byteLength; onProgress && onProgress(n, size); k.enqueue(c); } });
      if (d) {
        const h = await d.getFileHandle(key, { create: true });
        if (h.createWritable) {
          try { await stream.pipeThrough(count()).pipeTo(await h.createWritable(), { signal }); const f = await h.getFile(); if (size && f.size !== size) throw new Error('the copy is incomplete (' + DS.fmtBytes(f.size) + ' of ' + DS.fmtBytes(size) + ')'); return { where: 'opfs', size: f.size }; }
          catch (e) { try { await d.removeEntry(key); } catch (_) {} throw e; }
        }
        try { await d.removeEntry(key); } catch (_) {}
      }
      const blob = await new Response(stream.pipeThrough(count())).blob(); if (signal && signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      await files.put(key, blob); return { where: 'idb', size: blob.size };
    }
    async function read(f) { if (session.has(f.key)) return session.get(f.key); if (f.where === 'opfs') { const d = await dir(); if (!d) throw new Error('this browser no longer gives access to its file storage'); return (await d.getFileHandle(f.key)).getFile(); } const b = await files.get(f.key); if (!b) throw new Error('the file is gone from this browser'); return b; }
    async function drop(f) { session.delete(f.key); if (f.where === 'opfs') { const d = await dir(); if (d) try { await d.removeEntry(f.key); } catch (_) {} } else if (f.where === 'idb') try { await files.del(f.key); } catch (_) {} }

    /* ---------- the header: what is this file? ---------- */
    const QUANT = { 0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 30: 'IQ4_NL', 31: 'IQ4_XS', 32: 'BF16' };
    async function inspect(blob) {
      const bad = m => Object.assign(new Error(m), { notGguf: true }); const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      if (String.fromCharCode(...head) !== 'GGUF') throw bad(head[0] === 0x50 && head[1] === 0x4b ? 'This is a zip file. Unpack it and pick the .gguf inside.' : 'This is not a GGUF model file (it does not start with “GGUF”).');
      let buf = new DataView(new ArrayBuffer(0)), at = 0; const need = async n => { if (at + n <= buf.byteLength) return; let want = Math.max(1 << 20, buf.byteLength * 2, at + n); want = Math.min(want, blob.size); if (at + n > want || want > 96 << 20) throw bad('The file is cut off or damaged: its header is incomplete.'); buf = new DataView(await blob.slice(0, want).arrayBuffer()); };
      const u32 = async () => { await need(4); const v = buf.getUint32(at, true); at += 4; return v; }; const u64 = async () => { await need(8); const v = Number(buf.getBigUint64(at, true)); at += 8; return v; };
      const str = async keep => { const n = await u64(); if (n > 64 << 20) throw bad('The file header is damaged.'); await need(n); const s = keep === false ? '' : new TextDecoder().decode(new Uint8Array(buf.buffer, at, n)); at += n; return s; };
      const SZ = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
      const val = async (t, keep) => {
        if (t === 8) return str(keep);
        if (t === 9) { const et = await u32(), n = await u64(); if (SZ[et]) { await need(SZ[et] * n); at += SZ[et] * n; } else for (let i = 0; i < n; i++) await val(et, false); return '[' + n + ']'; }
        if (!SZ[t]) throw bad('The file header is damaged.'); await need(SZ[t]); const p = at; at += SZ[t];
        return t === 0 ? buf.getUint8(p) : t === 1 ? buf.getInt8(p) : t === 2 ? buf.getUint16(p, true) : t === 3 ? buf.getInt16(p, true) : t === 4 ? buf.getUint32(p, true) : t === 5 ? buf.getInt32(p, true) : t === 6 ? buf.getFloat32(p, true) : t === 7 ? !!buf.getUint8(p) : t === 10 ? Number(buf.getBigUint64(p, true)) : t === 11 ? Number(buf.getBigInt64(p, true)) : buf.getFloat64(p, true);
      };
      at = 4; const version = await u32(); if (version < 2 || version > 3) throw bad('GGUF version ' + version + ' is not supported here (2 and 3 are).');
      await u64(); const kvs = await u64(); if (kvs > 100000) throw bad('The file header is damaged.'); const m = {};
      for (let i = 0; i < kvs; i++) { const k = await str(); m[k] = await val(await u32()); }
      const arch = m['general.architecture'] || 'unknown'; const tpl = String(m['tokenizer.chat_template'] || '');
      return { name: m['general.name'] || '', arch, ctx: m[arch + '.context_length'] || 0, layers: m[arch + '.block_count'] || 0, params: m['general.size_label'] || '', quant: QUANT[m['general.file_type']] || '', chat: !!tpl, tools: /\btools?\b/.test(tpl), part: m['split.no'] != null ? +m['split.no'] : 0, parts: m['split.count'] || 1, kind: m['general.type'] || 'model' };
    }

    /* ---------- add / remove ---------- */
    const clean = n => String(n || '').replace(/^.*[\\/]/, '').replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, ''); const slug = s => s.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(.{44}).{17,}$/, (s, a) => a + '-' + DS.hash(s)) || 'model'; /* long names keep a fingerprint, so parts of one split model never share a file */
    async function room(size) { try { if (navigator.storage.persist) navigator.storage.persist().catch(() => {}); const e = await navigator.storage.estimate(); if (e && e.quota && e.quota - e.usage < size) throw Object.assign(new Error('Not enough room in this browser: the model needs ' + DS.fmtBytes(size) + ' and ' + DS.fmtBytes(Math.max(0, e.quota - e.usage)) + ' is free.'), { noRoom: true }); } catch (e) { if (e.noRoom) throw e; } }
    async function guard(label, fn) { if (busy) throw new Error('Still adding ' + busy.label + '. Wait for it or cancel it first.'); busy = { label, pct: 0, ac: new AbortController() }; ctx.emit('gguf:change', {}); try { return await fn(busy); } finally { busy = null; ctx.emit('gguf:change', {}); } }
    const tick = (b, n, t) => { const p = t ? Math.floor(n * 100 / t) : 0; if (p !== b.pct || !t) { b.pct = p; b.got = n; ctx.emit('gguf:progress', b); } };
    function finish(name, info, files, from) {
      const size = files.reduce((n, f) => n + f.size, 0); let id = 'my/' + slug(name); const old = list().filter(x => x.id !== id);
      const rec = { id, name: info.name && info.name.length > 2 && info.name.length < 60 ? info.name : name, file: name, size, files, arch: info.arch, params: info.params, quant: info.quant || (name.match(/\b(I?Q\d\w*|F16|BF16)\b/i) || [''])[0].toUpperCase(), ctx: info.ctx, layers: info.layers, chat: info.chat, tools: info.tools, from: from || 'this device', ts: Date.now(), session: files.some(f => f.where === 'session') || undefined };
      put([rec].concat(old)); ctx.log('info', 'gguf: added ' + id + ' (' + DS.fmtBytes(size) + ', ' + files[0].where + ')'); return rec;
    }
    /* files from a picker or a drop; split models (…-00001-of-00003.gguf) are added together */
    async function add(picked) {
      const fs = [...picked].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); if (!fs.length) throw new Error('No file was picked.');
      const name = clean(fs[0].name); return guard(name, async b => {
        const info = await inspect(fs[0]); if (info.kind !== 'model') throw new Error('This file is an add-on (' + info.kind + '), not a model that can chat by itself.'); if (/^(clip|mmproj)$/.test(info.arch)) throw new Error('This file is only the picture-reading half of a model. Pick the main .gguf.');
        if (info.parts > 1 && fs.length !== info.parts) throw new Error('This model is split in ' + info.parts + ' files and ' + fs.length + ' was picked. Pick all of them together.');
        if (info.parts <= 1 && fs.length > 1) throw new Error('Pick one model at a time (only the parts of one split model go together).');
        const size = fs.reduce((n, f) => n + f.size, 0); await room(size); const out = []; let done = 0;
        for (const f of fs) { const key = slug(f.name.replace(/\.gguf$/i, '')) + '.gguf'; try { const r = await store(key, f.stream(), f.size, n => tick(b, done + n, size), b.ac.signal); out.push({ key, size: r.size, where: r.where }); } catch (e) { if (e.name === 'AbortError') { for (const o of out) await drop(o); throw e; } ctx.log('warn', 'gguf: could not store ' + key + ' (' + e.message + '); it stays usable until this page closes'); session.set(key, f); out.push({ key, size: f.size, where: 'session' }); } done += f.size; }
        return finish(name, info, out);
      });
    }
    async function addUrl(url, label) {
      let u; try { u = new URL(String(url).trim()); } catch (_) { throw new Error('That is not a web address.'); } if (u.protocol !== 'https:') throw new Error('The address has to start with https://.');
      u.pathname = u.pathname.replace('/blob/', '/resolve/'); const name = clean(label || decodeURIComponent(u.pathname)); if (!/\.gguf$/i.test(u.pathname)) throw new Error('The address has to end in .gguf.');
      if (/-\d{5}-of-\d{5}\.gguf$/i.test(u.pathname)) throw new Error('This model is split in several files. Download them, then add them together from your device.');
      return guard(name, async b => {
        let r; try { r = await fetch(u.href, { signal: b.ac.signal }); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Could not reach ' + u.hostname + '. Check the connection, or download the file and add it from your device.'); }
        if (!r.ok || !r.body) throw new Error(u.hostname + ' answered ' + r.status + (r.status === 401 || r.status === 403 ? ': this model needs an account there' : r.status === 404 ? ': no such file' : '') + '.');
        const size = +r.headers.get('content-length') || 0; if (size) await room(size); const key = slug(name) + '.gguf'; const s = await store(key, r.body, size, n => tick(b, n, size), b.ac.signal); const f = { key, size: s.size, where: s.where };
        try { return finish(name, await inspect(await read(f)), [f], u.hostname); } catch (e) { await drop(f); throw e; }
      });
    }
    /* the real .gguf files of a Hugging Face repo, from its public API */
    async function repo(id) {
      id = String(id).trim().replace(/^https:\/\/huggingface\.co\//, '').split('/').slice(0, 2).join('/'); if (!/^[\w.-]+\/[\w.-]+$/.test(id)) throw new Error('Write it as owner/name, for example Qwen/Qwen2.5-0.5B-Instruct-GGUF.');
      let r; try { r = await fetch('https://huggingface.co/api/models/' + id + '?blobs=true'); } catch (_) { throw new Error('Could not reach huggingface.co.'); } if (!r.ok) throw new Error(r.status === 404 || r.status === 401 ? 'No public repo called ' + id + '.' : 'huggingface.co answered ' + r.status + '.');
      const j = await r.json(); return (j.siblings || []).filter(s => /\.gguf$/i.test(s.rfilename) && !/mmproj|-\d{5}-of-\d{5}/i.test(s.rfilename)).map(s => ({ file: s.rfilename, size: s.size || (s.lfs && s.lfs.size) || 0, url: 'https://huggingface.co/' + id + '/resolve/main/' + s.rfilename.split('/').map(encodeURIComponent).join('/') })).sort((a, b) => a.size - b.size);
    }
    async function remove(id) { const m = list().find(x => x.id === id); if (!m) return false; for (const f of m.files) await drop(f); put(list().filter(x => x.id !== id)); return true; }
    async function open(id) { const m = list().find(x => x.id === id); if (!m) throw new Error('no model ' + id + ' on this device'); const out = []; for (const f of m.files) { try { out.push(await read(f)); } catch (e) { throw new Error(m.session ? 'This browser could not keep the file after the page closed. Add it again.' : 'The file is gone from this browser (it may have cleared its storage). Add it again.'); } } return out; }
    const fits = m => { const gb = m.size / 1073741824, ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); const mem = ios ? 2 : (navigator.deviceMemory || 8) * 0.55; return gb > mem ? 'Probably too big for this ' + (ios ? 'phone or tablet' : 'device') : gb > mem * 0.6 ? 'May be slow or run out of memory here' : ''; };
    ctx.provide('forge.gguf', { files, opfs: async () => !!(await dir()), list, add, addUrl, repo, remove, open, inspect, fits, busy: () => busy, cancel: () => busy && busy.ac.abort(), DIR });
  }
});
