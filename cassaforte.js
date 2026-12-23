// Cassaforte: salva i dati SOLO sul telefono, cifrati con una chiave ricavata dal PIN.
// - PIN -> PBKDF2 (SHA-512, 210.000 passaggi come da OWASP, sale casuale) -> chiave AES-256-GCM.
// - Il PIN non viene mai salvato. È giusto se il pacchetto cifrato si apre.
// - La chiave resta solo in memoria finché l'app è sbloccata.
// Usa solo Web Crypto e IndexedDB, già presenti in Safari: nessuna libreria.
"use strict";

const Cassaforte = (() => {
  const NOME_DB = "schede";
  const ARCHIVIO = "cassaforte";
  const ITERAZIONI = 210000;
  const HASH = "SHA-512";

  let chiave = null;   // CryptoKey, solo in memoria
  let sale = null;     // Uint8Array
  let iterazioni = ITERAZIONI;
  let hash = HASH;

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
  const scrivi = (nome, valore) => operazione("readwrite", a => a.put(valore, nome));

  // ---------- Cifratura ----------

  async function ricavaChiave(pin, conSale, conIterazioni, conHash) {
    const base = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: conSale, iterations: conIterazioni, hash: conHash },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  async function apriPacchetto(conChiave, pacchetto) {
    const chiaro = await crypto.subtle.decrypt({ name: "AES-GCM", iv: pacchetto.iv }, conChiave, pacchetto.dati);
    return JSON.parse(new TextDecoder().decode(chiaro));
  }

  // ---------- Funzioni per l'app ----------

  // C'è già un PIN (e quindi dei dati salvati)?
  async function esiste() {
    return Boolean(await leggi("dati"));
  }

  function sbloccata() {
    return chiave !== null;
  }

  // Salva i dati cifrandoli con la chiave in memoria (serve l'app sbloccata).
  async function salva(dati) {
    if (!chiave) throw new Error("App bloccata");
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cifrato = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv }, chiave, new TextEncoder().encode(JSON.stringify(dati)));
    await scrivi("dati", { formato: 1, sale, iterazioni, hash, iv, dati: cifrato });
  }

  // Primo avvio: crea il PIN e salva i dati iniziali.
  async function creaPin(pin, datiIniziali) {
    sale = crypto.getRandomValues(new Uint8Array(16));
    iterazioni = ITERAZIONI; hash = HASH;
    chiave = await ricavaChiave(pin, sale, iterazioni, hash);
    await salva(datiIniziali);
    // Chiede a Safari di non cancellare i dati da solo.
    if (navigator.storage && navigator.storage.persist) {
      try { await navigator.storage.persist(); } catch (e) { /* non importa */ }
    }
  }

  // Prova il PIN: se è giusto restituisce i dati e tiene la chiave in memoria.
  // Se è sbagliato restituisce null.
  async function sblocca(pin) {
    const pacchetto = await leggi("dati");
    if (!pacchetto) throw new Error("Nessun dato salvato");
    const prova = await ricavaChiave(pin, pacchetto.sale, pacchetto.iterazioni, pacchetto.hash);
    try {
      const dati = await apriPacchetto(prova, pacchetto);
      chiave = prova;
      sale = pacchetto.sale;
      iterazioni = pacchetto.iterazioni;
      hash = pacchetto.hash;
      return dati;
    } catch (e) {
      return null; // PIN sbagliato: il pacchetto non si apre
    }
  }

  // Controlla un PIN senza cambiare niente (per "Cambia PIN").
  async function pinGiusto(pin) {
    const pacchetto = await leggi("dati");
    if (!pacchetto) return false;
    try {
      await apriPacchetto(await ricavaChiave(pin, pacchetto.sale, pacchetto.iterazioni, pacchetto.hash), pacchetto);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Nuovo PIN: nuovo sale, nuova chiave, dati cifrati di nuovo.
  async function cambiaPin(nuovoPin, dati) {
    if (!chiave) throw new Error("App bloccata");
    const nuovoSale = crypto.getRandomValues(new Uint8Array(16));
    const nuovaChiave = await ricavaChiave(nuovoPin, nuovoSale, ITERAZIONI, HASH);
    const vecchio = { chiave, sale, iterazioni, hash };
    chiave = nuovaChiave; sale = nuovoSale; iterazioni = ITERAZIONI; hash = HASH;
    try {
      await salva(dati);
    } catch (e) {
      ({ chiave, sale, iterazioni, hash } = vecchio);
      throw e;
    }
  }

  // Butta la chiave dalla memoria.
  function blocca() {
    chiave = null;
  }

  // Cancella TUTTO dal telefono (dati e tentativi).
  function cancellaTutto() {
    chiave = null; sale = null;
    return new Promise((ok, ko) => {
      const r = indexedDB.deleteDatabase(NOME_DB);
      r.onsuccess = () => ok();
      r.onerror = () => ko(r.error);
      r.onblocked = () => ok();
    });
  }

  // Tentativi sbagliati (non sono dati personali, non serve cifrarli).
  async function leggiTentativi() {
    return (await leggi("tentativi")) || { errori: 0, attesaRestante: 0 };
  }
  function scriviTentativi(t) {
    return scrivi("tentativi", t);
  }
  // Legge e aggiorna i tentativi in UNA sola transazione (nessuno può infilarsi in mezzo).
  // cambia(t) restituisce { nuovo, esito }: "nuovo" viene salvato, "esito" restituito.
  function aggiornaTentativi(cambia) {
    return operazione("readwrite", archivio => {
      let esito;
      const lettura = archivio.get("tentativi");
      lettura.onsuccess = () => {
        const risposta = cambia(lettura.result || { errori: 0, attesaRestante: 0 });
        esito = risposta.esito;
        if (risposta.nuovo) archivio.put(risposta.nuovo, "tentativi");
      };
      return { get result() { return esito; } };
    });
  }

  return { esiste, sbloccata, salva, creaPin, sblocca, pinGiusto, cambiaPin, blocca,
           cancellaTutto, leggiTentativi, scriviTentativi, aggiornaTentativi };
})();
