'use strict';
/**
 * cabezal-dedo.js — Arrastrar el cabezal con el dedo, con el cuadro a cuadro
 * del reproductor de iOS.
 *
 * Es aparte de `reproductor.js` y sin DOM porque lo delicado no es pintar sino
 * la cuenta: qué instante corresponde a cada movimiento cuando el modo cambia
 * a mitad del arrastre. Así se prueba moviendo un dedo de mentira.
 *
 * El modo depende de la altura del dedo EN CADA MOMENTO: arriba del umbral es
 * fino, abajo es normal, y se va y se vuelve sin levantarlo. Lo que no puede
 * pasar es que el cabezal salte al cambiar: el cuadro que se acaba de elegir
 * con cuidado es justamente lo que importa, y por eso cada cambio de modo
 * ancla el modo nuevo en el instante donde quedó el anterior y en el lugar
 * donde está el dedo.
 */

import * as fmt from './formato.js';

/**
 * Cuánto hay que subir el dedo desde la pista, y cuántos píxeles de costado
 * son un cuadro en modo fino.
 *
 * Arrastrando normal, un iPad parado reparte una clase de diez minutos en
 * 700 px y cada píxel son veinte cuadros: con el dedo, que tiembla más que
 * eso, no hay manera de caer en el corte. Subiendo, el dedo deja de ser una
 * posición en la línea y pasa a ser un dial: 12 px de costado son un cuadro,
 * que a 30 fps es un segundo cada 360 px —lo bastante lento para elegir el
 * cuadro y lo bastante rápido para recorrer un corte entero sin levantar el
 * dedo—.
 *
 * 40 px arriba es más de lo que el dedo se corre sin querer mientras arrastra
 * de costado, y menos de lo que hay entre la línea y el video en cualquier
 * pantalla, así que el gesto nunca se va a tocar la imagen.
 *
 * Para salir hay que bajar a 24, no a 40: un umbral solo deja al dedo que
 * tiembla justo en el borde alternando de modo, y cada vuelta al normal
 * movería el cabezal con la escala gruesa. Los 16 px de banda son más que el
 * temblor de un dedo quieto y menos que el gesto deliberado de bajarlo.
 */
export const FINO = { entrar: 40, salir: 24, porCuadro: 12 };

const entre = (x, min, max) => Math.min(max, Math.max(min, x));

/**
 * El arrastre recién empezado: el dedo en `x` y el cabezal en `t`, que es
 * donde el dedo cayó sobre la pista.
 */
export function empezar(x, t) {
    return { fino: null, ancla: { x, t } };
}

/**
 * El modo normal, desde un ancla: cuánto se movió el dedo, a la escala de la
 * pista.
 *
 * Al empezar el ancla es el dedo sobre su propio instante, y esto da la
 * posición absoluta de siempre. Después de un rato en modo fino ya no: el
 * dedo recorrió centímetros para mover unos cuadros, el cabezal quedó lejos de
 * él, y volver a la posición absoluta lo haría saltar hasta el dedo. Así que
 * se retoma desde donde quedó, con la escala del arrastre normal: el mismo
 * gesto mueve lo mismo que antes de subir.
 *
 * El precio es que uno de los dos extremos puede quedar más allá de donde
 * llega el dedo. Cuando el cabezal toca un extremo, el ancla se corre ahí:
 * el dedo que vuelve lo mueve en el acto, sin desandar píxeles en el vacío, y
 * de paso el cabezal y el dedo se acercan.
 */
function normal(ancla, x, pista, dura) {
    if (!(pista.ancho > 0) || !(dura > 0)) return { t: ancla.t, ancla };
    const izquierda = pista.izquierda;
    const derecha = pista.izquierda + pista.ancho;
    const dedo = entre(x, izquierda, derecha);
    const crudo = ancla.t + ((dedo - entre(ancla.x, izquierda, derecha)) / pista.ancho) * dura;
    const t = entre(crudo, 0, dura);
    return { t, ancla: t === crudo ? ancla : { x: dedo, t } };
}

/**
 * Un movimiento del dedo.
 *
 * @param {object} estado el de `empezar` o el que devolvió el movimiento anterior
 * @param {object} m
 * @param {number} m.x dónde está el dedo, de costado
 * @param {number} m.subio cuántos píxeles arriba de la pista
 * @param {number} m.t dónde está el cabezal ahora
 * @param {number} m.dura cuánto dura lo abierto
 * @param {number} m.fps
 * @param {{izquierda:number, ancho:number}} m.pista
 * @returns {{estado: object, t: number, fino: boolean}} adónde llevar el cabezal
 */
export function mover(estado, { x, subio, t, dura, fps, pista }) {
    const quiereFino = estado.fino ? subio >= FINO.salir : subio >= FINO.entrar;

    if (quiereFino) {
        let fino = estado.fino || { x, cuadro: fmt.cuadroDe(t, fps) };
        const ultimo = Math.max(0, fmt.cuadroDe(dura, fps) - 1);
        const pedido = fino.cuadro + Math.round((x - fino.x) / FINO.porCuadro);
        const cuadro = entre(pedido, 0, ultimo);
        // Pasado de un extremo se reancla ahí: si no, el dedo que se fue de
        // largo tendría que desandar esos píxeles en el vacío antes de que el
        // cabezal volviera a moverse.
        if (cuadro !== pedido) fino = { x, cuadro };
        return { estado: { fino, ancla: null }, t: fmt.segundosDe(cuadro, fps), fino: true };
    }

    const n = normal(estado.ancla || { x, t }, x, pista, dura);
    return { estado: { fino: null, ancla: n.ancla }, t: n.t, fino: false };
}
