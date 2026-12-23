// Schede Mediche – Tappa 3: PIN e dati cifrati sul telefono, aggiungi bambino (semplice).
// Nessuna libreria. I testi vengono sempre inseriti come testo (mai come HTML).
"use strict";

// L'elenco dei bambini: esiste in chiaro solo in memoria mentre l'app è sbloccata.
let bambini = [];

// L'app gira sul PC di casa (prove) e non su GitHub?
const inLocale = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)$/.test(location.hostname);

// Modalità prova: sul PC di casa via Wi-Fi (senza HTTPS) la cifratura non è disponibile,
// quindi si vedono i dati inventati senza PIN e senza salvare niente.
const modoProva = inLocale && !(window.isSecureContext && window.crypto && crypto.subtle);

const MINUTI_BLOCCO = 5;
const LUNGHEZZA_PIN = 6;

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

const viste = {
  pin: document.getElementById("vista-pin"),
  elenco: document.getElementById("vista-elenco"),
  scheda: document.getElementById("vista-scheda"),
  modulo: document.getElementById("vista-modulo"),
  impostazioni: document.getElementById("vista-impostazioni")
};
const contenitoreElenco = document.getElementById("elenco");
const contenitoreScheda = document.getElementById("scheda");
const campoCerca = document.getElementById("campo-cerca");
const tastiGruppo = document.querySelectorAll(".scelta-gruppo button");
let scorrimentoElenco = null; // null = nessuna pagina aperta dall'elenco
let appAperta = false;        // true = sbloccata (o modalità prova)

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
  return String(testo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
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
      "Nessun bambino ancora. Aggiungi il primo con il tasto qui sotto."));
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

  if (!modoProva) {
    contenitoreElenco.append(el("button", { type: "button", class: "tasto-aggiungi", onclick: () => apriPagina("aggiungi") },
      "+ Aggiungi bambino"));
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

// ---------- Navigazione tra le pagine (funziona anche lo scorrimento "indietro" di Safari) ----------
// Indirizzi: "" = elenco, "#scheda-N", "#aggiungi", "#impostazioni".

function apriPagina(nome) {
  scorrimentoElenco = window.scrollY;
  location.hash = nome;
}
function apriScheda(numero) {
  apriPagina(`scheda-${numero}`);
}
function tornaAllElenco() {
  // Se la pagina è stata aperta dall'elenco torno indietro, altrimenti vado all'elenco.
  if (scorrimentoElenco !== null) history.back();
  else location.hash = "";
}

function mostraVista(nome) {
  for (const [chiave, vista] of Object.entries(viste)) vista.hidden = chiave !== nome;
}

function aggiornaVista() {
  if (!appAperta) { mostraVista("pin"); return; }

  const hash = location.hash;
  const scheda = hash.match(/^#scheda-(\d+)$/);
  if (scheda) {
    mostraScheda(Number(scheda[1]));
    mostraVista("scheda");
    window.scrollTo(0, 0);
  } else if (hash === "#aggiungi" && !modoProva) {
    preparaModulo();
    mostraVista("modulo");
    window.scrollTo(0, 0);
  } else if (hash === "#impostazioni" && !modoProva) {
    document.body.dataset.gruppo = gruppoAttivo;
    document.getElementById("esito-impostazioni").textContent = "";
    mostraVista("impostazioni");
    window.scrollTo(0, 0);
  } else {
    document.body.dataset.gruppo = gruppoAttivo;
    mostraVista("elenco");
    window.scrollTo(0, scorrimentoElenco || 0);
    scorrimentoElenco = null;
  }
}

// ---------- Salvataggio ----------

async function salvaDati() {
  if (modoProva) return;
  await Cassaforte.salva({ versione: 1, bambini });
}

// ---------- Aggiungi bambino (versione semplice) ----------

const modulo = document.getElementById("modulo-bambino");
const erroreModulo = document.getElementById("errore-modulo");

function preparaModulo() {
  document.body.dataset.gruppo = gruppoAttivo;
  modulo.reset();
  modulo.elements.gruppo.value = gruppoAttivo;
  erroreModulo.hidden = true;
}

modulo.addEventListener("input", () => { erroreModulo.hidden = true; });

modulo.addEventListener("change", evento => {
  // Il colore della testata segue il gruppo scelto nel modulo.
  if (evento.target.name === "gruppo") document.body.dataset.gruppo = evento.target.value;
});

modulo.addEventListener("submit", async evento => {
  evento.preventDefault();
  const nome = modulo.elements.nome.value.trim().replace(/\s+/g, " ");
  const cognome = modulo.elements.cognome.value.trim().replace(/\s+/g, " ");
  const gruppo = modulo.elements.gruppo.value;
  const anno = Number(modulo.elements.anno.value);

  const mancano = [];
  if (!nome) mancano.push("il nome");
  if (!cognome) mancano.push("il cognome");
  if (!gruppo) mancano.push("il gruppo");
  if (!anno) mancano.push("l'anno");
  if (mancano.length) {
    erroreModulo.textContent = `Manca ${mancano.join(", ")}.`;
    erroreModulo.hidden = false;
    return;
  }

  const nuovo = {
    scheda: bambini.reduce((max, b) => Math.max(max, b.scheda), 0) + 1,
    gruppo, anno, nome, cognome,
    mamma: "", papa: "",
    allergie: { stato: "non_compilato" },
    intolleranze: { stato: "non_compilato" },
    patologie: { stato: "non_compilato" },
    farmaci: { stato: "non_compilato" },
    daBanco: { stato: "non_compilato" }
  };

  bambini.push(nuovo);
  try {
    await salvaDati();
  } catch (e) {
    bambini.pop();
    erroreModulo.textContent = "Non sono riuscito a salvare. Riprova; se succede ancora, chiudi e riapri l'app.";
    erroreModulo.hidden = false;
    return;
  }
  // Torno all'elenco sul gruppo del nuovo bambino, così lo vedo subito.
  gruppoAttivo = gruppo;
  scegliGruppo(gruppo);
  tornaAllElenco();
});

// ---------- Schermata PIN ----------
// chiediPin() mostra il tastierino e restituisce il PIN di 6 cifre digitato,
// oppure "annulla" / "dimenticato" se si tocca il tasto sotto il tastierino.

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
  if (!pin.azioneSecondaria) return;
  const risultato = await pin.azioneSecondaria();
  if (risultato && pin.risolvi) {
    const fatto = pin.risolvi;
    pin.risolvi = null;
    fatto(risultato);
  }
});

