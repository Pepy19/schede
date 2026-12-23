// Archivio: salva i dati SOLO sul telefono (IndexedDB), senza PIN.
// Scelta dell'utente: niente PIN per non perdere tempo in emergenza.
// La protezione dei dati è il blocco dell'iPhone (codice / Face ID), che cifra i dati delle app
// quando il telefono è bloccato.
//
// Contiene anche il "passaggio una tantum": chi aveva la versione con il PIN (dati cifrati)
// inserisce il PIN un'ultima volta e i dati vengono spostati nel nuovo formato.
// Nessuna libreria: solo IndexedDB e Web Crypto, già presenti in Safari.
"use strict";

const Archivio = (() => {
  const NOME_DB = "schede";
  const ARCHIVIO = "cassaforte"; // stesso nome di prima, così i vecchi dati si ritrovano

  // ---------- IndexedDB ----------

  function apriDb() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open(NOME_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ARCHIVIO);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  }

  async function operazione(modo, fai) {
    const db = await apriDb();
    try {
      return await new Promise((ok, ko) => {
        const t = db.transaction(ARCHIVIO, modo);
        const richiesta = fai(t.objectStore(ARCHIVIO));
        t.oncomplete = () => ok(richiesta ? richiesta.result : undefined);
        t.onerror = () => ko(t.error);
        t.onabort = () => ko(t.error);
      });
    } finally {
      db.close();
    }
  }
  const leggi = nome => operazione("readonly", a => a.get(nome));

  // ---------- Dati ----------

  // I dati salvati, oppure null se non c'è ancora niente.
  async function carica() {
    const dati = await leggi("chiaro");
    return dati && Array.isArray(dati.bambini) ? dati : null;
  }

  function salva(dati) {
    return operazione("readwrite", a => a.put({
      versione: 2,
      bambini: dati.bambini,
      ultimoScalo: dati.ultimoScalo || "" // giorno dell'ultima "uscita dei passaggi"
    }, "chiaro"));
  }

  // Chiede a Safari di non cancellare i dati da solo.
  async function persisti() {
    if (navigator.storage && navigator.storage.persist) {
      try { await navigator.storage.persist(); } catch (e) { /* non importa */ }
    }
  }

  // Cancella TUTTO dal telefono.
  function cancellaTutto() {
    return new Promise((ok, ko) => {
      const r = indexedDB.deleteDatabase(NOME_DB);
      r.onsuccess = () => ok();
      r.onerror = () => ko(r.error);
      r.onblocked = () => ok();
    });
  }

  // ---------- Passaggio una tantum dalla versione con il PIN ----------
  // Nota: qui non serve limitare i tentativi. Dopo il passaggio i dati sono comunque
  // salvati senza PIN, per scelta dell'utente.

  async function vecchiDatiCifrati() {
    return Boolean(await leggi("dati"));
  }

  // Chiave AES-GCM ricavata da un PIN o da una password (PBKDF2).
  async function ricavaChiave(segreto, sale, iterazioni, hash, uso) {
    const base = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(segreto), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: sale, iterations: iterazioni, hash },
      base, { name: "AES-GCM", length: 256 }, false, [uso]);
  }

  // Apre i vecchi dati cifrati con il PIN. Restituisce i dati, oppure null se il PIN è sbagliato.
  async function recuperaConPin(pin) {
    const pacchetto = await leggi("dati");
    if (!pacchetto) return null;
    const chiave = await ricavaChiave(pin, pacchetto.sale, pacchetto.iterazioni, pacchetto.hash, "decrypt");
    try {
      const chiaro = await crypto.subtle.decrypt({ name: "AES-GCM", iv: pacchetto.iv }, chiave, pacchetto.dati);
      return JSON.parse(new TextDecoder().decode(chiaro));
    } catch (e) {
      return null; // PIN sbagliato
    }
  }

  // Salva i dati nel nuovo formato e toglie quelli vecchi, tutto in una volta.
  function completaPassaggio(dati) {
    return operazione("readwrite", a => {
      a.put({ versione: 2, bambini: Array.isArray(dati.bambini) ? dati.bambini : [] }, "chiaro");
      a.delete("dati");
      return a.delete("tentativi");
    });
  }

  // ---------- Backup cifrato con una password (scelta al momento del backup) ----------
  // La password serve SOLO per il file di backup: l'app si apre sempre senza password.

  const ITERAZIONI_BACKUP = 210000;
  const inBase64 = byte => btoa(Array.from(new Uint8Array(byte), b => String.fromCharCode(b)).join(""));
  const daBase64 = testo => Uint8Array.from(atob(testo), c => c.charCodeAt(0));

  // Restituisce il testo del file di backup (niente in chiaro, solo dati cifrati).
  async function creaBackup(dati, password) {
    const sale = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const chiave = await ricavaChiave(password, sale, ITERAZIONI_BACKUP, "SHA-512", "encrypt");
    const contenuto = new TextEncoder().encode(JSON.stringify({ creato: new Date().toISOString(), bambini: dati.bambini }));
    const cifrato = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chiave, contenuto);
    return JSON.stringify({
      app: "schede-mediche", formato: 1,
      iterazioni: ITERAZIONI_BACKUP, hash: "SHA-512",
      sale: inBase64(sale), iv: inBase64(iv), dati: inBase64(cifrato)
    });
  }

  // Apre un file di backup. Restituisce { creato, bambini },
  // oppure { errore: "file" } (non è un backup dell'app) o { errore: "password" }.
  async function apriBackup(testo, password) {
    let pacchetto;
    try {
      pacchetto = JSON.parse(testo);
    } catch (e) {
      return { errore: "file" };
    }
    if (!pacchetto || pacchetto.app !== "schede-mediche" || pacchetto.formato !== 1 ||
        !Number.isInteger(pacchetto.iterazioni) || pacchetto.iterazioni < 100000 || pacchetto.iterazioni > 2000000 ||
        !["SHA-256", "SHA-512"].includes(pacchetto.hash)) {
      return { errore: "file" };
    }
    let sale, iv, cifrato;
    try {
      sale = daBase64(pacchetto.sale); iv = daBase64(pacchetto.iv); cifrato = daBase64(pacchetto.dati);
    } catch (e) {
      return { errore: "file" };
    }
    const chiave = await ricavaChiave(password, sale, pacchetto.iterazioni, pacchetto.hash, "decrypt");
    let chiaro;
    try {
      chiaro = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, chiave, cifrato);
    } catch (e) {
      return { errore: "password" };
    }
    try {
      const dati = JSON.parse(new TextDecoder().decode(chiaro));
      if (!dati || !Array.isArray(dati.bambini)) return { errore: "file" };
      return { creato: dati.creato || "", bambini: dati.bambini };
    } catch (e) {
      return { errore: "file" };
    }
  }

  return { carica, salva, persisti, cancellaTutto, vecchiDatiCifrati, recuperaConPin, completaPassaggio, creaBackup, apriBackup };
})();
