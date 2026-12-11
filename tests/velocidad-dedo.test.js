'use strict';
/**
 * Mantener el lado derecho para acelerar, y bajar el dedo para elegir cuánto.
 *
 * Lo que se cuida es la regla de soltar: quieto y soltar vuelve a lo de antes
 * —es temporal, como en TikTok—, y con el menú abierto lo marcado se queda.
 * Si eso se rompe, el editor suelta el dedo creyendo que fijó 1.5× y el video
 * vuelve a 1×, o al revés: se queda acelerado sin haberlo pedido.
 */

module.exports = async function (t) {
    t.grupo('La velocidad con el dedo');

    const vd = await import('../src/js/velocidad-dedo.js');
    const { MENU, MANTENER, RAPIDO } = vd;

    const ESCALONES = [1.25, 1.5, 1.75, 2];
    const ANTES = { velocidad: 1, puesta: 'suelta' };

    /** Un dedo de mentira que se mantuvo en `y` sobre una pantalla que termina en `piso`. */
    function mantener(y = 200, piso = 800, antes = ANTES) {
        let estado = vd.empezar({ y, piso, escalones: ESCALONES, antes });
        return {
            a(y) {
                estado = vd.mover(estado, y);
                return vd.velocidadDe(estado);
            },
            soltar: () => vd.soltar(estado),
            get estado() { return estado; }
        };
    }

    t.test('el lado derecho es el último tercio del escenario', () => {
        const caja = { left: 100, width: 900 };
        t.eq(vd.enElLado(699, caja), false, 'antes del tercio');
        t.eq(vd.enElLado(700, caja), true, 'en el borde del tercio');
        t.eq(vd.enElLado(1000, caja), true, 'en el borde de la pantalla');
        t.eq(vd.enElLado(1001, caja), false, 'afuera del escenario');
        t.eq(vd.enElLado(500, { left: 0, width: 0 }), false, 'un escenario sin medir no tiene lado');
    });

    t.test('mantener empieza en 1.25× y sin menú', () => {
        const d = mantener();
        t.eq(vd.velocidadDe(d.estado), 1.25);
        t.eq(d.estado.abierto, false);
        t.eq(RAPIDO.desde, ESCALONES[0]);
        t.eq(RAPIDO.hasta, ESCALONES[ESCALONES.length - 1]);
    });

    t.test('mantener quieto y soltar vuelve a lo de antes', () => {
        const d = mantener();
        d.a(204);
        d.a(196);
        t.deep(d.soltar(), ANTES, 'el temblor del pulgar no abre el menú');
    });

    t.test('volver a lo de antes respeta si estaba fija', () => {
        const antes = { velocidad: 1.75, puesta: 'fija' };
        const d = mantener(200, 800, antes);
        t.deep(d.soltar(), antes);
    });

    t.test('subir el dedo no abre el menú ni baja de 1.25×', () => {
        const d = mantener();
        t.eq(d.a(120), 1.25);
        t.eq(d.estado.abierto, false);
        t.deep(d.soltar(), ANTES);
    });

    t.test('bajar abre el menú con 1.25× marcada', () => {
        const d = mantener();
        t.eq(d.a(200 + MENU.abrir), 1.25);
        t.eq(d.estado.abierto, true);
        t.deep(d.soltar(), { velocidad: 1.25, puesta: 'fija' });
    });

    t.test('cada escalón más abajo es más rápido, hasta 2×', () => {
        const d = mantener();
        const paso = d.estado.paso;
        t.eq(paso, MENU.paso, 'con lugar de sobra, cada escalón mide un dedo');
        t.eq(d.a(200 + paso), 1.5);
        t.eq(d.a(200 + 2 * paso), 1.75);
        t.eq(d.a(200 + 3 * paso), 2);
        t.eq(d.a(200 + 9 * paso), 2, 'más abajo del último sigue en 2×');
    });

    t.test('soltar en cada escalón lo deja fijo', () => {
        for (let i = 0; i < ESCALONES.length; i++) {
            const d = mantener();
            d.a(200 + MENU.abrir);
            d.a(200 + i * d.estado.paso);
            t.deep(d.soltar(), { velocidad: ESCALONES[i], puesta: 'fija' }, `escalón ${i}`);
        }
    });

    t.test('bajar y volver al punto de partida deja fija 1.25×', () => {
        const d = mantener();
        d.a(200 + 2 * d.estado.paso);
        t.eq(d.a(200), 1.25);
        t.eq(d.estado.abierto, true, 'el menú no se cierra al volver');
        t.deep(d.soltar(), { velocidad: 1.25, puesta: 'fija' });
    });

    t.test('el dedo que tiembla en el borde entre dos escalones no tironea', () => {
        const d = mantener();
        const paso = d.estado.paso;
        const borde = 200 + paso / 2;
        d.a(200 + MENU.abrir);
        t.eq(d.a(borde + MENU.banda - 1), 1.25, 'pasarse menos que la banda no cambia');
        t.eq(d.a(borde + MENU.banda + 1), 1.5, 'pasarse más, sí');
        t.eq(d.a(borde - MENU.banda + 1), 1.5, 'y volver un poco no lo devuelve');
        t.eq(d.a(borde - MENU.banda - 1), 1.25, 'volver de verdad, sí');
    });

    t.test('cerca del borde de abajo los escalones se achican para caber', () => {
        const d = mantener(700, 800);
        const lugar = 800 - MENU.margen - 700;
        t.cerca(d.estado.paso, lugar / 3, 1e-9);
        t.eq(d.a(700 + 3 * d.estado.paso), 2, 'el último entra antes del piso');
        t.ok(700 + 3 * d.estado.paso <= 800 - MENU.margen);
        const pegado = mantener(790, 800);
        t.eq(pegado.estado.paso, MENU.minimo, 'pero no más chicos que lo que un dedo distingue');
    });

    t.test('las filas del menú van a la altura en que el dedo las elige', () => {
        const d = mantener();
        d.a(200 + d.estado.paso);
        const filas = vd.filas(d.estado);
        t.deep(filas.map(f => f.v), ESCALONES);
        t.deep(filas.map(f => f.y), [200, 244, 288, 332]);
        t.deep(filas.filter(f => f.marcada).map(f => f.v), [1.5]);
    });

    t.test('mover no toca el estado de antes', () => {
        const d = mantener();
        const antes = d.estado;
        d.a(300);
        t.eq(antes.abierto, false);
        t.eq(antes.indice, 0);
    });

    t.test('mantener espera más que un toque', async () => {
        const { TOQUE } = await import('../src/js/trazo.js');
        t.ok(MANTENER.espera > TOQUE.breve, 'un toque lento no llega a acelerar');
        t.ok(MENU.abrir > TOQUE.quieto, 'lo que el dedo se corre sin querer no abre el menú');
    });
};
