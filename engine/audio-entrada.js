'use strict';
/**
 * audio-entrada.js — Cómo llega la voz que se le manda a Audio Pro, y qué
 * hacer con ella antes de la cadena.
 *
 * Audio Pro está hecho para la voz cruda de una secuencia de Premiere: el
 * micrófono tal como grabó, sin música. Reviewer, en cambio, trabaja sobre el
 * render que entregó Claude, y ese render puede traer dos cosas que el panel
 * nunca ve:
 *
 * - **La voz ya masterizada.** El pipeline de render de Claude
 *   (`voz_procesar.py`) le aplica a la voz la misma cadena de Audio Pro antes
 *   de mezclar: EQ, compresor, loudnorm a −16 y limitador. Llega unos 19 dB
 *   más fuerte que el micrófono y con la mitad del rango.
 * - **Música de fondo.** Adobe borra todo lo que no sea voz.
 *
 * **Lo que cambia el sonido es el nivel, no el masterizado.** Medido sobre
 * 90 s de la Clase 03 mandados a Adobe tres veces —la voz del render, la del
 * micrófono, y la del micrófono con 15 dB de ganancia—: Adobe devuelve lo mismo
 * en los tres casos (todo a −20,7 LUFS, con 1 dB de diferencia entre bandas),
 * porque normaliza lo que recibe. Lo que no normaliza nadie es la fusión de la
 * cadena, que toma del original todo lo que está debajo de 200 Hz al nivel que
 * llegue y lo suma a lo de Adobe. Con la voz del micrófono el original queda
 * 18 dB por debajo de Adobe y la fusión mide el tilt para el que está
 * calibrado el core (14,3 contra la referencia de 14); con la voz del render
 * queda casi a la par, el tilt sube a 19,7, la corrección llega a su tope de
 * 6 dB y el master sale 7 a 10 dB más cargado debajo de 150 Hz que el de
 * Premiere. El mismo render bajado al nivel del micrófono antes de la cadena
 * queda a 1–3 dB del camino de Premiere en los graves.
 *
 * Por eso lo que se hace acá es devolver el original al nivel de un micrófono
 * antes de la cadena —una ganancia lineal, que no le cambia el timbre— y no
 * tocar nada más: la cadena es la copia verificada del panel y sigue igual.
 * Adobe recibe el original sin tocar, porque le da lo mismo el nivel.
 *
 * **La música no tiene arreglo acá**, así que se avisa antes de subir nada.
 * Avisar y no negarse: el editor puede saber algo que la medida no, y seguir
 * es volver a apretar «Procesar».
 *
 * Todo sale de una sola pasada de `ebur128` sobre el `original.wav` que ya
 * existe: el loudness integrado, el rango, y el momentáneo de cada décima de
 * segundo, que es lo que dice cuánto bajan las pausas.
 */

const fs = require('fs');
const path = require('path');

/**
 * El nivel al que se devuelve una voz que llega fuerte, en LUFS medidos en
 * mono —el `original.wav` es mono—.
 *
 * Es la mediana del micrófono de las 13 clases del curso de Gemini, medido
 * sobre el corte de cada una: de −36,1 a −38,3, con −37,8 en el medio. Es
 * también el nivel al que el panel recibió las clases con las que se calibró
 * la referencia de tilt del core.
 */
const NIVEL_DEL_MICROFONO = -38;

/**
 * Por encima de esto, la voz no viene tal cual del micrófono.
 *
 * El micrófono más fuerte del curso midió −33,2 (la Clase 14); todas las demás,
 * por debajo de −36. Una voz pasada por `voz_procesar` mide −19 en mono. −30
 * deja 3 dB de margen sobre el micrófono más fuerte y no se acerca a lo
 * procesado.
 *
 * Debajo de esto no se toca nada: es lo que el panel recibiría, y ahí
 * Reviewer tiene que dar lo mismo que Premiere.
 */
const TECHO_DEL_MICROFONO = -30;

