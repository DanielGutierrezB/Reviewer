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
 */

const fs = require('fs');
const path = require('path');

const alineador = require('../engine/audiopro/align-to-original');
const binPaths = require('../engine/audiopro/bin-paths');
const pipeline = require('../engine/audiopro/pipeline');
const presets = require('../engine/audiopro/presets');
const proceso = require('../engine/audio-proceso');
const { runFfmpeg, runFfprobe } = require('../engine/audiopro/ffmpeg-run');
const temporal = require('./lib/temporal');

const SEGUNDOS = 12;
/** Cuánto se come Adobe del principio, igual que el de verdad. */
const RECORTE = 1.0;

async function duracion(archivo) {
    const s = await runFfprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo]);
    return Number(String(s).trim());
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

    if (!binPaths.verificar().ok) {
        t.saltear('la cadena de audio', 'el ffmpeg de esta máquina no sirve para la cadena');
        return;
    }

    const dir = temporal.carpeta('audio-cadena');
    const video = await claseFalsa(dir);
    const rutas = proceso.rutas(dir, path.basename(video));
    fs.mkdirSync(rutas.trabajo, { recursive: true });

    t.test('el audio sale mono, a 48 kHz, y dura lo que el video', async () => {
        await runFfmpeg(['-y', '-i', video, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s24le', rutas.original],
            { timeout: 120_000 });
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

    t.test('el video se copia tal cual y solo cambia el sonido', async () => {
        await runFfmpeg([
            '-y', '-i', video, '-i', rutas.master,
            '-map', '0:v:0', '-map', '1:a:0',
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2',
            '-movflags', '+faststart', rutas.salida
        ], { timeout: 120_000 });

        const campos = async archivo => JSON.parse(await runFfprobe([
            '-v', 'error', '-select_streams', 'v:0', '-count_packets',
            '-show_entries', 'stream=codec_name,width,height,r_frame_rate,nb_read_packets',
            '-of', 'json', archivo
        ])).streams[0];
        const antes = await campos(video);
        const despues = await campos(rutas.salida);
        t.deep(despues, antes, 'el video es el mismo: codec, tamaño, fps y cantidad de cuadros');
    });

    t.test('y la entrega pasa el control de calidad', async () => {
        const preset = presets.DELIVERY_PRESETS[presets.DEFAULT_PRESET];
        const [dAudio, dVideo] = await Promise.all([duracion(rutas.salida), duracion(video)]);
        const err = await runFfmpeg(['-i', rutas.salida, '-map', '0:a', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'],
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
};
