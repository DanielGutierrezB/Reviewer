'use strict';
/**
 * El cabezal arrastrado con el dedo: normal abajo, cuadro a cuadro arriba, y
 * de uno al otro sin levantarlo.
 *
 * Lo que se cuida es que el cabezal no salte al cambiar de modo. Se probó en
 * el iPhone: entrar al fino ya andaba, y quedarse adentro aunque el dedo
 * bajara era lo que el editor pidió cambiar. Un salto al volver al normal
 * tiraría el cuadro que se acababa de elegir, que es justo lo que importa.
 */

module.exports = async function (t) {
    t.grupo('El cabezal con el dedo');

    const dedo = await import('../src/js/cabezal-dedo.js');
    const { FINO } = dedo;

    // Una clase de diez minutos en una pista de 700 px que empieza en x = 100:
    // cada píxel son 0,857 s, que es por qué hace falta el modo fino.
    const PISTA = { izquierda: 100, ancho: 700 };
    const DURA = 600;
    const FPS = 30;
    const absoluto = x => ((x - PISTA.izquierda) / PISTA.ancho) * DURA;
    const cuadro = s => Math.floor(s * FPS + 1e-6);

    /** Un dedo de mentira: aplica cada movimiento como lo hace `reproductor.js`. */
    function apoyar(x) {
        let t = absoluto(x);
        let estado = dedo.empezar(x, t);
        let fino = false;
        return {
            mover(x, subio) {
                const r = dedo.mover(estado, { x, subio, t, dura: DURA, fps: FPS, pista: PISTA });
                estado = r.estado;
                t = r.t;
                fino = r.fino;
                return { t, fino };
            },
            get t() { return t; },
            get fino() { return fino; }
        };
    }

    t.test('sin subir el dedo, el cabezal va donde está el dedo', () => {
        const d = apoyar(450);
        t.cerca(d.t, 300, 1e-9, 'apoyado en la mitad');
        t.cerca(d.mover(520, 0).t, absoluto(520), 1e-9);
        t.cerca(d.mover(130, 10).t, absoluto(130), 1e-9, 'subir menos que el umbral sigue siendo normal');
        t.eq(d.fino, false);
    });

    t.test('afuera de la pista va a los extremos, como con el mouse', () => {
        const d = apoyar(450);
        t.eq(d.mover(40, 0).t, 0);
        t.eq(d.mover(900, 0).t, DURA);
        t.cerca(d.mover(450, 0).t, 300, 1e-9, 'y al volver adentro, al dedo');
    });

    t.test('subir entra al fino sin mover el cabezal, y 12 px son un cuadro', () => {
        const d = apoyar(450);
        const antes = cuadro(d.t);
        const r = d.mover(470, FINO.entrar);
        t.eq(r.fino, true);
        t.eq(cuadro(r.t), antes, 'entrar no mueve, aunque el dedo se haya corrido de costado');
        t.eq(cuadro(d.mover(470 + FINO.porCuadro, 60).t), antes + 1);
        t.eq(cuadro(d.mover(470 + FINO.porCuadro * 5, 60).t), antes + 5);
        t.eq(cuadro(d.mover(470 - FINO.porCuadro * 3, 60).t), antes - 3, 'y para atrás');
    });

    t.test('bajar el dedo vuelve al normal, y el cabezal sigue en su cuadro', () => {
        const d = apoyar(450);
        d.mover(450, 50);
        d.mover(450 + FINO.porCuadro * 10, 50);
        const elegido = d.t;
        // Con el dedo 120 px más a la derecha: la posición absoluta queda a
        // más de cien segundos del cuadro elegido.
        const r = d.mover(450 + FINO.porCuadro * 10, 0);
        t.eq(r.fino, false, 'abajo es normal');
        t.eq(r.t, elegido, 'no salta al dedo ni a donde empezó el arrastre');
        t.ok(Math.abs(absoluto(450 + FINO.porCuadro * 10) - elegido) > 100, 'y saltar habría sido notorio');
    });

    t.test('de vuelta en el normal, retoma desde ahí con la escala de siempre', () => {
        const d = apoyar(450);
        d.mover(450, 50);
        d.mover(570, 50);
        d.mover(570, 0);
        const desde = d.t;
        t.cerca(d.mover(580, 0).t, desde + (10 / PISTA.ancho) * DURA, 1e-9, '10 px a la derecha');
        t.cerca(d.mover(560, 0).t, desde - (10 / PISTA.ancho) * DURA, 1e-9, 'y 20 a la izquierda');
    });

    t.test('ir y volver varias veces sin levantar el dedo no salta nunca', () => {
        const d = apoyar(300);
        let x = 300;
        let anterior = d.t;
        const pasos = [
            [0, 0], [0, 45], [24, 45], [0, 10], [30, 10], [0, 50], [-36, 50], [0, 5], [-15, 5], [0, 41]
        ];
        // Los pasos sin movimiento de costado son los cambios de modo: ahí el
        // cabezal tiene que quedarse en su cuadro.
        for (const [dx, subio] of pasos) {
            x += dx;
            const r = d.mover(x, subio);
            if (dx === 0) t.cerca(r.t, anterior, 1 / FPS, `cambiar de modo en x=${x} (subió ${subio}) no mueve el cabezal`);
            else t.ok(r.t !== anterior, `moverse ${dx} px en x=${x} sí lo mueve`);
            anterior = r.t;
        }
    });

    t.test('volver a subir retoma el fino desde el cuadro donde está', () => {
        const d = apoyar(450);
        d.mover(450, 50);
        d.mover(450 + FINO.porCuadro * 4, 50);
        d.mover(450 + FINO.porCuadro * 4, 0);
        d.mover(500, 0);
        const ahora = cuadro(d.t);
        const r = d.mover(500, 50);
        t.eq(r.fino, true);
        t.eq(cuadro(r.t), ahora, 'arranca en el cuadro del normal, no en el del fino de antes');
        t.eq(cuadro(d.mover(500 + FINO.porCuadro * 2, 50).t), ahora + 2);
    });

    t.test('la histeresis: entre 24 y 40 px se queda en el modo que estaba', () => {
        const d = apoyar(450);
        t.eq(d.mover(450, 30).fino, false, 'subiendo, 30 todavía es normal');
        t.eq(d.mover(450, FINO.entrar - 1).fino, false);
        t.eq(d.mover(450, FINO.entrar).fino, true, 'en 40 entra');
        t.eq(d.mover(450, 30).fino, true, 'bajando, 30 todavía es fino');
        t.eq(d.mover(450, FINO.salir).fino, true, 'y 24 también');
        t.eq(d.mover(450, FINO.salir - 1).fino, false, 'abajo de 24 sale');
        t.eq(d.mover(450, 30).fino, false, 'y para volver hay que llegar otra vez a 40');
    });

    t.test('un dedo que tiembla en el borde no alterna de modo', () => {
        const d = apoyar(450);
        d.mover(450, 42);
        const elegido = d.t;
        for (const subio of [38, 41, 36, 40, 35, 39, 33]) {
            const r = d.mover(450, subio);
            t.eq(r.fino, true, `con el dedo a ${subio} px`);
            t.eq(r.t, elegido);
        }
    });

    t.test('en el fino, pasarse de un extremo no deja píxeles muertos', () => {
        const d = apoyar(101);
        d.mover(101, 50);
        // Apoyado a 1 px del borde está en el cuadro 25: cuarenta para atrás
        // son quince de más.
        d.mover(101 - FINO.porCuadro * 40, 50);
        t.eq(cuadro(d.t), 0, 'se frena en el primer cuadro');
        t.eq(cuadro(d.mover(101 - FINO.porCuadro * 39, 50).t), 1, 'y un cuadro para la derecha ya mueve');
    });

    t.test('en el normal corrido, tocar un extremo corre el ancla', () => {
        const d = apoyar(450);
        d.mover(450, 50);
        d.mover(450 + FINO.porCuadro * 30, 50);
        d.mover(450 + FINO.porCuadro * 30, 0);
        // El cabezal quedó a la izquierda del dedo: bajando hacia la
        // izquierda llega al cero antes de que el dedo salga de la pista.
        t.eq(d.mover(PISTA.izquierda + 20, 0).t, 0);
        t.eq(d.mover(PISTA.izquierda + 10, 0).t, 0);
        t.cerca(d.mover(PISTA.izquierda + 15, 0).t, (5 / PISTA.ancho) * DURA, 1e-9, 'volviendo, se mueve en el acto');
    });

    t.test('sin duración ni pista no inventa un instante', () => {
        const r = dedo.mover(dedo.empezar(10, 0), { x: 50, subio: 0, t: 0, dura: 0, fps: FPS, pista: { izquierda: 0, ancho: 0 } });
        t.eq(r.t, 0);
        t.eq(r.fino, false);
    });
};
