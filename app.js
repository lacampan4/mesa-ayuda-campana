// =====================================================================
//  MESA DE AYUDA LA CAMPANA - Lógica principal (JavaScript puro)
// =====================================================================
// lock: sin el "candado" entre pestañas de Supabase. En algunos navegadores (varias pestañas abiertas,
// Brave/Edge estricto, extensiones) ese candado se quedaba esperando y el login no avanzaba.
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { lock: async (_nombre, _espera, fn) => await fn() } });
// Si una operación tarda demasiado, no dejar la pantalla congelada
const conLimite = (promesa, ms = 15000) => Promise.race([promesa, new Promise((_, no) => setTimeout(() => no(new Error("La conexión está tardando demasiado. Revisa tu internet e intenta de nuevo.")), ms))]);
const $ = (id) => document.getElementById(id);

let perfil = null;        // datos del usuario logueado
let tickets = [];         // tickets cargados
let soloMios = false;

// ---------------- Utilidades ----------------
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fecha = (f) => f ? new Date(f).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short" }) : "—";
const cls = (t) => String(t).replace(/\s+/g, "-");
const badgeP = (p) => `<span class="badge p-${cls(p)}">${esc(p)}</span>`;
const badgeEmp = (e) => `<span class="badge emp-${(e || "La Campana") === "Formacero" ? "fc" : "lc"}">${esc(e || "La Campana")}</span>`;
const badgeE = (e) => `<span class="badge e-${cls(e)}">${esc(e)}</span>`;

// ----- Tiempo de respuesta (ANS) según la prioridad -----
// Se puede cambiar aquí o definiendo SLA_DIAS / SLA_HABILES en config.js
const DIAS_RESPUESTA = typeof SLA_DIAS !== "undefined" ? SLA_DIAS : { "Crítica": 1, "Alta": 2, "Media": 3, "Baja": 4 };
const SOLO_HABILES = typeof SLA_HABILES !== "undefined" ? SLA_HABILES : true; // true = no cuenta sábados ni domingos
const diasTexto = (n) => `${n} día${n === 1 ? "" : "s"}${SOLO_HABILES ? (n === 1 ? " hábil" : " hábiles") : ""}`;
function venceTicket(t) {
  const n = DIAS_RESPUESTA[t.prioridad];
  if (!n || !t.creado_en) return null;
  const d = new Date(t.creado_en);
  let faltan = n;
  while (faltan > 0) {
    d.setDate(d.getDate() + 1);
    if (!SOLO_HABILES || (d.getDay() !== 0 && d.getDay() !== 6)) faltan--;
  }
  return d;
}
const cerradoT = (t) => ["Resuelto", "Cerrado"].includes(t.estado);
function duracion(ms) {
  const h = Math.abs(ms) / 36e5;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  const hr = Math.round(h);   // redondear primero (evita "5 d 24 h")
  if (hr < 24) return `${hr} h`;
  const d = Math.floor(hr / 24), r = hr % 24;
  return r ? `${d} d ${r} h` : `${d} d`;
}
// clave: a-tiempo | por-vencer | vencido | cumplido | incumplido | sin
function estadoSLA(t) {
  const vence = venceTicket(t);
  if (!vence) return { clave: "sin", texto: "—", vence };
  if (cerradoT(t)) {
    const fin = new Date(t.resuelto_en || t.actualizado_en || Date.now());
    return fin <= vence ? { clave: "cumplido", texto: "✔ A tiempo", vence } : { clave: "incumplido", texto: `✖ Tarde (${duracion(fin - vence)})`, vence };
  }
  const resta = vence - Date.now();
  if (resta < 0) return { clave: "vencido", texto: `Vencido hace ${duracion(resta)}`, vence };
  if (resta < 24 * 36e5) return { clave: "por-vencer", texto: `Vence en ${duracion(resta)}`, vence };
  return { clave: "a-tiempo", texto: `Vence en ${duracion(resta)}`, vence };
}
const badgeSLA = (t) => { const s = estadoSLA(t); return s.clave === "sin" ? "—" : `<span class="badge sla-${s.clave}" data-tip="${t.id}">${esc(s.texto)}</span>`; };
// Estado con el comentario del técnico al pasar el mouse (💬 = tiene comentario)
const badgeEstadoTip = (t) => `<span class="tip-zona" data-tip="${t.id}">${badgeE(t.estado)}${t.solucion ? ` <span class="tip-icono">💬</span>` : ""}</span>`;
const opciones = (sel, lista, primero) => { sel.innerHTML = (primero ? `<option value="">${primero}</option>` : "") + lista.map((x) => `<option>${esc(x)}</option>`).join(""); };
function aviso(texto) { const t = $("toast"); t.textContent = texto; t.classList.remove("hidden"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.add("hidden"), 3500); }
function msg(el, texto, tipo) { el.textContent = texto; el.className = "msg " + (tipo || ""); }
// Pone el título de cada columna en sus celdas (para verlas como tarjetas en celular)
function etiquetar(tabla) {
  const titulos = [...tabla.querySelectorAll("th")].map((th) => th.textContent);
  tabla.querySelectorAll("tr").forEach((tr) => tr.querySelectorAll("td").forEach((td, i) => td.dataset.label = titulos[i] || ""));
}
function mostrar(vista) { ["vistaAuth", "vistaUsuario", "vistaAdmin", "vistaReportes", "vistaInformeOEA", "vistaProyectos"].forEach((v) => $(v).classList.toggle("hidden", v !== vista)); }

// ---------------- Inicio ----------------
// Empresas que atiende la mesa de ayuda (si cambias la lista, cámbiala también en 11_empresas.sql)
const EMPRESAS = ["La Campana", "Formacero"];
opciones($("selEmpresa"), EMPRESAS, "Selecciona la empresa");
opciones($("fEmpresa"), EMPRESAS, "Todas las empresas");
// Sedes de La Campana (Formacero es una sola sede y se asigna sola)
const SEDE_FORMACERO = "FORMACERO";
opciones($("selSede"), SEDES.filter((x) => !/formacero/i.test(x)), "Selecciona tu sede");
// Registro: primero la empresa; la sede solo se pide si es La Campana
$("selEmpresaReg").onchange = () => {
  const campana = $("selEmpresaReg").value === "La Campana";
  $("lblSede").classList.toggle("hidden", !campana);
  $("selSede").required = campana;
  if (!campana) $("selSede").value = "";
};
opciones($("selTipo"), TIPOS, "Selecciona");
opciones($("selPrioridad"), PRIORIDADES, "Selecciona");
function ayudaSLA() {
  const p = $("selPrioridad").value;
  $("ayudaSLA").textContent = p && DIAS_RESPUESTA[p]
    ? `Tiempo máximo de respuesta: ${diasTexto(DIAS_RESPUESTA[p])}`
    : "Tiempo de respuesta: " + ["Crítica", "Alta", "Media", "Baja"].filter((x) => DIAS_RESPUESTA[x]).map((x) => `${x} ${DIAS_RESPUESTA[x]} d`).join(" · ") + (SOLO_HABILES ? " (días hábiles)" : "");
}
$("selPrioridad").addEventListener("change", ayudaSLA);
ayudaSLA();
opciones($("selTecnico"), TECNICOS, "Selecciona a quién va dirigido");

