import { claves, avisar } from "./avisos.js";
import { PRECIOS } from "./precios.js";
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const error = (e, s = 400) => json({ error: e }, s);
const sha = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, "0")).join("");
// cada tarjeta tiene su par de claves: la privada va solo al dueño, portería recibe la pública
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
const desde64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
const EC = { name: "ECDSA", namedCurve: "P-256" }, FIRMA = { name: "ECDSA", hash: "SHA-256" };
async function llave(env, p) {
  if (p.qr.startsWith("{")) return JSON.parse(p.qr);
  const par = await crypto.subtle.generateKey(EC, true, ["sign", "verify"]);
  const k = await crypto.subtle.exportKey("jwk", par.privateKey);
  await env.DB.prepare("UPDATE personas SET qr = ? WHERE id = ? AND qr = ?").bind(JSON.stringify(k), p.id, p.qr).run();
  return JSON.parse((await env.DB.prepare("SELECT qr FROM personas WHERE id = ?").bind(p.id).first()).qr);
}
const publicaDe = k => ({ kty: k.kty, crv: k.crv, x: k.x, y: k.y });
async function firmaValida(env, p, t, firma) {
  try {
    const clave = await crypto.subtle.importKey("jwk", publicaDe(await llave(env, p)), EC, false, ["verify"]);
    return await crypto.subtle.verify(FIRMA, clave, desde64(firma), new TextEncoder().encode(p.id + ":" + t));
  } catch { return false; }
}
const azar = (n = 32) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
const txt = (v, n = 60) => String(v ?? "").trim().slice(0, n);
const soloNum = v => String(v ?? "").replace(/\D/g, "");
const DIA = 86400000;
const plata = v => Math.min(Math.max(Math.round(Number(v)) || 0, 0), 10000000);
const precios = async env => {
  const g = JSON.parse((await env.DB.prepare("SELECT v FROM config WHERE k = 'precios'").first())?.v || "null") || PRECIOS;
  return { ...g, reglas: { ...PRECIOS.reglas, ...g.reglas } };
};

// freno contra quien prueba claves o códigos: 5 errores = 15 minutos de espera
const frenado = async (env, k) => (await env.DB.prepare("SELECT hasta FROM intentos WHERE k = ?").bind(k).first())?.hasta > Date.now();
const fallo = (env, k, max = 5, espera = 900000) => env.DB.prepare("INSERT INTO intentos (k,n,hasta) VALUES (?,1,0) ON CONFLICT(k) DO UPDATE SET hasta = CASE WHEN n + 1 >= ? THEN ? ELSE 0 END, n = CASE WHEN n + 1 >= ? THEN 0 ELSE n + 1 END").bind(k, max, Date.now() + espera, max).run();
const perdonar = (env, k) => env.DB.prepare("DELETE FROM intentos WHERE k = ?").bind(k).run();

const codigoDe = (env, rol) => rol === "delegado" ? env.CODIGO_DELEGADO : env.CODIGO_PORTERIA;
async function abrir(env, quien, rol, marca = "") {
  const token = azar();
  await env.DB.prepare("INSERT INTO sesiones VALUES (?,?,?,?,?)").bind(await sha(token), quien, rol, marca, Date.now() + (rol === "persona" ? 365 : 30) * DIA).run();
  return token;
}
async function sesion(env, request) {
  const s = await env.DB.prepare("SELECT * FROM sesiones WHERE token = ? AND vence > ?").bind(await sha((request.headers.get("authorization") || "").slice(7)), Date.now()).first();
  // si se cambia el código del delegado o de portería, las sesiones viejas dejan de servir
  if (s && s.rol !== "persona" && s.marca !== await sha(codigoDe(env, s.rol) || "")) return null;
  return s;
}

