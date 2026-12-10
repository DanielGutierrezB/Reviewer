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

const fs = require('fs');
const path = require('path');

const lotes = require('../engine/audio-lote');
const proceso = require('../engine/audio-proceso');
const recorrido = require('../engine/audio-clase');
const temporal = require('./lib/temporal');

const tick = () => new Promise(r => setImmediate(r));

const escribir = (ruta, contenido) => temporal.archivo(path.dirname(ruta), path.basename(ruta), contenido);

/**
 * Lo que `media-probe` diría de un render de mentira: lleva la marca si lo
 * escribió el `entregar` de mentira, que empieza con «procesado».
 */
async function medirDeMentira(ruta) {
    let contenido;
    try {
        contenido = fs.readFileSync(ruta, 'utf8');
    } catch (e) {
        return { ok: false, error: e.message };
    }
    return temporal.media({ audioHandler: contenido.startsWith('procesado') ? proceso.MARCA_DEL_AUDIO : 'SoundHandler' });
}

/** El recorrido de la app, con los renders medidos como los de mentira. */
const recorrer = (dir, clase, lote, como) => recorrido.recorrer(dir, clase, lote, { medir: medirDeMentira, ...como });

const marcada = async ruta => proceso.esProcesada(await medirDeMentira(ruta));

/**
 * Las etapas de mentira, con archivos de verdad: cada una deja lo que dejaría
 * la de la app. `entregar` hace con el disco lo mismo que la de verdad —arma
 * a un temporal y lo pone en el lugar del render con `reemplazar`— y cuenta
 * cuántas veces se reemplazó cada render.
 *
 * `entregar` tira si le toca dos veces al mismo render. Sin eso, un recorrido
 * que diera vueltas colgaría la corrida entera, y el corredor no avisa de una
 * prueba que no termina.
 */
function etapasDeMentira(cambios = {}) {
    const publicados = new Map();
    const hacer = {
        extraer: async ({ rutas }) => {
            escribir(rutas.vozOriginal, `voz de ${path.basename(rutas.render)}`);
            escribir(rutas.original, 'wav');
        },
        adobe: async ({ rutas }) => { escribir(rutas.adobeCrudo, 'adobe'); },
        alinear: async ({ rutas }) => { escribir(rutas.adobe, 'adobe alineado'); },
        masterizar: async ({ rutas, estado }) => {
            escribir(rutas.master, 'master');
            estado.modo = 2;
        },
        entregar: async ({ rutas, estado, inicial }) => {
            const n = (publicados.get(rutas.render) || 0) + 1;
            if (n > 1) throw new Error('se entregó dos veces: el recorrido está dando vueltas');
            const armado = proceso.temporal(rutas.armado);
            try {
                await tick();
                escribir(armado, `procesado (${n}) de ${path.basename(rutas.render)}`);
                proceso.reemplazar(rutas, estado, armado, { procesada: true, inicial });
                publicados.set(rutas.render, n);
            } finally {
                fs.rmSync(armado, { force: true });
            }
        },
        ...cambios
    };
    return { hacer, publicados };
}

