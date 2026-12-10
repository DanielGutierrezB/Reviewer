'use strict';
/**
 * El lote de Audio Pro con varias clases a la vez.
 *
 * Lo caro de equivocarse acá es plata y clases perdidas: dos tareas sobre la
 * misma clase pisan su `estado.json` y con él el `trackId` que evita volver a
 * pagar Adobe; un límite de créditos que llega a tres clases juntas no puede
 * pedir tres veces lo mismo, ni dejar a ninguna afuera cuando se retoma.
 *
 * Las clases son de mentira y el trabajo lo maneja la prueba: cada clase
 * espera a que la prueba la deje terminar, y así se arman a mano los cruces
 * que en la app dependen de la red.
 */

const lotes = require('../engine/audio-lote');
const proceso = require('../engine/audio-proceso');

const tick = () => new Promise(r => setImmediate(r));

const clases = n => Array.from({ length: n }, (_, i) => ({ archivo: `Clase ${String(i + 1).padStart(2, '0')}.mp4` }));

/**
 * Un `trabajar` que no termina hasta que la prueba lo suelta, y que anota
 * cuántas tareas hubo a la vez sobre cada clase y en total.
 */
function manual() {
    const abiertas = new Map();
    const veces = new Map();
    let enCurso = 0;
    let pico = 0;
    let pisadas = 0;
    const trabajar = clase => new Promise((resolve, reject) => {
        if (abiertas.has(clase.archivo)) pisadas++;
        enCurso++;
        pico = Math.max(pico, enCurso);
        veces.set(clase.archivo, (veces.get(clase.archivo) || 0) + 1);
        abiertas.set(clase.archivo, {
            listo: r => { enCurso--; abiertas.delete(clase.archivo); resolve(r); },
            falla: e => { enCurso--; abiertas.delete(clase.archivo); reject(e); }
        });
    });
    return {
        trabajar,
        abiertas: () => [...abiertas.keys()],
        soltar: (archivo, r = { ok: true }) => abiertas.get(archivo).listo(r),
        fallar: (archivo, e) => abiertas.get(archivo).falla(e),
        veces,
        pico: () => pico,
        pisadas: () => pisadas
    };
}

/** Suelta todo lo que esté abierto, con la misma respuesta, hasta que no quede nada. */
async function soltarTodo(m, r = { ok: true }) {
    // Las tareas arrancan un paso después de `correr`, no adentro.
    await tick();
    for (let vueltas = 0; vueltas < 100 && m.abiertas().length; vueltas++) {
        for (const a of m.abiertas()) m.soltar(a, r);
        await tick();
    }
}

