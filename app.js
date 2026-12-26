/* Agenda — web app installabile collegata a Google Calendar.
 * Nessuna dipendenza, nessun server: gira tutta nel browser.
 * Due "sorgenti dati": Demo (dati finti salvati nel dispositivo) e Google Calendar (API ufficiali).
 */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// Colori calendari: solo blu e toni affini, niente rosso.
const PALETTE = ['#3F679E', '#1F3A68', '#8FA9CF', '#6FB3BC', '#4A90D9', '#12233F', '#5E7FB0', '#0E4A57'];
const TIPI = { lavoro: 'Lavoro', clienti: 'Clienti', personale: 'Privato', viaggi: 'Viaggi', festivita: 'Festività' };
const isWork = t => t === 'lavoro' || t === 'clienti';
const ICONS = {
  car: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 10V8l1.5-3.5h8L13.5 8v2M2.5 10h11v2.5h-11zM4.5 12.5v1M11.5 12.5v1"/><circle cx="5" cy="10.5" r=".6"/><circle cx="11" cy="10.5" r=".6"/></svg>',
  pin: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 14.5s4.5-4.3 4.5-8a4.5 4.5 0 0 0-9 0c0 3.7 4.5 8 4.5 8z"/><circle cx="8" cy="6.5" r="1.6"/></svg>',
  rep: '<svg class="ico rp" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Si ripete"><path d="M2.5 7.5a5.5 5.5 0 0 1 9.6-3.2l1.4 1.5M13.5 2.5v3.3h-3.3M13.5 8.5a5.5 5.5 0 0 1-9.6 3.2l-1.4-1.5M2.5 13.5v-3.3h3.3"/></svg>',
  work: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1.5" y="4.5" width="13" height="9" rx="1.5"/><path d="M5.5 4.5V3a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5M1.5 8.5h13"/></svg>',
  home: '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 7.5 8 2.5l6 5M3.5 6.5V13.5h9V6.5"/><path d="M6.5 13.5v-4h3v4"/></svg>',
};
// Fascia oraria visibile nelle viste giorno/settimana
const START_H = 6, END_H = 22;
const SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly';
const API = 'https://www.googleapis.com/calendar/v3';
const LS = {
  clientId: 'agenda.clientId', mode: 'agenda.mode', view: 'agenda.view',
  hidden: 'agenda.hiddenCals', calTypes: 'agenda.calTypes', rules: 'agenda.rules', demo: 'agenda.demoEvents', token: 'agenda.token', resume: 'agenda.resume',
};

/* ---------------- Date ---------------- */
const pad = n => String(n).padStart(2, '0');
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfWeek = d => { const x = startOfDay(d); return addDays(x, -((x.getDay() + 6) % 7)); }; // lunedì
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const at = (dateStr, timeStr) => { const d = parseYmd(dateStr); const [h, m] = (timeStr || '00:00').split(':').map(Number); d.setHours(h, m, 0, 0); return d; };
const fmt = (d, o) => d.toLocaleDateString('it-IT', o);
const isWeekend = d => d.getDay() === 0 || d.getDay() === 6;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- Sorgente DEMO ---------------- */
const Demo = {
  name: 'demo',
  async listCalendars() {
    return [
      { id: 'personale', summary: 'Personale', primary: true, writable: true },
      { id: 'lavoro', summary: 'Lavoro', writable: true },
      { id: 'viaggi', summary: 'Camper & viaggi', writable: true },
    ];
  },
  _load() {
    const raw = localStorage.getItem(LS.demo);
    const list = raw ? JSON.parse(raw) : demoSeed();
    if (!raw) localStorage.setItem(LS.demo, JSON.stringify(list));
    return list.map(e => ({ ...e, start: new Date(e.start), end: new Date(e.end), ...(e.original ? { original: new Date(e.original) } : {}) }));
  },
  _save(list) { localStorage.setItem(LS.demo, JSON.stringify(list)); },
  _id: () => 'd' + Date.now() + Math.random().toString(36).slice(2, 6),
  // le singole date di una serie, tolte quelle eliminate o modificate a parte (skip)
  _expand(m, min, max) {
    const from = addDays(min, -Recur.daysBetween(m.start, m.end) - 1);
    return Recur.between(Recur.parse(m.recurrence, m.start), m.start, from, max).filter(d => !(m.skip || []).includes(ymd(d))).map(d => {
      const { recurrence, skip, ...e } = m, sp = Recur.moveSpan(d, m);
      return { ...e, ...sp, id: m.id + '_' + ymd(d), seriesId: m.id, original: sp.start, recurring: true };
    });
  },
  async listEvents(min, max, calIds) {
    return this._load().filter(e => calIds.includes(e.calendarId))
      .flatMap(e => e.recurrence ? this._expand(e, min, max) : [e]).filter(e => e.start < max && e.end > min);
  },
  async create(calId, data) {
    this._save([...this._load(), { ...data, id: this._id(), calendarId: calId }]);
  },
  async update(ev, calId, data) {
    const list = this._load();
    if (list.some(e => e.id === ev.id)) return this._save(list.map(e => e.id === ev.id ? { ...e, ...data, calendarId: calId } : e));
    this._skip(list, ev); // una sola data della serie: diventa un'eccezione
    list.push({ ...data, id: this._id(), calendarId: calId, seriesId: ev.seriesId, original: ev.original, recurring: true });
    this._save(list);
  },
  async remove(ev) {
    const list = this._load();
    if (!list.some(e => e.id === ev.id)) this._skip(list, ev);
    this._save(list.filter(e => e.id !== ev.id));
  },
  _skip(list, ev) { const m = list.find(e => e.id === ev.seriesId); m.skip = [...(m.skip || []), ymd(ev.original)]; },

  async getSeries(ev) { return this._load().find(e => e.id === ev.seriesId); },
  _merge(m, data, ch, p) {
    const out = { ...m };
    ['title', 'location', 'description', 'tipo', 'travel', 'attendees', 'reminders'].forEach(k => { if (ch[k]) out[k] = data[k]; });
    if (p.span) Object.assign(out, p.span);
    if (p.recurrence) out.recurrence = p.recurrence.length ? p.recurrence : undefined;
    return out;
  },
  async saveSeries(ev, m, calId, data, ch, p) {
    const moved = p.span || p.recurrence;
    this._save(this._load().filter(e => !(moved && e.seriesId === m.id))
      .map(e => e.id === m.id ? { ...this._merge(m, data, ch, p), calendarId: calId } : e.seriesId === m.id ? { ...e, calendarId: calId } : e));
  },
  async splitSeries(ev, m, calId, data, ch, p) {
    await this.cutSeries(ev, m, p.old);
    this._save([...this._load(), { ...this._merge(m, data, ch, p), id: this._id(), calendarId: calId, skip: [] }]);
  },
  async cutSeries(ev, m, recurrence) {
    this._save(this._load().filter(e => !(e.seriesId === m.id && e.original >= ev.original)).map(e => e.id === m.id ? { ...e, recurrence } : e));
  },
  async removeSeries(ev) { this._save(this._load().filter(e => e.id !== ev.seriesId && e.seriesId !== ev.seriesId)); },
};

