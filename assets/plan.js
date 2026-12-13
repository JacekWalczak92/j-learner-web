// ════════════════════════════════════════════════════════════════════════════
//  Plan zajęć — Psychologia II rok, grupa 2 (studia niestacjonarne), semestr zimowy 2026/27.
//  Dane z kalendarza „Plan UG Psychologia II rok gr.2 v6” (06.12.2026), godziny już w czasie polskim.
//  Nowy plan = podmień PLAN.days (i ewentualnie SUBJ). UI w app.js (sekcja PLAN ZAJĘĆ, zakładka „Plan”).
//  Zajęcia: [blok, rodzaj+nr, przedmiot, sala, prowadzący, { off?: true (odwołane), note? }].
//  Blok = godziny z SLOTS; rodzaj „W” = wykład, „C” = ćwiczenia.
// ════════════════════════════════════════════════════════════════════════════

export const SLOTS = {
  A: ["8:00", "10:15"],
  B: ["10:35", "12:50"],
  C: ["13:25", "15:40"],
  D: ["16:00", "18:15"],
  E: ["18:35", "20:50"],
};

/** Klucz → pełna nazwa (taka jak w sesja.js, żeby dopasować terminy zaliczeń). */
export const SUBJ = {
  klin: "Psychologia kliniczna dzieci i młodzieży",
  stat: "Podstawy statystyki psychologicznej",
  pozn: "Psychologia poznania społecznego",
  roz: "Psychologia różnic indywidualnych",
  edu: "Psychologia edukacyjna",
  wych: "Psychologia wychowawcza",
  intro: "Introduction to psychology",
  powi: "Podstawy ochrony własności intelektualnej",
  soc: "Socjologia",
};

const LIP = "prof. Małgorzata Lipowska", KON = "prof. Roman Konarski", FAN = "dr Agnieszka Fanslau",
  BUD = "prof. Dagmara Budnik-Przybylska", KAZ = "prof. Maria Kaźmierczak", DYK = "dr Dorota Dykalska",
  LAW = "dr Rafał Lawendowski", KOD = "dr Łukasz Kodłubański", ANI = "dr Paulina Anikiej-Wiczenbach",
  MIA = "dr Jacek Mianowski", PAW = "dr Paulina Pawlicka", BUZ = "mgr Aleksandra Buźniak",
  MUR = "mgr Natalia Murawska", LUS = "mgr Piotr Luszuk", GAJ = "mgr Anna Gajda";
const S205 = "Aula S205";

/** Domyślne foldery przedmiotów w Fiszkach i Testach na ten semestr (tworzone raz na konto i urządzenie,
 *  jak data/SemesterFolders.kt w aplikacji na telefon — nazwy muszą się zgadzać). Nowy semestr = nowy key i lista. */
export const SEMESTER_FOLDERS = {
  key: "2026-zima",
  names: ["Introduction to psychology", "Ochrona własności intelektualnej", "Podstawy statystyki psychologicznej",
    "Psychologia edukacyjna", "Psychologia kliniczna dzieci i młodzieży", "Psychologia poznania społecznego",
    "Psychologia różnic indywidualnych", "Psychologia wychowawcza", "Socjologia"],
};

