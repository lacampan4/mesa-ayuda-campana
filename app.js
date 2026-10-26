// =====================================================================
//  MESA DE AYUDA LA CAMPANA - Lógica principal (JavaScript puro)
// =====================================================================
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);

let perfil = null;        // datos del usuario logueado
let tickets = [];         // tickets cargados
let soloMios = false;

// ---------------- Utilidades ----------------
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fecha = (f) => f ? new Date(f).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short" }) : "—";
const cls = (t) => String(t).replace(/\s+/g, "-");
const badgeP = (p) => `<span class="badge p-${cls(p)}">${esc(p)}</span>`;
const badgeE = (e) => `<span class="badge e-${cls(e)}">${esc(e)}</span>`;
const opciones = (sel, lista, primero) => { sel.innerHTML = (primero ? `<option value="">${primero}</option>` : "") + lista.map((x) => `<option>${esc(x)}</option>`).join(""); };
function aviso(texto) { const t = $("toast"); t.textContent = texto; t.classList.remove("hidden"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.add("hidden"), 3500); }
function msg(el, texto, tipo) { el.textContent = texto; el.className = "msg " + (tipo || ""); }
// Pone el título de cada columna en sus celdas (para verlas como tarjetas en celular)
function etiquetar(tabla) {
  const titulos = [...tabla.querySelectorAll("th")].map((th) => th.textContent);
  tabla.querySelectorAll("tr").forEach((tr) => tr.querySelectorAll("td").forEach((td, i) => td.dataset.label = titulos[i] || ""));
}
function mostrar(vista) { ["vistaAuth", "vistaUsuario", "vistaAdmin", "vistaReportes", "vistaInformeOEA"].forEach((v) => $(v).classList.toggle("hidden", v !== vista)); }

// ---------------- Inicio ----------------
opciones($("selSede"), SEDES, "Selecciona tu sede");
opciones($("selTipo"), TIPOS, "Selecciona");
opciones($("selPrioridad"), PRIORIDADES, "Selecciona");
opciones($("selTecnico"), TECNICOS, "Selecciona a quién va dirigido");
opciones($("fEstado"), ESTADOS, "Todos los estados");
opciones($("fPrioridad"), PRIORIDADES, "Todas las prioridades");
opciones($("fTipo"), TIPOS, "Todos los tipos");
opciones($("fTecnico"), TECNICOS, "Todos los técnicos");
opciones($("fSede"), SEDES, "Todas las sedes");

db.auth.onAuthStateChange((evento, sesion) => {
  setTimeout(async () => {
    await cargarSesion(sesion);
    // Llegó desde el enlace "olvidé mi contraseña" del correo
    if (evento === "PASSWORD_RECOVERY") ventanaClave("Crea tu nueva contraseña", async (clave) => {
      const { error } = await db.auth.updateUser({ password: clave });
      if (error) throw error;
      aviso("Contraseña actualizada");
    });
  }, 0);
});

// Ventana para escribir una contraseña nueva (usada por el usuario y por el admin)
function ventanaClave(titulo, guardar) {
  $("modalContenido").innerHTML = `
    <h2 class="card-title">${esc(titulo)}</h2>
    <form class="form" id="formClave">
      <label>Nueva contraseña (mínimo 6)<input type="password" name="c1" minlength="6" required autocomplete="new-password" /></label>
      <label>Repite la contraseña<input type="password" name="c2" minlength="6" required autocomplete="new-password" /></label>
      <button class="btn btn-red btn-block">Guardar contraseña</button>
      <p class="msg" id="claveMsg"></p>
    </form>`;
  $("modal").classList.remove("hidden");
  $("formClave").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (f.get("c1") !== f.get("c2")) return msg($("claveMsg"), "Las contraseñas no coinciden", "error");
    const btn = e.target.querySelector("button"); btn.disabled = true;
    try { await guardar(f.get("c1")); cerrarModal(); }
    catch (err) { msg($("claveMsg"), err.message, "error"); }
    btn.disabled = false;
  };
}