function datos(b) {
  const d = { nombre: txt(b.nombre), apellido: txt(b.apellido), legajo: txt(b.legajo, 30), foto: String(b.foto || "") };
  if (!d.nombre || !d.apellido) return { mal: "Faltan el nombre o el apellido." };
  if (d.foto && (d.foto.length > 150000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.foto))) return { mal: "Esa foto no sirve. Probá con otra o guardá sin foto." };
  const f = Array.isArray(b.familia) ? b.familia.slice(0, 12) : [];
  d.familia = JSON.stringify(f.map(x => ({ nombre: txt(x?.nombre, 80), dni: soloNum(x?.dni).slice(0, 9), parentesco: txt(x?.parentesco, 30) })).filter(x => x.nombre));
  return d;
}
const publica = p => ({ id: p.id, dni: p.dni, nombre: p.nombre, apellido: p.apellido, legajo: p.legajo, familia: JSON.parse(p.familia), estado: p.estado, categoria: p.categoria, creado: p.creado, conFoto: !!(p.conFoto ?? p.foto) });
const completa = p => ({ ...publica(p), foto: p.foto });
const persona = (env, col, v) => env.DB.prepare(`SELECT * FROM personas WHERE ${col} = ?`).bind(v).first();

const abiertas = {   // sin sesión
  async registro(b, env, ctx, request) {
    const ip = "alta:" + (request.headers.get("cf-connecting-ip") || "");
    if (await frenado(env, ip)) return error("Demasiados registros desde esta conexión. Probá más tarde.", 429);
    const dni = soloNum(b.dni), d = datos(b);
    if (dni.length < 7 || dni.length > 9) return error("Revisá el DNI.");
    if (d.mal) return error(d.mal);
    if (!/^[0-9a-f]{64}$/.test(b.clave)) return error("Falta la clave.");
    if (await persona(env, "dni", dni)) return error("Ese DNI ya está registrado. Tocá «Ya tengo tarjeta».", 409);
    const id = crypto.randomUUID(), sal = azar(8);
    await env.DB.prepare("INSERT INTO personas (id,dni,nombre,apellido,legajo,foto,familia,qr,sal,hash,creado) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, dni, d.nombre, d.apellido, d.legajo, d.foto, d.familia, azar(16), sal, await sha(sal + b.clave), Date.now()).run();
    await fallo(env, ip, 40, 3600000);
    ctx?.waitUntil(avisar(env));
    return json({ token: await abrir(env, id, "persona") });
  },
  // la dirección de avisos es secreta: solo la conoce ese celular
  async novedad(b, env) {
    const k = "nov:" + String(b.endpoint || "").slice(0, 1000);
    const v = (await env.DB.prepare("SELECT v FROM config WHERE k = ?").bind(k).first())?.v;
    if (!v) return json({ texto: "" });
    await env.DB.prepare("DELETE FROM config WHERE k = ?").bind(k).run();
    const { caso, nombre } = JSON.parse(v);
    return json({ texto: (MENSAJES[caso] || "").replaceAll("{nombre}", () => nombre) });
  },
  async ingresar(b, env) {
    const dni = soloNum(b.dni), k = "dni:" + dni;
    if (await frenado(env, k)) return error("Demasiados intentos. Esperá 15 minutos.", 429);
    const p = await persona(env, "dni", dni), codigo = txt(b.codigo, 20).toUpperCase();
    if (!/^[0-9a-f]{64}$/.test(b.clave)) return error("Falta la clave.");
    const ok = p && (codigo ? p.reset === await sha(codigo) : p.hash === await sha(p.sal + b.clave));
    if (!ok) { await fallo(env, k); return error(codigo ? "DNI o código incorrecto." : "DNI o clave incorrectos.", 401); }
    if (codigo) {   // clave nueva con el código que dio el delegado
      await env.DB.batch([env.DB.prepare("UPDATE personas SET hash = ?, reset = NULL WHERE id = ?").bind(await sha(p.sal + b.clave), p.id), env.DB.prepare("DELETE FROM sesiones WHERE quien = ?").bind(p.id)]);
    }
    await perdonar(env, k);
    return json({ token: await abrir(env, p.id, "persona") });
  },
  async equipo(b, env, ctx, request) {   // delegado o portería
    const rol = b.rol === "delegado" ? "delegado" : "porteria", k = rol + ":" + (request.headers.get("cf-connecting-ip") || ""), bueno = codigoDe(env, rol);
    if (!bueno || bueno.length < 8) return error("Falta configurar el código en el servidor (mínimo 8 caracteres).", 500);
    if (await frenado(env, k)) return error("Demasiados intentos. Esperá 15 minutos.", 429);
    if (await sha(String(b.codigo || "")) !== await sha(bueno)) { await fallo(env, k); return error("Código incorrecto.", 401); }
    await perdonar(env, k);
    return json({ token: await abrir(env, rol, rol, await sha(bueno)), rol });
  }
};

// ingresos de hoy (hora argentina), sin los anulados
const deHoy = async (env, id) => {
  const desde = Date.parse(new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10) + "T00:00:00-03:00");
  const q = "SELECT persona,fecha,detalle,acompanan FROM ingresos WHERE anulado = 0 AND fecha >= ?" + (id ? " AND persona = ?" : "");
  return (await env.DB.prepare(q).bind(...(id ? [desde, id] : [desde])).all()).results;
};

