const $ = id => document.getElementById(id), f = $('f').elements;
let code = (location.hash.match(/^#code=([\w-]+)$/) || [])[1], mode = code ? 'link' : location.search === '?neu' ? 'new' : location.search === '?2fa' ? 'start' : 'in', setup = false, ticket = '';
if (code) history.replaceState(null, '', '/login');
const TEXT = { in: ['Anmelden', 'Anmelden', 'Neues Konto anlegen'], new: ['Neues Konto', 'Konto anlegen', 'Ich habe schon ein Konto'], link: ['Passwort festlegen', 'Passwort speichern', ''],
  code: ['Anmeldung bestätigen', 'Bestätigen', 'Zurück'], start: ['Anmeldung in zwei Schritten', 'Weiter', 'Abmelden'], scan: ['App verbinden', '2FA einschalten', 'Abmelden'], codes: ['Ersatzcodes', 'Ich habe die Codes gespeichert', ''] };
const INTRO = { start: 'Zusätzlich zum Passwort fragt die App dann bei jeder Anmeldung nach einem Code von deinem Handy. Gib zur Sicherheit dein Passwort ein.', code: 'Öffne deine Authenticator-App und gib den sechsstelligen Code ein.' };
function draw() {
  const [t, b, s] = TEXT[mode], neu = mode === 'new'; $('title').textContent = t; $('send').textContent = b; $('swap').textContent = s; $('swapBox').hidden = !s; $('err').textContent = '';
  $('lName').hidden = !neu; f.name.required = neu; const mail = ['in', 'new'].includes(mode), pw = mail || ['link', 'start'].includes(mode), ask = ['code', 'scan'].includes(mode); $('lMail').hidden = !mail; f.email.required = mail;
  $('lPw').hidden = !pw; f.password.required = pw; $('lCode').hidden = !ask; f.code.required = ask; $('codeHint').hidden = mode !== 'code'; $('qrBox').hidden = mode !== 'scan'; $('codesBox').hidden = mode !== 'codes'; $('lSetup').hidden = !(neu && setup); f.setup.required = neu && setup;
  $('pwHint').hidden = !['new', 'link'].includes(mode); $('forgot').hidden = mode !== 'in'; f.password.autocomplete = ['in', 'start'].includes(mode) ? 'current-password' : 'new-password';
  $('intro').hidden = !neu && !INTRO[mode]; $('intro').textContent = INTRO[mode] ? INTRO[mode] : setup ? 'Erste Einrichtung: Dieses Konto bekommt Adminrechte. Den Code findest du in der Ausgabe des Servers.' : 'Nach dem Anlegen schaltet die Verwaltung dein Konto frei. Gespeichert werden dein Name, deine E-Mail-Adresse und was du in der App einträgst.';
}
$('copyCodes').onclick = async () => { try { await navigator.clipboard.writeText($('codes').textContent); $('copyCodes').textContent = 'Kopiert'; } catch { getSelection().selectAllChildren($('codes')); $('copyCodes').textContent = 'Markiert: jetzt kopieren'; } };
$('swap').onclick = async () => {
  if (['start', 'scan'].includes(mode)) { await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {}); return location.replace('/login'); }
  if (mode === 'code') { ticket = ''; f.password.value = ''; mode = 'new'; }
  mode = mode === 'in' ? 'new' : 'in'; draw(); (mode === 'new' ? f.name : f.email).focus(); };
$('f').onsubmit = async e => {
  e.preventDefault(); if (mode === 'codes') return location.replace('/');
  $('send').disabled = true; $('err').textContent = '';
  try {
    const url = { in: '/api/login', new: '/api/register', link: '/api/password-link', code: '/api/login-code', start: '/api/2fa/start', scan: '/api/2fa/on' }[mode], data = { code: { ticket, code: f.code.value }, start: { old: f.password.value }, scan: { code: f.code.value } }[mode];
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data || { name: f.name.value, email: f.email.value, password: f.password.value, setup: setup ? f.setup.value : undefined, code }) }), j = await r.json().catch(() => ({}));
    if (j.code === 'again') { mode = 'in'; ticket = ''; f.password.value = ''; draw(); }
    if (r.status === 401 && ['start', 'scan'].includes(mode)) return location.replace('/login');
    if (!r.ok) throw Error(j.error || 'Das hat nicht geklappt. Versuch es noch einmal.');
    f.code.value = '';
    if (j.ticket) { ticket = j.ticket; mode = 'code'; f.password.value = ''; draw(); return f.code.focus(); }
    if (j.secret) { mode = 'scan'; f.password.value = ''; $('qr').src = j.qr; $('secret').textContent = j.secret.match(/.{1,4}/g).join(' '); draw(); return f.code.focus(); }
    if (j.codes) { mode = 'codes'; $('codes').textContent = j.codes.join('\n'); $('qr').removeAttribute('src'); $('secret').textContent = ''; return draw(); }
    if (j.setup) { mode = 'start'; f.password.value = ''; draw(); $('intro').textContent = 'Die Verwaltung schreibt für dein Konto eine Anmeldung in zwei Schritten vor. ' + INTRO.start; return f.password.focus(); }
    if (j.ok) return location.replace('/');
    mode = 'in'; setup = false; f.password.value = ''; draw(); $('intro').hidden = false;
    $('intro').textContent = 'Danke. Sobald die Verwaltung dein Konto freischaltet, kannst du dich hier anmelden.'; f.password.focus();
  } catch (x) { $('err').textContent = x instanceof TypeError ? 'Der Server ist nicht erreichbar. Versuch es gleich noch einmal.' : x.message; }
  finally { $('send').disabled = false; }
};
draw(); fetch('/api/setup').then(r => r.json()).then(j => { setup = j.setup; if (mode !== 'in' && mode !== 'new') return; if (setup) mode = 'new'; draw(); }).catch(() => {});
