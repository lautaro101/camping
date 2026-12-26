// celular o PC: se decide por si la pantalla se toca
const movil = matchMedia("(pointer: coarse)").matches, instalada = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
document.documentElement.classList.add(movil ? "movil" : "pc");
// en el celular, desde el navegador, se ofrece instalarla
function ofrecerInstalar(pedido) {
  if (!movil || instalada || guardado("sinInstalar")) return;
  $("#instalar")?.remove();
  const iphone = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!pedido && !iphone) return;
  document.body.insertAdjacentHTML("beforeend", `<div class="caja" id="instalar"><b>Instalá Camping en tu celular</b><small>${iphone ? "Tocá Compartir y después «Agregar a inicio»." : "Se abre a pantalla completa, como cualquier app."}</small>${pedido ? '<button class="pri" id="inst">Instalar</button>' : ""}<button id="luego">Ahora no</button></div>`);
  tocar("#inst", async () => { await pedido.prompt(); $("#instalar").remove(); });
  tocar("#luego", () => { guardar("sinInstalar", true); $("#instalar").remove(); });
}
addEventListener("beforeinstallprompt", e => { e.preventDefault(); ofrecerInstalar(e); });
ofrecerInstalar();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
navigator.storage?.persist?.();   // que el celular no borre la lista por falta de espacio
inicio();

/* ---------- aviso de actualización ---------- */
// al publicar cambios, subí este número y poné el mismo en public/version.txt
const VERSION = "20";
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
