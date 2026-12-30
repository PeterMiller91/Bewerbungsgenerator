const $ = id => document.getElementById(id), f = $('f').elements;
let code = (location.hash.match(/^#code=([\w-]+)$/) || [])[1], mode = code ? 'link' : location.search === '?neu' ? 'new' : 'in', setup = false;
if (code) history.replaceState(null, '', '/login');
const TEXT = { in: ['Anmelden', 'Anmelden', 'Neues Konto anlegen'], new: ['Neues Konto', 'Konto anlegen', 'Ich habe schon ein Konto'], link: ['Passwort festlegen', 'Passwort speichern', ''] };
function draw() {
  const [t, b, s] = TEXT[mode], neu = mode === 'new'; $('title').textContent = t; $('send').textContent = b; $('swap').textContent = s; $('swapBox').hidden = !s; $('err').textContent = '';
  $('lName').hidden = !neu; f.name.required = neu; $('lMail').hidden = mode === 'link'; f.email.required = mode !== 'link'; $('lSetup').hidden = !(neu && setup); f.setup.required = neu && setup;
  $('pwHint').hidden = mode === 'in'; $('forgot').hidden = mode !== 'in'; f.password.autocomplete = mode === 'in' ? 'current-password' : 'new-password';
  $('intro').hidden = !neu; $('intro').textContent = setup ? 'Erste Einrichtung: Dieses Konto bekommt Adminrechte. Den Code findest du in der Ausgabe des Servers.' : 'Nach dem Anlegen schaltet die Verwaltung dein Konto frei. Gespeichert werden dein Name, deine E-Mail-Adresse und was du in der App einträgst.';
}
$('swap').onclick = () => { mode = mode === 'in' ? 'new' : 'in'; draw(); (mode === 'new' ? f.name : f.email).focus(); };
$('f').onsubmit = async e => {
  e.preventDefault(); $('send').disabled = true; $('err').textContent = '';
  try {
    const url = { in: '/api/login', new: '/api/register', link: '/api/password-link' }[mode];
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.name.value, email: f.email.value, password: f.password.value, setup: setup ? f.setup.value : undefined, code }) }), j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(j.error || 'Das hat nicht geklappt. Versuch es noch einmal.');
    if (j.ok) return location.replace('/');
    mode = 'in'; setup = false; f.password.value = ''; draw(); $('intro').hidden = false;
    $('intro').textContent = 'Danke. Sobald die Verwaltung dein Konto freischaltet, kannst du dich hier anmelden.'; f.password.focus();
  } catch (x) { $('err').textContent = x instanceof TypeError ? 'Der Server ist nicht erreichbar. Versuch es gleich noch einmal.' : x.message; }
  finally { $('send').disabled = false; }
};
draw(); fetch('/api/setup').then(r => r.json()).then(j => { setup = j.setup; if (setup && mode !== 'link') mode = 'new'; draw(); }).catch(() => {});
