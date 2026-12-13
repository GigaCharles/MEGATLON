// URL del Web App de Google Apps Script (termina en /exec). Ver README.md.
const API_URL = "https://script.google.com/macros/s/AKfycbwvNgBKBAeTQyZfxQTlZp022Sk0DOwSjtez6WPvLY58b-ccXG3bhLFGz-r63dLMm1JMlg/exec";

const LIMITE_KAHOOT = 20000;
const PAUSA_BIEN = 400;
const PAUSA_MAL = 1200;
const ESPERA_RED = 30000;
const URL_SHEETJS = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";

const app = document.getElementById("app");
const cabecera = document.getElementById("cabecera");
const toast = document.getElementById("toast");

let banco = [];

/* ---------- Utilidades ---------- */

// Crea un elemento. Los textos siempre entran como texto, nunca como HTML.
function h(etiqueta, props, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...hijos.flat().filter(x => x !== null && x !== undefined && x !== false));
  return el;
}

function pantalla(...hijos) {
  app.replaceChildren(...hijos.filter(Boolean));
  window.scrollTo(0, 0);
}

function leer(almacen, clave, defecto) {
  try { return JSON.parse(almacen.getItem(clave)) ?? defecto; } catch { return defecto; }
}

function mezclar(lista) {
  const a = lista.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const s = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join("-");
}

const suma = (lista, f) => lista.reduce((t, x) => t + f(x), 0);
const limpio = t => t.trim().replace(/\s+/g, " ");
const decimal = (n, d) => n.toFixed(d).replace(".", ",");
const seg = ms => ms === null ? "–" : decimal(ms / 1000, 3) + " s";
const pct = n => n === null ? "–" : decimal(n, Number.isInteger(Math.round(n * 10) / 10) ? 0 : 1) + "%";
const dos = n => String(n).padStart(2, "0");

function reloj(ms) {
  const cs = Math.floor(ms / 10);
  return `${dos(Math.floor(cs / 6000))}:${dos(Math.floor(cs / 100) % 60)}.${dos(cs % 100)}`;
}

function dato(nombre, valor) {
  return h("div", { class: "dato" }, h("span", {}, nombre), h("b", {}, String(valor)));
}

function selector(id, opciones, valor, alCambiar) {
  return h("select", { id, onchange: e => alCambiar && alCambiar(e.target.value) },
    opciones.map(([v, texto]) => h("option", { value: v, selected: String(v) === String(valor) }, texto)));
}

