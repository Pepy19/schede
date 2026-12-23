// Schede Mediche – Tappa 1b: Branco/Cerchio, elenco per anno, Cerca, scheda (sola lettura).
// Nessuna libreria. I testi vengono sempre inseriti come testo (mai come HTML).
"use strict";

// L'elenco dei bambini. Online è vuoto; sul PC di casa si riempie con i dati inventati.
let bambini = [];

// L'app gira sul PC di casa (prove) e non su GitHub?
const inLocale = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(location.hostname);

const ANNI = [
  { numero: 3, titolo: "Terzo anno" },
  { numero: 2, titolo: "Secondo anno" },
  { numero: 1, titolo: "Primo anno" }
];
const NOME_ANNO = { 1: "Primo anno", 2: "Secondo anno", 3: "Terzo anno" };
const NOME_GRUPPO = { branco: "Branco", cerchio: "Cerchio" };

// Quali sezioni sono aperte, per ogni gruppo (all'inizio tutte).
const sezioniAperte = {
  branco: { 1: true, 2: true, 3: true },
  cerchio: { 1: true, 2: true, 3: true }
};

const vistaElenco = document.getElementById("vista-elenco");
const vistaScheda = document.getElementById("vista-scheda");
const contenitoreElenco = document.getElementById("elenco");
const contenitoreScheda = document.getElementById("scheda");
const campoCerca = document.getElementById("campo-cerca");
const tastiGruppo = document.querySelectorAll(".scelta-gruppo button");
let scorrimentoElenco = null; // null = nessuna scheda aperta dall'elenco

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

function formattaData(iso) {
  if (!iso) return "";
  const [anno, mese, giorno] = iso.split("-");
  return `${giorno}/${mese}/${anno}`;
}

function iniziali(b) {
  return ((b.nome || "").charAt(0) + (b.cognome || "").charAt(0)).toUpperCase();
}

function etichettaAnno(b) {
  return el("span", { class: `etichetta-anno anno-${b.anno}` }, NOME_ANNO[b.anno]);
}
function etichettaGruppo(b) {
  return el("span", { class: `etichetta-gruppo ${b.gruppo}` }, NOME_GRUPPO[b.gruppo]);
}

// ---------- Schermata principale ----------

function rigaBambino(b, conDettagli) {
  return el("li", null,
    el("button", { class: "riga", type: "button", onclick: () => apriScheda(b.scheda) },
      el("span", { class: "nome" }, el("span", { class: "cognome" }, b.cognome), " ", b.nome),
      haAllergie(b) ? el("span", { class: "segno-allergie" }, "⚠ Allergie") : null,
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
      "Nessun bambino ancora. Potrai aggiungerli più avanti."));
  }
  const aperte = sezioniAperte[gruppoAttivo];
  for (const anno of ANNI) {
    const delAnno = bambini
      .filter(b => b.gruppo === gruppoAttivo && b.anno === anno.numero)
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
    a.elenco.map(x => el("div", { class: "allergia" },
      el("p", { class: "cosa" }, x.cosa),
      voce("Sintomi", x.sintomi),
      voce("Cosa fare", x.cosaFare)
    ))
  );
}

function bloccoTesto(titolo, dato) {
  const d = dato || { stato: "non_compilato" };
  return el("section", { class: "blocco" },
    el("h2", null, titolo),
    d.stato === "si" ? el("p", null, d.testo) : testoStato(d.stato)
  );
}

