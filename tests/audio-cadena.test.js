'use strict';
/**
 * La cadena de audio de punta a punta, con ffmpeg de verdad y un Adobe falso.
 *
 * Lo que se prueba acá es lo único que no se puede probar con objetos: que el
 * audio que sale esté donde tiene que estar. El panel de Premiere ya dejó
 * escrito cuál es el error caro —Adobe devuelve el audio recortado del
 * principio, y «arreglar» eso recortándole la cabeza al original deja el
 * master adelantado contra la imagen—, y es un error que suena perfecto
 * aislado: se nota recién cuando alguien mira la boca del profesor.
 *
 * El Adobe falso devuelve justo eso: el mismo audio sin su primer segundo,
 * que es lo que hace el de verdad.
 *
 * La otra mitad es el reemplazo: el render procesado ocupa el lugar del
 * entregado, y el audio original tiene que sobrevivir bit a bit —para el
 * «antes», para volver atrás y para que reprocesar nunca le mande a Adobe
 * algo que ya pasó por Adobe—. Se corre con los mismos argumentos que usa la
 * app (`proceso.comandos`), no con unos propios.
 */

const fs = require('fs');
const path = require('path');

const alineador = require('../engine/audiopro/align-to-original');
const binPaths = require('../engine/audiopro/bin-paths');
const pipeline = require('../engine/audiopro/pipeline');
const presets = require('../engine/audiopro/presets');
const probe = require('../engine/media-probe');
const proceso = require('../engine/audio-proceso');
const versiones = require('../engine/versiones');
const { runFfmpeg, runFfmpegCapture, runFfprobe } = require('../engine/audiopro/ffmpeg-run');
const temporal = require('./lib/temporal');

const SEGUNDOS = 12;
/** Cuánto se come Adobe del principio, igual que el de verdad. */
const RECORTE = 1.0;

async function duracion(archivo) {
    const s = await runFfprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo]);
    return Number(String(s).trim());
}

/**
 * La huella de un stream tal como está guardado, sin decodificar: dos archivos
 * con la misma huella de audio tienen el mismo audio bit a bit.
 */
async function huella(archivo, stream) {
    const salida = await runFfmpegCapture(['-v', 'error', '-i', archivo, '-map', `0:${stream}`, '-c', 'copy', '-f', 'md5', '-'],
        { timeout: 120_000 });
    return String(salida).trim();
}

/** La huella del audio ya decodificado: lo que de verdad le llega a la cadena. */
async function huellaDeMuestras(archivo) {
    const salida = await runFfmpegCapture(['-v', 'error', '-i', archivo, '-map', '0:a:0', '-f', 'md5', '-'],
        { timeout: 120_000 });
    return String(salida).trim();
}

/** Una clase de mentira: una imagen fija y una voz con silencios en el medio. */
async function claseFalsa(dir) {
    const video = path.join(dir, 'Clase 01 - Prueba v2.mp4');
    // Tonos cortados por silencios: le dan a la envolvente algo con lo que
    // alinear. Un tono continuo no tiene relieve y la correlación no encuentra
    // nada, que es el caso que `align.js` se niega a dar por bueno.
    const voz = 'sin(2*PI*220*t)*0.35*(lt(mod(t,2),1.2))';
    await runFfmpeg([
        '-y',
        '-f', 'lavfi', '-i', `color=c=#203040:s=320x180:r=25:d=${SEGUNDOS}`,
        '-f', 'lavfi', '-i', `aevalsrc='${voz}':s=48000:d=${SEGUNDOS}`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video
    ], { timeout: 120_000 });
    return video;
}

