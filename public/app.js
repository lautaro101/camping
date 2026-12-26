const $ = s => document.querySelector(s), app = $("#app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fecha = t => new Date(t).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
const guardado = k => { try { return JSON.parse(localStorage.getItem("camping_" + k)); } catch { return null; } };
const guardar = (k, v) => { try { v == null ? localStorage.removeItem("camping_" + k) : localStorage.setItem("camping_" + k, JSON.stringify(v)); } catch {} };
const ESTADOS = { pendiente: "Pendiente de aprobación", aprobada: "Habilitada", rechazada: "Rechazada", baja: "Dada de baja" };
let sesion = guardado("sesion"), camara = null, reloj = null;
// en pantalla solo se ven los últimos 3 números del DNI
const ocultar = d => d ? "•••••" + String(d).slice(-3) : "";
const pesos = n => "$" + Number(n || 0).toLocaleString("es-AR");
const hoy = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

const sinRed = m => Object.assign(new Error(m), { sinRed: true });
async function api(ruta, cuerpo = {}, espera = 30000) {
  let r, j; try { r = await fetch("api/" + ruta, { signal: AbortSignal.timeout(espera), method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + (sesion?.token || "") }, body: JSON.stringify(cuerpo) }); }
  catch { throw sinRed("Sin conexión. Probá de nuevo."); }
  j = await r.json().catch(() => null);
  // una respuesta que no es de la app (señal mala, portal de wifi) cuenta como sin conexión
  if (!j || r.status >= 500) throw Object.assign(sinRed(j?.error || "No se pudo conectar con el servidor."), { status: j ? r.status : 0 });
  if (r.status === 401 && sesion && !["ingresar", "equipo"].includes(ruta)) { entrar(null); inicio(); }
  if (!r.ok) throw new Error(j.error || "Error " + r.status);
  return j;
}
function entrar(s) { sesion = s; guardar("sesion", s); if (!s) { guardar("carnet", null); guardar("padron", null); guardar("log", null); guardar("qrt", null); bd("p", "readwrite", t => t.clear()).catch(() => {}); } }
// la clave no viaja tal cual: se procesa en el celular
async function derivar(dni, clave) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveBits"]);
  const b = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode("camping:" + dni.replace(/\D/g, "")), iterations: 310000 }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
// pinta una pantalla y apaga la cámara si estaba prendida
function pantalla(html) { clearInterval(reloj); camara?.getTracks().forEach(t => t.stop()); camara = null; app.innerHTML = html; scrollTo(0, 0); }
const avisoError = e => { const p = $(".error"); p ? (p.textContent = e.message) : alert(e.message); };
const tocar = (s, fn) => { const b = $(s); if (b) b.onclick = () => Promise.resolve(fn(b)).catch(avisoError); };
function ayuda(items) {
  app.insertAdjacentHTML("beforeend", `<dialog class="guia" aria-label="Ayuda"><h2 tabindex="-1" autofocus>¿Qué hace cada cosa?</h2>${items.map(([t, d]) => `<p><b>${t}</b><br>${d}</p>`).join("")}<form method="dialog"><button class="pri">Entendido</button></form></dialog>`);
  const d = app.lastElementChild; d.onclose = () => d.remove(); d.showModal();
}
const enviar = fn => { const f = $("form"); f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector(".pri") || f.querySelector("button:not([type=button])"); b.disabled = true; $(".error").textContent = ""; try { await fn(f.elements); } catch (x) { avisoError(x); } b.disabled = false; }; };
const salir = async () => { if (sesion?.rol !== "persona") { await enviarCola(); if ((await pendientes()).some(i => !i.error)) return alert("Hay ingresos sin enviar. Buscá señal antes de cerrar sesión."); }
  if (!confirm("¿Cerrar sesión?")) return; await api("salir").catch(() => {}); entrar(null); inicio(); };

