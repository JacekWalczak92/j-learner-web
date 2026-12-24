// ============================================================================
//  supabase.js (moduł ES) — warstwa danych na Supabase (Auth + PostgREST) bez bibliotek.
//  Eksportuje JLDB. Tokeny trzymane w localStorage (logowanie trwałe).
// ============================================================================

import { JL_CONFIG } from "./config.js?v=52";

const CFG = JL_CONFIG || {};
const SB_URL = (CFG.supabaseUrl || "").replace(/\/+$/, "");
const SB_KEY = CFG.supabaseAnonKey || "";

/** Zamienia niskopoziomowe błędy fetch (po angielsku) na czytelny komunikat. */
function asNetworkError(e) {
  if (e instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(String(e && e.message))) {
    const err = new Error("Brak połączenia z internetem albo serwer jest chwilowo niedostępny. Spróbuj ponownie.");
    err.isNetwork = true;
    return err;
  }
  return e;
}

/** Ustawiany przez app.js — wywoływany, gdy sesja wygaśnie i nie da się jej odświeżyć. */
let onSessionExpired = null;
function setSessionExpiredHandler(fn) { onSessionExpired = fn; }

let session = null;
try {
  session = JSON.parse(localStorage.getItem("jl_session") || "null");
} catch (_) {}

function saveSession(s) {
  session = s || null;
  try {
    if (s) localStorage.setItem("jl_session", JSON.stringify(s));
    else localStorage.removeItem("jl_session");
  } catch (_) {}
}

function isConfigured() {
  return !!SB_URL && !!SB_KEY;
}
function getUser() {
  return session && session.user ? session.user : null;
}
function getUserId() {
  return getUser() ? getUser().id : null;
}

