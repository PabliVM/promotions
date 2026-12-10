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
function persist(path,val){ if(val===null) delete store[path]; else store[path]=val; window.__persist&&window.__persist(path, val===null?null:JSON.stringify(val)); (listeners[path]||[]).forEach(cb=>setTimeout(()=>cb(),0)); }
function docRef(path){ return {
  get: async()=>{ await new Promise(r=>setTimeout(r,5)); const v=store[path]; return {exists:!!v, id:path.split('/')[1], data:()=>revive(clone(v))}; },
  set: async(obj,opts)=>{ await new Promise(r=>setTimeout(r,5)); const cur=clone(store[path])||{}; let out;
    const r=resolve(obj);
    if(opts&&opts.mergeFields){ out=cur; opts.mergeFields.forEach(f=>{ if(r[f]===DEL) delete out[f]; else if(f in r) out[f]=r[f]; }); }
    else if(opts&&opts.merge){ out=cur; for(const k in r){ const v=r[k]; if(v&&v.__au){ let a=out[k]||[]; if(v.__au==='u'){v.items.forEach(i=>{if(!a.includes(i))a.push(i)})} else a=a.filter(i=>!v.items.includes(i)); out[k]=a; } else out[k]=v; } }
    else out=r;
    persist(path,out); },
  update: async(...args)=>{ const cur=clone(store[path]); if(!cur) throw new Error('not-found'); if(args.length===1){ for(const k in args[0]){ if(args[0][k]===DEL) delete cur[k]; else cur[k]=resolve(args[0][k]); } } persist(path,cur); },
  delete: async()=>persist(path,null),
  onSnapshot: (opts,cb)=>{ const fire=()=>{const v=store[path]; cb({exists:!!v,metadata:{hasPendingWrites:false},data:()=>revive(clone(v))});}; (listeners[path]=listeners[path]||[]).push(fire); return ()=>{}; }
};}
function coll(name){ return { doc:(id)=>docRef(name+'/'+id), get: async()=>({docs:Object.keys(store).filter(k=>k.startsWith(name+'/')).map(k=>({id:k.split('/')[1],data:()=>revive(clone(store[k]))}))}), orderBy(){return this;}, limit(){return this;} }; }
const fs = ()=>({settings(){}, collection:coll});
fs.FieldValue={serverTimestamp:()=>SERVER_TS, delete:()=>DEL, arrayUnion:(...items)=>({__au:'u',items}), arrayRemove:(...items)=>({__au:'r',items})};
fs.FieldPath=function(k){this.k=k;};
window.firebase={apps:[], initializeApp(){this.apps.push(1);}, firestore:fs, auth:()=>({onAuthStateChanged(cb){setTimeout(()=>cb({uid:'u1'}),50);}, signInWithEmailAndPassword:async()=>{}, signOut:async()=>{}})};
})();
