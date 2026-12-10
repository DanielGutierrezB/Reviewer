'use strict';
/**
 * bin-paths.js — Dónde están ffmpeg y ffprobe, para el motor de Audio Pro.
 *
 * **El único archivo de esta carpeta que es nuestro.** Todos los demás son una
 * copia del panel de Premiere, fijada por `tools/sync-audiopro.sh` y
 * comprobada contra `MANIFIESTO.json` en los tests; este no entra ahí porque
 * el del panel busca los binarios adentro de una extensión CEP, y acá hay que
 * pedírselos a `engine/paths.js`, que ya sabe encontrarlos empaquetados o en
 * un `npm run dev`.
 *
 * **La cadena no anda con cualquier ffmpeg.** El 6.1 rechaza el `auto=4` del
 * `adynamicequalizer`, así que el de-esser se vuelve un error o, peor, no hace
 * nada y nadie se entera. Por eso `verificar()` existe y el proceso lo llama
 * antes de empezar: más vale decir «falta ffmpeg 7 o posterior» que entregar
 * veinte clases sin de-esser. Reviewer empaqueta el 9.0.1, que cumple.
 */

const { execFile } = require('child_process');

const paths = require('../paths');

/** La versión mínima. En la 7 las opciones del de-esser se volvieron confiables. */
const MAYOR_MINIMO = 7;

/**
 * Los filtros sin los que la cadena no corre.
 *
 * `arnndn` no está a propósito: es del modo 1 y Reviewer siempre va con el par
 * de Adobe, que es el modo 2.
 */
const FILTROS = [
    'adynamicequalizer',
    'acrossover',
    'aexciter',
    'adeclick',
    'adeclip',
    'acompressor',
    'loudnorm',
    'alimiter',
    'astats',
    'ebur128',
    'axcorrelate'
];

const ffmpeg = () => paths.ffmpeg().path || 'ffmpeg';
const ffprobe = () => paths.ffprobe().path || 'ffprobe';

/**
 * El denoise local del modo 1 no se usa acá —cada clase va con su pasada de
 * Adobe— así que el modelo no se empaqueta. `pipeline.js` lee `null` como «no
 * hay denoise local» y sigue.
 */
function rnnoiseModel() {
    return null;
}

function correr(bin, args, timeout) {
    return new Promise((resolve, reject) => {
        execFile(bin, args, { encoding: 'utf8', timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
            if (err) reject(err);
            else resolve(stdout);
        });
    });
}

async function averiguar() {
    const bin = ffmpeg();
    let salida;
    try {
        salida = await correr(bin, ['-hide_banner', '-version'], 10_000);
    } catch (e) {
        return { ok: false, version: null, falta: [], error: `No se pudo correr ffmpeg: ${e.message}` };
    }

    const m = /ffmpeg version (\d+)\.(\d+)/.exec(salida);
    const version = m ? `${m[1]}.${m[2]}` : null;
    if (!m || Number(m[1]) < MAYOR_MINIMO) {
        return {
            ok: false,
            version,
            falta: [],
            error: `El audio necesita ffmpeg ${MAYOR_MINIMO} o posterior y hay ${version || 'uno que no dice su versión'}.`
        };
    }

    let filtros;
    try {
        filtros = await correr(bin, ['-hide_banner', '-filters'], 20_000);
    } catch (e) {
        return { ok: false, version, falta: [], error: `No se pudo leer la lista de filtros: ${e.message}` };
    }

    // Por nombre y no por `includes` suelto: `astats` aparecería adentro de
    // otra línea y daría por bueno un ffmpeg que no lo trae.
    const presentes = new Set(
        filtros.split('\n').map(l => (/^\s*\S+\s+(\S+)/.exec(l) || [])[1]).filter(Boolean)
    );
    const falta = FILTROS.filter(f => !presentes.has(f));
    return falta.length
        ? { ok: false, version, falta, error: `A este ffmpeg le faltan filtros que el audio necesita: ${falta.join(', ')}.` }
        : { ok: true, version, falta: [], error: null };
}

/** Lo que de verdad hay, averiguado una sola vez por proceso. */
let visto = null;

/**
 * Si el ffmpeg que hay sirve para la cadena.
 *
 * Asíncrono porque lo pregunta un canal de la ventana: la primera vez son dos
 * pasadas de ffmpeg, y con un disco frío pueden tardar hasta el plazo de las
 * dos, treinta segundos con el proceso principal congelado —sin repintar la
 * ventana ni atender ningún otro canal—. La promesa se guarda y no el
 * resultado, así dos pedidos que llegan juntos esperan la misma averiguación.
 *
 * @returns {Promise<{ok: boolean, version: string|null, falta: string[], error: string|null}>}
 */
function verificar() {
    if (!visto) visto = averiguar();
    return visto;
}

module.exports = {
    MAYOR_MINIMO,
    FILTROS,
    ffmpeg,
    ffprobe,
    rnnoiseModel,
    verificar
};
