'use strict';
/**
 * El motor de Audio Pro: que la copia siga siendo la copia.
 *
 * `engine/audiopro/` no se escribió acá. Es el motor del panel de Premiere
 * —la cadena de masterizado y el cliente de Adobe Podcast— traído por
 * `tools/sync-audiopro.sh` desde un tag, para que las dos herramientas suenen
 * igual.
 *
 * El riesgo de una copia es que alguien la arregle a mano acá, el panel siga
 * con la suya, y las dos empiecen a sonar distinto sin que nada lo diga. El
 * propio panel documenta ese modo de falla con un de-esser roto que sobrevivió
 * meses. Por eso cada archivo tiene su huella en `MANIFIESTO.json` y esto la
 * compara: tocar el motor falla la suite, y la única forma de cambiarlo es
 * subir el tag y volver a correr el script.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const binPaths = require('../engine/audiopro/bin-paths');

const CARPETA = path.join(__dirname, '..', 'engine', 'audiopro');

/** Cada `.js` del motor con su sha256, menos `bin-paths.js`, que es nuestro. */
function huellas(dir, prefijo = '') {
    const salida = {};
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = prefijo ? `${prefijo}/${e.name}` : e.name;
        if (e.isDirectory()) Object.assign(salida, huellas(path.join(dir, e.name), rel));
        else if (e.name.endsWith('.js') && rel !== 'bin-paths.js') {
            salida[rel] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, e.name))).digest('hex');
        }
    }
    return salida;
}

module.exports = function (t) {
    t.grupo('El motor de Audio Pro, tal como vino');

    const manifiesto = JSON.parse(fs.readFileSync(path.join(CARPETA, 'MANIFIESTO.json'), 'utf8'));

    t.test('cada archivo es el del tag, sin una línea cambiada a mano', () => {
        const ahora = huellas(CARPETA);
        const esperados = Object.keys(manifiesto.archivos).sort();
        t.deep(Object.keys(ahora).sort(), esperados, 'los mismos archivos');
        const distintos = esperados.filter(f => ahora[f] !== manifiesto.archivos[f]);
        t.deep(distintos, [], 'ninguno cambió (para cambiarlo: subí el tag y corré tools/sync-audiopro.sh)');
    });

    t.test('el manifiesto dice de dónde salió', () => {
        t.eq(manifiesto.repo, 'DanielGutierrezB/Audio_Pro');
        t.ok(/^v\d+\.\d+\.\d+$/.test(manifiesto.tag), `un tag con forma de versión: ${manifiesto.tag}`);
        t.eq(manifiesto.core, require('../engine/audiopro/CORE_VERSION'), 'y la versión del core que trae adentro');
    });

    t.test('el motor entero carga y expone lo que el proceso usa', () => {
        // Son los cuatro puntos de entrada del proceso de audio. Si el tag
        // nuevo les cambia el nombre, esto falla acá y no a mitad de un lote,
        // con una clase ya subida a Adobe.
        const pipeline = require('../engine/audiopro/pipeline');
        const phonos = require('../engine/audiopro/enhance/phonos');
        const align = require('../engine/audiopro/align');
        const presets = require('../engine/audiopro/presets');
        t.eq(typeof pipeline.processQueue, 'function');
        t.eq(typeof phonos.enhanceToFile, 'function');
        t.eq(typeof phonos.checkToken, 'function');
        t.eq(typeof phonos.tokenInfo, 'function');
        t.eq(typeof align.estimateOffset, 'function');
        t.eq(typeof align.renderShifted, 'function');
        t.ok(presets.DELIVERY_PRESETS[presets.DEFAULT_PRESET], 'y el preset por defecto existe');
    });

    t.grupo('El ffmpeg que necesita la cadena');

    t.test('el de la app sirve: versión y filtros', async () => {
        // La cadena no anda con cualquiera: el 6.1 rechaza el `auto=4` del
        // `adynamicequalizer` y el de-esser se vuelve un error o un no-op que
        // nadie nota. Esto es el chequeo que lo dice antes de empezar.
        const r = await binPaths.verificar();
        t.eq(r.ok, true, r.error || '');
        t.ok(Number(String(r.version).split('.')[0]) >= binPaths.MAYOR_MINIMO, `ffmpeg ${r.version}`);
        t.deep(r.falta, []);
    });

    t.test('el denoise local no se usa: Reviewer siempre va con el par de Adobe', () => {
        t.eq(binPaths.rnnoiseModel(), null);
        t.ok(!binPaths.FILTROS.includes('arnndn'), 'así que `arnndn` no es un requisito');
    });
};
