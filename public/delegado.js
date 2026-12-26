/* ---------- delegado ---------- */
let pest = "pendiente", pestVista = "", catVista = "todas";
const sinAcentos = t => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
async function panel() {
  let D; try { D = await api("lista"); } catch (e) { if (!sesion) return; pantalla(`<p class="error">${esc(e.message)}</p><button id="r">Reintentar</button>`); return tocar("#r", panel); }
  const misma = pestVista === pest && $("#q"), antes = misma ? { q: $("#q").value, y: scrollY } : null;
  pestVista = pest;
  pantalla(`<h1 class="titulo"><img src="emblema.png" alt=""><span>Panel del delegado<small>Afiliados, caja y ajustes del Camping UOM</small></span><button type="button" class="ayuda" aria-label="Ayuda">?</button></h1><div class="pest">${[["pendiente", "Pendientes"], ["todos", "Todos"], ["caja", "Caja"], ["precios", "Ajustes"]].map(([k, t]) => `<button data-p="${k}" class="${k === pest ? "pri" : ""}">${t}${k === "pendiente" ? " (" + D.personas.filter(p => p.estado === k).length + ")" : ""}</button>`).join("")}</div>
  <label ${pest === "caja" || pest === "precios" ? "hidden" : ""}>Buscar<input id="q" placeholder="Nombre o DNI"></label>
  <label ${pest === "caja" || pest === "precios" ? "hidden" : ""}>Categoría<select id="filtro" style="display:block;width:100%">${[["todas", "Todas"], ["", "Sin categoría"], ...D.precios.categorias.map(c => [c.id, c.nombre])].map(([v, t]) => `<option value="${esc(v)}" ${v === catVista ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label><p class="error"></p><div id="lista"></div>
  <div class="fila"><button class="pri" id="act">Actualizar</button><button id="puerta">Ir a portería</button></div><details class="caja"><summary>Más opciones</summary><button id="avisos">Activar avisos en este ${movil ? "celular" : "equipo"}</button><button id="excel">Descargar para Excel</button><button id="chau">Cerrar sesión</button></details>`);
  const pintar = () => {
    const q = sinAcentos($("#q").value.trim()), hay = t => sinAcentos(t).includes(q);
    if (pest === "caja") return verCaja();
    if (pest === "precios") return verPrecios(D.precios, D.feriadosAuto);
    $("#lista").innerHTML = (D.personas.filter(p => (pest === "todos" || p.estado === pest) && (catVista === "todas" || (p.categoria || "") === catVista) && hay(p.nombre + " " + p.apellido + " " + p.dni)).map(p => `<div class="caja" data-id="${esc(p.id)}"><details class="ficha" ${pest === "pendiente" ? "open" : ""}><summary><b>${esc(p.apellido)}, ${esc(p.nombre)}</b> <span class="sello ${esc(p.estado)}">${ESTADOS[p.estado]}</span></summary><small>DNI ${esc(p.dni)}${p.legajo ? " · Legajo " + esc(p.legajo) : ""} · se registró el ${fecha(p.creado)}</small>${p.familia.map(f => `<small>+ ${esc([f.nombre, f.parentesco, f.dni].filter(Boolean).join(" · "))}</small>`).join("")}
        <label>Categoría<select data-cat style="display:block;width:100%"><option value="">Elegir…</option>${D.precios.categorias.map(c => `<option value="${esc(c.id)}" ${c.id === p.categoria ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select></label>
        ${p.conFoto ? `<img class="foto" hidden alt="Foto de ${esc(p.nombre)}"><button data-a="foto">Ver foto</button>` : "<small>Sin foto</small>"}<div class="fila">${p.estado === "aprobada" ? '<button data-a="baja">Dar de baja</button>' : '<button class="pri" data-a="aprobada">Aprobar</button>'}${p.estado === "pendiente" ? '<button data-a="rechazada">Rechazar</button>' : ""}</div><details><summary>Más opciones</summary><div class="fila"><button data-a="reset">Clave olvidada</button><button class="rojo" data-a="borrar">Borrar</button></div></details></details></div>`)
    ).join("") || "<p>No hay nada para mostrar.</p>";
  };
  if (antes) $("#q").value = antes.q;
  pintar(); $("#q").oninput = pintar;
  tocar(".ayuda", () => ayuda([
    ["Pendientes", "La gente que se registró y espera tu aprobación. Elegí la categoría y tocá Aprobar, o Rechazar."],
    ["Todos", "Todas las personas. Podés buscar por nombre o DNI y filtrar por categoría."],
    ["Dar de baja", "La persona deja de poder entrar."],
    ["Clave olvidada", "Te da un código para pasarle a la persona, así elige una clave nueva."],
    ["Borrar", "Elimina a la persona. Usalo solo si estás seguro."],
    ["Caja", "Lo cobrado en un día, un fin de semana (viernes a domingo, con los feriados pegados) o la temporada (octubre a abril). Para anular un cobro, miralo por día."],
    ["Ajustes", "Precios, invitados y reglas de entrada. Acordate de guardar."],
    ["Actualizar", "Trae las novedades."],
    ["Ir a portería", "Para cobrar y controlar la entrada vos mismo."],
    ["Más opciones", "Activar avisos, bajar la lista de personas para Excel y cerrar sesión."]
  ]));
  $("#filtro").onchange = e => { catVista = e.target.value; pintar(); };
  if (antes) scrollTo(0, antes.y);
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
    } catch (x) {
      const m = caja.querySelector("[role=alert]") || caja.appendChild(Object.assign(document.createElement("p"), { role: "alert" }));
      m.setAttribute("role", "alert"); m.style.cssText = "color:var(--mal);font-weight:600"; m.textContent = x.message;
    }
  };
  $("#lista").onchange = async e => {
    if (!e.target.matches("[data-cat]")) return;
    const id = e.target.closest("[data-id]").dataset.id, p = D.personas.find(x => x.id === id);
    p.categoria = e.target.value;
    if (p.estado === "aprobada") { try { await api("estado", { id, estado: "aprobada", categoria: p.categoria }); } catch (x) { avisoError(x); } }
  };
  tocar("#act", panel); tocar("#puerta", porteria); tocar("#chau", salir);
  tocar("#avisos", async b => {
    await suscribir("avisos"); b.textContent = "Avisos activados";
  });
  tocar("#excel", () => bajarCSV("camping", [["Apellido", "Nombre", "DNI", "Legajo", "Categoría", "Estado", "Grupo familiar", "Registrado"], ...D.personas.map(p => [p.apellido, p.nombre, p.dni, p.legajo, D.precios.categorias.find(c => c.id === p.categoria)?.nombre, ESTADOS[p.estado], p.familia.map(f => [f.nombre, f.parentesco, f.dni].filter(Boolean).join(" ")).join(" / "), fecha(p.creado)])]));
}
function bajarCSV(nombre, filas) {
  // las celdas que empiezan con = + - @ se anteceden con ' para que Excel no las ejecute
  const celda = v => '"' + String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + filas.map(f => f.map(celda).join(";")).join("\r\n")], { type: "text/csv" })); a.download = nombre + ".csv"; a.click();
}

