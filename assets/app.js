// ============================================================================
//  app.js (moduł ES) — J-Learner: logowanie, biblioteka (foldery + publiczne),
//  edytor materiałów oraz sesje (test/fiszki). Silnik sesji jak dotąd.
// ============================================================================

// Anty-clickjacking (hosting statyczny nie ustawi nagłówka).
if (window.self !== window.top) {
  try { window.top.location = window.self.location.href; } catch (_) { document.documentElement.style.display = "none"; }
}

import { JLParsers as JLP } from "./parsers.js?v=52";
import { JLDB as DB } from "./supabase.js?v=52";
import { SESJA, TERM_KINDS, termKindLabel, sesjaFallbackTerms, termsIcs, daysUntil, fmtDate as sesDate, dateParts, relDays } from "./sesja.js?v=52";
import { PLAN, SEMESTER_FOLDERS, SUBJ, planClasses, planWeekends, warsawNow, classState, dayDiff } from "./plan.js?v=52";

// ── Kursy (Neuro EN, Statystyka, Sensation & perception) ładowane dopiero przy wejściu ──
// To ~400 KB kodu, którego większość osób (same fiszki i testy) nie używa — start jest lżejszy.
// Po loadCourses() zmienne poniżej działają jak zwykłe importy.
let NEURO_BOARDS, boardById, boardSvgMarkup, gradeAnswer, normalizeAnswer, plAnswers, neuroVocabDecks, FILL_SETS, parseFillSentence, gradeFillBlanks;
let STAT_TOPICS, STAT_EXAM_SIZE, STAT_LEVELS, setStatsLevel, examGens, genById, parseNum, numClose, fmt;
let STAT_LABS, SENSE_TOPICS, SENSE_MIX_SIZE, senseMixGens, senseGenById;
let PERCEP_DECKS, PERCEP_FILL, PERCEP_TOPICS, PERCEP_LABS, PERCEP_MIX_SIZE, percepMixGens, percepGenById;
let ALL_LABS = []; // laboratoria Statystyki + eksperymenty z psychologii (trasa #/lab/<id>)
let _courses = null, coursesReady = false;
function loadCourses() {
  if (!_courses) {
    _courses = Promise.all([
      import("./neuro.js?v=52"), import("./stats.js?v=52"), import("./stats-lab.js?v=52"),
      import("./stats-sense.js?v=52"), import("./percep.js?v=52"),
    ]).then(([n, s, l, se, p]) => {
      ({ NEURO_BOARDS, boardById, boardSvgMarkup, gradeAnswer, normalizeAnswer, plAnswers, neuroVocabDecks, FILL_SETS, parseFillSentence, gradeFillBlanks } = n);
      ({ STAT_TOPICS, STAT_EXAM_SIZE, STAT_LEVELS, setStatsLevel, examGens, genById, parseNum, numClose, fmt } = s);
      ({ STAT_LABS } = l);
      ({ SENSE_TOPICS, SENSE_MIX_SIZE, senseMixGens, senseGenById } = se);
      ({ PERCEP_DECKS, PERCEP_FILL, PERCEP_TOPICS, PERCEP_LABS, PERCEP_MIX_SIZE, percepMixGens, percepGenById } = p);
      ALL_LABS = [...STAT_LABS, ...PERCEP_LABS];
      setStatsLevel(statsLevel);
      coursesReady = true;
    }).catch((e) => { _courses = null; throw e; });
  }
  return _courses;
}
const APP_VERSION = "52";
const MAX_CONTENT_BYTES = 5 * 1024 * 1024;

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
/** Ikona z zestawu SVG w index.html (symbole #i-…). */
const ico = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// iPhone/iPad (iPadOS udaje Maca — rozpoznajemy go po ekranie dotykowym) i tryb „z ekranu początkowego”.
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IS_APPLE = IS_IOS || /Macintosh/.test(navigator.userAgent);
const IS_STANDALONE = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

const state = {
  material: null,
  test: null,
  flash: null,
  my: {
    folders: [], stack: [{ id: null, name: "Moje materiały" }], category: null, _dirty: true,
    query: "", sort: "name",
    src: "all",   // Fiszki/Testy: all = moje + od autora, mine, pub
    subj: null,   // przedmiot wybrany chipem, gdy nie ma własnego folderu o tej nazwie
    lastFolders: [], lastMaterials: [], // ostatnio pobrane dane bieżącego widoku (filtr bez refetch)
  },
  pub: { items: [], query: "", section: "main", folder: null },
  terms: { list: [], loaded: false, fallback: false, err: "" }, // wspólne terminy (shared_terms)
  isAdmin: false, // konto autora (app_authors) — może usuwać materiały, MP3 i TXT „Od autora”
  audio: { items: [], query: "", current: null, queue: [] },
  texts: { items: [], query: "", cache: new Map() }, // TXT dla ElevenReadera (treść w cache po id)
  neuro: { board: null, mode: "type", answers: {}, results: {}, revealed: false, queue: [], busy: false },
  editing: null,
};

const LIB_CATEGORIES = [
  { key: "flashcards", type: "flashcards", name: "Fiszki", folderName: "Fiszki", icon: ico("cards"), sub: "Foldery i materiały z fiszkami" },
  { key: "test", type: "test", name: "Testy", folderName: "Testy ABCD", icon: ico("test"), sub: "Foldery i materiały z testami ABCD" },
];
const ROOT_STACK = { id: null, name: "Moje materiały" };

function normName(v) { return String(v || "").trim().toLowerCase(); }
function categoryByKey(key) { return LIB_CATEGORIES.find((c) => c.key === key) || null; }
function categoryByType(type) { return LIB_CATEGORIES.find((c) => c.type === type) || null; }
function isCategoryRootFolder(folder) {
  return (folder.parent_id || null) === null && LIB_CATEGORIES.some((c) => normName(c.folderName) === normName(folder.name));
}
function getCategoryFolder(categoryKey) {
  const cat = categoryByKey(categoryKey);
  if (!cat) return null;
  return state.my.folders.find((f) => (f.parent_id || null) === null && normName(f.name) === normName(cat.folderName)) || null;
}
function setCategoryRoot(categoryKey) {
  const cat = categoryByKey(categoryKey);
  const root = getCategoryFolder(categoryKey);
  if (!cat || !root) return false;
  state.my.category = cat.key;
  state.my.subj = null;
  state.my.stack = [{ ...ROOT_STACK }, { id: root.id, name: cat.name, categoryKey: cat.key, isCategoryRoot: true }];
  return true;
}
function setRootLibraryView() {
  state.my.category = null;
  state.my.stack = [{ ...ROOT_STACK }];
}

// ── Toast + globalna siatka bezpieczeństwa na nieobsłużone błędy ─────────────
let _toastTimer = null;
function showToast(msg, kind = "err") {
  let t = document.getElementById("jl-toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "jl-toast";
    t.setAttribute("role", "alert");
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = "jl-toast " + kind + " show";
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.remove("show"), 4200);
}

window.addEventListener("error", (e) => {
  console.error("Nieobsłużony błąd:", e.error || e.message);
  showToast("Wystąpił nieoczekiwany błąd. Jeśli się powtarza — odśwież stronę.");
});
window.addEventListener("unhandledrejection", (e) => {
  console.error("Nieobsłużona obietnica:", e.reason);
  const msg = e.reason && e.reason.message ? e.reason.message : "Wystąpił nieoczekiwany błąd.";
  showToast(msg);
  e.preventDefault();
});

// Wygaśnięcie sesji (nieudane odświeżenie tokenu) → czysty powrót do logowania.
DB.setSessionExpiredHandler(() => {
  document.querySelector("#user-box").classList.add("hidden");
  document.querySelector("#drive-links").classList.add("hidden");
  showScreen("screen-auth");
  setAuthStatus("Sesja wygasła — zaloguj się ponownie.", "err");
});

const FOCUS_SCREENS = new Set(["screen-test", "screen-flash", "screen-neuro", "screen-fill", "screen-stats"]);
function showScreen(id) {
  $$(".screen").forEach((s) => s.classList.toggle("is-active", s.id === id));
  // Tryb skupienia: w czasie nauki bez nagłówka, stopki i paska zakładek.
  document.body.classList.toggle("is-focus", FOCUS_SCREENS.has(id));
  document.body.dataset.screen = id;
  // Pasek systemowy telefonu w kolorze strony (w jasnym motywie nauka jest żółta).
  const tc = $("#theme-light");
  if (tc) tc.content = FOCUS_SCREENS.has(id) ? "#ffd23f" : "#4a63e6";
  closeAccountMenu();
  window.scrollTo({ top: 0 });
  scheduleSync();
}

// ════════════════════════════════════════════════════════════════════════════
//  HISTORIA PRZEGLĄDARKI — strzałki wstecz/dalej i gest „wstecz” na telefonie
// ════════════════════════════════════════════════════════════════════════════
// Widok biblioteki jest w hashu (#/moje/test/<folder>, #/od-autora/egzaminy,
// #/audio/txt, #/przedmioty/statystyka/cwiczenia…), więc odświeżenie i link wracają
// do tego samego miejsca. Nauka (test, fiszki, zadania, laboratorium, edytor) i okna
// to wpisy „tymczasowe” (jlAct / jlModal): wstecz je zamyka, a wyjście z nich
// przyciskiem w aplikacji cofa historię, żeby nie zostawał martwy wpis.
const ACTIVITY_SCREENS = new Set(["screen-editor", "screen-ready", "screen-test", "screen-flash", "screen-results",
  "screen-neuro", "screen-fill", "screen-stats", "screen-lab"]);
const NEURO_SLUGS = { boards: "plansze", cards: "fiszki", fill: "zdania" };
const STATS_SLUGS = { lab: "laboratorium", tasks: "zadania", sense: "cwiczenia" };
const PERCEP_SLUGS = { cards: "fiszki", tasks: "cwiczenia", fill: "zdania", lab: "eksperymenty" };
const slugKey = (map, slug) => Object.keys(map).find((k) => map[k] === slug) || null;
let curSubject = null;   // otwarty moduł w „Przedmiotach” (psych | neuro | percep | stats | null)
let _navReady = false;   // historia działa dopiero po wejściu do aplikacji
let _navBusy = false;    // trwa odtwarzanie widoku z historii (np. pobieranie materiału)
let _navReplace = false; // następna synchronizacja tylko podmienia bieżący wpis
let _popPending = false; // czekamy na popstate po własnym history.back()
let _popTimer = 0;
let _syncTimer = 0;
try { history.scrollRestoration = "manual"; } catch (_) {}

/** Adres bieżącego widoku (hash). */
function currentRoute() {
  const scr = document.body.dataset.screen;
  if (scr === "screen-ready" && state.material && state.material.id) return "#/material/" + encodeURIComponent(state.material.id);
  if (scr === "screen-lab" && state.labId) return "#/lab/" + state.labId;
  if (ACTIVITY_SCREENS.has(scr)) return "#/nauka";
  const tab = document.body.dataset.tab || "start";
  if (tab === "start") return "#/start";
  if (tab === "public") return "#/od-autora" + (state.pub.section === "exams" ? "/egzaminy" : "") +
    (state.pub.folder ? "/folder/" + encodeURIComponent(state.pub.folder) : "");
  if (tab === "audio") return "#/sluchaj" + (audioView === "txt" ? "/teksty" : "");
  if (tab === "plan") return "#/plan";
  if (tab === "subjects") {
    if (curSubject === "psych") return "#/kursy/psychologia";
    if (curSubject === "neuro") return "#/kursy/psychologia/zajecia-1/" + NEURO_SLUGS[neuroView];
    if (curSubject === "percep") return "#/kursy/psychologia/zajecia-2/" + PERCEP_SLUGS[percepView];
    if (curSubject === "stats") return "#/kursy/statystyka/" + STATS_SLUGS[statsView];
    return "#/kursy";
  }
  const cat = state.my.category;
  return "#/" + (cat === "test" ? "testy" : "fiszki") + state.my.stack.slice(2).map((f) => "/" + encodeURIComponent(f.id)).join("");
}

/** Hash → opis widoku. Nieznany hash (np. token z linku e-mail) = domyślna biblioteka. */
function parseRoute(hash) {
  const p = String(hash || "").replace(/^#\/?/, "").split("/").filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch (_) { return s; } });
  if (!String(hash || "").startsWith("#/")) return { kind: "lib", tab: "start" };
  switch (p[0]) {
    case "start": return { kind: "lib", tab: "start" };
    case "fiszki": return { kind: "lib", tab: "mine", cat: "flashcards", folders: p.slice(1) };
    case "testy": return { kind: "lib", tab: "mine", cat: "test", folders: p.slice(1) };
    case "sluchaj": return { kind: "lib", tab: "audio", view: p[1] === "teksty" ? "txt" : "mp3" };
    case "material": return p[1] ? { kind: "material", id: p[1] } : { kind: "lib", tab: "start" };
    case "lab": return { kind: "lab", id: p[1] };
    case "nauka": return { kind: "gone" };
    case "od-autora": {
      const fi = p.indexOf("folder");
      return { kind: "lib", tab: "public", section: p[1] === "egzaminy" ? "exams" : "main", folder: fi > 0 && p[fi + 1] ? p[fi + 1] : null };
    }
    case "audio": return { kind: "lib", tab: "audio", view: p[1] === "txt" ? "txt" : "mp3" };
    case "plan": return { kind: "lib", tab: "plan" };
    case "kursy":
    case "przedmioty": // stara nazwa zakładki
      // Stary adres Neuro EN (przed przeniesieniem do „Intro to psychology”) nadal działa.
      if (p[1] === "neuro") return { kind: "lib", tab: "subjects", subj: "neuro", view: slugKey(NEURO_SLUGS, p[2]) || "boards" };
      if (p[1] === "psychologia") {
        if (p[2] === "zajecia-1") return { kind: "lib", tab: "subjects", subj: "neuro", view: slugKey(NEURO_SLUGS, p[3]) || "boards" };
        if (p[2] === "zajecia-2") return { kind: "lib", tab: "subjects", subj: "percep", view: slugKey(PERCEP_SLUGS, p[3]) || "cards" };
        return { kind: "lib", tab: "subjects", subj: "psych" };
      }
      if (p[1] === "statystyka") return { kind: "lib", tab: "subjects", subj: "stats", view: slugKey(STATS_SLUGS, p[2]) || "lab" };
      return { kind: "lib", tab: "subjects" };
    case "moje": // stare adresy #/moje/fiszki|testy/<folder>
      if (p[1] === "testy" || p[1] === "fiszki") return { kind: "lib", tab: "mine", cat: p[1] === "testy" ? "test" : "flashcards", folders: p.slice(2) };
      return { kind: "lib", tab: "mine", cat: "flashcards", folders: [] };
    default:
      return { kind: "lib", tab: "start" };
  }
}

/** Ustawia widok biblioteki z opisu trasy (te same funkcje co kliknięcia). */
function applyLibRoute(r) {
  if (document.body.dataset.screen !== "screen-library") showScreen("screen-library");
  if (r.tab === "start") {
    switchTab("start");
  } else if (r.tab === "mine") {
    if (r.cat && setCategoryRoot(r.cat)) {
      for (const id of r.folders || []) {
        const parent = curFolderId();
        const f = state.my.folders.find((x) => String(x.id) === id && ((x.parent_id || null) === parent || state.my.stack.length === 2));
        if (!f) break;
        state.my.stack.push({ id: f.id, name: f.name, categoryKey: r.cat });
      }
    }
    switchTab("mine");
  } else if (r.tab === "public") {
    state.pub.section = r.section || "main";
    state.pub.folder = r.folder || null;
    switchTab("public");
  } else if (r.tab === "audio") {
    audioView = r.view || audioView;
    switchTab("audio");
  } else if (r.tab === "plan") {
    switchTab("plan");
  } else {
    switchTab("subjects");
    if (r.subj === "neuro") { neuroView = r.view; showSubject("neuro"); }
    else if (r.subj === "percep") { percepView = r.view; showSubject("percep"); }
    else if (r.subj === "psych") showSubject("psych");
    else if (r.subj === "stats") { statsView = r.view; showSubject("stats"); }
  }
}

/** Wyjście z nauki/edytora przez „wstecz”; false = zostajemy (niezapisane zmiany w edytorze). */
function leaveActivity() {
  const scr = document.body.dataset.screen;
  if (scr === "screen-editor" && editorDirty) {
    // Przywracamy wpis edytora i pytamy jak przy „Anuluj” — „Zostań” nic nie psuje.
    history.pushState({ jlAct: 1 }, "", location.pathname + location.search + "#/nauka");
    $("#btn-ed-cancel").click();
    return false;
  }
  if (scr === "screen-test" || scr === "screen-flash") flushProgress();
  if (scr === "screen-lab") $("#lab-body").innerHTML = "";
  return true;
}

/** Otwiera widok z historii (wstecz/dalej) albo z adresu przy starcie. */
async function applyRoute(hash, { initial = false } = {}) {
  const r = parseRoute(hash);
  const scr = document.body.dataset.screen;
  if (!initial && ACTIVITY_SCREENS.has(scr) && !leaveActivity()) return;
  // Kursy i laboratoria wczytują się przy pierwszym wejściu — przed ustawieniem widoku, żeby historia się zgadzała.
  if ((r.kind === "lab" || (r.kind === "lib" && r.subj && r.subj !== "psych")) && !coursesReady) await loadCourses().catch(() => {});
  _navBusy = true;
  try {
    if (r.kind === "lib") applyLibRoute(r);
    else {
      // Pod materiałem/laboratorium zostaje biblioteka, do której wraca „wstecz”.
      if (initial || ACTIVITY_SCREENS.has(scr)) applyLibRoute({ kind: "lib", tab: "start" });
      if (initial) { _navBusy = false; _navReplace = true; syncHistory(); _navBusy = true; }
      if (r.kind === "material") await openMaterial(r.id);
      else if (r.kind === "lab" && ALL_LABS.some((l) => l.id === r.id)) openLab(ALL_LABS.find((l) => l.id === r.id));
    }
  } finally {
    _navBusy = false;
    // Start z linku do materiału: biblioteka już podmieniona, materiał = nowy wpis nad nią.
    _navReplace = !(initial && r.kind !== "lib");
    syncHistory();
  }
}

function scheduleSync() {
  if (!_syncTimer) _syncTimer = setTimeout(() => { _syncTimer = 0; syncHistory(); }, 0);
}

function navBack() {
  _popPending = true;
  clearTimeout(_popTimer);
  // Gdyby „wstecz” nie miało dokąd pójść (brak popstate) — nie blokujemy historii na zawsze.
  _popTimer = setTimeout(() => { if (_popPending) { _popPending = false; history.replaceState({}, ""); syncHistory(); } }, 600);
  history.back();
}

/** Dopasowuje historię do tego, co widać: nowy wpis, podmiana albo cofnięcie wpisu tymczasowego. */
function syncHistory() {
  if (!_navReady || _navBusy || _popPending) return;
  const scr = document.body.dataset.screen;
  if (!scr || scr === "screen-auth") return;
  const st = history.state || {};
  const modal = !$("#modal-overlay").classList.contains("hidden");
  const act = ACTIVITY_SCREENS.has(scr);
  const route = currentRoute();
  const url = location.pathname + location.search + route;
  if (_navReplace) {
    _navReplace = false;
    if (location.hash !== route || !!st.jlAct !== act || st.jlModal) history.replaceState(act ? { jlAct: 1 } : {}, "", url);
  } else {
    if (st.jlModal && !modal) return navBack();
    if (st.jlAct && !act && !st.jlModal) return navBack();
    if (location.hash !== route) {
      if (st.jlModal || (act && st.jlAct)) history.replaceState(st, "", url);
      else if (act) history.pushState({ jlAct: 1 }, "", url);
      else if (!st.jlAct && location.hash.startsWith("#/")) history.pushState({}, "", url);
      else history.replaceState({}, "", url);
    }
  }
  if (modal && !(history.state || {}).jlModal) history.pushState({ jlModal: 1, jlAct: act ? 1 : 0 }, "", url);
}

window.addEventListener("popstate", () => {
  if (_popPending) { _popPending = false; clearTimeout(_popTimer); syncHistory(); return; }
  if (!_navReady || document.body.dataset.screen === "screen-auth") return;
  const st = history.state || {};
  const modalOpen = !$("#modal-overlay").classList.contains("hidden");
  if (modalOpen && !st.jlModal) {
    _navReplace = true;
    closeModal(); // jak „Anuluj”
    if (location.hash === currentRoute()) return;
  } else if (st.jlModal && !modalOpen) return navBack(); // „dalej” do zamkniętego okna
  if (parseRoute(location.hash).kind === "gone") {
    // „Dalej” do zakończonej nauki — nie da się jej odtworzyć.
    if (ACTIVITY_SCREENS.has(document.body.dataset.screen)) return;
    return navBack();
  }
  if (location.hash === currentRoute()) return;
  applyRoute(location.hash);
});

// ════════════════════════════════════════════════════════════════════════════
//  AUTH
// ════════════════════════════════════════════════════════════════════════════
/** Fabryka setterów statusu — jeden wzorzec dla auth/biblioteki/edytora. */
function makeStatus(sel) {
  return (msg, kind = "") => {
    const el = $(sel);
    if (!el) return;
    el.textContent = msg;
    el.className = "status" + (kind ? " " + kind : "");
  };
}
const setAuthStatus = makeStatus("#auth-status");

function initApp() {
  if (!DB.isConfigured()) {
    showScreen("screen-auth");
    setAuthStatus("Aplikacja nie jest skonfigurowana — uzupełnij dane Supabase w assets/config.js.", "err");
    $("#btn-signin").disabled = true;
    $("#btn-signup").disabled = true;
    return;
  }
  if (initRecoveryFlow()) return;
  if (DB.getUser()) enterApp();
  else showScreen("screen-auth");
}

async function enterApp() {
  const u = DB.getUser();
  $("#user-email").textContent = u ? u.email : "";
  $("#account-initial").textContent = u && u.email ? u.email[0].toUpperCase() : "?";
  $("#user-box").classList.remove("hidden");
  $("#drive-links").classList.remove("hidden");
  setRootLibraryView();
  state.my._dirty = true;
  // Konto autora: od razu z pamięci (bez czekania na serwer), sprawdzenie w tle.
  const adminKey = "jl_admin:" + (u ? u.id : "");
  state.isAdmin = localStorage.getItem(adminKey) === "1";
  DB.isAuthor().then((v) => {
    try { localStorage.setItem(adminKey, v ? "1" : "0"); } catch (_) {}
    if (v === state.isAdmin || !DB.getUser()) return;
    state.isAdmin = v;
    if (_navReady && document.body.dataset.screen === "screen-library") applyRoute(location.hash);
  });
  loadTerms(); // w tle: plakietka w menu konta + terminy w planie
  loadNews(); // w tle: baner „Nowe materiały”
  showScreen("screen-library");
  await seedDefaultFolders();
  _navReady = true;
  await applyRoute(location.hash, { initial: true });
  if (!maybeWelcome()) maybeInstallHint();
}

/** Zapewnia dwa główne katalogi-sekcje: „Fiszki” oraz „Testy ABCD”. */
async function seedDefaultFolders() {
  await ensureCategoryRootFolders();
}

async function ensureCategoryRootFolders() {
  if (!DB.getUser()) return;
  try {
    let folders = (await DB.listFolders()) || [];
    for (const cat of LIB_CATEGORIES) {
      const exists = folders.some((f) => (f.parent_id || null) === null && normName(f.name) === normName(cat.folderName));
      if (!exists) {
        const created = await DB.createFolder(cat.folderName, null);
        if (created) folders.push(created);
      }
    }
    await ensureSemesterFolders(folders);
    state.my.folders = folders;
    state.my._dirty = false;
  } catch (_) {}
}

/** Foldery przedmiotów semestru w Fiszkach i Testach — raz na semestr (usunięty folder nie wraca). */
async function ensureSemesterFolders(folders) {
  const key = "jl_sem_folders:" + DB.getUserId();
  const sem = SEMESTER_FOLDERS.key;
  const meta = (DB.getUser() || {}).user_metadata || {};
  // Znacznik „już utworzone” jest w koncie (user_metadata), więc działa na każdym urządzeniu;
  // localStorage zostaje jako szybka ścieżka i przenosi stary znacznik z urządzenia do konta.
  const markAccount = () => DB.updateUserData({ jl_sem_folders: sem }).catch(() => {});
  const markLocal = () => { try { localStorage.setItem(key, sem); } catch (_) {} };
  if (meta.jl_sem_folders === sem) { markLocal(); return; }
  if (localStorage.getItem(key) === sem) { markAccount(); return; }
  // Nowe urządzenie bez znacznika: jeśli jest choć jeden folder semestru, konto zostało już
  // przygotowane wcześniej — nie odtwarzamy folderów, które ktoś celowo usunął.
  const semNames = new Set(SEMESTER_FOLDERS.names.map(normName));
  if (folders.some((f) => f.parent_id && semNames.has(normName(f.name)))) { markLocal(); markAccount(); return; }
  for (const cat of LIB_CATEGORIES) {
    const root = folders.find((f) => (f.parent_id || null) === null && normName(f.name) === normName(cat.folderName));
    if (!root) return;
    const have = new Set(folders.filter((f) => f.parent_id === root.id).map((f) => normName(f.name)));
    const made = await Promise.all(SEMESTER_FOLDERS.names.filter((n) => !have.has(normName(n)))
      .map((n) => DB.createFolder(n, root.id).catch(() => null)));
    made.forEach((f) => f && folders.push(f));
  }
  markLocal(); markAccount();
}

function setAuthBusy(busy) {
  $("#btn-signin").disabled = busy;
  $("#btn-signup").disabled = busy;
}
function readAuthForm() {
  const email = $("#auth-email").value.trim();
  const pass = $("#auth-pass").value;
  if (!email || !pass) { setAuthStatus("Podaj e-mail i hasło.", "err"); return null; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setAuthStatus("To nie wygląda na poprawny adres e-mail.", "err"); return null; }
  return { email, pass };
}

async function doSignIn() {
  const form = readAuthForm();
  if (!form) return;
  setAuthBusy(true);
  setAuthStatus("Logowanie…");
  try { await DB.signIn(form.email, form.pass); setAuthStatus(""); await enterApp(); }
  catch (e) { setAuthStatus(e.message, "err"); }
  finally { setAuthBusy(false); }
}

async function doSignUp() {
  const form = readAuthForm();
  if (!form) return;
  setAuthBusy(true);
  setAuthStatus("Zakładam konto…");
  try {
    const { needsConfirm } = await DB.signUp(form.email, form.pass);
    if (needsConfirm) setAuthStatus("Konto utworzone. Potwierdź adres e-mail, potem się zaloguj.", "ok");
    else { setAuthStatus(""); await enterApp(); }
  } catch (e) { setAuthStatus(e.message, "err"); }
  finally { setAuthBusy(false); }
}

function doSignOut() {
  closeAccountMenu();
  stopAudio();
  state.isAdmin = false;
  _newsItems = []; renderNews();
  state.terms = { list: [], loaded: false, fallback: false, err: "" };
  state.texts = { items: [], query: "", cache: new Map() };
  DB.signOut();
  $("#user-box").classList.add("hidden");
  $("#drive-links").classList.add("hidden");
  showScreen("screen-auth");
  setAuthStatus("");
}

$("#btn-signin").addEventListener("click", doSignIn);
$("#btn-signup").addEventListener("click", doSignUp);
$("#btn-logout").addEventListener("click", doSignOut);

// ── Menu konta (dyski, ważne linki, wylogowanie) ──────────────────────────────
function closeAccountMenu() {
  const m = document.getElementById("account-menu");
  if (!m || m.classList.contains("hidden")) return;
  m.classList.add("hidden");
  $("#btn-account").setAttribute("aria-expanded", "false");
}
$("#btn-account").addEventListener("click", (e) => {
  e.stopPropagation();
  const m = $("#account-menu");
  const open = m.classList.toggle("hidden") === false;
  $("#btn-account").setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", (e) => { if (!e.target.closest("#user-box")) closeAccountMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAccountMenu(); });
$("#auth-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") doSignIn(); });
$("#btn-pass-show").addEventListener("click", (e) => {
  const inp = $("#auth-pass"), show = inp.type === "password";
  inp.type = show ? "text" : "password";
  e.currentTarget.setAttribute("aria-pressed", String(show));
  e.currentTarget.setAttribute("aria-label", show ? "Ukryj hasło" : "Pokaż hasło");
  e.currentTarget.innerHTML = ico(show ? "eye-off" : "eye");
});

// ── TERMINY (menu konta → okno; wspólna tabela shared_terms, zapasowo stara lista z sesja.js) ──
const SES_RANGE = (a, b) => sesDate(a, { weekday: false, year: false }) + "–" + sesDate(b, { weekday: false });
const TERM_WHEN = { date: "W wybranym dniu", session: "W sesji — dzień jeszcze nieznany", tbd: "Jeszcze nie wiadomo" };

/** Pobiera terminy z bazy; gdy się nie da (brak sieci / tabeli), pokazuje starą listę z sesja.js. */
async function loadTerms() {
  try {
    state.terms = { list: (await DB.listTerms()) || [], loaded: true, fallback: false, err: "" };
  } catch (e) {
    state.terms = { list: sesjaFallbackTerms(), loaded: true, fallback: true, err: e.message || "" };
  }
  updateTermsMenu();
  if (document.body.dataset.tab === "plan" && document.body.dataset.screen === "screen-library") renderPlan();
  if (document.body.dataset.tab === "start" && document.body.dataset.screen === "screen-library") renderStart();
  return state.terms.list;
}
const termsList = () => (state.terms.loaded ? state.terms.list : sesjaFallbackTerms());
const canEditTerm = (t) => !state.terms.fallback && (state.isAdmin || (t.user_id && t.user_id === DB.getUserId()));

/** Podpis autora: zapamiętany na tym urządzeniu albo z własnych wpisów. */
function termNick() {
  const uid = DB.getUserId();
  return localStorage.getItem("jl_nick:" + uid) ||
    (termsList().find((t) => t.user_id === uid && t.author_name) || {}).author_name || "";
}

/** Najbliższy przyszły termin z datą albo null. */
function nextSesjaTerm() {
  return termsList().filter((t) => t.date && daysUntil(t.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

/** Terminy poza oknem: karta „Najbliższy termin” na Starcie i krótka lista nad planem zajęć. */
function updateTermsMenu() {
  const ahead = termsList().filter((t) => t.date && daysUntil(t.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.hour || "").localeCompare(b.hour || ""));
  const sess = daysUntil(SESJA.retake[1]) >= 0
    ? "Sesja " + SES_RANGE(SESJA.main[0], SESJA.main[1]) + ", poprawki do " + sesDate(SESJA.retake[1], { weekday: false, year: false }) : "";
  const row = (t) => {
    const d = daysUntil(t.date);
    const p = dateParts(t.date);
    return `<li><button type="button" class="term-mini${d <= 7 ? " is-soon" : ""}" data-terms>` +
      `<span class="tm-date${d <= 7 ? " is-soon" : ""}"><b>${p.day}</b><small>${p.mon}</small></span>` +
      `<span class="term-mini-text"><b>${escapeHtml(t.what || termKindLabel(t.kind))}</b><small>${escapeHtml(t.subject)}</small></span>` +
      `<span class="tm-rel${d <= 7 ? " is-soon" : ""}">${escapeHtml(d === 0 ? "dziś" : relDays(d))}</span></button></li>`;
  };
  const start = $("#start-term");
  if (start) {
    start.innerHTML = ahead.length
      ? `<div class="start-sec"><span class="start-label">Najbliższy termin</span><button type="button" class="btn btn-link btn-sm" data-terms>Wszystkie terminy</button></div>` +
        `<ul class="term-minis">${row(ahead[0])}</ul>`
      : "";
  }
  const plan = $("#plan-terms");
  if (plan) {
    plan.innerHTML = `<section class="plan-terms"><div class="start-sec"><span class="start-label">Terminy</span>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-terms>${ico("plus")}Dodaj / wszystkie</button></div>` +
      (ahead.length ? `<ul class="term-minis">${ahead.slice(0, 3).map(row).join("")}</ul>` : `<p class="plan-terms-empty">Brak nadchodzących terminów. Dodaj egzamin, zaliczenie albo deadline — zobaczą go wszyscy.</p>`) +
      (sess ? `<p class="plan-terms-sess">${escapeHtml(sess)}</p>` : "") + `</section>`;
  }
  document.querySelectorAll("#start-term [data-terms], #plan-terms [data-terms]").forEach((b) => b.addEventListener("click", () => openTermsModal()));
}

function termRowHtml(t) {
  const d = t.date ? daysUntil(t.date) : null;
  const p = t.date ? dateParts(t.date) : null;
  const date = p ? `<span class="tm-date${d >= 0 && d <= 7 ? " is-soon" : ""}"><b>${p.day}</b><small>${p.mon}</small></span>`
    : `<span class="tm-date is-open"><small>${t.in_session ? "w sesji" : "brak"}</small></span>`;
  const dup = t.what && [t.kind, termKindLabel(t.kind).toLowerCase()].includes(t.what.trim().toLowerCase()); // „egzamin” obok plakietki „Egzamin”
  const what = [dup ? "" : t.what, t.hour].filter(Boolean).join(" · ");
  const rel = d === null ? "" : d >= 0 ? relDays(d) : "";
  const by = t.author_name ? "dodał(a) " + t.author_name + (t.updated_by_name && t.updated_by_name !== t.author_name ? " · zmienił(a) " + t.updated_by_name : "") : "";
  return `<li class="tm-row${d !== null && d < 0 ? " is-past" : ""}" data-id="${escapeHtml(t.id)}">${date}` +
    `<span class="tm-body"><span class="tm-subj">${escapeHtml(t.subject)}</span>` +
    `<span class="tm-what"><span class="tm-kind is-${escapeHtml(t.kind)}">${escapeHtml(termKindLabel(t.kind))}</span>` +
    (what ? `<span>${escapeHtml(what)}</span>` : "") + (rel ? `<span class="tm-rel${d <= 7 ? " is-soon" : ""}">${escapeHtml(rel)}</span>` : "") + `</span>` +
    (t.note ? `<span class="tm-note">${escapeHtml(t.note)}</span>` : "") +
    (by ? `<span class="tm-by">${escapeHtml(by)}</span>` : "") + `</span>` +
    (canEditTerm(t) ? `<button class="icon-btn tm-edit" type="button" data-edit title="Edytuj" aria-label="Edytuj termin">${ico("edit")}</button>` : "") +
    `</li>`;
}

function renderTermsList(body) {
  const all = termsList();
  $("#modal-close").classList.remove("hidden");
  const dated = all.filter((t) => t.date).sort((a, b) => a.date.localeCompare(b.date) || (a.hour || "").localeCompare(b.hour || ""));
  const ahead = dated.filter((t) => daysUntil(t.date) >= 0);
  const past = dated.filter((t) => daysUntil(t.date) < 0).reverse();
  const sess = all.filter((t) => !t.date && t.in_session);
  const tbd = all.filter((t) => !t.date && !t.in_session);
  const group = (title, items) => items.length ? `<h4 class="tm-group">${title}</h4><ul class="tm-list">${items.map(termRowHtml).join("")}</ul>` : "";
  body.innerHTML =
    `<div class="tm-actions">` +
      (state.terms.fallback ? "" : `<button class="btn btn-primary btn-sm" type="button" data-add>${ico("plus")}Dodaj termin</button>`) +
      (dated.length ? `<button class="btn btn-ghost btn-sm" type="button" data-ics>${ico("download")}Do kalendarza (.ics)</button>` : "") +
      `<a class="btn btn-ghost btn-sm" href="https://wns.ug.edu.pl/strona/115603/egzaminy-i-zaliczenia-st-niestacjonarne" target="_blank" rel="noopener noreferrer">${ico("link")}WNS Terminy zaliczeń</a>` +
    `</div>` +
    (state.terms.fallback ? `<p class="tm-warn">${ico("alert")}Nie udało się pobrać wspólnych terminów${state.terms.err ? " (" + escapeHtml(state.terms.err) + ")" : ""}. Pokazuję zapisaną listę z 16.11 — bez dodawania i edycji.</p>` : "") +
    (all.length ? "" : `<p class="tm-empty">Nie ma jeszcze żadnych terminów. Dodaj pierwszy — zobaczą go wszyscy.</p>`) +
    group("Najbliższe", ahead) + group("W sesji — dzień jeszcze nieznany", sess) + group("Bez terminu", tbd) +
    (past.length ? `<details class="tm-past"><summary>Minione (${past.length})</summary><ul class="tm-list">${past.map(termRowHtml).join("")}</ul></details>` : "") +
    `<p class="ses-note">Sesja ${SES_RANGE(SESJA.main[0], SESJA.main[1])} · poprawki ${SES_RANGE(SESJA.retake[0], SESJA.retake[1])}. ` +
    `Terminy dodają wszyscy zalogowani — w razie wątpliwości sprawdź w <a href="https://wns.ug.edu.pl/wydzial/instytuty-wns/instytut-psychologii/ogloszenia-dla-studentow-zaocznych" target="_blank" rel="noopener noreferrer">ogłoszeniach WNS</a>.</p>`;
  body.querySelector("[data-add]")?.addEventListener("click", () => renderTermForm(body, null));
  body.querySelector("[data-ics]")?.addEventListener("click", downloadTermsIcs);
  for (const b of body.querySelectorAll("[data-edit]")) {
    const id = b.closest("[data-id]").dataset.id;
    b.addEventListener("click", () => renderTermForm(body, all.find((t) => t.id === id)));
  }
}

function renderTermForm(body, t) {
  const editing = !!t;
  t = t || { subject: "", kind: "egzamin", what: "", date: null, in_session: false, hour: "", note: "" };
  const when = t.date ? "date" : t.in_session ? "session" : editing ? "tbd" : "date";
  const subjects = [...new Set([...Object.values(SUBJ), ...termsList().map((x) => x.subject)])].sort((a, b) => a.localeCompare(b, "pl"));
  const nick = termNick();
  body.innerHTML =
    `<form class="tm-form" novalidate>` +
    `<label class="field"><span>Przedmiot</span><input class="text-input" name="subject" list="tm-subjects" maxlength="120" required value="${escapeHtml(t.subject)}" placeholder="zacznij pisać albo wybierz z listy" autocomplete="off" /></label>` +
    `<datalist id="tm-subjects">${subjects.map((s) => `<option value="${escapeHtml(s)}"></option>`).join("")}</datalist>` +
    `<label class="field"><span>Rodzaj</span><select class="text-input" name="kind">${TERM_KINDS.map((k) => `<option value="${k.key}"${k.key === t.kind ? " selected" : ""}>${k.label}</option>`).join("")}</select></label>` +
    `<label class="field"><span>Co dokładnie <small>(opcjonalnie)</small></span><input class="text-input" name="what" maxlength="200" value="${escapeHtml(t.what)}" placeholder="np. oddać esej, kolokwium z rozdz. 1–3" /></label>` +
    `<label class="field"><span>Kiedy</span><select class="text-input" name="when">${Object.entries(TERM_WHEN).map(([k, v]) => `<option value="${k}"${k === when ? " selected" : ""}>${v}</option>`).join("")}</select></label>` +
    `<div class="tm-form-row" data-daterow>` +
      `<label class="field"><span>Data</span><input class="text-input" type="date" name="date" value="${escapeHtml(t.date || "")}" /></label>` +
      `<label class="field"><span>Godzina <small>(opcjonalnie)</small></span><input class="text-input" name="hour" maxlength="20" value="${escapeHtml(t.hour)}" placeholder="np. 8:00 albo do 23:59" /></label>` +
    `</div>` +
    `<label class="field"><span>Notatka <small>(opcjonalnie)</small></span><textarea class="text-input" name="note" rows="2" maxlength="500" placeholder="forma, sala, link, co przynieść…">${escapeHtml(t.note)}</textarea></label>` +
    (editing ? "" : `<label class="field"><span>Twój podpis <small>(widzą go inni)</small></span><input class="text-input" name="nick" maxlength="40" value="${escapeHtml(nick)}" placeholder="np. imię" autocomplete="nickname" /></label>`) +
    `<p class="tm-err hidden" role="alert"></p>` +
    `<div class="modal-btn-row">` +
      (editing ? `<button class="btn btn-danger btn-sm tm-del" type="button" data-del>${ico("trash")}Usuń</button>` : "") +
      `<button class="btn btn-ghost" type="button" data-cancel>Anuluj</button>` +
      `<button class="btn btn-primary" type="submit">${editing ? "Zapisz" : "Dodaj"}</button>` +
    `</div></form>`;
  $("#modal-title").textContent = editing ? "Edytuj termin" : "Nowy termin";
  $("#modal-close").classList.add("hidden"); // w formularzu: Anuluj / Zapisz
  body.scrollTop = 0;
  const f = body.querySelector("form");
  const dateRow = body.querySelector("[data-daterow]");
  const syncWhen = () => dateRow.classList.toggle("hidden", f.when.value !== "date");
  f.when.addEventListener("change", syncWhen);
  syncWhen();
  const back = () => { $("#modal-title").textContent = "Terminy"; renderTermsList(body); body.scrollTop = 0; };
  const fail = (msg) => { const e = body.querySelector(".tm-err"); e.textContent = msg; e.classList.remove("hidden"); };
  body.querySelector("[data-cancel]").addEventListener("click", back);
  body.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (!(await modalConfirm("Usunąć termin?", t.subject + (t.what ? " · " + t.what : "") + " zniknie u wszystkich.", { danger: true, okLabel: "Usuń" }))) return openTermsModal();
    try { await DB.deleteTerm(t.id); showToast("Termin usunięty.", "ok"); } catch (e) { showToast(e.message, "err"); }
    await loadTerms();
    openTermsModal({ reload: false });
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const subject = f.subject.value.trim();
    if (!subject) return fail("Wpisz przedmiot."), f.subject.focus();
    if (f.when.value === "date" && !f.date.value) return fail("Wybierz datę albo zmień „Kiedy”."), f.date.focus();
    const row = {
      subject, kind: f.kind.value, what: f.what.value.trim(), note: f.note.value.trim(),
      date: f.when.value === "date" ? f.date.value : null, in_session: f.when.value === "session",
      hour: f.when.value === "date" ? f.hour.value.trim() : "",
    };
    const nickNow = f.nick ? f.nick.value.trim() : termNick();
    if (f.nick) localStorage.setItem("jl_nick:" + DB.getUserId(), nickNow);
    const btn = f.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      if (editing) await DB.updateTerm(t.id, { ...row, updated_by_name: nickNow });
      else await DB.createTerm({ ...row, author_name: nickNow });
      showToast(editing ? "Zapisano zmiany." : "Dodano termin — widzą go wszyscy.", "ok");
      await loadTerms();
      back();
    } catch (err) { fail(err.message); btn.disabled = false; }
  });
  setTimeout(() => (editing ? f.what : f.subject).focus(), 30);
}

function downloadTermsIcs() {
  const blob = new Blob([termsIcs(termsList())], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "j-learner-terminy.ics";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  showToast("Pobrano plik .ics — otwórz go, żeby dodać terminy do kalendarza.", "ok");
}

function openTermsModal({ reload = true } = {}) {
  closeAccountMenu();
  openModal("Terminy", (body) => {
    renderTermsList(body);
    if (reload) loadTerms().then(() => { if ($("#modal-box").classList.contains("modal-terms") && !body.querySelector("form")) renderTermsList(body); });
  }, { cls: "modal-terms" });
}
$("#btn-welcome").addEventListener("click", () => { closeAccountMenu(); openWelcome(); });

// ── Powitanie: 3 karty przy pierwszym logowaniu na tym urządzeniu (potem menu konta → „Jak to działa”) ──
const WELCOME = [
  { icon: "cards", title: "Fiszki: sprawdź, co już umiesz",
    text: "Z przodu pojęcie, z tyłu wyjaśnienie. Odwracasz kartę i oceniasz: Powtórz, Trudne, Dobre albo Łatwe. Trudne wracają częściej, łatwe znikają." },
  { icon: "test", title: "Testy: pytania A–D",
    text: "Wybierasz odpowiedź (czasem kilka dobrych) i od razu widzisz wynik z wyjaśnieniem. Sesja testowa udaje egzamin: wynik dopiero na końcu." },
  { icon: "home", title: "Start, Kursy i Plan",
    text: "Start pokazuje, co dziś: zajęcia, terminy, nowości od autora i powrót do nauki. Od autora — gotowe materiały dla roku. Kursy — ćwiczenia interaktywne do zajęć. Plan — zjazdy i terminy." },
];
function welcomeKey() { return "jl_welcome:" + (DB.getUserId() || ""); }
function openWelcome() {
  let i = 0;
  openModal("Jak to działa", (body) => {
    const draw = () => {
      const w = WELCOME[i];
      body.innerHTML = `<div class="welcome"><span class="welcome-ico">${ico(w.icon)}</span>` +
        `<span class="welcome-step">${i + 1} z ${WELCOME.length}</span><h3 class="welcome-title">${escapeHtml(w.title)}</h3>` +
        `<p class="welcome-text">${escapeHtml(w.text)}</p>` +
        `<span class="welcome-dots">${WELCOME.map((_, k) => `<i class="${k === i ? "is-on" : ""}"></i>`).join("")}</span></div>` +
        `<div class="modal-actions"><button type="button" class="btn btn-ghost" data-skip>${i === WELCOME.length - 1 ? "Zamknij" : "Pomiń"}</button>` +
        `<button type="button" class="btn btn-primary" data-next>${i === WELCOME.length - 1 ? "Zaczynamy" : "Dalej"}</button></div>`;
      body.querySelector("[data-skip]").addEventListener("click", closeModal);
      body.querySelector("[data-next]").addEventListener("click", () => { if (++i >= WELCOME.length) closeModal(); else draw(); });
    };
    draw();
  }, { cls: "modal-welcome", hideClose: true });
}
/** true = pokazano powitanie (wtedy bez drugiego okna z instalacją). */
function maybeWelcome() {
  try { if (localStorage.getItem(welcomeKey())) return false; localStorage.setItem(welcomeKey(), "1"); } catch (_) { return false; }
  openWelcome();
  return true;
}

// ── Instalacja na ekranie początkowym (iPhone: tylko ręcznie przez „Udostępnij”) ──
let _installPrompt = null; // Android/Chrome: natywne okno instalacji
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); _installPrompt = e; updateInstallMenu(); });
window.addEventListener("appinstalled", () => { _installPrompt = null; updateInstallMenu(); });
function updateInstallMenu() { $("#install-group").classList.toggle("hidden", IS_STANDALONE || !(IS_IOS || _installPrompt)); }

