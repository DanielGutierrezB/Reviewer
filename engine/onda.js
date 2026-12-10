'use strict';
/**
 * onda.js — La forma de onda del audio de un render, para verla bajo el video.
 *
 * Sirve para lo que el video solo no muestra: una palabra cortada en el borde
 * de un corte, dos audios pisándose, un pico que satura. Esas cosas se ven en
 * la envolvente antes de oírlas, y de ahí sale un corte certero.
 *
 * **Se guarda resumida, no el audio.** Cada 5 ms queda un «balde» con dos
 * números: el pico y el RMS. Con el pico se ven los golpes y la saturación;
 * con el RMS, el cuerpo de la voz, que es lo que dice si una palabra está
 * entera. Una clase de quince minutos son 180 000 baldes, 360 KB: se puede
 * pedir entera y hacer zoom en la ventana sin volver a preguntar nada.
 *
 * **Los dos números van en decibeles, no en amplitud.** La voz vive entre −40 y
 * −6 dBFS; en una escala lineal de 0 a 255 todo lo que está por debajo de −30
 * caería en los primeros ocho escalones y una sílaba suave sería una raya. En
 * dB, 0 es −60 dBFS o menos, 255 es 0 dBFS y cada escalón vale lo mismo.
 *
 * **Va a la caché de la app, como los proxies**, con el mismo criterio de
 * clave: ruta, tamaño y fecha del original. Un render rehecho con el mismo
 * nombre trae otra onda.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const paths = require('./paths');

/** Baldes por segundo: 5 ms cada uno, el largo de una consonante corta. */
const POR_SEGUNDO = 200;

/** A cuánto se le pide a ffmpeg el audio. La envolvente no necesita más. */
const RATE = 16000;

/** Hasta dónde baja la escala. Más abajo es silencio de sala. */
const PISO_DB = -60;

function carpetaCache() {
    return path.join(os.homedir(), 'Library', 'Caches', 'Reviewer', 'ondas');
}

/** Un valor de 0 a 1 de amplitud, a la escala de 0 a 255 en dB. */
function aEscala(amplitud) {
    if (!(amplitud > 0)) return 0;
    const db = 20 * Math.log10(amplitud);
    return Math.max(0, Math.min(255, Math.round(255 * (1 - db / PISO_DB))));
}

/**
 * Junta muestras de 16 bits en baldes, a medida que llegan.
 *
 * Los trozos que manda ffmpeg por el pipe no respetan nada: pueden cortar una
 * muestra a la mitad y un balde en cualquier lado. Esto guarda lo que sobra de
 * un trozo para el siguiente, así que da lo mismo recibir el audio de una vez
 * o de a un byte.
 */
function acumulador(muestrasPorBalde) {
    const picos = [];
    const rmss = [];
    let resto = null;
    let pico = 0;
    let suma = 0;
    let n = 0;

    const cerrarBalde = () => {
        picos.push(aEscala(pico));
        rmss.push(aEscala(Math.sqrt(suma / n)));
        pico = 0;
        suma = 0;
        n = 0;
    };

    return {
        agregar(trozo) {
            let datos = trozo;
            if (resto) {
                datos = Buffer.concat([resto, trozo]);
                resto = null;
            }
            const enteras = datos.length - (datos.length % 2);
            if (enteras < datos.length) resto = datos.subarray(enteras);
            for (let i = 0; i < enteras; i += 2) {
                const v = Math.abs(datos.readInt16LE(i)) / 32768;
                if (v > pico) pico = v;
                suma += v * v;
                n++;
                if (n === muestrasPorBalde) cerrarBalde();
            }
        },
        terminar() {
            if (n) cerrarBalde();
            return { pico: Uint8Array.from(picos), rms: Uint8Array.from(rmss) };
        }
    };
}

/**
 * Dónde va la onda de un archivo, o `null` si el archivo ya no está.
 *
 * El nombre lleva el del original por delante para que la carpeta se pueda
 * mirar y entender; el hash es lo que la hace correcta.
 */
