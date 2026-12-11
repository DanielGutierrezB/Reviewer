'use strict';
/**
 * teclado-virtual.js — Cuánto tapa el teclado del sistema, en el iPad y el
 * celular.
 *
 * En el celular el redactor es una hoja pegada abajo (ver `tactil.css`), y el
 * error clásico de iOS es justo ese: el campo queda debajo del teclado. Safari
 * no achica la página cuando el teclado sube —lo que se achica es el
 * *viewport visual*, el pedazo que se ve—, así que un `bottom: 0` sigue
 * pegado al borde de abajo de una página que ahora está detrás del teclado.
 *
 * **Ni `vh` ni `dvh` lo resuelven.** `dvh` sigue a las barras de Safari que
 * aparecen y desaparecen, no al teclado: con el teclado arriba vale lo mismo
 * que sin él. Lo único que dice cuánto se ve de verdad es `visualViewport`, y
 * eso es lo que se mide acá. Como `foco.js` y `cine.js`, este módulo no decide
 * dónde va nada: escribe tres números y un atributo en `<html>` y el CSS
 * acomoda.
 *
 *   - `--teclado`: cuánto tapa, desde abajo. Cero sin teclado.
 *   - `--visible` y `--visible-arriba`: el alto de lo que se ve y dónde
 *     empieza. Safari, además de no achicar, *corre* lo visible hacia abajo
 *     para mostrar el campo que recibió el foco, y la página queda con la
 *     cabecera fuera de la pantalla; con estos dos el CSS clava la ventana
 *     encima de lo visible.
 *   - `data-teclado`: está arriba.
 *
 * Y hace las dos cosas que iOS no hace solo y sin las cuales el teclado es una
 * trampa: devolver la página a su lugar cuando baja, y bajarlo cuando se toca
 * afuera del campo.
 *
 * Con un Chrome de Android que achica la página (`interactive-widget` en el
 * `<meta viewport>`) la cuenta da cero sola, y en la Mac también: ahí no hay
 * teclado que mida nada.
 */

/**
 * Menos que esto no es un teclado. La barra de abajo de Safari aparece y se
 * esconde y cambia la cuenta unos 50 px; un teclado tapa más de 250.
 */
const MINIMO = 120;

/** Lo que se puede tocar sin que el teclado baje: es parte de estar escribiendo. */
const ESCRIBIENDO = '.redactor, .menu-arroba, .modal, input, textarea, select, [contenteditable]';

function editable(nodo) {
    return Boolean(nodo && (nodo.isContentEditable || nodo.matches('input, textarea, select')));
}

/**
 * Lo que se escribe en `<html>`, a partir del alto de la página y de lo que
 * dice `visualViewport`: su alto, cuánto lo corrió iOS hacia abajo y el
 * acercamiento.
 */
export function cuenta({ pagina, visible, corrido, escala }) {
    // Con la página acercada a mano lo visible también se achica, y eso no
    // es un teclado.
    const acercada = Math.abs(escala - 1) > 0.01;
    // Si hay teclado se decide por cuánto se achicó lo visible, no por cuánto
    // queda tapado: cuando el campo está abajo de todo, iOS corre lo visible
    // hasta el fondo de la página y lo tapado da cero con el teclado arriba,
    // y la página quedaba suelta debajo de él.
    const arriba = !acercada && pagina - visible > MINIMO;
    return {
        arriba,
        teclado: arriba ? Math.max(0, Math.round(pagina - visible - corrido)) : 0,
        visible: Math.round(visible),
        visibleArriba: arriba ? Math.round(corrido) : 0
    };
}

export function wire() {
    const vv = window.visualViewport;
    if (!vv) return;
    const raiz = document.documentElement;
    let estaba = false;

    const medir = () => {
        const { arriba, teclado, visible, visibleArriba } = cuenta({
            pagina: window.innerHeight, visible: vv.height, corrido: vv.offsetTop, escala: vv.scale
        });
        raiz.style.setProperty('--teclado', `${teclado}px`);
        raiz.style.setProperty('--visible', `${visible}px`);
        raiz.style.setProperty('--visible-arriba', `${visibleArriba}px`);
        raiz.toggleAttribute('data-teclado', arriba);
        // Para mostrar el campo iOS también puede desplazar el documento, que
        // acá no se desplaza nunca: tiene `overflow: hidden` y nadie lo puede
        // volver con el dedo. Al bajar el teclado lo deja donde lo dejó, con
        // la cabecera afuera y un hueco abajo.
        if (estaba && !arriba && (window.scrollX || window.scrollY)) window.scrollTo(0, 0);
        estaba = arriba;
    };
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    medir();

    // En iOS tocar afuera de un campo no le saca el foco, y el ✓ de la barra
    // del teclado es la única salida, chica y arriba del teclado. Se escucha
    // al apoyar el dedo y no se traga nada: el toque sigue y hace lo suyo.
    window.addEventListener('pointerdown', ev => {
        if (ev.pointerType !== 'touch' || !raiz.hasAttribute('data-teclado')) return;
        const campo = document.activeElement;
        if (!editable(campo)) return;
        const zona = campo.closest('.redactor, .modal') || campo;
        if (zona.contains(ev.target) || ev.target.closest(ESCRIBIENDO)) return;
        campo.blur();
    }, { capture: true, passive: true });
}
