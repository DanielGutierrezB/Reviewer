'use strict';
/**
 * proxy.js — Lo que el reproductor no puede abrir, convertido una vez.
 *
 * El editor pidió que la herramienta reproduzca cualquier codec. Chromium no:
 * de lo que sale de una timeline entiende H.264, VP8/VP9 y AV1, y se queda en
 * negro con ProRes, DNxHD, HEVC de 10 bits y todo lo que un render "bueno"
 * suele ser. No avisa, además: el `<video>` carga, dura lo que tiene que durar
 * y no muestra un cuadro.
 *
 * Así que lo que no entiende se convierte una vez a H.264 y se reproduce la
 * copia. Tres decisiones:
 *
 * 1. **El proxy NO va al lado del render.** Va a la caché de la app. La carpeta
 *    del editor es lo que él mira y lo que le pasa a otra persona; llenarla de
 *    copias de 300 MB que la app sabe rehacer sería ensuciar lo único que este
 *    programa promete no tocar.
 * 2. **Los cuadros salen del ORIGINAL, no del proxy.** El PNG que va a ver
 *    Claude tiene que ser el render de verdad, con su color y su resolución. El
 *    proxy es para mirar, no para citar.
 * 3. **La clave de caché lleva tamaño y fecha del original.** Un render que se
 *    reemplazó por otro con el mismo nombre —que es exactamente lo que hace
 *    Claude al rehacer una versión— tiene que invalidar su proxy; si la clave
 *    fuera solo la ruta, el editor estaría revisando el video de ayer.
 *
 * Se escala a 1920 de ancho como mucho: el proxy es para mirar la edición, no
 * para evaluar la compresión, y un 4K de ProRes convertido a 4K H.264 tarda
 * cuatro veces más por una diferencia que en la ventana no se ve.
 *
 * Al lado del proxy vive la **versión liviana**, que existe por otra razón: el
 * peso. Es la que se manda por Tailscale a un iPad o a un celular, y está
 * explicada más abajo, junto a sus números.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const paths = require('./paths');

/**
 * Los codecs que el reproductor abre sin ayuda.
 *
 * H.265/HEVC está desde que Electron lo decodifica con el hardware del Mac
 * (VideoToolbox). Durante un tiempo no lo hacía —el Chromium de Electron no
 * traía el decodificador por licencia— y cada render en HEVC pasaba por una
 * conversión de varios minutos que ya no hace falta. Medido en el Electron de
 * la app: 8 y 10 bits, con etiqueta `hvc1` o `hev1`, cargan, avanzan en tiempo
 * real y muestran el cuadro.
 */
const NATIVOS = new Set(['h264', 'hevc', 'vp8', 'vp9', 'av1', 'theora']);

/**
 * Los formatos de pixel que abre cada codec. El que no está acá, solo 4:2:0
 * de 8 bits.
 *
 * El HEVC de 10 bits (Main10) lo decodifica el hardware de cualquier Mac con
 * Apple Silicon. El 4:2:2 no: el M1 base no lo trae, y la app se instala en
 * todos, así que se sigue convirtiendo.
 */
const PIXELES = {
    hevc: /^yuvj?420p(10le)?$/
};
const PIXELES_POR_DEFECTO = /^yuvj?420p$/;

/** Y los de audio, por lo mismo: un video que anda sin sonido también falla. */
const AUDIO_NATIVO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);

const ANCHO_MAXIMO = 1920;

/**
 * La versión liviana: lo que se reproduce desde afuera, por el tailnet.
 *
 * El proxy de arriba resuelve el códec y no el peso: un 1080p a CRF 20 pasa los
 * 10 Mbps, y con la subida de una conexión de casa eso no se reproduce, se
 * corta cada pocos segundos. Y cuando el render ya es H.264 no hay proxy y se
 * serviría el original, que puede pesar 870 MB. Así que la liviana se arma
 * cuando la red no alcanza para otra cosa, haga falta proxy o no: el criterio
 * acá es el peso, no el códec, y quien lo decide es `queMandar`. Convive con
 * el proxy en vez de reemplazarlo; la ventana local sigue mirando lo de
 * siempre.
 *
 * Entra en 960x540 y el tope es del total que cruza la red, no solo del video:
 * 2300 de video más 128 de audio son unos 2,4 Mbps, con margen para el
 * contenedor antes de los 2,5.
 */