function rutaDeCache(rutaOriginal, carpeta = carpetaCache()) {
    let st;
    try {
        st = fs.statSync(rutaOriginal);
    } catch (e) {
        return null;
    }
    const huella = crypto
        .createHash('sha1')
        .update(`${path.resolve(rutaOriginal)}|${st.size}|${Math.round(st.mtimeMs)}`)
        .digest('hex')
        .slice(0, 12);
    const base = path.basename(rutaOriginal, path.extname(rutaOriginal)).slice(0, 60);
    return path.join(carpeta, `${base}-${huella}.onda`);
}

/**
 * El archivo es: cuántos baldes por segundo (4 bytes), y después los picos y
 * los RMS uno detrás del otro, un byte cada uno.
 */
function escribir(destino, onda) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const cabeza = Buffer.alloc(4);
    cabeza.writeUInt32LE(onda.porSegundo, 0);
    const tmp = `${destino}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, Buffer.concat([cabeza, Buffer.from(onda.pico), Buffer.from(onda.rms)]));
    fs.renameSync(tmp, destino);
}

function leer(origen) {
    let crudo;
    try {
        crudo = fs.readFileSync(origen);
    } catch (e) {
        return null;
    }
    // Lo que no tiene la forma esperada se descarta y se vuelve a calcular: una
    // escritura cortada no puede convertirse en una onda corrida para siempre.
    if (crudo.length < 4 || (crudo.length - 4) % 2) return null;
    const porSegundo = crudo.readUInt32LE(0);
    const n = (crudo.length - 4) / 2;
    if (!porSegundo || !n) return null;
    return {
        porSegundo,
        pico: new Uint8Array(crudo.subarray(4, 4 + n)),
        rms: new Uint8Array(crudo.subarray(4 + n))
    };
}

const corriendo = new Map();

/**
 * La onda de un archivo: la de la caché si está, y si no se calcula con ffmpeg.
 *
 * Dos pedidos del mismo archivo esperan el mismo ffmpeg: cambiar de versión y
 * volver no tiene que decodificar dos veces la misma hora de audio.
 *
 * @returns {Promise<{ok:boolean, porSegundo?:number, pico?:Uint8Array, rms?:Uint8Array, error?:string}>}
 */
function calcular(rutaOriginal, { carpeta = carpetaCache() } = {}) {
    const destino = rutaDeCache(rutaOriginal, carpeta);
    if (!destino) return Promise.resolve({ ok: false, error: 'Ese archivo ya no está en el disco.' });

    const guardada = leer(destino);
    if (guardada) return Promise.resolve({ ok: true, reusada: true, ...guardada });

    if (corriendo.has(destino)) return corriendo.get(destino);

    const tool = paths.ffmpeg();
    if (!tool.path) return Promise.resolve({ ok: false, error: 'Falta ffmpeg: no se puede leer el audio.' });

    const tarea = new Promise(resolve => {
        const acc = acumulador(RATE / POR_SEGUNDO);
        const hijo = spawn(tool.path, [
            '-nostdin', '-hide_banner', '-v', 'error',
            '-i', rutaOriginal,
            '-vn', '-ac', '1', '-ar', String(RATE),
            '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'
        ], { stdio: ['ignore', 'pipe', 'pipe'] });

        let error = '';
        hijo.stdout.on('data', trozo => acc.agregar(trozo));
        hijo.stderr.on('data', b => { error += b.toString(); });
        hijo.on('error', e => {
            corriendo.delete(destino);
            resolve({ ok: false, error: e.message });
        });
        hijo.on('close', code => {
            corriendo.delete(destino);
            if (code !== 0) {
                return resolve({ ok: false, error: error.trim().split('\n').pop() || `ffmpeg cerró con ${code}` });
            }
            const onda = { porSegundo: POR_SEGUNDO, ...acc.terminar() };
            if (!onda.pico.length) return resolve({ ok: false, error: 'El archivo no tiene audio.' });
            try {
                escribir(destino, onda);
            } catch (e) {
                // Sin caché se puede mostrar igual: la próxima vez se recalcula.
            }
            resolve({ ok: true, reusada: false, ...onda });
        });
    });

    corriendo.set(destino, tarea);
    return tarea;
}

module.exports = {
    POR_SEGUNDO,
    RATE,
    PISO_DB,
    carpetaCache,
    aEscala,
    acumulador,
    rutaDeCache,
    escribir,
    leer,
    calcular
};
