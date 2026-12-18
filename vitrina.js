// Página pública de la tienda de ropa.
// Los clientes solo ven las prendas marcadas como visibles.
// Para editar hay que entrar con correo y contraseña; las reglas de Firebase
// solo dejan escribir a la cuenta administradora.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, collection, query, where, orderBy, limit, onSnapshot, doc, getDoc, getDocs, documentId, setDoc, addDoc, updateDoc, deleteDoc, serverTimestamp, increment } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

const CONFIG = {
  apiKey: 'AIzaSyDX6UJzFL8zkvH5HcsID0NBr3nddascWFU',
  authDomain: 'ventas-de-ropa-3c2d1.firebaseapp.com',
  projectId: 'ventas-de-ropa-3c2d1',
  storageBucket: 'ventas-de-ropa-3c2d1.firebasestorage.app',
  messagingSenderId: '921955574442',
  appId: '1:921955574442:web:e751782cc34987f8e066d3'
};
const CATEGORIAS = ['Remeras', 'Buzos', 'Camperas', 'Pantalones', 'Vestidos', 'Ropa interior', 'Accesorios', 'Otros'];
const FOTO_OK = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const FOTO_MAX = 300000;
const MINI_MAX = 60000;

// Nombre propio para que la sesión de esta página no se mezcle con la de la app /tienda
const app = initializeApp(CONFIG, 'vitrina');
const db = getFirestore(app);
const auth = getAuth(app);

const $ = (s) => document.querySelector(s);
const S = { cfg: {}, prendas: [], cargado: false, admin: null, filtro: 'Todas', unsub: null, unsubReg: null, pedido: null };

// ---------- utilidades ----------
function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of hijos.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
function svg(d, extra) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true');
  for (const x of [].concat(d)) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', x); s.append(p); }
  if (extra) s.append(extra);
  return s;
}
const PERCHA = () => svg('M12 7a2 2 0 1 1 2-2M12 7v2l9 6.5a1 1 0 0 1-.6 1.8H3.6a1 1 0 0 1-.6-1.8L12 9');
const ICO_WA = () => svg('M20.5 11.6a8.5 8.5 0 0 1-12.6 7.5L3.5 20.5l1.4-4.3A8.5 8.5 0 1 1 20.5 11.6z');

const plata = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-UY');
const limpiar = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const fotoValida = (f) => typeof f === 'string' && f.length < FOTO_MAX && FOTO_OK.test(f);
// Foto chiquita para la lista (las prendas viejas todavía tienen la foto grande adentro)
const miniDe = (p) => (fotoValida(p.mini) ? p.mini : (fotoValida(p.foto) ? p.foto : ''));
let avisoT;
function aviso(txt) {
  const a = $('#aviso'); a.textContent = txt; a.hidden = false;
  clearTimeout(avisoT); avisoT = setTimeout(() => { a.hidden = true; }, 3500);
}
// Saca el usuario de Instagram, aunque peguen el link completo
function igUsuario(v) {
  let t = String(v ?? '').trim();
  const m = t.match(/instagram\.com\/+([A-Za-z0-9._]+)/i);
  if (m) t = m[1];
  t = t.replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, '');
  t = t.replace(/^(https?)?(www)?\.?instagram\.com/i, '');
  return t.slice(0, 30);
}
function waNumero() {
  let n = String(S.cfg.whatsapp || '').replace(/\D/g, '');
  if (!n) return '';
  if (n.startsWith('598')) return n;
  if (n.startsWith('0')) n = n.slice(1);
  return '598' + n;
}
// 099732248 -> 099 732 248
function waLindo() {
  const n = String(S.cfg.whatsapp || '').replace(/\D/g, '');
  return n.length === 9 && n.startsWith('09') ? n.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3') : limpiar(S.cfg.whatsapp, 20);
}
function waLink(texto) {
  const n = waNumero();
  return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(texto) : '';
}
function ponerLink(a, url) {
  if (url) { a.href = url; a.removeAttribute('aria-disabled'); a.removeAttribute('tabindex'); }
  else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); a.setAttribute('tabindex', '-1'); }
}
const msjPrenda = (p) => `Hola! Me interesa "${limpiar(p.nombre, 80)}" (${plata(p.precio)}). ¿Lo tenés en mi talle?`;
function errorTexto(e) {
  const c = String(e && e.code || '');
  if (c.includes('permission-denied')) return 'Esta cuenta no tiene permiso para cambiar la tienda.';
  if (c.includes('too-many-requests')) return 'Demasiados intentos. Esperá unos minutos y probá de nuevo.';
  if (c.includes('network') || c.includes('unavailable')) return 'Sin conexión. Revisá internet y probá de nuevo.';
  if (c.startsWith('auth/')) return 'Correo o contraseña incorrectos.';
  return 'No se pudo guardar. Probá de nuevo.';
}

// ---------- datos de la tienda ----------
onSnapshot(doc(db, 'vitrina', 'config'), (snap) => {
  S.cfg = snap.exists() ? snap.data() : {};
  pintarDatos();
}, () => pintarDatos());

