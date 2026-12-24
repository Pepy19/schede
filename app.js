// Schede Mediche – Tappa 11: senza PIN, schede, foto, farmaci, promemoria, backup, uscita dei passaggi.
// Nessuna libreria. I testi vengono sempre inseriti come testo (mai come HTML).
"use strict";

// L'elenco dei bambini (salvato solo sul telefono, vedi archivio.js).
let bambini = [];
// Giorno dell'ultima "uscita dei passaggi" (AAAA-MM-GG), "" se mai fatta.
let ultimoScalo = "";

// L'app gira sul PC di casa (prove) e non su GitHub?
const inLocale = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(location.hostname);

// Modalità prova: sul PC di casa via Wi-Fi (senza HTTPS) si vedono i dati inventati
// e le modifiche non vengono salvate.
const modoProva = inLocale && !window.isSecureContext;

const LUNGHEZZA_PIN = 6;
const LATO_FOTO = 400; // pixel: la foto viene ritagliata quadrata e rimpicciolita

const ANNI = [
  { numero: 3, titolo: "Terzo anno" },
  { numero: 2, titolo: "Secondo anno" },
  { numero: 1, titolo: "Primo anno" }
];
const NOME_ANNO = { 1: "Primo anno", 2: "Secondo anno", 3: "Terzo anno" };
const NOME_GRUPPO = { branco: "Branco", cerchio: "Cerchio" };

// Quali sezioni sono aperte, per ogni gruppo (all'inizio tutte).
const sezioniAperte = {
  branco: { 1: true, 2: true, 3: true, extra: false },
  cerchio: { 1: true, 2: true, 3: true, extra: false }
};

const viste = {
  pin: document.getElementById("vista-pin"),
  elenco: document.getElementById("vista-elenco"),
  scheda: document.getElementById("vista-scheda"),
  modulo: document.getElementById("vista-modulo"),
  dati: document.getElementById("vista-dati"),
  piu: document.getElementById("vista-piu"),
  carica: document.getElementById("vista-carica"),
  foto: document.getElementById("vista-foto")
};
const contenitoreElenco = document.getElementById("elenco");
const contenitoreScheda = document.getElementById("scheda");
const campoCerca = document.getElementById("campo-cerca");
const tastiGruppo = document.querySelectorAll(".scelta-gruppo button");
let scorrimentoElenco = 0;
let appAperta = false; // true quando i dati sono caricati

// ---------- Gruppo scelto (si salva solo "branco" o "cerchio", nessun dato dei bambini) ----------

function leggiGruppoSalvato() {
  try {
    const g = localStorage.getItem("gruppo");
    return g === "cerchio" ? "cerchio" : "branco";
  } catch (e) { return "branco"; }
}
let gruppoAttivo = leggiGruppoSalvato();

function scegliGruppo(gruppo) {
  gruppoAttivo = gruppo;
  try { localStorage.setItem("gruppo", gruppo); } catch (e) { /* non importa */ }
  tastiGruppo.forEach(t => t.setAttribute("aria-pressed", String(t.dataset.gruppo === gruppo)));
  document.body.dataset.gruppo = gruppo;
  mostraElenco();
}

// ---------- Piccoli aiuti ----------

// Crea un elemento: el("p", { class: "x" }, "testo", altroElemento)
function el(tag, attributi, ...figli) {
  const nodo = document.createElement(tag);
  for (const [chiave, valore] of Object.entries(attributi || {})) {
    if (valore === null || valore === undefined || valore === false) continue;
    if (chiave === "onclick") nodo.addEventListener("click", valore);
    else nodo.setAttribute(chiave, valore === true ? "" : valore);
  }
  for (const figlio of figli.flat()) {
    if (figlio === null || figlio === undefined || figlio === false) continue;
    nodo.append(figlio instanceof Node ? figlio : String(figlio));
  }
  return nodo;
}

// "Nicolò" -> "nicolo": per cercare senza badare a maiuscole e accenti.
function semplifica(testo) {
  return String(testo || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

function confrontaNomi(a, b) {
  return a.cognome.localeCompare(b.cognome, "it", { sensitivity: "base" }) ||
         a.nome.localeCompare(b.nome, "it", { sensitivity: "base" });
}

function haAllergie(b) {
  return b.allergie && b.allergie.stato === "si";
}

// Data di oggi del telefono (ora locale) nel formato "AAAA-MM-GG".
function oggiISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const scaduto = x => Boolean(x.al) && x.al < oggiISO();
const nonIniziato = x => Boolean(x.dal) && x.dal > oggiISO();
function haFarmaciScaduti(b) {
  return Boolean(b.farmaci && b.farmaci.stato === "si" && (b.farmaci.elenco || []).some(scaduto));
}

// Solo date nel formato "AAAA-MM-GG" (le altre diventano vuote).
function dataSicura(v) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "";
}
// Solo testo, e non troppo lungo.
function testoSicuro(v, massimo = 5000) {
  return typeof v === "string" ? v.slice(0, massimo) : "";
}

function formattaData(iso) {
  if (!iso) return "";
  const [anno, mese, giorno] = iso.split("-");
  return `${giorno}/${mese}/${anno}`;
}

function iniziali(b) {
  return ((b.nome || "").charAt(0) + (b.cognome || "").charAt(0)).toUpperCase();
}

// Solo foto fatte dall'app (JPEG in "data:"), mai indirizzi esterni.
function fotoValida(foto) {
  return typeof foto === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(foto);
}

function contenutoFoto(foto, testoIniziali) {
  return fotoValida(foto) ? el("img", { src: foto, alt: "" }) : testoIniziali;
}

function etichettaAnno(b) {
  if (b.extra) return el("span", { class: "etichetta-anno anno-extra" }, "Extra");
  return el("span", { class: `etichetta-anno anno-${b.anno}` }, NOME_ANNO[b.anno]);
}
function etichettaGruppo(b) {
  return el("span", { class: `etichetta-gruppo ${b.gruppo}` }, NOME_GRUPPO[b.gruppo]);
}

const pausa = ms => new Promise(r => setTimeout(r, ms));

// ---------- Schermata principale ----------

function rigaBambino(b, conDettagli) {
  return el("li", null,
    el("button", { class: "riga", type: "button", onclick: () => apriPagina(`scheda-${b.scheda}`) },
      el("span", { class: "nome" }, el("span", { class: "cognome" }, b.cognome), " ", b.nome),
      haAllergie(b) ? el("span", { class: "segno-allergie" }, "⚠ Allergie") : null,
      haFarmaciScaduti(b) ? el("span", { class: "segno-scaduto" }, "Farmaco scaduto") : null,
      conDettagli ? el("span", { class: "dettagli" }, etichettaGruppo(b), etichettaAnno(b)) : null
    )
  );
}

function mostraElenco() {
  const cerca = semplifica(campoCerca.value);
  contenitoreElenco.replaceChildren();

  // Mentre si cerca: un solo elenco con i risultati di Branco e Cerchio, tutti gli anni.
  if (cerca) {
    const trovati = bambini.filter(b => {
      const n = semplifica(b.nome), c = semplifica(b.cognome);
      return n.includes(cerca) || c.includes(cerca) ||
             `${n} ${c}`.includes(cerca) || `${c} ${n}`.includes(cerca);
    }).sort(confrontaNomi);

    contenitoreElenco.append(el("section", { class: "sezione risultati" },
      trovati.length
        ? el("p", { class: "vuoto" }, trovati.length === 1 ? "1 bambino trovato" : `${trovati.length} bambini trovati`)
        : el("p", { class: "vuoto" }, "Nessun bambino trovato in Branco e Cerchio. Controlla come hai scritto il nome."),
      trovati.length ? el("ul", { class: "lista" }, trovati.map(b => rigaBambino(b, true))) : null
    ));
    return;
  }

  // Senza ricerca: le tre sezioni per anno del gruppo scelto.
  if (bambini.length === 0) {
    contenitoreElenco.append(el("p", { class: "avviso-vuoto" },
      "Nessun bambino ancora. Aggiungi il primo con il tasto qui sotto."));
  }
  const aperte = sezioniAperte[gruppoAttivo];
  for (const anno of ANNI) {
    const delAnno = bambini
      .filter(b => b.gruppo === gruppoAttivo && b.anno === anno.numero && !b.extra)
      .sort(confrontaNomi);
    const sezione = el("details", { class: `sezione anno-${anno.numero}`, open: aperte[anno.numero] },
      el("summary", null,
        el("span", { class: "titolo" }, anno.titolo),
        el("span", { class: "conteggio", "aria-label": `${delAnno.length} bambini` }, delAnno.length)
      ),
      delAnno.length
        ? el("ul", { class: "lista" }, delAnno.map(b => rigaBambino(b, false)))
        : el("p", { class: "vuoto" }, "Nessun bambino in questo anno")
    );
    sezione.addEventListener("toggle", () => { aperte[anno.numero] = sezione.open; });
    contenitoreElenco.append(sezione);
  }

  // Zona Extra: chi è uscito con i passaggi, in attesa della cancellazione definitiva.
  const extra = bambini.filter(b => b.gruppo === gruppoAttivo && b.extra).sort(confrontaNomi);
  if (extra.length) {
    const quando = extra.map(b => dataCancellazioneExtra(b.extra)).sort()[0];
    const sezione = el("details", { class: "sezione anno-extra", open: aperte.extra },
      el("summary", null,
        el("span", { class: "titolo" }, "Extra"),
        el("span", { class: "conteggio", "aria-label": `${extra.length} bambini` }, extra.length)
      ),
      el("p", { class: "nota-extra" }, `Usciti con i passaggi. Si cancellano definitivamente il ${formattaData(quando)}.`),
      el("ul", { class: "lista" }, extra.map(b => rigaBambino(b, false)))
    );
    sezione.addEventListener("toggle", () => { aperte.extra = sezione.open; });
    contenitoreElenco.append(sezione);
  }

  contenitoreElenco.append(el("button", { type: "button", class: "tasto-aggiungi", onclick: () => apriPagina("aggiungi") },
    "+ Aggiungi bambino"));
  contenitoreElenco.append(el("button", { type: "button", class: "tasto-piu", onclick: () => apriPagina("piu") },
    "Aggiungi più bambini (incolla un elenco)"));
  contenitoreElenco.append(el("button", { type: "button", class: "tasto-piu", onclick: () => apriPagina("carica") },
    "Carica moduli C1 e C2 (PDF)"));
  contenitoreElenco.append(el("button", { type: "button", class: "tasto-link tasto-dati", onclick: () => apriPagina("dati") },
    "Backup e dati"));
}

// ---------- Scheda del bambino ----------

function tastoTelefono(etichetta, numero) {
  if (!numero) {
    return el("span", { class: "tasto-tel spento", "aria-label": `${etichetta}: numero mancante` },
      etichetta, el("small", null, "Numero mancante"));
  }
  const pulito = numero.replace(/[^\d+]/g, "");
  return el("a", { class: "tasto-tel", href: `tel:${pulito}` },
    el("span", { class: "chi-chiamo" }, iconaTelefono(), etichetta),
    el("small", null, numero));
}

// Cornetta bianca disegnata a mano (SVG).
function iconaTelefono() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icona-tel");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("fill", "currentColor");
  p.setAttribute("d", "M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.6a1 1 0 0 1-.25 1z");
  svg.append(p);
  return svg;
}

// "Nessuna" in verde, "Non compilato" in giallo tratteggiato.
function testoStato(stato, parolaNessuno) {
  if (stato === "nessuna") return el("p", { class: "stato nessuna" }, parolaNessuno || "Nessuna");
  return el("p", null, el("span", { class: "stato non-compilato" }, "⚠ Non compilato"));
}

function voce(etichetta, valore) {
  if (valore === null || valore === undefined || valore === "") valore = "—";
  return el("div", { class: "voce" }, el("span", { class: "etichetta" }, etichetta), valore);
}

function siNo(valore, classeSi) {
  return el("span", { class: `si-no ${valore ? classeSi || "" : ""}` }, valore ? "Sì" : "No");
}

function bloccoAllergie(b) {
  const a = b.allergie || { stato: "non_compilato" };
  if (a.stato !== "si") {
    return el("section", { class: "blocco" }, el("h2", null, "Allergie"), testoStato(a.stato));
  }
  return el("section", { class: "blocco allergie-si" },
    el("h2", null, "⚠ Allergie"),
    (a.elenco || []).map(x => el("div", { class: "allergia" },
      el("p", { class: "cosa" }, x.cosa),
      tendina("Sintomi", x.sintomi, "Sintomi: non indicati"),
      tendina("Cosa fare", x.cosaFare, "Cosa fare: non indicato")
    ))
  );
}

// Tendina chiusa all'apertura: un tocco la apre, un altro la chiude.
// Se il testo manca, niente tendina (non si perde un tocco per trovarla vuota).
function tendina(titolo, testo, senzaTesto) {
  if (!testo) return el("p", { class: "tendina-vuota" }, senzaTesto);
  return el("details", { class: "tendina" },
    el("summary", null, titolo),
    el("p", { class: "testo-libero" }, testo));
}

function bloccoTesto(titolo, dato) {
  const d = dato || { stato: "non_compilato" };
  return el("section", { class: "blocco" },
    el("h2", null, titolo),
    d.stato === "si" ? el("p", { class: "testo-libero" }, d.testo) : testoStato(d.stato)
  );
}

function testoPeriodo(x) {
  if (x.dal && x.al) return `dal ${formattaData(x.dal)} al ${formattaData(x.al)}`;
  if (x.dal) return `dal ${formattaData(x.dal)}`;
  if (x.al) return `fino al ${formattaData(x.al)}`;
  return "Tutto l'anno";
}

function bloccoFarmaci(b) {
  const f = b.farmaci || { stato: "non_compilato" };
  if (f.stato !== "si") {
    return el("section", { class: "blocco" }, el("h2", null, "Farmaci"), testoStato(f.stato, "Nessun farmaco"));
  }
  // I farmaci scaduti vanno in fondo.
  const elenco = [...(f.elenco || [])].sort((x, y) => Number(scaduto(x)) - Number(scaduto(y)));
  return el("section", { class: "blocco" },
    el("h2", null, "Farmaci"),
    elenco.map(x => el("div", { class: `farmaco${scaduto(x) ? " farmaco-scaduto" : ""}` },
      el("p", { class: "nome-farmaco" }, x.nome,
        x.salvavita ? el("span", { class: "etichetta-salvavita" }, "Salvavita") : null),
      scaduto(x)
        ? el("div", { class: "avviso-scaduto", role: "alert" },
            el("strong", null, `Scaduto il ${formattaData(x.al)}`),
            "Non va dato. Cancellalo dalla scheda.",
            el("button", { type: "button", class: "tasto-cancella-farmaco", onclick: () => cancellaFarmaco(b, x) },
              "Cancella questo farmaco"))
        : null,
      x.documentazione !== "completa"
        ? el("div", { class: "avviso-rosso", role: "alert" },
            el("strong", null, "⛔ Non somministrare"),
            `Documentazione medica ${x.documentazione === "incompleta" ? "incompleta" : "mancante"}. Promemoria disattivato.`)
        : null,
      !scaduto(x) && nonIniziato(x) ? el("p", { class: "nota-inizio" }, `Inizia il ${formattaData(x.dal)}`) : null,
      bloccoPromemoria(b, x),
      el("div", { class: "voce" }, el("span", { class: "etichetta" }, "Salvavita"), siNo(x.salvavita, "salvavita-si")),
      voce("Dose", x.dose),
      voce("Via", x.via),
      voce("Orari", x.orari && x.orari.length ? x.orari.join(", ") : "Solo al bisogno"),
      voce("Periodo", testoPeriodo(x)),
      voce("Conservazione", x.conservazione),
      voce("Segnali di allarme e cosa fare", x.allarme),
      el("div", { class: "voce" }, el("span", { class: "etichetta" }, "Auto-somministrazione"), siNo(x.autoSomministrazione)),
      voce("Capo incaricato", x.capo),
      voce("Sostituto", x.sostituto)
    ))
  );
}

// "Cancella questo farmaco" (farmaci scaduti): conferma, salva, aggiorna la scheda.
async function cancellaFarmaco(b, farmaco) {
  if (!confirm(`Cancellare il farmaco «${farmaco.nome}» dalla scheda di ${b.nome} ${b.cognome}?`)) return;
  const restanti = b.farmaci.elenco.filter(x => x !== farmaco);
  const aggiornato = { ...b, farmaci: restanti.length ? { stato: "si", elenco: restanti } : { stato: "nessuna" } };
  const prima = bambini;
  bambini = bambini.map(x => (x.scheda === b.scheda ? aggiornato : x));
  try {
    await salvaDati();
  } catch (e) {
    bambini = prima;
    alert("Non sono riuscito a cancellare il farmaco. Riprova.");
    return;
  }
  mostraScheda(aggiornato);
  if (farmaco.calendario) avvisaCalendario(b.nome);
}

// ---------- Promemoria nel Calendario dell'iPhone (file .ics) ----------
// Titolo degli eventi: "Medicine <nome>", mai il nome del farmaco (scelta dell'utente in CLAUDE.md).

// Fine dell'anno scout: 31 luglio (di quest'anno, o del prossimo se luglio è passato).
function fineAnnoScout() {
  const d = new Date();
  return `${d.getMonth() > 6 ? d.getFullYear() + 1 : d.getFullYear()}-07-31`;
}

function orariValidi(x) {
  const orari = Array.isArray(x.orari) ? x.orari : [];
  return [...new Set(orari.map(String).filter(o => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(o)).map(o => o.slice(0, 5)))].sort();
}

// Da quando a quando suonano i promemoria (da oggi in poi). null = periodo già finito.
function periodoPromemoria(x) {
  const oggi = oggiISO();
  const dal = dataSicura(x.dal), al = dataSicura(x.al); // solo date "AAAA-MM-GG" arrivano nel file .ics
  const inizio = dal && dal > oggi ? dal : oggi;
  const fine = al || fineAnnoScout();
  return fine >= inizio ? { inizio, fine } : null;
}

