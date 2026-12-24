# CLAUDE.md — kontekst projektu J-Learner (web)

Ten plik to „ściąga" dla Claude (Claude Code w terminalu, claude.ai/code w przeglądarce
lub zwykły czat z podpiętym repo GitHub). Opis funkcji dla użytkownika jest w `README.md`,
konfiguracja backendu w `supabase/README.md`.

## Co to jest

J-Learner — aplikacja webowa do nauki: **fiszki** i **testy ABCD** (jedno- i wielokrotnego
wyboru), z kontami użytkowników, folderami, materiałami „Od autora" i zapisem postępu.
Webowy odpowiednik aplikacji mobilnej J-Learner (stamtąd pochodzą tryby nauki oraz
Edge Function `publish-material`).

- Repo: https://github.com/JacekWalczak92/j-learner-web (gałąź `main`)
- Hosting: **GitHub Pages** z `main`, katalog główny (`.nojekyll`). Push na `main` = wdrożenie.
- Backend: **Supabase** (Auth + Postgres REST + RLS), projekt `sztwcvqivqynvksxsqtj`.
- Język UI i komentarzy w kodzie: **polski**.

## Stack i zasady techniczne

- **Czysta statyka, bez builda i bez npm.** Vanilla JS jako moduły ES, jeden plik CSS.
  Nie dodawaj frameworków, bundlerów, `package.json` ani zależności z CDN.
- **Bez zewnętrznego JS w przeglądarce** — z Supabase rozmawiamy przez `fetch`
  (REST `/rest/v1`, Auth `/auth/v1`), nie przez `supabase-js`.
- **CSP** w `<meta>` w `index.html` ogranicza `connect-src` do projektu Supabase —
  nowe domeny trzeba tam dopisać.
- Każdy tekst z danych wstawiany do HTML przechodzi przez `escapeHtml()` (ochrona przed XSS).
- Anty-clickjacking: `app.js` na starcie wybija stronę z obcej ramki.
- `assets/config.js` zawiera tylko publiczny URL i klucz publishable/anon — wolno go
  commitować. **Klucza `service_role` nigdy nie umieszczaj w repo ani we froncie.**

## Mapa plików

