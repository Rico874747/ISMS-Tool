# Anleitung: LUEG auf Windows oder Mac starten

*LUEG – Alles im Blick. Immer einen Schritt voraus.*

Diese Anleitung ist für Personen ohne Entwicklungserfahrung geschrieben. Sie brauchen etwa 20 Minuten, davon dauert das erste Starten allein 5 bis 10 Minuten.

## Was wird installiert?

| Software | Wozu | Kosten |
|---|---|---|
| **Docker Desktop** | Startet die Datenbank (PostgreSQL) und LUEG in abgeschotteten «Containern». Sie müssen PostgreSQL nicht selbst installieren. | Gratis für Privatpersonen und Firmen unter 250 Mitarbeitenden und unter 10 Mio. USD Umsatz, sonst lizenzpflichtig |
| Alternative: **Podman Desktop** | Gleiche Aufgabe, vollständig Open Source | Gratis |
| Ein Browser | Bedienung des Tools (Edge, Chrome, Firefox, Safari) | Gratis |

Optional: **pgAdmin** oder **DBeaver**, falls Sie direkt in die Datenbank schauen wollen (Verbindung siehe unten).

---

## Teil A: Windows

### 1. Docker Desktop installieren (einmalig)

1. Öffnen Sie https://www.docker.com/products/docker-desktop/ und klicken Sie auf **Download for Windows**.
2. Führen Sie die heruntergeladene Datei aus. Lassen Sie die Option **«Use WSL 2»** angehakt.
3. Starten Sie den Computer neu, wenn Sie dazu aufgefordert werden.
4. Starten Sie **Docker Desktop** über das Startmenü. Akzeptieren Sie die Bedingungen. Ein Konto brauchen Sie nicht («Continue without signing in» bzw. «Skip»).
5. Warten Sie, bis unten links **«Engine running»** (grün) steht.

> Falls eine Meldung zu **WSL** erscheint: Öffnen Sie «Eingabeaufforderung» als Administrator, geben Sie `wsl --update` ein, drücken Sie Enter und starten Sie den Computer neu.

### 2. Code herunterladen

1. Öffnen Sie Ihr Repository auf GitHub: `https://github.com/<Ihr-Konto>/isms-tool`
2. Klicken Sie auf den grünen Knopf **Code** und dann **Download ZIP**.
3. Entpacken Sie die ZIP-Datei, z.B. nach `Dokumente\isms-tool`. (Rechtsklick › «Alle extrahieren»)

### 3. Starten

1. Öffnen Sie den entpackten Ordner.
2. Doppelklicken Sie auf **`start-windows.bat`**.
   - Falls Windows warnt («Der Computer wurde durch Windows geschützt»): **Weitere Informationen** › **Trotzdem ausführen**.
3. Beim ersten Mal lädt und baut Docker alles (5 bis 10 Minuten). Danach öffnet sich der Browser mit http://localhost:3000.
   Falls die Seite noch nicht lädt, warten Sie eine Minute und laden Sie neu (F5).

**Beenden:** Doppelklick auf `stop-windows.bat`. Ihre Daten bleiben erhalten.

---

## Teil B: Mac

### 1. Docker Desktop installieren (einmalig)

1. Öffnen Sie https://www.docker.com/products/docker-desktop/ und wählen Sie **Download for Mac**:
   - **Apple Silicon** (M1, M2, M3, M4 …) oder **Intel**. Sie sehen es unter  › «Über diesen Mac».
2. Öffnen Sie die heruntergeladene `.dmg`-Datei und ziehen Sie Docker in den Ordner **Programme**.
3. Starten Sie **Docker** aus dem Ordner Programme, bestätigen Sie die Sicherheitsabfrage und akzeptieren Sie die Bedingungen. Ein Konto brauchen Sie nicht.
4. Warten Sie, bis das Wal-Symbol oben in der Menüleiste ruhig ist und Docker «running» meldet.

### 2. Code herunterladen

1. Öffnen Sie Ihr Repository auf GitHub, klicken Sie auf **Code** › **Download ZIP**.
2. Die ZIP-Datei wird im Ordner «Downloads» automatisch entpackt. Verschieben Sie den Ordner z.B. in «Dokumente».

### 3. Starten

1. Öffnen Sie das Programm **Terminal** (Spotlight: ⌘ + Leertaste, «Terminal» eingeben).
2. Tippen Sie `bash ` (mit Leerzeichen danach), ziehen Sie die Datei **`start-mac.command`** aus dem Finder ins Terminal-Fenster und drücken Sie Enter.
3. Beim ersten Mal dauert es 5 bis 10 Minuten. Danach öffnet sich der Browser mit http://localhost:3000.

Ab dem zweiten Mal genügt meist ein Doppelklick auf `start-mac.command` (beim ersten Doppelklick: Rechtsklick › **Öffnen**, um die Sicherheitswarnung zu bestätigen).

**Beenden:** `stop-mac.command` auf dieselbe Art ausführen. Ihre Daten bleiben erhalten.

---

## Teil C: Erste Schritte im Tool

