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
 */

import { $, enCampoDeTexto } from './chrome.js';
import * as reproductor from './reproductor.js';
import * as iconos from './iconos.js';

/** Quien escucha. Lo pone `app.js`: la pizarra se reajusta a la nueva escala. */
export const al = { cambio: () => {} };

/** Hasta dónde se acerca: a 8× un cuadro de 1080 se ve píxel a píxel. */
const MAXIMO = 8;
const RUEDA = 0.0025;
const PINZA = 0.012;

const sesion = {
    escala: 1,
    x: 0,
    y: 0,
    // La herramienta de mano elegida con H o con su botón.
    mano: false,
    // El espacio apretado con la imagen acercada, y si ya se usó para arrastrar.
    espacio: false,
    espacioUsado: false,
    arrastre: null,
    // Un arrastre recién terminado: el clic que viene detrás no es un play.
    recienMovido: false,
    pendiente: 0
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
            al.cambio();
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
    e.classList.toggle('arrastrando', Boolean(sesion.arrastre));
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

    // En la fase de captura y en el escenario, ANTES de que llegue a la
    // pizarra o al video: con la mano, apretar sobre la imagen es agarrarla, y
    // ni la pizarra tiene que empezar un trazo ni el video que darse por tocado.
    e.addEventListener('pointerdown', ev => {
        const conMano = ev.button === 1 || (ev.button === 0 && (sesion.mano || sesion.espacio));
        if (!conMano) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (sesion.espacio) sesion.espacioUsado = true;
        sesion.arrastre = { x: ev.clientX, y: ev.clientY, ox: sesion.x, oy: sesion.y, movio: false };
        try { e.setPointerCapture(ev.pointerId); } catch (err) { /* se arrastra sin captura */ }
        pintarCursor();
    }, true);
    e.addEventListener('pointermove', ev => {
        const a = sesion.arrastre;
        if (!a) return;
        const dx = ev.clientX - a.x;
        const dy = ev.clientY - a.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) a.movio = true;
        sesion.x = a.ox + dx;
        sesion.y = a.oy + dy;
        aplicar();
    });
    const soltar = ev => {
        const a = sesion.arrastre;
        if (!a) return;
        sesion.arrastre = null;
        try { e.releasePointerCapture(ev.pointerId); } catch (err) { /* ya se soltó */ }
        sesion.recienMovido = true;
        setTimeout(() => { sesion.recienMovido = false; }, 0);
        pintarCursor();
    };
    e.addEventListener('pointerup', soltar);
    e.addEventListener('pointercancel', soltar);
    // El clic que el navegador manda al soltar un arrastre de mano no es un
    // play: el video lo tomaría como tal y arrancaría a sonar.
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