module.exports = function (t) {
    t.grupo('El lote de Audio Pro: varias a la vez');

    t.test('el cupo es chico y está escrito', () => {
        // Diez a la vez dejan la Mac inusable mientras se revisa: las etapas
        // de ffmpeg comen CPU y la subida va entera en memoria.
        t.ok(lotes.PARALELO >= 2 && lotes.PARALELO <= 4, `PARALELO = ${lotes.PARALELO}`);
    });

    t.test('nunca hay más en vuelo que el cupo, y cada clase se hace una vez', async () => {
        const lote = lotes.crear(clases(10), 3);
        const m = manual();
        const fin = lotes.correr(lote, m.trabajar);
        await tick();
        t.eq(m.abiertas().length, 3, 'arrancan tres');
        await soltarTodo(m);
        const r = await fin;
        t.eq(m.pico(), 3, 'y nunca más de tres');
        t.eq(r.quedaron, 10);
        t.ok([...m.veces.values()].every(v => v === 1), 'ninguna clase se procesó dos veces');
    });

    t.test('la que termina libera su lugar enseguida, sin esperar a las otras', async () => {
        const lote = lotes.crear(clases(5), 2);
        const m = manual();
        const fin = lotes.correr(lote, m.trabajar);
        await tick();
        const [primera, segunda] = m.abiertas();
        m.soltar(primera);
        await tick();
        t.deep(m.abiertas().sort(), [segunda, 'Clase 03.mp4'].sort(), 'la tercera entra al lugar de la primera');
        await soltarTodo(m);
        await fin;
    });

    t.test('una clase rota queda en error y el resto sigue', async () => {
        const lote = lotes.crear(clases(4), 2);
        const m = manual();
        const fin = lotes.correr(lote, m.trabajar);
        await tick();
        m.fallar('Clase 01.mp4', new Error('el audio quedó corrido 50 ms'));
        await tick();
        await soltarTodo(m);
        const r = await fin;
        t.eq(r.fallaron, 1);
        t.eq(r.quedaron, 3);
        t.eq(lote.clases[0].error, 'el audio quedó corrido 50 ms', 'con el motivo para mostrarlo');
    });

    t.grupo('El lote de Audio Pro: sin créditos o sin sesión con varias en vuelo');

    t.test('tres límites juntos frenan el lote UNA vez y no se pierde ninguna clase', async () => {
        const lote = lotes.crear(clases(8), 3);
        const m = manual();
        const frenos = [];
        const fin = lotes.correr(lote, m.trabajar, { alFrenar: motivo => frenos.push(motivo) });
        await tick();
        for (const a of m.abiertas()) m.soltar(a, { ok: false, motivo: 'sin-creditos' });
        const r = await fin;

        t.deep(frenos, ['sin-creditos'], 'un solo aviso: una sola hora anotada, un solo reloj');
        t.eq(r.esperando, 'sin-creditos');
        t.eq(lote.clases.filter(c => c.etapa === 'sin-creditos').length, 8, 'las ocho esperan, también las que no habían arrancado');
        t.eq(lote.enVuelo.size, 0);
    });

    t.test('frenado, no arranca ninguna clase nueva aunque se libere lugar', async () => {
        const lote = lotes.crear(clases(6), 3);
        const m = manual();
        const fin = lotes.correr(lote, m.trabajar);
        await tick();
        const [a, b, c] = m.abiertas();
        m.soltar(a, { ok: false, motivo: 'sin-creditos' });
        await tick();
        t.deep(m.abiertas().sort(), [b, c].sort(), 'el lugar libre queda vacío');
        // Las otras dos ya habían pasado por Adobe: terminan, porque alinear,
        // masterizar y armar no gastan créditos.
        m.soltar(b);
        m.soltar(c);
        const r = await fin;
        t.eq(r.quedaron, 2);
        t.eq(r.esperando, 'sin-creditos');
        t.eq(m.veces.has('Clase 04.mp4'), false, 'la cuarta ni arrancó');
    });

    t.test('la sesión caída se pide una vez aunque la rechacen tres clases', async () => {
        const lote = lotes.crear(clases(3), 3);
        const m = manual();
        let pedidos = 0;
        const fin = lotes.correr(lote, m.trabajar, { alFrenar: () => pedidos++ });
        await tick();
        await soltarTodo(m, { ok: false, motivo: 'sin-sesion' });
        await fin;
        t.eq(pedidos, 1, 'una sola ventana de login');
        t.ok(lote.clases.every(c => c.etapa === 'sin-sesion'));
    });

    t.test('al retomar se hace todo lo que esperaba, cada clase una vez más', async () => {
        const lote = lotes.crear(clases(5), 2);
        const m = manual();
        const primera = lotes.correr(lote, m.trabajar);
        await tick();
        await soltarTodo(m, { ok: false, motivo: 'sin-creditos' });
        await primera;

        lotes.retomar(lote);
        t.ok(lote.clases.every(c => c.etapa === 'en espera'), 'vuelven a la fila');
        t.eq(lote.esperando, null);
        const segunda = lotes.correr(lote, m.trabajar);
        await soltarTodo(m);
        const r = await segunda;
        t.eq(r.quedaron, 5, 'ninguna se perdió');
        t.ok([...m.veces.values()].every(v => v <= 2), 'y ninguna se procesó de más');
    });

    t.test('retomar con la vuelta todavía corriendo no abre otra ni pasa el cupo', async () => {
        // El login puede entrar mientras dos clases siguen masterizando: lo
        // que se retome se suma a esa vuelta, con el mismo cupo.
        const lote = lotes.crear(clases(6), 3);
        const m = manual();
        const primera = lotes.correr(lote, m.trabajar);
        await tick();
        m.soltar(m.abiertas()[0], { ok: false, motivo: 'sin-sesion' });
        await tick();
        t.eq(m.abiertas().length, 2);

        lotes.retomar(lote);
        const otra = lotes.correr(lote, m.trabajar);
        t.eq(otra, null, 'no hay una segunda vuelta que cierre el lote');
        await tick();
        t.eq(m.abiertas().length, 3, 'llena el lugar libre y nada más');

        await soltarTodo(m);
        const r = await primera;
        t.eq(r.quedaron, 6);
        t.eq(m.pico(), 3);
        t.eq(m.pisadas(), 0, 'nunca dos tareas sobre la misma clase');
    });

    t.grupo('El lote de Audio Pro: cancelar');

    t.test('cancelar deja terminar lo que está en vuelo y no arranca nada más', async () => {
        const lote = lotes.crear(clases(6), 3);
        const m = manual();
        const fin = lotes.correr(lote, m.trabajar);
        await tick();
        lote.cancelado = true;
        const [a, b, c] = m.abiertas();
        m.soltar(a);
        m.soltar(b, { ok: false, motivo: 'cancelado' });
        m.soltar(c, { ok: false, motivo: 'cancelado' });
        const r = await fin;
        t.eq(r.cancelado, true);
        t.eq(r.quedaron, 1, 'la que llegó al final antes de enterarse queda hecha');
        t.eq(m.veces.size, 3, 'ninguna arrancó después de cancelar');
        t.eq(lote.clases[1].etapa, 'en espera', 'la cortada a mitad vuelve a la fila, no queda en error');
    });

    t.grupo('El lote de Audio Pro: la barra de avance');

    t.test('el avance va de 0 a 100 y nunca retrocede de etapa en etapa', () => {
        let antes = -1;
        for (const etapa of proceso.ETAPAS) {
            for (const f of [0, 0.5, 1]) {
                const pct = proceso.avance(etapa, f);
                t.ok(pct >= antes, `${etapa} ${f}: ${pct} después de ${antes}`);
                antes = pct;
            }
        }
        t.eq(proceso.avance('extraer', 0), 0);
        t.eq(proceso.avance('verificar', 1), 100);
        t.eq(Object.values(proceso.PESOS).reduce((a, b) => a + b, 0), 100, 'los pesos suman 100');
    });

    t.test('una clase que se retoma arranca con lo de antes ya contado', () => {
        // Adobe ya pagado en otra corrida: la barra no vuelve a cero.
        t.eq(proceso.avance('masterizar', 0), proceso.PESOS.extraer + proceso.PESOS.adobe + proceso.PESOS.alinear);
    });

    t.test('la espera de Adobe avanza siempre y no llega al final hasta que Adobe contesta', () => {
        const veinteMin = 20 * 60;
        const a = proceso.fraccionDeAdobe('procesando', 60_000, veinteMin);
        const b = proceso.fraccionDeAdobe('procesando', 10 * 60_000, veinteMin);
        const c = proceso.fraccionDeAdobe('procesando', 60 * 60_000, veinteMin);
        t.ok(a < b && b < c, `${a.toFixed(2)} < ${b.toFixed(2)} < ${c.toFixed(2)}`);
        t.ok(c < proceso.fraccionDeAdobe('descargando'), 'una hora esperando sigue antes de bajar');
        t.ok(proceso.fraccionDeAdobe('subiendo') < proceso.fraccionDeAdobe('procesando', 0, veinteMin));
        t.eq(proceso.fraccionDeAdobe('listo'), 1);
        // Lo que había antes: tiempo contra el plazo máximo de 45 minutos.
        t.ok(proceso.avance('adobe', proceso.fraccionDeAdobe('procesando', 5 * 60_000, veinteMin)) > 25,
            'cinco minutos en Adobe ya se ven en la barra');
    });
};
