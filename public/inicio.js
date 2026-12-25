if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
navigator.storage?.persist?.();   // que el celular no borre la lista por falta de espacio
inicio();

/* ---------- aviso de actualización ---------- */
// al publicar cambios, subí este número y poné el mismo en public/version.txt
const VERSION = "10";
async function revisarVersion() {
  // no interrumpe un cobro ni un escaneo en curso
  if ($("#actualizacion") || $("#cobro") || camara) return;
  try {
    const r = await fetch("version.txt", { cache: "no-store" }), v = (await r.text()).trim();
    if (!r.ok || !/^\d+$/.test(v) || +v <= +VERSION || $("#cobro") || camara) return;
    document.body.insertAdjacentHTML("beforeend", `<div id="actualizacion" role="alertdialog" aria-modal="true" style="position:fixed;inset:0;z-index:10;background:var(--papel);display:grid;place-content:center;text-align:center;padding:24px"><h1>Hay una actualización</h1><p>Tenés que actualizar la app para seguir.</p><button class="pri" id="recargar">Actualizar</button></div>`);
    $("#recargar").onclick = () => location.reload();
  } catch {}   // sin señal se sigue usando la versión actual
}
addEventListener("visibilitychange", () => { if (!document.hidden) revisarVersion(); });
addEventListener("online", revisarVersion);
setInterval(revisarVersion, 60000);
revisarVersion();