function attendiConMessaggio(testo) {
  tastierinoAttivo(false);
  messaggioPin(testo, false);
}

const pausa = ms => new Promise(r => setTimeout(r, ms));

// ---------- Primo avvio: crea il PIN ----------

async function flussoCreaPin() {
  let avviso = "";
  for (;;) {
    messaggioPin(avviso, Boolean(avviso));
    const primo = await chiediPin({
      titolo: "Scegli un PIN di 6 cifre",
      sottotitolo: "Ti servirà ogni volta che apri l'app. Se lo dimentichi, i dati non si possono recuperare."
    });
    messaggioPin("", false);
    const secondo = await chiediPin({ titolo: "Ripeti il PIN" });
    if (primo === secondo) {
      attendiConMessaggio("Preparo la cassaforte…");
      // Solo sul PC di casa (prove): parto dai bambini inventati.
      const iniziali = inLocale && Array.isArray(window.DATI_PROVA) ? window.DATI_PROVA : [];
      try {
        await Cassaforte.creaPin(primo, { versione: 1, bambini: iniziali });
      } catch (e) {
        avviso = "Non sono riuscito a salvare. Riprova.";
        continue;
      }
      entra({ bambini: iniziali });
      return;
    }
    avviso = "I due PIN non sono uguali. Riprova.";
  }
}

// ---------- Sblocco ----------

function attesaDopoErrori(errori) {
  if (errori >= 10) return 5 * 60 * 1000;
  if (errori >= 5) return 60 * 1000;
  return 0;
}

// Tentativi: { errori, attesaRestante (ms) }.
// L'attesa scende solo con il tempo passato davvero sulla schermata del PIN
// (performance.now), quindi spostare l'orologio del telefono non serve a saltarla.
// Se l'app viene chiusa, alla riapertura l'attesa riparte da dove era rimasta.
// Un solo conto alla rovescia alla volta: nella pagina (promessa condivisa)
// e tra finestre diverse (Web Locks), così l'attesa non scende più in fretta.
let attesaInCorso = null;
function rispettaAttesa() {
  if (!attesaInCorso) {
    attesaInCorso = (async () => {
      if ((Number((await Cassaforte.leggiTentativi()).attesaRestante) || 0) <= 0) return;
      tastierinoAttivo(false);
      messaggioPin("Troppi tentativi. Attendi…", false);
      if (navigator.locks && navigator.locks.request) await navigator.locks.request("attesa-pin", contaAttesa);
      else await contaAttesa();
    })().finally(() => { attesaInCorso = null; });
  }
  return attesaInCorso;
}

