'use strict';
/**
 * foco.js — Apagar las luces de alrededor, como en Lightroom.
 *
 * Tres estados en rueda: encendido, atenuado, apagado. Atenuado deja la
 * interfaz intuirse; apagado la tapa entera y en la pantalla queda el video y
 * nada más. La tercera vez vuelve.
 *
 * **Lo que se apaga es todo MENOS el escenario**, y el límite está puesto ahí a
 * propósito. El escenario es el recuadro del video con su fondo —negro, rojo o
 * gris neutro, el que se haya elegido arriba a la izquierda—, y ese fondo es
 * una decisión del que mira: el gris neutro existe para poder ser crítico del
 * color y el rojo para encontrar bordes negros. Un apagado que pintara de negro
 * también el fondo del escenario le ganaría a esa elección justo cuando más se
 * la está usando, que es mirando el cuadro de cerca.
 *
 * **Se hace con un telón encima y subiendo el escenario por arriba**, en vez de
 * bajarle la opacidad a cada cosa de los costados. Con opacidades sueltas, el
 * fondo de la app —que no es negro, es `--bg`— se queda igual de claro entre
 * medio de las columnas apagadas, y lo que se ve no es una sala a oscuras sino
 * una interfaz desvaída sobre gris. El telón es un solo nodo negro que tapa
 * todo y deja un agujero, que es exactamente lo que se quiere.
 *
 * El telón no recibe clics (`pointer-events: none`): con las luces bajas todo
 * lo de abajo se sigue pudiendo usar, igual que en Lightroom. Y queda por
 * debajo de Ajustes y del cartelito de avisos, que tienen que poder verse
 * aunque la sala esté a oscuras.
 *
 * **No se guarda en `ajustes.json`, y es la única postura de la app que no se
 * guarda.** Los paneles plegados se recuerdan porque son una forma de trabajar;
 * las luces apagadas son un momento. Arrancar la app con la pantalla en negro y
 * sin un solo botón a la vista es el caso de «quedar encerrado» que
 * `paneles.js` describe, pero peor: ahí al menos quedaba una franja para tocar.
 */

import { $, avisar } from './chrome.js';

/** 0 encendido · 1 atenuado · 2 apagado. */
let nivel = 0;

const DICE = ['Luces encendidas', 'Luces atenuadas', 'Luces apagadas'];

export function actual() {
    return nivel;
}

export function apagado() {
    return nivel > 0;
}

function aplicar(aviso) {
    document.body.dataset.foco = String(nivel);
    // El aviso es la salida de emergencia: dice qué pasó y, cuando no quedó
    // nada en pantalla, es lo único que confirma que la app sigue viva. Por eso
    // el telón va por debajo de él en el apilado.
    if (aviso) avisar(DICE[nivel]);
}

/** La rueda: encendido → atenuado → apagado → encendido. */
export function alternar() {
    nivel = (nivel + 1) % 3;
    aplicar(true);
}

/** Vuelve a encender sin pasar por los otros estados. Lo usa Escape. */
export function encender(aviso = false) {
    if (!nivel) return false;
    nivel = 0;
    aplicar(aviso);
    return true;
}

export function wire() {
    aplicar(false);
}
