# Agenda: come collegarla a Google Calendar

## Cos'è e come si installa

È una web app installabile (PWA): un sito che, una volta aggiunto alla Home o al Dock, si apre a tutto schermo come un'app vera, con la sua icona.

- **iPhone**: apri l'indirizzo in Safari, poi Condividi → "Aggiungi alla schermata Home".
- **Mac**: apri l'indirizzo in Safari, poi File → "Aggiungi al Dock" (oppure in Chrome: icona di installazione nella barra degli indirizzi).

I dati restano su Google Calendar: quello che crei o modifichi nell'app lo vedi subito anche in Google Calendar e viceversa.

## Cosa serve lato Google (una tantum, circa 10 minuti, gratis)

Google vuole sapere quale app chiede di accedere al tuo calendario. Per questo serve un "ID client", che si crea così:

1. Vai su https://console.cloud.google.com e accedi con il tuo account Google (quello del calendario).
2. Crea un nuovo progetto, per esempio "Agenda personale".
3. **Attiva l'API**: menu "API e servizi" → "Libreria" → cerca "Google Calendar API" → Abilita.
4. **Schermata di consenso** (menu "Google Auth Platform" o "Schermata consenso OAuth"):
   - tipo utente: **Esterno**;
   - nome app: "Agenda", email di supporto: la tua;
   - stato di pubblicazione: lascia **In test**;
   - in "Utenti di test" aggiungi il tuo indirizzo Gmail.
   Così l'app la può usare solo tu e Google non chiede nessuna verifica.
5. **Crea l'ID client**: "Client" (o "Credenziali") → Crea client OAuth → tipo **Applicazione web**.
   - "Origini JavaScript autorizzate": l'indirizzo dove gira l'app, per esempio `https://flsavoldelli.github.io`
   - "URI di reindirizzamento autorizzati": l'indirizzo completo dell'app, con la barra finale, per esempio `https://flsavoldelli.github.io/agenda/`
   - (per provarla sul Mac in locale aggiungi anche `http://localhost:8080` e `http://localhost:8080/`)
6. Copia l'ID client (finisce con `.apps.googleusercontent.com`).
7. Apri l'app → ⚙ Impostazioni → incolla l'ID → "Collega Google Calendar". Al primo accesso Google mostra un avviso "app non verificata": è normale per un'app tua in test, tocca "Continua".

L'ID client non è una password: può stare in chiaro. Non serve nessuna "chiave segreta".

## Permessi chiesti

- leggere l'elenco dei tuoi calendari;
- leggere, creare, modificare ed eliminare eventi.

Nient'altro (niente Gmail, niente Drive). Puoi revocare l'accesso in qualsiasi momento da https://myaccount.google.com/permissions.

## Limiti di questa prima versione

- **Accesso ogni ora**: senza un server, Google dà un permesso che dura un'ora. Quando scade l'app passa un attimo dalla pagina di Google e torna indietro da sola (se sei già loggato, non chiede nulla). Per eliminarlo serve un piccolo server che tenga un permesso permanente: è il passo naturale della versione 2.
- **Eventi ricorrenti**: si creano dal modulo e, quando ne modifichi o elimini uno, scegli tra solo questo, questo e i successivi, o tutta la serie. Le regole più insolite create altrove si vedono e restano com'erano, ma per cambiarle va scelta una nuova ripetizione.
- **Offline**: l'app si apre anche senza rete, ma gli impegni servono la connessione.
- Inviti, promemoria e partecipanti non sono ancora gestiti.

## Scorciatoie da tastiera (Mac)

← / → periodo precedente/successivo · T oggi · G giorno · S settimana · M mese · N nuovo impegno