// cuánto correspondía cobrar según las personas declaradas; null si no se puede saber
function calcular(P, p, c, general) {
  if (!c) return null;
  const n = v => Math.min(plata(v), 200), T = P.general[c.tarifa], R = P.reglas;
  const menores = n(c.menor) + (R.bebesGratis ? 0 : n(c.bebe));
  if (general) return T ? T.adulto * n(c.adulto) + T.menor * menores + P.general.auto * n(c.autos) : null;
  const cat = p && P.categorias.find(x => x.id === p.categoria);
  const g = cat && (R.familiaGeneral && JSON.parse(p.familia).length ? T : cat);
  return g ? cat.adulto * (c.titular ? 1 : 0) + g.adulto * n(c.adulto) + g.menor * menores + P.invitado * n(c.invitados) + cat.auto * n(c.autos) : null;
}

// feriados de internet (este año y el que viene); se guardan en config y se renuevan una vez por día
const FUENTES = [a => "https://api.argentinadatos.com/v1/feriados/" + a, a => "https://date.nager.at/api/v3/PublicHolidays/" + a + "/AR"];
export async function feriadosWeb(env) {
  const g = JSON.parse((await env.DB.prepare("SELECT v FROM config WHERE k = 'feriados'").first())?.v || "null") || { hasta: 0, fechas: [] };
  if (Date.now() < g.hasta) return g.fechas;
  const anio = new Date(Date.now() - 3 * 3600000).getUTCFullYear(), fechas = new Set(g.fechas.filter(f => f >= anio + "-"));
  let bien = false;
  for (const a of [anio, anio + 1]) {
    for (const url of FUENTES) {
      try {
        const r = await fetch(url(a), { signal: AbortSignal.timeout(4000) });
        const L = r.ok ? (await r.json()).map(x => x.fecha || x.date).filter(f => /^\d{4}-\d\d-\d\d$/.test(f) && f.startsWith(a + "-")) : [];
        if (!L.length) continue;
        [...fechas].filter(f => f.startsWith(a + "-")).forEach(f => fechas.delete(f));
        L.forEach(f => fechas.add(f)); if (a === anio) bien = true; break;
      } catch (e) { console.log("feriados", e.message); }
    }
  }
  const nuevo = { hasta: Date.now() + (bien ? 24 : 1) * 3600000, fechas: [...fechas].sort() };   // si falló, reintenta en 1 hora
  await env.DB.prepare("INSERT OR REPLACE INTO config (k, v) VALUES ('feriados', ?)").bind(JSON.stringify(nuevo)).run();
  return nuevo.fechas;
}

// textos de las notificaciones, uno para cada caso
const MENSAJES = {
  aprobada: "¡Bienvenido, {nombre}! Tu tarjeta fue aprobada. Ya podés mostrar tu QR en la entrada.",
  reactivada: "¡Buenas noticias, {nombre}! Tu tarjeta está habilitada otra vez.",
  baja: "{nombre}, tu tarjeta fue dada de baja. Para más información, hablá con el delegado.",
  rechazada: "{nombre}, no pudimos aprobar tu registro. Hablá con el delegado para revisarlo."
};

