# Részlegek és hibajegyek

A három részleg: Aplikatőr (application), Fékpad (testbench), Elektró (electronics).
Egy taghoz egy részleg rendelhető. A hozzáférési jogosultságok (Admin, Operátor,
Megfigyelő) változatlanok. A részleg nem korlátozza az olvasási vagy operátori
jogokat. Csak az admin módosíthatja a tagok részlegét. Új tag esetén a felület
kötelező részlegválasztást kér; a régi kliens kompatibilitása miatt a szerver
elfogadja a korábbi, részleg nélküli admin kérésformátumot.

Új hibajegynél kötelező a felelős részleg, hiba miatti leállításkor is.
A régi hibajegyek és profilok hozzárendelés nélkül maradnak; nincs automatikus
besorolás. Az operátorok/adminok módosíthatják a hibajegy felelős részlegét.
A hibajegylista részleg szerint is szűrhető.

## Telepítés

Először teszt adatbázison futtasd a 004_departments.sql migrációt az előző három
után. A production migrációt és frontend publikálást egyeztetett időben végezd:
a régi frontend nem tud új hibajegyet menteni a migráció után, amíg nem frissül.
A 004 után telepítsd újra az admin-create-user Edge Functiont:

```powershell
npx.cmd supabase functions deploy admin-create-user --no-verify-jwt --use-api
npm.cmd ci
npm.cmd run build
npm.cmd run test:workflow
```

A main branchbe merge után publikálódik az új frontend. A SQL migrációt nem futtatja
a GitHub Pages workflow. Az új frontendhez a frissített Edge Function is szükséges.

## Ellenőrzési terv (demo és teszt Supabase)

- Admin: meglévő tag részlege módosítható, saját részleg is; saját adminjog nem törölhető.
- Új tag: mindhárom részleggel létrehozható, a részleg megmarad újratöltés után.
- Operator és Viewer: tag részlegének módosítása tiltott (közvetlen API-n is).
- Normál hibajegy: részleg nélkül nem küldhető be; közvetlen INSERT is elutasítandó.
- Fault-stop hibajegy: részleg kötelező, mentés után visszatér a leállítási listához.
- Régi jegy: hozzárendelés nélkül megjelenik; hozzárendelhető, utána nem üríthető ki.
- Szűrés: mindhárom részleg, hozzárendelés nélküli, valamint állapot kombinálható.
- 320–1440 px: tagkártyák és hibajegyszűrők elérhetők vízszintes túlcsordulás nélkül.
- Viewer továbbra is csak olvashat; más részleghez tartozó jegyek is láthatók.