1. **Anmelden** mit `admin@example.ch` und Passwort `admin`.
2. Oben rechts auf Ihren Namen › **Benutzer und Mandanten** › **Passwort ändern**.
3. Beim ersten Start sind **Beispieldaten** geladen (Muster Gruppe mit drei Gesellschaften, fünf Schutzobjekten, einem Ransomware-Risiko). Damit können Sie alles ausprobieren.
4. Für Ihre echten Daten legen Sie unter **Benutzer und Mandanten** › **Neuer Mandant** einen Mandanten an und wechseln oben links in der Mandantenwahl dorthin. Das Tool merkt sich den zuletzt genutzten Mandanten.

### Beratungsmandate (Kunden als Beraterin oder Berater betreuen)

Für jeden Beratungskunden legen Sie einen eigenen Mandanten an, statt im Konzernmandanten zu arbeiten. Ein Konto (E-Mail und Passwort) gilt für alle Mandanten, in denen Sie Mitglied sind. Nach der Anmeldung wählen Sie den Mandanten (vorgeschlagen ist der zuletzt genutzte); gewechselt wird jederzeit oben links in der Kopfzeile.

1. **Benutzer und Mandanten** › **Neuer Mandant** › **Grundtyp**: zuerst die Struktur, dann das Verhältnis.
   - **Konzerngruppe**: Holding mit Tochtergesellschaften, mit Gewichtung und konsolidierter Gruppensicht.
   - **Einzelfirma**: eine Firma ohne Gruppenstruktur, z.B. für eine Risikoanalyse oder ein Interview. Die Struktur wird beim Anlegen festgelegt und später nicht umgewandelt.
   - Verhältnis: **Beratungsmandat**, **eigene Organisation** oder **Demo** (leerer Mandant zum Ausprobieren).
2. **Firma** bzw. **Gruppe**: Bei einer Einzelfirma Firmenname, Land und Branche; daraus entsteht genau eine Gesellschaft. Bei einer Gruppe Name der Gruppe, Holding (Name, Land, Branche) und mindestens eine Tochter mit übergeordneter Gesellschaft, Beteiligung, Bedeutung B, Konsolidierung und optional Grössenklasse.
3. **Mandat** (nur Beratungsmandat): Auftrag (Pflicht), Beginn und geplantes Ende, Ansprechperson beim Kunden. Der Zugang endet nicht automatisch mit dem Mandatszeitraum. Die Angaben lassen sich später unter Benutzer und Mandanten › Beratungsmandat ändern.
4. **Inhalte**: Stammdaten als Standard oder als Kopie eines bestehenden Mandanten bzw. einer Vorlage (Skalen, Risikomodell, Gruppen, Klassen, Rollen, Gefährdungen, Szenarien). Kataloge wie ISO/IEC 27002 können mitkopiert werden, wenn Ihre Lizenz das abdeckt; die Bestätigung und die Lizenzquelle werden am Mandanten festgehalten. Aus einer Vorlage lassen sich auch Controls, Akzeptanzkriterien, Regeln und Checklisten-Vorlagen übernehmen. Der Gefährdungskatalog BSI G 0 ist immer dabei.
5. **Personen**: Kontakte beim Kunden als Interviewpartner oder Aufgabenträger (ohne Login). Mit «Login» erhält die Person ein Konto mit Startpasswort, das nur einmal angezeigt wird.

Bei einer **Einzelfirma** heisst der Bereich unter Stammdaten › Organisation «Firma», ohne Gruppenfelder und ohne «Neu»; die Auswahl der Gesellschaft in der Kopfzeile entfällt. Bei einer **Gruppe** ist «Neu» unter Gesellschaften nur für Gesellschaften dieser Gruppe gedacht; für einen neuen Kunden legen Sie einen neuen Mandanten an.

Mit **Als Vorlage speichern** machen Sie aus dem aktuellen Mandanten eine eigene Vorlage (ohne Schutzobjekte, Risiken und Personen), z.B. «Vorlage Gemeinde» mit Ihren bewährten Controls und Regeln.

### Kontinuität (BCM) an Schutzobjekten

Am Schutzobjekt unter «Weitere Angaben» › **Kontinuität (BCM)**: MTPD (maximal tolerierbare Ausfallzeit), MBCO (minimales Notbetriebsniveau), RTO (Wiederanlaufzeit) und RPO (tolerierbarer Datenverlust). Prozesse geben das **Soll** vor (MTPD, MBCO, RTO, RPO), Informationen das RPO-Soll; Applikationen, Systeme/Plattformen und Infrastrukturen erfassen das **Ist**. Werte, die für die Gruppe nicht gelten, sind ausgegraut.
- Das strengste Soll wird über die Abhängigkeiten nach unten vererbt (wie der Schutzbedarf). Eine begründete **Abweichung** vom vererbten Soll ist möglich.
- Ist schlechter als Soll = **BCM-Lücke** (rot am Schutzobjekt, in der Liste und auf der Übersicht). Hinweis, wenn die RTO eines Prozesses grösser als seine MTPD ist oder ein Ist-Wert fehlt.
- Stammdaten › **BCM**: Stufen frei definieren (Zeitstufen in Stunden, MBCO in Prozent) und festlegen, welcher Wert für welche Gruppe als Soll oder Ist gilt.