/** Las etapas que arrancó cada clase, en orden, para el `alEtapa` del recorrido. */
function etapasPorClase() {
    const vistas = new Map();
    return {
        de: archivo => vistas.get(archivo) || [],
        alEtapa: archivo => etapa => vistas.set(archivo, [...(vistas.get(archivo) || []), etapa])
    };
}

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

    t.grupo('El lote de Audio Pro: de punta a punta, con archivos de verdad');

    t.test('un lote reemplaza cada render exactamente una vez, venga de donde venga cada clase', async () => {
        // Lo que no puede volver a pasar: tres renders reescritos cada cinco
        // segundos. Van las tres formas en que una clase llega a un lote: sin
        // nada hecho; a medio entregar con el `estado.json` de antes —armada
        // con el nombre definitivo y sin revisar, de donde salió el bucle—; y
        // terminada y vuelta a su audio original, como las tres que hay en el
        // disco del editor. Con dos de cupo, para que una espere turno.
        const dir = temporal.carpeta('lote-una-vez');
        const nueva = 'Clase 01 - FC v1.mp4';
        const aMedias = 'Clase 02 - Gemini v4.mp4';
        const vuelta = 'Clase 03 - Gmail v4.mp4';
        const archivos = [nueva, aMedias, vuelta];
        for (const a of archivos) temporal.archivo(dir, a, `el render de ${a}, como lo entregó Claude`);

        const viejas = ['extraer', 'adobe', 'alinear', 'masterizar', 'armar', 'verificar'];
        const conTrabajo = (archivo, hechas) => {
            const rutas = proceso.rutas(dir, archivo);
            for (const f of [rutas.vozOriginal, rutas.original, rutas.adobeCrudo, rutas.adobe, rutas.master]) escribir(f, 'de antes');
            proceso.guardarEstado(rutas, { hechas, trackId: 'pagado', error: null, fuente: proceso.ficha(rutas.render), voz: 'aac', modo: 2 });
            return rutas;
        };
        const deAntes = conTrabajo(aMedias, viejas.slice(0, 5));
        const armadoDeAntes = escribir(deAntes.armado, 'armado sin revisar, de la versión de antes');
        // Un temporal de una corrida que murió a mitad de entregar.
        const muerto = escribir(proceso.temporal(deAntes.armado, 99999999), 'a medias');
        conTrabajo(vuelta, viejas);

        const { hacer, publicados } = etapasDeMentira();
        const etapas = etapasPorClase();
        const cortes = [];
        const lote = lotes.crear(archivos.map(archivo => ({ archivo })), 2);
        const r = await lotes.correr(lote, clase => recorrer(dir, clase, lote, {
            hacer,
            alEtapa: etapas.alEtapa(clase.archivo),
            alCortar: motivo => cortes.push(motivo)
        }));

        t.deep(lote.clases.map(c => c.error), [null, null, null]);
        t.eq(r.quedaron, 3);
        t.deep(cortes, [], 'sin nada que frenar');
        t.deep(etapas.de(nueva), proceso.ETAPAS, 'la nueva, de punta a punta');
        t.deep(etapas.de(aMedias), ['entregar'], 'la armada sin revisar vuelve a entregar, y nada más');
        t.deep(etapas.de(vuelta), ['masterizar', 'entregar'], 'la vuelta al original rehace el master, sin pasar por Adobe');
        for (const a of archivos) {
            const ruta = path.join(dir, a);
            const rutas = proceso.rutas(dir, a);
            t.eq(publicados.get(ruta), 1, `${a}: reemplazada una vez`);
            t.eq(fs.readFileSync(ruta, 'utf8'), `procesado (1) de ${a}`);
            t.eq(await marcada(ruta), true, `${a}: marcada`);
            t.eq(proceso.leerEstado(rutas).hechas, proceso.ETAPAS.length, `${a}: entregada`);
            t.deep(fs.readdirSync(rutas.trabajo).filter(n => n.startsWith('armado')), [], `${a}: sin armado en el trabajo`);
        }
        t.eq(fs.existsSync(armadoDeAntes), false, 'el armado con nombre de la versión de antes se tiró');
        t.eq(fs.existsSync(muerto), false, 'y el temporal huérfano también');
    });

    t.test('una entrega que no pasa el control no toca el render, y la próxima vez solo se vuelve a entregar', async () => {
        // El control falla adentro de `entregar`, antes del `rename`: no hay
        // un armado guardado que tirar ni una etapa que desanotar a mano.
        const dir = temporal.carpeta('lote-control');
        const render = temporal.archivo(dir, 'Clase 01 v1.mp4', 'el render entregado');
        const { hacer } = etapasDeMentira();
        const noPasa = {
            ...hacer,
            entregar: async ({ rutas }) => {
                const armado = proceso.temporal(rutas.armado);
                try {
                    escribir(armado, 'procesado, con el audio corrido');
                    throw new Error('el audio quedó corrido 50 ms');
                } finally {
                    fs.rmSync(armado, { force: true });
                }
            }
        };
        const primero = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        const r = await lotes.correr(primero, clase => recorrer(dir, clase, primero, { hacer: noPasa }));
        t.eq(r.fallaron, 1);
        t.eq(primero.clases[0].error, 'el audio quedó corrido 50 ms');
        t.eq(fs.readFileSync(render, 'utf8'), 'el render entregado', 'el render no se tocó');
        const rutas = proceso.rutas(dir, 'Clase 01 v1.mp4');
        t.deep(fs.readdirSync(rutas.trabajo).filter(n => n.startsWith('armado')), [], 'ni quedó un armado');

        const etapas = etapasPorClase();
        const segundo = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        await lotes.correr(segundo, clase => recorrer(dir, clase, segundo, { hacer, alEtapa: etapas.alEtapa(clase.archivo) }));
        t.deep(etapas.de('Clase 01 v1.mp4'), ['entregar']);
        t.eq(fs.readFileSync(render, 'utf8'), 'procesado (1) de Clase 01 v1.mp4');
    });

    t.test('el audio original nunca sale de un render ya procesado', async () => {
        // Sin `voz-original.m4a`, la extracción lo sacaría del render. Si el
        // render ya es el procesado, eso le mandaría a Adobe su propia salida.
        const dir = temporal.carpeta('lote-sin-original');
        const render = temporal.archivo(dir, 'Clase 01 v1.mp4', 'el render entregado');
        const { hacer } = etapasDeMentira();
        const como = { hacer };
        const primero = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        await recorrer(dir, primero.clases[0], primero, como);

        const rutas = proceso.rutas(dir, 'Clase 01 v1.mp4');
        fs.rmSync(rutas.vozOriginal);
        fs.rmSync(rutas.original);
        let extrajo = false;
        const cortes = [];
        const otra = { ...como, hacer: { ...hacer, extraer: async () => { extrajo = true; } }, alCortar: m => cortes.push(m) };
        const segundo = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        let error = null;
        try {
            await recorrer(dir, segundo.clases[0], segundo, otra);
        } catch (e) {
            error = e;
        }
        t.ok(error && /audio original/.test(error.message), error && error.message);
        t.eq(extrajo, false, 'no se llegó a sacar nada');
        t.eq(cortes.length, 1, 'y queda anotado que se frenó');
        t.eq(fs.readFileSync(render, 'utf8'), 'procesado (1) de Clase 01 v1.mp4');
    });

    t.test('un procesado sin nada guardado tampoco: la marca alcanza para frenarlo', async () => {
        // Copiado con el Finder a otra carpeta, sin su `.audiopro/`. Antes, sin
        // estado, era «otro» y se empezaba de cero sacando el audio del render.
        const dir = temporal.carpeta('lote-copiado');
        const render = temporal.archivo(dir, 'Clase 01 v1.mp4', 'procesado (1) en otra carpeta');
        let extrajo = false;
        const { hacer } = etapasDeMentira({ extraer: async () => { extrajo = true; } });
        const lote = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        let error = null;
        try {
            await recorrer(dir, lote.clases[0], lote, { hacer });
        } catch (e) {
            error = e;
        }
        t.ok(error && /audio original/.test(error.message), error && error.message);
        t.eq(extrajo, false);
        t.eq(fs.readFileSync(render, 'utf8'), 'procesado (1) en otra carpeta');
    });

    t.test('el procesado con otra fecha sigue siendo el procesado: se rehace desde su audio original, sin Adobe', async () => {
        // Copiado con el Finder o pasado por una nube: la marca viaja con el
        // archivo. Antes esto se frenaba, porque la ficha no lo reconocía y
        // empezar de cero era sacarle el audio al procesado.
        const dir = temporal.carpeta('lote-otra-fecha');
        const render = temporal.archivo(dir, 'Clase 01 v1.mp4', 'el render entregado');
        const primero = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        await recorrer(dir, primero.clases[0], primero, { hacer: etapasDeMentira().hacer });
        const rutas = proceso.rutas(dir, 'Clase 01 v1.mp4');
        const voz = fs.readFileSync(rutas.vozOriginal, 'utf8');
        const st = fs.statSync(render);
        fs.utimesSync(render, st.atime, new Date(st.mtimeMs + 60_000));

        const etapas = etapasPorClase();
        const segundo = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        const r = await recorrer(dir, segundo.clases[0], segundo, {
            hacer: etapasDeMentira().hacer,
            alEtapa: etapas.alEtapa('Clase 01 v1.mp4')
        });
        t.deep(r, { ok: true });
        t.deep(etapas.de('Clase 01 v1.mp4'), ['masterizar', 'entregar'], 'ni Adobe ni extraer');
        t.eq(fs.readFileSync(rutas.vozOriginal, 'utf8'), voz, 'el audio original guardado sigue siendo el de antes');
        t.eq(await marcada(render), true);
    });

    t.test('un corte nuevo de Claude con el mismo nombre empieza de cero, Adobe incluido', async () => {
        // El render nuevo no lleva la marca ni coincide con la ficha del
        // original: lo guardado es de otra imagen.
        const dir = temporal.carpeta('lote-corte-nuevo');
        const render = temporal.archivo(dir, 'Clase 01 v1.mp4', 'el render entregado');
        const primero = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        await recorrer(dir, primero.clases[0], primero, { hacer: etapasDeMentira().hacer });
        fs.writeFileSync(render, 'el corte nuevo, que Claude pisó con el mismo nombre');

        const etapas = etapasPorClase();
        const segundo = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        await recorrer(dir, segundo.clases[0], segundo, {
            hacer: etapasDeMentira().hacer,
            alEtapa: etapas.alEtapa('Clase 01 v1.mp4')
        });
        t.deep(etapas.de('Clase 01 v1.mp4'), proceso.ETAPAS, 'de punta a punta');
        t.eq(fs.readFileSync(render, 'utf8'), 'procesado (1) de Clase 01 v1.mp4');
    });

    t.test('un render que no se puede leer no se procesa', async () => {
        // Sin leerlo no se sabe si lleva la marca, y adivinar «no» es
        // arriesgarse a mandarle a Adobe su propia salida.
        const dir = temporal.carpeta('lote-ilegible');
        temporal.archivo(dir, 'Clase 01 v1.mp4', 'el render entregado');
        let extrajo = false;
        const { hacer } = etapasDeMentira({ extraer: async () => { extrajo = true; } });
        const lote = lotes.crear([{ archivo: 'Clase 01 v1.mp4' }]);
        let error = null;
        try {
            await recorrer(dir, lote.clases[0], lote, { hacer, medir: async () => ({ ok: false, error: 'moov atom not found' }) });
        } catch (e) {
            error = e;
        }
        t.ok(error && /no se pudo leer el render/.test(error.message), error && error.message);
        t.eq(extrajo, false);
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
        t.eq(proceso.avance('entregar', 1), 100);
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
