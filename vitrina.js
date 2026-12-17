// Tienda pública de Ventas de Ropa.
// Los clientes solo ven las prendas marcadas como visibles.
// Para editar hay que entrar con correo y contraseña; las reglas de Firebase
// solo dejan escribir a la cuenta administradora.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, collection, query, where, onSnapshot, doc, setDoc, updateDoc, deleteDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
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

// Nombre propio para que la sesión de la tienda no se mezcle con la de la app /tienda
const app = initializeApp(CONFIG, 'vitrina');
const db = getFirestore(app);
const auth = getAuth(app);

const $ = (s) => document.querySelector(s);
const S = { cfg: {}, prendas: [], admin: null, filtro: 'Todas', unsub: null };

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
const plata = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-UY');
const limpiar = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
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
  if (n.startsWith('0')) n = '598' + n.slice(1);
  else if (n.length <= 8) n = '598' + n;
  return n;
}
function waLink(texto) {
  const n = waNumero();
  return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(texto) : '';
}
function ponerLink(a, url) {
  if (url) { a.href = url; a.removeAttribute('aria-disabled'); }
  else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); }
}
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

function pintarDatos() {
  const nombre = limpiar(S.cfg.nombre, 60) || 'Mi Tienda';
  document.title = nombre + ' · Ropa';
  $('#marca').textContent = nombre;
  $('#pieNombre').textContent = nombre;
  const wa = waLink('Hola! Quiero consultar por la ropa.');
  ponerLink($('#waHeader'), wa);
  ponerLink($('#pieWa'), wa);
  $('#pieWa').textContent = S.cfg.whatsapp ? 'WhatsApp: ' + limpiar(S.cfg.whatsapp, 20) : 'WhatsApp';
  const ig = igUsuario(S.cfg.instagram);
  const pieIg = $('#pieIg');
  if (ig) { pieIg.href = 'https://instagram.com/' + ig; pieIg.textContent = 'Instagram: @' + ig; pieIg.hidden = false; }
  else pieIg.hidden = true;
  const zona = limpiar(S.cfg.zona, 120);
  $('#zonaTxt').textContent = 'Efectivo o transferencia. ' + (zona || 'Retiro o envío a coordinar.');
  pintarPrendas();
}

// ---------- prendas ----------
function escuchar() {
  if (S.unsub) S.unsub();
  const col = collection(db, 'vitrina_prendas');
  const q = S.admin ? col : query(col, where('visible', '==', true));
  S.unsub = onSnapshot(q, (snap) => {
    S.prendas = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.orden || 0) - (a.orden || 0));
    pintarPrendas();
  }, (e) => {
    console.error(e);
    S.prendas = [];
    $('#grilla').replaceChildren();
    $('#estado').textContent = 'No se pudieron cargar las prendas. Probá de nuevo en un rato.';
  });
}

function pintarFiltros() {
  const cats = ['Todas', ...CATEGORIAS.filter((c) => S.prendas.some((p) => p.categoria === c))];
  if (!cats.includes(S.filtro)) S.filtro = 'Todas';
  $('#filtros').replaceChildren(...(cats.length > 2 ? cats.map((c) =>
    h('button', { type: 'button', class: 'pill', 'aria-pressed': String(c === S.filtro), onclick: () => { S.filtro = c; pintarPrendas(); } }, c)
  ) : []));
}

const PERCHA = () => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', '48'); s.setAttribute('height', '48'); s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.5');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M12 7a2 2 0 1 1 2-2M12 7v2l9 6.5a1 1 0 0 1-.6 1.8H3.6a1 1 0 0 1-.6-1.8L12 9');
  s.append(p); return s;
};