// ----- Disponibilidad de técnicos (Disponible / Ausente) -----
// Tabla tecnicos_estado (13_disponibilidad_tecnicos.sql). Si aún no existe, todos aparecen disponibles.
let disponibilidad = {};
const estaAusente = (n) => disponibilidad[n]?.disponible === false;
const miTecnico = () => perfil?.rol === "admin" ? TECNICOS.find((n) => (perfil.nombre || "").toLowerCase().includes(n.toLowerCase())) : null;
async function cargarDisponibilidad() {
  try {
    const { data, error } = await conLimite(db.from("tecnicos_estado").select("*"));
    if (error) return;
    disponibilidad = Object.fromEntries((data || []).map((x) => [x.nombre, x]));
  } catch (_) { return; }
  pintarDisponibilidad();
}
function pintarDisponibilidad() {
  // 1) Formulario de crear ticket: los ausentes aparecen pero no se pueden elegir
  const sel = $("selTecnico"), actual = sel.value;
  sel.innerHTML = `<option value="">Selecciona a quién va dirigido</option>` + TECNICOS.map((n) => estaAusente(n)
    ? `<option value="${esc(n)}" disabled>${esc(n)} — Ausente</option>`
    : `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (actual && estaAusente(actual)) msg($("ticketMsg"), `${actual} acaba de marcarse como ausente. Elige otro técnico.`, "error");
  else sel.value = actual;
  // 2) Botón "Mi estado" del técnico que inició sesión
  const yo = miTecnico(), b = $("btnMiEstado");
  b.classList.toggle("hidden", !yo);
  if (yo) {
    const aus = estaAusente(yo);
    b.className = "mi-estado " + (aus ? "ausente" : "disponible");
    b.innerHTML = `<i></i>${aus ? "Ausente" : "Disponible"}`;
  }
  // 3) Panel de administradores (encima de la lista de tickets)
  if (perfil?.rol === "admin") {
    $("panelDisp").innerHTML = `<b>Técnicos:</b>` + TECNICOS.map((n) => {
      const d = disponibilidad[n], aus = estaAusente(n);
      const info = d?.actualizado_por ? ` · cambiado por ${d.actualizado_por} ${fecha(d.actualizado_en)}` : "";
      return `<button class="disp-chip ${aus ? "ausente" : "disponible"}" data-tecnico="${esc(n)}" title="Clic para cambiar${esc(info)}">
        <i></i>${esc(n)}: ${aus ? "Ausente" : "Disponible"}</button>`;
    }).join("");
    if (tickets.length) pintarTablaAdmin();
  }
}
async function cambiarDisponibilidad(nombre) {
  const ponerAusente = !estaAusente(nombre), nota = null;
  const { error } = await db.from("tecnicos_estado").upsert({ nombre, disponible: !ponerAusente, nota });
  if (error) return aviso(/relation|schema cache|does not exist/i.test(error.message)
    ? "Falta ejecutar 13_disponibilidad_tecnicos.sql en Supabase" : "Error: " + error.message);
  aviso(`${nombre} ahora está ${ponerAusente ? "AUSENTE" : "DISPONIBLE"}`);
  await cargarDisponibilidad();
}
$("btnMiEstado").onclick = () => { const yo = miTecnico(); if (yo) cambiarDisponibilidad(yo); };
$("panelDisp").onclick = (e) => { const b = e.target.closest("[data-tecnico]"); if (b) cambiarDisponibilidad(b.dataset.tecnico); };
let canalDisp = null;
function escucharDisponibilidad() {
  if (canalDisp) return;
  canalDisp = db.channel("tecnicos-estado")
    .on("postgres_changes", { event: "*", schema: "public", table: "tecnicos_estado" }, () => cargarDisponibilidad())
    .subscribe((estado) => {
      if (estado === "CHANNEL_ERROR" || estado === "TIMED_OUT" || estado === "CLOSED") {
        try { db.removeChannel(canalDisp); } catch (_) {}
        canalDisp = null; setTimeout(() => { if (perfil) escucharDisponibilidad(); }, 5000);
      }
    });
}
// Al volver a la pestaña, refrescar (por si el aviso en tiempo real se cortó)
document.addEventListener("visibilitychange", () => { if (!document.hidden && perfil) cargarDisponibilidad(); });
opciones($("fEstado"), ESTADOS, "Todos los estados");
opciones($("fPrioridad"), PRIORIDADES, "Todas las prioridades");
opciones($("fTipo"), TIPOS, "Todos los tipos");
opciones($("fTecnico"), TECNICOS, "Todos los técnicos");
opciones($("fSede"), SEDES, "Todas las sedes");

// Supabase avisa cambios de sesión también al volver a la pestaña o renovar el token.
// Solo recargamos todo cuando realmente entra o sale alguien (no cada vez que vuelves).
let usuarioActual;
db.auth.onAuthStateChange((evento, sesion) => {
  const uid = sesion?.user?.id || null;
  if (evento === "TOKEN_REFRESHED" || evento === "USER_UPDATED") return;
  if (uid === usuarioActual && evento !== "PASSWORD_RECOVERY") return;
  usuarioActual = uid;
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
  let data, error;
  try { ({ data, error } = await conLimite(db.from("perfiles").select("*").eq("id", sesion.user.id).single())); }
  catch (err) { error = err; }
  if (error || !data) {
    usuarioActual = null;   // para que el siguiente intento de ingreso sí se procese
    mostrar("vistaAuth");
    msg($("authMsg"), /no rows|0 rows|multiple/i.test(error?.message || "")
      ? "Tu usuario existe pero no tiene perfil. Pide a Sistemas que lo revise."
      : "No se pudo cargar tu cuenta: " + (error?.message || "intenta de nuevo"), "error");
    return false;
  }
  perfil = data;
  msg($("authMsg"), "");
  empresaSugerida();
  $("userName").textContent = perfil.nombre;
  $("userSede").textContent = perfil.sede + (perfil.rol === "admin" ? " · Administrador" : perfil.rol === "oea" ? " · OEA" : "");
  $("userBox").classList.remove("hidden");
  await cargarDisponibilidad(); escucharDisponibilidad();

  // Permisos:
  //  - Reportar OEA: solo personas de La Campana (sede distinta de Formacero).
  //  - Informes de tickets y Proyectos: solo administradores.
  //  - Informe OEA y todos los reportes OEA: administradores y el rol OEA (Jaired).
  //  La base de datos también lo valida (12_permisos_formacero.sql).
  const esFormacero = /formacero/i.test(perfil.sede || "");
  if (perfil.rol === "admin") {
    construirMenu([
      { titulo: "Mesa de ayuda", items: [["tickets", "Tickets"], ["informes", "Informes de tickets"], ["usuarios", "Usuarios"], ["nuevo", "Crear ticket"]] },
      { titulo: "OEA", items: [...(esFormacero ? [] : [["reportes", "Reportar abuso o incidente"]]), ["informeoea", "Informe OEA"]] },
    ], "tickets");
    $("menu").insertAdjacentHTML("beforeend", `<a class="menu-top" data-ir="proyectos">Proyectos</a>`);
    await cargarTicketsAdmin(); escucharTiempoReal();
  } else if (perfil.rol === "oea") {
    construirMenu([["nuevo", "Crear ticket"], { titulo: "OEA", items: [["reportes", "Reportar abuso o incidente"], ["informeoea", "Informe OEA"]] }], "nuevo");
  } else if (esFormacero) {
    construirMenu([["nuevo", "Crear ticket"]], "nuevo");
  } else {
    construirMenu([["nuevo", "Crear ticket"], ["reportes", "Reporte de abusos e incidentes OEA"]], "nuevo");
  }

  // Volver a la sección donde estaba (se guarda en la dirección: ...onrender.com/#proyectos)
  const guardada = location.hash.slice(1);
  const existe = guardada && document.querySelector(`#menu [data-ir="${CSS.escape(guardada)}"]`);
  navegar(existe ? guardada : perfil.rol === "admin" ? "tickets" : "nuevo");
}

function navegar(ir) {
  cerrarSubmenus(); marcarMenu(ir);
  history.replaceState(null, "", "#" + ir);
  if (ir === "proyectos") { mostrar("vistaProyectos"); cargarProyectos(); return; }
  if (ir === "nuevo") { mostrar("vistaUsuario"); cargarMisTickets(); return; }
  if (ir === "reportes") { mostrar("vistaReportes"); abrirReportes(); return; }
  if (ir === "informeoea") { mostrar("vistaInformeOEA"); informeOEA(); return; }
  mostrar("vistaAdmin"); verPestanaAdmin(ir);
}

// ----- Menú superior con submenús desplegables -----
function construirMenu(entradas, activo) {
  $("menu").innerHTML = entradas.map((e) => Array.isArray(e)
    ? `<a class="menu-top" data-ir="${e[0]}">${esc(e[1])}</a>`
    : `<div class="menu-grupo"><button type="button" class="menu-top">${esc(e.titulo)} <span class="flecha">▾</span></button>
         <div class="submenu">${e.items.map(([ir, t]) => `<a data-ir="${ir}">${esc(t)}</a>`).join("")}</div></div>`).join("");
  marcarMenu(activo);
}
function marcarMenu(ir) {
  document.querySelectorAll("#menu .active").forEach((x) => x.classList.remove("active"));
  const a = document.querySelector(`#menu [data-ir="${ir}"]`); if (!a) return;
  a.classList.add("active");
  const g = a.closest(".menu-grupo"); if (g) g.querySelector(".menu-top").classList.add("active");
}
function cerrarSubmenus(excepto) { document.querySelectorAll(".menu-grupo.abierto").forEach((g) => g !== excepto && g.classList.remove("abierto")); }
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-grupo")) cerrarSubmenus(); });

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

// ----- Correos compartidos -----
// Varias personas pueden usar el mismo correo: la 1ª queda con el correo normal y las demás
// con un alias automático (correo+u2@..., correo+u3@...). Al ingresar se prueba la contraseña
// en las cuentas de ese correo; cada persona tiene una contraseña distinta.
const normalizarCorreo = (c) => c.trim().toLowerCase();
const aliasCorreo = (c, n) => { const [u, d] = c.split("@"); return `${u}+u${n}@${d}`; };
// Cliente aparte (sin guardar sesión) para revisar contraseñas sin abrir sesión en la página
const dbVerificar = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: "mesa-verificar" } });

