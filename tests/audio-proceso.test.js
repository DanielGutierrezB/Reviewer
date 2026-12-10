'use strict';
/**
 * Procesar el audio de una clase con Audio Pro: qué se puede, dónde va y qué
 * se da por bueno.
 *
 * Lo que más importa acá es lo que cuesta plata o se entrega mal: una etapa
 * que se saltea y vuelve a subir a Adobe lo que ya estaba pagado, un
 * resultado que pasa el control sin llevar la voz limpia adentro —suena bien
 * aislado y nadie lo nota hasta que la clase está publicada—, una marca de
 * «procesada» que sigue prendida sobre un render que Claude ya cambió, y un
 * reemplazo que a mitad de camino deja al editor sin la entrega aprobada.
 */

const fs = require('fs');
const path = require('path');

const proceso = require('../engine/audio-proceso');
const adobe = require('../engine/adobe');
const workspace = require('../engine/workspace');
const temporal = require('./lib/temporal');

/** Una clase como la que devuelve `versiones.escanear`, con lo justo. */
const clase = (nombre, versiones, raiz = '/x') => ({
    id: nombre.toLowerCase(),
    nombre,
    versiones: versiones.map((v, i) => ({
        n: i + 1,
        archivo: v.archivo,
        ruta: path.join(raiz, v.archivo),
        etiqueta: `v${i + 1}`,
        edicion: Boolean(v.edicion),
        archivada: Boolean(v.archivada),
        media: { duracion: v.duracion || 100, conAudio: v.conAudio }
    }))
});

/**
 * Un render ya procesado, como lo deja `main/audio.js`: el archivo en la raíz
 * y su ficha anotada en el `estado.json`.
 */
function procesado(dir, archivo, contenido = 'procesado') {
    const ruta = temporal.archivo(dir, archivo, contenido);
    const r = proceso.rutas(dir, archivo);
    temporal.archivo(r.trabajo, 'voz-original.m4a', 'aac');
    proceso.guardarEstado(r, { hechas: proceso.ETAPAS.length, fuente: { bytes: 1, mtime: 1 }, hecho: { cuando: 'ayer', ...proceso.ficha(ruta) } });
    return { ruta, r };
}

/** Le cambia la fecha a un archivo, como cuando alguien lo vuelve a escribir. */
function tocar(ruta, segundos = 60) {
    const st = fs.statSync(ruta);
    fs.utimesSync(ruta, st.atime, new Date(st.mtimeMs + segundos * 1000));
}

const bueno = {
    modo: 2, desfaseSeg: 0.002, duracionAudio: 438.8, duracionVideo: 438.82,
    lufs: -16.1, pico: -2.3, objetivoLufs: -16, picoMaximo: -2
};