const LIVIANO_LARGO = 960;
const LIVIANO_CORTO = 540;
const LIVIANO_CRF = 26;
const LIVIANO_TOPE_KBPS = 2300;
const LIVIANO_AUDIO = '128k';

/**
 * Un cuadro clave cada medio segundo. Es a propósito y va contra lo que haría
 * un servicio de streaming, que usa GOPs de varios segundos porque cada clave
 * es caro y el que mira una película no salta.
 *
 * Acá se avanza cuadro a cuadro y se dibuja sobre un cuadro exacto. Para
 * mostrar un cuadro, el reproductor tiene que bajar y decodificar todo desde el
 * clave anterior: con un GOP de cinco segundos, cada paso de cuadro en un iPad
 * es pedir por la red y decodificar hasta 150 cuadros, y se siente lento e
 * impreciso. Con medio segundo son quince como mucho. Se paga en compresión:
 * con el mismo tope de bitrate, la imagen queda un poco más blanda. Antes de
 * «optimizarlo» hacia arriba, probá el paso de cuadro en un iPad por Tailscale.
 */
const LIVIANO_GOP_SEGUNDOS = 0.5;

/**
 * Cuántas veces el peso del archivo tiene que dar la red para mandarlo sin
 * convertir.
 *
 * La regla es relativa al archivo y no un número fijo porque los renders no
 * pesan lo mismo: medidos, la clase 01 son 12,4 Mbps y la 03 son 7,6. Una red
 * de 15 alcanza para la segunda y no para la primera. Y el margen existe
 * porque la medición es de un momento y el video dura once minutos: el wifi
 * de una casa baja a la mitad cuando alguien más empieza a mirar algo, y un
 * video que se traba es peor que uno en 540p.
 */
const MARGEN_RED = 1.5;

/**
 * Lo que se supone que pesa el proxy mientras todavía no existe.
 *
 * Su peso de verdad depende de la imagen y no se sabe hasta armarlo; armarlo
 * para medirlo sería gastar justo lo que se quería ahorrar. Un 1080p a CRF 20
 * pasa los 10 Mbps, así que se supone de más: con la duda, gana la liviana.
 * En cuanto existe —la Mac lo arma la primera vez que abre ese render— se
 * usa lo que pesa de verdad.
 */
const PROXY_SUPUESTO_KBPS = 12000;

/** Lo que el editor puede elegir en el iPad. `auto` decide la red. */
const ELECCIONES = ['auto', 'original', 'liviana'];

function carpetaCache() {
    return path.join(os.homedir(), 'Library', 'Caches', 'Reviewer', 'proxies');
}

/**
 * ¿Hace falta convertir este archivo, y por qué?
 *
 * El motivo se devuelve escrito porque es lo que la ventana muestra mientras
 * convierte. "Preparando el video…" sin decir por qué es una espera inexplicable
 * de tres minutos; "ProRes no se puede reproducir directo, preparando una copia"
 * es una espera que se entiende.
 *
 * @param {object} media lo que devolvió `media-probe.medir`
 * @returns {{hace:boolean, motivo:string|null}}
 */
function haceFalta(media) {
    if (!media || !media.ok) return { hace: false, motivo: null };

    if (!NATIVOS.has(media.codec)) {
        return { hace: true, motivo: `El reproductor no abre ${(media.codec || 'ese codec').toUpperCase()} directo` };
    }
    // H.264 de 10 bits (`yuv420p10le`, `yuv422p`) es H.264 y no se reproduce
    // igual: Chromium solo trae el perfil de 8 bits y 4:2:0.
    if (media.pixFmt && !(PIXELES[media.codec] || PIXELES_POR_DEFECTO).test(media.pixFmt)) {
        return { hace: true, motivo: `El reproductor no abre ${media.codec.toUpperCase()} en ${media.pixFmt}` };
    }
    if (media.conAudio && !AUDIO_NATIVO.has(media.audioCodec)) {
        return { hace: true, motivo: `El reproductor no abre el audio en ${(media.audioCodec || '?').toUpperCase()}` };
    }
    return { hace: false, motivo: null };
}