const NOMBRE_TIENDA = 'Moda Total';
const nombreTienda = () => { const n = limpiar(S.cfg.nombre, 60); return n && n !== 'Mi Tienda' ? n : NOMBRE_TIENDA; };
// El nombre grande de la portada: primera palabra arriba, el resto abajo, letra por letra para la animación
let heroNombreActual = '';
function pintarNombreHero(nombre) {
  if (nombre === heroNombreActual) return;
  heroNombreActual = nombre;
  const palabras = nombre.split(' ');
  const lineas = palabras.length > 1 ? [palabras[0], palabras.slice(1).join(' ')] : [nombre];
  let i = 0;
  const h1 = $('#heroNombre');
  h1.setAttribute('aria-label', nombre);
  h1.replaceChildren(...lineas.map((l) => h('span', { class: 'linea', 'aria-hidden': 'true' },
    ...[...l].map((c) => { const sp = h('span', { class: 'letra' }, c === ' ' ? '\u00a0' : c); sp.style.setProperty('--i', i++); return sp; })
  )));
}

function pintarDatos() {
  const nombre = nombreTienda();
  pintarNombreHero(nombre);
  document.title = nombre + ' · Tienda de ropa';
  for (const id of ['#marca', '#pieNombre', '#pieNombre2']) $(id).textContent = nombre;
  const wa = waLink('Hola! Quiero hacer una consulta.');
  ponerLink($('#waHeader'), wa);
  ponerLink($('#globoWa'), wa);
  $('#waHeader').setAttribute('aria-label', 'Escribinos por WhatsApp');
  ponerLink($('#pieWa'), wa);
  $('#pieWa').textContent = S.cfg.whatsapp ? 'WhatsApp · ' + waLindo() : 'WhatsApp';
  const ig = igUsuario(S.cfg.instagram);
  if (ig) { $('#pieIg').href = 'https://www.instagram.com/' + ig + '/'; $('#pieIg').textContent = 'Instagram · @' + ig; }
  $('#pieIgLi').hidden = !ig;
  const zona = limpiar(S.cfg.zona, 120);
  $('#zonaTxt').textContent = zona || 'Te respondemos por WhatsApp y acordamos juntos cómo pagás y dónde te la entregamos.';
  pintarPrendas();
}

