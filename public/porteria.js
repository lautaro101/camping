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
      try { await api("ingreso", i, 8000); }
      catch (e) {
        if (!sesion || (e.sinRed && !e.status)) break;   // sin señal: se reintenta todo después
        // el servidor lo rechazó: no se borra, queda marcado y se sigue con los demás
        await bd("cola", "readwrite", t => { t.put({ ...i, error: e.message }); });
        continue;
      }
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
  const L = await lista(), cola = await pendientes(), n = cola.length, mal = cola.filter(i => i.error), f = guardado("padron"), sinFoto = L.filter(p => p.fv !== p.v).length, vieja = f && Date.now() - f > 86400000;
  const fer = [...(guardado("precios")?.feriados || [])].sort().find(x => x >= hoy());
  const avisoFeriado = !fer ? "" : fer === hoy() ? "<br><b>Hoy es feriado: se cobra la tarifa de viernes a domingo.</b>" : "<br>Próximo feriado: " + fer.split("-").reverse().join("/");
  caja.innerHTML = (f ? `Lista guardada: ${L.length} personas, del ${fecha(f)}` : "<b>Este celular todavía no bajó la lista: sin señal no va a poder validar.</b>") +
    avisoFeriado + (sinFoto ? `<br><b>Faltan bajar ${sinFoto} fotos</b>` : "") + (vieja ? "<br><b>La lista tiene más de un día: buscá señal y actualizala.</b>" : "") + (n ? `<br><b>Ingresos sin enviar: ${n}</b>` : "") +
    mal.map(i => `<br><b style="color:var(--mal)">No se pudo registrar: ${esc(i.nombre || "Público general")}, ${fecha(i.fecha)}, ${pesos(i.total)} (${esc(i.error)}). Avisale al delegado.</b>`).join("");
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
async function firmaValida(p, t, firma) {
  try {
    const clave = await crypto.subtle.importKey("jwk", p.pub, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, clave, Uint8Array.from(atob(firma), c => c.charCodeAt(0)), new TextEncoder().encode(p.id + ":" + t));
  } catch { return false; }
}
async function buscar({ qr, dni }) {
  try { return await api("buscar", { qr, dni }, 5000); }
  catch (e) {
    if (!e.sinRed) throw e;
    const L = await lista(), [, id, t, firma] = (qr || "").split(":");
    const p = L.find(x => qr ? x.id === id : x.dni === dni.replace(/\D/g, ""));
    if (p && qr) {
      if (!p.pub) throw new Error("La lista es vieja: conectate para actualizarla.");
      if (!firma || !await firmaValida(p, t, firma)) throw new Error("Código QR inválido.");
      const edad = Date.now() - Number(t);
      if (edad > DURA_QR || edad < -120000) throw new Error("QR vencido: que genere uno nuevo.");
    }
    if (!p) throw new Error(guardado("padron") ? "Sin señal y no está en la lista guardada." : "Sin señal y este celular todavía no bajó la lista.");
    return { ...p, local: guardado("padron") };
  }
}
function porteria() {
  pantalla(`<h1 class="titulo"><img src="emblema.png" alt=""><span>Portería<small>Control de ingreso del Camping UOM</small></span><button type="button" class="ayuda" aria-label="Ayuda">?</button></h1><video id="video" playsinline muted hidden></video><button class="pri grande" id="escanear">Escanear tarjeta</button>
  <form class="caja"><label>O buscar por DNI<input name="dni" inputmode="numeric" required></label><button>Buscar</button></form><p class="error" aria-live="polite"></p>
  <div class="fila"><button id="general">Público general</button><button id="caja">Caja de hoy</button></div>
  <p class="caja" id="estado"></p>
  ${sesion.rol === "delegado" ? '<button id="volver">Volver al panel</button>' : '<button class="enlace" id="chau">Cerrar sesión</button>'}`);
  tocar(".ayuda", () => ayuda([
    ["Escanear tarjeta", "Abrís la cámara y apuntás al QR de la persona."],
    ["Buscar por DNI", "Sirve si no anda la cámara o la persona no tiene el celular."],
    ["Sonidos", "Un pitido: puede pasar. Dos: ya había entrado hoy. Tres graves: no puede pasar."],
    ["Registrar ingreso", "Marcás quiénes entran, cómo pagan y lo confirmás."],
    ["Público general", "Para cobrarle a quien no tiene tarjeta."],
    ["Caja de hoy", "Cuánto se cobró en el día, en efectivo y por transferencia. Necesita señal."],
    ["Sin señal", "Podés seguir cobrando. Se manda solo cuando vuelve la señal, con la app abierta."],
    ["¿Cobraste mal?", "Avisale al delegado, que puede anular el cobro."]
  ]));
  tocar("#volver", panel); tocar("#chau", salir); tocar("#escanear", escanear); tocar("#general", publico);
  tocar("#caja", async () => { await enviarCola(); const r = await api("caja", { dia: hoy() }, 8000), n = (await pendientes()).length;
    alert("Hoy\nEfectivo: " + pesos(r.efectivo) + "\nTransferencia: " + pesos(r.transferencia) + "\nPersonas: " + r.personas + (n ? "\n\nHay " + n + " ingresos sin enviar que todavía no están sumados." : "")); });
  enviar(async c => resultado(await buscar({ dni: c.dni.value })));
  estado(); ponerAlDia();
}
// sonido y vibración: uno agudo si pasa, dos si ya había entrado, tres graves si no pasa
let audio;
addEventListener("pointerdown", () => { if (!sesion || sesion.rol === "persona") return; try { audio ||= new AudioContext(); audio.resume(); } catch {} });
function senal(tipo) {
  const [veces, tono] = { si: [1, 1000], repetido: [2, 650], no: [3, 250] }[tipo];
  try { navigator.vibrate?.(Array(veces).fill([150, 80]).flat()); } catch {}
  if (!audio) return;
  for (let i = 0; i < veces; i++) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.23;
    o.frequency.value = tono; g.gain.value = 0.3; o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.15);
  }
}
async function escanear(boton) {
  boton.disabled = true;
  try {
    if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "jsqr.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
    const video = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    if (!boton.isConnected) return video.getTracks().forEach(t => t.stop());   // ya cambió de pantalla
    camara = video;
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
        catch (e) { senal("no"); porteria(); return avisoError(e); }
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
  const d = new Date(hoy() + "T12:00:00").getDay(), t = P.feriados?.includes(hoy()) ? "finde" : d >= 2 && d <= 4 ? "semana" : d === 1 ? reglas(P).lunes || "" : "finde";
  return `<label>Tarifa general<select name="tarifa" required style="display:block;width:100%">${t ? "" : '<option value="">Lunes: elegí la tarifa</option>'}<option value="semana" ${t === "semana" ? "selected" : ""}>Martes a jueves</option><option value="finde" ${t === "finde" ? "selected" : ""}>Viernes a domingo</option></select></label>`;
}
const sinComas = n => n.replace(/,/g, "").trim();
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
  senal(!si ? "no" : H.horas.length ? "repetido" : "si");
  pantalla(`${p.local ? `<p class="caja"><b>Sin señal.</b> Datos guardados el ${fecha(p.local)}</p>` : ""}<div class="semaforo ${si ? "si" : ""}">${si ? "PUEDE PASAR" : "NO PUEDE PASAR"}</div><div class="caja" style="text-align:center">${p.foto ? `<img class="foto" style="width:240px;height:240px" src="${esc(p.foto)}" alt="Foto">` : `<p><b>${p.local && p.fv !== p.v ? "Foto no descargada" : "Sin foto"}: pedí el DNI.</b></p>`}<h2>${esc(p.apellido)}, ${esc(p.nombre)}</h2><small>DNI ${ocultar(p.dni)} · ${ESTADOS[p.estado]}</small>${cat ? `<p><b>${esc(cat.nombre)}</b></p>` : ""}</div>
  ${H.horas.length ? `<div class="caja" role="alert" style="border:3px solid var(--aviso)"><b style="color:var(--aviso)">Ya ingresó hoy a las ${H.horas.join(" y ")}</b><small>${[H.titular && "Afiliado", ...H.nombres].filter(Boolean).map(esc).join(", ")}${H.invitados ? ". Invitados usados: " + H.invitados : ""}</small></div>` : ""}
  ${!si ? "" : !cat ? '<p class="caja">No tengo su categoría o los precios. El delegado tiene que asignarla; después actualizá con señal.</p>' : `<form id="cobro">
    <div class="caja"><label class="check"><input type="checkbox" name="titular" ${H.titular && R.familiaSola ? "" : "checked"} ${R.familiaSola ? "" : "disabled"}><span>Vino el afiliado</span></label>${R.familiaGeneral && p.familia.length ? tarifaHoy(P) : ""}</div>
    ${p.familia.length ? `<div class="caja"><h2>Grupo familiar</h2>${p.familia.map((f, i) => `<label>${esc([f.nombre, f.parentesco, ocultar(f.dni)].filter(Boolean).join(" · "))}${H.nombres.has(sinComas(f.nombre)) ? " <b>(ya entró hoy)</b>" : ""}<select name="f${i}" style="display:block;width:100%"><option value="">No vino</option><option value="adulto">Entra · mayor de 12</option><option value="menor">Entra · 6 a 12 años</option><option value="bebe">Entra · menor de 6${R.bebesGratis ? " (gratis)" : ""}</option></select></label>`).join("")}</div>` : ""}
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
    const nuevos = van.filter(x => !H.nombres.has(sinComas(x.nombre))), n = t => nuevos.filter(x => x.tipo === t).length;
    const cupo = R.porGrupo ? (titular + van.length + antes ? P.maxInvitados : 0) : P.maxInvitados * (antes + cuenta((H.titular ? 0 : titular) + n("adulto"), n("menor"), n("bebe")));
    if (inv) { inv.max = Math.max(cupo - H.invitados, 0); $("#tope").textContent = inv.max; if (+inv.value > +inv.max) inv.value = inv.max; }
    const invitados = cant(f, "invitados"), autos = cant(f, "autos");
    // lo que paga el grupo: como el afiliado o precio general
    const g = R.familiaGeneral && p.familia.length ? P.general[f.elements.tarifa.value] : cat, bebes = R.bebesGratis ? 0 : de("bebe");
    const total = cat.adulto * titular + (g ? g.adulto * de("adulto") + g.menor * (de("menor") + bebes) : 0) + P.invitado * invitados + cat.auto * autos;
    const detalle = [cat.nombre, !titular && "sin el afiliado", "mayores " + (titular + de("adulto")), de("menor") && "6 a 12: " + de("menor"), de("bebe") && "menores de 6: " + de("bebe"), invitados && "invitados " + invitados, autos && "autos " + autos].filter(Boolean).join(" · ");
    return { total, detalle, cantidad: g ? titular + van.length + invitados : 0, acompanan: van.map(x => sinComas(x.nombre)),
      calc: { titular, adulto: de("adulto"), menor: de("menor"), bebe: de("bebe"), invitados, autos, tarifa: f.elements.tarifa?.value } };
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
    return { calc: { adulto: a, menor: m, bebe: b, autos, tarifa: f.elements.tarifa.value }, total: tarifa ? tarifa.adulto * a + tarifa.menor * (m + (gratis ? 0 : b)) + P.general.auto * autos : 0, cantidad: tarifa ? a + m + b : 0, detalle: ["General", "mayores " + a, m && "6 a 12: " + m, b && "menores de 6: " + b, autos && "autos " + autos].filter(Boolean).join(" · ") };
  }, { general: true });
}

