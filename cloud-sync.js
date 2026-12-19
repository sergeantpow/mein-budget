/* Mein Budget 1.6 - private widget snapshot upload.
 * No keys in this file. Configuration is stored separately from budget backups.
 * Single writer: configure only the installed budget app on Jette's phone.
 * Offline changes persist locally; they are sent when the app can run online.
 */
(function () {
  'use strict';
  const CONFIG = 'mein-budget-cloud-config-v1';
  const QUEUE = 'mein-budget-cloud-queue-v1';
  const ACK = 'mein-budget-cloud-ack-v1';
  const REVISION = 'mein-budget-cloud-revision-v1';
  const $ = id => document.getElementById(id);
  const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  let settings = read(CONFIG), pending = read(QUEUE), ack = read(ACK);
  let timer = null, inFlight = false, startedAt = 0, failures = 0, blocked = false;
  let controller = null, generation = 0;
  let status = '', lastDay = localDay();
  const encode = value => String(value).replace(/[&<>"']/g,
    c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function localDay() {
    const d = new Date();
    return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  }
  function endpoint(value) {
    const url = new URL(String(value).trim());
    if (url.protocol !== 'https:' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.workers\.dev$/i.test(url.hostname) ||
        url.port || url.username || url.password || url.search || url.hash ||
        (url.pathname !== '/' && url.pathname !== '/v1/widget')) {
      throw Error('Bitte die HTTPS-Adresse deines Cloudflare-Workers eingeben (workers.dev, ohne Zus\u00e4tze).');
    }
    return url.origin;
  }
  function configured() {
    try { return settings && endpoint(settings.url) === settings.url &&
      /^[a-f0-9]{64}$/i.test(settings.writeToken || ''); } catch { return false; }
  }
  function enabled() { return configured() && settings.enabled === true; }
  function persist(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  function setStatus(message) { status = message; paintStatus(); }
  function shortTime(value) {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('de-DE', {
      day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
  }
  function paintStatus() {
    const element = $('cloud-status');
    if (!element) return;
    element.textContent = status || (!configured()
      ? 'Noch nicht eingerichtet. Es werden keine Daten hochgeladen.'
      : !enabled() ? 'Automatische Synchronisierung ausgeschaltet.'
      : pending ? 'Eine \u00c4nderung wartet auf die \u00dcbertragung.'
      : ack ? 'Online-Stand gespeichert: ' + shortTime(ack.storedAt) + '. Die Widget-Anzeige aktualisiert iOS.'
      : 'Bereit f\u00fcr die erste \u00dcbertragung.');
  }
  function capture(force) {
    if (!enabled()) return;
    try {
      const data = window.widgetSnapshot();
      const signature = JSON.stringify(data);
      if (!force && pending && pending.url === settings.url && pending.signature === signature) return;
      if (!force && !inFlight && !pending && ack && ack.url === settings.url && ack.signature === signature) return;
      let previous = Number(localStorage.getItem(REVISION)) || 0;
      const revision = Math.max(Date.now(), previous + 1);
      const payload = { version:1, ...data, updatedAt:new Date().toISOString(), revision };
      const next = { url: settings.url, signature, payload };
      persist(QUEUE, next);
      localStorage.setItem(REVISION, String(revision));
      pending = next;
      if (!blocked) setStatus(navigator.onLine === false
        ? 'Offline: \u00c4nderung lokal gespeichert. Sie wird beim n\u00e4chsten Online-\u00d6ffnen nachgesendet.'
        : '\u00c4nderung lokal gespeichert. Widget-Stand wird \u00fcbertragen.');
    } catch {
      setStatus('Der Widget-Stand konnte nicht vorbereitet werden. Budgetdaten bitte lokal sichern.');
    }
  }
  function schedule(delay = 0) {
    clearTimeout(timer);
    if (!enabled() || !pending || blocked || inFlight || navigator.onLine === false) return;
    // Workers KV allows at most one write/second to a key. Serialize uploads
    // and combine quick changes into the most recent snapshot.
    timer = setTimeout(flush, Math.max(delay, 1250 - (Date.now() - startedAt), 0));
  }
  function changed() { capture(false); schedule(); }
  async function flush() {
    clearTimeout(timer);
    if (!enabled() || !pending || inFlight || blocked) return;
    if (pending.url !== settings.url) { pending = null; localStorage.removeItem(QUEUE); return; }
    if (navigator.onLine === false) { paintStatus(); return; }
    const wait = 1250 - (Date.now() - startedAt);
    if (wait > 0) { schedule(wait); return; }
    const job = pending, myGeneration = generation;
    inFlight = true; startedAt = Date.now();
    controller = new AbortController();
    const myController = controller;
    const timeout = setTimeout(() => myController.abort(), 9000);
    setStatus('Widget-Stand wird verschl\u00fcsselt zu Cloudflare \u00fcbertragen \u2026');
    try {
      const response = await fetch(job.url + '/v1/widget', {
        method:'PUT', mode:'cors', credentials:'omit', cache:'no-store', redirect:'error',
        headers:{'Content-Type':'application/json','Authorization':'Bearer ' + settings.writeToken},
        body:JSON.stringify(job.payload), signal:myController.signal, keepalive:true,
      });
      if (myGeneration !== generation) return;
      if (!response.ok) {
        blocked = [400,401,403,413,415].includes(response.status);
        const messages = {
          400:'Der Widget-Stand wurde abgewiesen. Bitte die App-Dateien und den Worker auf Version 1.6 bringen.',
          401:'Schreibschl\u00fcssel nicht akzeptiert. WRITE_TOKEN und den Schl\u00fcssel in dieser App vergleichen.',
          403:'Diese App-Adresse ist im Worker nicht zugelassen. ALLOWED_ORIGIN pr\u00fcfen.',
          413:'Der Widget-Stand ist zu gro\u00df.',
          415:'Das Datenformat wurde abgewiesen.',
          429:'Cloudflare-Limit erreicht. Der lokale Stand bleibt erhalten.',
          503:'Cloudflare noch nicht vollst\u00e4ndig eingerichtet oder vor\u00fcbergehend nicht verf\u00fcgbar.',
        };
        throw Error(messages[response.status] || 'Cloudflare antwortet mit Fehler ' + response.status + '.');
      }
      const result = await response.json();
      if (result.ok !== true || result.revision !== job.payload.revision ||
          !Number.isFinite(Date.parse(result.storedAt))) throw Error('Unerwartete Antwort des Workers.');
      ack = { url:job.url, signature:job.signature, revision:job.payload.revision, storedAt:result.storedAt };
      persist(ACK, ack);
      if (pending && pending.payload.revision === job.payload.revision) {
        pending = null; localStorage.removeItem(QUEUE);
      }
      failures = 0;
      setStatus(pending ? 'Weitere \u00c4nderung wartet auf die \u00dcbertragung.'
        : 'Online-Stand gespeichert: ' + shortTime(result.storedAt) + '. Die Widget-Anzeige aktualisiert iOS.');
    } catch (exception) {
      if (myGeneration !== generation) return;
      failures++;
      const known = exception instanceof Error && !['TypeError','AbortError'].includes(exception.name);
      setStatus((known ? exception.message : 'Verbindung derzeit nicht m\u00f6glich.') +
        ' Die \u00c4nderung bleibt lokal gespeichert.' + (blocked ? '' : ' Automatischer Neuversuch folgt bei ge\u00f6ffneter App.'));
    } finally {
      clearTimeout(timeout); controller = null; inFlight = false;
      if (myGeneration === generation && pending && enabled() && !blocked) {
        schedule(failures ? Math.min(300000, 5000 * Math.pow(3, Math.min(failures - 1, 4))) : 0);
      } else if (myGeneration !== generation) schedule();
    }
  }
  function renderPanel() {
    const panel = $('cloud-widget-panel');
    if (!panel) return;
    panel.innerHTML = `<h2>Homescreen-Widget</h2><section class="mark-panel">
      <p>Cloud-Synchronisierung ohne App-Wechsel. \u00dcbertragen wird nur der aktuelle Widget-Stand, nicht deine Ausgabenliste oder Notizen.</p>
      <form id="cloud-form" autocomplete="off">
        <label>Cloudflare-Worker-Adresse<input id="cloud-url" type="url" inputmode="url" autocapitalize="none" spellcheck="false" required value="${encode(settings?.url || '')}" placeholder="https://mein-budget-sync.dein-name.workers.dev"></label>
        <label>Schreibschl\u00fcssel (WRITE_TOKEN)<input id="cloud-token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${configured() ? 'Gespeichert; leer lassen, um ihn beizubehalten' : '64 Zeichen aus der lokalen Einrichtung'}"></label>
        <label class="check"><input type="checkbox" id="cloud-enabled" ${!configured() || enabled() ? 'checked' : ''}> Automatisch synchronisieren</label>
        <button class="wide" type="submit">Verbindung speichern</button>
      </form>
      <p id="cloud-status" role="status" aria-live="polite"></p>
      <button id="cloud-send" class="wide secondary" type="button">Jetzt online abgleichen</button>
      <button id="cloud-disconnect" class="secondary" type="button">Verbindung entfernen</button>
      <p><small>Nur auf Jettes iPhone einrichten. Ohne Internet bleibt das Widget beim letzten Stand. iOS entscheidet, wann es diesen neu abruft. Die Schl\u00fcssel sind nicht im Budget-Backup enthalten.</small></p>
    </section>`;
    paintStatus();
    $('cloud-form').onsubmit = event => {
      event.preventDefault();
      try {
        const url = endpoint($('cloud-url').value);
        const typed = $('cloud-token').value.trim();
        const token = typed || (settings?.url === url ? settings?.writeToken : '');
        if (!/^[a-f0-9]{64}$/i.test(token || '')) throw Error('Bitte den 64-stelligen WRITE_TOKEN eintragen.');
        const next = {url, writeToken:token, enabled:$('cloud-enabled').checked};
        persist(CONFIG, next);
        generation++; if (controller) controller.abort(); clearTimeout(timer);
        settings = next; pending = null; ack = null;
        localStorage.removeItem(QUEUE); localStorage.removeItem(ACK);
        failures = 0; blocked = false; status = '';
        // Disable the old foreground Scriptable hand-off, also after a rollback.
        localStorage.setItem('budget-widget-auto', '0');
        renderPanel(); capture(true); schedule();
      } catch (exception) { setStatus(exception.message); }
    };
    $('cloud-send').onclick = () => {
      if (!enabled()) { setStatus('Zuerst die Verbindung speichern und automatische Synchronisierung aktivieren.'); return; }
      blocked = false; failures = 0; capture(true); schedule();
    };
    $('cloud-disconnect').onclick = () => {
      if (!confirm('Verbindung auf diesem Ger\u00e4t entfernen? Der zuletzt gespeicherte Online-Stand bleibt bei Cloudflare. Zum vollst\u00e4ndigen L\u00f6schen dort den KV-Eintrag widget:current entfernen.')) return;
      generation++; if (controller) controller.abort(); clearTimeout(timer);
      [CONFIG, QUEUE, ACK].forEach(key => localStorage.removeItem(key));
      settings = null; pending = null; ack = null; blocked = false; status = '';
      renderPanel();
    };
  }
  window.BudgetCloud = { changed, renderPanel };
  // Configuration must never be embedded in the public app or budget export.
  try { localStorage.setItem('budget-widget-auto', '0'); } catch {}
  renderPanel(); changed();
  window.addEventListener('online', () => { changed(); schedule(); });
  window.addEventListener('pageshow', () => { changed(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { changed(); } else if (pending) { flush(); }
  });
  // Catch a new budget period while the app stays open overnight. There is no
  // claim of iOS background execution when the PWA is closed or suspended.
  setInterval(() => {
    if (document.hidden) return;
    const day = localDay();
    if (day !== lastDay) { lastDay = day; changed(); }
  }, 60000);
})();
