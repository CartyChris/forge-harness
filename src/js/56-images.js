/* ═══════════════════════════ PICTURES in the chat ═══════════════════════════
   A picture is scaled down, stored beside the state (key img:<id>, so saving the chat never rewrites it) and referenced from the message as
   {type:'image', id, name, w, h, thumb}. Messages keep plain text content all the way through routers and experts; only the
   provider that really sends a request turns the reference into an image part, and only for a model that can see. */
DS.images = {
  MAX: 1568, _mem: new Map(),
  is: f => /^image\/(png|jpe?g|webp|gif|heic|heif|avif|bmp|svg\+xml)$/.test((f && f.type) || ''),
  async add(file, name) {
    const src = URL.createObjectURL(file); let im;
    try { im = new Image(); im.src = src; await im.decode(); } catch (_) { URL.revokeObjectURL(src); throw new Error((name || file.name || 'This picture') + ' could not be opened by this browser.'); }
    const w0 = im.naturalWidth || 512, h0 = im.naturalHeight || 512; const draw = (max, type, q) => { const k = Math.min(1, max / Math.max(w0, h0)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k)); const g = c.getContext('2d'); if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); return { url: c.toDataURL(type, q), w: c.width, h: c.height }; };
    try {
      let a = draw(this.MAX, 'image/png'); if (a.url.length > 700000) a = draw(this.MAX, 'image/jpeg', 0.86); const t = draw(240, 'image/jpeg', 0.72);
      const att = { type: 'image', id: uid('img'), name: name || file.name || 'picture', w: a.w, h: a.h, thumb: t.url }; await this.put(att.id, a.url); return att;
    } finally { URL.revokeObjectURL(src); }
  },
  async put(id, url) { this._mem.set(id, url); while (this._mem.size > 12) this._mem.delete(this._mem.keys().next().value); try { await Store.backend.set('img:' + id, url); const m = Store.state.meta; (m.images || (m.images = [])).push(id); Store.save(); } catch (e) { DS.kernel.log('warn', 'images', 'kept only until the page closes: ' + e.message); } },
  async url(att) { if (!att) return ''; if (typeof att.url === 'string') return att.url; if (this._mem.has(att.id)) return this._mem.get(att.id); try { const u = await Store.backend.get('img:' + att.id); if (u) this._mem.set(att.id, u); return u || ''; } catch (_) { return ''; } },
  /* messages that carry .images → what a chat-completions API takes. see=false: say so in words instead */
  async apply(messages, see) {
    const out = []; let left = 8; /* the newest pictures win */
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]; if (!m || !m.images) { out.unshift(m); continue; } const { images, ...r } = m; const text = typeof r.content === 'string' ? r.content : ''; const parts = []; let miss = 0;
      for (const a of images.slice().reverse()) { const u = see && left > 0 ? await this.url(a) : ''; if (u) { left--; parts.unshift({ type: 'image_url', image_url: { url: u } }); } else miss++; }
      const note = miss ? '\n\n[FORGE] The user attached ' + miss + ' picture' + (miss > 1 ? 's' : '') + ' (' + images.map(a => a.name).join(', ').slice(0, 200) + ') ' + (see ? 'earlier; not included again.' : 'but this model cannot see pictures. Say so in one sentence if the answer depends on it.') : '';
      out.unshift(parts.length ? Object.assign(r, { content: [{ type: 'text', text: text + note || 'See the picture.' }].concat(parts) }) : Object.assign(r, { content: text + note }));
    }
    return out;
  },
  refused: e => !!e && [400, 404, 415, 422, 500, 501].includes(e.status) && /image|vision|multi-?modal|modalit|content.{0,40}(must be|should be|expected).{0,20}string|unknown variant|invalid type: sequence/i.test(String(e.body || '') + ' ' + String(e.message || '')),
  /* delete stored pictures no message points to any more */
  async gc() {
    const m = Store.state.meta; if (!m.images || !m.images.length || !Store.backend) return 0; const text = JSON.stringify([Store.state.threads, Store.state.pluginDataBag]); const dead = m.images.filter(id => !text.includes(id)); const pend = new Set((DS.threadView.ctx || []).filter(c => c.image).map(c => c.image.id)); let n = 0;
    for (const id of dead) { if (pend.has(id)) continue; try { await Store.backend.del('img:' + id); n++; } catch (_) {} m.images = m.images.filter(x => x !== id); } if (n) Store.save(); return n;
  },
  async open(att) { const u = await this.url(att) || att.thumb; const n = el('div', { style: 'text-align:center' }); const im = new Image(); im.src = u; im.alt = att.name; im.style.cssText = 'max-width:100%;max-height:72vh;border-radius:10px'; n.appendChild(im); ui.sheet({ title: att.name, node: n, full: false }); }
};