// Cuentas ya registradas con ese correo (null si el SQL 9 aún no está instalado)
async function cuentasRegistradas(correo) {
  const { data, error } = await db.rpc("cuentas_de_correo", { p_correo: correo });
  if (error) return null;
  return data.map((x) => typeof x === "string" ? x : Object.values(x)[0]);
}

$("formLogin").onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const correo = normalizarCorreo(f.get("email")), clave = f.get("password");
  const btn = e.target.querySelector("button"); btn.disabled = true;
  msg($("authMsg"), "Ingresando...");
  try { await ingresar(correo, clave, btn); }
  catch (err) { btn.disabled = false; msg($("authMsg"), "No se pudo ingresar: " + (err?.message || err) + ". Intenta de nuevo; si sigue igual, avisa a Sistemas.", "error"); }
};

async function ingresar(correo, clave, btn) {
  let ultimoError = null;
  let registradas = [];
  try { registradas = (await conLimite(cuentasRegistradas(correo))) || []; } catch (_) { registradas = []; }
  const cuentas = [correo, ...registradas.filter((c) => c !== correo)];   // primero el correo tal cual
  let sinConfirmar = false;
  for (const cuenta of cuentas) {
    let data, error;
    try { ({ data, error } = await conLimite(db.auth.signInWithPassword({ email: cuenta, password: clave }))); }
    catch (err) { error = err; }
    if (!error && data?.session) {
      btn.disabled = false;
      if (usuarioActual !== data.session.user.id || !perfil) { usuarioActual = data.session.user.id; await cargarSesion(data.session); }
      return;
    }
    ultimoError = error;
    if (/not confirmed/i.test(error?.message || "")) { sinConfirmar = true; continue; }   // cuenta sin confirmar: probar las demás
    if (!/invalid login credentials/i.test(error?.message || "")) break;         // límite de intentos, red...: no seguir
  }
  btn.disabled = false;
  const m = ultimoError?.message || "";
  msg($("authMsg"), sinConfirmar ? "Tu cuenta está pendiente de confirmar el correo. Pide a Sistemas que la active."
    : /invalid login credentials/i.test(m) ? "Correo o contraseña incorrectos"
    : /rate limit|too many/i.test(m) ? "Demasiados intentos. Espera unos minutos e intenta de nuevo."
    : m || "No se pudo ingresar", "error");
}
window.APP_OK = true;   // el botón Ingresar ya funciona (lo revisa index.html)

$("formRegistro").onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const correo = normalizarCorreo(f.get("email")), clave = f.get("password");
  const btn = e.target.querySelector("button"); btn.disabled = true;
  const sedeReg = f.get("empresa_reg") === "Formacero" ? SEDE_FORMACERO : f.get("sede");
  if (!sedeReg) { btn.disabled = false; return msg($("authMsg"), "Selecciona tu sede", "error"); }
  msg($("authMsg"), "Creando cuenta...");
  const terminar = (texto, tipo) => { btn.disabled = false; msg($("authMsg"), texto, tipo); };

  // 1) Si el correo ya lo usan otras personas, la contraseña debe ser diferente a la de ellas
  const existentes = (await cuentasRegistradas(correo)) || [];
  for (const cuenta of existentes) {
    const { data: prueba } = await dbVerificar.auth.signInWithPassword({ email: cuenta, password: clave });
    if (prueba?.session) {
      await dbVerificar.auth.signOut();
      return terminar("Ya existe una cuenta con este correo y esta misma contraseña. Si eres tú, entra por la pestaña “Ingresar”. Si eres otra persona del área, elige una contraseña diferente.", "error");
    }
  }
  // 2) Crear la cuenta: correo normal si es la primera, si no un alias automático (+u2, +u3...)
  const candidatos = existentes.length ? [] : [correo];
  for (let k = Math.max(2, existentes.length + 1); candidatos.length < 6; k++) candidatos.push(aliasCorreo(correo, k));
  let data, error;
  for (const email of candidatos) {
    ({ data, error } = await db.auth.signUp({
      email, password: clave,
      options: { data: { nombre: f.get("nombre").trim(), sede: sedeReg } },
    }));
    if (!error || !/already registered/i.test(error.message)) break;   // creada, o un error distinto
  }
  if (error) return terminar(/rate limit|too many/i.test(error.message)
    ? "Demasiados intentos. Espera unos minutos e intenta de nuevo." : error.message, "error");
  btn.disabled = false;
  e.target.reset(); $("selEmpresaReg").onchange(); msg($("authMsg"), "");
  if (!data.session) msg($("authMsg"), "Cuenta creada. Revisa tu correo para confirmarla y luego ingresa.", "ok");
};

// Salir: algunos navegadores (Brave, Edge con prevención de seguimiento, conexión lenta o
// varias pestañas abiertas) dejan colgado el cierre de sesión de Supabase. Por eso no
// esperamos más de 3 segundos y, pase lo que pase, limpiamos la sesión en este navegador.
$("btnSalir").onclick = async () => {
  const btn = $("btnSalir"); btn.disabled = true; btn.textContent = "Saliendo...";
  try {
    await Promise.race([db.auth.signOut({ scope: "local" }), new Promise((r) => setTimeout(r, 3000))]);
  } catch (_) { /* aunque falle, salimos igual */ }
  try {
    Object.keys(localStorage).filter((k) => k.startsWith("sb-") && k.includes("auth-token")).forEach((k) => localStorage.removeItem(k));
  } catch (_) {}
  elegirPersona(null);
  if (canal) { try { db.removeChannel(canal); } catch (_) {} canal = null; }
  cerrarModal(); cerrarSubmenus();
  usuarioActual = null;
  history.replaceState(null, "", location.pathname);
  await cargarSesion(null);
  btn.disabled = false; btn.textContent = "Salir";
};

// Empresa preseleccionada al crear ticket: Formacero si la sede dice "Formacero", si no La Campana
function empresaSugerida() {
  if (!perfil) return;
  $("selEmpresa").value = /formacero/i.test(perfil.sede || "") ? "Formacero" : "La Campana";
}

// ---------------- WHATSAPP ----------------
const ICONO_WA = `<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3z"/></svg>`;

