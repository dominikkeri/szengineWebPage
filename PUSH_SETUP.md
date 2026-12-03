# Részlegspecifikus Web Push – telepítés

## 1. Adatbázis
Futtasd a 015_department_push.sql migrációt a Supabase SQL Editorban, a 014 után.
A korábbi eseményekből nem készülnek visszamenőleges értesítések. Az új események tranzakcióban kerülnek a várólistába.
A feliratkozások és a várólista nem olvasható közvetlenül a kliensből. Aktív tag saját eszközét kezelheti; az érintett részleg és (a 016_leadership_department.sql után) a Vezetőség aktív tagjai kapnak üzenetet, az esemény szerzője nem. A Vezetőség az összes részleg új eseményeiről értesül. A hozzáférési szerepkör változatlan.

## 2. Kulcsok
PowerShellben a repo gyökeréből:
```powershell
npx.cmd --yes web-push@3.6.7 generate-vapid-keys --json
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```
A VAPID kulcspárt csak egyszer generáld, őrizd meg. Kulcsváltás után újra kell feliratkozni.
Supabase Dashboard > Edge Functions > Secrets:
- WEB_PUSH_PUBLIC_KEY: publicKey
- WEB_PUSH_PRIVATE_KEY: privateKey (titkos)
- WEB_PUSH_SUBJECT: mailto: a csapat érvényes kapcsolattartói címe, szóköz nélkül
- PUSH_WORKER_SECRET: a második parancs 64 karakteres véletlen eredménye (titkos)

A privát kulcs és a worker secret NEM kerülhet GitHub változóba, frontendbe, SQL fájlba vagy chatbe.
GitHub > Settings > Secrets and variables > Actions > Variables: VITE_WEB_PUSH_PUBLIC_KEY = publicKey.
Helyi teszthez .env.local: VITE_WEB_PUSH_PUBLIC_KEY=publicKey. A public key nem titkos.

## 3. Edge Function
```powershell
npx.cmd supabase functions deploy send-department-push --no-verify-jwt --use-api
```
A funkció a saját hosszú, véletlen worker secretet ellenőrzi, nem a nyilvános anon kulcsot. A szolgáltatás kulcsát a Supabase futtatókörnyezetből olvassa. A worker csak szerveroldalon tárolt, engedélyezett push szolgáltatókhoz küld; nincs tetszőleges URL-es API.

## 4. Cron
Database > Extensions: pg_cron és pg_net engedélyezése.
Dashboard > Vault: két titok létrehozása:
- szengine_push_worker_url: https://SAJAT_PROJEKT.supabase.co/functions/v1/send-department-push
- szengine_push_worker_secret: ugyanaz a véletlen érték, mint az Edge Function PUSH_WORKER_SECRET.
Futtasd a supabase/setup_department_push.sql fájlt. Percenként ellenőrzi a várólistát, üres sor esetén nem hívja az Edge Functiont.
A sikertelen kézbesítés legfeljebb ötször próbálható, 24 órán belül; 404/410 válasznál a lejárt feliratkozás eltávolításra kerül. Szerver- vagy hálózati hiba esetén duplikáció előfordulhat, a service worker az eseményazonosító alapján azonos notification taget használ.

## 5. Frontend
A development/1 változásait a tesztelés után merge-öld main-be. A GitHub Pages build a nyilvános kulcsot beolvassa. iOS 16.4+ esetén Safari > Megosztás > Hozzáadás a főképernyőhöz, majd a telepített PWA-ban bejelentkezés.
A felső harang ikon > Értesítések engedélyezése. Ezt minden telefonon külön kell megtenni. Kijelentkezéskor a készülék feliratkozását töröljük vagy böngészőben leállítjuk. Ha az OS tiltja az engedélyt, a rendszerbeállításokban kell visszakapcsolni.
Az értesítések nem tartalmaznak hibaleírást vagy kommentet. Koppintáskor a hibajegylista a kapcsolódó hibajegyet lenyitja.

## 6. Éles teszt (két külön eszköz/fiók)
1. Egy Elektró és egy Aplikatőr tag engedélyezze az értesítéseket. Egy harmadik fiók hozzon létre Elektró hibát: Elektró és Vezetőség kapjon, Aplikatőr ne.
2. Adja át Aplikatőrnek: az átvevő részleg és a Vezetőség kapjon. Komment és Megoldva az új részlegnek és a Vezetőségnek érkezzen; a szerző ne kapja meg saját eseményét.
3. Zárd le a telefont, ellenőrizd a push-t és koppintás utáni hibajegyet. Teszteld a kikapcsolást és kijelentkezést.
4. Supabase SQL Editor (admin adatbázis-konzol): select kind, count(*) from public.push_deliveries group by kind; Ellenőrizd a Cron és Edge Function logokat. Ne exportáld a push_subscriptions kulcsait.
5. Ellenőrizd, hogy a hibajegy-archívum törlése a hozzá tartozó várólistát is eltávolítja (ON DELETE CASCADE), a feliratkozások megmaradnak.

A percenkénti ellenőrzés miatt az értesítések késhetnek; az OS és a push szolgáltatók kézbesítése nem garantált. Ez nem biztonsági riasztórendszer.