function testoIcs(t) {
  return String(t).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// Le righe del file .ics non devono superare 75 byte: si vanno a capo con uno spazio.
function piegaRiga(riga) {
  const codifica = new TextEncoder();
  const pezzi = [];
  let attuale = "", byte = 0;
  for (const carattere of riga) {
    const n = codifica.encode(carattere).length;
    if (byte + n > (pezzi.length ? 74 : 75)) { pezzi.push(attuale); attuale = ""; byte = 0; }
    attuale += carattere; byte += n;
  }
  pezzi.push(attuale);
  return pezzi.join("\r\n ");
}

function nuovoUid() {
  return window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function creaIcs(b, x) {
  const { inizio, fine } = periodoPromemoria(x);
  const titolo = testoIcs(`Medicine ${b.nome}`);
  const data = iso => iso.replace(/-/g, "");
  const adesso = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const righe = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Schede Mediche//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const orario of orariValidi(x)) {
    righe.push(
      "BEGIN:VEVENT",
      `UID:${nuovoUid()}@schede`,
      `DTSTAMP:${adesso}`,
      `DTSTART:${data(inizio)}T${orario.replace(":", "")}00`, // ora locale del telefono
      "DURATION:PT15M",
      `RRULE:FREQ=DAILY;UNTIL=${data(fine)}T235959`,
      `SUMMARY:${titolo}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${titolo}`,
      "TRIGGER:PT0M", // allarme all'orario esatto
      "END:VALARM",
      "END:VEVENT"
    );
  }
  righe.push("END:VCALENDAR");
  return righe.map(piegaRiga).join("\r\n") + "\r\n";
}

// Il file del promemoria resta per poco nella memoria dell'app sul telefono (mai su internet):
// la parte offline dell'app (sw.js) lo dà all'iPhone come "file del calendario".
const CACHE_PROMEMORIA = "promemoria";
const indirizzoPromemoria = () => new URL("promemoria.ics", location.href).href;

function cancellaPromemoriaTemporaneo() {
  if (window.caches) caches.delete(CACHE_PROMEMORIA).catch(() => { /* non importa */ });
}

async function preparaFileCalendario(ics) {
  const cache = await caches.open(CACHE_PROMEMORIA);
  await cache.put(indirizzoPromemoria(), new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="medicine.ics"',
      "Cache-Control": "no-store"
    }
  }));
  setTimeout(cancellaPromemoriaTemporaneo, 2 * 60 * 1000);
  return `${indirizzoPromemoria()}?t=${Date.now()}`;
}

// Apre il file nel Calendario dell'iPhone ("Aggiungi tutti").
async function apriFileCalendario(ics) {
  if (navigator.serviceWorker && navigator.serviceWorker.controller && window.caches) {
    location.href = await preparaFileCalendario(ics);
    return;
  }
  // Senza la parte offline (es. sul PC di casa): il file si scarica.
  const indirizzo = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const link = el("a", { href: indirizzo, download: "medicine.ics" });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(indirizzo), 60 * 1000);
}

function fileIcs(b, ics) {
  return new File([ics], `medicine-${semplifica(b.nome).replace(/[^a-z0-9]+/g, "-") || "bambino"}.ics`, { type: "text/calendar" });
}

const puoCondividereFile = (() => {
  try {
    return Boolean(navigator.canShare && navigator.canShare({ files: [new File(["x"], "prova.ics", { type: "text/calendar" })] }));
  } catch (e) { return false; }
})();

// Ricorda orari e periodo messi nel Calendario: se poi cambiano, l'app avvisa di cancellare i vecchi eventi.
async function ricordaCalendario(b, x) {
  const ricordo = { orari: orariValidi(x), dal: x.dal || "", al: x.al || "" };
  const aggiornato = { ...b, farmaci: { ...b.farmaci, elenco: b.farmaci.elenco.map(f => (f === x ? { ...f, calendario: ricordo } : f)) } };
  bambini = bambini.map(y => (y.scheda === b.scheda ? aggiornato : y));
  try { await salvaDati(); } catch (e) { /* il promemoria è già nel Calendario: non importa */ }
  if (location.hash === `#scheda-${b.scheda}`) mostraScheda(aggiornato);
}

async function aggiungiAlCalendario(b, x) {
  const ics = creaIcs(b, x);
  await ricordaCalendario(b, x);
  try {
    await apriFileCalendario(ics);
  } catch (e) {
    alert("Non riesco ad aprire il Calendario. Prova con «Il Calendario non si apre? Condividi il file».");
  }
}

async function condividiCalendario(b, x) {
  try {
    await navigator.share({ files: [fileIcs(b, creaIcs(b, x))], title: `Medicine ${b.nome}` });
    ricordaCalendario(b, x);
  } catch (e) { /* condivisione annullata */ }
}

function bloccoPromemoria(b, x) {
  if (scaduto(x) || x.documentazione !== "completa") return null; // gli avvisi sopra spiegano già il perché
  if (!orariValidi(x).length) {
    return el("p", { class: "promemoria-spento" }, "Nessun orario (solo al bisogno): niente promemoria.");
  }
  const periodo = periodoPromemoria(x);
  if (!periodo) return el("p", { class: "promemoria-spento" }, "Periodo finito: niente promemoria.");
  return el("div", { class: "promemoria" },
    el("button", { type: "button", class: "tasto-calendario", onclick: () => aggiungiAlCalendario(b, x) },
      x.calendario ? "📅 Aggiungi di nuovo al Calendario" : "📅 Aggiungi al Calendario"),
    el("p", { class: "nota-piccola" }, x.calendario
      ? "Già aggiunto al Calendario. Se lo aggiungi di nuovo, gli eventi si doppiano."
      : `"Medicine ${b.nome}" ogni giorno alle ${orariValidi(x).join(", ")}, fino al ${formattaData(periodo.fine)}.`),
    puoCondividereFile
      ? el("button", { type: "button", class: "tasto-link", onclick: () => condividiCalendario(b, x) },
          "Il Calendario non si apre? Condividi il file")
      : null
  );
}

// Farmaci già messi nel Calendario che sono cambiati (orari, periodo, documentazione) o spariti.
// A quelli rimasti uguali passa il ricordo del Calendario.
function promemoriaCambiati(vecchio, nuovo) {
  const vecchi = ((vecchio && vecchio.farmaci && vecchio.farmaci.elenco) || []).filter(f => f.calendario);
  const nuovi = (nuovo.farmaci && nuovo.farmaci.stato === "si" && nuovo.farmaci.elenco) || [];
  const cambiati = [];
  for (const f of vecchi) {
    const g = nuovi.find(n => n.nome === f.nome && !n.calendario);
    const uguale = g && g.documentazione === "completa" &&
      JSON.stringify([orariValidi(g), g.dal || "", g.al || ""]) ===
      JSON.stringify([f.calendario.orari, f.calendario.dal, f.calendario.al]);
    if (uguale) g.calendario = f.calendario;
    else cambiati.push(f.nome);
  }
  return cambiati;
}

function avvisaCalendario(nome, farmaci) {
  alert(`Ricordati di cancellare dal Calendario i vecchi eventi "Medicine ${nome}"` +
    (farmaci && farmaci.length ? ` (${farmaci.join(", ")}).` : ".") +
    "\n\nSe servono ancora, aggiungili di nuovo dalla scheda.");
}

function bloccoDaBanco(b) {
  const d = b.daBanco || { stato: "non_compilato" };
  const titolo = el("h2", null, "Farmaci da banco");
  if (d.stato === "non_autorizzati") {
    return el("section", { class: "blocco" }, titolo, el("p", { class: "stato" }, "🚫 Non autorizzati"));
  }
  if (d.stato !== "autorizzati") {
    return el("section", { class: "blocco" }, titolo, testoStato("non_compilato"));
  }
  return el("section", { class: "blocco" },
    titolo,
    el("p", { class: "stato nessuna" }, "✅ Autorizzati"),
    (d.elenco || []).map(x => el("div", { class: "farmaco" },
      el("h3", null, x.farmaco),
      voce("Per cosa", x.perCosa),
      voce("Dose", x.dose),
      voce("Controindicazioni", x.controindicazioni)
    ))
  );
}

function trovaBambino(numero) {
  return bambini.find(x => x.scheda === numero);
}

function mostraScheda(b) {
  // La scheda prende i colori del gruppo del bambino (utile se arrivi dalla ricerca).
  document.body.dataset.gruppo = b.gruppo;

  contenitoreScheda.replaceChildren(
    el("h1", { class: "nome-grande" }, `${b.nome} ${b.cognome}`),
    el("div", { class: "contatti" },
      el("div", { class: `foto${fotoValida(b.foto) ? " con-foto" : ""}`, role: "img",
        "aria-label": fotoValida(b.foto) ? `Foto di ${b.nome}` : `Foto di ${b.nome}: non inserita` },
        contenutoFoto(b.foto, iniziali(b))),
      el("div", { class: "tasti-tel" },
        tastoTelefono("Mamma", b.mamma),
        tastoTelefono("Papà", b.papa)
      )
    ),
    b.extra ? el("p", { class: "nota-extra-scheda" },
      `In Extra (uscito con i passaggi): la scheda si cancella definitivamente il ${formattaData(dataCancellazioneExtra(b.extra))}.`) : "",
    bloccoAllergie(b),
    bloccoTesto("Intolleranze ed esigenze alimentari", b.intolleranze),
    bloccoTesto("Patologie da segnalare", b.patologie),
    bloccoFarmaci(b),
    bloccoDaBanco(b)
  );
}

// ---------- Navigazione tra le pagine (funziona anche lo scorrimento "indietro" di Safari) ----------
// Indirizzi: "" = elenco, "#scheda-N", "#aggiungi", "#modifica-N".
// Ogni pagina aperta dall'app ricorda quanti passi la separano dall'elenco.

function profondita() {
  return (history.state && history.state.profondita) || 0;
}

function apriPagina(nome) {
  if (!location.hash) scorrimentoElenco = window.scrollY;
  history.pushState({ profondita: profondita() + 1 }, "", `#${nome}`);
  aggiornaVista();
}

function indietro() {
  if (profondita() > 0) history.back();
  else vaiAllElenco();
}

function vaiAllElenco() {
  const passi = profondita();
  if (passi > 0) history.go(-passi);
  else { history.replaceState(null, "", location.pathname + location.search); aggiornaVista(); }
}

function mostraVista(nome) {
  for (const [chiave, vista] of Object.entries(viste)) vista.hidden = chiave !== nome;
}

