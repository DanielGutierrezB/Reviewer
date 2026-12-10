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

const { execFileSync } = require('child_process');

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

/** Lo que de verdad hay, una sola vez por proceso. */
let visto = null;

/**
 * Si el ffmpeg que hay sirve para la cadena.
 *
 * @returns {{ok: boolean, version: string|null, falta: string[], error: string|null}}
 */
function verificar() {
    if (visto) return visto;

    const bin = ffmpeg();
    let salida;
    try {
        salida = execFileSync(bin, ['-hide_banner', '-version'], { encoding: 'utf8', timeout: 10_000 });
    } catch (e) {
        visto = { ok: false, version: null, falta: [], error: `No se pudo correr ffmpeg: ${e.message}` };
        return visto;
    }

    const m = /ffmpeg version (\d+)\.(\d+)/.exec(salida);
    const version = m ? `${m[1]}.${m[2]}` : null;
    if (!m || Number(m[1]) < MAYOR_MINIMO) {
        visto = {
            ok: false,
            version,
            falta: [],
            error: `El audio necesita ffmpeg ${MAYOR_MINIMO} o posterior y hay ${version || 'uno que no dice su versión'}.`
        };
        return visto;
    }

    let filtros;
    try {
        filtros = execFileSync(bin, ['-hide_banner', '-filters'], { encoding: 'utf8', timeout: 20_000 });
    } catch (e) {
        visto = { ok: false, version, falta: [], error: `No se pudo leer la lista de filtros: ${e.message}` };
        return visto;
    }

    // Por nombre y no por `includes` suelto: `astats` aparecería adentro de
    // otra línea y daría por bueno un ffmpeg que no lo trae.
    const presentes = new Set(
        filtros.split('\n').map(l => (/^\s*\S+\s+(\S+)/.exec(l) || [])[1]).filter(Boolean)
    );
    const falta = FILTROS.filter(f => !presentes.has(f));
    visto = falta.length
        ? { ok: false, version, falta, error: `A este ffmpeg le faltan filtros que el audio necesita: ${falta.join(', ')}.` }
        : { ok: true, version, falta: [], error: null };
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
