# J-Learner — fiszki i testy ABCD (aplikacja z kontami)

Prawdziwa aplikacja webowa: użytkownik zakłada konto, **zapisuje swoje fiszki i testy
w folderach**, i korzysta z materiałów **udostępnionych przez autora**. Frontend jest
statyczny (idealny pod GitHub Pages), a konta i dane trzyma **Supabase** (darmowy plan).

## Co potrafi

- **Konta** (e-mail + hasło) — logowanie i rejestracja.
- **Układ (od v45)** — pasek zakładek: **Start · Fiszki · Testy · Słuchaj · Plan**.
  **Start** pokazuje, co dziś: trwające/następne zajęcia, „Kontynuuj naukę”, najbliższy termin,
  jeden wiersz „N nowych materiałów od autora → Zobacz” (lista w oknie) i drogowskazy do
  Fiszek, Testów, „Od autora”, **Kursów** (dawne „Przedmioty”) i Słuchaj (dawne „Audio”: Nagrania · Teksty).
  Przy pierwszym logowaniu na urządzeniu okno **„Jak to działa”** (3 karty; potem w menu konta).
  Terminy są na Starcie i nad planem zajęć (menu konta: dyski i linki). Stare adresy `#/moje/…`,
  `#/przedmioty/…`, `#/audio` nadal działają.
- **Fiszki / Testy z przedmiotami (od v46)** — u góry chipy: **Wszystkie** + przedmioty (własne foldery
  pierwszego poziomu i przedmioty autora) oraz źródło **Moje i od autora / Tylko moje / Tylko od autora**.
  Materiały „Od autora” są na tej samej liście co własne (sekcje „Od autora” i „Egzaminy z poprzednich lat”),
  z akcjami Otwórz / Dodaj do moich (kopia trafia do folderu przedmiotu, jeśli istnieje) / Na telefon.
  Przedmiot materiału autora = znacznik `przedmiot:Nazwa_z_podkreśleniami` w `tags`; admin ustawia go w edytorze
  (pole „Przedmiot”), a aplikacja na telefon wysyła nazwę folderu talii/testu.
- **Moje materiały** — foldery (zagnieżdżone), tworzenie/edycja/usuwanie testów i fiszek,
  wbudowany edytor z wykrywaniem formatu, import z pliku. Od v50 edytor ma dwa tryby: **Formularz**
  (pole na pytanie, cztery odpowiedzi z kwadracikiem „poprawna”, wyjaśnienie; przy fiszkach przód / tył / notatka)
  i **Tekst** (format Q:/A:… albo przód;tył). Formularz zapisuje ten sam tekst, więc telefon i pliki działają bez zmian. Nowe konto dostaje dwa
- **Foldery materiałów** — folder wybierasz **w edytorze** (pole „Folder”) przy tworzeniu i edycji materiału, albo szybko przyciskiem **↪** w wierszu materiału. Wybór „góra sekcji” = materiał poza folderem (usunięcie z folderu). Przenosić można tylko w obrębie tej samej sekcji (Fiszki / Testy ABCD).
  domyślne foldery: **Testy ABCD** i **Fiszki**.
- **Od autora** — publiczne materiały, które publikujesz; każdy może je otworzyć lub
  „skopiować do moich". Konto admina (z tabeli `app_authors`) ma tu przycisk **„+ Materiał”**
  (wklejanie/tworzenie testów i fiszek wprost do „Od autora”), a w menu **⋯** „✎ Edytuj” i
  **„✕ Usuń z „Od autora””** (z potwierdzeniem); usuwanie działa też dla nagrań i tekstów
  „Od autora · …” w zakładce Audio. Sekcje są rozdzielone: materiały „Od autora” nie pojawiają
  się w „Moich materiałach”, a to, co admin tworzy w „Moich”, zostaje prywatne.
  Wymaga sekcji „Admin: »Od autora«” z `supabase/schema.sql`.
  **Foldery „Od autora”** (v47) = przedmioty: admin dodaje („Nowy folder”) i usuwa foldery
  (materiały z usuniętego trafiają do „Bez folderu”) oraz przenosi materiały („Przenieś do folderu”).
  „Dodaj do moich” pyta, gdzie zapisać kopię: w folderze jak u autora (tworzy go, jeśli go nie masz)
  albo w wybranym; w menu folderu jest też „Dodaj cały folder do moich”. Wymaga tabeli
  `author_folders` (sekcja „Foldery »Od autora«” w `supabase/schema.sql`).
