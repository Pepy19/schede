// Lettore dei moduli AGESCI C1 e C2 in PDF compilabile.
// Legge SOLO i campi compilabili del PDF, sul telefono, senza librerie e senza internet.
// I moduli scritti a mano (scansioni, foto) non si leggono: vanno inseriti a mano.
"use strict";

const ModuliPdf = (() => {
  // =====================================================================
  // 1. Lettore PDF minimo: trova gli oggetti e i campi compilati
  // =====================================================================

  // I byte del file come stringa "binaria": un carattere per byte (codice = byte).
  function binario(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return s;
  }

  const SPAZI = "\x00\t\n\f\r ";
  const DELIMITATORI = "()<>[]{}/%";
  const separa = c => SPAZI.includes(c) || DELIMITATORI.includes(c);

  // Legge un valore PDF: dizionari -> oggetti, array -> array, nomi -> {n}, stringhe -> {s}, riferimenti -> {r}.
  class Lettore {
    constructor(s, i = 0) { this.s = s; this.i = i; }

    saltaSpazi() {
      const s = this.s;
      while (this.i < s.length) {
        const c = s[this.i];
        if (c === "%") { while (this.i < s.length && s[this.i] !== "\n" && s[this.i] !== "\r") this.i++; }
        else if (SPAZI.includes(c)) this.i++;
        else break;
      }
    }

    valore(profondita = 0) {
      if (profondita > 60) throw new Error("troppo annidato");
      this.saltaSpazi();
      const s = this.s, c = s[this.i];
      if (c === undefined) throw new Error("fine del file");
      if (c === "<" && s[this.i + 1] === "<") {
        this.i += 2;
        const d = Object.create(null);
        for (;;) {
          this.saltaSpazi();
          if (s[this.i] === ">" && s[this.i + 1] === ">") { this.i += 2; return d; }
          if (this.i >= s.length) throw new Error("dizionario non chiuso");
          const k = this.valore(profondita + 1);
          if (!k || k.n === undefined) throw new Error("chiave non valida");
          d[k.n] = this.valore(profondita + 1);
        }
      }
      if (c === "[") {
        this.i++;
        const a = [];
        for (;;) {
          this.saltaSpazi();
          if (s[this.i] === "]") { this.i++; return a; }
          if (this.i >= s.length) throw new Error("array non chiuso");
          a.push(this.valore(profondita + 1));
        }
      }
      if (c === "(") return { s: this.stringaLetterale() };
      if (c === "<") {
        const fine = s.indexOf(">", this.i);
        if (fine < 0) { this.i = s.length; throw new Error("stringa non chiusa"); }
        let hex = s.slice(this.i + 1, fine).replace(/[^0-9a-fA-F]/g, "");
        if (hex.length % 2) hex += "0";
        let b = "";
        for (let j = 0; j < hex.length; j += 2) b += String.fromCharCode(parseInt(hex.substr(j, 2), 16));
        this.i = fine + 1;
        return { s: b };
      }
      if (c === "/") {
        let j = this.i + 1;
        while (j < s.length && !separa(s[j])) j++;
        const nome = s.slice(this.i + 1, j).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
        this.i = j;
        return { n: nome };
      }
      let j = this.i;
      while (j < s.length && !separa(s[j])) j++;
      const parola = s.slice(this.i, j);
      if (!parola) throw new Error("carattere inatteso");
      this.i = j;
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(parola)) {
        if (/^\d+$/.test(parola)) {
          const rif = /^[\x00\t\n\f\r ]+\d+[\x00\t\n\f\r ]+R(?=[\x00\t\n\f\r ()<>[\]{}/%]|$)/.exec(s.slice(this.i, this.i + 40));
          if (rif) { this.i += rif[0].length; return { r: Number(parola) }; }
        }
        return Number(parola);
      }
      if (parola === "true") return true;
      if (parola === "false") return false;
      if (parola === "null") return null;
      return { k: parola };
    }

    stringaLetterale() {
      const s = this.s;
      let i = this.i + 1, livello = 1, out = "";
      while (i < s.length) {
        const c = s[i++];
        if (c === "\\") {
          const d = s[i++];
          if (d === "n") out += "\n";
          else if (d === "r") out += "\r";
          else if (d === "t") out += "\t";
          else if (d === "b") out += "\b";
          else if (d === "f") out += "\f";
          else if (d === "\r") { if (s[i] === "\n") i++; }
          else if (d === "\n") { /* a capo ignorato */ }
          else if (d >= "0" && d <= "7") {
            let ottale = d;
            while (ottale.length < 3 && s[i] >= "0" && s[i] <= "7") ottale += s[i++];
            out += String.fromCharCode(parseInt(ottale, 8) & 255);
          } else if (d !== undefined) out += d;
        } else if (c === "(") { livello++; out += c; }
        else if (c === ")") { if (--livello === 0) break; out += c; }
        else out += c;
      }
      this.i = i;
      return out;
    }
  }

  // Al massimo 40 MB di dati decompressi per file: un PDF rotto o fatto apposta non blocca il telefono.
  const LIMITE_DECOMPRESSI = 40 * 1024 * 1024;

  async function decomprimi(bytes, dizionario, budget) {
    const filtri = [].concat(dizionario.Filter || []).map(f => f && f.n);
    if (filtri.length > 1) throw new Error("troppi filtri");
    let dati = bytes;
    for (const f of filtri) {
      if (f !== "FlateDecode" && f !== "Fl") throw new Error("compressione non gestita");
      const lettore = new Blob([dati]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
      const pezzi = [];
      let totale = 0;
      for (;;) {
        const { done, value } = await lettore.read();
        if (done) break;
        totale += value.length;
        budget.usati += value.length;
        if (budget.usati > LIMITE_DECOMPRESSI) { await lettore.cancel(); throw new ErrorePdf("troppo-grande"); }
        pezzi.push(value);
      }
      dati = new Uint8Array(totale);
      let posizione = 0;
      for (const p of pezzi) { dati.set(p, posizione); posizione += p.length; }
    }
    const parametri = [].concat(dizionario.DecodeParms || [])[0];
    if (parametri && parametri.Predictor > 1) throw new Error("predittore non gestito");
    return dati;
  }

  // Tutti gli oggetti del file. Se un oggetto compare più volte (PDF modificato e risalvato),
  // vale l'ultima versione, come per i programmi che leggono i PDF.
  async function leggiOggetti(bytes) {
    const s = binario(bytes);
    if (!s.startsWith("%PDF") && !s.slice(0, 1024).includes("%PDF")) throw new ErrorePdf("non-pdf");
    if (/\/Encrypt[\x00\t\n\f\r /<]/.test(s)) throw new ErrorePdf("protetto");
    const oggetti = new Map();
    const budget = { usati: 0, letti: 0 };
    const LIMITE_LETTURA = 120 * 1024 * 1024; // caratteri letti in tutto dentro i flussi di oggetti
    const LIMITE_OGGETTI = 200000;
    // Controllo "chiuso": se il conto non è un numero valido, si rifiuta il file.
    const controllaBudget = () => {
      if (!(budget.letti <= LIMITE_LETTURA) || !(oggetti.size <= LIMITE_OGGETTI)) throw new ErrorePdf("troppo-grande");
    };
    const cerca = /(\d+)[\x00\t\n\f\r ]+(\d+)[\x00\t\n\f\r ]+obj(?=[\x00\t\n\f\r <[(/%]|$)/g;
    let m;
    while ((m = cerca.exec(s))) {
      if (m.index && !SPAZI.includes(s[m.index - 1]) && !">])".includes(s[m.index - 1])) continue;
      const numero = Number(m[1]);
      const lettore = new Lettore(s, cerca.lastIndex);
      let v;
      try { v = lettore.valore(); } catch (e) {
        budget.letti += Math.max(1, lettore.i - cerca.lastIndex);
        controllaBudget();
        continue;
      }
      budget.letti += Math.max(1, lettore.i - cerca.lastIndex);
      controllaBudget();
      lettore.saltaSpazi();
      let flusso = null;
      if (s.startsWith("stream", lettore.i)) {
        let inizio = lettore.i + 6;
        if (s[inizio] === "\r") inizio++;
        if (s[inizio] === "\n") inizio++;
        let fine;
        const lunghezza = v && typeof v.Length === "number" ? v.Length : -1;
        if (lunghezza >= 0 && /^[\r\n \t]*endstream/.test(s.slice(inizio + lunghezza, inizio + lunghezza + 40))) {
          fine = inizio + lunghezza;
        } else {
          fine = s.indexOf("endstream", inizio);
          if (fine < 0) fine = s.length;
          while (fine > inizio && (s[fine - 1] === "\n" || s[fine - 1] === "\r")) fine--;
        }
        flusso = bytes.subarray(inizio, fine);
        cerca.lastIndex = fine;
      } else if (lettore.i > cerca.lastIndex) {
        cerca.lastIndex = lettore.i;
      }
      oggetti.set(numero, { v, flusso });
      controllaBudget();

      // Oggetti compressi dentro un "flusso di oggetti".
      if (flusso && v && v.Type && v.Type.n === "ObjStm" && Number.isInteger(v.N) && v.N > 0 && v.N < 100000 &&
          Number.isInteger(v.First) && v.First >= 0) {
        try {
          const testo = binario(await decomprimi(flusso, v, budget));
          const indice = new Lettore(testo);
          const coppie = [];
          for (let k = 0; k < v.N; k++) coppie.push([indice.valore(), indice.valore()]);
          let ultima = -1;
          for (const [n, posizione] of coppie) {
            // Le posizioni devono crescere: niente oggetti letti più volte.
            if (!Number.isInteger(n) || !Number.isInteger(posizione) || posizione <= ultima) continue;
            ultima = posizione;
            const lettore = new Lettore(testo, v.First + posizione);
            try { oggetti.set(n, { v: lettore.valore(), flusso: null }); } catch (e) { /* salta */ }
            budget.letti += Math.max(1, lettore.i - (v.First + posizione));
            controllaBudget();
          }
        } catch (e) {
          if (e instanceof ErrorePdf) throw e;
          /* flusso illeggibile: si va avanti */
        }
      }
    }
    return oggetti;
  }

  // PDFDocEncoding: i caratteri che differiscono da Latin-1.
  const PDFDOC = {
    0x18: "˘", 0x19: "ˇ", 0x1a: "ˆ", 0x1b: "˙", 0x1c: "˝", 0x1d: "˛", 0x1e: "˚", 0x1f: "˜",
    0x80: "•", 0x81: "†", 0x82: "‡", 0x83: "…", 0x84: "—", 0x85: "–", 0x86: "ƒ", 0x87: "⁄",
    0x88: "‹", 0x89: "›", 0x8a: "−", 0x8b: "‰", 0x8c: "„", 0x8d: "“", 0x8e: "”", 0x8f: "‘",
    0x90: "’", 0x91: "‚", 0x92: "™", 0x93: "ﬁ", 0x94: "ﬂ", 0x95: "Ł", 0x96: "Œ", 0x97: "Š",
    0x98: "Ÿ", 0x99: "Ž", 0x9a: "ı", 0x9b: "ł", 0x9c: "œ", 0x9d: "š", 0x9e: "ž", 0xa0: "€"
  };

  function testoPdf(x) {
    if (!x || typeof x.s !== "string") return "";
    const b = x.s.slice(0, 10000);
    if (b.charCodeAt(0) === 0xfe && b.charCodeAt(1) === 0xff) {
      let o = "";
      for (let i = 2; i + 1 < b.length; i += 2) o += String.fromCharCode((b.charCodeAt(i) << 8) | b.charCodeAt(i + 1));
      return o;
    }
    if (b.charCodeAt(0) === 0xff && b.charCodeAt(1) === 0xfe) {
      let o = "";
      for (let i = 2; i + 1 < b.length; i += 2) o += String.fromCharCode(b.charCodeAt(i) | (b.charCodeAt(i + 1) << 8));
      return o;
    }
    if (b.startsWith("\xef\xbb\xbf")) {
      return new TextDecoder().decode(Uint8Array.from(b.slice(3), c => c.charCodeAt(0)));
    }
    let o = "";
    for (const c of b) o += PDFDOC[c.charCodeAt(0)] || c;
    return o;
  }

  // I campi compilabili: Map nome -> valore (testo, oppure il nome dello stato per le caselle).
  function campiCompilabili(oggetti) {
    const risolvi = (x, giri = 0) => {
      while (x && typeof x === "object" && x.r !== undefined && giri++ < 20) x = (oggetti.get(x.r) || {}).v;
      return x;
    };
    const valore = (v, profondita = 0) => {
      v = risolvi(v);
      if (v === undefined || v === null) return "";
      if (v.s !== undefined) return decodifica(v).slice(0, 5000);
      if (v.n !== undefined) return v.n.slice(0, 200);
      if (Array.isArray(v) && profondita < 2) {
        let out = "";
        for (const x of v.slice(0, 50)) {
          if (out.length >= 5000) break;
          out += (out ? ", " : "") + valore(x, profondita + 1);
        }
        return out.slice(0, 5000);
      }
      return "";
    };
    const campi = new Map();
    const visti = new Set();
    const vistiOggetti = new WeakSet();
    let visite = 0;
    let caratteri = 0;
    const decodifica = x => {
      const t = testoPdf(x);
      caratteri += t.length;
      if (!(caratteri <= 2000000)) throw new ErrorePdf("troppo-grande");
      return t;
    };
    const visita = (rif, prefisso, ereditato, profondita) => {
      if (++visite > 20000) throw new ErrorePdf("troppo-grande");
      if (profondita > 30) return;
      if (rif && rif.r !== undefined) {
        if (visti.has(rif.r)) return;
        visti.add(rif.r);
      }
      const d = risolvi(rif);
      if (!d || typeof d !== "object" || Array.isArray(d)) return;
      if (vistiOggetti.has(d)) return;
      vistiOggetti.add(d);
      const t = d.T !== undefined ? decodifica(risolvi(d.T)).slice(0, 300) : null;
      const nome = t === null ? prefisso : (prefisso ? `${prefisso}.${t}` : t);
      const tipo = d.FT ? (risolvi(d.FT) || {}).n : ereditato.tipo;
      const v = d.V !== undefined ? d.V : ereditato.v;
      let figli = risolvi(d.Kids);
      if (Array.isArray(figli)) {
        visite += figli.length;
        if (visite > 20000) throw new ErrorePdf("troppo-grande");
        figli = figli.slice(0, 500);
      }
      if (Array.isArray(figli) && figli.some(k => { const f = risolvi(k); return f && f.T !== undefined; })) {
        figli.forEach(k => visita(k, nome, { tipo, v }, profondita + 1));
        return;
      }
      if (!nome) return;
      if (campi.size > 2000) return;
      let testo = valore(v);
      if (!testo && tipo === "Btn") {
        // Casella senza valore nel campo: guardo lo stato disegnato ("AS").
        const widget = (Array.isArray(figli) ? figli.map(k => risolvi(k)) : [d]).find(w => w && w.AS && w.AS.n && w.AS.n !== "Off");
        if (widget) testo = widget.AS.n;
      }
      campi.set(nome, { tipo, valore: testo });
    };

    let radici = null;
    for (const { v } of oggetti.values()) {
      if (v && v.Type && v.Type.n === "Catalog" && v.AcroForm) {
        const modulo = risolvi(v.AcroForm);
        const elenco = modulo && risolvi(modulo.Fields);
        if (Array.isArray(elenco)) radici = elenco;
      }
    }
    if (radici) radici.forEach(r => visita(r, "", { tipo: undefined, v: undefined }, 0));
    if (!campi.size) {
      // Nessun elenco dei campi: cerco direttamente gli oggetti con un nome di campo.
      for (const [n, { v }] of oggetti) {
        if (v && typeof v === "object" && v.T !== undefined && (v.FT || v.V !== undefined)) visita({ r: n }, "", { tipo: undefined, v: undefined }, 0);
      }
    }
    return campi;
  }

  class ErrorePdf extends Error {
    constructor(codice) { super(codice); this.codice = codice; }
  }

  // =====================================================================
  // 2. Dai campi del modulo AGESCI ai dati della scheda
  // =====================================================================

  const chiave = n => String(n).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const pulisci = t => String(t || "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

  // "12/3/27", "12-03-2027", "12.03.2027", "2027-03-12" -> "2027-03-12"
  function leggiData(testo) {
    const t = String(testo || "").trim();
    if (!t) return "";
    let g, m, a;
    let x = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (x) [, a, m, g] = x;
    else if ((x = t.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2}|\d{4})$/))) [, g, m, a] = x;
    else return null;
    a = Number(a.length === 2 ? `20${a}` : a); m = Number(m); g = Number(g);
    const d = new Date(Date.UTC(a, m - 1, g));
    if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== g) return null;
    return `${a}-${String(m).padStart(2, "0")}-${String(g).padStart(2, "0")}`;
  }

  // Orari nel testo della posologia: "ore 8:00", "alle 20.30", "h 8". Non scambia le dosi ("2.50 ml") per orari.
  function trovaOrari(testo) {
    const t = String(testo || "").toLowerCase();
    const orari = new Set();
    const UNITA = "(?!\\s*(?:ml|mg|mcg|µg|ug|g\\b|gr|gtt|gocc|cp|compr|caps|unit|ui|u\\b|%|puff|spruzz|bustin|cucchia|volt|kg))";
    for (const m of t.matchAll(new RegExp(`(?:^|[^\\d.,])([01]?\\d|2[0-3])[:.]([0-5]\\d)(?!\\d|[.,]\\d)${UNITA}`, "g"))) {
      orari.add(`${m[1].padStart(2, "0")}:${m[2]}`);
    }
    for (const m of t.matchAll(new RegExp(`\\b(?:ore|alle|h)\\s*([01]?\\d|2[0-3])(?!\\d|[:.,]\\d)${UNITA}`, "g"))) {
      orari.add(`${m[1].padStart(2, "0")}:00`);
    }
    return [...orari].sort();
  }

  function trovaVia(testo) {
    const t = String(testo || "").toLowerCase();
    if (/inala|spray|aerosol|puff|distanziat/.test(t)) return "Inalatore";
    if (/iniez|intramusc|sottocut|penna|siring|iniettor|autoiniett|auto-iniett/.test(t)) return "Iniezione";
    if (/crema|pomata|cutane|sulla pelle|topic|cerott|gel\b/.test(t)) return "Pelle";
    if (/gocc/.test(t)) return "Gocce";
    if (/bocca|oral|per os|compress|capsul|sciropp|bustin|sublingu|cpr\b/.test(t)) return "Bocca";
    return "";
  }

  function trovaConservazione(testo) {
    const pezzi = String(testo || "").split(/\s[–—-]\s|;|\n/).map(p => p.trim()).filter(Boolean);
    return pezzi.find(p => /frigo|conserv|temperatura|°c|gradi|riparo dalla luce|non superare/i.test(p)) || "";
  }

  // "orticaria, gonfiore – antistaminico e chiamare il 112" -> sintomi / cosa fare.
  function dividiSintomi(testo) {
    const t = pulisci(testo);
    const m = t.match(/\s[–—-]\s|:\s|;\s/);
    if (!m) return { sintomi: "", cosaFare: t, diviso: false };
    return { sintomi: t.slice(0, m.index).trim(), cosaFare: t.slice(m.index + m[0].length).trim(), diviso: true };
  }

  function telefono(testo) {
    const t = String(testo || "");
    const numero = t.replace(/[^+\d ]/g, " ").replace(/\s+/g, " ").trim();
    return { numero, cambiato: /\p{L}/u.test(t) };
  }

  function interpreta(campiGrezzi) {
    const c = new Map();
    for (const [nome, { tipo, valore }] of campiGrezzi) c.set(chiave(nome), { tipo, valore: pulisci(valore) });
    const t = k => (c.get(k) || {}).valore || "";
    const conInizio = (inizio, fine = "") => {
      for (const [k, v] of c) if (k.startsWith(inizio) && k.endsWith(fine)) return v.valore || "";
      return "";
    };
    const barrata = v => !!v && v.toLowerCase() !== "off" && v.toLowerCase() !== "no";
    const casella = k => barrata(t(k));
    const casellaInizio = p => barrata(conInizio(p));

    const chiavi = [...c.keys()];
    const tipo = chiavi.some(k => k === "farmacorow1") ? "C2"
      : chiavi.some(k => k.startsWith("34 patologie")) ? "C1" : null;
    if (!tipo) throw new ErrorePdf(c.size ? "non-agesci" : "senza-campi");
    if (![...c.values()].some(v => v.valore && v.valore.toLowerCase() !== "off")) throw new ErrorePdf("vuoto");

    const avvisi = [];
    const bambino = t("deldella minore cognome e nome");
    if (!bambino) avvisi.push("Nel modulo manca il nome del bambino.");

    // Genitori: nel modulo non c'è scritto chi è la mamma e chi il papà.
    const genitori = [];
    const righe = casella("unico esercente o tutore") && !casella("entrambi gli esercenti la potesta genitoriale")
      ? [["cognome e nome 3", "tel 3"], ["cognome e nome", "tel"], ["cognome e nome 2", "tel 2"]]
      : [["cognome e nome", "tel"], ["cognome e nome 2", "tel 2"], ["cognome e nome 3", "tel 3"]];
    for (const [n, tel] of righe) {
      const numero = telefono(t(tel));
      if (t(tel) && !numero.numero) avvisi.push(`Al posto del telefono${t(n) ? ` di ${t(n)}` : ""} c'è scritto "${t(tel)}": controlla.`);
      if (t(n) || numero.numero) {
        genitori.push({ nome: t(n), telefono: numero.numero });
        if (numero.cambiato) avvisi.push(`Il telefono di ${t(n) || "un genitore"} conteneva altre parole: ho tenuto solo i numeri.`);
      }
    }

    const risultato = { tipo, bambino, genitori, avvisi };

    const sezione = (titolo, nessunaBarrata, testo) => {
      if (testo) {
        if (nessunaBarrata) avvisi.push(`${titolo}: il genitore ha barrato "nessuna" ma ha anche scritto qualcosa. Controlla.`);
        return { stato: "si", testo };
      }
      return { stato: nessunaBarrata ? "nessuna" : "non_compilato" };
    };

    if (tipo === "C1") {
      // 3.2 Allergie
      const elenco = [];
      let senzaDivisione = false;
      for (const [cosa, condotta] of [["1", "1 2"], ["2", "2 2"]]) {
        if (!t(cosa) && !t(condotta)) continue;
        const d = dividiSintomi(t(condotta));
        if (t(condotta) && !d.diviso) senzaDivisione = true;
        elenco.push({ cosa: t(cosa), sintomi: d.sintomi, cosaFare: d.cosaFare });
        if (!t(cosa)) avvisi.push("Un'allergia non ha scritto a cosa: completala.");
      }
      const inPiu = t("sintomi e gravita condotta da tenere");
      if (inPiu) {
        if (elenco.length) elenco[0].cosaFare = pulisci(`${elenco[0].cosaFare}\n${inPiu}`);
        else elenco.push({ cosa: "", sintomi: "", cosaFare: inPiu });
        avvisi.push("C'era altro testo nella riga dei titoli delle allergie: l'ho aggiunto a \"Cosa fare\" della prima allergia.");
      }
      if (senzaDivisione) avvisi.push("Allergie: sintomi e cosa fare sono in un unico campo del modulo. Li ho messi in \"Cosa fare\": controlla.");
      const nessunaAllergia = casella("nessuna");
      if (elenco.length) {
        if (nessunaAllergia) avvisi.push("Allergie: il genitore ha barrato \"nessuna\" ma ha anche scritto qualcosa. Controlla.");
        risultato.allergie = { stato: "si", elenco };
      } else {
        risultato.allergie = { stato: nessunaAllergia ? "nessuna" : "non_compilato" };
      }
      // 3.3 Intolleranze (il campo del PDF ha il nome sfasato: si chiama "3.4 Patologie...")
      risultato.intolleranze = sezione("Intolleranze", casella("nessuna 2"), conInizio("34 patologie"));
      // 3.4 Patologie + 3.5 Altre informazioni
      const patologie = pulisci([conInizio("fisica o il pernottamento", " 1"), conInizio("fisica o il pernottamento", " 2")].filter(Boolean).join("\n"));
      const altre = t("undefined 7");
      risultato.patologie = sezione("Patologie", casella("nessuna 3"), patologie);
      if (altre) {
        const testo = pulisci(`${risultato.patologie.testo || ""}\nAltre informazioni: ${altre}`);
        risultato.patologie = { stato: "si", testo };
        avvisi.push("Le \"altre informazioni sanitarie\" (3.5) sono in fondo alle patologie.");
      }
      return risultato;
    }

    // ----- C2 -----
    const nonDeve = casellaInizio("illa minore non deve assumere");
    const chiedono = casellaInizio("i sottoscritti chiedono che alalla minore");
    const salvavita = casella("farmaco salvavita");
    const allarme = t("segnali di allarme e cosa fare in emergenza");

    // Periodo: "malattia temporanea dal/al" oppure "solo per l'attività ... dal/al".
    let dal = "", al = "";
    const data = (testo, cosa) => {
      const d = leggiData(testo);
      if (d === null) avvisi.push(`Data "${testo}" (${cosa}) non leggibile: inseriscila a mano.`);
      return d || "";
    };
    if (casella("malattia temporanea dal")) {
      dal = data(t("undefined 8"), "malattia temporanea, dal");
      al = data(t("undefined 9"), "malattia temporanea, al");
    } else if (casellaInizio("solo per lattivita")) {
      dal = data(t("undefined 6"), "attività, dal");
      al = data(t("undefined 7"), "attività, al");
      avvisi.push(`Il modulo vale solo per l'attività${t("dal") ? ` "${t("dal")}"` : ""}: il periodo dei farmaci è quello dell'attività.`);
    }

    const autoBarrata = casellaInizio("i sottoscritti chiedono che illa minore assuma");
    const autoFarmaco = conInizio("farmaco lautosomministrazione");
    const capo = [t("accetta lincarico"), t("undefined 12")].filter(Boolean).join(" ");
    const sostituto = [t("undefined 13"), t("undefined 14")].filter(Boolean).join(" ");
    const incompleta = t("incompleta");

    const elenco = [];
    for (const r of [1, 2]) {
      const nome = t(`farmacorow${r}`);
      const posologia = conInizio("posologia", `row${r}`);
      if (!nome && !posologia) continue;
      const orari = trovaOrari(posologia), via = trovaVia(posologia), conservazione = trovaConservazione(posologia);
      const suggeriti = [];
      if (orari.length) suggeriti.push("orari");
      if (via) suggeriti.push("via");
      if (conservazione) suggeriti.push("conservazione");
      elenco.push({
        nome, documentazione: incompleta ? "incompleta" : "mancante", salvavita,
        dose: posologia, via, orari, dal, al, conservazione, allarme,
        autoSomministrazione: false, capo, sostituto, suggeriti
      });
    }
    if (autoBarrata) {
      const nomeAuto = chiave(autoFarmaco);
      const simili = (a, b) => a.length >= 3 && b.length >= 3 && (a === b || a.includes(b) || b.includes(a));
      const quali = nomeAuto ? elenco.filter(f => simili(chiave(f.nome), nomeAuto)) : [];
      if (quali.length === 1) quali[0].autoSomministrazione = true;
      else if (elenco.length) avvisi.push(`Auto-somministrazione richiesta${autoFarmaco ? ` per "${autoFarmaco}"` : ""}, ma non ho capito per quale farmaco: non l'ho segnata. Impostala tu.`);
    }

    if (elenco.length || chiedono) {
      if (nonDeve) avvisi.push("Farmaci: il genitore ha barrato sia \"non deve assumere farmaci\" sia la richiesta di farmaci. Controlla.");
      if (!elenco.length) avvisi.push("Farmaci: è barrata la richiesta, ma non c'è scritto nessun farmaco.");
      if (!chiedono) avvisi.push("Farmaci: c'è scritto un farmaco ma non è barrata la richiesta di somministrarlo. Controlla.");
      risultato.farmaci = { stato: "si", elenco };
      if (elenco.some(f => f.suggeriti.length)) avvisi.push("Orari, via e conservazione li ho presi dal testo della posologia: controllali (sono evidenziati).");
      avvisi.push("Documentazione medica: è segnata \"Mancante\". Scegli \"Completa\" solo se hai ricevuto i certificati.");
      const dichiarati = [];
      if (casellaInizio("certificazione medica della patologia")) dichiarati.push("certificazione medica e prescrizione");
      if (casellaInizio("per i farmaci salvavita certificazione")) dichiarati.push("certificazione per il farmaco salvavita");
      if (dichiarati.length) avvisi.push(`Il genitore dichiara di consegnare: ${dichiarati.join("; ")}.`);
      if (incompleta) avvisi.push(`Parte dei capi: documentazione incompleta (${incompleta}).`);
    } else {
      risultato.farmaci = { stato: nonDeve ? "nessuna" : "non_compilato" };
    }

    // Sezione 4: farmaci da banco (anche qui i nomi dei campi sono sfasati di una riga).
    const banco = {
      farmaco: t("indicazione per lutilizzo"),
      perCosa: t("dose e modalita di somministrazione"),
      dose: t("eventuali controindicazioni o precauzioni"),
      controindicazioni: t("undefined 10")
    };
    const autorizza = casellaInizio("i sottoscritti autorizzano la somministrazione");
    const nonAutorizza = casellaInizio("i sottoscritti non autorizzano");
    const scrittoBanco = Object.values(banco).some(Boolean);
    const elencoBanco = scrittoBanco ? [banco] : [];
    if (nonAutorizza) {
      // Il rifiuto vince sempre.
      risultato.daBanco = { stato: "non_autorizzati", elenco: elencoBanco };
      if (autorizza || scrittoBanco) avvisi.push("Farmaci da banco: barrato \"non autorizzano\", ma c'è anche altro nella sezione. Ho segnato NON autorizzati: controlla con i genitori.");
    } else if (autorizza) {
      risultato.daBanco = { stato: "autorizzati", elenco: elencoBanco };
      if (casella("si")) avvisi.push("Farmaci da banco: il genitore allega documentazione medica.");
    } else {
      risultato.daBanco = { stato: "non_compilato", elenco: elencoBanco };
      if (scrittoBanco) avvisi.push("Farmaci da banco: c'è scritto un farmaco ma non è barrato \"autorizzano\". Ho lasciato \"Non compilato\": scegli \"Autorizzati\" solo se sei sicuro.");
    }
    return risultato;
  }

  // Legge un file PDF e restituisce i dati del modulo, oppure { errore }.
  async function leggi(arrayBuffer) {
    try {
      const oggetti = await leggiOggetti(new Uint8Array(arrayBuffer));
      return interpreta(campiCompilabili(oggetti));
    } catch (e) {
      const MESSAGGI = {
        "non-pdf": "Non è un file PDF.",
        protetto: "Il PDF è protetto da password: non si può leggere.",
        "senza-campi": "Il PDF non ha campi compilati: forse è una scansione o una foto. Inseriscilo a mano.",
        "non-agesci": "Non sembra un modulo C1 o C2 AGESCI.",
        "troppo-grande": "Il PDF contiene troppi dati compressi: non lo leggo.",
        vuoto: "Il modulo è vuoto."
      };
      return { errore: MESSAGGI[e && e.codice] || "Non riesco a leggere questo PDF." };
    }
  }

  return { leggi, trovaOrari, leggiData };
})();
