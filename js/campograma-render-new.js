// ── campograma-render.js — Render principal, cards, lista, calendario, filtros ──
// Blindaje: si este script se llegara a ejecutar más de una vez en la misma página
// (doble <script>, caché vieja, service worker fantasma, etc.), no debe romper nada.
if (window.__rmRenderLoaded) {
  console.warn('campograma-render-new.js ya estaba cargado — segunda ejecución ignorada.');
} else {
window.__rmRenderLoaded = true;
(function(){
let _diaElegidoManualmente = false; // en móvil, ningún día se marca hasta que el usuario toque uno
let _yaSubidoInicial = false; // para no forzar scroll arriba en CADA acción, solo al arrancar
function esMovilVista(){ return window.matchMedia('(max-width: 640px)').matches; }
let _yaCentradoEscritorio = false; // el centrado en "hoy" de escritorio, solo una vez al arrancar
function render(){
  DIAS.forEach(d=>asegurarHistoricoJugador(d));
  renderDias(); renderEqs(); renderCards();
  autoGuardar();
  if(esMovilVista()){
    if(!_yaSubidoInicial){
      _yaSubidoInicial = true;
      window.scrollTo(0,0); // móvil: solo al ARRANCAR la app sube arriba
    }
  } else if(vistaActual==='semana' && !_yaCentradoEscritorio){
    _yaCentradoEscritorio = true;
    centrarDiaEnEscritorio(); // solo la primera vez: centra la card de hoy
  }
}
function centrarDiaEnEscritorio(){
  if(vistaActual!=='semana') return;
  requestAnimationFrame(()=>{
    const hoyEl = document.querySelector('.card-hdr-hoy');
    if(hoyEl){
      const td = hoyEl.closest('.semana-td-card');
      if(td) td.scrollIntoView({behavior:'auto', block:'nearest', inline:'center'});
      return;
    }
    const hdrs = document.querySelectorAll('.card-hdr-fecha');
    hdrs.forEach(h=>{
      if(h.textContent.trim().startsWith(dia)){
        const td = h.closest('.semana-td-card');
        if(td) td.scrollIntoView({behavior:'auto', block:'nearest', inline:'center'});
      }
    });
  });
}
function renderDias(){
  const lunes = FECHAS['LUNES']||'';
  const domingo = FECHAS['DOMINGO']||'';
  const iniEl = document.getElementById('semana-fecha-ini');
  const finEl = document.getElementById('semana-fecha-fin');
  if(iniEl && finEl){
    iniEl.textContent = lunes  || '—';
    finEl.textContent = domingo|| '—';
  }
  const subLbl = document.getElementById('sub-semana-lbl');
  if(subLbl) subLbl.textContent = (lunes && domingo) ? lunes + ' – ' + domingo : 'Semana';
  document.getElementById('top-semana-lbl').textContent =
    lunes ? lunes + ' – ' + domingo : 'Semana';
  const strip = document.getElementById('dias-strip');
  strip.innerHTML='';
  DIAS.forEach(d=>{
    const tieneDatos = EQUIPOS.some(e=>data[d][e].campo.length>0);
    const esP = EQUIPOS.some(e=>modoPartido[d]?.[e]);
    const marcado = esMovilVista() ? (_diaElegidoManualmente && d===dia) : (d===dia);
    const tab = mk('div','dia-tab'+(marcado?' active':'')+(tieneDatos?' tiene-datos':'')+(esP?' es-partido':''));
    tab.setAttribute('role','tab');
    const f = FECHAS[d] || '';
    const [numDia] = f.split('/');
    tab.innerHTML=`
      <span class="dia-tab-nombre">${d.slice(0,3)}</span>
      <span class="dia-tab-fecha">${numDia||''}</span>
      <span class="dia-tab-dot"></span>`;
    tab.onclick=async ()=>{
      // Fin de semana + día L–V ya pasado de la semana actual: casi siempre se quiere
      // preparar el de la semana SIGUIENTE (si no, se edita el pasado y "desaparece").
      const _hoy = new Date(), _dw = _hoy.getDay(), _idx = DIAS.indexOf(d);
      if((_dw===6 || _dw===0) && _idx<=4 && !window._noPreguntarSemanaSig
         && typeof esSemanaActualDeVerdad==='function' && esSemanaActualDeVerdad()
         && typeof window.irASemanaLunes==='function'){
        const _lunSig = new Date(_hoy.getFullYear(), _hoy.getMonth(), _hoy.getDate() + (_dw===0 ? 1 : 2));
        const _fSig = new Date(_lunSig); _fSig.setDate(_lunSig.getDate()+_idx);
        if(confirm('El '+d+' '+f+' de esta semana ya ha pasado.\n\n¿Ir al '+d+' '+_fSig.getDate()+'/'+(_fSig.getMonth()+1)+' de la semana siguiente?\n\nAceptar = semana siguiente · Cancelar = quedarme en '+f)){
          await window.irASemanaLunes(_lunSig);
          if(_semanaKeyActual === _lunSig.getFullYear()+'-'+String(_lunSig.getMonth()+1).padStart(2,'0')+'-'+String(_lunSig.getDate()).padStart(2,'0')){
            dia=d;sessionStorage.setItem('rm_dia',d);
            _diaElegidoManualmente = true;
            renderDias();renderCards();
          }
          return;
        }
        window._noPreguntarSemanaSig = true; // no volver a preguntar en esta sesión
      }
      dia=d;sessionStorage.setItem('rm_dia',d);
      _diaElegidoManualmente = true;
      renderDias();renderCards();
      if(!esMovilVista()) centrarDiaEnEscritorio();
    };
    strip.appendChild(tab);
  });
}
// ══════════════════════════════════════════════════
// CALENDARIO MINI
// ══════════════════════════════════════════════════
let _calFecha = new Date();
var _calLunesSel = null;
const DIAS_DOW = ['L','M','X','J','V','S','D'];
function abrirCal(){
  // Año de la semana que se está viendo (no el de hoy: fallaba entre diciembre y enero)
  let valorActual = null;
  const mk = /^(\d{4})-(\d{2})-(\d{2})$/.exec(_semanaKeyActual || '');
  if(mk) valorActual = new Date(+mk[1], +mk[2]-1, +mk[3]);
  elegirFechaOtraSemana(valorActual, (fecha)=>{
    _calLunesSel = fecha;
    aplicarSemana();
  });
}
var _calModoCopia = false;
function cerrarCal(){
  document.getElementById('cal-overlay').classList.remove('open');
  if(_calModoCopia){
    _calModoCopia = false;
    document.getElementById('copy-modal-overlay').classList.add('open');
  }
}
function renderCal(){
  const mes = _calFecha.getMonth();
  const anyo = _calFecha.getFullYear();
  const mesNombre = _calFecha.toLocaleString('en-GB',{month:'long'});
  const mesLabel = mesNombre.charAt(0).toUpperCase()+mesNombre.slice(1)+' '+anyo;
  document.getElementById('cal-mes').textContent = mesLabel;
  const grid = document.getElementById('cal-grid');
  grid.innerHTML='';
  ['MON','TUE','WED','THU','FRI','SAT','SUN'].forEach(d=>{
    const el=mk('div','cal-dow'); el.textContent=d; grid.appendChild(el);
  });
  const primerDia = new Date(anyo, mes, 1);
  let dow = primerDia.getDay();
  dow = dow===0 ? 6 : dow-1;
  for(let i=0;i<dow;i++){
    grid.appendChild(mk('div','cal-day vacio'));
  }
  const diasEnMes = new Date(anyo, mes+1, 0).getDate();
  const hoy = new Date(); hoy.setHours(0,0,0,0);
  for(let d=1;d<=diasEnMes;d++){
    const fecha = new Date(anyo, mes, d);
    const dowDia = fecha.getDay();
    const esLunes = dowDia===1;
    const el=mk('div','cal-day');
    el.textContent=d;
    if(fecha.getTime()===hoy.getTime()) el.classList.add('hoy');
    if(_calLunesSel){
      const domingo = new Date(_calLunesSel);
      domingo.setDate(_calLunesSel.getDate()+6);
      if(fecha>=_calLunesSel && fecha<=domingo){
        el.classList.add('semana-sel');
        if(esLunes) el.classList.add('lunes-sel');
        if(dowDia===0) el.classList.add('domingo-sel');
        if(fecha.getTime()===hoy.getTime()) el.classList.add('dia-sel');
      }
      if(fecha.getTime()===_calLunesSel.getTime()) el.classList.add('dia-sel');
    }
    el.onclick=()=>{
      const d2 = new Date(anyo, mes, d);
      const dw = d2.getDay();
      const diff = dw===0 ? -6 : 1-dw;
      const lun = new Date(d2); lun.setDate(d2.getDate()+diff);
      _calLunesSel = lun;
      renderCal();
    };
    grid.appendChild(el);
  }
}
function resetCal(){
  _calLunesSel = null;
  if(!_calModoCopia) FECHAS = calcFechasSemana(new Date());
  renderCal();
}
// Un cambio de semana cada vez: si llega otro mientras se carga, se hace después con la
// última semana pedida (antes dos toques rápidos podían copiar una semana encima de otra)
var _aplicandoSemana = false, _semanaEnCola = null;
async function aplicarSemana(){
  if(_aplicandoSemana && !_calModoCopia){
    if(_calLunesSel) _semanaEnCola = new Date(_calLunesSel);
    return;
  }
  if(_calModoCopia) return _aplicarSemanaInterna();
  _aplicandoSemana = true;
  try{ await _aplicarSemanaInterna(); }
  finally{ _aplicandoSemana = false; }
  if(_semanaEnCola){
    const sig = _semanaEnCola; _semanaEnCola = null;
    _calLunesSel = sig;
    return aplicarSemana();
  }
}
async function _aplicarSemanaInterna(){
  if(!_calLunesSel){ toast('Selecciona un día'); return; }
  const _selSemana = new Date(_calLunesSel);
  if(_calModoCopia === 'semana'){
    _copySemanaDestLunes = new Date(_calLunesSel);
    const modoBak = _calModoCopia;
    _calModoCopia = false;
    document.getElementById('cal-overlay').classList.remove('open');
    actualizarLblSemana();
    document.getElementById('copy-modal-overlay').classList.add('open');
    return;
  }
  if(_calModoCopia === 'dia'){
    _copyDiaSemanaLunes = new Date(_calLunesSel);
    _calModoCopia = false;
    document.getElementById('cal-overlay').classList.remove('open');
    const fechas = calcFechasSemanaSoloLectura(_copyDiaSemanaLunes);
    const lbl = document.getElementById('copy-dia-semana-lbl');
    lbl.textContent = 'Semana del ' + fechas['LUNES'] + ' al ' + fechas['DOMINGO'];
    lbl.style.display = 'block';
    renderCopyDias();
    document.getElementById('copy-modal-overlay').classList.add('open');
    return;
  }
  if(_calModoCopia === 'origen'){
    _copyOrigenSemanaLunes = new Date(_calLunesSel);
    _copyDiaOrigen = null; // hay que elegir de nuevo un día concreto de la nueva semana
    _calModoCopia = false;
    document.getElementById('cal-overlay').classList.remove('open');
    actualizarLblOrigenSemana();
    renderCopyOrigenBtns();
    document.getElementById('copy-modal-overlay').classList.add('open');
    return;
  }
  // Si estás en la semana real de hoy y hay un cambio sin guardar (menos de 1,5 s),
  // volcarlo YA a principal antes de salir — si no, ese último cambio solo quedaba en
  // memoria y se perdía al recargar estando en otra semana.
  if(typeof esSemanaActualDeVerdad === 'function' && esSemanaActualDeVerdad() && window._hayGuardadoPendiente && window._fbReady
     && !(typeof hayQueFrenarGuardado === 'function' && hayQueFrenarGuardado())){
    try{
      clearTimeout(_autoSaveTimer);
      const _env = JSON.parse(JSON.stringify(buildPayload(false)));
      const rF = await window.fbGuardarSesion('principal', _env);
      if(rF && rF.ok){
        window._hayGuardadoPendiente = false; window._principalSinGuardar = false;
        if(rF.remotos && typeof aplicarFusionLocal === 'function') aplicarFusionLocal(rF.fusion, _env);
      } else window._principalSinGuardar = true;
    }catch(eF){ window._principalSinGuardar = true; console.warn('Volcado previo al cambio de semana falló:', eF); }
  } else if(typeof esSemanaActualDeVerdad === 'function' && !esSemanaActualDeVerdad() && window._hayGuardadoPendiente
     && _semanaKeyActual && typeof window.fbGuardarSemanaArchivada === 'function'
     && !(typeof hayQueFrenarGuardado === 'function' && hayQueFrenarGuardado())){
    // Igual para una semana pasada/futura: volcar su último cambio a semanas/{key}
    // antes de salir (si no, quedaba solo en memoria y se perdía al recargar).
    try{
      clearTimeout(_autoSaveTimer);
      const _env = JSON.parse(JSON.stringify({
        data, pos, promInfo, multiEq, modoPartido, modoDescanso, tipoPartido,
        primerEquipoJugadores, notas: window._notasData||{}, origen, historicoJugador, rivales: window.rivales||{}
      }));
      const rF = await window.fbGuardarSemanaArchivada(_semanaKeyActual, _env);
      if(rF && rF.ok){
        window._hayGuardadoPendiente = false;
        if(rF.remotos && typeof aplicarFusionLocal === 'function') aplicarFusionLocal(rF.fusion, _env);
        if(window._semanasSucias) window._semanasSucias.delete(_semanaKeyActual);
      } else if(typeof _programarReintentoGuardado === 'function') _programarReintentoGuardado();
    }catch(eF){ console.warn('Volcado previo al cambio de semana falló:', eF); if(typeof _programarReintentoGuardado === 'function') _programarReintentoGuardado(); }
  }
  window._cambiandoSemana = true; // mientras dura el cambio, ningún autoguardado puede escribir
  setTimeout(()=>{ window._cambiandoSemana = false; }, 15000); // seguro: nunca se queda bloqueado
  const _keyAnteriorSemana = _semanaKeyActual;
  guardarFotoSemanaActual();
  FECHAS = calcFechasSemana(_selSemana);
  toast('📅 Cargando semana…');
  // cargarFotoSemana() es async (puede ir a buscar la semana archivada a Firebase si no
  // está en caché) — hay que ESPERARLA de verdad antes de seguir, si no, se sigue
  // pintando/guardando con los datos de la semana ANTERIOR mientras la carga real llega
  // tarde de fondo, dando la sensación de que "todas las semanas son iguales".
  const cargada = await cargarFotoSemana(_semanaKeyActual);
  if(!cargada && window._falloLecturaSemana){
    // No se pudo LEER la semana (conexión/Firebase): crear una vacía y guardarla encima
    // habría borrado la real. Se vuelve a la semana anterior sin tocar nada.
    const [_yA,_mA,_dA] = _keyAnteriorSemana.split('-').map(Number);
    FECHAS = calcFechasSemana(new Date(_yA,_mA-1,_dA));
    window._cambiandoSemana = false;
    renderDias();
    toast('⚠️ No se pudo leer esa semana (conexión). No se ha cambiado de semana.');
    return;
  }
  if(!cargada) crearSemanaVacia();
  // Blindaje: asegurar que TODOS los días/equipos/zonas existen antes de pintar nada
  // — si la semana cargada (de caché o de Firebase) viniera incompleta por cualquier
  // motivo, esto evita que renderDias()/renderCards() crasheen al leer un equipo que
  // no existe para ese día, y deja la app usable en vez de colgada.
  for(const d of DIAS) for(const e of EQUIPOS){
    if(!data[d])    data[d]={};
    if(!data[d][e]) data[d][e]={};
    for(const z of ZONAS) if(!data[d][e][z]) data[d][e][z]=[];
  }
  // Cambiar de semana es un cambio de contexto NORMAL (otro día, otra composición de
  // campo) — no una caída de datos. Sin esto, el freno de emergencia comparaba el
  // campo de la semana nueva contra el de la semana anterior y saltaba por error cada
  // vez que la nueva tenía menos gente colocada.
  if(typeof fijarTotalJugadoresConocido === 'function') fijarTotalJugadoresConocido();
  EQUIPOS.forEach(eq=>{
    (plantillas[eq]||[]).forEach(nombre=>{
      DIAS.forEach(d=>{
        if(!data[d] || !data[d][eq]) return;
        const enAlgunaZona = ZONAS.some(z=>(data[d][eq][z]||[]).includes(nombre));
        if(!enAlgunaZona && !data[d][eq].disponibles.includes(nombre)){
          data[d][eq].disponibles.push(nombre);
        }
      });
    });
  });
  DIAS.forEach(d=>{
    const [dd,mm] = (FECHAS[d]||'').split('/');
    const hoy = new Date();
    if(dd && mm && parseInt(dd)===hoy.getDate() && parseInt(mm)===(hoy.getMonth()+1)){
      dia = d;
      sessionStorage.setItem('rm_dia', d);
    }
  });
  if(typeof fijarBaseDesdeLocal === 'function') fijarBaseDesdeLocal(); // base = semana ya normalizada
  window._cambiandoSemana = false;
  autoGuardar();
  renderDias();
  renderCards();
  cerrarCal();
  toast('📅 Semana actualizada');
  if(document.getElementById('control-overlay').classList.contains('open')){
    _controlDia = dia;
    renderControlDiaBtns();
    renderControl();
  }
}
document.addEventListener('DOMContentLoaded',()=>{
  document.getElementById('cal-prev').onclick=()=>{
    _calFecha.setMonth(_calFecha.getMonth()-1); renderCal();
  };
  document.getElementById('cal-next').onclick=()=>{
    _calFecha.setMonth(_calFecha.getMonth()+1); renderCal();
  };
  document.getElementById('cal-overlay').onclick=(e)=>{
    if(e.target===document.getElementById('cal-overlay')) cerrarCal();
  };
});
const EQ_LABEL = {
  'TODOS':'Todos','CASTILLA':'CAST','RMC':'RMC',
  'JUVENIL A':'JA','JUVENIL B':'JB','JUVENIL C':'JC','CADETE A':'CA',
  '1ER EQUIPO':'1ER EQ'
};
function renderEqs(){
  const w=document.getElementById('eq-strip');
  if(!w) return;
  w.innerHTML='';
  const bTodos=mk('div','eq-tab'+('TODOS'===eqF?' active':''));
  bTodos.textContent=EQ_LABEL['TODOS']||'TODOS';
  bTodos.onclick=()=>{eqF='TODOS';renderEqs();renderCards();};
  w.appendChild(bTodos);
  const b1=mk('div','eq-tab eq-primer'+(eqF==='1ER EQUIPO'?' active':''));
  b1.textContent='1ER EQ';
  b1.title='Ver jugadores con Primer Equipo';
  b1.onclick=()=>{eqF='1ER EQUIPO';renderEqs();renderCards();};
  w.appendChild(b1);
  EQUIPOS.forEach(e=>{
    const b=mk('div','eq-tab'+(e===eqF?' active':''));
    b.textContent=EQ_LABEL[e]||e;
    b.onclick=()=>{eqF=e;renderEqs();renderCards();};
    w.appendChild(b);
  });
}
function renderCopyBar(){ /* eliminado — usar modal copiar */ }

// ══════════════════════════════════════════════════
// VISTA LISTA — alternativa al campo
// ══════════════════════════════════════════════════
let _vistaListaGlobal = false;
const _vistaListaCards = new Set();

function toggleVistaListaGlobal(){
  _vistaListaGlobal = !_vistaListaGlobal;
  const btn = document.getElementById('btn-vista-lista-global');
  if(btn){
    btn.style.background = _vistaListaGlobal ? 'rgba(37,99,235,.08)' : '';
    btn.style.borderColor = _vistaListaGlobal ? '#2563eb' : '';
    btn.style.color = _vistaListaGlobal ? '#2563eb' : '';
  }
  renderCards();
  if(vistaActual==='semana') requestAnimationFrame(()=>{
    igualarZonasSemana(document.getElementById('grid'));
  });
}

function toggleVistaListaCard(eq, d){
  const key = eq+'_'+d;
  if(_vistaListaCards.has(key)) _vistaListaCards.delete(key);
  else _vistaListaCards.add(key);
  renderCards();
  if(vistaActual==='semana') requestAnimationFrame(()=>igualarZonasSemana(document.getElementById('grid')));
}

function esVistaLista(eq, d){
  return _vistaListaGlobal || _vistaListaCards.has(eq+'_'+(d||dia));
}

function reordenarEnZona(eq, d, zona, nombreMovido, nombreDestino){
  const arr = data[d]?.[eq]?.[zona];
  if(!Array.isArray(arr)) return;
  const fromIdx = arr.indexOf(nombreMovido);
  const toIdx = arr.indexOf(nombreDestino);
  if(fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
  arr.splice(fromIdx, 1);
  const newToIdx = arr.indexOf(nombreDestino);
  arr.splice(newToIdx, 0, nombreMovido);
  autoGuardar();
  renderCards();
}

function renombrarJugadorGlobal(nombreViejo, nombreNuevo){
  nombreNuevo = nombreNuevo.trim().toUpperCase();
  if(!nombreNuevo || nombreNuevo === nombreViejo) return false;

  DIAS.forEach(d => {
    EQUIPOS.forEach(eq => {
      const eqData = data[d]?.[eq];
      if(!eqData) return;
      ['campo','banquillo','disponibles','promovidos_1er','lesionados','otros','extra','extra2','parcial'].forEach(zona => {
        const arr = eqData[zona];
        if(!Array.isArray(arr)) return;
        const idx = arr.indexOf(nombreViejo);
        if(idx >= 0) arr[idx] = nombreNuevo;
      });
    });
  });

  if(origen[nombreViejo] !== undefined){
    origen[nombreNuevo] = origen[nombreViejo];
    delete origen[nombreViejo];
  }

  const pIdx = porteros.indexOf(nombreViejo);
  if(pIdx >= 0){
    porteros[pIdx] = nombreNuevo;
    if(typeof window.fbTogglePortero === 'function'){
      window.fbTogglePortero(nombreViejo, false);
      window.fbTogglePortero(nombreNuevo, true);
    }
  }

  const uIdx = listaUYL.indexOf(nombreViejo);
  if(uIdx >= 0) listaUYL[uIdx] = nombreNuevo;

  Object.keys(plantillas).forEach(eq => {
    const arr = plantillas[eq];
    if(!Array.isArray(arr)) return;
    const idx = arr.indexOf(nombreViejo);
    if(idx >= 0) arr[idx] = nombreNuevo;
  });

  DIAS.forEach(d => {
    EQUIPOS.forEach(eq => {
      const pi = promInfo[d]?.[eq];
      if(pi && pi[nombreViejo] !== undefined){
        pi[nombreNuevo] = pi[nombreViejo];
        delete pi[nombreViejo];
      }
    });
  });

  autoGuardar();
  renderCards();
  toast('✓ Renombrado a ' + nombreNuevo);
  return true;
}

function buildListaView(eq, d){
  const diaKey = d || dia;
  const eqData = data[diaKey][eq] || {};
  const wrap = mk('div','card-lista-wrap');

  const zonas = eq === 'CASTILLA' ? [
    { key:'campo',          label:'LISTADO DE JUGADORES',  color:'#2563eb' },
    { key:'banquillo',      label:'BANQUILLO',     color:'#d97706' },
    { key:'promovidos_1er', label: colNames[eq]?.[0]||'PROMOCIÓN 1ER EQ.', color:'#d97706' },
    { key:'extra',          label: colNames[eq]?.[3]||'OTRO EQUIPO', color:'#7c3aed' },
    { key:'lesionados',     label: colNames[eq]?.[1]||'LESIONADOS',    color:'#dc2626' },
    { key:'otros',          label: colNames[eq]?.[2]||'OTROS',     color:'#6b7280' },
    { key:'extra2',         label: colNames[eq]?.[4]||'EXTRA',     color:'#7c3aed' },
  ] : (eq==='JUVENIL B' || eq==='JUVENIL C') ? [
    { key:'campo',          label:'LISTADO DE JUGADORES',  color:'#2563eb' },
    { key:'banquillo',      label:'BANQUILLO',     color:'#d97706' },
    { key:'promovidos_1er', label: colNames[eq]?.[0]||'PROMOCIONADOS', color:'#d97706' },
    { key:'lesionados',     label: colNames[eq]?.[1]||'LESIONADOS',    color:'#dc2626' },
    { key:'parcial',        label:'PARCIAL',       color:'#0891b2' },
    { key:'otros',          label: colNames[eq]?.[2]||'OTROS',     color:'#6b7280' },
    { key:'extra',          label: colNames[eq]?.[3]||'EXTRA',     color:'#7c3aed' },
  ] : [
    { key:'campo',          label:'LISTADO DE JUGADORES',  color:'#2563eb' },
    { key:'banquillo',      label:'BANQUILLO',     color:'#d97706' },
    { key:'promovidos_1er', label: colNames[eq]?.[0]||'PROMOCIONADOS', color:'#d97706' },
    { key:'lesionados',     label: colNames[eq]?.[1]||'LESIONADOS',    color:'#dc2626' },
    { key:'otros',          label: colNames[eq]?.[2]||'OTROS',     color:'#6b7280' },
    { key:'extra',          label: colNames[eq]?.[3]||'EXTRA',     color:'#7c3aed' },
  ];

  const acciones = mk('div','card-lista-acciones');

  const btnCopiar = mk('button','card-lista-btn');
  btnCopiar.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg> Copiar';
  btnCopiar.onclick = (e) => {
    e.stopPropagation();
    const [_fD,_fM] = (FECHAS[diaKey]||'').split('/');
    const _fAA = new Date().getFullYear().toString().slice(2);
    const fechaFmt = (_fD&&_fM) ? _fD.padStart(2,'0')+'/'+_fM.padStart(2,'0')+'/'+_fAA : '';
    let texto = eq + ' - ' + diaKey + ' ' + fechaFmt + '\n';
    texto += '='.repeat(26) + '\n';
    zonas.forEach(({key, label}) => {
      const jugs = eqData[key] || [];
      if(!jugs.length) return;
      let labelOut = label.toUpperCase();
      if(key === 'campo'){
        const numPorteros = jugs.filter(n => porteros.includes(n)).length;
        const numNormal = jugs.length - numPorteros;
        labelOut += ' (' + numNormal + (numPorteros>0 ? '+'+numPorteros : '') + ')';
      } else if(key === 'banquillo'){
        labelOut += ' (' + jugs.length + ')';
      }
      texto += '\n*' + labelOut + ':*\n';
      const siglas = {'CASTILLA':'CAST','RMC':'RMC','JUVENIL A':'JA','JUVENIL B':'JB','JUVENIL C':'JC','CADETE A':'CA','1ER EQUIPO':'1ER'};
      let jugsOrdenados;
      if(key === 'campo'){
        jugsOrdenados = [...jugs].sort((a, b) => {
          const aExt = (origen[a] && origen[a] !== eq) ? 1 : 0;
          const bExt = (origen[b] && origen[b] !== eq) ? 1 : 0;
          if(aExt !== bExt) return aExt - bExt;
          const aPor = porteros.includes(a) ? 0 : 1;
          const bPor = porteros.includes(b) ? 0 : 1;
          return aPor - bPor;
        });
      } else {
        jugsOrdenados = [...jugs].sort((a, b) => {
          const aPor = porteros.includes(a) ? 0 : 1;
          const bPor = porteros.includes(b) ? 0 : 1;
          return aPor - bPor;
        });
      }
      jugsOrdenados.forEach(n => {
        const esPor = porteros.includes(n);
        let contenido = n + (esPor ? ' (POR)' : '');
        const eqReal = origen[n];
        const esExterno = eqReal && eqReal !== eq;
        if(esExterno){
          const esYL = eq==='JUVENIL A' && typeof esUYL==='function' && esUYL(diaKey);
          contenido += ' (' + (esYL ? 'JA-YL' : (siglas[eqReal]||eqReal)) + ')';
        }
        if(key === 'promovidos_1er' && eq !== 'CASTILLA'){
          const destinos = getDestinos(diaKey, eq, n);
          destinos.forEach(destino=>{
            if(destino === '1ER EQUIPO') contenido += '  A 1ER EQUIPO';
            else contenido += '  → ' + (siglas[destino]||destino);
          });
        }
        // "Otros equipos" de Castilla (zona extra) funciona como una promoción más —
        // mostrar la flecha al destino igual que en la columna de Promoción.
        if(key === 'extra' && eq === 'CASTILLA'){
          const destinos = getDestinos(diaKey, eq, n);
          destinos.forEach(destino=>{
            contenido += '  → ' + (siglas[destino]||destino);
          });
        }
        // El "_" de cursiva debe ir PEGADO al texto real (sin espacios dentro), si no
        // WhatsApp no lo interpreta como cursiva — por eso el prefijo "  - " se queda
        // FUERA de los guiones bajos.
        const linea = '  - ' + (key === 'campo' && esExterno ? '_' + contenido + '_' : contenido);
        texto += linea + '\n';
      });
    });
    navigator.clipboard.writeText(texto).then(()=>toast('✓ Copiado al portapapeles')).catch(()=>toast('❌ Error al copiar'));
  };
  acciones.appendChild(btnCopiar);
  wrap.appendChild(acciones);

  let hayJugadores = false;
  zonas.forEach(({key, label, color}) => {
    const jugadores = eqData[key] || [];
    if(!jugadores.length) return;
    hayJugadores = true;

    const seccion = mk('div','card-lista-seccion');
    const lbl = mk('div','card-lista-lbl');
    lbl.textContent = label;
    lbl.style.color = color;
    lbl.style.borderLeftColor = color;
    seccion.appendChild(lbl);

    jugadores.forEach(nombre => {
      const row = mk('div','card-lista-row');
      row.textContent = nombre;
      seccion.appendChild(row);
    });

    wrap.appendChild(seccion);
  });

  if(!hayJugadores){
    const empty = mk('div','card-lista-empty');
    empty.textContent = 'Sin jugadores';
    wrap.appendChild(empty);
  }

  return wrap;
}

function capturarLista(eq, diaKey, zonas, eqData){
  if(typeof html2canvas === 'undefined'){ toast('❌ html2canvas no cargado'); return; }
  toast('Generando imagen…');
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const fecha = FECHAS[diaKey] || '';
  const W = 700;
  const HEADER_H = 70;
  const ROW_H = 30;
  const LABEL_H = 26;
  const PAD = 16;

  let totalH = HEADER_H + PAD;
  zonas.forEach(({key}) => {
    const jugs = eqData[key] || [];
    if(!jugs.length) return;
    totalH += LABEL_H + jugs.length * ROW_H + 8;
  });
  totalH += PAD;

  const DPR = Math.min(window.devicePixelRatio||2, 3);
  const cv = document.createElement('canvas');
  cv.width = W * DPR; cv.height = totalH * DPR;
  const ctx = cv.getContext('2d');
  ctx.scale(DPR, DPR);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, totalH);

  ctx.fillStyle = '#2563eb';
  ctx.fillRect(0, 0, W, HEADER_H);
  ctx.fillStyle = 'rgba(255,255,255,.7)';
  ctx.font = '600 13px Segoe UI, sans-serif';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(eq, PAD, 10);
  const partesFecha = fecha.split('/');
  const aaStr = new Date().getFullYear().toString().slice(2);
  const fechaFmt = partesFecha.length===2
    ? (diaKey + '  ' + partesFecha[0] + '/' + partesFecha[1] + '/' + aaStr)
    : diaKey;
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 28px Segoe UI, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(fechaFmt, PAD, HEADER_H/2 + 6);

  let y = HEADER_H + PAD;
  zonas.forEach(({key, label, color}) => {
    const jugs = eqData[key] || [];
    if(!jugs.length) return;

    ctx.fillStyle = color;
    ctx.fillRect(PAD, y, 4, LABEL_H);
    ctx.fillStyle = color;
    ctx.font = '700 11px Segoe UI, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(label.toUpperCase(), PAD + 10, y + LABEL_H/2);
    y += LABEL_H;

    jugs.forEach((nombre, i) => {
      ctx.fillStyle = i%2===0 ? '#f8fafd' : '#ffffff';
      ctx.fillRect(PAD, y, W - PAD*2, ROW_H);
      ctx.strokeStyle = '#e8eef8';
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD, y, W - PAD*2, ROW_H);
      ctx.fillStyle = '#1a1d23';
      ctx.font = '600 14px Segoe UI, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(nombre, PAD + 10, y + ROW_H/2);
      y += ROW_H;
    });
    y += 8;
  });

  _exportarImagen(cv, eq, diaKey, fecha, isIOS);
}

// Vista semana en sábado/domingo: L–V son días YA PASADOS. Aviso fijo para no preparar
// "el lunes" en el lunes que ya pasó (lo que se metía ahí no aparecía el lunes siguiente).
function _avisoFinDeSemana(){
  const grid = document.getElementById('grid');
  let el = document.getElementById('aviso-finde');
  const dw = new Date().getDay();
  let oculto = false; try{ oculto = sessionStorage.getItem('rm_finde_x') === '1'; }catch(e){}
  const mostrar = grid && vistaActual === 'semana' && (dw===6 || dw===0) && !oculto
    && typeof esSemanaActualDeVerdad === 'function' && esSemanaActualDeVerdad() && typeof window.irASemanaLunes === 'function';
  if(!mostrar){ if(el) el.remove(); return; }
  if(el) return;
  el = document.createElement('div');
  el.id = 'aviso-finde';
  el.style.cssText = 'margin:6px 12px;padding:8px 12px;border-radius:10px;background:#fef3c7;color:#78350f;font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
  const t = document.createElement('span'); t.style.flex = '1';
  t.textContent = '📅 Es fin de semana: de lunes a viernes ves días que YA HAN PASADO.';
  const b = document.createElement('button');
  b.textContent = 'Preparar la semana que viene →';
  b.style.cssText = 'border:none;border-radius:8px;padding:6px 10px;font-weight:700;background:#f59e0b;color:#1a1d23;cursor:pointer;';
  b.onclick = ()=>{ const h = new Date(); window.irASemanaLunes(new Date(h.getFullYear(), h.getMonth(), h.getDate() + (h.getDay()===0 ? 1 : 2))); };
  const x = document.createElement('button');
  x.textContent = '✕'; x.title = 'Ocultar';
  x.style.cssText = 'border:none;background:transparent;color:#78350f;font-size:15px;cursor:pointer;';
  x.onclick = ()=>{ try{ sessionStorage.setItem('rm_finde_x','1'); }catch(e){} el.remove(); };
  el.append(t, b, x);
  grid.parentNode.insertBefore(el, grid);
}
function renderCards(){
  _avisoFinDeSemana();
  const scrollYPrevio = window.scrollY;
  const scrollXPrevio = window.scrollX;

  let anclaIdx = -1;
  let anclaTop = 0;
  if(vistaActual === 'semana'){
    const filasActuales = document.querySelectorAll('.semana-tr-eq');
    for(let i = 0; i < filasActuales.length; i++){
      const rect = filasActuales[i].getBoundingClientRect();
      if(rect.bottom > 0 && rect.top < window.innerHeight){
        anclaIdx = i;
        anclaTop = rect.top;
        break;
      }
    }
  }
  function restaurarPosicion(){
    if(vistaActual === 'semana' && anclaIdx >= 0){
      const filasNuevas = document.querySelectorAll('.semana-tr-eq');
      const filaNueva = filasNuevas[anclaIdx];
      if(filaNueva){
        const nuevoTop = filaNueva.getBoundingClientRect().top;
        const diferencia = nuevoTop - anclaTop;
        if(Math.abs(diferencia) > 1){
          window.scrollBy(0, diferencia);
        }
        return;
      }
    }
    window.scrollTo(scrollXPrevio, scrollYPrevio);
  }

  const grid=document.getElementById('grid'); grid.innerHTML='';
  grid.className='cards-grid view-'+vistaActual;
  if(vistaActual==='semana'){
    renderFiltrosSemana();
    renderCardsSemana(grid);
    initDrag();
    let _obsDebounce = null;
    const _restaurarAgrupado = ()=>{
      clearTimeout(_obsDebounce);
      _obsDebounce = setTimeout(restaurarPosicion, 50);
    };
    if(window.ResizeObserver){
      const ro = new ResizeObserver(_restaurarAgrupado);
      ro.observe(grid);
      setTimeout(()=>ro.disconnect(), 1000);
    }
    if(window.MutationObserver){
      const mo = new MutationObserver(_restaurarAgrupado);
      mo.observe(grid, { childList:true, attributes:true });
      setTimeout(()=>mo.disconnect(), 1000);
    }
    requestAnimationFrame(() => {
      igualarZonasSemana(grid);
      sincronizarScrollBar(grid);
      restaurarPosicion();
      requestAnimationFrame(restaurarPosicion);
      setTimeout(restaurarPosicion, 120);
      setTimeout(restaurarPosicion, 300);
      setTimeout(restaurarPosicion, 600);
    });
    return;
  }
  if(eqF==='1ER EQUIPO'){
    grid.appendChild(buildCardPrimerEquipo());
  } else if(vistaActual==='2col' || vistaActual==='3col'){
    const lista = eqF==='TODOS' ? EQUIPOS.filter(e=>eqsMultiSel.has(e)) : [eqF];
    lista.forEach(eq=>grid.appendChild(buildCard(eq)));
  } else {
    const lista=eqF==='TODOS'?EQUIPOS:[eqF];
    lista.forEach(eq=>grid.appendChild(buildCard(eq)));
  }
  initDrag();
  requestAnimationFrame(() => {
    equalizarCards();
    restaurarPosicion();
    requestAnimationFrame(restaurarPosicion);
  });
}

function sincronizarScrollBar(grid){
  const bar = document.getElementById('scroll-sync-bar');
  const inner = document.getElementById('scroll-sync-inner');
  if(!bar || !inner || !grid) return;
  inner.style.width = grid.scrollWidth + 'px';
  let syncing = false;
  grid.onscroll = () => {
    if(syncing) return;
    syncing = true;
    bar.scrollLeft = grid.scrollLeft;
    syncing = false;
  };
  bar.onscroll = () => {
    if(syncing) return;
    syncing = true;
    grid.scrollLeft = bar.scrollLeft;
    syncing = false;
  };
}

function igualarZonasSemana(grid){
  const rows = grid.querySelectorAll('.semana-tr-eq');
  rows.forEach(tr => {
    const cells = tr.querySelectorAll('.semana-td-card');

    cells.forEach(td => {
      const z = td.querySelector('.zona-disponibles');
      const c = td.querySelector('.cols-estado');
      const cw = td.querySelector('.campo-wrap');
      if(z) z.style.minHeight = '';
      if(c) c.style.minHeight = '';
      if(cw) cw.style.marginTop = '';
    });

    let maxPreCampo = 0;
    cells.forEach(td => {
      const card = td.querySelector('.card');
      const cw = td.querySelector('.campo-wrap');
      if(!card || !cw) return;
      const cardTop = card.getBoundingClientRect().top;
      const cwTop = cw.getBoundingClientRect().top;
      const preCampo = cwTop - cardTop;
      maxPreCampo = Math.max(maxPreCampo, preCampo);
    });
    cells.forEach(td => {
      const card = td.querySelector('.card');
      const cw = td.querySelector('.campo-wrap');
      if(!card || !cw) return;
      const cardTop = card.getBoundingClientRect().top;
      const cwTop = cw.getBoundingClientRect().top;
      const preCampo = cwTop - cardTop;
      const diff = maxPreCampo - preCampo;
      if(diff > 2) cw.style.marginTop = diff + 'px';
    });

    let maxDisp = 0;
    cells.forEach(td => {
      const z = td.querySelector('.zona-disponibles');
      if(z) maxDisp = Math.max(maxDisp, z.scrollHeight);
    });
    if(maxDisp > 0){
      cells.forEach(td => {
        const z = td.querySelector('.zona-disponibles');
        if(z) z.style.minHeight = maxDisp + 'px';
      });
    }

    let maxCols = 0;
    cells.forEach(td => {
      const c = td.querySelector('.cols-estado');
      if(c) maxCols = Math.max(maxCols, c.scrollHeight);
    });
    if(maxCols > 0){
      cells.forEach(td => {
        const c = td.querySelector('.cols-estado');
        if(c) c.style.minHeight = maxCols + 'px';
      });
    }
  });
}

window.render = render;
window.renderDias = renderDias;
window.abrirCal = abrirCal;
window.cerrarCal = cerrarCal;
window.renderCal = renderCal;
window.resetCal = resetCal;
window.aplicarSemana = aplicarSemana;
// Ir a la semana de un lunes concreto usando exactamente el mismo cambio de semana que el
// calendario (guarda la actual, carga la otra, protege contra fallos de lectura).
window.irASemanaLunes = async function(fecha){
  _calLunesSel = new Date(fecha);
  await aplicarSemana();
  while(_aplicandoSemana || _semanaEnCola) await new Promise(r=>setTimeout(r, 100));
};
window.renderEqs = renderEqs;
window.renderCopyBar = renderCopyBar;
window.toggleVistaListaGlobal = toggleVistaListaGlobal;
window.toggleVistaListaCard = toggleVistaListaCard;
window.esVistaLista = esVistaLista;
window.reordenarEnZona = reordenarEnZona;
window.renombrarJugadorGlobal = renombrarJugadorGlobal;
window.buildListaView = buildListaView;
window.capturarLista = capturarLista;
window.renderCards = renderCards;
window.sincronizarScrollBar = sincronizarScrollBar;
window.igualarZonasSemana = igualarZonasSemana;
window.EQ_LABEL = EQ_LABEL;
Object.defineProperty(window, '_calFecha', { get:()=>_calFecha, set:(v)=>{_calFecha=v;}, configurable:true });

})();
}