// ---------- movimiento ----------
// Las etiquetas caen hamacándose cuando aparecen en pantalla (una sola vez cada prenda).
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window);
const vistas = new Set();
const obsCae = quieto ? null : new IntersectionObserver((es) => {
  let n = 0;
  for (const e of es) {
    if (!e.isIntersecting) continue;
    const el = e.target;
    el.style.setProperty('--i', n++);
    el.classList.add('cae');
    el.addEventListener('animationend', () => el.classList.remove('nueva', 'cae'), { once: true });
    obsCae.unobserve(el);
  }
}, { rootMargin: '0px 0px -6% 0px' });
function animarTarjetas(grilla, claves) {
  if (quieto) return;
  [...grilla.children].forEach((el, i) => {
    const k = claves[i];
    if (k == null || vistas.has(k)) return;
    vistas.add(k);
    el.classList.add('nueva');
    obsCae.observe(el);
  });
}
// Títulos y pasos suben suavemente al llegar a ellos
const obsSube = quieto ? null : new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) { e.target.classList.remove('oculto'); obsSube.unobserve(e.target); }
}, { rootMargin: '0px 0px -8% 0px' });
if (!quieto) {
  document.querySelectorAll('.seccion h2, .pasos li, .pie-in > *').forEach((el) => {
    const enGrupo = el.matches('.pasos li, .pie-in > *');
    el.style.setProperty('--i', enGrupo ? [...el.parentElement.children].indexOf(el) : 0);
    el.classList.add('aparece', 'oculto');
    obsSube.observe(el);
  });
}
// ---------- categorías y perchero ----------
// Categorías que tienen al menos una prenda: las de siempre en su orden, después las nuevas y "Otros" al final
function categoriasConPrendas() {
  const hay = [...new Set(S.prendas.map((p) => limpiar(p.categoria, 30)).filter(Boolean))];
  const base = CATEGORIAS.filter((c) => c !== 'Otros' && hay.includes(c));
  const nuevas = hay.filter((c) => !CATEGORIAS.includes(c)).sort((x, y) => x.localeCompare(y, 'es'));
  return [...base, ...nuevas, ...(hay.includes('Otros') ? ['Otros'] : [])];
}
const FORMAS = {
  rem: 'M30 22l16-8h28l16 8 14 20-16 9-6-7v62H38V44l-6 7-16-9z',
  buzo: 'M44 14h32l12 8 14 46-14 4-6-24v72H38V48l-6 24-14-4 14-46z',
  vest: 'M46 14h28l-2 18 12 6 18 82H18l18-82 12-6z',
  pant: 'M38 14h44l6 108H66L60 52l-6 70H32z',
  camp: 'M44 14h32l14 10 12 50-14 4-4-20v64H36V58l-4 20-14-4 12-50zM60 18v100',
  box: 'M28 16h64v14H28zM28 30h64l6 46H66l-6-20-6 20H22z',
  short: 'M32 16h56l8 66H66l-6-36-6 36H24z',
  pollera: 'M42 16h36v12l18 72H24l18-72z',
  gorro: 'M30 92c0-30 14-52 30-52s30 22 30 52zM26 92h68v14H26zM60 26a7 7 0 1 1 0 14a7 7 0 1 1 0-14',
  doblada: 'M28 20h64v80H28zM48 20l12 14 12-14'
};
const COLOR_FIJO = { Remeras: '#FF6B4A', Vestidos: '#E4FF3A', Pantalones: '#FFFFFF', Buzos: '#F15BB5', Camperas: '#2EC4B6', 'Ropa interior': '#9B5DE5', Accesorios: '#00BBF9', Otros: '#FFB703' };
const COLORES_EXTRA = ['#FFB703', '#00BBF9', '#FF6B4A', '#2EC4B6', '#F15BB5', '#E4FF3A', '#9B5DE5', '#FFFFFF'];
// Elige el dibujo según el nombre de la categoría (sirve también para categorías nuevas)
function formaDe(cat) {
  const c = cat.toLowerCase();
  if (/interior|b[oó]xer|bombacha|corpi|sost[eé]n|lencer|media/.test(c)) return ['box', 0.84];
  if (/short|bermuda/.test(c)) return ['short', 0.84];
  if (/pollera|falda/.test(c)) return ['pollera', 0.9];
  if (/campera|abrigo|chaqueta|tapado|parka/.test(c)) return ['camp', 0.8];
  if (/buzo|saco|sweater|su[eé]ter|canguro|polar/.test(c)) return ['buzo', 0.86];
  if (/remera|musculosa|camis|blusa|top|polo/.test(c)) return ['rem', 1];
  if (/vestido|enterito/.test(c)) return ['vest', 1];
  if (/pantal|jean|calza|jogg|babucha/.test(c)) return ['pant', 1];
  if (/accesorio|gorr|cartera|bolso|bufanda|cintur/.test(c)) return ['gorro', 0.8];
  return ['doblada', 0.84];
}
const SVGNS = 'http://www.w3.org/2000/svg';
function prendaColgada(cat, i) {
  const [forma, escala] = formaDe(cat);
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('viewBox', '0 0 120 176'); s.setAttribute('aria-hidden', 'true');
  const gancho = document.createElementNS(SVGNS, 'path');
  gancho.setAttribute('class', 'gancho'); gancho.setAttribute('d', 'M54 14a6 6 0 1 1 6 6v10M24 50l36-20 36 20');
  const g = document.createElementNS(SVGNS, 'g'); g.setAttribute('transform', 'translate(0 36)');
  const ropa = document.createElementNS(SVGNS, 'path');
  ropa.setAttribute('d', FORMAS[forma]);
  ropa.setAttribute('fill', COLOR_FIJO[cat] || COLORES_EXTRA[i % COLORES_EXTRA.length]);
  g.append(ropa); s.append(gancho, g);
  const nom = h('span', { class: 'colg-nom' + (cat.length > 10 ? ' colg-nom-2' : '') }, cat);
  const b = h('button', { type: 'button', class: 'colg', 'data-cat': cat, 'aria-pressed': 'false' }, h('span', { class: 'mece' }, s, nom));
  b.style.setProperty('--e', escala);
  engancharColg(b);
  return b;
}
let perchaFirma = null;
function armarPercha() {
  const cont = document.querySelector('.percha');
  if (!cont) return;
  const cats = categoriasConPrendas();
  const firma = cats.join('|');
  if (firma !== perchaFirma) {
    perchaFirma = firma;
    cont.querySelectorAll('.colg').forEach((c) => c.remove());
    const n = cats.length;
    // Ancho de cada prenda según cuántas haya, y repartidas a lo largo del caño
    const w = Math.min(26, 135 / Math.max(n, 1));
    const paso = n > 1 ? (100 - w) / (n - 1) : 0;
    cats.forEach((cat, i) => {
      const b = prendaColgada(cat, i);
      b.style.setProperty('--d', i);
      b.style.width = w + '%';
      b.style.left = (n > 1 ? i * paso : (100 - w) / 2) + '%';
      cont.append(b);
    });
    cont.hidden = !n;
  }
  marcarPercha();
}
// Tocar o pasar el mouse por una prenda del perchero la vuelve a hamacar, y filtra esa categoría
function engancharColg(c) {
  const m = c.querySelector('.mece');
  let anim = null;
  const empujar = (dir) => {
    if (quieto || !m.animate) return;
    if (anim) anim.cancel();
    const a = 11 * dir;
    anim = m.animate([
      { transform: 'rotate(0deg)' }, { transform: `rotate(${a}deg)` }, { transform: `rotate(${-a * 0.6}deg)` },
      { transform: `rotate(${a * 0.3}deg)` }, { transform: 'rotate(0deg)' }
    ], { duration: 1200, easing: 'cubic-bezier(.23,1,.32,1)' });
  };
  c.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') empujar(e.movementX < 0 ? -1 : 1); });
  c.addEventListener('pointerdown', () => empujar(Math.random() < 0.5 ? -1 : 1));
  c.addEventListener('click', () => {
    const cat = c.dataset.cat;
    if (S.filtro === cat) { S.filtro = 'Todas'; pintarPrendas(); return; }
    S.filtro = cat;
    pintarPrendas();
    const f = $('#filtros'), ch = f.querySelector('.chip[aria-pressed="true"]');
    if (ch) f.scrollLeft = ch.offsetLeft - f.offsetLeft - (f.clientWidth - ch.clientWidth) / 2;
    document.getElementById('productos').scrollIntoView({ behavior: quieto ? 'auto' : 'smooth', block: 'start' });
  });
}
function marcarPercha() {
  let alguna = false;
  document.querySelectorAll('.percha .colg').forEach((c) => {
    const si = c.dataset.cat === S.filtro;
    alguna = alguna || si;
    c.setAttribute('aria-pressed', String(si));
  });
  document.querySelector('.percha')?.classList.toggle('filtrando', alguna);
}

// ---------- prendas ----------
function escuchar() {
  if (S.unsub) S.unsub();
  const col = collection(db, 'vitrina_prendas');
  const q = S.admin ? col : query(col, where('visible', '==', true));
  S.unsub = onSnapshot(q, (snap) => {
    S.prendas = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.orden || 0) - (a.orden || 0));
    if (S.admin) pasarFotosViejas();
    S.cargado = true;
    pintarPrendas();
  }, (e) => {
    console.error(e);
    S.prendas = []; S.cargado = true;
    $('#grilla').replaceChildren();
    $('#cuenta').textContent = '';
    $('#estado').hidden = false;
    $('#estado').textContent = 'No se pudieron cargar las prendas. Probá de nuevo en un rato.';
  });
}

