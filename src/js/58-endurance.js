/* ═══════════════════════════ ENDURANCE — long tasks that finish ═══════════════════════════
   Free and small models fail long tasks in four ways: the quota runs out, the connection drops half-way through an
   answer, the conversation outgrows the model, or the model walks in circles. DS.endure recognises each one and gives
   the agent loop (60-agent.js) something better to do than stop:
   · quota / rate limit → wait for the soonest free slot with a visible countdown, then go on from the same step
   · dropped stream      → keep the text that arrived and ask for the rest (the router moves to the next model)
   · too long            → learn the model's real limit from the error, shorten old tool output, try again
   · repeating itself    → say so once, then stop
   Nothing here hides a failure: every wait and retry is drawn in the thread.                                           */
DS.endure = {
  /* → {status, retryAfter, net, quota, tooLong, retry, msg} */
  classify(e) {
    const msg = String((e && e.message) || e || ''); const body = String((e && e.body) || ''); const all = msg + ' ' + body; let c = null;
    try { const R = DS.service('forge.router'); if (R && R.classify) c = Object.assign({}, R.classify(e)); } catch (_) {}
    if (!c) { const m = msg.match(/\b(?:HTTP|API|status(?: code)?)[\s:]*(\d{3})\b/i) || msg.match(/\((\d{3})\)/); const st = (e && e.status) || (m && +m[1]) || null; const net = /network|cors|failed to fetch|load failed|timed? ?out|could not reach/i.test(msg); c = { status: st, net, retryAfter: e && e.retryAfter != null ? +e.retryAfter : null, quota: st === 429, retry: st === 429 || st >= 500 || net, msg }; }
    c.tooLong = e && e.status === 413 || /context.?length|context window|maximum context|too many tokens|prompt is too long|input is too long|request too large|reduce the length|exceeds? the (model|maximum|context|available)|token limit/i.test(all) && !/per day|TPD|requests per/i.test(all);
    if (e && (e.freeFallbackExhausted || e.routerTried)) { c.quota = true; c.retry = true; }
    if (c.status === 401 || c.status === 402 || c.status === 403) { if (!(e && (e.freeFallbackExhausted || e.routerTried))) { c.quota = false; c.retry = false; } }
    return c;
  },
  /* ---------- how much a model can take, in characters ---------- */
  DEFAULT: 140000, _cat: new Map(),
  key: (provider, model) => (provider && provider.id || provider || '?') + '|' + (model || ''),
  learned() { const m = Store.state.meta; return m.ctxLimits || (m.ctxLimits = {}); },
  limit(provider, model) {
    const k = this.key(provider, model); const L = this.learned()[k]; if (L && L.ts > now() - 14 * 864e5) return L.chars;
    if (this._cat.has(k)) return this._cat.get(k); let out = this.DEFAULT;
    try { const t = provider && provider.contextTokens && +provider.contextTokens(model); if (t > 500) return Math.max(3500, Math.min(this.DEFAULT, Math.floor(t * 0.72 * 3.4))); } catch (_) {}
    try { const C = DS.service('forge.providers.core'); const sp = C && C.spec(provider.id); const m = sp && (sp.models || []).find(x => x.id === model); if (m && +m.context > 1000) out = Math.max(9000, Math.min(this.DEFAULT, Math.floor(m.context * 0.72 * 3.4))); } catch (_) {}
    this._cat.set(k, out); setTimeout(() => this._cat.delete(k), 60000); return out;
  },
  learn(provider, model, e, sent) {
    const all = String((e && e.message) || '') + ' ' + String((e && e.body) || ''); const num = s => +String(s).replace(/[,_]/g, '');
    const m = all.match(/maximum context length (?:is|of) ([\d,]+)/i) || all.match(/context (?:length|window)(?: size)?(?: is| of|:)? ?([\d,]{4,})/i) || all.match(/\blimit:? ?([\d,]{3,})/i) || all.match(/([\d,]{4,}) tokens? (?:limit|maximum|max)/i) || all.match(/max(?:imum)?(?: of)? ([\d,]{4,}) tokens/i);
    const n = m ? num(m[1]) : 0; let chars = n > 500 ? Math.floor((n - Math.min(1500, n * 0.2)) * 3.1) : Math.floor(sent * 0.5);
    if (chars >= sent) chars = Math.floor(sent * 0.6); chars = Math.max(6000, chars);
    this.learned()[this.key(provider, model)] = { chars, ts: now() }; Store.save(); DS.kernel.log('info', 'endure', this.key(provider, model) + ' takes about ' + Math.round(chars / 1000) + 'k characters' + (n ? ' (limit ' + n + ' tokens)' : '')); return chars;
  },
  /* shorten a request to fit: old tool output first, then old tool arguments, then old turns. The newest exchange is kept whole. */
  size: ms => ms.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content || '').length) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0) + (m.reasoning_content ? m.reasoning_content.length : 0), 0),
  fit(messages, limit) {
    let total = this.size(messages); if (total <= limit) return { messages, cut: 0 };
    const out = messages.map(m => m); const before = total; let keep = 6;
    const short = (s, n) => s.length > n + 60 ? s.slice(0, Math.ceil(n * 0.7)) + '\n…[' + (s.length - n) + ' characters of old output removed to fit this model]…\n' + s.slice(-Math.floor(n * 0.3)) : s;
    for (const size of [1200, 300]) {
      const last = Math.max(1, out.length - keep);
      for (let i = 1; i < last && total > limit; i++) { const m = out[i]; if (m.role !== 'tool' || typeof m.content !== 'string') continue; const c = short(m.content, size); total -= m.content.length - c.length; out[i] = Object.assign({}, m, { content: c }); }
      for (let i = 1; i < last && total > limit; i++) { const m = out[i]; if (!m.tool_calls) continue; let saved = 0;
        const tcs = m.tool_calls.map(tc => { const a = tc.function && tc.function.arguments; if (!a || a.length < 600) return tc; let o = DS.safeJSON(a); if (!o || o.__parseError) return tc; o = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? short(v, size) : v])); const s = JSON.stringify(o); saved += a.length - s.length; return Object.assign({}, tc, { function: Object.assign({}, tc.function, { arguments: s }) }); });
        if (saved > 0) { total -= saved; out[i] = Object.assign({}, m, { tool_calls: tcs }); } }
      keep = 3;
    }
    /* whole old turns (never splitting an assistant call from its tool replies) */
    while (total > limit) { const firstUser = out.findIndex((m, i) => i > 1 && m.role === 'user' && !/^\[(FORGE|TOOL_RESULT)/.test(typeof m.content === 'string' ? m.content : '')); if (firstUser < 0) break; total -= this.size(out.slice(1, firstUser)); out.splice(1, firstUser - 1); }
    if (total > limit) for (let i = out.length - 1; i > 0 && total > limit; i--) { const m = out[i]; if (typeof m.content !== 'string' || m.content.length < 3000) continue; const c = short(m.content, Math.max(1500, Math.floor(m.content.length * limit / total * 0.8))); total -= m.content.length - c.length; out[i] = Object.assign({}, m, { content: c }); }
    return { messages: out, cut: before - total };
  },
  /* small models: the everyday tools with short descriptions, instead of everything */
  LEAN: ['fs_list', 'fs_read', 'fs_write', 'fs_edit', 'fs_search', 'app_create', 'update_plan', 'web_search', 'web_fetch', 'run_js', 'ask_user', 'tool_help'],
  leanTools(defs, recent) { const keep = new Set(this.LEAN.concat(recent || [])); return defs.filter(d => keep.has(d.name)).map(d => Object.assign({}, d, { description: String(d.description || '').split(/(?<=\.)\s/)[0].slice(0, 140) })); },
  /* ---------- walking in circles ---------- */
  sig: (name, args, result) => name + '|' + DS.hash(JSON.stringify(args || {})) + '|' + DS.hash(typeof result === 'string' ? result : JSON.stringify(result === undefined ? null : result)),
  /* ---------- waiting ---------- */
  maxWaitMs: () => Math.max(0, +(Store.settings().endureHours ?? 12)) * 3600e3,
  on: () => Store.settings().endure !== false,
  marathon: () => !!(Store.state.toggles && Store.state.toggles.marathon),
  /* a run that cannot go on right now: draw it, save it, wait for the clock, “Try now” or Stop */
  async wait(thread, msg, rec, ms, reason, kind, offer) {
    const part = { type: 'wait', kind, reason: String(reason || '').slice(0, 240), from: now(), until: now() + ms, done: 0, offer: offer || undefined }; msg.parts.push(part);
    thread.paused = { until: part.until, reason: part.reason, kind, msg: msg.id }; Store.save(); DS.bus.emit('msg:update', { thread, msg }); DS.bus.emit('run:wait', { thread, msg, part });
    try {
      await new Promise((res, rej) => {
        const sig = rec.ac.signal; const bye = () => { clearTimeout(tm); rec.wake = null; rej(Object.assign(new Error('aborted'), { name: 'AbortError' })); }; if (sig.aborted) return bye();
        const go = () => { clearTimeout(tm); sig.removeEventListener('abort', bye); rec.wake = null; res(); }; const tm = setTimeout(go, Math.min(ms, 2147483000)); rec.wake = go; sig.addEventListener('abort', bye, { once: true });
      });
    } finally { part.done = now(); if (kind === 'drop') { const i = msg.parts.indexOf(part); if (i >= 0) msg.parts.splice(i, 1); } delete thread.paused; Store.save(); DS.bus.emit('msg:update', { thread, msg }); }
  },
  wake(thread) { const r = DS.agent.active.get(thread.id); if (r && r.wake) { try { const R = DS.service('forge.router'); R && R.clearCooldowns && R.clearCooldowns(); } catch (_) {} r.wake(); return true; } return false; }
};