async function pedir(url, opciones) {
  const corte = new AbortController();
  const t = setTimeout(() => corte.abort(), ESPERA_RED);
  try {
    const r = await fetch(url, { ...opciones, signal: corte.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/* ---------- Envío y cola ---------- */

const CLAVE_COLA = "megatlon_cola";
const leerCola = () => leer(localStorage, CLAVE_COLA, []);
const guardarCola = cola => localStorage.setItem(CLAVE_COLA, JSON.stringify(cola));

let vaciando = null;

// Todo intento entra primero a la cola y solo sale cuando el servidor confirma.
function vaciarCola() {
  if (!vaciando) vaciando = enviarPendientes().finally(() => { vaciando = null; });
  return vaciando;
}

async function enviarPendientes() {
  const probados = new Set();
  for (;;) {
    const data = leerCola().find(x => !probados.has(x.intento_id));
    if (!data) return;
    probados.add(data.intento_id);
    let r;
    try {
      r = await pedir(API_URL, { method: "POST", body: JSON.stringify(data) });
    } catch {
      return; // sin conexión: se reintenta después
    }
    if (r.ok === true) guardarCola(leerCola().filter(x => x.intento_id !== data.intento_id));
  }
}

/* ---------- Registro ---------- */

const CLAVE_PERFIL = "megatlon_perfil";
const perfil = () => leer(localStorage, CLAVE_PERFIL, null);

function verCabecera(visible) {
  const p = perfil();
  cabecera.hidden = !visible || !p;
  if (p) cabecera.replaceChildren(
    h("span", {}, `Hola, ${p.nombre} · ${p.grupo}`),
    h("button", { class: "enlace", onclick: verRegistro }, "Cambiar datos"));
}

function verRegistro() {
  const p = perfil() || { nombre: "", semestre: "", grupo: "" };
  verCabecera(false);
  const nombre = h("input", { type: "text", id: "nombre", value: p.nombre, required: true, maxLength: 60, autocomplete: "name" });
  const semestre = selector("semestre", [["", "Elige uno"], ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, "Semestre " + n])], p.semestre);
  semestre.required = true;
  const grupo = h("input", { type: "text", id: "grupo", value: p.grupo, required: true, maxLength: 60, autocomplete: "off" });

  const guardar = e => {
    e.preventDefault();
    for (const campo of [nombre, grupo]) {
      campo.value = limpio(campo.value);
      if (!campo.reportValidity()) return;
    }
    localStorage.setItem(CLAVE_PERFIL, JSON.stringify({ nombre: nombre.value, semestre: Number(semestre.value), grupo: grupo.value }));
    verConfigurar();
  };

  pantalla(
    h("h1", {}, "Megatlón 2026"),
    h("form", { class: "tarjeta", onsubmit: guardar },
      h("div", { class: "campo" }, h("label", { htmlFor: "nombre" }, "Nombre"), nombre),
      h("div", { class: "campo" }, h("label", { htmlFor: "semestre" }, "Semestre que cubres"), semestre),
      h("div", { class: "campo" }, h("label", { htmlFor: "grupo" }, "Nombre del grupo"), grupo),
      h("button", { class: "boton principal" }, "Guardar")));
}

/* ---------- Configurar práctica ---------- */

const preguntasDe = (semestre, materia) =>
  banco.find(s => s.semestre === semestre).materias
    .filter(m => materia === "Todas" || m.materia === materia)
    .flatMap(m => m.preguntas.map(p => ({ ...p, materia: m.materia })));

function opcionesRadio(nombre, titulo, opciones) {
  return h("fieldset", { class: "campo" }, h("legend", {}, titulo),
    h("div", { class: "grupo-opciones" }, opciones.map(([valor, texto, detalle], i) =>
      h("label", {}, h("input", { type: "radio", name: nombre, value: valor, checked: i === 0 }),
        h("span", {}, texto, detalle && h("small", {}, detalle))))));
}

function verConfigurar() {
  verCabecera(true);
  const cajaMateria = h("div", { class: "campo" });
  const verMaterias = semestre => {
    const materias = banco.find(s => s.semestre === semestre).materias;
    cajaMateria.replaceChildren(h("label", { htmlFor: "materia" }, "Materia"),
      selector("materia", [["Todas", "Todas"], ...materias.map(m => [m.materia, `${m.materia} (${m.preguntas.length})`])], "Todas"));
  };
  const inicial = perfil().semestre;
  verMaterias(inicial);

  const empezar = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    iniciar({
      semestre: Number(document.getElementById("practicado").value),
      materia: document.getElementById("materia").value,
      cantidad: f.get("cantidad"),
      modo: f.get("modo")
    });
  };

  pantalla(
    h("h1", {}, "Configurar práctica"),
    h("form", { class: "tarjeta", onsubmit: empezar },
      h("div", { class: "campo" }, h("label", { htmlFor: "practicado" }, "Semestre"),
        selector("practicado", banco.map(s => [s.semestre, `Semestre ${s.semestre} (${preguntasDe(s.semestre, "Todas").length} preguntas)`]),
          inicial, v => verMaterias(Number(v)))),
      cajaMateria,
      opcionesRadio("cantidad", "Cantidad", [["10", "10"], ["20", "20"], ["30", "30"], ["Todas", "Todas"]]),
      opcionesRadio("modo", "Modo", [["Práctica", "Práctica", "Sin límite"], ["Kahoot", "Kahoot", "20 s por pregunta"]]),
      h("button", { class: "boton principal" }, "Empezar")));
}

/* ---------- Intento ---------- */

// "repaso" es la lista de preguntas falladas; si no se pasa, se sortean del banco.
function iniciar(config, repaso) {
  let preguntas = mezclar(repaso || preguntasDe(config.semestre, config.materia));
  if (!repaso && config.cantidad !== "Todas") preguntas = preguntas.slice(0, Number(config.cantidad));

  const kahoot = config.modo === "Kahoot";
  const respuestas = []; // { p, elegida (índice original o null), correcta, ms }
  let acumulado = 0;     // tiempo del intento sin contar las pausas
  let inicio = 0;
  let activa = false;    // true mientras la pregunta espera respuesta
  let cuadro = 0, limite = 0, siguiente = 0;

  const progreso = h("span", {});
  const cronometro = h("span", { class: "cronometro" });
  const barraProgreso = h("i", {});
  const barraCuenta = h("i", {});
  const textoCuenta = h("span", {});
  const cuerpo = h("div", {});

  verCabecera(false);
  pantalla(
    h("div", { class: "barra-superior" }, progreso, cronometro),
    h("div", { class: "barra" }, barraProgreso),
    kahoot && h("div", { class: "cuenta" }, h("div", { class: "barra" }, barraCuenta), textoCuenta),
    cuerpo,
    h("div", { class: "terminar" }, h("button", { class: "enlace", onclick: terminar }, "Terminar")));
  mostrar();

  function pintar(ms) {
    cronometro.textContent = reloj(acumulado + ms);
    if (kahoot) {
      const queda = Math.max(0, LIMITE_KAHOOT - ms);
      barraCuenta.style.transform = `scaleX(${queda / LIMITE_KAHOOT})`;
      textoCuenta.textContent = Math.ceil(queda / 1000) + " s";
    }
  }

  function ciclo() {
    if (!activa) return;
    const ms = performance.now() - inicio;
    pintar(kahoot ? Math.min(ms, LIMITE_KAHOOT) : ms);
    cuadro = requestAnimationFrame(ciclo);
  }

  function mostrar() {
    const p = preguntas[respuestas.length];
    const n = respuestas.length + 1;
    progreso.textContent = `${n}/${preguntas.length}`;
    barraProgreso.style.transform = `scaleX(${n / preguntas.length})`;
    const botones = mezclar([0, 1, 2, 3]).map(i =>
      h("button", { class: "respuesta", onclick: () => responder(p, i, botones) }, p.opciones[i]));
    botones.forEach(b => { b.dataset.correcta = b.textContent === p.opciones[p.correcta] ? "1" : ""; });
    cuerpo.replaceChildren(
      h("p", { class: "materia" }, p.materia),
      h("p", { class: "pregunta" }, p.pregunta),
      h("div", { class: "respuestas" }, botones));
    window.scrollTo(0, 0);
    inicio = performance.now();
    activa = true;
    if (kahoot) limite = setTimeout(() => responder(p, null, botones), LIMITE_KAHOOT);
    ciclo();
  }

  function responder(p, elegida, botones) {
    const transcurrido = performance.now() - inicio;
    if (!activa) return;
    activa = false;
    cancelAnimationFrame(cuadro);
    clearTimeout(limite);

    let ms = Math.round(transcurrido);
    if (kahoot && (elegida === null || ms >= LIMITE_KAHOOT)) { elegida = null; ms = LIMITE_KAHOOT; }
    const correcta = elegida === p.correcta;
    respuestas.push({ p, elegida, correcta, ms });
    pintar(ms);
    acumulado += ms;

    botones.forEach(b => {
      b.disabled = true;
      if (b.dataset.correcta) b.classList.add("bien");
      else if (elegida !== null && b.textContent === p.opciones[elegida]) b.classList.add("mal");
    });
    avisar(correcta, ms);
    siguiente = setTimeout(respuestas.length < preguntas.length ? mostrar : terminar, correcta ? PAUSA_BIEN : PAUSA_MAL);
  }

  function terminar() {
    activa = false;
    cancelAnimationFrame(cuadro);
    clearTimeout(limite);
    clearTimeout(siguiente);
    if (respuestas.length) cerrarIntento(config, respuestas, Boolean(repaso));
    else verConfigurar(); // nada respondido: no hay intento que guardar
  }
}

let ocultarToast = 0;
function avisar(correcta, ms) {
  clearTimeout(ocultarToast);
  toast.textContent = `${correcta ? "Correcta" : "Incorrecta"} · ${seg(ms)}`;
  toast.className = correcta ? "bien" : "mal";
  ocultarToast = setTimeout(() => { toast.className = ""; }, PAUSA_MAL);
}

/* ---------- Resumen ---------- */

const puntos = r => r.correcta ? Math.round(1000 * (1 - (r.ms / LIMITE_KAHOOT) / 2)) : 0;

function cerrarIntento(config, respuestas, esRepaso) {
  const yo = perfil();
  const buenas = respuestas.filter(r => r.correcta);
  const falladas = respuestas.filter(r => !r.correcta);
  const total = respuestas.length;
  const promedio = lista => lista.length ? Math.round(suma(lista, r => r.ms) / lista.length) : null;
  const kahoot = config.modo === "Kahoot";

  const data = {
    tipo: "intento",
    intento_id: uuid(),
    fecha_iso: new Date().toISOString(),
    nombre: yo.nombre,
    grupo: yo.grupo,
    semestre_participante: yo.semestre,
    semestre_practicado: config.semestre,
    materia: config.materia,
    modo: config.modo,
    es_repaso: esRepaso,
    total,
    aciertos: buenas.length,
    errores: falladas.length,
    pct: Math.round(buenas.length / total * 1000) / 10,
    prom_ms: promedio(respuestas),
    prom_ms_correctas: promedio(buenas),
    puntaje: kahoot ? suma(respuestas, puntos) : null,
    respuestas: respuestas.map(r => ({ id: r.p.id, materia: r.p.materia, correcta: r.correcta, ms: r.ms }))
  };

  guardarCola([...leerCola(), data]);
  const estado = h("p", { class: "nota", role: "status" }, "Enviando resultado…");
  vaciarCola().then(() => {
    const pendiente = leerCola().some(x => x.intento_id === data.intento_id);
    estado.textContent = pendiente ? "Pendiente de envío" : "Resultado enviado";
  });

  const tiempos = respuestas.map(r => r.ms);
  verCabecera(true);
  pantalla(
    h("h1", {}, "Resumen"),
    h("section", { class: "tarjeta datos" },
      kahoot && dato("Puntaje", data.puntaje),
      dato("Aciertos", data.aciertos),
      dato("Errores", data.errores),
      dato("% de acierto", pct(data.pct)),
      dato("Tiempo promedio", seg(data.prom_ms)),
      dato("Promedio en correctas", seg(data.prom_ms_correctas)),
      dato("Más rápida", seg(Math.min(...tiempos))),
      dato("Más lenta", seg(Math.max(...tiempos)))),
    estado,
    h("div", { class: "botones" },
      falladas.length > 0 && h("button", { class: "boton principal", onclick: () => iniciar(config, falladas.map(r => r.p)) }, "Repasar solo las falladas"),
      h("button", { class: "boton" + (falladas.length ? "" : " principal"), onclick: () => iniciar(config) }, "Otra práctica"),
      h("button", { class: "boton", onclick: verConfigurar }, "Inicio")),
    falladas.length > 0 && h("section", { class: "tarjeta" },
      h("h2", {}, "Preguntas falladas"),
      h("ul", { class: "falladas" }, falladas.map(r => h("li", {},
        h("p", {}, r.p.pregunta),
        h("div", { class: "mal" }, "Elegida: " + (r.elegida === null ? "sin respuesta" : r.p.opciones[r.elegida])),
        h("div", { class: "bien" }, "Correcta: " + r.p.opciones[r.p.correcta]))))));
}

/* ---------- Admin ---------- */

const CLAVE_PIN = "megatlon_pin";
const admin = {
  intentos: [], respuestas: [], textos: new Map(),
  filtros: { grupo: "", persona: "", semestre: "", modo: "" },
  orden: { col: 5, asc: false }
};

// "Ana  Pérez" y "ana perez" cuentan como la misma persona.
const clave = t => limpio(String(t)).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const clavePersona = i => clave(i.nombre) + "|" + clave(i.grupo);

// Las filas llegan como [encabezados, fila, fila, ...]
function aObjetos([columnas, ...filas] = []) {
  return filas.map(f => Object.fromEntries(columnas.map((c, i) => [c, f[i]])));
}

function agrupar(lista, f) {
  const m = new Map();
  for (const x of lista) {
    const k = f(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

function verPin(error) {
  const pin = h("input", { type: "password", id: "pin", required: true, inputMode: "numeric", autocomplete: "off" });
  pantalla(
    h("h1", {}, "Admin"),
    h("form", { class: "tarjeta", onsubmit: e => { e.preventDefault(); cargarAdmin(pin.value); } },
      h("div", { class: "campo" }, h("label", { htmlFor: "pin" }, "PIN"), pin),
      error && h("p", { class: "error", role: "alert" }, error),
      h("button", { class: "boton principal" }, "Entrar")));
  pin.focus();
}

async function cargarAdmin(pin) {
  pantalla(h("p", { class: "nota" }, "Cargando datos…"));
  let r;
  try {
    r = await pedir(`${API_URL}?accion=datos&pin=${encodeURIComponent(pin)}`);
  } catch {
    return verPin("No se pudieron cargar los datos. Revisa la conexión y la API_URL.");
  }
  if (r.error) {
    sessionStorage.removeItem(CLAVE_PIN);
    return verPin(r.error);
  }
  sessionStorage.setItem(CLAVE_PIN, JSON.stringify(pin));
  admin.intentos = aObjetos(r.intentos).sort((a, b) => a.fecha_iso < b.fecha_iso ? 1 : -1);
  admin.respuestas = aObjetos(r.respuestas);
  verAdmin();
}

function filtrados() {
  const f = admin.filtros;
  const intentos = admin.intentos.filter(i =>
    (!f.grupo || clave(i.grupo) === f.grupo) &&
    (!f.persona || clavePersona(i) === f.persona) &&
    (!f.semestre || String(i.semestre_practicado) === f.semestre) &&
    (!f.modo || i.modo === f.modo));
  const ids = new Set(intentos.map(i => i.intento_id));
  return { intentos, respuestas: admin.respuestas.filter(r => ids.has(r.intento_id)) };
}

// Totales ponderados por pregunta, no por intento.
function totales(intentos) {
  const n = suma(intentos, i => i.total);
  return {
    respondidas: n,
    pct: n ? suma(intentos, i => i.aciertos) / n * 100 : null,
    prom: n ? suma(intentos, i => i.prom_ms * i.total) / n : null
  };
}

// Los intentos vienen del más reciente al más antiguo: el primero da los datos vigentes.
function porPersona(intentos) {
  return [...agrupar(intentos, clavePersona).values()].map(lista => {
    const puntajes = lista.filter(i => i.modo === "Kahoot").map(i => i.puntaje);
    return {
      nombre: lista[0].nombre, grupo: lista[0].grupo, semestre: lista[0].semestre_participante,
      intentos: lista.length, ...totales(lista),
      puntaje: puntajes.length ? Math.max(...puntajes) : null, lista
    };
  });
}

function tabla(columnas, filas, clase) {
  if (!filas.length) return h("p", { class: "nota" }, "Sin datos.");
  return h("div", { class: "tabla" }, h("table", { class: clase },
    h("thead", {}, h("tr", {}, columnas.map(c => c instanceof Node ? c : h("th", { class: c.num && "num" }, c.t)))),
    h("tbody", {}, filas.map(f => h("tr", {}, f.map((v, i) =>
      v instanceof Node ? v : h("td", { class: columnas[i].num && "num" }, String(v))))))));
}

const seccion = (titulo, ...hijos) => h("section", { class: "tarjeta" }, h("h2", {}, titulo), ...hijos);

function rankingPersonas(personas) {
  const cols = [
    { t: "Nombre", k: "nombre" }, { t: "Grupo", k: "grupo" }, { t: "Semestre", k: "semestre", num: true },
    { t: "Intentos", k: "intentos", num: true }, { t: "Respondidas", k: "respondidas", num: true },
    { t: "% acierto", k: "pct", num: true, f: pct }, { t: "Promedio", k: "prom", num: true, f: seg },
    { t: "Mejor Kahoot", k: "puntaje", num: true, f: v => v === null ? "–" : v }
  ];
  const caja = h("div", {});
  const pintar = () => {
    const { col, asc } = admin.orden;
    const c = cols[col];
    const filas = personas.slice().sort((a, b) => {
      const x = a[c.k], y = b[c.k];
      if (x === null || y === null) return (x === null) - (y === null); // vacíos siempre al final
      return (c.num ? x - y : String(x).localeCompare(String(y), "es")) * (asc ? 1 : -1);
    });
    const encabezados = cols.map((x, i) => {
      const th = h("th", { class: x.num && "num" }, h("button", {
        onclick: () => { admin.orden = { col: i, asc: i === col ? !asc : !x.num }; pintar(); }
      }, x.t + (i === col ? (asc ? " ↑" : " ↓") : "")));
      if (i === col) th.setAttribute("aria-sort", asc ? "ascending" : "descending");
      th.num = x.num;
      return th;
    });
    const anterior = caja.querySelector(".tabla");
    const x = anterior ? anterior.scrollLeft : 0;
    caja.replaceChildren(tabla(encabezados, filas.map(p => cols.map(q => q.f ? q.f(p[q.k]) : p[q.k]))));
    if (x) caja.querySelector(".tabla").scrollLeft = x;
  };
  pintar();
  return caja;
}

function cobertura(personas) {
  const semestres = [1, 2, 3, 4, 5, 6, 7, 8];
  const filas = personas.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, "es")).map(p => [
    p.nombre,
    ...semestres.map(s => {
      const v = totales(p.lista.filter(i => Number(i.semestre_practicado) === s)).pct;
      if (v === null) return "";
      return h("td", { class: v < 60 ? "bajo" : v <= 85 ? "medio" : "alto" }, pct(v));
    })
  ]);
  return tabla([{ t: "Integrante" }, ...semestres.map(s => ({ t: String(s) }))], filas, "cobertura");
}

function masFalladas(respuestas) {
  const filas = [...agrupar(respuestas, r => r.pregunta_id).entries()]
    .map(([id, l]) => ({ id, materia: l[0].materia, veces: l.length, fallos: l.filter(r => !r.correcta).length }))
    .filter(q => q.fallos)
    .sort((a, b) => b.fallos - a.fallos || b.fallos / b.veces - a.fallos / a.veces)
    .slice(0, 20)
    .map(q => [h("td", { class: "larga" }, admin.textos.get(q.id) || q.id), q.materia, q.veces, pct(q.fallos / q.veces * 100)]);
  return tabla([{ t: "Pregunta" }, { t: "Materia" }, { t: "Respondida", num: true }, { t: "% error", num: true }], filas);
}

function fechaLocal(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

function verAdmin() {
  const f = admin.filtros;
  const unicos = (lista, fClave, fTexto) =>
    [...agrupar(lista, fClave).entries()].map(([k, l]) => [k, fTexto(l[0])]).sort((a, b) => a[1].localeCompare(b[1], "es"));
  const grupos = unicos(admin.intentos, i => clave(i.grupo), i => String(i.grupo));
  const personas = unicos(admin.intentos.filter(i => !f.grupo || clave(i.grupo) === f.grupo), clavePersona, i => `${i.nombre} · ${i.grupo}`);
  if (!personas.some(([k]) => k === f.persona)) f.persona = "";

  const filtro = (id, titulo, opciones) => h("div", {}, h("label", { htmlFor: "f-" + id }, titulo),
    selector("f-" + id, [["", "Todos"], ...opciones], f[id], v => {
      f[id] = v;
      const y = window.scrollY;
      verAdmin();
      window.scrollTo(0, y);
      document.getElementById("f-" + id).focus({ preventScroll: true });
    }));

  const datos = filtrados();
  const { intentos, respuestas } = datos;
  const gente = porPersona(intentos);
  const t = totales(intentos);
  const aviso = h("p", { class: "error", role: "alert", hidden: true });

  const bajar = async e => {
    const b = e.currentTarget;
    b.disabled = true;
    aviso.hidden = true;
    try {
      await descargarExcel(datos, gente);
    } catch {
      aviso.textContent = "No se pudo generar el Excel. Revisa la conexión e intenta de nuevo.";
      aviso.hidden = false;
    }
    b.disabled = false;
  };

  const filasGrupo = [...agrupar(intentos, i => clave(i.grupo)).values()]
    .map(l => ({ grupo: l[0].grupo, integrantes: new Set(l.map(clavePersona)).size, ...totales(l) }))
    .sort((a, b) => b.pct - a.pct)
    .map(g => [g.grupo, g.integrantes, pct(g.pct), seg(g.prom)]);

  pantalla(
    h("div", { class: "titulo-admin" }, h("h1", {}, "Resultados"),
      h("div", {},
        h("button", { class: "boton", onclick: () => cargarAdmin(leer(sessionStorage, CLAVE_PIN, "")) }, "Actualizar"),
        h("button", { class: "boton principal", onclick: bajar }, "Descargar Excel"))),
    aviso,
    h("section", { class: "tarjeta filtros" },
      filtro("grupo", "Grupo", grupos),
      filtro("persona", "Persona", personas),
      filtro("semestre", "Semestre practicado", [1, 2, 3, 4, 5, 6, 7, 8].map(s => [s, "Semestre " + s])),
      filtro("modo", "Modo", [["Práctica", "Práctica"], ["Kahoot", "Kahoot"]])),
    h("section", { class: "tarjeta datos" },
      dato("Participantes", gente.length),
      dato("Intentos", intentos.length),
      dato("% de acierto", pct(t.pct)),
      dato("Tiempo promedio", seg(t.prom))),
    seccion("Ranking por persona", rankingPersonas(gente)),
    seccion("Ranking por grupo", tabla(
      [{ t: "Grupo" }, { t: "Integrantes", num: true }, { t: "% acierto", num: true }, { t: "Promedio", num: true }], filasGrupo)),
    seccion("Cobertura por semestre", cobertura(gente)),
    seccion("Preguntas más falladas", masFalladas(respuestas)),
    seccion("Intentos", tabla(
      [{ t: "Fecha" }, { t: "Nombre" }, { t: "Grupo" }, { t: "Semestre", num: true }, { t: "Materia" }, { t: "Modo" },
        { t: "Repaso" }, { t: "Aciertos", num: true }, { t: "% acierto", num: true }, { t: "Promedio", num: true }, { t: "Puntaje", num: true }],
      intentos.map(i => [fechaLocal(i.fecha_iso), i.nombre, i.grupo, i.semestre_practicado, i.materia, i.modo,
        i.es_repaso ? "Sí" : "No", `${i.aciertos}/${i.total}`, pct(i.pct), seg(i.prom_ms), i.modo === "Kahoot" ? i.puntaje : "–"]))));
}

/* ---------- Excel ---------- */

function cargarSheetJS() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((ok, mal) => {
    const s = h("script", { src: URL_SHEETJS, onload: ok, onerror: () => { s.remove(); mal(new Error("SheetJS")); } });
    document.head.append(s);
  });
}

async function descargarExcel({ intentos, respuestas }, personas) {
  await cargarSheetJS();
  const siNo = v => v ? "Sí" : "No";
  const num = v => v === "" || v === null ? null : v;
  const red = (v, d) => v === null ? null : Number(v.toFixed(d));
  const hojas = {
    "Intentos": [
      ["ID intento", "Fecha", "Nombre", "Grupo", "Semestre que cubre", "Semestre practicado", "Materia", "Modo", "Repaso",
        "Total", "Aciertos", "Errores", "% acierto", "Promedio (ms)", "Promedio correctas (ms)", "Puntaje"],
      ...intentos.map(i => [i.intento_id, fechaLocal(i.fecha_iso), i.nombre, i.grupo, i.semestre_participante, i.semestre_practicado,
        i.materia, i.modo, siNo(i.es_repaso), i.total, i.aciertos, i.errores, i.pct, i.prom_ms, num(i.prom_ms_correctas), num(i.puntaje)])
    ],
    "Respuestas": [
      ["ID intento", "Fecha", "Nombre", "Grupo", "ID pregunta", "Materia", "Correcta", "Tiempo (ms)"],
      ...respuestas.map(r => [r.intento_id, fechaLocal(r.fecha), r.nombre, r.grupo, r.pregunta_id, r.materia, siNo(r.correcta), r.ms])
    ],
    "Resumen por persona": [
      ["Nombre", "Grupo", "Semestre que cubre", "Intentos", "Preguntas respondidas", "% acierto", "Promedio (ms)", "Mejor puntaje Kahoot"],
      ...personas.slice().sort((a, b) => b.pct - a.pct).map(p =>
        [p.nombre, p.grupo, p.semestre, p.intentos, p.respondidas, red(p.pct, 1), red(p.prom, 0), p.puntaje])
    ]
  };
  const libro = XLSX.utils.book_new();
  for (const [nombre, filas] of Object.entries(hojas)) {
    const hoja = XLSX.utils.aoa_to_sheet(filas);
    hoja["!cols"] = filas[0].map(t => ({ wch: Math.max(14, t.length + 2) }));
    XLSX.utils.book_append_sheet(libro, hoja, nombre);
  }
  XLSX.writeFile(libro, `Megatlon_resultados_${fechaLocal(new Date()).slice(0, 10)}.xlsx`);
}

/* ---------- Arranque ---------- */

async function arrancar() {
  const esAdmin = new URLSearchParams(location.search).has("admin");
  document.body.classList.toggle("admin", esAdmin);
  if (!esAdmin) vaciarCola();
  try {
    banco = await pedir("banco_megatlon.json");
  } catch {
    return pantalla(
      h("p", {}, "No se pudieron cargar las preguntas."),
      h("button", { class: "boton principal", onclick: arrancar }, "Reintentar"));
  }
  if (esAdmin) {
    for (const s of banco) for (const m of s.materias) for (const p of m.preguntas) admin.textos.set(p.id, p.pregunta);
    const pin = leer(sessionStorage, CLAVE_PIN, "");
    if (pin) cargarAdmin(pin); else verPin();
  } else if (perfil()) verConfigurar();
  else verRegistro();
}

arrancar();