function pintarFiltros() {
  const cats = ['Todas', ...categoriasConPrendas()];
  if (!cats.includes(S.filtro)) S.filtro = 'Todas';
  $('#filtros').replaceChildren(...(cats.length > 2 ? cats.map((c) =>
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(c === S.filtro), onclick: () => { S.filtro = c; pintarPrendas(); } }, c)
  ) : []));
}

function fotoDe(p, alt) {
  const src = miniDe(p);
  return src ? h('img', { src, alt, loading: 'lazy', decoding: 'async' }) : h('div', { class: 'sinfoto' }, PERCHA());
}

function tarjeta(p) {
  const nombre = limpiar(p.nombre, 80) || 'Prenda';
  const talles = limpiar(p.talles, 80);
  const colores = limpiar(p.colores, 80);
  const link = waLink(msjPrenda(p));
  const pedir = h('a', { class: 'pedir', target: '_blank', rel: 'noopener noreferrer', onclick: (e) => { if (!link) return; e.preventDefault(); abrirPedido(p); } }, ICO_WA(), link ? 'Pedir por WhatsApp' : 'Sin WhatsApp');
  ponerLink(pedir, link);
  const img = h('button', { type: 'button', class: 'card-img', 'aria-label': 'Ver ' + nombre, onclick: () => verPrenda(p) },
    fotoDe(p, nombre),
    S.admin && !p.visible ? h('span', { class: 'oculta-tag' }, 'Oculta') : null
  );
  const info = h('div', { class: 'card-info' },
    h('p', { class: 'cat' }, limpiar(p.categoria, 30)),
    h('h3', {}, nombre),
    talles ? h('p', { class: 'talles' }, 'Talles ' + talles) : null,
    colores ? h('p', { class: 'talles' }, 'Colores: ' + colores) : null,
    h('p', { class: 'precio' }, plata(p.precio)),
    pedir
  );
  if (S.admin) {
    info.append(h('div', { class: 'card-admin' },
      h('button', { type: 'button', onclick: () => abrirPrenda(p) }, 'Editar'),
      h('button', { type: 'button', onclick: (e) => cambiarVisible(p, e.currentTarget) }, p.visible ? 'Ocultar' : 'Mostrar'),
      h('button', { type: 'button', class: 'borrar', onclick: () => borrar(p) }, 'Borrar')
    ));
  }
  return h('article', { class: 'card' + (p.visible ? '' : ' oculta') }, img, info);
}

function pintarPrendas() {
  if (!S.cargado) return;
  pintarFiltros();
  const lista = S.prendas.filter((p) => S.filtro === 'Todas' || p.categoria === S.filtro);
  $('#grilla').replaceChildren(...lista.map(tarjeta));
  animarTarjetas($('#grilla'), lista.map((p) => p.id));
  armarPercha();
  const total = S.prendas.length;
  const ocultas = S.admin ? S.prendas.filter((p) => !p.visible).length : 0;
  $('#cuenta').textContent = total ? `${total} ${total === 1 ? 'prenda' : 'prendas'}` + (ocultas ? ` · ${ocultas} ${ocultas === 1 ? 'oculta' : 'ocultas'}` : '') : '';
  const est = $('#estado');
  est.hidden = !!lista.length;
  est.textContent = lista.length ? '' : (S.admin ? 'Todavía no hay prendas. Tocá "+ Agregar prenda".' : 'Muy pronto vas a ver la ropa acá.');
}

// ---------- ver una prenda en grande ----------
function verPrenda(p) {
  const nombre = limpiar(p.nombre, 80) || 'Prenda';
  const chica = miniDe(p);
  $('#verFoto').replaceChildren(chica ? h('img', { src: chica, alt: nombre }) : PERCHA());
  S.viendo = p.id;
  if (chica && !fotoValida(p.foto)) {
    getDoc(doc(db, 'vitrina_fotos', p.id)).then((snap) => {
      const grande = snap.exists() ? snap.data().foto : '';
      const img = $('#verFoto img');
      if (S.viendo === p.id && img && fotoValida(grande)) img.src = grande;
    }).catch((err) => console.error(err));
  }
  $('#verCat').textContent = limpiar(p.categoria, 30);
  $('#verNombre').textContent = nombre;
  $('#verPrecio').textContent = plata(p.precio);
  const talles = limpiar(p.talles, 80);
  $('#verTalles').textContent = talles ? 'Talles ' + talles : '';
  $('#verTalles').hidden = !talles;
  const colores = limpiar(p.colores, 80);
  $('#verColores').textContent = colores ? 'Colores: ' + colores : '';
  $('#verColores').hidden = !colores;
  const a = $('#verWa');
  const link = waLink(msjPrenda(p));
  a.replaceChildren(ICO_WA(), link ? 'Pedir por WhatsApp' : 'WhatsApp sin configurar');
  ponerLink(a, link);
  a.onclick = (e) => { if (!link) return; e.preventDefault(); $('#dlgVer').close(); abrirPedido(p); };
  $('#dlgVer').showModal();
}
$('#dlgVer').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$('#dlgVer').addEventListener('close', () => { S.viendo = null; });