async function cargarSesion(sesion) {
  if (!sesion) {
    ["formReporte", "formTicket"].forEach((id) => $(id).reset());
    $("waBox").classList.add("hidden"); $("tablaMisTickets").innerHTML = ""; $("tablaReportes").innerHTML = "";
    perfil = null; $("userBox").classList.add("hidden"); $("menu").innerHTML = ""; mostrar("vistaAuth"); return; }
  const { data, error } = await db.from("perfiles").select("*").eq("id", sesion.user.id).single();
  if (error) { aviso("No se encontró tu perfil: " + error.message); return; }
  perfil = data;
  $("userName").textContent = perfil.nombre;
  $("userSede").textContent = perfil.sede + (perfil.rol === "admin" ? " · Administrador" : perfil.rol === "oea" ? " · OEA" : "");
  $("userBox").classList.remove("hidden");

  if (perfil.rol === "admin") {
    $("menu").innerHTML = `<a class="active" data-ir="tickets">Tickets</a><a data-ir="informes">Informes</a><a data-ir="usuarios">Usuarios</a><a data-ir="nuevo">Crear ticket</a>`;
    mostrar("vistaAdmin"); cargarTicketsAdmin(); escucharTiempoReal();
  } else {
    $("menu").innerHTML = `<a class="active" data-ir="nuevo">Crear ticket</a><a data-ir="reportes">Reporte de abusos e incidentes OEA</a>` +
      (perfil.rol === "oea" ? `<a data-ir="informeoea">Informe OEA</a>` : "");
    mostrar("vistaUsuario"); cargarMisTickets();
  }
}

// ---------------- Login / Registro ----------------
document.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => {
  document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("active", x === b));
  $("formLogin").classList.toggle("hidden", b.dataset.tab !== "login");
  $("formRegistro").classList.toggle("hidden", b.dataset.tab !== "registro");
  $("formOlvido").classList.add("hidden");
  msg($("authMsg"), "");
});

// ----- Olvidé mi contraseña -----
$("lnkOlvido").onclick = () => { $("formLogin").classList.add("hidden"); $("formOlvido").classList.remove("hidden"); msg($("authMsg"), ""); };
$("lnkVolver").onclick = () => { $("formOlvido").classList.add("hidden"); $("formLogin").classList.remove("hidden"); msg($("authMsg"), ""); };
$("formOlvido").onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("button"); btn.disabled = true;
  const email = new FormData(e.target).get("email");
  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  btn.disabled = false;
  if (error) return msg($("authMsg"), error.message.includes("rate limit")
    ? "Se enviaron demasiados correos. Intenta más tarde o pide a Sistemas una contraseña temporal." : error.message, "error");
  msg($("authMsg"), "Si el correo está registrado, te llegará un enlace (revisa también Spam).", "ok");
};

$("formLogin").onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  msg($("authMsg"), "Ingresando...");
  const { error } = await db.auth.signInWithPassword({ email: f.get("email"), password: f.get("password") });
  if (error) msg($("authMsg"), error.message === "Invalid login credentials" ? "Correo o contraseña incorrectos" : error.message, "error");
  else msg($("authMsg"), "");
};

$("formRegistro").onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  msg($("authMsg"), "Creando cuenta...");
  const { data, error } = await db.auth.signUp({
    email: f.get("email"), password: f.get("password"),
    options: { data: { nombre: f.get("nombre").trim(), sede: f.get("sede") } },
  });
  if (error) return msg($("authMsg"), error.message, "error");
  e.target.reset();
  if (!data.session) msg($("authMsg"), "Cuenta creada. Revisa tu correo para confirmarla y luego ingresa.", "ok");
};

$("btnSalir").onclick = () => db.auth.signOut();

// ---------------- WHATSAPP ----------------
const ICONO_WA = `<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3z"/></svg>`;