- **„Nowe materiały”** (wiersz na Starcie, lista w oknie) — zalogowany użytkownik widzi, co autor dodał
  lub zmienił: fiszki i testy „Od autora” (**Dodaj do moich** = kopia do własnych, **Otwórz**),
  nagrania MP3 (**Idź tam** / **Odtwórz**) i teksty dla ElevenReadera (**Idź tam** — zakładka Audio
  z podświetlonym wierszem). Każdą pozycję można ukryć ✕ albo „Ukryj wszystkie”; stan „widziane”
  jest zapisany w przeglądarce dla danego konta. Za pierwszym razem pokazuje nowości z 7 dni.
  „Od autora” ma dwie podzakładki: **Materiały** i **Testy i Egzaminy z poprzednich lat**;
  admin wybiera zakładkę w edytorze (pole „Zakładka w »Od autora«”) i może przenosić materiał
  edycją. Egzaminy rozpoznaje znacznik `egzaminy` w kolumnie `tags`.
- **Strzałki wstecz/dalej przeglądarki** (i gest „wstecz” na telefonie) przechodzą między
  zakładkami, folderami, sekcjami i modułami (np. Statystyka → Laboratorium / Zadania / Ćwiczenia),
  zamykają okna i wychodzą z nauki do listy, z której ją zaczęto. Widok jest w adresie
  (`#/moje/testy/<folder>`, `#/od-autora/egzaminy`, `#/przedmioty/statystyka/cwiczenia`,
  `#/material/<id>`, `#/lab/<id>`), więc odświeżenie i link wracają w to samo miejsce.