// ---------- pedido: la clienta deja su nombre antes de ir a WhatsApp ----------
const NOMBRE_KEY = 'vitrina_nombre';
function abrirPedido(p) {
  S.pedido = p;
  $('#pedidoPrenda').textContent = (limpiar(p.nombre, 80) || 'Prenda') + ' · ' + plata(p.precio);
  let guardado = '';
  try { guardado = localStorage.getItem(NOMBRE_KEY) || ''; } catch { /* sin memoria del navegador */ }
  $('#pedNombre').value = limpiar(guardado, 60);
  $('#pedTalle').value = '';
  $('#pedColor').value = '';
  const primerColor = limpiar(p.colores, 80).split(/[,/y]\s*/)[0];
  $('#pedColor').placeholder = 'Ej: ' + (primerColor || 'Negro');
  $('#pedidoErr').textContent = '';
  $('#dlgPedido').showModal();
  if (!$('#pedNombre').value) $('#pedNombre').focus();
}
$('#fPedido').addEventListener('submit', (e) => {
  e.preventDefault();
  const p = S.pedido;
  if (!p) return;
  const nombre = limpiar($('#pedNombre').value, 60);
  const talle = limpiar($('#pedTalle').value, 20);
  const color = limpiar($('#pedColor').value, 30);
  // Nombre y apellido: al menos dos palabras
  if (nombre.split(' ').filter((x) => x.length >= 2).length < 2) {
    $('#pedidoErr').textContent = 'Escribí tu nombre y tu apellido para seguir.';
    $('#pedNombre').focus();
    return;
  }
  try { localStorage.setItem(NOMBRE_KEY, nombre); } catch { /* sin memoria del navegador */ }
  const prenda = limpiar(p.nombre, 80) || 'Prenda';
  const precio = Math.round(Number(p.precio) || 0);
  const msj = `Hola! Soy ${nombre}. Me interesa "${prenda}" (${plata(precio)})` + (talle ? ` en talle ${talle}` : '') + (color ? `, color ${color}` : '') + '. ¿Lo tenés?';
  const url = waLink(msj);
  // Se anota en el registro (si no hay internet, se sube solo después)
  addDoc(collection(db, 'vitrina_pedidos'), {
    nombre, prenda, prendaId: String(p.id || '').slice(0, 40), talle, color, precio, creado: serverTimestamp()
  }).catch((err) => console.error(err));
  avisarPorCorreo({ nombre, prenda, talle, color, precio });
  $('#dlgPedido').close();
  if (!url) return;
  const w = window.open(url, '_blank');
  if (w) { try { w.opener = null; } catch { /* nada */ } } else location.href = url;
});

// Aviso por correo a la dueña (lo manda un programita en su cuenta de Google)
const AVISOS_URL = 'https://script.google.com/macros/s/AKfycbxyIqutLZGZdyc-EjE3k1GmZ_OxpSRRD0xOW2J74DfY4Gs9w3SOll7vyBigfvWF3DgO6A/exec';
function avisarPorCorreo(datos) {
  if (!AVISOS_URL.startsWith('https://')) return;
  const cuerpo = JSON.stringify(datos);
  try {
    // sendBeacon sigue aunque la página se vaya a WhatsApp
    if (navigator.sendBeacon && navigator.sendBeacon(AVISOS_URL, new Blob([cuerpo], { type: 'text/plain' }))) return;
  } catch { /* probamos con fetch */ }
  fetch(AVISOS_URL, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: cuerpo }).catch(() => {});
}

// ---------- registro de compras (solo cuentas administradoras) ----------
function escucharRegistro() {
  if (S.unsubReg) { S.unsubReg(); S.unsubReg = null; }
  if (!S.admin) { $('#regLista').replaceChildren(); $('#comprasCuenta').hidden = true; if ($('#dlgCompras').open) $('#dlgCompras').close(); return; }
  const q = query(collection(db, 'vitrina_pedidos'), orderBy('creado', 'desc'), limit(300));
  S.unsubReg = onSnapshot(q, (snap) => {
    pintarRegistro(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })));
  }, (err) => {
    console.error(err);
    $('#regLista').replaceChildren();
    $('#regVacio').hidden = false;
    $('#regVacio').textContent = 'No se pudo cargar el registro. Probá de nuevo en un rato.';
  });
}
function diaTexto(f) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const d = new Date(f); d.setHours(0, 0, 0, 0);
  const dif = Math.round((hoy - d) / 86400000);
  if (dif === 0) return 'Hoy';
  if (dif === 1) return 'Ayer';
  const t = f.toLocaleDateString('es-UY', { weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function pintarRegistro(lista) {
  const ahora = new Date();
  const delMes = lista.filter((r) => { const f = r.creado?.toDate?.(); return f && f.getMonth() === ahora.getMonth() && f.getFullYear() === ahora.getFullYear(); });
  const totalMes = delMes.reduce((s, r) => s + (Number(r.precio) || 0), 0);
  $('#regResumen').textContent = delMes.length ? `Este mes: ${delMes.length} ${delMes.length === 1 ? 'compra' : 'compras'} · ${plata(totalMes)}` : '';
  $('#comprasCuenta').textContent = lista.length > 99 ? '99+' : String(lista.length);
  $('#comprasCuenta').hidden = !lista.length;
  $('#regVacio').hidden = !!lista.length;
  $('#regVacio').textContent = 'Todavía no hay compras anotadas.';
  const items = [];
  let diaAnt = '';
  for (const r of lista) {
    const f = r.creado?.toDate?.() || new Date();
    const dia = diaTexto(f);
    if (dia !== diaAnt) { items.push(h('li', { class: 'reg-dia' }, dia)); diaAnt = dia; }
    const nombre = limpiar(r.nombre, 60) || 'Sin nombre';
    const detalle = [limpiar(r.prenda, 80), r.talle ? 'talle ' + limpiar(r.talle, 20) : '', r.color ? 'color ' + limpiar(r.color, 30) : '', plata(r.precio)].filter(Boolean).join(' · ');
    items.push(h('li', { class: 'reg-item' },
      h('div', { class: 'reg-txt' },
        h('p', { class: 'reg-nombre' }, nombre),
        h('p', { class: 'reg-det' }, 'compró ' + detalle)
      ),
      h('span', { class: 'reg-hora' }, f.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hour12: false })),
      h('button', { type: 'button', class: 'reg-borrar', 'aria-label': 'Borrar la compra de ' + nombre, onclick: () => borrarRegistro(r, nombre) }, '✕')
    ));
  }
  $('#regLista').replaceChildren(...items);
}
$('#btnCompras').addEventListener('click', () => $('#dlgCompras').showModal());
$('#dlgCompras').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
async function borrarRegistro(r, nombre) {
  if (!confirm(`¿Borrar del registro la compra de ${nombre}?`)) return;
  try { await deleteDoc(doc(db, 'vitrina_pedidos', r.id)); aviso('Borrado del registro.'); }
  catch (err) { console.error(err); aviso('No se pudo borrar. Probá de nuevo.'); }
}

