// precios del volante (temporada 2026/27). Después se cambian desde el panel del delegado, no acá.
const c = (id, nombre, adulto, menor, auto, invita = true) => ({ id, nombre, adulto, menor, auto, invita });
export const PRECIOS = {
  categorias: [
    c("uom-mutual", "UOM / Mutual", 0, 0, 0),
    c("uom-quilmes", "UOM Quilmes 2,5%", 0, 0, 5000),
    c("mutual", "Mutual", 5000, 2500, 5000),
    c("uom-otras", "UOM (otras seccionales)", 6000, 3000, 5000),
    c("jubilados", "Jubilados UOM", 0, 0, 0),
    c("jubilados-otras", "Jubilados UOM (otras seccionales)", 6000, 6000, 5000),
    c("uom2", "UOM 2%", 5000, 2500, 5000),
    c("uom2-otras", "UOM 2% (otras seccionales)", 8000, 4000, 5000),
    c("convenios", "Convenios", 8000, 8000, 5000, false)
  ],
  general: { semana: { adulto: 15000, menor: 7500 }, finde: { adulto: 20000, menor: 10000 }, auto: 5000 },
  invitado: 5000, maxInvitados: 2,
  reglas: { porGrupo: false, invitanMenores: true, invitanBebes: true, familiaSola: true, familiaGeneral: false, bebesGratis: true, lunes: "" }
};