| Plik | Rola |
|---|---|
| `index.html` | Cały markup; ekrany jako `<section class="screen">`: `screen-auth`, `screen-library` (od v45 pasek: Start `#tab-start` / Fiszki i Testy = `#tab-mine` z `data-cat` / Słuchaj `#tab-audio` / Plan; „Od autora” `#tab-public` i Kursy `#tab-subjects` otwierane ze Startu; Kursy → Intro to psychology (sekcje zajęć: `psych` → `neuro` = Zajęcia 1, `percep` = Zajęcia 2; `SUBJ_PARENT`) i Statystyka, `showSubject` / Plan zajęć `#tab-plan`), `screen-editor`, `screen-ready`, `screen-test`, `screen-flash`, `screen-results`, `screen-neuro`, `screen-fill`, `screen-stats`, `screen-lab`. CSP w `<meta>`. |
| `assets/app.js` (~1700 linii) | Cała logika UI: logowanie/rejestracja/reset hasła, biblioteka (foldery, kategorie, wyszukiwarka, sortowanie), modale, edytor, ekran startu sesji, silniki trybów nauki, zapis postępu, wyniki. |
| `assets/supabase.js` | Warstwa danych, eksportuje `JLDB`: sesja (localStorage + odświeżanie tokenu), `rest()`, foldery, materiały, postęp. |
| `assets/parsers.js` | Eksportuje `JLParsers`: `parseTestText`, `parseFlashcardText`, `detectMaterialType` itd. |
| `assets/neuro.js` | Eksportuje `NEURO_BOARDS` (plansze „Neuro EN": własne SVG, elementy `{ n, en[], pl, x, y, lx, ly }`), `boardSvgMarkup`, `gradeAnswer` (EN lub PL przez `plAnswers`). UI w `app.js` (sekcja NEURO EN): tryby `type` / `match` / `trans`; najlepsze wyniki w localStorage `jl_neuro_best` (klucze `id`, `id:match`, `id:trans`); błędy do „Powtórki błędów” w `jl_neuro_mistakes` (`boardId:n`). Fiszki: `neuroVocabDecks()` (plansze + `GENERAL_TERMS`) → `openNeuroDeck` tworzy `state.material` z `id: null` i używa zwykłego `renderReady`. Zdania z lukami: `FILL_SETS` (luka `{a|b}`, `{@grupa:a}` = dowolna kolejność w grupie), `parseFillSentence`, `gradeFillBlanks`; ekran `screen-fill`. |
| `assets/stats.js` | „Statystyka": `STAT_TOPICS` (tematy → listy generatorów), `examGens()`, `parseNum`, `numClose`, `fmt`. Generator = `{ id, topic, title, make(used) }`; `make` losuje dane i zwraca `{ q, fig?, fields?: [{ label, ans, d, traps? }], choices?, correct?, hint, why }` (`d` = miejsca po przecinku: 0 dokładnie, inaczej ±1 na ostatnim; `traps` = typowe błędy → podpowiedź). Pytania pojęciowe: `bankGen`. UI w `app.js` (sekcja STATYSTYKA, ekran `screen-stats`): dobrze rozwiązane znikają, błędne wracają z nowymi liczbami; localStorage `jl_stats_best`, `jl_stats_mistakes`. |
| `assets/stats-lab.js` | „Statystyka → Laboratorium": `STAT_LABS` = `{ id, title, sub, icon, mount(host) }`; `mount` buduje interaktywny DOM/SVG (suwaki, przeciąganie, symulacje) + wyzwania (`challenges`). Ekran `screen-lab`. Poziom zadań (`STAT_LEVELS`, `setStatsLevel`) w `stats.js`, zapis w localStorage `jl_stats_level`; najlepsze wyniki per poziom (`id:poziom`). |
| `assets/stats-sense.js` | „Statystyka → Ćwiczenia” (prezentacja „Statystyka 2”): `SENSE_TOPICS` (19 zagadnień × 3 generatory), `senseMixGens`, `senseGenById`. Generator jak w `stats.js`, ale tylko wybór + `explain[i]` (wyjaśnienie każdej odpowiedzi, pokazywane po wyborze). `judge()` = „czy wynik z raportu jest realny?” (ok → „Tak” + fałszywe powody; !ok → prawdziwy powód + „Tak” + fałszywe). Pomocniki z `stats.js` przez `statsKit`. Silnik `startStats(id, title, gens, { lv: 2, plain, regen })` w `app.js`; błędy w tym samym `jl_stats_mistakes`. |
| `assets/percep.js` | „Intro to psychology → Zajęcia 2: Sensation & perception” (ćwiczenia z 2. zajęć, treść po angielsku): `PERCEP_DECKS` (fiszki → `state.material` z `id: null`), `PERCEP_FILL` (format `FILL_SETS`, lista w `renderFillList`), `PERCEP_TOPICS` (generatory jak w `stats-sense.js`, z `explain[i]`; silnik `startStats` z `opt.retryNote`/`againLabel`), `PERCEP_LABS` (jak `STAT_LABS`, wspólna trasa `#/lab/<id>` przez `ALL_LABS`). Logo z arkusza tylko opisane słowami. Nowe zajęcia = nowy plik + kafelek w `#psych-home` + wpis w `SUBJECTS`/`SUBJ_PARENT` i trasach. |
| `assets/sesja.js` | „Terminy” (menu konta → okno, `openTermsModal` w `app.js`, sekcja TERMINY): od v42 wspólne terminy z tabeli `shared_terms` (`DB.listTerms/createTerm/updateTerm/deleteTerm`, `state.terms`, `loadTerms()` po zalogowaniu). Każdy zalogowany dodaje, edytuje/usuwa swoje, admin (`app_authors`) wszystkie; trigger pilnuje autora, `author_name`/`updated_by_name` = podpis z formularza (localStorage `jl_nick:<uid>`). W `sesja.js`: daty sesji `SESJA.main/retake`, `TERM_KINDS`, `termsIcs` (plik .ics z przeglądarki), `sesjaFallbackTerms` (stara lista z wydruku, gdy baza nie odpowiada — bez edycji). Plan dopasowuje termin do zajęć po nazwie przedmiotu; „(wykład)”/„(ćwiczenia)” w nazwie zawęża rodzaj (`planExams`). Na telefonie okno jest arkuszem od dołu (`.modal-terms`). |
| `assets/plan.js` | Zakładka „Plan” (`#/plan`, `renderPlan` w `app.js`, sekcja PLAN ZAJĘĆ): plan grupy 2 (Psychologia II rok, zima 2026/27) z kalendarza ICS. `PLAN.days` = `[data, [[blok, "W1"/"C3", klucz przedmiotu, sala, prowadzący, { off?, note? }]]]`, bloki godzin w `SLOTS` (czas polski), nazwy w `SUBJ` (jak w `sesja.js` — terminy z `shared_terms` pokazują się przy zajęciach). Grupowanie w zjazdy (`planWeekends`), „teraz” w strefie Europe/Warsaw (`warsawNow`). Karta „Trwa teraz / Następne zajęcia”, minione zjazdy zwinięte. Nowy plan = podmień `PLAN.days` i uruchom `node tools/plan-ics.mjs` (odświeża `plan-gr2.ics` — subskrypcja kalendarza „Dodaj do Kalendarza”, `planCalendarHtml`; `sw.js` nie przechwytuje `.ics`). |
| `assets/config.js` | `JL_CONFIG` = `{ supabaseUrl, supabaseAnonKey }`. |
| `assets/styles.css` | Cały wygląd. Od v29 na końcu blok „szata Żywa” — tokeny kolorów (ciemny domyślnie, jasny w `prefers-color-scheme: light`), wypukłe przyciski (`--press`, `--brand-press`), pasek zakładek na dole (≤760 px), tryb skupienia (`body.is-focus`). Kolory tylko przez tokeny. Uwaga: CSP zabrania atrybutu `style="…"` w HTML — dynamiczne wartości ustawiaj przez `el.style.setProperty`. |
| `assets/fonts/` | Baloo 2 (nagłówki, przyciski) i Nunito (tekst), woff2 latin + latin-ext, licencja w `OFL.txt`, ładowane lokalnie (`font-src 'self'`). |
| Ikony | Sprite SVG na początku `<body>` w `index.html` (`<symbol id="i-…">`); w JS helper `ico("nazwa")`. Nie używaj emoji jako ikon interfejsu. |
| `sw.js` | Service worker: cache shellu (cache-first dla zasobów z `?v=`). |
| `manifest.webmanifest`, `assets/icons/` | PWA. Logo (od v41): ikony `icon-192/512`, `icon-maskable-512` (logo pomniejszone na tle, bezpieczna strefa), `apple-touch-icon` (180, bez przezroczystości), `favicon-32`, `logo-128` (w nagłówku, `img.brand-mark`) — wszystkie z jednego kwadratowego PNG. |
| `supabase/schema.sql` | Tabele `folders`, `materials`, `progress`, `audio_files`, `shared_terms` (też osobno w `supabase/terminy.sql` z wpisami startowymi), bucket `audio` + polityki RLS + trigger `touch_updated_at`. Idempotentny — wkleja się go do SQL Editor. |
| `supabase/functions/publish-material/index.ts` | Edge Function (Deno): publikuje materiał do „Od autora" (sekrety: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTHOR_USER_ID`). |
| `supabase/publish.mjs` | Skrypt Node do publikowania materiałów kluczem `service_role`. |
| `samples/` | Przykładowe pliki w obu formatach. |

## Model danych (skrót)

- `folders` — `user_id`, `name`, `parent_id` (zagnieżdżanie). Każdy użytkownik ma dwa
  foldery-korzenie kategorii: **„Fiszki"** i **„Testy ABCD"** (`ensureCategoryRootFolders`).
  Materiał przenosi się tylko w obrębie swojej kategorii.
- `materials` — `user_id`, `folder_id`, `title`, `type` (`"flashcards"` | `"test"`),
  `content` (surowy tekst w formacie poniżej), `tags`, `is_public`, `updated_at` (trigger). Publiczne czyta każdy;
  zwykły użytkownik nie może ustawić `is_public = true` (blokuje to RLS) — publikacja
  tylko przez `service_role` / Edge Function albo przez konto z `app_authors` (polityki `*_public_by_author`).
  „Moje materiały” pokazują tylko `is_public = false` (`listMyMaterials`). Podzakładki „Od autora”:
  `PUB_SECTIONS` (Materiały / Testy i Egzaminy z poprzednich lat) — egzamin = znacznik `egzaminy` w `tags` (`pubSectionOf`, `withPubSection`). Przedmiot = znacznik `przedmiot:Nazwa_z_podkreśleniami` (`pubSubjectOf`, `withPubSubject`); od v46 materiały autora są też na listach Fiszek/Testów (`myPubItems`, `pubRow`, chipy `renderMyChips`, `state.my.src`/`state.my.subj`). Od v47 przedmiot = folder w „Od autora” (`state.pub.folder`, trasa `#/od-autora[/egzaminy]/folder/<nazwa>`, `pubFolders`, `renderPubCrumbs`); puste foldery admina w tabeli `author_folders` (`DB.listAuthorFolders/createAuthorFolder/deleteAuthorFolder`, `loadAuthorFolders`); admin przenosi materiał (`openPubMovePicker` = zmiana znacznika), usunięcie folderu zdejmuje znacznik z jego materiałów; „Dodaj do moich” = `openCopyPicker` (folder jak u autora albo inny), cały folder `copyPubFolderToMine`. Domyślne foldery semestru u każdego: `SEMESTER_FOLDERS` w `plan.js` → `ensureSemesterFolders` (raz na semestr, `jl_sem_folders:<uid>`).
- `audio_files` — MP3 z aplikacji mobilnej: `title`, `folder`, `path` (klucz w prywatnym
  buckecie Storage `audio`, zawsze `<user_id>/…`), `size_bytes`; upsert po `(user_id, path)`.
  Nagrania kont z `app_authors` (sprawdzane funkcją `is_author()`, security definer) widzą
  wszyscy zalogowani — w UI sekcje „Od autora · folder”; usuwać je (oraz dodawać/edytować/usuwać publiczne `materials`: `editMaterial(id, { isPublic: true })`, `#btn-new-public`) może tylko
  konto z `app_authors` (`state.isAdmin` z RPC `is_author`, polityki `*_by_author` w schema.sql).
  Odtwarzanie przez podpisany URL (`/storage/v1/object/sign/…`, 1 h); CSP ma `media-src`
  dla Supabase.
- `text_files` — TXT z aplikacji mobilnej dla ElevenReadera: `title`, `folder`, `content`
  (tekst wprost w tabeli, ≤ 2 mln znaków), `size_chars`; upsert po `(user_id, folder, title)`.
  RLS jak w `audio_files` (swoje + autora). UI: zakładka Audio → przełącznik „TXT · ElevenReader”
  (`showAudioView`, `renderTexts`, lista bez treści, treść pobierana przy otwarciu).
  „Dodaj tekst” (`openAddTexts`, `DB.upsertTexts`): pliki .txt/.md/.docx (`readDocxText` — ZIP przez `DecompressionStream`, bez bibliotek) albo wklejony tekst; upsert po `(user_id, folder, title)` jak z aplikacji.
- `mobile_inbox` — skrzynka „📱 Na telefon”: `(user_id, material_id)` PK, `sent_at`; upsert z web
  (`sendToPhone`, akcje „Na telefon” / „Wyślij folder na telefon” w `app.js`). Aplikacja mobilna czyta swoje wpisy
  i pamięta lokalnie, które `sent_at` już pobrała (więc działa na kilku telefonach). RLS: tylko swoje wiersze,
  materiał musi być widoczny dla użytkownika (własny lub publiczny).
- „Nowe materiały” (sekcja NOWOŚCI w `app.js`; od v45 jeden wiersz `#news-box` na Starcie, lista w oknie `openNewsSheet`): `DB.listNews(since)` czyta
  `materials` (is_public), `audio_files`, `text_files` z `updated_at > since`, bez własnych wierszy (autor nie widzi swoich).
  Stan per konto w localStorage `jl_news:<uid>` = `{ since, hidden: { "m:/a:/t:<id>": updated_at } }`; „Idź tam” ustawia
  `_newsFocus`, a `renderAudio`/`renderTexts` podświetlają wiersz `li[data-nid]` (`flashNewsFocus`). Bez zmian w bazie.
- `progress` — postęp: `material_id`, `card_key`, `mode`
  (`classic` | `exam` | `flash` | `nauka` | `przeglad`), `passed`, `difficulty`
  (`none`/`easy`/`hard`), `times_shown`; upsert po `(user_id, material_id, card_key, mode)`.
  `card_key` to
  hash FNV-1a z przodu i tyłu (`cardKey` w `app.js`), więc postęp przetrwa zmianę
  kolejności, ale zmiana treści karty go zeruje. Postęp jest osobny dla każdego trybu.
  Zapis jest buforowany i wysyłany paczkami; niewysłany trafia do localStorage
  (`jl_pending_progress`) i jest dosyłany później.

## Formaty treści (parsowane w `parsers.js`)

Test ABCD — bloki po 6 linii (+ opcjonalnie notatka):
```
Q: pytanie
A: ...
B: ...
C: ...
D: ...
CORRECT: B          # lub kilka: "A, C" / "A C" / "AC" → wielokrotny wybór
EXPLAIN: notatka    # opcjonalnie; też WYJAŚNIENIE: / NOTE: / NOTATKA:
```
Fiszki — jedna na linię: `przód;tył[;tagi[;notatka]]`.

## Tryby nauki

- Testy: **Quiz klasyczny** (`startClassic`), **Sesja testowa** (`startExam`),
  **Fiszki** (`startGrade` z ocenami Powtórz / Trudne / Dobre / Łatwe). Tablica `TEST_MODES`.
- Fiszki: **Nauka** i **Przegląd** (oba przez `startGrade`, różna konfiguracja w `GRADE_CFG`).
  Tablica `FLASH_MODES`. Przeglądanie bez oceniania: `startBrowse`.
- Reset postępu: `RESET_GROUPS` / `doReset`.

## Wydanie nowej wersji — WAŻNE

Cache-busting przez `?v=N` + wersja cache service workera. Przy każdej zmianie
frontendu podbij numer (obecnie **52**) we wszystkich miejscach naraz:

1. `index.html` — `?v=N` przy `styles.css` i `assets/app.js`,
2. `assets/app.js` — `?v=N` w importach `parsers.js`, `supabase.js`, `sesja.js` i `plan.js`, w dynamicznych importach w `loadCourses()` (`neuro.js`, `stats.js`, `stats-lab.js`, `stats-sense.js`, `percep.js`) oraz `APP_VERSION`; `stats-sense.js` — `?v=N` w imporcie `stats.js`,
3. `assets/supabase.js` — `?v=N` w imporcie `config.js`,
4. `sw.js` — stała `VERSION` (nowy plik JS dopisz też do listy `SHELL`).

Sprawdzenie: `grep -rn "?v=" index.html assets/*.js sw.js` oraz `grep -n VERSION sw.js` —
wszędzie ten sam numer. Bez tego użytkownicy (zwłaszcza PWA) dostaną stary kod z cache.

## Uruchomienie i testowanie

- Lokalnie: `python3 -m http.server 8000` w katalogu repo → http://localhost:8000
  (`file://` nie działa — moduły ES i Auth wymagają http).
- Nie ma testów automatycznych ani lintera — weryfikacja ręczna w przeglądarce.
  Minimum po zmianie: logowanie, otwarcie materiału każdego typu, przejście jednego
  trybu, edycja/zapis materiału, brak błędów w konsoli.
- Zmiany w `supabase/schema.sql` nie aplikują się same — trzeba je wkleić w Supabase
  SQL Editor (pisz je idempotentnie: `if not exists`, `drop policy if exists`).

## Kursy ładowane leniwie, offline, edytor-formularz (v50)

- Moduły kursów (`neuro.js`, `stats*.js`, `percep.js`) nie są importowane statycznie: `loadCourses()` w `app.js`
  wczytuje je przy pierwszym wejściu (`showSubject`, `applyRoute` dla kursów i `#/lab/<id>`) i przypisuje do zmiennych
  `let` o tych samych nazwach. Kod używający ich musi być osiągalny dopiero po `loadCourses()` (`coursesReady`).
- Offline: `rest()` w `supabase.js` zapisuje każdy udany GET (i `rpc/is_author`) w Cache Storage `jl-data-v1`
  (klucz z `user_id`), a przy błędzie sieci oddaje zapisaną kopię i wysyła zdarzenie `jl-offline` (plakietka `#offline-pill`).
  `signOut` czyści tę pamięć. Postęp offline: bufor `jl_pending_progress` + `listProgressMerged` (nakłada niewysłane oceny).
- Konto autora: `state.isAdmin` startuje z localStorage `jl_admin:<uid>`, `DB.isAuthor()` sprawdza w tle.
- Foldery semestru: znacznik „utworzone” w `user_metadata.jl_sem_folders` (`DB.updateUserData`), wspólny dla urządzeń.
- Edytor: tryb Formularz/Tekst (`edMode`, localStorage `jl_ed_mode`); formularz przepisuje `#ed-content` przy każdej
  zmianie (`edSerialize`), z tekstu do formularza tylko gdy cała treść pasuje do formatu (`edParse`).

## Wygoda na liście i w quizie (v51)

- Quiz klasyczny: po złej odpowiedzi tylko „Dalej” (`#btn-rate-next`, `showClassicRating`), pytanie wraca jako ABCD;
  Trudne/Łatwe tylko po dobrej. Etykieta niezaznaczonej poprawnej odpowiedzi z `data-tag` („poprawna” / „pominięta” przy wielokrotnym).
- Postęp na listach: localStorage `jl_prog:<uid>` = `{ id: { t, p: { tryb: zaliczone } } }` (`saveProgSummary` w `loadModeProgress`
  i `persistProgress`, `progSummary`, `progLabel`) — liczone na tym urządzeniu. `progMode()` mapuje `tflash` → `flash`
  (wcześniej tryb „Fiszki” w teście czytał zły tryb i nie pomijał zaliczonych).
- `libCard({ progress, play, dim })`: pasek postępu, przycisk ▶ (`quickStart` = `openMaterial` + `#btn-start` w ostatnim trybie
  z `jl_recent:<uid>`), wyszarzenie. Foldery: `folderCounts` (własne z `DB.listMyMaterialRefs` + od autora z przedmiotu).
- Start: „Ostatnio uczone” (`renderRecent`, `#start-recent`, do 3 pozycji poza kartą „Kontynuuj”); `#tab-start.is-returning` chowa opisy kafelków.
- Logowanie: przycisk „pokaż hasło” (`#btn-pass-show`).

## Szata „Naklejki” (v52)

- Tokeny na początku bloku v29 w `styles.css`, reguły szaty w bloku „v52” na końcu pliku. Karta = `--surface` + kontur `--lw`/`--line` + twardy cień `--shadow-sm`;
  zaznaczenie = `--st-yellow`, główny przycisk = `--st-pink`; na pełnych kolorach `--st-*` tekst zawsze `--st-ink`.
- Tło strony jest kolorowe (jasny motyw: niebieskie, w nauce `body.is-focus` żółte; ciemny: granat). Tekst wprost na tle bierze `--page-*`,
  tekst na kartach `--p-*`. **Nowy element z tekstem poza kartą dopisz do listy „Tekst wprost na kolorowym tle strony”**, inaczej będzie nieczytelny w jasnym motywie.
- `theme-color` w jasnym motywie zmienia `showScreen` (`#theme-light`). Werdykt po odpowiedzi w quizie: `#rate-verdict`, `#test-rating.is-bad`.
- Start: karta „Ucz się dalej” (`renderContinueCard`, stos kart = `::before`/`::after`), podtytuł `#start-sub`; od 900 px dwie kolumny.

## Historia przeglądarki (wstecz/dalej)

Sekcja „HISTORIA PRZEGLĄDARKI” w `app.js` (zaraz po `showScreen`). `currentRoute()` liczy hash z bieżącego
stanu, `parseRoute`/`applyLibRoute` odtwarzają widok przez te same funkcje co kliknięcia. Funkcje zmieniające
widok wołają `scheduleSync()` (showScreen, switchTab, loadMy, renderPublic, showAudioView, showSubject,
showNeuroView, showStatsView, openModal/closeModal) — nowy widok biblioteki = nowy wpis historii.
Nauka/edytor (`ACTIVITY_SCREENS`, stan `jlAct`) i okna (`jlModal`) to wpisy tymczasowe: wyjście przyciskiem
w aplikacji robi `history.back()`, nauka→nauka podmienia wpis. Nowy przełącznik widoku w bibliotece = dopisz go
do `currentRoute`/`parseRoute`/`applyLibRoute` i wywołaj `scheduleSync()`.

## iPhone / Safari

- `IS_IOS` / `IS_APPLE` / `IS_STANDALONE` na początku `app.js`. iPhone nie ma `beforeinstallprompt` — instrukcja
  „Udostępnij → Do ekranu początkowego” (`openInstallHint`, raz po zalogowaniu: `jl_install_hint`, potem menu konta).
- Pola tekstowe na iOS mają 16 px (`@supports (-webkit-touch-callout: none)` na końcu `styles.css`) — mniej = Safari przybliża stronę.
  Pola odpowiedzi (Neuro EN, luki, wpisywanie w teście) mają `autocorrect="off"`.
- `--kb` = wysokość klawiatury z `visualViewport` (okna dialogowe nad klawiaturą). `apple-touch-icon.png` bez przezroczystości (iOS wypełnia ją czernią).

## Konwencje

- Styl kodu: zwięzły vanilla JS, helpery `$` / `$$`, globalny obiekt `state`,
  funkcje `renderX()` budujące DOM. Trzymaj się istniejącego stylu i gęstości komentarzy.
- Komunikaty dla użytkownika: `showToast(msg, kind)`; potwierdzenia: `modalConfirm` /
  `modalPrompt` (nie `alert`/`confirm`).
- Commity: krótkie, jednolinijkowe (dotychczas po angielsku, np. „add multiple answers").
- Po zmianach zaktualizuj `README.md` (opis funkcji) i w razie potrzeby ten plik.