function openInstallHint() {
  closeAccountMenu();
  localStorage.setItem("jl_install_hint", "1");
  if (_installPrompt) {
    const p = _installPrompt; _installPrompt = null;
    p.prompt(); Promise.resolve(p.userChoice).finally(updateInstallMenu);
    return;
  }
  const ua = navigator.userAgent;
  const inApp = /FBAN|FBAV|Instagram|Messenger|Line\/|Snapchat|TikTok/i.test(ua); // przeglądarka w Messengerze itp.
  const where = /CriOS|FxiOS|EdgiOS/.test(ua) ? "przy pasku adresu" : "na dolnym pasku Safari (na iPadzie u góry)";
  openModal("Dodaj J-Learner do ekranu początkowego", (body) => {
    body.innerHTML = (inApp
      ? `<p class="modal-sub">Ta strona jest otwarta w przeglądarce innej aplikacji. Najpierw otwórz ją w Safari (menu ⋯ → „Otwórz w Safari”), a potem:</p>`
      : "") +
      `<ol class="install-steps">` +
      `<li>Dotknij <b>Udostępnij</b> ${ico("share")} ${where}.</li>` +
      `<li>Przewiń listę w dół i wybierz <b>Do ekranu początkowego</b> ${ico("plus")}.</li>` +
      `<li>Dotknij <b>Dodaj</b>. Ikona J-Learner pojawi się obok innych aplikacji.</li></ol>` +
      `<p class="modal-sub">Otwierany z ikony J-Learner działa na pełnym ekranie, a Safari nie kasuje jego danych. ` +
      `Zwykłą stronę Safari czyści po 7 dniach bez wizyty: wylogowuje i gubi niewysłany postęp oraz najlepsze wyniki.</p>` +
      `<div class="modal-btn-row"><button class="btn btn-primary" type="button" data-ok>Rozumiem</button></div>`;
    body.querySelector("[data-ok]").addEventListener("click", closeModal);
  }, { cls: "modal-install", hideClose: true });
}
$("#btn-install").addEventListener("click", openInstallHint);
updateInstallMenu();

/** Pierwsza wizyta z iPhone'a w przeglądarce: jednorazowa podpowiedź po zalogowaniu. */
function maybeInstallHint() {
  if (!IS_IOS || IS_STANDALONE || localStorage.getItem("jl_install_hint")) return;
  setTimeout(() => {
    if (document.body.dataset.screen === "screen-library" && $("#modal-overlay").classList.contains("hidden")) openInstallHint();
  }, 1500);
}
// Zainstalowana aplikacja: prośba o trwałe przechowywanie danych (Safari 17+, Chrome).
if (IS_STANDALONE) navigator.storage?.persist?.().catch(() => {});

// iPhone: klawiatura nachodzi na dół ekranu — jej wysokość jako --kb, okna dialogowe podnoszą się nad nią.
if (window.visualViewport) {
  const vv = window.visualViewport;
  const kb = () => document.documentElement.style.setProperty("--kb", Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + "px");
  vv.addEventListener("resize", kb);
  vv.addEventListener("scroll", kb);
}
updateTermsMenu();

// ── PLAN ZAJĘĆ (zakładka „Plan”; dane w plan.js, godziny w czasie polskim) ────
const PLAN_DAY = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const PLAN_MON = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
let _planTimer = 0;

/** „za 25 min” / „za 2 h 10 min”. */
function planIn(min) {
  if (min < 60) return "za " + min + " min";
  const h = Math.floor(min / 60), m = min % 60;
  return "za " + h + " h" + (m ? " " + m + " min" : "");
}
/** „12–13 grudnia” / „31 stycznia” / „30 października – 1 listopada”. */
function planRange(dates) {
  const p = dates.map((d) => d.split("-").map(Number));
  const [a, b] = [p[0], p[p.length - 1]];
  if (dates.length === 1) return a[2] + " " + PLAN_MON[a[1] - 1];
  return a[1] === b[1] ? a[2] + "–" + b[2] + " " + PLAN_MON[a[1] - 1] : a[2] + " " + PLAN_MON[a[1] - 1] + " – " + b[2] + " " + PLAN_MON[b[1] - 1];
}
/** Wspólne terminy przypadające na dzień zajęć z tego przedmiotu. „(wykład)”/„(ćwiczenia)” w nazwie zawęża do rodzaju zajęć. */
function planExams(c) {
  const name = c.subject.toLowerCase();
  return termsList().filter((t) => {
    if (t.date !== c.date) return false;
    const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(t.subject);
    if ((m ? m[1] : t.subject).trim().toLowerCase() !== name) return false;
    if (m && /wykład/i.test(m[2])) return c.lecture;
    if (m && /ćwicz/i.test(m[2])) return !c.lecture;
    return true;
  }).map((t) => (t.what || termKindLabel(t.kind)) + (t.hour ? " · " + t.hour : ""));
}

function planRowHtml(c, st, tag, examSeen) {
  const exams = examSeen.has(c.date + c.key) ? [] : planExams(c);
  if (exams.length) examSeen.add(c.date + c.key);
  const cls = ["plan-row", c.lecture ? "is-lecture" : "is-class"];
  if (c.off) cls.push("is-off");
  if (st === "past") cls.push("is-past");
  if (tag === "now") cls.push("is-now");
  if (tag === "next") cls.push("is-next");
  const flags = (c.off ? `<span class="plan-flag is-off">odwołane</span>` : "") +
    (tag === "now" ? `<span class="plan-flag is-now">trwa</span>` : tag === "next" ? `<span class="plan-flag is-next">następne</span>` : "") +
    exams.map((e) => `<span class="plan-flag is-exam">${escapeHtml(e)}</span>`).join("");
  return `<li class="${cls.join(" ")}">` +
    `<span class="plan-time"><b>${c.from}</b><small>${c.to}</small></span>` +
    `<span class="plan-body">` +
      `<span class="plan-subj">${escapeHtml(c.subject)}</span>` +
      `<span class="plan-meta"><span class="plan-kind">${c.lecture ? "Wykład" : "Ćwiczenia"} ${c.no}</span>` +
      `<span>${escapeHtml(c.room)}</span><span>${escapeHtml(c.who)}</span></span>` +
      (c.note ? `<span class="plan-note">${escapeHtml(c.note)}</span>` : "") +
      (flags ? `<span class="plan-flags">${flags}</span>` : "") +
    `</span></li>`;
}

/** „Dodaj do kalendarza”: subskrypcja plan-gr2.ics (sama się aktualizuje) + zwykły plik. */
function planCalendarHtml() {
  const ics = new URL("plan-gr2.ics", location.href.split("#")[0]).href;
  const webcal = ics.replace(/^https?:/, "webcal:");
  const sub = IS_APPLE
    ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(webcal)}">${ico("calendar")}Dodaj do Kalendarza</a>`
    : `<a class="btn btn-secondary btn-sm" href="${escapeHtml("https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcal))}" target="_blank" rel="noopener noreferrer">${ico("calendar")}Dodaj do Kalendarza Google</a>`;
  return `<div class="plan-cal">${sub}` +
    `<a class="btn btn-ghost btn-sm" href="${escapeHtml(ics)}" download="plan-gr2.ics">${ico("download")}Plik .ics</a>` +
    `<span class="plan-cal-note">Subskrypcja — zmiany w planie pojawią się w kalendarzu same.</span></div>`;
}

function renderPlan() {
  updateTermsMenu();
  const root = $("#plan-root");
  const now = warsawNow();
  const all = planClasses();
  const live = all.filter((c) => !c.off);
  const cur = live.find((c) => classState(c, now) === "now") || null;
  const next = live.find((c) => classState(c, now) === "future") || null;

  // Karta na górze: trwające albo najbliższe zajęcia.
  let hero = "";
  const h = cur || next;
  if (h) {
    const dd = dayDiff(now.date, h.date);
    const when = cur ? h.from + "–" + h.to + " · koniec " + planIn(h.toMin - now.min)
      : dd === 0 ? "dziś · " + h.from + "–" + h.to + " · " + planIn(h.fromMin - now.min)
      : sesDate(h.date, { year: false }) + " · " + h.from + "–" + h.to + " · " + relDays(dd);
    const todayLeft = live.filter((c) => c.date === now.date && classState(c, now) !== "past").length;
    const todayEnd = live.filter((c) => c.date === now.date).map((c) => c.to).pop();
    hero = `<div class="plan-hero${cur ? " is-now" : ""}">` +
      `<span class="plan-hero-label">${cur ? "Trwa teraz" : "Następne zajęcia"}</span>` +
      `<span class="plan-hero-subj">${escapeHtml(h.subject)}</span>` +
      `<span class="plan-hero-when">${escapeHtml(when)}</span>` +
      `<span class="plan-meta"><span class="plan-kind">${h.lecture ? "Wykład" : "Ćwiczenia"} ${h.no}</span><span>${escapeHtml(h.room)}</span><span>${escapeHtml(h.who)}</span></span>` +
      (todayLeft && h.date === now.date ? `<span class="plan-hero-today">Dziś jeszcze ${todayLeft} ${todayLeft === 1 ? "blok" : todayLeft < 5 ? "bloki" : "bloków"} zajęć · koniec o ${todayEnd}</span>` : "") +
      `</div>`;
  } else {
    hero = `<div class="plan-hero"><span class="plan-hero-label">Koniec zajęć</span><span class="plan-hero-subj">Semestr zimowy — wszystkie zjazdy za nami</span>` +
      `<span class="plan-hero-when">Sesja ${sesDate(SESJA.main[0], { weekday: false, year: false })}–${sesDate(SESJA.main[1], { weekday: false })}</span></div>`;
  }

  const examSeen = new Set();
  const weekendHtml = (w) => {
    const last = w.dates[w.dates.length - 1];
    const past = last < now.date;
    const dd = dayDiff(now.date, w.dates[0]);
    const isCur = !past && dd <= 0;
    const rel = past ? "" : isCur ? "teraz" : relDays(dd);
    let html = `<section class="plan-wk${isCur ? " is-current" : ""}${past ? " is-past" : ""}">` +
      `<header class="plan-wk-head"><span class="plan-wk-title">Zjazd ${w.no} <small>${planRange(w.dates)}</small></span>` +
      (rel ? `<span class="plan-wk-rel">${rel}</span>` : "") + `</header>`;
    for (const date of w.dates) {
      const [y, m, d] = date.split("-").map(Number);
      const wd = new Date(y, m - 1, d).getDay();
      const items = w.classes.filter((c) => c.date === date);
      const isToday = date === now.date;
      html += `<div class="plan-day${isToday ? " is-today" : ""}"><h4 class="plan-day-head">${PLAN_DAY[wd]} ${d} ${PLAN_MON[m - 1]}` +
        (isToday ? ` <span class="plan-flag is-now">dziś</span>` : "") + `</h4><ul class="plan-list">` +
        items.map((c) => planRowHtml(c, classState(c, now), c === cur ? "now" : c === next && !cur ? "next" : "", examSeen)).join("") +
        `</ul></div>`;
    }
    return html + `</section>`;
  };

  const weekends = planWeekends(all);
  const done = weekends.filter((w) => w.dates[w.dates.length - 1] < now.date);
  const ahead = weekends.filter((w) => w.dates[w.dates.length - 1] >= now.date);
  root.innerHTML =
    `<div class="plan-head"><h3 class="plan-title">${escapeHtml(PLAN.title)}</h3>` +
    `<span class="plan-sub">${escapeHtml(PLAN.term)} · ${ahead.length ? "zostało zjazdów: " + ahead.length : "zajęcia zakończone"}</span></div>` +
    hero + planCalendarHtml() +
    `<p class="plan-legend"><span class="plan-kind is-lecture">Wykład</span> cały rok · <span class="plan-kind is-class">Ćwiczenia</span> grupa 2 · godziny czasu polskiego</p>` +
    ahead.map(weekendHtml).join("") +
    (done.length ? `<details class="plan-done"><summary>Minione zjazdy (${done.length})</summary>${done.map(weekendHtml).join("")}</details>` : "") +
    `<p class="ses-note">Plan z ${sesDate(PLAN.updated, { weekday: false })}. Zmiany sal i odwołania sprawdzaj w ` +
    `<a href="https://wns.ug.edu.pl/wydzial/instytuty-wns/instytut-psychologii/ogloszenia-dla-studentow-zaocznych" target="_blank" rel="noopener noreferrer">ogłoszeniach WNS</a>.</p>`;

  // Odświeżanie co minutę, dopóki zakładka jest otwarta (trwa / następne / odliczanie).
  clearInterval(_planTimer);
  _planTimer = setInterval(() => {
    if (document.body.dataset.tab !== "plan" || document.body.dataset.screen !== "screen-library") return clearInterval(_planTimer);
    if (!document.hidden) { const open = root.querySelector(".plan-done")?.open; renderPlan(); if (open) root.querySelector(".plan-done").open = true; }
  }, 60000);
}

// ── Reset hasła ───────────────────────────────────────────────────────────────
$("#btn-forgot").addEventListener("click", async () => {
  const email = $("#auth-email").value.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return setAuthStatus("Wpisz swój adres e-mail w polu powyżej, a potem kliknij ponownie.", "err");
  }
  $("#btn-forgot").disabled = true;
  setAuthStatus("Wysyłam link do resetu hasła…");
  try {
    await DB.requestPasswordReset(email);
    setAuthStatus("Jeśli konto istnieje, na " + email + " wysłaliśmy link do ustawienia nowego hasła.", "ok");
  } catch (e) { setAuthStatus(e.message, "err"); }
  finally { $("#btn-forgot").disabled = false; }
});

/** Link z e-maila wraca z tokenem w hashu: #access_token=…&refresh_token=…&type=recovery */
function parseRecoveryHash() {
  const h = window.location.hash;
  if (!h || h.length < 2 || !h.includes("type=recovery")) return null;
  const params = new URLSearchParams(h.slice(1));
  const accessToken = params.get("access_token");
  if (!accessToken) return null;
  return { accessToken, refreshToken: params.get("refresh_token") || null };
}

function initRecoveryFlow() {
  const tokens = parseRecoveryHash();
  if (!tokens) return false;
  // Sprzątamy hash z paska adresu (token nie powinien wisieć w historii/URL).
  try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (_) {}
  showScreen("screen-auth");
  $("#recovery-box").classList.remove("hidden");
  setAuthStatus("Link poprawny — ustaw nowe hasło.", "ok");
  const save = async () => {
    const pass = $("#recovery-pass").value;
    if (!pass || pass.length < 6) return setAuthStatus("Hasło musi mieć co najmniej 6 znaków.", "err");
    $("#btn-recovery-save").disabled = true;
    setAuthStatus("Zapisuję nowe hasło…");
    try {
      await DB.updatePasswordWithToken(tokens.accessToken, tokens.refreshToken, pass);
      $("#recovery-box").classList.add("hidden");
      $("#recovery-pass").value = "";
      setAuthStatus("");
      await enterApp();
    } catch (e) { setAuthStatus(e.message, "err"); }
    finally { $("#btn-recovery-save").disabled = false; }
  };
  $("#btn-recovery-save").addEventListener("click", save);
  $("#recovery-pass").addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  return true;
}

// ════════════════════════════════════════════════════════════════════════════
//  BIBLIOTEKA
// ════════════════════════════════════════════════════════════════════════════
const _setLibLine = makeStatus("#lib-status");
/** Wynik akcji (ok/błąd) jako powiadomienie — linia statusu bywała pod długą listą, poza ekranem. */
function setLibStatus(msg, kind = "") {
  if (msg && (kind === "ok" || kind === "err")) { _setLibLine(""); showToast(msg, kind); return; }
  _setLibLine(msg, kind);
}

function switchTab(tab) {
  document.body.dataset.tab = tab;
  // Kursy i „Od autora” otwiera się ze Startu — wtedy na pasku podświetlony jest Start.
  const navTab = tab === "subjects" || tab === "public" ? "start" : tab;
  document.querySelectorAll(".source-tab[data-tab]").forEach((t) => {
    const on = t.dataset.tab === navTab && (!t.dataset.cat || t.dataset.cat === state.my.category);
    t.classList.toggle("is-active", on);
    t.setAttribute("aria-selected", on ? "true" : "false");
  });
  $("#tab-start").classList.toggle("hidden", tab !== "start");
  $("#tab-mine").classList.toggle("hidden", tab !== "mine");
  $("#tab-public").classList.toggle("hidden", tab !== "public");
  $("#tab-audio").classList.toggle("hidden", tab !== "audio");
  $("#tab-subjects").classList.toggle("hidden", tab !== "subjects");
  $("#tab-plan").classList.toggle("hidden", tab !== "plan");
  setLibStatus("");
  if (tab === "start") renderStart();
  else if (tab === "mine") loadMy();
  else if (tab === "audio") showAudioView(audioView);
  else if (tab === "subjects") showSubject(null);
  else if (tab === "plan") renderPlan();
  else loadPublic();
  scheduleSync();
}
/** Fiszki albo Testy (sekcje biblioteki jako osobne zakładki). */
function openCategory(key) {
  if (!setCategoryRoot(key)) { state.my.category = key; state.my._dirty = true; }
  switchTab("mine");
}
document.querySelectorAll(".source-tab[data-tab]").forEach((t) => t.addEventListener("click", () => {
  if (t.dataset.cat) openCategory(t.dataset.cat);
  else switchTab(t.dataset.tab);
}));
document.querySelectorAll("#tab-start [data-go]").forEach((b) => b.addEventListener("click", () => {
  const go = b.dataset.go;
  if (go === "flashcards" || go === "test") openCategory(go);
  else switchTab(go);
}));

// ── START: co dziś (zajęcia, kontynuacja, termin, nowości) i drogowskazy ─────
/** Start dla powracających: „Ostatnio uczone” (bez materiału z karty „Kontynuuj”), opisy kafelków chowamy. */
function renderRecent() {
  const box = $("#start-recent");
  const last = readLastSession();
  const items = readRecent().filter((x) => !last || x.id !== last.id).slice(0, 3);
  $("#tab-start").classList.toggle("is-returning", !!(last || items.length));
  if (!items.length) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="start-sec"><span class="start-label">Ostatnio uczone</span></div>`;
  const ul = document.createElement("ul");
  ul.className = "lib-list recent-list";
  items.forEach((r) => {
    const ps = progSummary(r.id);
    const li = document.createElement("li");
    li.appendChild(libCard({
      kind: r.type === "test" ? "file" : "cards", icon: ico(r.type === "test" ? "test" : "cards"), name: r.title,
      sub: [r.modeLabel, progLabel(ps)].filter(Boolean).join(" · "),
      progress: ps ? ps.passed / ps.total : null,
      onOpen: () => openMaterial(r.id, r.mode),
      play: () => quickStart(r.id),
    }));
    ul.appendChild(li);
  });
  box.appendChild(ul);
}

function renderStart() {
  renderRecent();
  const nick = termNick();
  $("#start-hello").textContent = nick ? "Cześć, " + nick + "!" : "Cześć!";
  const box = $("#start-plan");
  const now = warsawNow();
  const live = planClasses().filter((c) => !c.off);
  const cur = live.find((c) => classState(c, now) === "now") || null;
  const next = live.find((c) => classState(c, now) === "future") || null;
  const h = cur || next;
  if (h && (cur || dayDiff(now.date, h.date) <= 7)) {
    const dd = dayDiff(now.date, h.date);
    const when = cur ? h.from + "–" + h.to + " · koniec " + planIn(h.toMin - now.min)
      : dd === 0 ? "dziś " + h.from + "–" + h.to + " · " + planIn(h.fromMin - now.min)
      : sesDate(h.date, { year: false }) + " · " + h.from + " · " + relDays(dd);
    box.innerHTML = `<button type="button" class="start-class${cur ? " is-now" : ""}">` +
      `<span class="start-class-label">${cur ? "Trwa teraz" : "Następne zajęcia"}</span>` +
      `<span class="start-class-subj">${escapeHtml(h.subject)}</span>` +
      `<span class="start-class-when">${escapeHtml(when)} · ${h.lecture ? "wykład" : "ćwiczenia"} · ${escapeHtml(h.room)}</span>` +
      `<span class="start-class-go">${ico("chevron")}</span></button>`;
    box.querySelector("button").addEventListener("click", () => switchTab("plan"));
  } else box.innerHTML = "";
  renderContinueCard();
  updateTermsMenu();
  renderNews();
}

function curFolderId() {
  return state.my.stack[state.my.stack.length - 1].id;
}

let _loadMySeq = 0;
async function loadMy() {
  const seq = ++_loadMySeq; // starsza odpowiedź nie nadpisze nowszego widoku
  scheduleSync();
  setLibStatus("Wczytuję…");
  try {
    if (state.my._dirty) { state.my.folders = (await DB.listFolders()) || []; state.my._dirty = false; }
    if (LIB_CATEGORIES.some((cat) => !getCategoryFolder(cat.key))) await ensureCategoryRootFolders();

    if (!categoryByKey(state.my.category) || !getCategoryFolder(state.my.category) || state.my.stack.length < 2) {
      if (!setCategoryRoot(categoryByKey(state.my.category) ? state.my.category : LIB_CATEGORIES[0].key)) {
        renderMyCategoryTabs();
        setLibStatus("Nie udało się przygotować sekcji Fiszki/Testy ABCD. Odśwież stronę i spróbuj ponownie.", "err");
        return;
      }
    }
    renderMyCategoryTabs();

    const cat = categoryByKey(state.my.category);
    const parent = curFolderId();
    const subfolders = state.my.folders.filter((f) => (f.parent_id || null) === parent);
    const isCategoryRoot = state.my.stack.length === 2;
    const legacyRootFolders = isCategoryRoot
      ? state.my.folders.filter((f) => (f.parent_id || null) === null && !isCategoryRootFolder(f))
      : [];
    const folders = subfolders.concat(legacyRootFolders);
    // Równolegle zamiast sekwencyjnie — biblioteka otwiera się ~2× szybciej.
    const [directMaterials, legacyRootMaterials] = await Promise.all([
      DB.listMyMaterials(parent).then((r) => r || []),
      isCategoryRoot ? DB.listMyMaterials(null).then((r) => r || []) : Promise.resolve([]),
      ensurePub(),
      DB.listMyMaterialRefs().then((r) => { state.my.refs = r || []; }).catch(() => {}),
    ]);
    if (seq !== _loadMySeq) return;
    const materials = directMaterials.concat(legacyRootMaterials).filter((m) => m.type === cat.type);
    state.my.lastFolders = folders;
    state.my.lastMaterials = materials;
    renderMy(folders, materials);
    setLibStatus("");
    renderContinueCard();
  } catch (e) { if (seq === _loadMySeq) setLibStatus(e.message, "err"); }
}

function renderMyCrumbs() {
  const nav = $("#my-crumbs");
  nav.innerHTML = "";
  nav.classList.toggle("hidden", state.my.stack.length <= 2); // w korzeniu nazwę pokazuje pasek zakładek
  state.my.stack.forEach((f, i) => {
    if (i === 0) return; // korzeń „Moje materiały” — zakładka Fiszki/Testy wystarcza
    if (i > 1) {
      const sep = document.createElement("span");
      sep.className = "crumb-sep"; sep.textContent = "›"; nav.appendChild(sep);
    }
    const b = document.createElement("button");
    b.type = "button";
    const last = i === state.my.stack.length - 1;
    b.className = "crumb" + (last ? " current" : "");
    b.textContent = f.name;
    if (!last) b.addEventListener("click", () => {
      if ((i === 0 || i === 1) && state.my.category) {
        setCategoryRoot(state.my.category);
      } else {
        state.my.stack = state.my.stack.slice(0, i + 1);
        state.my.category = state.my.stack.length > 1 ? state.my.stack[1].categoryKey : null;
      }
      loadMy();
    });
    nav.appendChild(b);
  });
}

function renderMyCategoryTabs() {
  const tabs = $("#my-category-tabs");
  if (!tabs) return;
  tabs.innerHTML = "";
  LIB_CATEGORIES.forEach((cat) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "category-tab" + (state.my.category === cat.key ? " is-active" : "");
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", state.my.category === cat.key ? "true" : "false");
    b.dataset.category = cat.key;
    b.innerHTML = `<span class="category-tab-icon">${cat.icon}</span><span>${escapeHtml(cat.name)}</span>`;
    b.addEventListener("click", () => {
      if (state.my.category === cat.key && state.my.stack.length === 2) return;
      if (!setCategoryRoot(cat.key)) {
        setLibStatus("Nie udało się odnaleźć sekcji. Odśwież stronę i spróbuj ponownie.", "err");
        return;
      }
      loadMy();
    });
    tabs.appendChild(b);
  });
}

function matchesQuery(name, query) {
  return !query || String(name || "").toLowerCase().includes(query);
}
function sortMaterials(materials, sortMode) {
  const arr = materials.slice();
  if (sortMode === "recent") arr.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  else arr.sort((a, b) => String(a.title).localeCompare(String(b.title), "pl"));
  return arr;
}

/** Ile materiałów jest w folderze (z podfolderami) + ile od autora z przedmiotu o tej nazwie. */
function folderCounts(f) {
  const refs = state.my.refs;
  if (!refs) return { total: -1, label: "Folder" };
  const tree = new Set([f.id]);
  for (let grew = true; grew; ) {
    grew = false;
    state.my.folders.forEach((x) => { if (x.parent_id && tree.has(x.parent_id) && !tree.has(x.id)) { tree.add(x.id); grew = true; } });
  }
  const own = refs.filter((r) => r.folder_id && tree.has(r.folder_id)).length;
  const cat = categoryByKey(state.my.category);
  const root = getCategoryFolder(state.my.category);
  const pub = state.my.src !== "mine" && cat && root && f.parent_id === root.id
    ? (state.pub.items || []).filter((m) => m.type === cat.type && normName(pubSubjectOf(m)) === normName(f.name)).length : 0;
  const total = own + pub;
  const label = total === 0 ? "Pusty folder"
    : [own ? own + " " + plural(own, "materiał", "materiały", "materiałów") : "", pub ? pub + " od autora" : ""].filter(Boolean).join(" · ");
  return { total, label };
}

function renderMy(allFolders, allMaterials) {
  renderMyCrumbs();
  renderMyChips();
  const query = state.my.query;
  const virtual = state.my.stack.length === 2 && !!state.my.subj; // przedmiot tylko od autora (bez własnego folderu)
  const hideOwn = state.my.src === "pub" || virtual;
  const folders = hideOwn ? [] : allFolders.filter((f) => matchesQuery(f.name, query));
  const materials = hideOwn ? [] : sortMaterials(allMaterials.filter((m) => matchesQuery(m.title, query)), state.my.sort);
  const pub = sortMaterials(myPubItems().filter((m) => matchesQuery(m.title, query)), state.my.sort);
  const list = $("#my-list");
  list.innerHTML = "";
  const empty = $("#my-empty");
  const isTest = state.my.category === "test";
  if (query && allFolders.length + allMaterials.length > 0) empty.textContent = "Nic nie pasuje do wyszukiwania.";
  else if (state.my.stack.length > 2) empty.textContent = "Ten folder jest pusty. Dodaj materiał przyciskiem „+”.";
  else {
    empty.innerHTML = `<b>${isTest ? "Nie masz jeszcze testów" : "Nie masz jeszcze fiszek"}</b>` +
      `<span>${isTest ? "Wklej pytania w formacie Q: / A:–D: / CORRECT: albo skopiuj gotowy test od autora." : "Wklej fiszki, każdą w osobnej linii: przód;tył — albo skopiuj gotowe od autora."} ` +
      `Foldery możesz nazwać jak przedmioty — z aplikacją na telefon synchronizują się po nazwie.</span>` +
      `<span class="lib-empty-actions"><button type="button" class="btn btn-primary btn-sm" data-new>${ico("plus")}${isTest ? "Dodaj test" : "Dodaj fiszki"}</button>` +
      `<button type="button" class="btn btn-ghost btn-sm" data-pub>${ico("star")}Gotowe od autora</button></span>`;
    empty.querySelector("[data-new]").addEventListener("click", () => editMaterial(null));
    empty.querySelector("[data-pub]").addEventListener("click", () => switchTab("public"));
  }
  empty.classList.toggle("hidden", folders.length + materials.length + pub.length > 0);
  if (!folders.length && !materials.length && pub.length && !hideOwn && !query) {
    // Własnych brak, ale autor coś ma — krótka podpowiedź zamiast dużego pustego stanu.
    const li = document.createElement("li");
    li.className = "lib-hint";
    li.textContent = state.my.stack.length > 2 ? "Twój folder jest pusty — poniżej gotowe materiały od autora z tego przedmiotu." :
      "Nie masz jeszcze własnych materiałów. Poniżej gotowe od autora — ucz się od razu albo dodaj do swoich.";
    list.appendChild(li);
  }

  folders.forEach((f) => {
    const li = document.createElement("li");
    const cnt = folderCounts(f);
    const row = libCard({
      kind: "folder", icon: ico("folder"), name: f.name, sub: cnt.label, dim: cnt.total === 0,
      onOpen: () => { state.my.stack.push({ id: f.id, name: f.name, categoryKey: state.my.category }); loadMy(); },
      actions: [
        { glyph: ico("phone"), label: "Wyślij folder na telefon", onClick: (e) => sendFolderToPhone(f, e.currentTarget) },
        { glyph: ico("trash"), label: "Usuń folder", danger: true, onClick: async () => {
          const ok = await modalConfirm("Usunąć folder?", `Folder „${f.name}" i jego podfoldery zostaną usunięte. Materiały z nich nie znikną — trafią na górę sekcji.`, { danger: true, okLabel: "Usuń" });
          if (!ok) return;
          try { await DB.deleteFolder(f.id); state.my._dirty = true; loadMy(); }
          catch (err) { setLibStatus(err.message, "err"); }
        } },
      ],
    });
    li.appendChild(row);
    list.appendChild(li);
  });

  materials.forEach((m) => {
    const li = document.createElement("li");
    const ps = progSummary(m.id);
    const sub = (m.type === "test" ? "Test ABCD" : "Fiszki") + " · " + (ps ? progLabel(ps) : fmtDate(m.updated_at));
    const row = libCard({
      kind: m.type === "test" ? "file" : "cards", icon: ico(m.type === "test" ? "test" : "cards"), name: m.title, sub,
      progress: ps ? ps.passed / ps.total : null,
      play: () => quickStart(m.id),
      onOpen: () => openMaterial(m.id),
      actions: [
        { glyph: ico("phone"), label: "Na telefon", onClick: (e) => sendMaterialsToPhone([m.id], `„${m.title}"`, e.currentTarget) },
        { glyph: ico("move"), label: "Przenieś", onClick: () => openMovePicker(m) },
        { glyph: ico("edit"), label: "Edytuj", onClick: () => editMaterial(m.id) },
        { glyph: ico("trash"), label: "Usuń", danger: true, onClick: async () => {
          const ok = await modalConfirm("Usunąć materiał?", `Materiał „${m.title}" zostanie trwale usunięty razem z postępem nauki.`, { danger: true, okLabel: "Usuń" });
          if (!ok) return;
          try { await DB.deleteMaterial(m.id); loadMy(); }
          catch (err) { setLibStatus(err.message, "err"); }
        } },
      ],
    });
    li.appendChild(row);
    list.appendChild(li);
  });

  // Materiały „Od autora” z tego przedmiotu: zwykłe i egzaminy z poprzednich lat.
  const subj = currentSubject();
  const groups = [
    [pub.filter((m) => pubSectionOf(m) !== "exams"), "Od autora" + (subj ? " · " + subj : "")],
    [pub.filter((m) => pubSectionOf(m) === "exams"), "Egzaminy z poprzednich lat" + (subj ? " · " + subj : "")],
  ];
  for (const [items, title] of groups) {
    if (!items.length) continue;
    const h = document.createElement("li");
    h.className = "lib-group";
    h.innerHTML = `${ico("star")}<span>${escapeHtml(title)}</span>`;
    list.appendChild(h);
    items.forEach((m) => list.appendChild(pubRow(m, true)));
  }
}