### Kataloge importieren (OSCAL)

Die Normtexte sind urheberrechtlich geschützt und deshalb nicht im Tool enthalten. Sie importieren Ihre **lizenzierte** Ausgabe. Standardformat von LUEG ist **OSCAL** (NIST Open Security Controls Assessment Language), damit Kataloge mit anderen Tools ausgetauscht werden können.

- **Direkt eingelesen** werden OSCAL-Kataloge (.json, .xml) und die **LUEG-OSCAL-Tabelle** (.xlsx oder .csv mit festen Spalten; leere Vorlage über den Knopf **OSCAL-Vorlage** oder im Ordner `vorlagen`, Erklärung der Spalten im Blatt «Legende»).
- **Andere Excel-Dateien** (z.B. Kundenvorlagen oder Kataloge von Normgebern) wandelt der Import-Assistent mit einem **Importprofil** in OSCAL um. Die erzeugte OSCAL-Datei können Sie vor dem Import herunterladen und prüfen.
- **Export**: Jeder Katalog lässt sich unter **OSCAL exportieren** als OSCAL JSON, OSCAL XML oder OSCAL-Tabelle (Excel, CSV) herunterladen.

Ablauf:

1. **Kataloge und SoA** › **Katalog importieren**: Ziel (neuer Katalog mit Name, Version, Herausgeber oder Aktualisieren eines bestehenden), Datei und Sprache wählen › **Weiter**. Bei OSCAL werden Name und Version aus der Datei übernommen, und es geht direkt zur Vorschau.
2. **Zuordnung** (nur bei Excel): LUEG schlägt anhand der Spaltenköpfe vor, welche Spalte in welches Feld kommt, und Sie legen fest, was importiert wird. Felder: Titel, Kurzfassung, Beschreibung, Massnahme, Zweck, Anleitung, Weitere Informationen. Je Feld wählen Sie die Spalte und den Teil der Zelle (ganze Zelle, nur erste Zeile, ohne erste Zeile oder ein Abschnitt wie «Zweck»). Leer gelassene Felder werden nicht importiert. Dazu kommen die Nummer (z.B. aus Kapitel, Unterkapitel und Massnahme; «4/1/0» wird «4.1»), Kapitel- und Unterkapiteltitel aus eigenen Blättern, die Spalte «Aktion» (Zeilen mit D werden übersprungen), Rollen-Spalten R1 bis Rn (D gilt als RACI «R»), Attribute, Key Control, Priorität, Muss, Gewicht und weitere Spalten als Zusatzfelder.
3. **Vorschau und Import**: Die Tabelle zeigt Nummer, Ebene, Titel und Texte. Bei Excel laden Sie mit **OSCAL herunterladen** die umgewandelte Datei zur Prüfung. Optional verknüpfen Sie den Katalog mit einem anderen (Anhang A der ISO 27001, z.B. A.5.1, mit ISO 27002 5.1; wird vorgeschlagen, wenn die Datei solche Verknüpfungen enthält). Die Zuordnung speichern Sie als **Importprofil**; beim nächsten Import derselben Vorlage wird es automatisch erkannt. Ein erneuter Import in denselben Katalog aktualisiert die Einträge ohne Dubletten.

**Mitgelieferte Importprofile** werden automatisch erkannt: «Kundenvorlage Kapitel / Unterkapitel / Einträge» (z.B. ISO/IEC 27001:2022: «Text D» wird Kurzfassung, erste Zeile Titel, «Kurztext D» Beschreibung) und «IKT-Minimalstandard 2023 (BWL)» (Nummern «1-ID / 1-AM / 1» werden «ID.AM-1», Titel aus den Blättern «Kapitel» und «Unterkapitel», Anforderungen ohne eigenen Titel erhalten den ersten Satz als Titel). Über «Anderes Importprofil anwenden» wählen Sie ein Profil auch von Hand.

Weitere Schritte nach dem Import:

1. **Als Controls übernehmen**: alle Anforderungen oder eine Auswahl (Kapitel, Attribut, verantwortliche Rolle) werden 1:1 zu Controls mit Massnahmentext und verantwortlichen Rollen. Auf Wunsch entstehen Standardregeln: Kapitel 5 und 6 für Prozesse, 7 für Infrastrukturen, 8 für Systeme und Applikationen.
2. Die **Anwendbarkeitserklärung (SoA)** pflegen Sie je Gesellschaft direkt in der Tabelle (ein Ausschluss braucht eine Begründung) und exportieren sie als Excel. Ein Klick auf den Titel zeigt Kurzfassung, Beschreibung, Normtext, Attribute und Rollen.

### Controls den Schutzobjekten zuordnen

