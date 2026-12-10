// ================================================
// CAMPOGRAMA-FIREBASE-INIT.JS — Init Firebase compat 9.23.0
// Expone: window._db, window._fbReady, window.fbGuardarSesion,
//         window.fbCargarSesion, window.fbListarSesiones, window.fbEliminarSesion
// ================================================

function _fbStub(mensaje){
  return async function(){ return { ok:false, reason:'firebase_no_disponible', message: mensaje }; };
}

try {
  if (typeof firebase === 'undefined') {
    throw new Error('Las librerías de Firebase (gstatic.com) no llegaron a cargar en el navegador.');
  }

  const firebaseConfig = {
    apiKey: "AIzaSyCvoSR0sAyXkQ96HdaO4G5sF8kBn0go-Ig",
    authDomain: "promotions-532a7.firebaseapp.com",
    projectId: "promotions-532a7",
    storageBucket: "promotions-532a7.firebasestorage.app",
    messagingSenderId: "365543412948",
    appId: "1:365543412948:web:19afe2a748305fd2f71741"
  };
  // Evita "Firebase App named '[DEFAULT]' already exists" si el script se re-ejecuta.
  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }
  const db = firebase.firestore();
  window.db = db; // red de seguridad: por si algún otro archivo usa "db" global en vez de "window._db"
  // Safari (y algunas redes/navegadores restrictivos) fallan con el canal de conexión
  // en tiempo real por defecto de Firestore ("access control checks" en el WebChannel).
  // Esto detecta el problema y usa long-polling en su lugar, mucho más compatible.
  // BLINDADO: si settings() ya se llamó antes (doble carga del script, HMR, etc.),
  // Firestore lanza "already been started" — sin este try/catch, ESE error tumbaba
  // TODO el bloque de abajo y dejaba sin funcionar login, plantillas, auto-guardado, todo.
  try {
    db.settings({ experimentalAutoDetectLongPolling: true, merge: true });
  } catch (eSettings) {
    console.warn('[Firebase] settings() ya estaba aplicado (doble carga del script) — se ignora y se continúa con normalidad:', eSettings.message);
  }
  const auth = firebase.auth();
  window._db = db;
  window._auth = auth;
  window._fbReady = false; // se activa tras login correcto

  // ── LOGIN ──
  window.fbLogin = async function(email, password){
    try{
      await auth.signInWithEmailAndPassword(email, password);
      return { ok:true };
    }catch(e){
      console.error('fbLogin error:', e);
      let msg = 'Email o contraseña incorrectos.';
      if(e.code === 'auth/too-many-requests') msg = 'Demasiados intentos. Espera unos minutos.';
      return { ok:false, message: msg };
    }
  };
  window.fbLogout = function(){
    return auth.signOut();
  };

  // Escuchar cambios de sesión
  auth.onAuthStateChanged(user => {
    if(user){
      window._fbReady = true;
      window._fbUser = user;
      window.dispatchEvent(new Event('firebase-ready'));
      document.dispatchEvent(new Event('auth-ready'));
    } else {
      window._fbReady = false;
      window._fbUser = null;
      document.dispatchEvent(new Event('auth-logout'));
    }
  });
  function fbErrorMsg(e){
    if(!e) return 'Error desconocido';
    return e.message || String(e);
  }
  // ── Días CON fecha real para guardar en Firebase ──
  // Por dentro, la app usa siempre "LUNES"/"MARTES"... (sin tocar nada de eso). Pero al
  // guardar en Firebase, las claves de día pasan a incluir la fecha real (ej.
  // "2026-07-21_MARTES"), para que se pueda identificar la semana con solo mirar
  // Firestore. Al cargar, se revierte automáticamente — invisible para el resto del código.
  const _CAMPOS_POR_DIA = ['data','promInfo','historicoJugador','modoPartido','modoDescanso','tipoPartido','primerEquipoJugadores'];
  function _mapaDiaConFecha(fechas){
    const anio = new Date().getFullYear();
    const mapa = {};
    Object.keys(fechas||{}).forEach(dia=>{
      const partes = String(fechas[dia]||'').split('/');
      if(partes.length===2){
        const dd = partes[0].padStart(2,'0');
        const mm = partes[1].padStart(2,'0');
        mapa[dia] = anio+'-'+mm+'-'+dd+'_'+dia;
      } else {
        mapa[dia] = dia; // sin fecha disponible: usar el nombre tal cual
      }
    });
    return mapa;
  }
  // Aplica el sellado de fecha (día->clave con fecha) a un objeto "tipo snapshot de
  // semana" (data/promInfo/historicoJugador/... + pos), usando el mapa de fechas dado.
  // Reutilizable tanto para la semana activa como para cada semana archivada.
  function _sellarSnapshot(obj, mapa){
    const out = { ...obj };
    _CAMPOS_POR_DIA.forEach(campo=>{
      if(!out[campo] || typeof out[campo] !== 'object') return;
      const nuevo = {};
      Object.keys(out[campo]).forEach(dia=>{
        nuevo[mapa[dia] || dia] = out[campo][dia];
      });
      out[campo] = nuevo;
    });
    if(out.pos && typeof out.pos === 'object'){
      const nuevoPos = {};
      Object.keys(out.pos).forEach(k=>{
        const partes = k.split('|');
        if(partes.length===3 && mapa[partes[0]]){
          nuevoPos[mapa[partes[0]]+'|'+partes[1]+'|'+partes[2]] = out.pos[k];
        } else {
          nuevoPos[k] = out.pos[k];
        }
      });
      out.pos = nuevoPos;
    }
    return out;
  }
  // Fechas reales (YYYY-MM-DD) de cada día de la semana 'lunesKey'
  function _fechasDeSemana(lunesKey){
    if(!lunesKey || typeof fechaCompletaDeDia !== 'function') return null;
    const out = {};
    DIAS.forEach(dia=>{ out[dia] = fechaCompletaDeDia(dia, lunesKey); });
    return out;
  }
  function _aplicarFechaAClaves(payload){
    if(!payload.fechas) return payload;
    // Con la clave de semana se obtiene el AÑO correcto (antes se usaba el año de hoy
    // y en semanas entre diciembre y enero los días quedaban con el año equivocado).
    const fSem = _fechasDeSemana(payload.ultimaSemanaKey);
    const mapa = fSem ? Object.fromEntries(Object.keys(fSem).map(d=>[d, fSem[d]+'_'+d]))
                      : _mapaDiaConFecha(payload.fechas);
    let out = _sellarSnapshot(payload, mapa);
    // Semanas archivadas: cada una tiene sus propias fechas reales (distintas de la
    // semana activa) — se calculan a partir de su propia clave (el lunes de esa semana)
    // usando fechaCompletaDeDia(), y se sella cada una con SU mapa correspondiente.
    if(out.semanasGuardadas && typeof out.semanasGuardadas === 'object' && typeof fechaCompletaDeDia === 'function'){
      const nuevasSemanas = {};
      Object.keys(out.semanasGuardadas).forEach(weekKey=>{
        const mapaSemana = {};
        DIAS.forEach(dia=>{ mapaSemana[dia] = fechaCompletaDeDia(dia, weekKey)+'_'+dia; });
        nuevasSemanas[weekKey] = _sellarSnapshot(out.semanasGuardadas[weekKey], mapaSemana);
      });
      out.semanasGuardadas = nuevasSemanas;
    }
    return out;
  }
  function _desellarSnapshot(obj, esArchivada, fechasRef){
    const out = { ...obj };
    // Fechas reales de la semana ACTIVA ahora mismo (calculadas al arrancar la página,
    // ej. {VIERNES:'2026-07-31', ...}). Si existen, son la ÚNICA fuente de verdad para
    // decidir qué entrada usar — así ignoramos tanto semanas viejas como, ojo, semanas
    // FUTURAS ya creadas (vacías) que por error "ganaban" antes por ser cronológicamente
    // posteriores a hoy sin ser la semana real que se está viendo. No se aplica a
    // snapshots de semanas ARCHIVADAS (esArchivada=true): esas tienen sus propias fechas
    // pasadas legítimas, nada que ver con "hoy".
    const fechasHoy = esArchivada ? {} : (fechasRef || window.FECHAS_COMPLETAS || {});
    _CAMPOS_POR_DIA.forEach(campo=>{
      if(!out[campo] || typeof out[campo] !== 'object') return;
      const nuevo = {};
      const mejorFechaPorDia = {};
      Object.keys(out[campo]).sort().forEach(k=>{
        const idx = k.indexOf('_');
        const esFechaValida = idx>=0 && /^\d{4}-\d{2}-\d{2}$/.test(k.slice(0,idx));
        if(!esFechaValida){ nuevo[k] = out[campo][k]; return; }
        const fecha = k.slice(0,idx);
        const diaLimpio = k.slice(idx+1);
        const fechaEsperadaHoy = fechasHoy[diaLimpio];
        if(fechaEsperadaHoy){
          if(fecha === fechaEsperadaHoy) nuevo[diaLimpio] = out[campo][k];
          return;
        }
        if(!mejorFechaPorDia[diaLimpio] || fecha > mejorFechaPorDia[diaLimpio]){
          mejorFechaPorDia[diaLimpio] = fecha;
          nuevo[diaLimpio] = out[campo][k];
        }
      });
      out[campo] = nuevo;
    });
    if(out.pos && typeof out.pos === 'object'){
      const nuevoPos = {};
      const mejorFechaPorClave = {};
      Object.keys(out.pos).sort().forEach(k=>{
        const partes = k.split('|');
        if(partes.length===3){
          const idx = partes[0].indexOf('_');
          const esFechaValida = idx>=0 && /^\d{4}-\d{2}-\d{2}$/.test(partes[0].slice(0,idx));
          if(!esFechaValida){ nuevoPos[k] = out.pos[k]; return; }
          const fecha = partes[0].slice(0,idx);
          const diaLimpio = partes[0].slice(idx+1);
          const claveLimpia = diaLimpio+'|'+partes[1]+'|'+partes[2];
          const fechaEsperadaHoy = fechasHoy[diaLimpio];
          if(fechaEsperadaHoy){
            if(fecha === fechaEsperadaHoy) nuevoPos[claveLimpia] = out.pos[k];
            return;
          }
          if(!mejorFechaPorClave[claveLimpia] || fecha > mejorFechaPorClave[claveLimpia]){
            mejorFechaPorClave[claveLimpia] = fecha;
            nuevoPos[claveLimpia] = out.pos[k];
          }
        } else {
          nuevoPos[k] = out.pos[k];
        }
      });
      out.pos = nuevoPos;
    }
    return out;
  }
  function _quitarFechaDeClaves(raw){
    // Desellar con las fechas de la semana a la que PERTENECEN los datos guardados
    // (ultimaSemanaKey), no con las de hoy: el lunes, principal aún tiene la semana
    // anterior y con las fechas de hoy se descartaba todo -> se archivaba vacía.
    let out = _desellarSnapshot(raw, false, _fechasDeSemana(raw.ultimaSemanaKey));
    if(out.semanasGuardadas && typeof out.semanasGuardadas === 'object'){
      const nuevasSemanas = {};
      Object.keys(out.semanasGuardadas).forEach(weekKey=>{
        nuevasSemanas[weekKey] = _desellarSnapshot(out.semanasGuardadas[weekKey], true);
      });
      out.semanasGuardadas = nuevasSemanas;
    }
    return out;
  }
  // Guardar sesión en Firebase
  // Limpieza de campos residuales: borra SOLO los campos que empiecen por
  // "data_por_eq." o "prominfo_por_eq." (restos muertos de una función revertida hace
  // tiempo, confirmados sin uso). No toca ningún otro campo del documento.
  // Solo cuenta/lista los campos residuales, SIN borrar nada — para poder mostrar al
  // usuario un mensaje real de qué se va a borrar antes de pedir confirmación.
  window.fbContarCamposResiduales = async function(nombre){
    try{
      const snap = await db.collection('sesiones').doc(nombre).get();
      if(!snap.exists) return { ok:true, campos:[] };
      const campos = Object.keys(snap.data());
      const encontrados = campos.filter(k=>k.startsWith('data_por_eq.') || k.startsWith('prominfo_por_eq.'));
      return { ok:true, campos: encontrados };
    }catch(e){
      console.error('fbContarCamposResiduales error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e), campos:[] };
    }
  };
  window.fbLimpiarCamposResiduales = async function(nombre){
    try{
      const snap = await db.collection('sesiones').doc(nombre).get();
      if(!snap.exists) return { ok:false, reason:'not_found' };
      const campos = Object.keys(snap.data());
      const aBorrar = campos.filter(k=>k.startsWith('data_por_eq.') || k.startsWith('prominfo_por_eq.'));
      if(!aBorrar.length) return { ok:true, borrados:0 };
      // IMPORTANTE: estos nombres de campo tienen puntos LITERALES (no son rutas
      // anidadas) — hay que usar FieldPath con el nombre completo como UN solo
      // segmento, si no Firestore los interpretaría como campo->subcampo->subcampo.
      const args = [];
      aBorrar.forEach(k=>{
        args.push(new firebase.firestore.FieldPath(k));
        args.push(firebase.firestore.FieldValue.delete());
      });
      await db.collection('sesiones').doc(nombre).update(...args);
      return { ok:true, borrados: aBorrar.length, campos: aBorrar };
    }catch(e){
      console.error('fbLimpiarCamposResiduales error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // ══ FUSIÓN POR TROZOS (equipo/día) ══
  // Cada guardado se fusiona con lo que hay en el servidor: de cada trozo (p. ej.
  // data[LUNES][CASTILLA]) se envía lo LOCAL solo si este dispositivo lo cambió desde
  // la última vez que lo leyó (base); si no, se respeta lo del servidor. Así dos
  // perfiles editando equipos distintos a la vez no se pisan.
  const _SEP = '\u0001';
  const _PROF = { data:2, promInfo:2, modoPartido:2, modoDescanso:2, tipoPartido:2, historicoJugador:2,
                  multiEq:2, movimientos:2, rivales:2,
                  plantillas:1, origen:1, colNames:1, extraZonas:1, tiposConfig:1, notas:1, primerEquipoJugadores:1 };
  const _CAMPOS_SEMANA = ['data','pos','promInfo','modoPartido','modoDescanso','tipoPartido','primerEquipoJugadores',
                          'historicoJugador','multiEq','notas','fechas','rivales','ultimaSemanaKey'];
  const _bases = {}; // docKey -> último estado leído/guardado del servidor (sin sellar)
  function _esObj(v){ return !!v && typeof v === 'object' && !Array.isArray(v); }
  // Comparación canónica: claves ordenadas y sin listas/objetos vacíos (la app rellena
  // zonas vacías al arrancar; eso no es un cambio real y no debe pisar al otro perfil).
  function _canon(v){
    if(Array.isArray(v)) return v.length ? v.map(_canon) : undefined;
    if(_esObj(v)){
      const o = {};
      Object.keys(v).sort().forEach(k=>{ const c = _canon(v[k]); if(c !== undefined) o[k] = c; });
      return Object.keys(o).length ? o : undefined;
    }
    return v === null ? undefined : v;
  }
  function _J(v){ const c = _canon(v); return c === undefined ? '\u0000' : JSON.stringify(c); }
  function _clon(v){ return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function _trozos(obj){
    const out = {};
    function rec(v, prof, ruta){
      if(prof === 0 || !_esObj(v)){ out[ruta.join(_SEP)] = v; return; }
      Object.keys(v).forEach(k=>rec(v[k], prof-1, ruta.concat(k)));
    }
    Object.keys(obj||{}).forEach(campo=>{
      if(campo.charAt(0) === '_') return;
      const v = obj[campo];
      if(campo === 'pos' && _esObj(v)){
        Object.keys(v).forEach(k=>{
          const p = k.split('|');
          const g = 'pos' + _SEP + (p.length === 3 ? p[0]+'|'+p[1] : k);
          (out[g] = out[g] || {})[k] = v[k];
        });
        return;
      }
      rec(v, _PROF[campo] || 0, [campo]);
    });
    return out;
  }
  function _desdeTrozos(tz){
    const out = {};
    Object.keys(tz).forEach(k=>{
      const r = k.split(_SEP);
      if(r[0] === 'pos' && r.length === 2 && _esObj(tz[k])){ out.pos = Object.assign(out.pos || {}, tz[k]); return; }
      let o = out;
      for(let i=0; i<r.length-1; i++){ if(!_esObj(o[r[i]])) o[r[i]] = {}; o = o[r[i]]; }
      o[r[r.length-1]] = tz[k];
    });
    return out;
  }
  // base/local/server sin sellar. Devuelve { out, remotos }; out solo lleva los campos de local.
  function _fusionarTrozos(base, local, server){
    local = local || {};
    const semanaDistinta = !!(local.ultimaSemanaKey && (
      (server && server.ultimaSemanaKey && server.ultimaSemanaKey !== local.ultimaSemanaKey) ||
      (base && base.ultimaSemanaKey && base.ultimaSemanaKey !== local.ultimaSemanaKey)));
    const B = _trozos(base), L = _trozos(local), S = _trozos(server);
    const res = {}; let remotos = 0;
    new Set([...Object.keys(B), ...Object.keys(L), ...Object.keys(S)]).forEach(k=>{
      const campo = k.split(_SEP)[0];
      if(!(campo in local)) return;
      let v;
      if(!base || !server || (semanaDistinta && _CAMPOS_SEMANA.includes(campo))) v = L[k];
      else if(_J(L[k]) === _J(B[k])){ v = S[k]; if(_J(S[k]) !== _J(L[k])) remotos++; }
      else v = L[k];
      if(v !== undefined) res[k] = _clon(v);
    });
    const out = _desdeTrozos(res);
    Object.keys(local).forEach(c=>{
      if(c.charAt(0) === '_' || c in out) return;
      out[c] = Array.isArray(local[c]) ? [] : (_esObj(local[c]) ? {} : local[c]);
    });
    return { out, remotos };
  }
  window._fusionarTrozos = _fusionarTrozos;
  window.fbFijarBase = function(docKey, obj){ _bases[docKey] = _clon(obj); };
  window.fbBase = function(docKey){ return _bases[docKey]; };
  window.fbGuardarSesion = async function(nombre, payload){
    try{
      // IMPORTANTE: 'semanasGuardadas' NUNCA va dentro del documento principal — crece
      // para siempre (una entrada por cada semana usada) y hace que el documento supere
      // el límite de campos indexados de Firestore ("too many index entries"), lo que
      // bloquea TODOS los guardados. Cada semana archivada se guarda en su PROPIO
      // documento aparte (colección 'semanas'), y aquí solo se guarda la lista de qué
      // semanas existen (claves), no su contenido.
      const { semanasGuardadas, ...payloadSinSemanas } = payload;
      if(semanasGuardadas && typeof semanasGuardadas === 'object'){
        const claves = Object.keys(semanasGuardadas);
        // Solo se reescriben las semanas marcadas como "sucias" (guardarFotoSemanaActual
        // las marca cada vez que archiva un cambio real) — evita reescrituras redundantes
        // sin arriesgarse a perder ediciones de una semana a la que se vuelve más tarde.
        const sucias = window._semanasSucias || new Set();
        for(const weekKey of claves){
          if(!sucias.has(weekKey)) continue;
          // La semana actual se archiva DESPUÉS, desde lo fusionado (principal manda)
          if(weekKey === payloadSinSemanas.ultimaSemanaKey) continue;
          const rArch = await window.fbGuardarSemanaArchivada(weekKey, semanasGuardadas[weekKey]);
          // Si NO se pudo archivar esa semana, no se continúa ni se marca como hecha:
          // seguir y sobrescribir "principal" borraría la única copia de esa semana.
          if(!rArch || !rArch.ok){
            return { ok:false, reason:'error', message:'No se pudo archivar la semana '+weekKey };
          }
          sucias.delete(weekKey);
        }
        payloadSinSemanas.clavesSemanasArchivadas = claves;
      }
      const clean = _aplicarFechaAClaves(JSON.parse(JSON.stringify(payloadSinSemanas)));
      // "too many index entries": Firestore indexa cada clave de un mapa. Con
      // merge:true, campos como 'data'/'pos' se FUSIONAN con lo que ya había en vez de
      // sustituirse — y como cada semana usada añade claves fechadas nuevas que nunca
      // se borran, el documento crece para siempre hasta romper el límite de Firestore
      // y bloquear TODOS los guardados (esto es justo lo que pasó).
      // Arreglo: en vez de merge:true (fusión profunda de TODO), se usa mergeFields
      // listando exactamente los campos que se envían — así cada uno de esos campos se
      // SUSTITUYE por completo (sin arrastrar claves viejas), mientras que cualquier
      // campo que NO se envía en este guardado (como 'porteros', que se escribe aparte
      // con fbTogglePortero a propósito) se queda intacto, igual que con merge:true.
      const camposAEnviar = Object.keys(clean).concat(['_nombre','_ts']);
      // Borrar PRIMERO el campo problemático (si sigue ahí de antes de este arreglo) —
      // si se deja para después, el propio guardado de abajo chocaría con el mismo
      // límite antes de llegar a poder quitarlo (merge:true no toca lo que no se envía,
      // así que el campo grande seguiría estando ahí y contando para el límite).
      if(!window._semanasGuardadasYaLimpiadaDeDoc){
        try{
          await db.collection('sesiones').doc(nombre).update({
            semanasGuardadas: firebase.firestore.FieldValue.delete()
          });
          window._semanasGuardadasYaLimpiadaDeDoc = true;
        }catch(e2){
          // Si el documento no existía todavía o el campo no estaba, no pasa nada —
          // pero si falla por CUALQUIER otro motivo, lo intentamos igual una vez más
          // la próxima vez (no marcamos como limpiado)
        }
      }
      const _ref = db.collection('sesiones').doc(nombre);
      const local = JSON.parse(JSON.stringify(payloadSinSemanas));
      let fusion = local, remotos = 0;
      const sucias2 = window._semanasSucias;
      let fotoAct = null;
      await db.runTransaction(async tx=>{
        const snap = await tx.get(_ref);
        const server = snap.exists ? _reconstruirDesdePorEq(snap.data()) : null;
        // La semana cambió con la app abierta (p. ej. preparada el sábado y guardada el lunes):
        // la base de esa semana es la de su documento semanas/{key}, no la de principal de
        // la semana anterior (si no, se pisaba lo que el otro usuario ya había metido).
        let b = _bases[nombre];
        if(b && server && local.ultimaSemanaKey && server.ultimaSemanaKey === local.ultimaSemanaKey
           && b.ultimaSemanaKey !== local.ultimaSemanaKey && _bases['semana:'+local.ultimaSemanaKey]){
          b = Object.assign({}, b, _clon(_bases['semana:'+local.ultimaSemanaKey]), { ultimaSemanaKey: local.ultimaSemanaKey });
        }
        const r = _fusionarTrozos(b, local, server);
        fusion = r.out; remotos = r.remotos;
        const cleanF = _aplicarFechaAClaves(JSON.parse(JSON.stringify(fusion)));
        tx.set(_ref, { ...cleanF, _nombre: nombre, _ts: firebase.firestore.FieldValue.serverTimestamp() },
               { mergeFields: Object.keys(cleanF).concat(['_nombre','_ts']) });
        // Archivo de la semana actual = lo fusionado, en la MISMA transacción (antes iba
        // aparte y una escritura lenta de otro dispositivo podía llegar tarde y pisarlo)
        fotoAct = null;
        const kAct = fusion.ultimaSemanaKey;
        if(nombre === 'principal' && kAct && sucias2 && sucias2.has(kAct)){ // las copias (Auto/manual) no tocan semanas/
          fotoAct = {};
          _CAMPOS_FOTO.forEach(c=>{ if(c in fusion) fotoAct[c] = fusion[c]; });
          const fa = JSON.parse(JSON.stringify(fotoAct));
          tx.set(db.collection('semanas').doc(kAct), { ...fa, _weekKey: kAct, _ts: firebase.firestore.FieldValue.serverTimestamp() },
                 { mergeFields: Object.keys(fa).concat(['_weekKey','_ts']) });
        }
      });
      _bases[nombre] = _clon(fusion);
      if(fotoAct){ sucias2.delete(fusion.ultimaSemanaKey); _bases['semana:'+fusion.ultimaSemanaKey] = _clon(fotoAct); }
      return { ok:true, fusion, remotos };
    }catch(e){
      console.error('fbGuardarSesion error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Guarda la foto de UNA semana archivada en su propio documento — evita que el
  // documento principal crezca sin límite con cada semana nueva usada.
  // Escritura directa (sin fusión): mergeFields sustituye por completo cada campo
  // enviado, para no acumular claves fechadas viejas sin límite.
  const _CAMPOS_FOTO = ['data','pos','promInfo','multiEq','modoPartido','modoDescanso','tipoPartido','primerEquipoJugadores','notas','origen','historicoJugador','rivales'];
  async function _escribirSemana(weekKey, foto){
    try{
      const clean = JSON.parse(JSON.stringify(foto));
      await db.collection('semanas').doc(weekKey).set({
        ...clean, _weekKey: weekKey, _ts: firebase.firestore.FieldValue.serverTimestamp()
      }, { mergeFields: Object.keys(clean).concat(['_weekKey','_ts']) });
      return { ok:true };
    }catch(e){
      console.error('_escribirSemana error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  }
  // base (opcional): estado del que parte 'snapshot'. Sin base se usa la última leída.
  window.fbGuardarSemanaArchivada = async function(weekKey, snapshot, base){
    try{
      const local = JSON.parse(JSON.stringify(snapshot));
      const _ref = db.collection('semanas').doc(weekKey);
      const b = base !== undefined ? base : _bases['semana:'+weekKey];
      let fusion = local, remotos = 0;
      await db.runTransaction(async tx=>{
        const snap = await tx.get(_ref);
        const r = _fusionarTrozos(b, local, snap.exists ? snap.data() : null);
        fusion = r.out; remotos = r.remotos;
        tx.set(_ref, { ...fusion, _weekKey: weekKey, _ts: firebase.firestore.FieldValue.serverTimestamp() },
               { mergeFields: Object.keys(fusion).concat(['_weekKey','_ts']) });
      });
      _bases['semana:'+weekKey] = _clon(fusion);
      return { ok:true, fusion, remotos };
    }catch(e){
      console.error('fbGuardarSemanaArchivada error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Carga la foto de una semana archivada concreta
  window.fbCargarSemanaArchivada = async function(weekKey){
    try{
      const snap = await db.collection('semanas').doc(weekKey).get();
      if(!snap.exists) return { ok:false, reason:'not_found' };
      return { ok:true, data: snap.data() };
    }catch(e){
      console.error('fbCargarSemanaArchivada error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Cargar sesión desde Firebase
  // Puede haber quedado un residuo del guardado dividido por equipo (data_por_eq /
  // prominfo_por_eq) de una versión anterior que luego se revirtió. Si existe y tiene
  // contenido, hay que RECONSTRUIR 'data'/'promInfo' a partir de ahí — es la copia real
  // y más reciente de los datos; el campo plano 'data' puede haber quedado vacío/desfasado.
  function _reconstruirDesdePorEq(raw){
    const out = { ...raw };
    if(raw.data_por_eq && typeof raw.data_por_eq === 'object' && Object.keys(raw.data_por_eq).length){
      out.data = raw.data_por_eq;
      delete out.data_por_eq;
    }
    if(raw.prominfo_por_eq && typeof raw.prominfo_por_eq === 'object' && Object.keys(raw.prominfo_por_eq).length){
      out.promInfo = raw.prominfo_por_eq;
      delete out.prominfo_por_eq;
    }
    return _quitarFechaDeClaves(out);
  }
  window.fbCargarSesion = async function(nombre){
    try{
      const snap = await db.collection('sesiones').doc(nombre).get();
      if(!snap.exists){
        return { ok:false, reason:'not_found', message:'La sesión no existe en Firebase.' };
      }
      const raw = snap.data();
      const _d = _reconstruirDesdePorEq(raw);
      _bases[nombre] = _clon(_d);
      return { ok:true, data: _d };
    }catch(e){
      console.error('fbCargarSesion error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Listar sesiones guardadas
  window.fbListarSesiones = async function(){
    try{
      const snap = await db.collection('sesiones').get();
      return { ok:true, data:snap.docs.map(d=>({id:d.id, ...d.data()})) };
    }catch(e){
      console.error('fbListarSesiones error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e), data:[] };
    }
  };
  // Eliminar sesión
  window.fbEliminarSesion = async function(nombre){
    try{
      await db.collection('sesiones').doc(nombre).delete();
      return { ok:true };
    }catch(e){
      console.error('fbEliminarSesion error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Lectura rápida SOLO para comparar cuántos jugadores hay ahora mismo en el servidor,
  // justo antes de guardar — así se detecta si OTRA pestaña/dispositivo tiene datos más
  // completos que los que esta pestaña está a punto de guardar (y evitar pisarlos).
  window.fbContarJugadoresServidor = async function(){
    try{
      const snap = await db.collection('sesiones').doc('principal').get();
      if(!snap.exists) return { ok:true, total: 0 };
      const plantillasSrv = snap.data().plantillas || {};
      const total = Object.values(plantillasSrv).reduce((acc,arr)=>acc+(Array.isArray(arr)?arr.length:0), 0);
      return { ok:true, total };
    }catch(e){
      console.error('fbContarJugadoresServidor error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Copia de seguridad DIARIA automática — independiente del guardado normal, en una
  // colección aparte ('backups'). Si algo rompe la sesión principal, aquí queda un
  // punto de recuperación de cada día. Se sobreescribe si se llama varias veces el
  // mismo día (no crece sin límite), pero los días anteriores NUNCA se tocan.
  window.fbGuardarBackupDiario = async function(payload){
    try{
      const hoy = new Date().toISOString().slice(0,10); // 'YYYY-MM-DD'
      const clean = _aplicarFechaAClaves(JSON.parse(JSON.stringify(payload)));
      await db.collection('backups').doc(hoy).set({
        ...clean,
        _fecha: hoy,
        _ts: firebase.firestore.FieldValue.serverTimestamp()
      });
      return { ok:true };
    }catch(e){
      console.error('fbGuardarBackupDiario error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Copia de seguridad justo ANTES de una acción destructiva (Borrar todo, Borrar
  // definitivo de un jugador). Se guardan las últimas 5 en rotación (pre_accion_0..4),
  // así siempre hay un paso atrás disponible sin esperar al backup diario.
  window.fbGuardarBackupPreAccion = async function(payload, etiqueta){
    try{
      const clean = _aplicarFechaAClaves(JSON.parse(JSON.stringify(payload)));
      let contador = 0;
      try{ contador = parseInt(localStorage.getItem('rm_backup_pre_accion_contador')||'0', 10) || 0; }catch(e){}
      const slot = 'pre_accion_' + (contador % 5);
      try{ localStorage.setItem('rm_backup_pre_accion_contador', String(contador+1)); }catch(e){}
      await db.collection('backups').doc(slot).set({
        ...clean,
        _etiqueta: etiqueta || '',
        _fechaHora: new Date().toISOString(),
        _ts: firebase.firestore.FieldValue.serverTimestamp()
      });
      return { ok:true };
    }catch(e){
      console.error('fbGuardarBackupPreAccion error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Listar backups disponibles (para poder restaurar uno concreto si hace falta)
  window.fbListarBackups = async function(){
    try{
      const snap = await db.collection('backups').orderBy('_fecha','desc').limit(30).get();
      return { ok:true, data: snap.docs.map(d=>d.id) };
    }catch(e){
      console.error('fbListarBackups error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e), data:[] };
    }
  };
  // ── Temporadas: guardar/cargar la lista completa (nombre, activa, payload de cada una) ──
  window.fbGuardarTemporadas = async function(temporadasArr, temporadaActualId){
    try{
      const clean = JSON.parse(JSON.stringify(temporadasArr));
      await db.collection('config').doc('temporadas').set({
        temporadas: clean,
        temporadaActual: temporadaActualId,
        _ts: firebase.firestore.FieldValue.serverTimestamp()
      });
      return { ok:true };
    }catch(e){
      console.error('fbGuardarTemporadas error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  window.fbCargarTemporadas = async function(){
    try{
      const snap = await db.collection('config').doc('temporadas').get();
      if(!snap.exists) return { ok:true, temporadas: [], temporadaActual: null };
      const d = snap.data();
      return { ok:true, temporadas: d.temporadas||[], temporadaActual: d.temporadaActual||null };
    }catch(e){
      console.error('fbCargarTemporadas error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e), temporadas:[], temporadaActual:null };
    }
  };
  // Cargar un backup concreto por fecha ('YYYY-MM-DD')
  window.fbCargarBackup = async function(fecha){
    try{
      const snap = await db.collection('backups').doc(fecha).get();
      if(!snap.exists) return { ok:false, reason:'not_found', message:'No hay backup de ese día.' };
      return { ok:true, data: _quitarFechaDeClaves(snap.data()) };
    }catch(e){
      console.error('fbCargarBackup error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Escuchar cambios EN VIVO de una sesión (de otros dispositivos/pestañas).
  // callback(data) se llama cada vez que hay un cambio confirmado en el servidor
  // que NO viene de una escritura pendiente nuestra (evita reaccionar a nuestro propio guardado).
  window.fbEscucharSesion = function(nombre, callback){
    return db.collection('sesiones').doc(nombre)
      .onSnapshot({ includeMetadataChanges: true }, (snap) => {
        if(!snap.exists) return;
        if(snap.metadata.hasPendingWrites) return; // es nuestra propia escritura local, ignorar
        callback(_reconstruirDesdePorEq(snap.data()));
      }, (err) => {
        console.error('fbEscucharSesion error:', err);
      });
  };
  // Marcar/desmarcar portero de forma ATÓMICA — no depende del guardado general (buildPayload),
  // así nunca se pisa aunque otra persona esté guardando algo distinto en ese mismo instante.
  window.fbTogglePortero = async function(nombre, marcar){
    try{
      const ref = db.collection('sesiones').doc('principal');
      const cambio = marcar
        ? firebase.firestore.FieldValue.arrayUnion(nombre)
        : firebase.firestore.FieldValue.arrayRemove(nombre);
      await ref.set({ porteros: cambio }, { merge: true });
      return { ok:true };
    }catch(e){
      console.error('fbTogglePortero error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // Sobrescribe la lista de porteros entera (para "Borrar todo" u otras operaciones masivas)
  window.fbSetPorterosCompleto = async function(arr){
    try{
      await db.collection('sesiones').doc('principal').set({ porteros: arr }, { merge: true });
      return { ok:true };
    }catch(e){
      console.error('fbSetPorterosCompleto error:', e);
      return { ok:false, reason:'error', error:e, message:fbErrorMsg(e) };
    }
  };
  // ══ PERFILES Y BLOQUEO POR EQUIPO ══
  // config/perfiles: { perfiles: { email: [equipos] } }
  // config/bloqueos: { locks: { EQUIPO: {owner, email, ts} }, peticion: {de, email, para, equipos, ts, estado} }
  const _refBloq = db.collection('config').doc('bloqueos');
  window.fbCargarPerfiles = async function(){
    try{
      const snap = await db.collection('config').doc('perfiles').get();
      const d = snap.exists ? snap.data() : {};
      return { ok:true, perfiles: d.perfiles || {}, usuarios: Array.isArray(d.usuarios) ? d.usuarios : [] };
    }catch(e){ return { ok:false, reason:'error', message:fbErrorMsg(e), perfiles:{}, usuarios:[] }; }
  };
  // Apunta el email en la lista de usuarios conocidos (para que salga en Perfiles)
  window.fbRegistrarUsuario = async function(email){
    try{
      if(!email) return { ok:false };
      await db.collection('config').doc('perfiles').set({ usuarios: firebase.firestore.FieldValue.arrayUnion(email) }, { merge: true });
      return { ok:true };
    }catch(e){ return { ok:false, reason:'error', message:fbErrorMsg(e) }; }
  };
  window.fbGuardarPerfiles = async function(perfiles){
    try{
      // mergeFields: sustituye 'perfiles' entero sin borrar la lista de 'usuarios'
      await db.collection('config').doc('perfiles').set({ perfiles: JSON.parse(JSON.stringify(perfiles)), _ts: firebase.firestore.FieldValue.serverTimestamp() }, { mergeFields: ['perfiles','_ts'] });
      return { ok:true };
    }catch(e){ return { ok:false, reason:'error', message:fbErrorMsg(e) }; }
  };
  // Toma los equipos pedidos que estén libres, caducados o ya sean míos (o todos si forzar).
  window.fbTomarEquipos = async function(miId, email, equipos, ttl, forzar){
    try{
      return await db.runTransaction(async tx=>{
        const snap = await tx.get(_refBloq);
        const d = snap.exists ? snap.data() : {};
        const locks = Object.assign({}, d.locks || {});
        const ahora = Date.now(), mios = [], ocupados = {};
        equipos.forEach(eq=>{
          const l = locks[eq];
          if(forzar || !l || !l.owner || l.owner === miId || ahora - (l.ts||0) > ttl){
            locks[eq] = { owner: miId, email: email||'', ts: ahora }; mios.push(eq);
          } else ocupados[eq] = { owner: l.owner, email: l.email||'' };
        });
        tx.set(_refBloq, { locks, peticion: d.peticion || null });
        return { ok:true, mios, ocupados };
      });
    }catch(e){ console.error('fbTomarEquipos error:', e); return { ok:false, reason:'error', message:fbErrorMsg(e) }; }
  };
  // Suelta mis equipos (todos, o solo 'equipos'); si 'paraId' se ceden directamente a ese dispositivo.
  window.fbSoltarEquipos = async function(miId, equipos, paraId, paraEmail){
    try{
      await db.runTransaction(async tx=>{
        const snap = await tx.get(_refBloq);
        const d = snap.exists ? snap.data() : {};
        const locks = Object.assign({}, d.locks || {});
        Object.keys(locks).forEach(eq=>{
          if(!locks[eq] || locks[eq].owner !== miId) return;
          if(equipos && !equipos.includes(eq)) return;
          if(paraId) locks[eq] = { owner: paraId, email: paraEmail||'', ts: Date.now() };
          else delete locks[eq];
        });
        let pet = d.peticion || null;
        if(pet && pet.para === miId && paraId) pet = Object.assign({}, pet, { estado: 'aceptada' });
        tx.set(_refBloq, { locks, peticion: pet });
      });
      return { ok:true };
    }catch(e){ return { ok:false, reason:'error', message:fbErrorMsg(e) }; }
  };
  window.fbPedirControl = async function(peticion){
    try{
      await _refBloq.set({ peticion: Object.assign({}, peticion, { ts: Date.now(), estado: 'pendiente' }) }, { merge: true });
      return { ok:true };
    }catch(e){ return { ok:false, reason:'error', message:fbErrorMsg(e) }; }
  };
  window.fbResponderPeticion = async function(estado){
    try{
      const snap = await _refBloq.get();
      const pet = snap.exists ? snap.data().peticion : null;
      if(pet) await _refBloq.set({ peticion: Object.assign({}, pet, { estado }) }, { merge: true });
      return { ok:true };
    }catch(e){ return { ok:false, reason:'error', message:fbErrorMsg(e) }; }
  };
  window.fbEscucharBloqueos = function(callback){
    return _refBloq.onSnapshot(snap=>callback(snap.exists ? snap.data() : {}), err=>console.error('fbEscucharBloqueos error:', err));
  };
  // (firebase-ready ahora se dispara desde onAuthStateChanged tras login)

} catch (errorInicial) {
  // ── Firebase no se pudo inicializar (librerías bloqueadas, red, config, etc.) ──
  // Nunca dejamos las funciones sin definir: así el resto de la app no revienta
  // con "window.fbLogin is not a function", y el usuario ve un mensaje claro.
  console.error('[Firebase] No se pudo inicializar:', errorInicial);
  const MSG = 'No se pudo conectar con el servidor (Firebase). Revisa tu conexión o si algún bloqueador de anuncios/privacidad está impidiendo cargar gstatic.com, y recarga la página.';
  window._fbReady = false;
  window.fbLogin = async function(){ return { ok:false, message: MSG }; };
  window.fbLogout = _fbStub(MSG);
  window.fbGuardarSesion = _fbStub(MSG);
  window.fbContarCamposResiduales = async function(){ return { ok:false, campos:[], message:MSG }; };
  window.fbLimpiarCamposResiduales = _fbStub(MSG);
  window.fbCargarSesion = _fbStub(MSG);
  window.fbListarSesiones = _fbStub(MSG);
  window.fbEliminarSesion = _fbStub(MSG);
  window.fbContarJugadoresServidor = _fbStub(MSG);
  window.fbGuardarBackupDiario = _fbStub(MSG);
  window.fbGuardarBackupPreAccion = _fbStub(MSG);
  window.fbListarBackups = _fbStub(MSG);
  window.fbGuardarTemporadas = _fbStub(MSG);
  window.fbCargarTemporadas = async function(){ return { ok:false, temporadas:[], temporadaActual:null, message:MSG }; };
  window.fbCargarBackup = _fbStub(MSG);
  window.fbEscucharSesion = function(){ return function(){}; }; // no-op: devuelve un "cancelar" vacío
  window.fbTogglePortero = _fbStub(MSG);
  window.fbSetPorterosCompleto = _fbStub(MSG);
  window.fbCargarPerfiles = async function(){ return { ok:false, perfiles:{}, message:MSG }; };
  window.fbGuardarPerfiles = _fbStub(MSG);
  window.fbRegistrarUsuario = _fbStub(MSG);
  window.fbTomarEquipos = _fbStub(MSG);
  window.fbSoltarEquipos = _fbStub(MSG);
  window.fbPedirControl = _fbStub(MSG);
  window.fbResponderPeticion = _fbStub(MSG);
  window.fbEscucharBloqueos = function(){ return function(){}; };
}