// ── Przedmiot materiału autora: znacznik `przedmiot:Nazwa_z_podkreśleniami` w kolumnie tags.
// Ustawia go autor w edytorze (web) albo aplikacja na telefon (nazwa folderu talii/testu).
// U każdego pojawia się w Fiszkach/Testach przy folderze o tej samej nazwie (wielkość liter bez znaczenia).
const SUBJ_TAG = "przedmiot:";
function pubSubjectOf(m) {
  const t = tagList(m.tags).find((x) => x.toLowerCase().startsWith(SUBJ_TAG));
  return t ? t.slice(SUBJ_TAG.length).replace(/_/g, " ").trim() : "";
}
function withPubSubject(tags, name) {
  const rest = tagList(tags).filter((t) => !t.toLowerCase().startsWith(SUBJ_TAG));
  const n = String(name || "").trim().replace(/[,\s]+/g, "_");
  if (n) rest.push(SUBJ_TAG + n);
  return rest.length ? rest.join(", ") : null;
}
/** Przedmiot bieżącego widoku: folder pierwszego poziomu albo przedmiot wybrany chipem. */
function currentSubject() {
  if (state.my.stack.length >= 3) return state.my.stack[2].name;
  return state.my.subj || null;
}
/** Własne foldery pierwszego poziomu w bieżącej zakładce. */
function topFolders() {
  const root = getCategoryFolder(state.my.category);
  return root ? state.my.folders.filter((f) => f.parent_id === root.id) : [];
}
/** Materiały autora pasujące do bieżącej zakładki, przedmiotu i filtra źródła. */
function myPubItems() {
  const cat = categoryByKey(state.my.category);
  if (!cat || state.my.src === "mine" || state.my.stack.length > 3) return [];
  const subj = currentSubject();
  return (state.pub.items || []).filter((m) => m.type === cat.type && (!subj || normName(pubSubjectOf(m)) === normName(subj)));
}
let _pubAt = 0;
/** Lista „Od autora” w pamięci (odświeżana co minutę). */
async function ensurePub(force = false) {
  if (!force && _pubAt && Date.now() - _pubAt < 60000) return state.pub.items;
  try { state.pub.items = (await DB.listPublicMaterials()) || []; _pubAt = Date.now(); } catch (_) { /* bez autora lista działa dalej */ }
  return state.pub.items;
}

/** Chipy: przedmioty (własne foldery + przedmioty autora) i źródło (wszystko / moje / od autora). */
function renderMyChips() {
  const box = $("#my-chips");
  const cat = categoryByKey(state.my.category);
  box.innerHTML = "";
  if (!cat || state.my.stack.length > 3) return;
  const names = new Map();
  topFolders().forEach((f) => names.set(normName(f.name), f.name));
  (state.pub.items || []).forEach((m) => {
    const sj = pubSubjectOf(m);
    if (m.type === cat.type && sj && !names.has(normName(sj))) names.set(normName(sj), sj);
  });
  const cur = normName(currentSubject() || "");
  const row1 = document.createElement("div");
  row1.className = "chip-row";
  row1.setAttribute("aria-label", "Przedmioty");
  const chip = (label, on, fn, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (on ? " is-on" : "") + cls;
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.textContent = label;
    b.addEventListener("click", fn);
    return b;
  };
  row1.appendChild(chip("Wszystkie", !cur, () => { setCategoryRoot(cat.key); loadMy(); }));
  [...names.values()].sort((a, b) => a.localeCompare(b, "pl")).forEach((n) => {
    row1.appendChild(chip(n, cur === normName(n), () => {
      setCategoryRoot(cat.key);
      const f = topFolders().find((x) => normName(x.name) === normName(n));
      if (f) state.my.stack.push({ id: f.id, name: f.name, categoryKey: cat.key });
      else state.my.subj = n;
      loadMy();
    }));
  });
  if (names.size) {
    box.appendChild(row1);
    const on = row1.querySelector(".chip.is-on");
    if (on && on.offsetLeft + on.offsetWidth > row1.clientWidth) row1.scrollLeft = on.offsetLeft - 24; // wybrany przedmiot widoczny
  }
  const row2 = document.createElement("div");
  row2.className = "chip-row chip-row-src";
  row2.setAttribute("aria-label", "Źródło");
  [["all", "Moje i od autora"], ["mine", "Tylko moje"], ["pub", "Tylko od autora"]].forEach(([k, label]) =>
    row2.appendChild(chip(label, state.my.src === k, () => { state.my.src = k; renderMy(state.my.lastFolders, state.my.lastMaterials); }, " is-small")));
  box.appendChild(row2);
}

/** Wiersz materiału autora (w „Od autora” oraz na listach Fiszek i Testów). */
function pubRow(m, inMine = false) {
  const li = document.createElement("li");
  const sj = pubSubjectOf(m);
  const ps = progSummary(m.id);
  const sub = (inMine ? "od autora · " : (m.type === "test" ? "Test ABCD · " : "Fiszki · ")) +
    (sj && !(inMine ? currentSubject() : state.pub.folder) ? sj + " · " : "") + (ps ? progLabel(ps) : fmtDate(m.updated_at));
  const reload = () => { _pubAt = 0; if (inMine) loadMy(); else loadPublic(); };
  const row = libCard({
    kind: "pub " + (m.type === "test" ? "file" : "cards"), icon: ico(m.type === "test" ? "test" : "cards"), name: m.title, sub,
    progress: ps ? ps.passed / ps.total : null,
    play: () => quickStart(m.id),
    onOpen: () => openMaterial(m.id),
    actions: [
      { glyph: ico("download"), label: "Dodaj do moich", onClick: () => openCopyPicker(m, () => { if (inMine) loadMy(); }) },
      { glyph: ico("phone"), label: "Na telefon", onClick: (e) => sendMaterialsToPhone([m.id], `„${m.title}"`, e.currentTarget) },
      state.isAdmin && { glyph: ico("edit"), label: "Edytuj", onClick: () => editMaterial(m.id, { isPublic: true }) },
      state.isAdmin && { glyph: ico("move"), label: "Przenieś do folderu", onClick: () => openPubMovePicker(m, reload) },
      state.isAdmin && { glyph: ico("trash"), label: "Usuń z „Od autora”", danger: true, onClick: async () => {
        const ok = await modalConfirm("Usunąć materiał od autora?", `Materiał „${m.title}" zniknie z „Od autora” u wszystkich użytkowników (razem z ich postępem nauki). Kopie w ich Fiszkach/Testach zostają. Tej operacji nie można cofnąć.`, { danger: true, okLabel: "Usuń" });
        if (!ok) return;
        try { await DB.deleteMaterial(m.id); setLibStatus(`Usunięto „${m.title}".`, "ok"); reload(); }
        catch (err) { setLibStatus(adminDeleteError(err), "err"); }
      } },
    ],
  });
  li.appendChild(row);
  return li;
}

// ── Wysyłka na telefon (skrzynka mobile_inbox; aplikacja pobiera w Fiszkach / Testach) ──
async function sendMaterialsToPhone(ids, label, btn) {
  if (btn) btn.disabled = true;
  try {
    if (!ids.length) { setLibStatus("Brak materiałów do wysłania.", "err"); return; }
    await DB.sendToPhone(ids);
    setLibStatus(`Wysłano na telefon: ${label}. W aplikacji otwórz Fiszki albo Testy i stuknij „Pobierz”.`, "ok");
  } catch (err) {
    const msg = String(err.message || "");
    setLibStatus(/mobile_inbox/.test(msg)
      ? "Skrzynka „Na telefon” nie jest jeszcze włączona w bazie (brak tabeli mobile_inbox — trzeba uruchomić SQL)."
      : msg, "err");
  } finally { if (btn) btn.disabled = false; }
}
/** Wysyła wszystkie materiały z folderu i jego podfolderów. */
async function sendFolderToPhone(folder, btn) {
  try {
    const [folders, refs] = await Promise.all([DB.listFolders(), DB.listMyMaterialRefs()]);
    const inTree = new Set([folder.id]);
    for (let grew = true; grew; ) {
      grew = false;
      (folders || []).forEach((f) => { if (f.parent_id && inTree.has(f.parent_id) && !inTree.has(f.id)) { inTree.add(f.id); grew = true; } });
    }
    const ids = (refs || []).filter((m) => m.folder_id && inTree.has(m.folder_id)).map((m) => m.id);
    await sendMaterialsToPhone(ids, `folder „${folder.name}" (${ids.length})`, btn);
  } catch (err) { setLibStatus(err.message, "err"); }
}

// Podzakładki „Od autora”. Egzaminy rozpoznajemy po znaczniku w kolumnie `tags`
// (bez zmian w bazie); reszta publicznych materiałów to „Materiały”.
const PUB_SECTIONS = [
  { key: "main", icon: ico("book"), name: "Materiały" },
  { key: "exams", icon: ico("cap"), name: "Testy i Egzaminy z poprzednich lat" },
];
const EXAM_TAG = "egzaminy";
function tagList(tags) { return String(tags || "").split(/[,\s]+/).filter(Boolean); }
function pubSectionOf(m) { return tagList(m.tags).includes(EXAM_TAG) ? "exams" : "main"; }
/** Ustawia/zdejmuje znacznik egzaminów, zachowując pozostałe tagi. */
function withPubSection(tags, section) {
  const rest = tagList(tags).filter((t) => t !== EXAM_TAG);
  if (section === "exams") rest.push(EXAM_TAG);
  return rest.length ? rest.join(", ") : null;
}

function renderPubSectionTabs() {
  const tabs = $("#pub-section-tabs");
  tabs.innerHTML = "";
  PUB_SECTIONS.forEach((sec) => {
    const active = state.pub.section === sec.key;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "category-tab" + (active ? " is-active" : "");
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", active ? "true" : "false");
    b.innerHTML = `<span class="category-tab-icon">${sec.icon}</span><span>${escapeHtml(sec.name)}</span>`;
    b.addEventListener("click", () => {
      if (state.pub.section === sec.key) return;
      state.pub.section = sec.key;
      renderPublic(state.pub.items);
    });
    tabs.appendChild(b);
  });
}

async function loadPublic() {
  setLibStatus("Wczytuję…");
  try {
    const [items] = await Promise.all([DB.listPublicMaterials(), loadAuthorFolders()]);
    state.pub.items = items || [];
    _pubAt = Date.now();
    renderPublic(state.pub.items);
    setLibStatus("");
  } catch (e) { setLibStatus(e.message, "err"); }
}

// ── Foldery „Od autora” = przedmioty (znacznik `przedmiot:` w tags). Puste foldery, które admin
// założył z góry, trzyma tabela author_folders; folder z materiałami istnieje też bez niej
// (np. przedmiot nadany z telefonu). Usunięcie folderu przenosi jego materiały do „Bez folderu”.
let _authorFolders = [];   // [{ id, name }] z tabeli
let _authorFoldersOk = true; // false = brak tabeli w bazie (SQL nieuruchomiony)
async function loadAuthorFolders() {
  try { _authorFolders = (await DB.listAuthorFolders()) || []; _authorFoldersOk = true; }
  catch (_) { _authorFolders = []; _authorFoldersOk = false; }
}
/** Foldery autora dla listy materiałów: [{ name, count, row? }] (row = wpis w tabeli). */
function pubFolders(items) {
  const map = new Map();
  _authorFolders.forEach((r) => map.set(normName(r.name), { name: r.name, count: 0, row: r }));
  items.forEach((m) => {
    const sj = pubSubjectOf(m);
    if (!sj) return;
    const e = map.get(normName(sj)) || { name: sj, count: 0, row: null };
    e.count++;
    map.set(normName(sj), e);
  });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pl"));
}
function authorFolderError(err) {
  const msg = String((err && err.message) || "");
  return /author_folders/.test(msg) ? "Foldery „Od autora” nie są jeszcze włączone w bazie (trzeba uruchomić SQL foldery-od-autora.sql)."
    : /duplicate|23505|unique/i.test(msg) ? "Taki folder już jest." : adminDeleteError(err);
}

function renderPubCrumbs(sec) {
  const nav = $("#pub-crumbs");
  nav.innerHTML = "";
  const crumb = (label, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "crumb" + (onClick ? "" : " current");
    b.textContent = label;
    if (onClick) b.addEventListener("click", onClick);
    nav.appendChild(b);
  };
  crumb(sec.name, state.pub.folder ? () => { state.pub.folder = null; renderPublic(state.pub.items); } : null);
  if (state.pub.folder) {
    const sep = document.createElement("span");
    sep.className = "crumb-sep"; sep.textContent = "›"; nav.appendChild(sep);
    crumb(state.pub.folder, null);
  }
  if (state.isAdmin) {
    const h = document.createElement("span");
    h.className = "crumb-note";
    h.textContent = "widzą wszyscy";
    nav.appendChild(h);
  }
}

function pubFolderRow(f, sectionItems) {
  const li = document.createElement("li");
  const n = sectionItems.filter((m) => normName(pubSubjectOf(m)) === normName(f.name)).length;
  li.appendChild(libCard({
    kind: "folder", icon: ico("folder"), name: f.name,
    sub: n ? n + " " + plural(n, "materiał", "materiały", "materiałów") : "pusty",
    onOpen: () => { state.pub.folder = f.name; state.pub.query = ""; $("#pub-search").value = ""; renderPublic(state.pub.items); },
    actions: [
      n && { glyph: ico("download"), label: "Dodaj cały folder do moich", onClick: () => copyPubFolderToMine(f.name, sectionItems) },
      state.isAdmin && { glyph: ico("trash"), label: "Usuń folder", danger: true, onClick: () => deletePubFolder(f) },
    ],
  }));
  return li;
}

function renderPublic(allMaterials) {
  scheduleSync();
  renderPubSectionTabs();
  const sec = PUB_SECTIONS.find((x) => x.key === state.pub.section) || PUB_SECTIONS[0];
  renderPubCrumbs(sec);
  $("#btn-new-public").classList.toggle("hidden", !state.isAdmin);
  $("#btn-new-pub-folder").classList.toggle("hidden", !state.isAdmin || !!state.pub.folder);
  const query = state.pub.query;
  const inSection = allMaterials.filter((m) => pubSectionOf(m) === sec.key);
  const folder = state.pub.folder;
  const list = $("#pub-list");
  list.innerHTML = "";
  let shown = 0;
  const add = (li) => { list.appendChild(li); shown++; };
  if (query) {
    // Szukanie obejmuje wszystkie foldery (tytuł albo nazwa folderu).
    inSection.filter((m) => matchesQuery(m.title, query) || matchesQuery(pubSubjectOf(m), query)).forEach((m) => add(pubRow(m)));
  } else if (!folder) {
    // Puste foldery w egzaminach widzi tylko admin (tam zwykle mało materiałów).
    pubFolders(inSection).forEach((f) => {
      const has = inSection.some((m) => normName(pubSubjectOf(m)) === normName(f.name));
      if (has || sec.key === "main" || state.isAdmin) add(pubFolderRow(f, inSection));
    });
    inSection.filter((m) => !pubSubjectOf(m)).forEach((m) => add(pubRow(m)));
  } else {
    inSection.filter((m) => normName(pubSubjectOf(m)) === normName(folder)).forEach((m) => add(pubRow(m)));
  }
  const empty = $("#pub-empty");
  empty.textContent = query ? "Nic nie pasuje do wyszukiwania."
    : folder ? (sec.key === "exams" ? "W tym folderze nie ma jeszcze testów i egzaminów." : "Ten folder jest jeszcze pusty.")
    : sec.key === "exams" ? "Brak testów i egzaminów z poprzednich lat." : "Brak materiałów od autora.";
  empty.classList.toggle("hidden", shown > 0);
}

/** Admin: nowy (pusty) folder „Od autora”. */
async function newPubFolder() {
  const name = await modalPrompt("Nowy folder od autora", "Nazwa folderu (np. przedmiot)", { placeholder: "np. Psychologia kliniczna", okLabel: "Utwórz" });
  if (!name) return null;
  const clean = String(name).trim();
  if (_authorFolders.some((r) => normName(r.name) === normName(clean))) return clean;
  try { await DB.createAuthorFolder(clean); await loadAuthorFolders(); return clean; }
  catch (err) { setLibStatus(authorFolderError(err), "err"); return null; }
}
$("#btn-new-pub-folder").addEventListener("click", async () => {
  const name = await newPubFolder();
  if (name) { setLibStatus(`Utworzono folder „${name}”.`, "ok"); renderPublic(state.pub.items); }
});

/** Admin: usuwa folder; jego materiały (z obu podzakładek) trafiają do „Bez folderu”. */
async function deletePubFolder(f) {
  const inside = (state.pub.items || []).filter((m) => normName(pubSubjectOf(m)) === normName(f.name));
  const ok = await modalConfirm("Usunąć folder od autora?",
    `Folder „${f.name}” zniknie u wszystkich.` + (inside.length
      ? ` Materiały z niego (${inside.length}) nie zostaną usunięte — trafią do „Bez folderu”.`
      : ""), { danger: true, okLabel: "Usuń folder" });
  if (!ok) return;
  try {
    for (const m of inside) {
      const saved = await DB.updateMaterial(m.id, { tags: withPubSubject(m.tags, "") });
      if (!saved) throw new Error("Brak uprawnień do zmiany materiału „" + m.title + "”.");
    }
    const rows = _authorFolders.filter((r) => normName(r.name) === normName(f.name));
    for (const r of rows) await DB.deleteAuthorFolder(r.id);
    if (state.pub.folder && normName(state.pub.folder) === normName(f.name)) state.pub.folder = null;
    setLibStatus(`Usunięto folder „${f.name}”.`, "ok");
  } catch (err) { setLibStatus(authorFolderError(err), "err"); }
  _pubAt = 0;
  loadPublic();
}

/** Admin: przeniesienie materiału autora do innego folderu „Od autora” (zmiana znacznika przedmiotu). */
async function openPubMovePicker(m, done) {
  if (!_authorFolders.length) await loadAuthorFolders();
  const cur = normName(pubSubjectOf(m));
  const move = async (name) => {
    try {
      const saved = await DB.updateMaterial(m.id, { tags: withPubSubject(m.tags, name) });
      if (!saved) throw new Error("Brak uprawnień do zmiany materiału.");
      closeModal();
      _pubAt = 0;
      showToast(`Przeniesiono „${m.title}” ${name ? "do folderu „" + name + "”" : "do „Bez folderu”"}.`, "ok");
      done && done();
    } catch (err) { setLibStatus(adminDeleteError(err), "err"); }
  };
  openModal("Przenieś materiał od autora", (body) => {
    const info = document.createElement("p");
    info.className = "modal-sub";
    info.textContent = `„${m.title}” — wybierz folder w „Od autora” (zmiana widoczna u wszystkich).`;
    body.appendChild(info);
    const target = (label, icon, isCur, onClick) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "move-target" + (isCur ? " is-current" : "");
      b.innerHTML = `<span class="move-ico">${ico(icon)}</span><span class="move-name">${escapeHtml(label)}</span>` +
        (isCur ? `<span class="move-here">tutaj</span>` : "");
      if (!isCur) b.addEventListener("click", onClick);
      body.appendChild(b);
    };
    target("Bez folderu", "library", !cur, () => move(""));
    pubFolders(state.pub.items || []).forEach((f) => target(f.name, "folder", normName(f.name) === cur, () => move(f.name)));
    const nf = document.createElement("button");
    nf.type = "button";
    nf.className = "move-newfolder";
    nf.textContent = "+ Nowy folder";
    nf.addEventListener("click", async () => { const name = await newPubFolder(); if (name) move(name); });
    body.appendChild(nf);
  });
}

/** Własny folder pierwszego poziomu o danej nazwie (tworzy go, gdy go nie ma). */
async function ensureMySubjectFolder(cat, name) {
  await ensureCategoryRootFolders();
  const root = getCategoryFolder(cat.key);
  if (!root) throw new Error("Brak folderu „" + cat.name + "”.");
  const have = state.my.folders.find((f) => f.parent_id === root.id && normName(f.name) === normName(name));
  if (have) return have;
  const created = await DB.createFolder(String(name).trim(), root.id);
  if (created) state.my.folders.push(created);
  state.my._dirty = true;
  return created;
}

/** „Dodaj do moich”: pyta, gdzie zapisać kopię — w folderze jak u autora (tworzy go) albo w wybranym. */
async function openCopyPicker(m, done) {
  try { await ensureCategoryRootFolders(); } catch (_) {}
  const cat = categoryByType(m.type);
  if (!cat) return setLibStatus("Nie można ustalić typu materiału.", "err");
  const root = getCategoryFolder(cat.key);
  const sj = pubSubjectOf(m);
  const have = sj && root ? state.my.folders.find((f) => f.parent_id === root.id && normName(f.name) === normName(sj)) : null;
  let busy = false;
  const copy = async (getFolder) => {
    if (busy) return; // ochrona przed podwójną kopią
    busy = true;
    try {
      const f = await getFolder();
      await DB.copyToMine(m.id, f ? f.id : null);
      closeModal();
      state.my._dirty = true;
      showToast(`Skopiowano „${m.title}” do ${f && f.id !== (root && root.id) ? "folderu „" + f.name + "”" : "zakładki „" + cat.name + "”"}.`, "ok");
      done && done();
    } catch (err) { setLibStatus(err.message, "err"); }
    finally { busy = false; }
  };
  openModal("Dodaj do moich", (body) => {
    const info = document.createElement("p");
    info.className = "modal-sub";
    info.textContent = `„${m.title}” — gdzie zapisać Twoją kopię w zakładce ${cat.name}?`;
    body.appendChild(info);
    if (sj) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "move-target is-suggested";
      b.innerHTML = `<span class="move-ico">${ico("folder")}</span><span class="move-name">${escapeHtml(sj)}` +
        `<small>${have ? "tak jak u autora · masz już ten folder" : "tak jak u autora · utworzę ten folder"}</small></span>`;
      b.addEventListener("click", () => copy(() => ensureMySubjectFolder(cat, sj)));
      body.appendChild(b);
      const h = document.createElement("p");
      h.className = "modal-sub move-or";
      h.textContent = "Albo wybierz inny folder:";
      body.appendChild(h);
    }
    categoryFolderTree(cat.key).forEach((node) => {
      if (have && node.id === have.id) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "move-target";
      b.style.paddingLeft = 12 + node.depth * 18 + "px";
      b.innerHTML = `<span class="move-ico">${ico(node.isRoot ? "library" : "folder")}</span>` +
        `<span class="move-name">${escapeHtml(node.isRoot ? cat.name + " (bez folderu)" : node.name)}</span>`;
      b.addEventListener("click", () => copy(async () => node));
      body.appendChild(b);
    });
    const nf = document.createElement("button");
    nf.type = "button";
    nf.className = "move-newfolder";
    nf.textContent = "+ Nowy folder";
    nf.addEventListener("click", async () => {
      const name = await modalPrompt("Nowy folder", "Nazwa folderu", { placeholder: "np. Kolokwium 2", okLabel: "Utwórz" });
      if (!name) return;
      try {
        const created = await DB.createFolder(String(name).trim(), root ? root.id : null);
        state.my._dirty = true;
        if (created) state.my.folders.push(created);
        // modalPrompt zamknął okno wyboru — kopiujemy od razu do nowego folderu
        await DB.copyToMine(m.id, created ? created.id : null);
        showToast(`Skopiowano „${m.title}” do folderu „${created ? created.name : name}”.`, "ok");
        done && done();
      } catch (e) { setLibStatus(e.message, "err"); }
    });
    body.appendChild(nf);
  });
}

/** Cały folder autora (bieżąca podzakładka) do moich — do folderu o tej samej nazwie. */
async function copyPubFolderToMine(name, sectionItems) {
  const items = sectionItems.filter((m) => normName(pubSubjectOf(m)) === normName(name));
  const ok = await modalConfirm("Dodać cały folder do moich?",
    `${items.length} ${plural(items.length, "materiał", "materiały", "materiałów")} z folderu „${name}” trafi do Twoich Fiszek / Testów, do folderu „${name}” (utworzę go, jeśli go nie masz).`,
    { okLabel: "Dodaj" });
  if (!ok) return;
  setLibStatus("Kopiuję…");
  try {
    for (const m of items) {
      const cat = categoryByType(m.type);
      if (!cat) continue;
      const f = await ensureMySubjectFolder(cat, name);
      await DB.copyToMine(m.id, f ? f.id : null);
    }
    state.my._dirty = true;
    setLibStatus(`Dodano do moich: ${items.length} ${plural(items.length, "materiał", "materiały", "materiałów")} z folderu „${name}”.`, "ok");
  } catch (err) { setLibStatus(err.message, "err"); }
}

/** Kopia materiału „Od autora” do „Moich materiałów” (korzeń jego kategorii). */
async function copyPublicToMine(m, btn) {
  if (btn) btn.disabled = true; // ochrona przed podwójną kopią
  try {
    await ensureCategoryRootFolders();
    const cat = categoryByType(m.type);
    const root = cat ? getCategoryFolder(cat.key) : null;
    const sj = normName(pubSubjectOf(m));
    const dest = (root && sj && state.my.folders.find((f) => f.parent_id === root.id && normName(f.name) === sj)) || root;
    await DB.copyToMine(m.id, dest ? dest.id : null);
    setLibStatus(`Skopiowano „${m.title}" do ${dest && dest !== root ? "folderu „" + dest.name + "”" : "zakładki „" + (cat ? cat.name : "Moje") + "”"}.`, "ok");
    return true;
  }
  catch (err) { setLibStatus(err.message, "err"); return false; }
  finally { if (btn) btn.disabled = false; }
}

// ════════════════════════════════════════════════════════════════════════════
//  NOWOŚCI — baner „Nowe materiały” nad biblioteką (fiszki/testy „Od autora”, MP3, TXT autora)
// ════════════════════════════════════════════════════════════════════════════
// Stan „widziane” per konto w localStorage `jl_news:<uid>` = { since, hidden: { klucz: updated_at } }.
// Pierwsze wejście pokazuje nowości z ostatnich NEWS_FIRST_DAYS dni. Ukryty element wraca,
// jeśli autor go później zmieni (inny updated_at).
const NEWS_FIRST_DAYS = 7;
const NEWS_REFRESH_MS = 5 * 60 * 1000;
let _newsItems = [];
let _newsLoadedAt = 0;
let _newsFocus = null;          // „a:<id>” / „t:<id>” — wiersz do podświetlenia po „Idź tam”

function newsKey() { return "jl_news:" + (DB.getUserId() || ""); }
function readNewsSeen() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(newsKey()) || "null"); } catch (_) {}
  if (!v || !v.since) {
    v = { since: new Date(Date.now() - NEWS_FIRST_DAYS * 864e5).toISOString(), hidden: {} };
    try { localStorage.setItem(newsKey(), JSON.stringify(v)); } catch (_) {}
  }
  v.hidden = v.hidden || {};
  return v;
}
function writeNewsSeen(v) { try { localStorage.setItem(newsKey(), JSON.stringify(v)); } catch (_) {} }

async function loadNews() {
  if (!DB.getUser()) return;
  const seen = readNewsSeen();
  try {
    const r = await DB.listNews(seen.since);
    const uid = DB.getUserId();
    const sinceMs = Date.parse(seen.since);
    const fresh = (x) => Date.parse(x.created_at || 0) > sinceMs; // nowe vs zaktualizowane
    const items = [];
    r.materials.forEach((m) => m.user_id !== uid && items.push({ key: "m:" + m.id, kind: "material", stamp: m.updated_at, isNew: fresh(m), m }));
    r.audio.forEach((a) => a.user_id !== uid && items.push({ key: "a:" + a.id, kind: "audio", stamp: a.updated_at, isNew: fresh(a), a }));
    r.texts.forEach((t) => t.user_id !== uid && items.push({ key: "t:" + t.id, kind: "text", stamp: t.updated_at, isNew: fresh(t), t }));
    _newsItems = items.filter((i) => seen.hidden[i.key] !== i.stamp).sort((a, b) => Date.parse(b.stamp) - Date.parse(a.stamp));
    _newsLoadedAt = Date.now();
    renderNews();
  } catch (_) { /* nowości są dodatkiem — bez komunikatu */ }
}

/** Ukrywa jeden element (albo wszystkie: since = najnowszy czas z serwera, bez zależności od zegara telefonu). */
function dismissNews(key) {
  const seen = readNewsSeen();
  if (key) {
    const it = _newsItems.find((i) => i.key === key);
    if (it) seen.hidden[it.key] = it.stamp;
    _newsItems = _newsItems.filter((i) => i.key !== key);
  } else {
    const max = _newsItems.reduce((acc, i) => (Date.parse(i.stamp) > Date.parse(acc) ? i.stamp : acc), seen.since);
    seen.since = max;
    seen.hidden = {};
    _newsItems = [];
  }
  // Ukryte starsze niż `since` i tak już nie wrócą — sprzątamy.
  for (const k of Object.keys(seen.hidden)) if (Date.parse(seen.hidden[k]) <= Date.parse(seen.since)) delete seen.hidden[k];
  writeNewsSeen(seen);
  renderNews();
}

