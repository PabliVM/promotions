(function(){
const store = window.__STORE__; // {path: obj}
function clone(o){return o===undefined?undefined:JSON.parse(JSON.stringify(o));}
let tsCounter = Date.now();
const SERVER_TS={__sts:1};
const DEL={__del:1};
function Ts(ms){this.ms=ms;} Ts.prototype.toMillis=function(){return this.ms;};
function revive(o){ if(o&&typeof o==='object'){ if(o.__ts!==undefined) return new Ts(o.__ts); for(const k in o) o[k]=revive(o[k]); } return o; }
function resolve(v){ if(v===SERVER_TS) return {__ts:++tsCounter}; if(v&&v.__au) return v; if(v&&typeof v==='object'&&!Array.isArray(v)){const o={};for(const k in v)o[k]=resolve(v[k]);return o;} return v; }
const listeners={};
function aplicarSet(actual, obj, opts){ const cur=clone(actual)||{}; let out; const r=resolve(obj);
  if(opts&&opts.mergeFields){ out=cur; opts.mergeFields.forEach(f=>{ if(r[f]===DEL) delete out[f]; else if(f in r) out[f]=r[f]; }); }
  else if(opts&&opts.merge){ out=cur; for(const k in r){ const v=r[k]; if(v&&v.__au){ let a=out[k]||[]; if(v.__au==='u'){v.items.forEach(i=>{if(!a.includes(i))a.push(i)})} else a=a.filter(i=>!v.items.includes(i)); out[k]=a; } else out[k]=v; } }
  else out=r;
  return out; }
function persist(path,val){ if(val===null) delete store[path]; else store[path]=val; window.__persist&&window.__persist(path, val===null?null:JSON.stringify(val)); (listeners[path]||[]).forEach(cb=>setTimeout(()=>cb(),0)); }
// Escritura no transaccional sobre la versión COMÚN del documento (como Firestore: un set
// con merge o un update solo tocan sus campos, nunca reescriben con una copia vieja).
async function escribirComun(path, calcular){
  if(!window.__nodeGet){ persist(path, calcular(clone(store[path]))); return; }
  for(;;){
    const r = await window.__nodeGet(path);
    const actual = r.json===null ? undefined : JSON.parse(r.json);
    const nuevo = calcular(actual);
    const json = nuevo===null ? null : JSON.stringify(nuevo);
    if(await window.__nodeCommit({[path]: r.v}, [{path, json}])){
      if(nuevo===null) delete store[path]; else store[path]=nuevo;
      (listeners[path]||[]).forEach(cb=>setTimeout(()=>cb(),0));
      return;
    }
  }
}
function docRef(path){ return {
  get: async()=>{ await new Promise(r=>setTimeout(r,5)); const v=store[path]; return {exists:!!v, id:path.split('/')[1], data:()=>revive(clone(v))}; },
  __path: path,
  set: async(obj,opts)=>{ await new Promise(r=>setTimeout(r,5)); await escribirComun(path, actual=>aplicarSet(actual, obj, opts)); },
  update: async(...args)=>{ let falta=false; await escribirComun(path, actual=>{ const cur=clone(actual); if(!cur){ falta=true; return actual===undefined?null:actual; } if(args.length===1){ for(const k in args[0]){ if(args[0][k]===DEL) delete cur[k]; else cur[k]=resolve(args[0][k]); } } return cur; }); if(falta) throw new Error('not-found'); },
  delete: async()=>escribirComun(path, ()=>null),
  onSnapshot: (opts,cb)=>{ if(typeof opts==='function') cb=opts; const fire=()=>{const v=store[path]; cb({exists:!!v,metadata:{hasPendingWrites:false},data:()=>revive(clone(v))});}; (listeners[path]=listeners[path]||[]).push(fire); setTimeout(fire,0); return ()=>{}; }
};}
function coll(name){ return { doc:(id)=>docRef(name+'/'+id), get: async()=>({docs:Object.keys(store).filter(k=>k.startsWith(name+'/')).map(k=>({id:k.split('/')[1],data:()=>revive(clone(store[k]))}))}), orderBy(){return this;}, limit(){return this;} }; }
// Transacción simplificada: lee, ejecuta y aplica las escrituras al final
// Transacción atómica entre "dispositivos": lee del almacén común del test y confirma
// solo si nadie ha escrito ese documento entre medias (si no, reintenta, como Firestore).
async function runTransaction(fn){
  for(let intento=0; intento<10; intento++){
    const leidos={}, writes=[];
    const tx={
      get: async ref=>{ const r=await window.__nodeGet(ref.__path); leidos[ref.__path]=r.v; if(r.json===null) delete store[ref.__path]; else store[ref.__path]=JSON.parse(r.json); return ref.get(); },
      set: (ref,obj,opts)=>{ writes.push([ref,obj,opts]); }
    };
    const res = await fn(tx);
    const nuevos = writes.map(([ref,o,op])=>({ path: ref.__path, json: JSON.stringify(aplicarSet(store[ref.__path], o, op)) }));
    const ok = await window.__nodeCommit(leidos, nuevos);
    if(ok){ nuevos.forEach(n=>{ store[n.path]=JSON.parse(n.json); (listeners[n.path]||[]).forEach(cb=>setTimeout(()=>cb(),0)); }); return res; }
  }
  throw new Error('transacción: demasiados reintentos');
}
// Cambio llegado desde OTRO dispositivo (lo inyecta el test)
const versRemotas={};
window.__remoteSet=(path,json,v)=>{ if(v!==undefined){ if((versRemotas[path]||0)>v) return; versRemotas[path]=v; } if(json===null) delete store[path]; else store[path]=JSON.parse(json); (listeners[path]||[]).forEach(cb=>setTimeout(()=>cb(),0)); };
const fs = ()=>({settings(){}, collection:coll, runTransaction});
fs.FieldValue={serverTimestamp:()=>SERVER_TS, delete:()=>DEL, arrayUnion:(...items)=>({__au:'u',items}), arrayRemove:(...items)=>({__au:'r',items})};
fs.FieldPath=function(k){this.k=k;};
window.firebase={apps:[], initializeApp(){this.apps.push(1);}, firestore:fs, auth:()=>({onAuthStateChanged(cb){window.__authCb=cb; let fuera=false; try{fuera=sessionStorage.getItem('__mockFuera')==='1';}catch(e){} setTimeout(()=>cb(fuera?null:{uid:'u1', email: window.__EMAIL||'a@test.com'}),50);}, signInWithEmailAndPassword:async()=>{}, signOut:async()=>{ try{sessionStorage.setItem('__mockFuera','1');}catch(e){} window.__authCb && window.__authCb(null); }})};
})();
