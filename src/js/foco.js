'use strict';
/**
 * foco.js — Apagar las luces de alrededor, como en Lightroom.
 *
 * Tres estados en rueda: encendido, atenuado, apagado. Atenuado deja la
 * interfaz intuirse; apagado la tapa entera y en la pantalla queda el video y
 * nada más. La tercera vez vuelve.
 *
 * **Lo que queda encendido es lo que se está mirando o escribiendo**, y son
 * tres cosas:
 *
 * - **El cuadro**, y nada de lo que lo rodea: el fondo del escenario —negro,
 *   rojo o gris neutro— se apaga con el resto, sea cual sea. Estuvo al revés,
 *   con el fondo elegido encendido a propósito, y con el rojo o el gris bajar
 *   las luces dejaba una superficie enorme iluminada al lado de la imagen: no
 *   se veía ningún cambio. El rojo y el gris son herramientas para mirar con
 *   luz —encontrar bordes negros, juzgar el color—; bajar las luces es querer
 *   el cuadro solo, que es lo que hace Lightroom con la foto.
 * - **La forma de onda, si está prendida.** Es parte de lo que se mira: con la
 *   sala a oscuras es cuando se escucha fino, y apagarla obligaba a elegir
 *   entre ver el audio y apagar las luces.
 * - **La caja del comentario mientras está abierta.** Antes era solo el
 *   escenario, y `M` abría el redactor debajo del telón: el marcador quedaba
 *   puesto y se escribía a ciegas. Se ilumina sola, sin su columna, y se apaga
 *   al guardarla o cerrarla.
 *
 * Las luces NO se encienden al abrir un comentario: comentar con la sala a
 * oscuras es justamente el caso, porque es cuando se está mirando fino.
 *
 * La lista vive en un solo lugar, una regla de `cine.css`, y no repartida en
 * las hojas de cada cosa: lo que atraviesa el telón tiene que poder leerse de
 * un vistazo, y ahí mismo está escrito qué hace falta para sumar algo.
 *
 * **Se hace con un telón encima y subiendo lo encendido por arriba**, en vez
 * de bajarle la opacidad a cada cosa de los costados. Con opacidades sueltas,
 * el fondo de la app —que no es negro, es `--bg`— se queda igual de claro
 * entre medio de las columnas apagadas, y lo que se ve no es una sala a oscuras
 * sino una interfaz desvaída sobre gris. El telón es un solo nodo negro que
 * tapa todo y deja agujeros, que es exactamente lo que se quiere.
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
