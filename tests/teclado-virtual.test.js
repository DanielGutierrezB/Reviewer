'use strict';
/**
 * Cuándo hay teclado y cuánto tapa.
 *
 * Se prueba porque en el iPhone no hay cómo mirarlo desde la Mac, y porque el
 * caso que fallaba no se ve leyendo: con el campo abajo de todo, iOS corre lo
 * visible hasta el fondo de la página, y lo que queda tapado da cero con el
 * teclado arriba. Los números son los de un iPhone parado: 664 px de página
 * con las barras de Safari, 390 a la vista con el teclado.
 */

module.exports = async function (t) {
    t.grupo('Teclado virtual');

    const { cuenta } = await import('../src/js/teclado-virtual.js');

    t.test('sin teclado no hay nada que acomodar', () => {
        const c = cuenta({ pagina: 664, visible: 664, corrido: 0, escala: 1 });
        t.eq(c.arriba, false, 'no está arriba');
        t.eq(c.teclado, 0, 'no tapa');
        t.eq(c.visibleArriba, 0, 'lo visible empieza arriba');
    });

    t.test('con el teclado arriba y lo visible corrido, tapa lo que queda debajo', () => {
        const c = cuenta({ pagina: 664, visible: 390, corrido: 120, escala: 1 });
        t.eq(c.arriba, true, 'está arriba');
        t.eq(c.teclado, 154, 'tapa la página menos lo visible y lo corrido');
        t.eq(c.visible, 390, 'el alto de lo visible');
        t.eq(c.visibleArriba, 120, 'lo visible empieza donde lo corrió iOS');
    });

    t.test('con lo visible corrido hasta el fondo, el teclado sigue arriba', () => {
        const c = cuenta({ pagina: 664, visible: 390, corrido: 274, escala: 1 });
        t.eq(c.arriba, true, 'está arriba aunque no tape nada de la página');
        t.eq(c.teclado, 0, 'lo que tapa es cero');
        t.eq(c.visibleArriba, 274, 'y la ventana se clava en lo que se ve');
    });

    t.test('la barra de Safari que aparece no es un teclado', () => {
        t.eq(cuenta({ pagina: 714, visible: 664, corrido: 0, escala: 1 }).arriba, false, '50 px no alcanzan');
    });

    t.test('la página acercada con dos dedos no es un teclado', () => {
        t.eq(cuenta({ pagina: 664, visible: 332, corrido: 100, escala: 2 }).arriba, false, 'acercada al doble');
    });

    t.test('un corrimiento de más no da un tapado negativo', () => {
        t.eq(cuenta({ pagina: 664, visible: 390, corrido: 300, escala: 1 }).teclado, 0, 'se queda en cero');
    });
};
