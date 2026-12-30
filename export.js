// PDF- und Word-Ausgabe. Liest nur das Dokumentmodell, nie das DOM.
const Export = (() => {
  const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/', NPM = 'https://cdn.jsdelivr.net/npm/';
  const loaded = {};
  // Mit eigenem Server kommen die Bibliotheken von dort, nichts von Dritten.
  const own = url => window.claude?.server ? '/vendor/' + url.split('/').pop() : url;
  const lib = url => loaded[url] ??= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = own(url); s.onload = ok;
    s.onerror = () => { delete loaded[url]; no(Error('Eine benötigte Programmbibliothek konnte nicht geladen werden.')); };
    document.head.append(s);
  });
  const oneLine = s => Tpl.cparts(s).join('  ·  ');
  const isLong = r => (r || '').length > 38;
  const b64 = async url => {
    const r = await fetch(url); if (!r.ok) throw Error('Eine Schrift konnte nicht geladen werden.');
    const u = new Uint8Array(await r.arrayBuffer()); let s = '';
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  };

  /* PDF: liest das gesetzte Blatt aus und schreibt Flächen, Linien und Text als Vektoren. */
  const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const color = c => { if (!c || c === 'transparent' || /, 0\)$/.test(c)) return null; cx.fillStyle = '#000'; cx.fillStyle = c; const h = cx.fillStyle; return h[0] === '#' ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : h.match(/[\d.]+/g).slice(0, 3).map(Number); };
  const fonts = {};
  const K = 595.28 / 794, HT = 1123;

  async function drawSheet(doc, el, pages, first) {
    const o = el.getBoundingClientRect(), ops = [], need = new Set();
    const at = (y, h, f) => { for (let p = Math.max(0, Math.floor(y / HT)); p <= Math.min(pages - 1, Math.floor((y + h - .5) / HT)); p++) ops.push([p, f]); };
    const rect = (x, y, w, h, c, r = 0) => c && w > 0 && h > 0 && at(y, h, p => { doc.setFillColor(...c); const Y = (y - p * HT) * K; r > .5 ? doc.roundedRect(x * K, Y, w * K, h * K, Math.min(r, w / 2, h / 2) * K, Math.min(r, w / 2, h / 2) * K, 'F') : doc.rect(x * K, Y, w * K, h * K, 'F'); });
    const line = (x1, y1, x2, y2, c, w) => at(Math.min(y1, y2), Math.max(1, Math.abs(y2 - y1)), p => { doc.setDrawColor(...c); doc.setLineWidth(w * K); doc.line(x1 * K, (y1 - p * HT) * K, x2 * K, (y2 - p * HT) * K); });
    const ground = e => { for (; e; e = e.parentElement) { const c = color(getComputedStyle(e).backgroundColor); if (c) return c; if (e === el) break; } return [255, 255, 255]; };
    function text(node) {
      const s = node.data; if (!s.trim()) return;
      const p = node.parentElement, st = getComputedStyle(p), fam = st.fontFamily.split(',')[0].replace(/["']/g, '').slice(1), size = parseFloat(st.fontSize), id = fam + '-' + st.fontWeight + (st.fontStyle === 'italic' ? 'i' : '');
      need.add(id); cx.font = `${st.fontStyle} ${st.fontWeight} ${size}px ${st.fontFamily}`; const asc = cx.measureText('H').fontBoundingBoxAscent, c = color(st.color), up = st.textTransform === 'uppercase';
      const r = document.createRange(), put = (i, j) => {
        r.setStart(node, i); r.setEnd(node, j); const b = [...r.getClientRects()].filter(x => x.width > 0); if (!b.length) return;
        if (b.length > 1 && Math.abs(b[0].top - b[b.length - 1].top) > 2 && j - i > 1) { let k = i; for (let n = i + 1; n <= j; n++) { r.setStart(node, k); r.setEnd(node, n); const q = [...r.getClientRects()].filter(x => x.width > 0); if (n === j || (q.length > 1 && Math.abs(q[0].top - q[q.length - 1].top) > 2)) { if (n === j && !(q.length > 1)) put(k, n); else { put(k, n - 1); k = n - 1; n--; if (k === i && n === i) return; i = k; } if (n === j) return; } } return; }
        const x = b[0].left - o.left, y = b[0].top - o.top, w = b[b.length - 1].right - b[0].left; let t = s.slice(i, j); if (up) t = t.toUpperCase();
        const space = /\s/.test(s[j] || '') ? ' ' : '';
        at(y + size * .3, 1, pg => { doc.setFont(id, 'normal'); doc.setFontSize(size * K); doc.setTextColor(...c); const own = doc.getStringUnitWidth(t) * size; doc.text(t + space, x * K, (y + asc - pg * HT) * K, { charSpace: (w - own) / [...t].length * K }); });
      };
      for (const m of s.matchAll(/\S+/g)) put(m.index, m.index + m[0].length);
    }
    async function walk(e) {
      const st = getComputedStyle(e); if (st.display === 'none') return;
      const b = e.getBoundingClientRect(), x = b.left - o.left, y = b.top - o.top, w = b.width, h = b.height;
      if (e.tagName === 'IMG') {
        const bw = parseFloat(st.borderTopWidth) || 0, rad = st.borderTopLeftRadius.includes('%') ? w / 2 : 0, c = document.createElement('canvas'), z = 3; c.width = w * z; c.height = h * z; const g = c.getContext('2d'); g.scale(z, z);
        if (!rad) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); } if (bw) { g.fillStyle = st.borderTopColor; g.beginPath(); g.roundRect(0, 0, w, h, rad); g.fill(); }
        g.beginPath(); g.roundRect(bw, bw, w - 2 * bw, h - 2 * bw, Math.max(0, rad - bw)); g.clip();
        const iw = w - 2 * bw, ih = h - 2 * bw, k = Math.max(iw / e.naturalWidth, ih / e.naturalHeight), dw = e.naturalWidth * k, dh = e.naturalHeight * k; g.drawImage(e, bw + (iw - dw) / 2, bw + (ih - dh) / 2, dw, dh);
        const url = rad ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', .92); at(y, h, p => doc.addImage(url, rad ? 'PNG' : 'JPEG', x * K, (y - p * HT) * K, w * K, h * K, undefined, 'FAST')); return;
      }
      const rs = st.borderTopLeftRadius, r = rs.includes('%') ? Math.min(w, h) / 2 : parseFloat(rs) || 0, B = ['Top', 'Right', 'Bottom', 'Left'].map(k => st['border' + k + 'Style'] === 'none' ? 0 : parseFloat(st['border' + k + 'Width'])), bg = color(st.backgroundColor);
      if (r && B.every(v => v)) { rect(x, y, w, h, color(st.borderTopColor), r); rect(x + B[0], y + B[0], w - 2 * B[0], h - 2 * B[0], bg || ground(e.parentElement), r - B[0]); }
      else {
        rect(x, y, w, h, bg, r);
        const [t, ri, bo, le] = B;
        if (t) { const c = color(st.borderTopColor); st.borderTopStyle === 'double' ? (rect(x, y, w, 1, c), rect(x, y + t - 1, w, 1, c)) : rect(x, y, w, t, c); }
        if (bo) rect(x, y + h - bo, w, bo, color(st.borderBottomColor)); if (le) rect(x, y, le, h, color(st.borderLeftColor)); if (ri) rect(x + w - ri, y, ri, h, color(st.borderRightColor));
      }
      if (e.classList.contains('bp')) { const g = color(getComputedStyle(el).getPropertyValue('--g').trim()); for (let i = 0; i < w; i += 24) rect(x + i, y, 1, h, g); for (let i = 0; i < h; i += 24) rect(x, y + i, w, 1, g); }
      if (e.classList.contains('dia')) { const c = color(st.color), X = x + w / 2, Y = y + h / 2; line(X, y, x + w, Y, c, 1); line(x + w, Y, X, y + h, c, 1); line(X, y + h, x, Y, c, 1); line(x, Y, X, y, c, 1); }
      else { for (const ps of ['::before', '::after']) { const q = getComputedStyle(e, ps); if (q.content !== 'none' && q.position === 'absolute' && q.display !== 'none') { const W = parseFloat(q.width), rr = q.borderTopLeftRadius.includes('%') ? W / 2 : 0; rect(x + B[3] + parseFloat(q.left), y + parseFloat(q.top), W, parseFloat(q.height), color(q.backgroundColor), rr); } } }
      const kids = [...e.childNodes].sort((a, b) => (b.className === 'fr') - (a.className === 'fr'));
      for (const n of kids) n.nodeType === 3 ? text(n) : n.nodeType === 1 && await walk(n);
    }
    await walk(el);
    await Promise.all([...need].map(async id => fonts[id] ??= await b64(`fonts/${id}.ttf`)));
    for (const id of need) if (!doc.getFontList()[id]) { doc.addFileToVFS(id + '.ttf', fonts[id]); doc.addFont(id + '.ttf', id, 'normal'); }
    for (let p = 0; p < pages; p++) { doc.setPage(first + p); for (const [n, f] of ops) if (n === p) f(p); }
  }

  async function pdf(a, photo, which) {
    await lib(CDN + 'jspdf/2.5.1/jspdf.umd.min.js');
    const doc = new jspdf.jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true }); let n = 0;
    doc.setProperties({ title: 'Bewerbung ' + a.docs.cover.role, author: a.docs.cover.name });
    for (const k of which) { const { el, pages } = await Tpl.layout(a, k, photo); try { for (let i = 0; i < pages; i++) if (n + i) doc.addPage(); await drawSheet(doc, el, pages, n + 1); n += pages; } finally { el.remove(); } }
    return doc.output('blob');
  }

  async function word(a, photo) {
    await lib(NPM + 'docx@8.5.0/build/index.umd.js');
    const X = window.docx, d = a.docs, V = Tpl.vars(Tpl.get(a.design.tpl), a.design.color), c = (Tpl.get(a.design.tpl).c === 'a' ? V.d : V.m).slice(1), L = Tpl.lab(a), pic = a.design.photo && photo;
    const font = 'Calibri', serif = 'Georgia';
    const runs = (t, o = {}) => (t || '').split('\n').map((x, i) => new X.TextRun({ text: x, break: i ? 1 : 0, ...o }));
    const P = (t, o = {}, p = {}) => new X.Paragraph({ children: runs(t, o), spacing: { after: 120 }, ...p });
    const H = t => new X.Paragraph({ heading: X.HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 260, after: 100 }, border: { bottom: { style: 'single', size: 6, color: c, space: 2 } }, children: [new X.TextRun({ text: t, bold: true, color: c, size: 27, font: serif })] });
    const B = t => new X.Paragraph({ text: t, bullet: { level: 0 }, spacing: { after: 30 } });
    const img = pic ? Uint8Array.from(atob(photo.split(',')[1]), x => x.charCodeAt(0)) : null;
    const I = (w, al = 'right') => pic ? [new X.Paragraph({ alignment: al, children: [new X.ImageRun({ data: img, transformation: { width: w, height: w * 4 / 3 } })] })] : [];
    const no = { style: 'none', size: 0, color: 'FFFFFF' }, nb = { top: no, bottom: no, left: no, right: no, insideHorizontal: no, insideVertical: no };
    const W = 9500, table = (cells, widths, extra = {}) => new X.Table({ width: { size: W, type: 'dxa' }, columnWidths: widths, borders: nb, rows: [new X.TableRow({ cantSplit: true, ...extra.row, children: cells.map((ch, i) => new X.TableCell({ width: { size: widths[i], type: 'dxa' }, borders: { top: no, bottom: no, left: no, right: no }, children: ch.length ? ch : [P('')], ...extra.cell })) })] });
    const v = d.cover, l = d.letter, k = d.cv, white = { color: 'FFFFFF' };
    const cover = [table([[P(v.kicker, { ...white, size: 28 }), P(v.role, { ...white, bold: true, size: isLong(v.role) ? 52 : 68, font: serif }), P(v.company, { ...white, size: 32 })]], [W], { row: { height: { value: 5600, rule: 'atLeast' } }, cell: { shading: { type: 'clear', fill: c, color: 'auto' }, margins: { top: 700, left: 500, right: 500, bottom: 300 } } }),
      P(''), table([[P(v.name, { bold: true, size: 40, font: serif }), P(v.contact)], I(150)], [6300, 3200]),
      ...(v.highlights.length ? [H(L.why), ...v.highlights.map(B)] : []), ...(v.enclosures ? [H(L.enc), P(v.enclosures)] : [])];
    const letter = [P(l.name, { bold: true, size: 40, color: c, font: serif }, { spacing: { after: 20 } }), P(oneLine(l.contact), { size: 20 }, { border: { bottom: { style: 'single', size: 12, color: c, space: 6 } }, spacing: { after: 560 } }),
      P(l.recipient), P(l.date, {}, { alignment: 'right', spacing: { before: 280, after: 280 } }), P(l.subject, { bold: true, size: 25 }, { spacing: { after: 260 } }), P(l.salutation),
      ...l.body.split(/\n\s*\n/).map(x => P(x)), P(l.closing, {}, { spacing: { before: 240, after: 500 } }), P(l.name)];
    const cv = [table([[P(k.name, { bold: true, size: 52, color: c, font: serif }, { spacing: { after: 20 } }), P(k.headline, { size: 26 }), P(k.contact)], I(118)], [7200, 2300])];
    if (k.summary) cv.push(H(L.sum), P(k.summary));
    for (const s of ['work', 'edu', 'other']) if (k[s].length) { cv.push(H(L[s])); for (const x of k[s]) cv.push(table([[P(x.period)], [P(x.title, { bold: true }, { spacing: { after: 10 } }), ...(x.org ? [P(x.org, { color: '4A4E5A' }, { spacing: { after: 40 } })] : []), ...x.bullets.map(B)]], [2200, 7300])); }
    if (k.skills.length) cv.push(H(L.skills), ...k.skills.map(B));
    if (k.languages.length) cv.push(H(L.lang), ...k.languages.map(B));
    if (k.interests) cv.push(H(L.fun), P(k.interests));
    const page = { page: { size: { width: 11906, height: 16838 }, margin: { top: 1100, bottom: 900, left: 1240, right: 1140 } } };
    return X.Packer.toBlob(new X.Document({ styles: { default: { document: { run: { font, size: 22 } } } }, sections: [cover, letter, cv].map(children => ({ properties: page, children })) }));
  }

  // Lebenslaufdatei -> {text} oder {images}
  async function read(file) {
    const n = file.name.toLowerCase();
    if (file.type.startsWith('image/')) return { images: [file] };
    if (n.endsWith('.docx')) { await lib(CDN + 'mammoth/1.8.0/mammoth.browser.min.js'); return { text: (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value }; }
    if (n.endsWith('.pdf')) {
      const u = CDN + 'pdf.js/3.11.174/'; await lib(u + 'pdf.min.js'); await lib(u + 'pdf.worker.min.js');
      pdfjsLib.GlobalWorkerOptions.workerSrc = own(u + 'pdf.worker.min.js');
      const doc = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise; let text = '';
      for (let i = 1; i <= Math.min(doc.numPages, 12); i++) for (const t of (await (await doc.getPage(i)).getTextContent()).items) text += t.str + (t.hasEOL ? '\n' : ' ');
      text = text.replace(/ {2,}/g, ' '); if (text.replace(/\s/g, '').length > 150) return { text };
      const images = [];
      for (let i = 1; i <= Math.min(doc.numPages, 4); i++) {
        const p = await doc.getPage(i), vp = p.getViewport({ scale: 1.8 }), cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
        await p.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise; images.push(await new Promise(r => cv.toBlob(r, 'image/jpeg', .88)));
      }
      return { images };
    }
    if (/\.(txt|md)$/.test(n)) return { text: await file.text() };
    throw Error('Dieses Format geht nicht. Nimm PDF, DOCX, TXT oder ein Bild.');
  }
  return { pdf, word, read };
})();