// ---------- compartir la página ----------
$('#btnCompartir').addEventListener('click', async () => {
  const url = location.origin + location.pathname;
  const nombre = nombreTienda();
  const texto = `Mirá la ropa de ${nombre}:`;
  // En el celular se abre el menú de compartir (WhatsApp, Facebook, Instagram…)
  if (navigator.share) {
    try { await navigator.share({ title: nombre, text: texto, url }); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  // Si no hay menú de compartir, se copia el link
  try { await navigator.clipboard.writeText(url); aviso('Link copiado. Pegalo en WhatsApp, Facebook o donde quieras.'); }
  catch { window.open('https://wa.me/?text=' + encodeURIComponent(texto + ' ' + url), '_blank'); }
});

// ---------- fotos livianas ----------
// Hace la versión chiquita de una foto (para la lista de prendas)
async function achicarMini(dataUrl) {
  const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = dataUrl; });
  const W = 360, H = 450, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, W, H);
  let q = 0.72, d = c.toDataURL('image/jpeg', q);
  while (d.length > 45000 && q > 0.35) { q -= 0.08; d = c.toDataURL('image/jpeg', q); }
  if (d.length >= MINI_MAX) throw new Error('grande');
  return d;
}
// Las prendas cargadas antes tienen la foto grande adentro: al entrar con la cuenta se pasan solas al sistema nuevo
async function pasarFotosViejas() {
  if (S.pasando) return;
  const viejas = S.prendas.filter((p) => fotoValida(p.foto));
  if (!viejas.length) return;
  S.pasando = true;
  try {
    for (const p of viejas) {
      const { id, foto, ...resto } = p;
      const mini = await achicarMini(foto);
      await setDoc(doc(db, 'vitrina_fotos', id), { foto, upd: Date.now() });
      await setDoc(doc(db, 'vitrina_prendas', id), { ...resto, mini });
    }
  } catch (err) { console.error(err); }
  finally { S.pasando = false; }
}

// ---------- visitas ----------
const diaClave = (f) => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
// Cuenta una visita por celular por día; las cuentas que entran no se cuentan
function contarVisita() {
  if (S.admin || S.visitaContada) return;
  S.visitaContada = true;
  const hoy = diaClave(new Date());
  try { if (localStorage.getItem('vitrina_visita') === hoy) return; } catch { /* sin memoria del navegador */ }
  setDoc(doc(db, 'vitrina_visitas', hoy), { n: increment(1) }, { merge: true })
    .then(() => { try { localStorage.setItem('vitrina_visita', hoy); } catch { /* nada */ } })
    .catch((err) => console.error(err));
}
async function abrirVisitas() {
  $('#visCuerpo').replaceChildren(h('p', { class: 'reg-vacio' }, 'Cargando…'));
  $('#dlgVisitas').showModal();
  const hoy = new Date();
  const desde = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 30);
  try {
    const snap = await getDocs(query(collection(db, 'vitrina_visitas'), where(documentId(), '>=', diaClave(desde))));
    const n = {};
    snap.docs.forEach((d) => { n[d.id] = Number(d.data().n) || 0; });
    const dia = (atras) => { const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - atras); return { f, v: n[diaClave(f)] || 0 }; };
    const suma = (k) => Array.from({ length: k }, (_, i) => dia(i).v).reduce((a, b) => a + b, 0);
    const mes = Object.entries(n).filter(([k]) => k.startsWith(diaClave(hoy).slice(0, 7))).reduce((a, [, v]) => a + v, 0);
    const dato = (num, txt) => h('div', { class: 'vis-dato' }, h('p', { class: 'vis-num' }, num.toLocaleString('es-UY')), h('p', { class: 'vis-txt' }, txt));
    const ult = Array.from({ length: 14 }, (_, i) => dia(13 - i));
    const max = Math.max(1, ...ult.map((d) => d.v));
    $('#visCuerpo').replaceChildren(
      h('div', { class: 'vis-datos' }, dato(dia(0).v, 'Hoy'), dato(dia(1).v, 'Ayer'), dato(suma(7), 'Últimos 7 días'), dato(mes, 'Este mes')),
      h('p', { class: 'vis-sub' }, 'Últimos 14 días'),
      h('ol', { class: 'vis-barras' }, ...ult.map((d) => h('li', {},
        h('span', { class: 'vis-dia' }, d.f.toLocaleDateString('es-UY', { weekday: 'short', day: 'numeric' })),
        h('span', { class: 'vis-barra' }, h('span', { style: `width:${Math.round((d.v / max) * 100)}%` })),
        h('span', { class: 'vis-n' }, String(d.v))
      ))),
      h('p', { class: 'reg-nota' }, 'Cada celular cuenta una vez por día. Tus visitas y las de tu mamá no se cuentan.')
    );
  } catch (err) {
    console.error(err);
    $('#visCuerpo').replaceChildren(h('p', { class: 'reg-vacio' }, 'No se pudieron cargar las visitas. Probá de nuevo en un rato.'));
  }
}
$('#btnVisitas').addEventListener('click', abrirVisitas);
$('#dlgVisitas').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// ---------- sesión ----------
onAuthStateChanged(auth, (u) => {
  S.admin = u && !u.isAnonymous && u.email ? u : null;
  $('#barraAdmin').hidden = !S.admin;
  $('#adminMail').textContent = S.admin ? ' · ' + S.admin.email : '';
  $('#btnEntrar').hidden = !!S.admin;
  escuchar();
  escucharRegistro();
  contarVisita();
});

