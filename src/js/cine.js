'use strict';
/**
 * cine.js — La clase a pantalla completa, con los controles que aparecen solos.
 *
 * Es la pantalla completa del sistema —la ventana toma el monitor entero y la
 * barra de macOS se va—, no una vista que esconde columnas dentro de la misma
 * ventana. La diferencia importa: lo que se gana no son los 600 px de las dos
 * columnas sino también los de la barra de arriba y los del marco, y en un
 * monitor de 27" eso es la diferencia entre mirar un render y mirarlo como lo
 * va a ver el alumno.
 *
 * **El estado no lo lleva este módulo: lo lleva la ventana.** A pantalla
 * completa se entra y se sale por el botón verde, por `⌃⌘F`, por el gesto de
 * tres dedos y por Mission Control, y ninguno de esos pasa por acá. Por eso
 * `alternar` solo se lo pide al proceso principal y todo lo que se pinta cuelga
 * de `ventana-llena-cambia`, que llega siempre. Un módulo que se guardara su
 * propio `activo` quedaría diciendo «no» con la ventana llena en cuanto el
 * editor usara el botón verde, y la interfaz se dibujaría con las columnas
 * puestas encima de una pantalla completa.
 *
 * ## Los controles aparecen por lo que se está haciendo
 *
 * Esa fue la pedida, y conviene ser literal con ella: a pantalla completa no
 * hay una barra que se esconde con un temporizador y ya está. Hay tres grupos y
 * cada uno tiene su motivo para estar:
 *
 * - **Mover el mouse** trae el transporte, la línea de tiempo y la cabecera con
 *   el título, por dos segundos y medio. Es el «¿dónde estoy?» de siempre.
 * - **Dibujar** —tener un lápiz tomado o estar en medio de un trazo— deja la
 *   paleta puesta mientras dure. Una paleta que se desvanece a los dos segundos
 *   obligaría a mover el mouse para cambiar de color, y mover el mouse adentro
 *   del cuadro es dibujar.
 * - **Redactar** deja la caja del comentario puesta hasta que se guarde o se
 *   cierre. Por lo mismo: nadie escribe tres renglones en dos segundos y medio.
 *
 * Cuando no hay nada de eso, no queda nada en pantalla —ni el cursor, que
 * también se esconde— y el cuadro es lo único que se ve.
 *
 * **Lo que NO cambia al entrar es ninguna preferencia.** Las columnas se
 * esconden por CSS, no plegando `paneles`, así que al salir vuelve exactamente
 * la postura que había: el que revisaba con los comentarios cerrados los
 * encuentra cerrados, y el que los tenía abiertos, abiertos. Entrar y salir de
 * pantalla completa no puede ser una manera de perder la configuración.
 */

import { $ } from './chrome.js';

/** Lo que este módulo le pregunta al resto. Lo pone `app.js`. */
export const al = {
    dibujando: () => false,
    redactando: () => false,
    cambio: () => {}
};

/** Cuánto queda a la vista después de mover el mouse, en milisegundos. */
const DESPIERTO = 2500;

let lleno = false;
let reloj = null;
let despierto = false;

export function activo() {
    return lleno;
}

/**
 * Qué grupos tienen que estar a la vista ahora mismo.
 *
 * Se recalcula entero en cada cambio en vez de ir prendiendo y apagando clases
 * desde cada sitio: los motivos se superponen —se puede estar dibujando y
 * redactando a la vez— y con dos lugares que apagan, el que termina último deja
 * la paleta escondida mientras todavía hay un lápiz tomado.
 */
function pintar() {
    const dibujando = Boolean(al.dibujando());
    const redactando = Boolean(al.redactando());
    const barra = despierto || redactando;

    document.body.classList.toggle('muestra-barra', lleno && barra);
    document.body.classList.toggle('muestra-dibujo', lleno && (dibujando || despierto));
    // El cursor se va con todo lo demás, pero solo si no hay nada tomado: un
    // cursor invisible con el lápiz activo es dibujar a ciegas.
    document.body.classList.toggle('sin-cursor', lleno && !barra && !dibujando);
}

/**
 * «Acá hay alguien»: trae los controles y arranca la cuenta para esconderlos.
 *
 * La llaman el movimiento del mouse y las teclas que mueven el cabezal. Es
 * barata a propósito —comparar un booleano y reiniciar un `setTimeout`— porque
 * el `pointermove` la llama sesenta veces por segundo.
 */
export function despertar() {
    if (!lleno) return;
    clearTimeout(reloj);
    reloj = setTimeout(() => { despierto = false; pintar(); }, DESPIERTO);
    if (despierto) return;
    despierto = true;
    pintar();
}

/** Vuelve a mirar los motivos sin tocar el temporizador. */
export function refrescar() {
    pintar();
}

export async function alternar() {
    await window.rv.ventanaLlena();
}

export async function salir() {
    if (!lleno) return false;
    await window.rv.ventanaLlena(false);
    return true;
}

export function wire() {
    window.rv.alCambiarVentanaLlena(({ lleno: ahora }) => {
        lleno = Boolean(ahora);
        document.body.classList.toggle('es-cine', lleno);
        clearTimeout(reloj);
        despierto = false;
        // Al entrar se despierta una vez: la primera pantalla tiene que mostrar
        // dónde están los controles antes de esconderlos, o el que entra por
        // primera vez se queda con un video y ninguna pista.
        if (lleno) despertar(); else pintar();
        // El redactor se dibuja en un sitio distinto según haya columna o no, y
        // a pantalla completa no la hay: `app.js` lo reubica.
        al.cambio();
    });

    // El movimiento se escucha en la ventana y no en el escenario: el mouse
    // puede entrar desde cualquier borde de la pantalla, y lo que se quiere es
    // «se movió», no «se movió encima del video».
    window.addEventListener('pointermove', despertar, { passive: true });
    window.addEventListener('pointerdown', despertar, { passive: true });
    $('#escenario').addEventListener('wheel', despertar, { passive: true });
}
