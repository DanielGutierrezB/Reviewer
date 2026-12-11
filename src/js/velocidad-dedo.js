'use strict';
/**
 * velocidad-dedo.js — Mantener apretado el lado derecho para ir más rápido,
 * como en TikTok, y bajar el dedo para elegir cuánto.
 *
 * Es aparte de `encuadre.js` y sin DOM por lo mismo que `cabezal-dedo.js`: lo
 * delicado es la cuenta —de la altura del dedo al escalón, y si al soltar la
 * velocidad se va o se queda—, y así se prueba moviendo un dedo de mentira.
 * El gesto en sí, cuándo empieza y con qué otros convive, es de `encuadre.js`.
 *
 * **La regla de soltar es una sola: si el menú está a la vista, lo marcado se
 * queda; si no, vuelve lo de antes.** El menú aparece recién cuando el dedo
 * baja, así que mantener quieto y soltar es pasar un rato a 1.25× y volver,
 * como en TikTok; bajar a un escalón y soltar lo deja fijo. Bajar y volver a
 * subir hasta donde se empezó deja fija 1.25×, y no la de antes, porque el
 * menú sigue abierto y la marca está en 1.25×: soltar ahí y que vuelva otra
 * cosa sería que el menú mienta, y que el mismo dedo en el mismo lugar haga
 * dos cosas según el camino que hizo antes. Para deshacerlo está la pastilla
 * de la velocidad fija, que vuelve a 1× con un toque.
 */

/**
 * Cuánto hay que mantener el dedo quieto, y dónde.
 *
 * 450 ms es más que `TOQUE.breve` (300), así que nada de lo que dura un toque
 * —ni el segundo de un doble toque— llega a acelerar, y es menos que los 500 de
 * iOS para mantener, que es el ritmo que la mano ya trae. Entre los 300 y los
 * 450 el dedo apoyado no es nada: ni toque ni gesto.
 *
 * El lado derecho es el último tercio del escenario y no del video: con un
 * vertical en el iPad acostado la imagen es una franja en el medio, y el pulgar
 * que sostiene el aparato está sobre el negro del costado. Un tercio y no la
 * mitad porque el medio es donde se mira, y un dedo que se queda quieto ahí
 * mientras se señala algo no está pidiendo ir más rápido.
 */
export const MANTENER = { espera: 450, desde: 2 / 3 };

/**
 * Hasta dónde llega el gesto: de 1.25× a 2×, que es lo que pidió el editor.
 * Los escalones del medio no se escriben acá: los da la escalera de
 * `reproductor.js`, que es la misma de J y L.
 */
export const RAPIDO = { desde: 1.25, hasta: 2 };

/**
 * Las medidas del menú, en píxeles de pantalla.
 *
 * `abrir` es cuánto hay que bajar para que aparezca: un poco más que los 10 px
 * que el dedo se corre sin querer (`TOQUE.quieto`), para que el pulgar que se
 * acomoda mientras mantiene no lo abra y fije una velocidad que no se eligió.
 *
 * `paso` es el alto de cada escalón, 44 —lo que un dedo acierta sin mirar—, y
 * se achica hasta `minimo` cuando el dedo empezó cerca del borde de abajo y no
 * hay lugar para los cuatro: un iPhone acostado tiene 390 px de alto, y el
 * pulgar suele estar en la mitad de abajo.
 *
 * `banda` es cuánto hay que pasarse de la mitad entre dos escalones para
 * cambiar: con un borde seco, el dedo que tiembla justo ahí alterna entre los
 * dos y la velocidad tironea.
 */
export const MENU = { abrir: 14, paso: 44, minimo: 26, margen: 12, banda: 6 };

const entre = (x, min, max) => Math.min(max, Math.max(min, x));

/** Si el dedo cayó en el lado derecho de `caja` —el escenario, en pantalla—. */
export function enElLado(x, caja) {
    return caja.width > 0 && x >= caja.left + caja.width * MANTENER.desde && x <= caja.left + caja.width;
}

/**
 * El gesto recién confirmado: el dedo se mantuvo quieto en `y`.
 *
 * @param {object} p
 * @param {number} p.y dónde está el dedo
 * @param {number} p.piso hasta dónde puede bajar: el borde de abajo de la pantalla
 * @param {number[]} p.escalones las velocidades, de la primera a la última
 * @param {{velocidad:number, puesta:string}} p.antes la que había, para volver
 */
export function empezar({ y, piso, escalones, antes }) {
    const lugar = piso - MENU.margen - y;
    const paso = entre(lugar / Math.max(1, escalones.length - 1), MENU.minimo, MENU.paso);
    return { y0: y, paso, escalones: [...escalones], antes: { ...antes }, indice: 0, abierto: false };
}

/** Un movimiento del dedo. Devuelve el estado nuevo; el de antes no se toca. */
export function mover(estado, y) {
    const bajo = y - estado.y0;
    if (!estado.abierto && bajo < MENU.abrir) return estado;
    const ultimo = estado.escalones.length - 1;
    const crudo = bajo / estado.paso;
    const margen = 0.5 + MENU.banda / estado.paso;
    let indice = estado.indice;
    if (Math.abs(crudo - indice) > margen) indice = entre(Math.round(crudo), 0, ultimo);
    return { ...estado, abierto: true, indice };
}

/** A qué velocidad va mientras el dedo sigue apoyado. */
export function velocidadDe(estado) {
    return estado.escalones[estado.indice];
}

/** Dónde va el centro de cada escalón del menú: el marcado, a la altura del dedo. */
export function filas(estado) {
    return estado.escalones.map((v, i) => ({ v, y: estado.y0 + i * estado.paso, marcada: i === estado.indice }));
}

/**
 * El dedo se levantó: con el menú abierto queda fija la marcada, y si no vuelve
 * la de antes, fija o no como estaba.
 *
 * @returns {{velocidad:number, puesta:string}}
 */
export function soltar(estado) {
    if (estado.abierto) return { velocidad: velocidadDe(estado), puesta: 'fija' };
    return { ...estado.antes };
}
