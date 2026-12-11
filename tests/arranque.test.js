'use strict';
/**
 * El arranque de la ventana, contado por lo que le pide a `window.rv`.
 *
 * Abierta por la red, la ventana no puede llamar a nada que sea de la Mac: lo
 * que es de la Mac no se cablea (`src/js/app.js`) y lo poco del flujo de
 * revisar que pasa por un canal de esos lo hace el navegador. Antes cada canal
 * bloqueado contestaba un valor de mentira para que el arranque siguiera de
 * largo, y la prueba que había miraba que ese valor existiera, no que sirviera.
 * Esta arranca la ventana entera con el `window.rv` remoto de verdad —el de
 * `puente.armarRemoto`— y un espía en cada canal de la Mac, y mira que no se
 * llame ninguno.
 *
 * La de la Mac se arranca también, y no por cortesía: una ventana remota que
 * se cae antes de llegar a algo tampoco llama a nada de la Mac. Que la de la
 * Mac sí pregunte por sus pantallas, su interruptor y lo que le falta es lo
 * que dice que la diferencia la hace `app.js` y no un arranque roto.
 *
 * La ventana es de mentira (`tests/lib/ventana-falsa.js`): acepta todo y no
 * pinta nada.
 */

const adjuntosLib = require('../engine/adjuntos');
const ajustesLib = require('../engine/ajustes');
const canales = require('../engine/canales');
const ventanaFalsa = require('./lib/ventana-falsa');

const ESPERA_MS = 5000;
// El de verdad, tomado antes de que la ventana falsa ponga el suyo: aquel no
// retiene al proceso, y esperar con él deja a Node sin nada pendiente a mitad
// de la prueba.
const reloj = setTimeout;
const pausa = ms => new Promise(r => reloj(r, ms));

/** Lo que contestaría la Mac a lo que se le pide en el arranque. */
const DE_LA_MAC = {
    appInfo: () => ({ version: '9.9.9' }),
    doctor: () => ({ ok: true, puedeDictar: true, filas: [] }),
    adjuntosUsos: () => adjuntosLib.USOS,
    carpetaAbierta: () => '/Users/editor/Cursos/A',
    carpetasRecientes: () => [],
    pantallas: () => ({ pantallas: [], abierta: false, enId: null }),
    remotoEstado: () => ({ disponible: true, encendido: false, url: null, qr: null, dispositivos: 0, error: null }),
    dependenciasEstado: () => []
};

/** Espera hasta que `listo()` o hasta que algo tire, con tope. */
async function hasta(listo, ventana) {
    const inicio = Date.now();
    while (!listo() && !ventana.errores.length && Date.now() - inicio < ESPERA_MS) await pausa(10);
    // Lo que quedó en vuelo después —un repintado, un aviso— tiene que
    // terminar con la ventana todavía armada.
    await pausa(50);
}

/**
 * Importa `app.js`, que arranca solo, y espera a que anote que terminó.
 * `despues` sigue usando la ventana ya arrancada, antes de desarmarla.
 *
 * Cada arranque con su propia copia del módulo —la `?` en la url—: es un
 * punto de entrada y corre al importarse una sola vez.
 */
async function arrancar(cual, { remoto, rv, listo, despues = null }) {
    const ventana = ventanaFalsa.instalar({ remoto, rv });
    try {
        await import(`../src/js/app.js?${cual}`);
        await hasta(listo, ventana);
        if (despues && !ventana.errores.length) await despues(ventana);
    } finally {
        ventana.quitar();
    }
    return ventana.errores;
}

/** Una carpeta con una clase, como la contesta `releerCarpeta`. */
const RAIZ = '/Users/editor/Cursos/A';
const RENDER = `${RAIZ}/Clase 01.mp4`;
const MEDIA = { ok: true, anchoReal: 1280, alto: 720, ancho: 1280, duracion: 40, fps: 25, codec: 'h264', conAudio: true };
const CARPETA = {
    ok: true,
    raiz: RAIZ,
    clases: [{
        id: 'clase-01',
        nombre: 'Clase 01',
        versiones: [{
            n: 1, ruta: RENDER, archivo: 'Clase 01.mp4', carpeta: RAIZ, tieneComentarios: false, comentarios: 0,
            audioProcesado: false, archivada: false, edicion: false, etiqueta: 'v1', media: MEDIA, proxy: { hace: false, motivo: null }
        }]
    }],
    general: { texto: '', ruta: `${RAIZ}/general.md` }
};
const SIN_COMENTARIOS = {
    comentarios: [], instruccion: null, carpeta: `${RAIZ}/Clase 01`, rutaFeedback: `${RAIZ}/Clase 01/feedback.md`,
    existeFeedback: false, cuenta: { total: 0, abiertos: 0, hechos: 0 }
};