function tarjeta(p) {
  const nombre = limpiar(p.nombre, 80);
  const foto = typeof p.foto === 'string' && p.foto.length < FOTO_MAX && FOTO_OK.test(p.foto)
    ? h('img', { class: 'card-foto', src: p.foto, alt: nombre, loading: 'lazy' })
    : h('div', { class: 'card-sinfoto' }, PERCHA());
  const talles = limpiar(p.talles, 80);
  const link = waLink(`Hola! Me interesa: ${nombre} (${plata(p.precio)}). ¿Lo tenés en mi talle?`);
  const pedir = h('a', { class: 'btn btn-verde', target: '_blank', rel: 'noopener noreferrer' }, link ? 'Pedir por WhatsApp' : 'WhatsApp sin configurar');
  ponerLink(pedir, link);
  const cuerpo = h('div', { class: 'card-cuerpo' },
    h('span', { class: 'card-cat' }, limpiar(p.categoria, 30)),
    h('h3', {}, nombre),
    talles ? h('span', { class: 'card-talles' }, 'Talles: ' + talles) : null,
    h('span', { class: 'card-precio' }, plata(p.precio)),
    pedir
  );
  if (S.admin) {
    if (!p.visible) cuerpo.prepend(h('span', { class: 'marca-oculta' }, 'OCULTA · no la ven los clientes'));
    cuerpo.append(h('div', { class: 'card-admin' },
      h('button', { type: 'button', class: 'btn btn-claro', onclick: () => abrirPrenda(p) }, 'Editar'),
      h('button', { type: 'button', class: 'btn btn-claro', onclick: () => cambiarVisible(p) }, p.visible ? 'Ocultar' : 'Mostrar'),
      h('button', { type: 'button', class: 'btn btn-claro', onclick: () => borrar(p) }, 'Borrar')
    ));
  }
  return h('article', { class: 'card' + (p.visible ? '' : ' oculta') }, foto, cuerpo);
}

function pintarPrendas() {
  pintarFiltros();
  const lista = S.prendas.filter((p) => S.filtro === 'Todas' || p.categoria === S.filtro);
  $('#grilla').replaceChildren(...lista.map(tarjeta));
  $('#estado').textContent = lista.length ? '' : (S.admin ? 'Todavía no hay prendas. Tocá "+ Agregar prenda".' : 'Pronto vas a ver la ropa acá.');
  $('#estado').hidden = !!lista.length;
}

// ---------- sesión ----------
onAuthStateChanged(auth, (u) => {
  S.admin = u && !u.isAnonymous && u.email ? u : null;
  $('#barraAdmin').hidden = !S.admin;
  $('#adminMail').textContent = S.admin ? ' · ' + S.admin.email : '';
  $('#btnEntrar').hidden = !!S.admin;
  escuchar();
});

document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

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
let editando = null, fotoNueva = null;
$('#selCat').replaceChildren(...CATEGORIAS.map((c) => h('option', { value: c }, c)));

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
  $('#prendaErr').textContent = '';
  f.nombre.value = p ? limpiar(p.nombre, 80) : '';
  f.categoria.value = p && CATEGORIAS.includes(p.categoria) ? p.categoria : CATEGORIAS[0];
  f.talles.value = p ? limpiar(p.talles, 80) : '';
  f.precio.value = p ? Math.round(Number(p.precio) || 0) : '';
  f.visible.checked = p ? !!p.visible : true;
  verFoto(p && FOTO_OK.test(p.foto || '') ? p.foto : '');
  $('#dlgPrenda').showModal();
}
$('#btnNueva').addEventListener('click', () => abrirPrenda(null));