function newsLabel(i) {
  if (i.kind === "material") {
    const what = i.m.type === "test" ? (pubSectionOf(i.m) === "exams" ? "Test z poprzednich lat" : "Test ABCD") : "Fiszki";
    return { icon: ico(i.m.type === "test" ? "test" : "cards"), cls: i.m.type === "test" ? "file" : "cards",
      tag: (i.isNew ? "Nowe · " : "Zaktualizowane · ") + what, title: i.m.title };
  }
  const o = i.kind === "audio" ? i.a : i.t;
  return { icon: ico(i.kind === "audio" ? "music" : "file"), cls: "file",
    tag: (i.isNew ? (i.kind === "audio" ? "Nowe nagranie" : "Nowy tekst") : (i.kind === "audio" ? "Zaktualizowane nagranie" : "Zaktualizowany tekst")) + (o.folder ? " · " + o.folder : ""),
    title: o.title };
}

function renderNews() {
  const box = $("#news-box");
  if (!box) return;
  box.classList.toggle("hidden", !_newsItems.length);
  const n = _newsItems.length;
  box.innerHTML = n ? `<button type="button" class="news-open"><span class="news-count">${n}</span>` +
    `<span class="news-line-text">${n === 1 ? "nowy materiał" : n < 5 ? "nowe materiały" : "nowych materiałów"} od autora</span>` +
    `<span class="news-line-go">Zobacz${ico("chevron")}</span></button>` : "";
  if (n) box.querySelector(".news-open").addEventListener("click", openNewsSheet);
  const body = _newsSheetBody;
  if (body && body.isConnected && $("#modal-box").classList.contains("modal-news")) {
    if (!n) closeModal(); else renderNewsList(body);
  }
}

let _newsSheetBody = null;
function openNewsSheet() {
  openModal("Nowe od autora", (body) => { _newsSheetBody = body; renderNewsList(body); }, { cls: "modal-news" });
}

/** Lista nowości w oknie: dodaj do moich / otwórz / idź tam, ukrywanie pojedynczo albo wszystkich. */
function renderNewsList(body) {
  body.innerHTML = "";
  const n = _newsItems.length;
  const ul = document.createElement("ul");
  ul.className = "news-list";
  _newsItems.forEach((i) => {
    const l = newsLabel(i);
    const li = document.createElement("li");
    li.className = "news-item";
    li.innerHTML = `<span class="lib-ico ${l.cls}">${l.icon}</span>` +
      `<span class="news-main"><span class="news-tag">${escapeHtml(l.tag)}</span><span class="news-title">${escapeHtml(l.title)}</span></span>`;
    const acts = document.createElement("span");
    acts.className = "news-actions";
    const add = (label, glyph, primary, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm " + (primary ? "btn-primary" : "btn-ghost");
      b.innerHTML = ico(glyph) + `<span>${escapeHtml(label)}</span>`;
      b.addEventListener("click", () => fn(b));
      acts.appendChild(b);
    };
    if (i.kind === "material") {
      add("Dodaj do moich", "download", true, async (b) => { if (await copyPublicToMine(i.m, b)) dismissNews(i.key); });
      add("Otwórz", "play", false, () => { closeModal(); dismissNews(i.key); openMaterial(i.m.id); });
    } else {
      add("Idź tam", "chevron", true, () => { closeModal(); newsGoTo(i); });
      if (i.kind === "audio") add("Odtwórz", "play", false, () => { closeModal(); newsGoTo(i); playAudio(i.a); });
    }
    const x = document.createElement("button");
    x.type = "button";
    x.className = "news-x";
    x.title = "Ukryj";
    x.setAttribute("aria-label", "Ukryj „" + l.title + "”");
    x.innerHTML = ico("x");
    x.addEventListener("click", () => dismissNews(i.key));
    li.appendChild(acts);
    li.appendChild(x);
    ul.appendChild(li);
  });
  body.appendChild(ul);
  const foot = document.createElement("div");
  foot.className = "modal-actions";
  const hideAll = document.createElement("button");
  hideAll.type = "button";
  hideAll.className = "btn btn-ghost";
  hideAll.textContent = n === 1 ? "Ukryj" : "Ukryj wszystkie";
  hideAll.addEventListener("click", () => dismissNews(null));
  foot.appendChild(hideAll);
  body.appendChild(foot);
}

/** „Idź tam”: zakładka Audio (MP3 albo TXT) i podświetlenie wiersza po wczytaniu listy. */
function newsGoTo(i) {
  dismissNews(i.key);
  _newsFocus = (i.kind === "audio" ? "a:" : "t:") + (i.kind === "audio" ? i.a.id : i.t.id);
  audioView = i.kind === "audio" ? "mp3" : "txt";
  if (document.body.dataset.screen !== "screen-library") showScreen("screen-library");
  switchTab("audio");
}
/** Wywoływane na końcu renderAudio/renderTexts — przewija do wiersza z „Idź tam”. */
function flashNewsFocus(box) {
  if (!_newsFocus) return;
  const li = box.querySelector(`[data-nid="${CSS.escape(_newsFocus)}"]`);
  if (!li) return;
  _newsFocus = null;
  li.classList.add("is-flash");
  li.scrollIntoView({ behavior: "smooth", block: "center" });
  setTimeout(() => li.classList.remove("is-flash"), 2600);
}

/**
 * Karta biblioteki z pełną (zawijaną) nazwą i akcjami chowanymi pod przyciskiem „⋯".
 * @param {{kind:string, icon:string, name:string, sub?:string, onOpen?:Function,
 *          actions?:Array<{glyph:string,label:string,onClick:Function,danger?:boolean}>}} o
 */
// ════════════════════════════════════════════════════════════════════════════
//  AUDIO — MP3 wysłane z aplikacji mobilnej (AI Lab → „Wyślij MP3 do J-Learner web")
// ════════════════════════════════════════════════════════════════════════════
async function loadAudio() {
  setLibStatus("Wczytuję…");
  try {
    state.audio.items = (await DB.listAudio()) || [];
    renderAudio(state.audio.items);
    setLibStatus("");
  } catch (e) {
    const m = String(e.message || "");
    // Brak tabeli = schema.sql bez sekcji audio nie został jeszcze uruchomiony w Supabase.
    if (/audio_files/i.test(m)) setLibStatus("Zakładka Audio wymaga aktualizacji bazy: uruchom supabase/schema.sql w Supabase SQL Editor.", "err");
    else setLibStatus(m, "err");
  }
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
  return Math.max(1, Math.round(n / 1024)) + " KB";
}

function renderAudio(allItems) {
  const query = state.audio.query;
  const items = allItems.filter((a) => matchesQuery(a.title, query) || matchesQuery(a.folder, query));
  const box = $("#audio-list");
  box.innerHTML = "";
  const empty = $("#audio-empty");
  empty.textContent = query && allItems.length > 0
    ? "Nic nie pasuje do wyszukiwania."
    : "Brak nagrań. W aplikacji mobilnej (AI Lab) utwórz MP3 i wybierz „Wyślij MP3 do J-Learner web”.";
  empty.classList.toggle("hidden", items.length > 0);

  // Kolejność odtwarzania = kolejność na liście (własne, potem „Od autora"; folder, potem tytuł;
  // rozdziały numerycznie). Cudze nagrania to zawsze nagrania autora (tylko odczyt).
  const uid = DB.getUserId();
  const groups = new Map();
  items.forEach((a) => {
    const key = (a.user_id && a.user_id !== uid ? "1" : "0") + (a.folder || "");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  });
  const coll = new Intl.Collator("pl", { numeric: true });
  const keys = Array.from(groups.keys()).sort((a, b) =>
    a[0].localeCompare(b[0]) || (a.length === 1) - (b.length === 1) || coll.compare(a, b)); // „Bez folderu" na końcu
  state.audio.queue = [];
  keys.forEach((key) => {
    const shared = key[0] === "1";
    const folder = key.slice(1);
    const list = groups.get(key).sort((a, b) => coll.compare(a.title, b.title));
    state.audio.queue.push(...list);
    const h = document.createElement("h3");
    h.className = "audio-folder";
    h.textContent = (shared ? "Od autora · " : "") + (folder || "Bez folderu");
    box.appendChild(h);
    const ul = document.createElement("ul");
    ul.className = "lib-list";
    list.forEach((a) => {
      const li = document.createElement("li");
      const playing = state.audio.current && state.audio.current.id === a.id;
      const row = libCard({
        kind: "file", icon: ico(playing ? "play" : "music"), name: a.title,
        sub: fmtSize(a.size_bytes) + " · " + fmtDate(a.updated_at || a.created_at),
        onOpen: () => playAudio(a),
        actions: [
          { glyph: ico("download"), label: "Pobierz MP3", onClick: async () => {
            try {
              const url = await DB.audioUrl(a.path, a.title + ".mp3");
              const link = document.createElement("a");
              link.href = url; link.rel = "noopener";
              document.body.appendChild(link); link.click(); link.remove();
            } catch (err) { setLibStatus(err.message, "err"); }
          } },
          (!shared || state.isAdmin) && { glyph: ico("trash"), label: "Usuń", danger: true, onClick: async () => {
            const ok = await modalConfirm("Usunąć nagranie?", shared
              ? `Nagranie od autora „${a.title}" zniknie u wszystkich użytkowników. Tej operacji nie można cofnąć.`
              : `Nagranie „${a.title}" zostanie usunięte z J-Learner web.`, { danger: true, okLabel: "Usuń" });
            if (!ok) return;
            try {
              await DB.deleteAudio(a);
              if (state.audio.current && state.audio.current.id === a.id) stopAudio();
              loadAudio();
            } catch (err) { setLibStatus(shared ? adminDeleteError(err) : err.message, "err"); }
          } },
        ],
      });
      if (playing) row.classList.add("is-playing");
      li.dataset.nid = "a:" + a.id;
      li.appendChild(row);
      ul.appendChild(li);
    });
    box.appendChild(ul);
  });
  flashNewsFocus(box);
}

async function playAudio(item) {
  const el = $("#audio-el");
  try {
    const url = await DB.audioUrl(item.path);
    state.audio.current = item;
    $("#audio-now-title").textContent = (item.folder ? item.folder + " · " : "") + item.title;
    $("#audio-player").classList.remove("hidden");
    document.body.classList.add("has-player");
    el.src = url;
    el.playbackRate = Number($("#audio-rate").value) || 1;
    setMediaSession(item);
    renderAudio(state.audio.items);
    await el.play().catch(() => {}); // autoplay może zablokować przeglądarka — zostaje przycisk ▶
  } catch (err) { setLibStatus(err.message, "err"); }
}

/** Tytuł nagrania i przyciski ⏮ ⏭ na ekranie blokady / w centrum sterowania (iPhone, Android). */
function setMediaSession(item) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: item.title, artist: item.folder || "J-Learner", album: "J-Learner",
      artwork: [{ src: "assets/icons/icon-512.png", sizes: "512x512", type: "image/png" }],
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => playNeighbour(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => playNeighbour(1));
  } catch (_) { /* starsze przeglądarki bez części akcji */ }
}

function stopAudio() {
  const el = $("#audio-el");
  el.pause();
  el.removeAttribute("src");
  el.load();
  state.audio.current = null;
  $("#audio-player").classList.add("hidden");
  document.body.classList.remove("has-player");
  if (state.audio.items.length) renderAudio(state.audio.items);
}
$("#audio-close").addEventListener("click", stopAudio);

function playNeighbour(step) {
  const q = state.audio.queue;
  const cur = state.audio.current;
  const i = cur ? q.findIndex((a) => a.id === cur.id) : -1;
  const next = q[i + step];
  if (next) playAudio(next);
}

$("#audio-el").addEventListener("ended", () => playNeighbour(1));
// Safari zeruje prędkość po wczytaniu nowego pliku — ustawiamy ją ponownie przy starcie odtwarzania.
$("#audio-el").addEventListener("play", (e) => { e.target.playbackRate = Number($("#audio-rate").value) || 1; });
// Podpisany adres wygasa po godzinie — przy błędzie odtwarzania pobieramy nowy i wznawiamy.
$("#audio-el").addEventListener("error", async () => {
  const el = $("#audio-el");
  const cur = state.audio.current;
  if (!cur || el.dataset.retry === cur.id) return;
  el.dataset.retry = cur.id;
  const at = el.currentTime || 0;
  try {
    el.src = await DB.audioUrl(cur.path);
    el.currentTime = at;
    await el.play().catch(() => {});
  } catch (_) {}
});
$("#audio-el").addEventListener("playing", () => { delete $("#audio-el").dataset.retry; });
$("#audio-next").addEventListener("click", () => playNeighbour(1));
$("#audio-prev").addEventListener("click", () => playNeighbour(-1));
$("#audio-rate").addEventListener("change", (e) => { $("#audio-el").playbackRate = Number(e.target.value) || 1; });

// ════════════════════════════════════════════════════════════════════════════
//  TXT DLA ELEVENREADERA — teksty wysłane z aplikacji mobilnej („Wyślij TXT do J-Learner web")
// ════════════════════════════════════════════════════════════════════════════
const AUDIO_VIEW_KEY = "jl_audio_view";
const ELEVEN_GUIDE_KEY = "jl_eleven_guide_closed";
let audioView = (() => { try { return localStorage.getItem(AUDIO_VIEW_KEY) === "txt" ? "txt" : "mp3"; } catch (_) { return "mp3"; } })();

function showAudioView(view) {
  audioView = view;
  try { localStorage.setItem(AUDIO_VIEW_KEY, view); } catch (_) { /* tryb prywatny */ }
  $$(".audio-view").forEach((b) => b.classList.toggle("is-active", b.dataset.aview === view));
  $("#audio-mp3").classList.toggle("hidden", view !== "mp3");
  $("#audio-txt").classList.toggle("hidden", view !== "txt");
  if (view === "txt") loadTexts(); else loadAudio();
  scheduleSync();
}
$$(".audio-view").forEach((b) => b.addEventListener("click", () => showAudioView(b.dataset.aview)));

// Instrukcja jest rozwinięta, dopóki użytkownik jej nie zwinie (pamiętamy to lokalnie).
try { if (localStorage.getItem(ELEVEN_GUIDE_KEY) === "1") $("#eleven-guide").open = false; } catch (_) {}
$("#eleven-guide").addEventListener("toggle", (e) => {
  try { localStorage.setItem(ELEVEN_GUIDE_KEY, e.target.open ? "0" : "1"); } catch (_) {}
});

async function loadTexts() {
  setLibStatus("Wczytuję…");
  try {
    state.texts.items = (await DB.listTexts()) || [];
    renderTexts(state.texts.items);
    setLibStatus("");
  } catch (e) {
    const m = String(e.message || "");
    if (/text_files/i.test(m)) setLibStatus("Teksty wymagają aktualizacji bazy: uruchom supabase/schema.sql (sekcja TEKSTY) w Supabase SQL Editor.", "err");
    else setLibStatus(m, "err");
  }
}

async function textContent(t) {
  if (!state.texts.cache.has(t.id)) state.texts.cache.set(t.id, await DB.getTextContent(t.id));
  return state.texts.cache.get(t.id);
}
function txtFileName(t) {
  return String(t.title || "tekst").replace(/[\\/:*?"<>|]+/g, "_").trim() + ".txt";
}
function txtFile(t, text) {
  return new File([text], txtFileName(t), { type: "text/plain" });
}
/** Udostępnianie pliku (Android/iOS) — tak trafia się prosto do ElevenReadera. */
function canShareTxt() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.txt", { type: "text/plain" })] })); }
  catch (_) { return false; }
}

async function txtAction(t, what) {
  try {
    const text = await textContent(t);
    if (what === "copy") {
      await navigator.clipboard.writeText(text);
      showToast("Skopiowano tekst — wklej go w ElevenReaderze (+ → tekst).", "ok");
    } else if (what === "download") {
      const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url; link.download = txtFileName(t);
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } else if (what === "share") {
      await navigator.share({ files: [txtFile(t, text)], title: t.title });
    }
  } catch (err) {
    if (err && err.name === "AbortError") return; // zamknięto okno udostępniania
    showToast(err.message || String(err), "err");
  }
}

function renderTexts(allItems) {
  $("#txt-add-bar .lib-crumbs").textContent = state.isAdmin ? "Twoje teksty · widzą wszyscy" : "Twoje teksty";
  const query = state.texts.query;
  const items = allItems.filter((t) => matchesQuery(t.title, query) || matchesQuery(t.folder, query));
  const box = $("#txt-list");
  box.innerHTML = "";
  const empty = $("#txt-empty");
  empty.textContent = query && allItems.length > 0
    ? "Nic nie pasuje do wyszukiwania."
    : "Brak tekstów. W aplikacji mobilnej (AI Lab) wybierz „Wyślij TXT do J-Learner web” albo dodaj plik tutaj przyciskiem „Dodaj tekst”.";
  empty.classList.toggle("hidden", items.length > 0);

  // Grupowanie jak w MP3: własne, potem „Od autora"; folder, potem tytuł (rozdziały numerycznie).
  const uid = DB.getUserId();
  const groups = new Map();
  items.forEach((t) => {
    const key = (t.user_id && t.user_id !== uid ? "1" : "0") + (t.folder || "");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });
  const coll = new Intl.Collator("pl", { numeric: true });
  const keys = Array.from(groups.keys()).sort((a, b) =>
    a[0].localeCompare(b[0]) || (a.length === 1) - (b.length === 1) || coll.compare(a, b));
  const share = canShareTxt();
  keys.forEach((key) => {
    const shared = key[0] === "1";
    const folder = key.slice(1);
    const h = document.createElement("h3");
    h.className = "audio-folder";
    h.textContent = (shared ? "Od autora · " : "") + (folder || "Bez folderu");
    box.appendChild(h);
    const ul = document.createElement("ul");
    ul.className = "lib-list";
    groups.get(key).sort((a, b) => coll.compare(a.title, b.title)).forEach((t) => {
      const li = document.createElement("li");
      const mins = Math.max(1, Math.round((Number(t.size_chars) || 0) / 900)); // ~150 słów/min
      li.dataset.nid = "t:" + t.id;
      li.appendChild(libCard({
        kind: "file", icon: ico("file"), name: t.title,
        sub: (Number(t.size_chars) || 0).toLocaleString("pl") + " znaków · ok. " + mins + " min · " + fmtDate(t.updated_at || t.created_at),
        onOpen: () => openText(t, shared),
        actions: [
          share && { glyph: ico("share"), label: "Udostępnij (ElevenReader)", onClick: () => txtAction(t, "share") },
          { glyph: ico("copy"), label: "Kopiuj tekst", onClick: () => txtAction(t, "copy") },
          { glyph: ico("download"), label: "Pobierz .txt", onClick: () => txtAction(t, "download") },
          (!shared || state.isAdmin) && { glyph: ico("trash"), label: "Usuń", danger: true, onClick: () => removeText(t, shared) },
        ],
      }));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  });
  flashNewsFocus(box);
}

async function removeText(t, shared) {
  const ok = await modalConfirm("Usunąć tekst?", shared
    ? `Tekst od autora „${t.title}" zniknie u wszystkich użytkowników. Tej operacji nie można cofnąć.`
    : `Plik „${t.title}" zostanie usunięty z J-Learner web.`, { danger: true, okLabel: "Usuń" });
  if (!ok) return;
  try {
    await DB.deleteText(t.id);
    state.texts.cache.delete(t.id);
    loadTexts();
  } catch (err) { setLibStatus(shared ? adminDeleteError(err) : err.message, "err"); }
}

/** Błąd zapisu/usuwania w „Od autora” — zwykle brak polityk z supabase/schema.sql. */
function adminDeleteError(err) {
  const m = String((err && err.message) || "");
  return /uprawnie|row-level security/i.test(m) ? m + " Uruchom w Supabase SQL Editor sekcję „Admin: »Od autora«” z supabase/schema.sql." : m;
}

/** Podgląd tekstu w modalu + te same akcje co w menu „⋯". */
async function openText(t, shared) {
  let text;
  try { text = await textContent(t); } catch (err) { setLibStatus(err.message, "err"); return; }
  openModal(t.title, (body) => {
    const row = document.createElement("div");
    row.className = "modal-btn-row txt-actions";
    const btn = (label, cls, fn) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn btn-sm " + cls; b.textContent = label;
      b.addEventListener("click", fn);
      row.appendChild(b);
    };
    if (canShareTxt()) btn("Udostępnij → ElevenReader", "btn-primary", () => txtAction(t, "share"));
    btn("Kopiuj tekst", "btn-ghost", () => txtAction(t, "copy"));
    btn("Pobierz .txt", "btn-ghost", () => txtAction(t, "download"));
    body.appendChild(row);
    const pre = document.createElement("div");
    pre.className = "txt-preview";
    pre.textContent = text; // textContent — bez wstawiania HTML
    body.appendChild(pre);
    if (shared) {
      const p = document.createElement("p");
      p.className = "modal-sub";
      p.textContent = "Tekst od autora — tylko do odczytu.";
      body.appendChild(p);
    }
  });
}

// ── Dodawanie tekstów ze strony (plik z telefonu / Dysku Google albo wklejony tekst) ──
// Wiersz trafia do text_files jak z aplikacji mobilnej; teksty konta autora widzą wszyscy.
const TXT_MAX_CHARS = 2000000; // jak check w tabeli text_files
const TXT_ACCEPT = ".txt,.md,.text,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Tytuł z nazwy pliku (jak AudioCloud.textTitle w aplikacji: bez rozszerzenia). */
function txtTitleFromName(name) {
  return String(name || "").replace(/\.(txt|text|md|docx)$/i, "").trim() || "Tekst";
}
/** Folder z nazwy pliku z AI Lab: „<nazwa>_<typ>[_NN]” → „<nazwa>”. */
function txtFolderGuess(title) {
  const m = /^(.+?)_(streszczenie|notatka|transkrypcja|lektor|tekst|rozdzial|rozdział)(_\d+)?$/i.exec(title);
  return m ? m[1].replace(/_/g, " ").trim() : "";
}

/** Tekst z pliku TXT: UTF-8, a gdy wychodzą „krzaki” — Windows-1250 (stare pliki z Notatnika). */
async function readTextFileSmart(file) {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder("utf-8").decode(buf);
  if (text.includes("�")) {
    try { text = new TextDecoder("windows-1250").decode(buf); } catch (_) { /* brak dekodera — zostaje UTF-8 */ }
  }
  return text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

/** Tekst z .docx (ZIP → word/document.xml) bez bibliotek: DecompressionStream + DOMParser. */
async function readDocxText(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  // Koniec katalogu centralnego (EOCD) — szukamy od końca pliku.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("To nie wygląda na plik .docx.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commLen;
    if (name !== "word/document.xml") continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = buf.subarray(start, start + csize);
    let xmlBytes;
    if (method === 0) xmlBytes = raw;
    else if (method === 8 && typeof DecompressionStream === "function") {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else throw new Error("Ta przeglądarka nie otworzy .docx — zapisz plik jako .txt.");
    const doc = new DOMParser().parseFromString(dec.decode(xmlBytes), "application/xml");
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const paras = [];
    for (const para of Array.from(doc.getElementsByTagNameNS(W, "p"))) {
      let line = "";
      const walk = (el) => {
        for (const c of Array.from(el.children)) {
          if (c.namespaceURI === W && c.localName === "t") line += c.textContent;
          else if (c.namespaceURI === W && c.localName === "tab") line += "\t";
          else if (c.namespaceURI === W && (c.localName === "br" || c.localName === "cr")) line += "\n";
          else walk(c);
        }
      };
      walk(para);
      paras.push(line);
    }
    return paras.join("\n").replace(/\n{3,}/g, "\n\n");
  }
  throw new Error("W pliku .docx nie ma treści dokumentu.");
}

async function readTxtSource(file) {
  return /\.docx$/i.test(file.name) ? readDocxText(file) : readTextFileSmart(file);
}

function openAddTexts() {
  const uid = DB.getUserId();
  const myFolders = [...new Set(state.texts.items.filter((t) => t.user_id === uid).map((t) => t.folder).filter(Boolean))]
    .sort(new Intl.Collator("pl", { numeric: true }).compare);
  const existing = (folder, title) => state.texts.items.some((t) => t.user_id === uid && (t.folder || "") === folder && t.title === title);
  let picked = []; // [{ title, content, error }]
  let mode = "file";

  openModal("Dodaj tekst do ElevenReadera", (body) => {
    body.innerHTML =
      `<p class="modal-sub">${state.isAdmin
        ? "Jesteś autorem — dodane teksty zobaczą wszyscy zalogowani (sekcja „Od autora”)."
        : "Dodane teksty widzisz tylko Ty."}</p>` +
      `<div class="nb-modes txt-add-modes" role="tablist">` +
      `<button type="button" class="audio-view is-active" data-tmode="file">${ico("file")}Z pliku / Dysku</button>` +
      `<button type="button" class="audio-view" data-tmode="paste">${ico("copy")}Wklej tekst</button></div>` +
      `<div class="txt-add-file">` +
      `<input id="txt-add-input" type="file" multiple accept="${TXT_ACCEPT}" class="hidden" />` +
      `<button id="txt-add-pick" type="button" class="btn btn-ghost txt-add-pick">${ico("drive")}Wybierz pliki .txt / .docx</button>` +
      `<p class="txt-add-hint">Na telefonie w oknie wyboru stuknij <strong>Dysk</strong> (Android: ☰ → Dysk Google; iPhone: Przeglądaj → Dysk Google) i zaznacz jeden albo kilka plików, np. z folderu J-Learner/Notatka/Streszczenie. Na komputerze wybierz pliki pobrane z Dysku.</p>` +
      `<ul id="txt-add-list" class="txt-add-list"></ul></div>` +
      `<div class="txt-add-paste hidden">` +
      `<label class="field"><span>Tytuł</span><input id="txt-add-title" class="text-input" maxlength="200" placeholder="np. Rozdział 3 — Percepcja" /></label>` +
      `<label class="field"><span>Tekst</span><textarea id="txt-add-text" class="paste-area txt-add-area" placeholder="Wklej tu tekst do słuchania…"></textarea></label></div>` +
      `<label class="field"><span>Folder</span><input id="txt-add-folder" class="text-input" maxlength="200" list="txt-add-folders" placeholder="np. Psychologia — Rozdział 3 (puste = Bez folderu)" />` +
      `<datalist id="txt-add-folders">${myFolders.map((f) => `<option value="${escapeHtml(f)}"></option>`).join("")}</datalist></label>` +
      `<p id="txt-add-status" class="txt-add-hint" aria-live="polite"></p>` +
      `<div class="modal-btn-row"><button type="button" class="btn btn-ghost" id="txt-add-cancel">Anuluj</button>` +
      `<button type="button" class="btn btn-primary" id="txt-add-save" disabled>Zapisz</button></div>`;

    const $b = (sel) => body.querySelector(sel);
    const input = $b("#txt-add-input"), folderEl = $b("#txt-add-folder"), saveBtn = $b("#txt-add-save");
    const titleEl = $b("#txt-add-title"), textEl = $b("#txt-add-text"), statusEl = $b("#txt-add-status");
    let folderTouched = false;
    folderEl.addEventListener("input", () => { folderTouched = true; refresh(); });

    const ready = () => mode === "file"
      ? picked.filter((f) => !f.error && f.content.trim())
      : (textEl.value.trim() ? [{ title: titleEl.value.trim() || "Tekst", content: textEl.value }] : []);

    function refresh() {
      const folder = folderEl.value.trim();
      const list = $b("#txt-add-list");
      list.innerHTML = "";
      picked.forEach((f, i) => {
        const li = document.createElement("li");
        li.className = f.error ? "is-err" : "";
        const over = !f.error && existing(folder, f.title);
        li.innerHTML = `<span class="txt-add-name">${escapeHtml(f.title)}</span>` +
          `<span class="txt-add-meta">${f.error ? escapeHtml(f.error)
            : f.content.trim().length.toLocaleString("pl") + " znaków" + (over ? " · zastąpi istniejący" : "")}</span>`;
        const rm = document.createElement("button");
        rm.type = "button"; rm.className = "txt-add-rm"; rm.setAttribute("aria-label", "Usuń z listy");
        rm.innerHTML = ico("x");
        rm.addEventListener("click", () => { picked.splice(i, 1); refresh(); });
        li.appendChild(rm);
        list.appendChild(li);
      });
      if (mode === "paste" && existing(folder, titleEl.value.trim() || "Tekst")) statusEl.textContent = "Tekst o tym tytule w tym folderze zostanie zastąpiony.";
      else if (mode === "paste") statusEl.textContent = "";
      const n = ready().length;
      saveBtn.disabled = n === 0;
      saveBtn.textContent = n > 1 ? `Zapisz (${n})` : "Zapisz";
    }

    body.querySelectorAll("[data-tmode]").forEach((b) => b.addEventListener("click", () => {
      mode = b.dataset.tmode;
      body.querySelectorAll("[data-tmode]").forEach((x) => x.classList.toggle("is-active", x === b));
      $b(".txt-add-file").classList.toggle("hidden", mode !== "file");
      $b(".txt-add-paste").classList.toggle("hidden", mode !== "paste");
      statusEl.textContent = "";
      refresh();
      if (mode === "paste") titleEl.focus();
    }));
    titleEl.addEventListener("input", refresh);
    textEl.addEventListener("input", refresh);
    $b("#txt-add-pick").addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const files = Array.from(input.files || []);
      input.value = "";
      if (!files.length) return;
      statusEl.textContent = "Czytam pliki…";
      for (const file of files) {
        const title = txtTitleFromName(file.name);
        const entry = { title, content: "", error: "" };
        try {
          if (!/\.(txt|text|md|docx)$/i.test(file.name) && !/^text\//.test(file.type)) throw new Error("tylko .txt, .md lub .docx");
          entry.content = await readTxtSource(file);
          if (!entry.content.trim()) entry.error = "plik jest pusty";
          else if (entry.content.trim().length > TXT_MAX_CHARS) entry.error = "ponad 2 mln znaków — podziel plik";
        } catch (err) { entry.error = err.message || String(err); }
        picked = picked.filter((f) => f.title !== title);
        picked.push(entry);
      }
      picked.sort((a, b) => new Intl.Collator("pl", { numeric: true }).compare(a.title, b.title));
      if (!folderTouched && !folderEl.value.trim()) {
        const guess = picked.map((f) => txtFolderGuess(f.title)).find(Boolean);
        if (guess) folderEl.value = guess;
      }
      statusEl.textContent = "";
      refresh();
    });
    $b("#txt-add-cancel").addEventListener("click", () => closeModal());
    saveBtn.addEventListener("click", async () => {
      const rows = ready();
      if (!rows.length) return;
      if (mode === "paste" && rows[0].content.trim().length > TXT_MAX_CHARS) { statusEl.textContent = "Tekst ma ponad 2 mln znaków — podziel go."; return; }
      const folder = folderEl.value.trim();
      saveBtn.disabled = true;
      try {
        for (let i = 0; i < rows.length; i++) {
          statusEl.textContent = rows.length > 1 ? `Zapisuję ${i + 1} z ${rows.length}…` : "Zapisuję…";
          await DB.upsertTexts([{ ...rows[i], folder }]);
        }
        state.texts.cache.clear();
        closeModal();
        showToast(rows.length > 1 ? `Dodano teksty: ${rows.length}.` : "Dodano tekst.", "ok");
        loadTexts();
      } catch (err) {
        statusEl.textContent = err.message || String(err);
        saveBtn.disabled = false;
      }
    });
    refresh();
  });
}
$("#btn-add-txt").addEventListener("click", openAddTexts);

$("#txt-search").addEventListener("input", (e) => {
  state.texts.query = e.target.value.trim().toLowerCase();
  renderTexts(state.texts.items);
});

function libCard(o) {
  const { kind, icon, name, sub, onOpen } = o;
  const actions = (o.actions || []).filter(Boolean);
  const wrap = document.createElement("div");
  wrap.className = "lib-rowwrap";

  const head = document.createElement("div");
  head.className = "lib-head";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lib-row";
  btn.innerHTML =
    `<span class="lib-ico ${kind}">${icon}</span>` +
    `<span class="lib-row-main"><span class="lib-name">${escapeHtml(name)}</span>` +
    (sub ? `<span class="lib-sub">${escapeHtml(sub)}</span>` : "") +
    (o.progress != null ? `<span class="lib-prog${o.progress >= 1 ? " is-done" : ""}"><span></span></span>` : "") + `</span>`;
  if (o.progress != null) btn.querySelector(".lib-prog span").style.setProperty("width", Math.round(Math.min(1, o.progress) * 100) + "%");
  if (o.dim) wrap.classList.add("is-dim");
  if (onOpen) btn.addEventListener("click", onOpen);
  head.appendChild(btn);
  if (o.play) {
    // ▶ = nauka od razu w ostatnim trybie (ekran wyboru trybu zostaje pod stuknięciem w tytuł).
    const pb = document.createElement("button");
    pb.type = "button";
    pb.className = "lib-play";
    pb.title = "Ucz się od razu";
    pb.setAttribute("aria-label", "Ucz się od razu: " + name);
    pb.innerHTML = ico("play");
    pb.addEventListener("click", (e) => { e.stopPropagation(); o.play(); });
    head.appendChild(pb);
  }

  let panel = null;
  if (actions.length) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "lib-expand";
    toggle.title = "Więcej";
    toggle.setAttribute("aria-label", "Więcej opcji");
    toggle.setAttribute("aria-expanded", "false");
    toggle.innerHTML = '<span class="lib-expand-ico">' + ico("more") + "</span>";
    head.appendChild(toggle);

    panel = document.createElement("div");
    panel.className = "lib-card-actions hidden";
    actions.forEach((a) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lib-action" + (a.danger ? " danger" : "");
      b.innerHTML = `<span class="lib-action-ico">${a.glyph}</span><span>${escapeHtml(a.label)}</span>`;
      b.addEventListener("click", (e) => { e.stopPropagation(); a.onClick(e); });
      panel.appendChild(b);
    });

    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = panel.classList.toggle("hidden") === false;
      toggle.classList.toggle("active", open);
      toggle.setAttribute("aria-expanded", String(open));
    });
  }

  wrap.appendChild(head);
  if (panel) wrap.appendChild(panel);
  return wrap;
}

// ════════════════════════════════════════════════════════════════════════════
//  NEURO EN — plansze z angielskimi nazwami struktur (wpisywanie + weryfikacja)
// ════════════════════════════════════════════════════════════════════════════
// Najlepsze wyniki tylko lokalnie (bez zmian w bazie): { [boardId]: { ok, total } }.
const NEURO_BEST_KEY = "jl_neuro_best";
function neuroBest() {
  try { return JSON.parse(localStorage.getItem(NEURO_BEST_KEY) || "{}") || {}; } catch (_) { return {}; }
}
function saveNeuroBest(id, ok, total) {
  const all = neuroBest();
  if (all[id] && all[id].ok >= ok) return;
  all[id] = { ok, total };
  try { localStorage.setItem(NEURO_BEST_KEY, JSON.stringify(all)); } catch (_) { /* tryb prywatny */ }
}

// Błędy ze wszystkich plansz (do „Powtórki błędów"): { "boardId:n": liczba pomyłek }.
const NEURO_MISTAKES_KEY = "jl_neuro_mistakes";
function neuroMistakes() {
  try { return JSON.parse(localStorage.getItem(NEURO_MISTAKES_KEY) || "{}") || {}; } catch (_) { return {}; }
}
function markNeuroMistake(boardId, n, wrong) {
  const all = neuroMistakes();
  const key = boardId + ":" + n;
  if (wrong) all[key] = (all[key] || 0) + 1;
  else if (key in all) delete all[key];
  else return;
  try { localStorage.setItem(NEURO_MISTAKES_KEY, JSON.stringify(all)); } catch (_) { /* tryb prywatny */ }
}
/** Lista { board, item } z zapisanych błędów (pomija elementy, których już nie ma). */
function neuroMistakeItems() {
  return Object.keys(neuroMistakes()).map((key) => {
    const i = key.lastIndexOf(":");
    const board = boardById(key.slice(0, i));
    const item = board && board.items.find((it) => it.n === Number(key.slice(i + 1)));
    return item ? { board, item } : null;
  }).filter(Boolean);
}

