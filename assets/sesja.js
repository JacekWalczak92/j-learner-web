// ════════════════════════════════════════════════════════════════════════════
//  Terminy — od v42 wspólne, w tabeli Supabase shared_terms (supabase/terminy.sql; każdy zalogowany
//  dodaje, edytuje swoje, admin wszystkie). UI w app.js (sekcja TERMINY). Tu zostają: daty sesji
//  (SESJA.main/retake), rodzaje terminów (TERM_KINDS), plik .ics (termsIcs) i stara lista z wydruku
//  „Sesja — Semestr zimowy (III)” (16.11.2026) — pokazywana tylko, gdy bazy nie da się odczytać (sesjaFallbackTerms).
//  Termin: { what, date?, time?, form?, session?: true (w sesji, termin nieustalony),
//            tbd?: true (brak wpisanego terminu), task?: "treść zadania" }.
//  Kolizje (≥ 2 terminy jednego dnia) liczy sesjaCollisions().
// ════════════════════════════════════════════════════════════════════════════

export const SESJA = {
  title: "Semestr zimowy (III)",
  printed: "2026-11-16",
  start: "2026-10-01",          // początek osi czasu (start roku akademickiego)
  lastClasses: "2027-01-31",
  main: ["2027-02-01", "2027-02-14"],
  retake: ["2027-02-15", "2027-02-28"],
  note: "Daty szacowane („w sesji”, „na ostatnich zajęciach”) nie są potwierdzone — sprawdź w serwisie WNS.",
  subjects: [
    { name: "Podstawy ochrony własności intelektualnej", kind: "wykład", ects: 1, hours: 15, credit: "zal. z oceną",
      terms: [{ what: "zaliczenie na ocenę", date: "2026-12-06", time: "8:00", form: "test · papierowy · w sali" }] },
    { name: "Psychologia edukacyjna", kind: "wykład", ects: 3, hours: 30, credit: "zal. z oceną",
      terms: [{ what: "egzamin", date: "2027-01-24", form: "test · papierowy · w sali" }] },
    { name: "Psychologia różnic indywidualnych", kind: "ćwiczenia", ects: 3, hours: 30, credit: "zal. z oceną",
      terms: [
        { what: "zaliczenie na ocenę", date: "2027-01-24", form: "test · online · w sali" },
        { what: "projekt", date: "2027-01-24", form: "projekt · papierowy · w sali" },
      ] },
    { name: "Introduction to psychology", kind: "wykład", ects: 2, hours: 30, credit: "zal. z oceną",
      terms: [
        { what: "zaliczenie na ocenę", date: "2027-01-31", form: "pisemny · online · w sali" },
        { what: "prezentacja", date: "2027-01-31", form: "projekt · papierowy · w sali" },
      ] },
    { name: "Podstawy statystyki psychologicznej", kind: "wykład A", ects: 2, hours: 30, credit: "zal. z oceną",
      terms: [{ what: "egzamin", session: true, form: "test · papierowy · w sali" }] },
    { name: "Psychologia kliniczna dzieci i młodzieży", kind: "wykład", ects: 3, hours: 30, credit: "egzamin",
      terms: [
        { what: "egzamin", session: true, form: "test · online · w sali" },
        { what: "zadanie", date: "2026-11-03", task: "Uporządkować materiały z zajęć" },
      ] },
    { name: "Psychologia poznania społecznego", kind: "wykład", ects: 3, hours: 30, credit: "egzamin",
      terms: [
        { what: "egzamin", session: true, form: "test · papierowy · w sali" },
        { what: "zadanie", date: "2026-11-03", task: "Ogarnąć materiał, uporządkować i wgrać" },
      ] },
    { name: "Psychologia różnic indywidualnych", kind: "wykład", ects: 3, hours: 30, credit: "egzamin",
      terms: [{ what: "egzamin", session: true, form: "test · online · w sali" }] },
    { name: "Psychologia wychowawcza", kind: "wykład", ects: 3, hours: 30, credit: "egzamin",
      terms: [{ what: "egzamin", session: true, form: "pisemny · papierowy · w sali" }] },
    { name: "Podstawy statystyki psychologicznej", kind: "ćwiczenia A", ects: 2, hours: 15, credit: "zal. z oceną",
      terms: [{ what: "zaliczenie na ocenę", tbd: true }] },
    { name: "Psychologia poznania społecznego", kind: "ćwiczenia", ects: 3, hours: 30, credit: "zal. z oceną",
      terms: [{ what: "zaliczenie na ocenę", tbd: true }] },
    { name: "Socjologia", kind: "wykład", ects: 2, hours: 15, credit: "egzamin",
      terms: [{ what: "egzamin", tbd: true }] },
  ],
};

/** Wszystkie terminy jako płaska lista { ...term, subject }. */
export function sesjaTerms(s = SESJA) {
  return s.subjects.flatMap((sub) => sub.terms.map((t) => ({ ...t, subject: sub })));
}

