/* 준준지도 보관함 — 주소에 ?v=판번호 가 붙은 파일은 한 번 받으면 다시 받지 않음(판이 바뀌면 새로 받고 옛 것은 지움).
   첫 화면(index.html)은 늘 새로 받고, 인터넷이 안 될 때만 보관본을 씀. 끄기: 주소에 ?nosw=1 */
const C='jjmap-1',SCOPE=new URL('./',self.location).pathname;
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('jjmap-')&&k!==C)await caches.delete(k);await self.clients.claim()})()));
async function keep(c,q,r,u){try{await c.put(q,r);for(const k of await c.keys(u.origin+u.pathname,{ignoreSearch:true}))if(new URL(k.url).search!==u.search)await c.delete(k)}catch(e){}}
self.addEventListener('fetch',e=>{const q=e.request;if(q.method!=='GET'||q.headers.has('range'))return;let u;try{u=new URL(q.url)}catch(x){return}
  if(u.origin!==self.location.origin||!u.pathname.startsWith(SCOPE))return;
  if(u.searchParams.has('v')){e.respondWith((async()=>{try{const c=await caches.open(C),h=await c.match(q);if(h)return h;const r=await fetch(q);if(r.status===200)e.waitUntil(keep(c,q,r.clone(),u));return r}catch(x){return fetch(q)}})());return}
  if(q.mode==='navigate'&&(u.pathname===SCOPE||u.pathname===SCOPE+'index.html')){e.respondWith((async()=>{const key=u.origin+SCOPE+'index.html';try{const r=await fetch(q.url,{cache:'no-cache',credentials:'same-origin'});if(r.status===200){const c=await caches.open(C);e.waitUntil(c.put(key,r.clone()).catch(()=>{}))}return r}catch(x){const c=await caches.open(C),h=await c.match(key);if(h)return h;throw x}})())}
});