- **Am Schutzobjekt** › **Control zuordnen**: «Aus Katalog» nach Nummer suchen (z.B. 8.13). Fehlt das Control noch, wird es angelegt. Die Tabelle zeigt Normnummer, Status, Erfüllungsgrad, Akzeptanzkriterium und Herkunft (manuell, Regel).
- **Vorschläge aus Regeln** erscheinen am Schutzobjekt: übernehmen oder begründet als nicht anwendbar festhalten.
- **Am Control** › **Anwendbarkeitsregeln**: Gruppe, optional Klasse und Mindest-Schutzbedarf, Modus «Vorschlag» oder «Pflicht». Pflicht ordnet automatisch zu, auch später erfasste Schutzobjekte. Mit «Auf mehrere Schutzobjekte ausrollen» ordnen Sie viele Objekte auf einmal zu.
- **Erfüllungsmatrix**: Controls × Schutzobjekte als Heatmap, filterbar nach Katalog, Kapitel und Gruppe. Klick auf ein leeres Feld ordnet zu.
- In **Kataloge und SoA** zeigt die Spalte **Schutzobjekte** je Anforderung, an wie vielen Objekten sie umgesetzt ist und den durchschnittlichen Erfüllungsgrad.

### Controls filtern

Controls › **Filter hinzufügen**: Dimension wählen, dann Werte. Innerhalb einer Dimension gilt «oder», zwischen Dimensionen «und» (z.B. Cybersecurity-Konzept «Detect» und Schutzobjekt-Gruppe «Applikationen»). Die Zahl hinter jedem Wert zeigt die Anzahl Controls. Der Filter steht in der Adresse und lässt sich als Lesezeichen speichern.
- **Aus dem Katalog** (schreibgeschützt): Control-Typ, Schutzziele, Cybersecurity-Konzepte, Operative Fähigkeiten, Sicherheitsdomänen, Kapitel, Norm.
- **Aus dem Modell**: Herkunft, Umsetzungsstand, Art, Owner, Rolle (RACI), Schutzobjekt-Gruppe, Gefährdung, Risikobezug.
- **Eigene Attribute** (Stammdaten › Attribute, für alle Mandanten gleich, nur Administratoren): z.B. Aufwand, Kosten, Prüfintervall, Wirkungsebene. Die Werte setzen Sie am Control im Bereich «Attribute».

### Massnahmen filtern

Massnahmen › oben die **vordefinierten Ansichten** «Meine überfälligen», «Hohe Priorität offen», «Aus letztem Interview» und «Zu hohen Risiken». Mit **Filter hinzufügen** kombinieren Sie weitere Kriterien (innerhalb eines Kriteriums «oder», zwischen Kriterien «und»):
- **Steuerung und Termine**: Status (inkl. «verschoben»), Priorität, Termin (überfällig, fällig in 30 Tagen, dieses Quartal, ohne Termin), Zuständigkeit (auch Personen ohne Login), Meine Massnahmen, Fortschritt. Zusätzlich «Termin von / bis» für einen frei wählbaren Zeitraum.
- **Herkunft**: Quelle (Risiko, Interview, Audit, Pentest, Incident, Management-Review, eigene), Risikoanalyse, Interview, Control, Normanforderung.
- **Kontext**: Gesellschaft, Schutzobjekt und Schutzobjekt-Gruppe, Risikohöhe, Typ (technisch, organisatorisch, personell, physisch, aus den verknüpften Controls), Erstellt, Zuletzt geändert.
- **Eigene Attribute** wie Aufwand und Kosten: unter Stammdaten › Attribute festlegen, ob ein Attribut für Controls, Massnahmen oder beide gilt; Werte über das Symbol rechts in der Zeile setzen.

### Interviews für die Gap-Analyse

1. **Checkliste**: Interviews › **Neues Interview** (Titel, Gesellschaft, optional Schutzobjekt, Interviewpartner, Gefährdungskataloge). Ohne Vorlage öffnet sich der Checklisten-Editor:
   - links die **Quellen**: Katalog nach Kapiteln, eigene Controls, offene Massnahmen; ankreuzen und **Hinzufügen**;
   - **Filterregel**: z.B. Rolle «IT-Leitung» mit Buchstabe R, Kapitel, Attribute, nur Schlüsselcontrols oder Erfüllungsgrad unter x %. Die Vorschau zeigt Treffer und neue Punkte. **Regel neu anwenden** zeigt, was dazukommt und was nicht mehr passt (auf Wunsch entfernen);
   - **Eigener Prüfpunkt**, Reihenfolge mit den Pfeilen, **Als Vorlage speichern** für die nächsten Kunden.
2. **Interview-Maske**: oben das Control (Zweck, Anleitung, Akzeptanzkriterien, Rollen aufklappbar), links **Befund**, rechts **Massnahmen zur Verbesserung** (orange, solange der Erfüllungsgrad unter 100 % liegt und noch keine Massnahme steht). Unten Erfüllungsgrad in 10-%-Schritten, **Zuständig** (Person aus den Stammdaten oder mit dem Personen-Symbol neu erfassen, auch ohne Login), Termin und Priorität; weitere Massnahmen mit **+ Massnahme**. Rechts Risiken zuordnen und Gefährdungen wählen: Vorschläge aus der Gefährdungsmatrix anklicken, aus dem Katalog wählen oder frei erfassen (frei erfasste bleiben ausserhalb der Kataloge).
3. **Navigation** wie beim Kassettenrekorder: ⏮ Anfang, ◀ zurück, ▶ vorwärts, ⏭ Ende (auch Alt+Pfeiltasten, Alt+Pos1/Ende, Alt+S speichert). Beim Blättern wird automatisch gespeichert. «Sprung zu» und «nur offene» helfen bei langen Listen; das Interview öffnet sich wieder beim zuletzt bearbeiteten Punkt.
4. **Ergebnisse** gelten sofort, ohne Freigabe: Erfüllungsgrad je Gesellschaft (und am Schutzobjekt, falls gewählt), Massnahmen in der Massnahmenliste (Nummer MSN-…), Verknüpfung mit Risiken. Nach einem Review mit den Interviewpartnern können Sie alles weiter anpassen; der Status (geplant, in Durchführung, im Review, abgeschlossen) dient der Übersicht.

