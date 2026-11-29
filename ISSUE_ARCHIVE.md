# Saját részleg hibái és törlés

Az áttekintés a tag részlegéhez tartozó összes nyitott (aktív/folyamatban)
hibajegyet mutatja prioritási sorrendben. Részleg nélküli admin az összes
nyitott hibát látja; más tag hozzárendelési tájékoztatást kap. A többi részleg
hibái a Hibajegyek menüpontban továbbra is elérhetők.

A törlés adminisztrátori művelet, megerősítéssel. A rekord nem vész el: a
deleted_at és deleted_by mezők őrzik a törlés adatait. A normál listából
és számlálókból eltűnik, az admin törölt szűrőjével megtekinthető, valamint
a járatási archívum kapcsolt hibái között jelölve marad. A törölt rekord
nem szerkeszthető. Ez nem csökkenti a fizikai adatbázisméretet.
Drive-export és 20 hibás limit nincs megvalósítva.

## Telepítés

A 004 migráció után futtasd egyszer az 005_issue_archive.sql fájlt a teszt
Supabase SQL Editorában. Új Edge Function nem szükséges ehhez a változáshoz.
Ha a 004-hez tartozó admin-create-user még nincs telepítve, kövesd a DEPARTMENTS.md-t.
Helyi ellenőrzés: npm ci, npm run build, npm run test:workflow,
node tests/issue-visibility.cjs. Ellenőrizd az admin törlést, operátor/viewer
tiltását közvetlen RPC-n is, törölt rekord szerkesztési tiltását, a számlálókat
és a kapcsolt járatást. Éles migráció csak ellenőrzés után, main merge előtt.