function aggiornaVista() {
  if (!appAperta) { mostraVista("pin"); return; }

  const hash = location.hash;
  const scheda = hash.match(/^#scheda-(\d+)$/);
  const modifica = hash.match(/^#modifica-(\d+)$/);

  if (scheda && trovaBambino(Number(scheda[1]))) {
    mostraScheda(trovaBambino(Number(scheda[1])));
    mostraVista("scheda");
    window.scrollTo(0, 0);
  } else if (modifica && trovaBambino(Number(modifica[1]))) {
    // Se si torna qui (es. con "avanti"), il modulo riparte dai dati salvati.
    if (moduloPer !== Number(modifica[1])) riempiModulo(trovaBambino(Number(modifica[1])));
    mostraVista("modulo");
    if (!viste.modulo.dataset.aperto) window.scrollTo(0, 0);
    viste.modulo.dataset.aperto = "1";
  } else if (hash === "#dati") {
    if (viste.dati.hidden) { preparaPaginaDati(); window.scrollTo(0, 0); }
    document.body.dataset.gruppo = gruppoAttivo;
    mostraVista("dati");
  } else if (hash === "#carica") {
    if (viste.carica.hidden) window.scrollTo(0, 0);
    document.body.dataset.gruppo = gruppoAttivo;
    mostraCoda();
    mostraVista("carica");
    if (moduloDaAprire) {
      const i = codaModuli.indexOf(moduloDaAprire);
      moduloDaAprire = null;
      if (i >= 0) setTimeout(() => apriControllo(i), 0);
    } else if (prossimoDopoRitorno) { prossimoDopoRitorno = false; setTimeout(apriProssimoModulo, 0); }
  } else if (hash === "#foto" && (!viste.foto.hidden || preparaPaginaFoto())) {
    if (viste.foto.hidden) window.scrollTo(0, 0);
    document.body.dataset.gruppo = gruppoAttivo;
    mostraVista("foto");
  } else if (hash === "#piu") {
    if (viste.piu.hidden) { preparaPaginaPiu(); window.scrollTo(0, 0); }
    mostraVista("piu");
  } else if (hash === "#aggiungi") {
    if (moduloPer !== "nuovo") riempiModulo(null);
    mostraVista("modulo");
    if (!viste.modulo.dataset.aperto) window.scrollTo(0, 0);
    viste.modulo.dataset.aperto = "1";
  } else {
    if (hash) history.replaceState(null, "", location.pathname + location.search);
    document.body.dataset.gruppo = gruppoAttivo;
    mostraElenco();
    mostraVista("elenco");
    window.scrollTo(0, scorrimentoElenco || 0);
  }
  if (!/^#(aggiungi|modifica-\d+)$/.test(location.hash)) {
    moduloInControllo = null;
    bannerCarica.hidden = true;
    nascondiFotoControllo();
    moduloPer = null;
    delete viste.modulo.dataset.aperto;
  }
}

// ---------- Aggiungi più bambini: incolli l'elenco, l'app crea le schede ----------
// Formato: un bambino per riga, "Cognome Nome". L'anno in un titolo ("Primo anno (13)")
// oppure in fondo alla riga ("Rossi Mario 2", "Rossi Mario, secondo", "Rossi Mario II").
// Tutto resta sul telefono: il testo incollato non va da nessuna parte.

const vistaPiu = {
  testo: document.getElementById("testo-piu"),
  nomePrima: document.getElementById("nome-prima"),
  anteprima: document.getElementById("anteprima-piu"),
  crea: document.getElementById("tasto-crea-piu")
};
// Dove finisce il cognome, scelto a mano con il tasto "Sposta" (chiave: testo della riga).
const divisioniScelte = new Map();
let righePiu = [];

const PAROLA_ANNO = { primo: 1, secondo: 2, terzo: 3, primi: 1, secondi: 2, terzi: 3, i: 1, ii: 2, iii: 3, 1: 1, 2: 2, 3: 3 };
const PARTICELLE = ["de", "di", "da", "del", "della", "dello", "dei", "degli", "delle", "dal", "dalla", "dalle", "lo", "la", "li", "le", "van", "von", "san", "santa"];

// "Primo anno (13)", "PRIMO ANNO", "1° anno - 13", "Anno 2", "II anno:" -> { anno, atteso }
function leggiTitoloAnno(riga) {
  const r = riga.toLowerCase().trim();
  let m = r.match(/^(primo|secondo|terzo|primi|secondi|terzi|iii|ii|i|[123])\s*[°ºª^]?\s*ann[oi]\b(.*)$/);
  if (!m) {
    const m2 = r.match(/^ann[oi]\s*([123])\b(.*)$/);
    if (m2) m = [m2[0], m2[1], m2[2]];
  }
  if (!m || !/^[\s:()\-–—.\d]*$/.test(m[2])) return null;
  const numero = m[2].match(/\d+/);
  return { anno: PAROLA_ANNO[m[1]], atteso: numero ? Number(numero[0]) : null };
}

// "mario" / "MARIO" -> "Mario"; "D'ANGELO" -> "D'Angelo"; "McLean" resta com'è.
function maiuscoleGiuste(parola) {
  if (parola !== parola.toUpperCase() && parola !== parola.toLowerCase()) return parola;
  return parola.toLowerCase().replace(/(^|['’\-])(\p{L})/gu, (_, prima, lettera) => prima + lettera.toUpperCase());
}

function divisioneNormale(parole, nomePrima) {
  const particella = p => PARTICELLE.includes(p.toLowerCase()) || /['’]$/.test(p);
  if (nomePrima) {
    let k = 1;
    while (k < parole.length - 1 && particella(parole[parole.length - k - 1])) k++;
    return k;
  }
  let k = 1;
  while (k < parole.length - 1 && particella(parole[k - 1])) k++;
  return k;
}

function analizzaElenco(testo, gruppo, nomePrima) {
  const righe = [];
  const titoli = [];
  let annoCorrente = null, titolo = null;
  const giaPresenti = new Set(bambini.filter(b => b.gruppo === gruppo)
    .map(b => `${semplifica(b.cognome)}|${semplifica(b.nome)}`));
  const visti = new Set();

  for (const grezza of String(testo).split(/\r?\n/)) {
    let riga = grezza.replace(/\u00a0/g, " ").trim();
    if (!riga) continue;
    const t = leggiTitoloAnno(riga.replace(/\t/g, " "));
    if (t) {
      annoCorrente = t.anno;
      titolo = { anno: t.anno, atteso: t.atteso, trovati: 0 };
      titoli.push(titolo);
      continue;
    }
    if (titolo) titolo.trovati++;

    // Colonne copiate da una tabella: via la prima se è solo un numero d'ordine.
    if (riga.includes("\t")) {
      const colonne = riga.split("\t").map(c => c.trim()).filter(Boolean);
      if (colonne.length >= 3 && /^\d+$/.test(colonne[0])) colonne.shift();
      riga = colonne.join(" ");
    }
    riga = riga.replace(/^\d+\s*[.)\-–]\s*/, "").replace(/^[•*\-–]\s*/, "");

    // Anno in fondo alla riga.
    let anno = null;
    const fine = riga.match(/[\s,;]+(?:\(?\s*(primo|secondo|terzo|iii|ii|i|[123])\s*[°ºª]?\s*\)?(?:\s*anno)?|anno\s*([123]))\s*$/i);
    if (fine) {
      anno = PAROLA_ANNO[(fine[1] || fine[2]).toLowerCase()];
      riga = riga.slice(0, fine.index);
    }
    const testoNome = riga.replace(/[,;:]+/g, " ").replace(/\s+/g, " ").trim().replace(/[.\-–]+$/, "").trim();
    const voce = { testo: grezza.trim(), anno: anno || annoCorrente };
    const parole = testoNome.split(" ").filter(p => /\p{L}/u.test(p)).map(maiuscoleGiuste);

    if (parole.length < 2) {
      righe.push({ ...voce, stato: "errore", errore: "Servono cognome e nome" });
      continue;
    }
    const chiaveDivisione = `${semplifica(testoNome)}|${nomePrima ? 1 : 0}`;
    let k = divisioniScelte.get(chiaveDivisione) || divisioneNormale(parole, nomePrima);
    if (k >= parole.length) k = 1;
    const cognome = (nomePrima ? parole.slice(parole.length - k) : parole.slice(0, k)).join(" ");
    const nome = (nomePrima ? parole.slice(0, parole.length - k) : parole.slice(k)).join(" ");
    Object.assign(voce, { cognome, nome, k, parole: parole.length, chiaveDivisione });

    if (!voce.anno) {
      righe.push({ ...voce, stato: "errore", errore: "Manca l'anno: mettilo in fondo alla riga o in un titolo sopra" });
      continue;
    }
    const chiave = `${semplifica(cognome)}|${semplifica(nome)}`;
    if (giaPresenti.has(chiave)) righe.push({ ...voce, stato: "presente" });
    else if (visti.has(chiave)) righe.push({ ...voce, stato: "ripetuto" });
    else { visti.add(chiave); righe.push({ ...voce, stato: "nuovo" }); }
  }

  const avvisi = titoli
    .filter(t => t.atteso !== null && t.atteso !== t.trovati)
    .map(t => `${NOME_ANNO[t.anno]}: il titolo dice ${t.atteso}, ma sotto ci sono ${t.trovati} righe. Controlla che non manchi nessuno.`);
  return { righe, avvisi };
}

function gruppoPiu() {
  const scelto = document.querySelector('input[name="gruppo-piu"]:checked');
  return scelto ? scelto.value : gruppoAttivo;
}

function mostraAnteprimaPiu() {
  const gruppo = gruppoPiu();
  document.body.dataset.gruppo = gruppo;
  const { righe, avvisi } = analizzaElenco(vistaPiu.testo.value, gruppo, vistaPiu.nomePrima.checked);
  righePiu = righe;
  const nuove = righe.filter(r => r.stato === "nuovo");
  const perAnno = n => nuove.filter(r => r.anno === n).length;
  const errori = righe.filter(r => r.stato === "errore").length;
  const saltate = righe.filter(r => r.stato === "presente" || r.stato === "ripetuto").length;

  vistaPiu.crea.disabled = nuove.length === 0;
  vistaPiu.crea.textContent = nuove.length
    ? `Crea ${nuove.length === 1 ? "1 scheda" : `${nuove.length} schede`} nel ${NOME_GRUPPO[gruppo]}`
    : "Crea le schede";

  if (!righe.length) { vistaPiu.anteprima.replaceChildren(); return; }

  const etichettaStato = r => {
    if (r.stato === "errore") return el("span", { class: "stato-riga errore" }, r.errore);
    if (r.stato === "presente") return el("span", { class: "stato-riga saltata" }, "Già nell'app: la salto");
    if (r.stato === "ripetuto") return el("span", { class: "stato-riga saltata" }, "Ripetuto nell'elenco: lo salto");
    return null;
  };
  vistaPiu.anteprima.replaceChildren(el("div", null,
    el("h2", null, "Anteprima"),
    el("p", { class: "riepilogo-piu" },
      `Nuove schede: ${nuove.length} (Terzo ${perAnno(3)}, Secondo ${perAnno(2)}, Primo ${perAnno(1)})`),
    saltate ? el("p", { class: "riepilogo-piu" }, `Saltati: ${saltate}`) : null,
    errori ? el("p", { class: "riepilogo-piu errore" }, `Da sistemare: ${errori} (non vengono create)`) : null,
    ...avvisi.map(a => el("p", { class: "avviso-conteggio" }, a)),
    el("p", { class: "nota-dati" }, "Il cognome è in grassetto. Se è diviso male, tocca \u201cSposta\u201d."),
    el("ul", { class: "lista-piu" }, righe.map(r => el("li", { class: `riga-piu ${r.stato}` },
      r.cognome
        ? el("span", { class: "nome-piu" }, el("strong", null, r.cognome), " ", r.nome)
        : el("span", { class: "nome-piu" }, r.testo),
      r.anno && r.stato !== "errore" ? etichettaAnno({ anno: r.anno }) : null,
      r.parole > 2 ? el("button", { type: "button", class: "tasto-sposta",
        "aria-label": `Sposta la divisione tra cognome e nome di ${r.testo}`,
        onclick: () => {
          divisioniScelte.set(r.chiaveDivisione, r.k + 1 >= r.parole ? 1 : r.k + 1);
          mostraAnteprimaPiu();
        } }, "Sposta") : null,
      etichettaStato(r)
    )))
  ));
}

function preparaPaginaPiu() {
  const radio = document.querySelector(`input[name="gruppo-piu"][value="${gruppoAttivo}"]`);
  if (radio && !vistaPiu.testo.value) radio.checked = true;
  mostraAnteprimaPiu();
}

let attesaAnteprima = null;
vistaPiu.testo.addEventListener("input", () => {
  clearTimeout(attesaAnteprima);
  attesaAnteprima = setTimeout(mostraAnteprimaPiu, 250);
});
vistaPiu.nomePrima.addEventListener("change", mostraAnteprimaPiu);
document.querySelectorAll('input[name="gruppo-piu"]').forEach(r => r.addEventListener("change", mostraAnteprimaPiu));

vistaPiu.crea.addEventListener("click", async () => {
  mostraAnteprimaPiu();
  const gruppo = gruppoPiu();
  const nuove = righePiu.filter(r => r.stato === "nuovo");
  if (!nuove.length) return;
  if (!confirm(`Creare ${nuove.length === 1 ? "1 scheda" : `${nuove.length} schede`} nel ${NOME_GRUPPO[gruppo]}?\n\n` +
      "Saranno tutte \u201cNon compilato\u201d: poi le completi una per una.")) return;

  let numero = bambini.reduce((max, b) => Math.max(max, b.scheda), 0);
  const create = nuove.map(r => ({
    scheda: ++numero, gruppo, anno: r.anno, nome: r.nome, cognome: r.cognome, mamma: "", papa: "",
    allergie: { stato: "non_compilato" }, intolleranze: { stato: "non_compilato" },
    patologie: { stato: "non_compilato" }, farmaci: { stato: "non_compilato" },
    daBanco: { stato: "non_compilato" }
  }));
  const prima = bambini;
  bambini = [...bambini, ...create];
  try {
    await salvaDati();
  } catch (e) {
    bambini = prima;
    alert("Non sono riuscito a salvare le schede. Riprova.");
    return;
  }
  vistaPiu.testo.value = "";
  divisioniScelte.clear();
  mostraAnteprimaPiu();
  alert(`Fatto: ${create.length === 1 ? "1 scheda creata" : `${create.length} schede create`} nel ${NOME_GRUPPO[gruppo]}.\n\n` +
    "Ora completale. Parti da chi ha allergie o farmaci.");
  scegliGruppo(gruppo);
  vaiAllElenco();
});

// ---------- Carica moduli C1 e C2 (PDF compilati al computer, PDF scansionati, foto) ----------
// Il PDF si legge sul telefono (pdfmoduli.js). Ogni modulo si apre nel modulo "Modifica"
// già compilato: si controlla con il modulo davanti e si salva. Niente va su internet.
// Foto e scansioni: le legge il lettore dell'app (cartella "lettore"), sul telefono: testo scritto a mano e caselle.
// L'immagine si vede durante il controllo e resta solo nella memoria dell'app finché è aperta (mai salvata).

const vistaCarica = {
  file: document.getElementById("file-moduli"),
  esito: document.getElementById("esito-moduli"),
  inizia: document.getElementById("tasto-controlla-moduli")
};
const bannerCarica = document.getElementById("banner-carica");
// [{ nomeFile, dati, errore, foto: [{ url }], scansione, scelta (numero scheda | "nuovo-branco" | "nuovo-cerchio" | ""),
//    sceltaAMano, ambiguo, stato ("serve-testo" | "da-fare" | "salvato" | "saltato" | "errore") }]
let codaModuli = [];
let moduloInControllo = null; // indice in codaModuli del modulo aperto adesso
let prossimoDopoRitorno = false;
let moduloDaAprire = null; // modulo appena letto: si apre il controllo appena tornati alla pagina "Carica moduli"
// Schede create in questo caricamento: nome dal modulo -> numero di scheda.
// Solo queste si possono usare al posto di "Scheda nuova" (es. il C2 dopo il C1 dello stesso bambino).
const schedeCreateOra = new Map();

const chiaveNome = t => semplifica(t).replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter(Boolean).sort().join(" ");
function trovaPerNome(testo) {
  const k = chiaveNome(testo);
  return k ? bambini.filter(b => chiaveNome(`${b.cognome} ${b.nome}`) === k) : [];
}

// "NicolòRossiC1.pdf", "rossi_nicolo c1+c2.pdf", "ROSSI NICOLO modulo C2.pdf"
// -> { parole: ["Nicolò", "Rossi"], tipi: ["C1"] }
const PAROLE_FILE = new Set(("e ed modulo moduli scheda schede sanitaria autorizzazione farmaci farmaco agesci annuale scan scansione " +
  "whatsapp whats app telegram signal screenshot schermata senza titolo nuovo nuova at alle ore jpeg jpg png heic " +
  "scansionato copia copy firmato firmata compilato compilata pdf img image foto photo pagina pag documento doc file").split(" "));
function leggiNomeFile(nomeFile) {
  const tipi = new Set();
  const testo = String(nomeFile || "").normalize("NFC").replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/c\s?1\s?(?:e|-|_|\+|&)?\s?c?\s?2(?!\d)/gi, () => { tipi.add("C1").add("C2"); return " "; })
    .replace(/(?:c|(?<!\p{L})c\s)([12])(?!\d)/giu, (_, n) => { tipi.add(`C${n}`); return " "; })
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2");
  const parole = testo.split(/[^\p{L}'’]+/u).filter(p => p && !PAROLE_FILE.has(semplifica(p)));
  return { parole, tipi: [...tipi].sort() };
}
const attaccato = t => semplifica(t).replace(/[^\p{L}]/gu, "");
const chiaveFile = n => (n.parole.length ? n.parole.map(attaccato).sort().join(" ") : "");

// I bambini con il nome del file: prima quelli uguali, poi quelli con un nome in più o in meno (es. secondo nome).
function trovaPerFile({ parole }) {
  if (!parole.length) return [];
  const unito = attaccato(parole.join("")), k = chiaveNome(parole.join(" "));
  const uguali = bambini.filter(b => unito === attaccato(b.cognome + b.nome) || unito === attaccato(b.nome + b.cognome) ||
    k === chiaveNome(`${b.cognome} ${b.nome}`));
  if (uguali.length || parole.length < 2) return uguali;
  const sue = k.split(" ");
  return bambini.filter(b => {
    const altre = chiaveNome(`${b.cognome} ${b.nome}`).split(" ");
    return altre.length > 1 && (sue.every(p => altre.includes(p)) || altre.every(p => sue.includes(p)));
  });
}

// Due nomi che non possono essere lo stesso bambino, tollerando qualche lettera letta male.
function nomiDiversi(a, b) {
  const pa = chiaveNome(a).split(" ").filter(Boolean), pb = chiaveNome(b).split(" ").filter(Boolean);
  if (!pa.length || !pb.length) return false;
  const simili = (x, y) => ModuliPdf.distanza(x, y) <= Math.min(2, Math.floor(Math.min(x.length, y.length) / 3));
  const [meno, piu] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  if (meno.length === 1) {
    const uno = meno[0], altri = piu.join("");
    return !(uno.length === altri.length && [...uno].sort().join("") === [...altri].sort().join("")) && !piu.some(p => simili(uno, p));
  }
  return !meno.every(p => piu.some(q => simili(p, q)));
}

// Mette insieme il C1 e il C2 dello stesso bambino: un controllo solo.
function unisciDati(parti) {
  const c1 = parti.find(p => p.tipo === "C1");
  const tutti = campo => [...new Set(parti.flatMap(p => p[campo] || []))];
  return {
    parti, tipo: parti.map(p => p.tipo).join(" + "), daTesto: Boolean(parti[0].daTesto),
    bambino: (parti.find(p => p.bambino) || { bambino: "" }).bambino,
    genitori: ((c1 && c1.genitori.length ? c1 : parti.find(p => p.genitori.length)) || parti[0]).genitori,
    daFoto: parti.some(p => p.daFoto), avvisi: tutti("avvisi"), presi: tutti("presi")
  };
}

// Il nome per una scheda nuova: dal testo scritto a mano vale di più quello del file, che hai scritto tu.
function nomeModulo(m) {
  const letto = (m.dati && m.dati.bambino) || "", file = m.nome ? m.nome.parole : [];
  if (file.length < 2 || (letto && !m.dati.daTesto)) return letto || file.join(" ");
  // Nel modulo c'è "cognome e nome": se il testo lo fa capire, metto il nome del file nello stesso ordine.
  const prima = chiaveNome(letto) ? semplifica(letto).split(/\s+/)[0] : "";
  const vicino = prima ? file.findIndex(p => ModuliPdf.distanza(attaccato(p), prima) <= 1) : -1;
  if (vicino === 0) return file.join(" ");
  if (vicino > 0) return [...file.slice(vicino), ...file.slice(0, vicino)].join(" ");
  return [...file.slice(1), file[0]].join(" "); // come "NicolòRossi": prima il nome
}

function collegaModulo(m) {
  if (m.errore || m.sceltaAMano || m.stato !== "da-fare") return;
  const daFile = m.nome ? trovaPerFile(m.nome) : [];
  const trovati = daFile.length ? daFile : trovaPerNome(m.dati.bambino);
  m.scelta = trovati.length === 1 ? trovati[0].scheda : "";
  m.ambiguo = trovati.length > 1;
}

const eImmagine = f => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name);
const fotoDa = blob => ({ url: URL.createObjectURL(blob), blob });
function liberaFoto(elenco) {
  for (const m of elenco) for (const f of m.foto || []) URL.revokeObjectURL(f.url);
}

vistaCarica.file.addEventListener("change", async () => {
  const files = [...vistaCarica.file.files].slice(0, 100);
  vistaCarica.file.value = "";
  if (!files.length) return;
  vistaCarica.inizia.hidden = true;
  vistaCarica.esito.replaceChildren(el("p", { class: "riepilogo-piu" }, `Leggo ${files.length === 1 ? "1 file" : `${files.length} file`}…`));
  const letti = [];
  const nuovo = (f, altro) => letti.push({ nomeFile: f.name, nome: leggiNomeFile(f.name), scelta: "", avvisiFile: [], ...altro });
  const paginaDa = (blob, f) => ({ ...fotoDa(blob), suggerito: leggiNomeFile(f.name).tipi.length === 1 ? leggiNomeFile(f.name).tipi[0] : "" });
  // Più foto senza il nome di un bambino: di solito sono le pagine dello stesso modulo.
  const pagine = files.filter(f => eImmagine(f) && f.size <= 40 * 1024 * 1024 && !trovaPerFile(leggiNomeFile(f.name)).length);
  const chiesto = pagine.length > 1 && pagine.length <= ModuliPdf.MAX_PAGINE && pagine.length === files.length;
  const unite = chiesto && confirm(`Le ${pagine.length} foto sono pagine dello stesso bambino?\n\nOK = sì, un bambino solo.\nAnnulla = no, bambini diversi.`);
  if (unite) nuovo(pagine[0], { foto: pagine.map(f => paginaDa(f, f)), dati: null, stato: "serve-testo" });
  for (const f of files) {
    if (unite && pagine.includes(f)) continue;
    if (eImmagine(f)) {
      nuovo(f, f.size > 40 * 1024 * 1024 ? { errore: "Foto troppo grande.", stato: "errore" }
        : { foto: [paginaDa(f, f)], immagine: true, dati: null, stato: "serve-testo" });
      continue;
    }
    const scansione = imm => nuovo(f, {
      foto: imm.immagini.map(b => paginaDa(b, f)), scansione: true, dati: null, stato: "serve-testo",
      avvisiFile: imm.mancanti ? [`${imm.mancanti === 1 ? "1 pagina del file non si vede" : `${imm.mancanti} pagine del file non si vedono`}: controllala dall'originale.`] : []
    });
    let esito;
    try {
      if (f.size > 25 * 1024 * 1024) esito = { errore: "File troppo grande." };
      else {
        const contenuto = await f.arrayBuffer();
        esito = await ModuliPdf.leggi(contenuto);
        if (esito.errore && esito.codice === "senza-campi") {
          // PDF senza campi: forse è una scansione. Tiro fuori le immagini delle pagine.
          const imm = await ModuliPdf.immagini(contenuto);
          if (imm.immagini) { scansione(imm); continue; }
          esito = { errore: "È una scansione che non riesco a mostrare: fai uno screenshot di ogni pagina e caricalo come foto." };
        } else if (!esito.errore && esito.moduli.length === 1) {
          // Un modulo compilato al computer e, nello stesso file, l'altro scansionato: servono tutti e due.
          const imm = await ModuliPdf.immagini(contenuto);
          if (imm.immagini) scansione({ immagini: imm.immagini, mancanti: 0 });
        }
      }
    } catch (e) {
      esito = { errore: "Non riesco a leggere questo file." };
    }
    if (esito.errore) nuovo(f, { errore: esito.errore, stato: "errore" });
    else nuovo(f, { dati: unisciDati(esito.moduli), stato: "da-fare" });
  }
  unisciFile(letti, chiesto && !unite);
  letti.forEach(controllaTipi);
  // PDF letti: stesso bambino vicino, prima il C1 e poi il C2. Poi foto e scansioni, nell'ordine scelto.
  // I file non letti in fondo.
  schedeCreateOra.clear();
  liberaFoto(codaModuli);
  const gruppo = m => (m.errore ? 2 : m.foto ? 1 : 0);
  scriviErroreLettura("");
  codaModuli = letti.sort((a, b) =>
    gruppo(a) - gruppo(b) ||
    (gruppo(a) ? 0 : chiaveNome(nomeModulo(a)).localeCompare(chiaveNome(nomeModulo(b)), "it")) ||
    (gruppo(a) ? 0 : a.dati.tipo.localeCompare(b.dati.tipo)));
  codaModuli.forEach(collegaModulo);
  mostraCoda();
  leggiFoto();
});

// "NicolòRossiC1" e "NicolòRossiC2": stesso bambino, una voce sola nell'elenco.
// Solo se è sicuro: tipi diversi (dal nome del file o dal contenuto), oppure foto con lo stesso nome.
function unisciFile(letti, giaDettoNo) {
  // Senza una scheda sicura con quel nome lo chiedo: "WhatsApp Image" non è un bambino.
  const risposte = new Map();
  const stessoBambino = (k, n) => {
    if (trovaPerFile(n).length === 1) return true;
    if (giaDettoNo || n.parole.length < 2) return false;
    if (!risposte.has(k)) {
      risposte.set(k, confirm(`I file «${n.parole.join(" ")}» sono tutti dello stesso bambino?\n\nOK = sì, li metto insieme.\nAnnulla = no, li tengo separati.`));
    }
    return risposte.get(k);
  };
  for (let i = 0; i < letti.length; i++) {
    const a = letti[i], k = a.errore ? "" : chiaveFile(a.nome);
    if (!k) continue;
    for (let j = i + 1; j < letti.length; j++) {
      const b = letti[j];
      if (b.errore || chiaveFile(b.nome) !== k) continue;
      if (a.foto && b.foto) {
        const diversi = a.nome.tipi.length === 1 && b.nome.tipi.length === 1 && a.nome.tipi[0] !== b.nome.tipi[0];
        if (!(diversi || (a.immagine && b.immagine)) || a.foto.length + b.foto.length > ModuliPdf.MAX_PAGINE || !stessoBambino(k, a.nome)) continue;
        a.foto.push(...b.foto);
      } else if (a.dati && b.dati) {
        if (a.dati.parti.some(p => b.dati.parti.some(q => q.tipo === p.tipo)) || !stessoBambino(k, a.nome)) continue;
        a.dati = unisciDati([...a.dati.parti, ...b.dati.parti].sort((x, y) => x.tipo.localeCompare(y.tipo)));
      } else continue;
      a.nome = { ...a.nome, tipi: [...new Set([...a.nome.tipi, ...b.nome.tipi])].sort() };
      a.avvisiFile.push(...b.avvisiFile);
      letti.splice(j, 1);
      j--;
    }
  }
}

// Il nome del file promette un C1 o un C2 che dentro non ho trovato: va detto.
function controllaTipi(m) {
  if (!m.dati || !m.nome) return;
  const mancano = m.nome.tipi.filter(t => !m.dati.parti.some(p => p.tipo === t));
  m.manca = mancano.length ? `Nel nome del file c'è ${mancano.join(" e ")}, ma dentro ho trovato solo ${m.dati.tipo}. Controlla.` : "";
}

function sceltaBambino(m) {
  const scelta = el("select", { class: "scelta-bambino", "aria-label": `Bambino del modulo ${m.dati.tipo} di ${nomeModulo(m) || "nome mancante"}` });
  scelta.append(el("option", { value: "" }, m.ambiguo ? "Più bambini con questo nome: scegli" : "Non trovato: scegli il bambino"));
  for (const b of [...bambini].sort(confrontaNomi)) {
    scelta.append(el("option", { value: String(b.scheda) },
      `${b.cognome} ${b.nome} (${NOME_GRUPPO[b.gruppo]}, ${b.extra ? "Extra" : NOME_ANNO[b.anno]})`));
  }
  scelta.append(el("option", { value: "nuovo-branco" }, "Scheda nuova nel Branco"),
    el("option", { value: "nuovo-cerchio" }, "Scheda nuova nel Cerchio"));
  scelta.value = String(m.scelta);
  scelta.addEventListener("change", () => {
    m.scelta = /^\d+$/.test(scelta.value) ? Number(scelta.value) : scelta.value;
    m.sceltaAMano = true;
    mostraCoda();
  });
  return scelta;
}

function mostraCoda() {
  const letti = codaModuli.filter(m => !m.errore);
  const daFare = letti.filter(m => m.stato === "da-fare");
  const pronti = daFare.filter(m => m.scelta !== "");
  vistaCarica.inizia.hidden = !daFare.length;
  vistaCarica.inizia.disabled = !pronti.length;
  vistaCarica.inizia.textContent = pronti.length
    ? `Controlla e salva (${pronti.length === 1 ? "1 modulo" : `${pronti.length} moduli`})`
    : "Scegli i bambini qui sopra";
  mostraLettura();
  if (!codaModuli.length) { vistaCarica.esito.replaceChildren(); return; }

  const conta = stato => letti.filter(m => m.stato === stato).length;
  const nonLetti = codaModuli.length - letti.length;
  const senzaTesto = conta("serve-testo");
  vistaCarica.esito.replaceChildren(el("div", null,
    el("h2", null, "Moduli"),
    el("p", { class: "riepilogo-piu" }, `Letti: ${letti.length}` + (nonLetti ? `, non letti: ${nonLetti}` : "")),
    conta("salvato") || conta("saltato")
      ? el("p", { class: "riepilogo-piu" }, `Salvati: ${conta("salvato")}, saltati: ${conta("saltato")}, da fare: ${daFare.length}`) : null,
    daFare.some(m => m.scelta === "")
      ? el("p", { class: "riepilogo-piu errore" }, "Alcuni moduli non hanno un bambino: sceglilo dall'elenco.") : null,
    el("ul", { class: "lista-piu lista-moduli" }, codaModuli.map((m, i) => {
      if (m.errore) {
        return el("li", { class: "riga-piu errore" },
          el("span", { class: "nome-piu" }, m.nomeFile),
          el("span", { class: "stato-riga errore" }, m.errore));
      }
      const miniatura = m.foto ? el("img", { class: "miniatura", src: m.foto[0].url, alt: "" }) : null;
      const pagine = m.foto ? (m.foto.length === 1 ? "1 pagina" : `${m.foto.length} pagine`) : "";
      if (m.stato === "serve-testo") {
        return el("li", { class: "riga-piu riga-modulo serve-testo" },
          miniatura,
          el("span", { class: "nome-piu" }, `${m.nome.parole.join(" ") || (m.scansione ? "Scansione" : "Foto")} (${pagine})`),
          m.dubbio ? el("span", { class: "stato-riga errore" }, m.dubbio === "tipo" ? "Non capisco che modulo è:"
            : "Sembrano i moduli di più bambini: serve un file per ogni bambino." + (m.testi ? " Se invece è uno solo, dimmi che cos'è:" : "")) : null,
          !m.dubbio ? el("span", { class: m.nonLetto ? "stato-riga errore" : "stato-riga saltata" }, m.nonLetto ? "Non letto" : "In attesa di lettura") : null,
          m.dubbio && m.testi ? el("div", { class: "tasti-tipo" }, [["C1", "C1"], ["C2", "C2"], ["entrambi", "Tutti e due"]].map(([t, nome]) =>
            el("button", { type: "button", class: "tasto-secondario tasto-riga", onclick: () => { compilaModulo(m, m.testi, t); mostraCoda(); } }, nome))) : null,
          el("button", { type: "button", class: "tasto-sposta", onclick: () => apriFoto(i) }, "Altri modi"));
      }
      const collegato = typeof m.scelta === "number" ? trovaBambino(m.scelta) : null;
      return el("li", { class: `riga-piu riga-modulo ${m.stato}` },
        miniatura,
        el("span", { class: "tipo-modulo" }, m.foto ? `${m.dati.tipo} · ${m.scansione ? "scansione" : "foto"}` : m.dati.tipo),
        el("span", { class: "nome-piu" }, nomeModulo(m) || (m.foto ? "Nome non trovato nel testo" : "Nome mancante nel modulo")),
        m.manca && m.stato === "da-fare" ? el("span", { class: "stato-riga errore" }, m.manca) : null,
        m.foto && m.stato === "da-fare"
          ? el("button", { type: "button", class: "tasto-sposta", onclick: () => apriFoto(i) }, "Altri modi") : null,
        m.stato === "salvato" ? el("span", { class: "stato-riga fatto" }, "Salvato") : null,
        m.stato === "saltato" ? el("span", { class: "stato-riga saltata" }, "Saltato") : null,
        m.stato === "da-fare" ? sceltaBambino(m)
          : collegato ? el("span", { class: "stato-riga saltata" }, `${collegato.cognome} ${collegato.nome}`) : null
      );
    }))
  ));
}

vistaCarica.inizia.addEventListener("click", apriProssimoModulo);

function apriProssimoModulo() {
  const i = codaModuli.findIndex(m => m.stato === "da-fare" && m.scelta !== "");
  if (i >= 0) { apriControllo(i); return; }
  mostraCoda();
  const letti = codaModuli.filter(m => !m.errore);
  const conta = stato => letti.filter(m => m.stato === stato).length;
  const senzaBambino = conta("da-fare");
  const senzaTesto = conta("serve-testo");
  alert(`Controllo finito.\n\nSalvati: ${conta("salvato")}\nSaltati: ${conta("saltato")}` +
    (senzaBambino ? `\nSenza bambino scelto: ${senzaBambino}` : "") +
    (senzaTesto ? `\nFoto senza testo: ${senzaTesto}` : ""));
}

// La scheda come sarà dopo il modulo: il C1 cambia telefoni, allergie, intolleranze e patologie;
// il C2 cambia farmaci e farmaci da banco. Il resto della scheda non si tocca.
function applicaModulo(vecchio, m, avvisi = []) {
  const d = m.dati;
  let b;
  if (vecchio) {
    b = JSON.parse(JSON.stringify(vecchio));
  } else {
    const parole = String(nomeModulo(m)).replace(/\s+/g, " ").trim().split(" ").filter(Boolean).map(maiuscoleGiuste);
    const k = parole.length > 1 ? divisioneNormale(parole, false) : parole.length;
    b = {
      gruppo: m.scelta === "nuovo-cerchio" ? "cerchio" : "branco",
      cognome: parole.slice(0, k).join(" "), nome: parole.slice(k).join(" "), mamma: "", papa: "",
      allergie: { stato: "non_compilato" }, intolleranze: { stato: "non_compilato" },
      patologie: { stato: "non_compilato" }, farmaci: { stato: "non_compilato" }, daBanco: { stato: "non_compilato" }
    };
  }
  for (const parte of d.parti) applicaParte(b, parte, avvisi);
  return b;
}

function applicaParte(b, d, avvisi) {
  if (d.daTesto) { applicaTesto(b, d, avvisi); return; }
  const [primo, secondo] = d.genitori;
  if (d.tipo === "C1") {
    if (primo && primo.telefono) b.mamma = primo.telefono;
    if (secondo && secondo.telefono) b.papa = secondo.telefono;
    b.allergie = JSON.parse(JSON.stringify(d.allergie));
    b.intolleranze = { ...d.intolleranze };
    b.patologie = { ...d.patologie };
  } else {
    // Dal C2 i telefoni servono solo se nella scheda mancano.
    if (!b.mamma && primo && primo.telefono) b.mamma = primo.telefono;
    if (!b.papa && secondo && secondo.telefono) b.papa = secondo.telefono;
    b.farmaci = JSON.parse(JSON.stringify(d.farmaci));
    b.daBanco = JSON.parse(JSON.stringify(d.daBanco));
  }
}

// Dal testo di una foto: si aggiunge, non si cancella. Quello che c'è già nella scheda resta;
// i numeri di telefono diversi da quelli della scheda si segnalano invece di sostituirli.
function applicaTesto(b, d, avvisi) {
  const copia = x => JSON.parse(JSON.stringify(x));
  const [primo, secondo] = d.genitori;
  const metti = (campo, g, chi) => {
    if (!g || !g.telefono) return;
    // Nel C1 e nel C2 i genitori possono essere in ordine diverso: il numero c'è già, va bene così.
    if ([b.mamma, b.papa].some(x => x && x.replace(/\D/g, "") === g.telefono.replace(/\D/g, ""))) return;
    if (!b[campo]) b[campo] = g.telefono;
    else if (b[campo].replace(/\D/g, "") !== g.telefono.replace(/\D/g, "")) {
      avvisi.push(`Nel testo c'è un altro numero per ${chi}: ${g.telefono}. Nella scheda ho lasciato quello di prima: cambialo tu se serve.`);
    }
  };
  metti("mamma", primo, "Mamma");
  metti("papa", secondo, "Papà");
  // "Nessuna" barrato sul modulo: vale solo se nella scheda non c'è già qualcosa.
  const soloSeVuota = (vecchia, nuova, titolo) => {
    if (!vecchia || vecchia.stato === "non_compilato" || vecchia.stato === "nessuna") return { ...nuova };
    avvisi.push(`${titolo}: sul modulo è barrato che non ce ne sono, ma nella scheda c'è già qualcosa e l'ho lasciato. Controlla.`);
    return vecchia;
  };
  const unisciTesto = (vecchia, nuova, titolo) => {
    if (nuova && nuova.stato === "nessuna") return soloSeVuota(vecchia, nuova, titolo);
    if (!nuova || nuova.stato !== "si") return vecchia;
    if (vecchia && vecchia.stato === "si" && vecchia.testo) {
      if (semplifica(vecchia.testo).includes(semplifica(nuova.testo))) return vecchia;
      avvisi.push(`${titolo}: ho aggiunto il testo del modulo sotto quello che c'era già. Controlla.`);
      return { stato: "si", testo: `${vecchia.testo}\n${nuova.testo}` };
    }
    return { ...nuova };
  };
  const unisciElenco = (vecchia, nuova, campo, titolo) => {
    if (nuova && nuova.stato === "nessuna") return soloSeVuota(vecchia, nuova, titolo);
    if (!nuova || nuova.stato !== "si" || !nuova.elenco.length) return vecchia;
    if (vecchia && vecchia.stato === "si" && Array.isArray(vecchia.elenco) && vecchia.elenco.length) {
      const gia = new Set(vecchia.elenco.map(x => semplifica(x[campo])));
      const nuovi = nuova.elenco.filter(x => !gia.has(semplifica(x[campo])));
      if (nuovi.length) avvisi.push(`${titolo}: ho aggiunto ${nuovi.length === 1 ? "1 voce" : `${nuovi.length} voci`} dal testo a quelle che c'erano già. Controlla.`);
      return { ...copia(vecchia), elenco: [...copia(vecchia.elenco), ...copia(nuovi)] };
    }
    return copia(nuova);
  };
  if (d.tipo === "C1") {
    b.allergie = unisciElenco(b.allergie, d.allergie, "cosa", "Allergie");
    b.intolleranze = unisciTesto(b.intolleranze, d.intolleranze, "Intolleranze");
    b.patologie = unisciTesto(b.patologie, d.patologie, "Patologie");
  } else {
    b.farmaci = unisciElenco(b.farmaci, d.farmaci, "nome", "Farmaci");
    if (d.daBanco && (d.daBanco.elenco.length || d.daBanco.stato !== "non_compilato")) {
      if (!b.daBanco || b.daBanco.stato === "non_compilato") b.daBanco = copia(d.daBanco);
      else avvisi.push("Farmaci da banco: nel modulo c'è qualcosa, ma la scheda era già compilata e l'ho lasciata com'era. Controlla.");
    }
  }
}

function apriControllo(i) {
  const m = codaModuli[i];
  // Se nel frattempo la scheda nuova è stata creata (es. dal C1), il C2 va sulla stessa scheda.
  if (typeof m.scelta === "string" && m.scelta.startsWith("nuovo")) {
    // Il modulo "gemello" (il C2 dopo il C1, o il contrario) può andare sulla scheda appena creata,
    // ma solo se è una sola e solo se lo confermi: potrebbero essere due bambini con lo stesso nome.
    const k = chiaveNome(nomeModulo(m));
    const candidate = (k ? schedeCreateOra.get(k) || [] : [])
      .filter(c => c.tipo !== m.dati.tipo)
      .map(c => trovaBambino(c.scheda))
      .filter(b => b && chiaveNome(`${b.cognome} ${b.nome}`) === k);
    if (candidate.length === 1) {
      const b = candidate[0];
      if (confirm(`Il modulo ${m.dati.tipo} di ${nomeModulo(m)} va sulla scheda appena creata?\n\n` +
          `${b.cognome} ${b.nome} (${NOME_GRUPPO[b.gruppo]}, ${b.extra ? "Extra" : NOME_ANNO[b.anno]})\n\n` +
          "OK = sì, è lo stesso bambino.\nAnnulla = no, crea un'altra scheda nuova.")) m.scelta = b.scheda;
    }
  }
  const vecchio = typeof m.scelta === "number" ? trovaBambino(m.scelta) : null;
  if (typeof m.scelta === "number" && !vecchio) {
    m.scelta = ""; m.sceltaAMano = false;
    mostraCoda();
    return;
  }
  // Il nome scritto nel modulo deve essere quello del bambino: se no potrebbe essere lo scambio di due file.
  const atteso = vecchio ? `${vecchio.cognome} ${vecchio.nome}` : nomeModulo(m);
  const altri = [...new Set(m.dati.parti.filter(p => p.bambino && nomiDiversi(p.bambino, atteso)).map(p => `${p.tipo}: ${p.bambino}`))];
  if (altri.length && m.nomeConfermato !== atteso) {
    if (!confirm(`Attenzione, i nomi non coincidono.\n\nScheda: ${atteso}\nNel modulo leggo:\n${altri.join("\n")}\n\n` +
        "OK = è lo stesso bambino (nome letto male).\nAnnulla = no, scelgo io la scheda.")) {
      m.scelta = ""; m.sceltaAMano = true;
      mostraCoda();
      return;
    }
    m.nomeConfermato = atteso;
  }
  const senzaNome = m.dati.parti.length > 1 ? m.dati.parti.filter(p => !p.bambino).map(p => p.tipo) : [];
  const avvisiInPiu = [...m.avvisiFile, ...(m.manca ? [m.manca] : []),
    ...(senzaNome.length ? [`Nel ${senzaNome.join(" e nel ")} non ho letto il nome: guarda sull'immagine che sia davvero di ${atteso || "questo bambino"}.`] : [])];
  riempiModulo(applicaModulo(vecchio, m, avvisiInPiu));
  moduloInControllo = i;
  mostraBannerCarica(m, vecchio, avvisiInPiu);
  if (m.foto) mostraFotoControllo(m.foto);
  evidenziaDaControllare(m, vecchio);
  apriPagina(vecchio ? `modifica-${vecchio.scheda}` : "aggiungi");
}

function mostraBannerCarica(m, vecchio, avvisiInPiu = []) {
  const d = m.dati;
  const letti = codaModuli.filter(x => !x.errore);
  const origine = m.foto ? (m.scansione ? " scansionato" : " da foto") : "";
  const parti = [
    el("h2", null, `${d.parti.length > 1 ? "Moduli" : "Modulo"} ${d.tipo}${origine} (${letti.indexOf(m) + 1} di ${letti.length})`),
    el("p", null, `${d.daFoto ? "Nel modulo leggo" : d.daTesto ? "Nel testo" : "Nel PDF"}: ${d.bambino || "nome mancante"}.`),
    el("p", { class: "forte" }, vecchio
      ? `Salvo sulla scheda di ${vecchio.cognome} ${vecchio.nome} (${NOME_GRUPPO[vecchio.gruppo]}, ${vecchio.extra ? "Extra" : NOME_ANNO[vecchio.anno]}).`
      : "Scheda nuova: scegli l'anno qui sotto."),
    el("p", null, d.daFoto
      ? "Ho letto io la scrittura e le caselle: posso sbagliare. Le parti da controllare sono evidenziate."
      : d.daTesto
      ? (d.presi.length ? `Dal testo ho preso: ${d.presi.join(", ")}. Il resto della scheda non l'ho toccato.`
        : "Dal testo non ho preso niente: compila guardando l'immagine.")
      : d.parti.map(p => (p.tipo === "C1"
        ? "Dal C1 ho preso telefoni, allergie, intolleranze e patologie."
        : "Dal C2 ho preso farmaci e farmaci da banco.")).join(" ")),
    el("p", { class: "forte" }, m.foto
      ? "Controlla ogni campo con l'immagine del modulo qui sopra, poi tocca Salva."
      : "Controlla ogni campo con il modulo davanti, poi tocca Salva.")
  ];
  if (d.parti[0].tipo === "C1" && d.genitori.length) {
    let scambiati = false;
    const riga = el("p");
    const scrivi = () => {
      const [m1, p1] = scambiati ? [d.genitori[1], d.genitori[0]] : [d.genitori[0], d.genitori[1]];
      const chi = g => (g ? `${g.nome || "senza nome"}${g.telefono ? "" : " (senza telefono)"}` : "nessuno dal modulo");
      riga.textContent = `Mamma: ${chi(m1)}. Papà: ${chi(p1)}.`;
    };
    scrivi();
    parti.push(el("div", { class: "riga-genitori" }, riga,
      el("button", { type: "button", class: "tasto-secondario", onclick: () => {
        const e = modulo.elements;
        [e.mamma.value, e.papa.value] = [e.papa.value, e.mamma.value];
        scambiati = !scambiati;
        scrivi();
      } }, "Scambia Mamma e Papà")));
  }
  const avvisi = [...d.avvisi, ...avvisiInPiu];
  if (avvisi.length) parti.push(el("ul", { class: "avvisi-modulo" }, avvisi.map(a => el("li", null, a))));
  parti.push(el("button", { type: "button", class: "tasto-secondario", onclick: saltaModulo }, "Salta questo modulo"));
  bannerCarica.replaceChildren(el("div", null, parti));
  bannerCarica.hidden = false;
}

// Evidenzia i campi che l'app ha "indovinato" dal testo (orari, via, conservazione) e i telefoni.
function evidenziaDaControllare(m, vecchio) {
  for (const parte of m.dati.parti) evidenziaParte(parte, m, vecchio);
}

function evidenziaParte(d, m, vecchio) {
  const segna = nodo => { if (nodo) nodo.classList.add("da-controllare"); };
  if (d.daTesto) {
    // Dal testo di una foto: si segnano i telefoni e le sezioni intere in cui ho scritto qualcosa.
    const sezioneDi = nome => { const x = modulo.querySelector(`[name="${nome}-stato"]`); return x && x.closest(".sezione-modulo"); };
    if (!vecchio && nomeModulo(m)) { segna(modulo.elements.nome.closest(".campo")); segna(modulo.elements.cognome.closest(".campo")); }
    if (d.genitori.some(g => g.telefono)) { segna(modulo.elements.mamma.closest(".campo")); segna(modulo.elements.papa.closest(".campo")); }
    if (d.tipo === "C1") {
      for (const k of ["allergie", "intolleranze", "patologie"]) if (d[k] && (d[k].stato === "si" || d[k].stato === "nessuna")) segna(sezioneDi(k));
    } else {
      if (d.farmaci && (d.farmaci.stato === "si" || d.farmaci.stato === "nessuna")) segna(sezioneDi("farmaci"));
      if (d.daBanco && (d.daBanco.elenco.length || d.daBanco.stato !== "non_compilato")) segna(sezioneDi("dabanco"));
    }
    return;
  }
  if (d.tipo === "C1") {
    segna(modulo.elements.mamma.closest(".campo"));
    segna(modulo.elements.papa.closest(".campo"));
    return;
  }
  const elenco = (d.farmaci && d.farmaci.elenco) || [];
  contenitoreFarmaci.querySelectorAll(".voce-farmaco").forEach((voce, j) => {
    for (const cosa of (elenco[j] && elenco[j].suggeriti) || []) {
      if (cosa === "orari") segna(voce.querySelector(".elenco-orari").closest(".campo"));
      else segna(voce.querySelector(`[data-campo="${cosa}"]`).closest(".campo"));
    }
  });
}

// ---------- Immagine del modulo (foto o scansione): solo da guardare ----------
function creaVisore(foto, compatto) {
  let pagina = 0, grande = false, nascosto = false;
  const img = el("img", { class: "visore-img", alt: "Pagina del modulo" });
  const scatola = el("div", { class: "visore-scatola" }, img);
  const etichetta = el("span", { class: "visore-pagina" });
  const prima = el("button", { type: "button", class: "tasto-visore", "aria-label": "Pagina prima" }, "‹");
  const dopo = el("button", { type: "button", class: "tasto-visore", "aria-label": "Pagina dopo" }, "›");
  const zoom = el("button", { type: "button", class: "tasto-visore" });
  const nascondi = compatto ? el("button", { type: "button", class: "tasto-visore" }) : null;
  const errore = el("p", { class: "visore-errore", hidden: true },
    "Questa immagine non si apre sul telefono. Fai uno screenshot della pagina e caricalo come foto.");
  const mostra = () => {
    pagina = Math.max(0, Math.min(pagina, foto.length - 1));
    if (foto[pagina] && img.getAttribute("src") !== foto[pagina].url) img.src = foto[pagina].url;
    etichetta.textContent = foto.length > 1 ? `Pagina ${pagina + 1} di ${foto.length}` : "";
    prima.hidden = dopo.hidden = foto.length < 2;
    prima.disabled = pagina === 0;
    dopo.disabled = pagina >= foto.length - 1;
    scatola.classList.toggle("grande", grande);
    zoom.textContent = grande ? "Rimpicciolisci" : "Ingrandisci";
    zoom.hidden = nascosto;
    scatola.hidden = nascosto;
    if (nascondi) nascondi.textContent = nascosto ? "Mostra il modulo" : "Nascondi";
  };
  img.addEventListener("load", () => { errore.hidden = true; });
  img.addEventListener("error", () => { errore.hidden = false; });
  prima.addEventListener("click", () => { pagina--; errore.hidden = true; mostra(); scatola.scrollTo(0, 0); });
  dopo.addEventListener("click", () => { pagina++; errore.hidden = true; mostra(); scatola.scrollTo(0, 0); });
  zoom.addEventListener("click", () => { grande = !grande; mostra(); });
  if (nascondi) nascondi.addEventListener("click", () => { nascosto = !nascosto; mostra(); });
  mostra();
  return el("div", { class: compatto ? "visore visore-compatto" : "visore" },
    el("div", { class: "visore-barra" }, prima, etichetta, dopo, zoom, nascondi), errore, scatola);
}

const fotoControllo = document.getElementById("foto-controllo");
function mostraFotoControllo(foto) {
  // Resta in alto mentre scorri il modulo, appena sotto la barra verde/rossa.
  const testata = viste.modulo.querySelector(".testata");
  fotoControllo.style.setProperty("--sotto-testata", `${testata ? testata.offsetHeight : 0}px`);
  fotoControllo.replaceChildren(creaVisore(foto, true));
  fotoControllo.hidden = false;
}
function nascondiFotoControllo() {
  fotoControllo.hidden = true;
  fotoControllo.replaceChildren();
}

// ---------- Il lettore: legge foto e scansioni sul telefono, da solo (cartella "lettore") ----------
// Una pagina per volta, in un lavoro a parte. Quando un bambino è letto, il modulo è pronto da controllare.
const FILE_LETTORE = { "lettore/ort-wasm-simd-threaded.wasm": 14848852, "lettore/trova.onnx": 4826518, "lettore/leggi.onnx": 8042023 };
const CACHE_LETTORE = "lettore-1"; // la stessa di sw.js: non si riscarica a ogni aggiornamento dell'app
const vistaLettura = {
  zona: document.getElementById("lettura-iphone"),
  titolo: document.getElementById("titolo-lettura"),
  stato: document.getElementById("stato-lettura"),
  barra: document.getElementById("barra-lettura"),
  riprova: document.getElementById("tasto-riprova-lettura"),
  errore: document.getElementById("errore-lettura")
};
const lettore = { lavoro: null, pagine: 0, scarico: null, leggendo: false, giro: 0 };

const daLeggere = () => codaModuli.filter(m => m.stato === "serve-testo" && !m.dubbio && !m.nonLetto);

// Scarica una volta sola i file grandi del lettore (circa 28 MB) e li tiene sul telefono.
function scaricaLettore(avanza = () => {}) {
  if (!("serviceWorker" in navigator) || !window.caches || inLocale) return Promise.resolve();
  if (!lettore.scarico) {
    lettore.scarico = (async () => {
      const cache = await caches.open(CACHE_LETTORE);
      for (const [nome, peso] of Object.entries(FILE_LETTORE)) {
        if (await cache.match(nome)) continue;
        lettore.avanza();
        const r = await fetch(nome, { cache: "no-cache" });
        if (!r.ok) throw new Error("scarico");
        const contenuto = await r.arrayBuffer();
        if (contenuto.byteLength !== peso) throw new Error("scarico");
        await cache.put(nome, new Response(contenuto, { headers: { "Content-Type": nome.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } }));
      }
    })().catch(e => { lettore.scarico = null; throw e; });
  }
  lettore.avanza = avanza;
  return lettore.scarico;
}
lettore.avanza = () => {};

function chiudiLettore() {
  if (lettore.lavoro) lettore.lavoro.terminate();
  lettore.lavoro = null;
  lettore.pagine = 0;
}

function chiediAlLettore(dati) {
  // Ogni tanto si ricomincia da capo: così la memoria del telefono si libera.
  if (lettore.pagine >= 8) chiudiLettore();
  if (!lettore.lavoro) lettore.lavoro = new Worker("lettore/lavoro.js");
  const lavoro = lettore.lavoro, id = ++lettore.giro;
  lettore.pagine++;
  return new Promise((si, no) => {
    const fine = (f, v) => { clearTimeout(tempo); lavoro.onmessage = lavoro.onerror = null; f(v); };
    const tempo = setTimeout(() => { chiudiLettore(); fine(no, new Error("tempo")); }, 150 * 1000);
    lavoro.onmessage = ({ data }) => {
      if (data.guasto) { chiudiLettore(); fine(no, new Error("guasto")); }
      else if (data.id === id) { if (data.errore) fine(no, new Error(data.errore)); else fine(si, data.esito); }
    };
    lavoro.onerror = () => { chiudiLettore(); fine(no, new Error("guasto")); };
    lavoro.postMessage({ id, w: dati.width, h: dati.height, d: dati.data.buffer }, [dati.data.buffer]);
  });
}

// I punti dell'immagine, già diritta come la mostra il telefono e non più grande di quanto serve.
async function puntiImmagine(foto) {
  const img = new Image();
  img.src = foto.url;
  await img.decode();
  const scala = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
  const tela = document.createElement("canvas");
  tela.width = Math.max(1, Math.round(img.naturalWidth * scala));
  tela.height = Math.max(1, Math.round(img.naturalHeight * scala));
  const penna = tela.getContext("2d", { willReadFrequently: true });
  penna.fillStyle = "#fff";
  penna.fillRect(0, 0, tela.width, tela.height);
  penna.imageSmoothingQuality = "high";
  penna.drawImage(img, 0, 0, tela.width, tela.height);
  const dati = penna.getImageData(0, 0, tela.width, tela.height);
  tela.width = tela.height = 0; // libera subito la memoria
  return dati;
}

function mostraLettura() {
  vistaLettura.zona.hidden = !lettore.leggendo && vistaLettura.errore.hidden;
  vistaLettura.riprova.hidden = lettore.leggendo || !codaModuli.some(m => m.nonLetto && m.stato === "serve-testo");
}

function scriviErroreLettura(testo) {
  vistaLettura.errore.textContent = testo;
  vistaLettura.errore.hidden = !testo;
  mostraLettura();
}

// Aggiorna l'elenco, ma non mentre stai scegliendo un bambino dalla tendina.
function aggiornaCoda() {
  const a = document.activeElement;
  if (a && a.tagName === "SELECT" && vistaCarica.esito.contains(a)) {
    a.addEventListener("blur", () => setTimeout(mostraCoda, 0), { once: true });
    mostraLettura();
  } else mostraCoda();
}

async function leggiFoto() {
  if (lettore.leggendo || !daLeggere().length) return;
  lettore.leggendo = true;
  scriviErroreLettura("");
  let sveglio = null, fatte = 0;
  const tieniSveglio = async () => {
    try { if (navigator.wakeLock && !document.hidden) sveglio = await navigator.wakeLock.request("screen"); } catch (e) { /* non importa */ }
  };
  const tornato = () => { if (!document.hidden) tieniSveglio(); };
  document.addEventListener("visibilitychange", tornato);
  tieniSveglio();
  const scrivi = (titolo, stato) => {
    vistaLettura.titolo.textContent = titolo;
    vistaLettura.stato.textContent = stato;
    const restano = daLeggere().reduce((n, m) => n + m.foto.length, 0);
    vistaLettura.barra.max = Math.max(1, fatte + restano);
    vistaLettura.barra.value = fatte;
  };
  try {
    scrivi("Preparo il lettore…", "Ci vuole qualche secondo.");
    mostraLettura();
    await scaricaLettore(() => scrivi("Scarico il lettore…", "Solo la prima volta: circa 28 MB. Poi funziona anche senza internet."));
    let m;
    while ((m = daLeggere()[0])) {
      const foto = m.foto.slice(), esiti = [];
      let guasto = false;
      for (let i = 0; i < foto.length && codaModuli.includes(m) && m.stato === "serve-testo"; i++) {
        const quanti = daLeggere().length;
        scrivi(quanti === 1 ? "Leggo i moduli…" : `Leggo i moduli: ne restano ${quanti}`,
          `${m.nome.parole.join(" ") || "Foto"}: pagina ${i + 1} di ${foto.length}. Tieni l'app aperta.`);
        let esito = null;
        for (let prova = 0; prova < 2 && !esito; prova++) {
          try { esito = await chiediAlLettore(await puntiImmagine(foto[i])); }
          catch (e) { chiudiLettore(); }
        }
        if (!esito) guasto = true;
        esiti.push(esito || { pagina: "", testo: "" });
        // La barra avanza anche dentro un bambino con tante pagine.
        vistaLettura.barra.value = fatte + i + 1;
      }
      fatte += foto.length;
      if (!codaModuli.includes(m) || m.stato !== "serve-testo") continue;
      // Nel frattempo hai aggiunto o unito pagine: si rilegge tutto.
      if (m.foto.length !== foto.length || m.foto.some((f, i) => f !== foto[i])) continue;
      if (guasto && !esiti.some(e => e.pagina)) m.nonLetto = true;
      else if (esiti.some(e => e.pagina)) usaDati(m, ModuliPdf.daPagine(esiti), null);
      // Nessuna pagina riconosciuta (un altro modulo, una foto tagliata): si prova con il solo testo.
      else compilaModulo(m, esiti.map((e, i) => ({ testo: e.testo || "", suggerito: foto[i].suggerito })));
      aggiornaCoda();
    }
  } catch (e) {
    for (const m of daLeggere()) m.nonLetto = true;
    scriviErroreLettura("Non ho potuto scaricare il lettore. Collegati a internet e tocca «Riprova»: serve solo la prima volta.");
  } finally {
    lettore.leggendo = false;
    chiudiLettore();
    document.removeEventListener("visibilitychange", tornato);
    if (sveglio) sveglio.release().catch(() => { /* non importa */ });
  }
  if (vistaLettura.errore.hidden && codaModuli.some(m => m.nonLetto && m.stato === "serve-testo")) {
    scriviErroreLettura("Qualche modulo non l'ho letto. Tocca «Riprova», oppure «Altri modi» accanto al bambino.");
  }
  aggiornaCoda();
  // Un bambino solo: vado subito al controllo.
  if (!viste.carica.hidden && codaModuli.length === 1 && codaModuli[0].stato === "da-fare" && codaModuli[0].scelta !== "") apriControllo(0);
}

vistaLettura.riprova.addEventListener("click", () => {
  for (const m of codaModuli) m.nonLetto = false;
  leggiFoto();
});

// Dal testo delle pagine ai dati. Se non si capisce che modulo è, resta in elenco con la domanda.
function compilaModulo(m, pagine, tipo = "") {
  return usaDati(m, ModuliPdf.leggiModuli(pagine, tipo), pagine);
}

function usaDati(m, esito, pagine) {
  if (esito.errore) {
    m.dubbio = esito.errore;
    m.testi = pagine;
    return false;
  }
  m.dati = unisciDati(esito.moduli);
  m.dubbio = "";
  m.testi = null; // il testo serve solo a riempire i campi: non resta da nessuna parte
  m.testoBozza = "";
  m.stato = "da-fare";
  m.scelta = "";
  m.sceltaAMano = false;
  m.nomeConfermato = "";
  controllaTipi(m);
  collegaModulo(m);
  return true;
}

// ---------- Pagina "Altri modi": aggiungere pagine, incollare il testo a mano, compilare guardando ----------
const vistaFoto = {
  visore: document.getElementById("visore-foto"),
  file: document.getElementById("file-pagina"),
  unisci: document.getElementById("tasto-unisci"),
  testo: document.getElementById("testo-foto"),
  tipo: document.getElementById("scegli-tipo"),
  errore: document.getElementById("errore-testo-foto"),
  leggi: document.getElementById("tasto-leggi-foto"),
  senza: document.getElementById("tasto-senza-testo")
};
let fotoInLettura = null; // indice in codaModuli
let testoInAttesa = null; // testo che aspetta la scelta tra C1 e C2

function apriFoto(i) {
  fotoInLettura = i;
  viste.foto.hidden = true; // così la pagina si prepara da capo
  apriPagina("foto");
}

function preparaPaginaFoto() {
  const m = codaModuli[fotoInLettura];
  if (!m || !m.foto) return false;
  vistaFoto.visore.replaceChildren(creaVisore(m.foto, false));
  vistaFoto.testo.value = m.testoBozza || "";
  pulisciAvvisiFoto();
  const dopo = codaModuli[fotoInLettura + 1];
  vistaFoto.unisci.hidden = !(dopo && dopo.foto && ["serve-testo", "da-fare"].includes(dopo.stato) && m.foto.length < ModuliPdf.MAX_PAGINE);
  vistaFoto.file.disabled = m.foto.length >= ModuliPdf.MAX_PAGINE;
  return true;
}

function erroreTestoFoto(testo) {
  vistaFoto.errore.textContent = testo;
  vistaFoto.errore.hidden = false;
  vistaFoto.errore.scrollIntoView({ block: "center" });
}

function pulisciAvvisiFoto() {
  vistaFoto.errore.hidden = true;
  vistaFoto.tipo.hidden = true;
  testoInAttesa = null;
}

vistaFoto.testo.addEventListener("input", () => {
  const m = codaModuli[fotoInLettura];
  if (m) m.testoBozza = vistaFoto.testo.value;
  pulisciAvvisiFoto();
});

vistaFoto.file.addEventListener("change", () => {
  const m = codaModuli[fotoInLettura];
  const files = [...vistaFoto.file.files].filter(eImmagine);
  vistaFoto.file.value = "";
  if (!m || !m.foto) return;
  for (const f of files) if (m.foto.length < ModuliPdf.MAX_PAGINE && f.size <= 40 * 1024 * 1024) m.foto.push({ ...fotoDa(f), suggerito: "" });
  m.dubbio = ""; m.testi = null; m.nonLetto = false;
  m.stato = "serve-testo"; m.dati = null; // si rilegge con le pagine nuove
  preparaPaginaFoto();
  leggiFoto();
});

vistaFoto.unisci.addEventListener("click", () => {
  const m = codaModuli[fotoInLettura], dopo = codaModuli[fotoInLettura + 1];
  if (!m || !dopo || !dopo.foto || !["serve-testo", "da-fare"].includes(dopo.stato)) return;
  const spazio = ModuliPdf.MAX_PAGINE - m.foto.length;
  m.foto.push(...dopo.foto.slice(0, spazio));
  liberaFoto([{ foto: dopo.foto.slice(spazio) }]);
  if (dopo.testoBozza) m.testoBozza = [m.testoBozza, dopo.testoBozza].filter(Boolean).join("\n\n");
  codaModuli.splice(fotoInLettura + 1, 1);
  m.dubbio = ""; m.testi = null; m.nonLetto = false;
  m.stato = "serve-testo"; m.dati = null;
  preparaPaginaFoto();
  leggiFoto();
});

// Se non si capisce il tipo di modulo (o si sta rileggendo) lo chiede con due tasti.
function compilaDaTesto(testo, tipo = "") {
  const m = codaModuli[fotoInLettura];
  if (!m || !m.foto) return;
  const suggerito = m.foto[0].suggerito || "";
  if ((!tipo && m.dati) || !compilaModulo(m, [{ testo, suggerito: testo ? suggerito : "" }], tipo)) {
    testoInAttesa = testo;
    vistaFoto.tipo.hidden = false;
    vistaFoto.tipo.scrollIntoView({ block: "center" });
    return;
  }
  pulisciAvvisiFoto();
  vistaFoto.testo.value = "";
  if (m.scelta !== "") moduloDaAprire = m; // bambino trovato: si passa subito al controllo
  indietro();
}
vistaFoto.tipo.querySelectorAll("[data-tipo]").forEach(t =>
  t.addEventListener("click", () => { if (testoInAttesa !== null) compilaDaTesto(testoInAttesa, t.dataset.tipo); }));
vistaFoto.leggi.addEventListener("click", () => {
  pulisciAvvisiFoto();
  if (!vistaFoto.testo.value.trim()) return erroreTestoFoto("Il riquadro del testo è vuoto.");
  compilaDaTesto(vistaFoto.testo.value);
});
vistaFoto.senza.addEventListener("click", () => { pulisciAvvisiFoto(); compilaDaTesto(""); });

function saltaModulo() {
  if (moduloInControllo === null) return;
  if (statoModulo() !== fotografiaIniziale && !confirm("Hai fatto delle modifiche. Saltare questo modulo senza salvarlo?")) return;
  codaModuli[moduloInControllo].stato = "saltato";
  prossimoDopoRitorno = true;
  indietro();
}

// ---------- Uscita dei passaggi (metà ottobre) e zona Extra ----------
// Si fa solo dal tasto in "Backup e dati". Lo scalo: Terzo anno -> Extra, Secondo -> Terzo, Primo -> Secondo,
// in Branco e Cerchio. Gli Extra si cancellano definitivamente un mese dopo lo scalo.

// Stesso giorno del mese dopo (se quel giorno non esiste, l'ultimo del mese).
function dataCancellazioneExtra(iso) {
  const [a, m, g] = iso.split("-").map(Number);
  const anno = m === 12 ? a + 1 : a, mese = m === 12 ? 1 : m + 1;
  const giorni = new Date(anno, mese, 0).getDate();
  return `${anno}-${String(mese).padStart(2, "0")}-${String(Math.min(g, giorni)).padStart(2, "0")}`;
}

async function faiUscitaPassaggi() {
  const oggi = oggiISO();
  const fine = formattaData(dataCancellazioneExtra(oggi));
  const attivi = bambini.filter(b => !b.extra);
  const terzi = attivi.filter(b => b.anno === 3);
  if (!confirm("Uscita dei passaggi, in Branco e Cerchio:\n\n" +
      `• Terzo anno → Extra (${terzi.length}): si cancellano definitivamente il ${fine}\n` +
      "• Secondo anno → Terzo\n• Primo anno → Secondo\n\nContinuare?")) return;
  if (!confirm("Sei sicuro? Lo scalo non si può annullare (solo da un backup).")) return;

  const vecchiExtra = bambini.filter(b => b.extra).length;
  const prima = { bambini, ultimoScalo };
  bambini = attivi.map(b => (b.anno === 3 ? { ...b, extra: oggi } : { ...b, anno: b.anno + 1 }));
  ultimoScalo = oggi;
  try {
    await salvaDati();
  } catch (e) {
    ({ bambini, ultimoScalo } = prima);
    alert("Non sono riuscito a fare lo scalo. Riprova.");
    return;
  }
  const quanti = n => bambini.filter(b => !b.extra && b.anno === n).length;
  alert("Uscita dei passaggi fatta.\n\n" +
    `Extra: ${terzi.length} (cancellati definitivamente il ${fine})\n` +
    `Terzo anno: ${quanti(3)}\nSecondo anno: ${quanti(2)}\nPrimo anno: 0` +
    (vecchiExtra ? `\n\nTolti anche ${vecchiExtra} Extra rimasti dall'anno prima.` : ""));
  const conPromemoria = terzi.filter(b => ((b.farmaci && b.farmaci.elenco) || []).some(f => f.calendario));
  if (conPromemoria.length) {
    alert("Ricordati di cancellare dal Calendario gli eventi " +
      conPromemoria.map(b => `"Medicine ${b.nome}"`).join(", ") + ".");
  }
  vaiAllElenco();
  mostraElenco();
}

// All'apertura: cancella definitivamente gli Extra di cui è passato un mese dallo scalo.
async function pulisciExtraScaduti() {
  const oggi = oggiISO();
  const daTogliere = bambini.filter(b => b.extra && oggi >= dataCancellazioneExtra(b.extra));
  if (!daTogliere.length) return;
  const prima = bambini;
  bambini = bambini.filter(b => !daTogliere.includes(b));
  try {
    await salvaDati();
  } catch (e) {
    bambini = prima;
    return;
  }
  mostraElenco();
  alert(`${daTogliere.length === 1 ? "1 scheda Extra cancellata" : `${daTogliere.length} schede Extra cancellate`} ` +
    "definitivamente (un mese dopo l'uscita dei passaggi).");
  const conPromemoria = daTogliere.filter(b => ((b.farmaci && b.farmaci.elenco) || []).some(f => f.calendario));
  if (conPromemoria.length) {
    alert("Ricordati di cancellare dal Calendario gli eventi " +
      conPromemoria.map(b => `"Medicine ${b.nome}"`).join(", ") + ".");
  }
}

// "Cancella tutto" (in fondo a Backup e dati): doppia conferma.
async function cancellaTuttoDalTelefono() {
  if (!confirm(`Cancellare TUTTE le schede (${bambini.length} bambini) da questo telefono?`)) return;
  if (!confirm("Ultima conferma: le schede non si potranno recuperare (solo da un backup). Cancellare tutto?")) return;
  try {
    await Archivio.cancellaTutto();
  } catch (e) {
    alert("Non sono riuscito a cancellare. Chiudi e riapri l'app, poi riprova.");
    return;
  }
  alert("Fatto: tutte le schede sono cancellate.\n\n" +
    "Ricordati di eliminare anche i file di backup (app File) e gli eventi \"Medicine\" dal Calendario.");
  location.reload();
}

// ---------- Salvataggio ----------

async function salvaDati() {
  if (modoProva) return;
  await Archivio.salva({ bambini, ultimoScalo });
}

// ---------- Modulo: aggiungi / modifica ----------

const modulo = document.getElementById("modulo-bambino");
const erroreModulo = document.getElementById("errore-modulo");
const titoloModulo = document.getElementById("titolo-modulo");
const anteprimaFoto = document.getElementById("anteprima-foto");
const fileFoto = document.getElementById("file-foto");
const tastoTogliFoto = document.getElementById("togli-foto");
const tastoElimina = document.getElementById("tasto-elimina");
const sceltaExtra = document.getElementById("scelta-extra");

let moduloPer = null;      // "nuovo", oppure il numero di scheda in modifica
let fotoModulo = null;     // foto attuale nel modulo (data URL) o null
let fotoInCorso = false; // una foto è in preparazione
let fotografiaIniziale = ""; // per capire se ci sono modifiche non salvate

// Elenchi ripetibili: allergie e farmaci da banco.
const CAMPI_RIPETIBILI = {
  allergie: {
    contenitore: document.getElementById("elenco-allergie"),
    titolo: "Allergia",
    campi: [
      { nome: "cosa", etichetta: "Allergia a", tipo: "input", segnaposto: "Es. arachidi, puntura d'ape" },
      { nome: "sintomi", etichetta: "Sintomi", tipo: "textarea" },
      { nome: "cosaFare", etichetta: "Cosa fare", tipo: "textarea" }
    ]
  },
  dabanco: {
    contenitore: document.getElementById("elenco-dabanco"),
    titolo: "Farmaco da banco",
    campi: [
      { nome: "farmaco", etichetta: "Quale farmaco", tipo: "input" },
      { nome: "perCosa", etichetta: "Per cosa", tipo: "input" },
      { nome: "dose", etichetta: "Dose", tipo: "input" },
      { nome: "controindicazioni", etichetta: "Controindicazioni", tipo: "textarea" }
    ]
  }
};

function aggiungiVoce(tipo, valori) {
  const def = CAMPI_RIPETIBILI[tipo];
  const voce = el("div", { class: "voce-ripetibile" },
    el("div", { class: "testa-voce" },
      el("span", { class: "titolo-voce" }, def.titolo),
      el("button", { type: "button", class: "tasto-togli", onclick: () => { voce.remove(); numeraVoci(tipo); } }, "Togli")
    ),
    def.campi.map(c => {
      const campo = c.tipo === "textarea"
        ? el("textarea", { rows: 2, "data-campo": c.nome })
        : el("input", { type: "text", autocomplete: "off", "data-campo": c.nome, placeholder: c.segnaposto });
      campo.value = (valori && valori[c.nome]) || "";
      return el("label", { class: "campo" }, el("span", null, c.etichetta), campo);
    })
  );
  def.contenitore.append(voce);
  numeraVoci(tipo);
  return voce;
}

function numeraVoci(tipo) {
  const def = CAMPI_RIPETIBILI[tipo];
  const voci = def.contenitore.querySelectorAll(".voce-ripetibile");
  voci.forEach((v, i) => {
    v.querySelector(".titolo-voce").textContent = voci.length > 1 ? `${def.titolo} ${i + 1}` : def.titolo;
  });
}

function leggiVoci(tipo) {
  const def = CAMPI_RIPETIBILI[tipo];
  return [...def.contenitore.querySelectorAll(".voce-ripetibile")]
    .map(v => Object.fromEntries(def.campi.map(c =>
      [c.nome, v.querySelector(`[data-campo="${c.nome}"]`).value.trim()])))
    .filter(x => Object.values(x).some(Boolean)); // le voci tutte vuote non contano
}

// ---------- Farmaci prescritti nel modulo ----------

const contenitoreFarmaci = document.getElementById("elenco-farmaci");
let contaFarmaci = 0; // per dare nomi unici ai tasti di ogni farmaco

// Gruppo di tasti a scelta (Sì / No, Completa / Incompleta / Mancante).
function gruppoScelte(legenda, nome, opzioni, valore) {
  return el("fieldset", { class: `scelte scelte-stato${opzioni.length === 3 ? " scelte-tre" : ""}` },
    el("legend", null, legenda),
    opzioni.map(([v, testo, classe]) => {
      const input = el("input", { type: "radio", name: nome, value: v });
      input.checked = v === valore;
      return el("label", { class: `scelta ${classe}` }, input, " ", testo);
    }));
}

function rigaOrario(valore) {
  const input = el("input", { type: "time", "data-orario": "", "aria-label": "Orario" });
  input.value = valore || "";
  const riga = el("div", { class: "riga-orario" }, input,
    el("button", { type: "button", class: "tasto-togli", onclick: () => riga.remove() }, "Togli"));
  return riga;
}

function aggiungiFarmaco(valori) {
  const x = valori || {};
  const n = ++contaFarmaci;
  const campoTesto = (campo, etichetta, extra) => {
    const input = el("input", { type: "text", autocomplete: "off", "data-campo": campo, ...(extra || {}) });
    input.value = x[campo] || "";
    return el("label", { class: "campo" }, el("span", null, etichetta), input);
  };
  const campoData = (campo, etichetta) => {
    const input = el("input", { type: "date", "data-campo": campo });
    input.value = x[campo] || "";
    return el("label", { class: "campo" }, el("span", null, etichetta), input);
  };
  const areaTesto = (campo, etichetta) => {
    const area = el("textarea", { rows: 3, "data-campo": campo });
    area.value = x[campo] || "";
    return el("label", { class: "campo" }, el("span", null, etichetta), area);
  };
  const orari = el("div", { class: "elenco-orari" }, (x.orari || []).map(rigaOrario));
  const documentazione = ["completa", "incompleta"].includes(x.documentazione) ? x.documentazione : "mancante";

  const voce = el("div", { class: "voce-ripetibile voce-farmaco", "data-n": n },
    el("div", { class: "testa-voce" },
      el("span", { class: "titolo-voce" }, "Farmaco"),
      el("button", { type: "button", class: "tasto-togli", onclick: () => { voce.remove(); numeraFarmaci(); } }, "Togli")
    ),
    campoTesto("nome", "Nome del farmaco"),
    gruppoScelte("Documentazione medica", `farmaco${n}-documentazione`, [
      ["completa", "Completa", "stato-nessuna"],
      ["incompleta", "Incompleta", "stato-si pericolo"],
      ["mancante", "Mancante", "stato-si pericolo"]
    ], documentazione),
    gruppoScelte("Salvavita", `farmaco${n}-salvavita`, [
      ["si", "Sì", "stato-si pericolo"],
      ["no", "No", "neutra"]
    ], x.salvavita ? "si" : "no"),
    campoTesto("dose", "Dose"),
    campoTesto("via", "Via", { list: "vie-farmaco", placeholder: "Es. bocca, inalatore" }),
    el("div", { class: "campo" },
      el("span", null, "Orari"),
      orari,
      el("button", { type: "button", class: "tasto-aggiungi-orario", onclick: () => {
        const riga = rigaOrario("");
        orari.append(riga);
        riga.querySelector("input").focus();
      } }, "+ Aggiungi orario"),
      el("p", { class: "nota-piccola" }, "Senza orari: solo al bisogno.")
    ),
    el("div", { class: "periodo" }, campoData("dal", "Dal"), campoData("al", "Al")),
    el("p", { class: "nota-piccola nota-periodo" }, "Senza date: tutto l'anno."),
    campoTesto("conservazione", "Conservazione"),
    areaTesto("allarme", "Segnali di allarme e cosa fare"),
    gruppoScelte("Auto-somministrazione", `farmaco${n}-auto`, [
      ["si", "Sì", "neutra"],
      ["no", "No", "neutra"]
    ], x.autoSomministrazione ? "si" : "no"),
    campoTesto("capo", "Capo incaricato"),
    campoTesto("sostituto", "Sostituto")
  );
  contenitoreFarmaci.append(voce);
  numeraFarmaci();
  return voce;
}

function numeraFarmaci() {
  const voci = contenitoreFarmaci.querySelectorAll(".voce-farmaco");
  voci.forEach((v, i) => {
    v.querySelector(".titolo-voce").textContent = voci.length > 1 ? `Farmaco ${i + 1}` : "Farmaco";
  });
}

// Legge i farmaci del modulo: [{ voce, farmaco }]. I farmaci lasciati del tutto vuoti non contano.
function leggiFarmaci() {
  return [...contenitoreFarmaci.querySelectorAll(".voce-farmaco")].map(v => {
    const testo = campo => v.querySelector(`[data-campo="${campo}"]`).value.trim();
    const scelta = nome => {
      const input = v.querySelector(`input[name="farmaco${v.dataset.n}-${nome}"]:checked`);
      return input ? input.value : "";
    };
    const orari = [...new Set([...v.querySelectorAll("[data-orario]")].map(i => i.value).filter(Boolean))].sort();
    return {
      voce: v,
      farmaco: {
        nome: testo("nome"),
        documentazione: scelta("documentazione") || "mancante",
        salvavita: scelta("salvavita") === "si",
        dose: testo("dose"),
        via: testo("via"),
        orari,
        dal: testo("dal"),
        al: testo("al"),
        conservazione: testo("conservazione"),
        allarme: testo("allarme"),
        autoSomministrazione: scelta("auto") === "si",
        capo: testo("capo"),
        sostituto: testo("sostituto")
      }
    };
  }).filter(({ farmaco: f }) =>
    f.nome || f.dose || f.via || f.orari.length || f.dal || f.al || f.conservazione || f.allarme || f.capo || f.sostituto);
}

// Mostra o nasconde i dettagli in base alle scelte (Sì / Autorizzati).
function aggiornaDettagli() {
  const v = nome => modulo.elements[nome].value;
  document.getElementById("dettagli-allergie").hidden = v("allergie-stato") !== "si";
  document.getElementById("dettagli-intolleranze").hidden = v("intolleranze-stato") !== "si";
  document.getElementById("dettagli-patologie").hidden = v("patologie-stato") !== "si";
  document.getElementById("dettagli-dabanco").hidden = v("dabanco-stato") !== "autorizzati";
  document.getElementById("dettagli-farmaci").hidden = v("farmaci-stato") !== "si";
  // Con "Sì" o "Autorizzati" c'è sempre almeno una voce da compilare.
  if (v("farmaci-stato") === "si" && !contenitoreFarmaci.children.length) aggiungiFarmaco();
  if (v("allergie-stato") === "si" && !CAMPI_RIPETIBILI.allergie.contenitore.children.length) aggiungiVoce("allergie");
  if (v("dabanco-stato") === "autorizzati" && !CAMPI_RIPETIBILI.dabanco.contenitore.children.length) aggiungiVoce("dabanco");
}

function mostraFotoModulo() {
  const nome = modulo.elements.nome.value.trim(), cognome = modulo.elements.cognome.value.trim();
  anteprimaFoto.classList.toggle("con-foto", Boolean(fotoModulo));
  anteprimaFoto.replaceChildren(fotoModulo
    ? el("img", { src: fotoModulo, alt: "" })
    : el("span", null, iniziali({ nome, cognome }) || "+"));
  tastoTogliFoto.hidden = !fotoModulo;
}

function riempiModulo(b) {
  const esistente = !!(b && b.scheda);
  moduloPer = esistente ? b.scheda : "nuovo";
  modulo.reset();
  erroreModulo.hidden = true;
  erroreFoto.hidden = true;
  bannerCarica.hidden = true;
  nascondiFotoControllo();
  modulo.querySelectorAll(".da-controllare").forEach(n => n.classList.remove("da-controllare"));
  titoloModulo.textContent = esistente ? "Modifica" : "Aggiungi bambino";
  tastoElimina.hidden = !esistente;
  for (const def of Object.values(CAMPI_RIPETIBILI)) def.contenitore.replaceChildren();
  contenitoreFarmaci.replaceChildren();

  const dati = b || { gruppo: gruppoAttivo };
  modulo.elements.nome.value = dati.nome || "";
  modulo.elements.cognome.value = dati.cognome || "";
  modulo.elements.gruppo.value = dati.gruppo || "";
  // La scelta "Extra" compare solo per chi è già in Extra.
  sceltaExtra.hidden = !dati.extra;
  modulo.elements.anno.value = dati.extra ? "extra" : dati.anno ? String(dati.anno) : "";
  modulo.elements.mamma.value = dati.mamma || "";
  modulo.elements.papa.value = dati.papa || "";

  const stato = (d, ammessi) => (d && ammessi.includes(d.stato) ? d.stato : "non_compilato");
  const STATI = ["si", "nessuna", "non_compilato"];
  modulo.elements["allergie-stato"].value = stato(dati.allergie, STATI);
  modulo.elements["intolleranze-stato"].value = stato(dati.intolleranze, STATI);
  modulo.elements["patologie-stato"].value = stato(dati.patologie, STATI);
  modulo.elements["dabanco-stato"].value = stato(dati.daBanco, ["autorizzati", "non_autorizzati", "non_compilato"]);
  modulo.elements["intolleranze-testo"].value = (dati.intolleranze && dati.intolleranze.testo) || "";
  modulo.elements["patologie-testo"].value = (dati.patologie && dati.patologie.testo) || "";
  ((dati.allergie && dati.allergie.elenco) || []).forEach(x => aggiungiVoce("allergie", x));
  ((dati.daBanco && dati.daBanco.elenco) || []).forEach(x => aggiungiVoce("dabanco", x));
  modulo.elements["farmaci-stato"].value = stato(dati.farmaci, STATI);
  ((dati.farmaci && dati.farmaci.stato === "si" && dati.farmaci.elenco) || []).forEach(x => aggiungiFarmaco(x));

  fotoModulo = fotoValida(dati.foto) ? dati.foto : null;
  mostraFotoModulo();
  aggiornaDettagli();
  document.body.dataset.gruppo = modulo.elements.gruppo.value || gruppoAttivo;
  fotografiaIniziale = statoModulo();
}

// Una "fotografia" del modulo per capire se è cambiato qualcosa.
function statoModulo() {
  const valori = [...modulo.querySelectorAll("input:not([type=file]), textarea")]
    .map(c => (c.type === "radio" ? (c.checked ? c.value : "") : c.value));
  return JSON.stringify([valori, fotoModulo]);
}

function pulisciTelefono(numero) {
  return numero.trim().replace(/\s+/g, " ");
}

// Legge il modulo. Restituisce { bambino } oppure { errore, campo }.
function leggiModulo() {
  const e = modulo.elements;
  const testo = nome => e[nome].value.trim().replace(/[ \t]+/g, " ");
  const nome = testo("nome"), cognome = testo("cognome");
  const gruppo = e.gruppo.value;
  const restaExtra = e.anno.value === "extra";
  const anno = restaExtra ? 3 : Number(e.anno.value);
  const mamma = pulisciTelefono(e.mamma.value), papa = pulisciTelefono(e.papa.value);

  if (!nome) return { errore: "Manca il nome.", campo: e.nome };
  if (!cognome) return { errore: "Manca il cognome.", campo: e.cognome };
  if (!gruppo) return { errore: "Scegli il gruppo: Branco o Cerchio." };
  if (!anno) return { errore: "Scegli l'anno." };
  if (!/^[+\d ]*$/.test(mamma)) return { errore: "Il numero di Mamma può contenere solo cifre, spazi e +.", campo: e.mamma };
  if (!/^[+\d ]*$/.test(papa)) return { errore: "Il numero di Papà può contenere solo cifre, spazi e +.", campo: e.papa };

  const allergieStato = e["allergie-stato"].value;
  const allergie = leggiVoci("allergie");
  if (allergieStato === "si" && !allergie.some(a => a.cosa)) {
    return { errore: "Scrivi a cosa è allergico, oppure scegli «Nessuna» o «Non compilato»." };
  }
  if (allergie.some(a => !a.cosa) && allergieStato === "si") {
    return { errore: "Ogni allergia deve dire a cosa (campo «Allergia a»)." };
  }

  const blocco = (nomeStato, nomeTesto, titolo) => {
    const stato = e[nomeStato].value;
    const t = e[nomeTesto].value.trim();
    if (stato === "si" && !t) return { errore: `Scrivi quali sono le ${titolo}, oppure scegli «Nessuna» o «Non compilato».` };
    return stato === "si" ? { stato, testo: t } : { stato };
  };
  const intolleranze = blocco("intolleranze-stato", "intolleranze-testo", "intolleranze");
  if (intolleranze.errore) return intolleranze;
  const patologie = blocco("patologie-stato", "patologie-testo", "patologie");
  if (patologie.errore) return patologie;

  const daBancoStato = e["dabanco-stato"].value;
  const daBanco = leggiVoci("dabanco");
  if (daBancoStato === "autorizzati" && !daBanco.some(x => x.farmaco)) {
    return { errore: "Scrivi almeno un farmaco da banco autorizzato, oppure scegli un'altra risposta." };
  }
  if (daBancoStato === "autorizzati" && daBanco.some(x => !x.farmaco)) {
    return { errore: "Ogni farmaco da banco deve avere il nome (campo «Quale farmaco»)." };
  }

  const farmaciStato = e["farmaci-stato"].value;
  const farmaci = leggiFarmaci();
  if (farmaciStato === "si") {
    if (!farmaci.length) {
      return { errore: "Scrivi almeno un farmaco, oppure scegli «Nessuno» o «Non compilato»." };
    }
    const senzaNome = farmaci.find(x => !x.farmaco.nome);
    if (senzaNome) {
      return { errore: "Ogni farmaco deve avere il nome.", campo: senzaNome.voce.querySelector('[data-campo="nome"]') };
    }
    const dateAlContrario = farmaci.find(x => x.farmaco.dal && x.farmaco.al && x.farmaco.al < x.farmaco.dal);
    if (dateAlContrario) {
      return { errore: `${dateAlContrario.farmaco.nome}: la data «Al» viene prima di «Dal».`,
               campo: dateAlContrario.voce.querySelector('[data-campo="al"]') };
    }
  }

  return {
    bambino: {
      gruppo, anno, nome, cognome, mamma, papa,
      foto: fotoModulo || undefined,
      allergie: allergieStato === "si" ? { stato: "si", elenco: allergie } : { stato: allergieStato },
      intolleranze, patologie,
      farmaci: farmaciStato === "si" ? { stato: "si", elenco: farmaci.map(x => x.farmaco) } : { stato: farmaciStato },
      daBanco: daBancoStato === "autorizzati" ? { stato: "autorizzati", elenco: daBanco } : { stato: daBancoStato }
    },
    restaExtra
  };
}

function mostraErrore(testo, campo) {
  erroreModulo.textContent = testo;
  erroreModulo.hidden = false;
  if (campo) campo.focus();
}

modulo.addEventListener("input", () => { erroreModulo.hidden = true; });

modulo.addEventListener("change", evento => {
  if (/-stato$/.test(evento.target.name)) aggiornaDettagli();
  // Il colore della testata segue il gruppo scelto nel modulo.
  if (evento.target.name === "gruppo") document.body.dataset.gruppo = evento.target.value;
  if (evento.target.name === "nome" || evento.target.name === "cognome") mostraFotoModulo();
});

modulo.addEventListener("click", evento => {
  const tasto = evento.target.closest("[data-aggiungi]");
  if (!tasto) return;
  const voce = tasto.dataset.aggiungi === "farmaci" ? aggiungiFarmaco() : aggiungiVoce(tasto.dataset.aggiungi);
  voce.querySelector("input, textarea").focus();
});

modulo.addEventListener("submit", async evento => {
  evento.preventDefault();
  if (fotoInCorso) return mostraErrore("Aspetta: sto preparando la foto.");
  const letto = leggiModulo();
  if (letto.errore) return mostraErrore(letto.errore, letto.campo);

  const nuovo = moduloPer === "nuovo";
  const vecchio = nuovo ? null : trovaBambino(moduloPer);
  const bambino = nuovo
    ? { scheda: bambini.reduce((max, b) => Math.max(max, b.scheda), 0) + 1, ...letto.bambino }
    : { ...vecchio, ...letto.bambino, scheda: vecchio.scheda };
  if (!bambino.foto) delete bambino.foto;
  // Chi era in Extra resta in Extra, a meno che nel modulo si scelga un anno.
  if (!(letto.restaExtra && vecchio && vecchio.extra)) delete bambino.extra;
  const daCancellare = promemoriaCambiati(vecchio, bambino);

  const prima = bambini;
  bambini = nuovo ? [...bambini, bambino] : bambini.map(b => (b.scheda === bambino.scheda ? bambino : b));
  try {
    await salvaDati();
  } catch (e) {
    bambini = prima;
    return mostraErrore("Non sono riuscito a salvare. Riprova; se succede ancora, chiudi e riapri l'app.");
  }
  fotografiaIniziale = statoModulo();
  if (nuovo) {
    // Torno all'elenco sul gruppo del nuovo bambino, così lo vedo subito.
    gruppoAttivo = bambino.gruppo;
    try { localStorage.setItem("gruppo", bambino.gruppo); } catch (e) { /* non importa */ }
    tastiGruppo.forEach(t => t.setAttribute("aria-pressed", String(t.dataset.gruppo === bambino.gruppo)));
  }
  if (daCancellare.length) avvisaCalendario(bambino.nome, daCancellare);
  if (moduloInControllo !== null && codaModuli[moduloInControllo]) {
    const m = codaModuli[moduloInControllo];
    const k = chiaveNome(nomeModulo(m));
    if (nuovo && k) schedeCreateOra.set(k, [...(schedeCreateOra.get(k) || []), { scheda: bambino.scheda, tipo: m.dati.tipo }]);
    m.stato = "salvato";
    m.scelta = bambino.scheda;
    codaModuli.forEach(collegaModulo); // il C2 dello stesso bambino trova la scheda appena creata
    prossimoDopoRitorno = true;
  }
  indietro(); // dopo "Aggiungi" torna all'elenco, dopo "Modifica" torna alla scheda
});

// Annulla: se ci sono modifiche non salvate, chiede prima.
document.getElementById("tasto-annulla").addEventListener("click", () => {
  if (moduloInControllo !== null) {
    if (!confirm("Interrompere il controllo dei moduli? Questo modulo non viene salvato.")) return;
    indietro();
    return;
  }
  if (statoModulo() !== fotografiaIniziale &&
      !confirm("Ci sono modifiche non salvate. Vuoi uscire senza salvarle?")) return;
  indietro();
});

// Elimina bambino: conferma con il nome.
tastoElimina.addEventListener("click", async () => {
  const b = trovaBambino(moduloPer);
  if (!b) return;
  if (!confirm(`Eliminare la scheda di ${b.nome} ${b.cognome}?\n\nNon si potrà recuperare.`)) return;
  const prima = bambini;
  bambini = bambini.filter(x => x.scheda !== b.scheda);
  try {
    await salvaDati();
  } catch (e) {
    bambini = prima;
    return mostraErrore("Non sono riuscito a eliminare. Riprova.");
  }
  fotografiaIniziale = statoModulo();
  vaiAllElenco();
  if (((b.farmaci && b.farmaci.elenco) || []).some(f => f.calendario)) avvisaCalendario(b.nome);
});

document.getElementById("tasto-passaggi").addEventListener("click", faiUscitaPassaggi);
document.getElementById("tasto-cancella-tutto").addEventListener("click", cancellaTuttoDalTelefono);

document.getElementById("tasto-modifica").addEventListener("click", () => {
  const m = location.hash.match(/^#scheda-(\d+)$/);
  if (m) apriPagina(`modifica-${m[1]}`);
});

// ---------- Backup e dati ----------
// Il backup è cifrato con una password scelta adesso; l'app si apre sempre senza password.

const moduloBackup = document.getElementById("modulo-backup");
const moduloRipristino = document.getElementById("modulo-ripristino");
const esitoBackup = document.getElementById("esito-backup");
const esitoRipristino = document.getElementById("esito-ripristino");
const zonaSalvaBackup = document.getElementById("salva-backup");
let fileBackupPronto = null; // il file cifrato, in attesa del tocco su "Salva il file del backup"

function scriviEsito(elemento, testo, errore) {
  elemento.textContent = testo || "";
  elemento.classList.toggle("errore", Boolean(errore));
}

function preparaPaginaDati() {
  moduloBackup.reset();
  moduloRipristino.reset();
  scriviEsito(esitoBackup, "");
  scriviEsito(esitoRipristino, "");
  fileBackupPronto = null;
  zonaSalvaBackup.hidden = true;
}

moduloBackup.addEventListener("input", () => { if (esitoBackup.classList.contains("errore")) scriviEsito(esitoBackup, ""); });
moduloRipristino.addEventListener("input", () => { if (esitoRipristino.classList.contains("errore")) scriviEsito(esitoRipristino, ""); });

moduloBackup.addEventListener("submit", async evento => {
  evento.preventDefault();
  const password = moduloBackup.elements.password.value;
  const ripeti = moduloBackup.elements.ripeti.value;
  if (password.length < 8) return scriviEsito(esitoBackup, "La password deve avere almeno 8 caratteri.", true);
  if (password !== ripeti) return scriviEsito(esitoBackup, "Le due password non sono uguali.", true);
  if (!bambini.length) return scriviEsito(esitoBackup, "Non ci sono schede da salvare.", true);
  const tasto = moduloBackup.querySelector("button[type=submit]");
  tasto.disabled = true;
  scriviEsito(esitoBackup, "Preparo il backup…");
  try {
    const testo = await Archivio.creaBackup({ bambini }, password);
    fileBackupPronto = new File([testo], `backup-schede-${oggiISO()}.json`, { type: "application/json" });
    moduloBackup.elements.password.value = "";
    moduloBackup.elements.ripeti.value = "";
    scriviEsito(esitoBackup, `Backup pronto (${bambini.length} bambini). Ora salvalo sul telefono.`);
    zonaSalvaBackup.hidden = false;
  } catch (e) {
    scriviEsito(esitoBackup, "Non sono riuscito a creare il backup. Riprova.", true);
  } finally {
    tasto.disabled = false;
  }
});

// Il file si salva con il foglio di condivisione dell'iPhone ("Salva su File");
// se non c'è, si scarica.
document.getElementById("tasto-salva-backup").addEventListener("click", async () => {
  if (!fileBackupPronto) return;
  const file = fileBackupPronto;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e && e.name === "AbortError") return scriviEsito(esitoBackup, "Salvataggio annullato: tocca di nuovo «Salva il file del backup».", true);
      return scriviEsito(esitoBackup, "Non sono riuscito ad aprire la condivisione. Riprova.", true);
    }
  } else {
    const indirizzo = URL.createObjectURL(file);
    const link = el("a", { href: indirizzo, download: file.name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(indirizzo), 60 * 1000);
  }
  fileBackupPronto = null;
  zonaSalvaBackup.hidden = true;
  scriviEsito(esitoBackup, "Backup salvato. Ricordati la password: senza, il file non si apre.");
});

// Ricostruisce una scheda arrivata da un backup prendendo SOLO i campi previsti, ognuno del tipo giusto.
// Restituisce null se la scheda non è valida (allora si rifiuta tutto il file).
function normalizzaScheda(b) {
  if (!b || typeof b !== "object" || !Number.isSafeInteger(b.scheda) || b.scheda < 1) return null;
  if (!["branco", "cerchio"].includes(b.gruppo) || ![1, 2, 3].includes(b.anno)) return null;
  const nome = testoSicuro(b.nome, 100).trim(), cognome = testoSicuro(b.cognome, 100).trim();
  if (!nome || !cognome) return null;
  const telefono = v => testoSicuro(v, 40).replace(/[^+\d ]/g, "").trim();
  const STATI = ["si", "nessuna", "non_compilato"];
  const stato = (d, ammessi) => (d && typeof d === "object" && ammessi.includes(d.stato) ? d.stato : "non_compilato");
  const elenco = d => (d && Array.isArray(d.elenco) ? d.elenco.filter(x => x && typeof x === "object").slice(0, 50) : []);
  const testi = (x, campi) => Object.fromEntries(campi.map(c => [c, testoSicuro(x[c])]));
  const conTesto = d => {
    const st = stato(d, STATI);
    return st === "si" ? { stato: st, testo: testoSicuro(d.testo) } : { stato: st };
  };

  const scheda = { scheda: b.scheda, gruppo: b.gruppo, anno: b.anno, nome, cognome, mamma: telefono(b.mamma), papa: telefono(b.papa) };
  if (fotoValida(b.foto)) scheda.foto = b.foto;
  if (b.anno === 3 && dataSicura(b.extra)) scheda.extra = b.extra;

  const statoAllergie = stato(b.allergie, STATI);
  scheda.allergie = statoAllergie === "si"
    ? { stato: "si", elenco: elenco(b.allergie).map(x => testi(x, ["cosa", "sintomi", "cosaFare"])) }
    : { stato: statoAllergie };
  scheda.intolleranze = conTesto(b.intolleranze);
  scheda.patologie = conTesto(b.patologie);

  const statoFarmaci = stato(b.farmaci, STATI);
  scheda.farmaci = statoFarmaci === "si"
    ? { stato: "si", elenco: elenco(b.farmaci).map(x => {
        const f = {
          ...testi(x, ["nome", "dose", "via", "conservazione", "allarme", "capo", "sostituto"]),
          documentazione: ["completa", "incompleta"].includes(x.documentazione) ? x.documentazione : "mancante",
          salvavita: x.salvavita === true,
          autoSomministrazione: x.autoSomministrazione === true,
          orari: orariValidi(x),
          dal: dataSicura(x.dal),
          al: dataSicura(x.al)
        };
        if (x.calendario && typeof x.calendario === "object") {
          f.calendario = { orari: orariValidi(x.calendario), dal: dataSicura(x.calendario.dal), al: dataSicura(x.calendario.al) };
        }
        return f;
      }) }
    : { stato: statoFarmaci };

  const statoBanco = stato(b.daBanco, ["autorizzati", "non_autorizzati", "non_compilato"]);
  scheda.daBanco = statoBanco === "autorizzati"
    ? { stato: statoBanco, elenco: elenco(b.daBanco).map(x => testi(x, ["farmaco", "perCosa", "dose", "controindicazioni"])) }
    : { stato: statoBanco };
  return scheda;
}

// Tutte le schede del backup ripulite, oppure null se anche una sola non va (o i numeri di scheda si ripetono).
function normalizzaBackup(elenco) {
  const schede = elenco.map(normalizzaScheda);
  if (schede.some(x => !x)) return null;
  if (new Set(schede.map(x => x.scheda)).size !== schede.length) return null;
  return schede;
}

moduloRipristino.addEventListener("submit", async evento => {
  evento.preventDefault();
  const file = moduloRipristino.elements.file.files && moduloRipristino.elements.file.files[0];
  const password = moduloRipristino.elements.password.value;
  if (!file) return scriviEsito(esitoRipristino, "Scegli il file del backup.", true);
  if (!password) return scriviEsito(esitoRipristino, "Scrivi la password del backup.", true);
  const tasto = moduloRipristino.querySelector("button[type=submit]");
  tasto.disabled = true;
  scriviEsito(esitoRipristino, "Apro il backup…");
  let risultato;
  try {
    risultato = file.size > 50 * 1024 * 1024 ? { errore: "file" } : await Archivio.apriBackup(await file.text(), password);
  } catch (e) {
    risultato = { errore: "file" };
  } finally {
    tasto.disabled = false;
  }
  if (risultato.errore === "password") return scriviEsito(esitoRipristino, "Password sbagliata.", true);
  const schede = risultato.errore ? null : normalizzaBackup(risultato.bambini);
  if (!schede) {
    return scriviEsito(esitoRipristino, "Questo file non è un backup di questa app.", true);
  }
  scriviEsito(esitoRipristino, "");
  const quando = /^\d{4}-\d{2}-\d{2}/.test(risultato.creato) ? formattaData(risultato.creato.slice(0, 10)) : "data sconosciuta";
  if (!confirm(`Backup del ${quando} con ${risultato.bambini.length} bambini.\n\n` +
      `Sostituisce tutte le schede di adesso (${bambini.length}). Continuare?`)) return;
  const prima = bambini;
  bambini = schede;
  try {
    await salvaDati();
  } catch (e) {
    bambini = prima;
    return scriviEsito(esitoRipristino, "Non sono riuscito a salvare le schede del backup. Riprova.", true);
  }
  if (!modoProva) Archivio.persisti();
  moduloRipristino.reset();
  alert(`Backup ripristinato: ${bambini.length} bambini.`);
  vaiAllElenco();
});

// ---------- Foto: ritagliata quadrata e rimpicciolita, resta solo sul telefono ----------

const erroreFoto = document.getElementById("errore-foto");

const ATTESA_FOTO = 10000; // massimo 10 secondi per ogni modo di aprire la foto

function conTempoMassimo(promessa, ms) {
  let timer;
  return Promise.race([
    promessa,
    new Promise((_, ko) => { timer = setTimeout(() => ko(new Error("troppo tempo")), ms); })
  ]).finally(() => clearTimeout(timer));
}

function caricaImg(indirizzo, chiudi) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => ok({ sorgente: img, larghezza: img.naturalWidth, altezza: img.naturalHeight, chiudi });
    img.onerror = () => ko(new Error("immagine non leggibile"));
    img.src = indirizzo;
  });
}

// Tre modi per aprire la foto: se uno si blocca o sbaglia, si prova il successivo.
const MODI_FOTO = [
  { nome: "1", prova: async file => {
      if (!window.createImageBitmap) throw new Error("non disponibile");
      const bmp = await createImageBitmap(file);
      return { sorgente: bmp, larghezza: bmp.width, altezza: bmp.height, chiudi: () => bmp.close() };
    } },
  { nome: "2", prova: async file => {
      const indirizzo = URL.createObjectURL(file);
      try { return await caricaImg(indirizzo, () => URL.revokeObjectURL(indirizzo)); }
      catch (e) { URL.revokeObjectURL(indirizzo); throw e; }
    } },
  { nome: "3", prova: async file => {
      const indirizzo = await new Promise((ok, ko) => {
        const lettore = new FileReader();
        lettore.onload = () => ok(lettore.result);
        lettore.onerror = () => ko(lettore.error || new Error("lettura non riuscita"));
        lettore.readAsDataURL(file);
      });
      return caricaImg(indirizzo, () => {});
    } }
];

async function apriImmagine(file, avanzamento) {
  const problemi = [];
  for (const modo of MODI_FOTO) {
    avanzamento(modo.nome);
    try {
      const immagine = await conTempoMassimo(modo.prova(file), ATTESA_FOTO);
      if (immagine.larghezza && immagine.altezza) return immagine;
      immagine.chiudi();
      problemi.push(`${modo.nome}: immagine vuota`);
    } catch (e) {
      problemi.push(`${modo.nome}: ${(e && e.message) || (e && e.name) || "errore"}`);
    }
  }
  throw new Error(problemi.join("; "));
}

async function preparaFoto(file, avanzamento) {
  const immagine = await apriImmagine(file, avanzamento);
  try {
    const { larghezza, altezza } = immagine;
    if (!larghezza || !altezza) throw new Error("immagine vuota");
    const lato = Math.min(larghezza, altezza);
    const tela = document.createElement("canvas");
    tela.width = tela.height = LATO_FOTO;
    const disegno = tela.getContext("2d");
    disegno.imageSmoothingQuality = "high";
    disegno.drawImage(immagine.sorgente, (larghezza - lato) / 2, (altezza - lato) / 2, lato, lato,
      0, 0, LATO_FOTO, LATO_FOTO);
    const risultato = tela.toDataURL("image/jpeg", 0.8);
    if (!fotoValida(risultato)) throw new Error("tela non disegnata");
    return risultato;
  } finally {
    immagine.chiudi();
  }
}

fileFoto.addEventListener("change", async () => {
  const file = fileFoto.files && fileFoto.files[0];
  if (!file) return;
  fotoInCorso = true;
  erroreFoto.hidden = true;
  anteprimaFoto.classList.add("in-corso");
  const scritta = el("span", { class: "preparo" }, "Preparo la foto…");
  anteprimaFoto.replaceChildren(scritta);
  const avanzamento = modo => {
    scritta.textContent = modo === "1" ? "Preparo la foto…" : `Preparo la foto… (tentativo ${modo} di 3)`;
  };
  try {
    fotoModulo = await preparaFoto(file, avanzamento);
    erroreModulo.hidden = true;
  } catch (e) {
    erroreFoto.textContent = `Non riesco a leggere questa foto. Prova con un'altra. ` +
      `(dettaglio: ${(e && e.message) || (e && e.name) || "errore"} – ` +
      `${file.type || "tipo sconosciuto"}, ${Math.round(file.size / 1024)} KB)`;
    erroreFoto.hidden = false;
  } finally {
    fileFoto.value = ""; // solo ora: così si può scegliere di nuovo la stessa foto
    fotoInCorso = false;
    anteprimaFoto.classList.remove("in-corso");
    mostraFotoModulo();
  }
});

tastoTogliFoto.addEventListener("click", () => {
  fotoModulo = null;
  erroreFoto.hidden = true;
  mostraFotoModulo();
});

// ---------- Schermata PIN: solo per il passaggio una tantum dalla versione con il PIN ----------

const pin = {
  titolo: document.getElementById("pin-titolo"),
  sottotitolo: document.getElementById("pin-sottotitolo"),
  pallini: document.getElementById("pin-pallini"),
  messaggio: document.getElementById("pin-messaggio"),
  tastierino: document.getElementById("tastierino"),
  secondario: document.getElementById("pin-secondario"),
  cifre: "",
  risolvi: null,
  azioneSecondaria: null
};

function aggiornaPallini() {
  [...pin.pallini.children].forEach((p, i) => p.classList.toggle("pieno", i < pin.cifre.length));
}

function messaggioPin(testo, errore) {
  pin.messaggio.textContent = testo || "";
  pin.messaggio.classList.toggle("errore", Boolean(errore));
  if (errore) {
    pin.pallini.classList.remove("trema");
    void pin.pallini.offsetWidth; // fa ripartire l'animazione
    pin.pallini.classList.add("trema");
  }
}

function tastierinoAttivo(attivo) {
  pin.tastierino.querySelectorAll("button").forEach(t => { t.disabled = !attivo; });
}

function chiediPin({ titolo, sottotitolo = "", secondario = null }) {
  pin.titolo.textContent = titolo;
  pin.sottotitolo.textContent = sottotitolo;
  pin.cifre = "";
  aggiornaPallini();
  pin.secondario.hidden = !secondario;
  pin.secondario.textContent = secondario ? secondario.testo : "";
  pin.azioneSecondaria = secondario ? secondario.azione : null;
  tastierinoAttivo(true);
  mostraVista("pin");
  return new Promise(risolvi => { pin.risolvi = risolvi; });
}

function premiCifra(cifra) {
  if (!pin.risolvi || pin.cifre.length >= LUNGHEZZA_PIN) return;
  pin.cifre += cifra;
  aggiornaPallini();
  if (pin.cifre.length === LUNGHEZZA_PIN) {
    const fatto = pin.risolvi, valore = pin.cifre;
    pin.risolvi = null;
    tastierinoAttivo(false);
    setTimeout(() => fatto(valore), 120); // si vede l'ultimo pallino pieno
  }
}

function cancellaCifra() {
  if (!pin.risolvi) return;
  pin.cifre = pin.cifre.slice(0, -1);
  aggiornaPallini();
}

pin.tastierino.addEventListener("click", evento => {
  const tasto = evento.target.closest("button");
  if (!tasto || tasto.disabled) return;
  if (tasto.dataset.cifra !== undefined) premiCifra(tasto.dataset.cifra);
  else if (tasto.hasAttribute("data-cancella")) cancellaCifra();
});

document.addEventListener("keydown", evento => {
  if (viste.pin.hidden) return;
  if (/^[0-9]$/.test(evento.key)) premiCifra(evento.key);
  else if (evento.key === "Backspace") cancellaCifra();
});

pin.secondario.addEventListener("click", async () => {
  if (pin.azioneSecondaria) await pin.azioneSecondaria();
});

async function flussoPassaggio() {
  let avviso = "";
  for (;;) {
    messaggioPin(avviso, Boolean(avviso));
    const codice = await chiediPin({
      titolo: "Inserisci il PIN per l'ultima volta",
      sottotitolo: "Da ora l'app si aprirà senza PIN. Sposto i tuoi dati nel nuovo formato.",
      secondario: { testo: "Ho dimenticato il PIN", azione: chiediDiCancellare }
    });
    tastierinoAttivo(false);
    messaggioPin("Sposto i dati…", false);
    let dati;
    try {
      dati = await Archivio.recuperaConPin(codice);
    } catch (e) {
      avviso = "Qualcosa non ha funzionato. Riprova; se succede ancora, chiudi e riapri l'app.";
      continue;
    }
    if (!dati) { avviso = "PIN sbagliato."; continue; }
    await Archivio.completaPassaggio(dati);
    messaggioPin("", false);
    entra(dati);
    return;
  }
}

// "Ho dimenticato il PIN": doppia conferma, poi si cancella tutto e si riparte vuoti.
async function chiediDiCancellare() {
  const primo = confirm(
    "Senza il PIN i vecchi dati non si possono recuperare.\n\n" +
    "Vuoi cancellarli e ripartire con l'app vuota?");
  if (!primo) return;
  const secondo = confirm("Sei sicuro? Tutte le schede salvate verranno cancellate per sempre.");
  if (!secondo) return;
  await Archivio.cancellaTutto();
  location.reload();
}

// ---------- Dentro l'app ----------

function entra(dati) {
  bambini = dati && Array.isArray(dati.bambini) ? dati.bambini : [];
  ultimoScalo = (dati && dataSicura(dati.ultimoScalo)) || "";
  appAperta = true;
  scegliGruppo(gruppoAttivo);
  aggiornaVista();
  pulisciExtraScaduti();
}

// ---------- Privacy: nell'elenco delle app aperte dell'iPhone non si vedono i dati ----------

function scopri() {
  document.body.classList.remove("coperto");
}
document.addEventListener("visibilitychange", () => {
  if (modoProva) return;
  if (document.hidden) document.body.classList.add("coperto");
  else scopri();
});
// Sicurezza in più: lo schermo non deve MAI restare coperto quando lo stai usando.
["pageshow", "focus"].forEach(tipo => window.addEventListener(tipo, scopri));
["pointerdown", "touchstart"].forEach(tipo => document.addEventListener(tipo, scopri, { passive: true, capture: true }));

// ---------- Tasti ----------

document.querySelectorAll("[data-indietro]").forEach(t => t.addEventListener("click", indietro));
tastiGruppo.forEach(t => t.addEventListener("click", () => scegliGruppo(t.dataset.gruppo)));
campoCerca.addEventListener("input", mostraElenco);
window.addEventListener("popstate", aggiornaVista);

// ---------- Avvio ----------

function copiaDatiProva() {
  return Array.isArray(window.DATI_PROVA) ? JSON.parse(JSON.stringify(window.DATI_PROVA)) : [];
}

async function avvia() {
  // Si parte sempre dall'elenco (mai da una scheda aperta l'ultima volta).
  history.replaceState(null, "", location.pathname + location.search);
  document.body.dataset.gruppo = gruppoAttivo;
  cancellaPromemoriaTemporaneo(); // un vecchio file del promemoria, se c'è, non serve più

  if (modoProva) {
    document.getElementById("striscia-prova").hidden = false;
    document.body.classList.add("prova");
    entra({ bambini: copiaDatiProva() });
    return;
  }
  if (!window.indexedDB) {
    mostraVista("pin");
    pin.titolo.textContent = "Questo browser non può salvare i dati";
    tastierinoAttivo(false);
    return;
  }

  const dati = await Archivio.carica();
  if (dati) { entra(dati); return; }
  if (await Archivio.vecchiDatiCifrati()) { flussoPassaggio(); return; }

  // Primo avvio. Solo sul PC di casa (prove) parto dai bambini inventati.
  const iniziali = inLocale ? copiaDatiProva() : [];
  await Archivio.salva({ bambini: iniziali });
  Archivio.persisti();
  entra({ bambini: iniziali });
}

if (inLocale) {
  // Solo sul PC di casa: carico i dati inventati (la cartella prova/ non va online).
  const script = document.createElement("script");
  script.src = "prova/dati-prova.js";
  script.onload = script.onerror = avvia;
  document.head.append(script);
} else {
  avvia();
}

// Funzionamento offline: solo online in HTTPS (sul PC di casa no, per vedere subito le modifiche).
if ("serviceWorker" in navigator && window.isSecureContext && !inLocale) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* senza offline l'app funziona lo stesso */ });
  // Il lettore si scarica da solo, con calma: così è già pronto quando servirà, anche senza internet.
  setTimeout(() => { if (navigator.onLine) scaricaLettore().catch(() => { /* si riprova quando serve */ }); }, 4000);
}