**RACI-Matrix** (Stammdaten › RACI-Matrix): Rollen je Control mit R, A, C, I. Beim Import wird «D» der Vorlage zu R. Rot = kein R, orange = mehr als ein A.

**Gefährdungsmatrix**: Controls des Katalogs × Gefährdungen. **Best-Practice-Vorschlag laden** füllt die Zuordnung ISO/IEC 27002:2022 → BSI G 0 als offene Vorschläge (○); bestätigen oder verwerfen je Zeile, Spalte oder alle auf einmal, Zellen manuell setzen. Weitere Gefährdungskataloge richten Sie unter Stammdaten › Gefährdungen und Szenarien ein; BSI G 0 bleibt schreibgeschützt.

### Assessments (Reifegrad, z.B. IKT-Minimalstandard)

Menü «Assessments» › «Neues Assessment»: Titel, Katalog (z.B. IKT-Minimalstandard 2023), Gesellschaft und Soll-Wert (Vorgabe 2.6) wählen. Alle Anforderungen des Katalogs werden übernommen.

- **Bewertung:** je Aktivität Tier 0–4 oder n/a wählen und im Kommentar begründen (bei n/a Pflicht). Gespeichert wird sofort. Über das Symbol rechts öffnet sich die Detailmaske mit Massnahmen, Zuständigkeit, Termin und Risiken.
- **Excel übernehmen:** Ein ausgefülltes Assessment-Tool IKT-Minimalstandard (Excel des BACS) hochladen. Bewertung (Spalte D) und Kommentar (Spalte E) werden übernommen. n/a ohne Kommentar bleibt offen, weil die leere Vorlage überall n/a vorbelegt. Bereits bewertete Punkte werden nur mit «überschreiben» ersetzt.
- **Resultate:** Berechnung wie im Assessment-Tool 1.11: Kategorie = Mittelwert der bewerteten Aktivitäten (n/a zählt nicht), Funktion = Mittelwert der Kategorien, Gesamtreife = Mittelwert der Funktionen; erfüllt, wenn Ist ≥ Soll. Netzdiagramme mit Ist, Ø und Soll. Soll-Werte je Kategorie lassen sich anpassen.
- **Drucken / PDF:** «Assessment-Bericht» mit Kennzahlen, Bewertungsskala, Gesamtreife, je Funktion Tabelle und Netzdiagramm und allen Aktivitäten mit Bewertung, Priorität und Kommentar (Detail: mit Massnahmen).
- Der Reifegrad fliesst als Tier × 25 % in SoA und Erfüllungsmatrix ein.
- Die BWL-Priorisierung und die Referenzen je Aktivität stehen im OSCAL-Katalog `ikt-minimalstandard-2023_de.oscal.json`. Für bereits importierte IKT-Kataloge diese Datei erneut importieren.

#### Bereiche (z.B. IT und OT) und Konsolidierung

- Beim Anlegen eines Assessments optional den **Bereich** angeben (z.B. IT, OT). Mit «Als weiteren Bereich kopieren» entsteht ein zweites Assessment mit gleichem Katalog, Soll-Werten und Beteiligten, aber ohne Bewertungen. Jeder Bereich wird eigenständig bewertet, ausgewertet und gedruckt.
- Assessments › Reiter «Konsolidierungen» › «Neue Konsolidierung»: mindestens zwei Bereichs-Assessments derselben Gesellschaft wählen, Gewichte optional (gleich = einfacher Mittelwert).
- Berechnung: je Kategorie gewichteter Mittelwert der Bereiche, danach Funktion und Gesamt wie im Assessment-Tool. Erfüllt, wenn der konsolidierte Wert das Soll erreicht (Entscheid). Liegt ein Bereich unter Soll oder weichen die Bereiche um 1 Tier oder mehr ab, wird die Zeile markiert; im Bericht steht dann «Erfüllt nur im Mittel».
- Bericht «Konsolidiertes Assessment»: Kennzahlen, Bereiche, je Funktion Vergleichstabelle und Netzdiagramm (Soll, je Bereich, konsolidiert), Liste der Abweichungen.

### Gefährdungsmatrix: Vorschläge für alle Kataloge

«Best-Practice-Vorschlag laden» funktioniert für jeden Katalog und ohne KI. LUEG sucht je Anforderung in dieser Reihenfolge: ISO 27002 bzw. ISO 27001 Anhang A direkt, verknüpfte Anforderungen (z.B. NIS-2 ↔ ISO 27002, auch bereits bestätigte Gefährdungen), Referenzen im Text (z.B. «ISO/IEC 27001:2022 A.5.9» im IKT-Minimalstandard), zuletzt Stichwörter je elementarer Gefährdung. Vorschläge aus Stichwörtern erscheinen orange (◌). Die Herkunft steht im Tooltip der Zelle. Alles bleibt offen, bis es bestätigt wird.

