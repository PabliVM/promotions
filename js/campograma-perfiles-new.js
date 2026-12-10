// ================================================
// CAMPOGRAMA-PERFILES.JS — Perfiles por equipos, bloqueo de edición por equipo,
// pedir/ceder control y cierre de sesión por inactividad (10 min).
// - Cada email tiene sus equipos (config/perfiles). Sin perfil = todos los equipos.
// - Cada dispositivo bloquea los equipos de su perfil (config/bloqueos). Los equipos
//   que tiene otro dispositivo, o que no son de tu perfil, se ven en solo lectura.
// - El guardado se fusiona por equipo/día (firebase-init), así nadie pisa al otro.
// ================================================
(function(){
  if(window.__rmPerfilesLoaded) return;
  window.__rmPerfilesLoaded = true;

  const TTL = 75000;               // bloqueo sin latido durante 75 s = libre (p. ej. página cerrada)
  const LATIDO = 25000;            // renovar bloqueo cada 25 s
  const INACTIVIDAD = 10 * 60000;  // cerrar sesión tras 10 min sin actividad
  const ESPERA_PETICION = 60000;   // sin respuesta en 1 min → se puede forzar

  let miId = null;
  try{ miId = sessionStorage.getItem('rm_disp_id'); }catch(e){}
  if(!miId){
    miId = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    try{ sessionStorage.setItem('rm_disp_id', miId); }catch(e){}
  }
  window._miDispositivoId = miId;

  let perfiles = {}, locks = {}, peticion = null, iniciado = false;
  let extras = [];                 // equipos fuera de mi perfil que me han cedido / he tomado
  let ultimaActividad = Date.now();
  let miPeticion = null;           // {equipos, para, ts} que he enviado yo
  let ultimaPeticionVista = 0, ultimoEstadoVisto = '';
  let cerrando = false;
  let mostrarLibre = false;        // avisar de equipos ajenos libres solo tras intentar tocarlos

  const miEmail = ()=> ((window._fbUser && window._fbUser.email) || '').toLowerCase();
  const nombreCorto = e => (e || 'otro dispositivo').split('@')[0];
  function equiposDePerfil(email){
    const p = perfiles[(email || miEmail())];
    if(Array.isArray(p) && p.length) return p.filter(e=>EQUIPOS.includes(e));
    // Sin equipos asignados pero otros sí tienen: no bloquea nada (toma solo lo que toque, con "Editar igualmente")
    const hayAsignados = Object.values(perfiles).some(x=>Array.isArray(x) && x.length);
    return hayAsignados ? [] : EQUIPOS.slice();
  }
  const deseados = ()=> Array.from(new Set(equiposDePerfil().concat(extras)));
  // Equipos de mi perfil, o null si no tengo perfil (= todos)
  window.misEquiposPerfil = function(){
    const p = perfiles[miEmail()];
    return (Array.isArray(p) && p.length && p.length < EQUIPOS.length) ? p.filter(e=>EQUIPOS.includes(e)) : null;
  };
  // "Mi página": mostrar solo mis equipos (los demás siguen a un toque en los filtros)
  window.aplicarVistaPerfil = function(){
    const mios = window.misEquiposPerfil();
    if(!mios) return;
    if(typeof _filtroEqsActivos !== 'undefined') _filtroEqsActivos = new Set(mios);
    if(typeof eqsMultiSel !== 'undefined') eqsMultiSel = new Set(mios);
    if(typeof renderFiltrosSemana === 'function') renderFiltrosSemana();
    if(typeof renderMultiEqBar === 'function') renderMultiEqBar();
    if(typeof renderCards === 'function') renderCards();
    if(typeof vistaActual !== 'undefined' && vistaActual === 'semana' && typeof igualarZonasSemana === 'function')
      requestAnimationFrame(()=>igualarZonasSemana(document.getElementById('grid')));
  };
  let vistaPerfilAplicada = false;
  const lockVivo = l => !!l && !!l.owner && (Date.now() - (l.ts||0)) <= TTL;

  // ¿Puede este dispositivo editar ese equipo? Antes de cargar los bloqueos (o sin
  // Firebase) se permite todo, como siempre.
  window.puedoEditarEquipo = function(eq){
    if(!iniciado) return true;
    const l = locks[eq];
    return !!l && l.owner === miId;
  };

  // ── Bloqueos ──
  async function tomar(equipos, forzar){
    if(!window.fbTomarEquipos || !window._fbReady || cerrando) return null;
    const r = await window.fbTomarEquipos(miId, miEmail(), equipos, TTL, !!forzar);
    return r;
  }
  function latido(){
    if(!iniciado || cerrando || document.visibilityState === 'hidden') return;
    if(Date.now() - ultimaActividad > INACTIVIDAD){ cerrarPorInactividad(); return; }
    tomar(deseados(), false);
  }

  // ── Interfaz ──
  function css(){
    let st = document.getElementById('bloqueo-css');
    if(!st){ st = document.createElement('style'); st.id = 'bloqueo-css'; document.head.appendChild(st); }
    const bloqueados = iniciado ? EQUIPOS.filter(eq=>!window.puedoEditarEquipo(eq)) : [];
    st.textContent = bloqueados.map(eq=>`[data-eq-card="${eq}"]`).join(',') +
      (bloqueados.length ? '{opacity:.6;filter:grayscale(.35);}' : '') +
      '#bloqueo-banner{position:fixed;left:8px;right:8px;bottom:8px;z-index:9000;background:#1e293b;color:#fff;border-radius:12px;padding:10px 12px;font-family:\'Segoe UI\',sans-serif;font-size:13px;box-shadow:0 4px 18px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:6px;max-width:640px;margin:0 auto;}' +
      '#bloqueo-banner .bl-fila{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}' +
      '#bloqueo-banner .bl-txt{flex:1;min-width:160px;line-height:1.35;}' +
      '#bloqueo-banner button{border:none;border-radius:8px;padding:6px 10px;font-weight:700;font-size:12px;cursor:pointer;background:#fbbf24;color:#1a1d23;}' +
      '#bloqueo-banner button[disabled]{opacity:.6;cursor:default;}' +
      '#bloqueo-banner .bl-x{background:transparent;color:#cbd5e1;padding:2px 6px;font-size:16px;}';
  }
  let bannerOculto = '';
  function grupos(){
    // { clave: {tipo:'otro'|'libre', owner, email, equipos:[]} } de los equipos que no puedo editar
    const g = {};
    EQUIPOS.forEach(eq=>{
      if(window.puedoEditarEquipo(eq)) return;
      const l = locks[eq];
      if(lockVivo(l) && l.owner !== miId){
        const k = 'o:' + l.owner;
        (g[k] = g[k] || { tipo:'otro', owner:l.owner, email:l.email, equipos:[] }).equipos.push(eq);
      } else if(mostrarLibre){
        (g.libre = g.libre || { tipo:'libre', equipos:[] }).equipos.push(eq);
      }
    });
    return g;
  }
  function pintarBanner(){
    css();
    let b = document.getElementById('bloqueo-banner');
    const g = iniciado ? grupos() : {};
    const firma = JSON.stringify(g) + JSON.stringify(miPeticion);
    if(!Object.keys(g).length || bannerOculto === firma){ if(b) b.remove(); return; }
    if(!b){ b = document.createElement('div'); b.id = 'bloqueo-banner'; document.body.appendChild(b); }
    b.innerHTML = '';
    Object.values(g).forEach(gr=>{
      const fila = document.createElement('div'); fila.className = 'bl-fila';
      const t = document.createElement('div'); t.className = 'bl-txt';
      const eqs = gr.equipos.join(', ');
      const btn = document.createElement('button');
      if(gr.tipo === 'otro'){
        t.textContent = '🔒 ' + nombreCorto(gr.email) + ' está editando ' + eqs + '. Tú solo puedes verlo.';
        const esperando = miPeticion && miPeticion.para === gr.owner && (Date.now() - miPeticion.ts) < ESPERA_PETICION;
        const sinRespuesta = miPeticion && miPeticion.para === gr.owner && !esperando;
        if(esperando){ btn.textContent = 'Esperando respuesta…'; btn.disabled = true; }
        else if(sinRespuesta){
          btn.textContent = 'Forzar control';
          btn.onclick = ()=>{
            if(!confirm('No responde. ¿Tomar el control de ' + eqs + '?\n\nLo que ' + nombreCorto(gr.email) + ' no haya guardado todavía en esos equipos puede perderse.')) return;
            extras = Array.from(new Set(extras.concat(gr.equipos)));
            miPeticion = null;
            tomar(gr.equipos, true);
          };
        } else {
          btn.textContent = 'Pedir control';
          btn.onclick = async ()=>{
            miPeticion = { equipos: gr.equipos, para: gr.owner, ts: Date.now() };
            ultimoEstadoVisto = '';
            await window.fbPedirControl({ de: miId, email: miEmail(), para: gr.owner, equipos: gr.equipos });
            toast('📨 Petición enviada a ' + nombreCorto(gr.email));
            pintarBanner();
            setTimeout(pintarBanner, ESPERA_PETICION + 500);
          };
        }
      } else {
        t.textContent = '🔒 ' + eqs + ': no son de tu perfil (solo lectura).';
        btn.textContent = 'Editar igualmente';
        btn.onclick = ()=>{
          extras = Array.from(new Set(extras.concat(gr.equipos)));
          tomar(gr.equipos, false);
        };
      }
      fila.appendChild(t); fila.appendChild(btn);
      b.appendChild(fila);
    });
    const x = document.createElement('button'); x.className = 'bl-x'; x.textContent = '✕'; x.title = 'Ocultar';
    x.onclick = ()=>{ bannerOculto = firma; b.remove(); };
    b.firstChild && b.firstChild.appendChild(x);
  }

  // ── Peticiones de control ──
  async function esperarGuardado(maxMs){
    const t0 = Date.now();
    while(window._hayGuardadoPendiente && Date.now() - t0 < maxMs) await new Promise(r=>setTimeout(r, 300));
  }
  function manejarPeticion(){
    const p = peticion;
    if(!p) return;
    if(p.para === miId && p.estado === 'pendiente' && p.ts !== ultimaPeticionVista){
      ultimaPeticionVista = p.ts;
      const eqs = (p.equipos||[]).filter(eq=>locks[eq] && locks[eq].owner === miId);
      if(!eqs.length){ window.fbResponderPeticion('rechazada'); return; }
      setTimeout(async ()=>{
        const ok = confirm('✋ ' + nombreCorto(p.email) + ' pide el control de ' + eqs.join(', ') + '.\n\n¿Cederlo? (se guarda antes lo pendiente)');
        if(ok){
          await esperarGuardado(8000);
          extras = extras.filter(e=>!eqs.includes(e));
          await window.fbSoltarEquipos(miId, eqs, p.de, p.email);
          toast('🤝 Control cedido a ' + nombreCorto(p.email));
        } else {
          await window.fbResponderPeticion('rechazada');
        }
      }, 0);
    }
    if(p.de === miId && miPeticion && p.estado !== 'pendiente' && ultimoEstadoVisto !== p.estado + p.ts){
      ultimoEstadoVisto = p.estado + p.ts;
      if(p.estado === 'aceptada'){
        extras = Array.from(new Set(extras.concat(p.equipos||[])));
        toast('✅ Ya puedes editar ' + (p.equipos||[]).join(', '));
      } else if(p.estado === 'rechazada'){
        toast('❌ ' + 'No te han cedido el control');
      }
      miPeticion = null;
    }
  }

  // ── Bloqueo de la interacción en equipos que no puedo editar ──
  let ultimoAviso = 0;
  function interceptar(ev){
    if(!iniciado) return;
    const card = ev.target && ev.target.closest ? ev.target.closest('[data-eq-card]') : null;
    if(!card) return;
    const eq = card.dataset.eqCard;
    if(!eq || !EQUIPOS.includes(eq) || window.puedoEditarEquipo(eq)) return;
    if(ev.type === 'keydown' && (ev.key === 'Tab' || ev.key === 'Escape')) return;
    ev.stopPropagation();
    if(ev.type !== 'touchstart' && ev.type !== 'mousedown') ev.preventDefault();
    if(Date.now() - ultimoAviso > 2500 && (ev.type === 'click' || ev.type === 'touchstart' || ev.type === 'keydown')){
      ultimoAviso = Date.now();
      const l = locks[eq];
      toast(lockVivo(l) && l.owner !== miId ? '🔒 ' + eq + ': lo está editando ' + nombreCorto(l.email) : '🔒 ' + eq + ': no es de tu perfil');
      mostrarLibre = true; bannerOculto = ''; pintarBanner();
    }
  }
  ['mousedown','touchstart','click','dblclick','dragstart','input','change','keydown','contextmenu']
    .forEach(t=>document.addEventListener(t, interceptar, true));

  // ── Inactividad ──
  ['pointerdown','keydown','touchstart','wheel','mousemove','scroll'].forEach(t=>
    document.addEventListener(t, ()=>{ ultimaActividad = Date.now(); }, { capture:true, passive:true }));
  async function cerrarPorInactividad(){
    if(cerrando) return;
    cerrando = true;
    try{
      await esperarGuardado(10000);
      if(window.fbSoltarEquipos) await window.fbSoltarEquipos(miId);
      try{ sessionStorage.setItem('rm_echado', '1'); }catch(e){}
      if(window.fbLogout) await window.fbLogout();
    }catch(e){ console.warn('cierre por inactividad:', e); }
    location.reload();
  }
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState !== 'visible' || !iniciado) return;
    if(Date.now() - ultimaActividad > INACTIVIDAD) cerrarPorInactividad();
    else latido();
  });
  window.addEventListener('pagehide', ()=>{ if(iniciado && window.fbSoltarEquipos) window.fbSoltarEquipos(miId); });
  // Cerrar sesión (botón ⏻) libera antes mis equipos para que otro pueda editarlos ya
  if(typeof window.fbLogout === 'function' && !window.fbLogout.__sueltaEquipos){
    const _logoutOriginal = window.fbLogout;
    window.fbLogout = async function(){
      cerrando = true;
      try{
        await esperarGuardado(8000);
        if(window.fbSoltarEquipos) await window.fbSoltarEquipos(miId);
      }catch(e){ console.warn('soltar equipos al cerrar sesión:', e); }
      return _logoutOriginal.apply(this, arguments);
    };
    window.fbLogout.__sueltaEquipos = true;
  }
  document.addEventListener('DOMContentLoaded', ()=>{
    let echado = null;
    try{ echado = sessionStorage.getItem('rm_echado'); sessionStorage.removeItem('rm_echado'); }catch(e){}
    if(echado){ const el = document.getElementById('login-error'); if(el) el.textContent = 'Sesión cerrada tras 10 minutos sin actividad.'; }
  });

  // ── Arranque ──
  let iniciandoBloqueo = false, escuchando = false;
  async function iniciar(){
    if(iniciado || iniciandoBloqueo || !window.fbEscucharBloqueos) return;
    iniciandoBloqueo = true;
    const rp = await window.fbCargarPerfiles();
    perfiles = (rp && rp.perfiles) || {};
    ultimaActividad = Date.now();
    if(!vistaPerfilAplicada){ vistaPerfilAplicada = true; window.aplicarVistaPerfil(); }
    if(miEmail() && window.fbRegistrarUsuario && !((rp && rp.usuarios) || []).includes(miEmail())) window.fbRegistrarUsuario(miEmail());
    if(!escuchando){
      escuchando = true;
      window.fbEscucharBloqueos(d=>{
        locks = (d && d.locks) || {};
        peticion = (d && d.peticion) || null;
        manejarPeticion();
        pintarBanner();
        // Si alguno de mis equipos acaba de quedar libre (el otro cerró sesión), tomarlo ya
        if(iniciado && !cerrando && document.visibilityState !== 'hidden' &&
           deseados().some(eq=>!locks[eq] || !locks[eq].owner)) tomar(deseados(), false);
      });
    }
    // El bloqueo solo se activa si Firebase responde; si no, se sigue como siempre
    // (todo editable) y se reintenta.
    const r = await tomar(deseados(), false);
    if(!r || !r.ok){ setTimeout(()=>{ iniciandoBloqueo = false; iniciar(); }, 15000); return; }
    iniciado = true;
    pintarBanner();
    setInterval(latido, LATIDO);
    setInterval(()=>{ if(!cerrando && Date.now() - ultimaActividad > INACTIVIDAD) cerrarPorInactividad(); }, 30000);
  }
  if(window._fbReady) setTimeout(iniciar, 0);
  window.addEventListener('firebase-ready', ()=>iniciar());

  // ── Modal de Perfiles (qué equipos tiene cada email) ──
  window.abrirPerfiles = async function(){
    const rp = await window.fbCargarPerfiles();
    const edit = JSON.parse(JSON.stringify((rp && rp.perfiles) || perfiles || {}));
    if(miEmail() && !edit[miEmail()]) edit[miEmail()] = [];
    // Usuarios que ya han entrado alguna vez (aunque aún no tengan equipos asignados)
    ((rp && rp.usuarios) || []).forEach(e=>{ if(e && !edit[e]) edit[e] = []; });
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:10600;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;';
    const box = document.createElement('div');
    box.style.cssText = 'background:#fff;color:#1a1d23;border-radius:14px;padding:18px;max-width:520px;width:100%;max-height:85vh;overflow:auto;font-family:\'Segoe UI\',sans-serif;';
    ov.appendChild(box);
    function pintar(){
      box.innerHTML = '<div style="font-size:16px;font-weight:800;margin-bottom:4px;">👥 Perfiles</div>' +
        '<div style="font-size:12px;color:#5a6170;margin-bottom:12px;line-height:1.4;">Marca qué equipos edita cada usuario. Sin equipos marcados = todos. Cada uno solo podrá editar los suyos y no pisará los del otro.</div>';
      Object.keys(edit).sort().forEach(email=>{
        const fila = document.createElement('div');
        fila.style.cssText = 'border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;';
        const cab = document.createElement('div');
        cab.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:13px;margin-bottom:6px;';
        cab.textContent = email + (email === miEmail() ? ' (tú)' : '');
        const del = document.createElement('button');
        del.textContent = '🗑'; del.title = 'Quitar';
        del.style.cssText = 'border:none;background:none;cursor:pointer;font-size:14px;';
        del.onclick = ()=>{ delete edit[email]; pintar(); };
        cab.appendChild(del); fila.appendChild(cab);
        const chips = document.createElement('div');
        chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
        EQUIPOS.forEach(eq=>{
          const l = document.createElement('label');
          l.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:12px;background:#f1f5f9;border-radius:8px;padding:4px 8px;cursor:pointer;';
          const cb = document.createElement('input'); cb.type = 'checkbox';
          cb.checked = (edit[email]||[]).includes(eq);
          cb.onchange = ()=>{
            const s = new Set(edit[email]||[]);
            cb.checked ? s.add(eq) : s.delete(eq);
            edit[email] = EQUIPOS.filter(e=>s.has(e));
          };
          l.appendChild(cb); l.appendChild(document.createTextNode(eq));
          chips.appendChild(l);
        });
        fila.appendChild(chips); box.appendChild(fila);
      });
      const add = document.createElement('div');
      add.style.cssText = 'display:flex;gap:6px;margin:10px 0 14px;';
      const inp = document.createElement('input');
      inp.type = 'text'; inp.placeholder = 'Uno o varios emails (pega la lista)';
      inp.style.cssText = 'flex:1;padding:8px 10px;border:1.5px solid #dfe1e6;border-radius:8px;font-size:13px;';
      const bAdd = document.createElement('button'); bAdd.textContent = '+ Añadir';
      bAdd.style.cssText = 'border:none;border-radius:8px;padding:8px 12px;background:#e2e8f0;font-weight:700;cursor:pointer;';
      // Admite varios emails pegados de golpe (separados por comas, espacios o líneas)
      bAdd.onclick = ()=>{
        const nuevos = inp.value.toLowerCase().split(/[\s,;]+/).filter(e=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
        nuevos.forEach(e=>{ if(!edit[e]) edit[e] = []; });
        if(nuevos.length) pintar(); else toast('Escribe uno o varios emails válidos');
      };
      add.appendChild(inp); add.appendChild(bAdd); box.appendChild(add);
      const pie = document.createElement('div'); pie.style.cssText = 'display:flex;gap:8px;';
      const bC = document.createElement('button'); bC.textContent = 'Cancelar';
      bC.style.cssText = 'flex:1;padding:10px;border-radius:10px;border:1px solid #dfe1e6;background:#fff;font-weight:700;cursor:pointer;';
      bC.onclick = ()=>ov.remove();
      const bG = document.createElement('button'); bG.textContent = 'Guardar';
      bG.style.cssText = 'flex:1;padding:10px;border-radius:10px;border:none;background:#1e3a8a;color:#fff;font-weight:700;cursor:pointer;';
      bG.onclick = async ()=>{
        const r = await window.fbGuardarPerfiles(edit);
        if(!r || !r.ok){ toast('❌ No se pudieron guardar los perfiles'); return; }
        perfiles = edit;
        // Soltar lo que ya no es de mi perfil (salvo lo cedido) y tomar lo nuevo
        const quiero = deseados();
        const sobran = EQUIPOS.filter(eq=>!quiero.includes(eq) && locks[eq] && locks[eq].owner === miId);
        if(sobran.length) await window.fbSoltarEquipos(miId, sobran);
        await tomar(quiero, false);
        window.aplicarVistaPerfil();
        ov.remove();
        toast('✅ Perfiles guardados');
      };
      pie.appendChild(bC); pie.appendChild(bG); box.appendChild(pie);
    }
    pintar();
    ov.addEventListener('click', e=>{ if(e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
  };
})();
