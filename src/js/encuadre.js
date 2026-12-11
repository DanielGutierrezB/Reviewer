'use strict';
/**
 * encuadre.js — Acercarse al video y moverse por él, como en After Effects.
 *
 * Sirve para dibujar donde el cuadro entero no deja: señalar una letra de un
 * menú, un ícono de 16 px en una captura de pantalla. Se acerca hacia donde
 * está el puntero —pellizcando el trackpad, o con ⌥ y la rueda—, se mueve con
 * dos dedos o con la manito, y ⌘F vuelve a encajar la imagen en el lugar.
 *
 * **La manito es H, o mantener el espacio y arrastrar**, que es lo que la mano
 * ya sabe de After Effects. El espacio también es play: con la imagen encajada
 * sigue siéndolo al apretar, como siempre; acercado, un toque suelto sigue
 * siendo play pero se resuelve al soltar, porque al apretar todavía no se sabe
 * si viene un arrastre. El botón del medio del mouse arrastra siempre.
 *
 * **Se transforman las capas, no se recalcula nada.** El video, el preview, la
 * pizarra y el dibujo de un comentario reciben la misma transformación CSS, y
 * la pizarra calcula cada punto contra su rectángulo real en pantalla (ver
 * `trazo.puntoEn`): un trazo hecho acercado cae exactamente donde se hizo, en
 * las coordenadas del cuadro, y se ve igual al volver a encajar.
 *
 * **En el iPad y el celular el pellizco es con dos dedos sobre la pantalla**, y
 * ahí no llega ninguna rueda: el trackpad de la Mac traduce sus gestos a
 * `wheel`, una pantalla táctil manda un `pointer` por dedo. Con dos dedos
 * apoyados la distancia entre ellos es la escala y el punto medio es lo que se
 * mueve, las dos cosas a la vez, como en Fotos. Vale también en «Modo
 * dibujo»: el segundo dedo que baja tira el trazo que había empezado el
 * primero y acerca. Y fuera del modo, acercada la imagen, un dedo solo la
 * arrastra: el dedo es para moverse. El escenario tiene
 * `touch-action: none` (ver `tactil.css`) para que Safari no se quede con el
 * gesto y acerque la página entera en vez de la imagen.
 *
 * **Y un dedo que se mantiene quieto en el lado derecho acelera**, como en
 * TikTok: es otro gesto del mismo dedo y vive acá, en el mismo `sesion.gesto`,
 * para que nunca haya dos dueños del dedo a la vez. La cuenta está en
 * `velocidad-dedo.js`; acá, cuándo empieza y qué lo corta.
 */

import { $, enCampoDeTexto } from './chrome.js';
import * as reproductor from './reproductor.js';
import * as iconos from './iconos.js';
import * as dibujo from './dibujo.js';
import { TOQUE } from './trazo.js';
import * as velocidadDedo from './velocidad-dedo.js';

/** Hasta dónde se acerca: a 8× un cuadro de 1080 se ve píxel a píxel. */
const MAXIMO = 8;
const RUEDA = 0.0025;
const PINZA = 0.012;

/**
 * Cuánto se aparta el menú de la velocidad del centro del dedo. La yema mide
 * unos 40 px y el pulgar entra desde abajo a la derecha: a 44 el borde del
 * menú queda afuera de la yema, y no tan lejos que el ojo tenga que ir a
 * buscarlo.
 */
const SEPARACION = 44;

const sesion = {
    escala: 1,
    x: 0,
    y: 0,
    // La herramienta de mano elegida con H o con su botón.
    mano: false,
    // El espacio apretado con la imagen acercada, y si ya se usó para arrastrar.
    espacio: false,
    espacioUsado: false,
    // Lo que está haciendo el puntero sobre la imagen, uno solo a la vez:
    // `null`, la mano —`{ tipo: 'mano', puntero, x, y, ox, oy }`, la lleva el
    // puntero que la agarró—, el pellizco —`{ tipo: 'pinza', d, escala, ux,
    // uy }`, lo llevan los dos primeros dedos— o la velocidad —`{ tipo:
    // 'velocidad', puntero, x, y, ahora, reloj, cuenta }`, el dedo que se
    // mantiene; `cuenta` es `null` mientras todavía puede ser un toque—.
    gesto: null,
    // Un gesto recién terminado: el clic que viene detrás no es un play.
    recienMovido: false,
    pendiente: 0,
    // Los dedos apoyados sobre el escenario, por `pointerId`. No son un gesto:
    // el primero se anota aunque esté dibujando, porque si baja el segundo el
    // pellizco sale de dónde están los dos.
    dedos: new Map()
};

