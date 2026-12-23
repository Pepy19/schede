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
    return operazione("readwrite", a => a.put({ versione: 2, bambini: dati.bambini }, "chiaro"));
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

  // Apre i vecchi dati cifrati con il PIN. Restituisce i dati, oppure null se il PIN è sbagliato.
  async function recuperaConPin(pin) {
    const pacchetto = await leggi("dati");
    if (!pacchetto) return null;
    const base = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
    const chiave = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: pacchetto.sale, iterations: pacchetto.iterazioni, hash: pacchetto.hash },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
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

  return { carica, salva, persisti, cancellaTutto, vecchiDatiCifrati, recuperaConPin, completaPassaggio };
})();
