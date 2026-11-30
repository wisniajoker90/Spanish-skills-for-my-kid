# Sprint 41 — profile rodzinne i niezależna synchronizacja

Profil Franka zachowuje dotychczasowy identyfikator, historię, powiązane urządzenia i automatyczną synchronizację. Nowe profile mają własne identyfikatory, kolejki synchronizacji, wyniki i historię. To samo imię można przypisać różnym profilom. Urządzenie pozostaje sparowane z rodziną i pobiera wybrany profil jako osobny wpis. Każde połączone urządzenie rodzinne może pobrać dowolny aktywny profil rodziny.

W zakładce Postępy → Dla rodzica → Wyniki i ustawienia rodzica → Zarządzaj profilami można edytować imię i awatar, zapisać kopię JSON i usunąć nieaktywny profil z urządzenia. Aplikacja blokuje usunięcie profilu aktywnego lub zawierającego niewysłane zmiany w połączonym profilu. Połączonym profilem zarządza urządzenie rodzica. Rodzinne archiwum można przywrócić. Usunięcie lokalne nie usuwa profilu na serwerze, a archiwizacja nie usuwa kopii na urządzeniach. Trwałe kasowanie z serwera pozostaje decyzją backlogową.

Po przywróceniu profilu urządzenie pobiera go ponownie. Jeżeli ma starszą połączoną wersję, może zachować ją jako oddzielny profil lokalny. Serwer odrzuca zapisy z poprzedniego cyklu archiwizacji, również od starszego klienta.

## Wdrożenie na TEST

1. Cloudflare → Workers & Pages → **franka-family-sync-test** → **Edit code**. Wgrać cały plik `family-sync/sprint41/worker-test.mjs` jako moduł Workera i kliknąć **Deploy**.
2. Zachować binding `DB`, istniejący sekret i aktualną testową bazę. Worker tworzy dodatkową tabelę sterującą profilami na pierwszym odczycie lub zapisie profilu. Tabela bazowa i istniejące postępy pozostają na miejscu.
3. Sprawdzić publiczny `/health`. Oczekiwane `version: family-sync-test-5`, `backendReady: true`, `multiProfiles: true`. `syncEnabled: false` pozostaje dotychczasowym oznaczeniem środowiska TEST; testowe trasy synchronizacji działają w wydzielonej bazie.
4. W testowej aplikacji sprawdzić fikcyjne profile na dwóch urządzeniach. Starszy Worker pozwala nadal używać istniejącego pojedynczego połączenia. Nowe zarządzanie profilami rodzinnymi czeka na Workera v5.

## Odbiór

| Scenariusz | Sprawdzenie |
|---|---|
| S41-M01 | Lokalny profil: edycja imienia i awatara, kopia, usunięcie po przełączeniu na inny profil. |
| S41-M02 | Połącz dwa fikcyjne profile i pobierz wybrany na drugim urządzeniu bez ponownego parowania. Zmiana w jednym profilu nie wpływa na drugi. |
| S41-M03 | Zapis offline, synchronizacja po powrocie i brak powtórzonego wyniku. |
| S41-M04 | Rodzic archiwizuje i przywraca fikcyjny profil. Stare urządzenie zachowuje dane lokalne, a ponowne pobranie przywraca połączenie. |
| S41-M05 | Istniejące połączenie obsługuje dawny profil i zachowuje jego postęp oraz nagrody. |

Testy automatyczne używają fikcyjnej bazy SQLite ze zgodnym adapterem D1 i dwóch niezależnych kontekstów Chromium. Publikacja na produkcji wymaga późniejszego potwierdzenia odbioru; produkcyjny odpowiednik Workera jest w `family-sync/sprint41/worker.mjs`. Po zarchiwizowaniu profili ewentualny rollback Workera musi zachować kontrolę archiwum i generacji, ponieważ starszy Worker jej nie obsługuje.