module.exports = function (t) {
    t.grupo('Procesar audio: qué clases entran');

    t.test('se ofrece la última versión de cada clase, marcada', () => {
        const dir = temporal.carpeta('audio-candidatas');
        const c = proceso.candidatas([
            clase('Clase 01', [{ archivo: 'Clase 01 v1.mp4' }, { archivo: 'Clase 01 v2.mp4' }]),
            clase('Clase 02', [{ archivo: 'Clase 02 v1.mp4' }])
        ], dir);
        t.deep(c.map(x => x.archivo), ['Clase 01 v2.mp4', 'Clase 02 v1.mp4'], 'la última, no la v1');
        t.deep(c.map(x => x.marcada), [true, true]);
    });

    t.test('una clase ya procesada entra sin marcar, no se saltea', () => {
        // Volver a procesarla es legítimo —se cambió algo y se rehizo— pero
        // tiene que ser una decisión: marcada de entrada gastaría tiempo en
        // todo lo que ya estaba hecho.
        const dir = temporal.carpeta('audio-hecha');
        procesado(dir, 'Clase 01 v2.mp4');
        const c = proceso.candidatas([clase('Clase 01', [{ archivo: 'Clase 01 v2.mp4' }], dir)], dir);
        t.eq(c[0].hecha, true);
        t.eq(c[0].marcada, false);
        t.eq(c[0].sePuede, true, 'pero se puede volver a procesar');
        t.tiene(c[0].motivo, 'Ya tiene el audio procesado');
    });

    t.test('una procesada que Claude volvió a entregar vuelve a venir marcada', () => {
        // Es lo que pidió el editor: si Claude rehace la clase, hay que volver
        // a procesar la nueva y ya. Nadie tiene que acordarse de desmarcarla.
        const dir = temporal.carpeta('audio-hecha-pisada');
        const { ruta } = procesado(dir, 'Clase 01 v2.mp4');
        fs.writeFileSync(ruta, 'el corte nuevo, más largo');
        const c = proceso.candidatas([clase('Clase 01', [{ archivo: 'Clase 01 v2.mp4' }], dir)], dir);
        t.eq(c[0].hecha, false);
        t.eq(c[0].marcada, true);
    });

    t.test('una edición sin renderizar no se puede procesar', () => {
        const dir = temporal.carpeta('audio-edicion');
        const c = proceso.candidatas([clase('Clase 03', [{ archivo: 'edit', edicion: true }])], dir);
        t.eq(c[0].sePuede, false);
        t.eq(c[0].marcada, false);
        t.tiene(c[0].motivo, 'sin renderizar');
    });

    t.test('ni una archivada ni un render mudo', () => {
        // La archivada no tiene un render en la raíz que reemplazar, y a uno
        // sin audio no hay qué sacarle.
        const dir = temporal.carpeta('audio-no');
        const c = proceso.candidatas([
            clase('Clase 04', [{ archivo: 'Clase 04 v1.mp4', archivada: true }]),
            clase('Clase 05', [{ archivo: 'Clase 05 v1.mp4', conAudio: false }])
        ], dir);
        t.deep(c.map(x => x.sePuede), [false, false]);
        t.tiene(c[0].motivo, 'Pre versions');
        t.tiene(c[1].motivo, 'no tiene audio');
    });

    t.grupo('Procesar audio: dónde va cada cosa');

    t.test('el trabajo va oculto al lado de los renders, y el render es el mismo', () => {
        // No hay carpeta de resultados: procesar reemplaza el render en su
        // lugar, con el mismo nombre y la misma versión.
        const r = proceso.rutas('/cursos/x', 'Clase 03 - Gmail v4.mp4');
        t.eq(r.render, '/cursos/x/Clase 03 - Gmail v4.mp4');
        t.eq(path.dirname(r.trabajo), `/cursos/x/${workspace.AUDIO_TRABAJO_DIR}`);
        t.eq(path.basename(r.vozOriginal), 'voz-original.m4a');
        for (const k of ['vozOriginal', 'original', 'master', 'armado', 'vuelta', 'estado']) {
            t.ok(r[k].startsWith(r.trabajo), `${k} adentro del trabajo`);
        }
    });

    t.test('lo armado lleva la extensión del render', () => {
        // ffmpeg elige el contenedor por el nombre: un `.mov` armado como
        // `.mp4` cambiaría de formato al ocupar su lugar.
        t.eq(path.extname(proceso.rutas('/x', 'Clase 01.mov').armado), '.mov');
        t.eq(path.extname(proceso.rutas('/x', 'Clase 01.mp4').vuelta), '.mp4');
    });

    t.test('dos renders distintos no comparten carpeta de trabajo, ni con otra extensión', () => {
        const a = proceso.rutas('/x', 'Clase 01 v1.mp4');
        const b = proceso.rutas('/x', 'Clase 02 v1.mp4');
        const c = proceso.rutas('/x', 'Clase 01 v1.mov');
        t.ok(a.trabajo !== b.trabajo);
        t.ok(a.trabajo !== c.trabajo, 'el .mov tiene su propio audio original');
    });

    t.grupo('Procesar audio: la marca y cuándo se cae');

    t.test('la versión que escribió Audio Pro tiene el audio procesado', () => {
        const dir = temporal.carpeta('marca-si');
        const { ruta } = procesado(dir, 'Clase 01 v2.mp4');
        t.eq(proceso.tieneAudioProcesado(dir, ruta), true);
    });

    t.test('sin trabajo guardado, no', () => {
        const dir = temporal.carpeta('marca-nada');
        const ruta = temporal.archivo(dir, 'Clase 01 v2.mp4');
        t.eq(proceso.tieneAudioProcesado(dir, ruta), false);
    });

    t.test('si el archivo cambió de contenido, la marca se cae sola', () => {
        // Claude entregó otro corte con el mismo nombre: la voz procesada era
        // del corte viejo, y figurar como hecha sería entregar la cruda.
        const dir = temporal.carpeta('marca-pisada');
        const { ruta } = procesado(dir, 'Clase 01 v2.mp4');
        fs.writeFileSync(ruta, 'otro render, con otro largo');
        t.eq(proceso.tieneAudioProcesado(dir, ruta), false);
    });

    t.test('si solo cambió la fecha, también', () => {
        // Un render nuevo puede pesar justo lo mismo; lo que no repite es la
        // fecha al milisegundo.
        const dir = temporal.carpeta('marca-fecha');
        const { ruta } = procesado(dir, 'Clase 01 v2.mp4');
        tocar(ruta);
        t.eq(proceso.tieneAudioProcesado(dir, ruta), false);
    });

    t.test('si el archivo ya no está, no', () => {
        const dir = temporal.carpeta('marca-borrada');
        const { ruta } = procesado(dir, 'Clase 01 v2.mp4');
        fs.unlinkSync(ruta);
        t.eq(proceso.tieneAudioProcesado(dir, ruta), false);
        t.eq(proceso.situacion(proceso.leerEstado(proceso.rutas(dir, 'Clase 01 v2.mp4')), proceso.ficha(ruta)), 'otro');
    });

    t.test('una ficha vieja no prende la marca de otro archivo', () => {
        // El estado anota la del original y la del procesado: que el archivo
        // coincida con la del original es «sin procesar», no «procesada».
        const dir = temporal.carpeta('marca-vieja');
        const ruta = temporal.archivo(dir, 'Clase 01 v2.mp4', 'el original');
        const r = proceso.rutas(dir, 'Clase 01 v2.mp4');
        proceso.guardarEstado(r, { hechas: proceso.ETAPAS.length, fuente: proceso.ficha(ruta), hecho: { cuando: 'ayer', bytes: 999, mtime: 1 } });
        t.eq(proceso.tieneAudioProcesado(dir, ruta), false);
        t.eq(proceso.situacion(proceso.leerEstado(r), proceso.ficha(ruta)), 'original');
    });

    t.test('archivada en Pre versions sigue siendo la misma, con su marca', () => {
        // Mover un archivo no le cambia ni el tamaño ni la fecha, y la v2
        // procesada que se archiva al llegar la v3 sigue teniendo esa voz.
        const dir = temporal.carpeta('marca-archivada');
        const { ruta } = procesado(dir, 'Clase 01 v2.mp4');
        const archivada = path.join(dir, workspace.PREVIAS_DIR, 'Clase 01 v2.mp4');
        fs.mkdirSync(path.dirname(archivada), { recursive: true });
        fs.renameSync(ruta, archivada);
        t.eq(proceso.tieneAudioProcesado(dir, archivada), true);
    });

    t.test('un estado ilegible es «sin procesar», no un error', () => {
        const dir = temporal.carpeta('marca-rota');
        const ruta = temporal.archivo(dir, 'Clase 01 v2.mp4');
        const r = proceso.rutas(dir, 'Clase 01 v2.mp4');
        temporal.archivo(r.trabajo, 'estado.json', '{ roto');
        t.eq(proceso.tieneAudioProcesado(dir, ruta), false);
    });

    t.grupo('Procesar audio: el reemplazo');

    /**
     * Un render a punto de reemplazarse: el original, su estado y lo armado,
     * con el nombre de temporal con que lo deja `entregar`.
     */
    function listoParaReemplazar(nombre) {
        const dir = temporal.carpeta(nombre);
        const render = temporal.archivo(dir, 'Clase 01 v2.mp4', 'el original');
        const r = proceso.rutas(dir, 'Clase 01 v2.mp4');
        r.armado = proceso.temporal(r.armado);
        const estado = { hechas: proceso.ETAPAS.indexOf('entregar'), fuente: proceso.ficha(render) };
        proceso.guardarEstado(r, estado);
        temporal.archivo(r.trabajo, path.basename(r.armado), 'el procesado, que pesa otra cosa');
        return { dir, render, r, estado };
    }

    t.test('el procesado ocupa el lugar del render, con el mismo nombre, y queda marcado', () => {
        const { dir, render, r, estado } = listoParaReemplazar('reemplazo');
        const anterior = proceso.ficha(render);
        const devuelta = proceso.reemplazar(r, estado, r.armado, { procesada: true });
        t.eq(fs.readFileSync(render, 'utf8'), 'el procesado, que pesa otra cosa');
        t.eq(fs.existsSync(r.armado), false, 'lo armado se movió, no se copió');
        t.deep(devuelta, anterior, 'y devuelve la ficha de lo que había, para las cachés');
        t.eq(proceso.tieneAudioProcesado(dir, render), true);
        t.deep(fs.readdirSync(dir).filter(n => !n.startsWith('.')), ['Clase 01 v2.mp4'], 'sin temporales al lado del render');
    });

    t.test('después de un reemplazo de verdad la clase queda entregada, sin nada a medias en el trabajo', () => {
        // El bucle que reescribía los renders cada cinco segundos salió de un
        // armado guardado con su nombre, que el `rename` se llevaba. Ahora el
        // armado es un temporal: después de entregar no queda nada de esa
        // etapa que una próxima pasada pueda mirar. Con el disco de verdad.
        const { dir, render, r, estado } = listoParaReemplazar('reemplazo-terminada');
        proceso.reemplazar(r, estado, r.armado, { procesada: true });
        proceso.anotar(estado, 'entregar');
        proceso.guardarEstado(r, estado);

        t.eq(proceso.tieneAudioProcesado(dir, render), true, 'marcada, con stat de verdad');
        t.eq(proceso.leerEstado(r).hechas, proceso.ETAPAS.length, 'con todas las etapas anotadas');
        t.deep(fs.readdirSync(r.trabajo).filter(n => n.startsWith('armado')), [], 'y sin armado en la carpeta de trabajo');
    });

    t.test('si el disco le cambia la fecha al mover, la ficha es la del archivo ya en su lugar', () => {
        // Un disco de red o un exFAT pueden redondear la fecha al mover. La
        // ficha anotada antes no coincidiría nunca y la clase recién
        // procesada figuraría sin procesar, lista para volver a la cola.
        const { dir, render, r, estado } = listoParaReemplazar('reemplazo-otra-fecha');
        proceso.reemplazar(r, estado, r.armado, {
            procesada: true,
            mover: (de, a) => {
                fs.renameSync(de, a);
                const st = fs.statSync(a);
                fs.utimesSync(a, st.atime, new Date(st.mtimeMs + 2500));
            }
        });
        t.eq(proceso.tieneAudioProcesado(dir, render), true);
        t.deep(proceso.leerEstado(r).hecho.mtime, proceso.ficha(render).mtime, 'anotada la fecha que quedó');
    });

    t.test('el render procesado con otra fecha no pasa por un corte nuevo', () => {
        // Copiado con el Finder, o pasado por una nube: mismo archivo, otra
        // hora. Para la ficha es `otro`, y `otro` es empezar de cero sacando
        // el audio del render —el procesado— como si fuera el original.
        const { render, r, estado } = listoParaReemplazar('reemplazo-tocado');
        proceso.reemplazar(r, estado, r.armado, { procesada: true });
        const st = fs.statSync(render);
        fs.utimesSync(render, st.atime, new Date(st.mtimeMs + 60_000));
        const leido = proceso.leerEstado(r);
        t.eq(proceso.situacion(leido, proceso.ficha(render)), 'otro');
        t.eq(proceso.pareceProcesada(leido, proceso.ficha(render)), true);
        fs.writeFileSync(render, 'la v2 rehecha por Claude, recién llegada');
        t.eq(proceso.pareceProcesada(leido, proceso.ficha(render)), false, 'un corte nuevo, con otro tamaño, sí empieza de cero');
    });

    t.test('los temporales de una corrida muerta se tiran, los de una viva no', () => {
        // Un `armado.tmp-*` es el render entero: cientos de megas por clase
        // que quedan si la app se cierra con ffmpeg a mitad.
        const dir = temporal.carpeta('temporales');
        const r = proceso.rutas(dir, 'Clase 01 v2.mp4');
        temporal.archivo(r.trabajo, path.basename(proceso.temporal(r.armado, 111)));
        temporal.archivo(r.trabajo, 'original.tmp-111.wav');
        temporal.archivo(r.trabajo, `armado.tmp-${process.pid}.mp4`);
        temporal.archivo(r.trabajo, 'voz-original.m4a');
        const vivo = pid => pid === process.pid;
        t.deep(proceso.limpiarHuerfanos(dir, vivo).sort(), ['armado.tmp-111.mp4', 'original.tmp-111.wav']);
        t.deep(fs.readdirSync(r.trabajo).sort(), [`armado.tmp-${process.pid}.mp4`, 'voz-original.m4a'],
            'lo de esta app y lo que no es temporal se queda');
        t.deep(proceso.limpiarTemporales(r.trabajo), [], 'y esta app está viva de verdad');
    });

    t.test('si el rename falla, el render y la ficha quedan como estaban', () => {
        // Un `rename` que no pasa —un disco que se desmontó— no puede dejar
        // anotado como procesado un render que sigue siendo el original.
        const { dir, render, r, estado } = listoParaReemplazar('reemplazo-falla');
        let error = null;
        try {
            proceso.reemplazar(r, estado, r.armado, {
                procesada: true,
                mover: () => { throw new Error('EXDEV'); }
            });
        } catch (e) {
            error = e;
        }
        t.ok(error, 'el error llega a quien llamó');
        t.eq(fs.readFileSync(render, 'utf8'), 'el original');
        t.eq(proceso.leerEstado(r).hecho, undefined, 'sin ficha de procesado en el disco');
        t.eq(proceso.tieneAudioProcesado(dir, render), false);
    });

    t.test('la ficha se anota antes de mover: un cierre en el medio no miente', () => {
        // Lo que se mira es el estado en el instante del `rename`. Si ahí la
        // ficha no estuviera, un cierre justo después dejaría un render
        // procesado que figura como original, y procesarlo de nuevo le
        // mandaría a Adobe su propia salida.
        const { r, estado } = listoParaReemplazar('reemplazo-orden');
        let anotadaAlMover = null;
        proceso.reemplazar(r, estado, r.armado, {
            procesada: true,
            mover: (de, a) => {
                anotadaAlMover = proceso.leerEstado(r).hecho;
                fs.renameSync(de, a);
            }
        });
        t.ok(anotadaAlMover && anotadaAlMover.bytes > 0, 'la ficha ya estaba escrita');
    });

    t.test('si Claude cambió el render a mitad del proceso, no se pisa', () => {
        // Lo armado salió del corte viejo: ponerlo encima tiraría la entrega
        // nueva sin que nadie se entere.
        const { render, r, estado } = listoParaReemplazar('reemplazo-cambio');
        fs.writeFileSync(render, 'la v2 rehecha por Claude, recién llegada');
        let error = null;
        try {
            proceso.reemplazar(r, estado, r.armado, { procesada: true });
        } catch (e) {
            error = e;
        }
        t.ok(error && /cambió/.test(error.message), error && error.message);
        t.eq(fs.readFileSync(render, 'utf8'), 'la v2 rehecha por Claude, recién llegada');
    });

    t.test('volver al original borra la marca y deja el trabajo listo para reprocesar', () => {
        const { dir, render, r, estado } = listoParaReemplazar('volver');
        proceso.reemplazar(r, estado, r.armado, { procesada: true });
        temporal.archivo(r.trabajo, path.basename(r.vuelta), 'el original de vuelta');

        proceso.reemplazar(r, estado, r.vuelta, { procesada: false });
        t.eq(fs.readFileSync(render, 'utf8'), 'el original de vuelta');
        t.eq(proceso.tieneAudioProcesado(dir, render), false);
        const leido = proceso.leerEstado(r);
        t.eq(leido.hecho, undefined);
        t.eq(proceso.situacion(leido, proceso.ficha(render)), 'original', 'lo guardado sigue sirviendo');
    });

    t.test('un render de otro corte tira todo lo guardado', () => {
        // Hasta el audio original: es el del corte viejo y no calza con esta
        // imagen.
        const dir = temporal.carpeta('de-cero');
        const { ruta, r } = procesado(dir, 'Clase 01 v2.mp4');
        fs.writeFileSync(ruta, 'otro corte');
        const estado = proceso.leerEstado(r);
        t.eq(proceso.situacion(estado, proceso.ficha(ruta)), 'otro');
        const nuevo = proceso.empezarDeCero(r, proceso.ficha(ruta));
        t.eq(fs.existsSync(r.vozOriginal), false);
        t.eq(nuevo.hechas, 0);
        t.eq(nuevo.trackId, null, 'y no se retoma un trabajo de Adobe de otro audio');
        t.deep(nuevo.fuente, proceso.ficha(ruta));
    });

    t.grupo('Procesar audio: retomar sin volver a pagar');

    // Lo que `planear` mira de la ficha: con `fuente` igual a la del render,
    // el render es el original.
    const ORIGINAL = { bytes: 10, mtime: 20 };
    const anotadas = (hechas, extra = {}) => ({ hechas, fuente: ORIGINAL, ...extra });
    const i = etapa => proceso.ETAPAS.indexOf(etapa);

    t.test('se sigue desde la etapa que falta, no desde el principio', () => {
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        t.deep(proceso.planear(anotadas(0), r, ORIGINAL, () => false), { desde: 0 });
        t.deep(proceso.planear(anotadas(1), r, ORIGINAL, () => true), { desde: i('adobe') });
        t.deep(proceso.planear(anotadas(2), r, ORIGINAL, () => true), { desde: i('alinear') });
    });

    t.test('una pasada siempre llega a entregar: nunca se planea «ya está todo»', () => {
        // Es lo que hace que una pasada que termina bien sea una que
        // reemplazó el render. Una que pudiera terminar sin entregar daría
        // por lista una clase con la voz cruda.
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        for (let hechas = 0; hechas <= proceso.ETAPAS.length; hechas++) {
            for (const hay of [() => true, () => false, f => f !== r.master]) {
                const { desde } = proceso.planear(anotadas(hechas), r, ORIGINAL, hay);
                t.ok(desde < proceso.ETAPAS.length, `${hechas} hechas: desde ${desde}`);
            }
        }
    });

    t.test('una etapa anotada cuyo archivo ya no está se vuelve a hacer', () => {
        // Alguien vació la carpeta de trabajo a mano. Saltear la etapa dejaría
        // a la siguiente leyendo un archivo que no existe.
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        const falta = f => f !== r.original;
        t.deep(proceso.planear(anotadas(2), r, ORIGINAL, falta), { desde: 0 });
        t.deep(proceso.planear(anotadas(4), r, ORIGINAL, f => f !== r.master), { desde: i('masterizar') });
    });

    t.test('sin el audio original guardado, la extracción no se da por hecha', () => {
        // Un render reemplazado sin su original sería un camino de ida: no se
        // podría volver ni reprocesar sin pasar por Adobe lo ya procesado.
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        const sinVoz = f => f !== r.vozOriginal;
        t.deep(proceso.planear(anotadas(2), r, ORIGINAL, sinVoz), { desde: 0 });
    });

    t.test('sin el audio original y con el render ya procesado, no se planea nada', () => {
        // Sacarlo del render sería mandarle a Adobe su propia salida.
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        const procesado = { bytes: 99, mtime: 30 };
        const plan = proceso.planear(anotadas(proceso.ETAPAS.length, { hecho: procesado }), r, procesado, f => f !== r.vozOriginal);
        t.eq(plan.desde, undefined);
        t.tiene(plan.error, 'falta el audio original');
    });

    t.test('rehacer una etapa olvida las que venían después', () => {
        // Un master nuevo entregado con el control del anterior se
        // publicaría sin revisar.
        const e = { hechas: proceso.ETAPAS.length };
        proceso.anotar(e, 'masterizar');
        t.eq(e.hechas, i('entregar'), 'la entrega vuelve a estar pendiente');
        proceso.anotar(e, 'entregar');
        t.eq(e.hechas, proceso.ETAPAS.length);
    });

    t.test('volver a procesar una terminada rehace el master, no Adobe', () => {
        // Lo de Adobe sale del mismo audio original y daría lo mismo: subirlo
        // otra vez sería pagar dos veces por el mismo resultado.
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        t.deep(proceso.planear(anotadas(proceso.ETAPAS.length), r, ORIGINAL, () => true), { desde: i('masterizar') });
        t.deep(proceso.planear(anotadas(2), r, ORIGINAL, () => true), { desde: 2 }, 'una a medio hacer sigue de donde estaba');
    });

    t.test('los estado.json de antes, con la lista de nombres, se retoman donde estaban', () => {
        // Hay clases en el disco del editor anotadas así, con Adobe pagado
        // adentro: leerlas como vacías sería volver a subirlas.
        const dir = temporal.carpeta('audio-estado-viejo');
        const r = proceso.rutas(dir, 'Clase 01 v1.mp4');
        const viejo = hechas => {
            proceso.guardarEstado(r, { hechas, trackId: 'abc-123', error: null, fuente: ORIGINAL, voz: 'aac', modo: 2 });
            return proceso.leerEstado(r);
        };
        const todas = ['extraer', 'adobe', 'alinear', 'masterizar', 'armar', 'verificar'];
        t.eq(viejo(todas).hechas, proceso.ETAPAS.length, 'armada y revisada es entregada');
        t.eq(viejo(todas.slice(0, 5)).hechas, i('entregar'), 'armada sin revisar no se entregó');
        t.eq(viejo(todas.slice(0, 4)).hechas, i('entregar'), 'la que no pasó el control vuelve a entregar');
        t.eq(viejo(todas.slice(0, 3)).hechas, i('masterizar'), 'la que se pidió otra vez rehace el master');
        t.eq(viejo([]).hechas, 0);
        t.eq(viejo(['adobe', 'alinear']).hechas, 0, 'sin la extracción, nada de lo que sigue vale');

        const leido = viejo(todas);
        t.eq(leido.trackId, 'abc-123', 'y el trabajo de Adobe sigue ahí');
        t.deep(leido.fuente, ORIGINAL);
        t.deep(proceso.planear(leido, r, ORIGINAL, () => true), { desde: i('masterizar') },
            'una vuelta al original, como las del editor, se reprocesa sin pasar por Adobe');
    });

    t.test('el estado se guarda y se relee, con el trabajo de Adobe y las fichas adentro', () => {
        // El `trackId` es lo que evita volver a subir —y volver a pagar— una
        // clase que ya está del otro lado. El modo del masterizado también
        // tiene que sobrevivir: sin él, retomar en la revisión daría «no usó
        // la voz de Adobe» a un master que sí la usó.
        const dir = temporal.carpeta('audio-estado');
        const r = proceso.rutas(dir, 'Clase 01 v1.mp4');
        const fuente = { bytes: 10, mtime: 20 };
        proceso.guardarEstado(r, { hechas: 1, trackId: 'abc-123', error: null, modo: 2, voz: 'aac', fuente });
        const leido = proceso.leerEstado(r);
        t.eq(leido.hechas, 1);
        t.eq(leido.trackId, 'abc-123');
        t.eq(leido.modo, 2);
        t.eq(leido.voz, 'aac');
        t.deep(leido.fuente, fuente);
    });

    t.test('un estado ilegible no frena nada: se empieza de cero', () => {
        const dir = temporal.carpeta('audio-estado-roto');
        const r = proceso.rutas(dir, 'Clase 01 v1.mp4');
        fs.mkdirSync(r.trabajo, { recursive: true });
        fs.writeFileSync(r.estado, '{ roto');
        t.eq(proceso.leerEstado(r).hechas, 0);
    });

    t.grupo('Procesar audio: lo que se le pide a ffmpeg');

    t.test('el audio original se copia tal cual si es AAC, y sin pérdida si no', () => {
        const aac = proceso.comandos.guardarOriginal('/r.mp4', '/v.m4a', proceso.codecDeLaVoz('aac'));
        t.tiene(aac.join(' '), '-c:a copy');
        t.noTiene(aac.join(' '), '-c:v', 'sin video adentro');
        const pcm = proceso.comandos.guardarOriginal('/r.mov', '/v.m4a', proceso.codecDeLaVoz('pcm_s16le'));
        t.tiene(pcm.join(' '), '-c:a alac');
    });

    t.test('el armado lleva la marca adentro del archivo, en la pista de audio', () => {
        // Es la llave que no depende del `estado.json`: si la ficha se pierde,
        // el render procesado igual dice que lo es.
        t.tiene(proceso.comandos.armar('/r.mp4', '/m.wav', '/a.mp4').join(' '),
            `-metadata:s:a:0 handler_name=${proceso.MARCA_DEL_AUDIO}`);
        t.eq(proceso.llevaMarca(`${proceso.MARCA_DEL_AUDIO}\n`), true);
        t.eq(proceso.llevaMarca('SoundHandler\n'), false);
        t.eq(proceso.llevaMarca(''), false);
    });

    t.test('el antes y la vuelta no recodifican el video', () => {
        // Es lo que hace que alternar caiga en el mismo cuadro: el stream de
        // imagen es el mismo, copiado.
        const antes = proceso.comandos.antes('/r.mp4', '/v.m4a', '/a.mp4', true).join(' ');
        t.tiene(antes, '-c:v copy');
        t.tiene(antes, '-c:a copy');
        t.tiene(antes, '-map 0:v:0 -map 1:a:0');
        t.tiene(proceso.comandos.antes('/r.mp4', '/v.m4a', '/a.mp4', false).join(' '), '-c:a aac',
            'una voz que el reproductor no abre se pasa a AAC');
        const vuelta = proceso.comandos.volver('/r.mp4', '/v.m4a', '/b.mp4').join(' ');
        t.tiene(vuelta, '-c copy');
        t.tiene(vuelta, '-map 0:v:0 -map 1:a:0');
    });

    t.grupo('Procesar audio: el control de calidad');

    t.test('un master bien hecho pasa', () => {
        t.deep(proceso.verificar(bueno), { ok: true, problemas: [] });
    });

    t.test('sin la voz de Adobe no pasa, por bien que suene', () => {
        // `mode 1` es el masterizado solo, sin la pasada de Adobe: es
        // exactamente lo que se vino a buscar y lo único que no se oye faltar.
        const r = proceso.verificar({ ...bueno, modo: 1 });
        t.eq(r.ok, false);
        t.tiene(r.problemas.join(' '), 'no usó la voz de Adobe');
    });

    t.test('un audio corrido no pasa, aunque sea poco', () => {
        // Adobe recorta el silencio del principio; si el alineado falla, el
        // audio suena perfecto solo y no calza con la boca.
        t.eq(proceso.verificar({ ...bueno, desfaseSeg: 0.05 }).ok, false, '50 ms es medio cuadro y medio');
        t.eq(proceso.verificar({ ...bueno, desfaseSeg: -0.004 }).ok, true, 'cuatro milisegundos sí');
    });

    t.test('el audio tiene que durar lo que el video', () => {
        const r = proceso.verificar({ ...bueno, duracionAudio: 430 });
        t.eq(r.ok, false);
        t.tiene(r.problemas.join(' '), 'dura');
    });

    t.test('el volumen y el pico son los del preset', () => {
        t.eq(proceso.verificar({ ...bueno, lufs: -13 }).ok, false, 'tres LU de más');
        t.eq(proceso.verificar({ ...bueno, lufs: -16.8 }).ok, true, 'menos de uno pasa');
        t.eq(proceso.verificar({ ...bueno, pico: -0.4 }).ok, false, 'un pico por encima del tope');
    });

    t.grupo('La sesión de Adobe, compartida con el panel de Premiere');

    t.test('los archivos son los del panel, en el home', () => {
        // Si cambiaran, iniciar sesión en una herramienta dejaría de servir en
        // la otra, que es justo lo que se eligió evitar.
        t.ok(adobe.archivoToken().endsWith('/.adobe-podcast-premiere-token'));
        t.ok(adobe.archivoLimite().endsWith('/.adobe-podcast-premiere-limit'));
    });

    t.test('un token a medio pegar no se toma por bueno', () => {
        t.eq(adobe.pareceToken('eyJhbGciOiJSUzI1NiJ9.abc.def'), true);
        t.eq(adobe.pareceToken('pegué cualquier cosa'), false);
        t.eq(adobe.pareceToken(''), false);
        t.eq(adobe.pareceToken(null), false);
    });

    t.test('el token se guarda, se relee y se borra', () => {
        const dir = temporal.carpeta('adobe-token');
        const f = path.join(dir, 'token');
        const tok = `eyJ${'a'.repeat(40)}`;
        adobe.guardarToken(tok, f);
        t.eq(adobe.leerToken(f), tok);
        t.eq(fs.statSync(f).mode & 0o777, 0o600, 'y solo lo lee su dueño');
        adobe.borrarToken(f);
        t.eq(adobe.leerToken(f), null);
    });

    t.test('un archivo con basura adentro se lee como «no hay token»', () => {
        const dir = temporal.carpeta('adobe-token-roto');
        const f = path.join(dir, 'token');
        fs.writeFileSync(f, 'no soy un token');
        t.eq(adobe.leerToken(f), null);
    });

    t.test('el límite de créditos sobrevive a cerrar la app', () => {
        // Corre con el reloj de la pared, no con la app abierta: por eso se
        // anota en el disco y no en memoria.
        const dir = temporal.carpeta('adobe-limite');
        const f = path.join(dir, 'limite');
        adobe.guardarLimite(120, f);
        const e = adobe.estadoDelLimite(f);
        t.eq(e.limitado, true);
        t.ok(e.faltanMs > 100_000 && e.faltanMs <= 120_000, `faltan ${Math.round(e.faltanMs / 1000)} s`);
    });

    t.test('sin que Adobe diga cuánto, se espera una hora', () => {
        const dir = temporal.carpeta('adobe-limite-sin');
        const f = path.join(dir, 'limite');
        adobe.guardarLimite(0, f);
        t.ok(adobe.estadoDelLimite(f).faltanMs > adobe.LIMITE_POR_DEFECTO_MS - 5000);
    });

    t.test('un límite vencido se borra solo y no dice «sin créditos» mañana', () => {
        const dir = temporal.carpeta('adobe-limite-viejo');
        const f = path.join(dir, 'limite');
        fs.writeFileSync(f, JSON.stringify({ retryAt: Date.now() - 1000, reported: Date.now() - 2000 }));
        t.eq(adobe.estadoDelLimite(f).limitado, false);
        t.eq(fs.existsSync(f), false, 'y el archivo viejo no queda dando vueltas');
    });
};