/**
 * ¿Lo abre Safari tal cual, en cualquier iPad o iPhone?
 *
 * Más estricto que `haceFalta`, que contesta por el Chromium de Electron.
 * Safari no es Chromium: HEVC solo si viene etiquetado `hvc1` y no `hev1`,
 * VP9 y AV1 según el modelo y la versión de iOS, Vorbis nunca. Desde la Mac no
 * se sabe qué aparato pregunta, así que por la red el original va solo si es
 * lo que cualquier Safari abre: H.264 de 8 bits con AAC o MP3. El resto pasa
 * por el proxy, que es exactamente eso.
 */
function abreSafari(media) {
    if (!media || !media.ok || haceFalta(media).hace) return false;
    if (media.codec !== 'h264') return false;
    return !media.conAudio || ['aac', 'mp3'].includes(media.audioCodec);
}

/** Kilobits por segundo de un archivo de la caché, por su tamaño. */
function kbpsDeArchivo(ruta, duracion) {
    if (!ruta || !(duracion > 0)) return null;
    try {
        return Math.round((fs.statSync(ruta).size * 8) / duracion / 1000);
    } catch (e) {
        return null;
    }
}

const enMbps = kbps => `${(kbps / 1000).toFixed(1).replace('.', ',')} Mbps`;

/**
 * Qué se le manda a un iPad o a un celular: el original, el proxy normal o la
 * versión liviana.
 *
 * Armar la liviana cuesta ffmpeg —unos 40 s la primera vez para una clase de
 * once minutos— y le baja la imagen a 540p. Si la red alcanza para el render
 * tal cual, las dos cosas sobran. Las reglas, en orden:
 *
 * 1. **El códec manda.** Lo que Safari no abre (`abreSafari`) no se manda
 *    crudo nunca, ni aunque el editor lo pida: con buena red va el proxy
 *    normal, y si no, la liviana.
 * 2. **Lo que elige el editor gana sobre la medición**, porque la medición
 *    puede errar y el que ve el video trabarse es él.
 * 3. **En automático, el original solo si la red da `MARGEN_RED` veces lo que
 *    pesa ESE render.** Lo mismo con el proxy y su peso.
 * 4. **Ante la duda, la liviana.** Sin medición, o con un peso que no se sabe,
 *    no se apuesta: una medición optimista termina en un video que se traba.
 *
 * **El costo del original, que hay que saber antes de elegirlo:** los renders
 * traen un cuadro clave cada 2 s y la liviana uno cada medio segundo (ver
 * `LIVIANO_GOP_SEGUNDOS`). Para mostrar un cuadro el video decodifica desde el
 * clave anterior, así que cada paso del cuadro a cuadro son hasta 60 cuadros
 * hacia atrás en vez de 15, y por la red, más bytes por paso. **El paso sigue
 * siendo exacto; solo es más lento.** Con una red que alcanza casi no se
 * nota, pero el cuadro a cuadro con el dedo es justo lo que el editor más usa
 * en el iPad, y si se siente pesado, la liviana es la que va.
 *
 * @param {object} p
 * @param {number|null} p.caudalKbps lo que midió el iPad al conectarse
 * @param {string} [p.eleccion] `auto`, `original` o `liviana`
 * @param {boolean} p.nativo si Safari abre el original (`abreSafari`)
 * @param {number|null} p.kbpsOriginal el peso del render (`media.kbps`)
 * @param {number|null} [p.kbpsProxy] el del proxy, si ya existe
 * @returns {{manda: 'original'|'proxy'|'liviana', eleccion: string, motivo: string}}
 */
