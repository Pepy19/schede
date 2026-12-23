// Service worker: salva i file dell'app nel telefono, così si apre anche senza internet.
// Contiene SOLO i file dell'app, mai dati dei bambini.
// Ad ogni aggiornamento dell'app cambiare VERSIONE: alla riapertura successiva l'app si aggiorna.
"use strict";

const VERSIONE = "schede-v4";
const FILE = [
  "./",
  "index.html",
  "style.css",
  "cassaforte.js",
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
      .then(nomi => Promise.all(nomi.filter(n => n !== VERSIONE).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", evento => {
  const richiesta = evento.request;
  if (richiesta.method !== "GET" || new URL(richiesta.url).origin !== location.origin) return;

  evento.respondWith(
    caches.match(richiesta, { ignoreSearch: true }).then(salvato =>
      salvato || fetch(richiesta).catch(() =>
        richiesta.mode === "navigate" ? caches.match("./") : Response.error()
      )
    )
  );
});