// ── Neuro EN: widok Plansze / Fiszki ─────────────────────────────────────────
let neuroView = "boards";
function showNeuroView(view) {
  neuroView = view;
  $$(".neuro-view").forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
  $("#neuro-boards").classList.toggle("hidden", view !== "boards");
  $("#neuro-cards").classList.toggle("hidden", view !== "cards");
  $("#neuro-fill").classList.toggle("hidden", view !== "fill");
  if (view === "cards") renderNeuroDecks();
  else if (view === "fill") renderFillList();
  else renderNeuroList();
  scheduleSync();
}
$$(".neuro-view").forEach((b) => b.addEventListener("click", () => showNeuroView(b.dataset.view)));

function renderNeuroDecks() {
  const ul = $("#neuro-decks");
  ul.innerHTML = "";
  neuroVocabDecks().forEach((d) => {
    const li = document.createElement("li");
    li.appendChild(libCard({
      kind: "cards", icon: ico("cards"), name: d.title,
      sub: `${d.sub} · ${d.cards.length} ${plural(d.cards.length, "fiszka", "fiszki", "fiszek")}`,
      onOpen: () => openNeuroDeck(d),
    }));
    ul.appendChild(li);
  });
}

/** Talia jako materiał w pamięci (bez id → postęp nie trafia do bazy); dalej zwykłe tryby fiszek. */
function openNeuroDeck(deck) {
  state.material = {
    id: null, type: "flashcards", name: "Neuro EN · " + deck.title,
    items: deck.cards.map((c) => ({ front: c.en, back: c.pl, explanation: c.note })),
  };
  renderReady();
  showScreen("screen-ready");
}

// ── Uzupełnianie zdań ────────────────────────────────────────────────────────
/** Listy zdań z lukami: Neuro EN (Zajęcia 1) i Sensation & perception (Zajęcia 2). */
function renderFillList() {
  renderFillSets($("#neuro-fill-list"), FILL_SETS);
  renderFillSets($("#percep-fill-list"), PERCEP_FILL);
}
function renderFillSets(ul, sets) {
  ul.innerHTML = "";
  const best = neuroBest();
  sets.forEach((set) => {
    const count = set.sentences.reduce((n, t, i) => n + parseFillSentence(t, i).filter((p) => typeof p !== "string").length, 0);
    const rec = best["fill:" + set.id];
    const li = document.createElement("li");
    li.appendChild(libCard({
      kind: "file", icon: ico("sentence"), name: set.title,
      sub: `${set.sub} · ${count} luk` + (rec ? ` · najlepszy wynik ${rec.ok}/${rec.total}` : ""),
      onOpen: () => openFillSet(set),
    }));
    ul.appendChild(li);
  });
}

function openFillSet(set) {
  const f = state.fill = { set, blanks: [], answers: {}, results: {}, revealed: false, last: null };
  $("#fill-title").textContent = set.title;
  const ol = $("#fill-text");
  ol.innerHTML = "";
  set.sentences.forEach((text, sIdx) => {
    const li = document.createElement("li");
    li.className = "fill-sent";
    parseFillSentence(text, sIdx).forEach((part) => {
      if (typeof part === "string") return li.appendChild(document.createTextNode(part));
      f.blanks.push({ ...part, sIdx });
      const wrap = document.createElement("span");
      wrap.className = "fill-blank";
      wrap.dataset.id = part.id;
      const input = document.createElement("input");
      input.type = "text";
      input.className = "fill-input";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("autocapitalize", "off");
      input.setAttribute("autocorrect", "off"); // iPhone „poprawia” angielskie terminy
      input.lang = "en";
      input.setAttribute("aria-label", "Luka");
      input.style.width = Math.max(...part.en.map((x) => x.length), 6) + 4 + "ch";
      input.addEventListener("focus", () => { f.last = part.id; });
      input.addEventListener("input", () => { f.answers[part.id] = input.value; markUsedChips(); });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        focusNextBlank(part.id);
      });
      const fix = document.createElement("span");
      fix.className = "fill-fix";
      wrap.append(input, fix);
      li.appendChild(wrap);
    });
    ol.appendChild(li);
  });
  const bank = $("#fill-bank");
  bank.innerHTML = "";
  shuffled(set.bank).forEach((word) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "nb-chip";
    chip.textContent = word;
    chip.addEventListener("click", () => insertBankWord(word));
    bank.appendChild(chip);
  });
  updateFillStats();
  showScreen("screen-fill");
  focusNextBlank(null);
}

function fillInput(id) { return $(`#fill-text .fill-blank[data-id="${id}"] input`); }

/** Następna luka, która nie jest jeszcze dobra (po kolei, od bieżącej). */
function focusNextBlank(fromId) {
  const f = state.fill;
  const start = fromId == null ? -1 : f.blanks.findIndex((b) => b.id === fromId);
  for (let k = 1; k <= f.blanks.length; k++) {
    const b = f.blanks[(start + k) % f.blanks.length];
    if (f.results[b.id] !== "ok" && !(fromId != null && b.id === fromId)) {
      const input = fillInput(b.id);
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
  }
}

function insertBankWord(word) {
  const f = state.fill;
  const target = f.last != null && f.results[f.last] !== "ok" ? f.last : (f.blanks.find((b) => f.results[b.id] !== "ok" && !f.answers[b.id]) || {}).id;
  if (target == null) return;
  const input = fillInput(target);
  input.value = word;
  f.answers[target] = word;
  markUsedChips();
  focusNextBlank(target);
}

// Słowa z banku już wpisane w jakąś lukę są wyszarzone (nadal można je kliknąć).
function markUsedChips() {
  const used = new Set(Object.values(state.fill.answers).map(normalizeAnswer).filter(Boolean));
  $$("#fill-bank .nb-chip").forEach((c) => c.classList.toggle("is-used", used.has(normalizeAnswer(c.textContent))));
}

function setFillResult(b, res) {
  const f = state.fill;
  if (res) f.results[b.id] = res; else delete f.results[b.id];
  const wrap = $(`#fill-text .fill-blank[data-id="${b.id}"]`);
  ["ok", "typo", "bad"].forEach((c) => wrap.classList.toggle("is-" + c, res === c));
  wrap.querySelector("input").readOnly = res === "ok";
  wrap.querySelector(".fill-fix").textContent = res === "bad" || res === "typo" ? b.en[0] : "";
}

$("#btn-fill-check").addEventListener("click", () => {
  const f = state.fill;
  // Puste luki zostają neutralne — nie zdradzamy odpowiedzi, zanim ktoś spróbuje.
  const todo = f.blanks.filter((b) => f.results[b.id] !== "ok" && normalizeAnswer(f.answers[b.id] || ""));
  if (!todo.length) return showToast("Wpisz coś w luki, a potem sprawdź.");
  const res = gradeFillBlanks(f.blanks, f.answers);
  todo.forEach((b) => setFillResult(b, res[b.id]));
  updateFillStats(true);
});
$("#btn-fill-retry").addEventListener("click", () => clearFill(true));
$("#btn-fill-reset").addEventListener("click", () => clearFill(false));
$("#btn-fill-reveal").addEventListener("click", () => {
  const f = state.fill;
  f.revealed = true;
  f.blanks.forEach((b) => {
    if (f.results[b.id] === "ok") return;
    fillInput(b.id).value = b.en[0];
    f.answers[b.id] = b.en[0];
    setFillResult(b, "bad");
  });
  markUsedChips();
  updateFillStats(true);
});
$("#btn-fill-quit").addEventListener("click", () => { showScreen("screen-library"); renderFillList(); });
$("#fill-hide-bank").addEventListener("change", (e) => $("#fill-bank-box").classList.toggle("hidden", e.target.checked));

function clearFill(onlyWrong) {
  const f = state.fill;
  if (!onlyWrong) f.revealed = false;
  f.blanks.forEach((b) => {
    if (onlyWrong && f.results[b.id] === "ok") return;
    fillInput(b.id).value = "";
    f.answers[b.id] = "";
    setFillResult(b, null);
  });
  markUsedChips();
  updateFillStats();
  focusNextBlank(null);
}

function updateFillStats(checked = false) {
  const { blanks, results, revealed, set } = state.fill;
  const total = blanks.length;
  const ok = blanks.filter((b) => results[b.id] === "ok").length;
  const done = blanks.filter((b) => results[b.id]).length;
  $("#fill-count").textContent = `${ok} / ${total}`;
  $("#fill-score").textContent = `✓ ${ok}`;
  $("#fill-progress").style.width = Math.round((ok / total) * 100) + "%";
  const sum = $("#fill-summary");
  if (!checked) { sum.classList.add("hidden"); return; }
  sum.classList.remove("hidden");
  if (done < total) {
    sum.textContent = `Dobrze: ${ok}/${total}. Puste luki: ${total - done} — uzupełnij je i sprawdź jeszcze raz.`;
    return;
  }
  if (revealed) { sum.textContent = "Odpowiedzi pokazane — „Od nowa”, żeby spróbować samodzielnie."; return; }
  sum.textContent = ok === total
    ? `Komplet! Wszystkie ${total} luk dobrze.`
    : `Dobrze: ${ok}/${total}. Poprawne odpowiedzi są pod błędnymi lukami — „Popraw błędne” wyczyści tylko je.`;
  saveNeuroBest("fill:" + set.id, ok, total);
}

function plStruct(n) {
  if (n === 1) return "struktura";
  const d = n % 10, dd = n % 100;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? "struktury" : "struktur";
}

function renderNeuroList() {
  const ul = $("#neuro-list");
  ul.innerHTML = "";
  const best = neuroBest();
  const mistakes = neuroMistakeItems();
  if (mistakes.length) {
    const li = document.createElement("li");
    li.appendChild(libCard({
      kind: "folder", icon: ico("refresh"), name: "Powtórka błędów",
      sub: `${mistakes.length} ${plStruct(mistakes.length)} z różnych plansz — wpisz angielską nazwę`,
      onOpen: startNeuroReview,
    }));
    ul.appendChild(li);
  }
  NEURO_BOARDS.forEach((b) => {
    const rec = best[b.id], recMatch = best[b.id + ":match"], recTrans = best[b.id + ":trans"];
    const li = document.createElement("li");
    li.appendChild(libCard({
      kind: "file", icon: ico("board"), name: b.titlePl,
      sub: `${b.title} · ${b.items.length} nazw` +
        (rec ? ` · wpisywanie ${rec.ok}/${rec.total}` : "") +
        (recMatch ? ` · łączenie ${recMatch.ok}/${recMatch.total}` : "") +
        (recTrans ? ` · tłumaczenie ${recTrans.ok}/${recTrans.total}` : ""),
      onOpen: () => openNeuroBoard(b.id),
    }));
    ul.appendChild(li);
  });
}

/** Wymowa angielska przez syntezę mowy przeglądarki (bez zewnętrznych usług). */
function sayEn(text) {
  if (!("speechSynthesis" in window)) return showToast("Ta przeglądarka nie obsługuje odczytu na głos.");
  const u = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  const voice = voices.find((v) => /^en[-_]GB/i.test(v.lang) && v.localService) ||
    voices.find((v) => /^en[-_]GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
  u.lang = voice ? voice.lang : "en-GB";
  if (voice) u.voice = voice;
  u.rate = 0.9;
  // Safari na iPhonie gubi wypowiedź podaną zaraz po cancel() — gdy coś jeszcze mówi, czekamy chwilę.
  if (speechSynthesis.speaking || speechSynthesis.pending) {
    speechSynthesis.cancel();
    setTimeout(() => speechSynthesis.speak(u), 80);
  } else speechSynthesis.speak(u);
}
// Lista głosów ładuje się asynchronicznie (iOS/Chrome) — pobieramy ją od razu, żeby pierwsze 🔊 miało głos brytyjski.
if ("speechSynthesis" in window) {
  speechSynthesis.getVoices();
  speechSynthesis.addEventListener?.("voiceschanged", () => speechSynthesis.getVoices());
}

function openNeuroBoard(id, mode = state.neuro.mode || "type") {
  const board = boardById(id);
  if (!board) return;
  state.neuro = { board, mode, answers: {}, results: {}, revealed: false, queue: [], busy: false };
  $("#nb-title").textContent = board.titlePl;
  $("#nb-figure").innerHTML = boardSvgMarkup(board);
  $$("#nb-figure .nb-mark").forEach((g) => g.addEventListener("click", () => {
    const n = Number(g.dataset.n);
    if (state.neuro.mode === "match") pickNeuroMark(n);
    else focusNeuroInput(n);
  }));
  const point = mode === "match", trans = mode === "trans";
  // Tylko przyciski trybu planszy — klasę nb-mode mają też zakładki Neuro / Zajęć 2 / Statystyki.
  $$("#nb-modes .nb-mode").forEach((b) => b.classList.toggle("is-active", b.dataset.mode === mode));
  $$(".nb-type-only").forEach((el) => el.classList.toggle("hidden", mode !== "type"));
  $$(".nb-point-only").forEach((el) => el.classList.toggle("hidden", !point));
  $$(".nb-trans-only").forEach((el) => el.classList.toggle("hidden", !trans));
  $("#nb-point").classList.toggle("hidden", !point);
  $("#nb-trans").classList.toggle("hidden", !trans);
  $("#nb-inputs").classList.toggle("hidden", mode !== "type");
  $("#nb-hints-wrap").classList.toggle("hidden", trans);
  $("#nb-modes").classList.remove("hidden");
  $("#nb-dir").classList.remove("hidden");
  $("#btn-nb-retry").classList.remove("hidden");

  const ol = $("#nb-inputs");
  ol.innerHTML = "";
  board.items.forEach((it) => {
    const li = document.createElement("li");
    li.className = "nb-row";
    li.dataset.n = it.n;
    li.innerHTML =
      `<span class="nb-n">${it.n}</span>` +
      `<div class="nb-field">` +
        `<input class="text-input nb-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" lang="en" aria-label="Nazwa nr ${it.n}" />` +
        `<span class="nb-hint">${escapeHtml(it.pl)}</span>` +
        `<span class="nb-fb-line"><span class="nb-fb" aria-live="polite"></span>` +
        `<button class="nb-say" type="button" title="Wymowa" aria-label="Posłuchaj wymowy">🔊</button></span>` +
      `</div>`;
    li.querySelector(".nb-say").addEventListener("click", () => sayEn(it.en[0]));
    const input = li.querySelector("input");
    input.addEventListener("focus", () => highlightNeuroMark(it.n));
    input.addEventListener("input", () => { state.neuro.answers[it.n] = input.value; });
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      gradeNeuroItem(it);
      updateNeuroStats();
      focusNextNeuro(it.n);
    });
    ol.appendChild(li);
  });
  $("#nb-hints").checked = false;
  $("#nb-inputs").classList.remove("show-hints");
  $("#nb-point-pl").classList.add("hidden");
  if (point) startNeuroMatch(board.items);
  else if (trans) startNeuroTrans(board.items);
  else updateNeuroStats();
  showScreen("screen-neuro");
}

function neuroRow(n) { return $(`#nb-inputs .nb-row[data-n="${n}"]`); }

function highlightNeuroMark(n) {
  $$("#nb-figure .nb-mark").forEach((g) => g.classList.toggle("is-focus", Number(g.dataset.n) === n));
  $$("#nb-inputs .nb-row").forEach((r) => r.classList.toggle("is-focus", Number(r.dataset.n) === n));
}

function focusNeuroInput(n) {
  const row = neuroRow(n);
  if (!row) return;
  const input = row.querySelector("input");
  input.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/** Następne pole bez poprawnej odpowiedzi (cyklicznie); gdy brak — zdejmij fokus. */
function focusNextNeuro(fromN) {
  const items = state.neuro.board.items;
  const start = items.findIndex((it) => it.n === fromN);
  for (let k = 1; k <= items.length; k++) {
    const it = items[(start + k) % items.length];
    if (state.neuro.results[it.n] !== "ok") return focusNeuroInput(it.n);
  }
  document.activeElement && document.activeElement.blur();
  highlightNeuroMark(0);
}

function setNeuroResult(it, res) {
  state.neuro.results[it.n] = res;
  if (res) markNeuroMistake(state.neuro.board.id, it.n, res !== "ok");
  const row = neuroRow(it.n);
  const mark = $(`#nb-figure .nb-mark[data-n="${it.n}"]`);
  ["ok", "typo", "bad"].forEach((c) => {
    row.classList.toggle("is-" + c, res === c);
    if (mark) mark.classList.toggle("is-" + c, res === c);
  });
  const fb = row.querySelector(".nb-fb");
  const correct = it.en[0];
  const alts = it.en.length > 1 ? " (też: " + it.en.slice(1).join(", ") + ")" : "";
  const typed = normalizeAnswer(state.neuro.answers[it.n] || "");
  const others = it.en.filter((e) => normalizeAnswer(e) !== typed);
  if (res === "ok") fb.textContent = others.length ? "✓ Dobrze · inne nazwy: " + others.join(", ") : "✓ Dobrze";
  else if (res === "typo") fb.textContent = "≈ Prawie — pisownia: " + correct;
  else if (res === "bad") fb.textContent = "✕ Poprawnie: " + correct + alts;
  else fb.textContent = "";
  // Dobrze podpisane znikają z listy (zostaje coraz mniej); numer na rysunku robi się zielony.
  if (res === "ok") setTimeout(() => { if (state.neuro.results[it.n] === "ok") row.classList.add("is-done"); }, 900);
  else row.classList.remove("is-done");
}

function gradeNeuroItem(it) {
  const res = gradeAnswer(state.neuro.answers[it.n] || "", it);
  setNeuroResult(it, res === "empty" ? "bad" : res);
}

function updateNeuroStats() {
  const { board, results } = state.neuro;
  const total = board.items.length;
  const done = board.items.filter((it) => results[it.n]).length;
  const ok = board.items.filter((it) => results[it.n] === "ok").length;
  const typo = board.items.filter((it) => results[it.n] === "typo").length;
  $("#nb-count").textContent = `${done} / ${total}`;
  $("#nb-score").textContent = `✓ ${ok}`;
  $("#nb-progress").style.width = Math.round((done / total) * 100) + "%";
  const sum = $("#nb-summary");
  if (done < total) { sum.classList.add("hidden"); return; }
  sum.classList.remove("hidden");
  if (state.neuro.revealed) {
    sum.textContent = "Odpowiedzi pokazane — kliknij „Od nowa”, żeby spróbować samodzielnie.";
    return;
  }
  sum.textContent = ok === total
    ? `Komplet! ${ok}/${total} poprawnie.`
    : `Wynik: ${ok}/${total} poprawnie` + (typo ? ` (+${typo} z literówką)` : "") + ". „Popraw błędne” wyczyści tylko złe odpowiedzi.";
  saveNeuroBest(board.id, ok, total);
}

$("#btn-nb-check").addEventListener("click", () => {
  state.neuro.board.items.forEach(gradeNeuroItem);
  updateNeuroStats();
});
$("#btn-nb-reveal").addEventListener("click", () => {
  state.neuro.revealed = true;
  state.neuro.board.items.forEach((it) => {
    if (state.neuro.results[it.n] === "ok") return;
    const row = neuroRow(it.n);
    row.querySelector("input").value = it.en[0];
    state.neuro.answers[it.n] = it.en[0];
    setNeuroResult(it, "bad");
    row.querySelector(".nb-fb").textContent = "Odpowiedź: " + it.en[0];
  });
  updateNeuroStats();
});
// Czyści złe (lub wszystkie) odpowiedzi i ustawia fokus na pierwszym pustym polu.
function clearNeuro(onlyWrong) {
  if (!onlyWrong) state.neuro.revealed = false;
  let first = null;
  state.neuro.board.items.forEach((it) => {
    if (onlyWrong && state.neuro.results[it.n] === "ok") return;
    neuroRow(it.n).querySelector("input").value = "";
    state.neuro.answers[it.n] = "";
    delete state.neuro.results[it.n];
    setNeuroResult(it, null);
    if (first === null) first = it.n;
  });
  updateNeuroStats();
  if (first !== null) focusNeuroInput(first);
}
$("#btn-nb-retry").addEventListener("click", () => {
  if (state.neuro.mode === "type") return clearNeuro(true);
  const wrong = state.neuro.board.items.filter((it) => state.neuro.results[it.n] !== "ok");
  if (!wrong.length) return showToast("Nie ma błędnych — wszystko dobrze.", "ok");
  if (state.neuro.mode === "trans") startNeuroTrans(wrong);
  else startNeuroMatch(wrong);
});
$("#btn-nb-reset").addEventListener("click", () => {
  if (state.neuro.review) startNeuroReview();
  else if (state.neuro.mode === "match") startNeuroMatch(state.neuro.board.items);
  else if (state.neuro.mode === "trans") startNeuroTrans(state.neuro.board.items);
  else clearNeuro(false);
});
$("#nb-hints").addEventListener("change", (e) => {
  $("#nb-inputs").classList.toggle("show-hints", e.target.checked);
  $("#nb-point-pl").classList.toggle("hidden", !e.target.checked);
});
$$("#nb-modes .nb-mode").forEach((b) => b.addEventListener("click", () => {
  if (state.neuro.board && b.dataset.mode !== state.neuro.mode) openNeuroBoard(state.neuro.board.id, b.dataset.mode);
}));
$("#btn-nb-say").addEventListener("click", () => {
  const it = state.neuro.board.items.find((x) => x.n === state.neuro.sel);
  if (it) sayEn(it.en[0]);
});

// ── Tryb „Połącz nazwy": wybierasz nazwę z puli i klikasz jej numer (lub odwrotnie) ──
/** Start (lub powtórka części) — dobrze połączone wcześniej elementy zostają zaliczone. */
function startNeuroMatch(items) {
  const nb = state.neuro;
  nb.queue = items.slice();
  nb.matched = new Set(nb.board.items.filter((it) => !items.includes(it)).map((it) => it.n));
  nb.sel = null;      // wybrana nazwa (n elementu)
  nb.selMark = null;  // albo wybrany numer na rysunku
  nb.busy = false;
  items.forEach((it) => {
    delete nb.results[it.n];
    const mark = $(`#nb-figure .nb-mark[data-n="${it.n}"]`);
    if (mark) mark.classList.remove("is-ok", "is-bad", "is-typo", "is-miss");
  });
  highlightNeuroMark(0);
  const bank = $("#nb-bank");
  bank.innerHTML = "";
  shuffled(items).forEach((it) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "nb-chip";
    chip.dataset.n = it.n;
    chip.textContent = it.en[0];
    chip.addEventListener("click", () => pickNeuroChip(it.n));
    bank.appendChild(chip);
  });
  showMatchSelection();
}

function showMatchSelection(msg = "", kind = "") {
  const nb = state.neuro;
  const it = nb.sel != null ? nb.board.items.find((x) => x.n === nb.sel) : null;
  $("#nb-point-term").textContent = it ? it.en[0] : (nb.selMark != null ? `Numer ${nb.selMark} → wybierz nazwę` : "Nic nie wybrano");
  $("#nb-point-term").classList.toggle("is-empty", !it && nb.selMark == null);
  $("#nb-point-pl").textContent = it ? it.pl : "";
  $("#btn-nb-say").classList.toggle("hidden", !it);
  $$("#nb-bank .nb-chip").forEach((c) => c.classList.toggle("is-sel", Number(c.dataset.n) === nb.sel));
  highlightNeuroMark(nb.selMark != null ? nb.selMark : 0);
  const fb = $("#nb-point-fb");
  fb.textContent = msg;
  fb.className = "nb-point-fb" + (kind ? " " + kind : "");
  updateMatchStats();
}

function pickNeuroChip(n) {
  const nb = state.neuro;
  if (nb.busy || nb.matched.has(n)) return;
  if (nb.selMark != null) return tryNeuroMatch(n, nb.selMark);
  nb.sel = nb.sel === n ? null : n;
  showMatchSelection();
}

function pickNeuroMark(n) {
  const nb = state.neuro;
  if (nb.busy || nb.matched.has(n)) return;
  if (nb.sel != null) return tryNeuroMatch(nb.sel, n);
  nb.selMark = nb.selMark === n ? null : n;
  showMatchSelection();
}

/** chipN = nazwa wybrana z puli, markN = kliknięty numer. */
function tryNeuroMatch(chipN, markN) {
  const nb = state.neuro;
  const it = nb.board.items.find((x) => x.n === chipN);
  nb.sel = null;
  nb.selMark = null;
  if (chipN === markN) {
    if (!nb.results[chipN]) { nb.results[chipN] = "ok"; markNeuroMistake(nb.board.id, chipN, false); }
    nb.matched.add(chipN);
    const mark = $(`#nb-figure .nb-mark[data-n="${chipN}"]`);
    mark.classList.add(nb.results[chipN] === "ok" ? "is-ok" : "is-typo");
    const chip = $(`#nb-bank .nb-chip[data-n="${chipN}"]`);
    if (chip) chip.remove();
    showMatchSelection(`✓ ${it.en[0]} = nr ${chipN}`, "ok");
    return;
  }
  // Pomyłka liczy się dla nazwy, którą próbowano dopasować.
  nb.results[chipN] = "bad";
  markNeuroMistake(nb.board.id, chipN, true);
  const chip = $(`#nb-bank .nb-chip[data-n="${chipN}"]`);
  const miss = $(`#nb-figure .nb-mark[data-n="${markN}"]`);
  if (chip) chip.classList.add("is-wrong");
  if (miss) miss.classList.add("is-miss");
  nb.busy = true;
  showMatchSelection(`✕ „${it.en[0]}” to nie nr ${markN} — spróbuj jeszcze raz`, "bad");
  setTimeout(() => {
    if (state.neuro !== nb) return; // w międzyczasie otwarto inną planszę
    if (chip) chip.classList.remove("is-wrong");
    if (miss) miss.classList.remove("is-miss");
    nb.busy = false;
  }, 900);
}

// ── Tryb „Tłumacz": EN → PL lub PL → EN; struktura podświetlona na rysunku ──
let neuroTransDir = "en-pl";

function startNeuroTrans(items) {
  const nb = state.neuro;
  nb.queue = shuffled(items);
  nb.idx = 0;
  nb.checked = false;
  items.forEach((it) => {
    delete nb.results[it.n];
    const mark = $(`#nb-figure .nb-mark[data-n="${it.n}"]`);
    if (mark) mark.classList.remove("is-ok", "is-bad", "is-typo", "is-miss");
  });
  $$("#nb-trans .nb-dir .nb-chip").forEach((c) => c.classList.toggle("is-sel", c.dataset.dir === neuroTransDir));
  showNeuroTrans();
}

function showNeuroTrans() {
  const nb = state.neuro;
  const it = nb.queue[nb.idx];
  const toPl = neuroTransDir === "en-pl";
  const input = $("#nb-trans-input");
  nb.checked = false;
  input.value = "";
  input.disabled = !it;
  input.lang = toPl ? "pl" : "en";
  input.placeholder = toPl ? "po polsku…" : "in English…";
  $("#nb-trans-fb").textContent = "";
  $("#nb-trans-fb").className = "nb-point-fb";
  $("#btn-nb-trans-check").classList.toggle("hidden", !it);
  $("#btn-nb-trans-next").classList.add("hidden");
  $("#nb-trans-label").textContent = toPl ? "Przetłumacz na polski:" : "Przetłumacz na angielski:";
  $("#nb-trans-term").textContent = it ? (toPl ? it.en[0] : it.pl) : "Koniec planszy";
  $("#btn-nb-trans-say").classList.toggle("hidden", !(it && toPl));
  highlightNeuroMark(it ? it.n : 0);
  updateTransStats();
  if (it) input.focus({ preventScroll: true });
}

function checkNeuroTrans() {
  const nb = state.neuro;
  if (nb.review) return checkNeuroReview();
  const it = nb.queue[nb.idx];
  if (!it) return;
  if (nb.checked) { nb.idx++; return showNeuroTrans(); }
  const toPl = neuroTransDir === "en-pl";
  const res = gradeAnswer($("#nb-trans-input").value, it, toPl ? "pl" : "en");
  const r = res === "empty" ? "bad" : res;
  nb.results[it.n] = r;
  markNeuroMistake(nb.board.id, it.n, r !== "ok");
  nb.checked = true;
  const mark = $(`#nb-figure .nb-mark[data-n="${it.n}"]`);
  if (mark) mark.classList.add("is-" + r);
  const answer = toPl ? it.pl : it.en[0];
  const fb = $("#nb-trans-fb");
  fb.textContent = r === "ok" ? "✓ Dobrze — " + answer : r === "typo" ? "≈ Prawie — poprawnie: " + answer : "✕ Poprawnie: " + answer;
  fb.className = "nb-point-fb " + (r === "ok" ? "ok" : r === "typo" ? "typo" : "bad");
  $("#btn-nb-trans-say").classList.remove("hidden");
  $("#btn-nb-trans-check").classList.add("hidden");
  $("#btn-nb-trans-next").classList.remove("hidden");
  updateTransStats();
}

function updateTransStats() {
  const { board, results, queue, idx, checked } = state.neuro;
  const total = board.items.length;
  const ok = board.items.filter((it) => results[it.n] === "ok").length;
  const done = board.items.filter((it) => results[it.n]).length;
  $("#nb-count").textContent = `${done} / ${total}`;
  $("#nb-score").textContent = `✓ ${ok}`;
  $("#nb-progress").style.width = Math.round((done / total) * 100) + "%";
  const sum = $("#nb-summary");
  const finished = idx >= queue.length || (idx === queue.length - 1 && checked);
  if (!finished) { sum.classList.add("hidden"); return; }
  sum.classList.remove("hidden");
  sum.textContent = ok === total
    ? `Komplet! ${ok}/${total} przetłumaczonych bezbłędnie.`
    : `Wynik: ${ok}/${total}. „Popraw błędne” zada jeszcze raz tylko pomylone.`;
  if (done === total) saveNeuroBest(board.id + ":trans", ok, total);
}

$("#btn-nb-trans-check").addEventListener("click", checkNeuroTrans);
$("#btn-nb-trans-next").addEventListener("click", checkNeuroTrans);
$("#nb-trans-input").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  checkNeuroTrans();
});
$("#btn-nb-trans-say").addEventListener("click", () => {
  const q = state.neuro.queue[state.neuro.idx];
  const it = state.neuro.review ? q && q.item : q;
  if (it) sayEn(it.en[0]);
});

// ── Powtórka błędów: struktury pomylone na dowolnej planszy, w losowej kolejności ──
function startNeuroReview() {
  const list = neuroMistakeItems();
  if (!list.length) { showToast("Nie masz zapisanych błędów — świetnie!", "ok"); return renderNeuroList(); }
  state.neuro = { board: null, mode: state.neuro.mode || "type", review: true, results: {}, answers: {}, queue: shuffled(list), idx: 0, ok: 0, checked: false, busy: false };
  $("#nb-title").textContent = "Powtórka błędów";
  $("#nb-modes").classList.add("hidden");
  $("#nb-dir").classList.add("hidden");
  $("#nb-hints-wrap").classList.add("hidden");
  $("#nb-inputs").classList.add("hidden");
  $("#nb-point").classList.add("hidden");
  $("#nb-trans").classList.remove("hidden");
  $$(".nb-type-only, .nb-point-only").forEach((el) => el.classList.add("hidden"));
  $$(".nb-trans-only").forEach((el) => el.classList.remove("hidden"));
  $("#btn-nb-retry").classList.add("hidden");
  showNeuroReview();
  showScreen("screen-neuro");
}

function showNeuroReview() {
  const nb = state.neuro;
  const q = nb.queue[nb.idx];
  const input = $("#nb-trans-input");
  nb.checked = false;
  input.value = "";
  input.disabled = !q;
  input.lang = "en";
  input.placeholder = "in English…";
  $("#nb-trans-fb").textContent = "";
  $("#nb-trans-fb").className = "nb-point-fb";
  $("#btn-nb-trans-check").classList.toggle("hidden", !q);
  $("#btn-nb-trans-next").classList.add("hidden");
  $("#btn-nb-trans-say").classList.add("hidden");
  if (q) {
    // Rysunek planszy, z której pochodzi błąd; pytamy o podświetlony numer.
    if (nb.board !== q.board) {
      nb.board = q.board;
      $("#nb-figure").innerHTML = boardSvgMarkup(q.board);
    }
    $$("#nb-figure .nb-mark").forEach((g) => g.classList.remove("is-ok", "is-bad", "is-typo"));
    highlightNeuroMark(q.item.n);
    $("#nb-trans-label").textContent = `${q.board.titlePl} · nr ${q.item.n} — po angielsku:`;
    $("#nb-trans-term").textContent = q.item.pl;
  } else {
    $("#nb-trans-label").textContent = "";
    $("#nb-trans-term").textContent = "Koniec powtórki";
    highlightNeuroMark(0);
  }
  updateReviewStats();
  if (q) input.focus({ preventScroll: true });
}

function checkNeuroReview() {
  const nb = state.neuro;
  const q = nb.queue[nb.idx];
  if (!q) return;
  if (nb.checked) { nb.idx++; return showNeuroReview(); }
  const res = gradeAnswer($("#nb-trans-input").value, q.item);
  const r = res === "empty" ? "bad" : res;
  nb.checked = true;
  if (r === "ok") nb.ok++;
  markNeuroMistake(q.board.id, q.item.n, r !== "ok"); // dobrze = znika z powtórki
  const mark = $(`#nb-figure .nb-mark[data-n="${q.item.n}"]`);
  if (mark) mark.classList.add("is-" + r);
  const fb = $("#nb-trans-fb");
  fb.textContent = r === "ok" ? "✓ Dobrze — znika z powtórki" : (r === "typo" ? "≈ Prawie — pisownia: " : "✕ Poprawnie: ") + q.item.en[0];
  fb.className = "nb-point-fb " + (r === "ok" ? "ok" : r === "typo" ? "typo" : "bad");
  $("#btn-nb-trans-say").classList.remove("hidden");
  $("#btn-nb-trans-check").classList.add("hidden");
  $("#btn-nb-trans-next").classList.remove("hidden");
  updateReviewStats();
}

function updateReviewStats() {
  const { queue, idx, ok, checked } = state.neuro;
  const done = Math.min(queue.length, idx + (checked ? 1 : 0));
  $("#nb-count").textContent = `${done} / ${queue.length}`;
  $("#nb-score").textContent = `✓ ${ok}`;
  $("#nb-progress").style.width = Math.round((done / Math.max(1, queue.length)) * 100) + "%";
  const sum = $("#nb-summary");
  if (done < queue.length) { sum.classList.add("hidden"); return; }
  const left = neuroMistakeItems().length;
  sum.classList.remove("hidden");
  sum.textContent = left
    ? `Poprawione: ${ok}/${queue.length}. Zostało ${left} do powtórki — „Od nowa” zaczyna kolejną rundę.`
    : `Wszystkie błędy poprawione — powtórka jest pusta!`;
}
$$("#nb-trans .nb-dir .nb-chip").forEach((c) => c.addEventListener("click", () => {
  if (c.dataset.dir === neuroTransDir) return;
  neuroTransDir = c.dataset.dir;
  startNeuroTrans(state.neuro.board.items);
}));

function updateMatchStats() {
  const { board, results, matched } = state.neuro;
  const total = board.items.length;
  const ok = board.items.filter((it) => results[it.n] === "ok").length;
  const done = matched ? matched.size : 0;
  $("#nb-count").textContent = `${done} / ${total}`;
  $("#nb-score").textContent = `✓ ${ok}`;
  $("#nb-progress").style.width = Math.round((done / total) * 100) + "%";
  const sum = $("#nb-summary");
  if (done < total) { sum.classList.add("hidden"); return; }
  sum.classList.remove("hidden");
  const wrong = total - ok;
  sum.textContent = wrong === 0
    ? `Komplet! Wszystkie ${total} połączone bez pomyłki.`
    : `Wszystko połączone — ${ok}/${total} za pierwszym razem. „Popraw błędne” powtórzy ${wrong} pomylone.`;
  saveNeuroBest(board.id + ":match", ok, total);
}

