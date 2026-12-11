'use strict';
/**
 * Cómo nace un trazo.
 *
 * Esto se prueba porque es el único código de dibujo que corre en las DOS
 * pizarras —la de la Mac y la del iPad— y porque lo que fija son reglas que no
 * se ven leyendo: que una forma guarde dos puntos y no el camino, y cuál es el
 * largo abajo del cual una caja era un clic. Si alguien las cambia de un lado,
 * acá se entera de qué se rompe del otro.
 */

const path = require('path');

const RUTA = path.join(__dirname, '..', 'src', 'js', 'trazo.js');

/** Un evento de puntero como el que manda Chromium, con lo justo. */
function puntero(x, y, presion) {
    return { clientX: x, clientY: y, pressure: presion == null ? 0.5 : presion };
}

const CAJA = { left: 100, top: 50, width: 400, height: 200 };

module.exports = async function (t) {
    t.grupo('Trazo');

    const trazo = await import(RUTA);

    t.test('un punto se guarda en fracción de la caja, no en píxeles', () => {
        const p = trazo.puntoEn(CAJA, puntero(300, 150));
        t.eq(p.x, 0.5, 'la mitad del ancho');
        t.eq(p.y, 0.5, 'la mitad del alto');
    });

    t.test('un punto afuera de la caja se pega al borde', () => {
        // Pasa de verdad: con captura de puntero el lápiz sigue mandando
        // posiciones después de salirse del canvas, y sin recortar, el trazo
        // se iría a dibujar afuera del cuadro que se le manda a Claude.
        const p = trazo.puntoEn(CAJA, puntero(900, -40));
        t.eq(p.x, 1);
        t.eq(p.y, 0);
    });

    t.test('la presión 0 se lee como 0.5 y no como «apoyó sin fuerza»', () => {
        t.eq(trazo.puntoEn(CAJA, puntero(300, 150, 0)).p, 0.5);
        t.eq(trazo.puntoEn(CAJA, puntero(300, 150, 0.9)).p, 0.9);
    });

    t.test('una forma guarda dos puntos y no el camino', () => {
        const t1 = { lapiz: 'caja', puntos: [trazo.puntoEn(CAJA, puntero(100, 50))] };
        trazo.estirar(t1, CAJA, puntero(300, 150));
        trazo.estirar(t1, CAJA, puntero(500, 250));
        t.eq(t1.puntos.length, 2, 'la esquina de arranque y la de ahora');
        t.deep(t1.puntos[1], { x: 1, y: 1, p: 0.5 }, 'el segundo punto se reemplaza');
    });

    t.test('a mano alzada los puntos se acumulan', () => {
        const t1 = { lapiz: 'libre', puntos: [trazo.puntoEn(CAJA, puntero(100, 50))] };
        trazo.estirar(t1, CAJA, puntero(300, 150));
        trazo.estirar(t1, CAJA, puntero(500, 250));
        t.eq(t1.puntos.length, 3);
    });

    t.test('a mano alzada los puntos pegados al anterior se tiran', () => {
        const t1 = { lapiz: 'libre', puntos: [trazo.puntoEn(CAJA, puntero(300, 150))] };
        // Un píxel sobre 400 de ancho es 0.0025: menos que el mínimo.
        trazo.estirar(t1, CAJA, puntero(301, 150));
        t.eq(t1.puntos.length, 1, 'no agregó nada');
        trazo.estirar(t1, CAJA, puntero(320, 150));
        t.eq(t1.puntos.length, 2, 'cinco píxeles sí');
    });

    t.test('un clic suelto no es un trazo', () => {
        t.eq(trazo.sirve({ lapiz: 'libre', puntos: [{ x: 0.5, y: 0.5 }] }), false);
        t.eq(trazo.sirve(null), false);
    });

    t.test('una forma de la nada tampoco, un trazo libre corto sí', () => {
        const casi = [{ x: 0.5, y: 0.5 }, { x: 0.502, y: 0.5 }];
        t.eq(trazo.sirve({ lapiz: 'flecha', puntos: casi }), false, 'la flecha del clic');
        t.eq(trazo.sirve({ lapiz: 'libre', puntos: casi }), true, 'un punto a propósito');
        t.eq(trazo.sirve({ lapiz: 'flecha', puntos: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }] }), true);
    });

    t.test('fuera del modo dibujo el dedo no dibuja; el lápiz y el mouse sí', () => {
        const palma = trazo.rechazoDePalma();
        t.eq(palma.dibuja({ pointerType: 'touch' }), false, 'el dedo es de mirar');
        t.eq(palma.dibuja({ pointerType: 'pen' }), true, 'el lápiz dibuja siempre');
        t.eq(palma.dibuja({ pointerType: 'mouse' }), true, 'el mouse de la Mac, como siempre');
    });

    t.test('el modo dibujo se pregunta en cada apoyo', () => {
        // Se prende y se apaga con la pizarra abierta: una respuesta tomada al
        // crear el portero dejaría el interruptor sin efecto hasta recargar.
        let modo = false;
        const palma = trazo.rechazoDePalma({ dedoDibuja: () => modo });
        t.eq(palma.dibuja({ pointerType: 'touch' }), false);
        modo = true;
        t.eq(palma.dibuja({ pointerType: 'touch' }), true, 'prendido, el dedo dibuja');
        t.eq(palma.dibuja({ pointerType: 'pen' }), true, 'y el lápiz igual');
        t.eq(palma.dibuja({ pointerType: 'touch' }), true, 'haber visto un lápiz no apaga el modo');
    });

    t.test('con el modo prendido, la palma al lado del lápiz no dibuja', () => {
        const ventana = new EventTarget();
        const palma = trazo.rechazoDePalma({ dedoDibuja: () => true });
        palma.escuchar(ventana);
        ventana.dispatchEvent(evento('pointerdown', 'pen', 2));
        t.eq(palma.dibuja({ pointerType: 'touch' }), false, 'mientras el lápiz toca, el dedo es la palma');
        ventana.dispatchEvent(evento('pointerup', 'pen', 2));
        t.eq(palma.dibuja({ pointerType: 'touch' }), true, 'levantado el lápiz, vuelve a dibujar');
    });

    t.test('cada pizarra tiene su propio interruptor', () => {
        // La segunda pantalla de la Mac no tiene modo dibujo: que el de la
        // ventana principal valiera para ella pondría a dibujar dedos que no
        // lo pidieron.
        const principal = trazo.rechazoDePalma({ dedoDibuja: () => true });
        const segunda = trazo.rechazoDePalma();
        t.eq(principal.dibuja({ pointerType: 'touch' }), true);
        t.eq(segunda.dibuja({ pointerType: 'touch' }), false);
    });

    /** Un evento de puntero que viaja por un `EventTarget`, como en la ventana. */
    function evento(tipo, pointerType, pointerId) {
        return Object.assign(new Event(tipo), { pointerType, pointerId });
    }

    t.test('el lápiz está apoyado desde que baja hasta que sube', () => {
        const ventana = new EventTarget();
        const palma = trazo.rechazoDePalma();
        palma.escuchar(ventana);
        t.eq(palma.lapizApoyado(), false, 'al empezar no hay nada');
        ventana.dispatchEvent(evento('pointerdown', 'pen', 2));
        t.eq(palma.lapizApoyado(), true);
        ventana.dispatchEvent(evento('pointerup', 'pen', 2));
        t.eq(palma.lapizApoyado(), false);
        ventana.dispatchEvent(evento('pointerdown', 'pen', 2));
        ventana.dispatchEvent(evento('pointercancel', 'pen', 2));
        t.eq(palma.lapizApoyado(), false, 'un cancel también lo levanta');
    });

    t.test('los dedos y el mouse no apoyan ningún lápiz', () => {
        // Es la palma apoyándose y levantándose al lado del Pencil: si
        // contara, levantarla dejaría a los dedos pellizcar a mitad del trazo.
        const ventana = new EventTarget();
        const palma = trazo.rechazoDePalma();
        palma.escuchar(ventana);
        ventana.dispatchEvent(evento('pointerdown', 'touch', 5));
        ventana.dispatchEvent(evento('pointerdown', 'mouse', 1));
        t.eq(palma.lapizApoyado(), false);
        ventana.dispatchEvent(evento('pointerdown', 'pen', 2));
        ventana.dispatchEvent(evento('pointerup', 'touch', 5));
        t.eq(palma.lapizApoyado(), true, 'levantar la palma no levanta el lápiz');
    });

    t.test('levantar un lápiz que nunca bajó no deja la cuenta debajo de cero', () => {
        // El `pointerup` puede llegar solo: el lápiz se apoyó en otra ventana
        // o antes de que esta escuchara. Si restara, el próximo apoyo no
        // contaría y la palma pellizcaría a mitad de ese trazo.
        const ventana = new EventTarget();
        const palma = trazo.rechazoDePalma();
        palma.escuchar(ventana);
        ventana.dispatchEvent(evento('pointerup', 'pen', 9));
        ventana.dispatchEvent(evento('pointerdown', 'pen', 2));
        t.eq(palma.lapizApoyado(), true);
    });

    // ─── El toque ─────────────────────────────────────────────────

    /** Un dedo, con dónde y cuándo: lo que el reconocedor lee de un evento. */
    function dedo(id, x, y, ms) {
        return { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, timeStamp: ms };
    }

    /** Un reloj que no corre solo: `pasar` dispara lo que ya venció. */
    function relojFalso() {
        let ahora = 0;
        let siguiente = 1;
        const vivos = new Map();
        return {
            poner(fn, ms) { vivos.set(siguiente, { fn, cuando: ahora + ms }); return siguiente++; },
            quitar(id) { vivos.delete(id); },
            pasar(ms) {
                ahora += ms;
                for (const [id, v] of [...vivos]) {
                    if (v.cuando <= ahora) { vivos.delete(id); v.fn(); }
                }
            }
        };
    }

    function reconocedor() {
        const reloj = relojFalso();
        const vistos = [];
        const r = trazo.toques({ alToque: () => vistos.push('toque'), alDobleToque: () => vistos.push('doble'), reloj });
        return { r, reloj, vistos };
    }

    t.test('un toque sale recién cuando ya no puede ser doble', () => {
        const { r, reloj, vistos } = reconocedor();
        r.bajar(dedo(1, 100, 100, 0));
        r.subir(dedo(1, 102, 101, 90));
        t.deep(vistos, [], 'todavía puede venir el segundo');
        reloj.pasar(trazo.TOQUE.espera - 1);
        t.deep(vistos, []);
        reloj.pasar(1);
        t.deep(vistos, ['toque']);
    });

    t.test('el doble toque sale al subir el segundo dedo, sin esperar', () => {
        const { r, vistos } = reconocedor();
        r.bajar(dedo(1, 100, 100, 0));
        r.subir(dedo(1, 100, 100, 80));
        r.bajar(dedo(2, 108, 96, 160));
        r.subir(dedo(2, 108, 96, 230));
        t.deep(vistos, ['doble'], 'y el toque simple del primero no sale');
    });

    t.test('el doble que llega tarde son dos toques simples', () => {
        const { r, reloj, vistos } = reconocedor();
        r.bajar(dedo(1, 100, 100, 0));
        r.subir(dedo(1, 100, 100, 80));
        reloj.pasar(trazo.TOQUE.espera);
        r.bajar(dedo(2, 100, 100, 500));
        r.subir(dedo(2, 100, 100, 560));
        reloj.pasar(trazo.TOQUE.espera);
        t.deep(vistos, ['toque', 'toque']);
    });

    t.test('dos toques lejos uno del otro no son un doble', () => {
        const { r, reloj, vistos } = reconocedor();
        r.bajar(dedo(1, 100, 100, 0));
        r.subir(dedo(1, 100, 100, 60));
        r.bajar(dedo(2, 400, 300, 120));
        r.subir(dedo(2, 400, 300, 180));
        t.deep(vistos, ['toque'], 'el primero sale en el acto');
        reloj.pasar(trazo.TOQUE.espera);
        t.deep(vistos, ['toque', 'toque']);
    });

    t.test('arrastrar o quedarse apoyado no es un toque', () => {
        const { r, reloj, vistos } = reconocedor();
        r.bajar(dedo(1, 100, 100, 0));
        r.mover(dedo(1, 160, 100, 40));
        r.subir(dedo(1, 102, 100, 90));
        r.bajar(dedo(2, 100, 100, 200));
        r.subir(dedo(2, 100, 100, 200 + trazo.TOQUE.breve + 1));
        reloj.pasar(1000);
        t.deep(vistos, [], 'ida y vuelta al mismo lugar sigue siendo un arrastre');
    });

    t.test('un pellizco no deja ningún toque al levantar los dedos', () => {
        // Los dedos se levantan de a uno, y el último sube quieto y rápido:
        // sin acordarse de que hubo dos, parecería un toque y escondería la
        // barra al terminar de acercar.
        const { r, reloj, vistos } = reconocedor();
        r.bajar(dedo(1, 100, 100, 0));
        r.bajar(dedo(2, 200, 200, 20));
        r.subir(dedo(2, 200, 200, 120));
        r.subir(dedo(1, 100, 100, 140));
        reloj.pasar(1000);
        t.deep(vistos, []);
        r.bajar(dedo(3, 100, 100, 2000));
        r.subir(dedo(3, 100, 100, 2050));
        reloj.pasar(1000);
        t.deep(vistos, ['toque'], 'el gesto siguiente vuelve a contar');
    });

    t.test('la pizarra y el reconocedor comparten qué es un toque', () => {
        t.ok(trazo.esToque({ x: 0, y: 0, t: 0 }, { x: 6, y: 6, t: 120 }));
        t.ok(!trazo.esToque({ x: 0, y: 0, t: 0 }, { x: 20, y: 0, t: 120 }), 'se corrió');
        t.ok(!trazo.esToque({ x: 0, y: 0, t: 0 }, { x: 0, y: 0, t: 900 }), 'se quedó apoyado');
        t.ok(!trazo.esToque(null, { x: 0, y: 0, t: 0 }));
    });
};