function queMandar({ caudalKbps, eleccion, nativo, kbpsOriginal, kbpsProxy }) {
    const elegida = ELECCIONES.includes(eleccion) ? eleccion : 'auto';
    const sinConvertir = nativo ? 'original' : 'proxy';
    const decir = (manda, motivo) => ({ manda, eleccion: elegida, motivo });

    if (elegida === 'liviana') return decir('liviana', 'la eligió el editor');
    if (elegida === 'original') {
        return nativo
            ? decir('original', 'la eligió el editor')
            : decir('proxy', 'el editor pidió el original, pero Safari no abre ese códec');
    }

    const caudal = Number(caudalKbps);
    if (!(caudal > 0)) return decir('liviana', 'no hay medición de la red');
    const peso = nativo ? Number(kbpsOriginal) : Number(kbpsProxy) || PROXY_SUPUESTO_KBPS;
    if (!(peso > 0)) return decir('liviana', 'no se sabe cuánto pesa el render');
    const hace = peso * MARGEN_RED;
    if (caudal >= hace) return decir(sinConvertir, `la red da ${enMbps(caudal)} y hacen falta ${enMbps(hace)}`);
    return decir('liviana', `la red da ${enMbps(caudal)} y harían falta ${enMbps(hace)}`);
}

/**
 * Dónde va el proxy de un archivo.
 *
 * El nombre lleva el del original por delante para que la carpeta de caché se
 * pueda mirar y entender; el hash es lo que la hace correcta.
 */
function rutaDeProxy(rutaOriginal) {
    return enCache(rutaOriginal, '.mp4');
}

/**
 * Dónde va el «antes» de un render con el audio procesado: el mismo video con
 * el audio que tenía antes de Audio Pro (ver `main/audio.js`).
 *
 * Acá y con la misma huella que el proxy por dos razones. La huella es la del
 * render procesado, así que volver a procesarlo o volver al original le cambia
 * la clave y el «antes» viejo deja de encontrarse solo. Y vive en la misma
 * carpeta, así que «Vaciar los videos preparados» se lo lleva junto con los
 * proxies: es otra copia que la app sabe rehacer.
 */
function rutaDeAntes(rutaRender) {
    return enCache(rutaRender, '.antes.mp4');
}

/**
 * Dónde va la versión liviana. En la misma carpeta que el proxy, así que el
 * peso de Ajustes la cuenta y «Vaciar los videos preparados» se la lleva.
 */
function rutaDeLiviano(rutaOriginal, carpeta = carpetaCache()) {
    return enCache(rutaOriginal, '.liviano.mp4', carpeta);
}

/**
 * La ruta en la caché de todo lo que sale de un archivo: el proxy, el «antes»,
 * la liviana y la onda (`onda.js`).
 *
 * Es una sola función a propósito: el día que la caché viva en otro lado —un
 * disco compartido entre dos Macs—, las dos tienen que calcular la misma clave
 * para el mismo render, y dos copias de esta cuenta tarde o temprano difieren.
 */
function enCache(rutaOriginal, sufijo, carpeta = carpetaCache()) {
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
    return path.join(carpeta, `${base}-${huella}${sufijo}`);
}

function listo(destino) {
    if (!destino) return null;
    try {
        // Un `.mp4` de cero bytes es una conversión que se cortó a la mitad: no
        // cuenta como hecha. El temporal evita el caso normal, pero un disco
        // lleno puede dejarlo igual.
        return fs.statSync(destino).size > 0 ? destino : null;
    } catch (e) {
        return null;
    }
}

/** El proxy ya hecho, si está. */
function yaHecho(rutaOriginal) {
    return listo(rutaDeProxy(rutaOriginal));
}

/** Lo mismo para la versión liviana, la que se manda por la red. */
function yaHechoLiviano(rutaOriginal) {
    return listo(rutaDeLiviano(rutaOriginal));
}

function argumentos(origen, destino, media) {
    const escala = media && media.anchoReal > ANCHO_MAXIMO
        // `-2` deja que ffmpeg elija el alto par que mantiene la proporción: un
        // alto impar no es codificable en yuv420p y la conversión falla al final,
        // después de haber tardado los tres minutos.
        ? ['-vf', `scale=${ANCHO_MAXIMO}:-2`]
        : [];

    return [
        '-nostdin',
        '-hide_banner',
        '-v', 'error',
        '-progress', 'pipe:1',
        '-y',
        '-i', origen,
        ...escala,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '20',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '160k',
        // Sin esto el índice queda al final y el reproductor tiene que
        // descargar el archivo entero antes de mostrar el primer cuadro.
        '-movflags', '+faststart',
        destino
    ];
}

const par = x => Math.max(2, 2 * Math.round(x / 2));