$("#btn-nb-quit").addEventListener("click", () => { showScreen("screen-library"); renderNeuroList(); });

// ════════════════════════════════════════════════════════════════════════════
//  PRZEDMIOTY — wybór modułu (Neuro EN, Statystyka); po wejściu w zakładkę zawsze lista modułów
// ════════════════════════════════════════════════════════════════════════════
// „Intro to psychology” (psych) ma sekcje zajęć: Zajęcia 1 = Neuro EN, Zajęcia 2 = Sensation & perception.
const SUBJECTS = {
  psych: "Intro to psychology", stats: "Statystyka",
  neuro: "Zajęcia 1: Neuro EN", percep: "Zajęcia 2: Sensation & perception",
};
const SUBJ_PARENT = { neuro: "psych", percep: "psych" };
function showSubject(id) {
  if (id && id !== "psych" && !coursesReady) {
    loadCourses().then(() => showSubject(id), () => showToast("Nie udało się wczytać kursu — sprawdź internet i spróbuj ponownie.", "err"));
    return;
  }
  curSubject = id;
  scheduleSync();
  $("#subj-home").classList.toggle("hidden", !!id);
  $("#subj-bar").classList.toggle("hidden", !id);
  $("#psych-home").classList.toggle("hidden", id !== "psych");
  $("#tab-neuro").classList.toggle("hidden", id !== "neuro");
  $("#tab-percep").classList.toggle("hidden", id !== "percep");
  $("#tab-stats").classList.toggle("hidden", id !== "stats");
  $("#subj-title").textContent = id ? SUBJECTS[id] : "";
  $("#btn-subj-back").textContent = SUBJ_PARENT[id] ? "← " + SUBJECTS[SUBJ_PARENT[id]] : "← Kursy";
  if (id === "neuro") showNeuroView(neuroView);
  else if (id === "percep") showPercepView(percepView);
  else if (id === "stats") showStatsView(statsView);
}
$$(".subj-card").forEach((c) => c.addEventListener("click", () => showSubject(c.dataset.subj)));
$("#btn-subj-back").addEventListener("click", () => showSubject(SUBJ_PARENT[curSubject] || null));

// ── Zajęcia 2: Sensation & perception (percep.js) ────────────────────────────
let percepView = "cards";
function showPercepView(view) {
  percepView = view;
  $$(".percep-view").forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
  for (const v of Object.keys(PERCEP_SLUGS)) $("#percep-" + v).classList.toggle("hidden", v !== view);
  if (view === "cards") renderPercepDecks();
  else if (view === "tasks") renderPercepTasks();
  else if (view === "fill") renderFillList();
  else renderPercepLabs();
  scheduleSync();
}
$$(".percep-view").forEach((b) => b.addEventListener("click", () => showPercepView(b.dataset.view)));

function renderPercepDecks() {
  const ul = $("#percep-decks");
  ul.innerHTML = "";
  PERCEP_DECKS.forEach((d) => {
    const li = document.createElement("li");
    li.appendChild(libCard({
      kind: "cards", icon: ico("cards"), name: d.title,
      sub: `${d.sub} · ${d.cards.length} ${plural(d.cards.length, "fiszka", "fiszki", "fiszek")}`,
      onOpen: () => {
        state.material = {
          id: null, type: "flashcards", name: "Sensation & perception · " + d.title,
          items: d.cards.map((c) => ({ front: c.front, back: c.back, explanation: c.note })),
        };
        renderReady();
        showScreen("screen-ready");
      },
    }));
    ul.appendChild(li);
  });
}

// Ćwiczenia na silniku zadań statystyki (startStats): wybór + wyjaśnienie każdej odpowiedzi.
function renderPercepTasks() {
  const ul = $("#percep-list");
  ul.innerHTML = "";
  const best = readLocal(STATS_BEST_KEY);
  const rec = (id) => (best[id + ":2"] ? ` · najlepiej ${best[id + ":2"].ok}/${best[id + ":2"].total} za 1. razem` : "");
  const add = (o) => { const li = document.createElement("li"); li.appendChild(libCard(o)); ul.appendChild(li); };
  const opt = { lv: 2, plain: true, againLabel: "Jeszcze raz (inne pytania)", retryNote: "za chwilę dostaniesz podobne pytanie." };
  const missed = Object.keys(readLocal(STATS_MISTAKES_KEY)).map(percepGenById).filter(Boolean);
  if (missed.length) {
    add({ kind: "folder", icon: ico("refresh"), name: "Powtórka błędów",
      sub: `${missed.length} ${plural(missed.length, "rodzaj", "rodzaje", "rodzajów")} ćwiczeń z błędem — z innymi pytaniami`,
      onOpen: () => startStats("p-review", "Powtórka błędów", missed, opt) });
  }
  add({ kind: "folder", icon: ico("star"), name: "Sprawdzian mieszany",
    sub: `${PERCEP_MIX_SIZE} ćwiczeń ze wszystkich zagadnień` + rec("p-mix"),
    onOpen: () => startStats("p-mix", "Sprawdzian mieszany", percepMixGens(), { ...opt, regen: percepMixGens }) });
  PERCEP_TOPICS.forEach((t) => add({
    kind: "file", icon: escapeHtml(t.icon), name: t.title,
    sub: `${t.sub} · ${t.gens.length} ${plural(t.gens.length, "ćwiczenie", "ćwiczenia", "ćwiczeń")}` + rec(t.id),
    onOpen: () => startStats(t.id, t.title, t.gens, opt),
  }));
}

function renderPercepLabs() {
  const ul = $("#percep-labs");
  ul.innerHTML = "";
  PERCEP_LABS.forEach((l) => {
    const li = document.createElement("li");
    li.appendChild(libCard({ kind: "file", icon: escapeHtml(l.icon), name: l.title, sub: l.sub, onOpen: () => openLab(l) }));
    ul.appendChild(li);
  });
}

// ════════════════════════════════════════════════════════════════════════════
//  STATYSTYKA — zadania z losowanymi danymi (stats.js); dobrze rozwiązane znikają
// ════════════════════════════════════════════════════════════════════════════
// Tylko lokalnie: najlepsze wyniki „za pierwszym razem" i typy zadań z błędami.
const STATS_BEST_KEY = "jl_stats_best";         // { topicId | "exam": { ok, total } }
const STATS_MISTAKES_KEY = "jl_stats_mistakes"; // { genId: liczba pomyłek }
function readLocal(key) {
  try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (_) { return {}; }
}
function writeLocal(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) { /* tryb prywatny */ }
}
function markStatsMistake(genId, wrong) {
  const all = readLocal(STATS_MISTAKES_KEY);
  if (wrong) all[genId] = (all[genId] || 0) + 1;
  else if (genId in all) delete all[genId];
  else return;
  writeLocal(STATS_MISTAKES_KEY, all);
}
function plTask(n) { return plural(n, "zadanie", "zadania", "zadań"); }

// ── Widok Laboratorium / Zadania + poziom ────────────────────────────────────
const STATS_LEVEL_KEY = "jl_stats_level";
let statsView = "lab";
let statsLevel = 2;
try { statsLevel = Number(localStorage.getItem(STATS_LEVEL_KEY)) || 2; } catch (_) { /* tryb prywatny */ }
function showStatsView(view) {
  statsView = view;
  $$(".stats-view").forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
  $("#stats-lab-view").classList.toggle("hidden", view !== "lab");
  $("#stats-tasks-view").classList.toggle("hidden", view !== "tasks");
  $("#stats-sense-view").classList.toggle("hidden", view !== "sense");
  if (view === "lab") renderStatsLabs(); else if (view === "sense") renderSenseList(); else renderStatsList();
  scheduleSync();
}
$$(".stats-view").forEach((b) => b.addEventListener("click", () => showStatsView(b.dataset.view)));
function renderStatsLevel() {
  $$("#st-level .nb-chip").forEach((c) => c.classList.toggle("is-sel", Number(c.dataset.lv) === statsLevel));
  $("#st-level-desc").textContent = STAT_LEVELS[statsLevel].desc;
}
$$("#st-level .nb-chip").forEach((c) => c.addEventListener("click", () => {
  statsLevel = Number(c.dataset.lv);
  setStatsLevel(statsLevel);
  try { localStorage.setItem(STATS_LEVEL_KEY, String(statsLevel)); } catch (_) { /* tryb prywatny */ }
  renderStatsList();
}));

function renderStatsLabs() {
  const ul = $("#stats-labs");
  ul.innerHTML = "";
  STAT_LABS.forEach((l) => {
    const li = document.createElement("li");
    li.appendChild(libCard({ kind: "file", icon: l.icon, name: l.title, sub: l.sub, onOpen: () => openLab(l) }));
    ul.appendChild(li);
  });
}
function openLab(lab) {
  state.labId = lab.id;
  $("#lab-title").textContent = lab.title;
  const body = $("#lab-body");
  body.innerHTML = "";
  lab.mount(body);
  showScreen("screen-lab");
}
$("#btn-lab-quit").addEventListener("click", () => { $("#lab-body").innerHTML = ""; showScreen("screen-library"); });

function renderStatsList() {
  renderStatsLevel();
  const ul = $("#stats-list");
  ul.innerHTML = "";
  const best = readLocal(STATS_BEST_KEY);
  const key = (id) => id + ":" + statsLevel;
  const rec = (id) => (best[key(id)] ? ` · najlepiej ${best[key(id)].ok}/${best[key(id)].total} za 1. razem` : "");
  const add = (o) => { const li = document.createElement("li"); li.appendChild(libCard(o)); ul.appendChild(li); };
  const missed = Object.keys(readLocal(STATS_MISTAKES_KEY)).map(genById).filter(Boolean);
  if (missed.length) {
    add({ kind: "folder", icon: ico("refresh"), name: "Powtórka błędów",
      sub: `${missed.length} ${plural(missed.length, "typ", "typy", "typów")} zadań, w których był błąd — z nowymi liczbami`,
      onOpen: () => startStats("review", "Powtórka błędów", missed) });
  }
  add({ kind: "folder", icon: ico("star"), name: "Test mieszany",
    sub: `${STAT_EXAM_SIZE} losowych zadań ze wszystkich tematów` + rec("exam"),
    onOpen: () => startStats("exam", "Test mieszany", examGens()) });
  STAT_TOPICS.forEach((t) => add({
    kind: "file", icon: t.icon, name: t.title,
    sub: `${t.sub} · ${t.gens.length} ${plTask(t.gens.length)}` + rec(t.id),
    onOpen: () => startStats(t.id, t.title, t.gens),
  }));
}

// ── Ćwiczenia (stats-sense.js): „czy ten wynik jest w ogóle realny?” ─────────
// Ten sam silnik co Zadania, ale bez poziomów (zawsze podpowiedź na życzenie).
function renderSenseList() {
  const ul = $("#stats-sense");
  ul.innerHTML = "";
  const best = readLocal(STATS_BEST_KEY);
  const rec = (id) => (best[id + ":2"] ? ` · najlepiej ${best[id + ":2"].ok}/${best[id + ":2"].total} za 1. razem` : "");
  const add = (o) => { const li = document.createElement("li"); li.appendChild(libCard(o)); ul.appendChild(li); };
  const opt = { lv: 2, plain: true };
  const missed = Object.keys(readLocal(STATS_MISTAKES_KEY)).map(senseGenById).filter(Boolean);
  if (missed.length) {
    add({ kind: "folder", icon: ico("refresh"), name: "Powtórka błędów",
      sub: `${missed.length} ${plural(missed.length, "ćwiczenie", "ćwiczenia", "ćwiczeń")} z błędem — z nowymi liczbami`,
      onOpen: () => startStats("c-review", "Powtórka błędów", missed, opt) });
  }
  add({ kind: "folder", icon: ico("star"), name: "Sprawdzian mieszany",
    sub: `${SENSE_MIX_SIZE} losowych ćwiczeń ze wszystkich zagadnień` + rec("c-mix"),
    onOpen: () => startStats("c-mix", "Sprawdzian mieszany", senseMixGens(), { ...opt, regen: senseMixGens }) });
  SENSE_TOPICS.forEach((t) => add({
    kind: "file", icon: escapeHtml(t.icon), name: t.title,
    sub: `${t.sub} · ${t.gens.length} ${plural(t.gens.length, "ćwiczenie", "ćwiczenia", "ćwiczeń")}` + rec(t.id),
    onOpen: () => startStats(t.id, t.title, t.gens, opt),
  }));
}

/** opt: lv — poziom (domyślnie wybrany w Zadaniach), plain — tytuł bez poziomu, regen — nowe generatory dla „Jeszcze raz”. */
function startStats(id, title, gens, opt = {}) {
  const used = new Set(); // pytania z banku już zadane w tej sesji
  const lv = opt.lv || statsLevel;
  state.stats = {
    id, title, gens, used, lv, regen: opt.regen || (id === "exam" ? examGens : null), opt,
    total: gens.length, done: 0, firstOk: 0, missed: new Map(),
    queue: gens.map((gen) => ({ gen, inst: gen.make(used), tries: 0 })),
    phase: "answer", sel: null, hinted: false,
  };
  $("#st-title").textContent = title + (opt.plain ? "" : " · " + STAT_LEVELS[lv].name);
  showScreen("screen-stats");
  showStatsTask();
}

function statInput(i) { return $(`#st-fields .st-field[data-i="${i}"] input`); }

function showStatsTask() {
  const s = state.stats;
  updateStatsBar();
  if (!s.queue.length) return finishStats();
  const item = s.queue[0], t = item.inst;
  Object.assign(s, { phase: "answer", sel: null, hinted: false });
  $("#st-card").classList.remove("hidden");
  $("#st-end").classList.add("hidden");
  $("#st-kind").textContent = item.gen.title + (item.tries ? " · nowe liczby" : "");
  $("#st-q").innerHTML = t.q;
  $("#st-fig").innerHTML = t.fig || "";
  $("#st-fig").classList.toggle("hidden", !t.fig);

  const fields = $("#st-fields");
  fields.innerHTML = "";
  (t.fields || []).forEach((f, i) => {
    const row = document.createElement("label");
    row.className = "st-field";
    row.dataset.i = String(i);
    row.innerHTML = `<span class="st-field-label">${f.label}</span>` +
      `<input class="text-input st-input" type="text" inputmode="decimal" autocomplete="off" autocorrect="off" spellcheck="false" />` +
      `<span class="st-fix"></span>`;
    row.querySelector("input").addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      const next = statInput(i + 1);
      if (next && state.stats.phase === "answer" && !next.value) next.focus();
      else if (state.stats.phase === "answer") checkStats();
      else nextStats();
    });
    fields.appendChild(row);
  });

  const box = $("#st-choices");
  box.innerHTML = "";
  (t.choices || []).forEach((html, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "answer";
    b.innerHTML = `<span class="answer-key">${i + 1}</span><span>${html}</span>`;
    b.addEventListener("click", () => pickStatsChoice(i));
    box.appendChild(b);
  });

  $("#st-card").classList.toggle("choices-first", !!(t.fields && t.choices));
  // Start: podpowiedź widać od razu (nie odbiera punktu); Ekspert: bez podpowiedzi.
  $("#st-hint").innerHTML = `💡 ${t.hint}`;
  $("#st-hint").classList.toggle("hidden", s.lv !== 1);
  $("#st-fb").classList.add("hidden");
  $("#btn-st-hint").disabled = false;
  ["#btn-st-hint", "#btn-st-giveup", "#btn-st-check"].forEach((sel) => $(sel).classList.remove("hidden"));
  $("#btn-st-hint").classList.toggle("hidden", s.lv !== 2);
  $("#btn-st-check").classList.toggle("hidden", !t.fields);
  $("#btn-st-next").classList.add("hidden");
  window.scrollTo({ top: 0 });
  if (t.fields && matchMedia("(hover: hover)").matches) statInput(0).focus({ preventScroll: true });
}

/** Wybór odpowiedzi: przy samym wyborze od razu sprawdzamy, przy wyborze + polach czekamy na „Sprawdź". */
function pickStatsChoice(i) {
  const s = state.stats;
  if (s.phase !== "answer") return;
  s.sel = i;
  $$("#st-choices .answer").forEach((b, k) => b.classList.toggle("selected", k === i));
  if (!s.queue[0].inst.fields) checkStats();
}

function checkStats(giveUp = false) {
  const s = state.stats;
  if (s.phase !== "answer") return;
  const item = s.queue[0], t = item.inst;
  const vals = (t.fields || []).map((_, i) => parseNum(statInput(i).value));
  if (!giveUp) {
    if (t.choices && s.sel == null) return showToast("Wybierz odpowiedź.");
    if (vals.some((v) => Number.isNaN(v))) return showToast("Wpisz liczbę w każde pole (przecinek albo kropka).");
  }
  let allOk = true;
  const notes = [];
  (t.fields || []).forEach((f, i) => {
    const ok = !giveUp && numClose(vals[i], f.ans, f.d);
    const row = $(`#st-fields .st-field[data-i="${i}"]`);
    row.classList.add(ok ? "is-ok" : "is-bad");
    row.querySelector("input").readOnly = true;
    row.querySelector(".st-fix").textContent = ok ? "" : "= " + fmt(f.ans, f.d);
    if (ok) return;
    allOk = false;
    const trap = !giveUp && (f.traps || []).find(([v]) => numClose(vals[i], v, f.d));
    if (trap) notes.push(trap[1]);
  });
  if (t.choices) {
    if (giveUp || s.sel !== t.correct) allOk = false;
    $$("#st-choices .answer").forEach((b, k) => {
      b.disabled = true;
      b.classList.toggle("correct", k === t.correct);
      b.classList.toggle("wrong", k === s.sel && k !== t.correct);
    });
  }
  s.phase = "feedback";

  s.queue.shift();
  if (allOk) {
    s.done++;
    if (!item.tries && !s.hinted) { s.firstOk++; markStatsMistake(item.gen.id, false); }
  } else {
    s.missed.set(item.gen.id, item.gen.title);
    markStatsMistake(item.gen.id, true);
    // Wraca z nowymi liczbami: za 3 zadania, a przy kolejnej pomyłce na koniec kolejki
    // (żeby kilka trudnych zadań nie blokowało reszty).
    const pos = item.tries ? s.queue.length : Math.min(3, s.queue.length);
    s.queue.splice(pos, 0, { gen: item.gen, inst: item.gen.make(s.used), tries: item.tries + 1 });
  }

  // Ćwiczenia: wyjaśnienie wybranej odpowiedzi (dlaczego dobra / zła) + poprawnej.
  let expl = "";
  if (t.explain && t.choices) {
    const quote = (i) => `<span class="st-ans-q">„${t.choices[i]}”</span>`;
    if (s.sel != null && !giveUp) {
      expl += `<div class="st-expl ${s.sel === t.correct ? "is-ok" : "is-bad"}"><p class="st-expl-h">${s.sel === t.correct ? "Dlaczego to dobra odpowiedź" : "Dlaczego Twoja odpowiedź jest zła"}</p>` +
        `<p>${quote(s.sel)}</p><p>${t.explain[s.sel]}</p></div>`;
    }
    if (s.sel !== t.correct || giveUp) {
      expl += `<div class="st-expl is-ok"><p class="st-expl-h">Poprawna odpowiedź</p><p>${quote(t.correct)}</p><p>${t.explain[t.correct]}</p></div>`;
    }
  }
  const fb = $("#st-fb");
  fb.className = "st-fb " + (allOk ? "is-ok" : "is-bad");
  fb.innerHTML = allOk
    ? `<p class="st-verdict">✓ Dobrze!${s.hinted ? " (z podpowiedzią)" : ""}</p>${expl}<details class="st-details"><summary>Pokaż rozwiązanie</summary><div class="st-why">${t.why}</div></details>`
    : `<p class="st-verdict">${giveUp ? "Rozwiązanie" : "✗ Nie tym razem"} — ${s.opt.retryNote || "to zadanie wróci z nowymi liczbami."}</p>` +
      notes.map((n) => `<p class="st-note">💡 ${n}</p>`).join("") + expl + `<div class="st-why">${t.why}</div>`;
  ["#btn-st-hint", "#btn-st-giveup", "#btn-st-check"].forEach((sel) => $(sel).classList.add("hidden"));
  $("#st-hint").classList.add("hidden");
  $("#btn-st-next").classList.remove("hidden");
  $("#btn-st-next").textContent = s.queue.length ? "Dalej" : "Zakończ";
  updateStatsBar();
  if (!allOk) fb.scrollIntoView({ block: "nearest", behavior: "smooth" });
  $("#btn-st-next").focus({ preventScroll: true });
}

function nextStats() {
  if (state.stats.phase !== "feedback") return;
  showStatsTask();
}

function updateStatsBar() {
  const s = state.stats;
  const left = s.queue.length;
  $("#st-count").textContent = `Zostało ${left}`;
  $("#st-score").textContent = `✓ ${s.firstOk}`;
  $("#st-progress").style.width = Math.round((s.done / (s.done + left || 1)) * 100) + "%";
}

function finishStats() {
  const s = state.stats;
  $("#st-card").classList.add("hidden");
  ["#btn-st-hint", "#btn-st-giveup", "#btn-st-check", "#btn-st-next"].forEach((sel) => $(sel).classList.add("hidden"));
  $("#st-kind").textContent = "";
  if (!s.id.endsWith("review")) {
    const best = readLocal(STATS_BEST_KEY), key = s.id + ":" + s.lv;
    if (!best[key] || best[key].ok < s.firstOk) { best[key] = { ok: s.firstOk, total: s.total }; writeLocal(STATS_BEST_KEY, best); }
  }
  const end = $("#st-end");
  end.classList.remove("hidden");
  const missed = [...s.missed.values()];
  end.innerHTML =
    `<p class="st-end-big">${s.firstOk === s.total ? "Komplet! 🎉" : "Wszystkie zadania rozwiązane"}</p>` +
    `<p>Za pierwszym razem: <b>${s.firstOk} / ${s.total}</b></p>` +
    (missed.length ? `<p class="st-end-miss">Warto powtórzyć: ${missed.map(escapeHtml).join(", ")}</p>` : "") +
    `<div class="session-controls st-end-actions"><button id="btn-st-again" class="btn btn-primary" type="button">${s.opt.againLabel || "Jeszcze raz (nowe liczby)"}</button></div>`;
  $("#btn-st-again").addEventListener("click", () => startStats(s.id, s.title, s.regen ? s.regen() : s.gens, s.opt));
}

$("#btn-st-check").addEventListener("click", () => checkStats());
$("#btn-st-giveup").addEventListener("click", () => checkStats(true));
$("#btn-st-next").addEventListener("click", nextStats);
$("#btn-st-hint").addEventListener("click", () => {
  const s = state.stats;
  if (s.phase !== "answer") return;
  s.hinted = true;
  $("#st-hint").innerHTML = `💡 ${s.queue[0].inst.hint}`;
  $("#st-hint").classList.remove("hidden");
  $("#btn-st-hint").disabled = true;
});
$("#btn-st-quit").addEventListener("click", () => {
  showScreen("screen-library");
  if (curSubject === "percep") showPercepView(percepView); else showStatsView(statsView);
});
document.addEventListener("keydown", (e) => {
  if ($(".screen.is-active")?.id !== "screen-stats" || !state.stats || e.target.closest("input, textarea, select")) return;
  const s = state.stats;
  if (e.key === "Enter" && s.phase === "feedback") { e.preventDefault(); nextStats(); }
  else if (e.key === "Enter" && s.phase === "answer" && s.queue[0] && s.queue[0].inst.fields) { e.preventDefault(); checkStats(); }
  else if (/^[1-6]$/.test(e.key) && s.phase === "answer") {
    const i = Number(e.key) - 1;
    if (i < $$("#st-choices .answer").length) { e.preventDefault(); pickStatsChoice(i); }
  }
});

// ── Modal (ogólny) + przenoszenie materiałów do/z folderów ───────────────────
let _modalDismiss = null; // wywoływane przy każdym zamknięciu (Escape/overlay/Zamknij)

function openModal(title, buildBody, { hideClose = false, cls = "" } = {}) {
  $("#modal-box").className = "modal" + (cls ? " " + cls : "");
  $("#modal-title").textContent = title;
  const body = $("#modal-body");
  body.innerHTML = "";
  buildBody(body);
  $("#modal-close").classList.toggle("hidden", hideClose);
  $("#modal-overlay").classList.remove("hidden");
  scheduleSync();
}
function closeModal() {
  $("#modal-overlay").classList.add("hidden");
  scheduleSync();
  const d = _modalDismiss;
  _modalDismiss = null;
  if (d) d();
}

/**
 * Potwierdzenie w modalu (zamiennik natywnego confirm()).
 * @returns {Promise<boolean>} true = potwierdzono, false = anulowano/zamknięto.
 */
function modalConfirm(title, text, { danger = false, okLabel = "Potwierdź", cancelLabel = "Anuluj" } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (v) => { if (!settled) { settled = true; resolve(v); } };
    _modalDismiss = () => settle(false);
    openModal(title, (body) => {
      const pEl = document.createElement("p");
      pEl.className = "modal-sub";
      pEl.textContent = text;
      body.appendChild(pEl);
      const row = document.createElement("div");
      row.className = "modal-btn-row";
      const cancel = document.createElement("button");
      cancel.type = "button"; cancel.className = "btn btn-ghost"; cancel.textContent = cancelLabel;
      cancel.addEventListener("click", () => closeModal());
      const ok = document.createElement("button");
      ok.type = "button"; ok.className = "btn " + (danger ? "btn-danger" : "btn-primary"); ok.textContent = okLabel;
      ok.addEventListener("click", () => { settle(true); _modalDismiss = null; closeModal(); });
      row.appendChild(cancel); row.appendChild(ok);
      body.appendChild(row);
      setTimeout(() => ok.focus(), 30);
    }, { hideClose: true });
  });
}

/**
 * Pole tekstowe w modalu (zamiennik natywnego prompt()).
 * @returns {Promise<string|null>} wpisany tekst albo null przy anulowaniu.
 */
