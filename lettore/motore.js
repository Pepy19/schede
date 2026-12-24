// Il lettore dell'app: legge sul telefono le pagine fotografate o scansionate dei moduli C1 e C2.
// 1. trova le righe di testo; 2. dalle scritte stampate capisce che pagina è e com'è messa (storta, girata, in prospettiva);
// 3. ritaglia ogni campo al suo posto, legge la scrittura e guarda se le caselle sono barrate.
// Non manda niente a internet e non salva niente. Lavora dentro lavoro.js, per non bloccare l'app.
"use strict";

const Motore = (() => {
  let ort, trova, leggi, LETTERE, PAGINE;
  let soloNumeri = null, soloDate = null, soloItaliano = null;

  async function prepara(opzioni) {
    ({ ort, trova, leggi, lettere: LETTERE, pagine: PAGINE } = opzioni);
    const insieme = ammessi => LETTERE.map((l, i) => i === 0 || ammessi.includes(l));
    soloNumeri = insieme("0123456789 +/.-");
    soloDate = insieme("0123456789 /.-");
    soloItaliano = LETTERE.map((l, i) => i === 0 || /^[ -~àèéìòùÀÈÉÌÒÙ’–—°½]$/.test(l));
  }

  // ---------- Immagini: { w, h, d } con d in RGBA ----------

  function gira(im, gradi) {
    if (!gradi) return im;
    const { w, h } = im, s = new Uint32Array(im.d.buffer, im.d.byteOffset, w * h);
    const W = gradi === 180 ? w : h, H = gradi === 180 ? h : w, o = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = gradi === 90 ? x * W + (h - 1 - y) : gradi === 180 ? (h - 1 - y) * W + (w - 1 - x) : (w - 1 - x) * W + y;
      o[k] = s[y * w + x];
    }
    return { w: W, h: H, d: new Uint8ClampedArray(o.buffer) };
  }

  // Un punto dell'immagine, sfumato tra i quattro vicini. Fuori dal foglio: il bordo.
  function punto(im, x, y, c) {
    const { w, h, d } = im;
    x = x < 0 ? 0 : x > w - 1 ? w - 1 : x;
    y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
    const x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0, fx = x - x0, fy = y - y0;
    return (d[(y0 * w + x0) * 4 + c] * (1 - fx) + d[(y0 * w + x1) * 4 + c] * fx) * (1 - fy) +
      (d[(y1 * w + x0) * 4 + c] * (1 - fx) + d[(y1 * w + x1) * 4 + c] * fx) * fy;
  }

  // ---------- 1. Dove sono le righe di testo ----------

  async function trovaRighe(im) {
    const scala = Math.min(1, 1280 / Math.max(im.w, im.h));
    const W = Math.max(32, Math.round(im.w * scala / 32) * 32), H = Math.max(32, Math.round(im.h * scala / 32) * 32);
    const sx = im.w / W, sy = im.h / H, dati = new Float32Array(3 * W * H);
    const media = [0.406, 0.456, 0.485], dev = [0.225, 0.224, 0.229];
    const n = Math.max(1, Math.round(sx)); // rimpicciolendo si fa la media, se no i tratti sottili spariscono
    for (let c = 0; c < 3; c++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v += punto(im, (x + (i + 0.5) / n) * sx - 0.5, (y + (j + 0.5) / n) * sy - 0.5, 2 - c);
      dati[c * W * H + y * W + x] = (v / (n * n) / 255 - media[c]) / dev[c];
    }
    const uscita = await trova.run({ [trova.inputNames[0]]: new ort.Tensor("float32", dati, [1, 3, H, W]) });
    const p = uscita[trova.outputNames[0]].data, visto = new Uint8Array(W * H), pila = [], macchie = [];
    for (let k = 0; k < W * H; k++) {
      if (visto[k] || p[k] < 0.3) continue;
      visto[k] = 1; pila.push(k);
      const punti = [];
      let somma = 0;
      while (pila.length) {
        const q = pila.pop(), x = q % W;
        punti.push(q); somma += p[q];
        for (const [r, si] of [[q - 1, x > 0], [q + 1, x < W - 1], [q - W, q >= W], [q + W, q < W * (H - 1)]]) {
          if (si && !visto[r] && p[r] >= 0.3) { visto[r] = 1; pila.push(r); }
        }
      }
      if (punti.length < 24 || somma / punti.length < 0.5) continue;
      let mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
      for (const q of punti) { mx += q % W; my += (q / W) | 0; }
      mx /= punti.length; my /= punti.length;
      for (const q of punti) { const a = q % W - mx, b = ((q / W) | 0) - my; xx += a * a; yy += b * b; xy += a * b; }
      macchie.push({ punti, mx, my, angolo: 0.5 * Math.atan2(2 * xy, xx - yy), lunga: Math.sqrt(xx + yy) / Math.sqrt(punti.length) });
    }
    if (!macchie.length) return [];
    // Le parole corte prendono la pendenza delle righe lunghe.
    const lunghe = macchie.slice().sort((a, b) => b.lunga - a.lunga).slice(0, 15).map(m => m.angolo).sort((a, b) => a - b);
    const tipico = lunghe[lunghe.length >> 1], limite = macchie.map(m => m.lunga).sort((a, b) => b - a)[Math.min(15, macchie.length - 1)];
    return macchie.map(m => {
      const a = m.lunga >= limite && Math.abs(Math.sin(m.angolo - tipico)) < 0.15 ? m.angolo : tipico, ux = Math.cos(a), uy = Math.sin(a);
      let s0 = 1e9, s1 = -1e9, t0 = 1e9, t1 = -1e9;
      for (const q of m.punti) {
        const x = q % W - m.mx, y = ((q / W) | 0) - m.my, s = x * ux + y * uy, t = y * ux - x * uy;
        if (s < s0) s0 = s; if (s > s1) s1 = s; if (t < t0) t0 = t; if (t > t1) t1 = t;
      }
      const l = s1 - s0 + 1, alt = t1 - t0 + 1, piu = l * alt * 1.5 / (2 * (l + alt));
      s0 -= piu; s1 += piu; t0 -= piu; t1 += piu;
      const P = (s, t) => [(m.mx + s * ux - t * uy + 0.5) * sx, (m.my + s * uy + t * ux + 0.5) * sy];
      const tm = (t0 + t1) / 2, [ax, ay] = P(s0, tm), [bx, by] = P(s1, tm);
      return { ax, ay, bx, by, alta: (t1 - t0) * sy, larga: Math.hypot(bx - ax, by - ay) };
    }).filter(r => r.larga > 6 && r.alta > 5);
  }

  // Ritaglia una riga (anche storta) e la mette diritta.
  function ritaglia(im, r) {
    const W = Math.max(8, Math.round(r.larga)), H = Math.max(8, Math.round(r.alta)), d = new Uint8ClampedArray(W * H * 4);
    const ux = (r.bx - r.ax) / W, uy = (r.by - r.ay) / W;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = y + 0.5 - H / 2, X = r.ax + ux * (x + 0.5) - uy * t - 0.5, Y = r.ay + uy * (x + 0.5) + ux * t - 0.5, k = (y * W + x) * 4;
      d[k] = punto(im, X, Y, 0); d[k + 1] = punto(im, X, Y, 1); d[k + 2] = punto(im, X, Y, 2); d[k + 3] = 255;
    }
    return { w: W, h: H, d };
  }

  // ---------- 2. Leggere una riga ----------

  async function leggiPezzo(im, x0, x1, allarga, ammessi) {
    const W = Math.max(48, Math.min(2400, Math.round((x1 - x0) * 48 / im.h * allarga))), dati = new Float32Array(3 * W * 48);
    const sx = (x1 - x0) / W, sy = im.h / 48, n = Math.max(1, Math.round(sy)), nx = Math.max(1, Math.round(sx));
    for (let c = 0; c < 3; c++) for (let y = 0; y < 48; y++) for (let x = 0; x < W; x++) {
      let v = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < nx; i++) v += punto(im, x0 + (x + (i + 0.5) / nx) * sx - 0.5, (y + (j + 0.5) / n) * sy - 0.5, 2 - c);
      dati[c * W * 48 + y * W + x] = v / (n * nx) / 127.5 - 1;
    }
    const uscita = await leggi.run({ [leggi.inputNames[0]]: new ort.Tensor("float32", dati, [1, 3, 48, W]) });
    const t = uscita[leggi.outputNames[0]], [, passi, quante] = t.dims;
    let testo = "", somma = 0, scritte = 0, prima = 0;
    for (let i = 0; i < passi; i++) {
      let k = 0, m = -1;
      for (let j = 0; j < quante; j++) {
        const v = t.data[i * quante + j];
        if (v > m && (!ammessi || ammessi[j])) { m = v; k = j; }
      }
      if (k && k !== prima) { testo += LETTERE[k]; somma += m; scritte++; }
      prima = k;
    }
    return { testo, somma, scritte };
  }

  // Le righe lunghe si dividono nei punti vuoti: intere vengono lette male.
  function tagli(im, massimo) {
    const parti = Math.ceil(im.w / im.h / massimo);
    if (parti < 2) return [0, im.w];
    const buio = new Float32Array(im.w), largo = Math.max(1, im.h >> 3);
    for (let x = 0; x < im.w; x++) { let s = 0; for (let y = 0; y < im.h; y++) s += 255 - im.d[(y * im.w + x) * 4 + 1]; buio[x] = s; }
    const esito = [0];
    for (let i = 1; i < parti; i++) {
      const c = im.w * i / parti, r = im.w / parti * 0.3;
      let meglio = Math.round(c), minimo = Infinity;
      for (let x = Math.round(c - r); x < c + r; x++) {
        let s = 0;
        for (let j = -largo; j <= largo; j++) s += buio[Math.min(im.w - 1, Math.max(0, x + j))];
        if (s < minimo) { minimo = s; meglio = x; }
      }
      esito.push(meglio);
    }
    return [...esito, im.w];
  }

  async function leggiRiga(im, { larghezze = [1], ammessi = null } = {}) {
    let meglio = { testo: "", certezza: 0 };
    for (const allarga of larghezze) {
      const x = tagli(im, 9 / allarga);
      let testo = [], somma = 0, scritte = 0;
      for (let i = 1; i < x.length; i++) {
        const p = await leggiPezzo(im, x[i - 1], x[i], allarga, ammessi);
        testo.push(p.testo.trim()); somma += p.somma; scritte += p.scritte;
      }
      const certezza = scritte ? somma / scritte : 0;
      if (certezza > meglio.certezza) meglio = { testo: testo.filter(Boolean).join(" ").trim(), certezza };
      if (certezza > 0.97) break; // letta bene: inutile riprovare
    }
    return meglio;
  }

  // ---------- 3. Che pagina è, e com'è messa ----------

  const semplice = t => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

  function simile(a, b) {
    if (Math.abs(a.length - b.length) > Math.max(a.length, b.length) * 0.2) return 0;
    let riga = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const nuova = [i];
      for (let j = 1; j <= b.length; j++) nuova[j] = Math.min(riga[j] + 1, nuova[j - 1] + 1, riga[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      riga = nuova;
    }
    return 1 - riga[b.length] / Math.max(a.length, b.length);
  }

  // Trasformazione modulo -> immagine che fa combaciare le coppie [x, y, X, Y] (minimi quadrati).
  function risolvi(coppie, prospettiva) {
    const n = prospettiva ? 8 : 6, A = Array.from({ length: n }, () => new Float64Array(n + 1));
    const K = 1 / 600, S = 1 / 1500;
    const aggiungi = (r, v) => { for (let i = 0; i < n; i++) if (r[i]) for (let j = 0; j <= n; j++) A[i][j] += r[i] * (j < n ? r[j] : v); };
    for (let [x, y, X, Y] of coppie) {
      x *= K; y *= K; X *= S; Y *= S;
      const a = [x, y, 1, 0, 0, 0], b = [0, 0, 0, x, y, 1];
      if (prospettiva) { a.push(-x * X, -y * X); b.push(-x * Y, -y * Y); }
      aggiungi(a, X); aggiungi(b, Y);
    }
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
      if (Math.abs(A[p][i]) < 1e-9) return null;
      [A[i], A[p]] = [A[p], A[i]];
      for (let j = 0; j < n; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k <= n; k++) A[j][k] -= f * A[i][k]; }
    }
    const m = A.map((r, i) => r[n] / r[i]);
    if (!prospettiva) m.push(0, 0);
    return (x, y) => {
      const q = m[6] * x * K + m[7] * y * K + 1;
      return [(m[0] * x * K + m[1] * y * K + m[2]) / q / S, (m[3] * x * K + m[4] * y * K + m[5]) / q / S];
    };
  }

  // Le righe lette contro le scritte stampate di ogni pagina: vince la pagina con più righe al posto giusto.
  function riconosci(righe) {
    let meglio = null;
    let seme = 7;
    const caso = n => { seme = (seme * 1103515245 + 12345) % 2147483648; return Math.floor(seme / 2147483648 * n); };
    for (const pagina of PAGINE) {
      const coppie = [];
      for (const r of righe) {
        if (!r.chiave || r.chiave.length < 8) continue;
        for (const s of pagina.scritte) if (simile(r.chiave, s.chiave) >= 0.8) coppie.push({ r, s });
      }
      if (coppie.length < 4) continue;
      const larga = Math.max(...coppie.map(c => c.r.larga / (c.s.b - c.s.a))), soglia = 7 * larga;
      const punti = c => [[c.s.a, c.s.ya, c.r.ax, c.r.ay], [c.s.b, c.s.yb, c.r.bx, c.r.by]];
      const dentro = (f, max) => {
        const usate = new Map();
        for (const c of coppie) {
          const e = Math.max(...punti(c).map(([x, y, X, Y]) => { const [a, b] = f(x, y); return Math.hypot(a - X, b - Y); }));
          if (e < max && (!usate.has(c.s) || usate.get(c.s).e > e)) usate.set(c.s, { ...c, e });
        }
        return [...usate.values()];
      };
      let buone = [];
      for (let giro = 0; giro < 250; giro++) {
        const a = coppie[caso(coppie.length)], b = coppie[caso(coppie.length)];
        if (Math.abs(a.s.ya - b.s.ya) < 60) continue;
        const f = risolvi([...punti(a), ...punti(b)], false);
        const g = f ? dentro(f, soglia * 2.5) : [];
        if (g.length > buone.length) buone = g;
      }
      if (buone.length < 4) continue;
      let f = null;
      for (const max of [soglia * 1.5, soglia, soglia * 0.7]) {
        f = risolvi(buone.flatMap(punti), buone.length >= 7);
        if (!f) break;
        buone = dentro(f, max);
        if (buone.length < 4) break;
      }
      if (!f || buone.length < 4) continue;
      const y = buone.map(c => c.s.ya), estesa = Math.max(...y) - Math.min(...y);
      if (estesa < 150) continue;
      if (!meglio || buone.length > meglio.quante) meglio = { pagina, f, buone, quante: buone.length, estesa, altre: meglio ? meglio.quante : 0 };
      else meglio.altre = Math.max(meglio.altre, buone.length);
    }
    if (!meglio) return null;
    // Il foglio può essere curvo: intorno a ogni scritta si corregge il piccolo errore che resta.
    const errori = meglio.buone.flatMap(({ s, r }) => [[s.a, s.ya, r.ax, r.ay], [s.b, s.yb, r.bx, r.by]].map(([x, y, X, Y]) => {
      const [a, b] = meglio.f(x, y);
      return [x, y, X - a, Y - b];
    }));
    meglio.dove = (x, y) => {
      let [X, Y] = meglio.f(x, y), p = 1 / 2500, ex = 0, ey = 0;
      for (const [a, b, c, d] of errori) { const v = 1 / ((a - x) ** 2 / 9 + (b - y) ** 2 + 60); p += v; ex += c * v; ey += d * v; }
      return [X + ex / p, Y + ey / p];
    };
    return meglio;
  }

  // ---------- 4. I campi ----------

  // Un rettangolo del modulo (in punti) raddrizzato, in grigio.
  function pezzoModulo(im, dove, x0, y0, x1, y1, scala) {
    const w = Math.max(4, Math.round((x1 - x0) * scala)), h = Math.max(4, Math.round((y1 - y0) * scala)), g = new Float32Array(w * h);
    const passo = 16, colonne = Math.ceil(w / passo) + 1, righe = Math.ceil(h / passo) + 1, nodi = [];
    for (let j = 0; j < righe; j++) for (let i = 0; i < colonne; i++) nodi.push(dove(x0 + i * passo / scala, y0 + j * passo / scala));
    let fuori = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = x / passo | 0, j = y / passo | 0, a = x / passo - i, b = y / passo - j, k = j * colonne + i;
      const m = c => (nodi[k][c] * (1 - a) + nodi[k + 1][c] * a) * (1 - b) + (nodi[k + colonne][c] * (1 - a) + nodi[k + colonne + 1][c] * a) * b;
      const X = m(0), Y = m(1);
      if (X < 0 || Y < 0 || X > im.w || Y > im.h) fuori++;
      g[y * w + x] = punto(im, X, Y, 0) * 0.3 + punto(im, X, Y, 1) * 0.59 + punto(im, X, Y, 2) * 0.11;
    }
    return { w, h, g, fuori: fuori / (w * h) };
  }

  // Quanto è scuro ogni punto rispetto alla carta intorno (0 = carta, 1 = nero): così ombre e celle grigie non contano.
  function inchiostro({ w, h, g }) {
    const lato = 24, W = Math.ceil(w / lato), H = Math.ceil(h / lato), carta = new Float32Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const v = [];
      for (let y = Math.max(0, j * lato - 12); y < Math.min(h, (j + 1) * lato + 12); y += 2) for (let x = Math.max(0, i * lato - 12); x < Math.min(w, (i + 1) * lato + 12); x += 2) v.push(g[y * w + x]);
      v.sort((a, b) => a - b);
      carta[j * W + i] = v[Math.floor(v.length * 0.8)] || 255;
    }
    const o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = Math.min(W - 1, Math.max(0, x / lato - 0.5)), Y = Math.min(H - 1, Math.max(0, y / lato - 0.5));
      const i = X | 0, j = Y | 0, a = X - i, b = Y - j, i1 = Math.min(W - 1, i + 1), j1 = Math.min(H - 1, j + 1);
      const c = (carta[j * W + i] * (1 - a) + carta[j * W + i1] * a) * (1 - b) + (carta[j1 * W + i] * (1 - a) + carta[j1 * W + i1] * a) * b;
      o[y * w + x] = Math.max(0, 1 - g[y * w + x] / Math.max(30, c));
    }
    return o;
  }

  const SCALA = 3.4; // punti dell'immagine per ogni punto del modulo
  const BUIO = 0.17;

  // Pulisce il ritaglio di un campo: via la riga stampata, i bordi della tabella e i pezzi delle righe vicine.
  function pulisciCampo(pezzo, alto, basso) {
    const { w, h } = pezzo, o = inchiostro(pezzo), scuro = new Uint8Array(w * h);
    for (let k = 0; k < w * h; k++) scuro[k] = o[k] > BUIO ? 1 : 0;
    const via = new Uint8Array(w * h);
    // Tratti orizzontali lunghi e sottili (possono scendere di un punto ogni tanto).
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!scuro[y * w + x] || (x && scuro[y * w + x - 1])) continue;
      let X = x, Y = y;
      const passi = [];
      for (;;) {
        passi.push(Y * w + X);
        if (++X >= w) break;
        if (scuro[Y * w + X]) continue;
        if (Y + 1 < h && scuro[(Y + 1) * w + X]) Y++;
        else if (Y && scuro[(Y - 1) * w + X]) Y--;
        else break;
      }
      if (passi.length < 50 || Math.abs(Y - y) > passi.length * 0.06) continue;
      for (const k of passi) {
        let su = k, giu = k;
        while (su - w >= 0 && scuro[su - w] && k - su < 7 * w) su -= w;
        while (giu + w < w * h && scuro[giu + w] && giu - k < 7 * w) giu += w;
        if ((giu - su) / w < 6) for (let q = su; q <= giu; q += w) via[q] = 1;
      }
    }
    // Bordi verticali della tabella.
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let y = 0; y < h; y++) n += scuro[y * w + x];
      if (n > h * 0.93 && (x < 14 || x > w - 14)) for (let y = 0; y < h; y++) via[y * w + x] = 1;
    }
    for (let k = 0; k < w * h; k++) if (via[k]) scuro[k] = 0;
    // Macchie: si tolgono i puntini e quello che sta nel margine sopra o sotto.
    let alta = 0; // la lettera più alta: se manca, sono solo resti delle righe stampate
    const riga = via.slice(), visto = new Uint8Array(w * h), pila = [];
    for (let k0 = 0; k0 < w * h; k0++) {
      if (!scuro[k0] || visto[k0]) continue;
      const m = [];
      let y0 = h, y1 = 0, accanto = 0;
      visto[k0] = 1; pila.push(k0);
      while (pila.length) {
        const k = pila.pop(), x = k % w, y = (k / w) | 0;
        m.push(k); if ((x && riga[k - 1]) || (x < w - 1 && riga[k + 1])) accanto++; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const q = k + j * w + i;
          if (x + i >= 0 && x + i < w && q >= 0 && q < w * h && scuro[q] && !visto[q]) { visto[q] = 1; pila.push(q); }
        }
      }
      const centro = (y0 + y1) / 2;
      if (m.length < 7 || (accanto && y1 - y0 < 9) || (y0 === 0 && centro < alto) || y1 < alto || (centro < alto && y1 - y0 < 12) ||
          (y1 === h - 1 && centro > basso) || y0 > basso + 3) for (const k of m) { scuro[k] = 0; via[k] = 1; }
      else alta = Math.max(alta, y1 - y0);
    }
    let x0 = w, x1 = -1, y0 = h, y1 = -1, quanto = 0;
    const perRiga = new Uint32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (scuro[y * w + x]) {
      quanto++; perRiga[y]++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // Immagine pulita: carta bianca e solo l'inchiostro rimasto (con il suo bordo sfumato).
    const d = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (via[k] || o[k] < 0.04) continue;
      const v = 255 * (1 - Math.min(1, o[k] * 1.25));
      d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = v;
    }
    return { im: { w, h, d }, x0, x1, y0, y1, quanto, alta, perRiga };
  }

  function sottoImmagine(im, x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(im.w, x1); y1 = Math.min(im.h, y1);
    const w = x1 - x0, h = y1 - y0, d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) d.set(im.d.subarray(((y0 + y) * im.w + x0) * 4, ((y0 + y) * im.w + x1) * 4), y * w * 4);
    return { w, h, d };
  }

  async function leggiCampo(im, dove, c) {
    const [x0, y0, x1, y1] = c.zona, pezzo = pezzoModulo(im, dove, x0, y0, x1, y1, SCALA);
    if (pezzo.fuori > 0.15) return { testo: "", certezza: 0, fuori: true };
    const p = pulisciCampo(pezzo, (c.r[1] - y0) * SCALA, (c.r[3] - y0) * SCALA);
    if (p.quanto < 45 || p.alta < 10 || p.x1 - p.x0 < 6 || p.y1 - p.y0 < 6) return { testo: "", certezza: 1 };
    // Due righe scritte nella stessa casella: si leggono una per volta.
    let righe = [[p.y0, p.y1]];
    if (p.y1 - p.y0 > 34) {
      let meglio = -1, minimo = Infinity;
      for (let y = p.y0 + 13; y < p.y1 - 13; y++) if (p.perRiga[y] < minimo) { minimo = p.perRiga[y]; meglio = y; }
      if (meglio > 0 && minimo <= (p.x1 - p.x0) * 0.004) righe = [[p.y0, meglio], [meglio, p.y1]];
    }
    const lette = [];
    for (const [a, b] of righe) {
      const riga = sottoImmagine(p.im, p.x0 - 6, a - 5, p.x1 + 7, b + 6);
      lette.push(await leggiRiga(riga, { larghezze: [1.25, 1, 1.5], ammessi: c.come === "tel" ? soloNumeri : c.come === "data" ? soloDate : soloItaliano }));
    }
    // Un pezzo letto malissimo accanto a uno letto bene è una sbavatura: si toglie, ma il campo resta incerto.
    const bene = lette.filter(r => r.certezza >= 0.5), tenute = bene.length && Math.max(...bene.map(r => r.certezza)) >= 0.8 ? bene : lette;
    let certezza = Math.min(...tenute.map(r => r.certezza));
    if (tenute.length < lette.length) certezza = Math.min(certezza, 0.79);
    const testi = tenute.map(r => r.testo);
    const testo = testi.join(" ").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
    return { testo, certezza, illeggibile: !testo };
  }

  // Una casella: si cerca il quadratino stampato vicino al suo posto e si guarda quanto inchiostro c'è dentro.
  function guardaCasella(im, dove, r) {
    const S = 4, M = 9, cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, L = 8;
    const pezzo = pezzoModulo(im, dove, cx - L / 2 - M, cy - L / 2 - M, cx + L / 2 + M, cy + L / 2 + M, S);
    if (pezzo.fuori > 0.1) return { stato: "fuori", dentro: 0 };
    const { w, h } = pezzo, o = inchiostro(pezzo), v = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : Math.min(0.6, o[y * w + x]));
    let meglio = { p: -1 };
    for (let lato = 27; lato <= 34; lato++) for (let y = 14; y + lato < h - 14; y += 1) for (let x = 14; x + lato < w - 14; x += 1) {
      const lati = [0, 0, 0, 0];
      for (let k = 0; k <= lato; k += 2) {
        lati[0] += Math.max(v(x + k, y), v(x + k, y + 1)); lati[1] += Math.max(v(x + k, y + lato), v(x + k, y + lato - 1));
        lati[2] += Math.max(v(x, y + k), v(x + 1, y + k)); lati[3] += Math.max(v(x + lato, y + k), v(x + lato - 1, y + k));
      }
      const n = lato / 2 + 1, p = Math.min(...lati) / n + (lati[0] + lati[1] + lati[2] + lati[3]) / n / 8
        - (Math.abs(x + lato / 2 - w / 2) + Math.abs(y + lato / 2 - h / 2)) * 0.002;
      if (p > meglio.p) meglio = { p, x, y, lato };
    }
    let n = 0, pieni = 0;
    const m = 6;
    for (let y = meglio.y + m; y <= meglio.y + meglio.lato - m; y++) for (let x = meglio.x + m; x <= meglio.x + meglio.lato - m; x++) { n++; if (v(x, y) > 0.2) pieni++; }
    const dentro = pieni / n;
    const stato = meglio.p < 0.12 ? "dubbia" : dentro > 0.12 ? "si" : dentro > 0.035 ? "dubbia" : "no";
    return { stato, dentro, quadro: meglio.p };
  }

  // ---------- Una pagina intera ----------

  // { pagina: "C1-1", campi: { nome: { testo, certezza } | { stato } }, fuori: [testi scritti fuori dai campi] }
  // oppure { pagina: "", testo } se non è riconosciuta.
  async function leggiPagina(originale, avanza = () => {}) {
    let scelta = null, testi = [];
    const giri = [0, 180, 90, 270];
    let prima = null;
    for (let i = 0; i < 4 && !scelta; i++) {
      if (i === 0) {
        prima = await trovaRighe(originale);
        const alte = prima.filter(r => Math.abs(r.by - r.ay) > Math.abs(r.bx - r.ax)).length;
        if (alte > prima.length / 2) giri.splice(0, 4, 90, 270, 0, 180);
      }
      const im = gira(originale, giri[i]), righe = giri[i] === 0 ? prima : await trovaRighe(im);
      righe.sort((a, b) => b.larga - a.larga);
      let ok = null;
      for (let k = 0; k < righe.length; k += 10) {
        for (const r of righe.slice(k, k + 10)) {
          const l = await leggiRiga(ritaglia(im, r));
          r.testo = l.testo; r.certezza = l.certezza; r.chiave = semplice(l.testo);
        }
        const lette = righe.slice(0, k + 10);
        ok = riconosci(lette);
        if (ok && ok.quante >= 10 && ok.estesa > 420 && ok.quante >= ok.altre + 4) break;
        // Foglio girato: le prime righe non dicono niente, si prova un altro verso.
        if (!ok && k >= 10 && i < 3 && lette.filter(r => r.certezza > 0.85 && r.chiave.length > 7).length < 4) break;
      }
      if (ok && ok.quante >= 5 && ok.quante > ok.altre) scelta = { ...ok, im, righe };
      const lette = righe.filter(r => r.testo && r.certezza > 0.6);
      if (lette.reduce((n, r) => n + r.testo.length, 0) > testi.reduce((n, r) => n + r.testo.length, 0)) testi = lette;
    }
    if (!scelta) {
      testi.sort((a, b) => (a.ay + a.by) - (b.ay + b.by));
      return { pagina: "", testo: testi.map(r => r.testo).join("\n") };
    }
    const { pagina, dove, im, righe } = scelta, campi = {}, scrittiFuori = [];
    avanza();
    for (const c of pagina.campi) campi[c.nome] = c.come === "casella" ? guardaCasella(im, dove, c.r) : await leggiCampo(im, dove, c);

    // Scritte a mano fuori dai campi: non si buttano, si segnalano.
    if (pagina.campi.length) {
      const griglia = (r, k) => [r.ax + (r.bx - r.ax) * k / 8, r.ay + (r.by - r.ay) * k / 8];
      const zone = [...pagina.scritte.map(s => [s.a - 4, Math.min(s.ya, s.yb) - s.alta / 2 - 2, s.b + 4, Math.max(s.ya, s.yb) + s.alta / 2 + 2]),
        ...pagina.campi.map(c => c.zona || [c.r[0] - 8, c.r[1] - 8, c.r[2] + 8, c.r[3] + 8]), ...pagina.ignora];
      const inversa = risolvi(scelta.buone.flatMap(({ s, r }) => [[r.ax, r.ay, s.a, s.ya], [r.bx, r.by, s.b, s.yb]]), scelta.quante >= 7);
      for (const r of righe) {
        if (!inversa) break;
        let liberi = 0;
        for (let k = 0; k <= 8; k++) {
          const [x, y] = inversa(...griglia(r, k));
          if (x > 20 && x < 580 && y > 40 && y < 800 && !zone.some(z => x >= z[0] && x <= z[2] && y >= z[1] && y <= z[3])) liberi++;
        }
        if (liberi < 6) continue;
        const l = await leggiRiga(ritaglia(im, r), { larghezze: [1.25, 1, 1.5], ammessi: soloItaliano });
        if (l.testo.replace(/[^\p{L}\d]/gu, "").length >= 2) scrittiFuori.push(l.testo);
      }
    }
    return { pagina: pagina.nome, campi, fuori: scrittiFuori, quante: scelta.quante };
  }

  return { prepara, leggiPagina, gira, riconosci, pezzoModulo, pulisciCampo, SCALA, trovaRighe, leggiRiga, ritaglia, semplice };
})();

if (typeof module !== "undefined") module.exports = Motore;