function linkWhatsApp(t) {
  const numero = String(WHATSAPP[t.asignado_a] || "").replace(/\D/g, "");
  if (numero.length < 10) return null; // número no configurado en config.js
  const texto =
`*Mesa de Ayuda · Soporte de Sistemas*
*Ticket #${t.id}*

*Empresa:* ${t.empresa || "La Campana"}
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
  // Validar antes de enviar (la base de datos exige asunto ≥ 3 y descripción ≥ 5 caracteres)
  if (f.asunto.trim().length < 3) { btn.disabled = false; return msg($("ticketMsg"), "El asunto debe tener mínimo 3 caracteres.", "error"); }
  if (f.descripcion.trim().length < 5) { btn.disabled = false; return msg($("ticketMsg"), "Describe el problema con un poco más de detalle (mínimo 5 caracteres).", "error"); }
  const archivo = await achicarImagen($("ticketArchivo").files[0]);
  let adjunto_path = null, adjunto_nombre = null;
  if (archivo) {
    if (archivo.size > 10 * 1024 * 1024) { btn.disabled = false; return msg($("ticketMsg"), "El archivo pesa más de 10 MB", "error"); }
    msg($("ticketMsg"), "Subiendo archivo...");
    adjunto_path = `${perfil.id}/${Date.now()}_${archivo.name.normalize("NFD").replace(/[^\w.-]+/g, "_")}`;
    adjunto_nombre = archivo.name;
    const { error: errSubida } = await db.storage.from("adjuntos").upload(adjunto_path, archivo);
    if (errSubida) { btn.disabled = false; return msg($("ticketMsg"), "No se pudo subir el archivo: " + errSubida.message, "error"); }
  }
  const { data, error } = await db.from("tickets").insert({
    empresa: f.empresa, asunto: f.asunto.trim(), descripcion: f.descripcion.trim(), tipo: f.tipo, prioridad: f.prioridad, asignado_a: f.asignado_a,
    adjunto_path, adjunto_nombre,
  }).select().single();
  btn.disabled = false;
  if (error && /ausente/i.test(error.message)) { cargarDisponibilidad(); return msg($("ticketMsg"), error.message, "error"); }
  if (error) return msg($("ticketMsg"), /desc/i.test(error.message) ? "Describe el problema con un poco más de detalle (mínimo 5 caracteres)."
    : /asunto/i.test(error.message) ? "El asunto debe tener mínimo 3 caracteres." : "Error: " + error.message, "error");
  e.target.reset(); empresaSugerida(); ayudaSLA(); pintarDisponibilidad();
  msg($("ticketMsg"), "");
  mostrarWhatsApp(data);
  cargarMisTickets();
};

// ----- Recuadro con el comentario del técnico (al pasar el mouse por Tiempo de respuesta o Estado) -----
let misTickets = [];
function textoTip(t) {
  const s = estadoSLA(t);
  return `<div class="tip-titulo">Ticket #${t.id} · ${esc(t.estado)}</div>` +
    (t.solucion
      ? `<div class="tip-sub">Comentario de ${esc(t.asignado_a || "el técnico")}:</div><div class="tip-texto">${esc(t.solucion)}</div>`
      : `<div class="tip-texto tip-vacio">El técnico aún no ha dejado comentarios.</div>`) +
    `<div class="tip-pie">${s.vence ? `Fecha límite: ${fecha(s.vence)}<br>` : ""}Última actualización: ${fecha(t.actualizado_en || t.creado_en)}</div>`;
}
document.addEventListener("mouseover", (e) => {
  const z = e.target.closest?.("[data-tip]"), tip = $("tip");
  if (!z) return tip.classList.add("hidden");
  const id = Number(z.dataset.tip);
  const t = tickets.find((x) => x.id === id) || misTickets.find((x) => x.id === id);
  if (!t) return;
  tip.innerHTML = textoTip(t);
  tip.classList.remove("hidden");
  const r = z.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  let x = Math.min(r.left, window.innerWidth - w - 12), y = r.bottom + 8;
  if (y + h > window.innerHeight - 8) y = r.top - h - 8;   // si no cabe abajo, mostrar arriba
  tip.style.left = Math.max(8, x) + "px"; tip.style.top = Math.max(8, y) + "px";
});
window.addEventListener("scroll", () => $("tip").classList.add("hidden"), true);

async function cargarMisTickets() {
  const { data, error } = await db.from("tickets").select("*").eq("usuario_id", perfil.id).order("creado_en", { ascending: false });
  if (error) return aviso(error.message);
  misTickets = data;
  $("tablaMisTickets").innerHTML = `<tr><th>No.</th><th>Fecha</th><th>Empresa</th><th>Asunto</th><th>Tipo</th><th>Prioridad</th><th>Respuesta máxima</th><th>Asignado</th><th>Estado</th><th>Adjunto</th><th>Solución</th></tr>` +
    (data.length ? data.map((t) => `<tr>
      <td><b>#${t.id}</b></td><td>${fecha(t.creado_en)}</td><td>${badgeEmp(t.empresa)}</td><td>${esc(t.asunto)}</td><td>${esc(t.tipo)}</td>
      <td>${badgeP(t.prioridad)}</td>
      <td>${fecha(venceTicket(t))}<br>${badgeSLA(t)}</td>
      <td>${esc(t.asignado_a)}${!t.resuelto_en && linkWhatsApp(t) ? `<br><a class="btn-wa mini" href="${linkWhatsApp(t)}" target="_blank" rel="noopener">${ICONO_WA} WhatsApp</a>` : ""}</td>
      <td>${badgeEstadoTip(t)}</td>
      <td>${linkAdjunto(t)}</td>
      <td>${t.solucion ? esc(t.solucion) + `<br><small>${fecha(t.resuelto_en)}</small>` : "—"}</td></tr>`).join("")
      : `<tr><td colspan="11" class="vacio">Aún no has creado tickets</td></tr>`);
  etiquetar($("tablaMisTickets"));
}
$("tablaMisTickets").addEventListener("click", abrirAdjuntoClic);

// ----- Archivos adjuntos de tickets (carpeta privada "adjuntos") -----
const linkAdjunto = (t) => t.adjunto_path ? `<a class="link-olvido" data-adjunto="${esc(t.adjunto_path)}">📎 Ver archivo</a>` : "—";
// Las fotos de celular (3-5 MB) se reducen antes de subirlas: cada vez que alguien abre
// un adjunto se descarga entero y eso cuenta en la cuota de egress de Supabase.
async function achicarImagen(archivo) {
  if (!archivo || !/^image\/(jpeg|png|webp|heic|heif)$/.test(archivo.type) || archivo.size < 500 * 1024) return archivo;
  try {
    const img = await createImageBitmap(archivo), escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.8));
    if (!blob || blob.size >= archivo.size) return archivo;
    return new File([blob], archivo.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (_) { return archivo; }   // si el navegador no puede leerla, se sube tal cual
}

async function abrirAdjuntoClic(e) {
  const a = e.target.closest("[data-adjunto]"); if (!a) return;
  e.stopPropagation();
  const ventana = window.open("", "_blank");
  const { data, error } = await db.storage.from("adjuntos").createSignedUrl(a.dataset.adjunto, 3600);
  if (error) { if (ventana) ventana.close(); return aviso("No se pudo abrir el archivo: " + error.message); }
  if (ventana) ventana.location = data.signedUrl; else location.href = data.signedUrl;
}

// ---------------- MÓDULO ADMINISTRADOR ----------------
$("menu").addEventListener("click", (e) => {
  const boton = e.target.closest("button.menu-top");
  if (boton) { const g = boton.closest(".menu-grupo"); cerrarSubmenus(g); g.classList.toggle("abierto"); return; }
  const enlace = e.target.closest("[data-ir]"); if (!enlace) return;
  if (enlace.dataset.ir === "proyectos") elegirPersona(null);   // al entrar por el menú, pedir la persona
  navegar(enlace.dataset.ir);
});
document.querySelectorAll("[data-admin]").forEach((b) => b.onclick = () => verPestanaAdmin(b.dataset.admin));

