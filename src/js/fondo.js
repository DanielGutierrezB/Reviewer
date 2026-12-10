'use strict';
/**
 * fondo.js — El color detrás del video: negro, rojo o gris neutro.
 *
 * Negro es el de siempre. Rojo hace saltar un borde negro que sobre negro no se
 * ve —una franja que quedó de un reencuadre, un pillarbox—. Gris neutro es para
 * juzgar el color, y con él la interfaz entera pierde el tinte: la imagen se
 * mira contra lo que la rodea, y un azul de interfaz al lado la corre.
 *
 * El cambio es un atributo en `<html>` y el resto lo hace el CSS (ver los
 * `:root[data-fondo]` de `style.css`), así que cualquier color nuevo de la
 * interfaz que salga de las variables ya respeta el modo gris sin tocar esto.
 */

import { $ } from './chrome.js';
import { estado } from './estado.js';

/** Quien escucha. Lo pone `app.js`: lo que pinta en canvas relee sus colores. */
export const al = { cambio: () => {} };

const FONDOS = ['negro', 'rojo', 'gris'];

function aplicar(fondo) {
    document.documentElement.dataset.fondo = fondo;
    for (const b of $('#fondos').children) {
        b.setAttribute('aria-pressed', String(b.dataset.fondo === fondo));
    }
    al.cambio();
}

async function elegir(fondo) {
    if (!FONDOS.includes(fondo)) return;
    aplicar(fondo);
    estado.ajustes = await window.rv.ajustesParchear({ visor: { fondo } });
}

export function wire() {
    const guardado = estado.ajustes && estado.ajustes.visor && estado.ajustes.visor.fondo;
    aplicar(FONDOS.includes(guardado) ? guardado : 'negro');
    $('#fondos').addEventListener('click', e => {
        const b = e.target.closest('[data-fondo]');
        if (b) elegir(b.dataset.fondo);
    });
}
