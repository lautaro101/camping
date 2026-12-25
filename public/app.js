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
  if (!j || r.status >= 500) throw sinRed(j?.error || "No se pudo conectar con el servidor.");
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
const enviar = fn => { const f = $("form"); f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector(".pri"); b.disabled = true; $(".error").textContent = ""; try { await fn(f.elements); } catch (x) { avisoError(x); } b.disabled = false; }; };
const salir = async () => { if (sesion?.rol !== "persona") { await enviarCola(); if ((await pendientes()).length) return alert("Hay ingresos sin enviar. Buscá señal antes de cerrar sesión."); }
  if (!confirm("¿Cerrar sesión?")) return; await api("salir").catch(() => {}); entrar(null); inicio(); };

function inicio() {
  if (sesion?.rol === "persona") return miTarjeta();
  if (sesion?.rol === "delegado") return panel();
  if (sesion?.rol === "porteria") return porteria();
  pantalla(`<h1>Camping</h1><div class="caja"><button class="pri" id="nuevo">Registrarme</button><button id="ya">Ya tengo tarjeta</button></div><button id="staff">Delegado o portería</button>`);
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
function ingreso() {
  pantalla(`<h1>Ya tengo tarjeta</h1><form class="caja"><label>DNI<input name="dni" inputmode="numeric" required></label><label>Clave<input name="clave" type="password" minlength="6" required></label>
  <details><summary>Olvidé mi clave</summary><p>Pedile un código al delegado, escribilo acá y arriba poné la clave nueva.</p><label>Código<input name="codigo" autocomplete="off"></label></details>
  <p class="error" aria-live="polite"></p><button class="pri">Ingresar</button><button type="button" id="volver">Volver</button></form>`);
  tocar("#volver", inicio);
  enviar(async c => { const r = await api("ingresar", { dni: c.dni.value, codigo: c.codigo.value, clave: await derivar(c.dni.value, c.clave.value) }); entrar({ token: r.token, rol: "persona" }); miTarjeta(); });
}
const qrImagen = texto => { const q = qrcode(0, "M"); q.addData(texto); q.make(); return q.createDataURL(8, 8); };
// el QR dura 5 minutos; se arma en el celular, así que anda sin señal
const DURA_QR = 300000;
async function mostrarQR(p, nuevo) {
  let t = guardado("qrt");
  if (nuevo || !t) guardar("qrt", t = Date.now());
  const texto = `CAMP:${p.id}:${t}:${(await huella((await huella(p.qr)) + ":" + t)).slice(0, 32)}`;
  const caja = $("#acceso"); if (!caja) return;
  clearInterval(reloj);
  const tic = () => {
    const queda = Math.ceil((t + DURA_QR - Date.now()) / 1000);
    if (queda > 0 && queda <= DURA_QR / 1000) { $("#queda").textContent = Math.floor(queda / 60) + ":" + String(queda % 60).padStart(2, "0"); return; }
    clearInterval(reloj);
    caja.innerHTML = '<p role="alert"><b style="color:var(--mal)">Tu código venció.</b><br>Tenés que generar uno nuevo.</p><button class="pri" id="otroQR">Generar código nuevo</button>';
    tocar("#otroQR", () => mostrarQR(p, true));
  };
  caja.innerHTML = `<img class="qr" src="${qrImagen(texto)}" alt="Código QR de acceso"><small>Mostralo en la entrada. Vence en <b id="queda"></b></small>`;
  reloj = setInterval(tic, 1000); tic();
}
async function miTarjeta() {
  const dibujar = (p, vieja) => {
    pantalla(`<div class="caja carnet"><h1>Camping</h1>${p.foto ? `<img class="foto" src="${esc(p.foto)}" alt="Foto">` : `<div class="foto inicial" aria-hidden="true">${esc([...p.nombre][0] + [...p.apellido][0])}</div>`}<h2>${esc(p.nombre)} ${esc(p.apellido)}</h2><small>DNI ${ocultar(p.dni)}${p.legajo ? " · Legajo " + esc(p.legajo) : ""}</small>
    <p><span class="sello ${esc(p.estado)}">${ESTADOS[p.estado]}</span></p>${p.categoriaNombre ? `<p>${esc(p.categoriaNombre)}</p>` : ""}
    ${p.estado === "aprobada" ? '<div id="acceso"></div>' : p.estado === "pendiente" ? "<p>El delegado tiene que aprobar tu registro.</p>" : "<p>Hablá con el delegado.</p>"}
    ${p.familia.length ? `<p><b>Grupo familiar</b><br>${p.familia.map(f => esc(f.nombre) + (f.parentesco ? " (" + esc(f.parentesco) + ")" : "")).join("<br>")}</p>` : ""}
    ${vieja ? "<small>Sin conexión: se muestra la última copia guardada.</small>" : ""}</div>
    <p class="error"></p><button class="pri" id="act">Actualizar</button><button id="editar">Cambiar mis datos</button><button id="chau">Cerrar sesión</button>`);
    if (p.estado === "aprobada") mostrarQR(p);
    tocar("#act", miTarjeta); tocar("#editar", () => formulario(p)); tocar("#chau", salir);
  };
  // se muestra la copia guardada al instante, para que ande sin señal
  const copia = guardado("carnet"); if (copia) dibujar(copia);
  try { const p = await api("yo"); guardar("carnet", p); dibujar(p); }
  catch (e) { if (!sesion) return; if (copia) dibujar(copia, true); else { pantalla(`<p class="error">${esc(e.message)}</p><button class="pri" id="act">Reintentar</button>`); tocar("#act", miTarjeta); } }
}
function equipo() {
  pantalla(`<h1>Delegado o portería</h1><form class="caja"><label>Entro como<select name="rol"><option value="porteria">Portería</option><option value="delegado">Delegado</option></select></label><label>Código<input name="codigo" type="password" required></label><p class="error" aria-live="polite"></p><button class="pri">Ingresar</button><button type="button" id="volver">Volver</button></form>`);
  tocar("#volver", inicio);
  enviar(async c => { entrar(await api("equipo", { rol: c.rol.value, codigo: c.codigo.value })); inicio(); });
}

/* ---------- delegado ---------- */
let pest = "pendiente";
async function panel() {
  let D; try { D = await api("lista"); } catch (e) { if (!sesion) return; pantalla(`<p class="error">${esc(e.message)}</p><button id="r">Reintentar</button>`); return tocar("#r", panel); }
  pantalla(`<h1>Panel del delegado</h1><div class="pest">${[["pendiente", "Pendientes"], ["todos", "Todos"], ["caja", "Caja"], ["precios", "Ajustes"]].map(([k, t]) => `<button data-p="${k}" class="${k === pest ? "pri" : ""}">${t}${k === "pendiente" ? " (" + D.personas.filter(p => p.estado === k).length + ")" : ""}</button>`).join("")}</div>
  <label ${pest === "caja" || pest === "precios" ? "hidden" : ""}>Buscar<input id="q" placeholder="Nombre o DNI"></label><p class="error"></p><div id="lista"></div>
  <button class="pri" id="act">Actualizar</button><button id="avisos">Activar avisos en este celular</button><button id="excel">Descargar para Excel</button><button id="puerta">Pantalla de portería</button><button id="chau">Cerrar sesión</button>`);
  const pintar = () => {
    const q = $("#q").value.trim().toLowerCase(), hay = t => t.toLowerCase().includes(q);
    if (pest === "caja") return verCaja();
    if (pest === "precios") return verPrecios(D.precios);
    $("#lista").innerHTML = (D.personas.filter(p => (pest === "todos" || p.estado === pest) && hay(p.nombre + " " + p.apellido + " " + p.dni)).map(p => `<div class="caja" data-id="${esc(p.id)}"><b>${esc(p.apellido)}, ${esc(p.nombre)}</b> <span class="sello ${esc(p.estado)}">${ESTADOS[p.estado]}</span><small>DNI ${esc(p.dni)}${p.legajo ? " · Legajo " + esc(p.legajo) : ""} · se registró el ${fecha(p.creado)}</small>${p.familia.map(f => `<small>+ ${esc([f.nombre, f.parentesco, f.dni].filter(Boolean).join(" · "))}</small>`).join("")}
        <label>Categoría<select data-cat style="display:block;width:100%"><option value="">Elegir…</option>${D.precios.categorias.map(c => `<option value="${esc(c.id)}" ${c.id === p.categoria ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select></label>
        ${p.conFoto ? `<img class="foto" hidden alt="Foto de ${esc(p.nombre)}"><button data-a="foto">Ver foto</button>` : "<small>Sin foto</small>"}<div class="fila">${p.estado === "aprobada" ? '<button data-a="baja">Dar de baja</button>' : '<button class="pri" data-a="aprobada">Aprobar</button>'}${p.estado === "pendiente" ? '<button data-a="rechazada">Rechazar</button>' : ""}</div><div class="fila"><button data-a="reset">Clave olvidada</button><button class="rojo" data-a="borrar">Borrar</button></div></div>`)
    ).join("") || "<p>No hay nada para mostrar.</p>";
  };
  pintar(); $("#q").oninput = pintar;
  document.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { pest = b.dataset.p; panel(); });
  $("#lista").onclick = async e => {
    const b = e.target.closest("[data-id] button"); if (!b) return;
    const caja = b.closest("[data-id]"), id = caja.dataset.id, a = b.dataset.a;
    try {
      if (a === "foto") { const img = caja.querySelector(".foto"); img.src = (await api("foto", { id })).foto; img.hidden = false; b.hidden = true; return; }
      if (a === "reset") { const r = await api("reset", { id }); return alert("Dale este código a la persona: " + r.codigo + "\nSirve una sola vez."); }
      if (a === "borrar") { if (!confirm("¿Borrar a esta persona y sus datos?")) return; await api("borrar", { id }); }
      else { if (a !== "aprobada" && !confirm("¿Seguro?")) return; await api("estado", { id, estado: a, categoria: caja.querySelector("[data-cat]").value }); }
      panel();
    } catch (x) { avisoError(x); }
  };
  $("#lista").onchange = async e => {
    if (!e.target.matches("[data-cat]")) return;
    const id = e.target.closest("[data-id]").dataset.id, p = D.personas.find(x => x.id === id);
    p.categoria = e.target.value;
    if (p.estado === "aprobada") { try { await api("estado", { id, estado: "aprobada", categoria: p.categoria }); } catch (x) { avisoError(x); } }
  };
  tocar("#act", panel); tocar("#puerta", porteria); tocar("#chau", salir);
  tocar("#avisos", async b => {
    if (!("PushManager" in window) || await Notification.requestPermission() !== "granted") throw new Error("Permití las notificaciones. En iPhone, primero agregá la app a la pantalla de inicio.");
    const reg = await navigator.serviceWorker.ready, { clave } = await api("avisos");
    const s = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(clave.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)) });
    await api("avisos", { endpoint: s.endpoint }); b.textContent = "Avisos activados";
  });
  tocar("#excel", () => bajarCSV("camping", [["Apellido", "Nombre", "DNI", "Legajo", "Categoría", "Estado", "Grupo familiar", "Registrado"], ...D.personas.map(p => [p.apellido, p.nombre, p.dni, p.legajo, D.precios.categorias.find(c => c.id === p.categoria)?.nombre, ESTADOS[p.estado], p.familia.map(f => [f.nombre, f.parentesco, f.dni].filter(Boolean).join(" ")).join(" / "), fecha(p.creado)])]));
}
function bajarCSV(nombre, filas) {
  // las celdas que empiezan con = + - @ se anteceden con ' para que Excel no las ejecute
  const celda = v => '"' + String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + filas.map(f => f.map(celda).join(";")).join("\r\n")], { type: "text/csv" })); a.download = nombre + ".csv"; a.click();
}

/* ---------- caja y precios ---------- */
async function verCaja(dia = hoy()) {
  const caja = $("#lista");
  let r; try { r = await api("caja", { dia }); } catch (e) { return avisoError(e); }
  if (pest !== "caja") return;
  caja.innerHTML = `<label>Día<input type="date" id="dia" value="${esc(dia)}"></label><div class="caja"><h2>Total ${pesos(r.efectivo + r.transferencia)}</h2>Efectivo: ${pesos(r.efectivo)}<br>Transferencia: ${pesos(r.transferencia)}<br>Personas: ${r.personas}</div>
    <button id="csv">Descargar este día para Excel</button>` +
    r.ingresos.map(i => `<div class="caja"><b>${i.anulado ? "<s>" + esc(i.nombre) + "</s> (anulado)" : esc(i.nombre)}</b><small>${fecha(i.fecha)} · ${pesos(i.total)} · ${esc(i.medio)}</small><small>${esc(i.detalle)}</small>${i.acompanan ? "<small>Con: " + esc(i.acompanan) + "</small>" : ""}${i.anulado ? "" : `<button class="rojo" data-anular="${i.id}">Anular</button>`}</div>`).join("");
  $("#dia").onchange = e => verCaja(e.target.value);
  tocar("#csv", () => bajarCSV("caja-" + dia, [["Hora", "Nombre", "DNI", "Personas", "Detalle", "Total", "Medio", "Anulado"], ...r.ingresos.map(i => [fecha(i.fecha), i.nombre, i.dni, i.cantidad, i.detalle, i.total, i.medio, i.anulado ? "SÍ" : ""])]));
  caja.querySelectorAll("[data-anular]").forEach(b => b.onclick = async () => { if (!confirm("¿Anular este cobro? Deja de sumar en la caja.")) return; try { await api("anular", { id: +b.dataset.anular }); verCaja(dia); } catch (e) { avisoError(e); } });
}
// reglas de la entrada que se cambian en Ajustes: [clave, texto]
const REGLAS = [["familiaSola", "El grupo familiar puede entrar sin el afiliado"], ["familiaGeneral", "El grupo familiar paga precio general (si no, paga como el afiliado)"], ["bebesGratis", "Los menores de 6 entran gratis (si no, pagan como menor)"], ["porGrupo", "El máximo de invitados es por familia (si no, es por cada integrante)"], ["invitanMenores", "Los chicos de 6 a 12 suman invitados"], ["invitanBebes", "Los menores de 6 suman invitados"]];
const reglas = P => ({ familiaSola: true, invitanMenores: true, invitanBebes: true, bebesGratis: true, ...P.reglas });
function verPrecios(P) {
  const R = reglas(P);
  const n = (nombre, v, t) => `<label>${t}<input name="${nombre}" type="number" min="0" step="1" value="${v}" required></label>`;
  $("#lista").innerHTML = `<form>${P.categorias.map((c, i) => `<div class="caja"><h2>${esc(c.nombre)}</h2><div class="fila">${n("a" + i, c.adulto, "Entrada")}${n("m" + i, c.menor, "Menor")}${n("e" + i, c.auto, "Auto")}</div><label class="check"><input type="checkbox" name="i${i}" ${c.invita ? "checked" : ""}><span>Puede traer invitados</span></label></div>`).join("")}
    <div class="caja"><h2>Público general</h2><div class="fila">${n("sa", P.general.semana.adulto, "Mar a jue")}${n("sm", P.general.semana.menor, "Menor")}</div><div class="fila">${n("fa", P.general.finde.adulto, "Vie a dom")}${n("fm", P.general.finde.menor, "Menor")}</div>${n("ga", P.general.auto, "Auto")}</div>
    <div class="caja"><h2>Invitados</h2><div class="fila">${n("inv", P.invitado, "Precio c/u")}${n("max", P.maxInvitados, "Máximo")}</div></div>
    <div class="caja"><h2>Reglas</h2>${REGLAS.map(([k, t]) => `<label class="check"><input type="checkbox" name="${k}" ${R[k] ? "checked" : ""}><span>${t}</span></label>`).join("")}
    <label>Tarifa general de los lunes<select name="lunes" style="display:block;width:100%">${[["", "La elige portería"], ["semana", "Martes a jueves"], ["finde", "Viernes a domingo"]].map(([v, t]) => `<option value="${v}" ${v === (R.lunes || "") ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
    <p class="error" aria-live="polite"></p><button class="pri">Guardar ajustes</button></form>`;
  enviar(async c => {
    const v = k => +c[k].value;
    await api("guardarPrecios", { precios: { categorias: P.categorias.map((x, i) => ({ id: x.id, adulto: v("a" + i), menor: v("m" + i), auto: v("e" + i), invita: c["i" + i].checked })), general: { semana: { adulto: v("sa"), menor: v("sm") }, finde: { adulto: v("fa"), menor: v("fm") }, auto: v("ga") }, invitado: v("inv"), maxInvitados: v("max"), reglas: { ...Object.fromEntries(REGLAS.map(([k]) => [k, c[k].checked])), lunes: c.lunes.value } } });
    alert("Ajustes guardados."); panel();
  });
}

/* ---------- portería ---------- */
// copia en el celular (IndexedDB): "p" = lista de personas, "cola" = ingresos sin enviar
const base = () => new Promise((ok, no) => { const r = indexedDB.open("camping", 1); r.onupgradeneeded = () => { r.result.createObjectStore("p", { keyPath: "id" }); r.result.createObjectStore("cola", { keyPath: "fecha" }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function bd(tabla, modo, fn) {
  const db = await base();
  return new Promise((ok, no) => { const t = db.transaction(tabla, modo), r = fn(t.objectStore(tabla)); t.oncomplete = () => { db.close(); ok(r?.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; });
}
const lista = () => bd("p", "readonly", t => t.getAll()), pendientes = () => bd("cola", "readonly", t => t.getAll());
const huella = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, "0")).join("");

let enviando = null, bajando = null;
function enviarCola() {
  return enviando ||= (async () => {
    for (const i of await pendientes()) {
      try { await api("ingreso", i, 8000); } catch (e) { if (e.sinRed || !sesion) break; }
      await bd("cola", "readwrite", t => t.delete(i.fecha));
    }
  })().finally(() => { enviando = null; });
}
// baja la lista; las fotos solo si son nuevas o cambiaron
function bajarLista() {
  return bajando ||= (async () => {
    const { personas, precios } = await api("padron"), antes = new Map((await lista()).map(p => [p.id, p]));
    const nuevas = personas.map(p => { const a = antes.get(p.id); return { ...p, foto: a?.foto || "", fv: a?.fv || "" }; });
    const escribir = l => bd("p", "readwrite", t => { l.forEach(p => t.put(p)); });
    await bd("p", "readwrite", t => { t.clear(); nuevas.forEach(p => t.put(p)); });
    guardar("padron", Date.now()); guardar("precios", precios);
    const faltan = nuevas.filter(p => p.fv !== p.v);
    for (let i = 0; i < faltan.length; i += 25) {
      const grupo = faltan.slice(i, i + 25), { fotos } = await api("fotos", { ids: grupo.map(p => p.id) }, 60000), F = new Map(fotos.map(f => [f.id, f.foto]));
      grupo.forEach(p => { if (F.has(p.id)) { p.foto = F.get(p.id); p.fv = p.v; } });
      if (sesion) await escribir(grupo);
    }
  })().finally(() => { bajando = null; });
}
async function estado() {
  const caja = $("#estado"); if (!caja) return;
  const L = await lista(), n = (await pendientes()).length, f = guardado("padron"), sinFoto = L.filter(p => p.fv !== p.v).length, vieja = f && Date.now() - f > 86400000;
  caja.innerHTML = (f ? `Lista guardada: ${L.length} personas, del ${fecha(f)}` : "<b>Este celular todavía no bajó la lista: sin señal no va a poder validar.</b>") +
    (sinFoto ? `<br><b>Faltan bajar ${sinFoto} fotos</b>` : "") + (vieja ? "<br><b>La lista tiene más de un día: buscá señal y actualizala.</b>" : "") + (n ? `<br><b>Ingresos sin enviar: ${n}</b>` : "");
}
// primero manda lo pendiente y después trae la lista
async function ponerAlDia() {
  if (!sesion || sesion.rol === "persona") return;
  try { await enviarCola(); await bajarLista(); } catch (e) { if (!e.sinRed) console.log(e.message); }
  await estado();
}
addEventListener("online", ponerAlDia);
setInterval(() => { if ($("#estado") && !document.hidden) ponerAlDia(); }, 300000);
// con señal pregunta al servidor; sin señal usa la copia del celular
async function buscar({ qr, dni }) {
  try { return await api("buscar", { qr, dni }, 5000); }
  catch (e) {
    if (!e.sinRed) throw e;
    const L = await lista(), [, id, t, firma] = (qr || "").split(":");
    const p = L.find(x => qr ? x.id === id : x.dni === dni.replace(/\D/g, ""));
    if (p && qr) {
      if (!firma || (await huella(p.h + ":" + t)).slice(0, 32) !== firma) throw new Error("Código QR inválido.");
      const edad = Date.now() - Number(t);
      if (edad > DURA_QR || edad < -120000) throw new Error("QR vencido: que genere uno nuevo.");
    }
    if (!p) throw new Error(guardado("padron") ? "Sin señal y no está en la lista guardada." : "Sin señal y este celular todavía no bajó la lista.");
    return { ...p, local: guardado("padron") };
  }
}
function porteria() {
  pantalla(`<h1>Portería</h1><video id="video" playsinline muted hidden></video><button class="pri" id="escanear">Escanear tarjeta</button>
  <p class="caja" id="estado"></p>
  <button id="general">Público general (sin tarjeta)</button><button id="caja">Caja de hoy</button>
  <form class="caja"><label>O buscar por DNI<input name="dni" inputmode="numeric" required></label><button class="pri">Buscar</button></form><p class="error" aria-live="polite"></p>
  ${sesion.rol === "delegado" ? '<button id="volver">Volver al panel</button>' : '<button id="chau">Cerrar sesión</button>'}`);
  tocar("#volver", panel); tocar("#chau", salir); tocar("#escanear", escanear); tocar("#general", publico);
  tocar("#caja", async () => { await enviarCola(); const r = await api("caja", { dia: hoy() }, 8000), n = (await pendientes()).length;
    alert("Hoy\nEfectivo: " + pesos(r.efectivo) + "\nTransferencia: " + pesos(r.transferencia) + "\nPersonas: " + r.personas + (n ? "\n\nHay " + n + " ingresos sin enviar que todavía no están sumados." : "")); });
  enviar(async c => resultado(await buscar({ dni: c.dni.value })));
  estado(); ponerAlDia();
}
async function escanear(boton) {
  boton.disabled = true;
  try {
    if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "jsqr.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
    camara = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
  } catch { boton.disabled = false; throw new Error("No pude abrir la cámara. Dale permiso o buscá por DNI."); }
  const v = $("#video"), c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true }), mia = camara;
  v.srcObject = camara; v.hidden = false; await v.play();
  const leer = async () => {
    if (camara !== mia) return;
    if (v.videoWidth) {
      c.width = v.videoWidth; c.height = v.videoHeight; x.drawImage(v, 0, 0);
      const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      if (r?.data.startsWith("CAMP:")) {
        try { return resultado(await buscar({ qr: r.data })); }
        catch (e) { porteria(); return avisoError(e); }
      }
    }
    setTimeout(leer, 200);
  };
  leer();
}
const numero = (nombre, texto, max = 50) => `<label>${texto}<input name="${nombre}" type="number" inputmode="numeric" min="0" max="${max}" value="0"></label>`;
const cant = (f, n) => { const c = f.elements[n]; return c ? Math.min(Math.max(Math.floor(+c.value) || 0, 0), +c.max) : 0; };
// parte común del cobro: total en vivo, forma de pago y registro
function cobro(cuenta, registro) {
  const f = $("#cobro");
  const actualizar = () => { const c = cuenta(f); $("#total").textContent = "Total: " + pesos(c.total); $("#medios").hidden = !c.total; return c; };
  f.oninput = actualizar; actualizar();
  f.onsubmit = async e => {
    e.preventDefault();
    const c = actualizar(), medio = f.elements.medio.value;
    if (!c.cantidad) return avisoError(new Error("Marcá cuántas personas entran."));
    if (c.total && !medio) return avisoError(new Error("Marcá cómo pagó."));
    f.querySelector(".pri").disabled = true;
    // se guarda primero en el celular y después se manda: no se pierde aunque se corte la señal
    try { const i = { fecha: Date.now(), ...registro, ...c, medio }; await bd("cola", "readwrite", t => { t.put(i); });
      if (!i.general) guardar("log", [...(guardado("log") || []).filter(esDeHoy), { id: i.id, fecha: i.fecha, detalle: i.detalle, acompanan: i.acompanan.join(", ") }]);
      porteria(); }
    catch (x) { f.querySelector(".pri").disabled = false; avisoError(x); }
  };
}
const pie = `<div class="caja"><h2 id="total"></h2><div id="medios"><label class="check"><input type="radio" name="medio" value="efectivo"><span>Efectivo</span></label><label class="check"><input type="radio" name="medio" value="transferencia"><span>Transferencia</span></label></div></div><p class="error" aria-live="polite"></p><button class="pri">Registrar ingreso</button>`;
// selector de tarifa general según el día
function tarifaHoy(P) {
  const d = new Date(hoy() + "T12:00:00").getDay(), t = d >= 2 && d <= 4 ? "semana" : d === 1 ? reglas(P).lunes || "" : "finde";
  return `<label>Tarifa general<select name="tarifa" required style="display:block;width:100%">${t ? "" : '<option value="">Lunes: elegí la tarifa</option>'}<option value="semana" ${t === "semana" ? "selected" : ""}>Martes a jueves</option><option value="finde" ${t === "finde" ? "selected" : ""}>Viernes a domingo</option></select></label>`;
}
const esDeHoy = i => new Date(i.fecha).toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }) === hoy();
// junta los ingresos de hoy de una persona: cuántos entraron, quiénes y cuántos invitados ya usaron
function resumenHoy(entradas) {
  const L = [...new Map(entradas.filter(esDeHoy).map(i => [i.fecha, i])).values()].sort((a, b) => a.fecha - b.fecha);
  const num = (d, r) => +(d.match(r)?.[1] || 0), nombres = new Set();
  let titular = false, invitados = 0, mayores = 0, menores = 0, bebes = 0;
  for (const i of L) {
    const d = i.detalle || "";
    if (!d.includes("sin el afiliado")) titular = true;
    (i.acompanan || "").split(", ").filter(Boolean).forEach(n => nombres.add(n.trim()));
    invitados += num(d, /invitados (\d+)/);
    mayores += num(d, /mayores (\d+)/); menores += num(d, /6 a 12: (\d+)/); bebes += num(d, /menores de 6: (\d+)/);
  }
  return { horas: L.map(i => new Date(i.fecha).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })), titular, nombres, invitados, mayores, menores, bebes };
}
// con señal: lo del servidor más lo que falta enviar. Sin señal: la lista guardada más lo cobrado en este celular
async function historial(p) {
  const otros = p.local ? guardado("log") || [] : await pendientes();
  return resumenHoy([...(p.hoy || []), ...otros.filter(i => i.id === p.id)]);
}
async function resultado(p) {
  const H = await historial(p);
  const P = guardado("precios"), cat = P?.categorias.find(c => c.id === p.categoria), si = p.estado === "aprobada", R = P && reglas(P);
  pantalla(`${p.local ? `<p class="caja"><b>Sin señal.</b> Datos guardados el ${fecha(p.local)}</p>` : ""}<div class="semaforo ${si ? "si" : ""}">${si ? "PUEDE PASAR" : "NO PUEDE PASAR"}</div><div class="caja" style="text-align:center">${p.foto ? `<img class="foto" style="width:240px;height:240px" src="${esc(p.foto)}" alt="Foto">` : `<p><b>${p.local && p.fv !== p.v ? "Foto no descargada" : "Sin foto"}: pedí el DNI.</b></p>`}<h2>${esc(p.apellido)}, ${esc(p.nombre)}</h2><small>DNI ${ocultar(p.dni)} · ${ESTADOS[p.estado]}</small>${cat ? `<p><b>${esc(cat.nombre)}</b></p>` : ""}</div>
  ${H.horas.length ? `<div class="caja" role="alert" style="border:3px solid var(--aviso)"><b style="color:var(--aviso)">Ya ingresó hoy a las ${H.horas.join(" y ")}</b><small>${[H.titular && "Afiliado", ...H.nombres].filter(Boolean).map(esc).join(", ")}${H.invitados ? ". Invitados usados: " + H.invitados : ""}</small></div>` : ""}
  ${!si ? "" : !cat ? '<p class="caja">No tengo su categoría o los precios. El delegado tiene que asignarla; después actualizá con señal.</p>' : `<form id="cobro">
    <div class="caja"><label class="check"><input type="checkbox" name="titular" ${H.titular && R.familiaSola ? "" : "checked"} ${R.familiaSola ? "" : "disabled"}><span>Vino el afiliado</span></label>${R.familiaGeneral && p.familia.length ? tarifaHoy(P) : ""}</div>
    ${p.familia.length ? `<div class="caja"><h2>Grupo familiar</h2>${p.familia.map((f, i) => `<label>${esc([f.nombre, f.parentesco, ocultar(f.dni)].filter(Boolean).join(" · "))}${H.nombres.has(f.nombre.trim()) ? " <b>(ya entró hoy)</b>" : ""}<select name="f${i}" style="display:block;width:100%"><option value="">No vino</option><option value="adulto">Entra · mayor de 12</option><option value="menor">Entra · 6 a 12 años</option><option value="bebe">Entra · menor de 6${R.bebesGratis ? " (gratis)" : ""}</option></select></label>`).join("")}</div>` : ""}
    <div class="caja">${cat.invita ? numero("invitados", 'Invitados (máximo <b id="tope"></b>)', P.maxInvitados) : ""}${numero("autos", "Autos", 5)}</div>${pie}</form>`}
  <p class="error"></p><button id="otro">Otra persona</button>`);
  tocar("#otro", porteria);
  if (!si || !cat) return;
  cobro(f => {
    const van = p.familia.map((x, i) => ({ nombre: x.nombre, tipo: f.elements["f" + i].value })).filter(x => x.tipo), de = t => van.filter(x => x.tipo === t).length;
    const titular = f.elements.titular.checked ? 1 : 0, inv = f.elements.invitados;
    // el tope depende de Ajustes: por familia o por cada integrante que entra
    // quien ya entró hoy no vuelve a sumar cupo, y lo usado se descuenta
    const cuenta = (m, c, b) => m + (R.invitanMenores ? c : 0) + (R.invitanBebes ? b : 0);
    const antes = Math.min(cuenta(H.mayores, H.menores, H.bebes), H.nombres.size + (H.titular ? 1 : 0));
    const nuevos = van.filter(x => !H.nombres.has(x.nombre.trim())), n = t => nuevos.filter(x => x.tipo === t).length;
    const cupo = R.porGrupo ? (titular + van.length + antes ? P.maxInvitados : 0) : P.maxInvitados * (antes + cuenta((H.titular ? 0 : titular) + n("adulto"), n("menor"), n("bebe")));
    if (inv) { inv.max = Math.max(cupo - H.invitados, 0); $("#tope").textContent = inv.max; if (+inv.value > +inv.max) inv.value = inv.max; }
    const invitados = cant(f, "invitados"), autos = cant(f, "autos");
    // lo que paga el grupo: como el afiliado o precio general
    const g = R.familiaGeneral && p.familia.length ? P.general[f.elements.tarifa.value] : cat, bebes = R.bebesGratis ? 0 : de("bebe");
    const total = cat.adulto * titular + (g ? g.adulto * de("adulto") + g.menor * (de("menor") + bebes) : 0) + P.invitado * invitados + cat.auto * autos;
    const detalle = [cat.nombre, !titular && "sin el afiliado", "mayores " + (titular + de("adulto")), de("menor") && "6 a 12: " + de("menor"), de("bebe") && "menores de 6: " + de("bebe"), invitados && "invitados " + invitados, autos && "autos " + autos].filter(Boolean).join(" · ");
    return { total, detalle, cantidad: g ? titular + van.length + invitados : 0, acompanan: van.map(x => x.nombre) };
  }, { id: p.id, nombre: p.apellido + ", " + p.nombre, dni: p.dni });
}
function publico() {
  const P = guardado("precios");
  if (!P) return avisoError(new Error("Todavía no bajaron los precios. Buscá señal."));
  const gratis = reglas(P).bebesGratis;
  pantalla(`<h1>Público general</h1><form id="cobro"><div class="caja">${tarifaHoy(P)}
    ${numero("adultos", "Mayores de 12")}${numero("menores", "De 6 a 12 años")}${numero("bebes", "Menores de 6" + (gratis ? " (gratis)" : ""))}${numero("autos", "Autos", 10)}</div>${pie}</form><button id="otro">Volver</button>`);
  tocar("#otro", porteria);
  cobro(f => {
    const tarifa = P.general[f.elements.tarifa.value], a = cant(f, "adultos"), m = cant(f, "menores"), b = cant(f, "bebes"), autos = cant(f, "autos");
    return { total: tarifa ? tarifa.adulto * a + tarifa.menor * (m + (gratis ? 0 : b)) + P.general.auto * autos : 0, cantidad: tarifa ? a + m + b : 0, detalle: ["General", "mayores " + a, m && "6 a 12: " + m, b && "menores de 6: " + b, autos && "autos " + autos].filter(Boolean).join(" · ") };
  }, { general: true });
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
navigator.storage?.persist?.();   // que el celular no borre la lista por falta de espacio
inicio();

/* ---------- aviso de actualización ---------- */
// al publicar cambios, subí este número y poné el mismo en public/version.txt
const VERSION = "4";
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