function demoSeed() {
  const w = startOfWeek(new Date());
  const t = (day, h, m, durMin, title, cal, extra = {}) => {
    const s = addDays(w, day); s.setHours(h, m, 0, 0);
    return { id: 'seed' + Math.random().toString(36).slice(2), calendarId: cal, title, start: s, end: new Date(+s + durMin * 60000), allDay: false, ...extra };
  };
  const a = (day, days, title, cal) => ({ id: 'seed' + Math.random().toString(36).slice(2), calendarId: cal, title, start: addDays(w, day), end: addDays(w, day + days), allDay: true });
  return [
    t(0, 9, 0, 60, 'Revisione portafoglio – famiglia B.', 'lavoro', { location: 'Filiale', tipo: 'clienti' }),
    t(0, 11, 30, 30, 'Call comitato investimenti', 'lavoro'),
    t(0, 13, 0, 90, 'Pranzo con cliente', 'lavoro', { location: 'Centro', tipo: 'clienti' }),
    t(1, 8, 30, 60, 'Questionario MiFID – rinnovo', 'lavoro'),
    t(1, 18, 30, 60, 'Palestra', 'personale', { recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU'] }),
    t(2, 10, 0, 120, 'Incontro nuova famiglia', 'lavoro', { tipo: 'clienti' }),
    t(2, 10, 30, 30, 'Telefonata banca depositaria', 'lavoro'),
    t(3, 15, 0, 45, 'Tagliando camper', 'viaggi', { location: 'Officina' }),
    t(4, 9, 30, 60, 'Report mensile clienti', 'lavoro'),
    t(4, 20, 30, 120, 'Cena con amici', 'personale'),
    t(6, 15, 0, 120, 'Sampdoria in casa', 'personale', { location: 'Marassi' }),
    a(5, 2, 'Weekend in camper – Langhe', 'viaggi'),
    t(9, 9, 0, 60, 'Ribilanciamento portafogli', 'lavoro'),
    a(12, 1, 'Ferie', 'personale'),
  ];
}

/* ---------------- Sorgente GOOGLE CALENDAR ---------------- *
 * Accesso con il flusso OAuth "a reindirizzamento" (niente popup): funziona anche
 * dall'app installata su iPhone. Il permesso dura un'ora, poi l'app lo rinnova
 * tornando un attimo sulla pagina di Google (di solito senza chiedere nulla).
 */
const Google = {
  name: 'google',
  token: null,
  redirectUri() { return location.origin + location.pathname.replace(/index\.html$/, ''); },

  signIn(silent = false) {
    const clientId = localStorage.getItem(LS.clientId);
    if (!clientId) throw new Error('Manca l\'ID client di Google (Impostazioni).');
    const st = Math.random().toString(36).slice(2);
    sessionStorage.setItem('agenda.oauthState', st);
    localStorage.setItem(LS.resume, JSON.stringify({ view: state.view, date: ymd(state.date) }));
    const p = new URLSearchParams({
      client_id: clientId, redirect_uri: this.redirectUri(), response_type: 'token',
      scope: SCOPES, include_granted_scopes: 'true', state: st,
    });
    if (silent) p.set('prompt', 'none');
    const hint = localStorage.getItem('agenda.loginHint');
    if (hint) p.set('login_hint', hint);
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
    return new Promise(() => {}); // la pagina sta per essere lasciata
  },

  // Al ritorno da Google il token arriva nell'hash dell'URL.
  handleRedirect() {
    if (!location.hash.includes('access_token') && !location.hash.includes('error=')) return null;
    const h = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    const expected = sessionStorage.getItem('agenda.oauthState');
    if (expected && h.get('state') !== expected) return { error: 'Risposta di Google non valida, riprova.' };
    const err = h.get('error');
    // Rinnovo silenzioso fallito (tipico su iPhone, dove l'app installata perde la sessione Google):
    // invece di scollegare, riprova una volta con l'accesso normale, che di solito è un tocco solo.
    if (err && err !== 'access_denied' && !sessionStorage.getItem('agenda.retried')) {
      sessionStorage.setItem('agenda.retried', '1');
      return { retry: true };
    }
    if (err) { sessionStorage.setItem('agenda.authFailed', '1'); return { error: h.get('error') === 'access_denied' ? 'Accesso negato.' : 'Accesso non riuscito (' + h.get('error') + ').' }; }
    sessionStorage.removeItem('agenda.authFailed'); sessionStorage.removeItem('agenda.retried');
    const tok = { value: h.get('access_token'), exp: Date.now() + (Number(h.get('expires_in')) - 120) * 1000 };
    localStorage.setItem(LS.token, JSON.stringify(tok));
    localStorage.setItem(LS.mode, 'google');
    return { ok: true };
  },

  loadToken() {
    const t = JSON.parse(localStorage.getItem(LS.token) || 'null');
    this.token = t && t.exp > Date.now() ? t.value : null;
    return !!this.token;
  },

  signOut() {
    if (this.token) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(this.token), { method: 'POST' }).catch(() => {});
    this.token = null; localStorage.removeItem(LS.token);
  },

  async api(path, opts = {}) {
    if (!this.loadToken()) {
      if (sessionStorage.getItem('agenda.authFailed')) throw new Error('Sessione Google scaduta: apri Impostazioni e tocca "Accedi di nuovo".');
      return this.signIn(true);
    }
    const r = await fetch(API + path, { ...opts, headers: { Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json' } });
    if (r.status === 401) { localStorage.removeItem(LS.token); return this.signIn(true); }
    if (!r.ok) {
      let msg = r.status + '';
      try { msg = (await r.json()).error.message; } catch { /* */ }
      throw new Error('Google Calendar: ' + msg);
    }
    return r.status === 204 ? null : r.json();
  },

  async listCalendars() {
    const r = await this.api('/users/me/calendarList?minAccessRole=reader&maxResults=250');
    return r.items
      .filter(c => { if (c.primary && c.id.includes('@')) localStorage.setItem('agenda.loginHint', c.id); return true; })
      .sort((a, b) => (b.primary ? 1 : 0) - (a.primary ? 1 : 0))
      .map(c => ({ id: c.id, summary: c.summaryOverride || c.summary, primary: !!c.primary, writable: ['owner', 'writer'].includes(c.accessRole) }));
  },

  async listEvents(min, max, calIds) {
    const all = await Promise.all(calIds.map(async id => {
      const out = []; let pageToken = '';
      do {
        const q = new URLSearchParams({ timeMin: min.toISOString(), timeMax: max.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '2500' });
        if (pageToken) q.set('pageToken', pageToken);
        const r = await this.api(`/calendars/${encodeURIComponent(id)}/events?${q}`);
        out.push(...r.items.filter(e => e.status !== 'cancelled').map(e => fromGoogle(e, id)));
        pageToken = r.nextPageToken;
      } while (pageToken);
      return out;
    }));
    return all.flat();
  },

  async create(calId, data) {
    const su = data.sendInvite && data.attendees.length ? 'all' : 'none';
    await this.api(`/calendars/${encodeURIComponent(calId)}/events?sendUpdates=${su}`, { method: 'POST', body: JSON.stringify(toGoogle(data)) });
  },
  async update(ev, calId, data) {
    let id = ev.id;
    if (calId !== ev.calendarId) { // spostamento su un altro calendario
      const moved = await this.api(`/calendars/${encodeURIComponent(ev.calendarId)}/events/${encodeURIComponent(id)}/move?destination=${encodeURIComponent(calId)}`, { method: 'POST' });
      id = moved.id;
    }
    const su = data.sendInvite && data.attendees.length ? 'all' : 'none';
    await this.api(`/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(id)}?sendUpdates=${su}`, { method: 'PATCH', body: JSON.stringify(toGoogle(data, ev)) });
  },
  async remove(ev) {
    await this.api(`/calendars/${encodeURIComponent(ev.calendarId)}/events/${encodeURIComponent(ev.id)}`, { method: 'DELETE' });
  },

  /* Serie ricorrenti: Google tiene un evento "madre" con la regola, le singole date sono copie calcolate. */
  _ev(calId, id = '') { return `/calendars/${encodeURIComponent(calId)}/events${id ? '/' + encodeURIComponent(id) : ''}`; },
  async getSeries(ev) {
    const raw = await this.api(this._ev(ev.calendarId, ev.seriesId));
    const m = fromGoogle(raw, ev.calendarId);
    return { start: m.start, end: m.end, allDay: m.allDay, recurrence: raw.recurrence || [], raw };
  },
  // Porta sull'evento madre solo i campi davvero cambiati: il resto della serie resta com'era.
  _merge(raw, data, ch, p) {
    const g = toGoogle({ ...data, ...(p.span || {}) }, { attendeesRaw: raw.attendees || [] });
    const out = { ...raw }, priv = {};
    if (ch.title) out.summary = g.summary;
    if (ch.location) out.location = g.location;
    if (ch.description) out.description = g.description;
    if (ch.reminders) out.reminders = g.reminders;
    if (ch.attendees) out.attendees = g.attendees || [];
    if (ch.tipo) priv.agendaTipo = g.extendedProperties.private.agendaTipo;
    if (ch.travel) priv.agendaViaggio = g.extendedProperties.private.agendaViaggio;
    out.extendedProperties = { ...raw.extendedProperties, private: { ...(raw.extendedProperties || {}).private, ...priv } };
    if (p.span) { out.start = g.start; out.end = g.end; }
    if (p.recurrence) { if (p.recurrence.length) out.recurrence = p.recurrence; else delete out.recurrence; }
    return out;
  },
  _q(data) { return `?supportsAttachments=true&conferenceDataVersion=1&sendUpdates=${data.sendInvite && data.attendees.length ? 'all' : 'none'}`; },
  async saveSeries(ev, m, calId, data, ch, p) {
    let raw = m.raw;
    if (calId !== ev.calendarId) raw = await this.api(this._ev(ev.calendarId, ev.seriesId) + '/move?destination=' + encodeURIComponent(calId), { method: 'POST' });
    await this.api(this._ev(calId, raw.id) + this._q(data), { method: 'PUT', body: JSON.stringify(this._merge(raw, data, ch, p)) });
  },
  // "Da qui in poi": prima nasce la nuova serie, poi si accorcia la vecchia. Se il secondo passo fallisce si torna indietro.
  async splitSeries(ev, m, calId, data, ch, p) {
    const full = this._merge(m.raw, data, ch, p), body = {};
    ['summary', 'description', 'location', 'colorId', 'visibility', 'transparency', 'attendees', 'reminders', 'extendedProperties', 'conferenceData',
      'attachments', 'source', 'guestsCanInviteOthers', 'guestsCanModify', 'guestsCanSeeOtherGuests', 'start', 'end', 'recurrence']
      .forEach(k => { if (full[k] !== undefined) body[k] = full[k]; });
    const made = await this.api(this._ev(calId) + this._q(data), { method: 'POST', body: JSON.stringify(body) });
    try { await this.cutSeries(ev, m, p.old, data); }
    catch (err) { await this.api(this._ev(calId, made.id), { method: 'DELETE' }).catch(() => {}); throw err; }
  },
  async cutSeries(ev, m, recurrence, data) {
    await this.api(this._ev(ev.calendarId, ev.seriesId) + (data ? this._q(data) : ''), { method: 'PATCH', body: JSON.stringify({ recurrence }) });
  },
  async removeSeries(ev) { await this.api(this._ev(ev.calendarId, ev.seriesId), { method: 'DELETE' }); },
};

function fromGoogle(e, calId) {
  const allDay = !!e.start.date;
  return {
    id: e.id, calendarId: calId, title: e.summary || '(senza titolo)', allDay,
    start: allDay ? parseYmd(e.start.date) : new Date(e.start.dateTime),
    end: allDay ? parseYmd(e.end.date) : new Date(e.end.dateTime),
    location: e.location || '', description: e.description || '',
    recurring: !!e.recurringEventId, seriesId: e.recurringEventId || null,
    original: e.originalStartTime ? (e.originalStartTime.date ? parseYmd(e.originalStartTime.date) : new Date(e.originalStartTime.dateTime)) : null,
    readOnly: e.locked || false,
    tipo: e.extendedProperties?.private?.agendaTipo || null,
    travel: e.extendedProperties?.private?.agendaViaggio || 'auto',
    attendeesRaw: e.attendees || [],
    attendees: (e.attendees || []).filter(a => !a.self && !a.resource).map(a => a.email),
    reminders: e.reminders && e.reminders.useDefault === false ? (e.reminders.overrides || []).map(o => o.minutes) : 'default',
    htmlLink: e.htmlLink || '',
  };
}
function toGoogle(d, orig) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const base = { summary: d.title, location: d.location || '', description: d.description || '',
    extendedProperties: { private: { agendaTipo: d.tipo || '', agendaViaggio: d.travel || 'auto' } },
    reminders: d.reminders === 'default' ? { useDefault: true } : { useDefault: false, overrides: d.reminders.map(m => ({ method: 'popup', minutes: m })) } };
  // partecipanti: tengo le voci originali (risposte, organizzatore) e aggiungo le nuove
  const raw = (orig && orig.attendeesRaw) || [];
  if (d.attendees.length || raw.length) {
    const keep = raw.filter(a => a.self || a.resource || d.attendees.includes(a.email));
    const extra = d.attendees.filter(m => !keep.some(a => a.email === m)).map(email => ({ email }));
    base.attendees = [...keep, ...extra];
  }
  if (d.recurrence) base.recurrence = d.recurrence;
  if (d.allDay) return { ...base, start: { date: ymd(d.start) }, end: { date: ymd(d.end) } };
  return { ...base, start: { dateTime: d.start.toISOString(), timeZone: tz }, end: { dateTime: d.end.toISOString(), timeZone: tz } };
}

/* ---------------- Stato ---------------- */
const state = {
  view: localStorage.getItem(LS.view) || (matchMedia('(max-width: 600px)').matches ? 'day' : 'week'),
  date: startOfDay(new Date()),
  backend: Demo,
  calendars: [],
  hidden: new Set(JSON.parse(localStorage.getItem(LS.hidden) || '[]')),
  events: [],
  loadSeq: 0,
  listMode: localStorage.getItem('agenda.listMode') || 'grid',
  filter: 'tutti', // filtro vista giorno: tutti | lavoro | personale
};
const calColor = id => { const i = state.calendars.findIndex(c => c.id === id); return PALETTE[(i < 0 ? 0 : i) % PALETTE.length]; };
const calTypes = () => JSON.parse(localStorage.getItem(LS.calTypes) || '{}');
function calType(id) {
  const t = calTypes()[id]; if (t) return t;
  const c = state.calendars.find(x => x.id === id) || {};
  if (c.primary) return 'auto';
  if (/#holiday@|holiday|festivit/i.test(id + ' ' + (c.summary || ''))) return 'festivita';
  if (/client/i.test(c.summary || '')) return 'clienti';
  if (/lavor|work|uffic|banca/i.test(c.summary || '')) return 'lavoro';
  if (/viagg|camper|travel|trip/i.test(c.summary || '')) return 'viaggi';
  return 'personale';
}
const typeOf = ev => {
  if (ev.tipo) return ev.tipo; // scelto a mano: vince sempre
  const ct = calType(ev.calendarId);
  return ct === 'auto' ? autoType(ev) : ct;
};

/* ---------------- Regole automatiche lavoro / privato ----------------
 * Ordine: nome cliente → Clienti; parola privata → Privato; parola di lavoro → Lavoro;
 * altrimenti, se cade in orario d'ufficio (lun-ven) → Lavoro, se no → Privato.
 * Le regole sono salvate dentro Google Calendar (un evento nascosto del 1/1/2000),
 * così valgono uguali su iPhone e Mac. Nel codice ci sono solo parole generiche.
 */
const Rules = {
  data: null, eventId: null,
  defaults: () => ({
    clienti: [],
    lavoro: ['cliente', 'clienti', 'portafoglio', 'mifid', 'fido', 'conto', 'conti', 'deposito', 'bonifico', 'successione',
      'audit', 'contratto', 'ramo i', 'estinzione', 'erogazione', 'finanziamento', 'pratica', 'modulistica', 'moduli', 'firme',
      'revoca', 'deroga', 'accrediti', 'prelievi', 'operazione', 'switch', 'tassazione', 'istruttoria', 'ufficio', 'filiale',
      'banca', 'riunione', 'call', 'comitato', 'report', 'avv', 'avvocato', 'commercialista', 'notaio'],
    privato: ['samp', 'sampdoria', 'stadio', 'tv', 'partita', 'cena', 'pranzo', 'aperitivo', 'camper', 'rimessaggio', 'caravan',
      'camping', 'scuola', 'ripetizioni', 'caldaia', 'casa', 'pulizie', 'spesa', 'pacco', 'pacchi', 'locker', 'toelettatura',
      'barberia', 'barbiere', 'parrucchiere', 'gas', 'luce', 'bolletta', 'assicurazione', 'scooter', 'tagliando', 'medico',
      'dentista', 'ospedale', 'visita', 'occhiali', 'palestra', 'ferie', 'anniversario', 'compleanno', 'tecnomat', 'pellets',
      'reservation', 'vacanza', 'weekend'],
    orario: { on: true, da: '07:30', a: '19:00' },
    viaggio: { on: true, min: 20 },
  }),
  load() {
    const d = this.defaults();
    try { Object.assign(d, JSON.parse(localStorage.getItem(LS.rules) || '{}')); } catch { /* */ }
    this.data = d;
  },
  async pull() {
    if (state.backend !== Google) return;
    try {
      const r = await Google.api('/calendars/primary/events?privateExtendedProperty=' + encodeURIComponent('agendaSettings=1') + '&maxResults=5');
      const ev = r.items && r.items[0];
      if (!ev) { this.eventId = null; return; }
      const p = ev.extendedProperties.private; let json = '';
      for (let i = 0; p['r' + i] != null; i++) json += p['r' + i];
      this.eventId = ev.id;
      localStorage.setItem(LS.rules, json); this.load();
    } catch { /* restano le regole locali */ }
  },
  async save(d) {
    const json = JSON.stringify(d);
    localStorage.setItem(LS.rules, json); this.load();
    if (state.backend !== Google) return;
    const priv = { agendaSettings: '1' };
    for (let i = 0; i * 900 < json.length; i++) priv['r' + i] = json.slice(i * 900, (i + 1) * 900);
    const body = { summary: 'Impostazioni app Agenda (non cancellare)', start: { date: '2000-01-01' }, end: { date: '2000-01-02' },
      transparency: 'transparent', visibility: 'private', extendedProperties: { private: priv } };
    if (this.eventId) await Google.api(`/calendars/primary/events/${encodeURIComponent(this.eventId)}`, { method: 'PUT', body: JSON.stringify(body) });
    else this.eventId = (await Google.api('/calendars/primary/events', { method: 'POST', body: JSON.stringify(body) })).id;
  },
};
const norm = t => ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const toMin = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
function autoType(ev) {
  const R = Rules.data || (Rules.load(), Rules.data);
  const t = norm(ev.title + ' ' + (ev.location || ''));
  const has = list => (list || []).some(k => { const n = norm(k).trim(); return n && t.includes(' ' + n + ' '); });
  if (has(R.clienti)) return 'clienti';
  if (has(R.privato)) return 'personale';
  if (has(R.lavoro)) return 'lavoro';
  if (R.orario && R.orario.on && !ev.allDay && ev.start) {
    const wd = ev.start.getDay(), m = ev.start.getHours() * 60 + ev.start.getMinutes();
    if (wd >= 1 && wd <= 5 && m >= toMin(R.orario.da) && m < toMin(R.orario.a)) return 'lavoro';
  }
  return 'personale';
}
const visibleCalIds = () => state.calendars.filter(c => !state.hidden.has(c.id)).map(c => c.id);

function range() {
  if (state.view === 'day') return [state.date, addDays(state.date, 1)];
  if (state.view === 'week') { const s = startOfWeek(state.date); return [s, addDays(s, 7)]; }
  if (state.view === 'list') { const s = startOfDay(state.date); return [s, addDays(s, 28)]; }
  const first = new Date(state.date.getFullYear(), state.date.getMonth(), 1);
  const s = startOfWeek(first);
  return [s, addDays(s, 42)];
}

async function load() {
  const seq = ++state.loadSeq;
  document.body.classList.add('loading');
  try {
    if (!state.calendars.length) { state.calendars = await state.backend.listCalendars(); await Rules.pull(); }
    const [a, b] = range();
    const evs = await state.backend.listEvents(a, b, visibleCalIds());
    if (seq !== state.loadSeq) return;
    state.events = evs.sort((x, y) => x.start - y.start);
    state.lastSync = new Date();
    if (!state.sideBooted) { state.sideBooted = true; refreshSide(); }
  } catch (e) {
    toast(e.message || String(e));
  } finally {
    if (seq === state.loadSeq) document.body.classList.remove('loading');
  }
  render();
}

/* ---------------- Render ---------------- */
function render() {
  $$('.views button').forEach(b => b.classList.toggle('active', b.dataset.view === state.view));
  const d = state.date;
  if (state.view === 'day') $('#period').textContent = fmt(d, { weekday: 'short', day: 'numeric', month: 'long' });
  else if (state.view === 'month') $('#period').textContent = fmt(d, { month: 'long', year: 'numeric' });
  else if (state.view === 'list') {
    const e = addDays(d, 27);
    $('#period').textContent = `${d.getDate()} ${fmt(d, { month: 'short' })} – ${e.getDate()} ${fmt(e, { month: 'short', year: 'numeric' })}`;
  } else {
    const s = startOfWeek(d), e = addDays(s, 6);
    $('#period').textContent = s.getMonth() === e.getMonth()
      ? `${s.getDate()}–${e.getDate()} ${fmt(e, { month: 'long', year: 'numeric' })}`
      : `${s.getDate()} ${fmt(s, { month: 'short' })} – ${e.getDate()} ${fmt(e, { month: 'short', year: 'numeric' })}`;
  }
  const main = $('#main');
  const old = $('.tscroll', main);
  state.keepScroll = old && main.dataset.key === state.view + ymd(state.date) ? old.scrollTop : null;
  main.dataset.key = state.view + ymd(state.date);
  main.innerHTML = '';
  if (state.view === 'month') main.append(renderMonth());
  else if (state.view === 'list') main.append(renderList());
  else main.append(renderTime(state.view === 'day' ? [d] : [...Array(7)].map((_, i) => addDays(startOfWeek(d), i))));
  renderBanner();
  renderSide();
}

/* ---------------- Pannello laterale: mini mese + calendari ---------------- */
let miniMonth = null; // mese mostrato nel mini calendario (se diverso da quello corrente)
const isoWeek = d => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
};

/* ---- Meteo Genova (Open-Meteo, gratuito, senza chiave) ---- */
const WX = { data: null, at: 0 };
const WX_ICONS = {
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  part: '<circle cx="9" cy="9" r="3.5"/><path d="M9 2.5v1.5M2.5 9H4M4.4 4.4l1.1 1.1M13.6 4.4l-1.1 1.1"/><path d="M8 19h9.5a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 8 19z"/>',
  cloud: '<path d="M6.5 18.5h11a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.7 1.4A3.4 3.4 0 0 0 6.5 18.5z"/>',
  fog: '<path d="M6.5 13.5h11a4 4 0 0 0-1-7.9 5.5 5.5 0 0 0-10 1.6A3 3 0 0 0 6.5 13.5zM4 17h16M6 20.5h12"/>',
  rain: '<path d="M6.5 14.5h11a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.7 1.4A3.4 3.4 0 0 0 6.5 14.5z"/><path d="M8 17.5l-1 3M12 17.5l-1 3M16 17.5l-1 3"/>',
  snow: '<path d="M6.5 14.5h11a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.7 1.4A3.4 3.4 0 0 0 6.5 14.5z"/><path d="M8 18v.01M12 19.5v.01M16 18v.01M10 21.5v.01M14 21.5v.01"/>',
  storm: '<path d="M6.5 14.5h11a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.7 1.4A3.4 3.4 0 0 0 6.5 14.5z"/><path d="M12.5 15.5l-2 3.5h3l-2 3.5"/>',
};
const wxKind = c => c === 0 ? 'sun' : c <= 2 ? 'part' : c === 3 ? 'cloud' : c <= 48 ? 'fog' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : c >= 95 ? 'storm' : 'rain';
const WX_NAMES = { sun: 'Sereno', part: 'Poco nuvoloso', cloud: 'Nuvoloso', fog: 'Nebbia', rain: 'Pioggia', snow: 'Neve', storm: 'Temporale' };
const wxSvg = (k, size = 14) => `<svg class="wx" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${WX_NAMES[k]}"><title>${WX_NAMES[k]}</title>${WX_ICONS[k]}</svg>`;
function wxFor(d) {
  if (!WX.data) return null;
  const i = WX.data.daily.time.indexOf(ymd(d));
  if (i < 0) return null;
  const k = wxKind(WX.data.daily.weather_code[i]);
  return { k, max: Math.round(WX.data.daily.temperature_2m_max[i]), min: Math.round(WX.data.daily.temperature_2m_min[i]), rain: WX.data.daily.precipitation_probability_max?.[i] };
}
async function loadWeather() {
  if (WX.data && Date.now() - WX.at < 3 * 36e5) return;
  try {
    const cached = JSON.parse(localStorage.getItem('agenda.wx') || 'null');
    if (cached && Date.now() - cached.at < 3 * 36e5) { Object.assign(WX, cached); return; }
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=44.41&longitude=8.93&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FRome&forecast_days=7');
    if (!r.ok) return;
    WX.data = await r.json(); WX.at = Date.now();
    localStorage.setItem('agenda.wx', JSON.stringify(WX));
  } catch { /* offline: niente meteo */ }
}

/* ---- Impegni per il pannello (da inizio settimana a +60 giorni) ---- */
const SIDE = { events: [], at: 0 };
async function loadSideEvents(force) {
  if (!force && Date.now() - SIDE.at < 5 * 60000) return;
  try {
    const a = startOfWeek(new Date()), b = addDays(new Date(), 60);
    SIDE.events = (await state.backend.listEvents(a, b, visibleCalIds())).sort((x, y) => x.start - y.start);
    SIDE.at = Date.now();
  } catch { /* */ }
}
async function refreshSide(force) {
  await Promise.all([loadWeather(), loadSideEvents(force)]);
  renderSide(); render(); maybeMorning();
}

function renderSide() {
  if (!$('#side') || getComputedStyle($('#side')).display === 'none') return;
  const ref = miniMonth || new Date(state.date.getFullYear(), state.date.getMonth(), 1);
  $('#miniTitle').textContent = fmt(ref, { month: 'long', year: 'numeric' });
  const g = $('#miniGrid'); g.innerHTML = '';
  ['', 'L', 'M', 'M', 'G', 'V', 'S', 'D'].forEach(n => g.insertAdjacentHTML('beforeend', `<span class="dw">${n}</span>`));
  const s = startOfWeek(ref), today = new Date();
  const [ra, rb] = range();
  const busy = new Set([...state.events, ...SIDE.events].map(e => ymd(e.start)));
  for (let i = 0; i < 42; i++) {
    const d = addDays(s, i);
    if (i % 7 === 0) {
      const wk = document.createElement('span'); wk.className = 'wkn'; wk.textContent = isoWeek(d);
      wk.title = 'Settimana ' + isoWeek(d); g.append(wk);
    }
    const b = document.createElement('button');
    const w = wxFor(d);
    b.innerHTML = `<span class="n">${d.getDate()}</span>${w ? wxSvg(w.k, 13) : ''}`;
    b.className = [d.getMonth() !== ref.getMonth() ? 'out' : '', sameDay(d, today) ? 'today' : '',
      state.view !== 'month' && d >= ra && d < rb ? 'sel' : '', busy.has(ymd(d)) ? 'has' : '', w ? 'haswx' : ''].join(' ');
    b.setAttribute('aria-label', fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }) + (w ? ', ' + WX_NAMES[w.k] + ' ' + w.max + '°' : ''));
    b.onclick = () => { state.date = d; miniMonth = null; load(); };
    g.append(b);
  }

  // Meteo 7 giorni
  if (WX.data) {
    $('#sideWeather').hidden = false;
    $('#wxStrip').innerHTML = WX.data.daily.time.map((t, i) => {
      const d = parseYmd(t), w = wxFor(d);
      return `<div class="wxd${sameDay(d, today) ? ' wxnow' : ''}"><span>${i === 0 ? 'Oggi' : fmt(d, { weekday: 'short' }).slice(0, 3)}</span>${wxSvg(w.k, 20)}<b>${w.max}°</b><small>${w.min}°</small></div>`;
    }).join('');
  }

  // Oggi
  const now = new Date();
  const todays = SIDE.events.filter(e => e.start < addDays(startOfDay(now), 1) && e.end > startOfDay(now));
  $('#todayLbl').textContent = 'Oggi · ' + fmt(now, { weekday: 'long', day: 'numeric', month: 'long' });
  const nextEv = SIDE.events.find(e => !e.allDay && e.start > now);
  const tb = $('#sideToday'); tb.innerHTML = '';
  if (!todays.length) tb.innerHTML = '<p class="side-empty">Nessun impegno oggi.</p>';
  todays.forEach(ev => {
    const tp = typeOf(ev), past = ev.end < now, cur = ev.start <= now && ev.end > now;
    const el = document.createElement('button');
    el.className = 'st ' + tp + (past ? ' past' : '') + (cur ? ' cur' : '') + (ev === nextEv ? ' next' : '');
    el.innerHTML = `<span class="mk"></span><span class="sh">${ev.allDay ? 'giorno' : hm(ev.start)}</span><span class="sx">${esc(ev.title)}</span>`;
    el.onclick = () => openEvent(ev);
    tb.append(el);
  });
  if (nextEv) {
    const mins = Math.round((nextEv.start - now) / 60000);
    const when = mins < 60 ? `tra ${mins} min` : sameDay(nextEv.start, now) ? `tra ${Math.floor(mins / 60)} h ${mins % 60} min`
      : fmt(nextEv.start, { weekday: 'long', day: 'numeric' }) + ' alle ' + hm(nextEv.start);
    tb.insertAdjacentHTML('beforeend', `<p class="side-next">Prossimo: <b>${esc(nextEv.title)}</b> · ${when}</p>`);
  }

  // Riepilogo settimana
  const ws = startOfWeek(now), we = addDays(ws, 7);
  const wk = SIDE.events.filter(e => !e.allDay && e.start >= ws && e.start < we);
  const hrs = f => wk.filter(e => f(typeOf(e))).reduce((t, e) => t + (e.end - e.start) / 36e5, 0);
  const hL = hrs(t => t === 'lavoro'), hC = hrs(t => t === 'clienti'), hP = hrs(t => !isWork(t));
  const nC = wk.filter(e => typeOf(e) === 'clienti').length, tot = hL + hC + hP || 1;
  const f1 = n => (Math.round(n * 10) / 10).toString().replace('.', ',');
  $('#sideWeek').innerHTML = `<div class="wkbar"><i class="b-l" style="width:${hL / tot * 100}%"></i><i class="b-c" style="width:${hC / tot * 100}%"></i><i class="b-p" style="width:${hP / tot * 100}%"></i></div>
    <div class="wkrow"><span><i class="b-l"></i>Lavoro</span><b>${f1(hL)} h</b></div>
    <div class="wkrow"><span><i class="b-c"></i>Clienti · ${nC} appunt.</span><b>${f1(hC)} h</b></div>
    <div class="wkrow"><span><i class="b-p"></i>Privato</span><b>${f1(hP)} h</b></div>
    <div class="wkfoot">Settimana ${isoWeek(now)} · ${wk.length} impegni</div>`;

  // Prossima partita della Samp
  const samp = SIDE.events.find(e => /\bsamp(doria)?\b/i.test(e.title) && e.end > now);
  $('#sideSampBox').hidden = !samp;
  if (samp) {
    const days = Math.round((startOfDay(samp.start) - startOfDay(now)) / 864e5);
    const w = wxFor(samp.start);
    $('#sideSamp').innerHTML = `<b>${esc(samp.title)}</b><span>${fmt(samp.start, { weekday: 'long', day: 'numeric', month: 'long' })}${samp.allDay ? '' : ' · ' + hm(samp.start)}</span><span class="cd">${days === 0 ? 'oggi' : days === 1 ? 'domani' : 'tra ' + days + ' giorni'}${w ? ' · ' + wxSvg(w.k, 13) + ' ' + w.max + '°' : ''}</span>`;
    $('#sideSamp').onclick = () => openEvent(samp);
  }

  $('#sideSyncText').textContent = state.backend === Google
    ? 'Sincronizzato con Google · ' + hm(state.lastSync || new Date()) : 'Dati demo su questo dispositivo';
}

function eventsOn(day) {
  const s = day, e = addDays(day, 1);
  const f = state.view === 'day' ? state.filter : 'tutti';
  return state.events.filter(ev => ev.start < e && ev.end > s &&
    (f === 'tutti' || (f === 'lavoro') === isWork(typeOf(ev))));
}

// Vista verticale: un giorno per fascia, sfondi alterni
function renderList() {
  const outer = document.createElement('div'); outer.className = 'tview';
  const bar = document.createElement('div'); bar.className = 'listbar';
  [['stack', 'Impilati', '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="2.5" width="12" height="3" rx="1"/><rect x="2" y="7" width="12" height="3" rx="1"/><rect x="2" y="11.5" width="12" height="2.5" rx="1"/></svg>'],
   ['grid', 'Affiancati', '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1.5" y="3" width="4" height="10" rx="1"/><rect x="6.5" y="3" width="4" height="10" rx="1"/><rect x="11.5" y="3" width="3" height="10" rx="1"/></svg>']].forEach(([k, l, ic]) => {
    const b = document.createElement('button'); b.innerHTML = ic + l; b.className = state.listMode === k ? 'on' : '';
    b.onclick = () => { state.listMode = k; localStorage.setItem('agenda.listMode', k); render(); };
    bar.append(b);
  });
  const wrap = document.createElement('div'); wrap.className = 'list ' + state.listMode;
  outer.append(bar, wrap);
  const today = new Date();
  for (let i = 0; i < 28; i++) {
    const d = addDays(state.date, i);
    const row = document.createElement('section');
    row.className = 'lday' + (i % 2 ? ' alt' : '') + (sameDay(d, today) ? ' today' : '') + (isWeekend(d) ? ' we' : '');
    const evs = eventsOn(d).sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
    const w = wxFor(d);
    row.innerHTML = `<div class="ldate"><span class="lbl">${fmt(d, { weekday: 'short' })}</span><b>${d.getDate()}</b>${d.getDate() === 1 || i === 0 ? `<span class="lm">${fmt(d, { month: 'short' })}</span>` : ''}${w ? `<span class="lwx">${wxSvg(w.k, 16)}${w.max}°</span>` : ''}</div>`;
    const list = document.createElement('div'); list.className = 'levs';
    if (!evs.length) list.innerHTML = '<div class="lempty">Nessun impegno</div>';
    evs.forEach(ev => {
      const tp = typeOf(ev);
      const el = document.createElement('button'); el.className = 'lev ' + tp;
      el.innerHTML = `<span class="lbar"></span><span class="ltx"><span class="lt">${ev.recurring ? ICONS.rep : ''}${esc(ev.title)}</span><span class="lh">${ev.allDay ? 'Tutto il giorno' : hm(ev.start) + ' – ' + hm(ev.end)}${travelMin(ev) ? ' · parti alle ' + hm(new Date(+ev.start - travelMin(ev) * 60000)) : ''}${ev.location ? ' · ' + esc(ev.location.split('\n')[0]) : ''}</span></span><span class="ltag">${isWork(tp) ? ICONS.work : ICONS.home}${TIPI[tp]}</span>`;
      el.onclick = () => openEvent(ev);
      list.append(el);
    });
    row.onclick = e => { if (e.target === row || e.target.classList.contains('lempty') || e.target.closest('.ldate')) { const s = new Date(d); s.setHours(9, 0, 0, 0); openEvent(null, s); } };
    row.append(list); wrap.append(row);
  }
  return outer;
}

function renderMonth() {
  const wrap = document.createElement('div'); wrap.className = 'month';
  const dow = document.createElement('div'); dow.className = 'dow';
  ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'].forEach(n => dow.insertAdjacentHTML('beforeend', `<div>${n}</div>`));
  const grid = document.createElement('div'); grid.className = 'mgrid';
  const [s] = range(); const today = new Date(); const maxShow = matchMedia('(max-width: 600px)').matches ? 3 : 4;
  for (let i = 0; i < 42; i++) {
    const day = addDays(s, i);
    const cell = document.createElement('div');
    cell.className = 'mcell' + (day.getMonth() !== state.date.getMonth() ? ' out' : '') + (sameDay(day, today) ? ' today' : '') + (isWeekend(day) ? ' weekend' : '');
    cell.innerHTML = `<div class="mnum">${day.getDate()}</div>`;
    const evs = eventsOn(day).sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
    evs.slice(0, maxShow).forEach(ev => {
      const el = document.createElement('div');
      el.className = 'mev ' + typeOf(ev) + (ev.allDay ? ' allday' : '');
      el.style.setProperty('--c', calColor(ev.calendarId));
      el.innerHTML = `<span class="mk"></span><span class="tx">${ev.allDay ? '' : `<span class="t">${hm(ev.start)} </span>`}${esc(ev.title)}</span>`;
      el.title = ev.title;
      el.onclick = e => { e.stopPropagation(); openEvent(ev); };
      cell.append(el);
    });
    if (evs.length > maxShow) cell.insertAdjacentHTML('beforeend', `<div class="more">+${evs.length - maxShow} altri</div>`);
    cell.onclick = () => { state.date = day; setView('day'); };
    grid.append(cell);
  }
  wrap.append(dow, grid);
  return wrap;
}

function renderTime(days) {
  const wrap = document.createElement('div');
  wrap.className = 'tview ' + (days.length > 1 ? 'week' : 'day');
  wrap.style.setProperty('--days', days.length);
  const today = new Date();

  const head = document.createElement('div'); head.className = 'thead';
  head.innerHTML = '<div></div>' + days.map(d => `<div class="dh${sameDay(d, today) ? ' today' : ''}" data-d="${ymd(d)}"><div class="wd">${fmt(d, { weekday: 'short' })}</div><div class="dn">${d.getDate()}</div>${wxFor(d) ? `<div class="hwx">${wxSvg(wxFor(d).k, 14)} ${wxFor(d).max}°</div>` : ''}</div>`).join('');
  head.querySelectorAll('.dh').forEach(h => h.onclick = () => { state.date = parseYmd(h.dataset.d); setView('day'); });

  const adRow = document.createElement('div'); adRow.className = 'allday-row';
  adRow.innerHTML = '<div class="lbl">tutto il<br>giorno</div>';
  days.forEach(d => {
    const c = document.createElement('div'); c.className = 'ad';
    eventsOn(d).filter(e => e.allDay || (e.end - e.start) >= 864e5).forEach(ev => {
      const el = document.createElement('div'); el.className = 'adev ' + typeOf(ev);
      el.style.setProperty('--c', calColor(ev.calendarId)); el.textContent = ev.title; el.title = ev.title;
      el.onclick = () => openEvent(ev); c.append(el);
    });
    adRow.append(c);
  });

  const scroll = document.createElement('div'); scroll.className = 'tscroll';
  const grid = document.createElement('div'); grid.className = 'tgrid';
  const hours = document.createElement('div'); hours.className = 'hours';
  for (let h = START_H; h < END_H; h++) hours.insertAdjacentHTML('beforeend', `<div>${pad(h)}:00</div>`);
  grid.append(hours);
  const H = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour')) || 52;

  days.forEach(d => {
    const col = document.createElement('div'); col.className = 'col' + (isWeekend(d) ? ' weekend' : '');
    col.style.height = ((END_H - START_H) * H) + 'px';
    col.onclick = e => {
      if (e.target !== col) return;
      const mins = START_H * 60 + Math.floor((e.offsetY / H) * 2) * 30;
      const s = new Date(d); s.setMinutes(mins);
      openEvent(null, s);
    };
    const timed = eventsOn(d).filter(e => !e.allDay && (e.end - e.start) < 864e5);
    timed.forEach(ev => {
      const tm = travelMin(ev); if (!tm) return;
      const ts = Math.max(+ev.start - tm * 60000, +d + START_H * 36e5), te = Math.min(+ev.start, +d + END_H * 36e5);
      if (te <= ts) return;
      const tb = document.createElement('div'); tb.className = 'travel';
      tb.style.top = ((ts - d) / 36e5 - START_H) * H + 'px'; tb.style.height = Math.max((te - ts) / 36e5 * H - 1, 8) + 'px';
      tb.innerHTML = (te - ts) / 36e5 * H > 16 ? `<span>${ICONS.car} ${tm} min</span>` : '';
      tb.title = 'Tempo di viaggio: parti alle ' + hm(new Date(+ev.start - tm * 60000));
      col.append(tb);
    });
    layoutColumns(timed, d).forEach(({ ev, top, height, left, width }) => {
      const tp = typeOf(ev);
      const el = document.createElement('div'); el.className = 'ev ' + tp + (height * H >= 60 ? ' long' : '');
      el.style.cssText = `top:${top * H}px;height:${Math.max(height * H - 2, 18)}px;left:calc(${left * 100}% + 2px);width:calc(${width * 100}% - 4px)`;
      el.style.setProperty('--c', calColor(ev.calendarId));
      el.innerHTML = `${height * H > 50 ? `<span class="tag">${isWork(tp) ? ICONS.work : ICONS.home}${TIPI[tp]}</span>` : ''}<b>${ev.recurring ? ICONS.rep : ''}${esc(ev.title)}</b><span class="t">${hm(ev.start)}–${hm(ev.end)}${ev.location ? ' · ' + esc(ev.location) : ''}</span>`;
      el.onclick = () => openEvent(ev);
      col.append(el);
    });
    if (sameDay(d, today) && today.getHours() >= START_H && today.getHours() < END_H) {
      const now = document.createElement('div'); now.className = 'now';
      now.style.top = ((today.getHours() - START_H + today.getMinutes() / 60) * H) + 'px';
      col.append(now);
    }
    grid.append(col);
  });
  scroll.append(grid);
  if (days.length === 1) {
    const fb = document.createElement('div'); fb.className = 'filter';
    [['tutti', 'Tutti'], ['lavoro', 'Lavoro'], ['personale', 'Personale']].forEach(([k, l]) => {
      const b = document.createElement('button'); b.textContent = l; b.className = state.filter === k ? 'on' : '';
      b.onclick = () => { state.filter = k; render(); }; fb.append(b);
    });
    wrap.append(fb);
  }
  wrap.append(head, adRow, scroll);
  requestAnimationFrame(() => {
    if (state.keepScroll != null) { scroll.scrollTop = state.keepScroll; return; }
    const focusH = days.some(d => sameDay(d, today)) ? Math.max(today.getHours() - 2, START_H) : 7;
    scroll.scrollTop = (focusH - START_H) * H;
  });
  return wrap;
}

// Sistema affiancati gli eventi che si sovrappongono.
function layoutColumns(evs, day) {
  // gli impegni fuori fascia (prima delle 6 o dopo le 22) restano visibili, schiacciati ai bordi
  const dayStart = +day + START_H * 36e5, dayEnd = +day + END_H * 36e5, minDur = 20 * 60000;
  const items = evs.map(ev => {
    const s = Math.min(Math.max(+ev.start, dayStart), dayEnd - minDur);
    const e = Math.min(Math.max(+ev.end, s + minDur), dayEnd);
    return { ev, s, e };
  }).sort((a, b) => a.s - b.s || b.e - a.e);
  const out = []; let cluster = []; let clusterEnd = 0;
  const flush = () => {
    const cols = [];
    cluster.forEach(it => {
      let c = cols.findIndex(end => end <= it.s);
      if (c < 0) { c = cols.length; cols.push(0); }
      cols[c] = it.e; it.col = c;
    });
    cluster.forEach(it => out.push({
      ev: it.ev, top: (it.s - dayStart) / 36e5, height: (it.e - it.s) / 36e5,
      left: it.col / cols.length, width: 1 / cols.length,
    }));
    cluster = [];
  };
  items.forEach(it => {
    if (cluster.length && it.s >= clusterEnd) flush();
    cluster.push(it); clusterEnd = Math.max(clusterEnd, it.e);
  });
  if (cluster.length) flush();
  return out;
}

function renderBanner() {
  const b = $('#banner');
  if (state.backend === Demo) {
    b.hidden = false;
    b.innerHTML = 'Stai usando dati demo, salvati solo su questo dispositivo. <button id="bannerConnect">Collega Google</button>';
    $('#bannerConnect').onclick = openSettings;
  } else b.hidden = true;
}

/* ---------------- Modulo evento ---------------- */
let editing = null, initial = null;

function openEvent(ev, startAt) {
  editing = ev;
  const f = $('#eventForm');
  f.reset(); $('#formError').hidden = true;
  const sel = f.calendarId;
  sel.innerHTML = state.calendars.filter(c => c.writable || (ev && c.id === ev.calendarId))
    .map(c => `<option value="${esc(c.id)}">${esc(c.summary)}</option>`).join('');
  $('#eventDlgTitle').textContent = ev ? 'Modifica impegno' : 'Nuovo impegno';
  $('#deleteBtn').hidden = !ev; $('#deleteBtn').textContent = 'Elimina'; $('#deleteBtn').dataset.armed = '';

  let s, e, allDay = false;
  if (ev) {
    s = ev.start; e = ev.end; allDay = ev.allDay;
    f.title.value = ev.title; f.location.value = ev.location || ''; f.description.value = ev.description || '';
    sel.value = ev.calendarId;
    f.attendees.value = (ev.attendees || []).join(', ');
    f.reminder.value = reminderKey(ev.reminders);
    f.travel.value = ev.travel && [...f.travel.options].some(o => o.value === String(ev.travel)) ? String(ev.travel) : 'auto';
  } else {
    s = startAt || roundUp(new Date());
    if (!startAt && !sameDay(state.date, new Date())) { s = new Date(state.date); s.setHours(9, 0, 0, 0); }
    e = new Date(+s + 60 * 60000);
    const firstVisible = state.calendars.find(c => c.writable && !state.hidden.has(c.id));
    if (firstVisible) sel.value = firstVisible.id;
  }
  const setTipo = t => { f.querySelector(`input[name=tipo][value="${TIPI[t] && t !== 'festivita' ? t : 'personale'}"]`).checked = true; };
  tipoTouched = false;
  const refreshAuto = () => {
    if (tipoTouched || (ev && ev.tipo)) return;
    try { setTipo(typeOf({ ...readForm().data, tipo: null, calendarId: sel.value })); }
    catch { setTipo(typeOf({ title: f.title.value, calendarId: sel.value, start: s, allDay: false })); }
    $('#tipoHint').textContent = 'Tipo scelto in automatico: cambialo solo se è un\'eccezione.';
  };
  autoRefresh = refreshAuto;
  f.allDay.checked = allDay;
  f.startDate.value = f.startDate.dataset.prev = ymd(s);
  f.endDate.value = ymd(allDay ? addDays(e, -1) : e); // per Google la fine "tutto il giorno" è esclusiva
  f.startTime.value = allDay ? '09:00' : hm(s);
  f.endTime.value = allDay ? '10:00' : hm(e);
  syncAllDay();
  if (ev && ev.tipo) { setTipo(ev.tipo); $('#tipoHint').textContent = 'Tipo scelto a mano.'; } else refreshAuto();
  initRep(ev, s);
  renderTemplates(!ev);
  syncExtras();
  initial = readForm().data;
  $('#eventDlg').showModal();
  if (!ev) setTimeout(() => f.title.focus(), 50);
}
const reminderKey = r => {
  if (!r || r === 'default') return 'default';
  if (!r.length) return 'none';
  const k = [...r].sort((a, b) => b - a).join(',');
  return [...$('#eventForm').reminder.options].some(o => o.value === k) ? k : 'default';
};
const parseEmails = t => t.split(/[,;\s]+/).map(x => x.trim()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
const VIRTUAL = /meet\.google|google meet|teams|zoom|webex|telefon|call|online|https?:\/\//i;
function travelMin(ev) {
  if (ev.allDay || !ev.location || VIRTUAL.test(ev.location)) return 0;
  if (ev.travel && ev.travel !== 'auto') return Number(ev.travel) || 0;
  const v = (Rules.data || {}).viaggio || { on: true, min: 20 };
  return v.on ? Number(v.min) || 0 : 0;
}
// pulsanti Portami lì / invito, aggiornati mentre scrivi
function syncExtras() {
  const f = $('#eventForm');
  const loc = f.location.value.trim();
  const m = $('#mapsBtn');
  m.hidden = !loc || VIRTUAL.test(loc);
  m.href = 'https://maps.apple.com/?daddr=' + encodeURIComponent(loc);
  $('#inviteRow').hidden = !parseEmails(f.attendees.value).length;
}
// testo da condividere (WhatsApp / email) con link "aggiungi al tuo calendario"
function shareText() {
  const { data } = readForm();
  const fmtG = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dates = data.allDay ? ymd(data.start).replace(/-/g, '') + '/' + ymd(data.end).replace(/-/g, '') : fmtG(data.start) + '/' + fmtG(data.end);
  const link = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(data.title) +
    '&dates=' + dates + (data.location ? '&location=' + encodeURIComponent(data.location) : '');
  const quando = fmt(data.start, { weekday: 'long', day: 'numeric', month: 'long' }) + (data.allDay ? '' : ' alle ' + hm(data.start));
  return { subject: data.title, text: `${data.title}\n${quando}${data.location ? '\n' + data.location : ''}\n\nAggiungilo al tuo calendario: ${link}` };
}

/* ---- Modelli rapidi ---- */
const DEFAULT_TPL = [
  { nome: 'Cliente', durata: 60, tipo: 'clienti', promemoria: '30', luogo: '' },
  { nome: 'Call', durata: 30, tipo: 'lavoro', promemoria: '10', luogo: 'Telefono' },
  { nome: 'Partita Samp', durata: 120, tipo: 'personale', promemoria: '60', luogo: 'Stadio Luigi Ferraris, Genova' },
  { nome: 'Camper', allDay: true, tipo: 'viaggi', promemoria: '1440', luogo: '' },
];
const templates = () => (Rules.data && Rules.data.modelli) || DEFAULT_TPL;
function renderTemplates(show) {
  const row = $('#tplRow'); row.innerHTML = ''; row.hidden = !show;
  if (!show) return;
  templates().forEach(t => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'tpl ' + (isWork(t.tipo) ? 'w' : 'p');
    b.innerHTML = (isWork(t.tipo) ? ICONS.work : ICONS.home) + esc(t.nome);
    b.onclick = () => applyTemplate(t);
    row.append(b);
  });
}
function applyTemplate(t) {
  const f = $('#eventForm');
  if (!f.title.value.trim() || templates().some(x => x.nome === f.title.value.trim())) f.title.value = t.nome;
  f.allDay.checked = !!t.allDay; syncAllDay();
  if (!t.allDay && t.durata) {
    const s = at(f.startDate.value, f.startTime.value), e = new Date(+s + t.durata * 60000);
    f.endDate.value = ymd(e); f.endTime.value = hm(e);
  }
  if (t.luogo != null) f.location.value = t.luogo;
  if (t.promemoria) f.reminder.value = t.promemoria;
  if (t.tipo) { f.querySelector(`input[name=tipo][value="${t.tipo}"]`).checked = true; tipoTouched = true; $('#tipoHint').textContent = 'Tipo dal modello.'; }
  syncExtras(); f.title.focus(); f.title.select();
}
async function saveTemplate() {
  let parsed; try { parsed = readForm(); } catch (err) { return showFormError(err.message); }
  const d = parsed.data, f = $('#eventForm');
  const t = { nome: d.title || 'Modello', durata: d.allDay ? 0 : Math.round((d.end - d.start) / 60000), allDay: d.allDay,
    tipo: (f.querySelector('input[name=tipo]:checked') || {}).value || 'personale', promemoria: f.reminder.value, luogo: d.location };
  const list = templates().filter(x => x.nome !== t.nome).concat(t);
  await Rules.save({ ...Rules.data, modelli: list });
  renderTemplates(!editing); toast('Modello "' + t.nome + '" salvato');
}
function renderTplList() {
  const box = $('#tplList'); box.innerHTML = '';
  templates().forEach(t => {
    const r = document.createElement('div'); r.className = 'tpl-item';
    r.innerHTML = `<span>${isWork(t.tipo) ? ICONS.work : ICONS.home} <b>${esc(t.nome)}</b> <small>${t.allDay ? 'tutto il giorno' : t.durata + ' min'}${t.luogo ? ' · ' + esc(t.luogo) : ''}</small></span>`;
    const x = document.createElement('button'); x.type = 'button'; x.className = 'btn ghost small'; x.textContent = 'Togli';
    x.onclick = async () => { await Rules.save({ ...Rules.data, modelli: templates().filter(y => y !== t) }); renderTplList(); };
    r.append(x); box.append(r);
  });
}
const roundUp = d => { const x = new Date(d); x.setMinutes(Math.ceil(x.getMinutes() / 30) * 30, 0, 0); return x; };
function syncAllDay() { $('.grid2').classList.toggle('allday', $('#eventForm').allDay.checked); }
function showFormError(msg, info) { const p = $('#formError'); p.textContent = msg; p.hidden = false; p.style.opacity = info ? .85 : 1; }

function autoTypeFor(parsed) {
  const ct = calType(parsed.calId);
  return ct === 'auto' ? autoType(parsed.data) : ct;
}
function readForm() {
  const f = $('#eventForm');
  const allDay = f.allDay.checked;
  let start, end;
  if (allDay) { start = parseYmd(f.startDate.value); end = addDays(parseYmd(f.endDate.value), 1); }
  else { start = at(f.startDate.value, f.startTime.value); end = at(f.endDate.value, f.endTime.value); }
  if (end <= start) throw new Error('La fine deve essere dopo l\'inizio.');
  let tipo = (f.querySelector('input[name=tipo]:checked') || {}).value || 'personale';
  if (!tipoTouched) tipo = editing ? editing.tipo || null : null; // nessuna scelta manuale: resta automatico
  const rv = f.reminder.value;
  const reminders = rv === 'default' ? 'default' : rv === 'none' ? [] : rv.split(',').map(Number);
  return { calId: f.calendarId.value, data: { title: f.title.value.trim(), allDay, tipo, start, end, location: f.location.value.trim(), description: f.description.value.trim(),
    attendees: parseEmails(f.attendees.value), sendInvite: f.sendInvite.checked, reminders, travel: f.travel.value } };
}

/* ---- Ripetizione nel modulo ---- */
let rep = {};
// Giorno di riferimento: quello scritto nel modulo; se non è stato toccato, la data prevista dalla serie.
function repRef() {
  const f = $('#eventForm');
  if (!f.startDate.value) return rep.ref;
  return rep.ev && f.startDate.value === ymd(rep.ev.start) ? rep.ref : parseYmd(f.startDate.value);
}
function initRep(ev, start) {
  const f = $('#eventForm'), series = !!(ev && ev.seriesId);
  const mine = rep = { ev, ref: startOfDay(series ? ev.original : start), touched: false, daysTouched: false, raw: false, series: null, ready: null };
  rep.baseWd = rep.ref.getDay(); rep.baseDays = [rep.baseWd];
  $('#repMore').hidden = true;
  if (!series) { fillRep(null); return; }
  f.rep.innerHTML = '<option>Carico la ripetizione…</option>'; f.rep.disabled = true; $('#repHint').hidden = true;
  mine.ready = state.backend.getSeries(ev).then(m => {
    if (rep !== mine) return; // nel frattempo è stato aperto un altro impegno
    if (!m || !m.recurrence.length) throw new Error('serie non trovata');
    mine.series = m;
    const r = Recur.parse(m.recurrence, m.start);
    mine.raw = !r;
    if (r && r.freq === 'weekly') mine.baseDays = r.days;
    fillRep(r);
  }).catch(() => {
    if (rep !== mine) return;
    f.rep.innerHTML = '<option>Si ripete</option>';
    $('#repHint').textContent = 'Non riesco a leggere la serie: puoi cambiare solo questa data.'; $('#repHint').hidden = false;
  });
}
const FERIALI = '1,2,3,4,5';
function fillRep(r) {
  const f = $('#eventForm');
  f.rep.disabled = false;
  let v = 'none';
  if (rep.raw) v = 'raw';
  else if (r) v = r.freq === 'weekly' ? (r.interval === 1 && r.days.join() === FERIALI ? 'feriali' : 'weekly') : r.freq === 'monthly' ? r.by : r.freq;
  f.repEvery.value = r ? r.interval : 1;
  f.repEnd.value = r && r.count ? 'count' : r && r.until ? 'until' : 'never';
  f.repCount.value = r && r.count || 10;
  f.repUntil.value = r && r.until ? ymd(r.until) : '';
  repOptions(v); syncRep();
}
// Le voci mensili dipendono dal giorno scelto ("il 24", "il quarto giovedì")
function repOptions(v) {
  const d = repRef(), wd = d.getDay(), n = Recur.nthOf(d), last = Recur.isLast(d);
  const o = [['none', 'Non si ripete'], ['daily', 'Ogni giorno'], ['feriali', 'Nei giorni feriali (lun–ven)'], ['weekly', 'Ogni settimana'], ['mday', `Ogni mese, il giorno ${d.getDate()}`]];
  if (n < 5) o.push(['nth', 'Ogni mese, ' + Recur.nthLabel({ by: 'nth', n, wd })]);
  if (last) o.push(['last', 'Ogni mese, ' + Recur.nthLabel({ by: 'last', wd })]);
  o.push(['yearly', `Ogni anno, il ${fmt(d, { day: 'numeric', month: 'long' })}`]);
  if (rep.raw) o.unshift(['raw', 'Regola particolare di Google Calendar']);
  if (!o.some(x => x[0] === v)) v = v === 'nth' ? 'last' : v === 'last' ? 'nth' : 'none';
  $('#eventForm').rep.innerHTML = o.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  $('#eventForm').rep.value = v;
}
function repDays() {
  if (rep.daysTouched) return rep.days;
  const wd = repRef().getDay();
  return rep.baseDays.includes(wd) ? rep.baseDays : rep.baseDays.map(d => d === rep.baseWd ? wd : d);
}
// Regola scritta nel modulo (null = non si ripete, o regola particolare lasciata com'è)
function readRep() {
  const f = $('#eventForm'), v = f.rep.value, d = repRef();
  if (f.rep.disabled || v === 'none' || v === 'raw') return null;
  const r = { freq: { daily: 'daily', feriali: 'weekly', weekly: 'weekly', yearly: 'yearly' }[v] || 'monthly', interval: v === 'feriali' ? 1 : Math.floor(Number(f.repEvery.value)), days: [], by: 'mday', until: null, count: null };
  if (!(r.interval >= 1 && r.interval <= 99)) throw new Error('Scrivi ogni quanto si ripete, da 1 a 99.');
  if (r.freq === 'weekly') r.days = v === 'feriali' ? [1, 2, 3, 4, 5] : [...repDays()].sort((a, b) => (a + 6) % 7 - (b + 6) % 7);
  if (r.freq === 'weekly' && !r.days.length) throw new Error('Scegli almeno un giorno della settimana per la ripetizione.');
  if (v === 'nth' || v === 'last') { r.by = v; r.wd = d.getDay(); r.n = v === 'last' ? -1 : Recur.nthOf(d); }
  if (f.repEnd.value === 'count') {
    r.count = Math.floor(Number(f.repCount.value));
    if (!(r.count >= 1 && r.count <= 730)) throw new Error('Scrivi quante volte si ripete, da 1 a 730.');
  }
  if (f.repEnd.value === 'until') {
    if (!f.repUntil.value) throw new Error('Scegli l\'ultimo giorno della ripetizione.');
    r.until = parseYmd(f.repUntil.value);
    if (r.until < d && (rep.touched || !rep.series)) throw new Error('L\'ultimo giorno della ripetizione viene prima dell\'impegno.');
  }
  return r;
}
function syncRep() {
  const f = $('#eventForm'), v = f.rep.value, hint = $('#repHint');
  if (f.rep.disabled) return;
  const off = v === 'none' || v === 'raw';
  f.repEvery.disabled = off || v === 'feriali'; f.repUntil.disabled = off || f.repEnd.value !== 'until'; f.repCount.disabled = off || f.repEnd.value !== 'count';
  $('#repMore').hidden = off; hint.hidden = v === 'none';
  if (v === 'raw') hint.textContent = 'Questa serie usa una regola che qui non si può mostrare: resta com\'è, a meno che tu non ne scelga un\'altra.';
  if (off) return;
  $('#repEveryRow').hidden = v === 'feriali';
  const one = Number(f.repEvery.value) === 1;
  $('#repUnit').textContent = { daily: one ? 'giorno' : 'giorni', weekly: one ? 'settimana' : 'settimane', yearly: one ? 'anno' : 'anni' }[v] || (one ? 'mese' : 'mesi');
  const box = $('#repDays'); box.hidden = v !== 'weekly';
  const days = repDays();
  if (!box.children.length) [1, 2, 3, 4, 5, 6, 0].forEach(d => {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.d = d; b.textContent = Recur.CORTI[d]; b.setAttribute('aria-label', Recur.NOMI[d]);
    b.onclick = () => {
      const cur = repDays();
      rep.days = cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d];
      rep.daysTouched = rep.touched = true; syncRep();
    };
    box.append(b);
  });
  [...box.children].forEach(b => b.setAttribute('aria-pressed', days.includes(Number(b.dataset.d))));
  if (f.repEnd.value === 'until' && !f.repUntil.value) f.repUntil.value = ymd(addDays(repRef(), 90));
  $('#repUntilRow').hidden = f.repEnd.value !== 'until';
  $('#repCountRow').hidden = f.repEnd.value !== 'count';
  try {
    const r = readRep(), d = repRef(); let t = 'Si ripete ' + Recur.describe(r) + '.';
    const first = Recur.align(r, d, 0, d);
    if (+first !== +d && !(rep.series && !rep.touched)) t += ` Prima data: ${fmt(first, { weekday: 'long', day: 'numeric', month: 'long' })}.`;
    if (v === 'mday' && d.getDate() > 28) t += ` I mesi senza il ${d.getDate()} vengono saltati.`;
    hint.textContent = t;
  } catch (err) { hint.textContent = err.message; }
}
function repDateChanged() {
  if ($('#eventForm').rep.disabled) return;
  repOptions($('#eventForm').rep.value); syncRep();
}