/** Rodzaje terminów (jak w kolumnie kind w shared_terms). */
export const TERM_KINDS = [
  { key: "egzamin", label: "Egzamin" },
  { key: "zaliczenie", label: "Zaliczenie" },
  { key: "kolokwium", label: "Kolokwium" },
  { key: "deadline", label: "Deadline / zadanie" },
  { key: "projekt", label: "Projekt / prezentacja" },
  { key: "inne", label: "Inne" },
];
export const termKindLabel = (k) => (TERM_KINDS.find((x) => x.key === k) || TERM_KINDS[TERM_KINDS.length - 1]).label;

/** Stara lista z sesja.js w kształcie wierszy shared_terms (zapasowo, bez bazy). Zadania pomijamy. */
export function sesjaFallbackTerms(s = SESJA) {
  const cnt = new Map();
  for (const sub of s.subjects) cnt.set(sub.name, (cnt.get(sub.name) || 0) + 1);
  const kindOf = (w) => /egzamin/.test(w) ? "egzamin" : /zalicz/.test(w) ? "zaliczenie" : /projekt|prezent/.test(w) ? "projekt" : "inne";
  let n = 0;
  return s.subjects.flatMap((sub) => sub.terms.filter((t) => !t.task).map((t) => ({
    id: "local-" + (n++), user_id: null, author_name: "", updated_by_name: "",
    subject: sub.name + (cnt.get(sub.name) > 1 ? " (" + sub.kind.replace(/ A$/, "") + ")" : ""),
    kind: kindOf(t.what), what: t.what, date: t.date || null, in_session: !!t.session,
    hour: t.time || "", note: t.form || "", created_at: s.printed, updated_at: s.printed,
  })));
}

/** Plik .ics z terminami mających datę (godzina → wydarzenie 1 h, bez godziny → cały dzień). */
export function termsIcs(terms, now = new Date()) {
  const esc = (v) => String(v).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const enc = new TextEncoder();
  const fold = (line) => { // RFC 5545: linie ≤ 75 bajtów UTF-8
    const out = []; let cur = "", len = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (len + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
      cur += ch; len += b;
    }
    out.push(cur);
    return out.join("\r\n ");
  };
  const d8 = (iso) => iso.replace(/-/g, "");
  const nextDay = (iso) => { const [y, m, d] = iso.split("-").map(Number); const x = new Date(Date.UTC(y, m - 1, d + 1)); return x.toISOString().slice(0, 10); };
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//J-Learner//Terminy//PL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:J-Learner · terminy", "X-WR-TIMEZONE:Europe/Warsaw",
    "BEGIN:VTIMEZONE", "TZID:Europe/Warsaw",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE",
  ];
  for (const t of terms) {
    if (!t.date) continue;
    const hm = /^(\d{1,2})[:.](\d{2})/.exec(t.hour || "");
    lines.push("BEGIN:VEVENT", "UID:" + t.id + "@j-learner-terminy", "DTSTAMP:" + stamp);
    if (hm) {
      const h = Number(hm[1]), m = hm[2], st = d8(t.date) + "T" + String(h).padStart(2, "0") + m + "00";
      lines.push("DTSTART;TZID=Europe/Warsaw:" + st, "DTEND;TZID=Europe/Warsaw:" + d8(t.date) + "T" + String(Math.min(h + 1, 23)).padStart(2, "0") + m + "00");
    } else {
      lines.push("DTSTART;VALUE=DATE:" + d8(t.date), "DTEND;VALUE=DATE:" + d8(nextDay(t.date)));
    }
    lines.push("SUMMARY:" + esc(t.kind.charAt(0).toUpperCase() + t.kind.slice(1) + ": " + t.subject + (t.what && !t.what.toLowerCase().startsWith(t.kind.slice(0, 6)) ? " · " + t.what : "")));
    if (t.note) lines.push("DESCRIPTION:" + esc(t.note));
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Daty, na które przypadają ≥ 2 terminy (bez zadań) → Map(data → liczba). */
export function sesjaCollisions(s = SESJA) {
  const cnt = new Map();
  for (const t of sesjaTerms(s)) if (t.date && !t.task) cnt.set(t.date, (cnt.get(t.date) || 0) + 1);
  return new Map([...cnt].filter(([, n]) => n > 1).sort());
}

/** Liczba dni od dziś (lokalnie, od północy) do daty ISO; ujemna = minęło. */
export function daysUntil(iso, now = new Date()) {
  const [y, m, d] = iso.split("-").map(Number);
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((new Date(y, m - 1, d) - a) / 864e5);
}

const WD = ["nd", "pn", "wt", "śr", "cz", "pt", "sb"];
const MON = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
/** „nd 24.01.2027” / { wd, day, mon } do kafelka daty. */
export function fmtDate(iso, { weekday = true, year = true } = {}) {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = WD[new Date(y, m - 1, d).getDay()];
  const dd = String(d).padStart(2, "0") + "." + String(m).padStart(2, "0") + (year ? "." + y : "");
  return (weekday ? wd + " " : "") + dd;
}
export function dateParts(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return { wd: WD[new Date(y, m - 1, d).getDay()], day: d, mon: MON[m - 1], year: y };
}
/** „dziś” / „jutro” / „za 5 dni” / „3 dni temu”. */
export function relDays(n) {
  if (n === 0) return "dziś";
  if (n === 1) return "jutro";
  if (n === -1) return "wczoraj";
  return n > 0 ? "za " + n + " dni" : -n + " dni temu";
}
