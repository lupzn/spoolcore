# SpoolCore-Handbuch

Dieses Handbuch begleitet dich vom ersten Start bis zum Alltag mit LUPZN SpoolCore. Die Namen von Seiten und
Knöpfen stehen so drin, wie die deutsche Oberfläche sie zeigt. Welche Drucker laufen und wie du einen anbindest,
steht in [Printers](printers.md) (englisch). Die englische Fassung dieses Handbuchs ist das
[Manual](manual.md).

## Was SpoolCore ist

SpoolCore führt Buch über dein Filament. Jede Spule bekommt einen eigenen Eintrag mit Nummer, und SpoolCore
weiß, wie viel noch drauf ist. Der Stand kommt auf drei Wegen zustande: du wiegst die Spule, der Drucker meldet,
was ein Druck verbraucht hat, oder du buchst von Hand ab.

SpoolCore läuft auf deinem eigenen Server oder einem Raspberry Pi, zusammen mit
[Spoolman](https://github.com/Donkie/Spoolman), das die Spulen speichert. Dazu kommen ein Katalog mit über
10.000 Filamenten, eine Liste mit Leergewichten, eine Inventur, das automatische Abbuchen für Bambu-Lab-Drucker
über Home Assistant und eine Android-App, die die NFC-Tags auf Bambu-Lab-Rollen liest. Ein Konto brauchst du nicht,
und es geht nichts an eine Cloud von uns.

## Installation mit Docker Compose

Du brauchst einen Rechner mit Docker und Docker Compose. Ein Raspberry Pi reicht.

```bash
git clone https://github.com/lupzn/spoolcore.git
cd spoolcore
docker compose up -d --build
```

Damit starten zwei Container: `spoolman` mit der Spulen-Datenbank und `app` mit SpoolCore. Danach öffnest du
`http://<dein-server>:3080` im Browser, zum Beispiel `http://192.168.1.50:3080`.

Port 3080 hat keine Anmeldung. Er ist fürs Heimnetz gedacht und darf nicht aus dem Internet erreichbar sein.
Für den Zugriff von unterwegs gibt es einen zweiten Port, siehe [Zugriff von außen](#zugriff-von-außen).

### Einstellungen

Eingestellt wird über Umgebungsvariablen des Dienstes `app` in der `docker-compose.yml`. Nach einer Änderung
übernimmt `docker compose up -d` sie.

| Variable | Wert in der docker-compose.yml | Bedeutung |
|---|---|---|
| `SPOOLMAN_URL` | `http://spoolman:8000` | Wo Spoolman antwortet |
| `SPOOLCORE_LANG` | `en` | `de` oder `en`. Sprache, in der neue Filamente in Spoolman benannt werden, und Sprache der Server-Meldungen. Die Oberfläche richtet sich nach dem jeweiligen Browser. |
| `TZ` | `Europe/Berlin` | Zeitzone, bei Bedarf anpassen |
| `PORT` | `3080` | Port fürs Heimnetz, ohne Anmeldung |
| `DATA_DIR` | `/data` | Datenordner im Container |
| `PUBLIC_PORT` | aus | Zweiter Port, der den App-Schlüssel verlangt |
| `PUBLIC_URL` | keiner | Öffentliche HTTPS-Adresse dieses Ports, die die Android-App bekommt |
| `CATALOG_URL` | SpoolmanDB | Woher der Filament-Katalog kommt |
| `BAMBU_COLORS_URL` | Bambu Studio auf GitHub | Woher die Farbcodes von Bambu Lab kommen |
| `BAMBU_HOST` | keiner | IP-Adresse des Druckers für die [Direktverbindung](#ohne-home-assistant) ohne Home Assistant |
| `BAMBU_SERIAL` | keiner | Seriennummer dieses Druckers |
| `BAMBU_ACCESS_CODE` | keiner | LAN-Zugangscode dieses Druckers |
| `BAMBU_NAME` | keiner | Name des Druckers in SpoolCore, freiwillig |

Willst du die Namen in Spoolman auf Deutsch, setz `SPOOLCORE_LANG=de`. Neue Filamente heißen dann auch dort
deutsch, etwa *Basic Hellgrau (10104)*.

Die eigene Oberfläche von Spoolman ist erst mal zu. Wenn du sie willst, nimm im Dienst `spoolman` das `#` vor den
beiden `ports`-Zeilen weg. Spoolman ist dann auf Port 7912 erreichbar.

## Der erste Start

Beim ersten Start lädt SpoolCore den Filament-Katalog von SpoolmanDB und die offizielle Farbliste von Bambu Lab
herunter. Das dauert ein paar Sekunden und braucht Internet. So lange steht unter **Spule anlegen**
*Der Katalog wird gerade zum ersten Mal geladen. Das dauert einen Moment.* Die Seite schaut von selbst wieder
nach. Danach liegt der Katalog im Datenordner und wird einmal am Tag aufgefrischt. In der Seitenleiste steht
dann, wie viele Filamente er kennt.

Ein leeres Lager zeigt *Noch keine Spule im Lager* und drei Knöpfe:

- **Erste Spule anlegen** öffnet den Katalog.
- **Aus dem Drucker übernehmen** erscheint, wenn ein angebundener Drucker schon Spulen im AMS meldet.
- **Leerspulen hinterlegen** führt zu den Leergewichten.

Am besten fängst du mit den Leerspulen an. Wiegen geht nämlich nur, wenn SpoolCore weiß, was die leere Spule
wiegt.

Die Oberfläche gibt es auf Deutsch und Englisch. Jeder Browser bekommt seine Sprache automatisch, mit **DE** und
**EN** schaltest du um. Auf großen Bildschirmen sitzen die Knöpfe unten in der Seitenleiste, auf kleinen unter
der Seite.

Zum Ausprobieren füllt `node scripts/seed-demo.mjs http://192.168.1.50:3080` ein leeres Lager mit ein paar
Beispielspulen. Dafür brauchst du Node 22. In ein Lager, in dem schon Spulen liegen, schreibt das Skript nichts.

Die Navigation hat fünf Seiten: **Lager**, **Inventur**, **Spule anlegen**, **Drucker** und **Leerspulen**.
**Einstellungen** sitzt auf großen Bildschirmen unten in der Seitenleiste, auf kleinen hinter dem Regler-Symbol
oben rechts.

### Einstellungen

- **Farbschema**: *Dunkel*, *Hell* oder *Gerät*. Hell liest sich in einer hellen Werkstatt besser, *Gerät* folgt
  der Einstellung von Handy oder Rechner. Die Wahl merkt sich jeder Browser selbst.
- **Sprache**: Deutsch oder Englisch für dieses Gerät. Die Seite lädt dafür einmal neu.
- **Über SpoolCore**: welche Version läuft und wie groß der Katalog ist. **Nach Updates suchen** fragt GitHub
  nach dem neuesten Release, und zwar nur, wenn du den Knopf drückst. Gibt es ein neueres, zeigt die Seite, was
  du auf dem Server eingeben musst (siehe [Aktualisieren](#aktualisieren)).
- **SpoolCore Pro**: den Lizenzschlüssel aus der E-Mail von Polar einfügen und **Freischalten** drücken. Dein
  Server schickt Schlüssel und Installations-ID einmal an lupzn.de und bekommt eine Lizenz zurück, danach
  prüft er sie ohne Internet. Hat der Server kein Internet, öffnest du unter **Server ohne Internet?**
  lupzn.de/spoolcore/lizenz auf einem anderen Gerät und fügst die Lizenz dort ein. Für einen Umzug auf einen
  anderen Server entfernst du die Lizenz hier und schaltest den Schlüssel dort neu frei.
- **App** (nur in der Android-App): Ton und Vibration beim Scannen, ein anderes Lager verbinden und App-Updates.
- **Unterstützen**, **Rechtliches** und **Lizenzen**: der Spendenlink, Impressum und Datenschutz von LUPZN und
  die Lizenzen von SpoolCore und den Projekten, auf denen es aufbaut.

## Spule anlegen

### Aus dem Katalog

**Spule anlegen** beginnt mit dem Katalog. Tipp ein, was auf dem Etikett steht: Farbe, Hersteller oder den
Farbcode von Bambu Lab. *Bambu Hellgrau*, *10104* und *Sunlu Schwarz* funktionieren alle. Gewichtsangaben und
Füllwörter wie „Filament“ aus einem kopierten Produktnamen stören die Suche nicht. Daneben grenzt du nach
Hersteller und Material ein, die Farbchips darunter filtern nach Farbfamilie. Hersteller, die schon in deinem
Lager liegen, stehen in der Liste oben.

Filamente von Bambu Lab tragen ihren offiziellen Farbcode. Weicht der deutsche Name von der Bezeichnung auf dem
Etikett ab, steht die Etikett-Bezeichnung klein darunter. Der Katalog zeigt Filamente mit 1,75 mm.

Ein Tipp auf ein Filament öffnet das Formular. Liegt davon schon etwas im Lager, sagt dir ein Hinweis über dem
Formular, welche Spulen das sind.

### Eigenes Filament

Findet die Suche nichts, nimm unter den Treffern **Steht nicht im Katalog? Eigenes Filament anlegen**. Dann
trägst du Hersteller, Material, Bezeichnung oder Farbnamen und die Farbe selbst ein. Für zweifarbiges Filament
setzt du den Haken bei *zweifarbig* und wählst die zweite Farbe. Legst du später noch eine Spule mit gleichem
Hersteller, Material, Namen und gleicher Farbe an, nimmt SpoolCore dasselbe Filament wieder.

### Das Formular

- **Füllmenge netto**: so viel Filament ist auf einer vollen Spule, meistens 1000 g. Kennt der Katalog mehrere
  Größen, wählst du sie unter **Gebinde**.
- **Leerspule**: worauf das Filament gewickelt ist. Oben steht das Leergewicht aus der Datenbank, darunter deine
  hinterlegten Leerspulen, und **Anderes Gewicht eingeben** nimmt einen einmaligen Wert. Bambu-Filament auf einer
  Sunlu-Spule oder auf einer selbst gedruckten ist kein Problem, dann wählst du eben diese Spule.
- **Zustand**: Bei **Neu und voll** startet der Bestand mit der Füllmenge. **Angebrochen, ich wiege jetzt** fragt
  nach der Anzeige der Waage und zieht die Leerspule ab. **Angebrochen, Rest geschätzt** nimmt einen ungefähren
  Wert, den du später korrigierst, zum Beispiel bei der Inventur.
- **Anzahl gleicher Spulen**: nur bei neuen Spulen. Fünf verschweißte Rollen derselben Farbe werden fünf Spulen
  mit fünf Nummern.
- **Lagerort**, **Preis** und **Charge** sind freiwillig. Der Preis gilt pro Spule, in Euro. Mit Preisen zeigt
  das Lager, was der Rest noch wert ist.
- **Im Drucker**: Kommt die Spule gleich ins AMS, wähl hier den Slot.

**Spule anlegen** speichert. Danach landest du wieder im Katalog und kannst gleich die nächste anlegen.

### Spulennummern

Jede Spule bekommt eine Nummer, angezeigt als `#12`. Zwei angebrochene Rollen in derselben Farbe bleiben zwei
Spulen mit zwei Nummern. Schreib die Nummer auf die Spule, auf ein Etikett oder auf den Pappkern. Im Lager kannst
du danach suchen.

Als *angebrochen* gilt eine Spule, sobald weniger als 98 % der Füllmenge übrig sind. *Geht zur Neige* heißt:
weniger als 15 % oder weniger als 100 g.

### Bambu-Lab-Rollen und BambuMan

Am schnellsten legst du eine Bambu-Lab-Rolle mit der Android-App von SpoolCore an: NFC lesen, **Jetzt anlegen**
tippen, und das Formular steht schon auf dem richtigen Filament. Mehr dazu unter
[NFC lesen](#nfc-lesen).

Unter **Spule anlegen** ist außerdem beschrieben, wie es mit der Android-App BambuMan geht. BambuMan schreibt
direkt in Spoolman und braucht deshalb den Spoolman-Port 7912. Der ist in der mitgelieferten
`docker-compose.yml` zu, siehe [Einstellungen](#einstellungen).

## Leerspulen

Unter **Leerspulen** hinterlegst du das Gewicht jeder Sorte leerer Spule, die bei dir vorkommt. Wieg je Sorte
einmal eine leere Spule und trag sie ein: Name, auf Wunsch der Hersteller, die Art (*Kunststoff*, *Pappe*,
*Selbst gedruckt* oder *Sonstige*) und das Leergewicht. Für eine gedruckte Spule kannst du auch die Farbe wählen.

Ein neues Lager bringt zwei Richtwerte aus der Datenbank mit: die Bambu Lab Mehrwegspule (250 g) und die Sunlu
Kunststoffspule (189 g). Beide stehen auf *Richtwert, bitte wiegen*, bis du ein eigenes Gewicht speicherst.
Danach heißt es *selbst gewogen*.

Bei jedem Eintrag steht, wie viele Spulen ihn nutzen. Änderst du ein Gewicht, rechnen alle diese Spulen sofort
mit dem neuen Wert, und die Meldung sagt dir, wie viele es waren. **Entfernen** löscht einen Eintrag nach einem
zweiten Tipp auf *Wirklich?*. Die Spulen, die ihn genutzt haben, behalten ihr Gewicht.

## Wiegen und Inventur

### Eine Spule wiegen

Tipp auf irgendeine Spule, dann öffnet sich ihr Bereich. Ganz oben steht **Wiegen**: Spule samt Filament auf die
Waage, Anzeige eintragen, **Übernehmen**. Vorher siehst du schon die Rechnung, also Waage minus Leerspule, und
die Abweichung zum bisherigen Bestand.

Zeigt die Waage weniger, als die leere Spule wiegt, warnt SpoolCore. Dann stimmt meistens die Leerspule nicht.
Bleibt nach Abzug mehr übrig als die Füllmenge, gibt es ebenfalls einen Hinweis, und SpoolCore setzt die
Füllmenge passend hoch. Fehlt der Spule das Leergewicht, bleibt das Feld gesperrt, bis du unter **Leerspule** eine auswählst und
**Leerspule speichern** drückst.

### Inventur

Mit der **Inventur** wiegst du das ganze Lager in einem Rutsch. **Inventur starten** listet alle Spulen, die
nicht im Archiv liegen, sortiert nach Lagerort. Gewicht von der Waage eintragen, Enter drücken. SpoolCore bucht,
zeigt Buchbestand und Abweichung und springt zur nächsten Spule.

Die Reiter **Offen**, **Gewogen** und **Alle** zeigen, was noch fehlt. Spulen ohne Leergewicht lassen sich nicht
wiegen und sind mit *Leergewicht fehlt* markiert. Solange eine Inventur läuft, zählt auch das Wiegen im Bereich
einer Spule mit. Du kannst zwischendurch aufhören und später weitermachen, die Inventur bleibt offen, bis du
**Inventur abschließen** drückst. Die Zusammenfassung sagt dann, wie viele Spulen du gewogen hast und wie groß
die Abweichung insgesamt ist. Die letzten 30 Inventuren stehen unter **Frühere Inventuren**.

## Das Lager

**Lager** ist die Startseite. Ganz oben fasst ein Satz den Bestand zusammen: wie viele Spulen, wie viel Filament,
von wie vielen Herstellern, wie viele zur Neige gehen.

### Der Reaktor-Ring

Der Ring zeigt den ganzen Bestand auf einen Blick. Jedes Segment ist eine Sorte, in ihrer Farbe, und seine
Breite entspricht der Menge. Gleiche Spulen teilen sich ein Segment. Die Hersteller liegen nebeneinander auf dem
Ring, der größte zuerst, außen mit Namen und Menge. In der Mitte steht die Summe in Kilogramm.

Fährst du mit der Maus über ein Segment oder mit dem Finger am Ring entlang, zeigt die Mitte diese Sorte: Name,
Hersteller, Gramm, Anzahl Spulen. Ein Tipp auf ein Segment filtert die Liste darunter auf diese Sorte, in der
Mitte steht dann *Filter aktiv*. Noch ein Tipp hebt den Filter wieder auf. Ein Tipp auf einen Herstellernamen
filtert nach Hersteller.

Ein kurzer Strich innen am Ring zeigt Sorten, die im Drucker stecken. Ein Punkt außen zeigt Sorten, die zur Neige
gehen.

Neben dem Ring siehst du den Drucker mit seinen Slots und dem Status (ein Tipp öffnet **Drucker**) und die
Spulen, die zur Neige gehen. Wartet ein Verbrauch aus einem Druck noch auf seine Spule, führt dort ein Hinweis
ins Protokoll.

### Das Farbspektrum

Unter dem Ring erscheint jede Sorte als Punkt, sortiert nach Farbfamilie. Je größer der Punkt, desto mehr
Filament. Ein Tipp auf eine Familie zeigt in der Liste nur diese Farben, ein zweiter Tipp wieder alles.

### Liste und Spulen

Für die Liste gibt es zwei Ansichten. **Liste** ist die kompakte: eine Zeile pro Sorte, gleiche Spulen stecken
darin gestapelt. Tippst du auf so einen Stapel, klappen die einzelnen Spulen auf, mit Nummer, ob voll oder
angebrochen, und Lagerort. **Spulen** zeichnet jede Spule als Karte mit Nummer und Füllstand.

Über der Liste:

- Die Suche findet Farbnamen, Farbcodes, Hersteller, Lagerorte, Notizen und Nummern wie `#12`.
- **Gruppierung** teilt die Liste in Abschnitte: nach Hersteller und Sorte, nach Material, nach Hersteller, nach
  Farbe, nach Lagerort oder ohne Gruppen. Abschnitte klappst du mit einem Tipp zu, und die App merkt sich das.
- **Sortierung**: nach Name, wenig Rest zuerst, viel Rest zuerst, zuletzt benutzt oder zuletzt hinzugefügt.
- Die Filterknöpfe filtern nach Material, zeigen nur angebrochene Spulen oder holen mit **Archiv zeigen** das Archiv
  dazu.

## Eine Spule im Detail

Ein Tipp auf eine Spule öffnet ihren Bereich, egal wo. Neben **Wiegen** findest du dort:

- **Leerspule**: auf welcher Spule das Filament sitzt, mit dem Link **Leerspulen verwalten**.
- **Im Drucker**: Knöpfe für Slot 1 bis 4 und Extern. Ein Tipp legt die Spule dorthin, ein zweiter nimmt sie
  wieder heraus. Drucke aus diesem Slot werden dann von dieser Spule abgebucht.
- **Angaben**: Lagerort, Preis, Füllmenge, Rest von Hand, Charge und Notiz.
- **Filament und Farbe**: Name, Hersteller, Material und Farbe. Was du hier änderst, gilt für alle Spulen
  dieses Filaments.
- **Verlauf**: jedes Wiegen und jeder Druck, der von dieser Spule abgebucht wurde.
- **Abbuchen, archivieren, löschen**: **Verbrauch von Hand abbuchen** zieht Gramm direkt ab. **Archivieren** ist
  für leere Spulen, sie verschwinden aus dem Lager, der Verlauf bleibt. **Löschen** ist für Fehleingaben und
  fragt vorher *Wirklich löschen?*.

Außerdem rechnet der Bereich aus Dichte und Durchmesser grob aus, wie viele Meter noch drauf sind.

## Drucker und automatisches Abbuchen

Mit einem Bambu-Lab-Drucker bucht SpoolCore jeden Druck selbst ab, über Home Assistant oder
[direkt im Heimnetz](#ohne-home-assistant). Einrichtung und die Liste der Drucker stehen in [Printers](printers.md). Ohne Drucker kannst du diesen Teil überspringen, alles andere
funktioniert genauso.

### Die Slots

**Drucker** zeigt fünf Slots: Slot 1 bis Slot 4 im AMS und Extern. Bei jedem steht, was der Drucker dort meldet
und welche Spule aus deinem Lager zugeordnet ist. **Spule zuordnen** öffnet eine Auswahl, die passendste Spule
steht oben. **Neu anlegen** öffnet das Formular mit dem Filament, das der Drucker meldet, und ordnet die neue
Spule beim Speichern gleich dem Slot zu. **Herausnehmen** macht den Slot frei.

Bambu-Lab-Rollen, deren Bambu-Tag SpoolCore kennt, werden beim Einlegen ins AMS von selbst zugeordnet. Meldet der
Drucker in einem Slot ein anderes Filament als vorher, löst SpoolCore die alte Zuordnung.

Du kannst Rollen auch bei ausgeschaltetem Drucker einlegen und zuordnen. Was der Drucker nach dem Einschalten
zuerst für den Slot meldet, gilt dann als Stand dieser Rolle und nicht als Rollentausch. Beim Hochfahren meldet
ein AMS seine Slots für einige Sekunden als leer. In den ersten zwei Minuten nach dem Einschalten bleibt die
Zuordnung deshalb bestehen, bis das AMS den Slot gelesen hat.

### Mehrere AMS (SpoolCore Pro)

Mit SpoolCore Pro verwaltet SpoolCore auch AMS 2 bis 4, AMS HT und die zweite externe Spule des H2D. Dafür
wählst du in der Home-Assistant-Vorlage die weiteren AMS als Geräte aus (siehe [Printers](printers.md)). Die
Druckerseite zeigt dann eine Reihe je AMS, darunter AMS HT und die externen Spulen. Auf der Spulenseite und in
der Leiste über dem Lager heißen die Slots dann zum Beispiel *2·3* für AMS 2, Slot 3. Die Leiste zeigt das AMS,
aus dem gerade gedruckt wird.

Ein AMS, das der Drucker einmal gemeldet hat, behält seinen Platz, auch wenn der Drucker aus ist. Hast du es
abgebaut, steht neben seinem Namen **Entfernen**, sobald der Drucker läuft und es nicht mehr meldet. Bei AMS HT
und der zweiten externen Spule steht der Link in der Karte. Die Spulen darin werden frei. Steckst du das AMS
wieder an, ist es mit der nächsten Meldung zurück.

Ohne Pro bleibt es beim ersten AMS. Was ein Druck aus einem weiteren AMS braucht, bucht SpoolCore dann auf keine
Spule, auch nicht auf die externe. Es steht als offene Zeile im Protokoll, und du buchst es von Hand ab.

### Mehrere Drucker (SpoolCore Pro)

Ein Drucker ist frei. Ab dem zweiten brauchst du SpoolCore Pro. Auf der Druckerseite tippst du auf
**Drucker hinzufügen** und wählst, wie der Drucker angebunden ist:

- **Direkt im Heimnetz**: IP-Adresse, Seriennummer, LAN-Zugangscode und auf Wunsch einen Namen eintragen, dann
  **Verbinden**. Der Drucker braucht dafür den Modus „Nur LAN“ mit Entwicklermodus, siehe
  [Ohne Home Assistant](#ohne-home-assistant). Jeder Drucker hat seine eigene Verbindung. Solange er sich noch nicht
  gemeldet hat, steht er oben auf der Druckerseite mit seinem Zustand, zum Beispiel *Verbindet …*.
- **Über Home Assistant**: Du legst aus der Vorlage eine weitere Automation an und wählst darin den neuen Drucker.
  Der Dialog verlinkt die Vorlage. Sobald Home Assistant den Drucker meldet, erscheint er.

Jeder Drucker bekommt auf der Druckerseite einen eigenen Abschnitt unter seinem Namen. Den Namen nimmt SpoolCore
aus dem Formular oder aus Home Assistant, sonst das Modell. Im Protokoll steht bei jedem Druck, auf welchem Drucker
er lief, und auf der Spulenseite sind die Slots nach Drucker getrennt. Eine Spule steckt immer nur in einem Slot.
Ordnest du sie im anderen Drucker zu, ist der alte Slot frei.

**Entfernen** steht neben jedem Drucker, solange er nicht druckt. Die Spulen in seinen Slots werden frei, Lager
und Protokoll bleiben, eine direkte Verbindung wird mit gelöscht. Meldungen eines entfernten Druckers ignoriert
SpoolCore danach. Unter **Drucker hinzufügen → Über Home Assistant** steht er bei *Entfernte Drucker* und kommt mit
**Wieder aufnehmen** zurück. Entfernst du den ersten Drucker, rückt der nächste an seine Stelle und behält seine
Spulen.

Ohne Pro folgt SpoolCore dem Drucker, der sich zuerst gemeldet hat. Meldet Home Assistant noch einen, nennt ihn
die Druckerseite, abgebucht wird von ihm nichts. Hast du deinen Drucker ersetzt, tippst du dort auf
**… stattdessen verwenden**. Der neue Drucker übernimmt die Slots, und jede Zuordnung bleibt, solange er im selben
Slot dasselbe Filament meldet.

### Nach dem Druck

Während ein Druck läuft, zeigt die Druckerseite den Auftrag, den Fortschritt, die Gramm laut Slicer und je Slot,
was dieser Druck braucht. Abgebucht wird, wenn der Druck endet:

- Ein fertiger Druck bucht die Gramm laut Slicer von der Spule des jeweiligen Slots ab. Im Protokoll steht
  *Fertig*.
- Ein abgebrochener Druck bucht den Anteil ab, der seinem Fortschritt entspricht. Im Protokoll steht
  *Abgebrochen bei* mit dem Fortschritt, die Menge ist als *geschätzt* markiert.
- Hat SpoolCore das Ende eines Drucks verpasst und sieht schon den nächsten starten, schließt es den alten als
  *Unklar beendet bei* seinem letzten Fortschritt und bucht diesen Anteil.

Jede Zeile im **Protokoll** sagt, wie viel von welcher Spule abging. **Rückgängig** nimmt eine Abbuchung zurück.

### Verbrauch ohne Spule

War einem Slot keine Spule zugeordnet, bleibt der Verbrauch offen: *nicht abgebucht, keine Spule zugeordnet*.
Mit **Spule wählen** buchst du ihn nachträglich ab. Hat der Drucker gar kein Gewicht gemeldet, steht dort
*Verbrauch unbekannt, der Drucker hat kein Gewicht gemeldet*. Dann trägst du die Gramm selbst ein und wählst die
Spule. Solange ein Verbrauch offen ist, erinnert dich die Lagerseite daran.

### Ohne Home Assistant

Hast du kein Home Assistant, kann SpoolCore einen Bambu-Lab-Drucker direkt im Heimnetz lesen. Unter
**Einstellungen → Drucker direkt verbinden** trägst du die IP-Adresse des Druckers, seine Seriennummer und den
LAN-Zugangscode ein. Die Seriennummer steht auf dem Typenschild, den Zugangscode zeigt der Drucker im LAN-Bereich
seiner Einstellungen. Gib dem Drucker im Router eine feste IP-Adresse, sonst findet SpoolCore ihn nach einem
Neustart nicht mehr.

Der Drucker muss dafür im Modus „Nur LAN“ mit eingeschaltetem Entwicklermodus laufen. Seit den Firmware-Versionen
von 2025 lässt er fremde Programme nur so mitlesen. Bambu-Cloud und die Handy-App von Bambu Lab gehen in diesem
Modus nicht mehr, Bambu Studio im Heimnetz schon.

Der Wechsel in den Modus „Nur LAN“ meldet den Drucker von der Bambu-Cloud ab. Willst du später zurück, schaltest
du „Nur LAN“ aus und meldest den Drucker am Display wieder an deinem Bambu-Konto an.

SpoolCore liest dann denselben Stand wie über Home Assistant: was in den Slots steckt, ob gedruckt wird und wie
weit. Die Gramm pro Slot holt es sich beim Start jedes Drucks aus der Druckdatei auf dem Drucker. Schickst du den
Druck aus Bambu Studio, übernimmt SpoolCore auch die Zuordnung von Filament zu Slot aus dem Druckauftrag. Das
stimmt dann auch, wenn zwei gleiche Rollen im AMS stecken. Startest du einen Druck am Display, gleicht SpoolCore
Sorte und Farbe ab und nimmt bei einem einfarbigen Druck den Slot, aus dem der Drucker zieht. Bleibt etwas
unklar, steht die Zeile offen im Protokoll und du wählst die Spule selbst. Findet SpoolCore die Druckdatei nicht,
steht das im Server-Log, und du trägst die Gramm im Protokoll ein.

Der Zugangscode bleibt im Datenordner. Die Seite zeigt ihn nie wieder an, und die Einstellung ist nur aus dem
Heimnetz erreichbar, nicht über den öffentlichen Port. Lieber mit Umgebungsvariablen? Dann setz `BAMBU_HOST`,
`BAMBU_SERIAL` und `BAMBU_ACCESS_CODE`, auf Wunsch auch `BAMBU_NAME`. Die gelten dann, und die Einstellungsseite
zeigt die Verbindung nur an.

Getestet ist die Direktverbindung an einem A1 mit AMS lite, mit einem Druck aus Bambu Studio. Andere Modelle,
mehrfarbige Drucke und der Start am Display sind noch nicht geprüft. Verhält sich dein Drucker anders, hilft eine
Mitschrift: Mit `SPOOLCORE_LAN_TRACE=1` schreibt SpoolCore die Meldungen des Druckers nach `lan-trace.jsonl` in
den Datenordner. Die Datei nennt deine Druckdateien, schau sie durch, bevor du sie weitergibst.

## Statistik (SpoolCore Pro)

Mit SpoolCore Pro steht in der Navigation **Statistik**, auf dem Handy als Balken-Symbol oben rechts. Ohne
Lizenz sagt die Seite nur, was sie zeigen würde, und führt dich in die Einstellungen.

- **Oben** steht, was das Filament im Lager wert ist und was du diesen Monat verbraucht hast. Ein Gramm kostet
  den Preis seiner Spule geteilt durch ihr Nettogewicht. Spulen ohne Preis zählen beim Verbrauch mit, bei den
  Kosten nicht. Beträge, in denen solche Spulen stecken, stehen als *mind.* da.
- **Nachkaufen** listet Filamente, die aufgebraucht sind, unter 200 g haben oder beim Verbrauch der letzten
  90 Tage keine 30 Tage mehr reichen. Ein Klick auf eine Zeile öffnet die neueste Spule dieses Filaments,
  **Liste kopieren** legt die Einkaufsliste in die Zwischenablage.
- **Nach Material** und **Verbrauch pro Monat** zeigen die letzten zwölf Monate. Fahr mit der Maus über einen
  Balken oder wähl ihn mit der Tab-Taste, dann siehst du Menge, Kosten und Monat. **Als Tabelle** zeigt alle
  Monate als Liste.
- **Letzte Drucke** nennt die 30 letzten Drucke mit gebuchtem Verbrauch und was sie gekostet haben.

Verbrauch kommt aus drei Quellen: abgebuchte Drucke, Verbrauch, den du in der Spule von Hand abbuchst, und was
beim Wiegen gegenüber dem Buchstand fehlte. Wiegt eine Spule mehr als gebucht, zählt das nicht als Verbrauch.
Von Hand abgebuchter Verbrauch wird ab Version 1.0 mitgeschrieben, ältere Abbuchungen von Hand fehlen deshalb.

## Die Android-App

Die App zeigt dein Lager im Vollbild und liest den NFC-Tag von Bambu-Lab-Rollen. Mehr dazu, auch wie du sie
selbst baust, steht in [Android app](android-app.md) (englisch).

### Installieren

1. Lade `spoolcore.apk` aus dem [neuesten Release](https://github.com/lupzn/spoolcore/releases/latest) herunter.
2. Öffne die Datei auf dem Handy und erlaube die Installation. Android warnt bei Apps, die nicht aus dem Play
   Store kommen. Das ist normal.

Dein Server kann die APK auch selbst anbieten, unter `http://192.168.1.50:3080/app/spoolcore.apk`. Dafür legst du
die Datei vor dem Bauen des Containers in den Ordner `web/app/`.

### Im Heimnetz verbinden

Das Handy muss im selben Netz sein wie der Server. Beim ersten Start zeigt die App *Mit deinem Lager verbinden*.
Trag die Adresse des Servers ein, zum Beispiel `192.168.1.50:3080`, und tipp auf **Verbinden**. `http://` und den
Schrägstrich am Ende ergänzt die App selbst.

Es geht auch andersherum: Öffne `http://192.168.1.50:3080/#/chip` im Browser des Handys und tipp auf
**App mit diesem Lager verbinden**. Die App geht auf und übernimmt die Adresse. War sie schon mit einem anderen
Lager verbunden, fragt sie vorher *Lager wechseln?*.

### Von unterwegs

Hat dein Server den Zugriff von außen eingeschaltet, nutzt die App ihn von selbst. Öffne sie einmal zu Hause,
dann holt sie sich ihren Schlüssel und die öffentliche Adresse vom Server. Ab da nimmt sie zu Hause die
Heimadresse und überall sonst die öffentliche, und bei jedem Netzwechsel prüft sie neu, welcher Weg passt. Ohne
diese Einrichtung läuft die App nur zu Hause.

### NFC lesen

In der App öffnet der Knopf **NFC** oben die Seite *NFC lesen*. Halt eine Bambu-Lab-Rolle an die
Rückseite des Handys. Ihr NFC-Tag sitzt seitlich an der Spule, innen am Pappkern. Folienbeutel vorher öffnen, die
Folie schirmt den Tag ab. Halt die Rolle ruhig, bis das Handy vibriert. Liest die App einen Tag, springt sie
von selbst auf diese Seite.

Danach gibt es drei Möglichkeiten:

- *Das ist Spule* mit Nummer: Der Bambu-Tag ist bekannt. Du siehst den Füllstand und kannst die Spule öffnen.
- Von diesem Filament liegen Spulen ohne Bambu-Tag im Lager: Wähl die richtige mit **Das ist #12**. Sind es mehrere,
  wieg die Rolle kurz, die Spule mit dem passenden Rest ist die richtige. **Keine davon, neu anlegen** öffnet
  stattdessen das Formular.
- *Diese Rolle steht noch nicht im Lager*: **Jetzt anlegen** öffnet das Formular, das Filament ist schon
  ausgewählt. Beim Speichern wird der Tag mit der neuen Spule verknüpft.

Ist ein Bambu-Tag einmal verknüpft, erkennt SpoolCore die Spule auch in der Meldung des AMS und ordnet sie ihrem Slot
von selbst zu.

Die Bambu-Tags sind vom Typ MIFARE Classic. Die App leitet die Schlüssel aus der Kennung des Tags ab und liest nur,
sie schreibt nie etwas auf einen Tag. Handys, deren NFC-Hardware MIFARE Classic nicht kann, können diese Tags
nicht lesen, und die App sagt dir das auch. Rollen anderer Marken haben keinen Bambu-Tag, die findest du über ihre
Nummer, oder mit SpoolCore Pro über einen NFC-Sticker.

### NFC-Sticker (SpoolCore Pro)

Spulen ohne Bambu-Tag bekommen einen NFC-Sticker vom Typ NTAG213, NTAG215 oder NTAG216. Das sind die üblichen
runden Aufkleber. Klebe ihn außen auf die Seitenwand der Spule, nicht auf das Filament.

1. Halt den neuen NFC-Sticker ans Handy. Die App erkennt ihn und zeigt *Ein NFC-Sticker, der noch zu keiner
   Spule gehört*.
2. **Mit Spule verknüpfen** öffnet die Liste aller Spulen ohne Bambu-Tag. Such die Spule und tipp sie an.
3. Ab jetzt zeigt jeder Scan dieses Stickers die Spule mit Nummer, Restmenge und Lagerort.

Die App liest nur die feste Kennung des Stickers und schreibt nichts darauf, darum gehen auch schon beschriebene
und gesperrte Sticker. Gehört die Spule noch nicht ins Lager, leg sie erst an und halt den Sticker danach noch
einmal ans Handy. Einer Spule mit Bambu-Tag gibt SpoolCore keinen NFC-Sticker, weil er die Kennung des Bambu-Tags
ersetzen würde und das AMS die Rolle dann nicht mehr erkennt. Ein neuer Sticker auf einer Spule ersetzt den alten.

Halt den NFC-Sticker beim Scannen nicht in die Nähe einer Bambu-Lab-Rolle. Deren Tags sitzen auf beiden Seiten
nahe der Nabe, und das Handy liest dann leicht den Bambu-Tag statt des Stickers.

## Zugriff von außen

Ab Werk antwortet SpoolCore nur im Heimnetz. Willst du die App unterwegs nutzen, schaltest du in der
`docker-compose.yml` den zweiten Port ein:

```yaml
    environment:
      - PUBLIC_PORT=3082
      - PUBLIC_URL=https://spoolcore.example.org/
    ports:
      - "3080:3080"
      - "127.0.0.1:3082:3082"
```

Vor `127.0.0.1:3082` gehört dann ein Reverse Proxy oder Tunnel mit HTTPS. Dieser Port antwortet nur auf Anfragen
mit dem App-Schlüssel. Den erzeugt SpoolCore beim ersten Start und legt ihn als `app-key` in den Datenordner. Ein
normaler Browser ohne Schlüssel bekommt nur *Kein Zugang.* zu sehen, dieser Weg ist also für die App gedacht.
Läuft SpoolCore unter einem Unterpfad, gehört der Pfad mit in `PUBLIC_URL`, etwa
`https://spoolcore.example.org/spoolcore/`.

Die Schritte im Einzelnen, mit Beispielen für Tailscale Funnel und Caddy, stehen in
[Access from outside](remote-access.md) (englisch). Was die App über dein Netz annimmt, steht unter
[Security](../SECURITY.md).

## Datensicherung

Deine Daten liegen in zwei Docker-Volumes.

Im Volume `spoolman-data` steckt die Datenbank von Spoolman: Hersteller, Filamente und Spulen mit Gewicht, Preis,
Lagerort, Archiv-Status und dem NFC-Tag, mit dem eine Spule verknüpft ist.

Das Volume `app-data` ist der Datenordner von SpoolCore (`/data` im Container):

| Datei | Inhalt |
|---|---|
| `store.json` | Leerspulen, welche Spule auf welcher Leerspule sitzt, Slot-Zuordnungen, Druckprotokoll, Wägungen, Inventuren |
| `app-key` | Schlüssel für den Zugriff von außen (nur mit `PUBLIC_PORT`) |
| `app-log.jsonl` | Diagnose der NFC-Scans aus der Android-App |
| `catalog.json`, `bambu-colors.json` | Zwischenspeicher des Katalogs, wird bei Bedarf neu geladen |

Sichere beide Volumes zusammen und halte die Container dafür an. Im Ordner `spoolcore`:

```bash
docker compose stop
docker run --rm \
  -v spoolcore_spoolman-data:/spoolman:ro \
  -v spoolcore_app-data:/app-data:ro \
  -v "$PWD":/backup \
  alpine tar czf /backup/spoolcore-backup.tar.gz /spoolman /app-data
docker compose start
```

Zum Zurückspielen hältst du die Container an und packst das Archiv in die Volumes aus:

```bash
docker compose stop
docker run --rm \
  -v spoolcore_spoolman-data:/spoolman \
  -v spoolcore_app-data:/app-data \
  -v "$PWD":/backup \
  alpine sh -c "rm -rf /spoolman/* /app-data/* && tar xzf /backup/spoolcore-backup.tar.gz -C /"
docker compose start
```

Kann SpoolCore beim Start die `store.json` nicht lesen, legt es eine Kopie der kaputten Datei daneben
(`store.json.defekt-` mit Zeitstempel) und fängt mit einer leeren an. Spiel in dem Fall deine Sicherung zurück.

## Aktualisieren

```bash
cd spoolcore
git pull
docker compose pull spoolman
docker compose up -d --build
```

Deine Daten bleiben in den Volumes. Häng bei `docker compose down` kein `-v` an, das löscht die Volumes. Die
Android-App aktualisierst du, indem du die neue APK über die alte installierst.

## Wenn etwas nicht klappt

### Der Katalog lädt nicht

**Spule anlegen** meldet dauerhaft, dass der Katalog zum ersten Mal geladen wird. Dann hat SpoolCore ihn nicht
herunterladen können. In `docker compose logs app` steht in dem Fall eine Zeile, die mit
*Catalogue download incomplete* beginnt (bei `SPOOLCORE_LANG=de`: *Katalog-Abruf unvollständig*). Der Server
braucht HTTPS-Zugang zu `donkie.github.io` und `raw.githubusercontent.com`. Er versucht es jede Stunde von
selbst wieder. Kommt dein Server dort nicht hin, lass `CATALOG_URL` und `BAMBU_COLORS_URL` auf eine Kopie
zeigen, die du selbst bereitstellst.

### „Spoolman ist nicht erreichbar“

Diese Meldung kommt, wenn Spoolman nicht antwortet. Prüf mit `docker compose ps`, ob beide Container laufen, und
schau in `docker compose logs spoolman`. Läuft Spoolman woanders, muss `SPOOLMAN_URL` dorthin zeigen.

### Die Direktverbindung klappt nicht

Unter **Einstellungen → Drucker direkt verbinden** steht der Zustand. *Der Drucker lehnt den Zugangscode ab*: lies
den Code am Drucker neu ab und trag ihn ein. *Verbindung verloren*: prüf, ob der Drucker an ist, ob die IP-Adresse
noch stimmt und ob „Nur LAN“ und der Entwicklermodus eingeschaltet sind. *Wartet auf die erste Meldung*: die
Verbindung steht, aber der Drucker schickt nichts. Meist stimmt dann die Seriennummer nicht.

Solange die Verbindung fehlt, zeigt die Seite **Drucker** den Drucker als aus. SpoolCore versucht es von selbst
weiter, zuletzt alle fünf Minuten, und meldet den Stand neu, sobald der Drucker wieder da ist.

### Die Druckerseite bleibt leer

**Drucker** zeigt *Home Assistant hat noch keinen Stand vom Drucker geschickt*. Prüf in Home Assistant, ob der
`rest_command` neu geladen wurde, ob die Automation existiert und eingeschaltet ist und was ihre Traces zeigen. In der Automation muss die Adresse stehen, unter der Home Assistant SpoolCore erreicht, nicht `localhost`.
Ob der Weg von Home Assistant zu SpoolCore frei ist, testest du in einem Terminal auf dem Home-Assistant-Rechner,
während gerade nichts druckt:

```bash
curl -X POST -H 'content-type: application/json' -d '{"status":"idle"}' http://192.168.1.50:3080/api/hook/printer
```

Kommt `{"ok":true}` zurück, ist SpoolCore erreichbar, und der Fehler steckt in der Automation.

### Ein Druck wurde nicht abgebucht

Schau ins **Protokoll** auf der Druckerseite. *nicht abgebucht, keine Spule zugeordnet* heißt, im Slot war keine
Spule eingetragen. Buch den Verbrauch mit **Spule wählen** nach und ordne den Slots vor dem nächsten Druck ihre
Spulen zu. *Verbrauch unbekannt, der Drucker hat kein Gewicht gemeldet* heißt, der Sensor für das Druckgewicht
hatte keine Gramm je Slot. Dann trägst du sie selbst ein. Wann ha-bambulab das Druckgewicht liefert, steht in
[Printers](printers.md).

### Im Protokoll steht „Unklar beendet“

SpoolCore hat das Ende eines Drucks nicht mitbekommen, weil Home Assistant oder der Server weg war, und hat es
erst beim nächsten Druck gemerkt. Abgebucht wurde der Anteil des letzten bekannten Fortschritts. Passt das nicht,
nimm es mit **Rückgängig** zurück und buch die richtige Menge im Bereich der Spule über
**Verbrauch von Hand abbuchen** ab.

### Die App findet den Server nicht

Die App zeigt *Das Lager ist nicht erreichbar*. Prüf, ob das Handy im Heim-WLAN hängt und nicht im Gastnetz oder
im Mobilfunk, und ob die Adresse den Port enthält, also etwa `192.168.1.50:3080`. Öffne
`http://192.168.1.50:3080/health` im Browser des Handys: Die Antwort muss `"spoolcore"` enthalten. Kommt auch der
Browser nicht durch, liegt es meist an der Firewall des Servers. Auf dem Fehlerbildschirm kannst du die Adresse
korrigieren und **Nochmal versuchen** tippen.

### Zu Hause läuft die App, unterwegs nicht

Prüf, ob `PUBLIC_PORT` und `PUBLIC_URL` gesetzt sind und der Container neu gestartet wurde. `PUBLIC_URL` muss mit
`https://` beginnen, den Hostnamen kleingeschrieben enthalten und mit einem Schrägstrich enden. Danach die App
einmal zu Hause öffnen, damit sie sich die öffentliche Adresse holt. Von außen sollte
`https://spoolcore.example.org/health` mit *No access.* antworten (oder *Kein Zugang.*, je nach Sprache). Das
zeigt, dass der Proxy bis zu SpoolCore durchkommt. Sagt die App, ihr Schlüssel passe nicht mehr, öffne sie einmal
zu Hause, dann holt sie sich den neuen.

### Das Handy liest keinen NFC-Tag

NFC muss eingeschaltet sein. Halt die Rolle ruhig ans Handy, bis es vibriert, und öffne Folienbeutel vorher.
*Das ist kein Bambu-Tag, oder dieses Handy kann diesen Tag-Typ (MIFARE Classic) nicht lesen* heißt: entweder
ein anderer Tag oder ein Handy ohne MIFARE Classic. *Der NFC-Tag lässt sich nicht entsperren* bedeutet meistens,
dass es keine Bambu-Lab-Rolle ist. Jeder Scan landet in einem Protokoll auf deinem Server.
`docker compose exec app tail -n 30 /data/app-log.jsonl` zeigt, ob der Tag gefunden, gelesen und beantwortet
wurde.