const lienzo = () => $('#lienzo');
const escenario = () => $('#escenario');

export function acercado() {
    return sesion.escala > 1.001;
}

export function manoActiva() {
    return sesion.mano;
}
/**
 * Hasta dónde se puede mover la imagen, medido contra el escenario entero y no
 * contra el recuadro del video: acercada, la imagen usa todo el lugar.
 *
 * En cada eje, si la imagen es más grande que el escenario no puede dejar ver
 * el fondo por ese lado; si es más chica, no puede salirse. Encajada no se
 * mueve.
 */
function acotar() {
    if (!acercado()) {
        sesion.x = 0;
        sesion.y = 0;
        return;
    }
    const l = lienzo();
    const marco = escenario().getBoundingClientRect();
    const caja = l.getBoundingClientRect();
    const eje = (valor, origen, lado, total) => {
        const grande = lado * sesion.escala;
        const [min, max] = grande >= total
            ? [total - origen - grande, -origen]
            : [-origen, total - origen - grande];
        return Math.min(max, Math.max(min, valor));
    };
    sesion.x = eje(sesion.x, caja.left - marco.left, l.clientWidth, marco.width);
    sesion.y = eje(sesion.y, caja.top - marco.top, l.clientHeight, marco.height);
}

function aplicar() {
    acotar();
    const l = lienzo();
    l.style.setProperty('--encuadre', `translate(${sesion.x}px, ${sesion.y}px) scale(${sesion.escala})`);
    l.classList.toggle('con-zoom', acercado());
    pintarCursor();
    pintarZoom();
    // La pizarra se rehace a la resolución nueva una vez por cuadro y no por
    // cada paso del gesto: reservar un canvas de miles de píxeles cuarenta
    // veces por segundo es lo que haría que el pellizco se sienta pesado.
    if (!sesion.pendiente) {
        sesion.pendiente = requestAnimationFrame(() => {
            sesion.pendiente = 0;
            dibujo.reajustar();
        });
    }
}

/**
 * La pastilla de la esquina: cuánto se acercó y el botón para volver.
 *
 * Solo está con la imagen acercada. Encajada no diría nada —«100 %» todo el
 * día— y sería un botón apagado ocupando una esquina del cuadro, que es
 * justamente el lugar que este módulo existe para liberar.
 *
 * El número se redondea y no se trunca: a 1.999× la cuenta da 199,9 y mostrar
 * «199 %» cuando el gesto se frenó contra el tope de 2× se lee como que faltó
 * algo.
 */
function pintarZoom() {
    const pastilla = $('#zoom-pastilla');
    if (!pastilla) return;
    pastilla.hidden = !acercado();
    if (pastilla.hidden) return;
    $('#zoom-cuanto').textContent = `${Math.round(sesion.escala * 100)} %`;
}

function pintarCursor() {
    const e = escenario();
    const conMano = sesion.mano || sesion.espacio;
    e.classList.toggle('con-mano', conMano);
    e.classList.toggle('arrastrando', sesion.gesto?.tipo === 'mano');
    $('#btn-mano').classList.toggle('is-activo', sesion.mano);
}

/** Acerca o aleja manteniendo quieto el punto que está debajo del puntero. */
function acercarEn(cx, cy, factor) {
    const caja = lienzo().getBoundingClientRect();
    const px = cx - caja.left;
    const py = cy - caja.top;
    const ux = (px - sesion.x) / sesion.escala;
    const uy = (py - sesion.y) / sesion.escala;
    sesion.escala = Math.max(1, Math.min(MAXIMO, sesion.escala * factor));
    sesion.x = px - ux * sesion.escala;
    sesion.y = py - uy * sesion.escala;
    aplicar();
}

