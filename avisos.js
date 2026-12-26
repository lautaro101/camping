// avisos al celular del delegado (Web Push sin contenido: no viaja ningún dato personal)
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const txt = t => b64(new TextEncoder().encode(t));
const ALG = { name: "ECDSA", namedCurve: "P-256" };
const leer = async env => (await env.DB.prepare("SELECT v FROM config WHERE k = 'vapid'").first())?.v;

export async function claves(env) {
  let c = await leer(env);
  if (!c) {
    const par = await crypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
    await env.DB.prepare("INSERT OR IGNORE INTO config (k, v) VALUES ('vapid', ?)")
      .bind(JSON.stringify({ pub: b64(await crypto.subtle.exportKey("raw", par.publicKey)), priv: await crypto.subtle.exportKey("jwk", par.privateKey) })).run();
    c = await leer(env);
  }
  return JSON.parse(c);
}

// sin id avisa a los delegados; con id, al afiliado
export async function avisar(env, id, estado) {
  const subs = id ? (await env.DB.prepare("SELECT v AS endpoint FROM config WHERE k = ?").bind("aviso:" + id).all()).results
    : (await env.DB.prepare("SELECT endpoint FROM suscripciones").all()).results;
  if (!subs.length) return;
  const { pub, priv } = await claves(env), llave = await crypto.subtle.importKey("jwk", priv, ALG, false, ["sign"]);
  for (const { endpoint } of subs) {
    try {
      if (id) await env.DB.prepare("INSERT OR REPLACE INTO config (k, v) VALUES (?, ?)").bind("nov:" + endpoint, estado).run();
      const datos = txt(JSON.stringify({ typ: "JWT", alg: "ES256" })) + "." + txt(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: "mailto:avisos@example.com" }));
      const firma = datos + "." + b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, llave, new TextEncoder().encode(datos)));
      const r = await fetch(endpoint, { method: "POST", headers: { TTL: "86400", Urgency: "high", Authorization: `vapid t=${firma}, k=${pub}` } });
      if (r.status === 404 || r.status === 410) await env.DB.prepare("DELETE FROM suscripciones WHERE endpoint = ?").bind(endpoint).run();
    } catch (e) { console.log("aviso", e.message); }
  }
}
