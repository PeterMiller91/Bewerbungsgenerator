// Programmierschnittstelle /api/v1: Profile verwalten, Bewerbungen erstellen und abrufen. Beschreibung: docs/API.md
import { randomUUID } from 'node:crypto';
import '../generate.js';

const { emptyProfile, KINDS } = globalThis.Generate, MB = 1024 * 1024, MAXPROFILES = 20;
const TEXT = Object.keys(emptyProfile()).filter(k => !['photo', 'stations'].includes(k)), LONG = ['skills', 'languages', 'interests', 'notes'], STATION = ['period', 'title', 'org', 'text'];
export const isProfile = id => /^profile(-[\w-]+)?$/.test(id);

export function makeApi({ db, now, bad, body, saveDoc, aiFor }) {
  /* ---------- Profile ---------- */
  const text = (v, k, max) => { if (typeof v !== 'string') throw bad(400, `„${k}“ muss Text sein.`); if (v.length > max) throw bad(400, `„${k}“ ist zu lang (höchstens ${max} Zeichen).`); return v.trim(); };
  // Prüft die übergebenen Felder und legt sie über das vorhandene Profil.
  function merge(old, b) {
    const p = { label: '', ...emptyProfile(), ...old };
    for (const k of Object.keys(b)) {
      if (k === 'active') continue;
      if (k === 'label' || TEXT.includes(k)) p[k] = text(b[k], k, LONG.includes(k) ? 5000 : 300);
      else if (k === 'photo') { if (typeof b.photo !== 'string' || b.photo && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(b.photo) || b.photo.length > MB) throw bad(400, '„photo“ muss leer oder ein JPEG als „data:image/jpeg;base64,…“ sein, höchstens 1 MB.'); p.photo = b.photo; }
      else if (k === 'stations') {
        if (!Array.isArray(b.stations) || b.stations.length > 60) throw bad(400, '„stations“ muss eine Liste mit höchstens 60 Einträgen sein.');
        p.stations = b.stations.map((s, i) => {
          if (!s || typeof s !== 'object' || Array.isArray(s)) throw bad(400, `„stations[${i}]“ ist ungültig.`);
          const odd = Object.keys(s).find(x => x !== 'kind' && !STATION.includes(x)); if (odd) throw bad(400, `Unbekanntes Feld „stations[${i}].${odd}“.`);
          const kind = s.kind ?? 'work'; if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind)) throw bad(400, `„stations[${i}].kind“ muss work, edu oder other sein.`);
          return { kind, ...Object.fromEntries(STATION.map(x => [x, text(s[x] ?? '', `stations[${i}].${x}`, x === 'text' ? 5000 : 300)])) };
        });
      } else throw bad(400, `Unbekanntes Feld „${k}“.`);
    }
    if ('active' in b && typeof b.active !== 'boolean') throw bad(400, '„active“ muss true oder false sein.');
    if (!p.name) throw bad(400, '„name“ fehlt.');
    return p;
  }
  const row = (me, id) => db.get('SELECT id, json, updated FROM docs WHERE user_id = ? AND id = ?', me.id, id);
  const rows = me => db.all("SELECT id, json, updated FROM docs WHERE user_id = ? AND (id = 'profile' OR id LIKE 'profile-%') ORDER BY id", me.id);
  const activeId = (me, all = rows(me)) => { const r = row(me, 'settings'), want = r && JSON.parse(r.json).active; return all.find(p => p.id === want)?.id ?? all[0]?.id; };
  const activate = (me, id) => saveDoc(me, 'settings', { active: id });
  const full = (me, r) => ({ id: r.id, active: r.id === activeId(me), updated: r.updated, label: '', ...emptyProfile(), ...JSON.parse(r.json) });
  const profile = (me, id) => { const r = isProfile(id) && row(me, id); if (!r) throw bad(404, 'Dieses Profil gibt es nicht.'); return r; };

  /* ---------- Bewerbungen ---------- */
  const apps = me => db.all("SELECT id, json, updated FROM docs WHERE user_id = ? AND id <> 'settings' AND id <> 'profile' AND id NOT LIKE 'profile-%'", me.id).map(r => ({ ...JSON.parse(r.json), id: r.id, updated: r.updated })).filter(a => a.docs).sort((a, b) => b.created - a.created);
  const app = (me, id) => { const a = apps(me).find(a => a.id === id); if (!a) throw bad(404, 'Diese Bewerbung gibt es nicht.'); return a; };

  return {
    'GET /api/v1/me': (req, res, me) => ({ email: me.email, name: me.name, used: me.used(), limit: me.ai_limit < 0 ? null : me.ai_limit }),

    'GET /api/v1/profiles'(req, res, me) { const all = rows(me), act = activeId(me, all); return { profiles: all.map(r => { const p = JSON.parse(r.json); return { id: r.id, label: p.label || '', name: p.name || '', headline: p.headline || '', active: r.id === act, updated: r.updated }; }) }; },
    async 'POST /api/v1/profiles'(req, res, me) {
      const b = await body(req, 2 * MB), p = merge({}, b), n = rows(me).length; if (n >= MAXPROFILES) throw bad(409, `Mehr als ${MAXPROFILES} Profile gehen nicht.`);
      const id = n ? 'profile-' + randomUUID() : 'profile'; saveDoc(me, id, p); if (b.active) activate(me, id); res.statusCode = 201; return full(me, row(me, id));
    },
    'GET /api/v1/profiles/:id': (req, res, me, id) => full(me, profile(me, id)),
    async 'PATCH /api/v1/profiles/:id'(req, res, me, id) {
      const b = await body(req, 2 * MB), old = JSON.parse(profile(me, id).json); saveDoc(me, id, merge(old, b)); if (b.active) activate(me, id); return full(me, row(me, id));
    },
    'DELETE /api/v1/profiles/:id'(req, res, me, id) { profile(me, id); db.run('DELETE FROM docs WHERE user_id = ? AND id = ?', me.id, id); return { ok: true }; },

    'GET /api/v1/applications': (req, res, me) => ({ applications: apps(me).map(a => ({ id: a.id, title: a.job?.title || '', company: a.job?.company || '', link: a.link || '', profile: a.profile || 'profile', status: a.status || 'entwurf', applied: a.applied || '', note: a.note || '', created: a.created, updated: a.updated })) }),
    'GET /api/v1/applications/:id': (req, res, me, id) => app(me, id),
    'DELETE /api/v1/applications/:id'(req, res, me, id) { app(me, id); db.run('DELETE FROM docs WHERE user_id = ? AND id = ?', me.id, id); return { ok: true }; },
    async 'POST /api/v1/applications'(req, res, me) {
      const b = await body(req, 256 * 1024), odd = Object.keys(b).find(k => !['link', 'text', 'profile'].includes(k)); if (odd) throw bad(400, `Unbekanntes Feld „${odd}“.`);
      const link = text(b.link ?? '', 'link', 2000), job = text(b.text ?? '', 'text', 40000);
      if (!link && !job) throw bad(400, '„link“ oder „text“ fehlt.');
      if (link && !/^https?:$/.test(URL.parse(link)?.protocol)) throw bad(400, '„link“ muss mit http:// oder https:// beginnen.');
      if (job && job.length < 120) throw bad(400, 'Der Anzeigentext ist sehr kurz. Schick die ganze Anzeige.');
      const id = b.profile === undefined ? activeId(me) : text(b.profile, 'profile', 64); if (!id) throw bad(409, 'Es gibt noch kein Profil. Leg zuerst eins an.');
      const p = { ...emptyProfile(), ...JSON.parse(profile(me, id).json) }; if (!p.name || !p.stations.length && !p.skills) throw bad(409, 'Das Profil braucht einen Namen und mindestens eine Station oder Kenntnis.');
      // Anzeige lesen, Anschreiben, Lebenslauf: drei Anfragen.
      return aiFor(req, res, me, 3, async (ai, signal) => {
        const ask = (prompt, o = {}) => ai({ prompt, web: !!o.webSearch, images: [] }, o.signal);
        const a = await globalThis.Generate(ask, { server: true }).create({ p, profile: id, link, text: job, design: apps(me)[0]?.design, signal }).catch(e => { throw e.code ? bad(422, e.message + (e.code === 'no_job' && !job ? ' Schick den Anzeigentext als „text“.' : '')) : e; });
        saveDoc(me, a.id, a); return { ...a, updated: now() };
      });
    }
  };
}
