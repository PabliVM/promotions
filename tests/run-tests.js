// Pruebas de guardado por semana: abren la app REAL (index.html) en Chromium con un
// Firebase simulado en memoria (tests/mock-firebase.js) y una fecha "falsa" controlada.
// Uso:  cd tests && npm install && npx playwright install chromium && npm test
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MOCK = fs.readFileSync(path.join(__dirname, 'mock-firebase.js'), 'utf8');
const PLANTILLA = { CASTILLA: ['A','B','C','D','E','F'] };

let STORE = {};
let fallos = 0, ok = 0;
function check(nombre, cond, info){
  if(cond){ ok++; console.log('  ✓ '+nombre); }
  else { fallos++; console.log('  ✗ '+nombre+(info!==undefined ? '  → '+JSON.stringify(info) : '')); }
}
function semilla(lunesKey){
  STORE = {};
  STORE['sesiones/principal'] = { plantillas: JSON.parse(JSON.stringify(PLANTILLA)), ultimaSemanaKey: lunesKey, data: {}, _ts: { __ts: 1 } };
}

async function abrir(browser, fecha){
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  p.errores = [];
  p.on('pageerror', e => p.errores.push(e.message));
  await p.exposeFunction('__persist', (k, v) => { if(v === null) delete STORE[k]; else STORE[k] = JSON.parse(v); });
  await p.addInitScript(([store, target]) => {
    window.__STORE__ = store;
    const RD = Date; window.__off = target - RD.now();
    class FD extends RD { constructor(...a){ if(a.length === 0) super(RD.now() + window.__off); else super(...a); } static now(){ return RD.now() + window.__off; } }
    window.Date = FD;
  }, [STORE, new Date(fecha).getTime()]);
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
  p.cerrar = () => ctx.close();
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
};

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for(const [nombre, fn] of Object.entries(PRUEBAS)){
    console.log('\n▶ ' + nombre);
    try { await fn(browser); } catch(e){ fallos++; console.log('  ✗ excepción: ' + e.message.split('\n')[0]); }
  }
  await browser.close();
  console.log(`\n${ok} correctas, ${fallos} fallidas`);
  process.exit(fallos ? 1 : 0);
})();