- **Tryby nauki** (jak w aplikacji mobilnej) — wybierane przy starcie materiału:
  - testy ABCD: **Quiz klasyczny** (ABCD → wpisywanie z pamięci, powtarza aż opanujesz; przełącznik „Wpisywanie z pamięci: wył.” w trakcie quizu sprawia, że „Łatwe” od razu zalicza pytanie),
    **Sesja testowa** (ABCD, wynik na końcu, powtórka błędnych), **Fiszki**
    (pokaż odpowiedź → Powtórz / Trudne / Dobre / Łatwe);
  - fiszki: **Nauka** (przerabiasz całość, karta wraca aż „Łatwe") i **Przegląd**
    (szybka powtórka — „Dobre" lub „Łatwe" kończy kartę).
- **📱 Na telefon** — w menu „⋯” materiału (w „Moich materiałach” i w „Od autora”) oraz
  folderu („Wyślij folder na telefon”, razem z podfolderami). Materiał trafia do skrzynki
  (tabela `mobile_inbox`), a aplikacja mobilna J-Learner (zalogowana na to samo konto)
  pokazuje w zakładkach Fiszki / Testy pasek „Nowe z J-Learner web” z przyciskiem „Pobierz”.
  Ponowne wysłanie aktualizuje materiał w telefonie (postęp niezmienionych kart zostaje).
  Wymaga uruchomienia sekcji SKRZYNKA „NA TELEFON” z `supabase/schema.sql`.
- **Menu konta** — kółko z inicjałem w prawym górnym rogu: e-mail, **Dysk Jacka** i **Dysk roku**
  (foldery na Google Drive), **Ważne linki** (Portal studenta, Euczelnia, Plan zajęć, Ogłoszenia WNS dla zaocznych, WNS Terminy zaliczeń, Zasoby online UG, Ebooki online), **Terminy** — wspólna lista egzaminów, zaliczeń, kolokwiów i deadline’ów: każdy zalogowany dodaje terminy (przedmiot, rodzaj, data albo „w sesji”/„brak”, godzina, notatka) i edytuje swoje, admin poprawia i usuwa każdy; widać, kto dodał i kto zmienił; odliczanie dni, minione zwinięte, przycisk „Do kalendarza (.ics)” i link „WNS Terminy zaliczeń” (oficjalna strona egzaminów i zaliczeń dla niestacjonarnych). Dane w tabeli Supabase `shared_terms` (`supabase/terminy.sql`); bez połączenia pokazuje się stara lista z `assets/sesja.js`
- **Plan zajęć** (zakładka „Plan”): plan grupy 2 — zjazdy z dniami i godzinami, wykłady i ćwiczenia w innych kolorach, sala i prowadzący, odwołane przekreślone, karta „Trwa teraz / Następne zajęcia”, przy zajęciach terminy z „Terminów” (wspólnej listy); dane w `assets/plan.js`.
  „Dodaj do Kalendarza” subskrybuje `plan-gr2.ics` (iPhone: `webcal://`, inne: Kalendarz Google), więc zmiany planu same trafiają do kalendarza; „Plik .ics” pobiera jednorazowo
  i **Wyloguj**.
- **Wygląd (v52)** — szata „Naklejki”: kolory z logo (niebieskie tło, w nauce żółte), karty
  i przyciski z grubym konturem jak naklejki, jeden zestaw ikon SVG, czcionki Baloo 2 i Nunito dołączone
  do strony, motyw jasny i ciemny według ustawień systemu. Na telefonie zakładki są na dole
  ekranu, a „+” w rogu dodaje materiał albo folder. W czasie nauki (test, fiszki, Neuro EN,
  Statystyka) działa tryb skupienia: bez nagłówka, z ✕ i przyciskami przy dolnej krawędzi.
- **Kontynuuj naukę** — nad biblioteką karta z ostatnio rozpoczętą sesją (materiał, tryb,
  ile zostało do zaliczenia); zapamiętywana lokalnie w przeglądarce.
- **Audio** — zakładka z nagraniami MP3 wysłanymi z aplikacji mobilnej (AI Lab →
  „Wyślij MP3 do J-Learner web”): lista pogrupowana w foldery, odtwarzacz z tempem
  0.8–2×, automatycznie gra kolejny plik (np. następny rozdział), pobieranie i usuwanie.
  Odtwarzacz to pasek u dołu ekranu — gra dalej po przejściu do innej zakładki (✕ zatrzymuje).
  Pliki leżą w prywatnym buckecie Supabase Storage `audio`, każdy widzi swoje, a nagrania
  konta autora (tabela `app_authors`) widzą wszyscy zalogowani w sekcjach „Od autora · …”
  (odsłuch i pobieranie; usuwać może tylko admin). Wymaga uruchomienia aktualnego `supabase/schema.sql`
  (sekcja AUDIO) i dopisania swojego konta do `app_authors` (polecenie w komentarzu tam).
  Przełącznik **MP3 / TXT · ElevenReader**: w widoku TXT są teksty wysłane z aplikacji
  (AI Lab → „Wyślij TXT do J-Learner web”, przy podsumowaniu słownym i notatce) z instrukcją,
  jak słuchać ich w ElevenReaderze. Przy każdym pliku: podgląd, Udostępnij (na telefonie —
  prosto do ElevenReadera), Kopiuj tekst, Pobierz .txt, Usuń. Treść leży w tabeli
  `text_files` (sekcja TEKSTY w `supabase/schema.sql`), teksty autora widzą wszyscy zalogowani.
  Przycisk **Dodaj tekst** dodaje teksty ze strony: pliki `.txt` / `.md` / `.docx` (kilka naraz;
  na telefonie wprost z Dysku Google w oknie wyboru pliku, TXT w UTF-8 albo Windows-1250)
  albo wklejony tekst, do wybranego folderu (podpowiadany z nazwy pliku AI Lab `<nazwa>_streszczenie_NN`).
  Ten sam tytuł w tym samym folderze zastępuje tekst. Dodane przez konto autora widzą wszyscy.
- **Przedmioty** — zakładka z przedmiotami: **Intro to psychology** (sekcje zajęć) i **Statystyka**.
  Intro to psychology → **Zajęcia 1: Neuro EN** (niżej) i **Zajęcia 2: Sensation & perception**
  (materiał z drugich ćwiczeń, po angielsku):
  - **Fiszki** — słowniczek 12 pojęć (progi, adaptacja, zmysły), pojęcia z arkusza (top-down, uwaga,
    McGurk, neuropatia bólowa) i zasady Gestalt; z tyłu definicja, w notatce polski odpowiednik,
  - **Ćwiczenia** — 8 zagadnień (definicja ↔ pojęcie, który zmysł, próg czy adaptacja, wrażenie czy
    spostrzeżenie, Gestalt na rysunkach i w logo, top-down, uwaga i złudzenia, „sprawdź odpowiedź z arkusza”);
    po każdej odpowiedzi wyjaśnienie, dlaczego jest dobra albo zła; sprawdzian mieszany i powtórka błędów,
  - **Zdania** — definicje i najważniejsze myśli z arkusza do uzupełnienia,
  - **Lab** — eksperymenty: własny próg różnicy (metoda schodkowa), powidok (adaptacja), złudzenie Müller-Lyera.
- **Neuro EN** (Intro to psychology → Zajęcia 1) — nauka angielskich nazw struktur mózgu i neuronu (np. dla psychologów).
  Plansze (własne rysunki SVG): mózg — widok boczny, mózg — przekrój pośrodkowy
  (z hipokampem, korą, pniem i rdzeniem), neuron, synapsa, typy neuronów (kształt i funkcja)
  oraz podziały układu nerwowego (CNS/PNS, somatyczny/autonomiczny, współczulny/
  przywspółczulny, aferentny/eferentny). Trzy tryby:
  - **Wpisz nazwy** — wpisujesz nazwę przy numerze, `Enter` sprawdza; dobrze podpisane
    znikają z listy, zostają coraz trudniejsze. Wielkość liter, spacje, myślniki i apostrofy
    nie mają znaczenia, synonimy są akceptowane (np. *Sylvian fissure* = *lateral sulcus*),
    drobna literówka = „prawie”.
  - **Połącz nazwy** — pula nazw do połączenia z numerami na rysunku (nazwa → numer albo
    numer → nazwa); dobrze połączone znikają.
  - **Tłumacz** — EN → PL lub PL → EN, struktura podświetlona na rysunku.
  - **Powtórka błędów** — karta na górze listy plansz: zbiera struktury pomylone w dowolnym
    trybie na wszystkich planszach i pyta o nie w losowej kolejności (rysunek z podświetlonym
    numerem, wpisujesz nazwę EN); dobra odpowiedź usuwa strukturę z powtórki.
  - **Fiszki** (przełącznik „Plansze / Fiszki” na górze zakładki) — talie słówek EN → PL:
    wszystkie słówka (bez powtórek), osobno każda plansza i „Pojęcia ogólne” (neurony,
    potencjały, neuroprzekaźniki, istota szara/biała…). Działają na zwykłym silniku fiszek
    (Nauka / Przegląd, „Odwróć strony” = PL → EN); postęp nie jest zapisywany w bazie.
  - **Zdania** (trzecia opcja przełącznika) — uzupełnianie luk w zdaniach z arkusza
    „The Nervous System” (dwa zestawy: zdania 1–4 i 5–9, z bankiem słów). Wpisujesz albo
    klikasz słowo z banku; „Sprawdź” ocenia tylko wypełnione luki, dobre się blokują, pod
    złymi pojawia się poprawna odpowiedź. Opcja „Bez banku słów” dla trudniejszej wersji.
    Nowe zestawy dodaje się w `FILL_SETS` (`assets/neuro.js`, luka = `{odpowiedź|synonim}`).
  Wszędzie: „Popraw błędne”, wymowa 🔊 (synteza mowy przeglądarki), opcjonalna podpowiedź
  po polsku. Nowe plansze dodaje się w `assets/neuro.js`; najlepsze wyniki zapisują się
  lokalnie w przeglądarce.
- Skróty klawiszowe: ABCD `1`–`4`, `Enter`, `S`; oceny fiszek `Spacja`, `1`–`4`.
- **Wyszukiwarka i sortowanie** w bibliotece (filtr po tytule, Nazwa A–Z / Ostatnio zmienione).
- **Reset hasła** — link „Nie pamiętasz hasła?" wysyła e-mail; po kliknięciu w link
  ustawiasz nowe hasło i logujesz się automatycznie. Wymaga ustawienia **Site URL**
  w Supabase (Authentication → URL Configuration) na adres wdrożonej strony.
- **PWA** — aplikację można zainstalować na ekranie głównym telefonu (manifest + ikony; logo „JL” z gwiazdkami od v41);
  service worker cache'uje shell aplikacji, więc otwiera się także offline.
- **Wygoda (v51)** — w Quizie klasycznym po złej odpowiedzi jest jeden „Dalej” (pytanie wraca samo); na listach postęp
  „x/y opanowane” z paskiem i przycisk ▶ (nauka od razu w ostatnim trybie); przy folderach liczba materiałów, puste wyszarzone;
  na Starcie „Ostatnio uczone”; przy logowaniu „pokaż hasło”. Naprawione: tryb „Fiszki” w teście nie pomijał zaliczonych pytań.
- **Nauka bez internetu** (od v50) — każda lista i każdy otwarty materiał zostaje w pamięci urządzenia
  (Cache Storage, osobno dla konta, czyszczone przy wylogowaniu). Bez sieci w nagłówku jest plakietka „Offline”,
  działają materiały otwarte wcześniej, a oceny czekają w kolejce i wysyłają się po powrocie sieci.
  Na iPhonie (brak przycisku „Zainstaluj”) przy pierwszej wizycie i w menu konta → „Dodaj do ekranu
  początkowego” jest instrukcja „Udostępnij → Do ekranu początkowego”; na Androidzie ta pozycja otwiera
  natywne okno instalacji.
- **iPhone / Safari** — pola tekstowe bez przybliżania strony (16 px), bez autokorekty w polach odpowiedzi,
  okna dialogowe nad klawiaturą, wymowa 🔊 z brytyjskim głosem od pierwszego dotknięcia, tytuł nagrania
  i ⏮ ⏭ na ekranie blokady.
- **Odporny zapis postępu** — oceny kart są buforowane i wysyłane paczkami; niewysłany
  postęp trafia do localStorage i dosyła się po powrocie sieci lub ponownym otwarciu.
- **Zapis postępu** — co zaliczysz w danym trybie, zapisuje się na koncie (Supabase).
  Kolejna sesja rusza od niezaliczonych. Postęp jest **osobny dla każdego trybu** i można
  go **zresetować** (na ekranie startu): dla testów *Quiz klasyczny / Sesja testowa /
  Fiszki / Wszystko*, dla fiszek *Nauka / Przegląd / Wszystko*. (Bez harmonogramu
  spaced repetition — trzymamy tylko „zaliczone”.)

- **Statystyka** — moduł do statystyki opisowej (psychologia), w trzech częściach:
  - **Ćwiczenia** (do prezentacji „Podstawy statystyki psychologicznej 2” i listy na kolokwium) — „czy ten
    wynik jest w ogóle realny?”: dane + wynik „z raportu” (czasem dobry, często absurdalny, np. mediana
    większa od maksimum, r = 1,3, z dodatnie dla wyniku poniżej średniej). Student wybiera ocenę z
    uzasadnieniem i dostaje wyjaśnienie, dlaczego jego odpowiedź jest dobra albo zła. 19 zagadnień ×
    3 ćwiczenia (liczby losowane), sprawdzian mieszany i powtórka błędów.
  - **Laboratorium** — sześć interaktywnych, wizualnych wyjaśnień: Σ jako pętla (suwaki granic,
    liczenie krok po kroku), rozkład liczebności na żywo (klikane wyniki → tabela, histogram,
    przedziały z granicami dokładnymi), huśtawka średnia vs mediana (przeciągane punkty, wynik
    skrajny), kształt rozkładu (suwak skośności z M/Me/Mo, kurtoza na tle normalnego),
    strzelnica estymatorów (powtarzane badanie: obciążenie, skuteczność, zgodność) i braki
    danych (losowe vs nielosowe braki, imputacja dominantą). Każde ma krótkie wyzwania.
  - **Zadania** na trzech poziomach: Start (mniej danych, podpowiedź od razu), Średni,
    Ekspert (więcej danych, bez podpowiedzi). Tematy:
  zapis i operator Σ, rozkład liczebności, przedziały klasowe i histogram, skośność i kurtoza,
  estymatory i ich cechy, średnia/mediana/dominanta, braki danych, plus **test mieszany**.
  Liczby w zadaniach są losowane przy każdym podejściu, więc sprawdzają metodę, a nie
  zapamiętany wynik. Rodzaje zadań: obliczenia krok po kroku (np. pozycja mediany → mediana),
  odczyt z wykresów (histogram, kształt na tle rozkładu normalnego, oszacowania z powtórzonych
  badań wokół μ), znajdowanie błędu w cudzym rozwiązaniu lub tabeli, wybór miary do sytuacji.
  Dobrze rozwiązane zadanie znika; błędne pokazuje rozwiązanie i wraca z nowymi liczbami.
  Przy typowych pomyłkach (np. mediana z nieuporządkowanych danych, proporcja zamiast procentu)
  aplikacja mówi, na czym polega błąd. Wynik „za pierwszym razem” i „Powtórka błędów” są
  zapisywane lokalnie w przeglądarce.

## Uruchomienie lokalnie

Statyczne pliki — wystarczy serwer HTTP:

```bash
cd j-learner-web
python3 -m http.server 8000   # http://localhost:8000
```

(Logowanie/dane wymagają adresu `http(s)://`, nie `file://`.)

## Konfiguracja backendu (Supabase, darmowe)

Pełna instrukcja: **`supabase/README.md`**. W skrócie:

1. Załóż projekt na supabase.com.
2. **SQL Editor** → wklej `supabase/schema.sql` → **Run** (tworzy tabele + reguły RLS).
3. **Project Settings → API** → skopiuj *Project URL* i *anon key* do `assets/config.js`.
4. (Na start) wyłącz potwierdzanie e-maila w **Authentication → Providers → Email**.
5. Dla resetu hasła: w **Authentication → URL Configuration** ustaw **Site URL** na adres
   strony (np. `https://twojlogin.github.io/j-learner-web/`) i dodaj ten sam adres do
   **Redirect URLs** — aplikacja podaje go jako `redirect_to`, więc tam trafia link z e-maila.

`anon key` jest publiczny z założenia — bezpieczeństwa pilnują reguły **RLS** w bazie
(każdy widzi tylko swoje dane; materiały publiczne czyta każdy; zwykły użytkownik nie
może nic opublikować globalnie).

## Wdrożenie na GitHub Pages

To czysta statyka — **Settings → Pages → Deploy from a branch** (`main`, katalog `/root`).
Plik `assets/config.js` możesz spokojnie zacommitować (zawiera tylko publiczny URL i anon
key). Po wypchnięciu na `main` strona aktualizuje się sama.

## Wydanie nowej wersji (checklist)

Frontend to moduły ES z cache-bustingiem `?v=N` oraz service worker z własną wersją cache.
Przy każdym wydaniu podbij numer wersji w **czterech** miejscach:

1. `index.html` — `?v=N` przy `styles.css` i `assets/app.js`,
2. `assets/app.js` — `?v=N` w importach `parsers.js`, `supabase.js`, `sesja.js`, `plan.js`, w `loadCourses()` (neuro, stats, stats-lab, stats-sense, percep) i stała `APP_VERSION`,
3. `assets/supabase.js` — `?v=N` w imporcie `config.js`,
4. `sw.js` — stała `VERSION` (zmienia nazwę cache i wymusza odświeżenie shellu).

Szybka weryfikacja: `grep -rn "?v=" index.html assets/*.js sw.js` — wszystkie wpisy
powinny mieć ten sam numer.

## Publikowanie materiałów „od autora" (Twoje API)

Supabase daje gotowe REST API. Materiały publiczne dodajesz kluczem `service_role`
(omija RLS) — zwykłym `POST`-em, łatwym do wpięcia w Twój pipeline. Gotowy przykład
(`curl` oraz skrypt `node publish.mjs`) i opis pól: **`supabase/README.md`**.

## Formaty treści

**Test ABCD** (blok = 6 linii, opcjonalnie 7. linia z notatką):

```
Q: treść pytania
A: odpowiedź A
B: odpowiedź B
C: odpowiedź C
D: odpowiedź D
CORRECT: B
EXPLAIN: fragment materiału / wyjaśnienie pokazywane pod „?"
```

Linia `CORRECT:` może wskazywać kilka poprawnych odpowiedzi — wtedy pytanie staje się
wielokrotnego wyboru (np. `CORRECT: A, C`; akceptowane też `A C` lub `AC`). W sesji
takie pytanie pokazuje checkboxy i przycisk **Sprawdź**; zalicza się tylko przy zaznaczeniu
wszystkich poprawnych (i żadnej błędnej).

Opcjonalna linia `EXPLAIN:` (albo `WYJAŚNIENIE:` / `NOTE:` / `NOTATKA:`) dodaje notatkę do
pytania — w trakcie nauki pojawia się przycisk „?", pod którym widać ten fragment materiału.

**Fiszki** (jedna na linię): `przód;tył` (opcjonalnie `;tagi`, a po nich opcjonalnie
`;notatka` jako 4. pole — pokazywana pod „?"). Przykłady: `samples/`.

## Struktura plików

```
j-learner-web/
├── index.html
├── assets/
│   ├── config.js       # ⚙️ dane Supabase (URL + anon key)
│   ├── supabase.js     # warstwa danych: konta + foldery + materiały
│   ├── parsers.js      # parsowanie formatów (test/fiszki)
│   ├── neuro.js        # plansze „Neuro EN" (SVG + nazwy + sprawdzanie)
│   ├── stats.js        # zadania „Statystyka" (generatory z losowanymi danymi)
│   ├── stats-lab.js    # „Statystyka → Laboratorium" (interaktywne wizualizacje)
│   ├── stats-sense.js  # „Statystyka → Ćwiczenia" (czy wynik jest realny? + wyjaśnienia)
│   ├── percep.js       # „Intro to psychology → Zajęcia 2: Sensation & perception"
│   ├── styles.css      # wygląd
│   └── app.js          # logika UI i sesji
├── supabase/
│   ├── schema.sql      # tabele + RLS (wklej do SQL Editor)
│   ├── publish.mjs     # publikowanie materiałów „od autora" (service_role)
│   └── README.md       # konfiguracja + API publikowania
├── samples/            # przykładowe materiały
└── README.md
```

## Bezpieczeństwo (skrót)

- Dostęp do danych pilnuje **RLS** w Postgresie (nie front).
- Front bez zewnętrznego JS; **CSP** ogranicza połączenia do Twojego projektu Supabase.
- Treść wstrzykiwana do strony jest escapowana (ochrona przed XSS).
- Strona wybija się z obcej ramki (anty-clickjacking).
- `service_role` (do publikowania) trzymaj tylko po swojej stronie — nigdy w przeglądarce.