### Risikoanalysen und Risikomodelle

**Risikoanalysen** (Stammdaten › Risikoanalysen): eine unternehmensweite Analyse (z.B. «Cyber-Risiken Muster AG») für die Berichterstattung an die Geschäftsleitung und beliebig viele fachspezifische für ein Produkt, Projekt, eine Applikation oder einen Prozess. Jedes Risiko gehört zu genau einer Risikoanalyse. Der Schalter **Standard-Risikoanalyse** legt fest, welche die Übersicht beim Start zeigt (genau eine). Auf der Übersicht und unter Risiken schalten Sie oben rechts zwischen den Risikoanalysen um.

**Risikomodelle** (Stammdaten › Risikomodell): **Neues Modell** mit Matrix 4 × 4, 5 × 5 oder 4 × 6 (Wahrscheinlichkeit × Auswirkung). Im Editor:
- **Risikostufe setzen**: Stufe wählen, dann Felder anklicken.
- **Feldfarbe setzen**: Farbe wählen, dann Felder anklicken (übersteuert die Farbe der Stufe).
- **Akzeptanzlinie**: akzeptable Felder anklicken; die dicke Linie trennt akzeptabel von nicht akzeptabel. Ohne eigene Linie gilt der Risikoappetit (Score).
- Stufen mit Farbe, Akzeptanzinstanz je Stufe, Skalenbezeichnungen und Auswirkungskategorien.

Ein Modell, auf dem Bewertungen beruhen, ist gesperrt. Änderungen erfolgen über **Neue Version** (Entwurf), danach **Aktivieren** und der Risikoanalyse zuweisen. Jede Bewertungsperiode merkt sich ihr Modell; die Übersicht der Risikoanalysen zeigt, welches Modell jeweils zugrunde liegt.

### Risikoprozess

Risiken › **Neues Risiko** › Ablauf mit Prozesssymbolen: Szenario, Schutzobjekte, Gefährdungen, Auswirkungen und Brutto, Controls, Netto und Ziel, Akzeptanz, Massnahmen. Erledigte Schritte sind grün mit Haken, Zahlen zeigen die Anzahl Einträge; **Weiter** führt zum nächsten Schritt. Die Netto-Bewertung schlägt das Tool aus den Controls und deren Erfüllungsgrad vor; der Risk Owner bestätigt oder übersteuert mit Begründung.

Bewertungen gehören zu einer **Bewertungsperiode pro Jahr und Gesellschaft** innerhalb der Risikoanalyse (z.B. «Bewertung 2026», wird automatisch mit dem Modell der Risikoanalyse angelegt). Mit **genehmigen** wird sie eingefroren; die nächste Bewertung startet eine neue Periode. So entsteht der Mehrjahresvergleich.

### Business Impact Analyse (BIA)

Menü **BIA** › **Neue BIA** › Geschäftsprozess (Schutzobjekt der Gruppe Prozesse) wählen. Vorhandene BCM-Werte des Prozesses werden übernommen. Der Ablauf hat sechs Schritte mit Prozesssymbolen:
1. **Prozess**: Zweck, Ziele, Produkte, Empfänger, Spitzenzeiten; Prozesseigner und BCM-Verantwortliche/r.
2. **Ressourcen**: Personal (Normal- und Mindestbesetzung, Schlüsselpersonen, Stellvertretung), Applikationen, Systeme, Gebäude, Informationen, externe Lieferanten und Spezialisten, vor- und nachgelagerte Prozesse. Verknüpfte Schutzobjekte lassen sich mit einem Klick übernehmen.
3. **Schaden über Zeit**: Auswirkung je Kategorie nach 1 Stunde bis 1 Monat (Kategorien und Stufen aus dem Risikomodell). Ab der Stufe «nicht tragbar» ergibt sich der MTPD-Vorschlag.
4. **MTPD · RTO · RPO**: Werte festlegen (Abweichung vom MTPD-Vorschlag begründen). Die Werte werden ins Schutzobjekt übernommen und an die abhängigen Systeme vererbt; Lücken erscheinen sofort.
5. **Notfallmassnahmen**: Kontinuitätsstrategien (fehlende Vorbereitung als Massnahme mit Quelle «BIA») und Notfallablauf nach Phasen.
6. **Prüfung, Genehmigung**: einreichen; der Berater prüft, die bzw. der Prozessverantwortliche genehmigt die Beurteilung (oder Rückweisung mit Hinweis). Die genehmigte Version ist eingefroren; die jährliche Überprüfung startet mit **Neue Version**.

Die Schwelle «nicht tragbar» und das Prüfintervall stehen unter Stammdaten › BCM. Gedruckt werden der BIA-Bericht (Unterschriften Berater und Prozessverantwortliche/r) und die BIA-Übersicht aller Prozesse.

### Drucken / PDF

