'use strict';
/**
 * audio-proceso.js — Pasar una clase aprobada por Audio Pro: qué, dónde y en
 * qué orden.
 *
 * El proceso es el mismo del panel de Premiere sobre una secuencia, pero sobre
 * un render terminado: se saca el audio, lo limpia Adobe Podcast, se lo alinea
 * con el original —Adobe recorta el silencio del principio—, se masteriza con
 * la cadena de Audio Pro y se vuelve a juntar con el video, copiado sin
 * recodificar. La imagen queda idéntica a la aprobada; lo único que cambia es
 * el sonido.
 *
 * **Se procesa la clase entera y por eso va al final.** Adobe limpia todo lo
 * que no sea voz: una clase con música sale sin música. Se usa con la versión
 * aprobada y sin efectos, y la música se suma después.
 *
 * **La carpeta es la marca.** El resultado va a `Audio process/` con el MISMO
 * nombre del render. Un sufijo en el nombre —`… v4 AudioPro.mp4`— rompería el
 * agrupado de `nombres.js` y partiría la clase en dos en la lista.
 *
 * Acá no se corre nada: esto decide qué clases se pueden procesar, dónde va
 * cada archivo, cuál es la etapa que sigue y si el resultado sirve. Quien
 * llama a ffmpeg y a Adobe es `main/audio.js`. La separación es la que permite
 * probar el orden de las etapas y el retomar sin subir nada a Adobe.
 */

const fs = require('fs');
const path = require('path');

const workspace = require('./workspace');

/**
 * Las etapas, en orden.
 *
 * Están separadas porque cada una se puede retomar: la cara es `adobe` —sube
 * el audio y gasta créditos— y el estado guarda su `trackId` para que cerrar
 * la app a mitad no la vuelva a pagar.
 */
const ETAPAS = ['extraer', 'adobe', 'alinear', 'masterizar', 'armar', 'verificar'];

/** Cómo se llama cada etapa en la ventana. */
const NOMBRES = {
    extraer: 'Sacando el audio',
    adobe: 'En Adobe',
    alinear: 'Alineando',
    masterizar: 'Masterizando',
    armar: 'Armando el video',
    verificar: 'Revisando',
    listo: 'Listo',
    error: 'Error',
    'sin-sesion': 'Esperando la sesión de Adobe',
    'sin-creditos': 'Esperando créditos'
};

/**
 * Cuánto se tolera que el audio se corra del video, en segundos.
 *
 * Un cuadro a 30 fps son 33 ms. Medio cuadro es el límite de lo que no se nota
 * mirando a alguien hablar, y es mucho más de lo que esta cadena puede llegar
 * a correr: si se pasa de acá, algo falló y no hay que entregarlo.
 */
const DESFASE_MAXIMO = 0.017;

/** Cuánto puede alejarse el volumen final del que pidió el preset, en LU. */
const TOLERANCIA_LUFS = 1;

/**
 * Las clases que se pueden procesar, con la última versión de cada una.
 *
 * Marcadas de entrada todas las que faltan: lo normal es procesar el curso
 * entero una vez aprobado, y destildar es más rápido que tildar veintiuna.
 *
 * Una edición sin renderizar no entra: no hay un archivo que procesar, hay una
 * receta. Y una clase que ya está en `Audio process` entra sin marcar, para
 * que volver a procesarla sea una decisión y no un descuido.
 *
 * @param {Array} clases las de `versiones.escanear`
 * @param {string} raiz
 */
function candidatas(clases, raiz) {
    const hecha = new Set(archivosProcesados(raiz).map(r => path.basename(r)));

    return (clases || []).map(clase => {
        const version = (clase.versiones || [])[clase.versiones.length - 1];
        if (!version) return null;

        const ya = hecha.has(version.archivo);
        const motivo = version.edicion
            ? 'Es un montaje sin renderizar: no hay audio que procesar.'
            : (ya ? 'Ya está en Audio process.' : null);

        return {
            id: clase.id,
            nombre: clase.nombre,
            archivo: version.archivo,
            ruta: version.ruta,
            etiqueta: version.etiqueta,
            duracion: (version.media && version.media.duracion) || 0,
            // Lo que se puede tocar y lo que viene tildado son dos cosas: una
            // clase ya procesada se puede volver a procesar, pero no de
            // casualidad.
            sePuede: !version.edicion,
            marcada: !version.edicion && !ya,
            hecha: ya,
            motivo
        };
    }).filter(Boolean);
}

/** Los renders que ya están en `Audio process`, sin entrar en lo oculto. */
function archivosProcesados(raiz) {
    const carpeta = workspace.carpetaAudio(raiz);
    if (!carpeta) return [];
    try {
        return fs.readdirSync(carpeta, { withFileTypes: true })
            .filter(e => e.isFile() && !e.name.startsWith('.'))
            .map(e => path.join(carpeta, e.name));
    } catch (e) {
        return [];
    }
}

