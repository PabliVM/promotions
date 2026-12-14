// Pruebas de guardado por semana: abren la app REAL (index.html) en Chromium con un
// Firebase simulado en memoria (tests/mock-firebase.js) y una fecha "falsa" controlada.
// Uso:  cd tests && npm install && npx playwright install chromium && npm test
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MOCK = fs.readFileSync(path.join(__dirname, 'mock-firebase.js'), 'utf8');
const PLANTILLA = { CASTILLA: ['A','B','C','D','E','F','Z','R1','R2','R3','L1','S14','S14d','S21','S21d','S28','S28d','S04','S04d'], RMC: ['uso'], 'JUVENIL B': ['J1','J2','J3','V1','V2'], '1ER EQUIPO': ['P1'] };
const PERFILES = { 'a@test.com': ['CASTILLA','RMC','JUVENIL A'], 'b@test.com': ['JUVENIL B','JUVENIL C','CADETE A'] };

const STORE = {};
let fallos = 0, ok = 0;
function check(nombre, cond, info){
  if(cond){ ok++; console.log('  ✓ '+nombre); }
  else { fallos++; console.log('  ✗ '+nombre+(info!==undefined ? '  → '+JSON.stringify(info) : '')); }
}
function semilla(lunesKey, conPerfiles){
  for(const k of Object.keys(STORE)) delete STORE[k];
  STORE['sesiones/principal'] = { plantillas: JSON.parse(JSON.stringify(PLANTILLA)), ultimaSemanaKey: lunesKey, data: {}, _ts: { __ts: 1 } };
  if(conPerfiles) STORE['config/perfiles'] = { perfiles: JSON.parse(JSON.stringify(PERFILES)) };
}
const puede = (p, eq) => p.evaluate(eq => window.puedoEditarEquipo(eq), eq);
const banner = p => p.evaluate(() => (document.getElementById('bloqueo-banner') || {}).textContent || '');