export const PLAN = {
  title: "Psychologia II rok · grupa 2",
  term: "semestr zimowy 2026/27",
  updated: "2026-12-06",
  days: [
    ["2026-10-10", [["A", "W1", "klin", S205, LIP], ["B", "W1", "stat", S205, KON], ["C", "W1", "pozn", S205, FAN]]],
    ["2026-10-11", [["A", "W2", "klin", S205, LIP], ["B", "W3", "klin", S205, LIP], ["C", "W2", "stat", S205, KON]]],
    ["2026-10-24", [["A", "W1", "roz", S205, BUD], ["B", "W2", "roz", S205, BUD], ["C", "W1", "edu", S205, DYK]]],
    ["2026-10-25", [["A", "W1", "wych", S205, LAW], ["B", "W3", "roz", S205, BUD], ["C", "C1", "intro", "Sala C210", BUZ], ["D", "C1", "roz", "Sala C109", MUR]]],
    ["2026-11-07", [["A", "W4", "roz", S205, KAZ], ["B", "W1", "powi", S205, KOD], ["C", "W4", "klin", S205, ANI], ["D", "W5", "klin", S205, ANI]]],
    ["2026-11-08", [["A", "W2", "powi", S205, KOD], ["B", "W6", "klin", S205, ANI], ["C", "W2", "wych", S205, LAW], ["D", "W3", "wych", S205, LAW]]],
    ["2026-11-21", [["A", "W2", "pozn", S205, FAN], ["B", "W2", "edu", S205, DYK, { off: true }], ["C", "C2", "roz", "Sala C109", MUR], ["D", "C2", "intro", "Sala C201", BUZ]]],
    ["2026-11-22", [["A", "W1", "soc", S205, MIA], ["B", "C1", "stat", "Sala C110", LUS], ["C", "C3", "roz", "Sala C109", MUR]]],
    ["2026-12-05", [["A", "W5", "roz", S205, KAZ], ["B", "W3", "pozn", S205, FAN], ["C", "C2", "stat", "Sala C203", LUS]]],
    ["2026-12-06", [["A", "W3", "powi", S205, KOD], ["B", "C4", "roz", "Sala C111/112", MUR], ["C", "C1", "pozn", "Sala C110", GAJ], ["D", "C3", "intro", "Sala C109", BUZ]]],
    ["2026-12-12", [["A", "W3", "stat", S205, KON], ["B", "C5", "roz", "Sala C103", MUR], ["C", "C2", "pozn", "Sala C108", GAJ], ["D", "C4", "intro", "Sala C201", BUZ]]],
    ["2026-12-13", [["A", "W4", "stat", S205, KON], ["B", "W3", "edu", "Aula S204", PAW], ["C", "C3", "pozn", "Sala C109", GAJ], ["E", "W4", "pozn", S205, FAN, { note: "przeniesiony z 22.11.2026" }]]],
    ["2027-01-09", [["A", "W5", "stat", S205, KON], ["B", "W6", "roz", S205, KAZ], ["C", "W4", "wych", S205, LAW], ["D", "C4", "pozn", "Sala C109", GAJ]]],
    ["2027-01-10", [["A", "W2", "soc", S205, MIA], ["B", "W6", "stat", S205, KON], ["C", "W4", "edu", "Aula S211", PAW]]],
    ["2027-01-23", [["A", "W5", "pozn", "Aula S211", FAN], ["B", "W5", "edu", "Aula S211", "dr Magdalena Iwanowska"], ["C", "C3", "stat", "Sala C205", LUS], ["D", "C5", "intro", "Sala C201", BUZ]]],
    ["2027-01-24", [["A", "W6", "edu", S205, "dr Dorota Brzezińska"], ["B", "W3", "soc", S205, MIA], ["C", "C5", "pozn", "Sala C111/112", GAJ], ["D", "C6", "roz", "Sala C110", MUR]]],
    ["2027-01-30", [["A", "W5", "wych", S205, LAW], ["B", "W6", "wych", S205, LAW], ["C", "W6", "pozn", S205, FAN]]],
    ["2027-01-31", [["B", "C6", "intro", "Sala C111/112", BUZ], ["C", "C6", "pozn", "Sala C108", GAJ]]],
  ],
};

const toMin = (hm) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };

/** Płaska lista zajęć: { date, from, to, fromMin, toMin, lecture, no, key, subject, room, who, off, note }. */
export function planClasses(p = PLAN) {
  return p.days.flatMap(([date, items]) => items.map(([slot, kn, key, room, who, extra = {}]) => {
    const [from, to] = SLOTS[slot];
    return {
      date, from, to, fromMin: toMin(from), toMin: toMin(to),
      lecture: kn[0] === "W", no: Number(kn.slice(1)), key, subject: SUBJ[key] || key,
      room, who, off: !!extra.off, note: extra.note || "",
    };
  }));
}

/** Zjazdy: kolejne dni zajęć (sobota + niedziela) → [{ no, dates: [...], classes: [...] }]. */
export function planWeekends(list = planClasses()) {
  const out = [];
  for (const c of list) {
    const last = out[out.length - 1];
    const prevDate = last && last.dates[last.dates.length - 1];
    if (last && (prevDate === c.date || dayDiff(prevDate, c.date) === 1)) {
      if (prevDate !== c.date) last.dates.push(c.date);
      last.classes.push(c);
    } else out.push({ no: out.length + 1, dates: [c.date], classes: [c] });
  }
  return out;
}

function dayDiff(a, b) {
  const t = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 864e5);
}

/** Bieżąca data (ISO) i minuta dnia w Warszawie — plan jest w czasie polskim, niezależnie od strefy urządzenia. */
export function warsawNow(now = new Date()) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
  } catch (_) {
    const pad = (n) => String(n).padStart(2, "0");
    return { date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, min: now.getHours() * 60 + now.getMinutes() };
  }
}

/** Stan zajęć względem „teraz”: "past" | "now" | "future". */
export function classState(c, now = warsawNow()) {
  if (c.date !== now.date) return c.date < now.date ? "past" : "future";
  if (now.min >= c.toMin) return "past";
  return now.min >= c.fromMin ? "now" : "future";
}

export { dayDiff };
