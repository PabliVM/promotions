// Pruebas de guardado por semana: abren la app REAL (index.html) en Chromium con un
// Firebase simulado en memoria (tests/mock-firebase.js) y una fecha "falsa" controlada.
// Uso:  cd tests && npm install && npx playwright install chromium && npm test
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MOCK = fs.readFileSync(path.join(__dirname, 'mock-firebase.js'), 'utf8');
const PLANTILLA = { CASTILLA: ['A','B','C','D','E','F'], 'JUVENIL B': ['J1','J2','J3'] };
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
async function abrir(browser, fecha, email){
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