Oben rechts gibt es den Knopf **Drucken / PDF**:
- **Übersicht** und **Risiken**: Risikobericht der gewählten Risikoanalyse (Kennzahlen, Heatmap mit Akzeptanzlinie, Top 10, Entwicklung, Akzeptanzen, Kenntnisnahme mit Unterschrift). «Detail» ergänzt das ganze Register und je Risiko ein Detailblatt.
- **Risiko**: Risiko-Detailblatt mit Unterschriftsfeldern für Risk Owner und Risikoakzeptanz.
- **Kataloge und SoA**: Erklärung zur Anwendbarkeit mit Freigabe-Unterschrift; «Detail» mit Massnahmentext aus dem Katalog.
- **Interview**: Interview-Bericht mit Erfüllungsgrad je Prüfpunkt, Massnahmen und Bestätigung durch Interviewer und Interviewpartner.
- **Massnahmen**: Liste der angezeigten Massnahmen (aktiver Filter), optional nach Zuständigkeit gruppiert.

Im Dialog wählen Sie Umfang, Vertraulichkeit und (falls mehrere vorhanden) die Berichtsvorlage. Das PDF wird auf dem Server erzeugt und öffnet sich in einem neuen Tab. Jeder Ausdruck wird protokolliert.

#### Berichtsvorlagen

Unter **Stammdaten › Berichte** legen Sie fest, wie die Berichte eines Mandanten aussehen. Es kann mehrere Vorlagen geben (z.B. «Standard» und «Verwaltungsrat»); eine ist die Standardvorlage. Unter **Vorlage je Berichtsart** ordnen Sie einer Berichtsart eine andere Vorlage zu, im Druckdialog lässt sie sich zusätzlich wählen. Rechts zeigt eine Vorschau sofort, wie ein Bericht mit den aktuellen Einstellungen aussieht.

- **Seite & Deckblatt**: Papierformat, Ränder, optionales Deckblatt (Logo, Titel, Kopfdaten, Version, Verteiler), Wasserzeichen «Entwurf» für nicht genehmigte BIA und SoA.
- **Kopfzeile**: ein/aus, Logo links und rechts (PNG/JPG/SVG, z.B. Kunde und Beratungsfirma) mit Grösse per Schieberegler (Seitenverhältnis bleibt erhalten), Text in der Mitte, Linie. Die Logogrösse auf dem Deckblatt stellen Sie unter «Seite & Deckblatt» ein.
- **Fusszeile**: ein/aus, was links, in der Mitte und rechts steht (Text, Datum, Vertraulichkeit, Seitenzahl …) und der dezente **Produktvermerk LUEG** (Logo und Slogan, nur Logo, nur Slogan oder aus; standardmässig ein). Das LUEG-Logo erscheint sonst nirgends im Bericht.
- **Gestaltung**: Haupt- und Akzentfarbe, Schriftgrösse, Tabellenstil, Herausgeber. Eine **Kundenschrift** (TTF/OTF) kann hochgeladen werden; dabei bestätigen Sie, dass der Kunde die Schrift lizenziert hat.
- **Inhalte**: Abschnitte je Berichtsart ein- und ausblenden (z.B. Unterschriften, Heatmap, Notfallablauf).

Vertraulichkeit (Vorgabe) und die Bezeichnung der Unterschriftsfelder gelten für alle Vorlagen. Neue Mandanten aus einer Vorlage übernehmen deren Berichtsvorlagen samt Logos.

#### Einstellungen und Oberfläche anpassen

Alle Einstellungen sind im Menü **Einstellungen** gebündelt (Zahnrad unten in der Menüleiste, oder oben rechts im Benutzermenü › «Darstellung und Menü»).

- **Darstellung**: Thema **Hell**, **Dunkel**, **wie das System** oder **nach Sonnenstand** (tagsüber hell, nach Sonnenuntergang dunkel). Für den Sonnenstand wählen Sie einen Ort (z.B. Bern) oder geben Breiten- und Längengrad ein; die Zeiten werden lokal berechnet, ohne Internetdienst. Ausserdem Dichte (normal/kompakt) und Schriftgrösse.
- **Menü**: Menüleiste mit Icons und Namen, nur Icons oder automatisch (klappt beim Darüberfahren auf). Jede Funktion lässt sich für sich ein- und ausblenden, mit dem Stern als **Favorit** oben anheften und in der Reihenfolge verschieben. Diese Einstellungen gelten nur für Sie.
- **Organisation** (nur Administration): Links zu Stammdaten, Berichtsvorlagen, KI-Einstellungen und Benutzern sowie die **Funktionen für alle in diesem Mandanten**. Was hier ausgeschaltet ist (z.B. BIA bei einem Kunden ohne BCM), sieht niemand im Mandanten im Menü.

Mit **Suchen** oben (oder Ctrl+K) springen Sie direkt zu einer Funktion oder Einstellung.

---

## Teil D: KI-Vorschläge einschalten (optional)

Ohne KI funktioniert alles manuell. Mit KI erhalten Sie in den Schritten 1, 3, 4 und 5 Vorschläge, die Sie einzeln übernehmen oder verwerfen.

Die KI richten Sie direkt in LUEG ein: Menü oben rechts (Ihr Name) › **KI-Einstellungen** (nur Administratoren).