function bloccoFarmaci(b) {
  const f = b.farmaci || { stato: "non_compilato" };
  if (f.stato !== "si") {
    return el("section", { class: "blocco" }, el("h2", null, "Farmaci"), testoStato(f.stato, "Nessun farmaco"));
  }
  return el("section", { class: "blocco" },
    el("h2", null, "Farmaci"),
    f.elenco.map(x => el("div", { class: "farmaco" },
      el("p", { class: "nome-farmaco" }, x.nome),
      x.documentazione !== "completa"
        ? el("div", { class: "avviso-rosso", role: "alert" },
            el("strong", null, "⛔ Non somministrare"),
            `Documentazione medica ${x.documentazione === "mancante" ? "mancante" : "incompleta"}. Promemoria disattivato.`)
        : null,
      el("div", { class: "voce" }, el("span", { class: "etichetta" }, "Salvavita"), siNo(x.salvavita, "salvavita-si")),
      voce("Dose", x.dose),
      voce("Via", x.via),
      voce("Orari", x.orari && x.orari.length ? x.orari.join(", ") : "Solo al bisogno"),
      voce("Periodo", x.dal || x.al ? `dal ${formattaData(x.dal)} al ${formattaData(x.al)}` : ""),
      voce("Conservazione", x.conservazione),
      voce("Segnali di allarme e cosa fare", x.allarme),
      el("div", { class: "voce" }, el("span", { class: "etichetta" }, "Auto-somministrazione"), siNo(x.autoSomministrazione)),
      voce("Capo incaricato", x.capo),
      voce("Sostituto", x.sostituto)
    ))
  );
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
    d.elenco.map(x => el("div", { class: "farmaco" },
      el("h3", null, x.farmaco),
      voce("Per cosa", x.perCosa),
      voce("Dose", x.dose),
      voce("Controindicazioni", x.controindicazioni)
    ))
  );
}

function mostraScheda(numero) {
  const b = bambini.find(x => x.scheda === numero);
  if (!b) { location.hash = ""; return; }

  // La scheda prende i colori del gruppo del bambino (utile se arrivi dalla ricerca).
  document.body.dataset.gruppo = b.gruppo;

  contenitoreScheda.replaceChildren(
    el("h1", { class: "nome-grande" }, `${b.nome} ${b.cognome}`),
    el("div", { class: "contatti" },
      // Riquadro foto: per ora le iniziali. La foto dalla galleria arriva con PIN e cifratura.
      el("div", { class: "foto", role: "img", "aria-label": `Foto di ${b.nome}: non ancora inserita` }, iniziali(b)),
      el("div", { class: "tasti-tel" },
        tastoTelefono("Mamma", b.mamma),
        tastoTelefono("Papà", b.papa)
      )
    ),
    bloccoAllergie(b),
    bloccoTesto("Intolleranze ed esigenze alimentari", b.intolleranze),
    bloccoTesto("Patologie da segnalare", b.patologie),
    bloccoFarmaci(b),
    bloccoDaBanco(b)
  );
}

// ---------- Navigazione (funziona anche lo scorrimento "indietro" di Safari) ----------

function apriScheda(numero) {
  scorrimentoElenco = window.scrollY;
  location.hash = `scheda-${numero}`;
}

function aggiornaVista() {
  const corrisponde = location.hash.match(/^#scheda-(\d+)$/);
  if (corrisponde) {
    mostraScheda(Number(corrisponde[1]));
    vistaElenco.hidden = true;
    vistaScheda.hidden = false;
    window.scrollTo(0, 0);
  } else {
    document.body.dataset.gruppo = gruppoAttivo;
    vistaScheda.hidden = true;
    vistaElenco.hidden = false;
    window.scrollTo(0, scorrimentoElenco || 0);
    scorrimentoElenco = null;
  }
}

document.getElementById("tasto-indietro").addEventListener("click", () => {
  // Se la scheda è stata aperta dall'elenco torno indietro, altrimenti vado all'elenco.
  if (scorrimentoElenco !== null) history.back();
  else location.hash = "";
});
tastiGruppo.forEach(t => t.addEventListener("click", () => scegliGruppo(t.dataset.gruppo)));
campoCerca.addEventListener("input", mostraElenco);
window.addEventListener("hashchange", aggiornaVista);

// ---------- Avvio ----------

function avvia() {
  bambini = Array.isArray(window.DATI_PROVA) ? window.DATI_PROVA : [];
  scegliGruppo(gruppoAttivo);
  aggiornaVista();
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
}
