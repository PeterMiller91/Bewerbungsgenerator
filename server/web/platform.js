// Verbindet die App mit dem eigenen Server: Konto, Speicher, Claude. Stellt dieselbe Schnittstelle bereit wie die Claude-Fassung.
{
  const pending = new Set(); let leaving = false;
  const api = async (method, path, data, signal) => {
    let r; const p = fetch('/api/' + path, { method, signal, headers: data ? { 'Content-Type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined });
    if (method !== 'GET') { pending.add(p); p.finally(() => pending.delete(p)).catch(() => {}); }
    try { r = await p; const j = await r.json(); if (r.status === 401 && !leaving) { leaving = true; location.replace('/login'); } if (j.code === '2fa' && !leaving) { leaving = true; location.replace('/login?2fa'); } if (!r.ok || j.error) throw Object.assign(Error(j.error || 'Das hat nicht geklappt.'), { code: r.status === 401 ? 'session' : j.code }); return j; }
    catch (e) { if (signal?.aborted) throw { code: 'cancelled' }; if (e instanceof TypeError || e instanceof SyntaxError) throw Object.assign(Error('Der Server ist nicht erreichbar. Prüfe deine Internetverbindung.'), { code: 'offline' }); throw e; }
  };
  const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
  // Große Fotos vor dem Senden verkleinern, das reicht zum Lesen.
  async function shrink(blob) { const b = await createImageBitmap(blob), k = Math.min(1, 2000 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); return { type: 'image/jpeg', data: await b64(await new Promise(r => c.toBlob(r, 'image/jpeg', .9))) }; }
  const me = api('GET', 'me'), last = p => p.split('/').pop();
  const caps = {
    user: { id: async () => (await me).id },
    db: { collection: () => ({ get: async () => ({ docs: (await api('GET', 'docs')).docs.map(d => ({ id: d.id, data: () => d.data })) }) }), doc: p => ({ set: v => api('PUT', 'docs/' + last(p), v), delete: () => api('DELETE', 'docs/' + last(p)) }) },
    sample: { limits: async () => ({ webSearch: true, images: true, left: (await api('GET', 'me')).left }), json: async (prompt, o = {}) => (await api('POST', 'ai', { prompt, web: !!o.webSearch, images: await Promise.all((o.images || []).map(shrink)) }, o.signal)).data },
    downloads: { save: async ({ filename, data }) => { const u = URL.createObjectURL(data); Object.assign(document.createElement('a'), { href: u, download: filename }).click(); setTimeout(() => URL.revokeObjectURL(u), 10000); } }
  };
  window.claude = { server: true, use: async n => caps[n] ?? null };
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  /* Kontomenü */
  const top = document.querySelector('.top'), nav = top.querySelector('div'), btn = Object.assign(document.createElement('button'), { type: 'button', className: 'ghost', textContent: 'Konto' }); nav.append(btn);
  const d = document.createElement('dialog'); d.id = 'konto'; d.setAttribute('aria-labelledby', 'kTitle');
  d.innerHTML = `<div class="dhead"><h2 id="kTitle">Konto</h2><button type="button" id="kClose" class="quiet">Schließen</button></div>
    <p><b id="kName"></b><br><span id="kMail"></span></p><p id="kUse" class="hint"></p><p id="kMsg" class="err" role="status"></p>
    <section><button type="button" id="kOut" class="blue">Abmelden</button><button type="button" id="kOthers" class="quiet">Auf allen anderen Geräten abmelden</button></section>
    <form id="kPw"><h3>Passwort ändern</h3><input type="text" autocomplete="username" hidden><label>Aktuelles Passwort<input name="old" type="password" autocomplete="current-password" maxlength="200" required></label><label>Neues Passwort<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></label><p class="hint">Mindestens 12 Zeichen. Danach bist du auf allen anderen Geräten abgemeldet.</p><button>Passwort ändern</button></form>
    <form id="kTwo"><h3>Anmeldung in zwei Schritten (2FA)</h3><p id="kTwoText" class="hint"></p><button type="button" id="kTwoOn" class="blue">2FA einrichten</button>
      <div id="kTwoBox" hidden><label>Aktuelles Passwort<input name="old" type="password" autocomplete="current-password" maxlength="200" required></label><label>Code aus der App<input name="code" autocomplete="one-time-code" maxlength="40" required></label><span class="two"><button name="do" value="codes">Neue Ersatzcodes</button><button name="do" value="off" id="kTwoOff" class="red">2FA ausschalten</button></span><pre id="kCodes" hidden></pre></div></form>
    <form id="kKey"><h3>API-Zugang</h3><p class="hint">Damit greifen andere Programme auf deine Profile und Bewerbungen zu und nutzen dein Tageslimit. Gib einen Schlüssel nur Programmen, denen du vertraust. Ein neues Passwort ändert bestehende Schlüssel nicht, und sie gelten auch ohne 2FA-Code. Adresse: <b id="kUrl"></b></p><ul id="kKeys" class="keys"></ul>
      <label id="kNewBox" hidden>Neuer Schlüssel, wird nur jetzt angezeigt<input id="kNew" readonly></label>
      <label>Name des Programms<input name="name" maxlength="100" autocomplete="off" required></label><label>Aktuelles Passwort<input name="old" type="password" autocomplete="current-password" maxlength="200" required></label><button>Schlüssel erstellen</button></form>
    <form id="kDel"><h3>Konto löschen</h3><p class="hint">Löscht dein Profil, dein Foto und alle Bewerbungen endgültig. Lade vorher herunter, was du behalten willst.</p><label>Aktuelles Passwort<input name="old" type="password" autocomplete="current-password" maxlength="200" required></label><button class="red">Konto endgültig löschen</button></form>`;
  document.body.append(d); const $k = id => document.getElementById(id), msg = t => { $k('kMsg').textContent = t; $k('kMsg').scrollIntoView({ block: 'nearest' }); };
  const node = (t, p, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; }, day = t => new Date(t).toLocaleDateString('de-DE');
  async function drawKeys() {
    const { keys } = await api('GET', 'keys');
    $k('kKeys').replaceChildren(...keys.map(k => node('li', {}, node('span', {}, node('b', { textContent: k.name }), ` ${k.start}…, seit ${day(k.created)}, ${k.used ? 'zuletzt genutzt ' + day(k.used) : 'noch nie genutzt'}`),
      node('button', { type: 'button', className: 'quiet', textContent: 'Löschen', onclick: async () => { try { await api('DELETE', 'keys/' + k.id); await drawKeys(); $k('kNewBox').hidden = true; msg(`Der Schlüssel „${k.name}“ gilt nicht mehr.`); } catch (e) { msg(e.message); } } }))));
  }
  $k('kUrl').textContent = location.origin + '/api/v1'; d.addEventListener('close', () => { $k('kNew').value = ''; $k('kNewBox').hidden = true; $k('kCodes').textContent = ''; $k('kCodes').hidden = true; });
  function drawTwo(m) {
    $k('kTwoOn').hidden = m.twofa; $k('kTwoBox').hidden = !m.twofa; $k('kTwoOff').hidden = m.required;
    $k('kTwoText').textContent = m.twofa ? `Eingeschaltet. ${m.codes === 1 ? 'Ein Ersatzcode ist' : m.codes + ' Ersatzcodes sind'} noch übrig. Neue machen die alten ungültig.` : 'Zusätzlich zum Passwort braucht die Anmeldung dann einen Code von deinem Handy. So kommt niemand mit einem gestohlenen Passwort in dein Konto.';
  }
  $k('kTwoOn').onclick = async () => { $k('kTwoOn').disabled = true; await settle(); location.href = '/login?2fa'; };
  $k('kTwo').onsubmit = async e => {
    e.preventDefault(); const f = e.target.elements, what = e.submitter?.value || 'codes', all = $k('kTwo').querySelectorAll('button'); all.forEach(b => b.disabled = true); msg('');
    try {
      const r = await api('POST', '2fa/' + what, { old: f.old.value, code: f.code.value }); $k('kTwo').reset(); $k('kCodes').hidden = !r.codes; $k('kCodes').textContent = (r.codes || []).join('\n'); drawTwo(await api('GET', 'me'));
      msg(r.codes ? 'Neue Ersatzcodes erstellt. Speichere sie jetzt, später sind sie nicht mehr sichtbar.' : '2FA ist ausgeschaltet.'); if (r.codes) $k('kCodes').scrollIntoView({ block: 'center' });
    } catch (x) { msg(x.message); } finally { all.forEach(b => b.disabled = false); }
  };
  btn.onclick = async () => { d.showModal(); msg(''); drawKeys().catch(e => msg(e.message)); try { const m = await api('GET', 'me'); drawTwo(m); $k('kName').textContent = m.name; $k('kMail').textContent = m.email; $k('kPw').querySelector('[autocomplete=username]').value = m.email; $k('kUse').textContent = `Heute ${m.used} ${m.limit === null ? 'Claude-Anfragen genutzt, ohne Limit' : `von ${m.limit} Claude-Anfragen genutzt`}. Eine Bewerbung braucht drei.`; } catch (e) { msg(e.message); } };
  $k('kClose').onclick = () => d.close();
  // Letzte Eingaben werden verzögert gespeichert: erst abwarten, dann abmelden.
  const settle = async () => { await new Promise(r => setTimeout(r, 900)); await Promise.allSettled([...pending]); };
  const act = (el, f) => async e => { e.preventDefault(); const b = el.querySelector?.('button:not([type])') || el; b.disabled = true; msg(''); try { await f(e.target.elements); } catch (x) { msg(x.message); } finally { b.disabled = false; } };
  $k('kOut').onclick = act($k('kOut'), async () => { await settle(); await api('POST', 'logout', {}); leaving = true; location.replace('/login'); });
  $k('kOthers').onclick = act($k('kOthers'), async () => { await api('POST', 'logout-others', {}); msg('Alle anderen Geräte sind abgemeldet.'); });
  $k('kPw').onsubmit = act($k('kPw'), async f => { await api('POST', 'password', { old: f.old.value, password: f.password.value }); $k('kPw').reset(); msg('Dein Passwort ist geändert.'); });
  $k('kKey').onsubmit = act($k('kKey'), async f => { const { key } = await api('POST', 'keys', { name: f.name.value, old: f.old.value }); $k('kKey').reset(); $k('kNew').value = key; $k('kNewBox').hidden = false; await drawKeys(); $k('kNew').select(); msg('Schlüssel erstellt. Kopiere ihn jetzt, später ist er nicht mehr sichtbar.'); });
  $k('kDel').onsubmit = act($k('kDel'), async f => { const old = f.old.value; await settle(); await api('POST', 'delete-account', { old }); leaving = true; location.replace('/login'); });
  me.then(m => { if (m.admin) nav.append(Object.assign(document.createElement('a'), { href: '/admin', className: 'btn ghost', textContent: 'Benutzer' })); }).catch(() => {});
}