1. **Neue Verbindung** anlegen:
   - *Anthropic Claude*: API-Schlüssel eintragen (erstellen unter https://console.anthropic.com › **API Keys**; die API wird nach Verbrauch abgerechnet und ist **nicht** im Claude-Abo enthalten). Modell z.B. `claude-opus-5-5`.
   - *Lokales Modell* (z.B. Ollama auf demselben Rechner): Anbieter «OpenAI-kompatibel», Adresse `http://host.docker.internal:11434/v1`, Modell z.B. `llama3.1`, Betrieb «lokal». So verlassen keine Daten das Haus.
2. **Speichern und testen**: LUEG schickt eine kurze Anfrage und zeigt das Ergebnis an. Der Schlüssel wird verschlüsselt gespeichert und nie wieder angezeigt.
3. Die Verbindung mit dem Stern ist die **Standardverbindung** für alle Mandanten.
4. Je Mandant lässt sich festlegen: Standard verwenden, eine bestimmte Verbindung, KI aus, oder «nur lokale Modelle erlauben» (für Kunden, deren Daten das Haus nicht verlassen dürfen).

Die letzten KI-Anfragen des Mandanten (Zeitpunkt, Modell, Tokens, Ergebnis) stehen auf derselben Seite.

Hinweis: Die Schlüssel werden mit `SESSION_SECRET` (bzw. `AI_SECRET_KEY`) aus der Datei `.env` verschlüsselt. Wird dieser Wert geändert, müssen die API-Schlüssel neu erfasst werden. Solange in LUEG keine Verbindung erfasst ist, gilt wie bisher die KI-Einstellung aus der Datei `.env`.

---

## Aktualisieren

Ein Doppelklick auf **update-windows.bat** bzw. **update-mac.command** holt den neuesten Stand von GitHub und startet LUEG neu. Die Datenbank wird automatisch auf den neuen Stand gebracht; Ihre Daten und die Datei `.env` bleiben erhalten. Das funktioniert auch in einem Ordner, der aus dem ZIP entpackt wurde: Beim ersten Lauf wird er einmalig mit GitHub verbunden.

Einmalig vorbereiten (das Repository ist privat, daher ist eine Anmeldung bei GitHub nötig):

- **Windows**: «Git for Windows» installieren (https://git-scm.com/download/win, Standardeinstellungen). Beim ersten Update öffnet sich ein Browserfenster für die Anmeldung bei GitHub; danach ist sie gespeichert.
- **Mac**: Beim ersten Start bietet macOS die Installation der Entwicklerwerkzeuge (mit Git) an. Für die Anmeldung einmalig im Terminal `brew install --cask git-credential-manager` ausführen (Homebrew: https://brew.sh); beim ersten Update öffnet sich dann ebenfalls der Browser. Alternativ GitHub Desktop installieren und dort anmelden.

Ohne Git geht es weiterhin von Hand: LUEG stoppen, neues ZIP in einen neuen Ordner entpacken, `.env` aus dem alten Ordner kopieren, Startskript ausführen. Die Daten liegen in einem eigenen Docker-Speicher und bleiben auch dabei erhalten.

## Teil E: Daten, Sicherung, Probleme

**Wo sind die Daten?** In einem Docker-Speicher namens `isms-tool_isms-db`. Sie bleiben beim Stoppen und beim Aktualisieren erhalten.

**Sicherung erstellen** (im Tool-Ordner, Eingabeaufforderung bzw. Terminal):
```
docker compose exec db pg_dump -U isms isms > sicherung.sql
```

**Alles löschen und neu beginnen** (Achtung, löscht alle Daten):
```
docker compose down -v
```

**Neue Version installieren:** Neue ZIP herunterladen, entpacken, Ihre Datei `.env` in den neuen Ordner kopieren, starten. Die Datenbank wird automatisch nachgeführt.

**Direkt in die Datenbank schauen** (pgAdmin, DBeaver): Server `localhost`, Port `5433`, Datenbank `isms`, Benutzer `isms`, Passwort aus `.env` (Standard `isms-lokal`).

| Problem | Lösung |
|---|---|
| «docker wurde nicht gefunden» | Docker Desktop installieren und starten, dann erneut versuchen |
| «Cannot connect to the Docker daemon» | Docker Desktop ist nicht gestartet. Starten und warten, bis es «running» meldet |
| «port is already allocated» | Ein anderes Programm nutzt Port 3000. In `.env` `APP_PORT=3010` setzen und im Browser http://localhost:3010 öffnen |
| Browser zeigt «Seite nicht erreichbar» | 1 bis 2 Minuten warten, Seite neu laden. Status in Docker Desktop › Containers prüfen |
| Passwort vergessen | Alles löschen (siehe oben) und neu starten, oder in `.env` vor dem allerersten Start ein eigenes Passwort setzen |

### Podman statt Docker

Podman Desktop installieren (https://podman-desktop.io), beim Einrichten die **Compose**-Erweiterung aktivieren und eine Podman-Maschine starten. Danach im Tool-Ordner:
```
podman compose up -d --build
```
und im Browser http://localhost:3000 öffnen.
