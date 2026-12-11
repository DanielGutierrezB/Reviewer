'use strict';
/**
 * calidad.js — Qué video le pide el iPad a la Mac: el original si la red
 * alcanza, la versión liviana si no, o lo que elija el editor.
 *
 * La liviana existe porque un render de 12 Mbps no se reproduce por la subida
 * de una casa (ver `engine/proxy.js`). Pero armarla son 40 s de ffmpeg y le
 * baja la imagen a 540p, y en el mismo wifi que la Mac no hace falta ninguna
 * de las dos cosas. Así que al conectarse se mide la red, y cada pedido de
 * video viaja con esa medición y con lo que eligió el editor: la Mac decide
 * con eso y el peso del render (`proxy.queMandar`).
 *
 * Se vuelve a medir cada vez que la conexión con la Mac vuelve: el iPad que se
 * durmió puede despertarse en otro wifi, o en la red del teléfono.
 *
 * En la Mac esto no hace nada: `prepararVideo` sale tal cual, sin medición, y
 * el selector no se ve.
 */

import { $, anotar, enLaRed } from './chrome.js';
import { estado } from './estado.js';

/** Quien recarga el video cuando cambia la calidad. Lo pone `app.js`. */
export const al = { cambiar: () => {} };

const ELECCIONES = ['auto', 'original', 'liviana'];

/**
 * Cuánto se baja para medir, y cuánto del principio no se cuenta.
 *
 * Una descarga de pocos KB mide la latencia y no el caudal: la respuesta
 * entera cabe en lo que TCP manda antes de enterarse de cuánto da la red. Con
 * 4 MB, una red de 20 Mbps tarda casi dos segundos, que es una muestra de
 * verdad. Y los primeros 256 KB no se cuentan —la vuelta del pedido y el
 * arranque lento de TCP—: el reloj empieza cuando ya pasaron.
 *
 * El tope de tiempo es para la red mala: ahí no hace falta bajar los 4 MB para
 * saber que no alcanza, y cada segundo midiendo es un segundo que el primer
 * video espera.
 */
const MUESTRA_BYTES = 4 * 1024 * 1024;
const ARRANQUE_BYTES = 256 * 1024;
const TOPE_MS = 3000;
/** Menos que esto entre la marca y el final ya no es una ventana: se mide todo. */
const VENTANA_MINIMA_MS = 50;
/** Lo más que el primer video espera a que termine la medición. */
const ESPERA_MAXIMA_MS = TOPE_MS + 1000;

/** Lo último que se midió, en kilobits por segundo, o `null`. */
let caudal = null;
let midiendo = null;
let eleccion = 'auto';
/** Lo que contestó la Mac la última vez: qué mandó y por qué. */
let ultima = null;

const enMbps = kbps => `${(kbps / 1000).toFixed(kbps < 10000 ? 1 : 0).replace('.', ',')} Mbps`;

/**
 * El caudal de una descarga, en kilobits por segundo.
 *
 * Con la marca de cuando pasó el arranque, se cuenta solo lo que llegó desde
 * ahí. Sin ella, o si lo que quedó después es tan poco que la cuenta sería
 * ruido, se cuenta todo desde que se pidió: incluye la latencia y da de menos,
 * que es el error que se puede pagar.
 *
 * @param {{inicio:number, fin:number, bytes:number, marca?:{t:number, bytes:number}|null}} d
 *   tiempos en milisegundos
 * @returns {number|null}
 */
export function caudalKbps({ inicio, fin, bytes, marca }) {
    if (!(bytes > 0) || !(fin > inicio)) return null;
    if (marca && fin - marca.t >= VENTANA_MINIMA_MS && bytes > marca.bytes) {
        return Math.round(((bytes - marca.bytes) * 8) / (fin - marca.t));
    }
    return Math.round((bytes * 8) / (fin - inicio));
}