function modalPrompt(title, label, { placeholder = "", value = "", okLabel = "OK" } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (v) => { if (!settled) { settled = true; resolve(v); } };
    _modalDismiss = () => settle(null);
    openModal(title, (body) => {
      const lab = document.createElement("label");
      lab.className = "field";
      const span = document.createElement("span");
      span.textContent = label;
      const input = document.createElement("input");
      input.type = "text"; input.className = "text-input";
      input.placeholder = placeholder; input.value = value;
      input.maxLength = 120;
      lab.appendChild(span); lab.appendChild(input);
      body.appendChild(lab);
      const row = document.createElement("div");
      row.className = "modal-btn-row";
      const cancel = document.createElement("button");
      cancel.type = "button"; cancel.className = "btn btn-ghost"; cancel.textContent = "Anuluj";
      cancel.addEventListener("click", () => closeModal());
      const ok = document.createElement("button");
      ok.type = "button"; ok.className = "btn btn-primary"; ok.textContent = okLabel;
      const submit = () => { settle(input.value.trim()); _modalDismiss = null; closeModal(); };
      ok.addEventListener("click", submit);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
      row.appendChild(cancel); row.appendChild(ok);
      body.appendChild(row);
      setTimeout(() => input.focus(), 30);
    }, { hideClose: true });
  });
}
$("#modal-close").addEventListener("click", closeModal);
$("#modal-overlay").addEventListener("click", (e) => { if (e.target === $("#modal-overlay")) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal-overlay").classList.contains("hidden")) closeModal(); });

/** Drzewo folderów danej kategorii: korzeń sekcji + podfoldery (z wcięciem). */
function categoryFolderTree(catKey) {
  const root = getCategoryFolder(catKey);
  if (!root) return [];
  const cat = categoryByKey(catKey);
  const out = [{ id: root.id, name: cat.name, depth: 0, isRoot: true }];
  const walk = (pid, depth) => {
    state.my.folders
      .filter((f) => (f.parent_id || null) === pid && !isCategoryRootFolder(f))
      .sort((a, b) => a.name.localeCompare(b.name, "pl"))
      .forEach((f) => { out.push({ id: f.id, name: f.name, depth }); walk(f.id, depth + 1); });
  };
  walk(root.id, 1);
  return out;
}

function openMovePicker(m) {
  const cat = categoryByType(m.type);
  if (!cat) return setLibStatus("Nie można ustalić sekcji materiału.", "err");
  const root = getCategoryFolder(cat.key);
  const rootId = root ? root.id : null;
  const cur = m.folder_id || rootId;            // legacy null traktujemy jak „góra sekcji”
  const inSubfolder = cur !== rootId;
  const tree = categoryFolderTree(cat.key);

  openModal("Przenieś materiał", (body) => {
    const info = document.createElement("p");
    info.className = "modal-sub";
    info.textContent = `„${m.title}” — wybierz folder w sekcji ${cat.name}.`;
    body.appendChild(info);

    tree.forEach((node) => {
      const isCurrent = node.id === cur;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "move-target" + (isCurrent ? " is-current" : "");
      b.style.paddingLeft = 12 + node.depth * 18 + "px";
      let label;
      if (node.isRoot) label = inSubfolder ? `↩ Usuń z folderu (góra sekcji)` : `${cat.name} (góra sekcji)`;
      else label = node.name;
      b.innerHTML =
        `<span class="move-ico">${ico(node.isRoot ? "library" : "folder")}</span>` +
        `<span class="move-name">${escapeHtml(label)}</span>` +
        (isCurrent ? `<span class="move-here">tutaj</span>` : "");
      if (!isCurrent) b.addEventListener("click", () => doMove(m, node.id));
      body.appendChild(b);
    });

    const nf = document.createElement("button");
    nf.type = "button";
    nf.className = "move-newfolder";
    nf.textContent = "+ Nowy folder tutaj";
    nf.addEventListener("click", async () => {
      const name = await modalPrompt("Nowy folder", "Nazwa folderu", { placeholder: "np. Kolokwium 2", okLabel: "Utwórz" });
      if (!name) return;
      try {
        const created = await DB.createFolder(name, rootId);
        state.my._dirty = true;
        if (created) await doMove(m, created.id);
      } catch (e) { setLibStatus(e.message, "err"); }
    });
    body.appendChild(nf);
  });
}

async function doMove(m, folderId) {
  try {
    await DB.moveMaterial(m.id, folderId);
    closeModal();
    state.my._dirty = true;
    await loadMy();
    setLibStatus(`Przeniesiono „${m.title}”.`, "ok");
  } catch (e) { setLibStatus(e.message, "err"); }
}

$("#btn-new-folder").addEventListener("click", async () => {
  if (!state.my.category) return setLibStatus("Najpierw wybierz zakładkę: Fiszki albo Testy.", "err");
  const name = await modalPrompt("Nowy folder", "Nazwa folderu", { placeholder: "np. Wykład 3", okLabel: "Utwórz" });
  if (!name) return;
  try { await DB.createFolder(name, curFolderId()); state.my._dirty = true; loadMy(); }
  catch (e) { setLibStatus(e.message, "err"); }
});
$("#my-search").addEventListener("input", (e) => {
  state.my.query = e.target.value.trim().toLowerCase();
  renderMy(state.my.lastFolders, state.my.lastMaterials);
});
$("#my-sort").addEventListener("change", (e) => {
  state.my.sort = e.target.value;
  renderMy(state.my.lastFolders, state.my.lastMaterials);
});
$("#pub-search").addEventListener("input", (e) => {
  state.pub.query = e.target.value.trim().toLowerCase();
  renderPublic(state.pub.items);
});

$("#audio-search").addEventListener("input", (e) => {
  state.audio.query = e.target.value.trim().toLowerCase();
  renderAudio(state.audio.items);
});

$("#btn-new-public").addEventListener("click", () => editMaterial(null, { isPublic: true, subject: state.pub.folder || "" }));
$("#btn-fab").addEventListener("click", () => {
  const cat = categoryByKey(state.my.category);
  openModal("Dodaj", (body) => {
    const opt = (icon, label, sub, btn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "move-target fab-opt";
      b.innerHTML = `<span class="move-ico">${ico(icon)}</span><span class="move-name">${escapeHtml(label)}<small>${escapeHtml(sub)}</small></span>`;
      b.addEventListener("click", () => { closeModal(); $(btn).click(); });
      body.appendChild(b);
    };
    opt("plus", cat && cat.key === "test" ? "Nowy test" : "Nowe fiszki", "wklejasz tekst albo piszesz od zera", "#btn-new-material");
    opt("folder", "Nowy folder", "w bieżącym folderze", "#btn-new-folder");
  });
});
$("#btn-new-material").addEventListener("click", () => {
  if (!state.my.category) return setLibStatus("Najpierw wybierz zakładkę: Fiszki albo Testy.", "err");
  editMaterial(null);
});

// ════════════════════════════════════════════════════════════════════════════
//  EDYTOR
// ════════════════════════════════════════════════════════════════════════════
const setEdStatus = makeStatus("#ed-status");

function populateFolderSelect(catKey, selectedId) {
  const sel = $("#ed-folder");
  sel.innerHTML = "";
  const tree = categoryFolderTree(catKey);
  if (!tree.length) {
    const o = document.createElement("option");
    o.value = ""; o.textContent = "(góra sekcji)";
    sel.appendChild(o);
    return;
  }
  tree.forEach((node) => {
    const o = document.createElement("option");
    o.value = node.id;
    const indent = node.depth > 0 ? "\u00A0\u00A0".repeat(node.depth) + "↳ " : "";
    o.textContent = indent + (node.isRoot ? node.name + " (góra sekcji)" : node.name);
    if (node.id === selectedId) o.selected = true;
    sel.appendChild(o);
  });
}

let editorDirty = false;
function markEditorDirty() { editorDirty = true; }
["#ed-title", "#ed-content"].forEach((sel) => $(sel).addEventListener("input", markEditorDirty));
["#ed-type", "#ed-folder", "#ed-pub-section"].forEach((sel) => $(sel).addEventListener("change", markEditorDirty));

// Ostrzeżenie przeglądarki przy zamykaniu karty z niezapisanym materiałem.
window.addEventListener("beforeunload", (e) => {
  const editorActive = $(".screen.is-active") && $(".screen.is-active").id === "screen-editor";
  if (editorActive && editorDirty) { e.preventDefault(); e.returnValue = ""; }
});

/** opts.isPublic = materiał „Od autora” (admin): bez folderu i bez sekcji Fiszki/Testy. */
async function editMaterial(id, opts = {}) {
  const isPublic = !!opts.isPublic;
  const cat = isPublic ? null : categoryByKey(state.my.category);
  state.editing = { id: id, folderId: isPublic ? null : curFolderId(), categoryKey: isPublic ? null : state.my.category, isPublic,
    fromMine: isPublic && document.body.dataset.tab === "mine" };
  editorDirty = false;
  setEdStatus("");
  $("#ed-folder-field").classList.toggle("hidden", isPublic);
  $("#ed-public-note").classList.toggle("hidden", !isPublic);
  $("#ed-pub-section-field").classList.toggle("hidden", !isPublic);
  $("#ed-subject-field").classList.toggle("hidden", !isPublic);
  if (isPublic) {
    const sel = $("#ed-pub-section");
    sel.innerHTML = PUB_SECTIONS.map((x) => `<option value="${x.key}">${escapeHtml(x.name)}</option>`).join("");
    sel.value = state.pub.section;
    state.editing.tags = null;
    // Podpowiedzi: własne foldery pierwszego poziomu (Fiszki i Testy) + przedmioty już użyte u autora.
    const names = new Map();
    LIB_CATEGORIES.forEach((c) => { const r = getCategoryFolder(c.key); if (r) state.my.folders.filter((f) => f.parent_id === r.id).forEach((f) => names.set(normName(f.name), f.name)); });
    (state.pub.items || []).forEach((m) => { const sj = pubSubjectOf(m); if (sj) names.set(normName(sj), sj); });
    _authorFolders.forEach((r) => names.set(normName(r.name), r.name));
    $("#ed-subject-list").innerHTML = [...names.values()].sort((a, b) => a.localeCompare(b, "pl")).map((n) => `<option value="${escapeHtml(n)}"></option>`).join("");
    $("#ed-subject").value = opts.subject || "";
  }
  if (id && isPublic) {
    $("#editor-title").textContent = "Edytuj materiał · Od autora";
    try {
      const m = await DB.getMaterial(id);
      if (!m) return setLibStatus("Nie znaleziono materiału.", "err");
      $("#ed-title").value = m.title;
      $("#ed-type").value = m.type;
      $("#ed-content").value = m.content;
      state.editing.tags = m.tags || null;
      $("#ed-pub-section").value = pubSectionOf(m);
      $("#ed-subject").value = pubSubjectOf(m);
    } catch (e) { return setLibStatus(e.message, "err"); }
  } else if (isPublic) {
    $("#editor-title").textContent = "Nowy materiał · Od autora";
    $("#ed-title").value = "";
    $("#ed-type").value = "auto";
    $("#ed-content").value = "";
  } else if (id) {
    $("#editor-title").textContent = "Edytuj materiał";
    try {
      const m = await DB.getMaterial(id);
      if (!m) return setLibStatus("Nie znaleziono materiału.", "err");
      $("#ed-title").value = m.title;
      $("#ed-type").value = m.type;
      $("#ed-content").value = m.content;
      const catKey = (categoryByType(m.type) || cat || {}).key || state.my.category;
      state.editing.categoryKey = catKey;
      const rootId = (getCategoryFolder(catKey) || {}).id || null;
      populateFolderSelect(catKey, m.folder_id || rootId);
    } catch (e) { return setLibStatus(e.message, "err"); }
  } else {
    $("#editor-title").textContent = cat ? `Nowy materiał — ${cat.name}` : "Nowy materiał";
    $("#ed-title").value = "";
    $("#ed-type").value = cat ? cat.type : "auto";
    $("#ed-content").value = "";
    populateFolderSelect(state.my.category, curFolderId());
  }
  edOpenMode();
  showScreen("screen-editor");
}

async function saveMaterial() {
  const title = $("#ed-title").value.trim();
  const content = $("#ed-content").value;
  let type = $("#ed-type").value;
  const isPublic = !!(state.editing && state.editing.isPublic);
  const folderId = isPublic ? null : $("#ed-folder").value || null;
  const cat = state.editing && !isPublic ? categoryByKey(state.editing.categoryKey) : null;
  if (!title) return setEdStatus("Podaj tytuł.", "err");
  if (!content.trim()) return setEdStatus(edMode === "form" ? "Dodaj przynajmniej jedną pozycję." : "Treść jest pusta.", "err");
  // Blob liczy prawdziwe bajty UTF-8 (content.length liczy znaki UTF-16 — polskie
  // znaki i emoji zajmują więcej bajtów niż znaków).
  if (new Blob([content]).size > MAX_CONTENT_BYTES) return setEdStatus("Treść jest za duża (limit 5 MB).", "err");
  if (type === "auto") type = cat ? cat.type : JLP.detectMaterialType(content);
  if (type !== "test" && type !== "flashcards") {
    return setEdStatus("Nie rozpoznano formatu. Test: Q:/A:/B:/C:/D:/CORRECT: (kilka poprawnych: CORRECT: A, C) — Fiszki: przód;tył", "err");
  }
  if (cat && type !== cat.type) {
    return setEdStatus(`Jesteś w sekcji „${cat.name}", więc materiał musi mieć zgodny typ.`, "err");
  }
  if (edMode === "form") { const bad = edFormProblem(type); if (bad) return setEdStatus(bad, "err"); }
  const items = type === "test" ? JLP.parseTestText(content) : JLP.parseFlashcardText(content);
  if (!items.length) return setEdStatus(edMode === "form" ? (type === "test" ? "Dodaj przynajmniej jedno pytanie." : "Dodaj przynajmniej jedną fiszkę.") : "Nie udało się odczytać żadnej pozycji z treści.", "err");

  setEdStatus("Zapisuję…");
  $("#btn-ed-save").disabled = true; // ochrona przed podwójnym kliknięciem = duplikatem materiału
  try {
    if (isPublic) {
      const section = $("#ed-pub-section").value;
      const tags = withPubSubject(withPubSection(state.editing.tags, section), $("#ed-subject").value);
      const saved = state.editing.id
        ? await DB.updateMaterial(state.editing.id, { title, type, content, tags })
        : await DB.createMaterial({ title, type, content, isPublic: true, tags });
      if (!saved) throw new Error("Brak uprawnień do zapisu w „Od autora” (albo materiał już nie istnieje).");
    }
    else if (state.editing.id) await DB.updateMaterial(state.editing.id, { title, type, content, folder_id: folderId });
    else await DB.createMaterial({ title, type, content, folderId });
    setEdStatus("");
    editorDirty = false;
    showScreen("screen-library");
    _pubAt = 0;
    if (isPublic && state.editing.fromMine) { switchTab("mine"); return; }
    if (isPublic) { state.pub.section = $("#ed-pub-section").value; switchTab("public"); return; }
    state.my._dirty = true;
    loadMy();
  } catch (e) { setEdStatus(isPublic ? adminDeleteError(e) : e.message, "err"); }
  finally { $("#btn-ed-save").disabled = false; }
}

$("#btn-ed-save").addEventListener("click", saveMaterial);
$("#btn-ed-cancel").addEventListener("click", async () => {
  if (editorDirty) {
    const ok = await modalConfirm("Odrzucić zmiany?", "Masz niezapisane zmiany w tym materiale. Wyjść bez zapisywania?", { danger: true, okLabel: "Odrzuć zmiany" });
    if (!ok) return;
  }
  editorDirty = false;
  showScreen("screen-library");
});
$("#btn-ed-sample-test").addEventListener("click", () => { $("#ed-content").value = SAMPLE_TEST; $("#ed-type").value = "test"; markEditorDirty(); edTextChanged(); });
$("#btn-ed-sample-cards").addEventListener("click", () => { $("#ed-content").value = SAMPLE_CARDS; $("#ed-type").value = "flashcards"; markEditorDirty(); edTextChanged(); });
$("#ed-file").addEventListener("change", (e) => {
  const input = e.target;
  const f = input.files && input.files[0];
  input.value = ""; // pozwala wybrać ten sam plik ponownie po poprawce
  if (!f) return;
  if (f.size > MAX_CONTENT_BYTES) return setEdStatus("Plik za duży (limit 5 MB).", "err");
  const r = new FileReader();
  r.onload = () => {
    $("#ed-content").value = String(r.result);
    if (!$("#ed-title").value.trim()) $("#ed-title").value = f.name.replace(/\.[^.]+$/, "");
    markEditorDirty();
    edTextChanged();
    setEdStatus("Wczytano plik „" + f.name + "”.", "ok");
  };
  r.onerror = () => setEdStatus("Nie udało się odczytać pliku. Sprawdź, czy to plik tekstowy.", "err");
  r.readAsText(f, "utf-8");
});

// ════════════════════════════════════════════════════════════════════════════
//  OTWARCIE MATERIAŁU → PODGLĄD/START
// ════════════════════════════════════════════════════════════════════════════
async function openMaterial(id, mode = null) {
  setLibStatus("Otwieram…");
  try {
    const m = await DB.getMaterial(id);
    if (!m) { forgetRecent(id); forgetLastSession(id); setLibStatus("Nie znaleziono materiału.", "err"); return false; }
    const items = m.type === "test" ? JLP.parseTestText(m.content) : JLP.parseFlashcardText(m.content);
    if (!items.length) { setLibStatus("Materiał jest pusty lub w złym formacie.", "err"); return false; }
    state.material = { id: m.id, type: m.type, name: m.title, items };
    setLibStatus("");
    renderReady(mode);
    showScreen("screen-ready");
    return true;
  } catch (e) { setLibStatus(e.message, "err"); }
  return false;
}

/** ▶ na liście: nauka od razu, w trybie użytym ostatnio dla tego materiału (bez wyboru trybu). */
async function quickStart(id) {
  const r = readRecent().find((x) => x.id === id);
  if (!(await openMaterial(id, r ? r.mode : null))) return;
  await waitReadyProgress();
  $("#btn-start").click();
}
/** Czeka, aż ekran startu policzy postęp (żeby pominąć już zaliczone). */
function waitReadyProgress() {
  return new Promise((res) => {
    const t0 = Date.now();
    const tick = () => ($("#ready-progress").textContent === "Ładuję postęp…" && Date.now() - t0 < 6000 ? setTimeout(tick, 60) : res());
    tick();
  });
}

function lastSessionKey() { return "jl_last_session:" + (DB.getUserId() || ""); }
function readLastSession() {
  try { return JSON.parse(localStorage.getItem(lastSessionKey()) || "null"); } catch (_) { return null; }
}
function rememberLastSession(mode) {
  const mat = state.material;
  if (!mat || !mat.id) return; // talie Neuro EN (bez id) pomijamy
  const all = mat.type === "test" ? TEST_MODES : FLASH_MODES;
  const m = all.find((x) => x.key === mode);
  const entry = { id: mat.id, title: mat.name, type: mat.type, mode, modeLabel: m ? m.label : "", total: mat.items.length, at: Date.now() };
  try {
    localStorage.setItem(lastSessionKey(), JSON.stringify(entry));
    localStorage.setItem(recentKey(), JSON.stringify([entry, ...readRecent().filter((x) => x.id !== mat.id)].slice(0, 8)));
  } catch (_) { /* tryb prywatny */ }
}
// „Ostatnio uczone” na Starcie: kilka ostatnich materiałów (ten sam kształt co ostatnia sesja).
function recentKey() { return "jl_recent:" + (DB.getUserId() || ""); }
function readRecent() { try { return JSON.parse(localStorage.getItem(recentKey()) || "[]") || []; } catch (_) { return []; } }
function forgetRecent(id) {
  try { localStorage.setItem(recentKey(), JSON.stringify(readRecent().filter((x) => x.id !== id))); } catch (_) {}
}
function forgetLastSession(id) {
  const last = readLastSession();
  if (last && (!id || last.id === id)) { try { localStorage.removeItem(lastSessionKey()); } catch (_) {} }
  renderContinueCard();
}

/** Karta „Kontynuuj” nad biblioteką: ostatni materiał, tryb i ile zaliczone w tym trybie. */
async function renderContinueCard() {
  const box = $("#continue-box");
  if (!box) return;
  const last = readLastSession();
  if (!last) { box.innerHTML = ""; $("#start-sub").textContent = "Co dziś robimy?"; return; }
  const draw = (passed) => {
    const pct = passed == null || !last.total ? null : Math.min(100, Math.round((passed / last.total) * 100));
    const left = passed == null ? null : Math.max(0, last.total - passed);
    const unit = last.type === "test" ? ["pytanie", "pytania", "pytań"] : ["fiszka", "fiszki", "fiszek"];
    const sub = last.modeLabel + (left == null ? "" : left === 0 ? " · wszystko zaliczone" : ` · zostało ${left} ${plural(left, ...unit)}`);
    const done = left === 0;
    box.innerHTML =
      `<div class="continue-card"><button type="button" class="continue-main">` +
      `<span class="continue-sub">${escapeHtml(sub)}</span><span class="continue-title">${escapeHtml(last.title)}</span>` +
      (pct == null ? "" : `<span class="continue-row"><span class="continue-bar"><span></span></span><span class="continue-count">${Math.min(passed, last.total)}/${last.total}</span></span>`) +
      `<span class="continue-go">${ico("play")}${done ? "Powtórz" : "Ucz się dalej"}</span></button>` +
      `<button type="button" class="continue-hide" aria-label="Ukryj" title="Ukryj">${ico("x")}</button></div>`;
    // CSP zabrania atrybutu style w HTML — szerokość paska ustawiamy przez CSSOM.
    if (pct != null) box.querySelector(".continue-bar").style.setProperty("--p", pct + "%");
    $("#start-sub").textContent = left ? `${plural(left, "Została", "Zostały", "Zostało")} ${left} ${plural(left, ...unit)} i masz to z głowy.`
      : done ? "Ostatni materiał masz opanowany." : "Co dziś robimy?";
    box.querySelector(".continue-main").addEventListener("click", () => openMaterial(last.id, last.mode));
    box.querySelector(".continue-hide").addEventListener("click", () => forgetLastSession());
  };
  draw(null);
  if (last.mode === "przeglad") return;
  try {
    const rows = await listProgressMerged(last.id, last.mode === "tflash" ? "flash" : last.mode);
    const cur = readLastSession();
    if (!cur || cur.id !== last.id || cur.mode !== last.mode) return;
    draw(new Set((rows || []).filter((r) => r.passed).map((r) => r.card_key)).size);
  } catch (_) { /* bez liczby — karta i tak działa */ }
}

function renderReady(preferMode = null) {
  const mat = state.material;
  const isTest = mat.type === "test";
  $("#ready-badge").textContent = isTest ? "TEST ABCD" : "FISZKI";
  $("#ready-badge").className = "badge" + (isTest ? "" : " cards");
  $("#ready-title").textContent = mat.name;
  const multiCount = isTest ? mat.items.filter((q) => isMultiQ(q)).length : 0;
  $("#ready-count").textContent = isTest
    ? `${mat.items.length} ${plural(mat.items.length, "pytanie", "pytania", "pytań")}` +
      (multiCount ? ` · ${multiCount} ☑ wielokrotne` : "")
    : `${mat.items.length} ${plural(mat.items.length, "fiszka", "fiszki", "fiszek")}`;

  const modes = isTest ? TEST_MODES : FLASH_MODES;
  state.mode = modes[0].key;
  const box = $("#ready-modes");
  box.innerHTML = "";
  modes.forEach((m, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mode-tile" + (i === 0 ? " active" : "");
    b.innerHTML =
      `<span class="mode-ico">${m.icon}</span>` +
      `<span class="mode-meta"><span class="mode-name">${m.label}</span><span class="mode-desc">${m.desc}</span></span>`;
    b.addEventListener("click", () => selectMode(m.key, b));
    box.appendChild(b);
  });
  $("#reset-panel").classList.add("hidden");
  const idx = Math.max(0, modes.findIndex((m) => m.key === preferMode));
  selectMode(modes[idx].key, box.children[idx]);
}

function selectMode(key, tileEl) {
  state.mode = key;
  $$("#ready-modes .mode-tile").forEach((t) => t.classList.toggle("active", t === tileEl));
  $("#reset-panel").classList.add("hidden");
  renderReadyOptions();
  loadModeProgress(key);
}

// ── Postęp: ładowanie i wyświetlanie dla wybranego trybu ─────────────────────
async function loadModeProgress(mode) {
  const line = $("#ready-progress");
  const resetBtn = $("#btn-reset-progress");
  state.ready = { mode, passed: new Set() };
  if (mode === "przeglad" || !DB.isConfigured() || !state.material.id) { line.textContent = ""; line.classList.remove("done"); resetBtn.classList.add("hidden"); return; }
  line.textContent = "Ładuję postęp…";
  try {
    await flushProgress(); // najpierw domknij zaległe zapisy, żeby licznik był aktualny
    // Tryb „Fiszki” w teście zapisuje postęp jako "flash" — wcześniej czytaliśmy "tflash" i licznik zawsze był 0.
    const rows = await listProgressMerged(state.material.id, progMode(mode));
    if (state.ready.mode !== mode) return; // zmieniono tryb w międzyczasie
    const passed = new Set((rows || []).filter((r) => r.passed).map((r) => r.card_key));
    state.ready.passed = passed;
    const total = state.material.items.length;
    saveProgSummary(state.material.id, progMode(mode), passed.size, total);
    line.textContent = `Postęp w tym trybie: ${passed.size} / ${total} zaliczone`;
    resetBtn.classList.toggle("hidden", passed.size === 0);
  } catch (e) {
    line.textContent = "";
    resetBtn.classList.add("hidden");
  }
}

const OPT_Q = `<label class="opt"><input type="checkbox" id="opt-shuffle-q" checked><span class="opt-text"><b>Losowa kolejność pytań</b></span></label>`;
const OPT_A = `<label class="opt"><input type="checkbox" id="opt-shuffle-a" checked><span class="opt-text"><b>Losowa kolejność odpowiedzi</b></span></label>`;
const OPT_C = `<label class="opt"><input type="checkbox" id="opt-shuffle-c" checked><span class="opt-text"><b>Losowa kolejność fiszek</b></span></label>`;
const OPT_REV = `<label class="opt"><input type="checkbox" id="opt-reverse"><span class="opt-text"><b>Odwróć strony</b><small>Pokazuj najpierw odpowiedź</small></span></label>`;

function renderReadyOptions() {
  const m = state.mode;
  const opts = $("#ready-options");
  if (m === "exam" || m === "classic") opts.innerHTML = OPT_Q + OPT_A;
  else if (m === "tflash") opts.innerHTML = OPT_Q;
  else opts.innerHTML = OPT_C + OPT_REV;
}

function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  if (d >= 2 && d <= 4 && !(h >= 12 && h <= 14)) return few;
  return many;
}

$("#btn-ready-back").addEventListener("click", () => showScreen("screen-library"));

// ── Definicje trybów (jak w aplikacji mobilnej) ───────────────────────────────
const TEST_MODES = [
  { key: "classic", icon: ico("target"), label: "Quiz klasyczny", desc: "ABCD, potem wpisywanie z pamięci. Powtarza, aż opanujesz." },
  { key: "exam", icon: ico("clipboard"), label: "Sesja testowa", desc: "Tylko ABCD, wynik na końcu, kolejna sesja = błędne." },
  { key: "tflash", icon: ico("cards"), label: "Fiszki", desc: "Pytanie → odpowiedź, oceniasz: Powtórz / Trudne / Dobre / Łatwe." },
];
const FLASH_MODES = [
  { key: "nauka", icon: ico("book"), label: "Nauka", desc: "Przerabiasz całość; karta wraca, dopóki nie klikniesz „Łatwe”." },
  { key: "przeglad", icon: ico("repeat"), label: "Przegląd", desc: "Przeglądasz karty: następna / poprzednia, z odwracaniem. Bez ocen." },
];

const GRADE_CFG = {
  tflash: { title: "Fiszki", color: "var(--indigo)", grades: [
    { label: "Powtórz", hint: "zaraz", pos: 0, cls: "g-again" },
    { label: "Trudne", hint: "za ~2", pos: 2, cls: "g-hard" },
    { label: "Dobre", hint: "za ~5", pos: 5, cls: "g-good" },
    { label: "Łatwe", hint: "koniec", pos: null, cls: "g-easy" },
  ] },
  nauka: { title: "Nauka", color: "var(--amber)", grades: [
    { label: "Powtórz", hint: "za 1", pos: 1, cls: "g-again" },
    { label: "Trudne", hint: "za 3", pos: 3, cls: "g-hard" },
    { label: "Dobre", hint: "za 6", pos: 6, cls: "g-good" },
    { label: "Łatwe", hint: "koniec", pos: null, cls: "g-easy" },
  ] },
};

// ── Postęp: odcisk karty + zapis + reset ─────────────────────────────────────
function _norm(s) { return String(s == null ? "" : s).trim().replace(/\s+/g, " "); }
function _fnv1a(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
function cardKey(front, back) { return _fnv1a(_norm(front) + "\u0001" + _norm(back)); }
function testKey(q) { return cardKey(q.question, q.answers[q.correctIndex]); }
function flashKey(c) { return cardKey(c.front, c.back); }

// ── Buforowany zapis postępu ──────────────────────────────────────────────────
// Zamiast osobnego żądania HTTP po każdej ocenie karty (dziesiątki wywołań w
// szybkiej sesji) zbieramy wiersze i wysyłamy paczkę: po 1,2 s ciszy, przy
// wyjściu z sesji oraz przy zamykaniu/chowaniu karty przeglądarki (keepalive).
const progressBuffer = new Map(); // "materiał|tryb|karta" → wiersz (deduplikacja)
let progressFlushTimer = null;
const PENDING_KEY = "jl_pending_progress";

/** Bufor trafia też do localStorage — niewysłany postęp przeżyje odświeżenie/zamknięcie strony. */
function persistBufferLocally() {
  try {
    if (progressBuffer.size) localStorage.setItem(PENDING_KEY, JSON.stringify(Array.from(progressBuffer.values())));
    else localStorage.removeItem(PENDING_KEY);
  } catch (_) {}
}
function restorePendingProgress() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return;
    const rows = JSON.parse(raw);
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (r && r.material_id && r.card_key && r.mode) {
          progressBuffer.set(r.material_id + "|" + r.mode + "|" + r.card_key, r);
        }
      }
      if (progressBuffer.size) flushProgress();
    }
  } catch (_) {}
}

function persistProgress(mode, rows) {
  if (!DB.isConfigured() || typeof DB.upsertProgress !== "function" || !state.material || !state.material.id || !rows.length) return;
  const mid = state.material.id;
  for (const r of rows) {
    progressBuffer.set(mid + "|" + mode + "|" + r.card_key, {
      material_id: mid, card_key: r.card_key, mode, passed: r.passed !== false, difficulty: r.difficulty,
    });
  }
  persistBufferLocally();
  clearTimeout(progressFlushTimer);
  progressFlushTimer = setTimeout(() => flushProgress(), 1200);
  // Licznik „x / y” na liście materiałów nadąża za nauką bez pytania bazy.
  if (state.ready && progMode(state.ready.mode) === mode && state.ready.passed) {
    rows.forEach((r) => { if (r.passed !== false) state.ready.passed.add(r.card_key); });
    saveProgSummary(mid, mode, state.ready.passed.size, state.material.items.length);
  }
}

/** Tryb ekranu startu → tryb zapisu postępu w bazie. */
function progMode(mode) { return mode === "tflash" ? "flash" : mode; }

// ── Podsumowanie postępu na liście (localStorage jl_prog:<uid> = { id: { t, p: { tryb: zaliczone } } }) ──
// Liczone z tego, co widać przy nauce na tym urządzeniu; baza nie ma tanich sum, a lista nie zna treści materiału.
function progStoreKey() { return "jl_prog:" + (DB.getUserId() || ""); }
function readProgStore() { try { return JSON.parse(localStorage.getItem(progStoreKey()) || "{}"); } catch (_) { return {}; } }
function saveProgSummary(mid, mode, passed, total) {
  if (!mid || !mode || mode === "przeglad") return;
  const all = readProgStore();
  const e = all[mid] || { t: total, p: {} };
  e.t = total; e.p[mode] = passed;
  all[mid] = e;
  try { localStorage.setItem(progStoreKey(), JSON.stringify(all)); } catch (_) {}
}
/** Najlepszy postęp materiału ze wszystkich trybów: { passed, total } albo null. */
function progSummary(mid) {
  const e = readProgStore()[mid];
  if (!e || !e.t) return null;
  const passed = Math.max(0, ...Object.values(e.p || {}));
  return { passed: Math.min(passed, e.t), total: e.t };
}
function progLabel(ps) {
  if (!ps) return "";
  return ps.passed >= ps.total ? "wszystko opanowane" : `${ps.passed}/${ps.total} opanowane`;
}

function flushProgress({ keepalive = false } = {}) {
  clearTimeout(progressFlushTimer);
  if (!progressBuffer.size) return Promise.resolve();
  const rows = Array.from(progressBuffer.values());
  progressBuffer.clear();
  return DB.upsertProgress(rows, { keepalive })
    .then(() => persistBufferLocally())
    .catch((e) => {
      // Nie udało się (np. brak sieci) — wracamy do bufora, spróbujemy przy następnym flushu.
      for (const r of rows) progressBuffer.set(r.material_id + "|" + r.mode + "|" + r.card_key, r);
      persistBufferLocally();
      console.warn("Zapis postępu odłożony:", e && e.message);
    });
}

/** Postęp z bazy + jeszcze niewysłane oceny z bufora (offline baza oddaje starą kopię z urządzenia). */
async function listProgressMerged(materialId, mode) {
  const rows = (await DB.listProgress(materialId, mode)) || [];
  const byKey = new Map(rows.map((r) => [r.card_key, r]));
  for (const r of progressBuffer.values()) {
    if (r.material_id === materialId && r.mode === mode) byKey.set(r.card_key, { ...(byKey.get(r.card_key) || {}), ...r });
  }
  return Array.from(byKey.values());
}

// Plakietka „Offline”: dane idą z pamięci urządzenia (supabase.js zgłasza zmianę zdarzeniem).
window.addEventListener("jl-offline", (e) => {
  $("#offline-pill").classList.toggle("hidden", !e.detail);
  if (!e.detail) flushProgress();
});
$("#offline-pill").addEventListener("click", () =>
  showToast("Brak internetu. Działają materiały, które były już otwarte na tym urządzeniu; postęp zapisze się po powrocie sieci.", "info"));

// Powrót sieci: dosyłamy postęp z nauki offline.
window.addEventListener("online", () => { if (DB.getUser()) flushProgress(); });

// Ostatnia szansa na zapis, gdy użytkownik zamyka/chowa kartę.
window.addEventListener("pagehide", () => flushProgress({ keepalive: true }));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushProgress({ keepalive: true });
  // Powrót do karty po dłuższej przerwie — sprawdzamy, czy autor dodał coś nowego.
  else if (_navReady && DB.getUser() && Date.now() - _newsLoadedAt > NEWS_REFRESH_MS) loadNews();
});

function allDoneNotice() {
  const line = $("#ready-progress");
  line.textContent = "Wszystko już zaliczone w tym trybie — zresetuj, aby powtórzyć.";
  line.classList.add("done");
  $("#btn-reset-progress").classList.remove("hidden");
}

// ── Reset postępu (etykiety jak w aplikacji mobilnej) ─────────────────────────
const RESET_GROUPS = {
  test: [
    { label: "Quiz klasyczny", mode: "classic" },
    { label: "Sesja testowa", mode: "exam" },
    { label: "Fiszki", mode: "flash" },
    { label: "Wszystko", mode: null, danger: true },
  ],
  flashcards: [
    { label: "Nauka", mode: "nauka" },
    { label: "Wszystko", mode: null, danger: true },
  ],
};
function buildResetPanel() {
  const panel = $("#reset-panel");
  const groups = state.material.type === "test" ? RESET_GROUPS.test : RESET_GROUPS.flashcards;
  panel.innerHTML = `<p class="reset-head">Wyczyść zaliczenia:</p>`;
  groups.forEach((g) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-ghost reset-opt" + (g.danger ? " btn-danger-ghost" : "");
    b.textContent = g.label;
    b.addEventListener("click", () => doReset(g.mode, g.label));
    panel.appendChild(b);
  });
}
$("#btn-reset-progress").addEventListener("click", () => {
  const panel = $("#reset-panel");
  if (panel.classList.contains("hidden")) { buildResetPanel(); panel.classList.remove("hidden"); }
  else panel.classList.add("hidden");
});
async function doReset(mode, label) {
  const what = mode ? `tryb „${label}”` : "wszystkie tryby";
  const ok = await modalConfirm("Resetować postęp?", `Zaliczenia (${what}) zostaną wyczyszczone. Tej operacji nie można cofnąć.`, { danger: true, okLabel: "Resetuj" });
  if (!ok) return;
  try {
    await DB.resetProgress(state.material.id, mode);
    $("#reset-panel").classList.add("hidden");
    $("#ready-progress").classList.remove("done");
    loadModeProgress(state.mode);
  } catch (e) { showToast("Nie udało się zresetować: " + e.message); }
}

// ── Start sesji — dyspozytor trybu (z pominięciem zaliczonych) ────────────────
$("#btn-start").addEventListener("click", () => {
  const mat = state.material;
  if (!mat) return;
  rememberLastSession(state.mode);
  $("#ready-progress").classList.remove("done");
  const passed = (state.ready && state.ready.passed) || new Set();
  const sq = $("#opt-shuffle-q")?.checked, sa = $("#opt-shuffle-a")?.checked;
  const sc = $("#opt-shuffle-c")?.checked, rev = $("#opt-reverse")?.checked;

  if (state.mode === "exam" || state.mode === "classic") {
    const qs = mat.items.map((q) => ({ ...q, key: testKey(q) }));
    const remaining = qs.filter((q) => !passed.has(q.key));
    if (!remaining.length) return allDoneNotice();
    if (state.mode === "exam") startExam(remaining, { shuffleQ: sq, shuffleA: sa });
    else startClassic(remaining, { shuffleQ: sq, shuffleA: sa });
  } else if (state.mode === "tflash") {
    const cards = mat.items.map((q) => ({ front: q.question, back: JLP.correctAnswersText(q), key: testKey(q), explanation: q.explanation }));
    const remaining = cards.filter((c) => !passed.has(c.key));
    if (!remaining.length) return allDoneNotice();
    startGrade(remaining, GRADE_CFG.tflash, sq, "flash");
  } else if (state.mode === "nauka") {
    const cards = mat.items.map((c) => { const key = flashKey(c); const base = rev ? { front: c.back, back: c.front, key } : { front: c.front, back: c.back, key }; base.explanation = c.explanation; return base; });
    const remaining = cards.filter((c) => !passed.has(c.key));
    if (!remaining.length) return allDoneNotice();
    startGrade(remaining, GRADE_CFG.nauka, sc, "nauka");
  } else {
    // Przegląd — zwykłe przeglądanie kart: następna / poprzednia, bez ocen
    const cards = mat.items.map((c) => (rev ? { front: c.back, back: c.front, explanation: c.explanation } : { front: c.front, back: c.back, explanation: c.explanation }));
    startBrowse(cards, { shuffle: sc });
  }
});

function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function insertAt(arr, pos, item) { arr.splice(Math.min(pos, arr.length), 0, item); }

function prepareItems(items, shuffleA) {
  return items.map((q) => {
    const baseCorrect = q.correctIndices && q.correctIndices.length ? q.correctIndices : [q.correctIndex];
    const correctSet = new Set(baseCorrect);
    let arr = q.answers.map((text, idx) => ({ text, correct: correctSet.has(idx) }));
    if (shuffleA) arr = shuffled(arr);
    const correctIndices = arr.map((a, i) => (a.correct ? i : -1)).filter((i) => i >= 0);
    return {
      question: q.question,
      answers: arr.map((a) => a.text),
      correctIndex: correctIndices.length ? correctIndices[0] : 0,
      correctIndices,
      key: q.key,
      explanation: q.explanation,
    };
  });
}
/** Czy pytanie ma więcej niż jedną poprawną odpowiedź. */
function isMultiQ(q) { return !!(q && q.correctIndices && q.correctIndices.length > 1); }
/** Zbiór zaznaczonych indeksów odpowiedzi (tryb wielokrotnego wyboru). */
function selectedIdxSet() {
  return new Set($$("#test-answers .answer.selected").map((b) => Number(b.dataset.idx)));
}
function toggleAnswerByIdx(i) {
  const b = $(`#test-answers .answer[data-idx="${i}"]`);
  if (!b || b.disabled) return;
  b.classList.toggle("selected");
  const btn = $("#btn-test-check");
  if (btn) btn.disabled = $$("#test-answers .answer.selected").length === 0;
}
function setMultiBadge(on) { $("#test-multi-badge").classList.toggle("hidden", !on); }
function showCheckBtn(on) {
  $("#test-check").classList.toggle("hidden", !on);
  if (on) $("#btn-test-check").disabled = true;
}
function buildAnswers(box, answers, handler, opts) {
  const multi = !!(opts && opts.multi);
  const keys = ["A", "B", "C", "D"];
  box.innerHTML = "";
  box.classList.toggle("multi", multi);
  answers.forEach((text, i) => {
    const b = document.createElement("button");
    b.className = "answer"; b.type = "button";
    b.dataset.idx = String(i);
    b.innerHTML = `<span class="answer-key">${keys[i] || i + 1}</span><span>${escapeHtml(text)}</span>`;
    b.addEventListener("click", () => handler(i, b));
    box.appendChild(b);
  });
}
function revealAnswerButtons(correctIndices, chosen) {
  const correct = new Set(Array.isArray(correctIndices) ? correctIndices : [correctIndices]);
  const chosenSet = chosen instanceof Set ? chosen : new Set(chosen == null ? [] : [chosen]);
  $$("#test-answers .answer").forEach((b, idx) => {
    b.disabled = true;
    b.classList.remove("selected");
    if (correct.has(idx)) {
      b.classList.add("correct");
      // Przy jednej poprawnej to po prostu „poprawna”; „pominięta” tylko przy wielokrotnym wyborze.
      if (!chosenSet.has(idx)) { b.classList.add("missed"); b.dataset.tag = correct.size > 1 ? "pominięta" : "poprawna"; }
    } else if (chosenSet.has(idx)) {
      b.classList.add("wrong");
    }
  });
}

// ── Panel notatki ("?") — fragment materiału, na podstawie którego ułożono pytanie ──
function hideExplanation(hostId) {
  const host = document.getElementById(hostId);
  if (host) { host.innerHTML = ""; host.classList.add("hidden"); }
}
function renderExplanation(hostId, text) {
  const host = document.getElementById(hostId);
  if (!host) return;
  const note = text == null ? "" : String(text).trim();
  const has = note.length > 0;
  host.innerHTML = "";
  host.classList.remove("hidden");

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-explain";
  const label = document.createElement("span");
  label.className = "explain-label-btn";
  label.textContent = "Notatka do pytania";
  btn.innerHTML = '<span class="explain-q">?</span>';
  btn.appendChild(label);

  const panel = document.createElement("div");
  panel.className = "explain-panel hidden";
  if (has) {
    const head = document.createElement("div");
    head.className = "explain-head";
    head.textContent = "NOTATKA / MATERIAŁ ŹRÓDŁOWY";
    const body = document.createElement("div");
    body.className = "explain-text";
    body.textContent = note;   // textContent = bezpieczne, bez wstrzyknięcia HTML
    panel.appendChild(head);
    panel.appendChild(body);
  } else {
    const body = document.createElement("div");
    body.className = "explain-text explain-empty";
    body.textContent = "Brak notatki dla tego materiału. Notatki dodajesz w aplikacji (AI Lab z włączoną opcją „Notatki do pytań” albo ręcznie w edycji) — wtedy pojawią się tutaj.";
    panel.appendChild(body);
  }

  btn.addEventListener("click", () => {
    const open = panel.classList.toggle("hidden") === false;
    btn.classList.toggle("active", open);
    label.textContent = open ? "Ukryj notatkę" : "Notatka do pytania";
  });

  host.appendChild(btn);
  host.appendChild(panel);
}