function verPestanaAdmin(p) {
  marcarMenu(p); history.replaceState(null, "", "#" + p);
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
  const lista = usuarios.filter((u) => `${u.nombre} ${u.correo || u.email} ${u.sede}`.toLowerCase().includes(q));
  $("tablaUsuarios").innerHTML = `<tr><th>Nombre</th><th>Correo</th><th>Sede</th><th>Rol</th><th>Registrado</th><th>Contraseña</th></tr>` +
    (lista.length ? lista.map((u) => `<tr>
      <td>${esc(u.nombre)}</td><td>${esc(u.correo || u.email)}${u.correo && u.correo !== u.email ? `<br><small>correo compartido</small>` : ""}</td><td>${esc(u.sede)}</td>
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

// Supabase entrega máximo 1000 filas por consulta: pedir por bloques
async function traerTodos(armarConsulta) {
  const todos = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await armarConsulta().range(desde, desde + 999);
    if (error) throw error;
    todos.push(...data);
    if (data.length < 1000) return todos;
  }
}

// Bajar toda la tabla es lo que gastaba la cuota de egress de Supabase (5 GB en el plan gratis).
// La lista solo trae los tickets SIN resolver; los resueltos/cerrados se piden únicamente para Informes.
// Al entrar y con "Actualizar" se trae la lista; lo demás (cada minuto, tiempo real) trae solo lo que cambió.
let ultimaSync = "";
async function cargarTicketsAdmin(soloCambios = false) {
  try {
    const cambios = soloCambios && ultimaSync && await db.from("tickets").select("*").gte("actualizado_en", ultimaSync);
    if (cambios?.error) throw cambios.error;
    const nuevos = cambios ? cambios.data : await traerTodos(() => db.from("tickets").select("*").not("estado", "in", "(Resuelto,Cerrado)").order("creado_en", { ascending: false }).order("id"));
    if (!soloCambios || !ultimaSync) tickets = [];
    nuevos.forEach(guardarTicket);
  } catch (error) { return aviso(error.message); }
  pintarTablaAdmin();
  $("ultimaActualizacion").textContent = "Actualizado " + new Date().toLocaleTimeString("es-CO", { timeZone: "America/Bogota", timeStyle: "short" });
}

// La lista se mantiene al día aunque el aviso en tiempo real se corte
// (pestaña abierta mucho tiempo, PC suspendido, internet que se cae):
//  - cada 60 segundos, y
//  - cada vez que vuelves a la pestaña.
function guardarTicket(t) {
  if (t.actualizado_en > ultimaSync) ultimaSync = t.actualizado_en;
  tickets = tickets.filter((x) => x.id !== t.id);
  if (!cerradoT(t)) tickets.push(t);   // al resolverse sale de la lista
}
setInterval(() => { if (perfil?.rol === "admin" && !document.hidden) cargarTicketsAdmin(true); }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && perfil?.rol === "admin") cargarTicketsAdmin(true); });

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
    (!$("fEmpresa").value || (t.empresa || "La Campana") === $("fEmpresa").value) &&
    (!$("fSLA").value || $("fSLA").value.split(",").includes(estadoSLA(t).clave)) &&
    (!soloMios || t.asignado_a === miNombre)
  );
  // Pendientes primero, ordenados por fecha límite (el que vence antes, arriba);
  // los resueltos/cerrados al final, del más reciente al más antiguo
  const cerrado = (t) => cerradoT(t) ? 1 : 0;
  lista.sort((a, b) => cerrado(a) - cerrado(b) ||
    (cerrado(a) ? new Date(b.creado_en) - new Date(a.creado_en)
      : (venceTicket(a) || 0) - (venceTicket(b) || 0) || ordenPrioridad[a.prioridad] - ordenPrioridad[b.prioridad]));

  ticketsVisibles = lista.map((t) => t.id);
  $("tablaAdmin").innerHTML = `<tr><th class="sel-col"><input type="checkbox" id="selTodos" title="Seleccionar todos" ${lista.length && lista.every((t) => seleccionados.has(t.id)) ? "checked" : ""} /></th><th>No.</th><th>Fecha / hora</th><th>Empresa</th><th>Solicitante</th><th>Sede</th><th>Asunto</th><th>Tipo</th><th>Prioridad</th><th>Tiempo de respuesta</th><th>Asignado</th><th>Estado</th></tr>` +
    (lista.length ? lista.map((t) => `<tr class="click" data-id="${t.id}">
      <td class="sel-col"><input type="checkbox" data-sel="${t.id}" ${seleccionados.has(t.id) ? "checked" : ""} /></td>
      <td><b>#${t.id}</b></td><td>${fecha(t.creado_en)}</td><td>${badgeEmp(t.empresa)}</td><td>${esc(t.solicitante)}</td><td>${esc(t.sede)}</td>
      <td>${esc(t.asunto)}${t.adjunto_path ? " 📎" : ""}</td><td>${esc(t.tipo)}</td><td>${badgeP(t.prioridad)}</td><td>${badgeSLA(t)}</td><td>${esc(t.asignado_a)}${estaAusente(t.asignado_a) && !cerradoT(t) ? ` <span class="badge disp-no">Ausente</span>` : ""}</td><td>${badgeEstadoTip(t)}</td></tr>`).join("")
      : `<tr><td colspan="12" class="vacio">No hay tickets con esos filtros</td></tr>`);
  etiquetar($("tablaAdmin"));
  actualizarBotonBorrar();
}

// ----- Eliminar tickets (solo administradores; la base de datos lo valida) -----
let seleccionados = new Set(), ticketsVisibles = [];
function actualizarBotonBorrar() {
  seleccionados.forEach((id) => { if (!tickets.some((t) => t.id === id)) seleccionados.delete(id); });
  $("btnBorrarSel").classList.toggle("hidden", seleccionados.size === 0);
  $("btnBorrarSel").textContent = `Eliminar seleccionados (${seleccionados.size})`;
}
$("btnBorrarSel").onclick = () => eliminarTickets([...seleccionados]);

async function eliminarTickets(ids) {
  if (!ids.length) return false;
  const texto = ids.length === 1 ? `el ticket #${ids[0]}` : `${ids.length} tickets (${ids.map((i) => "#" + i).join(", ")})`;
  if (!confirm(`¿Eliminar ${texto}? Esta acción no se puede deshacer.`)) return false;
  const archivos = tickets.filter((t) => ids.includes(t.id) && t.adjunto_path).map((t) => t.adjunto_path);
  const { data, error } = await db.from("tickets").delete().in("id", ids).select("id");
  if (error) { aviso("Error: " + error.message); return false; }
  if (!data.length) { aviso("No tienes permiso para eliminar tickets"); return false; }
  if (archivos.length) await db.storage.from("adjuntos").remove(archivos);
  ids.forEach((id) => seleccionados.delete(id));
  aviso(data.length === 1 ? `Ticket #${data[0].id} eliminado` : `${data.length} tickets eliminados`);
  tickets = tickets.filter((t) => !data.some((d) => d.id === t.id)); pintarTablaAdmin();
  return true;
}
["fBuscar", "fEstado", "fPrioridad", "fTipo", "fTecnico", "fSede", "fEmpresa", "fSLA"].forEach((id) => $(id).addEventListener("input", pintarTablaAdmin));
$("btnActualizarTickets").onclick = async (e) => { e.target.disabled = true; await cargarTicketsAdmin(); e.target.disabled = false; aviso("Lista de tickets actualizada"); };
$("btnSoloMios").onclick = (e) => { soloMios = !soloMios; e.target.classList.toggle("on", soloMios); pintarTablaAdmin(); };
$("tablaAdmin").onclick = (e) => {
  if (e.target.id === "selTodos") {
    ticketsVisibles.forEach((id) => e.target.checked ? seleccionados.add(id) : seleccionados.delete(id));
    return pintarTablaAdmin();
  }
  const caja = e.target.closest("[data-sel]");
  if (caja) { caja.checked ? seleccionados.add(+caja.dataset.sel) : seleccionados.delete(+caja.dataset.sel); return actualizarBotonBorrar(); }
  if (e.target.closest(".sel-col")) return;
  const tr = e.target.closest("tr[data-id]"); if (tr) abrirTicket(+tr.dataset.id);
};

// ----- Detalle y gestión del ticket -----
function abrirTicket(id) {
  const t = tickets.find((x) => x.id === id);
  const sel = (name, lista, val) => `<select name="${name}">${lista.map((x) => `<option ${x === val ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
  $("modalContenido").innerHTML = `
    <h2 class="card-title">Ticket #${t.id} · ${esc(t.asunto)}</h2>
    <div class="detalle">
      <div><span>Solicitante</span>${esc(t.solicitante)}</div>
      <div><span>Correo</span>${esc(t.email)}</div>
      <div><span>Empresa</span>${esc(t.empresa || "La Campana")}</div>
      <div><span>Sede</span>${esc(t.sede)}</div>
      <div><span>Creado</span>${fecha(t.creado_en)}</div>
      <div><span>Última actualización</span>${fecha(t.actualizado_en)}</div>
      <div><span>Resuelto</span>${fecha(t.resuelto_en)}</div>
      <div><span>Fecha límite (${diasTexto(DIAS_RESPUESTA[t.prioridad] || 0)})</span>${fecha(venceTicket(t))}</div>
      <div><span>Tiempo de respuesta</span>${badgeSLA(t)}</div>
    </div>
    <div class="descripcion">${esc(t.descripcion)}</div>
    ${t.adjunto_path ? `<p>Adjunto: ${linkAdjunto(t)} <small>(${esc(t.adjunto_nombre || "")})</small></p>` : ""}
    <form class="form" id="formGestion">
      <div class="row">
        <label>Estado${sel("estado", ESTADOS, t.estado)}</label>
        <label>Prioridad${sel("prioridad", PRIORIDADES, t.prioridad)}</label>
      </div>
      <div class="row">
        <label>Empresa${sel("empresa", EMPRESAS, t.empresa || "La Campana")}</label>
        <label>Tipo${sel("tipo", TIPOS, t.tipo)}</label>
        <label>Asignado a<select name="asignado_a">${TECNICOS.map((n) => `<option value="${esc(n)}" ${n === t.asignado_a ? "selected" : ""} ${estaAusente(n) && n !== t.asignado_a ? "disabled" : ""}>${esc(n)}${estaAusente(n) ? " — Ausente" : ""}</option>`).join("")}</select></label>
      </div>
      <label>Solución / respuesta al usuario<textarea name="solucion" rows="4">${esc(t.solucion || "")}</textarea></label>
      <button class="btn btn-red btn-block">Guardar cambios</button>
      <button type="button" class="btn btn-peligro btn-block" id="btnBorrarTicket">Eliminar ticket</button>
    </form>`;
  $("modal").classList.remove("hidden");
  $("modalContenido").onclick = abrirAdjuntoClic;
  $("btnBorrarTicket").onclick = async () => { if (await eliminarTickets([t.id])) cerrarModal(); };
  $("formGestion").onsubmit = async (e) => {
    e.preventDefault();
    const cambios = Object.fromEntries(new FormData(e.target));
    const { error } = await db.from("tickets").update(cambios).eq("id", t.id);
    if (error) return aviso("Error: " + error.message);
    aviso(`Ticket #${t.id} actualizado`); cerrarModal(); cargarTicketsAdmin(true);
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
      // el aviso ya trae la fila: usarla en vez de volver a bajar todos los tickets
      if (p.eventType === "DELETE") tickets = tickets.filter((t) => t.id !== p.old.id);
      else guardarTicket(p.new);
      pintarTablaAdmin();
    }).subscribe((estado) => {
      // si la conexión en tiempo real se cae, volver a conectarla
      if (estado === "CHANNEL_ERROR" || estado === "TIMED_OUT" || estado === "CLOSED") {
        try { db.removeChannel(canal); } catch (_) {}
        canal = null; setTimeout(() => { if (perfil?.rol === "admin") escucharTiempoReal(); }, 5000);
      }
    });
}

// ---------------- INFORMES ----------------
// Informes: se piden a la base solo al generarlos, solo del periodo y solo las columnas que usan
const COLS_INFORME = "id, creado_en, actualizado_en, resuelto_en, empresa, estado, prioridad, tipo, asignado_a, sede";
async function ticketsDelPeriodo(columnas = COLS_INFORME) {
  const d = $("rDesde").value, h = $("rHasta").value;
  return traerTodos(() => {
    let q = db.from("tickets").select(columnas);
    if (d) q = q.gte("creado_en", new Date(d + "T00:00:00").toISOString());
    if (h) q = q.lte("creado_en", new Date(h + "T23:59:59").toISOString());
    return q.order("id");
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

async function generarInforme() {
  let lista;
  try { lista = await ticketsDelPeriodo(); } catch (error) { return aviso("Error: " + error.message); }
  const total = lista.length;
  const resueltos = lista.filter((t) => t.resuelto_en);
  const pendientes = total - resueltos.length;
  const criticos = lista.filter((t) => t.prioridad === "Crítica" && !t.resuelto_en).length;
  const horas = resueltos.length ? resueltos.reduce((s, t) => s + (new Date(t.resuelto_en) - new Date(t.creado_en)), 0) / resueltos.length / 36e5 : 0;
  const slaCerrados = lista.filter(cerradoT).map(estadoSLA).filter((s) => s.clave !== "sin");
  const aTiempo = slaCerrados.filter((s) => s.clave === "cumplido").length;
  const vencidos = lista.filter((t) => estadoSLA(t).clave === "vencido").length;
  const cumplimiento = slaCerrados.length ? Math.round((aTiempo / slaCerrados.length) * 100) + "%" : "—";

  $("kpis").innerHTML = `
    <div class="kpi"><b>${total}</b><span>Tickets en el periodo</span></div>
    <div class="kpi"><b>${pendientes}</b><span>Pendientes</span></div>
    <div class="kpi"><b>${resueltos.length}</b><span>Resueltos / cerrados</span></div>
    <div class="kpi"><b>${criticos}</b><span>Críticos sin resolver</span></div>
    <div class="kpi"><b>${horas.toFixed(1)} h</b><span>Tiempo promedio de solución</span></div>
    <div class="kpi"><b>${cumplimiento}</b><span>Resueltos dentro del tiempo de respuesta</span></div>
    <div class="kpi"><b>${vencidos}</b><span>Vencidos sin resolver</span></div>`;

  const resueltosPorTecnico = contar(resueltos, "asignado_a", TECNICOS);
  $("graficos").innerHTML =
    grafico("Por empresa", contar(lista.map((t) => ({ ...t, empresa: t.empresa || "La Campana" })), "empresa", EMPRESAS), total) +
    grafico("Por estado", contar(lista, "estado", ESTADOS), total) +
    grafico("Por prioridad", contar(lista, "prioridad", PRIORIDADES), total) +
    grafico("Por tipo de caso", contar(lista, "tipo"), total) +
    grafico("Asignados por técnico", contar(lista, "asignado_a", TECNICOS), total) +
    grafico("Resueltos por técnico", resueltosPorTecnico, resueltos.length) +
    grafico("Tiempo de respuesta (resueltos)", contar(lista.filter(cerradoT).map((t) => ({ c: estadoSLA(t).clave === "cumplido" ? "A tiempo" : "Fuera de tiempo" })), "c", ["A tiempo", "Fuera de tiempo"]), slaCerrados.length) +
    grafico("Resueltos a tiempo por técnico", contar(lista.filter((t) => cerradoT(t) && estadoSLA(t).clave === "cumplido"), "asignado_a", TECNICOS), aTiempo) +
    grafico("Vencidos sin resolver por técnico", contar(lista.filter((t) => estadoSLA(t).clave === "vencido"), "asignado_a", TECNICOS), vencidos) +
    grafico("Por sede", contar(lista, "sede"), total);
}
$("btnInforme").onclick = generarInforme;

$("btnCSV").onclick = async () => {
  const cols = ["id", "creado_en", "empresa", "solicitante", "email", "sede", "asunto", "descripcion", "tipo", "prioridad", "asignado_a", "estado", "solucion", "resuelto_en", "vence_en", "sla"];
  const titulos = ["No.", "Fecha creación", "Empresa", "Solicitante", "Correo", "Sede", "Asunto", "Descripción", "Tipo", "Prioridad", "Asignado a", "Estado", "Solución", "Fecha solución", "Fecha límite", "Tiempo de respuesta"];
  const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  let lista;
  try { lista = await ticketsDelPeriodo("*"); } catch (error) { return aviso("Error: " + error.message); }
  const filas = lista.map((t) => {
    const s = estadoSLA(t);
    const x = { ...t, vence_en: s.vence, sla: s.texto.replace(/[✔✖] /, "") };
    return cols.map((c) => celda(c.endsWith("_en") ? fecha(x[c]) : x[c])).join(";");
  });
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
  $("repTituloLista").textContent = perfil.rol === "admin" || perfil.rol === "oea" ? "Reportes OEA registrados" : "Mis reportes OEA";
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
  $("tablaReportes").innerHTML = `<tr><th>No.</th><th>Fecha</th><th>Usuario</th><th>Sede</th><th>Tipo</th><th>Criticidad</th><th>Empleados mes</th><th>Descripción</th><th>Evidencia</th><th>Registró</th>${perfil.rol === "admin" ? "<th></th>" : ""}</tr>` +
    (lista.length ? lista.map((r) => `<tr>
      <td><b>#${r.id}</b></td><td>${fechaCorta(r.fecha)}</td><td>${esc(r.usuario)}</td><td>${esc(r.sede)}</td>
      <td>${esc(r.tipo_abuso || "—")}</td><td>${badgeC(r.criticidad)}</td>
      <td>${r.empleados_mes}</td><td>${esc(r.descripcion || "—")}</td>
      <td>${r.evidencia_path ? `<a class="link-olvido" data-evid="${esc(r.evidencia_path)}">Ver archivo</a>` : "—"}</td>
      <td>${esc(r.creado_por_nombre || "")}<br><small>${fecha(r.creado_en)}</small></td>
      ${perfil.rol === "admin" ? `<td><button class="btn btn-peligro btn-mini" data-borrar="${r.id}">Eliminar</button></td>` : ""}</tr>`).join("")
      : `<tr><td colspan="11" class="vacio">No hay reportes con esos filtros</td></tr>`);
  etiquetar($("tablaReportes"));
}
$("repFSede").addEventListener("input", pintarReportes);
$("repFMes").addEventListener("input", pintarReportes);

// Abrir evidencia (enlace temporal privado de 1 hora)
$("tablaReportes").onclick = async (e) => {
  const borrar = e.target.closest("[data-borrar]");
  if (borrar) return eliminarReporte(+borrar.dataset.borrar);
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
  const archivo = await achicarImagen($("repArchivo").files[0]);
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


// =====================================================================
//  PROYECTOS (solo correos autorizados: ver 6_oea_admin_y_proyectos.sql)
// =====================================================================
let proyectos = [], actividades = [], proyectoSel = null;
// Personas que tienen proyectos (para agregar a alguien, súmalo a esta lista)
const ENCARGADOS_PROYECTOS = ["Santiago", "Esteban"];
let personaSel = null, filtroProy = "todos";
try { personaSel = sessionStorage.getItem("proyPersona"); } catch (_) {}
function elegirPersona(nombre) {
  personaSel = nombre; filtroProy = "todos"; proyectoSel = null;
  try { nombre ? sessionStorage.setItem("proyPersona", nombre) : sessionStorage.removeItem("proyPersona"); } catch (_) {}
}
// Estado del proyecto según sus actividades
function estadoProyecto(acts) {
  if (acts.length && acts.every((a) => a.estado === "Realizado")) return "Desarrollado";
  if (acts.some((a) => a.estado !== "Pendiente")) return "En proceso";
  return "Sin iniciar";
}
const actsDe = (p) => actividades.filter((a) => a.proyecto_id === p.id);
const personasProyectos = () => [...new Set([...ENCARGADOS_PROYECTOS, ...proyectos.map((p) => p.encargado).filter(Boolean)])];
const ESTADOS_ACT = ["Pendiente", "En proceso", "Realizado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const partes = (d) => d.split("-").map(Number);                       // "2026-08-06" -> [2026, 8, 6]
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const fechaLarga = (d) => { if (!d) return "Por definir"; const [y, m, dd] = partes(d); return `${String(dd).padStart(2, "0")} de ${MESES[m - 1]} de ${y}`; };
function rangoFechas(a, b) {
  if (!a && !b) return "Por definir";
  if (!a || !b) { const [, m, d] = partes(a || b); return `${String(d).padStart(2, "0")} ${cap(MESES[m - 1])}`; }
  const [ya, ma, da] = partes(a), [yb, mb, db] = partes(b), d2 = (n) => String(n).padStart(2, "0");
  if (ya === yb && ma === mb) return `${d2(da)} - ${d2(db)} ${cap(MESES[ma - 1])}`;
  return `${d2(da)} ${cap(MESES[ma - 1])} - ${d2(db)} ${cap(MESES[mb - 1])}`;
}
const avance = (acts) => acts.length ? Math.round((acts.filter((a) => a.estado === "Realizado").length / acts.length) * 100) : 0;

async function cargarProyectos(idSeleccionar) {
  const [rp, ra] = await Promise.all([
    db.from("proyectos").select("*").order("creado_en", { ascending: false }),
    db.from("proyecto_actividades").select("*").order("orden").order("id"),
  ]);
  if (rp.error || ra.error) return aviso("Error: " + (rp.error || ra.error).message);
  proyectos = rp.data; actividades = ra.data;
  if (idSeleccionar) proyectoSel = idSeleccionar;
  pintarProyectos();
}

function pintarProyectos() {
  const enPersonas = !personaSel;
  $("proyPersonas").classList.toggle("hidden", !enPersonas);
  $("proyContenido").classList.toggle("hidden", enPersonas);
  if (enPersonas) return pintarPersonas();

  const suyos = proyectos.filter((p) => (p.encargado || "") === personaSel);
  const cuenta = (e) => suyos.filter((p) => estadoProyecto(actsDe(p)) === e).length;
  $("proyTitulo").textContent = `Proyectos de ${personaSel}`;
  $("proyFiltros").innerHTML = [["todos", "Todos", suyos.length], ["En proceso", "En proceso", cuenta("En proceso")],
    ["Sin iniciar", "Sin iniciar", cuenta("Sin iniciar")], ["Desarrollado", "Desarrollados", cuenta("Desarrollado")]]
    .map(([k, t, n]) => `<button class="tab ${filtroProy === k ? "active" : ""}" data-filtro="${k}">${t} (${n})</button>`).join("");

  const lista = suyos.filter((p) => filtroProy === "todos" || estadoProyecto(actsDe(p)) === filtroProy);
  if (!lista.some((p) => p.id === proyectoSel)) proyectoSel = lista[0]?.id ?? null;
  $("proyLista").innerHTML = lista.length ? lista.map((p) => {
    const acts = actsDe(p), av = avance(acts), est = estadoProyecto(acts);
    return `<button class="proy-card ${p.id === proyectoSel ? "sel" : ""}" data-proy="${p.id}">
      <span class="proy-estado pe-${cls(est)}">${est.toUpperCase()}</span>
      <b>${esc(p.nombre)}</b>
      <span>${acts.length} actividades · Cierre: ${p.fecha_cierre ? fechaLarga(p.fecha_cierre) : "por definir"}</span>
      <div class="barra-bg"><div class="barra-fill" style="width:${av}%"></div></div>
      <small>${av}% realizado</small></button>`;
  }).join("") : `<p class="vacio">${suyos.length ? "No hay proyectos en este estado." : `${esc(personaSel)} aún no tiene proyectos. Crea el primero con “+ Nuevo proyecto”.`}</p>`;
  pintarCronograma();
}

function pintarPersonas() {
  $("personaGrid").innerHTML = personasProyectos().map((n) => {
    const suyos = proyectos.filter((p) => p.encargado === n);
    const c = (e) => suyos.filter((p) => estadoProyecto(actsDe(p)) === e).length;
    return `<button class="persona-card" data-persona="${esc(n)}">
      <span class="persona-avatar">${esc(n.charAt(0).toUpperCase())}</span>
      <b>${esc(n)}</b>
      <span>${suyos.length} proyecto${suyos.length === 1 ? "" : "s"}</span>
      <div class="persona-chips">
        <span class="proy-estado pe-En-proceso">${c("En proceso")} en proceso</span>
        <span class="proy-estado pe-Sin-iniciar">${c("Sin iniciar")} sin iniciar</span>
        <span class="proy-estado pe-Desarrollado">${c("Desarrollado")} desarrollados</span>
      </div></button>`;
  }).join("");
}
$("personaGrid").onclick = (e) => { const c = e.target.closest("[data-persona]"); if (c) { elegirPersona(c.dataset.persona); pintarProyectos(); } };
$("btnCambiarPersona").onclick = () => { elegirPersona(null); pintarProyectos(); };
$("proyFiltros").onclick = (e) => { const b = e.target.closest("[data-filtro]"); if (b) { filtroProy = b.dataset.filtro; proyectoSel = null; pintarProyectos(); } };
$("proyLista").onclick = (e) => { const c = e.target.closest("[data-proy]"); if (c) { proyectoSel = +c.dataset.proy; pintarProyectos(); } };

function pintarCronograma() {
  const p = proyectos.find((x) => x.id === proyectoSel);
  if (!p) { $("proyDetalle").innerHTML = ""; return; }
  const acts = actividades.filter((a) => a.proyecto_id === p.id);
  const n = (e) => acts.filter((a) => a.estado === e).length, av = avance(acts);
  $("proyDetalle").innerHTML = `
    <div class="crono">
      <div class="crono-titulo">CRONOGRAMA DE ACTIVIDADES - ${esc(p.nombre.toUpperCase())}</div>
      <div class="crono-sub">${p.responsable ? `Responsable: ${esc(p.responsable)} | ` : ""}Inicio: ${fechaLarga(p.fecha_inicio)} | Cierre objetivo: ${fechaLarga(p.fecha_cierre)}</div>
      ${p.descripcion ? `<p class="crono-desc">${esc(p.descripcion)}</p>` : ""}
      <div class="crono-acciones">
        <button class="btn btn-red" id="btnNuevaAct">+ Agregar actividad</button>
        <button class="btn btn-gray" id="btnEditarProy">Editar proyecto</button>
        <button class="btn btn-green" id="btnCSVProy">Descargar Excel (CSV)</button>
        <button class="btn btn-gray" id="btnBorrarProy">Eliminar proyecto</button>
      </div>
      <div class="table-wrap"><table class="tabla crono-tabla" id="tablaCrono">
        <tr><th>#</th><th>Actividad</th><th>Descripción / evidencia en el proyecto</th><th>Estado actual</th><th>Fecha / referencia</th><th></th></tr>
        ${acts.length ? acts.map((a, i) => `<tr>
          <td>${i + 1}</td><td><b>${esc(a.actividad)}</b></td>
          <td class="crono-texto">${esc(a.descripcion || "—")}</td>
          <td class="est est-${cls(a.estado)}">${esc(a.estado.toUpperCase())}</td>
          <td>${rangoFechas(a.fecha_inicio, a.fecha_fin)}</td>
          <td><button class="btn btn-gray btn-mini" data-act="${a.id}">Editar</button></td></tr>`).join("")
          : `<tr><td colspan="6" class="vacio">Este proyecto aún no tiene actividades</td></tr>`}
      </table></div>
      <div class="crono-resumen-titulo">RESUMEN REAL DEL ESTADO DEL PROYECTO</div>
      <div class="crono-resumen">
        <div class="kpi"><b>${acts.length}</b><span>Actividades</span></div>
        <div class="kpi kpi-verde"><b>${n("Realizado")}</b><span>Realizadas</span></div>
        <div class="kpi kpi-amarillo"><b>${n("En proceso")}</b><span>En proceso</span></div>
        <div class="kpi kpi-gris"><b>${n("Pendiente")}</b><span>Pendientes</span></div>
        <div class="kpi avance"><b>${av}%</b><span>Avance del proyecto</span>
          <div class="barra-bg"><div class="barra-fill" style="width:${av}%"></div></div></div>
      </div>
    </div>`;
  etiquetar($("tablaCrono"));
  $("btnNuevaAct").onclick = () => formActividad(null);
  $("btnEditarProy").onclick = () => formProyecto(p);
  $("btnBorrarProy").onclick = () => borrarProyecto(p);
  $("btnCSVProy").onclick = () => csvProyecto(p, acts);
  $("tablaCrono").onclick = (e) => { const b = e.target.closest("[data-act]"); if (b) formActividad(actividades.find((a) => a.id === +b.dataset.act)); };
}

$("btnNuevoProyecto").onclick = () => formProyecto(null);

function formProyecto(p) {
  $("modalContenido").innerHTML = `
    <h2 class="card-title">${p ? "Editar proyecto" : "Nuevo proyecto"}</h2>
    <form class="form" id="formProy">
      <label>Nombre del proyecto<input name="nombre" required minlength="3" maxlength="150" value="${esc(p?.nombre || "")}" /></label>
      <div class="row">
        <label>Proyecto de<select name="encargado" required>${personasProyectos().map((n) => `<option ${n === (p?.encargado || personaSel) ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
        <label>Responsable<input name="responsable" maxlength="120" value="${esc(p?.responsable || "")}" placeholder="Ej: Santiago Lozano" /></label>
      </div>
      <div class="row">
        <label>Fecha de inicio<input type="date" name="fecha_inicio" value="${p?.fecha_inicio || ""}" /></label>
        <label>Cierre objetivo<input type="date" name="fecha_cierre" value="${p?.fecha_cierre || ""}" /></label>
      </div>
      <label>Descripción<textarea name="descripcion" rows="4">${esc(p?.descripcion || "")}</textarea></label>
      <button class="btn btn-red btn-block">Guardar proyecto</button>
      <p class="msg" id="proyMsg"></p>
    </form>`;
  $("modal").classList.remove("hidden");
  $("formProy").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const datos = { nombre: f.nombre.trim(), encargado: f.encargado, responsable: f.responsable.trim() || null, descripcion: f.descripcion.trim() || null,
      fecha_inicio: f.fecha_inicio || null, fecha_cierre: f.fecha_cierre || null };
    const r = p ? await db.from("proyectos").update(datos).eq("id", p.id).select().single()
                : await db.from("proyectos").insert(datos).select().single();
    if (r.error) return msg($("proyMsg"), "Error: " + r.error.message, "error");
    cerrarModal(); aviso(p ? "Proyecto actualizado" : "Proyecto creado");
    if (datos.encargado !== personaSel) elegirPersona(datos.encargado);
    cargarProyectos(r.data.id);
  };
}

async function borrarProyecto(p) {
  if (!confirm(`¿Eliminar el proyecto "${p.nombre}" y todas sus actividades? Esta acción no se puede deshacer.`)) return;
  const { error } = await db.from("proyectos").delete().eq("id", p.id);
  if (error) return aviso("Error: " + error.message);
  proyectoSel = null; aviso("Proyecto eliminado"); cargarProyectos();
}

function formActividad(a) {
  const sel = ESTADOS_ACT.map((x) => `<option ${x === (a?.estado || "Pendiente") ? "selected" : ""}>${x}</option>`).join("");
  $("modalContenido").innerHTML = `
    <h2 class="card-title">${a ? "Editar actividad" : "Nueva actividad"}</h2>
    <form class="form" id="formAct">
      <label>Actividad<input name="actividad" required minlength="2" maxlength="200" value="${esc(a?.actividad || "")}" /></label>
      <label>Descripción / evidencia<textarea name="descripcion" rows="5">${esc(a?.descripcion || "")}</textarea></label>
      <div class="row">
        <label>Estado<select name="estado">${sel}</select></label>
        <label>Desde<input type="date" name="fecha_inicio" value="${a?.fecha_inicio || ""}" /></label>
        <label>Hasta<input type="date" name="fecha_fin" value="${a?.fecha_fin || ""}" /></label>
      </div>
      <button class="btn btn-red btn-block">Guardar actividad</button>
      ${a ? `<button type="button" class="btn btn-gray btn-block" id="btnBorrarAct">Eliminar actividad</button>` : ""}
      <p class="msg" id="actMsg"></p>
    </form>`;
  $("modal").classList.remove("hidden");
  $("formAct").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.fecha_inicio && f.fecha_fin && f.fecha_fin < f.fecha_inicio) return msg($("actMsg"), "La fecha final no puede ser antes de la inicial", "error");
    const datos = { actividad: f.actividad.trim(), descripcion: f.descripcion.trim() || null, estado: f.estado,
      fecha_inicio: f.fecha_inicio || null, fecha_fin: f.fecha_fin || null };
    let r;
    if (a) r = await db.from("proyecto_actividades").update(datos).eq("id", a.id);
    else {
      const orden = Math.max(0, ...actividades.filter((x) => x.proyecto_id === proyectoSel).map((x) => x.orden)) + 1;
      r = await db.from("proyecto_actividades").insert({ ...datos, proyecto_id: proyectoSel, orden });
    }
    if (r.error) return msg($("actMsg"), "Error: " + r.error.message, "error");
    cerrarModal(); aviso(a ? "Actividad actualizada" : "Actividad agregada"); cargarProyectos();
  };
  if (a) $("btnBorrarAct").onclick = async () => {
    if (!confirm(`¿Eliminar la actividad "${a.actividad}"?`)) return;
    const { error } = await db.from("proyecto_actividades").delete().eq("id", a.id);
    if (error) return msg($("actMsg"), "Error: " + error.message, "error");
    cerrarModal(); aviso("Actividad eliminada"); cargarProyectos();
  };
}

function csvProyecto(p, acts) {
  const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const filas = [
    [`CRONOGRAMA DE ACTIVIDADES - ${p.nombre}`],
    [`Inicio: ${fechaLarga(p.fecha_inicio)} | Cierre objetivo: ${fechaLarga(p.fecha_cierre)}`],
    [],
    ["#", "Actividad", "Descripción / evidencia", "Estado actual", "Fecha / referencia"],
    ...acts.map((a, i) => [i + 1, a.actividad, a.descripcion, a.estado.toUpperCase(), rangoFechas(a.fecha_inicio, a.fecha_fin)]),
    [],
    ["Avance del proyecto", `${avance(acts)}%`],
  ];
  const csv = "﻿" + filas.map((f) => f.map(celda).join(";")).join("\r\n");
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  enlace.download = `proyecto_${p.nombre.normalize("NFD").replace(/[^\w]+/g, "_")}.csv`;
  enlace.click();
}


// ----- Eliminar reporte OEA (solo administradores; la base de datos lo valida) -----
async function eliminarReporte(id) {
  const r = reportes.find((x) => x.id === id); if (!r) return;
  if (!confirm(`¿Eliminar el reporte OEA #${id} (${r.usuario}, ${fechaCorta(r.fecha)})? Esta acción no se puede deshacer.`)) return;
  const { data, error } = await db.from("reportes").delete().eq("id", id).select("id");
  if (error) return aviso("Error: " + error.message);
  if (!data.length) return aviso("No tienes permiso para eliminar reportes");
  if (r.evidencia_path) await db.storage.from("evidencias").remove([r.evidencia_path]);
  aviso(`Reporte #${id} eliminado`); cargarReportes();
}