/** El punto medio entre los dos dedos y cuánto se separan. */
function medirPinza() {
    const [a, b] = [...sesion.dedos.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}

/**
 * Se apoyó el segundo dedo: se anota qué punto de la imagen quedó entre los
 * dos. Todo el gesto se calcula contra este comienzo y no paso a paso, porque
 * sumar sesenta cambios chicos por segundo acumula error y la imagen termina
 * resbalando debajo de los dedos.
 *
 * Le gana a la mano que estuviera llevando el primero: es el mismo gesto de
 * Fotos, uno arrastra y el segundo que baja agrega la escala. Y la pizarra
 * suelta el trazo que había empezado el primero, que era el comienzo del
 * pellizco y no algo que el editor quiso marcar. Lo mismo la velocidad que
 * el primero estuviera sosteniendo: vuelve la de antes, porque nadie la
 * eligió.
 */
function empezarPinza() {
    const m = medirPinza();
    const caja = lienzo().getBoundingClientRect();
    dibujo.soltarTrazo();
    if (sesion.gesto?.tipo === 'velocidad') acabarVelocidad(false);
    sesion.gesto = {
        tipo: 'pinza',
        d: m.d,
        escala: sesion.escala,
        ux: (m.x - caja.left - sesion.x) / sesion.escala,
        uy: (m.y - caja.top - sesion.y) / sesion.escala
    };
    pintarCursor();
}

/** El punto que quedó entre los dedos los sigue, a la escala que marcan. */
function seguirPinza() {
    const p = sesion.gesto;
    const m = medirPinza();
    const caja = lienzo().getBoundingClientRect();
    sesion.escala = Math.max(1, Math.min(MAXIMO, p.escala * m.d / p.d));
    sesion.x = m.x - caja.left - p.ux * sesion.escala;
    sesion.y = m.y - caja.top - p.uy * sesion.escala;
    aplicar();
}

/** Con la mano, el que la agarró la lleva. */
function empezarMano(ev) {
    sesion.gesto = { tipo: 'mano', puntero: ev.pointerId, x: ev.clientX, y: ev.clientY, ox: sesion.x, oy: sesion.y };
    pintarCursor();
}

function seguirMano(ev) {
    const g = sesion.gesto;
    sesion.x = g.ox + ev.clientX - g.x;
    sesion.y = g.oy + ev.clientY - g.y;
    aplicar();
}

/**
 * Si este apoyo puede ser el de acelerar.
 *
 * Solo el dedo —el lápiz es para dibujar—, solo uno, y solo reproduciendo,
 * que es lo que pidió el editor: en pausa, mantener el dedo es mirar un cuadro
 * quieto. Fuera de «Modo dibujo», porque ahí apoyar el dedo es empezar un
 * trazo, y con la imagen encajada: acercada, el dedo la arrastra, y un
 * arrastre que se detiene medio segundo para mirar no puede ponerse a correr.
 */
function puedeAcelerar(ev) {
    return ev.pointerType === 'touch' && !sesion.gesto && sesion.dedos.size === 1
        && !acercado() && !dibujo.modoDibujo() && !dibujo.lapizApoyado()
        && reproductor.andando() && !ev.target.closest('button')
        && velocidadDedo.enElLado(ev.clientX, escenario().getBoundingClientRect());
}

/**
 * El dedo se apoyó donde puede acelerar: todavía no es nada, puede ser un
 * toque o el primero de dos. Si se queda quieto `MANTENER.espera` ms, es esto.
 *
 * No se frena el evento: mientras espera, el toque y el doble toque de
 * `cine.js` lo siguen escuchando igual, y son ellos los que deciden si fue un
 * toque. Cada uno con su tiempo —un toque dura hasta 300 ms y esto empieza a
 * los 450— y nunca pasan los dos.
 */
function esperarVelocidad(ev) {
    const g = { tipo: 'velocidad', puntero: ev.pointerId, x: ev.clientX, y: ev.clientY, ahora: { x: ev.clientX, y: ev.clientY }, reloj: 0, cuenta: null };
    g.reloj = setTimeout(() => mantenerVelocidad(g), velocidadDedo.MANTENER.espera);
    sesion.gesto = g;
}

/**
 * Pasó la espera con el dedo quieto: 1.25× mientras siga apoyado.
 *
 * Se vuelve a preguntar todo lo de `puedeAcelerar`: en medio segundo el video
 * pudo llegar al final, y entonces el dedo no estaba pidiendo nada.
 */
function mantenerVelocidad(g) {
    if (sesion.gesto !== g) return;
    if (!reproductor.andando() || acercado() || dibujo.modoDibujo() || sesion.dedos.size !== 1) {
        sesion.gesto = null;
        return;
    }
    const caja = escenario().getBoundingClientRect();
    g.cuenta = velocidadDedo.empezar({
        y: g.ahora.y,
        piso: caja.bottom,
        escalones: reproductor.escalones(velocidadDedo.RAPIDO.desde, velocidadDedo.RAPIDO.hasta),
        antes: { velocidad: reproductor.velocidad(), puesta: reproductor.puestaDeVelocidad() }
    });
    g.menuX = g.ahora.x;
    reproductor.ponerVelocidad(velocidadDedo.velocidadDe(g.cuenta), { como: 'mantenida' });
}

/**
 * Antes de la espera, correrse es que no era mantener: un dedo que se arrastra
 * sobre la imagen encajada no hace nada, y no tiene por qué acelerar al
 * detenerse. Después, la altura elige el escalón.
 */
function seguirVelocidad(ev) {
    const g = sesion.gesto;
    g.ahora = { x: ev.clientX, y: ev.clientY };
    if (!g.cuenta) {
        if (Math.hypot(ev.clientX - g.x, ev.clientY - g.y) > TOQUE.quieto) acabarVelocidad(false);
        return;
    }
    const antes = g.cuenta;
    g.cuenta = velocidadDedo.mover(antes, ev.clientY);
    if (g.cuenta.indice !== antes.indice) {
        reproductor.ponerVelocidad(velocidadDedo.velocidadDe(g.cuenta), { como: 'mantenida', avisar: false });
    }
    if (g.cuenta.indice !== antes.indice || g.cuenta.abierto !== antes.abierto) pintarMenu(g);
}

/**
 * Termina el gesto de la velocidad. `soltando` es el dedo que se levantó: con
 * el menú abierto queda lo marcado (ver `velocidad-dedo.js`). Si no —lo cortó
 * un pellizco, el lápiz o el sistema— vuelve la de antes, porque nadie la
 * eligió.
 */
function acabarVelocidad(soltando) {
    const g = sesion.gesto;
    clearTimeout(g.reloj);
    if (!g.cuenta) {
        sesion.gesto = null;
        return;
    }
    const r = soltando ? velocidadDedo.soltar(g.cuenta) : g.cuenta.antes;
    reproductor.ponerVelocidad(r.velocidad, { como: r.puesta });
    pintarMenu(null);
    terminarGesto();
}

/**
 * El menú, al lado del dedo y no debajo, que es donde el dedo lo taparía: a
 * la izquierda, porque el dedo está en el lado derecho y del otro lado no hay
 * lugar. Cada escalón está a la altura en que el dedo lo elige, así que el
 * marcado es siempre el que tiene el dedo enfrente.
 */
function pintarMenu(g) {
    const menu = $('#velocidad-menu');
    const c = g && g.cuenta;
    menu.hidden = !(c && c.abierto);
    if (menu.hidden) return;
    const marco = escenario().getBoundingClientRect();
    menu.style.setProperty('--paso', `${c.paso}px`);
    menu.style.top = `${c.y0 - marco.top - c.paso / 2}px`;
    menu.style.right = `${marco.right - g.menuX + SEPARACION}px`;
    menu.replaceChildren(...velocidadDedo.filas(c).map(f => {
        const fila = document.createElement('li');
        fila.textContent = reproductor.velocidadEnTexto(f.v);
        fila.classList.toggle('is-marcada', f.marcada);
        return fila;
    }));
}

/**
 * Todo gesto termina por acá. El clic que el navegador manda al soltar no es
 * un play, y se marca hasta la vuelta siguiente porque ese clic llega en la
 * misma tanda que el `pointerup`.
 */
function terminarGesto() {
    sesion.gesto = null;
    sesion.recienMovido = true;
    setTimeout(() => { sesion.recienMovido = false; }, 0);
    pintarCursor();
}

/** ⌘F: la imagen entera, encajada en el lugar que hay. */
export function encajar() {
    sesion.escala = 1;
    sesion.x = 0;
    sesion.y = 0;
    aplicar();
}

export function alternarMano(si = !sesion.mano) {
    sesion.mano = Boolean(si);
    pintarCursor();
}

/**
 * ⌘F, H y el espacio. ⌘F corre también escribiendo, porque no deja ninguna
 * letra en el campo; H y el espacio no, porque ahí son letras.
 */
export function teclas(evento) {
    const tecla = String(evento.key).toLowerCase();
    if (evento.metaKey && !evento.altKey && !evento.shiftKey && !evento.ctrlKey && tecla === 'f') {
        encajar();
        return true;
    }
    if (enCampoDeTexto(evento) || evento.metaKey || evento.ctrlKey || evento.altKey) return false;
    if (tecla === 'h' && !evento.shiftKey) {
        alternarMano();
        return true;
    }
    if (evento.key === ' ' && acercado()) {
        if (!sesion.espacio) {
            sesion.espacio = true;
            sesion.espacioUsado = false;
            pintarCursor();
        }
        return true;
    }
    return false;
}

export function wire() {
    const e = escenario();

    // La pastilla vive adentro del escenario, que es donde la mano agarra la
    // imagen: sin frenar el evento, hacer clic para volver a encajar empieza
    // un arrastre con la mano puesta y la imagen se corre antes de encajarse.
    $('#zoom-icono').innerHTML = iconos.encajar;
    $('#zoom-pastilla').addEventListener('pointerdown', ev => ev.stopPropagation());
    $('#zoom-pastilla').addEventListener('click', ev => {
        ev.stopPropagation();
        encajar();
    });

    e.addEventListener('wheel', ev => {
        if (ev.ctrlKey || ev.altKey) {
            ev.preventDefault();
            acercarEn(ev.clientX, ev.clientY, Math.exp(-ev.deltaY * (ev.ctrlKey ? PINZA : RUEDA)));
            return;
        }
        if (!acercado()) return;
        ev.preventDefault();
        sesion.x -= ev.deltaX;
        sesion.y -= ev.deltaY;
        aplicar();
    }, { passive: false });

    // Apretar se escucha en la fase de captura y en el escenario, ANTES de que
    // llegue a la pizarra o al video. Un dedo solo sigue de largo y dibuja
    // como siempre; el segundo no llega a la pizarra —no es otro trazo— y
    // empieza el pellizco. Con la mano, apretar sobre la imagen es agarrarla,
    // y ni la pizarra tiene que empezar un trazo ni el video que darse por
    // tocado.
    //
    // Con un lápiz apoyado los dedos no cuentan: es la palma (ver
    // `trazo.rechazoDePalma`). Y el lápiz que se apoya corta el pellizco o la
    // velocidad que hubiera, porque los dedos que lo hacían pasan a ser esa
    // palma: la mano que baja a escribir suele apoyarse primero en el costado.
    e.addEventListener('pointerdown', ev => {
        if (ev.pointerType === 'pen') {
            sesion.dedos.clear();
            if (sesion.gesto?.tipo === 'pinza') terminarGesto();
            if (sesion.gesto?.tipo === 'velocidad') acabarVelocidad(false);
        } else if (ev.pointerType === 'touch' && !dibujo.lapizApoyado()) {
            sesion.dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
            if (sesion.dedos.size >= 2) {
                ev.preventDefault();
                ev.stopPropagation();
                if (sesion.dedos.size === 2) empezarPinza();
                return;
            }
        }
        // Fuera del modo dibujo el dedo no dibuja: es para moverse, y con la
        // imagen acercada un dedo la arrastra como en Fotos, sin tener que ir
        // a buscar la manito.
        const dedoQueMueve = ev.pointerType === 'touch' && acercado()
            && !dibujo.modoDibujo() && !dibujo.lapizApoyado() && !ev.target.closest('button');
        const conMano = dedoQueMueve || ev.button === 1 || (ev.button === 0 && (sesion.mano || sesion.espacio));
        if (!conMano) {
            if (puedeAcelerar(ev)) esperarVelocidad(ev);
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        // Un segundo puntero con un gesto en curso se frena igual, pero no
        // le quita la imagen al primero: es la palma que se apoya mientras
        // el lápiz arrastra con la mano.
        if (sesion.gesto) return;
        if (sesion.espacio) sesion.espacioUsado = true;
        try { e.setPointerCapture(ev.pointerId); } catch (err) { /* se arrastra sin captura */ }
        empezarMano(ev);
    }, true);

    // Mover y soltar, en la ventana: el segundo dedo no tiene captura y puede
    // levantarse afuera del escenario.
    window.addEventListener('pointermove', ev => {
        const dedo = sesion.dedos.get(ev.pointerId);
        if (dedo) {
            dedo.x = ev.clientX;
            dedo.y = ev.clientY;
        }
        const g = sesion.gesto;
        if (g?.tipo === 'pinza' && dedo && sesion.dedos.size === 2) seguirPinza();
        else if (g?.tipo === 'mano' && g.puntero === ev.pointerId) seguirMano(ev);
        else if (g?.tipo === 'velocidad' && g.puntero === ev.pointerId) seguirVelocidad(ev);
    }, true);
    // El pellizco termina cuando se levanta cualquiera de los dedos: con uno
    // que queda no se sigue moviendo, y volver a apoyar el segundo empieza
    // otro desde donde quedó la imagen.
    const soltar = ev => {
        const eraDedo = sesion.dedos.delete(ev.pointerId);
        const g = sesion.gesto;
        if (g?.tipo === 'pinza' && eraDedo) {
            terminarGesto();
        } else if (g?.tipo === 'mano' && g.puntero === ev.pointerId) {
            try { e.releasePointerCapture(ev.pointerId); } catch (err) { /* ya se soltó */ }
            terminarGesto();
        } else if (g?.tipo === 'velocidad' && g.puntero === ev.pointerId) {
            // Un `pointercancel` es iOS quedándose con el dedo —el centro de
            // control, el gesto de inicio—: el editor no soltó sobre nada.
            acabarVelocidad(ev.type === 'pointerup');
        }
    };
    window.addEventListener('pointerup', soltar, true);
    window.addEventListener('pointercancel', soltar, true);
    // Safari tiene además sus gestos propios, y con ellos acerca la página
    // aunque el CSS diga `touch-action: none`. En la Mac este evento no existe.
    e.addEventListener('gesturestart', ev => ev.preventDefault());
    // El dedo que se mantiene para acelerar es, para el navegador, un «mantener
    // apretado», y en Chrome eso abre el menú contextual y le corta el dedo al
    // gesto. Safari no lo manda: allá lo frena el CSS (ver `tactil.css`).
    e.addEventListener('contextmenu', ev => {
        if (sesion.gesto?.tipo === 'velocidad') ev.preventDefault();
    });

    // El clic que el navegador manda al soltar un gesto no es un play: el
    // video lo tomaría como tal y arrancaría a sonar.
    e.addEventListener('click', ev => {
        if (!sesion.recienMovido && !sesion.mano) return;
        ev.preventDefault();
        ev.stopPropagation();
    }, true);

    // Soltar el espacio: si no se arrastró, era un toque, y un toque es play.
    window.addEventListener('keyup', ev => {
        if (ev.key !== ' ' || !sesion.espacio) return;
        sesion.espacio = false;
        pintarCursor();
        if (!sesion.espacioUsado) reproductor.alternar();
    });
    // Cambiar de app con el espacio apretado no manda el `keyup`.
    window.addEventListener('blur', () => {
        sesion.espacio = false;
        pintarCursor();
    });

    window.addEventListener('resize', aplicar);
    $('#btn-mano').addEventListener('click', () => alternarMano());
    aplicar();
}