/**
 * El tamaño de la liviana: entra en 960x540, nunca se agranda, y se calcula
 * con el ancho que se MUESTRA, así que un anamórfico sale con píxeles
 * cuadrados y sin estirarse.
 *
 * Un vertical va en 540x960 y no en la caja acostada: ahí quedaría en 304x540,
 * ilegible justo en el celular, que es donde se mira un vertical.
 *
 * @returns {{ancho:number, alto:number}|null} null si no se sabe cuánto mide
 */
function medidaLiviana(media) {
    const ancho = media && media.anchoReal;
    const alto = media && media.alto;
    if (!ancho || !alto) return null;
    const [cajaAncho, cajaAlto] = alto > ancho ? [LIVIANO_CORTO, LIVIANO_LARGO] : [LIVIANO_LARGO, LIVIANO_CORTO];
    const factor = Math.min(1, cajaAncho / ancho, cajaAlto / alto);
    return { ancho: par(ancho * factor), alto: par(alto * factor) };
}

/** Cuántos cuadros hay entre dos claves (ver `LIVIANO_GOP_SEGUNDOS`). */
function cuadrosPorClave(media) {
    const fps = (media && media.fps) || 30;
    return Math.max(1, Math.round(fps * LIVIANO_GOP_SEGUNDOS));
}

function argumentosLiviano(origen, destino, media) {
    const medida = medidaLiviana(media);
    const escala = medida
        ? `scale=${medida.ancho}:${medida.alto},setsar=1`
        : `scale=${LIVIANO_LARGO}:${LIVIANO_CORTO}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`;
    const gop = String(cuadrosPorClave(media));

    return [
        '-nostdin',
        '-hide_banner',
        '-v', 'error',
        '-progress', 'pipe:1',
        '-y',
        '-i', origen,
        '-vf', escala,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', String(LIVIANO_CRF),
        // Un segundo de búfer: es la garantía de que a un cliente que baja al
        // tope le alcanza con un segundo cargado para que ningún cuadro clave,
        // que pesa varias veces más que el resto, lo deje esperando a la red.
        '-maxrate', `${LIVIANO_TOPE_KBPS}k`,
        '-bufsize', `${LIVIANO_TOPE_KBPS}k`,
        '-g', gop,
        // x264 recorta `keyint_min` a la mitad del GOP más uno; lo que lo vuelve
        // parejo es `sc_threshold 0`, que le saca los claves de más que mete en
        // cada cambio de plano y que correrían la cuenta desde ahí.
        '-keyint_min', gop,
        '-sc_threshold', '0',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', LIVIANO_AUDIO,
        '-movflags', '+faststart',
        destino
    ];
}

/**
 * Los ffmpeg en marcha, por destino y no por original: el proxy y la liviana
 * del mismo render se pueden armar a la vez, pero dos pedidos de la misma copia
 * —el editor que cambia de versión y vuelve— esperan la misma conversión en vez
 * de arrancar dos ffmpeg sobre el mismo archivo, que es como se corrompe.
 */
const corriendo = new Map();

/**
 * Arma el proxy de un archivo, o devuelve el que ya estaba.
 *
 * @param {string} rutaOriginal
 * @param {object} media lo de `media-probe`
 * @param {(pct:number)=>void} [alAvanzar] 0..1
 * @returns {Promise<{ok:boolean, ruta?:string, error?:string, reusado?:boolean}>}
 */
function armar(rutaOriginal, media, alAvanzar) {
    return convertir(rutaOriginal, rutaDeProxy(rutaOriginal), argumentos, media, alAvanzar);
}

/**
 * Arma la versión liviana de un archivo, o devuelve la que ya estaba. Es lo que
 * pide el servidor para un cliente que mira desde afuera; la ventana local no
 * la usa.
 *
 * @param {string} rutaOriginal
 * @param {object} media lo de `media-probe`: de ahí salen el tamaño y el GOP
 * @param {(pct:number)=>void} [alAvanzar] 0..1
 * @param {{carpeta?:string}} [opciones]
 * @returns {Promise<{ok:boolean, ruta?:string, error?:string, reusado?:boolean}>}
 */