/**
 * Con menos rango que esto, además de fuerte, la voz pasó por un compresor.
 *
 * El corte de micrófono de las 13 clases midió de 5,0 a 8,0 LU; las voces que
 * salieron de `voz_procesar`, de 2,6 a 4,1. Lo fuerte solo puede ser una
 * ganancia, que no le hace nada al timbre; fuerte y aplastada es masterizada.
 */
const RANGO_DE_UNA_VOZ_CRUDA = 5;

/**
 * Cuánto tienen que bajar las pausas, en dB contra la voz, para que no haya
 * música abajo.
 *
 * Es la distancia entre el momentáneo del 5 % más bajo y el del 5 % más alto.
 * En una voz sola, las pausas caen al ruido de la sala: 27 a 36 dB (Clases 02 y
 * 03, y la voz cruda y la masterizada de la 03). Con música de fondo las
 * pausas no bajan de la música: la Clase 01, que la tiene durante 104 de sus
 * 107 s, midió 13,7. 20 queda en el medio, con 7 dB de margen para cada lado.
 *
 * Solo ve la música que acompaña casi toda la clase. Una de apertura y cierre
 * —9 s de 438 en la Clase 03— no mueve el 5 %, y medirla por tramos daba
 * falsos avisos en la voz sola: esa queda a cargo del skill, que le pide a
 * Claude las clases sin música.
 */
const CAIDA_CON_MUSICA = 20;

/** Con menos que esto la medida no dice nada: 10 s de décimas de segundo. */
const MINIMO_DE_MEDIDAS = 100;

/** Lo que `ebur128` escribe para un tramo de silencio digital, y algo de margen. */
const SILENCIO_DIGITAL = -90;

/**
 * La pasada que mide. `-v verbose` porque el momentáneo de cada décima se
 * escribe a ese nivel; sin él, solo sale el resumen.
 */
function comandoMedir(archivo) {
    return ['-v', 'verbose', '-nostats', '-i', archivo, '-map', '0:a:0',
        '-af', 'ebur128=framelog=verbose', '-f', 'null', '-'];
}

function percentil(ordenados, p) {
    return ordenados[Math.round((p / 100) * (ordenados.length - 1))];
}

/**
 * Lo que dijo `ebur128`: `{lufs, lra, caida}`, con `caida` en `null` si no
 * hubo medidas suficientes. Tira si no está el resumen: sin el loudness no se
 * puede decidir nada, y decidir a ciegas es nivelar mal en silencio.
 */
function leerMedida(stderr) {
    const texto = String(stderr);
    const resumen = texto.slice(texto.lastIndexOf('Summary:'));
    const num = re => {
        const m = re.exec(resumen);
        return m ? Number(m[1]) : NaN;
    };
    const lufs = num(/I:\s+(-?[\d.]+) LUFS/);
    const lra = num(/LRA:\s+(-?[\d.]+) LU/);
    if (!Number.isFinite(lufs) || !Number.isFinite(lra) || texto.lastIndexOf('Summary:') < 0) {
        throw new Error('no se pudo medir el audio de la clase');
    }

    // El silencio digital de las puntas no es una pausa: no tiene ni sala ni
    // música, y contarlo haría parecer limpia cualquier cosa.
    const momentos = [...texto.matchAll(/\bM:\s*(-?[\d.]+)/g)]
        .map(m => Number(m[1]))
        .filter(v => Number.isFinite(v) && v > SILENCIO_DIGITAL)
        .sort((a, b) => a - b);
    const caida = momentos.length >= MINIMO_DE_MEDIDAS
        ? Math.round((percentil(momentos, 95) - percentil(momentos, 5)) * 10) / 10
        : null;
    return { lufs, lra, caida };
}

/**
 * Qué es la voz que llegó, y cuánto hay que bajarla.
 *
 * @returns {{lufs: number, lra: number, caida: number|null, masterizada: boolean,
 *   musica: boolean, ganancia: number}} `ganancia` en dB, 0 si no se toca
 */