/**
 * Dónde va cada archivo de una clase.
 *
 * El trabajo intermedio queda en una carpeta oculta adentro de `Audio
 * process`, y se conserva a propósito: volver al audio de Adobe sin pagarlo de
 * nuevo vale más que el disco que ocupa, que es el mismo criterio del panel.
 */
function rutas(raiz, archivoRender) {
    const carpeta = workspace.carpetaAudio(raiz) || path.join(raiz, workspace.AUDIO_DIR);
    const base = path.basename(archivoRender, path.extname(archivoRender));
    const trabajo = path.join(carpeta, workspace.AUDIO_TRABAJO_DIR, workspace.slug(base) || 'clase');
    // El master va en su propia subcarpeta porque la cadena de Audio Pro
    // nombra su salida con el nombre del archivo que entró: con `original.wav`
    // adentro de la misma carpeta, escribiría encima de lo que está leyendo.
    const masterDir = path.join(trabajo, 'master');
    return {
        carpeta,
        trabajo,
        salida: path.join(carpeta, archivoRender),
        original: path.join(trabajo, 'original.wav'),
        adobeCrudo: path.join(trabajo, 'adobe.raw.wav'),
        adobe: path.join(trabajo, 'adobe.wav'),
        masterDir,
        master: path.join(masterDir, 'original.wav'),
        reporte: path.join(trabajo, 'master.json'),
        estado: path.join(trabajo, 'estado.json')
    };
}

/** Lo que hay anotado de una clase a medio procesar. */
function leerEstado(rutas_) {
    try {
        const e = JSON.parse(fs.readFileSync(rutas_.estado, 'utf8'));
        return { hechas: Array.isArray(e.hechas) ? e.hechas : [], trackId: e.trackId || null, error: e.error || null };
    } catch (e) {
        return { hechas: [], trackId: null, error: null };
    }
}

function guardarEstado(rutas_, estado) {
    fs.mkdirSync(path.dirname(rutas_.estado), { recursive: true });
    fs.writeFileSync(rutas_.estado, JSON.stringify(estado, null, 1));
}

/**
 * Qué etapa toca ahora, o `null` si ya está todo.
 *
 * Mira lo anotado Y que el archivo de esa etapa exista: una etapa marcada como
 * hecha cuyo archivo alguien borró tiene que volver a correr, no saltearse.
 */
function siguienteEtapa(estado, rutas_, hay = f => fs.existsSync(f)) {
    const archivoDe = {
        extraer: rutas_.original,
        adobe: rutas_.adobeCrudo,
        alinear: rutas_.adobe,
        masterizar: rutas_.master,
        armar: rutas_.salida
    };
    const hechas = new Set(estado.hechas || []);
    for (const etapa of ETAPAS) {
        const archivo = archivoDe[etapa];
        if (!hechas.has(etapa) || (archivo && !hay(archivo))) return etapa;
    }
    return null;
}

/**
 * Si el resultado sirve para entregarlo.
 *
 * Son los cuatro que el panel aprendió a mirar, y cada uno tapa una forma de
 * salir mal sin que se note:
 *
 * - **El modo.** `mode 2` es el masterizado hecho con el par original + Adobe.
 *   Un `mode 1` suena bien aislado y no lleva la voz limpia adentro, que es
 *   justo lo que se vino a buscar.
 * - **El desfase.** Adobe recorta el silencio del principio. Un audio
 *   adelantado medio segundo suena perfecto hasta que se mira la boca.
 * - **La duración.** Si el audio no dura lo que el video, el final queda mudo
 *   o cortado.
 * - **El volumen.** Es el que pide el preset de entrega.
 */
function verificar({ modo, desfaseSeg, duracionAudio, duracionVideo, lufs, pico, objetivoLufs, picoMaximo }) {
    const problemas = [];
    if (modo !== 2) problemas.push('el masterizado no usó la voz de Adobe');
    if (!(Math.abs(desfaseSeg) <= DESFASE_MAXIMO)) {
        problemas.push(`el audio quedó corrido ${(desfaseSeg * 1000).toFixed(0)} ms`);
    }
    if (!(Math.abs(duracionAudio - duracionVideo) <= 0.1)) {
        problemas.push(`el audio dura ${duracionAudio.toFixed(2)} s y el video ${duracionVideo.toFixed(2)} s`);
    }
    if (Number.isFinite(objetivoLufs) && !(Math.abs(lufs - objetivoLufs) <= TOLERANCIA_LUFS)) {
        problemas.push(`quedó en ${lufs.toFixed(1)} LUFS y tiene que estar en ${objetivoLufs}`);
    }
    if (Number.isFinite(picoMaximo) && !(pico <= picoMaximo + 0.05)) {
        problemas.push(`el pico llegó a ${pico.toFixed(1)} dBTP`);
    }
    return { ok: problemas.length === 0, problemas };
}

module.exports = {
    ETAPAS,
    NOMBRES,
    DESFASE_MAXIMO,
    TOLERANCIA_LUFS,
    candidatas,
    archivosProcesados,
    rutas,
    leerEstado,
    guardarEstado,
    siguienteEtapa,
    verificar
};