function armarLiviano(rutaOriginal, media, alAvanzar, { carpeta = carpetaCache() } = {}) {
    return convertir(rutaOriginal, rutaDeLiviano(rutaOriginal, carpeta), argumentosLiviano, media, alAvanzar);
}

function convertir(rutaOriginal, destino, armarArgumentos, media, alAvanzar) {
    if (!destino) {
        return Promise.resolve({ ok: false, error: 'Ese archivo ya no está en el disco.' });
    }
    const hecho = listo(destino);
    if (hecho) return Promise.resolve({ ok: true, ruta: hecho, reusado: true });

    if (corriendo.has(destino)) return corriendo.get(destino);

    const tool = paths.ffmpeg();
    if (!tool.path) {
        return Promise.resolve({ ok: false, error: 'Falta ffmpeg: no se puede preparar este video (mirá Diagnóstico).' });
    }

    const tarea = new Promise(resolve => {
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        // A un temporal y después rename, como todo lo que esta app escribe: un
        // ffmpeg interrumpido no puede dejar en la caché medio video que la
        // próxima sesión daría por bueno.
        const tmp = `${destino}.tmp-${process.pid}.mp4`;
        const duracion = (media && media.duracion) || 0;
        const hijo = spawn(tool.path, armarArgumentos(rutaOriginal, tmp, media), { stdio: ['ignore', 'pipe', 'pipe'] });

        let error = '';
        hijo.stderr.on('data', b => { error += b.toString(); });
        hijo.stdout.on('data', b => {
            if (!alAvanzar || !duracion) return;
            // `-progress` escribe `out_time_us=12345678` cada medio segundo.
            const m = /out_time_us=(\d+)/.exec(b.toString());
            if (m) alAvanzar(Math.min(1, (Number(m[1]) / 1e6) / duracion));
        });

        hijo.on('error', e => {
            corriendo.delete(destino);
            resolve({ ok: false, error: e.message });
        });

        hijo.on('close', code => {
            corriendo.delete(destino);
            if (code !== 0) {
                try { fs.unlinkSync(tmp); } catch (e) { /* ya no estaba */ }
                return resolve({ ok: false, error: (error.trim().split('\n').pop() || `ffmpeg cerró con ${code}`) });
            }
            try {
                fs.renameSync(tmp, destino);
            } catch (e) {
                return resolve({ ok: false, error: e.message });
            }
            if (alAvanzar) alAvanzar(1);
            resolve({ ok: true, ruta: destino, reusado: false });
        });
    });

    corriendo.set(destino, tarea);
    return tarea;
}

/**
 * Cuánto ocupa la caché y de cuántos archivos, para Ajustes: proxies, «antes»
 * y livianas, que viven todos en la misma carpeta.
 */
function peso(carpeta = carpetaCache()) {
    let bytes = 0;
    let archivos = 0;
    try {
        for (const name of fs.readdirSync(carpeta)) {
            try {
                bytes += fs.statSync(path.join(carpeta, name)).size;
                archivos++;
            } catch (e) { /* se lo llevaron mientras mirábamos */ }
        }
    } catch (e) { /* no hay caché todavía */ }
    return { bytes, archivos };
}

/** Vaciar la caché. Nunca pierde nada: los proxies y las livianas se rehacen solos. */
function vaciar(carpeta = carpetaCache()) {
    try {
        fs.rmSync(carpeta, { recursive: true, force: true });
        return { ok: true };
    } catch (e) {
        return { ok: false, error: e.message };
    }
}

module.exports = {
    NATIVOS,
    AUDIO_NATIVO,
    ANCHO_MAXIMO,
    LIVIANO_GOP_SEGUNDOS,
    LIVIANO_TOPE_KBPS,
    MARGEN_RED,
    PROXY_SUPUESTO_KBPS,
    ELECCIONES,
    carpetaCache,
    haceFalta,
    abreSafari,
    kbpsDeArchivo,
    queMandar,
    rutaDeProxy,
    rutaDeAntes,
    rutaDeLiviano,
    enCache,
    yaHecho,
    yaHechoLiviano,
    argumentos,
    armar,
    medidaLiviana,
    cuadrosPorClave,
    argumentosLiviano,
    armarLiviano,
    peso,
    vaciar
};