async function contaAttesa() {
  // Rileggo DOPO aver preso il lucchetto: un'altra finestra può aver già consumato l'attesa.
  let restante = Number((await Cassaforte.leggiTentativi()).attesaRestante) || 0;
  if (restante <= 0) return;
  tastierinoAttivo(false);
  let prima = performance.now();
  while (restante > 0) {
    const secondi = Math.ceil(restante / 1000);
    const testo = secondi >= 60
      ? `${Math.floor(secondi / 60)}:${String(secondi % 60).padStart(2, "0")}`
      : `${secondi} secondi`;
    messaggioPin(`Troppi tentativi. Riprova tra ${testo}.`, false);
    await pausa(1000);
    const ora = performance.now();
    const passato = Math.min(ora - prima, 1500); // il tempo in secondo piano non conta
    prima = ora;
    // Tolgo il tempo passato dal valore SALVATO (riletto ogni volta), in una sola transazione.
    restante = await Cassaforte.aggiornaTentativi(t => {
      const r = Math.max(0, (Number(t.attesaRestante) || 0) - passato);
      return { nuovo: { errori: Number(t.errori) || 0, attesaRestante: r }, esito: r };
    });
  }
}

// Conta il tentativo PRIMA di controllare il PIN (chiudere l'app a metà non aiuta)
// e lo RIFIUTA se c'è ancora un'attesa in corso. Tutto in una sola transazione.
function registraTentativo() {
  return Cassaforte.aggiornaTentativi(t => {
    if ((Number(t.attesaRestante) || 0) > 0) return { esito: { accettato: false } };
    const errori = (Number(t.errori) || 0) + 1;
    return { nuovo: { errori, attesaRestante: attesaDopoErrori(errori) }, esito: { accettato: true, errori } };
  });
}
function azzeraTentativi() {
  return Cassaforte.scriviTentativi({ errori: 0, attesaRestante: 0 });
}

async function flussoSblocca() {
  let avviso = "";
  for (;;) {
    pin.titolo.textContent = "Inserisci il PIN";
    pin.sottotitolo.textContent = "";
    mostraVista("pin");
    await rispettaAttesa();
    messaggioPin(avviso, Boolean(avviso));
    const risposta = await chiediPin({
      titolo: "Inserisci il PIN",
      secondario: { testo: "Ho dimenticato il PIN", azione: chiediDiCancellare }
    });
    if (risposta === "dimenticato") return flussoCreaPin();

    attendiConMessaggio("Controllo…");
    let dati;
    try {
      const tentativo = await registraTentativo();
      if (!tentativo.accettato) { avviso = ""; continue; } // c'è un'attesa: si torna ad aspettare
      dati = await Cassaforte.sblocca(risposta);
    } catch (e) {
      avviso = "Qualcosa non ha funzionato. Riprova; se succede ancora, chiudi e riapri l'app.";
      continue;
    }
    if (dati) {
      await azzeraTentativi();
      messaggioPin("", false);
      entra(dati);
      return;
    }
    avviso = "PIN sbagliato.";
  }
}

// "Ho dimenticato il PIN": doppia conferma, poi si cancella tutto.
async function chiediDiCancellare() {
  const primo = confirm(
    "Senza il PIN i dati non si possono recuperare in nessun modo.\n\n" +
    "Vuoi cancellare tutti i dati salvati in questa app e scegliere un nuovo PIN?");
  if (!primo) return null;
  const secondo = confirm("Sei sicuro? Tutte le schede salvate verranno cancellate per sempre.");
  if (!secondo) return null;
  await Cassaforte.cancellaTutto();
  bambini = [];
  // Riparto da zero: l'app chiederà di scegliere un nuovo PIN.
  location.reload();
  return null;
}

// ---------- Dentro l'app ----------

function entra(dati) {
  bambini = dati && Array.isArray(dati.bambini) ? dati.bambini : [];
  appAperta = true;
  ultimaAttivita = Date.now();
  scegliGruppo(gruppoAttivo);
  aggiornaVista();
}

function bloccaApp() {
  if (modoProva || !appAperta) return;
  Cassaforte.blocca();
  appAperta = false;
  bambini = [];
  contenitoreElenco.replaceChildren();
  contenitoreScheda.replaceChildren();
  campoCerca.value = "";
  modulo.reset();
  scorrimentoElenco = null;
  history.replaceState(null, "", location.pathname + location.search);
  flussoSblocca();
}

// ---------- Cambia PIN (dalle impostazioni) ----------