// ════════════════════════════════════════════════════════════════════════════
//  TRYB: SESJA TESTOWA (EXAM) — ABCD, wynik na końcu
// ════════════════════════════════════════════════════════════════════════════
function startExam(items, { shuffleQ = true, shuffleA = true } = {}) {
  const prepared = prepareItems(items, shuffleA);
  state.test = { queue: shuffleQ ? shuffled(prepared) : prepared, pos: 0, total: prepared.length, correct: 0, locked: false, wrong: [] };
  state.restart = () => startExam(items, { shuffleQ, shuffleA });
  state.testScreenMode = "exam";
  $("#test-typing").classList.add("hidden");
  showScreen("screen-test");
  renderExam();
}
function renderExam() {
  const t = state.test;
  if (t.pos >= t.queue.length) return finishExam();
  const q = t.queue[t.pos];
  t.locked = false;
  $("#test-controls").classList.remove("hidden");
  $("#test-rating").classList.add("hidden");
  $("#test-textwrap").classList.add("hidden");
  $("#test-answers").classList.remove("hidden");
  $("#test-question").textContent = q.question;
  $("#test-count").textContent = `${t.pos + 1} / ${t.total}`;
  $("#test-score").textContent = `✓ ${t.correct}`;
  $("#test-progress").style.width = `${(t.pos / t.total) * 100}%`;
  $("#btn-test-next").disabled = true;
  const multi = isMultiQ(q);
  setMultiBadge(multi);
  showCheckBtn(multi);
  buildAnswers($("#test-answers"), q.answers, answerExam, { multi });
  hideExplanation("test-explain");
}
function answerExam(i) {
  const t = state.test;
  if (t.locked) return;
  const q = t.queue[t.pos];
  if (isMultiQ(q)) { toggleAnswerByIdx(i); return; }
  t.locked = true;
  revealAnswerButtons(q.correctIndices, new Set([i]));
  if (i === q.correctIndex) { t.correct++; $("#test-score").textContent = `✓ ${t.correct}`; }
  else t.wrong.push(q);
  renderExplanation("test-explain", q.explanation);
  $("#btn-test-next").disabled = false;
  $("#btn-test-next").focus();
}
function checkExam() {
  const t = state.test;
  if (t.locked) return;
  const q = t.queue[t.pos];
  const chosen = selectedIdxSet();
  if (chosen.size === 0) return;
  t.locked = true;
  revealAnswerButtons(q.correctIndices, chosen);
  showCheckBtn(false);
  const correctSet = new Set(q.correctIndices);
  const ok = chosen.size === correctSet.size && [...chosen].every((x) => correctSet.has(x));
  if (ok) { t.correct++; $("#test-score").textContent = `✓ ${t.correct}`; }
  else t.wrong.push(q);
  renderExplanation("test-explain", q.explanation);
  $("#btn-test-next").disabled = false;
  $("#btn-test-next").focus();
}
function nextExam() { const t = state.test; if (!t.locked && t.pos < t.queue.length) return; t.pos++; renderExam(); }
function skipExam() { const t = state.test; if (t.locked) return; t.wrong.push(t.queue[t.pos]); t.pos++; renderExam(); }
function deleteExam() {
  const t = state.test;
  if (!t || t.locked) return; // po odpowiedzi usuwanie wypaczałoby wynik (np. 3/2 poprawnych)
  t.queue.splice(t.pos, 1);
  t.total = t.queue.length;
  if (t.total === 0 || t.pos >= t.queue.length) return finishExam();
  renderExam();
}
function finishExam() {
  const t = state.test;
  // Klucz z oryginalnego pytania (q.key) — testKey(q) po przemieszaniu odpowiedzi wielokrotnego
  // wyboru dawał inny wynik i zaliczenie zapisywało się pod złym kluczem.
  const keyOf = (q) => q.key || testKey(q);
  const wrongKeys = new Set(t.wrong.map(keyOf));
  const passedRows = t.queue.filter((q) => !wrongKeys.has(keyOf(q))).map((q) => ({ card_key: keyOf(q), passed: true }));
  persistProgress("exam", passedRows);
  const pct = t.total ? Math.round((t.correct / t.total) * 100) : 0;
  const retry = t.wrong.slice();
  showResults({
    pct, title: "Sesja testowa — koniec", line: `${t.correct} / ${t.total} poprawnych odpowiedzi`, color: "var(--indigo)",
    wrong: retry.map((q) => ({ question: q.question, answer: JLP.correctAnswersText(q) })),
    onRetryWrong: retry.length ? () => startExam(retry.map((q) => ({ question: q.question, answers: q.answers, correctIndex: q.correctIndex, correctIndices: q.correctIndices, explanation: q.explanation, key: q.key })), { shuffleQ: true, shuffleA: true }) : null,
    onRetryAll: state.restart,
  });
}
$("#btn-test-next").addEventListener("click", nextExam);
$("#btn-test-skip").addEventListener("click", skipExam);
$("#btn-test-delete").addEventListener("click", deleteExam);
$("#btn-test-quit").addEventListener("click", () => { flushProgress(); showScreen("screen-library"); });
$("#btn-test-check").addEventListener("click", () => {
  if (state.testScreenMode === "exam") checkExam();
  else if (state.testScreenMode === "classic") checkClassic();
});

// ════════════════════════════════════════════════════════════════════════════
//  TRYB: QUIZ KLASYCZNY (CLASSIC) — ABCD + wpisywanie z pamięci, aż opanujesz
// ════════════════════════════════════════════════════════════════════════════
function startClassic(items, { shuffleQ = true, shuffleA = true } = {}) {
  const prepared = prepareItems(items, shuffleA);
  const order = shuffleQ ? shuffled(prepared) : prepared;
  state.classic = { queue: order.map((it) => ({ item: it, mode: "abcd" })), total: prepared.length, passed: 0, locked: false };
  state.restart = () => startClassic(items, { shuffleQ, shuffleA });
  state.testScreenMode = "classic";
  renderTypingToggle();
  $("#test-typing").classList.remove("hidden");
  showScreen("screen-test");
  renderClassic();
}
function renderClassic() {
  const c = state.classic;
  if (c.queue.length === 0 || c.passed >= c.total) return finishClassic();
  const e = c.queue[0];
  c.locked = false;
  $("#test-question").textContent = e.item.question;
  $("#test-count").textContent = `${c.passed} / ${c.total}`;
  $("#test-score").textContent = `✓ ${c.passed}`;
  $("#test-progress").style.width = `${(c.passed / c.total) * 100}%`;
  $("#test-controls").classList.add("hidden");
  $("#test-rating").classList.add("hidden");
  hideExplanation("test-explain");
  if (e.mode === "abcd") {
    const multi = isMultiQ(e.item);
    $("#test-textwrap").classList.add("hidden");
    $("#test-answers").classList.remove("hidden");
    setMultiBadge(multi);
    showCheckBtn(multi);
    buildAnswers($("#test-answers"), e.item.answers, classicAnswer, { multi });
  } else {
    setMultiBadge(false);
    showCheckBtn(false);
    $("#test-answers").classList.add("hidden");
    $("#test-textwrap").classList.remove("hidden");
    $("#test-typed").value = "";
    $("#test-correct").textContent = "";
    $("#test-text-reveal").classList.add("hidden");
    $("#test-text-grade").classList.add("hidden");
    $("#test-text-show").classList.remove("hidden");
    setTimeout(() => $("#test-typed").focus(), 30);
  }
}
function classicAnswer(i) {
  const c = state.classic;
  if (c.locked) return;
  const q = c.queue[0].item;
  if (isMultiQ(q)) { toggleAnswerByIdx(i); return; }
  c.locked = true;
  revealAnswerButtons(q.correctIndices, new Set([i]));
  renderExplanation("test-explain", q.explanation);
  showClassicRating(q, new Set([i]));
}
/** Po dobrej odpowiedzi: Trudne / Łatwe. Po złej nie ma czego oceniać — jeden „Dalej”, pytanie wraca jako ABCD. */
function showClassicRating(q, chosen) {
  const correct = new Set(q.correctIndices);
  const ok = chosen.size === correct.size && [...chosen].every((x) => correct.has(x));
  state.classic.lastOk = ok;
  setClassicEasyHint(q);
  $("#btn-rate-hard").classList.toggle("hidden", !ok);
  $("#btn-rate-easy").classList.toggle("hidden", !ok);
  $("#btn-rate-next").classList.toggle("hidden", ok);
  $("#test-rating").classList.remove("hidden");
  $("#test-rating").classList.toggle("is-bad", !ok);
  $("#rate-verdict").textContent = ok ? "Dobrze!" : "Jeszcze nie";
  if (!ok) $("#btn-rate-next").focus({ preventScroll: true });
}
function checkClassic() {
  const c = state.classic;
  if (c.locked) return;
  const q = c.queue[0].item;
  const chosen = selectedIdxSet();
  if (chosen.size === 0) return;
  c.locked = true;
  revealAnswerButtons(q.correctIndices, chosen);
  showCheckBtn(false);
  renderExplanation("test-explain", q.explanation);
  showClassicRating(q, chosen);
}
function classicRate(easy) {
  const c = state.classic;
  const e = c.queue.shift();
  // Pytań wielokrotnego wyboru nie da się wpisać z pamięci — „Łatwe” od razu je zalicza
  // (wcześniej wracały w kółko jako ABCD i sesja nigdy się nie kończyła).
  // Tak samo, gdy wpisywanie z pamięci jest wyłączone przełącznikiem.
  if (easy && (isMultiQ(e.item) || !classicTypingOn())) {
    c.passed++;
    persistProgress("classic", [{ card_key: e.item.key || testKey(e.item), passed: true }]);
    return renderClassic();
  }
  e.mode = easy ? "text" : "abcd";
  insertAt(c.queue, 3, e);
  renderClassic();
}
/** Podpis pod „Łatwe” zależy od tego, czy pytanie da się potem wpisać z pamięci. */
function setClassicEasyHint(q) {
  $("#btn-rate-easy .g-hint").textContent = isMultiQ(q) || !classicTypingOn() ? "zaliczam" : "wróci do wpisania";
}
/** Przełącznik „Wpisywanie z pamięci” (tylko quiz klasyczny, pamiętany w localStorage).
 *  Wyłączony: „Łatwe” po ABCD od razu zalicza pytanie, a pytania czekające na wpisanie wracają jako ABCD. */
const TYPING_KEY = "jl_classic_typing";
function classicTypingOn() { return localStorage.getItem(TYPING_KEY) !== "0"; }
function renderTypingToggle() {
  const on = classicTypingOn();
  const b = $("#btn-typing");
  b.textContent = `Wpisywanie z pamięci: ${on ? "wł." : "wył."}`;
  b.classList.toggle("is-on", on);
  b.setAttribute("aria-pressed", String(on));
  $("#typing-note").textContent = on ? "„Łatwe” → pytanie wróci do wpisania" : "„Łatwe” od razu zalicza pytanie";
}
function toggleClassicTyping() {
  const on = !classicTypingOn();
  try { localStorage.setItem(TYPING_KEY, on ? "1" : "0"); } catch { /* tryb prywatny */ }
  renderTypingToggle();
  const c = state.classic;
  if (!c || state.testScreenMode !== "classic") return;
  const cur = c.queue[0];
  if (!on) {
    const wasText = cur && cur.mode === "text";
    c.queue.forEach((e) => { if (e.mode === "text") e.mode = "abcd"; });
    if (wasText) return renderClassic(); // bieżące pytanie od razu jako ABCD
  }
  if (cur && cur.mode === "abcd" && c.locked) setClassicEasyHint(cur.item);
}
function classicTextShow() {
  const e = state.classic.queue[0];
  $("#test-correct").textContent = e.item.answers[e.item.correctIndex];
  $("#test-text-reveal").classList.remove("hidden");
  $("#test-text-show").classList.add("hidden");
  $("#test-text-grade").classList.remove("hidden");
  renderExplanation("test-explain", e.item.explanation);
}
function classicTextGrade(kind) {
  const c = state.classic;
  const e = c.queue.shift();
  if (kind === "pass") { c.passed++; persistProgress("classic", [{ card_key: e.item.key || testKey(e.item), passed: true }]); }
  else { e.mode = kind === "hard" ? "abcd" : "text"; insertAt(c.queue, 3, e); }
  renderClassic();
}
function finishClassic() {
  const c = state.classic;
  showResults({ pct: 100, title: "Quiz klasyczny — koniec", line: `Opanowano ${c.passed} z ${c.total}`, color: "var(--indigo)", wrong: [], onRetryWrong: null, onRetryAll: state.restart });
}
$("#btn-rate-hard").addEventListener("click", () => classicRate(false));
$("#btn-rate-easy").addEventListener("click", () => classicRate(true));
$("#btn-rate-next").addEventListener("click", () => classicRate(false));
$("#btn-text-show").addEventListener("click", classicTextShow);
$("#btn-typing").addEventListener("click", (ev) => { toggleClassicTyping(); ev.currentTarget.blur(); });
$("#btn-text-pass").addEventListener("click", () => classicTextGrade("pass"));
$("#btn-text-hard").addEventListener("click", () => classicTextGrade("hard"));
$("#btn-text-easy").addEventListener("click", () => classicTextGrade("easy"));

// ════════════════════════════════════════════════════════════════════════════
//  WSPÓLNY SILNIK OCEN (Fiszki / Nauka / Przegląd) — pokaż odpowiedź + 4 oceny
// ════════════════════════════════════════════════════════════════════════════
function startGrade(cards, cfg, shuffle, mode) {
  const list = shuffle ? shuffled(cards) : cards.slice();
  state.flashMode = "grade";
  state.browse = null;
  state.grade = { queue: list.map((c) => ({ front: c.front, back: c.back, key: c.key, explanation: c.explanation })), total: cards.length, done: 0, cfg, mode, revealed: false };
  state.restart = () => startGrade(cards, cfg, shuffle, mode);
  showScreen("screen-flash");
  renderGrade();
}
function renderGrade() {
  const g = state.grade;
  if (g.queue.length === 0) return finishGrade();
  const card = g.queue[0];
  g.revealed = false;
  $("#flash-card").classList.remove("flipped");
  $("#flash-front-text").textContent = card.front;
  $("#flash-back-text").textContent = card.back;
  $("#flash-count").textContent = `${g.done} / ${g.total}`;
  $("#flash-known").textContent = `✓ ${g.done}`;
  $("#flash-known").classList.remove("hidden");
  $("#flash-progress").style.width = `${(g.done / g.total) * 100}%`;
  $("#flash-browse").classList.add("hidden");
  $("#flash-controls-front").classList.remove("hidden");
  $("#flash-grades").classList.add("hidden");
  hideExplanation("flash-explain");
}
function revealGrade() {
  const g = state.grade;
  if (!g || g.queue.length === 0 || g.revealed) return;
  g.revealed = true;
  $("#flash-card").classList.add("flipped");
  $("#flash-controls-front").classList.add("hidden");
  const box = $("#flash-grades");
  box.innerHTML = "";
  g.cfg.grades.forEach((gr) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-grade " + (gr.cls || "");
    b.innerHTML = `<span class="g-label">${gr.label}</span><span class="g-hint">${gr.hint}</span>`;
    b.addEventListener("click", () => applyGrade(gr));
    box.appendChild(b);
  });
  box.classList.remove("hidden");
  renderExplanation("flash-explain", g.queue[0] && g.queue[0].explanation);
}
function applyGrade(gr) {
  const g = state.grade;
  const card = g.queue.shift();
  if (gr.pos == null) {
    g.done++;
    if (g.mode && card.key) persistProgress(g.mode, [{ card_key: card.key, passed: true }]);
  } else insertAt(g.queue, gr.pos, card);
  renderGrade();
}
function skipGrade() { const g = state.grade; if (g.queue.length <= 1) return; g.queue.push(g.queue.shift()); renderGrade(); }
function deleteGradeCard() { const g = state.grade; g.queue.shift(); g.total = Math.max(g.done, g.total - 1); if (g.queue.length === 0) return finishGrade(); renderGrade(); }
function finishGrade() {
  const g = state.grade;
  const total = g.total || g.done;
  const pct = total ? Math.round((g.done / total) * 100) : 100;
  showResults({ pct, title: g.cfg.title + " — koniec", line: `Opanowano ${g.done} z ${total}`, color: g.cfg.color, wrong: [], onRetryWrong: null, onRetryAll: state.restart });
}
function flipGradeCard() {
  const g = state.grade;
  if (!g || g.queue.length === 0) return;
  if (!g.revealed) { revealGrade(); return; }
  $("#flash-card").classList.toggle("flipped");
}

// ── Tryb PRZEGLĄD — przeglądanie kart bez ocen (następna / poprzednia) ───────
function startBrowse(cards, { shuffle = true } = {}) {
  const list = shuffle ? shuffled(cards) : cards.slice();
  state.flashMode = "browse";
  state.grade = null;
  state.browse = { cards: list, idx: 0, flipped: false };
  state.restart = () => startBrowse(cards, { shuffle });
  showScreen("screen-flash");
  renderBrowse();
}
function renderBrowse() {
  const s = state.browse;
  if (!s || !s.cards.length) return showScreen("screen-library");
  const c = s.cards[s.idx];
  $("#flash-card").classList.toggle("flipped", s.flipped);
  $("#flash-front-text").textContent = c.front;
  $("#flash-back-text").textContent = c.back;
  $("#flash-count").textContent = `${s.idx + 1} / ${s.cards.length}`;
  $("#flash-known").textContent = "Przegląd";
  $("#flash-known").classList.remove("hidden");
  $("#flash-progress").style.width = `${((s.idx + 1) / s.cards.length) * 100}%`;
  $("#flash-controls-front").classList.add("hidden");
  $("#flash-grades").classList.add("hidden");
  $("#flash-browse").classList.remove("hidden");
  $("#btn-flash-prev").disabled = s.idx === 0;
  $("#btn-flash-next").disabled = s.idx === s.cards.length - 1;
  if (s.flipped) renderExplanation("flash-explain", c.explanation);
  else hideExplanation("flash-explain");
}
function browseFlip() { const s = state.browse; if (!s) return; s.flipped = !s.flipped; $("#flash-card").classList.toggle("flipped", s.flipped); const c = s.cards[s.idx]; if (s.flipped) renderExplanation("flash-explain", c && c.explanation); else hideExplanation("flash-explain"); }
function browseNext() { const s = state.browse; if (s && s.idx < s.cards.length - 1) { s.idx++; s.flipped = false; renderBrowse(); } }
function browsePrev() { const s = state.browse; if (s && s.idx > 0) { s.idx--; s.flipped = false; renderBrowse(); } }

function onFlashCardActivate() {
  if (state.flashMode === "browse") browseFlip();
  else flipGradeCard();
}
$("#btn-flash-flip").addEventListener("click", revealGrade);
$("#flash-card").addEventListener("click", onFlashCardActivate);
$("#flash-card").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); onFlashCardActivate(); } });
$("#btn-flash-flip2").addEventListener("click", browseFlip);
$("#btn-flash-prev").addEventListener("click", browsePrev);
$("#btn-flash-next").addEventListener("click", browseNext);
$("#btn-flash-skip").addEventListener("click", skipGrade);
$("#btn-flash-delete").addEventListener("click", deleteGradeCard);
$("#btn-flash-quit").addEventListener("click", () => { flushProgress(); showScreen("screen-library"); });

// ════════════════════════════════════════════════════════════════════════════
//  WYNIKI
// ════════════════════════════════════════════════════════════════════════════
function showResults({ pct, title, line, color, wrong, onRetryWrong, onRetryAll }) {
  $("#results-title").textContent = title;
  $("#results-line").textContent = line;
  $("#results-pct").textContent = `${pct}%`;
  const ring = $("#results-ring");
  ring.style.setProperty("--pct", `${pct}%`);
  const wb = $("#results-wrong");
  wb.innerHTML = "";
  if (wrong && wrong.length) {
    const h = document.createElement("p");
    h.style.fontWeight = "600"; h.style.margin = "0 0 4px"; h.textContent = `Do powtórki (${wrong.length}):`;
    wb.appendChild(h);
    const WRONG_PAGE = 100; // przy setkach błędnych nie budujemy tysięcy węzłów DOM naraz
    const appendItems = (from, to) => {
      const frag = document.createDocumentFragment();
      wrong.slice(from, to).forEach((w) => {
        const d = document.createElement("div");
        d.className = "wrong-item";
        d.innerHTML = `<p class="wrong-q">${escapeHtml(w.question)}</p><p class="wrong-a">✓ ${escapeHtml(w.answer)}</p>`;
        frag.appendChild(d);
      });
      wb.appendChild(frag);
    };
    appendItems(0, WRONG_PAGE);
    if (wrong.length > WRONG_PAGE) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "btn btn-ghost btn-sm wrong-more";
      more.textContent = `Pokaż pozostałe (${wrong.length - WRONG_PAGE})`;
      more.addEventListener("click", () => { more.remove(); appendItems(WRONG_PAGE, wrong.length); }, { once: true });
      wb.appendChild(more);
    }
  }
  const rw = $("#btn-retry-wrong");
  if (onRetryWrong) { rw.classList.remove("hidden"); rw.onclick = onRetryWrong; }
  else rw.classList.add("hidden");
  $("#btn-retry-all").onclick = onRetryAll || (() => showScreen("screen-library"));
  flushProgress(); // koniec sesji = domknięcie zapisu postępu
  showScreen("screen-results");
}
$("#btn-results-home").addEventListener("click", () => { showScreen("screen-library"); loadMy(); });

// ── ✕ w pasku sesji = to samo co link „Zakończ i wróć” danego ekranu ──────────
[["screen-test", "#btn-test-quit"], ["screen-flash", "#btn-flash-quit"], ["screen-neuro", "#btn-nb-quit"],
 ["screen-fill", "#btn-fill-quit"], ["screen-stats", "#btn-st-quit"]].forEach(([screen, quit]) => {
  const bar = document.querySelector(`#${screen} .session-bar`);
  if (!bar) return;
  const x = document.createElement("button");
  x.type = "button";
  x.className = "session-x";
  x.setAttribute("aria-label", "Zakończ i wróć");
  x.title = "Zakończ i wróć";
  x.innerHTML = ico("x");
  x.addEventListener("click", () => $(quit).click());
  bar.prepend(x);
});

// ── Klawiatura ───────────────────────────────────────────────────────────────
document.addEventListener("keydown", (e) => {
  const active = $(".screen.is-active")?.id;
  if (active === "screen-test") {
    if (state.testScreenMode === "exam") {
      const t = state.test;
      if (!t || t.pos >= t.queue.length) return;
      const cur = t.queue[t.pos];
      if (["1", "2", "3", "4"].includes(e.key) && !t.locked) {
        const idx = Number(e.key) - 1;
        if (idx < $$("#test-answers .answer").length) { e.preventDefault(); answerExam(idx); }
      } else if (e.key === "Enter" && t.locked) { e.preventDefault(); nextExam(); }
      else if (e.key === "Enter" && !t.locked && isMultiQ(cur)) { e.preventDefault(); checkExam(); }
      else if (e.key.toLowerCase() === "s" && !t.locked) { e.preventDefault(); skipExam(); }
    } else if (state.testScreenMode === "classic") {
      const c = state.classic;
      if (!c) return;
      const e0 = c.queue[0];
      if (e0 && e0.mode === "abcd" && ["1", "2", "3", "4"].includes(e.key) && !c.locked) {
        const idx = Number(e.key) - 1;
        if (idx < $$("#test-answers .answer").length) { e.preventDefault(); classicAnswer(idx); }
      } else if (e0 && e0.mode === "abcd" && e.key === "Enter" && !c.locked && isMultiQ(e0.item)) {
        e.preventDefault(); checkClassic();
      } else if (e0 && e0.mode === "abcd" && e.key === "Enter" && c.locked && c.lastOk === false && document.activeElement !== $("#btn-rate-next")) {
        e.preventDefault(); classicRate(false);
      } else if (e0 && e0.mode === "text" && e.key === "Enter" && $("#test-text-grade").classList.contains("hidden")) {
        e.preventDefault(); classicTextShow();
      }
    }
  } else if (active === "screen-flash") {
    if (state.flashMode === "browse") {
      if (!state.browse) return;
      if (e.key === " ") { e.preventDefault(); browseFlip(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); browseNext(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); browsePrev(); }
      return;
    }
    const g = state.grade;
    if (!g) return;
    if (e.key === " ") { e.preventDefault(); flipGradeCard(); }
    else if (g.revealed && ["1", "2", "3", "4"].includes(e.key)) {
      const idx = Number(e.key) - 1;
      if (idx < g.cfg.grades.length) { e.preventDefault(); applyGrade(g.cfg.grades[idx]); }
    }
  }
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fmtDate(s) {
  if (!s) return "";
  try { return new Date(s).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" }); }
  catch (_) { return ""; }
}

// ── Edytor: formularz (pole na pytanie, odpowiedzi, fiszkę) ─────────────────
// Formularz to nakładka na zwykły tekst: każda zmiana w polach od razu przepisuje #ed-content
// do formatu Q:/A:…/CORRECT: albo przód;tył, więc zapis, pliki i aplikacja na telefon działają bez zmian.
const ED_MODE_KEY = "jl_ed_mode";
let edMode = "form";
let edItems = []; // test: { q, a:[4], c:Set, ex } · fiszki: { f, b, tags, note }
let edType = "flashcards";

const edOneLine = (v) => String(v || "").replace(/\s*\r?\n\s*/g, " ").trim();
const edCardField = (v) => edOneLine(v).replace(/;/g, ","); // średnik rozdziela pola fiszki

/** Typ dla formularza: wybrany w polu „Typ”, a przy „Wykryj” — z treści (pusty = fiszki). */
function edCurrentType() {
  const v = $("#ed-type").value;
  if (v === "test" || v === "flashcards") return v;
  const t = $("#ed-content").value.trim() ? JLP.detectMaterialType($("#ed-content").value) : null;
  return t === "test" ? "test" : "flashcards";
}

/** Tekst → pozycje formularza; null, gdy część treści nie pasuje do formatu (zostaje tryb tekstu). */
function edParse(text, type) {
  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (type === "test") {
    const qs = JLP.parseTestText(text);
    // Każde pytanie zajmuje 6 linii (+1 z wyjaśnieniem) — inne linie zginęłyby przy edycji w formularzu.
    if (qs.length !== lines.filter((l) => /^q:/i.test(l)).length) return null;
    if (lines.length !== qs.reduce((n, q) => n + (q.explanation != null ? 7 : 6), 0)) return null;
    return qs.map((q) => ({ q: q.question, a: q.answers.map((x) => x || ""), c: new Set(q.correctIndices), ex: q.explanation || "" }));
  }
  const cards = JLP.parseFlashcardText(text);
  if (cards.length !== lines.length) return null;
  return cards.map((c) => ({ f: c.front, b: c.back, tags: c.tags || "", note: c.explanation || "" }));
}

const edBlank = (type) => (type === "test" ? { q: "", a: ["", "", "", ""], c: new Set(), ex: "" } : { f: "", b: "", tags: "", note: "" });
const edIsEmpty = (it) => (it.q !== undefined ? !it.q.trim() && it.a.every((x) => !x.trim()) && !it.ex.trim() : !it.f.trim() && !it.b.trim() && !it.note.trim());

/** Pozycje formularza → tekst w #ed-content (puste pozycje pomijane). */
function edSerialize() {
  const items = edItems.filter((it) => !edIsEmpty(it));
  const text = edType === "test"
    ? items.map((it) => {
      const letters = [...it.c].sort().map((i) => "ABCD"[i]).join(", ") || "A";
      return [`Q: ${edOneLine(it.q)}`, ...it.a.map((x, i) => `${"ABCD"[i]}: ${edOneLine(x)}`), `CORRECT: ${letters}`]
        .concat(it.ex.trim() ? [`EXPLAIN: ${edOneLine(it.ex)}`] : []).join("\n");
    }).join("\n\n")
    : items.map((it) => {
      const parts = [edCardField(it.f), edCardField(it.b)];
      if (it.tags || it.note.trim()) parts.push(edCardField(it.tags));
      if (it.note.trim()) parts.push(edCardField(it.note));
      return parts.join(";");
    }).join("\n");
  $("#ed-content").value = text;
}

/** Komunikat o pierwszej niekompletnej pozycji (przed zapisem z formularza) albo "". */
function edFormProblem(type) {
  let n = 0;
  for (const it of edItems) {
    if (edIsEmpty(it)) continue;
    n++;
    if (type === "test") {
      if (!it.q.trim()) return `Pytanie ${n}: wpisz treść pytania.`;
      const noAns = it.a.findIndex((x) => !x.trim());
      if (noAns >= 0) return `Pytanie ${n}: wpisz odpowiedź ${"ABCD"[noAns]} (test ma zawsze cztery odpowiedzi).`;
      if (!it.c.size) return `Pytanie ${n}: zaznacz poprawną odpowiedź (kwadracik przy literze).`;
    } else if (!it.f.trim() || !it.b.trim()) return `Fiszka ${n}: uzupełnij przód i tył.`;
  }
  return "";
}

function edItemHtml(it, i) {
  const del = `<button type="button" class="icon-btn edf-del" data-del="${i}" title="Usuń" aria-label="Usuń">${ico("trash")}</button>`;
  if (edType === "test") {
    return `<li class="edf-item" data-i="${i}"><div class="edf-head"><span class="edf-num">Pytanie ${i + 1}</span>${del}</div>` +
      `<textarea class="text-input edf-q" data-k="q" rows="2" placeholder="Treść pytania">${escapeHtml(it.q)}</textarea>` +
      it.a.map((x, j) => `<div class="edf-ans${it.c.has(j) ? " is-ok" : ""}"><label class="edf-check" title="Poprawna odpowiedź">` +
        `<input type="checkbox" data-c="${j}"${it.c.has(j) ? " checked" : ""} aria-label="${"ABCD"[j]} jest poprawna" /><span>${"ABCD"[j]}</span></label>` +
        `<input class="text-input" data-a="${j}" value="${escapeHtml(x)}" placeholder="Odpowiedź ${"ABCD"[j]}" /></div>`).join("") +
      `<input class="text-input edf-ex" data-k="ex" value="${escapeHtml(it.ex)}" placeholder="Wyjaśnienie po odpowiedzi (opcjonalnie)" /></li>`;
  }
  return `<li class="edf-item edf-card" data-i="${i}"><div class="edf-head"><span class="edf-num">Fiszka ${i + 1}</span>${del}</div>` +
    `<input class="text-input" data-k="f" value="${escapeHtml(it.f)}" placeholder="Przód — pojęcie, pytanie" />` +
    `<textarea class="text-input" data-k="b" rows="2" placeholder="Tył — wyjaśnienie, odpowiedź">${escapeHtml(it.b)}</textarea>` +
    `<input class="text-input edf-ex" data-k="note" value="${escapeHtml(it.note)}" placeholder="Notatka (opcjonalnie)" /></li>`;
}

function edRenderForm() {
  const box = $("#ed-form");
  if (!edItems.length || !edIsEmpty(edItems[edItems.length - 1])) edItems.push(edBlank(edType)); // zawsze jedno puste miejsce na końcu
  const filled = edItems.filter((it) => !edIsEmpty(it)).length;
  const word = edType === "test" ? plural(filled, "pytanie", "pytania", "pytań") : plural(filled, "fiszka", "fiszki", "fiszek");
  box.innerHTML = `<p class="edf-hint">${edType === "test"
    ? "Wpisz pytanie i odpowiedzi, zaznacz kwadracikiem poprawną (może być kilka). Puste pozycje są pomijane."
    : "Przód to pojęcie albo pytanie, tył — odpowiedź. Puste pozycje są pomijane."}</p>` +
    `<ol class="edf-list">${edItems.map(edItemHtml).join("")}</ol>` +
    `<div class="edf-foot"><button type="button" class="btn btn-secondary btn-sm" data-add>${ico("plus")}${edType === "test" ? "Dodaj pytanie" : "Dodaj fiszkę"}</button>` +
    `<span class="edf-count">${filled} ${word}</span></div>`;
}

function edUpdateCount() {
  const filled = edItems.filter((it) => !edIsEmpty(it)).length;
  const c = $("#ed-form .edf-count");
  if (c) c.textContent = filled + " " + (edType === "test" ? plural(filled, "pytanie", "pytania", "pytań") : plural(filled, "fiszka", "fiszki", "fiszek"));
}

/** Przełącza tryb; z tekstu do formularza tylko, gdy cała treść pasuje do formatu. */
function edSetMode(mode, { quiet = false } = {}) {
  if (mode === "form") {
    const type = edCurrentType();
    const items = edParse($("#ed-content").value, type);
    if (!items) {
      if (!quiet) setEdStatus("Część treści nie pasuje do formatu, więc zostaje edycja tekstu. Popraw ją i kliknij „Formularz” jeszcze raz.", "err");
      mode = "text";
    } else {
      edType = type; edItems = items;
      edRenderForm();
      if (!quiet) setEdStatus("");
    }
  }
  edMode = mode;
  $$(".ed-mode").forEach((b) => b.classList.toggle("is-active", b.dataset.mode === mode));
  $("#ed-form").classList.toggle("hidden", mode !== "form");
  $("#ed-content").classList.toggle("hidden", mode === "form");
  $$("#btn-ed-sample-test, #btn-ed-sample-cards").forEach((b) => b.classList.toggle("hidden", mode === "form"));
}

/** Przy otwarciu edytora: ostatnio wybrany tryb (domyślnie formularz). */
function edOpenMode() {
  let pref = "form";
  try { pref = localStorage.getItem(ED_MODE_KEY) || "form"; } catch (_) {}
  edItems = [];
  edSetMode(pref, { quiet: true });
}

/** Treść podmieniona z zewnątrz (przykład, plik) — formularz czyta ją od nowa. */
function edTextChanged() { if (edMode === "form") edSetMode("form"); }

$$(".ed-mode").forEach((b) => b.addEventListener("click", () => {
  if (b.dataset.mode === edMode) return;
  edSetMode(b.dataset.mode);
  if (edMode === b.dataset.mode) { try { localStorage.setItem(ED_MODE_KEY, edMode); } catch (_) {} }
}));

// Zmiana typu w formularzu: pytania → fiszki (poprawne odpowiedzi na tył) albo fiszki → pytania.
$("#ed-type").addEventListener("change", () => {
  if (edMode !== "form") return;
  const type = edCurrentType();
  if (type === edType) return;
  const filled = edItems.filter((it) => !edIsEmpty(it));
  edItems = type === "flashcards"
    ? filled.map((it) => ({ f: it.q, b: [...it.c].sort().map((j) => it.a[j]).filter(Boolean).join(", "), tags: "", note: it.ex }))
    : filled.map((it) => ({ q: it.f, a: [it.b, "", "", ""], c: new Set([0]), ex: it.note }));
  edType = type;
  edSerialize();
  edRenderForm();
});

$("#ed-form").addEventListener("input", (e) => {
  const el = e.target, li = el.closest(".edf-item");
  if (!li) return;
  const it = edItems[Number(li.dataset.i)];
  if (!it) return;
  if (el.dataset.k) it[el.dataset.k] = el.value;
  else if (el.dataset.a !== undefined) it.a[Number(el.dataset.a)] = el.value;
  else if (el.dataset.c !== undefined) {
    const j = Number(el.dataset.c);
    if (el.checked) it.c.add(j); else it.c.delete(j);
    el.closest(".edf-ans").classList.toggle("is-ok", el.checked);
  }
  markEditorDirty();
  edSerialize();
  // Pisanie w ostatniej (pustej) pozycji dokłada pod nią kolejną — bez szukania przycisku.
  const last = Number(li.dataset.i) === edItems.length - 1;
  if (last && !edIsEmpty(it)) {
    edItems.push(edBlank(edType));
    $("#ed-form .edf-list").insertAdjacentHTML("beforeend", edItemHtml(edItems[edItems.length - 1], edItems.length - 1));
  }
  edUpdateCount();
});

$("#ed-form").addEventListener("click", (e) => {
  const del = e.target.closest("[data-del]");
  if (del) {
    edItems.splice(Number(del.dataset.del), 1);
    markEditorDirty(); edSerialize(); edRenderForm();
    return;
  }
  if (e.target.closest("[data-add]")) {
    // Ostatnia pozycja jest zawsze pusta — przewijamy do niej zamiast dokładać kolejną pustą.
    const items = $$("#ed-form .edf-item");
    const li = items[items.length - 1];
    if (li) { li.scrollIntoView({ behavior: "smooth", block: "center" }); const f = li.querySelector("textarea, input.text-input"); if (f) f.focus({ preventScroll: true }); }
  }
});

const SAMPLE_TEST = `Q: Który obszar mózgu odpowiada za pamięć długotrwałą?
A: Móżdżek
B: Hipokamp
C: Ciało migdałowate
D: Most
CORRECT: B

Q: Zmienna, którą badacz celowo manipuluje, to zmienna:
A: zależna
B: zakłócająca
C: niezależna
D: pośrednicząca
CORRECT: C

Q: Które z poniższych są miarami tendencji centralnej?
A: Średnia
B: Wariancja
C: Mediana
D: Odchylenie standardowe
CORRECT: A, C`;

const SAMPLE_CARDS = `bodziec warunkowy;bodziec, który po skojarzeniu wywołuje reakcję warunkową;warunkowanie
walidacja;stopień, w jakim test mierzy to, co ma mierzyć;psychometria
rzetelność;spójność i powtarzalność pomiaru;psychometria`;

// ── PWA: service worker (offline shell + instalacja na ekranie głównym) ──────
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW:", e && e.message));
  });
}

// Start
restorePendingProgress();
initApp();
