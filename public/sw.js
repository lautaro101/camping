// guarda la app para que abra sin señal; prueba por internet y, si tarda más de 3 segundos, usa la copia
const CACHE = "camping-36", ARCHIVOS = ["./", "app.js", "delegado.js", "porteria.js", "inicio.js", "qrcode.js", "jsqr.js", "manifest.webmanifest", "icon-192.png", "logo.png", "emblema.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.includes("/api/")) return;
  const red = fetch(e.request).then(r => { if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); } return r; });
  const lenta = new Promise(ok => setTimeout(ok, 3000));
  e.waitUntil(red.catch(() => {}));
  e.respondWith(Promise.race([red.catch(() => null), lenta]).then(r => r || caches.match(e.request).then(c => c || red)));
});
async function mostrarAviso() {
  let texto = "";
  try {
    const s = await self.registration.pushManager.getSubscription();
    texto = (await (await fetch("api/novedad", { method: "POST", body: JSON.stringify({ endpoint: s.endpoint }) })).json()).texto;
  } catch {}
  await self.registration.showNotification("Camping", { body: texto || "Hay novedades. Abrí la app para verlas.", icon: "icon-192.png", tag: texto || "registro" });
}
self.addEventListener("push", e => e.waitUntil(mostrarAviso()));
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: "window" }).then(c => c[0] ? c[0].focus() : self.clients.openWindow("./"))); });
