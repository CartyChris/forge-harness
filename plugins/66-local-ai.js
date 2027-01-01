/* forge.localai — keyless, on-device inference providers (route 'local').
   HONESTY: the wllama code was run for real against the published 4.1.0 and 3.8.1 packages with a tiny .gguf (tests/t_gguf.py). The CDN
   addresses and the model ids below were NOT fetched live from here; loaders try a small list and report exactly which ones failed.
   WebLLM (WebGPU) already lives in forge.labs as `webllm_local` and is not duplicated here. */
const LA_WLLAMA_URLS = [
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/index.min.js',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/index.js',
  'https://unpkg.com/@wllama/wllama@4.1.0/esm/index.js',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@3.8.1/esm/index.js',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@3.6.1/esm/index.js',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@3.6.1/+esm',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@2.3.1/esm/index.js',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@2.3.1/+esm',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@2.2.1/esm/index.js',
  'https://unpkg.com/@wllama/wllama@2.3.1/esm/index.js'
];
const LA_TJS_URLS = [
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.1/+esm',
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.1/dist/transformers.min.js',
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5/+esm'
];
const LA_GGUF = [
  { id: 'qwen2.5-0.5b-instruct-q4_k_m', label: 'Qwen2.5 0.5B Instruct Q4_K_M (~400 MB)', repo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF', file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf', url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf' },
  { id: 'smollm2-360m-instruct-q8_0', label: 'SmolLM2 360M Instruct Q8_0 (~390 MB)', repo: 'HuggingFaceTB/SmolLM2-360M-Instruct-GGUF', file: 'smollm2-360m-instruct-q8_0.gguf', url: 'https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF/resolve/main/smollm2-360m-instruct-q8_0.gguf' },
  { id: 'qwen2.5-1.5b-instruct-q4_k_m', label: 'Qwen2.5 1.5B Instruct Q4_K_M (~1 GB)', repo: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf', url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf' }
];
const LA_TJS_MODELS = [
  { id: 'onnx-community/Qwen2.5-0.5B-Instruct', label: 'Qwen2.5 0.5B Instruct (ONNX)' },
  { id: 'HuggingFaceTB/SmolLM2-360M-Instruct', label: 'SmolLM2 360M Instruct (ONNX)' },
  { id: 'onnx-community/Llama-3.2-1B-Instruct', label: 'Llama 3.2 1B Instruct (ONNX)' }
];

DS.plugin({
  name: 'forge.localai', title: 'Local AI (on-device)', version: '2.0.0', tags: ['providers', 'local', 'offline', 'wasm', 'webgpu'],
  description: 'Keyless on-device models: Chrome built-in AI (Gemini Nano), wllama GGUF on CPU/WASM (works without WebGPU), Transformers.js — with a capability check and cache manager.',
  apply(ctx) {
    const U = DS.util, esc = U.esc;
    const st = { chrome: 'idle', wllama: 'idle', tjs: 'idle', progress: {}, errors: {}, failed: { wllama: [], tjs: [] }, loadedUrl: { wllama: '', tjs: '' } };
    let wl = null, wlModel = '', tjsGen = null, tjsModel = '', libs = {};
    const ws = () => Object.assign({ gguf: LA_GGUF[0].id, tjs: LA_TJS_MODELS[0].id, maxTokens: 512, nctx: 4096, gpu: 'auto', tools: 'auto' }, ctx.data.get('settings', {}));
    const setWs = patch => { ctx.data.set('settings', Object.assign(ws(), patch)); refresh(); };
    const hasLM = () => typeof self !== 'undefined' && !!self.LanguageModel && typeof self.LanguageModel.create === 'function';
    const refreshers = new Set(); const refresh = () => refreshers.forEach(f => { try { f(); } catch (_) {} });
    const abortErr = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

    /* ---------- message helpers (text-only; no tool protocol) ---------- */
    const txt = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(p => p && (p.text || '')).join('\n') : (c == null ? '' : String(c));
    function simpleMsgs(messages) {
      const out = [];
      for (const m of messages || []) {
        if (!m) continue; let role = m.role === 'tool' ? 'user' : m.role; let content = txt(m.content);
        if (m.role === 'tool') content = '[tool result] ' + content.slice(0, 2000);
        if (!content.trim()) continue; if (!/^(system|user|assistant)$/.test(role)) role = 'user';
        if (role === 'system' && out.length) role = 'user';
        const last = out[out.length - 1]; if (last && last.role === role && role !== 'system') last.content += '\n\n' + content; else out.push({ role, content });
      }
      if (out[0] && out[0].role === 'system') out[0].content = out[0].content.slice(0, 6000) + '\n\n(You run on-device with no tools: answer in plain text.)';
      return out;
    }
    /* chunks may be cumulative (older Chrome) or deltas (newer): diff against what we have */
    function differ(onDelta) {
      let acc = '';
      return { push(chunk) { chunk = typeof chunk === 'string' ? chunk : txt(chunk); if (!chunk) return; let d; if (acc && chunk.length >= acc.length && chunk.startsWith(acc)) { d = chunk.slice(acc.length); acc = chunk; } else { d = chunk; acc += chunk; } if (d) onDelta && onDelta({ content: d }); }, get text() { return acc; } };
    }

    /* ---------- lazy ESM loader with candidate list ---------- */
    async function loadLib(key, urls, check) {
      if (libs[key]) return libs[key];
      const failed = [];
      for (const u of urls) {
        try { const m = await import(u); if (check(m)) { libs[key] = m; st.loadedUrl[key] = u; st.failed[key] = failed; return m; } failed.push(u + ' (unexpected exports)'); }
        catch (e) { failed.push(u + ' — ' + String(e && e.message || e).slice(0, 80)); }
      }
      st.failed[key] = failed; refresh();
      throw new Error(key + ': could not load the library from any CDN candidate (offline, blocked, or wrong version). Tried: ' + failed.join(' | '));
    }

    /* ---------- capability check ---------- */
    const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
    const withT = (p, ms, d) => Promise.race([p, new Promise(r => setTimeout(() => r(d), ms))]);
    async function check() {
      const r = { ts: Date.now(), protocol: location.protocol, secure: !!self.isSecureContext, crossOriginIsolated: !!self.crossOriginIsolated, cores: navigator.hardwareConcurrency || null, memoryGB: navigator.deviceMemory || null };
      r.wasm = typeof WebAssembly === 'object'; r.wasmSimd = false; try { r.wasmSimd = r.wasm && WebAssembly.validate(SIMD); } catch (_) {}
      r.sharedArrayBuffer = typeof SharedArrayBuffer === 'function' && r.crossOriginIsolated;
      r.webgpu = !!navigator.gpu; r.webgpuAdapter = false;
      if (navigator.gpu) { try { r.webgpuAdapter = !!(await withT(navigator.gpu.requestAdapter(), 1500, null)); } catch (_) {} }
      r.languageModel = hasLM() ? 'present' : 'absent'; r.languageModelAvailability = null;
      if (hasLM() && typeof self.LanguageModel.availability === 'function') { try { r.languageModelAvailability = String(await withT(self.LanguageModel.availability(), 1500, 'timeout')); } catch (e) { r.languageModelAvailability = 'error: ' + e.message; } }
      r.storage = null; try { if (navigator.storage && navigator.storage.estimate) { const e = await withT(navigator.storage.estimate(), 1500, null); if (e) r.storage = { usage: e.usage || 0, quota: e.quota || 0 }; } } catch (_) {}
      r.cacheApi = typeof caches !== 'undefined';
      r.recommend = r.languageModelAvailability === 'available' ? 'chrome_ai' : (r.webgpuAdapter ? 'tjs_local (WebGPU) or webllm_local' : (r.wasm ? 'wllama (CPU/WASM' + (r.sharedArrayBuffer ? ', multi-thread' : ', single-thread') + ')' : 'none — use a cloud provider'));
      r.loaded = { chrome_ai: st.chrome, wllama: wlModel ? 'loaded: ' + wlModel : st.wllama, tjs_local: tjsModel ? 'loaded: ' + tjsModel : st.tjs };
      return r;
    }
    const yes = b => b ? '✅' : '❌';
    const table = r => '| capability | status |\n|---|---|\n' + [
      ['WebGPU', yes(r.webgpu) + (r.webgpu ? (r.webgpuAdapter ? ' adapter ok' : ' no adapter') : '')], ['WASM', yes(r.wasm)], ['WASM SIMD', yes(r.wasmSimd)],
      ['SharedArrayBuffer (threads)', yes(r.sharedArrayBuffer) + (r.crossOriginIsolated ? '' : ' not cross-origin isolated → single-thread')],
      ['Prompt API (LanguageModel)', r.languageModel + (r.languageModelAvailability ? ' · ' + r.languageModelAvailability : '') + ' (desktop Chrome 148+ only; not iOS/Android)'],
      ['Storage', r.storage ? DS.fmtBytes(r.storage.usage) + ' used of ' + DS.fmtBytes(r.storage.quota) : 'unknown'], ['Page', r.protocol + (r.secure ? ' (secure)' : ' (not secure)')], ['CPU cores', String(r.cores || '?')]
    ].map(x => '| ' + x[0] + ' | ' + x[1] + ' |').join('\n') + '\n\n**Best on this device:** `' + r.recommend + '`';

    /* ---------- provider 1: Chrome built-in AI ---------- */
    ctx.provider({
      id: 'chrome_ai', label: 'Chrome built-in AI (Gemini Nano, on-device)', route: 'local', private: true, order: 85, models: ['gemini-nano'], keyless: true,
      available: () => hasLM(),
      async stream({ messages, signal, onDelta }) {
        if (!hasLM()) throw new Error('Chrome built-in AI: the Prompt API (self.LanguageModel) is not exposed here. It needs desktop Chrome 148+ with the on-device model enabled; other browsers and iOS do not have it.');
        const LM = self.LanguageModel; let av = 'available';
        if (typeof LM.availability === 'function') { try { av = String(await LM.availability()); } catch (e) { av = 'unavailable'; } }
        if (av === 'unavailable') throw new Error('Chrome built-in AI reports "unavailable" on this device (hardware/flags/storage requirements not met).');
        const msgs = simpleMsgs(messages); let last = msgs.length && msgs[msgs.length - 1].role === 'user' ? msgs.pop() : { content: 'Continue.' };
        st.chrome = av === 'available' ? 'ready' : av; refresh();
        if (av !== 'available') ctx.toast('Gemini Nano is ' + av + ' — Chrome downloads it on first use.', 'info', 5000);
        const session = await LM.create({ initialPrompts: msgs, signal, monitor(m) { try { m.addEventListener('downloadprogress', e => { st.progress.chrome = Math.round((e.loaded || 0) * (e.total && e.total > 1 ? 100 / e.total : 100)); st.chrome = 'downloading ' + st.progress.chrome + '%'; refresh(); }); } catch (_) {} } });
        const d = differ(onDelta);
        try {
          if (typeof session.promptStreaming === 'function') {
            const it = session.promptStreaming(last.content, { signal });
            if (it && typeof it[Symbol.asyncIterator] === 'function') { for await (const ch of it) { if (signal && signal.aborted) throw abortErr(); d.push(ch); } }
            else if (it && typeof it.getReader === 'function') { const rd = it.getReader(); for (;;) { const x = await rd.read(); if (x.done) break; if (signal && signal.aborted) throw abortErr(); d.push(x.value); } }
          } else d.push(await session.prompt(last.content, { signal }));
        } finally { try { session.destroy && session.destroy(); } catch (_) {} }
        st.chrome = 'ready'; refresh();
        return { content: d.text, reasoning: '', toolCalls: [], usage: null };
      }
    });

    /* ---------- provider 2: wllama (GGUF on CPU/WASM) ---------- */
    let wlP = null, tjsP = null; /* in-flight loads: a second caller waits instead of starting a parallel multi-hundred-MB load */
    async function loadWllama(id) { while (wlP) { try { await wlP; } catch (_) { break; } } if (wlP) return wlP; wlP = _loadWllama(id).finally(() => { wlP = null; }); return wlP; }
    function loadTjs() { if (tjsP) return tjsP; tjsP = _loadTjs().finally(() => { tjsP = null; }); return tjsP; }
    const G = () => ctx.service('forge.gguf'); const mine = () => { const g = G(); return g ? g.list() : []; };
    const allGguf = () => mine().map(m => ({ id: m.id, label: m.name + (m.quant ? ' ' + m.quant : '') + ' (' + DS.fmtBytes(m.size) + ', yours)', own: m })).concat(LA_GGUF);
    const pickGguf = id => { const l = allGguf(); return l.find(g => g.id === id) || l.find(g => g.id === ws().gguf) || LA_GGUF[0]; };
    /* the engine itself (script + wasm) is kept in this browser after the first use, so an added model also works with no connection */
    const keep = { dbP: null, db() { return this.dbP || (this.dbP = new Promise((res, rej) => { const r = indexedDB.open('ds-forge-engine', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); },
      async get(k) { try { const d = await this.db(); return await new Promise((res, rej) => { const q = d.transaction('f').objectStore('f').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); } catch (_) { return null; } },
      async put(k, v) { try { const d = await this.db(); await new Promise((res, rej) => { const t = d.transaction('f', 'readwrite'); t.objectStore('f').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (_) {} } };
    async function keepEngine(urls) { try { const have = await keep.get('wllama'); if (have && have.js.url === urls.js) return; const rec = { ts: Date.now() }; for (const [k, u] of Object.entries(urls)) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); rec[k] = { url: u, blob: await r.blob() }; } await keep.put('wllama', rec); ctx.log('info', 'wllama engine kept for offline use'); } catch (e) { ctx.log('info', 'wllama engine not kept: ' + e.message); } }
    async function keptEngine() { const r = await keep.get('wllama'); if (!r || !r.js || !r.wasm) return null; const url = (b, t) => URL.createObjectURL(new Blob([b], { type: t })); const m = await import(url(r.js.blob, 'text/javascript')); return { mod: m, wasm: url(r.wasm.blob, 'application/wasm'), compat: r.compat && url(r.compat.blob, 'application/wasm'), from: r.js.url }; }
    const needCompat = () => typeof WebAssembly.Suspending !== 'function';
    /* opened as a local file the page has no origin, and browsers then refuse module workers made from a blob: address (the engine makes
       one). The same script given as a data: address is allowed, so swap it while the engine starts. */
    function localFileWorkers() {
      if (self.origin !== 'null' && location.protocol !== 'file:') return () => {}; const Real = self.Worker; const read = u => { const q = new XMLHttpRequest(); q.open('GET', u, false); q.send(); return q.responseText; };
      function Shim(u, o) { if (o && o.type === 'module' && /^blob:/.test(String(u))) { try { u = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(read(u)); } catch (_) {} } return new Real(u, o); } Shim.prototype = Real.prototype; self.Worker = Shim; return () => { if (self.Worker === Shim) self.Worker = Real; };
    }
    const cfgKey = id => [id, ws().nctx, ws().gpu].join('|'); let wlKey = '', wlOld = false;
    async function _loadWllama(id) {
      const want = pickGguf(id); if (wl && wlKey === cfgKey(want.id)) return wl;
      st.wllama = 'loading library'; st.errors.wllama = ''; refresh();
      try {
        let mod, kept = null; try { mod = await loadLib('wllama', (/^https?:\/\//.test(ws().engine || '') ? [ws().engine] : []).concat(LA_WLLAMA_URLS), /* settings.engine: your own copy of …/@wllama/wllama@<version>/esm/index.min.js */ m => !!(m.Wllama || (m.default && m.default.Wllama))); } catch (e) { kept = await keptEngine(); if (!kept) throw e; mod = kept.mod; libs.wllama = mod; libs.wllamaKept = kept; st.loadedUrl.wllama = kept.from; st.failed.wllama = []; }
        kept = libs.wllamaKept || null; const from = st.loadedUrl.wllama; const ver = +((from.match(/@wllama\/wllama@(\d+)/) || [])[1] || 3);
        const W = mod.Wllama || mod.default.Wllama; const base = from.replace(/\/esm\/index(\.min)?\.js$|\/\+esm$/, '');
        const wasm = base + '/esm/wasm/wllama.wasm', compat = base.replace(/wllama@(.*)$/, 'wllama-compat@$1') + '/wasm/wllama.wasm';
        /* wllama 3+ wants pathConfig { default: <wasm url> }; 2.x has one file per thread mode */
        const cfg = ver >= 3 ? { default: kept ? kept.wasm : wasm } : { 'single-thread/wllama.wasm': base + '/esm/single-thread/wllama.wasm', 'multi-thread/wllama.wasm': base + '/esm/multi-thread/wllama.wasm' };
        const threads = self.crossOriginIsolated ? Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1)) : 1;
        /* downloads are kept by the engine in the browser's private file system; where a page has none (file://, some WebKit contexts) keep them in IndexedDB */
        const gg = G(); let cm; if (gg && mod.CacheManager && !(await gg.opfs())) { const F = gg.files, k = x => 'dl:' + x; cm = new mod.CacheManager([{ isSupported: () => true, read: x => F.get(k(x)), write: async (x, st2) => F.put(k(x), await new Response(st2).blob()), getSize: x => F.size(k(x)), list: async () => { const o = []; for (const x of await F.keys()) if (x.startsWith('dl:')) o.push({ key: x.slice(3), size: await F.size(x) }); return o; }, delete: x => F.del(k(x)) }]); }
        const make = () => { const i = new W(cfg, Object.assign({ suppressNativeLog: true }, cm ? { cacheManager: cm } : {})); if (ver >= 4 && i.setCompat && needCompat()) try { i.setCompat({ wasm: kept ? kept.compat || compat : compat }); } catch (_) {} return i; };
        if (wl) { try { await wl.exit(); } catch (_) {} wl = null; wlModel = ''; wlKey = ''; }
        const own = want.own; const ctxLen = Math.max(512, Math.min(+ws().nctx || 4096, own && own.ctx ? own.ctx : 1e9)); const files = own ? await G().open(own.id) : null;
        const go = async gpu => {
          const undo = localFileWorkers(); const inst = make(); const lo = { n_ctx: ctxLen, n_threads: threads }; if (!gpu || ver < 4) lo.n_gpu_layers = 0; if (ver >= 4) lo.n_parallel = 1;
          lo.progressCallback = ({ loaded, total }) => { st.progress.wllama = total ? Math.round(loaded * 100 / total) : 0; st.wllama = 'downloading ' + st.progress.wllama + '%'; refresh(); };
          try { if (files) { st.wllama = 'loading the model'; refresh(); await inst.loadModel(files, lo); } else { st.wllama = 'downloading 0%'; refresh(); if (typeof inst.loadModelFromHF === 'function' && want.repo) await inst.loadModelFromHF({ repo: want.repo, file: want.file }, lo); else await inst.loadModelFromUrl(want.url, lo); } return inst; }
          catch (e) { try { await inst.exit(); } catch (_) {} throw e; } finally { undo(); }
        };
        const gpu = ws().gpu !== 'off' && ver >= 4 && !needCompat() && !!navigator.gpu && !!(await withT(navigator.gpu.requestAdapter().catch(() => null), 1500, null));
        let inst; try { inst = await go(gpu); st.gpu = gpu; } catch (e) { if (!gpu) throw e; ctx.log('warn', 'wllama on the GPU failed (' + e.message + '), using the processor'); inst = await go(false); st.gpu = false; }
        wl = inst; wlModel = want.id; wlKey = cfgKey(want.id); wlOld = ver < 3; st.ctx = ctxLen; st.threads = threads; st.wllama = 'ready'; refresh();
        if (!kept && ver >= 4) setTimeout(() => keepEngine(Object.assign({ js: from, wasm }, needCompat() ? { compat } : {})), 1500);
        return wl;
      } catch (e) { st.wllama = 'error'; st.errors.wllama = String(e.message || e); refresh(); throw new Error('wllama: ' + st.errors.wllama.replace(/^wllama: /, '')); }
    }
    /* tools on a phone-sized model: only when it has a tool template and something faster than one processor thread to read the tool list */
    const toolsOn = g => { const t = ws().tools; if (t === 'on') return true; if (t === 'off') return false; return !!(g.own && g.own.tools && g.own.size > 6e8 && (st.gpu || (st.threads || 1) > 1)); };
    /* a tiny model follows one short instruction far better than an agent prompt with no tools behind it */
    const CHAT = 'You are a helpful assistant running privately on the user\'s own device. Answer clearly and briefly in plain text. You cannot open files, browse or run tools.';
    function fitChat(ms, room) { const head = ms[0] && ms[0].role === 'system' ? ms.shift() : null; let n = head ? head.content.length : 0; const out = []; for (let i = ms.length - 1; i >= 0; i--) { const m = ms[i]; if (n + m.content.length > room) { if (!out.length) out.unshift(Object.assign({}, m, { content: m.content.slice(-Math.max(400, room - n)) })); break; } n += m.content.length; out.unshift(m); } while (out.length > 1 && out[0].role !== 'user') out.shift(); return head ? [head].concat(out) : out; }
    const oaiMsgs = messages => messages.map(m => { const o = { role: m.role, content: txt(m.content) }; if (m.tool_calls) o.tool_calls = m.tool_calls.map(t => ({ id: t.id, type: 'function', function: { name: t.function.name, arguments: t.function.arguments } })); if (m.tool_call_id) o.tool_call_id = m.tool_call_id; return o; });
    const wlModels = () => allGguf().map(g => g.id);
    const wlProv = {
      id: 'wllama', label: 'On-device GGUF (wllama, works on iPhone without WebGPU)', route: 'local', private: true, order: 86, models: LA_GGUF.map(g => g.id), keyless: true,
      available: () => typeof WebAssembly === 'object',
      contextTokens: () => { const g = pickGguf(ws().gguf); return Math.min(+ws().nctx || 4096, g.own && g.own.ctx ? g.own.ctx : 1e9); },
      async stream({ messages, tools, model, signal, onDelta, temperature }) {
        const g = pickGguf(model); const w = await loadWllama(g.id); if (signal && signal.aborted) throw abortErr(); const t0 = performance.now(); const max = ws().maxTokens;
        if (wlOld) { /* wllama 2.x */
          const d = differ(onDelta); const r = await w.createChatCompletion(simpleMsgs(messages), { nPredict: max, sampling: { temp: 0.7, top_p: 0.9 }, abortSignal: signal, onNewToken: (tok, piece, cur, o) => { if (signal && signal.aborted && o && o.abortSignal) o.abortSignal(); if (typeof cur === 'string') d.push(cur); } });
          if (r && typeof r[Symbol.asyncIterator] === 'function') { for await (const ch of r) { if (signal && signal.aborted) break; d.push(ch && (ch.currentText != null ? ch.currentText : ch.piece || '')); } } else if (typeof r === 'string' && !d.text) d.push(r);
          if (signal && signal.aborted) throw abortErr(); return { content: d.text, reasoning: '', toolCalls: [], usage: null };
        }
        const withTools = tools && tools.length && toolsOn(g); let msgs;
        if (withTools) msgs = oaiMsgs(messages); else { msgs = simpleMsgs(messages); if (msgs[0] && msgs[0].role === 'system') msgs[0].content = CHAT; else msgs.unshift({ role: 'system', content: CHAT }); msgs = fitChat(msgs, Math.max(1200, ((st.ctx || 4096) - Math.min(max, (st.ctx || 4096) / 3)) * 3)); }
        const req = { messages: msgs, stream: true, max_tokens: max, temperature: temperature != null ? temperature : 0.7, top_p: 0.9, abortSignal: signal };
        if (withTools) { req.tools = tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })); req.tool_choice = 'auto'; }
        let text = '', think = '', usage = null, tim = null, fin = ''; const calls = [];
        try {
          const it = await w.createChatCompletion(req);
          for await (const c of it) { /* no early break: the engine's own abort ends the loop, and breaking first would leave its rejection unhandled */
            if (c.usage) usage = c.usage; if (c.timings) tim = c.timings; const ch = c.choices && c.choices[0]; if (!ch) continue; const d = ch.delta || {}; if (ch.finish_reason) fin = ch.finish_reason;
            if (d.reasoning_content) { think += d.reasoning_content; onDelta && onDelta({ reasoning: d.reasoning_content }); } if (d.content) { text += d.content; onDelta && onDelta({ content: d.content }); }
            for (const tc of d.tool_calls || []) { const i = tc.index || 0; const x = calls[i] || (calls[i] = { id: tc.id || DS.util.uid('call'), name: '', args: '' }); if (tc.id) x.id = tc.id; if (tc.function) { if (tc.function.name) { x.name += tc.function.name; onDelta && onDelta({ toolDelta: { name: x.name } }); } if (tc.function.arguments) x.args += tc.function.arguments; } }
          }
        } catch (e) { if (signal && signal.aborted) throw abortErr(); throw new Error('wllama: ' + String(e && e.message || e).slice(0, 400)); }
        if (signal && signal.aborted) throw abortErr();
        const out = usage && usage.completion_tokens; const tps = tim && tim.predicted_per_second || (out ? out / ((performance.now() - t0) / 1000) : 0); if (tps) { st.speed = Math.round(tps * 10) / 10; refresh(); }
        return { content: text, reasoning: think, toolCalls: calls.filter(x => x && x.name).map(x => ({ id: x.id, name: x.name, args: DS.safeJSON(x.args || '{}'), raw: x.args || '{}' })), usage, finish: fin, resolvedModel: g.own ? g.own.name : g.id };
      }
    };
    ctx.provider(wlProv); const syncModels = () => { wlProv.models = wlModels(); refresh(); }; ctx.on('gguf:change', syncModels); ctx.on('gguf:progress', refresh); setTimeout(syncModels, 0);

    /* ---------- provider 3: Transformers.js text-generation ---------- */
    async function _loadTjs() {
      const id = ws().tjs; if (tjsGen && tjsModel === id) return tjsGen;
      st.tjs = 'loading library'; st.errors.tjs = ''; refresh();
      try {
        const T = await loadLib('tjs', LA_TJS_URLS, m => typeof m.pipeline === 'function');
        if (tjsGen) { try { await tjsGen.dispose(); } catch (_) {} tjsGen = null; tjsModel = ''; }
        const files = {};
        const pc = p => { if (p && p.file && p.total) { files[p.file] = [p.loaded || 0, p.total]; const a = Object.values(files).reduce((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0]); st.progress.tjs = Math.round(a[0] * 100 / a[1]); st.tjs = 'downloading ' + st.progress.tjs + '%'; refresh(); } };
        try { if (!navigator.gpu) throw new Error('no WebGPU'); tjsGen = await T.pipeline('text-generation', id, { device: 'webgpu', dtype: 'q4', progress_callback: pc }); }
        catch (e1) { ctx.log('info', 'Transformers.js webgpu unavailable (' + (e1 && e1.message) + ') — using wasm'); tjsGen = await T.pipeline('text-generation', id, { device: 'wasm', dtype: 'q4', progress_callback: pc }); }
        tjsModel = id; st.tjs = 'ready'; refresh(); return tjsGen;
      } catch (e) { st.tjs = 'error'; st.errors.tjs = String(e.message || e); refresh(); throw new Error('Transformers.js: ' + st.errors.tjs); }
    }
    ctx.provider({
      id: 'tjs_local', label: 'Transformers.js text-generation (small models)', route: 'local', private: true, order: 87, models: LA_TJS_MODELS.map(m => m.id), keyless: true,
      available: () => typeof WebAssembly === 'object',
      async stream({ messages, signal, onDelta }) {
        const gen = await loadTjs(); const T = libs.tjs; let acc = '';
        const streamer = T.TextStreamer ? new T.TextStreamer(gen.tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: t => { if (signal && signal.aborted) return; if (t) { acc += t; onDelta && onDelta({ content: t }); } } }) : undefined;
        /* Stop must actually stop the WASM/WebGPU generation, not just hide it */
        const sc = T.InterruptableStoppingCriteria ? new T.InterruptableStoppingCriteria() : null; const onAbort = () => { try { sc && sc.interrupt(); } catch (_) {} };
        if (signal) { if (signal.aborted) throw abortErr(); signal.addEventListener('abort', onAbort, { once: true }); }
        let out; try { out = await gen(simpleMsgs(messages), Object.assign({ max_new_tokens: ws().maxTokens, do_sample: false, streamer }, sc ? { stopping_criteria: sc } : {})); }
        finally { if (signal) signal.removeEventListener('abort', onAbort); }
        if (signal && signal.aborted) throw abortErr();
        if (!acc) { const g = out && out[0] && out[0].generated_text; acc = Array.isArray(g) ? txt((g[g.length - 1] || {}).content) : txt(g); if (acc) onDelta && onDelta({ content: acc }); }
        return { content: acc, reasoning: '', toolCalls: [], usage: null };
      }
    });

    /* ---------- unload / cache ---------- */
    async function unload(which) {
      if (!which || which === 'wllama') { if (wl) { try { await wl.exit(); } catch (_) {} } wl = null; wlModel = ''; wlKey = ''; st.wllama = 'idle'; }
      if (!which || which === 'tjs') { if (tjsGen) { try { await tjsGen.dispose(); } catch (_) {} } tjsGen = null; tjsModel = ''; st.tjs = 'idle'; }
      refresh();
    }
    async function cacheInfo() {
      const out = { caches: [], opfs: [] };
      try { if (typeof caches !== 'undefined') out.caches = (await caches.keys()).filter(k => /transformers|wllama|webllm|onnx|gguf/i.test(k)); } catch (_) {}
      try { if (navigator.storage && navigator.storage.getDirectory) { const root = await navigator.storage.getDirectory(); for await (const name of root.keys()) out.opfs.push(name); } } catch (_) {}
      return out;
    }
    async function clearCache() {
      await unload(); const info = await cacheInfo(); let n = 0; try { const F = G().files; for (const k of await F.keys()) if (k.startsWith('dl:')) { await F.del(k); n++; } } catch (_) {}
      for (const k of info.caches) { try { if (await caches.delete(k)) n++; } catch (_) {} }
      try { const root = await navigator.storage.getDirectory(); for (const name of info.opfs) { if (/cache|wllama|gguf/i.test(name) && name !== 'forge-gguf') { try { await root.removeEntry(name, { recursive: true }); n++; } catch (_) {} } } } catch (_) {}
      return n;
    }

    /* ---------- UI: panel used by view + settings + sheet ---------- */
    ctx.effect(() => { const s = document.createElement('style'); s.textContent =
      '.la-v .vscroll{padding:12px 16px 40px}.la-card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:12px;margin-bottom:12px}' +
      '.la-card h4{margin:0 0 8px;font-size:14px}.la-t{width:100%;border-collapse:collapse;font-size:13px}.la-t td{padding:7px 4px;border-top:1px solid var(--line);vertical-align:top}.la-t td:first-child{color:var(--text-2);width:46%}' +
      '.la-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;align-items:center}.la-row .btn{min-height:40px}.la-bar{height:6px;background:var(--bg-2);border-radius:3px;overflow:hidden;margin-top:6px}.la-bar i{display:block;height:100%;background:var(--accent);width:0}' +
      '.la-own{display:flex;gap:10px;align-items:center;border-top:1px solid var(--line);padding:10px 0;margin-top:8px}.la-own+.la-own{margin-top:0}.la-oi{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.la-oi b{font-size:14px;overflow-wrap:anywhere}.la-oi span{font-size:12px;color:var(--text-2)}.la-oi .la-warn{color:var(--warn,var(--accent))}.la-oa{display:flex;gap:4px;align-items:center}html .la-own .btn.sm,html .la-row .btn.sm,html .la-link .btn.sm{min-height:40px}.la-oa .icon-btn{width:40px;height:40px}' +
      '.la-pick{cursor:pointer;display:inline-flex;align-items:center}.la-over{outline:2px dashed var(--accent);outline-offset:-4px}.la-link{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.la-link[hidden]{display:none}.la-link .inp{flex:1 1 200px;min-width:0;min-height:42px;font-size:16px}.la-files{flex-basis:100%;font-size:13px;color:var(--text-2)}.la-f{display:flex;justify-content:space-between;gap:10px;width:100%;min-height:42px;align-items:center;text-align:left;border-top:1px solid var(--line);padding:6px 2px;color:var(--text)}.la-f span{overflow-wrap:anywhere}.la-f i{font-style:normal;color:var(--text-2);white-space:nowrap}' +
      '.la-opt{margin-top:10px}.la-opt summary{min-height:40px;display:flex;align-items:center;cursor:pointer;font-size:13px;color:var(--text-2)}.la-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.la-g label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-2)}' +
      '.la-err{color:var(--danger);font-size:12px;word-break:break-word;margin-top:6px}.la-v .sel{max-width:100%;min-height:40px}'; document.head.appendChild(s); return () => s.remove(); });
    DS.icons.chip = DS.icons.chip || '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>';
    const cap = (r, k) => '<tr><td>' + k[0] + '</td><td>' + k[1] + '</td></tr>';
    function capRows(r) {
      return [['WebGPU', yes(r.webgpu) + (r.webgpu ? (r.webgpuAdapter ? ' adapter' : ' no adapter') : '')], ['WASM / SIMD', yes(r.wasm) + ' / ' + yes(r.wasmSimd)],
        ['SharedArrayBuffer', yes(r.sharedArrayBuffer) + (r.sharedArrayBuffer ? '' : ' <span class="xs muted">single-thread</span>')], ['Prompt API', esc(r.languageModel + (r.languageModelAvailability ? ' · ' + r.languageModelAvailability : '')) + ' <span class="xs muted">desktop Chrome 148+</span>'],
        ['Storage', r.storage ? DS.fmtBytes(r.storage.usage) + ' / ' + DS.fmtBytes(r.storage.quota) : 'unknown'], ['Page', esc(r.protocol) + (r.secure ? ' secure' : '')], ['Best here', '<b>' + esc(r.recommend) + '</b>']].map(k => cap(r, k)).join('');
    }
    const provRow = (pid, key, title, sub) => '<div class="la-card" data-p="' + pid + '"><h4>' + title + '</h4><div class="xs muted">' + sub + '</div>' +
      '<div class="la-row"><span class="chip xs" data-s="' + key + '"></span></div><div class="la-bar"><i data-b="' + key + '"></i></div><div class="la-err" data-e="' + key + '"></div><div class="la-row" data-ctl="' + key + '"></div></div>';
    function useGguf(id) { setWs({ gguf: id }); const M = ctx.service('forge.models'); if (M && M.select) M.select('wllama', id); else { Object.assign(DS.store.settings(), { provider: 'wllama', forceSim: false }); DS.store.save(); } DS.bus.emit('status:refresh'); }
    function mountPanel(el) {
      el.innerHTML = '<div class="la-first"></div><div class="la-card"><h4>This device</h4><table class="la-t" data-cap><tr><td>checking…</td><td></td></tr></table><div class="la-row"><button class="btn sm" data-a="recheck">Re-check</button></div></div>' +
        provRow('chrome_ai', 'chrome', 'Chrome built-in AI · Gemini Nano', 'Prompt API, desktop Chrome only. Text-only (no tools). Model downloaded and managed by Chrome.') +
        '<div class="la-card" data-p="wllama"><h4>Your model files · .gguf</h4><div class="xs muted">Add a model from this device and chat with it privately. It stays in this browser, works with no connection after the first use, and runs on iPhone too. Under 1 GB is a good size for a phone.</div><div data-own></div>' +
          '<div class="la-row"><label class="btn sm pri la-pick" tabindex="0" role="button">Add a .gguf file<input type="file" multiple data-gg hidden></label><button class="btn sm" data-a="gg-link">Add from a link or Hugging Face</button></div>' +
          '<form class="la-link" hidden><input class="inp" data-gl placeholder="owner/model-name or https://….gguf" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Hugging Face repo or link to a .gguf file"><button class="btn sm pri" type="submit">Find</button><div class="la-files"></div></form>' +
          '<div class="la-row"><span class="chip xs" data-s="wllama"></span><span class="xs muted" data-run></span></div><div class="la-bar"><i data-b="wllama"></i></div><div class="la-err" data-e="wllama"></div><div class="la-row" data-ctl="wllama"></div>' +
          '<details class="la-opt"><summary>How it runs</summary><div class="la-g"><label>Memory (tokens)<select class="sel" data-w="nctx"><option>2048</option><option>4096</option><option>8192</option><option>16384</option><option>32768</option></select></label><label>Longest answer<select class="sel" data-w="maxTokens"><option>256</option><option>512</option><option>1024</option><option>2048</option><option>4096</option></select></label>' +
          '<label>Graphics chip<select class="sel" data-w="gpu"><option value="auto">Use it when it works</option><option value="off">Processor only</option></select></label><label>Tools<select class="sel" data-w="tools"><option value="auto">When the model can handle them</option><option value="on">Always</option><option value="off">Chat only</option></select></label></div></details></div>' +
        provRow('tjs_local', 'tjs', 'Transformers.js · small instruct models', 'WebGPU when present, else WASM. Text-only. Model ids <b>unverified</b>.') +
        '<div class="la-card"><h4>Cache</h4><div class="sm" data-cache>…</div><div class="la-row"><button class="btn sm" data-a="unload">Unload all</button><button class="btn sm danger" data-a="clear">Clear model cache</button></div></div>';
      el.querySelector('.la-first').replaceWith(el.querySelector('[data-p=wllama]')); /* your own files first */
      const ctl = el.querySelector('[data-ctl=wllama]'), ctl2 = el.querySelector('[data-ctl=tjs]'), ctl0 = el.querySelector('[data-ctl=chrome]');
      ctl0.innerHTML = '<button class="btn sm pri" data-use="chrome_ai">Use for chat</button>';
      ctl.innerHTML = '<select class="sel" data-m="gguf" aria-label="GGUF model"></select><button class="btn sm" data-a="load-wllama">Load</button><button class="btn sm" data-a="unload-wllama">Unload</button><button class="btn sm pri" data-use="wllama">Use for chat</button>';
      ctl2.innerHTML = '<select class="sel" data-m="tjs">' + LA_TJS_MODELS.map(g => '<option value="' + g.id + '">' + esc(g.label) + '</option>').join('') + '</select><button class="btn sm" data-a="load-tjs">Load</button><button class="btn sm" data-a="unload-tjs">Unload</button><button class="btn sm pri" data-use="tjs_local">Use for chat</button>';
      const own = el.querySelector('[data-own]'), form = el.querySelector('.la-link'), filesEl = el.querySelector('.la-files'); let ownSig = '';
      const paintOwn = () => {
        const g = G(); if (!g) return; const b = g.busy(), l = g.list(); const sig = JSON.stringify([l.map(m => m.id), ws().gguf, wlModel, b && b.label, DS.store.settings().provider]);
        if (sig !== ownSig) { ownSig = sig;
          own.innerHTML = l.map(m => { const warn = g.fits(m); const on = DS.store.settings().provider === 'wllama' && ws().gguf === m.id; return '<div class="la-own"><div class="la-oi"><b>' + esc(m.name) + '</b><span>' + esc([DS.fmtBytes(m.size), m.quant, m.params, m.ctx ? 'remembers ' + (m.ctx >= 1000 ? Math.round(m.ctx / 1024) + 'k' : m.ctx) + ' tokens' : '', m.tools ? 'knows tools' : '', m.chat ? '' : 'no chat template'].filter(Boolean).join(' · ')) + '</span>' + (warn || m.session ? '<span class="la-warn">' + esc(m.session ? 'This browser could not keep the file: it is gone when the page closes.' : warn) + '</span>' : '') + '</div><div class="la-oa"><button class="btn sm' + (on ? '' : ' pri') + '" data-gu="' + esc(m.id) + '">' + (on ? 'In use' : 'Use') + '</button><button class="icon-btn" data-gd="' + esc(m.id) + '" aria-label="Delete ' + esc(m.name) + '">' + (DS.icons.trash || '✕') + '</button></div></div>'; }).join('') +
            (b ? '<div class="la-own la-busy"><div class="la-oi"><b>Adding ' + esc(b.label) + '</b><span data-gp></span><div class="la-bar"><i></i></div></div><button class="btn sm" data-a="gg-cancel">Cancel</button></div>' : '');
          const sel = el.querySelector('[data-m=gguf]'); sel.innerHTML = (l.length ? '<optgroup label="Yours">' : '') + allGguf().map((x, i) => (l.length && i === l.length ? '</optgroup><optgroup label="Download">' : '') + '<option value="' + esc(x.id) + '">' + esc(x.label) + '</option>').join('') + (l.length ? '</optgroup>' : ''); sel.value = pickGguf(ws().gguf).id;
        }
        if (b) { const p = own.querySelector('[data-gp]'); if (p) { p.textContent = b.pct ? b.pct + '%' : b.got ? DS.fmtBytes(b.got) : 'checking the file'; own.querySelector('.la-busy i').style.width = (b.pct || 2) + '%'; } }
        const run = el.querySelector('[data-run]'); run.textContent = wlModel ? [st.gpu ? 'on the graphics chip' : (st.threads || 1) > 1 ? st.threads + ' threads' : 'one processor thread', st.speed ? st.speed + ' tokens a second' : ''].filter(Boolean).join(' · ') : '';
      };
      el.querySelectorAll('[data-w]').forEach(x => { const v = String(ws()[x.dataset.w]); if (![...x.options].some(o => o.value === v)) x.add(new Option(v, v)); x.value = v; x.onchange = () => { setWs({ [x.dataset.w]: /^(nctx|maxTokens)$/.test(x.dataset.w) ? +x.value : x.value }); }; });
      const addFiles = async fl => { const g = G(); if (!g || !fl.length) return; st.errors.wllama = ''; try { const m = await g.add(fl); useGguf(m.id); ctx.toast(m.name + ' is ready. Chat now uses it.', 'ok', 4000); } catch (e) { if (e.name === 'AbortError') ctx.toast('Cancelled', 'info'); else { st.errors.wllama = e.message; ctx.toast(e.message, 'err', 6000); } } ownSig = ''; paint(); recheck(); };
      const pickEl = el.querySelector('[data-gg]'); pickEl.onchange = () => { const fl = [...pickEl.files]; pickEl.value = ''; addFiles(fl); }; el.querySelector('.la-pick').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickEl.click(); } };
      const drop = el.querySelector('[data-p=wllama]'); drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('la-over'); }); drop.addEventListener('dragleave', () => drop.classList.remove('la-over')); drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('la-over'); addFiles([...e.dataTransfer.files]); });
      const fetchUrl = async (url, name) => { const g = G(); try { const m = await g.addUrl(url, name); useGguf(m.id); filesEl.innerHTML = ''; form.hidden = true; ctx.toast(m.name + ' is ready. Chat now uses it.', 'ok', 4000); } catch (e) { if (e.name === 'AbortError') ctx.toast('Cancelled', 'info'); else filesEl.innerHTML = '<div class="la-err">' + esc(e.message) + '</div>'; } ownSig = ''; paint(); recheck(); };
      form.onsubmit = async e => { e.preventDefault(); const v = form.querySelector('[data-gl]').value.trim(); if (!v) return; const g = G(); if (/\.gguf(\?|$)/i.test(v)) { filesEl.textContent = ''; return fetchUrl(v); }
        filesEl.textContent = 'Looking…'; try { const fl = await g.repo(v); filesEl.innerHTML = fl.length ? '' : 'That repo has no single-file .gguf models.'; fl.slice(0, 30).forEach(f => { const b = document.createElement('button'); b.type = 'button'; b.className = 'la-f'; b.innerHTML = '<span></span><i></i>'; b.firstChild.textContent = f.file; b.lastChild.textContent = f.size ? DS.fmtBytes(f.size) : ''; b.onclick = () => fetchUrl(f.url, f.file); filesEl.appendChild(b); }); } catch (er) { filesEl.innerHTML = '<div class="la-err">' + esc(er.message) + '</div>'; } };
      el.querySelector('[data-m=tjs]').value = ws().tjs;
      const paint = () => { paintOwn();
        const S = { chrome: hasLM() ? st.chrome : 'API not present', wllama: wlModel ? 'loaded · ' + wlModel : st.wllama, tjs: tjsModel ? 'loaded · ' + tjsModel : st.tjs };
        for (const k of ['chrome', 'wllama', 'tjs']) {
          const c = el.querySelector('[data-s=' + k + ']'); if (!c) continue; c.textContent = S[k]; c.className = 'chip xs ' + (/ready|loaded/.test(S[k]) ? 'ok' : /error|not present/.test(S[k]) ? 'err' : /download|loading/.test(S[k]) ? 'acc' : '');
          el.querySelector('[data-b=' + k + ']').style.width = (/download/.test(S[k]) ? st.progress[k] || 0 : /ready|loaded/.test(S[k]) ? 100 : 0) + '%';
          const er = String(st.errors[k] || ''), ix = er.indexOf(' Tried: '), ee = el.querySelector('[data-e=' + k + ']');
          ee.innerHTML = ix < 0 ? esc(er.slice(0, 300)) : esc(er.slice(0, ix)) + '<details><summary class="xs">' + er.slice(ix + 8).split(' | ').length + ' CDN candidates failed</summary><div class="xs mono">' + er.slice(ix + 8).split(' | ').map(esc).join('<br>') + '</div></details>';
        }
      };
      const recheck = async () => { const r = await check(); const t = el.querySelector('[data-cap]'); if (t) t.innerHTML = capRows(r); const ci = await cacheInfo(); const c = el.querySelector('[data-cache]'); if (c) c.innerHTML = 'Cache Storage: ' + (ci.caches.length ? ci.caches.map(esc).join(', ') : 'none') + '<br>OPFS entries: ' + (ci.opfs.length ? ci.opfs.map(esc).join(', ') : 'none'); paint(); };
      const onChange = e => { const s = e.target.closest('[data-m]'); if (s) setWs(s.dataset.m === 'gguf' ? { gguf: s.value } : { tjs: s.value }); };
      const onClick = async e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.gu) { useGguf(b.dataset.gu); ctx.toast('Chat now uses ' + (pickGguf(b.dataset.gu).own || {}).name, 'ok'); return; }
        if (b.dataset.gd) { const g = G(), m = g.list().find(x => x.id === b.dataset.gd); if (m && await DS.ui.confirm('Delete ' + m.name + ' (' + DS.fmtBytes(m.size) + ') from this browser?', 'Delete')) { if (wlModel === m.id) await unload('wllama'); await g.remove(m.id); if (ws().gguf === m.id) setWs({ gguf: LA_GGUF[0].id }); ownSig = ''; paint(); recheck(); } return; }
        if (b.closest('.la-link')) return;
        if (b.dataset.use) { const M = ctx.service('forge.models'); if (M && M.select) M.select(b.dataset.use, ''); else { DS.store.settings().provider = b.dataset.use; DS.store.settings().forceSim = false; DS.store.save && DS.store.save(); } DS.bus.emit('status:refresh'); ctx.toast('Chat now uses ' + b.dataset.use + (b.dataset.use === 'wllama' ? '.' : ' (falls back to Sim if unavailable).'), 'ok'); return; }
        const a = b.dataset.a; b.disabled = true;
        try {
          if (a === 'recheck') await recheck(); else if (a === 'gg-link') { form.hidden = !form.hidden; if (!form.hidden) form.querySelector('input').focus(); } else if (a === 'gg-cancel') G().cancel();
          else if (a === 'load-wllama') await loadWllama().then(() => ctx.toast('wllama model ready', 'ok'));
          else if (a === 'load-tjs') await loadTjs().then(() => ctx.toast('Transformers.js model ready', 'ok'));
          else if (a === 'unload-wllama') await unload('wllama'); else if (a === 'unload-tjs') await unload('tjs'); else if (a === 'unload') await unload();
          else if (a === 'clear') { if (await DS.ui.confirm('Delete downloaded on-device model files from this browser?', 'Clear')) { const n = await clearCache(); ctx.toast('Cleared ' + n + ' cache entr' + (n === 1 ? 'y' : 'ies'), 'ok'); await recheck(); } }
        } catch (er) { ctx.toast(String(er.message || er).split(' Tried: ')[0].slice(0, 140), 'err', 5000); }
        finally { b.disabled = false; paint(); }
      };
      el.addEventListener('click', onClick); el.addEventListener('change', onChange);
      refreshers.add(paint); paint(); recheck();
      return () => refreshers.delete(paint);
    }
    ctx.view({ id: 'localai', title: 'Local AI', icon: 'chip', order: 78, mount(el) {
      el.classList.add('la-v'); el.innerHTML = '<div class="vhead"><h2>Local AI</h2><span class="chip xs">on-device · keyless</span></div><div class="vscroll"></div>';
      return mountPanel(el.querySelector('.vscroll'));
    } });
    ctx.settings({ id: 'localai', title: 'Local AI (on-device)', render(el) {
      el.innerHTML = '<div class="sm muted">Keyless models running in this browser: your own .gguf files and small downloads (wllama), Chrome built-in AI, Transformers.js.</div><div class="la-row"><button class="btn sm pri" data-open>Open Local AI</button><label class="sm">Max tokens <input class="inp" style="width:90px" type="number" min="32" max="4096" data-mt value="' + ws().maxTokens + '"></label></div>';
      el.querySelector('[data-open]').onclick = () => DS.shell.show('localai');
      el.querySelector('[data-mt]').onchange = e => setWs({ maxTokens: Math.max(32, Math.min(4096, +e.target.value || 512)) });
    } });
    ctx.command({ name: 'gguf', args: '[link or owner/repo]', desc: 'Add your own .gguf model file and chat with it on this device', async run(a, c) { DS.shell.show('localai'); const v = String(a || '').trim(); if (v) setTimeout(() => { const f = document.querySelector('.la-link'); if (f) { f.hidden = false; f.querySelector('input').value = v; f.requestSubmit(); } }, 60); } });
    ctx.command({ name: 'local', args: '[check]', desc: 'On-device AI: capability check / open Local AI', async run(a, c) { if (/check/i.test(a || '')) c.reply(table(await check())); else DS.shell.show('localai'); } });

    /* ---------- tool + Sim intent + suggest ---------- */
    ctx.tool({ name: 'localai_check', description: 'Check which on-device (keyless, local) AI runtimes this browser supports: WebGPU, WASM SIMD, threads, Chrome Prompt API, storage quota; returns the best local provider.', gate: 'none', label: 'Local AI check',
      parameters: { type: 'object', properties: {}, required: [] },
      async run() { return await check(); },
      summarize: (a, r) => r && r.recommend ? 'best: ' + r.recommend : 'checked',
      inline(part, el) { const r = part.result; if (!r || el._done) return; el._done = 1; el.innerHTML = '<table class="la-t">' + capRows(r) + '</table><div class="la-row"><button class="btn sm pri">Open Local AI</button></div>'; el.querySelector('button').onclick = () => DS.shell.show('localai'); } });
    ctx.intent({ id: 'localai', order: 50, match: t => /\b(run (ai|a model|models?|llm) (on|locally on) (this|my) (device|phone|computer|browser)|on-device (ai|model|llm)|local ai|offline (ai|model|llm)|gemini nano|wllama)\b/i.test(t),
      script: () => [
        { say: 'Checking what this device can run locally…', tool: { name: 'localai_check', args: {} } },
        { final: rs => { const r = rs[0] || {}; return (r.recommend ? table(r) : 'Capability check failed.') + '\n\nOpen **Local AI** (`/local`) to download a model and pick it for chat. On-device models are keyless and private but small and **text-only** (no tools); WebLLM (WebGPU) is also available from the GPU lab.'; } }
      ] });
    ctx.tool({ name: 'localai_models', description: 'List the .gguf language models the user added to this browser (name, size, quantization, context length, tool support) and which one is in use.', gate: 'none', label: 'My model files', parameters: { type: 'object', properties: {}, required: [] },
      async run() { return { inUse: DS.store.settings().provider === 'wllama' ? pickGguf(ws().gguf).id : null, models: mine().map(m => ({ id: m.id, name: m.name, size: DS.fmtBytes(m.size), quant: m.quant, arch: m.arch, context: m.ctx, tools: m.tools, kept: !m.session })) }; }, summarize: (a, r) => r ? r.models.length + ' model file' + (r.models.length === 1 ? '' : 's') : '' });
    ctx.intent({ id: 'gguf', order: 49, match: t => /\b(gguf|(add|upload|import|load|use) (my |a |an )?(own )?(local )?(model|llm) file)\b/i.test(t), script: () => [
      { say: 'Looking at the model files in this browser…', tool: { name: 'localai_models', args: {} } },
      { final: rs => { const r = rs[0] || {}; const l = r.models || []; return (l.length ? 'You have ' + l.length + ' model file' + (l.length === 1 ? '' : 's') + ' here:\n\n' + l.map(m => '- **' + m.name + '** ' + [m.size, m.quant, m.tools ? 'knows tools' : ''].filter(Boolean).join(', ') + (m.id === r.inUse ? ' (in use)' : '')).join('\n') : 'No model file added yet.') + '\n\nType `/gguf` to add one from this device, a link or a Hugging Face repo. Files under 1 GB suit a phone best.'; } } ] });
    ctx.suggest({ id: 'gguf-sug', emoji: '📦', title: 'Chat with my own model file', sub: 'Add a small .gguf, private and offline', prompt: 'Load my own .gguf model file' });
    ctx.suggest({ id: 'localai-sug', emoji: '📱', title: 'Run AI on this device', sub: 'Keyless, private — check WebGPU / WASM / Gemini Nano', prompt: 'Run AI on this device' });
    ctx.provide('forge.localai', { check, open: () => DS.shell.show('localai'), unload, clearCache, cacheInfo, state: () => JSON.parse(JSON.stringify(st)), load: k => k === 'tjs' ? loadTjs() : loadWllama(k), use: useGguf, provider: wlProv });
    return () => { unload().catch(() => {}); };
  }
});