function linkWhatsApp(t) {
  const numero = String(WHATSAPP[t.asignado_a] || "").replace(/\D/g, "");
  if (numero.length < 10) return null; // número no configurado en config.js
  const texto =
`*Mesa de Ayuda La Campana*
*Ticket #${t.id}*

*Solicitante:* ${t.solicitante}
*Sede:* ${t.sede}
*Fecha:* ${fecha(t.creado_en)}
*Tipo:* ${t.tipo}
*Prioridad:* ${t.prioridad}
*Asunto:* ${t.asunto}

*Descripción:*
${t.descripcion}`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

function mostrarWhatsApp(t) {
  const url = linkWhatsApp(t);
  $("waBox").innerHTML = url
    ? `<p>✅ Ticket <b>#${t.id}</b> registrado el ${fecha(t.creado_en)}. Si quieres, avísale también a <b>${esc(t.asignado_a)}</b> por WhatsApp con el reporte del caso:</p>
       <a class="btn-wa" href="${url}" target="_blank" rel="noopener">${ICONO_WA} Enviar a ${esc(t.asignado_a)} por WhatsApp</a>`
    : `<p>✅ Ticket <b>#${t.id}</b> registrado el ${fecha(t.creado_en)}. (El WhatsApp de ${esc(t.asignado_a)} no está configurado.)</p>`;
  $("waBox").classList.remove("hidden");
}

// ---------------- MÓDULO USUARIO ----------------
$("formTicket").onsubmit = async (e) => {
  e.preventDefault();
  $("waBox").classList.add("hidden");
  const btn = e.target.querySelector("button"); btn.disabled = true;
  const f = Object.fromEntries(new FormData(e.target));
  const { data, error } = await db.from("tickets").insert({
    asunto: f.asunto.trim(), descripcion: f.descripcion.trim(), tipo: f.tipo, prioridad: f.prioridad, asignado_a: f.asignado_a,
  }).select().single();
  btn.disabled = false;
  if (error) return msg($("ticketMsg"), "Error: " + error.message, "error");
  e.target.reset();
  msg($("ticketMsg"), "");
  mostrarWhatsApp(data);
  cargarMisTickets();
};

async function cargarMisTickets() {
  const { data, error } = await db.from("tickets").select("*").eq("usuario_id", perfil.id).order("creado_en", { ascending: false });
  if (error) return aviso(error.message);
  $("tablaMisTickets").innerHTML = `<tr><th>No.</th><th>Fecha</th><th>Asunto</th><th>Tipo</th><th>Prioridad</th><th>Asignado</th><th>Estado</th><th>Solución</th></tr>` +
    (data.length ? data.map((t) => `<tr>
      <td><b>#${t.id}</b></td><td>${fecha(t.creado_en)}</td><td>${esc(t.asunto)}</td><td>${esc(t.tipo)}</td>
      <td>${badgeP(t.prioridad)}</td>
      <td>${esc(t.asignado_a)}${!t.resuelto_en && linkWhatsApp(t) ? `<br><a class="btn-wa mini" href="${linkWhatsApp(t)}" target="_blank" rel="noopener">${ICONO_WA} WhatsApp</a>` : ""}</td>
      <td>${badgeE(t.estado)}</td>
      <td>${t.solucion ? esc(t.solucion) + `<br><small>${fecha(t.resuelto_en)}</small>` : "—"}</td></tr>`).join("")
      : `<tr><td colspan="8" class="vacio">Aún no has creado tickets</td></tr>`);
  etiquetar($("tablaMisTickets"));
}

// ---------------- MÓDULO ADMINISTRADOR ----------------
$("menu").addEventListener("click", (e) => {
  const ir = e.target.dataset.ir; if (!ir) return;
  document.querySelectorAll("#menu a").forEach((a) => a.classList.toggle("active", a === e.target));
  if (ir === "nuevo") { mostrar("vistaUsuario"); cargarMisTickets(); return; }
  if (ir === "reportes") { mostrar("vistaReportes"); abrirReportes(); return; }
  if (ir === "informeoea") { mostrar("vistaInformeOEA"); informeOEA(); return; }
  mostrar("vistaAdmin"); verPestanaAdmin(ir);
});
document.querySelectorAll("[data-admin]").forEach((b) => b.onclick = () => verPestanaAdmin(b.dataset.admin));

function verPestanaAdmin(p) {
  document.querySelectorAll("[data-admin]").forEach((x) => x.classList.toggle("active", x.dataset.admin === p));
  $("adminTickets").classList.toggle("hidden", p !== "tickets");
  $("adminInformes").classList.toggle("hidden", p !== "informes");
  $("adminUsuarios").classList.toggle("hidden", p !== "usuarios");
  if (p === "informes") generarInforme();
  if (p === "usuarios") cargarUsuarios();
}

// ----- Usuarios: ver registrados y asignar contraseña temporal -----
let usuarios = [];
async function cargarUsuarios() {
  const { data, error } = await db.from("perfiles").select("*").order("nombre");
  if (error) return aviso(error.message);
  usuarios = data; pintarUsuarios();
}
function pintarUsuarios() {
  const q = $("fUsuario").value.toLowerCase();
  const lista = usuarios.filter((u) => `${u.nombre} ${u.email} ${u.sede}`.toLowerCase().includes(q));
  $("tablaUsuarios").innerHTML = `<tr><th>Nombre</th><th>Correo</th><th>Sede</th><th>Rol</th><th>Registrado</th><th>Contraseña</th></tr>` +
    (lista.length ? lista.map((u) => `<tr>
      <td>${esc(u.nombre)}</td><td>${esc(u.email)}</td><td>${esc(u.sede)}</td>
      <td>${u.rol === "admin" ? "Administrador" : u.rol === "oea" ? "OEA" : "Usuario"}</td><td>${fecha(u.creado_en)}</td>
      <td><button class="btn btn-gray" data-clave="${u.id}">Asignar nueva</button></td></tr>`).join("")
      : `<tr><td colspan="6" class="vacio">No hay usuarios</td></tr>`);
  etiquetar($("tablaUsuarios"));
}
$("fUsuario").addEventListener("input", pintarUsuarios);
$("tablaUsuarios").onclick = (e) => {
  const id = e.target.dataset.clave; if (!id) return;
  const u = usuarios.find((x) => x.id === id);
  ventanaClave(`Nueva contraseña para ${u.nombre}`, async (clave) => {
    const { error } = await db.rpc("admin_cambiar_clave", { p_usuario: id, p_clave: clave });
    if (error) throw error;
    aviso(`Contraseña de ${u.nombre} actualizada. Dísela por un medio privado.`);
  });
};

async function cargarTicketsAdmin() {
  const { data, error } = await db.from("tickets").select("*").order("creado_en", { ascending: false });
  if (error) return aviso(error.message);
  tickets = data; pintarTablaAdmin();
}

const ordenPrioridad = { "Crítica": 0, "Alta": 1, "Media": 2, "Baja": 3 };
function pintarTablaAdmin() {
  const q = $("fBuscar").value.toLowerCase();
  const miNombre = TECNICOS.find((n) => perfil.nombre.toLowerCase().includes(n.toLowerCase()));
  const lista = tickets.filter((t) =>
    (!q || `#${t.id} ${t.asunto} ${t.solicitante} ${t.descripcion}`.toLowerCase().includes(q)) &&
    (!$("fEstado").value || t.estado === $("fEstado").value) &&
    (!$("fPrioridad").value || t.prioridad === $("fPrioridad").value) &&
    (!$("fTipo").value || t.tipo === $("fTipo").value) &&
    (!$("fTecnico").value || t.asignado_a === $("fTecnico").value) &&
    (!$("fSede").value || t.sede === $("fSede").value) &&
    (!soloMios || t.asignado_a === miNombre)
  );
  // Pendientes primero, ordenados por prioridad y luego por fecha
  const cerrado = (t) => ["Resuelto", "Cerrado"].includes(t.estado) ? 1 : 0;
  lista.sort((a, b) => cerrado(a) - cerrado(b) || ordenPrioridad[a.prioridad] - ordenPrioridad[b.prioridad] || new Date(b.creado_en) - new Date(a.creado_en));

  $("tablaAdmin").innerHTML = `<tr><th>No.</th><th>Fecha / hora</th><th>Solicitante</th><th>Sede</th><th>Asunto</th><th>Tipo</th><th>Prioridad</th><th>Asignado</th><th>Estado</th></tr>` +
    (lista.length ? lista.map((t) => `<tr class="click" data-id="${t.id}">
      <td><b>#${t.id}</b></td><td>${fecha(t.creado_en)}</td><td>${esc(t.solicitante)}</td><td>${esc(t.sede)}</td>
      <td>${esc(t.asunto)}</td><td>${esc(t.tipo)}</td><td>${badgeP(t.prioridad)}</td><td>${esc(t.asignado_a)}</td><td>${badgeE(t.estado)}</td></tr>`).join("")
      : `<tr><td colspan="9" class="vacio">No hay tickets con esos filtros</td></tr>`);
  etiquetar($("tablaAdmin"));
}
["fBuscar", "fEstado", "fPrioridad", "fTipo", "fTecnico", "fSede"].forEach((id) => $(id).addEventListener("input", pintarTablaAdmin));
$("btnSoloMios").onclick = (e) => { soloMios = !soloMios; e.target.classList.toggle("on", soloMios); pintarTablaAdmin(); };
$("tablaAdmin").onclick = (e) => { const tr = e.target.closest("tr[data-id]"); if (tr) abrirTicket(+tr.dataset.id); };

// ----- Detalle y gestión del ticket -----
function abrirTicket(id) {
  const t = tickets.find((x) => x.id === id);
  const sel = (name, lista, val) => `<select name="${name}">${lista.map((x) => `<option ${x === val ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
  $("modalContenido").innerHTML = `
    <h2 class="card-title">Ticket #${t.id} · ${esc(t.asunto)}</h2>
    <div class="detalle">
      <div><span>Solicitante</span>${esc(t.solicitante)}</div>
      <div><span>Correo</span>${esc(t.email)}</div>
      <div><span>Sede</span>${esc(t.sede)}</div>
      <div><span>Creado</span>${fecha(t.creado_en)}</div>
      <div><span>Última actualización</span>${fecha(t.actualizado_en)}</div>
      <div><span>Resuelto</span>${fecha(t.resuelto_en)}</div>
    </div>
    <div class="descripcion">${esc(t.descripcion)}</div>
    <form class="form" id="formGestion">
      <div class="row">
        <label>Estado${sel("estado", ESTADOS, t.estado)}</label>
        <label>Prioridad${sel("prioridad", PRIORIDADES, t.prioridad)}</label>
      </div>
      <div class="row">
        <label>Tipo${sel("tipo", TIPOS, t.tipo)}</label>
        <label>Asignado a${sel("asignado_a", TECNICOS, t.asignado_a)}</label>
      </div>
      <label>Solución / respuesta al usuario<textarea name="solucion" rows="4">${esc(t.solucion || "")}</textarea></label>
      <button class="btn btn-red btn-block">Guardar cambios</button>
    </form>`;
  $("modal").classList.remove("hidden");
  $("formGestion").onsubmit = async (e) => {
    e.preventDefault();
    const cambios = Object.fromEntries(new FormData(e.target));
    const { error } = await db.from("tickets").update(cambios).eq("id", t.id);
    if (error) return aviso("Error: " + error.message);
    aviso(`Ticket #${t.id} actualizado`); cerrarModal(); cargarTicketsAdmin();
  };
}
function cerrarModal() { $("modal").classList.add("hidden"); }
$("modalCerrar").onclick = cerrarModal;
$("modal").onclick = (e) => { if (e.target.id === "modal") cerrarModal(); };

// ----- Tiempo real: avisar cuando llega un ticket nuevo -----
let canal = null;
function escucharTiempoReal() {
  if (canal) return;
  canal = db.channel("tickets-admin")
    .on("postgres_changes", { event: "*", schema: "public", table: "tickets" }, (p) => {
      if (p.eventType === "INSERT") aviso(`Nuevo ticket #${p.new.id} (${p.new.prioridad}) de ${p.new.solicitante}`);
      cargarTicketsAdmin();
    }).subscribe();
}

// ---------------- INFORMES ----------------
function ticketsDelPeriodo() {
  const d = $("rDesde").value, h = $("rHasta").value;
  return tickets.filter((t) => {
    const f = new Date(t.creado_en);
    return (!d || f >= new Date(d + "T00:00:00")) && (!h || f <= new Date(h + "T23:59:59"));
  });
}

function contar(lista, campo, base) {
  const c = Object.fromEntries((base || []).map((k) => [k, 0]));
  lista.forEach((t) => (c[t[campo]] = (c[t[campo]] || 0) + 1));
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
}

function grafico(titulo, datos, total) {
  return `<div class="card"><h3 class="card-title">${titulo}</h3>` + datos.map(([k, v]) => `
    <div class="barra"><div class="barra-top"><span>${esc(k)}</span><b>${v} (${total ? Math.round((v / total) * 100) : 0}%)</b></div>
    <div class="barra-bg"><div class="barra-fill" style="width:${total ? (v / total) * 100 : 0}%"></div></div></div>`).join("") + `</div>`;
}

function generarInforme() {
  const lista = ticketsDelPeriodo();
  const total = lista.length;
  const resueltos = lista.filter((t) => t.resuelto_en);
  const pendientes = total - resueltos.length;
  const criticos = lista.filter((t) => t.prioridad === "Crítica" && !t.resuelto_en).length;
  const horas = resueltos.length ? resueltos.reduce((s, t) => s + (new Date(t.resuelto_en) - new Date(t.creado_en)), 0) / resueltos.length / 36e5 : 0;

  $("kpis").innerHTML = `
    <div class="kpi"><b>${total}</b><span>Tickets en el periodo</span></div>
    <div class="kpi"><b>${pendientes}</b><span>Pendientes</span></div>
    <div class="kpi"><b>${resueltos.length}</b><span>Resueltos / cerrados</span></div>
    <div class="kpi"><b>${criticos}</b><span>Críticos sin resolver</span></div>
    <div class="kpi"><b>${horas.toFixed(1)} h</b><span>Tiempo promedio de solución</span></div>`;

  const resueltosPorTecnico = contar(resueltos, "asignado_a", TECNICOS);
  $("graficos").innerHTML =
    grafico("Por estado", contar(lista, "estado", ESTADOS), total) +
    grafico("Por prioridad", contar(lista, "prioridad", PRIORIDADES), total) +
    grafico("Por tipo de caso", contar(lista, "tipo"), total) +
    grafico("Asignados por técnico", contar(lista, "asignado_a", TECNICOS), total) +
    grafico("Resueltos por técnico", resueltosPorTecnico, resueltos.length) +
    grafico("Por sede", contar(lista, "sede"), total);
}
$("btnInforme").onclick = generarInforme;

$("btnCSV").onclick = () => {
  const cols = ["id", "creado_en", "solicitante", "email", "sede", "asunto", "descripcion", "tipo", "prioridad", "asignado_a", "estado", "solucion", "resuelto_en"];
  const titulos = ["No.", "Fecha creación", "Solicitante", "Correo", "Sede", "Asunto", "Descripción", "Tipo", "Prioridad", "Asignado a", "Estado", "Solución", "Fecha solución"];
  const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const filas = ticketsDelPeriodo().map((t) => cols.map((c) => celda(c.endsWith("_en") ? fecha(t[c]) : t[c])).join(";"));
  const csv = "﻿" + [titulos.map(celda).join(";"), ...filas].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `informe_mesa_ayuda_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};

// =====================================================================
//  REPORTE DE ABUSOS E INCIDENTES OEA (todos crean; cada uno ve los suyos; admin ve todos)
// =====================================================================
let reportes = [];
opciones($("repSede"), SEDES, "Selecciona la sede");
const TIPOS_ABUSO = ["Físico", "Virtual"];
const CRITICIDADES = ["Alta", "Media", "Baja"];
opciones($("repTipo"), TIPOS_ABUSO, "Selecciona");
opciones($("repCriticidad"), CRITICIDADES, "Selecciona");
const badgeC = (c) => c ? `<span class="badge p-${c === "Alta" ? "Crítica" : c}">${esc(c)}</span>` : "—";
opciones($("repFSede"), SEDES, "Todas las sedes");

async function abrirReportes() {
  if (!$("repFecha").value) $("repFecha").value = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const f = $("formReporte");
  if (!f.usuario.value) f.usuario.value = perfil.nombre;
  if (!f.sede.value && SEDES.includes(perfil.sede)) f.sede.value = perfil.sede;
  $("repTituloLista").textContent = perfil.rol === "oea" ? "Reportes OEA registrados" : "Mis reportes OEA";
  // Sugerencias de usuarios registrados
  const { data: us } = await db.from("perfiles").select("nombre, email").order("nombre");
  $("listaUsuarios").innerHTML = (us || []).map((u) => `<option value="${esc(u.nombre)}">${esc(u.email)}</option>`).join("");
  cargarReportes();
}

async function cargarReportes() {
  const { data, error } = await db.from("reportes").select("*").order("fecha", { ascending: false }).order("id", { ascending: false });
  if (error) return aviso("Error: " + error.message);
  reportes = data; pintarReportes();
}

function reportesFiltrados() {
  const sede = $("repFSede").value, mes = $("repFMes").value; // mes = "2026-10"
  return reportes.filter((r) => (!sede || r.sede === sede) && (!mes || r.fecha.startsWith(mes)));
}

const fechaCorta = (d) => d ? d.split("-").reverse().join("/") : "—";

function pintarReportes() {
  const lista = reportesFiltrados();
  $("tablaReportes").innerHTML = `<tr><th>No.</th><th>Fecha</th><th>Usuario</th><th>Sede</th><th>Tipo</th><th>Criticidad</th><th>Empleados mes</th><th>Descripción</th><th>Evidencia</th><th>Registró</th></tr>` +
    (lista.length ? lista.map((r) => `<tr>
      <td><b>#${r.id}</b></td><td>${fechaCorta(r.fecha)}</td><td>${esc(r.usuario)}</td><td>${esc(r.sede)}</td>
      <td>${esc(r.tipo_abuso || "—")}</td><td>${badgeC(r.criticidad)}</td>
      <td>${r.empleados_mes}</td><td>${esc(r.descripcion || "—")}</td>
      <td>${r.evidencia_path ? `<a class="link-olvido" data-evid="${esc(r.evidencia_path)}">Ver archivo</a>` : "—"}</td>
      <td>${esc(r.creado_por_nombre || "")}<br><small>${fecha(r.creado_en)}</small></td></tr>`).join("")
      : `<tr><td colspan="10" class="vacio">No hay reportes con esos filtros</td></tr>`);
  etiquetar($("tablaReportes"));
}
$("repFSede").addEventListener("input", pintarReportes);
$("repFMes").addEventListener("input", pintarReportes);

// Abrir evidencia (enlace temporal privado de 1 hora)
$("tablaReportes").onclick = async (e) => {
  const ruta = e.target.dataset.evid; if (!ruta) return;
  const ventana = window.open("", "_blank");
  const { data, error } = await db.storage.from("evidencias").createSignedUrl(ruta, 3600);
  if (error) { if (ventana) ventana.close(); return aviso("No se pudo abrir: " + error.message); }
  if (ventana) ventana.location = data.signedUrl; else location.href = data.signedUrl;
};

$("formReporte").onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("button"); btn.disabled = true;
  const f = Object.fromEntries(new FormData(e.target));
  const archivo = $("repArchivo").files[0];
  let evidencia_path = null, evidencia_nombre = null;
  try {
    if (archivo) {
      if (archivo.size > 10 * 1024 * 1024) throw new Error("El archivo pesa más de 10 MB");
      msg($("repMsg"), "Subiendo evidencia...");
      const limpio = archivo.name.normalize("NFD").replace(/[^\w.-]+/g, "_");
      evidencia_path = `${perfil.id}/${f.fecha.slice(0, 7)}/${Date.now()}_${limpio}`;
      evidencia_nombre = archivo.name;
      const { error: errSubida } = await db.storage.from("evidencias").upload(evidencia_path, archivo);
      if (errSubida) throw errSubida;
    }
    const { data, error } = await db.from("reportes").insert({
      fecha: f.fecha, usuario: f.usuario.trim(), sede: f.sede, tipo_abuso: f.tipo_abuso, criticidad: f.criticidad, empleados_mes: Number(f.empleados_mes),
      descripcion: f.descripcion.trim() || null, evidencia_path, evidencia_nombre,
    }).select().single();
    if (error) throw error;
    const fechaElegida = f.fecha;
    e.target.reset(); $("repFecha").value = fechaElegida; abrirReportes();
    msg($("repMsg"), `Reporte #${data.id} guardado`, "ok");
    cargarReportes();
  } catch (err) {
    msg($("repMsg"), "Error: " + err.message, "error");
  }
  btn.disabled = false;
};

$("repCSV").onclick = () => {
  const titulos = ["No.", "Fecha", "Usuario", "Sede", "Tipo de abuso", "Criticidad", "Empleados en el mes", "Descripción", "Evidencia", "Registró", "Fecha registro"];
  const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const filas = reportesFiltrados().map((r) => [r.id, fechaCorta(r.fecha), r.usuario, r.sede, r.tipo_abuso, r.criticidad, r.empleados_mes, r.descripcion,
    r.evidencia_nombre || "", r.creado_por_nombre, fecha(r.creado_en)].map(celda).join(";"));
  const csv = "﻿" + [titulos.map(celda).join(";"), ...filas].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `reportes_OEA_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};


// ----- INFORME OEA (solo el usuario con rol OEA) -----
$("btnInformeOEA").onclick = informeOEA;
async function informeOEA() {
  const { data, error } = await db.from("reportes").select("*");
  if (error) { $("kpisOEA").innerHTML = `<p class="msg error">No se pudieron cargar los reportes OEA: ${esc(error.message)}</p>`; return; }
  reportes = data;
  const d = $("oDesde").value, h = $("oHasta").value;
  const lista = data.filter((r) => (!d || r.fecha >= d) && (!h || r.fecha <= h));
  const total = lista.length;
  const conEvidencia = lista.filter((r) => r.evidencia_path).length;

  // Agrupar por sede + mes: incidentes y empleados del mes (se toma el mayor valor reportado)
  const grupos = {};
  lista.forEach((r) => {
    const k = r.sede + "|" + r.fecha.slice(0, 7);
    grupos[k] = grupos[k] || { sede: r.sede, mes: r.fecha.slice(0, 7), n: 0, emp: 0 };
    grupos[k].n++; grupos[k].emp = Math.max(grupos[k].emp, r.empleados_mes || 0);
  });
  const filas = Object.values(grupos).sort((a, b) => b.mes.localeCompare(a.mes) || a.sede.localeCompare(b.sede));
  const totEmp = filas.reduce((s, g) => s + g.emp, 0);
  const tasaGeneral = totEmp ? (total / totEmp) * 100 : 0;
  const nombreMes = (m) => { const [y, mm] = m.split("-"); return new Date(y, mm - 1, 1).toLocaleDateString("es-CO", { month: "long", year: "numeric" }); };

  $("kpisOEA").innerHTML = `
    <div class="kpi"><b>${total}</b><span>Reportes OEA en el periodo</span></div>
    <div class="kpi"><b>${lista.filter((r) => r.criticidad === "Alta").length}</b><span>Criticidad alta</span></div>
    <div class="kpi"><b>${conEvidencia}</b><span>Con evidencia adjunta</span></div>
    <div class="kpi"><b>${new Set(lista.map((r) => r.sede)).size}</b><span>Sedes con reportes</span></div>
    <div class="kpi"><b>${tasaGeneral.toFixed(1)}</b><span>Incidentes por cada 100 empleados</span></div>`;

  const porMes = Object.entries(lista.reduce((c, r) => { const m = r.fecha.slice(0, 7); c[m] = (c[m] || 0) + 1; return c; }, {}))
    .sort((a, b) => b[0].localeCompare(a[0])).map(([m, v]) => [nombreMes(m), v]);
  $("graficosOEA").innerHTML = grafico("Reportes OEA por sede", contar(lista, "sede"), total) + grafico("Reportes OEA por mes", porMes, total) +
    grafico("Por tipo de abuso", contar(lista.filter((r) => r.tipo_abuso), "tipo_abuso", TIPOS_ABUSO), total) +
    grafico("Por criticidad", contar(lista.filter((r) => r.criticidad), "criticidad", CRITICIDADES), total);

  $("tablaTasaOEA").innerHTML = `<tr><th>Mes</th><th>Sede</th><th>Incidentes</th><th>Empleados en el mes</th><th>Por cada 100 empleados</th></tr>` +
    (filas.length ? filas.map((g) => `<tr><td>${esc(nombreMes(g.mes))}</td><td>${esc(g.sede)}</td><td>${g.n}</td><td>${g.emp}</td>
      <td><b>${g.emp ? ((g.n / g.emp) * 100).toFixed(1) : "—"}</b></td></tr>`).join("")
      : `<tr><td colspan="5" class="vacio">No hay reportes OEA en el periodo</td></tr>`);
  etiquetar($("tablaTasaOEA"));
}