document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
$('#anio').textContent = new Date().getFullYear();

$('#btnEntrar').addEventListener('click', () => { $('#fLogin').reset(); $('#loginErr').textContent = ''; $('#dlgLogin').showModal(); });
$('#fLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('[type=submit]');
  const email = f.email.value.trim(), pass = f.pass.value;
  if (!email || !pass) { $('#loginErr').textContent = 'Completá el correo y la contraseña.'; return; }
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    $('#dlgLogin').close();
    aviso('Entraste. Ya podés editar la tienda.');
  } catch (err) {
    $('#loginErr').textContent = errorTexto(err);
  } finally { btn.disabled = false; f.pass.value = ''; }
});
$('#btnSalir').addEventListener('click', async () => { await signOut(auth); aviso('Saliste del modo edición.'); });

// ---------- editar prendas ----------
let editando = null, fotoNueva;
function opcionesCategoria(actual) {
  const todas = [...CATEGORIAS.filter((c) => c !== 'Otros'), ...categoriasConPrendas().filter((c) => !CATEGORIAS.includes(c)), 'Otros'];
  if (actual && !todas.includes(actual)) todas.splice(todas.length - 1, 0, actual);
  $('#selCat').replaceChildren(...todas.map((c) => h('option', { value: c }, c)), h('option', { value: '__nueva' }, '+ Nueva categoría…'));
}
opcionesCategoria();
$('#selCat').addEventListener('change', () => {
  const nueva = $('#selCat').value === '__nueva';
  $('#catNuevaLbl').hidden = !nueva;
  if (nueva) $('#catNueva').focus();
});

function verFoto(src) {
  const box = $('#fotoPrev');
  box.replaceChildren();
  if (src) box.style.backgroundImage = 'url("' + src + '")';
  else { box.style.backgroundImage = ''; box.append(PERCHA()); }
  $('#fotoQuitar').hidden = !src;
}

function abrirPrenda(p) {
  if (!S.admin) return;
  editando = p || null; fotoNueva = undefined;
  const f = $('#fPrenda'); f.reset();
  $('#prendaTit').textContent = p ? 'Editar prenda' : 'Nueva prenda';
  $('#btnGuardar').textContent = p ? 'Guardar cambios' : 'Guardar prenda';
  $('#prendaErr').textContent = '';
  f.nombre.value = p ? limpiar(p.nombre, 80) : '';
  const catActual = p ? limpiar(p.categoria, 30) : '';
  opcionesCategoria(catActual);
  f.categoria.value = catActual || CATEGORIAS[0];
  f.catNueva.value = '';
  $('#catNuevaLbl').hidden = true;
  f.talles.value = p ? limpiar(p.talles, 80) : '';
  f.colores.value = p ? limpiar(p.colores, 80) : '';
  f.precio.value = p ? Math.round(Number(p.precio) || 0) : '';
  f.visible.checked = p ? !!p.visible : true;
  verFoto(p ? miniDe(p) : '');
  $('#dlgPrenda').showModal();
}
$('#btnNueva').addEventListener('click', () => abrirPrenda(null));

// Abre la foto. Primero con createImageBitmap (usa menos memoria con fotos grandes
// de la cámara y respeta si la foto está girada); si no se puede, con una imagen común.
async function abrirFoto(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* probamos de otra forma */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
  } finally { URL.revokeObjectURL(url); }
}
// Achica la foto: formato vertical 4:5, la prenda entera y liviana para que cargue rápido
async function ajustarFoto(file) {
  // Algunos celulares mandan la foto de la cámara sin tipo: solo rechazamos lo que claramente no es imagen
  if (file.type && !file.type.startsWith('image/')) throw new Error('tipo');
  let img;
  try { img = await abrirFoto(file); }
  catch { throw new Error(/hei[cf]/i.test(file.type + file.name) ? 'heic' : 'abrir'); }
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) throw new Error('abrir');
  const W = 800, H = 1000, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#F1EFEA'; x.fillRect(0, 0, W, H);
  const k = Math.min(W / iw, H / ih);
  const w = iw * k, hh = ih * k;
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, (W - w) / 2, (H - hh) / 2, w, hh);
  if (img.close) img.close();
  let q = 0.82, d = c.toDataURL('image/jpeg', q);
  while (d.length > 220000 && q > 0.4) { q -= 0.08; d = c.toDataURL('image/jpeg', q); }
  if (d.length >= FOTO_MAX) throw new Error('grande');
  return d;
}
document.querySelectorAll('[data-foto]').forEach((inp) => inp.addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  const btn = $('#btnGuardar'); btn.disabled = true;
  try { fotoNueva = await ajustarFoto(file); verFoto(fotoNueva); $('#prendaErr').textContent = ''; }
  catch (err) {
    $('#prendaErr').textContent = err && err.message === 'heic'
      ? 'Esa foto está en formato HEIC y no se puede abrir. En la cámara del celular, en Ajustes, desactivá "Fotos de alta eficiencia" (o elegí "Más compatible") y sacala de nuevo.'
      : 'No se pudo usar esa foto. Probá con otra.';
  }
  finally { btn.disabled = false; }
}));
$('#fotoQuitar').addEventListener('click', () => { fotoNueva = null; verFoto(''); });