const rutas = {
  persona: {
    async yo(b, env, ctx, s) {
      const p = await persona(env, "id", s.quien);
      return p ? json({ ...completa(p), qr: await llave(env, p), categoriaNombre: (await precios(env)).categorias.find(c => c.id === p.categoria)?.nombre || "" }) : error("Tu registro fue dado de baja.", 401);
    },
    async avisame(b, env, ctx, s) {
      if (b.endpoint) {
        const e = String(b.endpoint);
        if (!e.startsWith("https://") || e.length > 1000) return error("Pedido inválido.");
        await env.DB.prepare("INSERT OR REPLACE INTO config (k, v) VALUES (?, ?)").bind("aviso:" + s.quien, e).run();
      }
      return json({ clave: (await claves(env)).pub });
    },
    async cambiar(b, env, ctx, s) {
      const d = datos(b), p = await persona(env, "id", s.quien);
      if (d.mal) return error(d.mal);
      if (!p) return error("Tu registro fue dado de baja.", 401);
      // cualquier cambio vuelve a pasar por el delegado (una persona rechazada o de baja sigue así)
      await env.DB.prepare("UPDATE personas SET nombre=?, apellido=?, legajo=?, foto=?, familia=?, estado = CASE WHEN estado = 'aprobada' THEN 'pendiente' ELSE estado END WHERE id = ?")
        .bind(d.nombre, d.apellido, d.legajo, d.foto, d.familia, s.quien).run();
      ctx?.waitUntil(avisar(env));
      return json({ ok: true });
    }
  },
  delegado: {
    async lista(b, env) {
      const [p] = await env.DB.batch(["SELECT id,dni,nombre,apellido,legajo,familia,estado,categoria,creado, foto <> '' AS conFoto FROM personas ORDER BY creado DESC"].map(q => env.DB.prepare(q)));
      return json({ personas: p.results.map(publica), precios: await precios(env), feriadosAuto: await feriadosWeb(env) });
    },
    async foto(b, env) { const p = await persona(env, "id", txt(b.id)); return p ? json({ foto: p.foto }) : error("No existe.", 404); },
    async estado(b, env, ctx) {
      if (!["aprobada", "rechazada", "baja", "pendiente"].includes(b.estado)) return error("Estado inválido.");
      const p = await persona(env, "id", txt(b.id));
      if (!p) return error("No existe.", 404);
      const cat = b.categoria === undefined ? p.categoria : txt(b.categoria);
      if (b.estado === "aprobada" && !(await precios(env)).categorias.some(c => c.id === cat)) return error("Elegí la categoría antes de aprobar.");
      await env.DB.prepare("UPDATE personas SET estado = ?, categoria = ? WHERE id = ?").bind(b.estado, cat, p.id).run();
      const caso = b.estado === "aprobada" && p.estado === "baja" ? "reactivada" : b.estado;
      if (b.estado !== p.estado && ["aprobada", "baja", "rechazada"].includes(b.estado)) ctx?.waitUntil(avisar(env, p.id, JSON.stringify({ caso, nombre: p.nombre })));
      return json({ ok: true });
    },
    async guardarPrecios(b, env) {
      const v = b.precios, base = await precios(env);
      const par = x => ({ adulto: plata(x?.adulto), menor: plata(x?.menor) });
      const nuevo = {
        feriados: (Array.isArray(v?.feriados) ? v.feriados : base.feriados || []).filter(f => /^\d{4}-\d\d-\d\d$/.test(f)).slice(0, 80),
        categorias: base.categorias.map(c => { const n = v?.categorias?.find(x => x.id === c.id); return n ? { ...c, ...par(n), auto: plata(n.auto), invita: !!n.invita } : c; }),
        general: { semana: par(v?.general?.semana), finde: par(v?.general?.finde), auto: plata(v?.general?.auto) },
        invitado: plata(v?.invitado), maxInvitados: Math.min(plata(v?.maxInvitados), 20),
        reglas: { ...Object.fromEntries(Object.keys(PRECIOS.reglas).map(k => [k, !!(v?.reglas?.[k] ?? base.reglas[k])])), lunes: ["semana", "finde"].includes(v?.reglas?.lunes) ? v.reglas.lunes : "" }
      };
      await env.DB.prepare("INSERT OR REPLACE INTO config (k, v) VALUES ('precios', ?)").bind(JSON.stringify(nuevo)).run();
      return json({ ok: true });
    },
    async anular(b, env) {
      await env.DB.prepare("UPDATE ingresos SET anulado = 1 WHERE id = ?").bind(Number(b.id) || 0).run();
      return json({ ok: true });
    },
    async borrar(b, env) {
      const id = txt(b.id);
      await env.DB.batch([env.DB.prepare("DELETE FROM personas WHERE id = ?").bind(id), env.DB.prepare("DELETE FROM sesiones WHERE quien = ?").bind(id)]);
      return json({ ok: true });
    },
    async reset(b, env) {
      const codigo = azar(4).toUpperCase();
      await env.DB.prepare("UPDATE personas SET reset = ? WHERE id = ?").bind(await sha(codigo), txt(b.id)).run();
      return json({ codigo });
    },
    async avisos(b, env) {
      if (b.endpoint) {
        const e = String(b.endpoint);
        if (!e.startsWith("https://") || e.length > 1000) return error("Pedido inválido.");
        await env.DB.prepare("INSERT OR REPLACE INTO suscripciones (endpoint) VALUES (?)").bind(e).run();
      }
      return json({ clave: (await claves(env)).pub });
    }
  },
  porteria: {
    async buscar(b, env) {   // por QR escaneado o por DNI
      const [, id, t, firma] = String(b.qr || "").slice(0, 200).split(":");
      const p = b.qr ? await persona(env, "id", txt(id)) : await persona(env, "dni", soloNum(b.dni));
      if (b.qr && p) {   // el QR tiene que estar firmado y tener menos de 5 minutos
        if (!firma || !await firmaValida(env, p, t, firma)) return error("Código QR inválido.");
        const edad = Date.now() - Number(t);
        if (edad > 300000 || edad < -120000) return error("QR vencido: que genere uno nuevo.", 410);
      }
      return p ? json({ ...completa(p), hoy: await deHoy(env, p.id) }) : error("No está registrado.", 404);
    },
    async padron(b, env) {   // lista para trabajar sin señal (del QR solo viaja la huella, no sirve para copiar tarjetas)
      const r = (await env.DB.prepare("SELECT id,dni,nombre,apellido,estado,categoria,familia,qr, length(foto) || ':' || substr(foto,-32) AS v FROM personas").all()).results;
      const H = await deHoy(env);
      const P = await precios(env);
      P.feriados = [...new Set([...(P.feriados || []), ...await feriadosWeb(env)])];
      return json({ precios: P, personas: await Promise.all(r.map(async p => ({ id: p.id, dni: p.dni, nombre: p.nombre, apellido: p.apellido, estado: p.estado, categoria: p.categoria, familia: JSON.parse(p.familia), pub: publicaDe(await llave(env, p)), v: p.v, hoy: H.filter(i => i.persona === p.id) }))) });
    },
    async fotos(b, env) {
      const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 25).map(x => txt(x));
      if (!ids.length) return json({ fotos: [] });
      return json({ fotos: (await env.DB.prepare(`SELECT id, foto FROM personas WHERE id IN (${ids.map(() => "?")})`).bind(...ids).all()).results });
    },
    async caja(b, env, ctx, s) {   // totales de un día, un fin de semana o la temporada (hora argentina)
      const elegido = Date.parse(txt(b.dia, 10) + "T00:00:00-03:00");
      if (!elegido) return error("Fecha inválida.");
      let desde = elegido, hasta = elegido + DIA;
      const f = new Date(elegido - 3 * 3600000);
      if (b.periodo === "finde") {   // de viernes a domingo más los feriados pegados; entre semana, el anterior
        const fer = new Set([...((await precios(env)).feriados || []), ...await feriadosWeb(env)]);
        const feriado = t => fer.has(new Date(t - 3 * 3600000).toISOString().slice(0, 10));
        const bloque = viernes => {
          let a = viernes, z = viernes + 3 * DIA;
          while (feriado(a - DIA)) a -= DIA;
          while (feriado(z)) z += DIA;
          return [a, z];
        };
        const viernes = elegido - ((f.getUTCDay() + 2) % 7) * DIA, proximo = bloque(viernes + 7 * DIA);
        [desde, hasta] = elegido >= proximo[0] ? proximo : bloque(viernes);
      } else if (b.periodo === "temporada") {   // del 1 de octubre al 30 de abril
        const a = f.getUTCFullYear() - (f.getUTCMonth() >= 9 ? 0 : 1);
        desde = Date.parse(a + "-10-01T00:00:00-03:00"); hasta = Date.parse((a + 1) + "-05-01T00:00:00-03:00");
      }
      const r = (await env.DB.prepare("SELECT * FROM ingresos WHERE fecha >= ? AND fecha < ? ORDER BY fecha DESC").bind(desde, hasta).all()).results;
      const ok = r.filter(i => !i.anulado), suma = m => ok.filter(i => i.medio === m).reduce((n, i) => n + i.total, 0);
      const dias = {};
      for (const i of ok) {
        const d = new Date(i.fecha - 3 * 3600000).toISOString().slice(0, 10), x = dias[d] ||= { dia: d, total: 0, personas: 0 };
        x.total += i.total; x.personas += i.cantidad;
      }
      return json({ desde, hasta: hasta - DIA, dias: Object.values(dias), efectivo: suma("efectivo"), transferencia: suma("transferencia"), personas: ok.reduce((n, i) => n + i.cantidad, 0), ingresos: s.rol === "delegado" ? r : [] });
    },
    async ingreso(b, env) {   // puede llegar tarde (hecho sin señal): se anota siempre, con su hora real
      const general = b.general === true, id = general ? "general" : txt(b.id), ahora = Date.now(), f = Number(b.fecha);
      if (!id) return error("Pedido inválido.");
      const fecha = f > ahora - 30 * DIA && f <= ahora + 600000 ? f : ahora;
      const p = general ? null : await persona(env, "id", id);
      let nombre = general ? "Público general" : (p ? p.apellido + ", " + p.nombre : txt(b.nombre, 130)) + (p?.estado === "aprobada" ? "" : " (REVISAR: ya no está habilitada)");
      const van = (Array.isArray(b.acompanan) ? b.acompanan : []).slice(0, 12).map(x => txt(x, 80)).filter(Boolean).join(", ");
      const total = plata(b.total), medio = !total ? "sin cargo" : b.medio === "transferencia" ? "transferencia" : "efectivo";
      const debia = calcular(await precios(env), p, b.calc, general);
      if (debia === null) nombre += " (REVISAR: total sin verificar)";
      else if (debia !== total) nombre += " (REVISAR: se cobró $" + total + " y correspondía $" + debia + ")";
      // si el mismo ingreso se manda dos veces, queda una sola vez
      await env.DB.prepare("INSERT INTO ingresos (persona,nombre,dni,acompanan,fecha,total,medio,detalle,cantidad) SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM ingresos WHERE persona = ? AND fecha = ?)")
        .bind(id, nombre, general ? "" : p ? p.dni : soloNum(b.dni), van, fecha, total, medio, txt(b.detalle, 300), Math.min(plata(b.cantidad), 200), id, fecha).run();
      return json({ ok: true });
    }
  }
};

