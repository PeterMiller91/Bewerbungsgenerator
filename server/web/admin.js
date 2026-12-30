const $ = id => document.getElementById(id);
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const api = async (method, path, data) => {
  const r = await fetch('/api/admin/' + path, { method, headers: data ? { 'Content-Type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined }), j = await r.json().catch(() => ({}));
  if (r.status === 401) location.replace('/login'); if (j.code === '2fa') location.replace('/login?2fa'); if (!r.ok) throw Error(j.error || 'Das hat nicht geklappt.'); return j;
};
const say = t => { $('msg').textContent = t; $('msg').hidden = !t; };
const day = t => new Date(t).toLocaleDateString('de-DE'), time = t => new Date(t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const sure = (title, text, yes) => new Promise(ok => { $('askT').textContent = title; $('askP').textContent = text; $('askYes').textContent = yes; const d = $('ask'); let v = false; $('askYes').onclick = () => { v = true; d.close(); }; $('askNo').onclick = () => d.close(); d.onclose = () => ok(v); d.showModal(); });
const showLink = (name, link) => { $('linkFor').textContent = `Link für ${name}: damit legt die Person ihr Passwort fest`; $('linkUrl').value = link; $('linkbox').hidden = false; $('linkbox').scrollIntoView({ block: 'center' }); };
async function act(f, done) { say(''); try { await f(); await load(); if (done) say(done); } catch (e) { say(e instanceof TypeError ? 'Der Server ist nicht erreichbar.' : e.message); scrollTo(0, 0); } }

// Zahlenfeld mit „unbegrenzt“. null steht für unbegrenzt.
function limit(before, value, fallback, change = () => {}) {
  const n = el('input', { type: 'number', min: 0, max: 100000, required: true, value: value ?? fallback, disabled: value === null, ariaLabel: before.replace(/:$/, '') }), c = el('input', { type: 'checkbox', checked: value === null });
  n.onchange = () => { if (n.reportValidity()) change(n.valueAsNumber); }; c.onchange = () => { n.disabled = c.checked; change(c.checked ? null : n.valueAsNumber); };
  return { box: el('div', { className: 'pair' }, before, n, el('label', {}, c, 'unbegrenzt')), get: () => c.checked ? null : n.valueAsNumber };
}
let lims;
function row(u, me, std) {
  const own = u.id === me, wait = u.status === 'pending', off = u.status === 'blocked', path = 'users/' + u.id, set = (d, t) => act(() => api('PATCH', path, d), t);
  const b = (t, f, c = '') => el('button', { type: 'button', textContent: t, className: c, onclick: f });
  const tag = wait ? ['wartet', 'wait'] : off ? ['gesperrt', 'off'] : !u.ready ? ['Passwort fehlt', ''] : null;
  const make = () => act(async () => showLink(u.name, (await api('POST', path + '/link', {})).link));
  const del = async () => { if (await sure(`${u.name} löschen?`, `Das Konto und ${u.apps === 1 ? 'eine Bewerbung' : u.apps + ' Bewerbungen'} werden endgültig gelöscht.`, 'Endgültig löschen')) act(() => api('DELETE', path), `${u.name} ist gelöscht.`); };
  return el('div', { className: 'u' },
    el('div', {}, el('b', {}, ...(tag ? [el('i', { className: 'tag ' + tag[1], textContent: tag[0] })] : []), ...(u.role === 'admin' ? [el('i', { className: 'tag', textContent: 'Admin' })] : []), ...(u.twofa ? [el('i', { className: 'tag', textContent: '2FA' })] : []), u.name + (own ? ' (du)' : '')), el('span', { textContent: u.email })),
    el('div', {}, el('span', { textContent: `Seit ${day(u.created)}, zuletzt da: ${u.login ? day(u.login) : 'noch nie'}` }), limit(`Heute ${u.used}, Tageslimit:`, u.limit, std ?? 40, v => set({ limit: v }, `Tageslimit für ${u.name} geändert.`)).box),
    el('div', { className: 'do' }, ...(own ? [] : wait ? [b('Freischalten', () => set({ status: 'active' }, `${u.name} kann sich jetzt anmelden.`), 'blue'), b('Ablehnen', del)] : [
      ...(off ? [b('Entsperren', () => set({ status: 'active' }, `${u.name} ist entsperrt.`))] : [b(u.ready ? 'Neues Passwort' : 'Neuer Link', make), b('Sperren', () => set({ status: 'blocked' }, `${u.name} ist gesperrt und überall abgemeldet.`))]),
      b(u.role === 'admin' ? 'Adminrechte entziehen' : 'Zum Admin machen', async () => { if (u.role === 'admin' || await sure(`${u.name} zum Admin machen?`, 'Admins können Konten freischalten, sperren und löschen. Bewerbungen anderer sehen sie nicht. Das Tageslimit wird auf unbegrenzt gesetzt.', 'Zum Admin machen')) set({ role: u.role === 'admin' ? 'user' : 'admin' }, `Rechte von ${u.name} geändert.`); }), ...(u.twofa ? [b('2FA zurücksetzen', async () => { if (await sure(`2FA von ${u.name} zurücksetzen?`, 'Nur wenn Handy und Ersatzcodes weg sind. Prüfe vorher, dass die Bitte wirklich von dieser Person kommt. Danach reicht das Passwort.', 'Zurücksetzen')) act(() => api('POST', path + '/2fa-reset', {}), `2FA von ${u.name} ist aus, alle Geräte sind abgemeldet.`); })] : []), b('Löschen', del, 'red')])));
}
async function load() {
  const [{ users, me, limits, require }, { log }] = await Promise.all([api('GET', 'users'), api('GET', 'log')]), w = users.filter(u => u.status === 'pending').length;
  $('count').textContent = `Konten (${users.length})` + (w ? `, ${w} ${w === 1 ? 'wartet' : 'warten'} auf Freischaltung` : '');
  $('require').value = require; lims = { user: limit('Je neuem Konto am Tag:', limits.user, 40), app: limit('Alle Konten mit Limit zusammen am Tag:', limits.app, 500) }; $('limUser').replaceChildren(lims.user.box); $('limApp').replaceChildren(lims.app.box);
  $('users').replaceChildren(...users.map(u => row(u, me, limits.user))); $('log').replaceChildren(...log.map(l => el('li', {}, el('time', { textContent: time(l.at) }), `${l.what} – ${l.who}`)));
}
$('new').onsubmit = e => { e.preventDefault(); const f = e.target, name = f.elements.name.value, email = f.elements.email.value; act(async () => { const r = await api('POST', 'users', { name, email }); f.reset(); showLink(name, r.link); }); };
$('two').onsubmit = e => { e.preventDefault(); act(() => api('PATCH', 'twofa', { require: +$('require').value }), 'Gespeichert.'); };
$('limits').onsubmit = e => { e.preventDefault(); act(() => api('PATCH', 'limits', { user: lims.user.get(), app: lims.app.get() }), 'Limits gespeichert. Bestehende Konten behalten ihr eigenes Tageslimit.'); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('linkUrl').value); $('copy').textContent = 'Kopiert'; } catch { $('linkUrl').select(); $('copy').textContent = 'Markiert: jetzt kopieren'; } setTimeout(() => $('copy').textContent = 'Link kopieren', 2500); };
act(() => {});