$('#fPrenda').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const nombre = limpiar(f.nombre.value, 80);
  const precio = Math.round(Number(f.precio.value));
  if (!nombre) { $('#prendaErr').textContent = 'Poné el nombre de la prenda.'; return; }
  if (f.precio.value === '' || !Number.isFinite(precio) || precio < 0 || precio > 10000000) { $('#prendaErr').textContent = 'Poné un precio válido.'; return; }
  let categoria = f.categoria.value;
  if (categoria === '__nueva') {
    let c = limpiar(f.catNueva.value, 30);
    if (c.length < 2) { $('#prendaErr').textContent = 'Escribí el nombre de la categoría nueva.'; $('#catNueva').focus(); return; }
    c = c.charAt(0).toUpperCase() + c.slice(1);
    // Si ya existe con otras mayúsculas, se usa la que ya está
    categoria = [...CATEGORIAS, ...categoriasConPrendas()].find((x) => x.toLowerCase() === c.toLowerCase()) || c;
  } else categoria = limpiar(categoria, 30) || 'Otros';
  const datos = {
    nombre,
    categoria,
    talles: limpiar(f.talles.value, 80),
    colores: limpiar(f.colores.value, 80),
    precio,
    visible: f.visible.checked,
    orden: editando ? (Number(editando.orden) || Date.now()) : Date.now(),
    upd: Date.now()
  };
  const btn = $('#btnGuardar'); btn.disabled = true;
  try {
    const id = editando ? editando.id : (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Date.now()));
    // La foto grande va aparte; en la prenda queda solo la chiquita
    const grande = fotoNueva === undefined ? (editando && fotoValida(editando.foto) ? editando.foto : null) : fotoNueva;
    if (grande) {
      datos.mini = await achicarMini(grande);
      await setDoc(doc(db, 'vitrina_fotos', id), { foto: grande, upd: Date.now() });
    } else if (fotoNueva === undefined && editando && fotoValida(editando.mini)) {
      datos.mini = editando.mini;
    } else if (fotoNueva === null && editando) {
      await deleteDoc(doc(db, 'vitrina_fotos', id)).catch(() => {});
    }
    await setDoc(doc(db, 'vitrina_prendas', id), datos);
    $('#dlgPrenda').close();
    aviso(editando ? 'Cambios guardados.' : 'Prenda agregada.');
  } catch (err) {
    $('#prendaErr').textContent = errorTexto(err);
  } finally { btn.disabled = false; }
});

async function cambiarVisible(p, btn) {
  if (btn) btn.disabled = true;
  try { await updateDoc(doc(db, 'vitrina_prendas', p.id), { visible: !p.visible, upd: Date.now() }); aviso(p.visible ? 'Prenda oculta: los clientes ya no la ven.' : 'Prenda visible en la tienda.'); }
  catch (err) { aviso(errorTexto(err)); if (btn) btn.disabled = false; }
}
async function borrar(p) {
  if (!confirm(`¿Borrar "${limpiar(p.nombre, 80)}"? No se puede deshacer.`)) return;
  try {
    await deleteDoc(doc(db, 'vitrina_prendas', p.id));
    deleteDoc(doc(db, 'vitrina_fotos', p.id)).catch(() => {});
    aviso('Prenda borrada.');
  }
  catch (err) { aviso(errorTexto(err)); }
}

// ---------- datos de la tienda ----------
$('#btnDatos').addEventListener('click', () => {
  const f = $('#fDatos'); f.reset(); $('#datosErr').textContent = '';
  f.nombre.value = limpiar(S.cfg.nombre, 60);
  f.whatsapp.value = limpiar(S.cfg.whatsapp, 20);
  f.instagram.value = igUsuario(S.cfg.instagram);
  f.zona.value = limpiar(S.cfg.zona, 120);
  $('#dlgDatos').showModal();
});
$('#fDatos').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('[type=submit]');
  const wa = limpiar(f.whatsapp.value, 20).replace(/[^\d+ ]/g, '');
  if (wa && wa.replace(/\D/g, '').length < 8) { $('#datosErr').textContent = 'Revisá el número de WhatsApp.'; return; }
  const datos = {
    nombre: limpiar(f.nombre.value, 60) || NOMBRE_TIENDA,
    whatsapp: wa,
    instagram: igUsuario(f.instagram.value),
    zona: limpiar(f.zona.value, 120),
    upd: Date.now()
  };
  btn.disabled = true;
  try { await setDoc(doc(db, 'vitrina', 'config'), datos); $('#dlgDatos').close(); aviso('Datos guardados.'); }
  catch (err) { $('#datosErr').textContent = errorTexto(err); }
  finally { btn.disabled = false; }
});
