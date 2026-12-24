// Lettore dei moduli AGESCI C1 e C2, sul telefono, senza librerie e senza internet.
// - PDF compilati al computer: legge i campi compilabili.
// - PDF scansionati: tira fuori le immagini delle pagine, da guardare mentre si controlla.
// - Foto e scansioni: legge il testo copiato con il Testo Live dell'iPhone (leggiTesto).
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
    const voci = []; // { nome, tipo, valore, riquadri }: serve a sapere in che pagina sta ogni campo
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
      voci.push({ nome, tipo, valore: testo, riquadri: Array.isArray(figli) && figli.length ? figli.map(k => risolvi(k)) : [d] });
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
    // Pagina per pagina: in un PDF che unisce C1 e C2 i campi hanno gli stessi nomi ("cognome e nome", "tel").
    const pagine = [];
    for (const p of pagineInOrdine(oggetti, risolvi)) {
      const note = risolvi(p.Annots);
      if (!Array.isArray(note)) { pagine.push([]); continue; }
      const riquadri = new Set();
      for (const n of note.slice(0, 1000)) {
        if (++visite > 20000) throw new ErrorePdf("troppo-grande");
        const w = risolvi(n);
        if (!w || typeof w !== "object") continue;
        riquadri.add(w);
        // Campo rimasto fuori dall'elenco (succede con certi programmi che uniscono i PDF): lo leggo dalla pagina.
        let su = n, giri = 0;
        while (giri++ < 20) { const x = risolvi(su); if (x && x.Parent !== undefined && risolvi(x.Parent)) su = x.Parent; else break; }
        const cima = risolvi(su);
        if (cima && cima.T !== undefined && !vistiOggetti.has(cima)) visita(su, "", { tipo: undefined, v: undefined }, 0);
      }
      pagine.push(riquadri);
    }
    const perPagina = pagine.map(riquadri => {
      const m = new Map();
      if (riquadri.size) for (const v of voci) if (v.riquadri.some(w => riquadri.has(w))) m.set(v.nome, { tipo: v.tipo, valore: v.valore });
      return m;
    });
    return { campi, perPagina };
  }

  // Le pagine nell'ordine del documento.
  function pagineInOrdine(oggetti, risolvi) {
    const pagine = [], visti = new WeakSet();
    let visite = 0;
    const visita = (rif, profondita) => {
      if (++visite > 20000) throw new ErrorePdf("troppo-grande");
      const d = risolvi(rif);
      if (!d || typeof d !== "object" || Array.isArray(d) || visti.has(d) || profondita > 30 || pagine.length >= 200) return;
      visti.add(d);
      const figli = risolvi(d.Kids);
      if (Array.isArray(figli)) figli.slice(0, 500).forEach(k => visita(k, profondita + 1));
      else pagine.push(d);
    };
    for (const { v } of oggetti.values()) if (v && v.Type && v.Type.n === "Catalog" && v.Pages) { visita(v.Pages, 0); break; }
    return pagine;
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
  // Voci che esistono in un modulo solo.
  const SOLO_C1 = ["primo recapito", "secondo recapito", "34 patologie", "sintomi e gravit", "tessera sanitaria"];
  const SOLO_C2 = ["farmacorow1", "farmacorow2", "malattia temporanea", "indicazione per lutilizzo", "capo incaricato della", "documentazione ricevuta", "firma del capo incaricato"];

  // Divide i campi tra C1 e C2 guardando in che pagina sono. Le pagine senza voci riconoscibili hanno solo firme.
  function separaModuli({ campi, perPagina }) {
    const gruppi = { C1: [], C2: [] };
    for (const pagina of perPagina) {
      // Certi programmi aggiungono un pezzo davanti o dietro ai nomi: conta la voce, ovunque sia nel nome.
      const nomi = [...pagina.keys()].map(chiave);
      const quante = voci => voci.filter(v => nomi.some(n => n.includes(v))).length;
      const uno = quante(SOLO_C1), due = quante(SOLO_C2);
      if (uno !== due) gruppi[uno > due ? "C1" : "C2"].push(pagina);
    }
    const trovati = [["C1", "primo recapito"], ["C2", "farmacorow1"]].filter(([tipo]) => gruppi[tipo].length);
    if (!trovati.length) return [campi];
    return trovati.map(([tipo, voce]) => {
      // Il pezzo che certi programmi aggiungono ai nomi (es. "doc1.cognome e nome" oppure "cognome e nome#1").
      let prime = 0, davanti = "", dietro = "";
      for (const pagina of gruppi[tipo]) {
        for (const n of pagina.keys()) {
          const x = n.toLowerCase().indexOf(voce);
          if (x < 0) continue;
          prime++;
          davanti = n.slice(0, x);
          dietro = n.slice(x + voce.length);
        }
      }
      if (prime > 1) throw new ErrorePdf("piu-moduli");
      if (trovati.length === 1 && !davanti && !dietro) return campi;
      const insieme = new Map();
      for (const pagina of gruppi[tipo]) {
        for (const [n, v] of pagina) {
          let nome = n;
          if (davanti && nome.startsWith(davanti)) nome = nome.slice(davanti.length);
          if (dietro && nome.endsWith(dietro)) nome = nome.slice(0, -dietro.length);
          insieme.set(nome, v);
        }
      }
      return insieme;
    });
  }

  // { moduli: [dati, ...] } con un C1, un C2 o tutti e due; oppure { errore, codice }.
  async function leggi(arrayBuffer) {
    try {
      const oggetti = await leggiOggetti(new Uint8Array(arrayBuffer));
      const parti = separaModuli(campiCompilabili(oggetti));
      const moduli = [];
      let vuoti = 0;
      for (const p of parti) {
        try { moduli.push(interpreta(p)); } catch (e) {
          if (parti.length < 2 || !e || e.codice !== "vuoto") throw e;
          vuoti++;
        }
      }
      if (!moduli.length) throw new ErrorePdf("vuoto");
      if (vuoti) moduli[0].avvisi.push(`Nel file c'è anche il modulo ${moduli[0].tipo === "C1" ? "C2" : "C1"}, ma è vuoto.`);
      return { moduli };
    } catch (e) {
      const MESSAGGI = {
        "non-pdf": "Non è un file PDF.",
        protetto: "Il PDF è protetto da password: non si può leggere.",
        "senza-campi": "Il PDF non ha campi compilati: forse è una scansione o una foto. Inseriscilo a mano.",
        "non-agesci": "Non sembra un modulo C1 o C2 AGESCI.",
        "troppo-grande": "Il PDF contiene troppi dati compressi: non lo leggo.",
        "piu-moduli": "Contiene i moduli di più bambini: serve un file per ogni bambino.",
        vuoto: "Il modulo è vuoto."
      };
      return { errore: MESSAGGI[e && e.codice] || "Non riesco a leggere questo PDF.", codice: (e && e.codice) || "" };
    }
  }

  // =====================================================================
  // 3. PDF scansionati: le immagini delle pagine (solo da guardare, mai salvate)
  // =====================================================================

  const MAX_PAGINE = 20;
  async function immagini(arrayBuffer) {
    try {
      const oggetti = await leggiOggetti(new Uint8Array(arrayBuffer));
      const risolvi = (x, giri = 0) => {
        while (x && typeof x === "object" && x.r !== undefined && giri++ < 20) x = (oggetti.get(x.r) || {}).v;
        return x;
      };
      // Le pagine in ordine, con le loro risorse (anche ereditate dal nodo sopra).
      const pagine = [];
      const viste = new Set();
      const vistiOggetti = new WeakSet();
      let visite = 0; // tutto il lavoro conta, anche se il PDF ripete gli stessi pezzi
      const visita = (rif, risorse, profondita) => {
        if (++visite > 20000) throw new ErrorePdf("troppo-grande");
        if (profondita > 30 || pagine.length >= 200) return;
        if (rif && rif.r !== undefined) { if (viste.has(rif.r)) return; viste.add(rif.r); }
        const d = risolvi(rif);
        if (!d || typeof d !== "object" || Array.isArray(d)) return;
        if (vistiOggetti.has(d)) return;
        vistiOggetti.add(d);
        const r = d.Resources !== undefined ? d.Resources : risorse;
        const figli = risolvi(d.Kids);
        if (Array.isArray(figli)) { figli.slice(0, 500).forEach(k => visita(k, r, profondita + 1)); return; }
        pagine.push(r);
      };
      for (const { v } of oggetti.values()) {
        if (v && v.Type && v.Type.n === "Catalog" && v.Pages) { visita(v.Pages, undefined, 0); break; }
      }
      const immagineGrande = risorse => {
        let migliore = null;
        const visti = new Set();
        const cerca = (ris, profondita) => {
          const r = risolvi(ris);
          if (!r || typeof r !== "object" || profondita > 3) return;
          const xo = risolvi(r.XObject);
          if (!xo || typeof xo !== "object" || Array.isArray(xo)) return;
          for (const k of Object.keys(xo).slice(0, 100)) {
            if (++visite > 20000) throw new ErrorePdf("troppo-grande");
            const n = xo[k] && xo[k].r;
            if (n === undefined || visti.has(n)) continue;
            visti.add(n);
            const o = oggetti.get(n);
            if (!o || !o.v || typeof o.v !== "object") continue;
            const tipo = o.v.Subtype && o.v.Subtype.n;
            if (tipo === "Image" && o.flusso) {
              const area = (Number(risolvi(o.v.Width)) || 0) * (Number(risolvi(o.v.Height)) || 0);
              if (!migliore || area > migliore.area) migliore = { o, area };
            } else if (tipo === "Form") cerca(o.v.Resources, profondita + 1);
          }
        };
        cerca(risorse, 0);
        return migliore && migliore.area >= 40000 ? migliore.o : null;
      };
      const budget = { usati: 0, letti: 0 };
      const risultato = [];
      let mancanti = 0; // pagine che non riesco a mostrare: vanno dette, non saltate in silenzio
      for (const r of pagine) {
        const o = immagineGrande(r);
        const blob = o && risultato.length < MAX_PAGINE ? await immagineInBlob(o, risolvi, budget) : null;
        if (blob) risultato.push(blob); else mancanti++;
      }
      return risultato.length ? { immagini: risultato, mancanti } : { errore: "senza-immagini" };
    } catch (e) {
      return { errore: (e && e.codice) || "illeggibile" };
    }
  }

  // Un'immagine del PDF come file che il telefono sa mostrare (JPEG, oppure PNG ricostruito).
  async function immagineInBlob(o, risolvi, budget) {
    const filtri = [].concat(risolvi(o.v.Filter) || []).map(f => f && f.n);
    const dct = f => f === "DCTDecode" || f === "DCT";
    const flate = f => f === "FlateDecode" || f === "Fl";
    if (filtri.length === 1 && dct(filtri[0])) return new Blob([o.flusso], { type: "image/jpeg" });
    if (filtri.length === 2 && flate(filtri[0]) && dct(filtri[1])) {
      return new Blob([await decomprimi(o.flusso, { Filter: { n: "FlateDecode" } }, budget)], { type: "image/jpeg" });
    }
    // Pixel non compressi in JPEG: solo 8 bit, grigio o colori, e solo se c'è una tela per disegnarli.
    if (filtri.length > 1 || (filtri.length === 1 && !flate(filtri[0]))) return null;
    if (typeof document === "undefined") return null;
    const w = Number(risolvi(o.v.Width)), h = Number(risolvi(o.v.Height));
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > 12000000) return null;
    if (Number(risolvi(o.v.BitsPerComponent)) !== 8) return null;
    let spazio = risolvi(o.v.ColorSpace);
    let componenti = 0;
    if (spazio && spazio.n === "DeviceGray") componenti = 1;
    else if (spazio && spazio.n === "DeviceRGB") componenti = 3;
    else if (Array.isArray(spazio) && spazio[0] && spazio[0].n === "ICCBased") {
      const icc = oggettoFlusso(spazio[1], risolvi);
      componenti = icc && (Number(risolvi(icc.N)) === 1 || Number(risolvi(icc.N)) === 3) ? Number(risolvi(icc.N)) : 0;
    }
    if (!componenti) return null;
    let dati;
    try {
      dati = filtri.length ? await decomprimi(o.flusso, o.v, budget) : o.flusso;
    } catch (e) {
      if (e instanceof ErrorePdf) throw e;
      return null;
    }
    if (dati.length < w * h * componenti) return null;
    const tela = document.createElement("canvas");
    tela.width = w; tela.height = h;
    const ctx = tela.getContext("2d");
    const img = ctx.createImageData(w, h);
    for (let i = 0, j = 0; i < w * h; i++, j += componenti) {
      const r = dati[j], g = componenti === 3 ? dati[j + 1] : r, b = componenti === 3 ? dati[j + 2] : r;
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return new Promise(ok => tela.toBlob(b => ok(b), "image/png"));
  }
  const oggettoFlusso = (x, risolvi) => {
    const v = risolvi(x);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  };

  // =====================================================================
  // 4. Moduli fotografati o scansionati: il testo copiato con il Testo Live
  // =====================================================================
  // Il testo arriva disordinato: le scritte stampate del modulo e la scrittura a mano sono mescolate.
  // Si prende quello che si riesce (telefoni, nome, testi vicino alle voci del modulo).
  // Le caselle barrate non si leggono. Tutto va controllato guardando l'immagine.

  const PAROLE_ETICHETTA = /cognome|\bnat[oa]\b|\btel\b|minore|sezione|recapit|relazione|pediatra|tessera|scadenza|vaccinaz|antitetan|allergi|intolleranz|patologi|informazioni|farmac|posologia|segnali|documentazione|autorizz|somministr|validita|sottoscri|firma|luogo|\bcapo\b|sostituto|incaric|indicazione|controindicaz|dichiar|esercent|potesta|tutore/;

  const pulisciValore = v => String(v || "").replace(/\s+/g, " ")
    .replace(/^[\s:;.,–—\-\/)\]|]+|[\s:;,–—\-\/(\[|]+$/g, "").trim();
  const soloNome = v => pulisciValore(String(v || "").replace(/[^\p{L}'’\- ]/gu, " ")).split(" ")
    .filter(p => p.length > 1 || /\p{Lu}/u.test(p)).slice(0, 6).join(" ").slice(0, 80);
  const parolaN = w => String(w).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

  function distanza(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    const riga = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let prima = riga[0];
      riga[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = riga[j];
        riga[j] = Math.min(riga[j] + 1, riga[j - 1] + 1, prima + (a[i - 1] === b[j - 1] ? 0 : 1));
        prima = tmp;
      }
    }
    return riga[b.length];
  }
  const simile = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && distanza(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1));

  // Il testo pulito (T) e la sua versione senza accenti e in minuscolo (N), lunghe uguali:
  // le voci si cercano in N, i valori si prendono da T.
  function testoLetto(grezzo) {
    const righe = String(grezzo || "").slice(0, 60000).replace(/\r\n?/g, "\n")
      .replace(/_+|…{2,}|\.{3,}|[☐☑☒□■▢◻]/g, " ")
      .split("\n").map(r => r.replace(/[ \t\u00a0]+/g, " ").trim())
      .filter(r => r && !/^\d{1,2}$/.test(r) && /[\p{L}\d]/u.test(r));
    const T = righe.join("\n");
    let N = "";
    for (let i = 0; i < T.length; i++) {
      const n = T[i].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      N += n.length === 1 ? n : (n[0] || T[i]);
    }
    const cerca = (re, da = 0, a = N.length) => {
      const r = new RegExp(re.source, "g");
      r.lastIndex = Math.max(0, da);
      const m = r.exec(N);
      return m && m.index < a ? { inizio: m.index, fine: m.index + m[0].length } : null;
    };
    const fineRiga = i => { const f = T.indexOf("\n", i); return f < 0 ? T.length : f; };
    // Il valore dopo una voce: sulla stessa riga (fino a "stop"); se lì non c'è niente, la riga dopo,
    // purché non sia un'altra voce stampata del modulo.
    const valoreDopo = (pos, stop, limite = N.length) => {
      if (!pos) return "";
      let fine = Math.min(fineRiga(pos.fine), limite);
      if (stop) { const x = cerca(stop, pos.fine, fine); if (x) fine = x.inizio; }
      let v = pulisciValore(T.slice(pos.fine, fine));
      if (!v && fineRiga(pos.fine) < limite) {
        const inizio = fineRiga(pos.fine) + 1;
        let fine2 = Math.min(fineRiga(inizio), limite);
        if (stop) { const x = cerca(stop, inizio, fine2); if (x) fine2 = x.inizio; }
        if (!PAROLE_ETICHETTA.test(N.slice(inizio, fine2))) v = pulisciValore(T.slice(inizio, fine2));
      }
      return v;
    };
    return { T, N, cerca, valoreDopo };
  }

  // Toglie dal pezzo di testo le parole stampate del modulo (nello stesso ordine, anche se il Testo Live
  // ne ha perse o storpiate alcune). Restano le righe scritte dal genitore.
  // Alcune parole stampate sono esempi ("es. asma, epilessia…") che il genitore può aver scritto davvero:
  // una riga fatta solo di queste si toglie solo se sta accanto alle altre parole stampate. Nel dubbio resta.
  const ESEMPI = new Set("asma epilessia diabete cardiopatie disabilita farmaci alimenti lattice pollini punture insetti".split(" "));
  function dividiAllergia(testo) {
    const d = dividiSintomi(testo);
    if (d.diviso || /chiam|sommin|antistam|adrenalin|autoiniett|cortison|\b11[28]\b|evitar|\bdare\b|usare|avvis|portar/i.test(d.cosaFare)) return d;
    return { sintomi: d.cosaFare, cosaFare: "" };
  }

  function togliStampato(testo, stampato) {
    const etichetta = stampato.split(/\s+/).map(parolaN).filter(Boolean);
    const righe = testo.split("\n").map(r => r.split(" ").filter(Boolean).map(t => ({ t, n: parolaN(t), via: false })));
    const parole = righe.flat();
    let i = 0;
    for (const [posto, p] of etichetta.entries()) {
      for (let k = i; k < Math.min(parole.length, i + 4); k++) {
        if (!parole[k].via && parole[k].n && simile(parole[k].n, p)) { parole[k].via = true; parole[k].posto = posto; i = k + 1; break; }
      }
    }
    const congiunzione = x => ["e", "ed", "di"].includes(x.n);
    for (const riga of righe) {
      const p = riga.filter(x => x.n);
      if (!p.some(x => x.via && ESEMPI.has(etichetta[x.posto])) ||
          !p.every(x => !x.via || ESEMPI.has(etichetta[x.posto]) || congiunzione(x))) continue;
      const a = parole.indexOf(p[0]), b = parole.indexOf(p[p.length - 1]);
      const prima = parole.slice(0, a).filter(x => x.n).pop(), dopo = parole.slice(b + 1).find(x => x.n);
      const stampata = (prima && prima.via && p[0].via && prima.posto === p[0].posto - 1) ||
        (dopo && dopo.via && p[p.length - 1].via && dopo.posto === p[p.length - 1].posto + 1);
      if (!stampata) for (const x of p) x.via = false;
    }
    // Righe "grezze": chi le usa decide se un trattino all'inizio vuol dire "seguito della riga sopra".
    return righe.map(r => r.filter(x => !x.via).map(x => x.t).join(" ").trim()).filter(r => /[\p{L}\d]/u.test(r));
  }

  // Numeri di telefono italiani (9-11 cifre, anche con +39), senza scambiarli per date.
  function telefoniIn(L, da, a) {
    let corretto = false;
    let pezzo = L.T.slice(da, a).replace(/\S+/g, (t, posizione, tutto) => {
      const cifre = (t.match(/\d/g) || []).length, lettere = (t.match(/[OoIl|]/g) || []).length;
      const dopo = (tutto.slice(posizione + t.length).match(/^\s*(\S+)/) || [])[1] || "";
      if (/^[Oo]{2,4}$/.test(t) && /\d{2}/.test(dopo)) { corretto = true; return "0".repeat(t.length); }
      if (cifre >= 3 && lettere >= 1 && lettere <= 2 && /^[\dOoIl|.\-\/+]+$/.test(t)) {
        corretto = true;
        return t.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
      }
      return t;
    });
    pezzo = pezzo.replace(/\b\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{2,4}\b/g, m => " ".repeat(m.length));
    const trovati = [];
    for (const m of pezzo.matchAll(/(?:\+\s*|\b00)?\d[\d .\-\/]{5,30}\d/g)) {
      let prefisso = "", gruppo = [], cifre = 0;
      const chiudi = () => {
        if (cifre >= 9 && cifre <= 11) trovati.push({ numero: prefisso + gruppo.join(" "), corretto });
        gruppo = []; cifre = 0; prefisso = "";
      };
      for (const g of m[0].trim().split(/\s+/)) {
        const solo = g.replace(/\D/g, "");
        if (!solo) continue;
        if (/^(\+|00)39$/.test(g)) { chiudi(); prefisso = "+39 "; continue; }
        if (cifre + solo.length > 11) chiudi();
        gruppo.push(g.replace(/[.\-\/]/g, " ").replace(/\s+/g, " ").trim());
        cifre += solo.length;
      }
      chiudi();
    }
    return trovati;
  }

  function leggiTesto(grezzo, tipoScelto) {
    const L = testoLetto(grezzo);
    const N = L.N;
    const punti = (re, n) => (re.test(N) ? n : 0);
    const c1 = punti(/modulo\s*c\s*1\b|scheda\s*sanitaria/, 3) + punti(/allergie/, 1) + punti(/intolleranze/, 1) + punti(/patologie\s*o\s*condizioni/, 1);
    const c2 = punti(/modulo\s*c\s*2\b|autorizzazione\s*alla\s*somministrazione/, 3) + punti(/posologia/, 1) + punti(/farmaci\s*da\s*banco/, 1) + punti(/auto.?somministrazione/, 1);
    const tipo = tipoScelto === "C1" || tipoScelto === "C2" ? tipoScelto : c1 > c2 ? "C1" : c2 > c1 ? "C2" : null;
    if (!tipo) return { errore: "tipo" };

    const avvisi = [], presi = [];
    if (!L.T) avvisi.push("Non c'era testo da leggere: compila guardando l'immagine.");
    avvisi.push("Le caselle barrate (per esempio «nessuna», «salvavita», «autorizzano») non si leggono dal testo: controllale sull'immagine.");

    // Nome del bambino
    const voceBambino = L.cerca(/minore\s*:?\s*cognome\s*e\s*nome/);
    const bambino = soloNome(L.valoreDopo(voceBambino, /\bnat[oa]\b|\bil\b|\d/));
    if (bambino) presi.push("il nome");
    else if (L.T) avvisi.push("Nel testo non ho trovato il nome del bambino: scegli tu la scheda.");

    // Genitori (Sezione 1): nel modulo non c'è scritto chi è la mamma e chi il papà.
    const inizio1 = (L.cerca(/chi\s*firma/) || { fine: 0 }).fine;
    let fine1 = voceBambino && voceBambino.inizio > inizio1 ? voceBambino.inizio : -1;
    if (fine1 < 0) {
      const x = L.cerca(/sezione\s*2|recapiti\s*per\s*le\s*emergenze|primo\s*recapito|validita\s*:/, inizio1);
      fine1 = x ? x.inizio : N.length;
    }
    const voci = [];
    for (let p = L.cerca(/cognome\s*e\s*nome/, inizio1, fine1); p && voci.length < 3; p = L.cerca(/cognome\s*e\s*nome/, p.fine, fine1)) voci.push(p);
    const genitori = [];
    let corretto = false;
    if (voci.length) {
      voci.forEach((p, k) => {
        const a = k + 1 < voci.length ? voci[k + 1].inizio : fine1;
        const nome = soloNome(L.valoreDopo(p, /\bnat[oa]\b|\bil\b|\btel\b|\d/, a));
        const tel = telefoniIn(L, p.fine, a)[0];
        if (tel && tel.corretto) corretto = true;
        if (nome || tel) genitori.push({ nome, telefono: tel ? tel.numero : "" });
      });
    } else {
      for (const tel of telefoniIn(L, inizio1, fine1).slice(0, 2)) {
        if (tel.corretto) corretto = true;
        genitori.push({ nome: "", telefono: tel.numero });
      }
      if (genitori.length && !voceBambino) avvisi.push("Non ho trovato la sezione «Chi firma»: i telefoni potrebbero essere di altre persone (recapiti per le emergenze, pediatra). Controlla.");
    }
    const quantiTel = genitori.filter(g => g.telefono).length;
    if (quantiTel) presi.push(quantiTel === 1 ? "1 telefono" : `${quantiTel} telefoni`);
    else if (L.T) avvisi.push("Nel testo non ho trovato i telefoni dei genitori.");
    if (corretto) avvisi.push("In un telefono ho cambiato lettere che sembravano numeri (O in 0, l in 1): controllalo.");

    const risultato = { tipo, bambino, genitori, avvisi, presi, daTesto: true };
    const sezione = (inizioRe, fineRes) => {
      const a = L.cerca(inizioRe);
      if (!a) return null;
      let b = N.length;
      for (const re of fineRes) { const x = L.cerca(re, a.fine); if (x && x.inizio < b) b = x.inizio; }
      return L.T.slice(a.inizio, b);
    };

    if (tipo === "C1") {
      // Le voci si riconoscono anche se il Testo Live ne storpia una parola: numero a inizio riga o parole vicine.
      const v32 = /(?:^|\n)\s*3\s*[.,]\s*2\b|allergie\s*\(?\s*farmaci/;
      const v33 = /(?:^|\n)\s*3\s*[.,]\s*3\b|intol+er+anz|esigenze\s*alimentari/;
      const v34 = /(?:^|\n)\s*3\s*[.,]\s*4\b|patologie\s*o\s*condizioni|condizioni\s*da\s*segnalare/;
      const v35 = /(?:^|\n)\s*3\s*[.,]\s*5\b|altre\s*informazioni\s*sanitarie/;
      const v4 = /sezione\s*4|dichiarazioni\s*degli/;
      const t32 = sezione(v32, [v33, v34, v35, v4]);
      const t33 = sezione(v33, [v34, v35, v4]);
      const t34 = sezione(v34, [v35, v4]);
      const t35 = sezione(v35, [v4, /il\s*\/?\s*i\s*sottoscritt/]);

      // 3.2 Allergie: una riga per allergia; se il nome è da solo su una riga, sintomi e cosa fare sono nella riga dopo.
      const elenco = [];
      if (t32) {
        const righe = togliStampato(t32, "3.2 Allergie (farmaci, alimenti, punture di insetti, lattice, pollini, ecc.) nessuna Sostanza / alimento / farmaco sintomi e gravità – condotta da tenere");
        const separatore = /\s[–—-]\s|:\s/;
        const corta = r => r.split(" ").length <= 3 && !separatore.test(r) && !/\d/.test(r);
        for (let k = 0; k < righe.length && elenco.length < 10; k++) {
          const r = righe[k];
          if (corta(r) && k + 1 < righe.length && !corta(righe[k + 1])) {
            const d = dividiAllergia(righe[k + 1]);
            elenco.push({ cosa: pulisciValore(r), sintomi: d.sintomi, cosaFare: d.cosaFare });
            k++;
            continue;
          }
          const m = r.match(separatore);
          if (m && m.index > 0) {
            const d = dividiAllergia(r.slice(m.index + m[0].length));
            elenco.push({ cosa: pulisciValore(r.slice(0, m.index)), sintomi: d.sintomi, cosaFare: d.cosaFare });
          } else elenco.push({ cosa: pulisciValore(r), sintomi: "", cosaFare: "" });
        }
      }
      if (elenco.length) {
        risultato.allergie = { stato: "si", elenco };
        presi.push(elenco.length === 1 ? "1 allergia" : `${elenco.length} allergie`);
        avvisi.push("Allergie: ogni riga del testo è diventata un'allergia. Controlla che nome, sintomi e cosa fare siano al posto giusto, e togli le righe sbagliate.");
      } else risultato.allergie = { stato: "non_compilato" };

      const testoSezione = (t, stampato) => (t ? togliStampato(t, stampato).map(pulisciValore).filter(Boolean).join("\n") : "");
      const intolleranze = testoSezione(t33, "3.3 Intolleranze o esigenze alimentari o nessuna");
      risultato.intolleranze = intolleranze ? { stato: "si", testo: intolleranze } : { stato: "non_compilato" };
      if (intolleranze) presi.push("intolleranze");
      const patologie = testoSezione(t34, "3.4 Patologie o condizioni da segnalare (es. asma, epilessia, diabete, cardiopatie, disturbi rilevanti per l'attività fisica o il pernottamento, disabilità e ausili utilizzati) o nessuna");
      const altre = testoSezione(t35, "3.5 Altre informazioni sanitarie che si ritiene utile comunicare ai capi (facoltativo)");
      const testoPatologie = pulisci([patologie, altre ? `Altre informazioni: ${altre}` : ""].filter(Boolean).join("\n"));
      risultato.patologie = testoPatologie ? { stato: "si", testo: testoPatologie } : { stato: "non_compilato" };
      if (patologie) presi.push("patologie");
      if (altre) { presi.push("altre informazioni"); avvisi.push("Le «altre informazioni sanitarie» (3.5) sono in fondo alle patologie."); }
      if (!elenco.length && !intolleranze && !patologie && L.T) avvisi.push("Allergie, intolleranze e patologie: nel testo non ho trovato niente di scritto. Controlla sull'immagine se è barrato «nessuna».");
      return risultato;
    }

    // ----- C2 -----
    const dateDopo = (re, fineRe) => {
      const a = L.cerca(re);
      if (!a) return [];
      let b = Math.min(N.length, a.fine + 160);
      const x = L.cerca(fineRe, a.fine, b);
      if (x) b = x.inizio;
      return [...L.T.slice(a.fine, b).matchAll(/(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})/g)]
        .map(d => leggiData(`${d[1]}/${d[2]}/${d[3]}`)).filter(Boolean);
    };
    let [dal = "", al = ""] = dateDopo(/malattia\s*temporanea/, /patologia\s*cronica|farmaco\s*salvavita|farmaco\s*posologia/);
    if (!dal) {
      [dal = "", al = ""] = dateDopo(/solo\s*per\s*l\W?\s*attivita/, /sottoscrive|sezione\s*2|farmaci\s*da\s*somministrare/);
      if (dal) avvisi.push("Il modulo sembra valere solo per un'attività: il periodo dei farmaci è quello dell'attività. Controlla.");
    }

    const tFarmaci = sezione(/farmaco\s*posologia/, [/segnali\s*di\s*allarme/, /documentazione\s*obbligatoria/, /sezione\s*3/]);
    const voceAllarme = L.cerca(/segnali\s*di\s*allarme\s*e\s*cosa\s*fare\s*(in\s*emergenza)?\s*:?/);
    let allarme = "";
    if (voceAllarme) {
      const x = L.cerca(/documentazione\s*obbligatoria|sezione\s*3|certificazione\s*medica/, voceAllarme.fine);
      allarme = pulisciValore(L.T.slice(voceAllarme.fine, x ? x.inizio : Math.min(N.length, voceAllarme.fine + 600))).slice(0, 1000);
    }
    const zona = L.cerca(/parte\s*riservata/);
    const daZona = zona ? zona.fine : 0;
    // Se il nome non è scritto, dopo la voce c'è altro testo stampato: non è una persona.
    const persona = n => (/somministr|assenza|incaric|accetta|sostituto|\bcaso\b|\bnome\b/i.test(n) ? "" : n);
    const capo = persona(soloNome(L.valoreDopo(L.cerca(/capo\s*incaricato\s*della\s*somministrazione\s*:?\s*(nome)?\s*:?/, daZona), /accetta/)));
    let sostituto = "";
    const voceSost = L.cerca(/sostituto\s*maggiorenne/, daZona);
    if (voceSost) sostituto = persona(soloNome(L.valoreDopo(L.cerca(/\bnome\b\s*:?/, voceSost.fine, voceSost.fine + 200), /accetta/)));
    const incompleta = zona ? L.valoreDopo(L.cerca(/incompleta\s*:/, daZona), null) : "";

    const elenco = [];
    if (tFarmaci) {
      const righe = togliStampato(tFarmaci, "Farmaco posologia e modalità (dose, orario, via) – periodo – conservazione");
      for (const grezza of righe) {
        const r = pulisciValore(grezza);
        if (!r) continue;
        // Riga che comincia con un numero, un trattino o una parola della posologia: è il seguito del farmaco sopra.
        if (elenco.length && (/^[–—\-:+]/.test(grezza) || /^\d/.test(r) ||
            /^(conserv|temperatura|in frigo|al bisogno|fino\b|dopo\b|prima\b|ore\b|alle\b|la mattina|la sera|mattina|sera)/i.test(r))) {
          const f = elenco[elenco.length - 1];
          f.dose = pulisci(`${f.dose} ${/^[–—\-]/.test(grezza) ? grezza : r}`);
          continue;
        }
        if (elenco.length >= 6) break;
        let nome, posologia;
        const m = r.match(/^(.{2,40}?)(\s[–—-]\s|:\s)/);
        if (m) { nome = m[1]; posologia = r.slice(m[0].length); }
        else {
          const parole = r.split(" ");
          let k = 0;
          while (k < parole.length && k < 3 && !/\d/.test(parole[k])) k++;
          if (k === 0) k = 1;
          if (k === parole.length && parole.length > 3) k = 1;
          nome = parole.slice(0, k).join(" ");
          posologia = parole.slice(k).join(" ");
        }
        elenco.push({ nome: pulisciValore(nome), dose: pulisciValore(posologia) });
      }
    }
    const farmaci = elenco.map(f => {
      const orari = trovaOrari(f.dose), via = trovaVia(f.dose), conservazione = trovaConservazione(f.dose);
      const suggeriti = ["nome"];
      if (orari.length) suggeriti.push("orari");
      if (via) suggeriti.push("via");
      if (conservazione) suggeriti.push("conservazione");
      if (f.dose) suggeriti.push("dose");
      return {
        nome: f.nome, documentazione: incompleta ? "incompleta" : "mancante", salvavita: false,
        dose: f.dose, via, orari, dal, al, conservazione, allarme,
        autoSomministrazione: false, capo, sostituto, suggeriti
      };
    });
    const voceAuto = L.cerca(/supervisione\s*del\s*capo\s*,?\s*il\s*farmaco/);
    if (voceAuto) {
      const x = L.cerca(/e\s*dichiarano|dichiarano/, voceAuto.fine, voceAuto.fine + 200);
      const nomeAuto = x ? pulisciValore(L.T.slice(voceAuto.fine, x.inizio)) : "";
      if (nomeAuto && !PAROLE_ETICHETTA.test(chiave(nomeAuto))) {
        const k = chiave(nomeAuto);
        const simili = (a, b) => a.length >= 3 && b.length >= 3 && (a === b || a.includes(b) || b.includes(a));
        const quali = farmaci.filter(f => simili(chiave(f.nome), k));
        if (quali.length === 1) { quali[0].autoSomministrazione = true; quali[0].suggeriti.push("auto"); }
        else if (farmaci.length) avvisi.push(`Auto-somministrazione richiesta per «${nomeAuto}», ma non ho capito per quale farmaco: non l'ho segnata. Impostala tu.`);
      }
    }
    if (farmaci.length) {
      risultato.farmaci = { stato: "si", elenco: farmaci };
      presi.push(farmaci.length === 1 ? "1 farmaco" : `${farmaci.length} farmaci`);
      if (dal || al) presi.push("il periodo");
      if (allarme) presi.push("i segnali di allarme");
      if (capo || sostituto) presi.push("capo incaricato e sostituto");
      avvisi.push("Farmaci: il nome è la prima parte di ogni riga, il resto è la posologia. Controlla nome, dose, orari e via.");
      avvisi.push("Salvavita: la casella non si legge. Segnalalo tu se il farmaco è salvavita.");
      avvisi.push("Documentazione medica: è segnata «Mancante». Scegli «Completa» solo se hai ricevuto i certificati.");
      if (incompleta) avvisi.push(`Parte dei capi: documentazione incompleta (${incompleta}).`);
    } else {
      risultato.farmaci = { stato: "non_compilato" };
      if (L.T) avvisi.push("Farmaci: nel testo non ho trovato nessun farmaco. Controlla sull'immagine se è barrato «non deve assumere farmaci».");
    }

    // Sezione 4: farmaci da banco. Le caselle non si leggono: resta "Non compilato", lo scegli tu.
    const inizio4 = L.cerca(/sezione\s*4|farmaci\s*da\s*banco/);
    if (inizio4) {
      const x = L.cerca(/sezione\s*5|dichiarazioni\s*dei\s*responsabili/, inizio4.fine);
      const fine4 = x ? x.inizio : N.length;
      const dopo = (re, stop) => L.valoreDopo(L.cerca(re, inizio4.fine, fine4), stop, fine4);
      const banco = {
        farmaco: dopo(/farmaco\s*\/\s*i\s*:|farmaci\s*:/, /indicazione/),
        perCosa: dopo(/indicazione\s*per\s*l\W?\s*utilizzo\s*:?/, /dose\s*e\s*modalita/),
        dose: dopo(/dose\s*e\s*modalita\s*di\s*somministrazione\s*:?/, /eventuali/),
        controindicazioni: dopo(/eventuali\s*controindicazioni\s*o\s*precauzioni\s*:?/, /documentazione/)
      };
      if (Object.values(banco).some(Boolean)) {
        risultato.daBanco = { stato: "non_compilato", elenco: [banco] };
        presi.push("farmaci da banco");
        avvisi.push("Farmaci da banco: ho copiato quello che è scritto, ma ho lasciato «Non compilato». Guarda sull'immagine se i genitori hanno barrato «autorizzano» o «non autorizzano» e scegli tu.");
      }
    }
    if (!risultato.daBanco) risultato.daBanco = { stato: "non_compilato", elenco: [] };
    return risultato;
  }

  // Voci stampate che stanno in un modulo solo: bastano poche per riconoscerlo, anche se la lettura ne storpia altre.
  const VOCI_C1 = [/modul\w*\s*c\s*[1il|](?![a-z0-9])/, /scheda\s*sanitaria/, /recapiti\s*per\s*le/, /primo\s*recapito/, /secondo\s*recapito/,
    /pediatra\s*\/?\s*medico/, /tessera\s*sanitaria/, /antitetanica/, /allergie\s*\(?\s*farmaci/, /intol+er+anze\s*o/, /esigenze\s*alimentari/,
    /patologie\s*o\s*condizioni/, /altre\s*informazioni\s*sanitarie/, /encefalite/];
  const VOCI_C2 = [/modul\w*\s*c\s*[2z](?![a-z0-9])/, /autorizzazione\s*alla\s*somm/, /posologia/, /malattia\s*temporanea/, /farmaco\s*salvavita/,
    /farmaci\s*da\s*somministrare/, /segnali\s*di\s*allarme/, /documentazione\s*(obbligatoria|ricevuta)/, /auto.?somministrazione/, /farmaci\s*da\s*banco/,
    /indicazione\s*per\s*l/, /controindicazioni\s*o/, /capo\s*incaricato/, /sostituto\s*maggiorenne/];
  const senzaAccenti = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const tipoDi = testo => {
    const n = senzaAccenti(testo);
    const uno = VOCI_C1.filter(v => v.test(n)).length, due = VOCI_C2.filter(v => v.test(n)).length;
    return uno > due ? "C1" : due > uno ? "C2" : "";
  };
  const PRIMA_PAGINA = /chi\s*firma|modul\w*\s*c\s*[12]\b/;
  // Posto della pagina nel suo modulo (le pagine possono arrivare in disordine).
  const postoPagina = testo => {
    const n = senzaAccenti(testo);
    if (PRIMA_PAGINA.test(n)) return 0;
    if (/3\s*[.,]\s*[345]\b|intol+er+anze|patologie\s*o|documentazione\s*obbligatoria|farmaci\s*da\s*banco/.test(n)) return 1;
    return 2;
  };

  // Testo tutto di seguito (senza pagine separate): lo taglio dove cambia il modulo.
  function dividiTesto(testo) {
    const righe = String(testo || "").replace(/\r\n?/g, "\n").split("\n");
    const pezzi = [];
    let inizio = 0, tipo = "", ultima = 0;
    righe.forEach((r, i) => {
      const t = tipoDi(r);
      if (!t) return;
      if (tipo && t !== tipo) {
        // Il modulo nuovo comincia dal suo titolo o da "Chi firma", se c'è tra l'ultima voce del vecchio e questa.
        let taglio = i;
        for (let k = ultima + 1; k <= i; k++) if (PRIMA_PAGINA.test(senzaAccenti(righe[k]))) { taglio = k; break; }
        pezzi.push({ tipo, testo: righe.slice(inizio, taglio).join("\n") });
        inizio = taglio;
      }
      tipo = t;
      ultima = i;
    });
    pezzi.push({ tipo, testo: righe.slice(inizio).join("\n") });
    return pezzi;
  }

  // pagine: [{ testo, suggerito }] ("suggerito": C1 o C2 dal nome del file, usato solo se il testo non basta).
  // scelto: "" (lo capisce l'app), "C1", "C2" o "entrambi". Risposta: { moduli } oppure { errore: "tipo" | "piu-moduli" }.
  function leggiModuli(pagine, scelto = "") {
    const tutto = pagine.map(p => p.testo).join("\n");
    if (scelto === "C1" || scelto === "C2") return { moduli: [leggiTesto(tutto, scelto)] };
    const pezzi = pagine.length > 1
      ? pagine.map(p => ({ testo: p.testo, tipo: tipoDi(p.testo) || p.suggerito || "" }))
      : dividiTesto(tutto).map(p => ({ ...p, tipo: p.tipo || (pagine[0] && pagine[0].suggerito) || "" }));
    // Pagine senza voci riconoscibili (firme, informativa): vanno con la pagina prima, o con la prima riconosciuta.
    const primo = pezzi.find(p => p.tipo);
    if (!primo) return scelto === "entrambi" ? { moduli: [leggiTesto(tutto, "C1"), leggiTesto(tutto, "C2")] } : { errore: "tipo" };
    let corrente = primo.tipo;
    for (const p of pezzi) { if (p.tipo) corrente = p.tipo; else p.tipo = corrente; }
    const moduli = [];
    for (const tipo of ["C1", "C2"]) {
      const suoi = pezzi.filter(p => p.tipo === tipo);
      if (!suoi.length) { if (scelto === "entrambi") moduli.push(leggiTesto(tutto, tipo)); continue; }
      // Due volte "chi firma" nello stesso tipo di modulo: sono i moduli di due bambini.
      if (suoi.reduce((n, p) => n + (senzaAccenti(p.testo).match(/chi\s*firma/g) || []).length, 0) > 1) return { errore: "piu-moduli" };
      const inOrdine = suoi.map((p, i) => ({ p, i, posto: postoPagina(p.testo) })).sort((a, b) => a.posto - b.posto || a.i - b.i);
      moduli.push(leggiTesto(inOrdine.map(x => x.p.testo).join("\n"), tipo));
    }
    return { moduli };
  }

  // =====================================================================
  // 4. Pagine lette dal lettore (foto e scansioni): i campi hanno gli stessi nomi di quelli del PDF
  // =====================================================================

  const VOCI = [
    [/^deldella minore/, "nome del bambino"], [/^cognome e nome/, "nome di un genitore"], [/^tel/, "telefono di un genitore"],
    [/^sintomi/, "riga dei titoli delle allergie"], [/^1$/, "allergia 1"], [/^2$/, "allergia 2"],
    [/^1 2$/, "sintomi e cosa fare, allergia 1"], [/^2 2$/, "sintomi e cosa fare, allergia 2"],
    [/^34 patologie/, "intolleranze"], [/^fisica o/, "patologie"], [/^undefined 7$/, "altre informazioni"],
    [/^farmacorow/, "nome del farmaco"], [/^posologia/, "posologia del farmaco"], [/^segnali/, "segnali di allarme"],
    [/^dal$/, "attività"], [/^undefined [689]$/, "date"], [/^farmaco lauto/, "farmaco dell'auto-somministrazione"],
    [/^indicazione/, "farmaco da banco"], [/^dose e/, "farmaco da banco, per cosa"], [/^eventuali/, "farmaco da banco, dose"],
    [/^undefined 10$/, "farmaco da banco, controindicazioni"], [/^accetta|^undefined 1[234]$/, "capo incaricato o sostituto"],
    [/^incompleta$/, "documentazione incompleta"]
  ];
  const CASELLE = [
    [/^nessuna$/, "Allergie «nessuna»"], [/^nessuna 2$/, "Intolleranze «nessuna»"], [/^nessuna 3$/, "Patologie «nessuna»"],
    [/^illa minore non deve/, "«non deve assumere farmaci»"], [/^i sottoscritti chiedono che alalla/, "«chiedono che siano somministrati i farmaci»"],
    [/^farmaco salvavita/, "«farmaco salvavita»"], [/^malattia temporanea/, "«malattia temporanea»"], [/^solo per/, "«solo per l'attività»"],
    [/^i sottoscritti chiedono che illa/, "«assuma da sé il farmaco»"], [/^i sottoscritti autorizzano/, "Farmaci da banco «autorizzano»"],
    [/^i sottoscritti non autorizzano/, "Farmaci da banco «non autorizzano»"]
  ];
  const nomeVoce = (elenco, k) => (elenco.find(([re]) => re.test(k)) || [])[1] || "";
  // Campi di salute: se c'è inchiostro ma non si legge, lo si scrive nella scheda. Mai farlo sembrare vuoto.
  const SALUTE = /^(1|2|1 2|2 2|34 patologie.*|fisica o.*|farmacorow.*|posologia.*|segnali.*|indicazione.*|dose e.*|eventuali.*|undefined 10)$/;
  const NON_LETTO = "(scritto a mano, non letto: guarda il modulo)";

  // Una data letta con poca sicurezza non diventa una data: resta da inserire a mano.
  function dataLetta(testo, certezza) {
    const c = testo.replace(/\D/g, "");
    if (c.length < 4) return "";
    // Solo date vicine a oggi (un anno prima, tre dopo): "2023" al posto di "2027" è un errore di lettura.
    const oggi = Date.now(), giorno = 86400000;
    const buona = d => (certezza >= 0.85 && d && Date.parse(d) > oggi - 370 * giorno && Date.parse(d) < oggi + 1100 * giorno ? d : "");
    const d = buona(leggiData(testo.replace(/\s/g, ""))) ||
      (c.length === 8 || c.length === 6 ? buona(leggiData(`${c.slice(0, 2)}/${c.slice(2, 4)}/${c.slice(4)}`)) : "");
    return d ? d.split("-").reverse().join("/") : `${testo} ?`;
  }

  // pagine: le risposte del lettore, una per immagine. Restituisce { moduli } oppure { errore }.
  function daPagine(pagine) {
    const viste = new Map(), avvisiTutti = [], ignote = [];
    pagine.forEach((p, i) => {
      if (!p || !p.pagina) { ignote.push(i + 1); return; }
      if (!viste.has(p.pagina)) viste.set(p.pagina, []);
      viste.get(p.pagina).push({ ...p, numero: i + 1 });
    });
    if (!viste.size) return { errore: "tipo" };
    const nomeDi = p => {
      const c = p.campi["deldella minore cognome e nome"];
      return c && c.certezza > 0.6 ? chiave(c.testo).replace(/ /g, "") : "";
    };
    for (const [nome, copie] of viste) {
      if (copie.length < 2) continue;
      const nomi = copie.map(nomeDi).filter(Boolean);
      if (nomi.some(n => distanza(n, nomi[0]) > Math.max(2, nomi[0].length / 3))) return { errore: "piu-moduli" };
      if (Object.keys(copie[0].campi).length) {
        avvisiTutti.push(`La pagina ${nome.slice(3)} del ${nome.slice(0, 2)} c'è ${copie.length} volte (immagini ${copie.map(p => p.numero).join(" e ")}): ho usato la prima. Controlla che siano dello stesso bambino.`);
      }
    }
    if (ignote.length) avvisiTutti.push(`${ignote.length === 1 ? `L'immagine ${ignote[0]} non l'ho riconosciuta` : `Le immagini ${ignote.join(", ")} non le ho riconosciute`}: guardala tu, potrebbe esserci scritto qualcosa.`);

    const moduli = [];
    for (const tipo of ["C1", "C2"]) {
      const mie = ["1", "2", "3"].map(n => (viste.get(`${tipo}-${n}`) || [])[0]);
      const altre = [...viste.keys()].some(k => k.startsWith(tipo));
      if (!altre) continue;
      const avvisi = moduli.length ? [] : [...avvisiTutti];
      // "letto": così un modulo tutto vuoto non è un errore, si vede e si controlla.
      const campi = new Map([["letto", { tipo: "Tx", valore: "x" }]]);
      const manca = n => !mie[n - 1];
      const incerti = new Set(), nonVisti = new Set(), dubbie = new Set();
      for (const p of mie) {
        if (!p) continue;
        if (p.fuori && p.fuori.length) avvisi.push(`Nell'immagine ${p.numero} c'è scritto anche fuori dai campi: «${p.fuori.join("», «")}». Controlla.`);
        for (const [k, c] of Object.entries(p.campi)) {
          if (c.stato) {
            campi.set(k, { tipo: "Btn", valore: c.stato === "si" ? "On" : "Off" });
            const voce = nomeVoce(CASELLE, k);
            if (voce && (c.stato === "dubbia" || c.stato === "fuori")) dubbie.add(voce);
            continue;
          }
          const voce = nomeVoce(VOCI, k), data = tipo === "C2" && /^undefined [6789]$/.test(k);
          let testo = c.testo || "";
          if (data) testo = dataLetta(testo, c.certezza);
          else if (/^tel/.test(k)) testo = testo.replace(/\./g, "").replace(/\s+/g, " ").trim();
          else if (/^[12] 2$/.test(k)) testo = testo.replace(/(\p{L})-\s|\s-(?=\p{L})/gu, (_, a) => `${a || ""} - `);
          else if (/^(posologia|eventuali)/.test(k)) testo = testo.replace(/(^|\s)[Il|](?=\s*(?:cpr|compr|bust|fial|puff|gocc|misurin|cucch|spruzz|caps|supp|pastigl))/gi, "$11 ");
          if (SALUTE.test(k)) testo = testo.replace(/(^|[^\p{L}\d])[Il|]1([28])(?!\d)/gu, "$111$2"); // "I12" è il 112
          // Una lineetta o due segni non sono una risposta.
          const segni = Boolean(testo) && !/[\p{L}\d]/u.test(testo);
          if (segni) testo = "";
          if (c.fuori) nonVisti.add(voce);
          else if (SALUTE.test(k) && ((c.illeggibile && !segni) || (testo && c.certezza < 0.35))) { incerti.add(voce); testo = NON_LETTO; }
          else if (segni && SALUTE.test(k)) avvisi.push(`C'è solo un segno al posto di «${voce}»: guardalo sull'immagine.`);
          else if (c.illeggibile || (testo && c.certezza < 0.35)) { if (!data) incerti.add(voce); testo = ""; }
          else if (testo && c.certezza < 0.85) incerti.add(`${voce} («${testo}»)`);
          const cifre = testo.replace(/^\s*(\+|00)39/, "").replace(/\D/g, "").length;
          if (/^tel/.test(k) && testo && (cifre < 9 || cifre > 11 || (cifre !== 10 && /^\s*(?:(?:\+|00)39)?\s*3/.test(testo)))) avvisi.push(`Il telefono «${testo}» ha ${cifre} cifre: forse ne ho letta male una.`);
          campi.set(k, { tipo: "Tx", valore: testo });
        }
      }
      // "no" o "nessuna" scritto a mano al posto della casella.
      const NO = /^(no|non? ha|ness?un[aoi]?|niente|nulla|negativo)$/;
      for (const [re, casella, titolo] of [[/^1$/, "nessuna", "Allergie"], [/^34 patologie./, "nessuna 2", "Intolleranze"], [/^fisica.* 1$/, "nessuna 3", "Patologie"]]) {
        if (tipo !== "C1") break;
        const k = [...campi.keys()].find(x => re.test(x));
        if (!k || !NO.test(chiave(campi.get(k).valore))) continue;
        avvisi.push(`${titolo}: a mano c'è scritto «${campi.get(k).valore}», l'ho segnato come «nessuna».`);
        campi.get(k).valore = "";
        campi.set(casella, { tipo: "Btn", valore: "On" });
      }
      if (tipo === "C1" && manca(2)) campi.set("nessuna", { tipo: "Btn", valore: "Off" });
      const segno = tipo === "C1" ? "34 patologie" : "farmacorow1"; // la voce che dice a "interpreta" che modulo è
      if (![...campi.keys()].some(k => k.startsWith(segno))) campi.set(segno, { tipo: "Tx", valore: "" });
      const d = interpreta(campi);
      if (tipo === "C1") {
        if (manca(1)) avvisi.push("Manca la prima pagina del C1: nome, telefoni e casella «nessuna allergia» non li ho letti.");
        if (manca(2)) avvisi.push("Manca la seconda pagina del C1: allergie, intolleranze e patologie NON sono state lette.");
      } else {
        if (manca(1)) avvisi.push("Manca la prima pagina del C2: i farmaci NON sono stati letti.");
        if (manca(2)) avvisi.push("Manca la seconda pagina del C2: farmaci da banco e auto-somministrazione NON sono stati letti.");
      }
      if (nonVisti.size) avvisi.push(`Nell'immagine non si vede bene: ${[...nonVisti].filter(Boolean).join(", ")}. Controlla dall'originale.`);
      if (dubbie.size) avvisi.push(`Caselle di cui non sono sicuro (le ho lasciate vuote): ${[...dubbie].join(", ")}.`);
      if (incerti.size) avvisi.push(`Lettura incerta: ${[...incerti].filter(Boolean).join(", ")}.`);
      if (d.farmaci && d.farmaci.elenco) for (const f of d.farmaci.elenco) f.suggeriti.push("nome", "dose");
      moduli.push({ ...d, daTesto: true, daFoto: true, presi: [], avvisi: [...avvisi, ...d.avvisi] });
    }
    return { moduli };
  }

  return { leggi, immagini, leggiTesto, leggiModuli, daPagine, distanza, trovaOrari, leggiData, MAX_PAGINE };
})();
