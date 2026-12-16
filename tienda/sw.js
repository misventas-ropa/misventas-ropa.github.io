// Guarda la app en el celular para que abra aunque no haya internet.
const CACHE='ventas-ropa-v1';
const BASE=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-maskable.png','./apple-touch-icon.png'];
const EXT=['https://cdn.tailwindcss.com','https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js','https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js','https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(async c=>{await c.addAll(BASE);await Promise.all(EXT.map(u=>c.add(new Request(u,{mode:'no-cors'})).catch(()=>{})))}).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET')return;
  const esApp=u.origin===location.origin&&u.pathname.startsWith('/tienda/');
  const esLib=u.host==='cdn.tailwindcss.com'||u.host==='fonts.googleapis.com'||u.host==='fonts.gstatic.com'||(u.host==='www.gstatic.com'&&u.pathname.startsWith('/firebasejs/'));
  if(!esApp&&!esLib)return; // Firestore y el login van directo a internet
  if(esApp&&(r.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('.html'))){
    // La app: primero internet (para tener siempre la última versión), si no hay señal, la guardada
    e.respondWith(fetch(r).then(res=>{const c=res.clone();caches.open(CACHE).then(k=>k.put(r,c));return res}).catch(()=>caches.match(r).then(m=>m||caches.match('./index.html'))));
    return;
  }
  // Íconos y librerías: la guardada al instante y se actualiza por detrás
  e.respondWith(caches.match(r).then(m=>{const f=fetch(r).then(res=>{if(res&&(res.ok||res.type==='opaque')){const c=res.clone();caches.open(CACHE).then(k=>k.put(r,c))}return res}).catch(()=>m);return m||f}));
});