async function bajarMuestra() {
    const inicio = performance.now();
    const respuesta = await fetch(`/red/muestra?bytes=${MUESTRA_BYTES}&n=${Date.now()}`, { cache: 'no-store' });
    if (!respuesta.ok || !respuesta.body) return null;
    const lector = respuesta.body.getReader();
    let bytes = 0;
    let marca = null;
    for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        bytes += value.byteLength;
        const ahora = performance.now();
        if (!marca && bytes >= ARRANQUE_BYTES) marca = { t: ahora, bytes };
        if (ahora - inicio > TOPE_MS) {
            lector.cancel().catch(() => {});
            break;
        }
    }
    return caudalKbps({ inicio, fin: performance.now(), bytes, marca });
}

/**
 * Mide la red, o se suma a la medición que ya está corriendo.
 *
 * Si falla, queda sin medición y no con la de antes: una muestra que no llega
 * es un problema de red, y la de antes podía ser de otro wifi.
 */
export function volverAMedir() {
    if (midiendo) return midiendo;
    midiendo = (async () => {
        try {
            caudal = await bajarMuestra();
        } catch (e) {
            caudal = null;
        }
        anotar('red.mide', { kbps: caudal });
        pintar();
        midiendo = null;
        return caudal;
    })();
    return midiendo;
}

const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Lo que viaja con el pedido. Si se está midiendo, espera a la medición: sin ella va la liviana. */
async function pedido() {
    if (midiendo) await Promise.race([midiendo, esperar(ESPERA_MAXIMA_MS)]);
    return { kbps: caudal, eleccion };
}

/**
 * `window.rv.prepararVideo`, con la red puesta si se mira desde afuera.
 *
 * Todos los que piden un video pasan por acá y no por el canal directo: si
 * uno se olvidara de la medición, por la red recibiría la liviana siempre.
 */
export async function prepararVideo(ruta) {
    if (!enLaRed()) return window.rv.prepararVideo(ruta);
    const r = await window.rv.prepararVideo(ruta, await pedido());
    if (r && r.ok && r.calidad) {
        ultima = r.calidad;
        pintar();
    }
    return r;
}

const NOMBRES = { original: 'Original', proxy: 'Proxy', liviana: 'Liviana' };

/**
 * El rótulo dice lo que se está mirando y no solo lo elegido: en automático,
 * «Auto · liviana» deja saber si lo que se ve blando es la red o el render.
 */
function pintar() {
    if (!enLaRed()) return;
    const vale = ultima && ultima.eleccion === eleccion;
    const que = vale ? NOMBRES[ultima.manda] : NOMBRES[eleccion];
    $('#calidad-rotulo').textContent = eleccion === 'auto'
        ? (que ? `Auto · ${que.toLowerCase()}` : 'Auto')
        : que;
    $('#calidad-auto').textContent = caudal
        ? `Automático: la red da ${enMbps(caudal)}`
        : midiendo ? 'Automático: midiendo la red…' : 'Automático, según la red';
    const partes = ['Qué video manda la Mac'];
    if (caudal) partes.push(`la red da ${enMbps(caudal)}`);
    if (vale && ultima.motivo) partes.push(`${NOMBRES[ultima.manda].toLowerCase()}: ${ultima.motivo}`);
    $('#calidad').title = partes.join(' · ');
}

export function wire() {
    if (!enLaRed()) return;
    const guardada = estado.ajustes && estado.ajustes.red && estado.ajustes.red.calidad;
    if (ELECCIONES.includes(guardada)) eleccion = guardada;

    const selector = $('#calidad-elegir');
    selector.value = eleccion;
    selector.addEventListener('change', async () => {
        eleccion = ELECCIONES.includes(selector.value) ? selector.value : 'auto';
        // Sin el foco: un selector que se queda con él se queda también con
        // la próxima flecha, y las flechas son el cuadro a cuadro.
        selector.blur();
        pintar();
        anotar('red.elige', { eleccion, kbps: caudal });
        estado.ajustes = await window.rv.ajustesParchear({ red: { calidad: eleccion } });
        al.cambiar();
    });

    // Al volver la conexión puede ser otra red. Si cambió lo que conviene,
    // el video abierto se cambia ahí mismo y en el mismo cuadro; si no, la
    // Mac contesta la misma url y no pasa nada.
    window.addEventListener('rv-reconecta', async () => {
        await volverAMedir();
        if (eleccion === 'auto') al.cambiar();
    });
    volverAMedir();
    pintar();
}
