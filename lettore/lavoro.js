// Il lettore lavora qui, a parte, così l'app non si blocca mentre legge.
// Riceve i punti dell'immagine di una pagina e risponde con quello che c'è scritto. Niente internet, niente salvato.
"use strict";
importScripts("ort.wasm.min.js", "motore.js", "moduli.js");

const pronto = (async () => {
  const prendi = async nome => {
    const r = await fetch(nome);
    if (!r.ok) throw new Error(`manca ${nome}`);
    return r;
  };
  const [motore, trova, leggi, lettere] = await Promise.all([
    prendi("ort-wasm-simd-threaded.wasm").then(r => r.arrayBuffer()), prendi("trova.onnx").then(r => r.arrayBuffer()),
    prendi("leggi.onnx").then(r => r.arrayBuffer()), prendi("lettere.json").then(r => r.json())
  ]);
  ort.env.logLevel = "error";
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("./", self.location.href).href;
  ort.env.wasm.wasmBinary = motore;
  const opzioni = { executionProviders: ["wasm"], enableMemPattern: false, logSeverityLevel: 3 };
  await Motore.prepara({
    ort, lettere, pagine: PAGINE_MODULI,
    trova: await ort.InferenceSession.create(new Uint8Array(trova), opzioni),
    leggi: await ort.InferenceSession.create(new Uint8Array(leggi), opzioni)
  });
})();
pronto.then(() => postMessage({ pronto: true }), e => postMessage({ guasto: String((e && e.message) || e) }));

self.onmessage = async ({ data }) => {
  try {
    await pronto;
    postMessage({ id: data.id, esito: await Motore.leggiPagina({ w: data.w, h: data.h, d: new Uint8ClampedArray(data.d) }) });
  } catch (e) {
    postMessage({ id: data.id, errore: String((e && e.message) || e) });
  }
};