/* ---------- caja y precios ---------- */
let periodo = "dia";
const corta = t => new Date(t).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
async function verCaja(dia = hoy()) {
  const caja = $("#lista");
  let r; try { r = await api("caja", { dia, periodo }); } catch (e) { return avisoError(e); }
  if (pest !== "caja") return;
  caja.innerHTML = `<div class="filtros"><label>Ver<select id="periodo" style="display:block;width:100%">${[["dia", "Un día"], ["finde", "Fin de semana"], ["temporada", "Temporada"]].map(([v, t]) => `<option value="${v}" ${v === periodo ? "selected" : ""}>${t}</option>`).join("")}</select></label><label>Fecha<input type="date" id="dia" value="${esc(dia)}"></label></div><div class="caja">${periodo === "dia" ? "" : `<small>Del ${corta(r.desde)} al ${corta(r.hasta)}</small>`}<h2>Total ${pesos(r.efectivo + r.transferencia)}</h2>Efectivo: ${pesos(r.efectivo)}<br>Transferencia: ${pesos(r.transferencia)}<br>Personas: ${r.personas}</div>
    <button id="csv">Descargar para Excel</button>` +
    (periodo !== "dia" ? r.dias.map(d => `<div class="caja"><b>${corta(d.dia + "T12:00:00-03:00")}</b><small>${pesos(d.total)} · ${d.personas} personas</small></div>`).join("") || "<p>No hay cobros en ese período.</p>" : r.ingresos.map(i => `<div class="caja"><b>${i.anulado ? "<s>" + esc(i.nombre) + "</s> (anulado)" : esc(i.nombre)}</b><small>${fecha(i.fecha)} · ${pesos(i.total)} · ${esc(i.medio)}</small><small>${esc(i.detalle)}</small>${i.acompanan ? "<small>Con: " + esc(i.acompanan) + "</small>" : ""}${i.anulado ? "" : `<button class="rojo" data-anular="${i.id}">Anular</button>`}</div>`).join(""));
  $("#periodo").onchange = e => { periodo = e.target.value; verCaja(dia); };
  $("#dia").onchange = e => verCaja(e.target.value || hoy());
  tocar("#csv", () => bajarCSV("caja-" + periodo + "-" + dia, [["Hora", "Nombre", "DNI", "Personas", "Detalle", "Total", "Medio", "Anulado"], ...r.ingresos.map(i => [fecha(i.fecha), i.nombre, i.dni, i.cantidad, i.detalle, i.total, i.medio, i.anulado ? "SÍ" : ""])]));
  caja.querySelectorAll("[data-anular]").forEach(b => b.onclick = async () => { if (!confirm("¿Anular este cobro? Deja de sumar en la caja.")) return; try { await api("anular", { id: +b.dataset.anular }); verCaja(dia); } catch (e) { avisoError(e); } });
}
// reglas de la entrada que se cambian en Ajustes: [clave, texto]
const REGLAS = [["familiaSola", "El grupo familiar puede entrar sin el afiliado"], ["familiaGeneral", "El grupo familiar paga precio general (si no, paga como el afiliado)"], ["bebesGratis", "Los menores de 6 entran gratis (si no, pagan como menor)"], ["porGrupo", "El máximo de invitados es por familia (si no, es por cada integrante)"], ["invitanMenores", "Los chicos de 6 a 12 suman invitados"], ["invitanBebes", "Los menores de 6 suman invitados"]];
const reglas = P => ({ familiaSola: true, invitanMenores: true, invitanBebes: true, bebesGratis: true, ...P.reglas });
function verPrecios(P, auto = []) {
  const proximos = auto.filter(f => f >= hoy()).map(f => f.split("-").reverse().join("/"));
  const R = reglas(P);
  const n = (nombre, v, t) => `<label>${t}<input name="${nombre}" type="number" min="0" step="1" value="${v}" required></label>`;
  $("#lista").innerHTML = `<form>${P.categorias.map((c, i) => `<div class="caja"><h2>${esc(c.nombre)}</h2><div class="fila">${n("a" + i, c.adulto, "Entrada")}${n("m" + i, c.menor, "Menor")}${n("e" + i, c.auto, "Auto")}</div><label class="check"><input type="checkbox" name="i${i}" ${c.invita ? "checked" : ""}><span>Puede traer invitados</span></label></div>`).join("")}
    <div class="caja"><h2>Público general</h2><div class="fila">${n("sa", P.general.semana.adulto, "Mar a jue")}${n("sm", P.general.semana.menor, "Menor")}</div><div class="fila">${n("fa", P.general.finde.adulto, "Vie a dom")}${n("fm", P.general.finde.menor, "Menor")}</div>${n("ga", P.general.auto, "Auto")}</div>
    <div class="caja"><h2>Invitados</h2><div class="fila">${n("inv", P.invitado, "Precio c/u")}${n("max", P.maxInvitados, "Máximo")}</div></div>
    <div class="caja"><h2>Reglas</h2>${REGLAS.map(([k, t]) => `<label class="check"><input type="checkbox" name="${k}" ${R[k] ? "checked" : ""}><span>${t}</span></label>`).join("")}
    <label>Tarifa general de los lunes<select name="lunes" style="display:block;width:100%">${[["", "La elige portería"], ["semana", "Martes a jueves"], ["finde", "Viernes a domingo"]].map(([v, t]) => `<option value="${v}" ${v === (R.lunes || "") ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
    <div class="caja"><h2>Feriados</h2><label>Los nacionales se cargan solos. Acá agregá otros, una fecha por línea (día/mes/año). Esos días se cobra la tarifa de viernes a domingo.<textarea name="feriados" rows="5" style="display:block;width:100%">${(P.feriados || []).map(f => f.split("-").reverse().join("/")).join("\n")}</textarea></label><b>Próximos feriados cargados solos</b><small>${proximos.join(", ") || "Todavía no hay ninguno cargado. Revisá más tarde o anotalos a mano."}</small></div>
    <p class="error" aria-live="polite"></p><button class="pri">Guardar ajustes</button></form>`;
  enviar(async c => {
    const v = k => +c[k].value;
    const feriados = c.feriados.value.split("\n").map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (!m) throw new Error("Fecha mal escrita: " + l);
      return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    });
    await api("guardarPrecios", { precios: { feriados, categorias: P.categorias.map((x, i) => ({ id: x.id, adulto: v("a" + i), menor: v("m" + i), auto: v("e" + i), invita: c["i" + i].checked })), general: { semana: { adulto: v("sa"), menor: v("sm") }, finde: { adulto: v("fa"), menor: v("fm") }, auto: v("ga") }, invitado: v("inv"), maxInvitados: v("max"), reglas: { ...Object.fromEntries(REGLAS.map(([k]) => [k, c[k].checked])), lunes: c.lunes.value } } });
    alert("Ajustes guardados."); panel();
  });
}