async function flussoCambiaPin() {
  const esito = document.getElementById("esito-impostazioni");
  const annulla = { testo: "Annulla", azione: async () => "annulla" };
  const fine = testo => {
    messaggioPin("", false);
    esito.textContent = testo;
    mostraVista("impostazioni");
  };

  // Stesso limite di tentativi dello sblocco.
  pin.titolo.textContent = "PIN attuale";
  pin.sottotitolo.textContent = "";
  pin.secondario.hidden = true;
  mostraVista("pin");
  await rispettaAttesa();
  messaggioPin("", false);
  const attuale = await chiediPin({ titolo: "PIN attuale", secondario: annulla });
  if (attuale === "annulla") return fine("");
  attendiConMessaggio("Controllo…");
  const tentativo = await registraTentativo();
  if (!tentativo.accettato) return fine("Troppi tentativi: riprova tra poco.");
  if (!(await Cassaforte.pinGiusto(attuale))) {
    // Troppi errori anche qui: l'app si blocca e chiede il PIN (con l'attesa).
    if (tentativo.errori >= 5) { messaggioPin("", false); bloccaApp(); return; }
    return fine("PIN attuale sbagliato: il PIN non è cambiato.");
  }
  await azzeraTentativi();

  let avviso = "";
  for (;;) {
    messaggioPin(avviso, Boolean(avviso));
    const nuovo = await chiediPin({ titolo: "Nuovo PIN di 6 cifre", secondario: annulla });
    if (nuovo === "annulla") return fine("");
    messaggioPin("", false);
    const ripeti = await chiediPin({ titolo: "Ripeti il nuovo PIN", secondario: annulla });
    if (ripeti === "annulla") return fine("");
    if (nuovo !== ripeti) { avviso = "I due PIN non sono uguali. Riprova."; continue; }

    attendiConMessaggio("Salvo…");
    try {
      await Cassaforte.cambiaPin(nuovo, { versione: 1, bambini });
    } catch (e) {
      return fine("Non sono riuscito a cambiare il PIN. Il vecchio PIN è ancora valido.");
    }
    return fine("✅ PIN cambiato.");
  }
}

// ---------- Blocco automatico dopo 5 minuti ----------

let ultimaAttivita = Date.now();
let nascostoAlle = null;

["pointerdown", "keydown", "scroll", "touchstart"].forEach(tipo =>
  document.addEventListener(tipo, () => { ultimaAttivita = Date.now(); }, { passive: true, capture: true }));

setInterval(() => {
  if (appAperta && Date.now() - ultimaAttivita >= MINUTI_BLOCCO * 60 * 1000) bloccaApp();
}, 10 * 1000);

function scopri() {
  document.body.classList.remove("coperto");
}

document.addEventListener("visibilitychange", () => {
  if (modoProva) return;
  if (document.hidden) {
    nascostoAlle = Date.now();
    // Nell'elenco delle app aperte dell'iPhone non si vedono i dati.
    document.body.classList.add("coperto");
  } else {
    scopri();
    if (appAperta && nascostoAlle && Date.now() - nascostoAlle >= MINUTI_BLOCCO * 60 * 1000) bloccaApp();
    nascostoAlle = null;
  }
});
// Sicurezza in più: lo schermo non deve MAI restare coperto quando lo stai usando.
["pageshow", "focus"].forEach(tipo => window.addEventListener(tipo, scopri));
["pointerdown", "touchstart"].forEach(tipo => document.addEventListener(tipo, scopri, { passive: true, capture: true }));

// ---------- Tasti ----------

document.querySelectorAll("[data-torna]").forEach(t => t.addEventListener("click", tornaAllElenco));
document.getElementById("tasto-blocca").addEventListener("click", bloccaApp);
document.getElementById("tasto-impostazioni").addEventListener("click", () => apriPagina("impostazioni"));
document.getElementById("tasto-cambia-pin").addEventListener("click", flussoCambiaPin);
tastiGruppo.forEach(t => t.addEventListener("click", () => scegliGruppo(t.dataset.gruppo)));
campoCerca.addEventListener("input", mostraElenco);
window.addEventListener("hashchange", aggiornaVista);

// ---------- Avvio ----------

async function avvia() {
  // Si parte sempre dall'elenco (mai da una scheda aperta l'ultima volta).
  history.replaceState(null, "", location.pathname + location.search);
  document.body.dataset.gruppo = gruppoAttivo;

  if (modoProva) {
    document.getElementById("striscia-prova").hidden = false;
    document.body.classList.add("prova");
    entra({ bambini: Array.isArray(window.DATI_PROVA) ? window.DATI_PROVA : [] });
    return;
  }
  if (!(window.crypto && crypto.subtle && window.indexedDB)) {
    mostraVista("pin");
    pin.titolo.textContent = "Questo browser non può proteggere i dati";
    tastierinoAttivo(false);
    return;
  }
  if (await Cassaforte.esiste()) flussoSblocca();
  else flussoCreaPin();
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
