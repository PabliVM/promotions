// ── campograma-temporadas.js — Gestión de temporadas y persistencia ──
// ══════════════════════════════════════════════════
// PERSISTENCIA — localStorage
// ══════════════════════════════════════════════════
// Aviso de emergencia reforzado: exige escribir la palabra CONFIRMAR (no un solo
// clic) antes de poder saltarse el freno y guardar datos que parecen incompletos.
// Esto es justo lo que faltaba: un clic de más con las prisas ya sobrescribió datos
// buenos una vez — escribir la palabra entera obliga a pararse a pensarlo.
function abrirConfirmarConTexto(msg, onConfirmar){
  const overlay = mk('div','');
  overlay.id = 'confirmar-texto-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10500;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(4px);';
  const box = mk('div','');
  box.style.cssText = 'width:100%;max-width:420px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,.3);';
  const hdr = mk('div','');
  hdr.style.cssText = 'background:#dc2626;padding:16px 18px;';
  hdr.innerHTML = `<div style="font-family:'Segoe UI',sans-serif;font-size:14px;font-weight:800;color:#fff;">⚠️ Confirmación necesaria</div>`;
  const body = mk('div','');
  body.style.cssText = 'padding:18px;';
  const p = mk('div','');
  p.style.cssText = 'font-family:\'Segoe UI\',sans-serif;font-size:13px;color:#1a1d23;line-height:1.5;margin-bottom:14px;';
  p.textContent = msg;
  body.appendChild(p);
  const p2 = mk('div','');
  p2.style.cssText = 'font-family:\'Segoe UI\',sans-serif;font-size:12px;color:#5a6170;margin-bottom:8px;';
  p2.innerHTML = 'Escribe <strong>CONFIRMAR</strong> para guardar de todas formas:';
  body.appendChild(p2);
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.autocomplete = 'off';
  inp.style.cssText = 'width:100%;padding:10px 12px;border-radius:10px;border:1.5px solid #dfe1e6;font-family:\'Segoe UI\',sans-serif;font-size:14px;color:#1a1d23;margin-bottom:16px;box-sizing:border-box;text-transform:uppercase;';
  body.appendChild(inp);
  const btnRow = mk('div','');
  btnRow.style.cssText = 'display:flex;gap:8px;';
  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancelar (no guardar)';
  cancelBtn.style.cssText = 'flex:1;padding:11px;border-radius:10px;border:1px solid #dfe1e6;background:transparent;color:#5a6170;font-family:\'Segoe UI\',sans-serif;font-size:13px;font-weight:700;cursor:pointer;';
  const okBtn = document.createElement('button');
  okBtn.textContent = 'Guardar igualmente';
  okBtn.disabled = true;
  okBtn.style.cssText = 'flex:1;padding:11px;border-radius:10px;border:none;background:#d1d5db;color:#fff;font-family:\'Segoe UI\',sans-serif;font-size:13px;font-weight:700;cursor:not-allowed;';
  btnRow.appendChild(cancelBtn); btnRow.appendChild(okBtn);
  body.appendChild(btnRow);
  box.appendChild(hdr); box.appendChild(body);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  function cerrar(){ overlay.remove(); }
  inp.addEventListener('input', ()=>{
    const ok = inp.value.trim().toUpperCase() === 'CONFIRMAR';
    okBtn.disabled = !ok;
    okBtn.style.background = ok ? '#dc2626' : '#d1d5db';
    okBtn.style.cursor = ok ? 'pointer' : 'not-allowed';
  });
  cancelBtn.onclick = cerrar;
  overlay.onclick = (e)=>{ if(e.target===overlay) cerrar(); };
  okBtn.onclick = ()=>{ if(okBtn.disabled) return; cerrar(); onConfirmar(); };
  inp.focus();
}
// ── Helpers de timestamp ──
function fmtTS(d){
  const dd=String(d.getDate()).padStart(2,'0');
  const mo=String(d.getMonth()+1).padStart(2,'0');
  const yy=String(d.getFullYear()).slice(2);
  const hh=String(d.getHours()).padStart(2,'0');
  const mm=String(d.getMinutes()).padStart(2,'0');
  return dd+'/'+mo+'/'+yy+' '+hh+':'+mm;
}
function updateSaveTS(label){
  const el=document.getElementById('save-ts');
  if(el) el.textContent=label;
}
// Payload completo para guardar
// Timestamp del último guardado MANUAL
var _lastManualTS = null;
function buildPayload(manualSave=false){
  if(manualSave) _lastManualTS = new Date().toISOString();
  return {
    data,pos,plantillas,origen,colNames,extraZonas,promInfo,multiEq,fechas:FECHAS,notas:window._notasData||{},movimientos,
    historicoJugador,
    modoUYL, listaUYL, listaUYLExcl: window.listaUYLExcl||[], tipoPartido, tiposConfig, modoDescanso,
    modoPartido, primerEquipoJugadores, rivales: window.rivales||{},
    semanasGuardadas: _semanasGuardadas,
    ultimaSemanaKey: _semanaKeyActual,
    ts: _lastManualTS
    // 'porteros' NO va aquí a propósito: se guarda con fbTogglePortero (escritura atómica),
    // así nunca se pisa aunque otra persona esté guardando algo distinto a la vez.
  };
}
// Autoguardado silencioso — guarda datos, NO toca el timestamp
var _autoSaveTimer=null;
var _guardadoVersion = 0; // se incrementa en cada cambio local
window._hayGuardadoPendiente = false; // true desde que hay un cambio local hasta que se confirma en Firebase
// ¿La semana que se está viendo/editando ahora mismo es de verdad la semana real de
// HOY? Si no, cualquier guardado debe ir al documento de ESA semana, nunca a
// "principal" (que representa solo la sesión en vivo de hoy).
function claveSemanaHoy(){
  const hoy = new Date();
  const dow = hoy.getDay();
  const diff = dow===0 ? -6 : 1-dow;
  const lun = new Date(hoy); lun.setDate(hoy.getDate()+diff);
  return lun.getFullYear()+'-'+String(lun.getMonth()+1).padStart(2,'0')+'-'+String(lun.getDate()).padStart(2,'0');
}
function esSemanaActualDeVerdad(){
  return claveSemanaHoy() === _semanaKeyActual;
}
function autoGuardar(){
  // Durante un cambio de semana los datos en memoria y la clave de semana no coinciden
  // todavía: guardar ahora escribiría los datos de una semana en el documento de otra.
  if(window._cambiandoSemana){ setTimeout(autoGuardar, 400); return; }
  _guardadoVersion++;
  window._hayGuardadoPendiente = true;
  // Cualquier edición actualiza la "foto" de la semana que se está viendo AHORA MISMO
  // (con los datos en vivo, no una foto vieja) y la marca como "sucia" para que se
  // archive de verdad en su propio documento de Firebase. Antes esto solo pasaba al
  // cambiar de semana con el calendario; si editabas una semana PASADA sin volver a
  // cambiar de semana, el cambio se guardaba en "principal" pero nunca se archivaba
  // en el sitio real de esa semana — y se perdía al recargar.
  if(typeof guardarFotoSemanaActual === 'function') guardarFotoSemanaActual();
  clearTimeout(_autoSaveTimer);
  _autoSaveTimer=setTimeout(window._tareaGuardado = async ()=>{
    window._tareaGuardado = null;
    if(window._cambiandoSemana){ autoGuardar(); return; }
    const miVersion = _guardadoVersion; // versión en el momento de EMPEZAR a guardar esto
    try{
      const _saltarFreno = window._saltarFrenoGuardado;
      window._saltarFrenoGuardado = false; // se consume una sola vez
      const _sinConteo = window._sinConteoServidor;
      window._sinConteoServidor = false;
      // ── FRENO DE EMERGENCIA (memoria local de esta pestaña) ──
      if(!_saltarFreno && typeof hayQueFrenarGuardado === 'function' && hayQueFrenarGuardado()){
        if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
        // Copia de seguridad automática JUSTO en el momento en que se detecta la caída
        // — así queda guardado el "último estado antes de la sospecha" aparte, tanto si
        // luego confirmas como si no. No sustituye al aviso, es una red extra.
        if(typeof window.fbGuardarBackupPreAccion === 'function'){
          window.fbGuardarBackupPreAccion(buildPayload(false), 'Antes de una caída brusca detectada por el freno');
        }
        if(!window._frenoYaAvisado){
          window._frenoYaAvisado = true;
          abrirConfirmarConTexto(
            'Se han detectado MUCHOS MENOS jugadores (o el campo vacío de golpe). Esto puede indicar un fallo — el guardado automático se ha PARADO para no sobreescribir datos buenos. Se ha guardado una copia de seguridad del estado justo antes de esto, por si acaso.',
            ()=>{
              window._frenoYaAvisado = false;
              fijarTotalJugadoresConocido(); // aceptar el nuevo estado como bueno
              window._saltarFrenoGuardado = true; // el reintento SÍ debe guardar de verdad
              autoGuardar(); // reintentar ya sin freno
            }
          );
        }
        return;
      }
      // ── FRENO DE EMERGENCIA (contra el SERVIDOR, no solo esta pestaña) ──
      // Cubre el caso de tener otra pestaña/dispositivo abierto con datos buenos: si el
      // servidor tiene bastantes MÁS jugadores que los que esta pestaña va a guardar,
      // parar y avisar en vez de pisarlos.
      const totalASalvar = EQUIPOS.reduce((acc,eq)=>acc+(plantillas[eq]||[]).length, 0);
      if(!_saltarFreno && !_sinConteo && typeof window.fbContarJugadoresServidor === 'function' && totalASalvar >= 0){
        const chk = await window.fbContarJugadoresServidor();
        if(chk && chk.ok && chk.total > 5 && totalASalvar < chk.total * 0.5){
          if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
          if(typeof window.fbGuardarBackupPreAccion === 'function'){
            window.fbGuardarBackupPreAccion(buildPayload(false), 'Antes de un posible choque con otra pestaña/dispositivo');
          }
          if(!window._frenoYaAvisado){
            window._frenoYaAvisado = true;
            abrirConfirmarConTexto(
              'El servidor tiene bastantes MÁS jugadores ('+chk.total+') que los que esta pestaña va a guardar ('+totalASalvar+'). Puede que tengas otra pestaña/dispositivo con datos más completos. El guardado se ha PARADO para no pisarlos.',
              ()=>{
                window._frenoYaAvisado = false;
                fijarTotalJugadoresConocido();
                window._saltarFrenoGuardado = true; // el reintento SÍ debe guardar de verdad
                autoGuardar();
              }
            );
          }
          return;
        }
      }
      const payload=JSON.parse(JSON.stringify(buildPayload(false))); // copia: lo enviado (base de la fusión)
      // Si NO estamos viendo/editando la semana real de HOY (por ejemplo, navegaste a
      // otra semana con el calendario para consultarla o retocarla), el guardado va
      // DIRECTO al documento de ESA semana — nunca a "principal". "principal" debe
      // representar SIEMPRE solo la semana real de hoy; si se contamina con otra
      // semana que estabas mirando, el próximo arranque de la app se lía intentando
      // reconciliarlo y puede acabar sobrescribiendo datos buenos con una versión
      // vieja (esto causó una pérdida real de una copia ya guardada).
      if(!esSemanaActualDeVerdad() && typeof window.fbGuardarSemanaArchivada === 'function' && _semanaKeyActual){
        const snapshot = JSON.parse(JSON.stringify({
          data, pos, promInfo, multiEq, modoPartido, modoDescanso, tipoPartido,
          primerEquipoJugadores, notas: window._notasData||{}, origen, historicoJugador, rivales: window.rivales||{}
        }));
        const _keyGuardada = _semanaKeyActual;
        window.fbGuardarSemanaArchivada(_keyGuardada, snapshot).then(res=>{
          if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
          if(res && res.ok){
            if(res.remotos && _keyGuardada === _semanaKeyActual && typeof aplicarFusionLocal === 'function'
               && aplicarFusionLocal(res.fusion, snapshot)){ render(); }
            ocultarAvisoGuardadoFallido();
            if(window._semanasSucias) window._semanasSucias.delete(_keyGuardada);
          } else {
            mostrarAvisoGuardadoFallido();
            _programarReintentoGuardado();
          }
        });
        return;
      }
      // localStorage desactivado — solo Firebase
      // Sync Firebase — siempre en sesión 'principal', con reintentos si falla
      // (por ejemplo, un corte breve de conexión) — antes, si fallaba una vez, se
      // quedaba así sin más y el cambio podía perderse en silencio.
      if(window._fbReady){
        // El autoguardado va SIEMPRE a 'principal' (lo que se abre al arrancar). Antes
        // seguía a la última sesión guardada/cargada a mano, y esos cambios se perdían
        // al cerrar la página porque al abrir se carga 'principal'.
        _fbSesionActiva = 'principal';
        intentarGuardarConReintentos('principal', payload, miVersion, 0);
      } else {
        if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
      }
    }catch(e){
      console.warn('autoGuardar error:', e);
      if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
    }
  },1500); // 1.5s debounce para no saturar Firestore
}
// Intenta guardar en Firebase; si falla, reintenta con espera creciente (1s, 3s, 8s).
// Si tras 3 intentos sigue fallando, avisa de forma PERSISTENTE (no un toast que
// desaparece) para que el usuario sepa que ese cambio concreto no se ha guardado.
function intentarGuardarConReintentos(sesion, payload, miVersion, intento){
  window.fbGuardarSesion(sesion, payload).then(res=>{
    if(res && res.ok){
      console.log('✓ Auto-sync Firebase:', sesion);
      window._principalSinGuardar = false;
      if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
      // Traer a pantalla lo que el otro perfil guardó (solo trozos que no he vuelto a tocar)
      if(res.remotos && payload.ultimaSemanaKey === _semanaKeyActual && typeof aplicarFusionLocal === 'function'
         && aplicarFusionLocal(res.fusion, payload)){
        if(typeof fijarTotalJugadoresConocido === 'function') fijarTotalJugadoresConocido();
        render();
      }
      ocultarAvisoGuardadoFallido();
      // Actualizar la referencia de "último estado bueno conocido" — así el freno solo
      // salta ante una CAÍDA BRUSCA respecto al guardado anterior, no se acumula si vas
      // vaciando el campo poco a poco a lo largo del día (eso es normal).
      if(typeof fijarTotalJugadoresConocido === 'function') fijarTotalJugadoresConocido();
      return;
    }
    console.warn('Auto-sync Firebase error (intento '+(intento+1)+'):', res && res.message);
    if(intento < 3){
      const espera = [1000, 3000, 8000][intento] || 8000;
      setTimeout(()=>intentarGuardarConReintentos(sesion, payload, miVersion, intento+1), espera);
    } else {
      if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
      window._principalSinGuardar = true;
      mostrarAvisoGuardadoFallido();
      _programarReintentoGuardado();
    }
  }).catch(e=>{
    console.warn('Auto-sync Firebase excepción (intento '+(intento+1)+'):', e);
    if(intento < 3){
      const espera = [1000, 3000, 8000][intento] || 8000;
      setTimeout(()=>intentarGuardarConReintentos(sesion, payload, miVersion, intento+1), espera);
    } else {
      if(_guardadoVersion === miVersion) window._hayGuardadoPendiente = false;
      window._principalSinGuardar = true;
      mostrarAvisoGuardadoFallido();
      _programarReintentoGuardado();
    }
  });
}
// Sin conexión: seguir reintentando (antes se rendía tras 3 intentos y el cambio se
// perdía; además, al marcarse "sin pendientes", la recarga automática del lunes lo tiraba)
var _reintentoGuardadoTimer = null;
function _programarReintentoGuardado(){
  window._hayGuardadoPendiente = true;
  window._reintentoGuardadoActivo = true;
  clearTimeout(_reintentoGuardadoTimer);
  _reintentoGuardadoTimer = setTimeout(_reintentarGuardado, 10000);
}
// Semanas que no se ven ahora (pasadas/futuras) con cambios sin subir: subirlas a su documento
async function _subirSemanasPendientes(){
  const s = window._semanasSucias;
  if(!s || !s.size || typeof window.fbGuardarSemanaArchivada !== 'function') return true;
  let ok = true;
  for(const k of Array.from(s)){
    if(k === _semanaKeyActual || k === claveSemanaHoy()) continue; // la que se ve la guarda autoGuardar; la de hoy va en principal
    const foto = _semanasGuardadas[k];
    if(!foto){ s.delete(k); continue; }
    const r = await window.fbGuardarSemanaArchivada(k, foto);
    if(r && r.ok) s.delete(k); else ok = false;
  }
  return ok;
}
async function _reintentarGuardado(){
  clearTimeout(_reintentoGuardadoTimer);
  const ok = await _subirSemanasPendientes();
  if(window._hayGuardadoPendiente) autoGuardar();
  if(!ok) _programarReintentoGuardado();
  else { window._reintentoGuardadoActivo = false; if(!window._hayGuardadoPendiente) ocultarAvisoGuardadoFallido(); }
}
window.addEventListener('online', ()=>{
  if(window._hayGuardadoPendiente || window._reintentoGuardadoActivo) _reintentarGuardado();
});
// Al salir de la app/pestaña (o bloquear el móvil): guardar YA lo pendiente, sin esperar 1,5 s
function guardarYaSiPendiente(){
  if(!window._hayGuardadoPendiente || window._cambiandoSemana || !window._tareaGuardado) return;
  clearTimeout(_autoSaveTimer);
  window._sinConteoServidor = true;
  window._tareaGuardado();
}
window.guardarYaSiPendiente = guardarYaSiPendiente;
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'hidden') guardarYaSiPendiente(); });
window.addEventListener('pagehide', guardarYaSiPendiente);
// Cerrar la pestaña con un cambio aún sin subir: el navegador pregunta "¿Salir?" y,
// mientras, el guardado ya está en marcha (si no, ese último cambio se perdía)
window.addEventListener('beforeunload', e=>{
  if(!window._hayGuardadoPendiente && !window._reintentoGuardadoActivo) return;
  guardarYaSiPendiente();
  e.preventDefault(); e.returnValue = '';
});
// Aviso persistente (no desaparece solo) de que el último guardado ha fallado del
// todo tras varios reintentos — se queda fijo arriba hasta que se resuelva.
function mostrarAvisoGuardadoFallido(){
  let el = document.getElementById('aviso-guardado-fallido');
  if(!el){
    el = document.createElement('div');
    el.id = 'aviso-guardado-fallido';
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#dc2626;color:#fff;text-align:center;padding:10px 16px;font-family:\'Segoe UI\',sans-serif;font-size:13px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,.3);';
    el.textContent = '⚠️ No se ha podido guardar el último cambio (sin conexión con Firebase). Revisa tu conexión — se sigue reintentando en segundo plano.';
    document.body.appendChild(el);
  }
}
function ocultarAvisoGuardadoFallido(){
  const el = document.getElementById('aviso-guardado-fallido');
  if(el) el.remove();
}
// Guardado manual — botón elegante arriba
var _fbSesionActiva = null; // nombre de la sesión Firebase activa
function guardarManual(){
  try{
    const payload=buildPayload(true);  // true → guarda timestamp ahora
    // localStorage desactivado
    // Si hay sesión Firebase activa, guardar también en la nube
    if(window._fbReady){
      _fbSesionActiva = 'principal';
      window.fbGuardarSesion('principal', payload).then(res=>{
        if(res && res.ok) console.log('✓ Guardado en Firebase: principal');
        else console.warn('Firebase sync error:', res && res.message);
      });
    }
    const btn=document.getElementById('save-btn');
    const ts =fmtTS(new Date(_lastManualTS));
    updateSaveTS('Guardado '+ts);
    // Feedback visual
    btn.classList.add('saving');
    setTimeout(()=>{ btn.classList.remove('saving'); },2000);
  }catch(err){
    toast('❌ Error al guardar: '+err.message);
  }
}
// Alias por si algún sitio llama guardarDia
function guardarDia(){ guardarManual(); }
// ══════════════════════════════════════════════════
// GESTIÓN DE TEMPORADAS
// ══════════════════════════════════════════════════
// Jerarquía de equipos para el ascenso automático
// Temporadas guardadas: { id, nombre, ts, payload }
var temporadas = [];
var temporadaActual = null;   // id de la temporada activa
async function cargarTemporadas(){
  if(typeof window.fbCargarTemporadas !== 'function'){ temporadas=[]; temporadaActual=null; }
  else{
    try{
      const res = await window.fbCargarTemporadas();
      temporadas = (res && Array.isArray(res.temporadas)) ? res.temporadas : [];
      temporadaActual = (res && res.temporadaActual) || null;
    }catch(e){
      console.warn('cargarTemporadas error:', e);
      temporadas = []; temporadaActual = null;
    }
  }
  // Si de verdad no hay ninguna temporada guardada (primera vez usando la app),
  // crear la de este año automáticamente
  if(!temporadaActual && temporadas.length===0){
    temporadaActual = '2026_2027';
    temporadas = [{ id:'2026_2027', nombre:'2026-2027', payload:{}, ts:Date.now() }];
    guardarTemporadas();
  }
  actualizarBadgeTemporada();
}
function guardarTemporadas(){
  if(typeof window.fbGuardarTemporadas === 'function'){
    window.fbGuardarTemporadas(temporadas, temporadaActual);
  }
}
// Calcular nombre siguiente temporada: "2025-2026" → "2026-2027"
function siguienteNombreTemporada(actual){
  const m = actual.match(/(\d{4})[-–](\d{2,4})/);
  if(!m) return actual;
  const ini = parseInt(m[1]);
  return (ini+1)+'-'+(String(ini+2).slice(-2));
}
function actualizarBadgeTemporada(){
  const t = temporadas.find(t=>t.id===temporadaActual);
  const lbl = document.getElementById('season-label');
  if(lbl) lbl.textContent = t ? t.nombre : '2026-2027';
}
// ── Modal de selección ──
function abrirSeasonModal(){
  try{
  const list = document.getElementById('season-list');
  list.innerHTML = '';
  temporadas.forEach(t=>{
    const row = document.createElement('div');
    row.className = 'season-row' + (t.id===temporadaActual?' active':'');
    row.innerHTML = `
      <div>
        <div class="season-row-name">${t.nombre}</div>
        <div class="season-row-meta">${t.id===temporadaActual?'Activa':'Guardada'}</div>
      </div>
      ${t.id===temporadaActual?'<span class="season-row-badge">✓ ACTIVA</span>':''}
    `;
    if(t.id!==temporadaActual){
      row.onclick = ()=>cambiarATemporada(t.id);
      const delBtn = document.createElement('button');
      delBtn.textContent = '🗑';
      delBtn.title = 'Borrar temporada';
      delBtn.style.cssText = 'background:none;border:none;cursor:pointer;color:#ef4444;font-size:14px;padding:4px 8px;flex-shrink:0;';
      delBtn.onclick = (e)=>{ e.stopPropagation(); borrarTemporada(t.id); };
      row.appendChild(delBtn);
    }
    list.appendChild(row);
  });
  if(!temporadas.length){
    list.innerHTML = '<div style="padding:16px 20px;font-family:Segoe UI,sans-serif;font-size:12px;color:#9ca3af;">Sin temporadas guardadas aún</div>';
  }
  document.getElementById('season-modal').classList.add('open');
  }catch(e){
    console.error('abrirSeasonModal error:', e);
    alert('Error al abrir Temporada:\n\n'+(e&&e.message?e.message:String(e))+'\n\n'+(e&&e.stack?e.stack.slice(0,400):''));
  }
}
function borrarTemporada(id){
  const t = temporadas.find(x=>x.id===id);
  if(!t) return;
  if(id === temporadaActual){ toast('⚠️ No puedes borrar la temporada activa'); return; }
  showAlert('¿Borrar la temporada "'+t.nombre+'"? No se puede deshacer.', ()=>{
    temporadas = temporadas.filter(x=>x.id!==id);
    guardarTemporadas();
    abrirSeasonModal();
    toast('🗑️ Temporada "'+t.nombre+'" borrada');
  }, 'Borrar');
}
function cerrarSeasonModal(e){
  if(!e||e.target===document.getElementById('season-modal')||e.currentTarget===document.getElementById('season-box-close'))
    document.getElementById('season-modal').classList.remove('open');
}
// ── Cambiar a una temporada guardada ──
function cambiarATemporada(id){
  // Guardar estado actual si hay temporada activa
  if(temporadaActual){
    const idx = temporadas.findIndex(t=>t.id===temporadaActual);
    if(idx>=0) temporadas[idx].payload = buildPayload(false);
  }
  // Cargar la nueva
  const t = temporadas.find(t=>t.id===id);
  if(!t){ toast('❌ Temporada no encontrada'); return; }
  temporadaActual = id;
  // Restaurar datos
  const p = t.payload;
  if(p.data) data = p.data;
  if(p.pos)  pos  = p.pos;
  if(p.plantillas) plantillas = p.plantillas;
  if(p.origen) Object.assign(origen, p.origen);
  if(p.colNames) colNames = p.colNames;
  if(p.porteros) porteros = p.porteros;
  if(p.fechas) FECHAS = p.fechas;
  if(p.ts){ _lastManualTS=p.ts; updateSaveTS('Guardado '+fmtTS(new Date(p.ts))); }
  guardarTemporadas();
  actualizarBadgeTemporada();
  render();
  document.getElementById('season-modal').classList.remove('open');
  toast('✅ Temporada '+t.nombre+' cargada');
}
// ── Nueva temporada con ascenso ──
var _pendingAscenso = null;
function nuevaTemporada(){
  document.getElementById('season-modal').classList.remove('open');
  // Calcular nombre sugerido
  const actual = temporadas.find(t=>t.id===temporadaActual);
  const nombreActual = actual ? actual.nombre : '2026-2027';
  const nombreNuevo  = siguienteNombreTemporada(nombreActual);
  // Construir vista previa de ascenso
  const ascensoVista = JERARQUIA.map(eq=>{
    const sup = EQUIPO_SUPERIOR[eq];
    if(!sup) return null;
    // Contar jugadores de este equipo (disponibles + campo)
    const jugadores = new Set();
    DIAS.forEach(d=>{
      ZONAS.forEach(z=>{ (data[d][eq][z]||[]).forEach(n=>jugadores.add(n)); });
    });
    return { de: eq, a: sup, n: jugadores.size };
  }).filter(Boolean);
  _pendingAscenso = { nombreNuevo, nombreActual, ascensoVista };
  // Rellenar modal
  document.getElementById('ascenso-body').innerHTML =
    `Al crear la temporada <strong style="color:#fff">${nombreNuevo}</strong>, los jugadores de cada equipo pasarán al equipo superior como disponibles:`;
  const eqDiv = document.getElementById('ascenso-equipos');
  eqDiv.innerHTML = '';
  ascensoVista.forEach(({de, a, n})=>{
    const row = document.createElement('div');
    row.className = 'ascenso-equipo-row';
    row.innerHTML = `<span>${de}</span><span class="ascenso-arrow">→</span><span>${a}</span><span style="margin-left:auto;color:rgba(255,255,255,.4);font-size:10px;">${n} jugadores</span>`;
    eqDiv.appendChild(row);
  });
  document.getElementById('ascenso-modal').classList.add('open');
}
function cancelarAscenso(){
  _pendingAscenso = null;
  document.getElementById('ascenso-modal').classList.remove('open');
}
function confirmarAscenso(){
  if(!_pendingAscenso) return;
  const {nombreNuevo, nombreActual} = _pendingAscenso;
  // 1. Guardar temporada actual
  const payloadActual = buildPayload(false);
  if(temporadaActual){
    const idx = temporadas.findIndex(t=>t.id===temporadaActual);
    if(idx>=0) temporadas[idx].payload = payloadActual;
  } else {
    // Primera vez — guardar como temporada actual
    const id = nombreActual.replace(/[^a-zA-Z0-9]/g,'_');
    temporadas.push({ id, nombre: nombreActual, payload: payloadActual, ts: Date.now() });
    temporadaActual = id;
  }
  // 2. Construir nuevo estado: ascender jugadores
  // Reset data vacío
  const nuevaData = {};
  DIAS.forEach(d=>{
    nuevaData[d]={};
    EQUIPOS.forEach(eq=>{
      nuevaData[d][eq]={};
      ZONAS.forEach(z=>{ nuevaData[d][eq][z]=[]; });
    });
  });
  // Para cada equipo excepto CASTILLA, recoger todos sus jugadores y ponerlos
  // en disponibles del equipo superior en TODOS los días
  const nuevoOrigen = {};
  JERARQUIA.forEach(eq=>{
    const sup = EQUIPO_SUPERIOR[eq];
    // Recoger jugadores únicos de este equipo en todos los días/zonas
    const jugadores = new Set();
    DIAS.forEach(d=>{
      ZONAS.forEach(z=>{ (data[d][eq][z]||[]).forEach(n=>jugadores.add(n)); });
    });
    jugadores.forEach(n=>{ nuevoOrigen[n] = sup || eq; });
    if(sup){
      // Añadir a disponibles del equipo superior en todos los días
      DIAS.forEach(d=>{
        jugadores.forEach(n=>{
          if(!nuevaData[d][sup].disponibles.includes(n))
            nuevaData[d][sup].disponibles.push(n);
        });
      });
    }
  });
  // 3. Aplicar nueva temporada
  data     = nuevaData;
  pos      = {};
  plantillas = {};
  EQUIPOS.forEach(eq=>{ plantillas[eq]=[]; });
  // Poblar plantillas desde nuevoOrigen
  Object.entries(nuevoOrigen).forEach(([nombre, eq])=>{
    if(!plantillas[eq]) plantillas[eq]=[];
    if(!plantillas[eq].includes(nombre)) plantillas[eq].push(nombre);
  });
  Object.assign(origen, nuevoOrigen);
  _lastManualTS = null;
  updateSaveTS('');
  // 4. Guardar nueva temporada
  const newId = nombreNuevo.replace(/[^a-zA-Z0-9]/g,'_');
  temporadas.push({ id: newId, nombre: nombreNuevo, payload: buildPayload(false), ts: Date.now() });
  temporadaActual = newId;
  guardarTemporadas();
  actualizarBadgeTemporada();
  document.getElementById('ascenso-modal').classList.remove('open');
  _pendingAscenso = null;
  render();
  toast('⬆️ Temporada '+nombreNuevo+' creada');
}
// Inicializar temporadas al arrancar
cargarTemporadas();
function cargarGuardado(){
  try{
    const raw = null; // localStorage desactivado
    if(!raw) return false;
    let payload;
    try{ payload = JSON.parse(raw); } catch(pe){ console.error('[cargarGuardado] JSON parse error:', pe); return false; }
    if(!payload || typeof payload !== 'object') return false;
    if(payload.data       && typeof payload.data === 'object')       data        = payload.data;
    if(payload.pos        && typeof payload.pos  === 'object')       pos         = payload.pos;
    if(payload.plantillas && typeof payload.plantillas === 'object') plantillas  = payload.plantillas;
    if(payload.origen     && typeof payload.origen === 'object')     Object.assign(origen, payload.origen);
    if(payload.colNames   && typeof payload.colNames === 'object')   colNames    = payload.colNames;
    if(payload.porteros   && Array.isArray(payload.porteros))            porteros    = payload.porteros;
    if(payload.extraZonas && typeof payload.extraZonas === 'object') extraZonas  = payload.extraZonas;
    if(payload.fechas     && typeof payload.fechas === 'object')     FECHAS      = payload.fechas;
    if(payload.promInfo   && typeof payload.promInfo === 'object')   promInfo    = payload.promInfo;
    if(payload.tiposConfig  && typeof payload.tiposConfig === 'object')  tiposConfig  = payload.tiposConfig;
    if(payload.tipoPartido  && typeof payload.tipoPartido === 'object')  tipoPartido  = payload.tipoPartido;
    if(payload.modoPartido  && typeof payload.modoPartido === 'object')  modoPartido  = payload.modoPartido;
    if(payload.modoDescanso && typeof payload.modoDescanso === 'object') modoDescanso = payload.modoDescanso;
    if(payload.multiEq      && typeof payload.multiEq === 'object')      multiEq      = payload.multiEq;
    if(payload.modoUYL      && typeof payload.modoUYL === 'object')      modoUYL      = payload.modoUYL;
    if(payload.listaUYL     && Array.isArray(payload.listaUYL))          listaUYL     = payload.listaUYL;
    if(Array.isArray(payload.listaUYLExcl)) window.listaUYLExcl = payload.listaUYLExcl;
    if(payload.rivales      && typeof payload.rivales === 'object')      window.rivales = payload.rivales;
    if(Array.isArray(payload.primerEquipoJugadores)) primerEquipoJugadores = payload.primerEquipoJugadores;
    // Asegurar estructura promInfo para todos los días/equipos
    DIAS.forEach(d=>{ if(!promInfo[d]) promInfo[d]={}; EQUIPOS.forEach(eq=>{ if(!promInfo[d][eq]) promInfo[d][eq]={}; }); });
    // Asegurar que todos los equipos tienen sus colNames
    EQUIPOS.forEach(eq=>{
      if(!colNames[eq]) colNames[eq]=['PROMOCIONADOS','LESIONADOS','OTROS'];
      if(colNames[eq][0]==='1ER EQUIPO') colNames[eq][0]='PROMOCIONADOS'; // normalizar datos viejos
      if(colNames[eq][0]==='PROMOCIÓN') colNames[eq][0]='PROMOCIONADOS';
      if(colNames[eq][1]==='LESIÓN')    colNames[eq][1]='LESIONADOS';
    });
    // Asegurar zonas banquillo
    for(const d of DIAS) for(const e of EQUIPOS){
      if(!data[d])    data[d]={};
      if(!data[d][e]) data[d][e]={};
      for(const z of ZONAS) if(!data[d][e][z]) data[d][e][z]=[];
    }
    // Sincronizar plantillas → disponibles:
    // Si un jugador está en plantillas pero no en ninguna zona de ese equipo ese día, añadirlo a disponibles
    EQUIPOS.forEach(eq=>{
      (plantillas[eq]||[]).forEach(nombre=>{
        DIAS.forEach(d=>{
          const enAlgunaZona = ZONAS.some(z=>(data[d][eq][z]||[]).includes(nombre));
          if(!enAlgunaZona && !data[d][eq].disponibles.includes(nombre)){
            data[d][eq].disponibles.push(nombre);
          }
        });
      });
    });
    // Restaurar el timestamp del último guardado manual
    if(payload.ts){
      _lastManualTS = payload.ts;
      updateSaveTS('Guardado '+fmtTS(new Date(payload.ts)));
    }
    return true;
  }catch(e){
    console.error('[cargarGuardado] ERROR:', e);
    toast('⚠️ Error al cargar datos: ' + (e.message || e));
    return false;
  }
}
