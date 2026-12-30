// Zehn Vorlagen. Dieselbe Funktion zeichnet Bearbeitungsansicht, Miniatur und Druckfassung.
const Tpl = (() => {
  // m Hauptfarbe, a Akzent, s heller Ton, c: welche der drei die Farbwahl ersetzt
  const LIST = [
    { id: 'navy', name: 'Klassik Navy', m: '#1B2A41', a: '#C9A35B', d: '#8A6A2E', c: 'm' },
    { id: 'editorial', name: 'Editorial', m: '#161616', a: '#5C5650', c: 'm' },
    { id: 'blueprint', name: 'Blueprint', m: '#0F2A4A', a: '#3D6A9E', c: 'm' },
    { id: 'swiss', name: 'Swiss Minimal', m: '#111111', a: '#E0461B', d: '#C23A12', c: 'a' },
    { id: 'salbei', name: 'Salbei', m: '#2F4A3E', a: '#4F6E5F', c: 'm' },
    { id: 'kupfer', name: 'Graphit & Kupfer', m: '#2A2C30', a: '#B06A3B', d: '#9A5A2F', c: 'a' },
    { id: 'monogramm', name: 'Monogramm', m: '#6B1E2E', a: '#5A4C50', c: 'm' },
    { id: 'timeline', name: 'Timeline Petrol', m: '#13585F', a: '#4E5E61', c: 'm' },
    { id: 'statement', name: 'Statement', m: '#1D2B53', a: '#4A5068', c: 'm' },
    { id: 'karte', name: 'Moderne Karte', m: '#0B6665', a: '#0E7C7B', c: 'm' }
  ];
  const get = id => LIST.find(t => t.id === id) || LIST[0];
  const LABELS = {
    de: { sum: 'Profil', work: 'Berufserfahrung', edu: 'Ausbildung', other: 'Weiterbildung', skills: 'Kenntnisse', lang: 'Sprachen', fun: 'Interessen', enc: 'Anlagen', why: 'Was ich mitbringe', app: 'Bewerbung', cv: 'Lebenslauf', ct: 'Kontakt', adr: 'Adresse', tel: 'Telefon', mail: 'E-Mail und Web', to: 'Empfänger', date: 'Datum', re: 'Betreff', pos: 'Position', an: 'An', letter: 'Anschreiben', way: 'Werdegang', next: 'Nächster Schritt', page: 'Blatt' },
    en: { sum: 'Profile', work: 'Experience', edu: 'Education', other: 'Training', skills: 'Skills', lang: 'Languages', fun: 'Interests', enc: 'Enclosures', why: 'What I bring', app: 'Application', cv: 'Résumé', ct: 'Contact', adr: 'Address', tel: 'Phone', mail: 'E-mail and web', to: 'Recipient', date: 'Date', re: 'Subject', pos: 'Position', an: 'To', letter: 'Letter', way: 'Career', next: 'Next step', page: 'Sheet' }
  };
  const lab = a => LABELS[a.job?.lang === 'en' ? 'en' : 'de'];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => '#' + rgb(a).map((x, i) => Math.round(x * t + rgb(b)[i] * (1 - t)).toString(16).padStart(2, '0')).join('');
  function vars(t, color) {
    let { m, a, d } = t; if (color) { if (t.c === 'm') { m = color; if (!['navy'].includes(t.id)) a = mix(color, '#666666', .7); } else a = d = color; }
    return { m, a, d: d || a, s: mix(m, '#ffffff', .11), l: mix(m, '#ffffff', .28), al: mix(a, '#ffffff', .62), g: mix(m, '#a0c4ec', .84), mt: mix(m, '#dfe9f5', .3) };
  }
  const phone = s => /^[+(\d][\d\s/()+.-]{4,}$/.test(s), web = s => /@|www\.|https?:|\.[a-z]{2,}(\/|$)/i.test(s);
  const cparts = s => String(s || '').split(/\n|\s+·\s+/).map(x => x.trim()).filter(Boolean);

  function html(A, kind, { print = false, photo = '' } = {}) {
    const t = get(A.design.tpl), id = t.id, L = lab(A), D = A.docs, X = D[kind], ed = !print;
    const at = p => p.split('.').reduce((o, k) => o?.[k], D) ?? '';
    const T = (p, ph, cls = '', o = {}) => { const v = o.v ?? at(p); if (print) return v ? `<div class="${cls}" ${o.b ? 'data-b' : ''}>${esc(v)}</div>` : '';
      return `<div contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="${esc(ph)}" class="${cls}" data-p="${p}" data-ph="${esc(ph)}" ${o.x || ''}>${esc(v)}</div>`; };
    const UL = (p, ph, cls = '', v = at(p) || []) => print ? (v.length ? `<ul class="${cls}">${v.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '')
      : `<ul contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(ph)}" class="${cls}" data-l="${p}">${(v.length ? v : ['']).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    const fixed = (v, cls) => v.length ? `<ul class="${cls}">${v.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const grp = (l, h, cls = '') => h ? `<div class="grp ${cls}" data-b><div class="lb">${l}</div>${h}</div>` : '';
    const w = X.name.trim().split(/\s+/), last = w.length > 1 ? w.pop() : '', first = w.join(' ');
    const ini = ((first[0] || '') + (last[0] || '')).toUpperCase();
    const name = () => T(kind + '.name', 'Name', 'nm');
    const name2 = () => print ? `<div class="nm duo"><div>${esc(first)}</div>${last ? `<div class="ln">${esc(last)}</div>` : ''}</div>` : `<div class="nm duo">${T(kind + '.name', 'Vorname', '', { v: first, x: 'data-np' })}${T(kind + '.name', 'Nachname', 'ln', { v: last, x: 'data-np' })}</div>`;
    const C = cparts(X.contact ?? D.letter.contact), cp = kind + '.contact';
    const ct = (v = C, ph = 'Kontakt', sep = '\n', cls = 'ct') => T(cp, ph, cls, { v: v.join(sep), x: 'data-cp' });
    const row = () => ct(C, 'Kontakt', '  ·  ', 'ct row');
    const split = () => { const f = C.filter(phone), e = C.filter(x => !phone(x) && web(x)), a = C.filter(x => !phone(x) && !web(x)); return `<div class="c3">${grp(L.adr, ct(a, L.adr))}${grp(L.tel, ct(f, L.tel))}${grp(L.mail, ct(e, L.mail))}</div>`; };
    const hl = (cls = 'hl') => T('cv.headline', 'Dein Beruf', cls), role = (cls = 'role') => T('cover.role', 'Stelle', cls + (D.cover.role.length > 34 ? ' long' : ''));
    const pic = photo && A.design.photo ? `<img class="pic" alt="" src="${esc(photo)}">` : '';
    const mono = pic || `<div class="mono">${esc(ini)}</div>`, dia = pic || `<div class="dia"><span>${esc(ini)}</span></div>`;
    const sign = `<div class="sign" data-m="${kind}.name">${esc(X.name)}</div>`, date = T('letter.date', 'Ort, Datum', 'date');
    const foot = `<div class="foot" data-b>${date}${sign}</div>`;

    /* Bausteine Anschreiben */
    const addr = `<div class="adr">${T('letter.recipient', 'Empfänger und Anschrift', 'rec')}${date}</div>`, subj = T('letter.subject', 'Betreff', 'subj');
    const body = () => print ? `<div class="body">${D.letter.body.split('\n').map((x, i) => x.trim() ? `<div data-b>${id === 'editorial' && !i ? `<span class="drop">${esc(x[0])}</span>${esc(x.slice(1))}` : esc(x)}</div>` : '<div class="blank"></div>').join('')}</div>` : T('letter.body', 'Anschreiben', 'body');
    const txt = (s = subj) => `${s}${T('letter.salutation', 'Anrede', 'sal')}${body()}<div class="end" data-b>${T('letter.closing', 'Grußformel', 'clo')}${sign}</div>`;
    const encs = cparts(D.cover.enclosures.replace(/,\s*/g, '\n')), enc = T('cover.enclosures', 'Anlagen', 'enc');
    const encBox = ed ? enc : fixed(encs, 'chips'), quote = D.cover.highlights.length ? T('cover.highlights.0', 'Ein Satz über dich', 'quote') : '';

    /* Bausteine Lebenslauf */
    const rl = id === 'monogramm' ? '<i class="ru"></i>' : ''; let no = 0; const num = () => { no++; return id === 'swiss' ? `<i>${String(no).padStart(2, '0')}</i> ` : id === 'blueprint' ? String(no).padStart(2, '0') + ' / ' : ''; };
    const items = k => X[k].map((s, i) => { const q = `cv.${k}.${i}.`; return `<div class="it" data-b><i class="dot"></i>${T(q + 'period', 'Zeitraum', 'per')}${T(q + 'title', 'Position oder Abschluss', 'tit')}${T(q + 'org', 'Unternehmen oder Schule, Ort', 'org')}${UL(q + 'bullets', 'Aufgaben')}${ed ? `<div class="ctl"><button type="button" data-mv="${k},${i},-1" aria-label="Nach oben" ${i ? '' : 'disabled'}>↑</button><button type="button" data-mv="${k},${i},1" aria-label="Nach unten" ${i < X[k].length - 1 ? '' : 'disabled'}>↓</button><button type="button" data-rm="${k},${i}">Entfernen</button></div>` : ''}</div>`; }).join('');
    const sec = k => X[k].length ? `<section class="sec"><h2>${rl}${num()}<span>${L[k]}</span>${rl}</h2><div class="its">${items(k)}${ed ? `<button type="button" class="add" data-add="${k}">Eintrag hinzufügen</button>` : ''}</div></section>` : ed ? `<button type="button" class="add" data-add="${k}">${L[k]} hinzufügen</button>` : '';
    const secs = () => ['work', 'edu', 'other'].map(sec).join('');
    const chips = ['kupfer', 'karte'].includes(id) ? 'chips' : 'plain';
    const sum = () => T('cv.summary', 'Kurzprofil', 'sum', { b: 1 }), sk = () => grp(L.skills, UL('cv.skills', L.skills, chips)), la = () => grp(L.lang, UL('cv.languages', L.lang, 'plain')), fu = () => grp(L.fun, T('cv.interests', L.fun));
    const more = () => sk() + la() + fu(), own = () => grp(L.sum, sum());
    const line = (l, h) => h ? `<section class="sec"><h2>${num()}<span>${l}</span></h2><div class="its">${h}</div></section>` : '';

    let h; const cv = kind === 'cv', word = cv ? L.cv : L.app;
    if (kind === 'cover') {
      const who = `<div class="who">${id === 'monogramm' ? dia : ['navy', 'karte'].includes(id) ? mono : pic}<div>${name()}${hl()}${ct()}</div></div>`;
      const top = `<div class="ctop">${T('cover.kicker', 'Einleitung', 'kick')}${role('role')}${T('cover.company', 'Unternehmen', 'comp')}</div>`;
      const why = grp(L.why, UL('cover.highlights', L.why), 'why'), en = grp(L.enc, enc, 'encs');
      h = id === 'navy' || id === 'timeline' ? `<aside>${who}</aside><main>${top}${why}${en}</main>`
        : id === 'statement' ? `<h1 class="huge">${L.app}</h1>${top}<div class="low">${who}<div>${why}${en}</div></div>`
        : `<div class="hero ${id === 'blueprint' ? 'bp' : ''}">${id === 'swiss' ? '<div class="sq"></div>' : ''}${top}</div><div class="low">${who}<div>${why}${en}</div></div>`;
    } else if (id === 'navy') h = `<aside>${mono}<div class="id">${name2()}<div class="rule"></div>${hl()}</div>${grp(L.ct, ct())}${cv ? more() : grp(L.skills, fixed(D.cv.skills.slice(0, 5), 'plain'))}</aside>
      <main>${cv ? `<div class="kick">${L.cv}</div>${sum()}${secs()}${foot}` : `${addr}<div class="kick">${L.app}</div>${txt()}<div class="encl">${enc && grp(L.enc, enc)}</div>`}</main>`;
    else if (id === 'editorial') h = `<div class="strip"><span>${word}</span>${cv ? hl('') : role('')}</div><div class="hd">${name2()}${pic}</div>${split()}` + (cv ? `<div class="cols"><main>${secs()}</main><aside>${sum()}${more()}</aside></div>${foot}` : `<div class="adr">${T('letter.recipient', 'Empfänger und Anschrift', 'rec')}<div>${date}${quote}</div></div>${txt()}<div class="encl">${grp(L.enc, enc)}</div>`);
    else if (id === 'blueprint') h = `<header class="bp"><div class="strip"><span>${word}</span><span>${L.page} ${cv ? 2 : 1}</span></div><div class="box">${pic}<div>${name()}${hl()}</div>${ct()}</div></header><main>` + (cv ? `${line(L.sum, sum())}${secs()}<div class="spec" data-b>${more()}</div>${foot}` : `<div class="adr">${grp(L.to, T('letter.recipient', 'Empfänger und Anschrift', 'rec'))}${grp(L.date, date)}</div><div class="re"><div class="lb">${L.re}</div>${subj}</div>${txt('')}<div class="encl">${encBox}</div>`) + '</main>';
    else if (id === 'swiss') h = `<div class="strip"><div class="sq"></div>${row()}</div><div class="hd"><div>${name2()}${cv ? hl('sub') : ''}</div>${pic}</div><main>` + (cv ? `${line(L.sum, sum())}${secs()}${line(L.skills, UL('cv.skills', L.skills, 'plain cols3'))}${line(L.lang, UL('cv.languages', L.lang, 'plain cols3'))}${line(L.fun, T('cv.interests', L.fun))}</main>${foot}` : `${line(L.pos, role('sub'))}${line(L.an, addr)}${line(L.letter, txt())}${line(L.enc, enc)}</main>`);
    else if (id === 'salbei') h = `<header>${pic}<div class="kick">${word}</div>${name()}<div class="rule"></div>${row()}</header>` + (cv ? `<div class="cols"><main>${secs()}${foot}</main><aside>${sum()}${more()}</aside></div>` : `<main>${addr}${subj}${quote}${txt('')}<div class="encl">${grp(L.enc, enc)}</div></main>`);
    else if (id === 'kupfer') h = `<header><div class="dk"><div class="kick">${word}</div>${name2()}</div><div class="rt">${pic}${ct()}</div></header>` + (cv ? `<div class="cols"><main>${secs()}</main><aside>${own()}${more()}<div class="foot" data-b>${sign}${date}</div></aside></div>` : `<main>${addr}${txt()}<div class="encl">${encBox}</div></main>`);
    else if (id === 'monogramm') h = `<header>${dia}${name()}${hl()}${row()}</header>` + (cv ? `${sum()}${secs()}<section class="sec" data-b><h2><i class="ru"></i><span>${L.skills}</span><i class="ru"></i></h2><div class="c3">${more()}</div></section>${foot}` : `${addr}${txt()}<div class="encl">${enc && `<span>${L.enc}:</span> ${enc}`}</div>`);
    else if (id === 'timeline') { const way = [...D.cv.edu.slice(0, 1), ...D.cv.work.slice(0, 3).reverse()];
      h = `<aside>${pic}${grp(L.ct, ct())}${cv ? own() + more() : grp(L.way, `<div class="way">${way.map(s => `<div><i class="dot"></i><b>${esc(s.period)}</b><br>${esc(s.title)}</div>`).join('')}<div class="nx"><i class="dot"></i><b>${L.next}</b><br>${esc(D.cover.company)}</div></div>`)}</aside><main><header>${name()}${hl()}</header>${cv ? secs() + foot : `${addr}${txt()}<div class="encl">${grp(L.enc, enc)}</div>`}</main>`; }
    else if (id === 'statement') h = `<h1 class="huge">${word}</h1><div class="hd"><div>${name()}${hl()}</div>${ct()}</div><div class="cols"><aside>${pic}${cv ? more() : grp(L.an, T('letter.recipient', 'Empfänger und Anschrift', 'rec')) + grp(L.date, date) + grp(L.enc, enc)}</aside><main>${cv ? sum() + secs() + foot : quote + txt()}</main></div>`;
    else h = `<header>${mono}<div class="id">${name()}<div class="tags"><span>${word}</span>${hl('')}</div></div>${ct()}</header>` + (cv ? `<div class="cols"><main>${secs()}</main><aside><div class="card fill">${own()}</div><div class="card">${sk()}</div><div class="card">${la()}${fu()}</div><div class="card foot" data-b>${sign}${date}</div></aside></div>` : `<main class="card">${addr}${txt()}</main><div class="encl">${encBox}</div>`);
    const frame = id === 'monogramm' ? '<div class="fr"><div></div></div>' : '';
    return frame + h;
  }
  const cls = (A, kind, x = '') => `sheet t-${get(A.design.tpl).id} k-${kind} ${x}`;
  const style = (el, A) => { for (const [k, v] of Object.entries(vars(get(A.design.tpl), A.design.color))) el.style.setProperty('--' + k, v); };
  function make(A, kind, photo, x = 'print') { const el = document.createElement('article'); el.className = cls(A, kind, x); style(el, A); el.innerHTML = html(A, kind, { print: true, photo }); return el; }

  /* Druckfassung setzen: Seiten umbrechen, Anschreiben auf eine Seite einpassen */
  const H = 1123, SIZES = [[14.5, 1.6], [14, 1.55], [14, 1.45], [13.5, 1.42], [13, 1.4], [12.5, 1.36]];
  async function layout(A, kind, photo) {
    const press = document.getElementById('press'), el = make(A, kind, photo); press.append(el);
    el.getBoundingClientRect(); await document.fonts.ready; await Promise.all([...el.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    fitWords(el); let fit = 0; const size = i => { el.style.setProperty('--fs', SIZES[i][0] + 'px'); el.style.setProperty('--lh', SIZES[i][1]); };
    if (kind === 'letter') { size(0); while (el.offsetHeight > H + 1 && fit < SIZES.length - 1) size(++fit); if (el.offsetHeight > H + 1) size(fit = 1); }
    if (kind === 'cover' && el.offsetHeight > H + 1) el.classList.add('tight');
    let pages = 1;
    if (el.offsetHeight > H + 1) {
      const y = e => e.getBoundingClientRect().top - el.getBoundingClientRect().top;
      const top = getTop(A), bot = 46;
      for (const b of el.querySelectorAll('[data-b]')) {
        const sec = b.closest('.sec'), h = sec && b === sec.querySelector('[data-b]') && b !== sec && sec.querySelector('h2'), lead = h && y(h) < y(b) ? h : b, r = b.getBoundingClientRect();
        const s = y(lead), e = y(b) + r.height, p = Math.floor(s / H), end = (p + 1) * H - bot;
        if (e > end && e - s < H - top - bot) lead.style.marginTop = (parseFloat(getComputedStyle(lead).marginTop) || 0) + (p + 1) * H + top - s + 'px';
      }
      pages = Math.ceil((el.offsetHeight - 2) / H);
    }
    el.style.minHeight = pages * H + 'px';
    const fr = el.querySelector('.fr'); if (fr) for (let i = 1; i < pages; i++) { const c = fr.cloneNode(true); c.style.top = i * H + 28 + 'px'; el.append(c); }
    return { el, pages, fit: SIZES[fit] };
  }
  /* Lange Wörter verkleinern statt mitten im Wort zu trennen */
  function fitWords(el) {
    const l = [...el.querySelectorAll('.role,.hl,.nm,.ct,.comp,.subj,.way,.tags>*')]; l.forEach(e => { e.style.fontSize = ''; e.style.overflowWrap = 'normal'; });
    const m = l.map(e => [e, e.clientWidth, e.scrollWidth, parseFloat(getComputedStyle(e).fontSize)]).filter(x => x[2] > x[1]);
    m.forEach(([e, c, s, f]) => e.style.fontSize = Math.max(8.5, Math.floor(f * c / s * 9.7) / 10) + 'px'); l.forEach(e => e.style.overflowWrap = '');
  }
  const getTop = A => A.design.tpl === 'monogramm' ? 64 : 52;
  return { LIST, get, html, cls, style, make, layout, fitWords, lab, vars, cparts, H };
})();
