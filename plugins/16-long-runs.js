/* forge.longruns — what a long task needs from the device: the screen stays awake while it works (a sleeping phone stops the page),
   the tab shows that it is working, and a notification says when it is finished or needs you. */
DS.plugin({
  name: 'forge.longruns', title: 'Awake and notify', version: '1.0.0', tags: ['workflow', 'mobile'],
  description: 'Keeps the screen awake during long tasks and tells you when a task is done or waits for your approval.',
  apply(ctx) {
    const cfg = () => Object.assign({ awake: true, notify: false, after: 20 }, ctx.data.get('cfg', {})); const set = p => ctx.data.set('cfg', Object.assign(cfg(), p));
    const running = new Map(); let lock = null, asking = false, title0 = '';
    const canLock = () => !!(navigator.wakeLock && navigator.wakeLock.request); const canNote = () => typeof Notification === 'function' && window.isSecureContext !== false;
    const long = t => DS.endure.marathon() || (running.has(t) && Date.now() - running.get(t) > 8000);
    async function sync() {
      const want = cfg().awake && canLock() && !document.hidden && [...running.keys()].some(long); if (want === !!lock || asking) return;
      if (!want) { const l = lock; lock = null; try { await l.release(); } catch (_) {} return; }
      asking = true; try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch (e) { ctx.log('info', 'screen lock not available: ' + e.message); } finally { asking = false; }
    }
    const paint = () => { const n = running.size; const need = DS.guard._openClose; if (!document.hidden && !n) { if (title0) document.title = title0; title0 = ''; return; } if (!title0) title0 = document.title.replace(/^[●✓!] /, '') || 'Forge'; document.title = (need ? '! ' : n ? '● ' : '✓ ') + title0; };
    function note(t, body, tag) { if (!cfg().notify || !document.hidden || !canNote() || Notification.permission !== 'granted') return; try { const n = new Notification(t, { body: String(body || '').slice(0, 160), tag: 'forge-' + tag, icon: (document.querySelector('link[rel="icon"]') || {}).href }); n.onclick = () => { window.focus(); n.close(); }; } catch (e) { navigator.serviceWorker && navigator.serviceWorker.ready.then(r => r.showNotification(t, { body: String(body || '').slice(0, 160), tag: 'forge-' + tag })).catch(() => {}); } }
    ctx.on('run:start', ({ thread }) => { if (thread.hidden) return; running.set(thread, Date.now()); paint(); sync(); });
    ctx.on('run:end', ({ thread, msg }) => { if (!running.has(thread)) return; const ms = Date.now() - running.get(thread); running.delete(thread); paint(); sync(); if (ms > cfg().after * 1000 && msg && !(msg.meta && msg.meta.aborted)) { const txt = (msg.parts || []).filter(p => p.type === 'text').map(p => p.text).pop(); note(msg.meta && msg.meta.error ? 'Stopped with an error' : 'Done: ' + thread.title, msg.meta && msg.meta.error || txt, thread.id); } });
    ctx.on('approval:open', r => { paint(); note('Forge needs your OK', (r.tool || '') + (r.detail && (r.detail.cmd || r.detail.path) ? ': ' + (r.detail.cmd || r.detail.path) : ''), 'ok'); }); ctx.on('approval:result', () => setTimeout(paint, 50));
    ctx.effect(() => { const v = () => { paint(); sync(); }; document.addEventListener('visibilitychange', v); return () => { document.removeEventListener('visibilitychange', v); if (lock) lock.release().catch(() => {}); if (title0) document.title = title0; }; }); ctx.setInterval(sync, 4000);
    ctx.settings({ id: 'longruns', title: 'While it works', render(el) {
      const c = cfg(); const row = (t, d, on, fn, off) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'li'; b.style.cssText = 'width:100%;text-align:left'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(!!on)); b.disabled = !!off; b.innerHTML = '<div class="info"><div class="nm"></div><div class="ds"></div></div><span class="sw' + (on ? ' on' : '') + '"></span>'; b.querySelector('.nm').textContent = t; b.querySelector('.ds').textContent = d; b.onclick = fn; el.appendChild(b); }; el.innerHTML = '';
      const again = () => this.render(el);
      row('Keep the screen awake', canLock() ? 'During long tasks. A phone that goes to sleep pauses the page.' : 'This browser cannot do it. Set the phone’s auto-lock to a longer time instead.', c.awake && canLock(), () => { set({ awake: !c.awake }); again(); sync(); }, !canLock());
      row('Notify me', canNote() ? (Notification.permission === 'denied' ? 'Blocked in the browser’s settings for this page.' : 'When a task is done or needs your OK while Forge is in the background.') : 'Needs the deployed copy, added to the Home Screen on an iPhone.', c.notify && canNote() && Notification.permission === 'granted', async () => { if (!c.notify && Notification.permission !== 'granted') { const p = await Notification.requestPermission(); if (p !== 'granted') { ctx.toast('The browser did not allow notifications', 'warn'); return again(); } } set({ notify: !c.notify }); again(); }, !canNote());
    } });
    ctx.intent({ id: 'longruns', order: 51, match: t => /\b(keep (the |my )?(screen|phone) (on|awake)|(notify|tell|alert) me when (it'?s |you'?re |the (task|run) is )?(done|finished|ready))\b/i.test(t), script: () => [{ final: () => 'The screen ' + (canLock() ? (cfg().awake ? 'stays awake during long tasks.' : 'may sleep during long tasks; you can change that.') : 'cannot be kept awake by this browser.') + ' Notifications are ' + (cfg().notify ? 'on' : 'off') + '. Both are in **Settings › While it works**.' }] });
    ctx.suggest({ id: 'longruns-sug', emoji: '🔔', title: 'Tell me when it is done', sub: 'Keep the screen awake, notify when finished', run: () => DS.shell.show('settings') });
    ctx.provide('forge.longruns', { cfg, set, locked: () => !!lock });
  }
});
