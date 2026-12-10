'use strict';
/**
 * antes-despues.js — Escuchar una clase procesada con el audio que tenía antes
 * de Audio Pro, desde el mismo momento.
 *
 * Procesar reemplaza el render en su lugar, así que lo que suena al abrir la
 * versión es siempre el «después». El botón aparece solo en una versión con el
 * audio procesado: en las demás no hay un antes, y un botón apagado en todas
 * las clases sería ruido en la fila del transporte.
 *
 * **Se cambia la fuente del `<video>`; no suenan dos cosas a la vez.** Dos
 * medios en paralelo, uno callado, se van separando de a milisegundos y
 * alternar sería saltar entre dos relojes. Con uno solo, alternar es cambiar
 * el `src` y volver al mismo `currentTime` (ver `reproductor.cambiarFuente`):
 * el video de los dos archivos es el mismo stream copiado, así que el cuadro
 * es el mismo y lo único que cambia es el sonido, que es lo que se quiere oír.
 *
 * **El «antes» se arma la primera vez que se pide** —un remux de segundos— y
 * queda en la caché de la app. La primera vez tarda un poco; las siguientes,
 * nada.
 *
 * **Que se note cuál suena.** El botón dice las dos palabras y marca la que
 * está sonando, y mientras suena el «antes» hay además un cartel sobre la
 * imagen: a pantalla completa el transporte se esconde, y olvidarse de que se
 * está escuchando el audio crudo es comentar sobre el sonido equivocado.
 */

import { $, $$, avisar } from './chrome.js';
import * as reproductor from './reproductor.js';

const sesion = {
    /** La versión abierta, si tiene el audio procesado. */
    version: null,
    /** La url del render, que es el «después». */
    despues: null,
    /** La del «antes», cuando ya se pidió una vez. */
    antes: null,
    /** Cuál está sonando: 'despues' o 'antes'. */
    cual: 'despues',
    /** Mientras se arma o se carga el otro: un segundo clic no pide dos. */
    cambiando: false
};

/** Lo que está sonando ahora, para quien necesite saberlo. */
export const escuchando = () => sesion.cual;

/**
 * Una versión recién abierta. Arranca siempre en el «después»: es lo que hay
 * en el disco y lo que se va a entregar.
 */
export function abrir(version, url) {
    const procesada = Boolean(version && !version.edicion && version.audioProcesado && url);
    sesion.version = procesada ? version : null;
    sesion.despues = procesada ? url : null;
    sesion.antes = null;
    sesion.cual = 'despues';
    sesion.cambiando = false;
    pintar();
}

export function cerrar() {
    abrir(null, null);
}

async function poner(cual) {
    const version = sesion.version;
    if (!version || sesion.cambiando || cual === sesion.cual) return;
    sesion.cambiando = true;
    pintar();

    try {
        if (cual === 'antes' && !sesion.antes) {
            const r = await window.rv.audioAntes(version.ruta);
            if (sesion.version !== version) return;
            if (!r.ok) {
                avisar(r.error, 'mal');
                return;
            }
            sesion.antes = r.url;
        }
        const listo = await reproductor.cambiarFuente(cual === 'antes' ? sesion.antes : sesion.despues);
        if (sesion.version !== version || !listo) return;
        sesion.cual = cual;
    } finally {
        if (sesion.version === version) {
            sesion.cambiando = false;
            pintar();
        }
    }
}

function pintar() {
    const caja = $('#antes-despues');
    caja.hidden = !sesion.version;
    caja.classList.toggle('is-cambiando', sesion.cambiando);
    for (const b of $$('#antes-despues [data-audio]')) {
        const es = b.dataset.audio === sesion.cual;
        b.classList.toggle('is-activo', es);
        b.setAttribute('aria-pressed', String(es));
    }
    $('#antes-cartel').hidden = !(sesion.version && sesion.cual === 'antes');
}

export function wire() {
    for (const b of $$('#antes-despues [data-audio]')) {
        b.addEventListener('click', () => poner(b.dataset.audio));
    }
    pintar();
}