export async function api(request, env, ctx) {
  if (request.method !== "POST") return error("Método no permitido.", 405);
  const ruta = new URL(request.url).pathname.slice(5);
  let b; try { b = await request.json(); } catch { return error("Pedido inválido."); }
  if (!b || typeof b !== "object") return error("Pedido inválido.");
  if (Object.hasOwn(abiertas, ruta)) return abiertas[ruta](b, env, ctx, request);
  const s = await sesion(env, request);
  if (!s) return error("Volvé a ingresar.", 401);
  if (ruta === "salir") { await env.DB.prepare("DELETE FROM sesiones WHERE token = ?").bind(s.token).run(); return json({ ok: true }); }
  // el delegado también puede usar la pantalla de portería
  const tabla = Object.hasOwn(rutas[s.rol], ruta) ? rutas[s.rol] : s.rol === "delegado" ? rutas.porteria : {};
  return Object.hasOwn(tabla, ruta) ? tabla[ruta](b, env, ctx, s) : error("No permitido.", 403);
}

export default {
  async fetch(request, env, ctx) {
    if (!new URL(request.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try { return await api(request, env, ctx); }
    catch (e) { console.log(e.message); return error(/no such table/i.test(e.message) ? "Faltan las tablas: corré el comando del schema.sql" : "Error del servidor.", 500); }
  }
};