module.exports = async function (t) {
    t.grupo('La cadena de audio, con ffmpeg de verdad');

    if (!(await binPaths.verificar()).ok) {
        t.saltear('la cadena de audio', 'el ffmpeg de esta máquina no sirve para la cadena');
        return;
    }

    const dir = temporal.carpeta('audio-cadena');
    const video = await claseFalsa(dir);
    const rutas = proceso.rutas(dir, path.basename(video));
    const estado = { hechas: 0, trackId: null, fuente: proceso.ficha(video) };
    proceso.guardarEstado(rutas, estado);
    // Donde lo arma `entregar`: el armado nunca lleva su nombre definitivo.
    const armado = proceso.temporal(rutas.armado);

    const original = { audio: await huella(video, 'a:0'), video: await huella(video, 'v:0') };

    t.test('el audio original se guarda copiado, bit a bit, antes de tocar nada', async () => {
        await runFfmpeg(proceso.comandos.guardarOriginal(video, rutas.vozOriginal, proceso.codecDeLaVoz('aac')),
            { timeout: 120_000 });
        t.eq(await huella(rutas.vozOriginal, 'a:0'), original.audio, 'el mismo audio que el render, sin recodificar');
        t.ok(fs.statSync(rutas.vozOriginal).size < fs.statSync(video).size, 'y sin el video adentro');
    });

    t.test('un render con el audio sin comprimir se guarda en ALAC, sin perder una muestra', async () => {
        // Un `.mov` con PCM no entra en un `.m4a` copiado. Lo que importa es
        // que lo que se guarde sea el mismo audio, porque de ahí sale todo.
        const otro = temporal.carpeta('audio-pcm');
        const mov = path.join(otro, 'Clase 09.mov');
        await runFfmpeg(['-y', '-i', video, '-c:v', 'copy', '-c:a', 'pcm_s16le', mov], { timeout: 120_000 });
        const voz = path.join(otro, 'voz-original.m4a');
        await runFfmpeg(proceso.comandos.guardarOriginal(mov, voz, proceso.codecDeLaVoz('pcm_s16le')), { timeout: 120_000 });
        t.eq(await huellaDeMuestras(voz), await huellaDeMuestras(mov));
    });

    t.test('el audio sale del original guardado: mono, a 48 kHz, y dura lo que el video', async () => {
        await runFfmpeg(proceso.comandos.extraer(rutas.vozOriginal, rutas.original), { timeout: 120_000 });
        const d = await duracion(rutas.original);
        t.ok(Math.abs(d - SEGUNDOS) < 0.2, `${d.toFixed(2)} s`);
    });

    t.test('lo que vuelve de Adobe recortado se devuelve a su lugar, no al revés', async () => {
        // Es LA prueba. Adobe devuelve el audio un segundo más corto y
        // empezando antes; lo que se alinea es su respuesta, nunca el
        // original, porque el original es el reloj del video.
        await runFfmpeg(['-y', '-ss', String(RECORTE), '-i', rutas.original, '-c:a', 'pcm_s24le', rutas.adobeCrudo],
            { timeout: 120_000 });
        const corto = await duracion(rutas.adobeCrudo);
        t.ok(corto < SEGUNDOS - 0.5, `Adobe devolvió ${corto.toFixed(2)} s`);

        const r = await alineador.alignToOriginal(rutas.original, rutas.adobeCrudo, rutas.adobe);
        t.eq(r.ok, true);
        t.eq(r.note, 'REALIGNED', 'y dice que lo tuvo que mover');
        t.ok(Math.abs(r.shiftSec - RECORTE) < 0.1, `midió ${r.shiftSec.toFixed(2)} s de recorte`);

        const [dOriginal, dAlineado] = await Promise.all([duracion(rutas.original), duracion(rutas.adobe)]);
        t.ok(Math.abs(dOriginal - dAlineado) < 0.05, 'y queda con el mismo largo que el original');
    });

    t.test('la cadena masteriza con el par y eso es «mode 2»', async () => {
        // `mode 1` es el masterizado sin la voz de Adobe: suena bien y no
        // lleva adentro lo que se vino a buscar. Por eso se mira el modo y no
        // solo que el archivo exista.
        let hecho = null;
        let error = null;
        await pipeline.processQueue([{ path: rutas.original, pairPath: rutas.adobe }], {
            settings: {
                platformPreset: presets.DEFAULT_PRESET,
                customOutputDir: rutas.masterDir,
                outputFormat: 'wav24',
                skipUnchanged: false,
                concurrency: 1
            },
            isCancelled: () => false,
            setCurrent: () => {},
            emit: (tipo, datos) => {
                if (tipo === 'file:done') hecho = datos;
                if (tipo === 'file:error') error = datos.error;
            }
        });
        t.eq(error, null);
        t.ok(hecho, 'la cadena dejó un master');
        t.eq(hecho.mode, 2, 'con la voz de Adobe adentro');
        t.eq(fs.existsSync(rutas.master), true, rutas.master);
    });

    t.test('el master sigue calzando con el original', async () => {
        // El último control antes de entregar: nada de la cadena cambia la
        // duración, así que una diferencia acá es que algo movió el audio.
        const r = await alineador.masterMatchesOriginal(rutas.original, rutas.master);
        t.eq(r.ok, true, r.reason || '');
    });

    t.test('el video se arma aparte, copiado tal cual: solo cambia el sonido', async () => {
        await runFfmpeg(proceso.comandos.armar(video, rutas.master, armado), { timeout: 120_000 });
        t.eq(await huella(armado, 'v:0'), original.video, 'el mismo video, cuadro por cuadro');
        t.ok(await huella(armado, 'a:0') !== original.audio, 'con otro audio');
    });

    t.test('y la entrega pasa el control de calidad', async () => {
        const preset = presets.DELIVERY_PRESETS[presets.DEFAULT_PRESET];
        const [dAudio, dVideo] = await Promise.all([duracion(armado), duracion(video)]);
        const err = await runFfmpeg(['-i', armado, '-map', '0:a', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'],
            { timeout: 120_000 });
        const num = re => {
            const m = re.exec(String(err));
            return m ? Number(m[1]) : NaN;
        };
        const desfase = await alineador.masterMatchesOriginal(rutas.original, rutas.master);
        const r = proceso.verificar({
            modo: 2,
            desfaseSeg: desfase.drift || 0,
            duracionAudio: dAudio,
            duracionVideo: dVideo,
            lufs: num(/I:\s+(-?[\d.]+) LUFS/),
            pico: num(/Peak:\s+(-?[\d.]+) dBFS/),
            objetivoLufs: preset.i,
            picoMaximo: preset.tp
        });
        t.eq(r.ok, true, r.problemas.join('; '));
    });

    let procesado = null;

    t.test('el procesado reemplaza al render: mismo nombre, otra voz, y marcado', async () => {
        proceso.anotar(estado, 'masterizar');
        proceso.reemplazar(rutas, estado, armado, { procesada: true, inicial: proceso.ficha(video) });
        proceso.anotar(estado, 'entregar');
        proceso.guardarEstado(rutas, estado);

        procesado = await huella(video, 'a:0');
        t.ok(procesado !== original.audio, 'el render tiene el audio nuevo');
        t.eq(await huella(video, 'v:0'), original.video, 'y la imagen aprobada');
        const media = await probe.medir(video);
        t.eq(proceso.esProcesada(media), true, 'la pista de audio dice que es de Audio Pro');
        t.eq(proceso.leerEstado(rutas).hechas, proceso.ETAPAS.length, 'entregada');
        t.deep(fs.readdirSync(rutas.trabajo).filter(n => n.startsWith('armado')), [],
            'y el armado se fue entero al lugar del render: no queda nada de él en el trabajo');
        t.eq(proceso.situacion(proceso.leerEstado(rutas), proceso.ficha(video), true), 'procesada');
        t.deep(proceso.planear(proceso.leerEstado(rutas), rutas, true),
            { desde: proceso.ETAPAS.indexOf('masterizar') },
            'pedirla otra vez rehace el master con lo que quedó, sin Adobe');
        t.deep(fs.readdirSync(dir).filter(n => !n.startsWith('.')), [path.basename(video)], 'sin carpetas ni copias al lado');
    });

    t.test('el escaneo de la carpeta ve la marca, en la misma pasada de ffprobe', async () => {
        const leido = await versiones.escanear(dir);
        t.eq(leido.clases[0].versiones[0].audioProcesado, true);
    });

    t.test('copiado a otra carpeta, con otra fecha y sin su trabajo, sigue figurando procesado', async () => {
        // Es lo que la ficha no podía: un Finder, una nube o un exFAT le
        // cambian la fecha, y `.audiopro/` no viaja con el render.
        const otra = temporal.carpeta('audio-copiado');
        const copia = path.join(otra, path.basename(video));
        fs.copyFileSync(video, copia);
        const st = fs.statSync(copia);
        fs.utimesSync(copia, st.atime, new Date(st.mtimeMs + 90_000));
        const leido = await versiones.escanear(otra);
        t.eq(leido.clases[0].versiones[0].audioProcesado, true);
        const planCopia = proceso.planear(proceso.leerEstado(proceso.rutas(otra, path.basename(copia))),
            proceso.rutas(otra, path.basename(copia)), true);
        t.tiene(planCopia.error || '', 'falta el audio original', 'y sin su audio original no se vuelve a procesar');
    });

    t.test('el «antes» es el mismo video con el audio original, sin recodificar', async () => {
        const antes = path.join(temporal.carpeta('audio-antes'), 'antes.mp4');
        await runFfmpeg(proceso.comandos.antes(video, rutas.vozOriginal, antes, true), { timeout: 120_000 });
        t.eq(await huella(antes, 'a:0'), original.audio, 'el audio de antes, bit a bit');
        t.eq(await huella(antes, 'v:0'), original.video, 'sobre el mismo video: alternar cae en el mismo cuadro');
    });

    t.test('reprocesar parte del original guardado, no del render procesado', async () => {
        // Si saliera del render, Adobe recibiría su propia salida y la voz se
        // degradaría en cada vuelta.
        const otraVez = path.join(rutas.trabajo, 'otra-vez.wav');
        await runFfmpeg(proceso.comandos.extraer(rutas.vozOriginal, otraVez), { timeout: 120_000 });
        t.eq(await huellaDeMuestras(otraVez), await huellaDeMuestras(rutas.original), 'las mismas muestras que la primera vez');
        const delRender = path.join(rutas.trabajo, 'del-render.wav');
        await runFfmpeg(proceso.comandos.extraer(video, delRender), { timeout: 120_000 });
        t.ok(await huellaDeMuestras(delRender) !== await huellaDeMuestras(rutas.original), 'que no son las del render de ahora');
    });

    t.test('volver al original devuelve el audio bit a bit y apaga la marca', async () => {
        const inicial = proceso.ficha(video);
        await runFfmpeg(proceso.comandos.volver(video, rutas.vozOriginal, rutas.vuelta), { timeout: 120_000 });
        proceso.reemplazar(rutas, estado, rutas.vuelta, { procesada: false, inicial });
        t.eq(await huella(video, 'a:0'), original.audio);
        t.eq(await huella(video, 'v:0'), original.video);
        t.eq(proceso.esProcesada(await probe.medir(video)), false, 'la marca se fue con la pista procesada');
        t.eq(proceso.situacion(proceso.leerEstado(rutas), proceso.ficha(video), false), 'original',
            'y lo guardado sigue sirviendo para procesarla otra vez');
        t.eq((await versiones.escanear(dir)).clases[0].versiones[0].audioProcesado, false, 'y el escaneo lo ve igual');
    });
};
