# UX audit fixes — notes (2026-12-27)

## Finding 8 — Home day count
The 2026-12-27 audit text said Home showed 第1天. The audit screenshot `03-calendar-home-day-count-390.png` and the current snapshot replay both show `2026年12月27日 星期日 · 第11天` for trip start `2026-12-17`. This is already correct UI. A regression assertion was added in `src/journal/pageMeta.test.js`. Snapshot/live trip data was not changed.

## Stored itinerary / calendar text
Calendar labels such as 東京鐡 and itinerary notes such as 「可上可唔上」 are stored user data. Display uses CSS ellipsis and `title` only. Stored trip/itinerary text was not rewritten.

## Finding 9 — placeholder people
New trips and reset-account defaults now use `共同 / 我 / 旅伴`. Existing trips keep their saved people (this snapshot still has OSCAR / BARBIE). Settings shows a rename hint when placeholder names are present.

## Login
Login / logged-out cover was left unchanged, as required.