// ── Niskopoziomowe zapytania ─────────────────────────────────────────────────
async function authRequest(path, body) {
  let resp;
  try {
    resp = await fetch(SB_URL + "/auth/v1" + path, {
      method: "POST",
      headers: { apikey: SB_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw asNetworkError(e);
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data.error_description || data.msg || data.message || ("Błąd " + resp.status);
    throw new Error(translateAuthError(msg));
  }
  return data;
}

function translateAuthError(msg) {
  const m = String(msg).toLowerCase();
  if (m.includes("invalid login")) return "Nieprawidłowy e-mail lub hasło.";
  if (m.includes("already registered") || m.includes("already been registered"))
    return "Konto z tym e-mailem już istnieje.";
  if (m.includes("password")) return "Hasło musi mieć co najmniej 6 znaków.";
  if (m.includes("email") && m.includes("confirm")) return "Potwierdź adres e-mail (sprawdź skrzynkę).";
  return msg;
}

// ── Tryb offline: ostatnie odpowiedzi z bazy w Cache Storage ──────────────────
// Każdy udany odczyt (listy, otwarty materiał, postęp, terminy) zostaje zapisany osobno dla konta.
// Bez sieci rest() oddaje zapisaną wersję, więc to, co już było otwarte, działa w pociągu czy w metrze.
// Zapisy offline: postęp czeka w kolejce (jl_pending_progress w app.js), reszta zgłasza brak połączenia.
const OFFLINE_CACHE = "jl-data-v1";
let offline = false;
function setOffline(v) {
  if (offline === v) return;
  offline = v;
  try { window.dispatchEvent(new CustomEvent("jl-offline", { detail: v })); } catch (_) {}
}
function isOffline() { return offline; }
const hasCacheApi = () => typeof caches !== "undefined";
function offlineKey(path) {
  return SB_URL + "/__offline/" + encodeURIComponent(getUserId() || "anon") + path;
}
function cachePut(path, data) {
  if (!hasCacheApi() || !getUserId()) return;
  const resp = new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  caches.open(OFFLINE_CACHE).then((c) => c.put(offlineKey(path), resp)).catch(() => {});
}
async function cacheGet(path) {
  if (!hasCacheApi() || !getUserId()) return undefined;
  try {
    const hit = await (await caches.open(OFFLINE_CACHE)).match(offlineKey(path));
    return hit ? await hit.json() : undefined;
  } catch (_) { return undefined; }
}
function clearOfflineCache() {
  if (hasCacheApi()) caches.delete(OFFLINE_CACHE).catch(() => {});
}

/** REST z zapasem offline: odczyty (GET i is_author) przy braku sieci wracają z pamięci urządzenia. */
async function rest(path, opts = {}) {
  const method = opts.method || "GET";
  const cacheable = method === "GET" || path === "/rpc/is_author";
  try {
    const data = await restNet(path, opts);
    setOffline(false);
    if (cacheable) cachePut(path + (method === "GET" ? "" : "#" + method), data);
    return data;
  } catch (e) {
    if (e && e.isNetwork) {
      if (cacheable) {
        const hit = await cacheGet(path + (method === "GET" ? "" : "#" + method));
        if (hit !== undefined) { setOffline(true); return hit; }
      }
      setOffline(true);
    }
    throw e;
  }
}

/** REST (PostgREST) z auto-odświeżaniem tokenu przy 401 i obsługą wygaśnięcia sesji.
 *  keepalive=true pozwala dokończyć zapis nawet przy zamykaniu strony (flush postępu). */
async function restNet(path, { method = "GET", body, prefer, keepalive = false } = {}) {
  const doFetch = async () => {
    const headers = { apikey: SB_KEY, "Content-Type": "application/json" };
    if (session && session.access_token) headers.Authorization = "Bearer " + session.access_token;
    if (prefer) headers.Prefer = prefer;
    try {
      return await fetch(SB_URL + "/rest/v1" + path, {
        method,
        headers,
        keepalive,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw asNetworkError(e);
    }
  };
  let resp = await doFetch();
  if (resp.status === 401 && session && session.refresh_token) {
    if (await tryRefresh()) {
      resp = await doFetch();
    } else {
      // Odświeżenie nie powiodło się — sesja wygasła na dobre.
      if (onSessionExpired) { try { onSessionExpired(); } catch (_) {} }
      throw new Error("Sesja wygasła — zaloguj się ponownie.");
    }
  }
  if (resp.status === 401) {
    if (onSessionExpired) { try { onSessionExpired(); } catch (_) {} }
    throw new Error("Sesja wygasła — zaloguj się ponownie.");
  }
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.message || data.hint || "Błąd bazy (" + resp.status + ").");
  }
  if ((method === "DELETE" && !prefer) || resp.status === 204) return null;
  return resp.json().catch(() => null);
}

// ── Auth ──────────────────────────────────────────────────────────────────────
async function signIn(email, password) {
  const data = await authRequest("/token?grant_type=password", { email, password });
  saveSession({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user });
  return getUser();
}

async function signUp(email, password) {
  const data = await authRequest("/signup?redirect_to=" + encodeURIComponent(appRedirectUrl()), { email, password });
  if (data.access_token) {
    saveSession({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user });
    return { user: getUser(), needsConfirm: false };
  }
  // Konto utworzone, ale wymaga potwierdzenia e-mail.
  return { user: null, needsConfirm: true };
}

// Jedno odświeżanie naraz: równoległe zapytania z 401 czekają na ten sam wynik.
// Dwa odświeżenia tym samym refresh tokenem mogły skończyć się odrzuceniem drugiego i wylogowaniem.
let _refreshing = null;
function tryRefresh() {
  if (!_refreshing) _refreshing = _doRefresh().finally(() => { _refreshing = null; });
  return _refreshing;
}
async function _doRefresh() {
  if (!session || !session.refresh_token) return false;
  try {
    const data = await authRequest("/token?grant_type=refresh_token", {
      refresh_token: session.refresh_token,
    });
    saveSession({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user || session.user });
    return true;
  } catch (e) {
    // Chwilowy brak sieci ≠ wygasła sesja: nie wylogowujemy, tylko zgłaszamy błąd wyżej.
    if (e && e.isNetwork) throw e;
    saveSession(null);
    return false;
  }
}

/** Adres powrotu z linków w e-mailach = bieżąca strona (bez hasha i query).
 *  Musi być na liście Auth → URL Configuration → Redirect URLs, inaczej Supabase użyje Site URL. */
function appRedirectUrl() {
  return location.origin + location.pathname.replace(/index\.html$/, "");
}

/** Wysyła e-mail z linkiem do zresetowania hasła. */
function requestPasswordReset(email) {
  return authRequest("/recover?redirect_to=" + encodeURIComponent(appRedirectUrl()), { email });
}

/** Ustawia nowe hasło tokenem z linku „recovery" (hash w URL: #access_token=…&type=recovery). */
async function updatePasswordWithToken(accessToken, refreshToken, newPassword) {
  let resp;
  try {
    resp = await fetch(SB_URL + "/auth/v1/user", {
      method: "PUT",
      headers: { apikey: SB_KEY, "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
      body: JSON.stringify({ password: newPassword }),
    });
  } catch (e) {
    throw asNetworkError(e);
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data.error_description || data.msg || data.message || ("Błąd " + resp.status);
    throw new Error(translateAuthError(msg));
  }
  // Token z linku recovery jest pełnoprawną sesją — logujemy od razu.
  if (refreshToken) saveSession({ access_token: accessToken, refresh_token: refreshToken, user: data });
  return data;
}

/** Dopisuje dane do user_metadata konta (np. znaczniki „już zrobione” wspólne dla wszystkich urządzeń). */
async function updateUserData(data) {
  if (!session || !session.access_token) return null;
  const put = () => fetch(SB_URL + "/auth/v1/user", {
    method: "PUT",
    headers: { apikey: SB_KEY, "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
    body: JSON.stringify({ data }),
  });
  let resp;
  try {
    resp = await put();
    if (resp.status === 401 && (await tryRefresh())) resp = await put();
  } catch (e) {
    throw asNetworkError(e);
  }
  if (!resp.ok) throw new Error("Błąd " + resp.status);
  const user = await resp.json().catch(() => null);
  if (user && user.id && session) saveSession({ ...session, user });
  return user;
}

function signOut() {
  clearOfflineCache(); // zapisane materiały należą do tego konta — nie zostawiamy ich na wspólnym komputerze
  if (session && session.access_token) {
    fetch(SB_URL + "/auth/v1/logout", {
      method: "POST",
      headers: { apikey: SB_KEY, Authorization: "Bearer " + session.access_token },
    }).catch(() => {});
  }
  saveSession(null);
}

// ── Foldery ─────────────────────────────────────────────────────────────────
function listFolders() {
  return rest("/folders?select=id,name,parent_id&order=name.asc");
}
function createFolder(name, parentId) {
  return rest("/folders", {
    method: "POST",
    prefer: "return=representation",
    body: { name, parent_id: parentId || null },
  }).then((r) => (Array.isArray(r) ? r[0] : r));
}
function deleteFolder(id) {
  return rest("/folders?id=eq." + encodeURIComponent(id), { method: "DELETE" });
}

// ── Materiały ─────────────────────────────────────────────────────────────────
function listMyMaterials(folderId) {
  const uid = getUserId();
  let q =
    "/materials?select=id,title,type,folder_id,updated_at&is_public=eq.false&user_id=eq." +
    encodeURIComponent(uid) +
    "&order=title.asc";
  q += folderId ? "&folder_id=eq." + encodeURIComponent(folderId) : "&folder_id=is.null";
  return rest(q);
}
function listPublicMaterials() {
  return rest("/materials?select=id,title,type,tags,updated_at&is_public=eq.true&order=updated_at.desc");
}
function getMaterial(id) {
  return rest("/materials?select=*&id=eq." + encodeURIComponent(id)).then((r) =>
    Array.isArray(r) && r.length ? r[0] : null
  );
}
/** isPublic = materiał „Od autora” (tylko admin; RLS wymaga is_author). */
function createMaterial({ title, type, content, folderId, isPublic = false, tags }) {
  return rest("/materials", {
    method: "POST",
    prefer: "return=representation",
    body: { title, type, content, folder_id: isPublic ? null : folderId || null, is_public: !!isPublic, ...(tags !== undefined ? { tags } : {}) },
  }).then((r) => (Array.isArray(r) ? r[0] : r));
}
function updateMaterial(id, patch) {
  return rest("/materials?id=eq." + encodeURIComponent(id), {
    method: "PATCH",
    prefer: "return=representation",
    body: patch,
  }).then((r) => (Array.isArray(r) ? r[0] : r));
}
/** Usuwa wiersz i sprawdza, że RLS faktycznie na to pozwolił (inaczej DELETE „udaje” sukces). */
async function deleteChecked(path) {
  const rows = await rest(path, { method: "DELETE", prefer: "return=representation" });
  if (!Array.isArray(rows) || !rows.length) throw new Error("Brak uprawnień do usunięcia (albo już usunięte).");
  return rows;
}
function deleteMaterial(id) {
  return deleteChecked("/materials?id=eq." + encodeURIComponent(id));
}
/** Czy zalogowane konto jest kontem autora (tabela app_authors) — admin „Od autora”. */
async function isAuthor() {
  const uid = getUserId();
  if (!uid) return false;
  try { return (await rest("/rpc/is_author", { method: "POST", body: { uid } })) === true; }
  catch (_) { return false; }
}
/** Przenosi materiał do folderu (folderId=null → poza folder / korzeń). */
function moveMaterial(id, folderId) {
  return updateMaterial(id, { folder_id: folderId || null });
}
/** Kopiuje materiał (np. publiczny „od autora") do moich. */
async function copyToMine(id, folderId) {
  const m = await getMaterial(id);
  if (!m) throw new Error("Nie znaleziono materiału.");
  return createMaterial({ title: m.title, type: m.type, content: m.content, folderId: folderId || null });
}

// ── Foldery „Od autora” (tabela author_folders: czytają wszyscy zalogowani, zmienia admin) ──
function listAuthorFolders() {
  return rest("/author_folders?select=id,name&order=name.asc");
}
function createAuthorFolder(name) {
  return rest("/author_folders", { method: "POST", prefer: "return=representation", body: { name } })
    .then((r) => (Array.isArray(r) ? r[0] : r));
}
function deleteAuthorFolder(id) {
  return deleteChecked("/author_folders?id=eq." + encodeURIComponent(id));
}

// ── Nowości od autora (baner „Nowe materiały”) ─────────────────────────────
/** Publiczne materiały i nagrania/teksty autora zmienione po `since` (ISO). RLS i tak
 *  zwraca tylko swoje + autora; własne odfiltrowuje app.js (autor nie dostaje swoich nowości). */
async function listNews(since) {
  const t = encodeURIComponent(since);
  const q = (table, cols, extra = "") => rest(`/${table}?select=${cols}&updated_at=gt.${t}${extra}&order=updated_at.desc&limit=30`).catch(() => []);
  const [materials, audio, texts] = await Promise.all([
    q("materials", "id,user_id,title,type,tags,created_at,updated_at", "&is_public=eq.true"),
    q("audio_files", "id,user_id,title,folder,path,created_at,updated_at"),
    q("text_files", "id,user_id,title,folder,created_at,updated_at"),
  ]);
  return { materials: materials || [], audio: audio || [], texts: texts || [] };
}

// ── Skrzynka „Na telefon” (tabela mobile_inbox → aplikacja mobilna) ──────────
/** Dopisuje materiały do skrzynki; ponowne wysłanie odświeża sent_at (telefon pobierze je znowu). */
function sendToPhone(materialIds) {
  const uid = getUserId();
  const now = new Date().toISOString();
  const rows = [...new Set(materialIds)].map((id) => ({ user_id: uid, material_id: id, sent_at: now }));
  if (!rows.length) return Promise.resolve(null);
  return rest("/mobile_inbox?on_conflict=user_id,material_id", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: rows,
  });
}
/** Wszystkie moje (prywatne) materiały — tylko id i folder, do wysyłki całego folderu. */
function listMyMaterialRefs() {
  return rest("/materials?select=id,folder_id&is_public=eq.false&user_id=eq." + encodeURIComponent(getUserId()));
}

// ── Postęp nauki (per materiał / karta / tryb) ───────────────────────────────
function listProgress(materialId, mode) {
  let q = "/progress?select=card_key,passed,difficulty,times_shown&material_id=eq." + encodeURIComponent(materialId);
  if (mode) q += "&mode=eq." + encodeURIComponent(mode);
  return rest(q);
}
/** rows: [{ material_id, card_key, mode, passed, difficulty?, times_shown? }] */
function upsertProgress(rows, { keepalive = false } = {}) {
  if (!rows || !rows.length) return Promise.resolve(null);
  const uid = getUserId();
  const body = rows.map((r) => ({
    user_id: uid,
    material_id: r.material_id,
    card_key: r.card_key,
    mode: r.mode,
    passed: r.passed !== false,
    difficulty: r.difficulty || "none",
    times_shown: r.times_shown || 0,
  }));
  return rest("/progress?on_conflict=user_id,material_id,card_key,mode", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    keepalive,
    body,
  });
}
/** Reset postępu materiału — całego (mode=null) lub jednego trybu. */
function resetProgress(materialId, mode) {
  let q = "/progress?material_id=eq." + encodeURIComponent(materialId);
  if (mode) q += "&mode=eq." + encodeURIComponent(mode);
  return rest(q, { method: "DELETE" });
}

// ── Audio (MP3 z aplikacji mobilnej: Storage `audio` + tabela audio_files) ──
const AUDIO_BUCKET = "audio";

function storagePath(path) {
  return String(path).split("/").map(encodeURIComponent).join("/");
}
/** Zapytanie do Storage z odświeżeniem tokenu przy 401 (jak rest()). */
async function storage(path, { method = "GET", body } = {}) {
  const doFetch = async () => {
    const headers = { apikey: SB_KEY, "Content-Type": "application/json" };
    if (session && session.access_token) headers.Authorization = "Bearer " + session.access_token;
    try {
      return await fetch(SB_URL + "/storage/v1" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw asNetworkError(e);
    }
  };
  let resp = await doFetch();
  if ((resp.status === 401 || resp.status === 400) && session && session.refresh_token) {
    // Storage zgłasza wygasły JWT jako 400 albo 401.
    const data = await resp.clone().json().catch(() => ({}));
    if (resp.status === 401 || /jwt|exp/i.test(String(data.message || data.error || ""))) {
      if (await tryRefresh()) resp = await doFetch();
    }
  }
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.message || data.error || "Błąd plików (" + resp.status + ").");
  }
  return resp.json().catch(() => null);
}
function listAudio() {
  return rest("/audio_files?select=id,user_id,title,folder,path,size_bytes,created_at,updated_at&order=folder.asc,title.asc");
}
/** Podpisany adres MP3 (ważny godzinę) — do odtwarzania i pobrania. */
async function audioUrl(path, download) {
  const data = await storage("/object/sign/" + AUDIO_BUCKET + "/" + storagePath(path), {
    method: "POST",
    body: { expiresIn: 3600 },
  });
  const signed = data && (data.signedURL || data.signedUrl);
  if (!signed) throw new Error("Nie udało się otworzyć nagrania.");
  let url = SB_URL + "/storage/v1" + signed;
  if (download) url += (url.includes("?") ? "&" : "?") + "download=" + encodeURIComponent(download);
  return url;
}
async function deleteAudio(item) {
  // Najpierw plik (polityka Storage autora sprawdza wiersz w audio_files), potem wiersz.
  await storage("/object/" + AUDIO_BUCKET, { method: "DELETE", body: { prefixes: [item.path] } });
  return deleteChecked("/audio_files?id=eq." + encodeURIComponent(item.id));
}

// ── Teksty (TXT z aplikacji mobilnej dla ElevenReadera: tabela text_files) ──
/** Lista bez treści (treść pobieramy dopiero przy otwarciu/kopiowaniu). */
function listTexts() {
  return rest("/text_files?select=id,user_id,title,folder,size_chars,created_at,updated_at&order=folder.asc,title.asc");
}
async function getTextContent(id) {
  const rows = await rest("/text_files?select=content&id=eq." + encodeURIComponent(id));
  if (!rows || !rows.length) throw new Error("Nie znaleziono pliku tekstowego.");
  return rows[0].content || "";
}
function deleteText(id) {
  return deleteChecked("/text_files?id=eq." + encodeURIComponent(id));
}
/** Zapis tekstów wprost ze strony (plik z dysku / wklejony tekst). Klucz jak w aplikacji
 *  mobilnej: (user_id, folder, title) — ten sam tytuł w tym samym folderze nadpisuje.
 *  rows: [{ title, folder, content }]. Teksty konta autora widzą wszyscy (RLS). */
async function upsertTexts(rows) {
  const uid = getUserId();
  for (const r of rows) {
    const content = String(r.content || "").trim();
    await rest("/text_files?on_conflict=user_id,folder,title", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: [{ user_id: uid, title: r.title, folder: r.folder || "", content: content + "\n", size_chars: content.length }],
    });
  }
}

// ── Wspólne terminy (tabela shared_terms; każdy zalogowany dodaje, edytuje swoje, admin wszystkie) ──
function listTerms() {
  return rest("/shared_terms?select=*&order=date.asc.nullslast,created_at.asc");
}
function createTerm(t) {
  return rest("/shared_terms", { method: "POST", prefer: "return=representation", body: t })
    .then((r) => (Array.isArray(r) ? r[0] : r));
}
async function updateTerm(id, patch) {
  const r = await rest("/shared_terms?id=eq." + encodeURIComponent(id), { method: "PATCH", prefer: "return=representation", body: patch });
  if (!Array.isArray(r) || !r.length) throw new Error("Brak uprawnień do zmiany tego terminu.");
  return r[0];
}
function deleteTerm(id) {
  return deleteChecked("/shared_terms?id=eq." + encodeURIComponent(id));
}

export const JLDB = {
  isAuthor,
  listTerms,
  createTerm,
  updateTerm,
  deleteTerm,
  isConfigured,
  setSessionExpiredHandler,
  requestPasswordReset,
  updatePasswordWithToken,
  getUser,
  isOffline,
  updateUserData,
  getUserId,
  signIn,
  signUp,
  signOut,
  listFolders,
  createFolder,
  deleteFolder,
  listMyMaterials,
  listPublicMaterials,
  listAuthorFolders,
  createAuthorFolder,
  deleteAuthorFolder,
  listNews,
  getMaterial,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  moveMaterial,
  copyToMine,
  sendToPhone,
  listMyMaterialRefs,
  listProgress,
  upsertProgress,
  resetProgress,
  listAudio,
  audioUrl,
  deleteAudio,
  listTexts,
  getTextContent,
  deleteText,
  upsertTexts,
};