const ABIERTAS = new Set();
const VERS = {}; // versión de cada documento en el almacén común (para transacciones)
async function difundir(origen, k, json){
  const v = VERS[k] || 0; // las páginas ignoran versiones más viejas (como Firestore, en orden)
  for(const q of ABIERTAS) if(q !== origen) await q.evaluate(([k, j, v]) => window.__remoteSet && window.__remoteSet(k, j, v), [k, json, v]).catch(()=>{});
}
async function abrir(browser, fecha, email, init){
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  p.errores = [];
  p.on('pageerror', e => p.errores.push(e.message));
  if(process.env.DEBUG) p.on('console', m => console.log('  [pág]', m.text().slice(0,160)));
  await p.exposeFunction('__persist', async (k, v) => {
    if(v === null) delete STORE[k]; else STORE[k] = JSON.parse(v);
    VERS[k] = (VERS[k] || 0) + 1;
    await difundir(p, k, v); // propagar a los otros "dispositivos" abiertos
  });
  await p.exposeFunction('__nodeGet', k => ({ v: VERS[k] || 0, json: STORE[k] === undefined ? null : JSON.stringify(STORE[k]) }));
  await p.exposeFunction('__nodeCommit', async (leidos, nuevos) => {
    if(Object.keys(leidos).some(k => (VERS[k] || 0) !== leidos[k])) return false;
    for(const n of nuevos){ if(n.json === null) delete STORE[n.path]; else STORE[n.path] = JSON.parse(n.json); VERS[n.path] = (VERS[n.path] || 0) + 1; }
    for(const n of nuevos) await difundir(p, n.path, n.json);
    return true;
  });
  await p.addInitScript(([store, target, email]) => {
    window.__STORE__ = store; window.__EMAIL = email;
    const RD = Date; window.__off = target - RD.now();
    class FD extends RD { constructor(...a){ if(a.length === 0) super(RD.now() + window.__off); else super(...a); } static now(){ return RD.now() + window.__off; } }
    window.Date = FD;
  }, [STORE, new Date(fecha).getTime(), email || 'a@test.com']);
  await p.route('**/*', async r => {
    const u = r.request().url();
    if(u.includes('gstatic.com')) return r.fulfill({ body: u.includes('app-compat') ? MOCK : '', contentType: 'application/javascript' });
    if(u.startsWith('http://app/')){
      const f = path.join(ROOT, decodeURIComponent(new URL(u).pathname));
      return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404 });
    }
    return r.fulfill({ body: '', contentType: 'application/javascript' }); // CDNs externos: vacíos
  });
  if(init) await p.addInitScript(init);
  await p.goto('http://app/index.html');
  await p.waitForFunction(() => typeof window.irASemanaLunes === 'function' && typeof _semanaKeyActual === 'string');
  await p.waitForTimeout(1500);
  await p.waitForFunction(() => !window._hayGuardadoPendiente, null, { timeout: 15000 }).catch(()=>{});
  ABIERTAS.add(p);
  p.cerrar = () => { ABIERTAS.delete(p); return ctx.close(); };
  return p;
}
const est = p => p.evaluate(() => ({ key: _semanaKeyActual, dia, data: JSON.parse(JSON.stringify(data)), primer: primerEquipoJugadores, notas: window._notasData }));
const editar = (p, fn, arg) => p.evaluate(([src, a]) => { (new Function('a', src))(a); autoGuardar(); }, [fn.toString().replace(/^[^{]*{|}$/g, ''), arg]);
const ponerCampo = (p, d, n) => editar(p, function(){ data[a[0]].CASTILLA.campo.push(a[1]); }, [d, n]);
const esperarGuardado = p => p.waitForTimeout(2500);
const irA = (p, y, m, d) => p.evaluate(([y,m,d]) => irASemanaLunes(new Date(y, m-1, d)), [y, m, d]);
const clickDia = (p, i) => p.evaluate(i => document.querySelectorAll('.dia-tab')[i].click(), i);
const campo = (s, d) => s.data[d].CASTILLA.campo;

const PRUEBAS = {
  async 'Guardar y recargar la misma semana'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await ponerCampo(p, 'MIÉRCOLES', 'A'); await esperarGuardado(p); await p.cerrar();
    p = await abrir(b, '2026-12-09T18:00');
    check('se conserva tras recargar', campo(await est(p), 'MIÉRCOLES').includes('A'));
    check('sin errores JS', !p.errores.length, p.errores); await p.cerrar();
  },
  async 'Sábado: preparar el lunes siguiente → aparece el lunes'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-12T10:00');
    await ponerCampo(p, 'SÁBADO', 'A'); await esperarGuardado(p);
    await irA(p, 2026, 12, 14);
    await ponerCampo(p, 'LUNES', 'C'); await esperarGuardado(p); await p.cerrar();
    p = await abrir(b, '2026-12-14T09:00');
    let s = await est(p);
    check('abre la semana nueva', s.key === '2026-12-14', s.key);
    check('el lunes tiene lo preparado', campo(s, 'LUNES').includes('C'), campo(s, 'LUNES'));
    await irA(p, 2026, 12, 7);
    check('la semana anterior sigue intacta', campo(await est(p), 'SÁBADO').includes('A'));
    await p.cerrar();
  },
  async 'Lunes: notas y 1er equipo se quedan en su semana'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-11T10:00');
    await editar(p, function(){ primerEquipoJugadores.VIERNES = ['Z']; window._notasData = { nota: 'semana 7' }; });
    await esperarGuardado(p); await p.cerrar();
    p = await abrir(b, '2026-12-14T09:00');
    let s = await est(p);
    check('semana nueva sin 1er equipo de la anterior', !(s.primer.VIERNES || []).includes('Z'), s.primer);
    check('semana nueva sin notas de la anterior', !(s.notas && s.notas.nota), s.notas);
    await irA(p, 2026, 12, 7); s = await est(p);
    check('1er equipo conservado en la anterior', (s.primer.VIERNES || []).includes('Z'), s.primer);
    check('notas conservadas en la anterior', s.notas && s.notas.nota === 'semana 7', s.notas);
    await p.cerrar();
  },
  async 'Cambio de año (diciembre → enero)'(b){
    semilla('2026-12-28');
    let p = await abrir(b, '2026-12-30T10:00');
    await ponerCampo(p, 'LUNES', 'A'); await ponerCampo(p, 'VIERNES', 'B'); await esperarGuardado(p); await p.cerrar();
    p = await abrir(b, '2027-01-02T10:00');
    let s = await est(p);
    check('lunes 28/12 conservado', campo(s, 'LUNES').includes('A'), campo(s, 'LUNES'));
    check('viernes 1/1 conservado', campo(s, 'VIERNES').includes('B'), campo(s, 'VIERNES'));
    await p.cerrar();
    p = await abrir(b, '2027-01-05T10:00');
    await irA(p, 2026, 12, 28); s = await est(p);
    check('semana archivada al pasar de año', campo(s, 'LUNES').includes('A') && campo(s, 'VIERNES').includes('B'), s.data.LUNES.CASTILLA);
    await p.cerrar();
  },
  async 'Editar otra semana y cambiar enseguida (<1,5 s)'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await irA(p, 2026, 11, 30);
    await ponerCampo(p, 'MARTES', 'D');
    await irA(p, 2026, 12, 7); // sin esperar al autoguardado
    await p.waitForTimeout(800); await p.cerrar();
    p = await abrir(b, '2026-12-09T12:00');
    await irA(p, 2026, 11, 30);
    check('el cambio rápido se guardó', campo(await est(p), 'MARTES').includes('D'));
    await p.cerrar();
  },
  async 'App abierta del sábado al lunes → se recarga'(b){
    semilla('2026-12-07');
    const p = await abrir(b, '2026-12-12T10:00');
    let recargas = 0; p.on('framenavigated', () => recargas++);
    await p.evaluate(() => window.dispatchEvent(new Event('focus'))); await p.waitForTimeout(400);
    check('mismo día: no recarga', recargas === 0);
    await p.evaluate(() => { window.__off += 2 * 86400000; window.dispatchEvent(new Event('focus')); });
    await p.waitForTimeout(1000);
    check('otra semana: recarga', recargas > 0);
    await p.cerrar();
  },
  async 'Fin de semana: tocar un día ya pasado ofrece la semana siguiente'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-12T10:00'), msg = '';
    p.once('dialog', d => { msg = d.message(); d.accept(); });
    await clickDia(p, 0); await p.waitForTimeout(800);
    let s = await est(p);
    check('pregunta', /14\/12/.test(msg), msg);
    check('Aceptar → lunes 14/12', s.key === '2026-12-14' && s.dia === 'LUNES', [s.key, s.dia]);
    await p.cerrar();
    p = await abrir(b, '2026-12-12T10:00');
    p.once('dialog', d => d.dismiss());
    await clickDia(p, 0); await p.waitForTimeout(400);
    check('Cancelar → se queda en 7/12', (await est(p)).key === '2026-12-07');
    let otra = false; p.once('dialog', d => { otra = true; d.dismiss(); });
    await clickDia(p, 1); await p.waitForTimeout(300);
    check('no vuelve a preguntar', !otra);
    await p.cerrar();
    p = await abrir(b, '2026-12-10T10:00');
    let jue = false; p.once('dialog', d => { jue = true; d.dismiss(); });
    await clickDia(p, 0); await p.waitForTimeout(300);
    check('entre semana no pregunta', !jue);
    await p.cerrar();
  },
  async 'Perfiles: dos a la vez en equipos distintos no se pisan'(b){
    semilla('2026-12-07', true);
    const pa = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    const pb = await abrir(b, '2026-12-09T10:00', 'b@test.com');
    check('A edita sus equipos', await puede(pa, 'CASTILLA') && !(await puede(pa, 'JUVENIL B')));
    check('B edita sus equipos', await puede(pb, 'JUVENIL B') && !(await puede(pb, 'CASTILLA')));
    await ponerCampo(pa, 'LUNES', 'A');
    await editar(pb, function(){ data.LUNES['JUVENIL B'].campo.push('J1'); });
    await pa.waitForTimeout(3500);
    await editar(pa, function(){ data.MARTES.CASTILLA.campo.push('B'); });
    await pa.waitForTimeout(3000);
    const sa = await est(pa);
    check('A ve lo de B sin recargar', sa.data.LUNES['JUVENIL B'].campo.includes('J1'), sa.data.LUNES['JUVENIL B'].campo);
    await pa.cerrar(); await pb.cerrar();
    const pc = await abrir(b, '2026-12-09T12:00', 'a@test.com');
    const s = await est(pc);
    check('Castilla de A guardado', campo(s, 'LUNES').includes('A') && campo(s, 'MARTES').includes('B'), [campo(s,'LUNES'), campo(s,'MARTES')]);
    check('Juvenil B de B guardado', s.data.LUNES['JUVENIL B'].campo.includes('J1'), s.data.LUNES['JUVENIL B'].campo);
    check('sin errores JS', !pc.errores.length, pc.errores);
    await pc.cerrar();
  },
  async 'Perfiles: semana siguiente preparada por los dos'(b){
    semilla('2026-12-07', true);
    const pa = await abrir(b, '2026-12-12T10:00', 'a@test.com');
    const pb = await abrir(b, '2026-12-12T10:00', 'b@test.com');
    await irA(pa, 2026, 12, 14); await irA(pb, 2026, 12, 14);
    await ponerCampo(pa, 'LUNES', 'C');
    await editar(pb, function(){ data.LUNES['JUVENIL B'].campo.push('J2'); });
    await pa.waitForTimeout(3500);
    await pa.cerrar(); await pb.cerrar();
    const pc = await abrir(b, '2026-12-14T09:00', 'b@test.com');
    const s = await est(pc);
    check('lunes con lo de A', campo(s, 'LUNES').includes('C'), campo(s, 'LUNES'));
    check('lunes con lo de B', s.data.LUNES['JUVENIL B'].campo.includes('J2'), s.data.LUNES['JUVENIL B'].campo);
    await pc.cerrar();
  },
  async 'Bloqueo: aviso, solo lectura y pedir control'(b){
    semilla('2026-12-07', true);
    const pa = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    const pb = await abrir(b, '2026-12-09T10:00', 'b@test.com');
    await pb.waitForTimeout(500);
    const t = await banner(pb);
    check('B ve el aviso de A', /a está editando CASTILLA, RMC, JUVENIL A/.test(t), t);
    await pb.evaluate(() => [...document.querySelectorAll('.filtro-eq-btn')].find(x => x.textContent === 'VER TODOS').click());
    const bloqueado = await pb.evaluate(() => {
      const el = document.querySelector('[data-eq-card="CASTILLA"]');
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
      (el.querySelector('*') || el).dispatchEvent(ev); return ev.defaultPrevented;
    });
    check('B no puede tocar Castilla', bloqueado);
    let msg = ''; pa.once('dialog', d => { msg = d.message(); d.accept(); });
    await pb.evaluate(() => [...document.querySelectorAll('#bloqueo-banner button')].find(x => /Pedir control/.test(x.textContent)).click());
    await pb.waitForTimeout(1500);
    check('A recibe la petición', /b pide el control de CASTILLA, RMC, JUVENIL A/.test(msg), msg);
    check('B ya puede editar Castilla', await puede(pb, 'CASTILLA'));
    check('A ya no puede editar Castilla', !(await puede(pa, 'CASTILLA')));
    await pa.cerrar(); await pb.cerrar();
  },
  async 'Bloqueo: mismo usuario en dos dispositivos'(b){
    semilla('2026-12-07', false);
    const p1 = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    const p2 = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    check('el primero edita', await puede(p1, 'CASTILLA'));
    check('el segundo en solo lectura', !(await puede(p2, 'CASTILLA')) && /está editando/.test(await banner(p2)));
    await p1.cerrar(); await p2.cerrar();
  },
  async 'Perfiles: salen los usuarios que han entrado'(b){
    semilla('2026-12-07', false);
    const pa = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    const pb = await abrir(b, '2026-12-09T10:00', 'c@test.com');
    await pb.waitForTimeout(500);
    await pa.evaluate(() => abrirPerfiles()); await pa.waitForTimeout(500);
    const txt = await pa.evaluate(() => document.body.innerText);
    check('aparece el otro usuario', /c@test\.com/.test(txt));
    // guardar perfiles no borra la lista de usuarios
    await pa.evaluate(() => [...document.querySelectorAll('button')].filter(x => x.textContent === 'Guardar').pop().click());
    await pa.waitForTimeout(500);
    check('los perfiles se guardan', !!(STORE['config/perfiles'] || {}).perfiles, STORE['config/perfiles']);
    check('la lista de usuarios se conserva', ((STORE['config/perfiles'] || {}).usuarios || []).includes('c@test.com'), STORE['config/perfiles']);
    await pa.cerrar(); await pb.cerrar();
  },
  async 'Vista por perfil: cada uno ve sus equipos (y puede ver todos)'(b){
    semilla('2026-12-07', true);
    const p = await abrir(b, '2026-12-09T10:00', 'b@test.com');
    await p.waitForTimeout(500);
    const filtro = () => p.evaluate(() => [..._filtroEqsActivos].sort().join(','));
    check('al entrar ve solo los suyos', (await filtro()) === 'CADETE A,JUVENIL B,JUVENIL C', await filtro());
    await p.evaluate(() => [...document.querySelectorAll('.filtro-eq-btn')].find(x => x.textContent === 'VER TODOS').click());
    check('VER TODOS muestra los 6', (await filtro()).split(',').length === 6, await filtro());
    await p.evaluate(() => [...document.querySelectorAll('.filtro-eq-btn')].find(x => x.textContent === 'MIS EQ.').click());
    check('MIS EQ. vuelve a los suyos', (await filtro()) === 'CADETE A,JUVENIL B,JUVENIL C', await filtro());
    check('sin errores JS', !p.errores.length, p.errores);
    await p.cerrar();
    const q = await abrir(b, '2026-12-09T10:00', 'x@test.com'); // sin perfil: todo como siempre
    check('sin perfil ve todos', (await q.evaluate(() => _filtroEqsActivos.size)) === 6);
    await q.cerrar();
  },
  async 'Sin equipos asignados: no bloquea a nadie'(b){
    semilla('2026-12-07', true);
    const pz = await abrir(b, '2026-12-09T10:00', 'z@test.com');
    const pa = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    check('el de los equipos edita', await puede(pa, 'CASTILLA'));
    check('el sin equipos no bloquea', !(await puede(pz, 'CASTILLA')));
    await pz.evaluate(() => { const el = document.querySelector('[data-eq-card="JUVENIL B"]');
      (el.querySelector('*') || el).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
    await pz.waitForTimeout(300);
    await pz.evaluate(() => [...document.querySelectorAll('#bloqueo-banner button')].find(x => /Editar igualmente/.test(x.textContent)).click());
    await pz.waitForTimeout(800);
    check('puede editar lo libre si lo pide', await puede(pz, 'JUVENIL B'));
    check('sin errores JS', !pz.errores.length && !pa.errores.length, pz.errores.concat(pa.errores));
    await pa.cerrar(); await pz.cerrar();
  },
  async 'Cerrar sesión o la página libera los equipos para el otro'(b){
    semilla('2026-12-07', false);
    let p1 = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    let p2 = await abrir(b, '2026-12-09T10:00', 'c@test.com');
    check('el segundo empieza en solo lectura', !(await puede(p2, 'CASTILLA')));
    await p1.evaluate(() => fbLogout()); await p1.waitForTimeout(800);
    await p2.waitForTimeout(800);
    check('tras ⏻ el otro puede editar al momento', await puede(p2, 'CASTILLA'));
    await p1.cerrar(); await p2.cerrar();
    // Página cerrada de golpe (sin poder liberar): libre en cuanto caduca
    p1 = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    p2 = await abrir(b, '2026-12-09T10:00', 'c@test.com');
    await p1.evaluate(() => { window.fbSoltarEquipos = async () => ({ ok:true }); }); // simula que no le da tiempo
    await p1.cerrar();
    await p2.evaluate(() => { window.__off += 80000; document.dispatchEvent(new Event('visibilitychange')); }); await p2.waitForTimeout(800);
    check('página cerrada: libre en ~1 min', await puede(p2, 'CASTILLA'));
    await p2.cerrar();
  },
  async 'Inactividad: 10 min sin tocar nada cierra sesión y libera'(b){
    semilla('2026-12-07', true);
    const pa = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    let recargas = 0; pa.on('framenavigated', () => recargas++);
    const id = await pa.evaluate(() => window._miDispositivoId);
    await pa.evaluate(() => { window.__off += 11 * 60000; document.dispatchEvent(new Event('visibilitychange')); });
    await pa.waitForTimeout(1500);
    const locks = (STORE['config/bloqueos'] || {}).locks || {};
    check('libera sus equipos', !Object.values(locks).some(l => l && l.owner === id), locks);
    check('cierra sesión y recarga', recargas > 0);
    await pa.cerrar();
  },
  // ───────── SEMANAS FUTURAS: lo que se mete con antelación tiene que seguir ahí siempre ─────────
  async 'Futuro: 24-dic preparado 2 semanas antes, comprobado día a día hasta enero'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await irA(p, 2026, 12, 21);
    await editar(p, function(){ const d = data.JUEVES; d.CASTILLA.campo.push('A','B'); d.CASTILLA.lesionados.push('C');
      d['JUVENIL B'].campo.push('J1'); primerEquipoJugadores.JUEVES = ['P1']; window._notasData = { nota: 'partido 24' }; });
    await esperarGuardado(p); await p.cerrar();
    const bien = s => s.key === '2026-12-21' && campo(s,'JUEVES').join() === 'A,B' && s.data.JUEVES.CASTILLA.lesionados.includes('C') &&
      s.data.JUEVES['JUVENIL B'].campo.includes('J1') && (s.primer.JUEVES||[]).includes('P1') && s.notas && s.notas.nota === 'partido 24';
    let malos = [];
    for(let d = new Date(2026, 11, 10); d <= new Date(2027, 0, 8); d.setDate(d.getDate() + 1)){
      const f = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
      p = await abrir(b, f + 'T10:00');
      const hoy = await p.evaluate(() => dia);
      await editar(p, function(){ data[a].RMC.campo.push('uso'); }, hoy); // uso normal ese día
      await esperarGuardado(p);
      await irA(p, 2026, 12, 21);
      const s = await est(p);
      if(!bien(s)) malos.push(f + ' → ' + JSON.stringify({ key: s.key, campo: campo(s,'JUEVES'), primer: s.primer.JUEVES, notas: s.notas }));
      if(p.errores.length) malos.push(f + ' errores: ' + p.errores.join(' | '));
      await p.cerrar();
    }
    check('intacto los 30 días (10-dic → 8-ene)', !malos.length, malos.slice(0, 5));
    p = await abrir(b, '2026-12-24T09:00');
    const s = await est(p);
    check('el mismo 24-dic se abre directamente con la alineación', bien(s) && s.dia === 'JUEVES', { key: s.key, dia: s.dia, campo: campo(s,'JUEVES') });
    await p.cerrar();
  },
  async 'Futuro: +1, +2, +3 y +4 semanas (cruzando el año) a la vez'(b){
    semilla('2026-12-07');
    const SEMS = [[2026,12,14,'S14'],[2026,12,21,'S21'],[2026,12,28,'S28'],[2027,1,4,'S04']];
    let p = await abrir(b, '2026-12-09T10:00');
    for(const [y,m,d,mk] of SEMS){ await irA(p, y, m, d); await ponerCampo(p, 'MARTES', mk); await ponerCampo(p, 'DOMINGO', mk + 'd'); }
    await esperarGuardado(p); await p.cerrar();
    for(const hoy of ['2026-12-09','2026-12-13','2026-12-14','2026-12-20','2026-12-21','2026-12-27','2026-12-28','2027-01-01','2027-01-04','2027-01-11','2027-02-01']){
      p = await abrir(b, hoy + 'T10:00');
      const malos = [];
      for(const [y,m,d,mk] of SEMS){
        await irA(p, y, m, d); const s = await est(p);
        if(campo(s,'MARTES').join() !== mk || campo(s,'DOMINGO').join() !== mk + 'd') malos.push(mk + ':' + campo(s,'MARTES') + '/' + campo(s,'DOMINGO'));
      }
      check('abriendo el ' + hoy + ': las 4 semanas intactas', !malos.length && !p.errores.length, malos.concat(p.errores));
      await p.cerrar();
    }
  },
  async 'Futuro: editar varias semanas sin esperar y cerrar enseguida'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await irA(p, 2026, 12, 21); await ponerCampo(p, 'JUEVES', 'R1');
    await irA(p, 2026, 12, 28); await ponerCampo(p, 'LUNES', 'R2');
    await irA(p, 2026, 12, 7);  await ponerCampo(p, 'MIÉRCOLES', 'R3');
    await p.waitForTimeout(1600); await p.cerrar();
    p = await abrir(b, '2026-12-24T10:00');
    let s = await est(p);
    check('24-dic con R1', campo(s,'JUEVES').includes('R1'), campo(s,'JUEVES'));
    await irA(p, 2026, 12, 28); check('28-dic con R2', campo(await est(p),'LUNES').includes('R2'));
    await irA(p, 2026, 12, 7);  check('semana actual con R3', campo(await est(p),'MIÉRCOLES').includes('R3'));
    await p.cerrar();
  },
  async 'Futuro: cambiar de idea (quitar y poner) no resucita lo borrado'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await irA(p, 2026, 12, 21); await ponerCampo(p, 'JUEVES', 'A'); await ponerCampo(p, 'JUEVES', 'B');
    await esperarGuardado(p); await p.cerrar();
    p = await abrir(b, '2026-12-15T10:00');
    await irA(p, 2026, 12, 21);
    await editar(p, function(){ data.JUEVES.CASTILLA.campo = data.JUEVES.CASTILLA.campo.filter(x => x !== 'A'); data.JUEVES.CASTILLA.campo.push('Z'); });
    await esperarGuardado(p); await p.cerrar();
    for(const hoy of ['2026-12-18','2026-12-24','2027-01-04']){
      p = await abrir(b, hoy + 'T10:00'); await irA(p, 2026, 12, 21);
      const c = campo(await est(p), 'JUEVES');
      check(hoy + ': queda B,Z (sin A)', c.join() === 'B,Z', c); await p.cerrar();
    }
  },
  async 'Futuro: dos usuarios preparan la misma semana a la vez'(b){
    semilla('2026-12-07', true);
    const pa = await abrir(b, '2026-12-09T10:00', 'a@test.com');
    const pb = await abrir(b, '2026-12-09T10:00', 'b@test.com');
    await irA(pa, 2026, 12, 21); await irA(pb, 2026, 12, 21);
    await editar(pa, function(){ data.JUEVES.CASTILLA.campo.push('A'); });
    await editar(pb, function(){ data.JUEVES['JUVENIL B'].campo.push('J1'); });
    await esperarGuardado(pa); await esperarGuardado(pb);
    await editar(pa, function(){ data.VIERNES.CASTILLA.campo.push('B'); });
    await editar(pb, function(){ data.VIERNES['JUVENIL B'].campo.push('J2'); });
    await esperarGuardado(pa); await esperarGuardado(pb);
    await pa.cerrar(); await pb.cerrar();
    for(const hoy of ['2026-12-21','2026-12-24']){
      for(const em of ['a@test.com','b@test.com']){
        const p = await abrir(b, hoy + 'T10:00', em); const s = await est(p);
        const ok4 = s.data.JUEVES.CASTILLA.campo.includes('A') && s.data.JUEVES['JUVENIL B'].campo.includes('J1') &&
                    s.data.VIERNES.CASTILLA.campo.includes('B') && s.data.VIERNES['JUVENIL B'].campo.includes('J2');
        check(hoy + ' (' + em[0] + '): lo de los dos', ok4, { J: s.data.JUEVES.CASTILLA.campo.concat(s.data.JUEVES['JUVENIL B'].campo), V: s.data.VIERNES.CASTILLA.campo.concat(s.data.VIERNES['JUVENIL B'].campo) });
        await p.cerrar();
      }
    }
  },
  async 'Futuro: uno prepara la semana que viene mientras el otro trabaja en la actual'(b){
    semilla('2026-12-07', true);
    const pa = await abrir(b, '2026-12-11T10:00', 'a@test.com');
    const pb = await abrir(b, '2026-12-11T10:00', 'b@test.com');
    await irA(pa, 2026, 12, 14);
    await editar(pa, function(){ data.LUNES.CASTILLA.campo.push('L1'); });
    await editar(pb, function(){ data.VIERNES['JUVENIL B'].campo.push('V1'); });
    await esperarGuardado(pa); await esperarGuardado(pb);
    await editar(pb, function(){ data.SÁBADO['JUVENIL B'].campo.push('V2'); }); await esperarGuardado(pb);
    await pa.cerrar(); await pb.cerrar();
    const p = await abrir(b, '2026-12-14T09:00', 'b@test.com'); let s = await est(p);
    check('lunes 14 con lo de A', campo(s,'LUNES').includes('L1'), campo(s,'LUNES'));
    await irA(p, 2026, 12, 7); s = await est(p);
    check('semana del 7 con lo de B', s.data.VIERNES['JUVENIL B'].campo.includes('V1') && s.data.SÁBADO['JUVENIL B'].campo.includes('V2'));
    await p.cerrar();
  },
  // ───────── Fallos encontrados en la auditoría independiente (regresión) ─────────
  async 'Auditoría: calendario entre diciembre y enero abre el año bueno'(b){
    semilla('2026-12-28');
    const p = await abrir(b, '2026-12-30T10:00');
    await irA(p, 2027, 1, 4);
    const v = await p.evaluate(() => { let r = null; window.elegirFechaOtraSemana = x => { r = x; }; abrirCal(); return r && [r.getFullYear(), r.getMonth(), r.getDate()]; });
    check('abre en 4-ene-2027', JSON.stringify(v) === '[2027,0,4]', v);
    await p.cerrar();
  },
  async 'Auditoría: cambiar a un día vacío no bloquea el guardado'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await editar(p, function(){ data.MIÉRCOLES.CASTILLA.campo.push('A','B','C'); }); await esperarGuardado(p);
    await editar(p, function(){ dia = 'JUEVES'; fijarTotalJugadoresConocido(); dia = 'MIÉRCOLES'; });
    await p.evaluate(() => { dia = 'JUEVES'; }); await editar(p, function(){ data.JUEVES.CASTILLA.lesionados.push('D'); });
    await esperarGuardado(p);
    const aviso = await p.evaluate(() => !!window._frenoYaAvisado);
    await p.cerrar();
    p = await abrir(b, '2026-12-09T12:00');
    check('sin aviso de freno', !aviso);
    check('lesionado del jueves guardado', (await est(p)).data.JUEVES.CASTILLA.lesionados.includes('D'));
    await p.cerrar();
  },
  async 'Auditoría: el rival es de su semana'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await p.evaluate(() => guardarRival('CASTILLA', 'RIVAL-7', 'SÁBADO')); await esperarGuardado(p);
    await irA(p, 2026, 12, 21);
    await p.evaluate(() => guardarRival('CASTILLA', 'RIVAL-24', 'JUEVES')); await p.waitForTimeout(300);
    await irA(p, 2026, 12, 7);
    check('semana actual: su rival', await p.evaluate(() => rivales.SÁBADO && rivales.SÁBADO.CASTILLA) === 'RIVAL-7');
    check('semana actual: sin el rival del 24', !(await p.evaluate(() => rivales.JUEVES && rivales.JUEVES.CASTILLA)));
    await p.cerrar();
    p = await abrir(b, '2026-12-24T10:00');
    check('el 24-dic tiene su rival', await p.evaluate(() => rivales.JUEVES && rivales.JUEVES.CASTILLA) === 'RIVAL-24');
    await irA(p, 2026, 12, 7);
    check('la semana del 7 conserva el suyo', await p.evaluate(() => rivales.SÁBADO && rivales.SÁBADO.CASTILLA) === 'RIVAL-7');
    await p.cerrar();
  },
  async 'Auditoría: salir de la app justo después de editar'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await ponerCampo(p, 'JUEVES', 'A');
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForTimeout(700); await p.cerrar();
    p = await abrir(b, '2026-12-09T12:00');
    check('semana actual: guardado', campo(await est(p), 'JUEVES').includes('A')); await p.cerrar();
    p = await abrir(b, '2026-12-09T10:00');
    await irA(p, 2026, 12, 21); await ponerCampo(p, 'JUEVES', 'B');
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForTimeout(700); await p.cerrar();
    p = await abrir(b, '2026-12-24T10:00');
    check('semana futura: guardado', campo(await est(p), 'JUEVES').includes('B')); await p.cerrar();
  },
  async 'Auditoría: sin conexión se sigue reintentando hasta guardar'(b){
    const off = p => p.evaluate(() => { window.__rt = window._db.runTransaction; window._db.runTransaction = async () => { throw new Error('unavailable'); }; });
    const on = (p, evento) => p.evaluate(ev => { window._db.runTransaction = window.__rt; if(ev) window.dispatchEvent(new Event('online')); }, evento);
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-10T10:00');
    await irA(p, 2026, 12, 21); await off(p);
    await ponerCampo(p, 'JUEVES', 'A'); await p.waitForTimeout(3000);
    check('aviso rojo visible sin conexión', await p.evaluate(() => !!document.getElementById('aviso-guardado-fallido')));
    await on(p, true); await p.waitForTimeout(3000);
    let w = STORE['semanas/2026-12-21'];
    check('semana futura: llega al volver la conexión', w && w.data.JUEVES.CASTILLA.campo.includes('A'));
    await off(p); await irA(p, 2026, 12, 7).catch(()=>{});
    await p.cerrar();
    p = await abrir(b, '2026-12-10T10:00'); await off(p);
    await ponerCampo(p, 'JUEVES', 'B'); await p.waitForTimeout(16000);
    check('semana actual: sigue pendiente (no se da por perdido)', await p.evaluate(() => window._hayGuardadoPendiente));
    await on(p, false); await p.waitForTimeout(13000);
    check('semana actual: guardado solo al volver (sin evento)', JSON.stringify(STORE['sesiones/principal']).includes('"B"'));
    await p.cerrar();
    p = await abrir(b, '2026-12-13T23:50'); await off(p);
    let recargas = 0; p.on('framenavigated', () => recargas++);
    await ponerCampo(p, 'DOMINGO', 'C'); await p.waitForTimeout(16000);
    await p.evaluate(() => { window.__off += 20 * 60000; window.dispatchEvent(new Event('focus')); }); await p.waitForTimeout(1500);
    check('domingo noche sin conexión: no recarga con cambios pendientes', recargas === 0);
    await on(p, true); await p.waitForTimeout(4000);
    await p.cerrar();
    p = await abrir(b, '2026-12-14T10:00'); await irA(p, 2026, 12, 7);
    check('el cambio del domingo sobrevive', campo(await est(p), 'DOMINGO').includes('C'));
    await p.cerrar();
  },
  async 'Auditoría: lunes sin poder leer la semana preparada'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-12T10:00');
    await irA(p, 2026, 12, 14); await ponerCampo(p, 'LUNES', 'C'); await esperarGuardado(p); await p.cerrar();
    const flaky = `(()=>{ let f; const t0 = Date.now(); Object.defineProperty(window,'fbCargarSemanaArchivada',{configurable:true, set(v){f=v;}, get(){ return async (...a)=>{ if(Date.now() - t0 < 6000) return {ok:false, reason:'error', message:'unavailable'}; return f(...a); }; }}); })();`;
    p = await abrir(b, '2026-12-14T09:00', 'a@test.com', flaky);
    check('mientras no puede leer: aviso de carga', await p.evaluate(() => !!document.getElementById('aviso-carga-semana')));
    await p.waitForFunction(() => !document.getElementById('aviso-carga-semana'), null, { timeout: 30000 });
    let s = await est(p);
    check('cuando vuelve la conexión: lo preparado aparece', s.key === '2026-12-14' && campo(s, 'LUNES').includes('C'), campo(s, 'LUNES'));
    await ponerCampo(p, 'MARTES', 'D'); await esperarGuardado(p);
    if(process.env.DEBUG) console.log('LOCAL', JSON.stringify((await est(p)).data.MARTES.CASTILLA.campo), 'STORE', STORE['sesiones/principal'].ultimaSemanaKey, Object.keys(STORE['sesiones/principal'].data).join(), JSON.stringify(STORE['sesiones/principal'].fechas), Object.entries(STORE['sesiones/principal'].data).map(([k,v])=>k+':'+v.CASTILLA.campo).join(' '), await p.evaluate(()=>[window._cambiandoSemana, window._hayGuardadoPendiente]));
    await p.cerrar();
    p = await abrir(b, '2026-12-14T12:00'); s = await est(p);
    check('tras recargar: lunes C y martes D', campo(s, 'LUNES').includes('C') && campo(s, 'MARTES').includes('D'), { key: s.key, L: campo(s, 'LUNES'), M: campo(s, 'MARTES'), cs: STORE['sesiones/principal'].ultimaSemanaKey });
    await p.cerrar();
  },
  async 'Auditoría: dos cambios de semana seguidos no mezclan semanas'(b){
    semilla('2026-12-07');
    let p = await abrir(b, '2026-12-09T10:00');
    await ponerCampo(p, 'JUEVES', 'A'); await esperarGuardado(p);
    await p.evaluate(() => { irASemanaLunes(new Date(2026, 11, 14)); irASemanaLunes(new Date(2026, 11, 21)); });
    await p.waitForTimeout(4000);
    const s = await est(p);
    check('acaba en la última semana pedida', s.key === '2026-12-21', s.key);
    check('la del 21 no tiene lo de la actual', !campo(s, 'JUEVES').includes('A'));
    const w = STORE['semanas/2026-12-14'];
    check('la del 14 no es copia de la actual', !w || !w.data.JUEVES.CASTILLA.campo.includes('A'));
    await p.cerrar();
  },
  async 'Auditoría: el lunes los dos abren a la vez (cada uno con lo suyo preparado)'(b){
    semilla('2026-12-07', true);
    let pa = await abrir(b, '2026-12-11T10:00', 'a@test.com');
    let pb = await abrir(b, '2026-12-11T10:00', 'b@test.com');
    await editar(pa, function(){ data.VIERNES.CASTILLA.campo.push('A'); });
    await editar(pb, function(){ data.VIERNES['JUVENIL B'].campo.push('J1'); });
    await esperarGuardado(pa); await esperarGuardado(pb);
    await irA(pa, 2026, 12, 14); await irA(pb, 2026, 12, 14);
    await editar(pa, function(){ data.LUNES.CASTILLA.campo.push('C'); });
    await editar(pb, function(){ data.LUNES['JUVENIL B'].campo.push('J2'); });
    await esperarGuardado(pa); await esperarGuardado(pb);
    await pa.cerrar(); await pb.cerrar();
    [pa, pb] = await Promise.all([abrir(b, '2026-12-14T09:00', 'a@test.com'), abrir(b, '2026-12-14T09:00', 'b@test.com')]);
    await editar(pa, function(){ data.MARTES.CASTILLA.campo.push('D'); });
    await editar(pb, function(){ data.MARTES['JUVENIL B'].campo.push('J3'); });
    await esperarGuardado(pa); await esperarGuardado(pb);
    await pa.cerrar(); await pb.cerrar();
    const p = await abrir(b, '2026-12-14T12:00', 'a@test.com'); let s = await est(p);
    const L = s.data.LUNES, M = s.data.MARTES;
    check('semana nueva: lo preparado por los dos', L.CASTILLA.campo.includes('C') && L['JUVENIL B'].campo.includes('J2'), [L.CASTILLA.campo, L['JUVENIL B'].campo]);
    check('semana nueva: lo editado el lunes por los dos', M.CASTILLA.campo.includes('D') && M['JUVENIL B'].campo.includes('J3'), [M.CASTILLA.campo, M['JUVENIL B'].campo]);
    await irA(p, 2026, 12, 7); s = await est(p);
    check('semana anterior intacta (los dos)', s.data.VIERNES.CASTILLA.campo.includes('A') && s.data.VIERNES['JUVENIL B'].campo.includes('J1') && !s.data.LUNES.CASTILLA.campo.includes('C'));
    await p.cerrar();
  },
  async 'Auditoría 2: sin conexión en una semana futura y luego otra'(b){
    const off = p => p.evaluate(() => { window.__rt = window._db.runTransaction; window._db.runTransaction = async () => { throw new Error('unavailable'); }; });
    const on = p => p.evaluate(() => { if(window.__rt) window._db.runTransaction = window.__rt; window.dispatchEvent(new Event('online')); });
    semilla('2026-12-07');
    const p = await abrir(b, '2026-12-10T10:00');
    await irA(p, 2026, 12, 21); await esperarGuardado(p);
    await off(p); await ponerCampo(p, 'JUEVES', 'A'); await esperarGuardado(p);
    await irA(p, 2026, 12, 28); await ponerCampo(p, 'LUNES', 'B'); await esperarGuardado(p);
    await on(p); await p.waitForTimeout(12000);
    await p.cerrar();
    const w = STORE['semanas/2026-12-21'], w2 = STORE['semanas/2026-12-28'];
    check('semana del 28 guardada', w2 && w2.data.LUNES.CASTILLA.campo.includes('B'));
    check('semana del 21 (24-dic) guardada', w && w.data.JUEVES.CASTILLA.campo.includes('A'), w && w.data.JUEVES.CASTILLA.campo);
  },
  async 'Auditoría 2: pestaña sin conexión durante el cambio de semana no pisa al otro'(b){
    const off = p => p.evaluate(() => { window.__rt = window._db.runTransaction; window._db.runTransaction = async () => { throw new Error('unavailable'); }; });
    const on = p => p.evaluate(() => { if(window.__rt) window._db.runTransaction = window.__rt; window.dispatchEvent(new Event('online')); });
    semilla('2026-12-07', true);
    const pa = await abrir(b, '2026-12-12T10:00', 'a@test.com');
    await irA(pa, 2026, 12, 14); await ponerCampo(pa, 'LUNES', 'C'); await esperarGuardado(pa);
    await off(pa); await ponerCampo(pa, 'MARTES', 'D'); await pa.waitForTimeout(3000);
    await pa.evaluate(() => { window.__off += 2 * 86400000; window.dispatchEvent(new Event('focus')); });
    const pb = await abrir(b, '2026-12-14T10:00', 'b@test.com');
    await editar(pb, function(){ data.LUNES['JUVENIL B'].campo.push('J1'); }); await esperarGuardado(pb);
    await pb.cerrar();
    await on(pa); await pa.waitForTimeout(5000); await pa.cerrar();
    const pc = await abrir(b, '2026-12-14T12:00', 'b@test.com'); const s = await est(pc);
    check('lo del otro (J1) se conserva', s.data.LUNES['JUVENIL B'].campo.includes('J1'), s.data.LUNES['JUVENIL B'].campo);
    check('lo hecho sin conexión (D) se conserva', campo(s, 'MARTES').includes('D'));
    check('lo preparado (C) se conserva', campo(s, 'LUNES').includes('C'));
    await pc.cerrar();
  },
  async 'Auditoría 2: rival puesto antes de esta versión sigue saliendo'(b){
    semilla('2026-12-07');
    STORE['sesiones/principal'].rivales = { LUNES: { CASTILLA: 'GETAFE' } };
    STORE['semanas/2026-12-14'] = { data: {}, pos: {}, _ts: { __ts: 2 } };
    const p = await abrir(b, '2026-12-14T09:00');
    const r = await p.evaluate(() => rivales.LUNES && rivales.LUNES.CASTILLA);
    check('el lunes 14 sigue con GETAFE', r === 'GETAFE', r);
    await p.cerrar();
  },
  async 'Auditoría 2: arranque sin poder leer nada no crea datos vacíos'(b){
    semilla('2026-12-07');
    STORE['sesiones/principal'].data = { 'MIÉRCOLES': { CASTILLA: { campo: ['A'] } } };
    const flaky = `(()=>{ let f; const t0 = Date.now(); Object.defineProperty(window,'fbCargarSesion',{configurable:true, set(v){f=v;}, get(){ return async (...a)=>{ if(Date.now() - t0 < 5000) return {ok:false, reason:'error', message:'unavailable'}; return f(...a); }; }}); })();`;
    const p = await abrir(b, '2026-12-09T10:00', 'a@test.com', flaky);
    await p.waitForFunction(() => !document.getElementById('aviso-carga-semana'), null, { timeout: 30000 });
    await p.waitForTimeout(2500);
    check('carga los datos reales al volver la conexión', campo(await est(p), 'MIÉRCOLES').includes('A'));
    check('no los ha pisado', JSON.stringify(STORE['sesiones/principal'].data).includes('"A"'));
    await p.cerrar();
  },
  async 'Copiar: los jugadores mantienen su posición en el campo'(b){
    semilla('2026-12-14');
    const p = await abrir(b, '2026-12-14T10:00');
    await editar(p, function(){ data.LUNES.CASTILLA.campo.push('A','B'); savePos('LUNES','CASTILLA','A',20,30); savePos('LUNES','CASTILLA','B',70,80); });
    await esperarGuardado(p);
    const copiar = (cfg) => p.evaluate(async c => {
      _copyTipo = c.tipo; _copyEqs = new Set(['CASTILLA']); _copyDiaOrigen = 'LUNES'; _copyModo = 'todo';
      _copyDiasDest = new Set(c.dias || []);
      _copyOrigenSemanaLunes = c.origen ? new Date(...c.origen) : null;
      _copyDiaSemanaLunes = c.destDia ? new Date(...c.destDia) : null;
      _copySemanaDestLunes = c.destSem ? new Date(...c.destSem) : null;
      await ejecutarCopia();
    }, cfg);
    const posDe = (d, n) => p.evaluate(([d, n]) => JSON.stringify(pos[key(d, 'CASTILLA', n)] || null), [d, n]);
    await copiar({ tipo: 'dia', dias: ['MARTES'] });
    check('misma semana: A y B en su sitio', (await posDe('MARTES','A')) === '[20,30]' && (await posDe('MARTES','B')) === '[70,80]', [await posDe('MARTES','A'), await posDe('MARTES','B')]);
    await copiar({ tipo: 'dia', dias: ['MIÉRCOLES'], origen: [2026, 11, 14] });
    check('origen elegido en el calendario: en su sitio', (await posDe('MIÉRCOLES','A')) === '[20,30]', await posDe('MIÉRCOLES','A'));
    await copiar({ tipo: 'dia', dias: ['JUEVES'], destDia: [2026, 11, 21] });
    await copiar({ tipo: 'semana', destSem: [2026, 11, 28] });
    await esperarGuardado(p);
    await irA(p, 2026, 12, 21);
    check('a otra semana (día): en su sitio', (await posDe('JUEVES','A')) === '[20,30]' && (await posDe('JUEVES','B')) === '[70,80]', [await posDe('JUEVES','A'), await posDe('JUEVES','B')]);
    await irA(p, 2026, 12, 28);
    check('a otra semana (semana entera): en su sitio', (await posDe('VIERNES','A')) === '[20,30]', await posDe('VIERNES','A'));
    check('sin errores JS', !p.errores.length, p.errores);
    await p.cerrar();
  },
};

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const filtro = process.env.PRUEBA ? new RegExp(process.env.PRUEBA, 'i') : null; // PRUEBA=texto → solo esas
  for(const [nombre, fn] of Object.entries(PRUEBAS)){
    if(filtro && !filtro.test(nombre)) continue;
    console.log('\n▶ ' + nombre);
    try { await fn(browser); } catch(e){ fallos++; console.log('  ✗ excepción: ' + e.message.split('\n')[0]); }
  }
  await browser.close();
  console.log(`\n${ok} correctas, ${fallos} fallidas`);
  process.exit(fallos ? 1 : 0);
})();