function juzgar({ lufs, lra, caida }) {
    const fuerte = lufs > TECHO_DEL_MICROFONO;
    return {
        lufs,
        lra,
        caida,
        masterizada: fuerte && lra < RANGO_DE_UNA_VOZ_CRUDA,
        musica: caida != null && caida < CAIDA_CON_MUSICA,
        ganancia: fuerte ? Math.round((NIVEL_DEL_MICROFONO - lufs) * 10) / 10 : 0
    };
}

/** Un número de dB para leer: con coma, como se escribe acá. */
const db = n => String(n).replace('.', ',').replace('-', '−');

/** Lo que el editor tiene que saber de esta entrada, en frases. */
function avisos(juicio) {
    const lista = [];
    if (juicio.masterizada) {
        lista.push(`La voz llegó masterizada por Claude (${db(juicio.lufs)} LUFS, rango de ${db(juicio.lra)} LU). `
            + `Se bajó ${db(-juicio.ganancia)} dB antes de la cadena para que los graves queden como en Premiere; `
            + 'para el resultado de Premiere entero, pedile la clase sin voz_procesar.');
    } else if (juicio.ganancia) {
        lista.push(`La voz llegó con ganancia (${db(juicio.lufs)} LUFS): se bajó ${db(-juicio.ganancia)} dB, `
            + 'al nivel del micrófono, antes de la cadena.');
    }
    if (juicio.musica) {
        lista.push('Se procesó con música de fondo: Adobe la borró, y la cadena le dejó el grave.');
    }
    return lista;
}

/** Por qué se frena una clase con música, la primera vez. */
const FRENO_POR_MUSICA = 'Esta clase trae música de fondo casi todo el tiempo: Adobe la borra, y la cadena le deja solo '
    + 'el grave. No se subió nada. Si querés procesarla igual, volvé a apretar Procesar.';

async function revisar(archivo, correr) {
    const stderr = await correr(comandoMedir(archivo), { timeout: 20 * 60 * 1000 });
    return juzgar(leerMedida(stderr));
}

/**
 * El original que va a la cadena: el mismo archivo si no hay que tocarlo, o
 * una copia al nivel del micrófono.
 *
 * La copia se llama `original.wav` y va en su propia carpeta porque la cadena
 * nombra el master con el nombre de lo que entró, y el resto de las etapas
 * busca `master/original.wav`. Quien la pide la borra al terminar con
 * `limpiar`, porque es una copia del original entero en 24 bits.
 *
 * `limpiar` viene de acá, que es quien sabe dónde se escribió, y borra la
 * copia y su carpeta si quedó vacía, nada más. La carpeta del original es la
 * de trabajo de la clase, y adentro está `voz-original.m4a`, que con el render
 * ya reemplazado es la única copia del audio de Claude: quien llama no tiene
 * que deducir qué borrar a partir de la ruta que recibió.
 *
 * @returns {Promise<{ruta: string, limpiar: Function}>}
 */
async function nivelar(original, juicio, correr) {
    if (!juicio || !juicio.ganancia) return { ruta: original, limpiar: () => {} };
    const carpeta = path.join(path.dirname(original), 'nivelado');
    const destino = path.join(carpeta, path.basename(original));
    const limpiar = () => {
        fs.rmSync(destino, { force: true });
        try { fs.rmdirSync(carpeta); } catch (e) { /* no estaba, o alguien dejó algo adentro */ }
    };
    fs.mkdirSync(carpeta, { recursive: true });
    try {
        await correr(['-y', '-i', original, '-af', `volume=${juicio.ganancia}dB`, '-c:a', 'pcm_s24le', destino],
            { timeout: 20 * 60 * 1000 });
    } catch (e) {
        limpiar();
        throw e;
    }
    return { ruta: destino, limpiar };
}

module.exports = {
    NIVEL_DEL_MICROFONO,
    TECHO_DEL_MICROFONO,
    RANGO_DE_UNA_VOZ_CRUDA,
    CAIDA_CON_MUSICA,
    FRENO_POR_MUSICA,
    comandoMedir,
    leerMedida,
    juzgar,
    avisos,
    revisar,
    nivelar
};