// Achica la foto: cuadrada, la prenda entera y liviana para que cargue rápido
async function ajustarFoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('tipo');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
    const L = 800, c = document.createElement('canvas'); c.width = c.height = L;
    const x = c.getContext('2d');
    x.fillStyle = '#F4EFE8'; x.fillRect(0, 0, L, L);
    const k = Math.min(L / img.naturalWidth, L / img.naturalHeight);
    const w = img.naturalWidth * k, hh = img.naturalHeight * k;
    x.drawImage(img, (L - w) / 2, (L - hh) / 2, w, hh);
    let q = 0.82, d = c.toDataURL('image/jpeg', q);
    while (d.length > 200000 && q > 0.4) { q -= 0.08; d = c.toDataURL('image/jpeg', q); }
    if (d.length >= FOTO_MAX) throw new Error('grande');
    return d;
  } finally { URL.revokeObjectURL(url); }
}
document.querySelectorAll('[data-foto]').forEach((inp) => inp.addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try { fotoNueva = await ajustarFoto(file); verFoto(fotoNueva); $('#prendaErr').textContent = ''; }
  catch { $('#prendaErr').textContent = 'No se pudo usar esa foto. Probá con otra.'; }
}));
$('#fotoQuitar').addEventListener('click', () => { fotoNueva = null; verFoto(''); });

$('#fPrenda').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const nombre = limpiar(f.nombre.value, 80);
  const precio = Math.round(Number(f.precio.value));
  if (!nombre) { $('#prendaErr').textContent = 'Poné el nombre de la prenda.'; return; }
  if (!Number.isFinite(precio) || precio < 0 || precio > 10000000 || f.precio.value === '') { $('#prendaErr').textContent = 'Poné un precio válido.'; return; }
  const datos = {
    nombre,
    categoria: CATEGORIAS.includes(f.categoria.value) ? f.categoria.value : 'Otros',
    talles: limpiar(f.talles.value, 80),
    precio,
    visible: f.visible.checked,
    orden: editando ? (Number(editando.orden) || Date.now()) : Date.now(),
    upd: Date.now()
  };
  const foto = fotoNueva === undefined ? (editando && FOTO_OK.test(editando.foto || '') ? editando.foto : null) : fotoNueva;
  if (foto) datos.foto = foto;
  const btn = $('#btnGuardar'); btn.disabled = true;
  try {
    const id = editando ? editando.id : (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Date.now()));
    await setDoc(doc(db, 'vitrina_prendas', id), datos);
    $('#dlgPrenda').close();
    aviso(editando ? 'Prenda actualizada.' : 'Prenda agregada a la tienda.');
  } catch (err) {
    $('#prendaErr').textContent = errorTexto(err);
  } finally { btn.disabled = false; }
});

async function cambiarVisible(p) {
  try { await updateDoc(doc(db, 'vitrina_prendas', p.id), { visible: !p.visible, upd: Date.now() }); aviso(p.visible ? 'Prenda oculta.' : 'Prenda visible en la tienda.'); }
  catch (err) { aviso(errorTexto(err)); }
}
async function borrar(p) {
  if (!confirm(`¿Borrar "${limpiar(p.nombre, 80)}" de la tienda? No se puede deshacer.`)) return;
  try { await deleteDoc(doc(db, 'vitrina_prendas', p.id)); aviso('Prenda borrada.'); }
  catch (err) { aviso(errorTexto(err)); }
}

// ---------- datos de la tienda ----------
$('#btnDatos').addEventListener('click', () => {
  const f = $('#fDatos'); f.reset(); $('#datosErr').textContent = '';
  f.nombre.value = limpiar(S.cfg.nombre, 60) || 'Mi Tienda';
  f.whatsapp.value = limpiar(S.cfg.whatsapp, 20);
  f.instagram.value = igUsuario(S.cfg.instagram);
  f.zona.value = limpiar(S.cfg.zona, 120);
  $('#dlgDatos').showModal();
});
$('#fDatos').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const datos = {
    nombre: limpiar(f.nombre.value, 60) || 'Mi Tienda',
    whatsapp: limpiar(f.whatsapp.value, 20).replace(/[^\d+ ]/g, ''),
    instagram: igUsuario(f.instagram.value),
    zona: limpiar(f.zona.value, 120),
    upd: Date.now()
  };
  try { await setDoc(doc(db, 'vitrina', 'config'), datos); $('#dlgDatos').close(); aviso('Datos guardados.'); }
  catch (err) { $('#datosErr').textContent = errorTexto(err); }
});
