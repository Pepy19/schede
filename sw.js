// Service worker: salva i file dell'app nel telefono, così si apre anche senza internet.
// Contiene SOLO i file dell'app, mai dati dei bambini.
// Ad ogni aggiornamento dell'app cambiare VERSIONE: alla riapertura successiva l'app si aggiorna.
"use strict";

const VERSIONE = "schede-v18";
// File temporaneo del promemoria per il Calendario: lo prepara l'app, resta solo sul telefono.
const CACHE_PROMEMORIA = "promemoria";
const FILE = [
  "./",
  "index.html",
  "style.css",
  "archivio.js",
  "pdfmoduli.js",
  "app.js",
  "manifest.webmanifest",
  "icone/icona.svg",
  "icone/icona-180.png",
  "icone/icona-512.png"
];

self.addEventListener("install", evento => {
  evento.waitUntil(
    caches.open(VERSIONE)
      // "reload": prende i file nuovi dal sito, non copie vecchie
      .then(cache => cache.addAll(FILE.map(f => new Request(f, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", evento => {
  evento.waitUntil(
    caches.keys()
      .then(nomi => Promise.all(nomi.filter(n => n !== VERSIONE && n !== CACHE_PROMEMORIA).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", evento => {
  const richiesta = evento.request;
  if (richiesta.method !== "GET" || new URL(richiesta.url).origin !== location.origin) return;

  // "promemoria.ics": il file per il Calendario preparato dall'app (mai chiesto a internet).
  if (new URL(richiesta.url).pathname.endsWith("/promemoria.ics")) {
    evento.respondWith(
      caches.open(CACHE_PROMEMORIA)
        .then(cache => cache.match(richiesta, { ignoreSearch: true }))
        .then(file => file || new Response("Promemoria non più disponibile: riprova dalla scheda.", {
          status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" }
        }))
    );
    return;
  }

  evento.respondWith(
    caches.match(richiesta, { ignoreSearch: true }).then(salvato =>
      salvato || fetch(richiesta).catch(() =>
        richiesta.mode === "navigate" ? caches.match("./") : Response.error()
      )
    )
  );
});
