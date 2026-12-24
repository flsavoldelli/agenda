/* Agenda — ripetizioni.
 * Solo calcoli, niente schermo e niente rete: traduce le regole RRULE di Google Calendar,
 * calcola le date di una serie e prepara le modifiche a "tutta la serie" o "da qui in poi".
 */
'use strict';

const Recur = (() => {
  const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const NOMI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const CORTI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const ORD = ['', 'primo', 'secondo', 'terzo', 'quarto'];
  const p2 = n => String(n).padStart(2, '0');
  const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const daysBetween = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
  const compact = d => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`;
  const utc = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const isLast = d => plus(d, 7).getMonth() !== d.getMonth();
  const nthOf = d => Math.ceil(d.getDate() / 7);

  /* Regola interna: { freq: daily|weekly|monthly|yearly, interval, days: [0-6], by: 'mday'|'nth'|'last',
   *   wd, n, until: Date (ultimo giorno compreso) | null, count: numero | null }
   * parse torna null se la regola è più complicata di quelle che il modulo sa mostrare. */
  function parse(lines, start) {
    if (!lines || lines.length !== 1 || !/^RRULE:/i.test(lines[0])) return null;
    const k = Object.fromEntries(lines[0].slice(6).toUpperCase().split(';').filter(Boolean).map(x => x.split('=')));
    if (Object.keys(k).some(x => !['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'COUNT', 'UNTIL', 'WKST'].includes(x))) return null;
    const r = { freq: (k.FREQ || '').toLowerCase(), interval: Number(k.INTERVAL || 1), days: [], by: 'mday', until: null, count: k.COUNT ? Number(k.COUNT) : null };
    if (!['daily', 'weekly', 'monthly', 'yearly'].includes(r.freq)) return null;
    if (k.UNTIL) {
      const m = k.UNTIL.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/); if (!m) return null;
      const n = m.slice(1, 7).map(x => Number(x || 0));
      const u = m[7] ? new Date(Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4], n[5])) : new Date(n[0], n[1] - 1, n[2], n[3], n[4], n[5]);
      r.until = day0(u);
      // il limite può cadere prima dell'orario dell'impegno: quel giorno allora è escluso
      if (m[4] && u < new Date(u.getFullYear(), u.getMonth(), u.getDate(), start.getHours(), start.getMinutes(), start.getSeconds())) r.until = plus(r.until, -1);
    }
    if (k.BYMONTHDAY && (!['monthly', 'yearly'].includes(r.freq) || Number(k.BYMONTHDAY) !== start.getDate())) return null;
    if (k.BYMONTH && (r.freq !== 'yearly' || Number(k.BYMONTH) !== start.getMonth() + 1)) return null;
    if (r.freq === 'weekly') {
      r.days = k.BYDAY ? k.BYDAY.split(',').map(x => WD.indexOf(x)) : [start.getDay()];
      if (r.days.includes(-1)) return null;
      if (r.interval > 1 && r.days.length > 1 && k.WKST && k.WKST !== 'MO') return null;
      r.days.sort((a, b) => (a + 6) % 7 - (b + 6) % 7);
    } else if (k.BYDAY) {
      const m = r.freq === 'monthly' && !k.BYMONTHDAY && k.BYDAY.match(/^(-1|[1-4])(SU|MO|TU|WE|TH|FR|SA)$/); if (!m) return null;
      r.wd = WD.indexOf(m[2]); r.n = Number(m[1]); r.by = r.n < 0 ? 'last' : 'nth';
    }
    return r;
  }

  function build(r, allDay) {
    let s = 'RRULE:FREQ=' + r.freq.toUpperCase();
    if (r.interval > 1) s += ';INTERVAL=' + r.interval;
    if (r.freq === 'weekly') s += ';BYDAY=' + r.days.map(d => WD[d]).join(',');
    if (r.freq === 'monthly' && r.by !== 'mday') s += ';BYDAY=' + r.n + WD[r.wd];
    if (r.count) s += ';COUNT=' + r.count;
    else if (r.until) s += ';UNTIL=' + (allDay ? compact(r.until) : utc(new Date(+new Date(r.until.getFullYear(), r.until.getMonth(), r.until.getDate() + 1) - 1000)));
    return [s];
  }

  const nthDay = (y, m, r) => {
    if (r.by === 'last') { const e = new Date(y, m + 1, 0); return plus(e, -((e.getDay() - r.wd + 7) % 7)); }
    const f = new Date(y, m, 1); return plus(f, (r.wd - f.getDay() + 7) % 7 + (r.n - 1) * 7);
  };

  // Giorni (a mezzanotte) della serie che parte da "first", in ordine, finché visit non torna false.
  function walk(r, first, visit) {
    const s = day0(first); let n = 0;
    const emit = d => {
      if (d < s) return true;
      if ((r.until && d > r.until) || (r.count && n >= r.count)) return false;
      n++; return visit(d) !== false;
    };
    for (let i = 0; i < 20000; i++) {
      const step = i * r.interval;
      if (r.freq === 'daily') { if (!emit(plus(s, step))) return; }
      else if (r.freq === 'weekly') {
        const mon = plus(s, -((s.getDay() + 6) % 7) + step * 7);
        for (const wd of r.days) if (!emit(plus(mon, (wd + 6) % 7))) return;
      } else {
        const y = s.getFullYear() + (r.freq === 'yearly' ? step : 0), m = s.getMonth() + (r.freq === 'monthly' ? step : 0);
        const d = r.freq === 'monthly' && r.by !== 'mday' ? nthDay(y, m, r) : new Date(y, m, s.getDate());
        if (d.getDate() !== s.getDate() && (r.freq === 'yearly' || r.by === 'mday')) { // il 31 di un mese corto: si salta
          if (r.until && d > r.until) return;
          continue;
        }
        if (!emit(d)) return;
      }
    }
  }
  function between(r, first, from, to) {
    const out = [], a = day0(from);
    walk(r, first, d => { if (d >= to) return false; if (d >= a) out.push(d); });
    return out;
  }
  function countBefore(r, first, day) {
    let n = 0; const lim = day0(day);
    walk(r, first, d => { if (d >= lim) return false; n++; });
    return n;
  }

  /* Primo giorno valido per la regola. base = inizio attuale della serie, delta = di quanti giorni è stata
   * spostata l'occorrenza, ref = giorno scritto nel modulo (dà il numero del mese o la data annuale). */
  function align(r, base, delta, ref) {
    const b = day0(base), sh = plus(b, delta), min = sh < b ? sh : b;
    if (r.freq === 'daily') return sh;
    if (r.freq === 'weekly') {
      if (delta && delta % 7 === 0) return sh;
      for (let i = 0; i < 7; i++) { const d = plus(min, i); if (r.days.includes(d.getDay())) return d; }
      return sh;
    }
    if (r.freq === 'monthly' && r.by !== 'mday') {
      const d = nthDay(sh.getFullYear(), sh.getMonth(), r);
      return delta || d >= b ? d : nthDay(sh.getFullYear(), sh.getMonth() + 1, r);
    }
    for (let i = 0; i < 100; i++) {
      const d = r.freq === 'monthly' ? new Date(min.getFullYear(), min.getMonth() + i, ref.getDate()) : new Date(min.getFullYear() + i, ref.getMonth(), ref.getDate());
      if (d.getDate() === ref.getDate() && d >= min) return d;
    }
    return sh;
  }

  // Chiude la serie appena prima dell'occorrenza indicata.
  function truncate(lines, original, allDay) {
    const u = allDay ? compact(plus(original, -1)) : utc(new Date(+original - 1000));
    return lines.map(l => /^RRULE:/i.test(l) ? l.replace(/;(COUNT|UNTIL)=[^;]*/gi, '').replace(/^RRULE:(COUNT|UNTIL)=[^;]*;/i, 'RRULE:') + ';UNTIL=' + u : l);
  }

  // Stessa durata e stesso orario di "span", ma a partire da un altro giorno.
  function moveSpan(d, span) {
    const t = (x, src) => new Date(x.getFullYear(), x.getMonth(), x.getDate(), src.getHours(), src.getMinutes(), src.getSeconds());
    return { start: t(d, span.start), end: t(plus(d, daysBetween(span.start, span.end)), span.end), allDay: span.allDay };
  }

  /* Prepara la modifica di una serie.
   * m: serie { start, end, allDay, recurrence }; ev: occorrenza toccata; data: modulo { start, end, allDay };
   * rep: { rule (dal modulo, null = non si ripete), touched, ref }; ch: { time, day } cosa è cambiato.
   * Torna { recurrence, span } dove undefined = "lascia com'è"; per 'following' anche old = regola della serie accorciata. */
  function plan(scope, m, ev, data, rep, ch) {
    const own = parse(m.recurrence, m.start);
    const zoneSwitch = data.allDay !== m.allDay;
    if (!own && !rep.touched && (ch.day || zoneSwitch || (ch.time && m.recurrence.length > 1)))
      throw new Error('Questa serie ha una regola particolare: per spostarla tutta scegli una nuova ripetizione qui, oppure usa Google Calendar.');
    const span = ch.time ? data : m;
    const delta = ch.day ? daysBetween(ev.original, data.start) : 0;

    if (delta % 7 && !rep.touched && own && own.freq === 'weekly' && own.days.includes(data.start.getDay()))
      throw new Error(`La serie cade già di ${NOMI[data.start.getDay()]}: per togliere un giorno, cambia i giorni della ripetizione.`);

    if (scope === 'all') {
      if (rep.touched && !rep.rule) return { recurrence: [], span: moveSpan(ch.day ? data.start : ev.original, span) };
      if (!ch.time && !rep.touched) return {};
      const rebuilt = rep.touched || ch.day || zoneSwitch || !!(own && own.until);
      const d = rebuilt ? align(rep.rule, m.start, delta, rep.ref) : day0(m.start);
      return { recurrence: rebuilt ? build(rep.rule, data.allDay) : undefined, span: moveSpan(d, span) };
    }

    const old = truncate(m.recurrence, ev.original, m.allDay);
    const from = ch.day ? data.start : ev.original;
    if (rep.touched && !rep.rule) return { old, recurrence: [], span: moveSpan(from, span) };
    if (rep.touched) return { old, recurrence: build(rep.rule, data.allDay), span: moveSpan(align(rep.rule, from, 0, rep.ref), span) };
    if (!own) {
      if (/[;:]COUNT=/i.test(m.recurrence.join())) throw new Error('Questa serie ha una regola particolare: per dividerla scegli una nuova ripetizione qui, oppure usa Google Calendar.');
      return { old, recurrence: m.recurrence, span: moveSpan(from, span) };
    }
    const r = ch.day || zoneSwitch ? { ...rep.rule } : { ...own };
    if (own.count) r.count = Math.max(1, own.count - countBefore(own, m.start, ev.original));
    const keep = !own.count && !ch.day && !zoneSwitch && !(own.until && ch.time);
    return { old, recurrence: keep ? m.recurrence : build(r, data.allDay), span: moveSpan(ch.day ? align(r, from, 0, rep.ref) : from, span) };
  }

  function describe(r) {
    const n = r.interval, giorni = r.days.map(d => CORTI[d]).join(', ');
    let t;
    if (r.freq === 'daily') t = n > 1 ? `ogni ${n} giorni` : 'ogni giorno';
    else if (r.freq === 'weekly') t = (n > 1 ? `ogni ${n} settimane` : 'ogni settimana') + `: ${giorni}`;
    else if (r.freq === 'monthly') t = (n > 1 ? `ogni ${n} mesi` : 'ogni mese') + (r.by === 'mday' ? '' : `, ${nthLabel(r)}`);
    else t = n > 1 ? `ogni ${n} anni` : 'ogni anno';
    if (r.count) t += r.count === 1 ? ', una volta sola' : `, per ${r.count} volte`;
    else if (r.until) t += `, fino al ${r.until.getDate()}/${r.until.getMonth() + 1}/${r.until.getFullYear()}`;
    return t;
  }
  function nthLabel(r) {
    const f = r.wd === 0; // domenica è femminile
    const o = r.by === 'last' ? 'ultimo' : ORD[r.n];
    return `${o === 'ultimo' ? (f ? "l'ultima" : "l'ultimo") : (f ? 'la ' + o.replace(/o$/, 'a') : 'il ' + o)} ${NOMI[r.wd]}`;
  }

  return { parse, build, between, countBefore, align, truncate, moveSpan, plan, describe, nthLabel, isLast, nthOf, daysBetween, CORTI, NOMI };
})();
if (typeof module !== 'undefined') module.exports = Recur;
