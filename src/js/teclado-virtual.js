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
 * nada: escribe tres números y un atributo en `<html>` y el CSS acomoda.
 *
 *   - `--teclado`: cuánto tapa, desde abajo. Cero sin teclado.
 *   - `--visible` y `--visible-arriba`: el alto de lo que se ve y dónde
 *     empieza. Safari, además de no achicar, *corre* lo visible hacia abajo
 *     para mostrar el campo que recibió el foco, y la página queda con la
 *     cabecera fuera de la pantalla; con estos dos el CSS clava la ventana
 *     encima de lo visible.
 *   - `data-teclado`: está arriba.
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

export function wire() {
    const vv = window.visualViewport;
    if (!vv) return;
    const raiz = document.documentElement;

    const medir = () => {
        // Con la página acercada a mano lo visible también se achica, y eso
        // no es un teclado.
        const acercada = Math.abs(vv.scale - 1) > 0.01;
        const tapa = Math.round(window.innerHeight - vv.height - vv.offsetTop);
        const arriba = !acercada && tapa > MINIMO;
        raiz.style.setProperty('--teclado', `${arriba ? tapa : 0}px`);
        raiz.style.setProperty('--visible', `${Math.round(vv.height)}px`);
        raiz.style.setProperty('--visible-arriba', `${arriba ? Math.round(vv.offsetTop) : 0}px`);
        raiz.toggleAttribute('data-teclado', arriba);
    };
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    medir();
}