/* ---- Solo questo, da qui in poi o tutta la serie ---- */
const isFirst = m => +startOfDay(m.start) === +startOfDay(editing.original);
function askScope(title, opts) {
  return new Promise(res => {
    const dlg = $('#scopeDlg'), box = $('#scopeOpts'); let pick = null;
    $('#scopeTitle').textContent = title; box.innerHTML = '';
    opts.forEach(([k, l, sub]) => {
      const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<b>${esc(l)}</b><small>${esc(sub)}</small>`;
      b.onclick = () => { pick = k; dlg.close(); };
      box.append(b);
    });
    $('#scopeCancel').onclick = () => dlg.close();
    dlg.onclose = () => res(pick);
    dlg.showModal();
  });
}

let tipoTouched = false, autoRefresh = () => {};
async function save(e) {
  e.preventDefault();
  const btn = $('#saveBtn'); if (btn.disabled) return;
  btn.disabled = true;
  try {
    if (rep.ready) await rep.ready;
    const parsed = readForm(), rule = readRep(), { data, calId } = parsed;
    // se la scelta manuale coincide con quella automatica, non serve salvarla
    if (data.tipo && autoTypeFor(parsed) === data.tipo) data.tipo = null;
    const invited = data.sendInvite && data.attendees.length && state.backend === Google ? ' · inviti inviati' : '';
    let msg = editing ? 'Impegno aggiornato' : 'Impegno creato';
    if (editing && editing.seriesId) {
      const done = await saveOccurrence(calId, data, rule);
      if (!done) return;
      msg = done;
    } else {
      if (rule) {
        Object.assign(data, Recur.moveSpan(Recur.align(rule, data.start, 0, data.start), data));
        if (rule.until && rule.until < startOfDay(data.start)) throw new Error('Con queste scelte la serie finisce prima di cominciare: sposta l\'ultimo giorno.');
        data.recurrence = Recur.build(rule, data.allDay);
        msg = editing ? 'Ora l\'impegno si ripete' : 'Impegno ricorrente creato';
      }
      if (editing) await state.backend.update(editing, calId, data);
      else await state.backend.create(calId, data);
    }
    $('#eventDlg').close();
    toast(msg + invited);
    state.date = startOfDay(data.start);
    await load(); refreshSide(true);
  } catch (err) { showFormError(err.message); }
  finally { btn.disabled = false; }
}
// Salva l'occorrenza di una serie. Torna il messaggio da mostrare, o null se si annulla.
async function saveOccurrence(calId, data, rule) {
  const ev = editing, m = rep.series, moved = calId !== ev.calendarId;
  const touched = rep.touched && $('#eventForm').rep.value !== 'raw';
  let scope = 'this';
  if (!m && moved) throw new Error('Per cambiare calendario serve leggere la serie: riprova tra poco.');
  if (m) {
    const opts = [];
    if (!touched && !moved) opts.push(['this', 'Solo questo', fmt(ev.start, { weekday: 'long', day: 'numeric', month: 'long' })]);
    if (!isFirst(m)) opts.push(['following', 'Questo e i successivi', 'I precedenti restano come sono. Le modifiche già fatte a singole date successive si perdono.']);
    opts.push(['all', 'Tutta la serie', 'Anche le date già passate']);
    scope = await askScope('Cosa vuoi modificare?', opts);
    if (!scope) return null;
  }
  if (scope === 'this') { await state.backend.update(ev, calId, data); return 'Modificato solo questo impegno'; }

  const same = k => JSON.stringify(data[k]) === JSON.stringify(initial[k]);
  const ch = { tipo: (data.tipo || null) !== (ev.tipo || null), day: ymd(data.start) !== ymd(ev.start), time: !['start', 'end', 'allDay'].every(same) };
  ['title', 'location', 'description', 'travel', 'attendees', 'reminders'].forEach(k => { ch[k] = !same(k); });
  const p = Recur.plan(scope, m, ev, data, { rule, touched, ref: repRef() }, ch);
  if (rule && rule.until && p.span && rule.until < startOfDay(p.span.start)) throw new Error('Con queste scelte la serie finisce prima di cominciare: sposta l\'ultimo giorno.');
  await state.backend[scope === 'all' ? 'saveSeries' : 'splitSeries'](ev, m, calId, data, ch, p);
  return scope === 'all' ? 'Serie aggiornata' : 'Aggiornati questo e i successivi';
}

async function del() {
  const b = $('#deleteBtn'), ev = editing;
  try {
    if (ev.seriesId) {
      b.disabled = true;
      if (rep.ready) await rep.ready;
      const m = rep.series;
      const opts = [['this', 'Solo questo', fmt(ev.start, { weekday: 'long', day: 'numeric', month: 'long' })]];
      if (m && !isFirst(m)) opts.push(['following', 'Questo e i successivi', 'I precedenti restano in agenda']);
      if (m) opts.push(['all', 'Tutta la serie', 'Anche le date già passate']);
      const scope = await askScope('Cosa vuoi eliminare?', opts);
      if (!scope) return;
      if (scope === 'this') await state.backend.remove(ev);
      else if (scope === 'all') await state.backend.removeSeries(ev);
      else await state.backend.cutSeries(ev, m, Recur.truncate(m.recurrence, ev.original, m.allDay));
      $('#eventDlg').close();
      toast({ this: 'Eliminato solo questo impegno', following: 'Eliminati questo e i successivi', all: 'Serie eliminata' }[scope]);
    } else {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Tocca di nuovo per eliminare'; return; }
      await state.backend.remove(ev);
      $('#eventDlg').close(); toast('Impegno eliminato');
    }
    await load(); refreshSide(true);
  } catch (err) { showFormError(err.message); }
  finally { b.disabled = false; }
}

/* ---------------- Impostazioni ---------------- */
function openSettings() {
  $('#clientIdInput').value = localStorage.getItem(LS.clientId) || '';
  const google = state.backend === Google;
  $('#connStatus').textContent = google ? 'Collegato a Google Calendar.' : 'Non collegato: stai usando i dati demo.';
  const expired = google && !Google.loadToken() && sessionStorage.getItem('agenda.authFailed');
  $('#connectBtn').textContent = expired ? 'Accedi di nuovo' : google ? 'Scollega Google' : 'Collega Google Calendar';
  $('#connectBtn').dataset.action = expired ? 'relogin' : google ? 'logout' : 'login';
  $('#demoBtn').hidden = !google ? false : true;
  $('#demoBtn').textContent = 'Ripristina dati demo';
  renderCalList();
  renderThemes();
  renderIconPick();
  $('#travelOn').checked = Rules.data.viaggio.on; $('#travelMin').value = String(Rules.data.viaggio.min);
  renderTplList();
  fillRules();
  $('#settingsDlg').showModal();
}
function renderCalList() {
  const box = $('#calList'); box.innerHTML = '';
  state.calendars.forEach(c => {
    const row = document.createElement('div'); row.className = 'cal-row';
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" ${state.hidden.has(c.id) ? '' : 'checked'}><span class="swatch" style="--c:${calColor(c.id)}"></span>${esc(c.summary)}${c.writable ? '' : ' <span class="muted">(sola lettura)</span>'}`;
    const sel = document.createElement('select');
    sel.innerHTML = [['auto', 'Automatico'], ...Object.entries(TIPI)].map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    sel.value = calType(c.id);
    sel.onchange = () => { const m = calTypes(); m[c.id] = sel.value; localStorage.setItem(LS.calTypes, JSON.stringify(m)); render(); };
    row.append(l, sel);
    l.querySelector('input').onchange = ev => {
      ev.target.checked ? state.hidden.delete(c.id) : state.hidden.add(c.id);
      localStorage.setItem(LS.hidden, JSON.stringify([...state.hidden]));
      load();
    };
    box.append(row);
  });
}

const listToText = l => (l || []).join(', ');
const textToList = t => t.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean);
function fillRules() {
  Rules.load(); const R = Rules.data;
  $('#rClienti').value = listToText(R.clienti);
  $('#rPrivato').value = listToText(R.privato);
  $('#rLavoro').value = listToText(R.lavoro);
  $('#rOrarioOn').checked = R.orario.on; $('#rDa').value = R.orario.da; $('#rA').value = R.orario.a;
}
async function saveRules() {
  const d = {
    clienti: textToList($('#rClienti').value), privato: textToList($('#rPrivato').value), lavoro: textToList($('#rLavoro').value),
    orario: { on: $('#rOrarioOn').checked, da: $('#rDa').value || '07:30', a: $('#rA').value || '19:00' },
    viaggio: Rules.data.viaggio, modelli: Rules.data.modelli,
  };
  const b = $('#saveRulesBtn'); b.disabled = true;
  try { await Rules.save(d); toast(state.backend === Google ? 'Regole salvate (valgono su tutti i dispositivi)' : 'Regole salvate'); render(); }
  catch (err) { toast(err.message); }
  finally { b.disabled = false; }
}

const THEMES = [
  ['navy', 'Navy', ['#12233F', '#1F3A68', '#3F679E', '#DCE6F3', '#F6F3EC']],
  ['oltremare', 'Oltremare', ['#0F2E66', '#1C4A94', '#3D74C2', '#E0EAF7', '#F3F6FA']],
  ['ardesia', 'Ardesia', ['#1E2A36', '#34495E', '#587491', '#E1E6EC', '#F2F1EE']],
  ['polvere', 'Polvere', ['#3B5578', '#2E4A70', '#5C7CA6', '#EAF0F7', '#F7F8FA']],
  ['samp', 'Blucerchiata', ['#13438F', '#FFFFFF', '#D2232A', '#111111', '#FFFFFF']],
  ['vetro', 'Vetro con foto', ['#0B1420', '#24364C', '#2C68AA', '#A8DAFB', '#EEF4FA']],
];
function applyTheme(t) {
  document.body.dataset.theme = t === 'navy' ? '' : t;
  localStorage.setItem('agenda.theme', t);
  requestAnimationFrame(() => {
    const m = document.querySelector('meta[name=theme-color]');
    if (m) m.content = t === 'vetro' ? '#0B1420' : getComputedStyle(document.body).getPropertyValue('--navy').trim();
  });
  if (t === 'vetro') Sfondo.show();
}

/* ---------------- Foto di sfondo (aspetto Vetro) ----------------
 * Le foto restano solo su questo dispositivo (IndexedDB): non vengono mai caricate in rete.
 * Ogni foto è ridotta a 2560 px e misurata: più è chiara, più parte scurita, così i testi si leggono.
 */
const Sfondo = {
  MAX: 8, url: null, seq: 0,
  base: { id: 'cime', dark: 10 },
  db() {
    return this._db ||= new Promise((ok, ko) => {
      const r = indexedDB.open('agenda-sfondi', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('foto', { keyPath: 'id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { this._db = null; ko(r.error); };
    });
  },
  async tx(mode, fn) {
    const db = await this.db();
    return new Promise((ok, ko) => {
      const t = db.transaction('foto', mode), q = fn(t.objectStore('foto'));
      t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => ko(t.error);
    });
  },
  list() { return this.tx('readonly', s => s.getAll()).catch(() => []); },
  current() { return localStorage.getItem('agenda.sfondo') || 'cime'; },
  setDark(v) { document.body.style.setProperty('--scuro', v / 100); },

  async show() {
    const seq = ++this.seq, id = this.current();
    const f = id === 'cime' ? null : await this.tx('readonly', s => s.get(id)).catch(() => null);
    if (seq !== this.seq) return;
    const old = this.url;
    this.url = f ? URL.createObjectURL(new Blob([f.buf], { type: 'image/jpeg' })) : null;
    $('#sfondo').style.backgroundImage = `url("${this.url || 'sfondi/cime.webp'}")`;
    this.setDark(f ? f.dark : Number(localStorage.getItem('agenda.sfondoScuro') ?? this.base.dark));
    if (old) setTimeout(() => URL.revokeObjectURL(old), 2000);
  },
  async add(file) {
    const src = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = src;
      await img.decode().catch(() => { throw new Error('Non riesco a leggere questa foto: prova con un JPEG o PNG.'); });
      const draw = max => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const x = c.getContext('2d'); x.fillStyle = '#0B1420'; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, c.width, c.height);
        return c;
      };
      const blob = await new Promise(ok => draw(2560).toBlob(ok, 'image/jpeg', .85));
      if (!blob) throw new Error('Non riesco a elaborare questa foto.');
      const mini = draw(240);
      const f = { id: 'f' + Date.now(), buf: await blob.arrayBuffer(), mini: mini.toDataURL('image/jpeg', .75), ...this.autoDark(mini) };
      await this.tx('readwrite', s => s.put(f)).catch(() => { throw new Error('Spazio insufficiente per salvare la foto su questo dispositivo.'); });
      navigator.storage?.persist?.().catch(() => {}); // chiede al browser di non cancellarla
      localStorage.setItem('agenda.sfondo', f.id);
    } finally { URL.revokeObjectURL(src); }
  },
  // dark: scurimento iniziale, porta le zone chiare a circa 120 su 255
  // min: il minimo che il cursore concede, perché i testi restino leggibili anche su una foto molto chiara
  autoDark(c) {
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, l = [];
    for (let i = 0; i < px.length; i += 16) l.push(.2126 * px[i] + .7152 * px[i + 1] + .0722 * px[i + 2]);
    l.sort((a, b) => a - b);
    const serve = (q, max) => Math.max(0, Math.round((1 - max / Math.max(l[Math.floor((l.length - 1) * q)], 1)) * 100));
    const min = serve(.95, 150);
    return { min, dark: Math.max(min, serve(.85, 120), 5) };
  },
  async saveDark(v) {
    const id = this.current();
    if (id === 'cime') { localStorage.setItem('agenda.sfondoScuro', v); return; }
    const f = await this.tx('readonly', s => s.get(id));
    if (f) await this.tx('readwrite', s => s.put({ ...f, dark: v }));
  },
  async remove(id) {
    await this.tx('readwrite', s => s.delete(id));
    if (this.current() === id) localStorage.setItem('agenda.sfondo', 'cime');
  },
};
async function renderSfondi() {
  const on = (localStorage.getItem('agenda.theme') || 'navy') === 'vetro';
  $('#sfondoBox').hidden = !on;
  if (!on) return;
  const foto = await Sfondo.list(), cur = Sfondo.current(), box = $('#sfondi');
  box.innerHTML = '';
  [{ id: 'cime', mini: 'sfondi/cime-mini.webp' }, ...foto].forEach((f, i) => {
    const w = document.createElement('div'); w.className = 'foto' + (f.id === cur ? ' on' : '');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'foto-b';
    b.style.backgroundImage = `url("${f.mini}")`;
    b.setAttribute('aria-label', i ? 'Usa la tua foto ' + i : 'Usa lo sfondo Cime');
    b.setAttribute('aria-pressed', f.id === cur);
    b.onclick = async () => { localStorage.setItem('agenda.sfondo', f.id); await Sfondo.show(); renderSfondi(); };
    w.append(b);
    if (i) {
      const x = document.createElement('button'); x.type = 'button'; x.className = 'foto-x'; x.textContent = '×';
      x.setAttribute('aria-label', 'Togli la tua foto ' + i);
      x.onclick = async () => { await Sfondo.remove(f.id); await Sfondo.show(); renderSfondi(); };
      w.append(x);
    }
    box.append(w);
  });
  $('#fotoBtn').disabled = foto.length >= Sfondo.MAX;
  $('#fotoBtn').textContent = foto.length >= Sfondo.MAX ? `Massimo ${Sfondo.MAX} foto: togline una` : 'Scegli una foto';
  const f = foto.find(x => x.id === cur);
  $('#scuro').min = f ? f.min : 0;
  $('#scuro').value = f ? f.dark : localStorage.getItem('agenda.sfondoScuro') ?? Sfondo.base.dark;
}
const APP_ICONS = [['cime', 'Cime', 'Agenda'], ['vetro', 'Vetro'], ['taschino', 'Taschino'], ['sentiero', 'Sentiero'], ['blucerchiata', 'Blucerchiata'],
  ['busta', 'Busta', 'Posta'], ['francobollo', 'Francobollo'], ['aerea', 'Via aerea'], ['cassetta', 'Cassetta'], ['chiocciola', 'Chiocciola']];
// Chi aveva scelto una delle vecchie icone passa a Cime
const appIcon = () => { const k = localStorage.getItem('agenda.icon'); return APP_ICONS.some(x => x[0] === k) ? k : 'cime'; };
function renderIconPick() {
  const cur = appIcon();
  $('#iconPick').innerHTML = '';
  APP_ICONS.forEach(([k, n, gruppo]) => {
    if (gruppo) { const h = document.createElement('span'); h.className = 'icon-group'; h.textContent = gruppo; $('#iconPick').append(h); }
    const src = `icons/${k}-192.png`;
    const b = document.createElement('button'); b.type = 'button'; b.className = k === cur ? 'on' : '';
    b.innerHTML = `<img src="${src}" alt="" width="56" height="56">${n}`;
    b.onclick = () => {
      localStorage.setItem('agenda.icon', k);
      $('#appleIcon').href = `icons/${k}-apple.png`;
      $('#favIcon').href = src;
      $('#manifestLink').href = k === 'cime' ? 'manifest.webmanifest' : `manifest-${k}.webmanifest`;
      document.querySelector('.brand img').src = src;
      renderIconPick(); toast('Icona cambiata: aggiungi di nuovo l\'app alla Home per vederla');
    };
    $('#iconPick').append(b);
  });
}
function renderThemes() {
  const cur = localStorage.getItem('agenda.theme') || 'navy';
  $('#themes').innerHTML = '';
  THEMES.forEach(([k, n, cols]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = k === cur ? 'on' : '';
    b.innerHTML = `<span class="sw">${cols.map(c => `<i style="background:${c}"></i>`).join('')}</span>${n}`;
    b.onclick = () => { applyTheme(k); renderThemes(); };
    $('#themes').append(b);
  });
  renderSfondi();
}

/* ---------------- Riepilogo del mattino ---------------- */
function maybeMorning() {
  const k = ymd(new Date());
  if (localStorage.getItem('agenda.morning') === k || new Date().getHours() >= 12 || !SIDE.at) return;
  if (document.querySelector('dialog[open]')) return;
  showMorning();
}
function showMorning() {
  const now = new Date(), w = wxFor(now);
  const evs = SIDE.events.filter(e => e.start < addDays(startOfDay(now), 1) && e.end > startOfDay(now));
  const work = evs.filter(e => isWork(typeOf(e))).length;
  $('#mornHead').innerHTML = `<span class="lbl">Buongiorno</span><h2>${fmt(now, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
    ${w ? `<div class="morn-wx">${wxSvg(w.k, 34)}<div><b>${w.max}° / ${w.min}°</b><span>${WX_NAMES[w.k]} a Genova${w.rain != null ? ' · pioggia ' + w.rain + '%' : ''}</span></div></div>` : ''}
    <p class="muted">${evs.length ? `${evs.length} impegni oggi, ${work} di lavoro.` : 'Nessun impegno oggi: giornata libera.'}</p>`;
  $('#mornBody').innerHTML = evs.map(ev => {
    const tp = typeOf(ev), tm = travelMin(ev);
    return `<div class="morn-ev ${tp}"><span class="mk"></span><span class="mt">${ev.allDay ? 'giorno' : hm(ev.start)}</span><span class="mx"><b>${esc(ev.title)}</b>${tm ? `<small>${ICONS.car} parti alle ${hm(new Date(+ev.start - tm * 60000))}</small>` : ''}${ev.location ? `<small>${ICONS.pin} ${esc(ev.location.split('\n')[0])}</small>` : ''}</span></div>`;
  }).join('');
  localStorage.setItem('agenda.morning', ymd(now));
  $('#morningDlg').showModal();
}

/* ---------------- Varie ---------------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }
function setView(v) { state.view = v; localStorage.setItem(LS.view, v); load(); }
function move(dir) {
  const d = state.date;
  state.date = state.view === 'day' ? addDays(d, dir) : state.view === 'week' ? addDays(d, 7 * dir) : new Date(d.getFullYear(), d.getMonth() + dir, 1);
  load();
}

function bind() {
  $$('.views button').forEach(b => b.onclick = () => setView(b.dataset.view));
  $('#prevBtn').onclick = () => move(-1);
  $('#nextBtn').onclick = () => move(1);
  $('#todayBtn').onclick = () => { state.date = startOfDay(new Date()); load(); };
  $('#syncBtn').onclick = () => { state.calendars = []; load().then(() => refreshSide(true)).then(() => toast('Aggiornato')); };
  $('#fab').onclick = () => openEvent(null);
  $('#miniPrev').onclick = () => { const r = miniMonth || new Date(state.date.getFullYear(), state.date.getMonth(), 1); miniMonth = new Date(r.getFullYear(), r.getMonth() - 1, 1); renderSide(); };
  $('#miniNext').onclick = () => { const r = miniMonth || new Date(state.date.getFullYear(), state.date.getMonth(), 1); miniMonth = new Date(r.getFullYear(), r.getMonth() + 1, 1); renderSide(); };
  addEventListener('resize', () => renderSide());
  $('#settingsBtn').onclick = openSettings;
  $('#eventForm').onsubmit = save;
  $('#eventForm').allDay.onchange = () => { syncAllDay(); autoRefresh(); };
  $$('#eventForm input[name=tipo]').forEach(r => r.onchange = () => { tipoTouched = true; $('#tipoHint').textContent = 'Tipo scelto a mano.'; });
  ['title', 'location', 'startDate', 'startTime', 'endDate', 'endTime'].forEach(n => $('#eventForm')[n].addEventListener('input', () => autoRefresh()));
  $('#eventForm').calendarId.addEventListener('change', () => autoRefresh());
  $('#saveRulesBtn').onclick = saveRules;
  $('#morningBtn').onclick = () => refreshSide().then(showMorning);
  $('#mornClose').onclick = () => $('#morningDlg').close();
  ['location', 'attendees'].forEach(n => $('#eventForm')[n].addEventListener('input', syncExtras));
  $('#waBtn').onclick = () => { try { const t = shareText(); window.open('https://wa.me/?text=' + encodeURIComponent(t.text), '_blank'); } catch (err) { showFormError(err.message); } };
  $('#mailBtn').onclick = () => { try { const t = shareText(); const to = parseEmails($('#eventForm').attendees.value).join(',');
    location.href = 'mailto:' + to + '?subject=' + encodeURIComponent(t.subject) + '&body=' + encodeURIComponent(t.text); } catch (err) { showFormError(err.message); } };
  $('#tplSaveBtn').onclick = saveTemplate;
  const saveTravel = () => Rules.save({ ...Rules.data, viaggio: { on: $('#travelOn').checked, min: Number($('#travelMin').value) } }).then(render);
  $('#travelOn').onchange = saveTravel; $('#travelMin').onchange = saveTravel;
  $('#resetRulesBtn').onclick = () => { const c = Rules.data.clienti; Rules.data = { ...Rules.defaults(), clienti: c }; const R = Rules.data;
    $('#rPrivato').value = listToText(R.privato); $('#rLavoro').value = listToText(R.lavoro); toast('Parole ripristinate: premi Salva per confermare'); };
  $('#eventForm').startDate.onchange = e => { const f = $('#eventForm'); const v = e.target.value; if (!v) return;
    // la fine segue l'inizio, così spostando il giorno la durata non cambia
    if (f.endDate.value) f.endDate.value = ymd(addDays(parseYmd(f.endDate.value), Recur.daysBetween(parseYmd(e.target.dataset.prev || v), parseYmd(v))));
    e.target.dataset.prev = v; repDateChanged(); };
  ['rep', 'repEvery', 'repEnd', 'repUntil', 'repCount'].forEach(n => $('#eventForm')[n].addEventListener('input', () => { rep.touched = true; syncRep(); }));
  $('#cancelBtn').onclick = () => $('#eventDlg').close();
  $('#deleteBtn').onclick = del;
  $('#fotoBtn').onclick = () => $('#fotoInput').click();
  $('#fotoInput').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    $('#fotoBtn').disabled = true; $('#fotoBtn').textContent = 'Preparo la foto…';
    let msg = 'Foto di sfondo impostata';
    try { await Sfondo.add(file); await Sfondo.show(); } catch (err) { msg = err.message || 'Foto non salvata, riprova.'; }
    await renderSfondi(); toast(msg);
  };
  $('#scuro').oninput = e => Sfondo.setDark(e.target.value);
  $('#scuro').onchange = e => Sfondo.saveDark(Number(e.target.value)).catch(() => toast('Regolazione non salvata, riprova.'));
  $('#closeSettingsBtn').onclick = () => $('#settingsDlg').close();
  $('#connectBtn').onclick = () => {
    if ($('#connectBtn').dataset.action === 'relogin') { sessionStorage.removeItem('agenda.authFailed'); Google.signIn(false); return; }
    if (state.backend === Google) {
      Google.signOut(); localStorage.setItem(LS.mode, 'demo');
      state.backend = Demo; state.calendars = []; $('#settingsDlg').close(); load(); return;
    }
    const id = $('#clientIdInput').value.trim();
    if (!/\.apps\.googleusercontent\.com$/.test(id)) { toast('Incolla l\'ID client che finisce con .apps.googleusercontent.com'); return; }
    if (location.protocol === 'file:') { toast('Per collegare Google l\'app va aperta da un indirizzo web (https o localhost).'); return; }
    localStorage.setItem(LS.clientId, id);
    Google.signIn(false);
  };
  $('#demoBtn').onclick = () => { localStorage.removeItem(LS.demo); state.calendars = []; $('#settingsDlg').close(); load(); toast('Dati demo ripristinati'); };

  // scorciatoie da tastiera (Mac)
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'j') move(-1);
    else if (k === 'arrowright' || k === 'k') move(1);
    else if (k === 't') $('#todayBtn').click();
    else if (k === 'g' || k === 'd') setView('day');
    else if (k === 's' || k === 'w') setView('week');
    else if (k === 'm') setView('month');
    else if (k === 'n' || k === 'c') { e.preventDefault(); openEvent(null); }
  });
  // ricarica quando l'app torna in primo piano
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); refreshSide(); } });
  // aggiorna la linea "adesso" ogni minuto
  setInterval(() => { if (!document.querySelector('dialog[open]')) render(); }, 60000);
}

function init() {
  applyTheme(localStorage.getItem('agenda.theme') || 'navy');
  document.querySelector('.brand img').src = `icons/${appIcon()}-192.png`;
  Rules.load();
  bind();
  const r = Google.handleRedirect();
  if (r && r.retry) { try { Google.signIn(false); return; } catch { /* manca ID client */ } }
  if (r && r.error) toast(r.error);
  const resume = JSON.parse(localStorage.getItem(LS.resume) || 'null');
  if (r && resume) { state.view = resume.view; state.date = parseYmd(resume.date); }
  localStorage.removeItem(LS.resume);
  if (localStorage.getItem(LS.mode) === 'google') state.backend = Google;
  load();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();