function inicio() {
  if (sesion?.rol === "persona") return miTarjeta();
  if (sesion?.rol === "delegado") return panel();
  if (sesion?.rol === "porteria") return porteria();
  pantalla(`<header class="hero"><img src="emblema.png" alt="Camping UOM"><h1>Tu tarjeta del camping</h1><p>Entrá mostrando el QR desde tu celular.</p></header>
  <div class="caja acceso"><button class="pri" id="ya">Ingresar con mi DNI</button><button id="nuevo">Es mi primera vez: registrarme</button></div><button class="enlace" id="staff">Soy delegado o portero</button>`);
  tocar("#nuevo", () => formulario()); tocar("#ya", ingreso); tocar("#staff", equipo);
}

// achica la foto antes de mandarla
async function achicar(archivo) {
  const img = await createImageBitmap(archivo), lado = Math.min(img.width, img.height), c = document.createElement("canvas");
  c.width = c.height = 360;
  c.getContext("2d").drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 360, 360);
  return c.toDataURL("image/jpeg", .75);
}
const familiar = (f = {}) => `<div class="caja fam"><label>Nombre y apellido<input name="fn" value="${esc(f.nombre)}" required></label><div class="fila"><label>DNI<input name="fd" inputmode="numeric" value="${esc(f.dni)}"></label><label>Parentesco<input name="fp" value="${esc(f.parentesco)}" placeholder="Hijo, pareja…"></label></div><button type="button" class="rojo" data-quitar>Quitar</button></div>`;
function formulario(p) {
  let foto = p?.foto || "";
  pantalla(`<h1>${p ? "Cambiar mis datos" : "Registro"}</h1><form>
  <label>Nombre<input name="nombre" value="${esc(p?.nombre)}" required autocomplete="given-name"></label>
  <label>Apellido<input name="apellido" value="${esc(p?.apellido)}" required autocomplete="family-name"></label>
  ${p ? "" : '<label>DNI<input name="dni" inputmode="numeric" required></label>'}
  <label>Legajo (si tenés)<input name="legajo" value="${esc(p?.legajo)}"></label>
  <img class="foto" id="vista" alt="Tu foto" src="${esc(foto)}" ${foto ? "" : "hidden"}>
  <label>Foto de tu cara (opcional)<input type="file" id="archivo" accept="image/*"></label>
  <button type="button" id="sinFoto" ${foto ? "" : "hidden"}>Quitar foto</button>
  <h2>Grupo familiar</h2><div id="familia">${(p?.familia || []).map(familiar).join("")}</div><button type="button" id="mas">+ Agregar familiar</button>
  ${p ? "<small>Al guardar, el delegado tiene que volver a aprobarte.</small>" : '<label>Elegí una clave (mínimo 6)<input name="clave" type="password" minlength="6" required autocomplete="new-password"></label><label class="check"><input type="checkbox" name="acepta" required><span>Acepto que el delegado y la portería vean estos datos y los de mi familia para controlar el ingreso.</span></label>'}
  <p class="error" aria-live="polite"></p><button class="pri">${p ? "Guardar" : "Registrarme"}</button><button type="button" id="volver">Volver</button></form>`);
  $("#archivo").onchange = async e => { try { foto = await achicar(e.target.files[0]); $("#vista").src = foto; $("#vista").hidden = $("#sinFoto").hidden = false; } catch { avisoError(new Error("No pude leer esa foto. Probá con otra.")); } };
  tocar("#sinFoto", b => { foto = ""; $("#archivo").value = ""; $("#vista").hidden = b.hidden = true; });
  tocar("#mas", () => $("#familia").insertAdjacentHTML("beforeend", familiar()));
  $("#familia").onclick = e => { if (e.target.hasAttribute("data-quitar")) e.target.closest(".fam").remove(); };
  tocar("#volver", inicio);
  enviar(async c => {
    const d = { nombre: c.nombre.value, apellido: c.apellido.value, legajo: c.legajo.value, foto,
      familia: [...document.querySelectorAll(".fam")].map(x => ({ nombre: x.querySelector("[name=fn]").value, dni: x.querySelector("[name=fd]").value, parentesco: x.querySelector("[name=fp]").value })) };
    if (p) await api("cambiar", d);
    else { const r = await api("registro", { ...d, acepta: c.acepta.checked, dni: c.dni.value, clave: await derivar(c.dni.value, c.clave.value) }); entrar({ token: r.token, rol: "persona" }); }
    miTarjeta();
  });
}
// campo de clave con botón para verla
const campoClave = (nombre, texto, extra = "") => `<label for="c-${nombre}">${texto}</label><div class="clave"><input id="c-${nombre}" name="${nombre}" type="password" required ${extra}><button type="button" data-ver aria-pressed="false">Ver</button></div>`;
app.onclick = e => {
  const b = e.target.closest("[data-ver]"); if (!b) return;
  const i = b.previousElementSibling, ver = i.type === "password";
  i.type = ver ? "text" : "password"; b.textContent = ver ? "Ocultar" : "Ver"; b.setAttribute("aria-pressed", ver);
};
const cabecera = titulo => `<header class="hero"><img src="emblema.png" alt="Camping UOM"><h1>${titulo}</h1><p>Camping UOM</p></header>`;
function ingreso() {
  pantalla(`${cabecera("Ingresá a tu tarjeta")}<form class="caja acceso"><label>DNI<input name="dni" inputmode="numeric" autocomplete="username" placeholder="Sin puntos" required></label>${campoClave("clave", "Clave", 'minlength="6" autocomplete="current-password"')}
  <details><summary>Olvidé mi clave</summary><p>Pedile un código al delegado, escribilo acá y arriba poné la clave nueva.</p><label>Código<input name="codigo" autocomplete="off" autocapitalize="characters"></label></details>
  <p class="error" aria-live="polite"></p><button class="pri">Ingresar</button></form><button class="enlace" id="volver">Volver</button>`);
  tocar("#volver", inicio);
  enviar(async c => { const r = await api("ingresar", { dni: c.dni.value, codigo: c.codigo.value, clave: await derivar(c.dni.value, c.clave.value) }); entrar({ token: r.token, rol: "persona" }); miTarjeta(); });
}
const qrImagen = texto => { const q = qrcode(0, "M"); q.addData(texto); q.make(); return q.createDataURL(8, 8); };
// el QR dura 5 minutos; se arma en el celular, así que anda sin señal
const DURA_QR = 300000;
async function mostrarQR(p, nuevo) {
  let t = guardado("qrt");
  if (nuevo || !t) guardar("qrt", t = Date.now());
  const caja = $("#acceso"); if (!caja) return;
  // una copia guardada con el formato anterior no puede firmar: hace falta conectarse una vez
  if (!p.qr?.d) { caja.innerHTML = '<div class="vencido" role="alert"><b>Conectate y tocá Actualizar</b></div>'; return; }
  const clave = await crypto.subtle.importKey("jwk", p.qr, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const firma = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, clave, new TextEncoder().encode(p.id + ":" + t));
  const texto = `CAMP:${p.id}:${t}:${btoa(String.fromCharCode(...new Uint8Array(firma)))}`;
  clearInterval(reloj);
  const tic = () => {
    const queda = Math.ceil((t + DURA_QR - Date.now()) / 1000);
    if (queda > 0 && queda <= DURA_QR / 1000) { $("#barra").value = queda; $("#queda").textContent = Math.floor(queda / 60) + ":" + String(queda % 60).padStart(2, "0"); return; }
    clearInterval(reloj);
    caja.classList.remove("zoom"); caja.innerHTML = '<div class="vencido" role="alert"><b>QR vencido</b><button id="otroQR">Generar nuevo</button></div>';
    tocar("#otroQR", () => mostrarQR(p, true));
  };
  caja.innerHTML = `<button class="codigo" aria-label="Agrandar el código QR"><img class="qr" src="${qrImagen(texto)}" alt="Código QR de acceso"></button><small>Vence en <b id="queda"></b></small><progress id="barra" max="300" value="300" aria-hidden="true"></progress>`;
  tocar(".codigo", () => caja.classList.toggle("zoom"));
  reloj = setInterval(tic, 1000); tic();
}
async function suscribir(ruta) {
  if (!("PushManager" in window) || await Notification.requestPermission() !== "granted") throw new Error("Permití las notificaciones. En iPhone, primero agregá la app a la pantalla de inicio.");
  const reg = await navigator.serviceWorker.ready, { clave } = await api(ruta);
  const s = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(clave.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)) });
  await api(ruta, { endpoint: s.endpoint });
}
async function miTarjeta() {
  const dibujar = (p, vieja) => {
    pantalla(`<article class="carnet">
    <header><img src="emblema.png" alt=""><span>CAMPING UOM<small>Tarjeta de afiliado</small></span><span class="sello ${esc(p.estado)}">${ESTADOS[p.estado]}</span></header>
    <div class="cuerpo">${p.foto ? `<img class="foto" src="${esc(p.foto)}" alt="Foto">` : `<div class="foto inicial" aria-hidden="true">${esc([...p.nombre][0] + [...p.apellido][0])}</div>`}
      <div class="datos"><h2>${esc(p.nombre)} ${esc(p.apellido)}</h2><p>DNI ${ocultar(p.dni)}</p>${p.legajo ? `<p>Legajo ${esc(p.legajo)}</p>` : ""}${p.categoriaNombre ? `<p><b>${esc(p.categoriaNombre)}</b></p>` : ""}</div>
      ${p.estado === "aprobada" ? '<div id="acceso"></div>' : `<div class="aviso">${p.estado === "pendiente" ? "Falta que el delegado te apruebe" : "Hablá con el delegado"}</div>`}</div></article>
    ${p.familia.length ? `<div class="caja"><b>Grupo familiar</b><br>${p.familia.map(f => esc(f.nombre) + (f.parentesco ? " (" + esc(f.parentesco) + ")" : "")).join("<br>")}</div>` : ""}
    ${vieja ? "<small>Sin conexión: se muestra la última copia guardada.</small>" : ""}
    <p class="error"></p><button class="pri" id="act">Actualizar</button><button id="editar">Cambiar mis datos</button><button id="chau">Cerrar sesión</button>`);
    if (p.estado === "aprobada") mostrarQR(p);
    $("#act").insertAdjacentHTML("beforebegin", `<button id="avisame">Activar avisos en este ${movil ? "celular" : "equipo"}</button>`);
    tocar("#avisame", async b => { await suscribir("avisame"); b.textContent = "Avisos activados"; });
    tocar("#act", miTarjeta); tocar("#editar", () => formulario(p)); tocar("#chau", salir);
  };
  // se muestra la copia guardada al instante, para que ande sin señal
  const copia = guardado("carnet"); if (copia) dibujar(copia);
  try { const p = await api("yo"); guardar("carnet", p); dibujar(p); }
  catch (e) { if (!sesion) return; if (copia) dibujar(copia, true); else { pantalla(`<p class="error">${esc(e.message)}</p><button class="pri" id="act">Reintentar</button>`); tocar("#act", miTarjeta); } }
}
function equipo() {
  pantalla(`${cabecera("Ingreso del personal")}<form class="caja acceso"><div class="roles" role="radiogroup" aria-label="Entro como"><label><input type="radio" name="rol" value="porteria" checked><span>Portería</span></label><label><input type="radio" name="rol" value="delegado"><span>Delegado</span></label></div>${campoClave("codigo", "Código", 'autocomplete="current-password"')}<p class="error" aria-live="polite"></p><button class="pri">Ingresar</button></form><button class="enlace" id="volver">Volver</button>`);
  tocar("#volver", inicio);
  enviar(async c => { entrar(await api("equipo", { rol: c.rol.value, codigo: c.codigo.value })); inicio(); });
}

