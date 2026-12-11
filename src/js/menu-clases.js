'use strict';
/**
 * menu-clases.js — El menú del clic derecho sobre la lista de clases.
 *
 * Es HTML y no el menú nativo de Electron por una sola razón: cada opción
 * apagada dice por qué en su `title`, y el menú nativo de macOS no muestra
 * tooltips. Una opción gris que no explica nada obliga a adivinar qué había
 * que cambiar para poder usarla.
 *
 * Qué opciones hay y cuáles se pueden usar lo decide `seleccion.opciones`, que
 * es puro y tiene sus pruebas; acá está el DOM: dónde aparece, cómo se cierra
 * y a quién le avisa la opción elegida.
 *
 * Las apagadas llevan `aria-disabled` y no `disabled`: Chromium no le muestra
 * el `title` a un botón deshabilitado en todos los casos, y ese texto es justo
 * lo que la opción apagada tiene para decir.
 */

import { escapar } from './chrome.js';

let caja = null;
let alElegir = null;
let opcionesAbiertas = [];

function nodo() {
    if (caja) return caja;
    caja = document.createElement('div');
    caja.className = 'menu-clases';
    caja.setAttribute('role', 'menu');
    caja.hidden = true;
    document.body.appendChild(caja);

    caja.addEventListener('click', e => {
        const fila = e.target.closest('[data-indice]');
        if (!fila || fila.getAttribute('aria-disabled') === 'true') return;
        const elegir = alElegir;
        const item = opcionesAbiertas[Number(fila.dataset.indice)];
        cerrar();
        if (elegir && item) elegir(item);
    });
    caja.addEventListener('contextmenu', e => e.preventDefault());

    // Cualquier cosa que no sea elegir una opción lo cierra: un clic afuera,
    // la lista que se desplaza debajo, la ventana que pierde el foco. Un menú
    // que queda flotando sobre renglones que ya se movieron apunta a otros.
    //
    // Al apoyar y no al `mousedown`: con el dedo, el `mousedown` lo inventa el
    // navegador al levantar, y el dedo que mantuvo un renglón para abrir el
    // menú lo cerraba en el mismo gesto. Con el mouse es el mismo instante.
    document.addEventListener('pointerdown', e => {
        if (!caja.hidden && !caja.contains(e.target)) cerrar();
    }, true);
    document.addEventListener('keydown', e => {
        if (caja.hidden || e.key !== 'Escape') return;
        e.stopPropagation();
        e.preventDefault();
        cerrar();
    }, true);
    document.addEventListener('scroll', () => cerrar(), true);
    window.addEventListener('blur', () => cerrar());
    window.addEventListener('resize', () => cerrar());
    return caja;
}

export function abierto() {
    return Boolean(caja && !caja.hidden);
}

export function cerrar() {
    alElegir = null;
    opcionesAbiertas = [];
    if (caja) caja.hidden = true;
}

/**
 * Abre el menú en `x, y` (coordenadas de la ventana).
 *
 * El encabezado dice sobre qué actúa —una clase por su nombre, o cuántas—:
 * con la clase abierta en el visor y otras elegidas en la lista, es lo que
 * despeja la duda antes de elegir nada.
 *
 * @param {number} x
 * @param {number} y
 * @param {{titulo: string, opciones: Array}} contenido
 * @param {(item: object) => void} elegir
 */
export function abrir(x, y, { titulo, opciones }, elegir) {
    const menu = nodo();
    opcionesAbiertas = opciones;
    alElegir = elegir;

    menu.innerHTML = `<div class="menu-clases-titulo" title="${escapar(titulo)}">${escapar(titulo)}</div>`
        + opciones.map((op, i) => {
            if (op.separador) return '<div class="menu-clases-separador" role="separator"></div>';
            const clases = ['menu-clases-fila'];
            if (op.peligro) clases.push('es-peligro');
            return `<button type="button" role="menuitem" class="${clases.join(' ')}" data-indice="${i}"`
                + ` aria-disabled="${op.habilitada ? 'false' : 'true'}" title="${escapar(op.motivo || '')}">`
                + `${escapar(op.texto)}</button>`;
        }).join('');

    menu.hidden = false;
    // Se mide ya puesto y se corre adentro de la ventana: abierto cerca del
    // borde de abajo, el menú se saldría justo por donde están las opciones de
    // borrar.
    const r = menu.getBoundingClientRect();
    const margen = 6;
    menu.style.left = `${Math.max(margen, Math.min(x, window.innerWidth - r.width - margen))}px`;
    menu.style.top = `${Math.max(margen, Math.min(y, window.innerHeight - r.height - margen))}px`;
}