module.exports = async function (t) {
    t.grupo('El arranque de la ventana');

    const { armarRemoto, delNavegador } = await import('../src/js/puente.js');
    const { estado } = await import('../src/js/estado.js');
    const delNavegadorHay = new Set(Object.keys(delNavegador({}, null)));

    t.test('abierta por la red, no llama a nada de la Mac', async () => {
        const anotados = [];
        const viajes = [];
        const POR_LA_RED = {
            ajustesLeer: () => ajustesLib.paraLaRed(ajustesLib.DEFAULTS),
            releerCarpeta: () => CARPETA,
            referenciasListar: () => [],
            comentariosLeer: () => SIN_COMENTARIOS,
            prepararVideo: () => ({ ok: true, url: `/media/${encodeURIComponent(RENDER)}`, proxy: true, media: MEDIA }),
            formaDeOnda: () => ({ ok: false, sinAudio: true, error: 'sin onda en la prueba' })
        };
        const rv = armarRemoto(canales.SUPERFICIE, {
            pedir: async (nombre, args) => {
                viajes.push(nombre);
                if (nombre === 'anotar') anotados.push(args[0]);
                const de = POR_LA_RED[nombre] || DE_LA_MAC[nombre];
                return de ? de() : null;
            },
            escuchar: () => {}
        }, null);

        const deLaMac = [];
        for (const e of canales.SUPERFICIE) {
            if (e.remoto || e.tipo === 'escuchar' || delNavegadorHay.has(e.nombre)) continue;
            const original = rv[e.nombre];
            rv[e.nombre] = (...args) => {
                deLaMac.push(e.nombre);
                return original(...args);
            };
        }

        let alArrancar = null;
        const errores = await arrancar('red', {
            remoto: true,
            rv,
            listo: () => anotados.includes('ventana.lista'),
            // Y revisando: volver a leer la carpeta de la Mac abre su clase y
            // su video, que es por donde pasan el reproductor, el panel y la
            // segunda pantalla.
            despues: async ventana => {
                alArrancar = [...deLaMac];
                const carpeta = await import('../src/js/carpeta.js');
                estado.raiz = RAIZ;
                await carpeta.recargar();
                await hasta(() => anotados.includes('version.abre'), ventana);
            }
        });
        t.deep(errores.map(e => e.message), [], 'no tiró nada');
        t.ok(anotados.includes('ventana.lista'), 'llegó al final del arranque');
        t.deep(alArrancar, [], 'ningún canal de la Mac al arrancar');
        t.ok(viajes.includes('carpetaAbierta'), 'preguntó qué carpeta tiene abierta la Mac');
        t.eq(estado.puedeDictar, false, 'el doctor de la Mac dice que puede dictar, y por la red no');
        t.ok(anotados.includes('version.abre'), 'abrió la clase de la carpeta de la Mac');
        t.ok(viajes.includes('prepararVideo'), 'y le pidió el video');
        t.deep(deLaMac, [], 'ningún canal de la Mac revisando');
    });

    t.test('por la red, con la Mac vacía, pregunta las recientes y no abre ninguna sola', async () => {
        const anotados = [];
        const viajes = [];
        const POR_LA_RED = {
            ajustesLeer: () => ajustesLib.paraLaRed(ajustesLib.DEFAULTS),
            carpetaAbierta: () => null,
            carpetasRecientes: () => [{ ruta: RAIZ, existe: true }]
        };
        const rv = armarRemoto(canales.SUPERFICIE, {
            pedir: async (nombre, args) => {
                viajes.push(nombre);
                if (nombre === 'anotar') anotados.push(args[0]);
                const de = POR_LA_RED[nombre] || DE_LA_MAC[nombre];
                return de ? de() : null;
            },
            escuchar: () => {}
        }, null);
        const errores = await arrancar('red-vacia', { remoto: true, rv, listo: () => anotados.includes('ventana.lista') });
        t.deep(errores.map(e => e.message), [], 'no tiró nada');
        t.ok(viajes.includes('carpetasRecientes'), 'le pidió las recientes a la Mac');
        t.ok(!viajes.includes('abrirCarpeta') && !viajes.includes('releerCarpeta'), 'y no entró a ninguna sin que la eligieran');
    });

    t.test('en la Mac, lo que abre un remoto se abre también', async () => {
        const anotados = [];
        const pedidos = [];
        const oidos = {};
        const AL_ENTRAR = {
            releerCarpeta: () => CARPETA,
            referenciasListar: () => [],
            comentariosLeer: () => SIN_COMENTARIOS,
            prepararVideo: () => ({ ok: true, url: `reviewer://media/${encodeURIComponent(RENDER)}`, proxy: false, media: MEDIA }),
            formaDeOnda: () => ({ ok: false, sinAudio: true, error: 'sin onda en la prueba' }),
            // La busca un reloj del arranque, que en esta prueba llega a correr.
            actualizacionBuscar: () => ({ hay: false, versionActual: '9.9.9' })
        };
        const rv = {};
        for (const e of canales.SUPERFICIE) {
            if (e.tipo === 'escuchar') rv[e.nombre] = fn => { oidos[e.nombre] = fn; };
            else if (e.tipo === 'local') rv[e.nombre] = () => null;
            else {
                rv[e.nombre] = async (...args) => {
                    pedidos.push(e.nombre);
                    if (e.nombre === 'anotar') anotados.push(args[0]);
                    if (e.nombre === 'ajustesLeer') return ajustesLib.sanear(null);
                    const de = AL_ENTRAR[e.nombre] || DE_LA_MAC[e.nombre];
                    return de ? de() : null;
                };
            }
        }
        const errores = await arrancar('mac-sigue', {
            remoto: false,
            rv,
            listo: () => anotados.includes('ventana.lista'),
            despues: async ventana => {
                t.ok(oidos.alCambiarCarpeta, 'la Mac escucha el cambio de carpeta');
                // El estado es el mismo módulo para todas las pruebas, y la
                // de antes dejó una carpeta puesta: esta Mac arranca vacía.
                Object.assign(estado, { raiz: null, claseId: null, version: null });
                await oidos.alCambiarCarpeta({ raiz: RAIZ });
                await hasta(() => anotados.includes('version.abre'), ventana);
            }
        });
        t.deep(errores.map(e => e.message), [], 'no tiró nada');
        t.ok(pedidos.includes('releerCarpeta'), 'se sumó a la carpeta que quedó abierta');
        t.ok(!pedidos.includes('abrirCarpeta'), 'sin volver a abrirla');
        t.eq(estado.raiz, RAIZ, 'y la Mac quedó en esa');
        t.ok(anotados.includes('version.abre'), 'con su clase abierta');
    });

    t.test('en la Mac, sí pregunta lo suyo', async () => {
        const anotados = [];
        const pedidos = [];
        const rv = {};
        for (const e of canales.SUPERFICIE) {
            if (e.tipo === 'escuchar') rv[e.nombre] = () => {};
            else if (e.tipo === 'local') rv[e.nombre] = () => null;
            else {
                rv[e.nombre] = async (...args) => {
                    pedidos.push(e.nombre);
                    if (e.nombre === 'anotar') anotados.push(args[0]);
                    if (e.nombre === 'ajustesLeer') return ajustesLib.sanear(null);
                    return DE_LA_MAC[e.nombre] ? DE_LA_MAC[e.nombre]() : null;
                };
            }
        }

        const errores = await arrancar('mac', { remoto: false, rv, listo: () => anotados.includes('ventana.lista') });
        t.deep(errores.map(e => e.message), [], 'el arranque no tiró nada');
        t.ok(anotados.includes('ventana.lista'), 'llegó al final');
        for (const nombre of ['pantallas', 'remotoEstado', 'dependenciasEstado', 'carpetasRecientes']) {
            t.ok(pedidos.includes(nombre), `preguntó «${nombre}»`);
        }
        t.ok(!pedidos.includes('carpetaAbierta'), 'la Mac no se suma a ninguna carpeta: la elige');
        t.eq(estado.puedeDictar, true);
    });

    t.test('una sonda que falla no tumba el arranque', async () => {
        const anotados = [];
        const rv = {};
        for (const e of canales.SUPERFICIE) {
            if (e.tipo === 'escuchar') rv[e.nombre] = () => {};
            else if (e.tipo === 'local') rv[e.nombre] = () => null;
            else {
                rv[e.nombre] = async (...args) => {
                    if (e.nombre === 'anotar') anotados.push({ evento: args[0], datos: args[1] });
                    if (['pantallas', 'remotoEstado', 'dependenciasEstado'].includes(e.nombre)) throw new Error('se cayó');
                    if (e.nombre === 'ajustesLeer') return ajustesLib.sanear(null);
                    return DE_LA_MAC[e.nombre] ? DE_LA_MAC[e.nombre]() : null;
                };
            }
        }
        const llego = () => anotados.some(a => a.evento === 'ventana.lista');

        const errores = await arrancar('sonda', { remoto: false, rv, listo: llego });
        t.deep(errores.map(e => e.message), [], 'nada sin atrapar');
        t.ok(llego(), 'llegó al final igual');
        const fallas = anotados.filter(a => a.evento === 'ventana.sonda-falla').map(a => a.datos.sonda);
        t.deep(fallas.sort(), ['dependencias', 'pantalla', 'remoto'], 'y anotó cuáles fallaron');
    });
};
