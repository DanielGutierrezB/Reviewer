'use strict';
/**
 * cine.js — La clase a pantalla completa, con los controles que aparecen solos.
 *
 * Es la pantalla completa del sistema —la ventana toma el monitor entero y la
 * barra de macOS se va—, no una vista que esconde columnas dentro de la misma
 * ventana. La diferencia importa: lo que se gana no son los 600 px de las dos
 * columnas sino también los de la barra de arriba y los del marco, y en un
 * monitor de 27" eso es la diferencia entre mirar un render y mirarlo como lo
 * va a ver el alumno.
 *
 * **El estado no lo lleva este módulo: lo lleva la ventana.** A pantalla
 * completa se entra y se sale por el botón verde, por `⌃⌘F`, por el gesto de
 * tres dedos y por Mission Control, y ninguno de esos pasa por acá. Por eso
 * `alternar` solo se lo pide al proceso principal y todo lo que se pinta cuelga
 * de `ventana-llena-cambia`, que llega siempre. Un módulo que se guardara su
 * propio `activo` quedaría diciendo «no» con la ventana llena en cuanto el
 * editor usara el botón verde, y la interfaz se dibujaría con las columnas
 * puestas encima de una pantalla completa.
 *
 * ## Los controles aparecen por lo que se está haciendo
 *
 * Esa fue la pedida, y conviene ser literal con ella: a pantalla completa no
 * hay una barra que se esconde con un temporizador y ya está. Hay motivos, y
 * cada uno deja a la vista lo suyo:
 *
 * - **Mover el mouse** trae el transporte, la línea de tiempo y la cabecera con
 *   el título, por dos segundos y medio. Es el «¿dónde estoy?» de siempre.
 * - **Pausar** los deja puestos mientras siga en pausa. Pausar es querer mirar
 *   algo —un cuadro, un texto, un corte—, y que la barra se desvanezca encima
 *   de esa decisión es exactamente lo molesto. Al volver a reproducir se van
 *   como siempre.
 * - **Dibujar** deja la barra puesta mientras haya trazos en la pizarra. No
 *   alcanza con «tener un lápiz»: la pizarra está prendida siempre que hay un
 *   video, así que esa regla dejaba la paleta y el cursor fijos en pantalla y
 *   la pantalla completa nunca quedaba limpia.
 * - **Redactar** deja la caja del comentario puesta hasta que se guarde o se
 *   cierre. Nadie escribe tres renglones en dos segundos y medio.
 *
 * La paleta de dibujo vive en la misma barra que el transporte, a un costado
 * del play, y no aparece con cualquier motivo: viene cuando el video está
 * quieto o se está trabajando sobre un cuadro —en pausa, con trazos, con la
 * caja abierta—, y no cuando el mouse se mueve con el video corriendo, que es
 * buscar el transporte y no dibujar. Entra y sale sin mover el play: su
 * columna se queda (ver `.mandos` en `reproductor.css`).
 *
 * Cuando no hay nada de eso, no queda nada en pantalla —ni el cursor, que
 * también se esconde— y el cuadro es lo único que se ve. La forma de onda es
 * la excepción: si está prendida (⌘B) tiene su propia franja abajo y no se va,
 * porque mientras se mira el audio también es lo que se está mirando.
 *
 * **Cada motivo lo escribe su dueño en el `<body>`, y decide `cine.css`.** Este
 * módulo pone `data-despierto`; `reproductor.js`, `data-pausado`; `dibujo.js`,
 * `data-trazos`, y `redactor.js`, `data-redactando`, cada uno en el momento en
 * que le cambia. Es lo mismo que hace `foco.js` con `data-foco`. Antes este
 * módulo les preguntaba a los otros tres por ganchos y había que avisarle de
 * cada cambio para que volviera a preguntar: abrir el redactor daba tres
 * saltos para volver acá, y que la caja se quedara a la vista dependía del
 * orden de dos líneas de `redactor.abrir`. Con atributos no hay a quién
 * avisar ni orden que cuidar: los motivos se superponen —se puede estar
 * dibujando y redactando a la vez— y el CSS los mira todos juntos en cada
 * cuadro.
 *
 * ## Los controles van en los bordes que deja la imagen
 *
 * Un render 16:9 en una pantalla 16:10 deja franjas sin imagen arriba y abajo.
 * Los controles se acomodan ahí en vez de flotar encima del cuadro: el
 * transporte abajo y, si además sobra, la cabecera arriba. Se mide el sobrante
 * real —el alto del escenario menos el de la imagen a su tamaño— y se reserva
 * con padding en el escenario, que corre la imagen hacia arriba sin achicarla:
 * mientras el sobrante alcance, el lienzo entra igual de ancho en lo que queda
 * (ver `acomodar`). Si no sobra lo suficiente, vuelven a flotar encima con su
 * velo, como antes.
 *
 * Sobra solo arriba y abajo. Con franjas a los costados —un 16:9 en un monitor
 * ultra ancho, o un render vertical— los controles flotan: son barras
 * horizontales, y meterlos en una columna de los costados sería otra interfaz.
 *
 * **Lo que NO cambia al entrar es ninguna preferencia.** Las columnas se
 * esconden por CSS, no plegando `paneles`, así que al salir vuelve exactamente
 * la postura que había: el que revisaba con los comentarios cerrados los
 * encuentra cerrados, y el que los tenía abiertos, abiertos. Entrar y salir de
 * pantalla completa no puede ser una manera de perder la configuración.
 */

import { $, enLaRed } from './chrome.js';
import { estado } from './estado.js';
import * as paneles from './paneles.js';

/** Cuánto queda a la vista después de mover el mouse, en milisegundos. */
const DESPIERTO = 2500;

let reloj = null;

export function activo() {
    return estado.cine;
}

function despierto(si) {
    document.body.toggleAttribute('data-despierto', si);
}

/**
 * Reserva los bordes sin imagen para los controles, si alcanzan.
 *
 * El sobrante se calcula con la proporción que ya tiene el lienzo —ancho sobre
 * alto, que es la del render venga del tamaño que venga— contra la caja entera
 * del escenario. La cuenta se hace sin el padding puesto, y la regla que la
 * vuelve segura es esta: si el sobrante alcanza para los controles, reservarlo
 * deja un hueco donde la imagen sigue entrando al mismo ancho, así que el
 * lienzo **se corre pero no cambia de tamaño** y el canvas de dibujo no se
 * vuelve a medir.
 *
 * El cambio es seco y no animado, a propósito. Al prender la onda el escenario
 * pierde su alto de golpe, y durante una transición el padding viejo sería más
 * grande que el sobrante nuevo: el lienzo se achicaría y volvería a crecer en
 * cada cuadro de la animación, y la pizarra se remediría con él. Lo que evita el
 * salto feo entre «en el borde» y «flotando» es que las barras se vean igual en
 * los dos casos, no que la imagen se deslice.
 *
 * Primero el transporte y después la cabecera, y no las dos o ninguna. En una
 * pantalla 16:10 sobran 90 px, que alcanzan para el transporte con la paleta
 * al lado y no para el título encima: el que importa es el de abajo, que es el
 * que se usa con la imagen corriendo. La cabecera flota con su velo, como
 * siempre.
 *
 * De paso publica el alto de la cabecera, `--cine-cabecera`: lo que cuelga
 * arriba del escenario —la pastilla del zoom, el cartel del «antes»— tiene que
 * bajar por debajo de ella, y un número fijo en la hoja dejaría de alcanzar el
 * día que la cabecera crezca un renglón.
 */
function acomodar() {
    const escenario = $('#escenario');
    if (!estado.cine) {
        for (const nombre of ['--cine-arriba', '--cine-abajo', '--cine-cabecera']) {
            escenario.style.removeProperty(nombre);
        }
        return;
    }
    const arriba = Math.ceil($('.visor-cabecera').offsetHeight);
    escenario.style.setProperty('--cine-cabecera', `${arriba}px`);

    const lienzo = $('#lienzo');
    if (!lienzo.offsetWidth || !lienzo.offsetHeight) return;
    const proporcion = lienzo.offsetWidth / lienzo.offsetHeight;
    const caja = escenario.getBoundingClientRect();
    const libre = caja.height - Math.min(caja.height, caja.width / proporcion);

    // Lo de abajo se mide desde el techo de la barra más alta hasta el piso
    // del escenario, sin la caja del comentario: esa crece con lo que se
    // escribe, y reservarla movería la imagen con cada renglón.
    const compacto = $('#redactor-compacto');
    const techos = [$('#herramientas'), $('.controles')]
        .filter(barra => barra.offsetParent)
        .map(barra => barra.getBoundingClientRect().top
            + (barra.contains(compacto) && !compacto.hidden ? compacto.offsetHeight : 0));
    if (!techos.length) return;
    const abajo = Math.ceil(caja.bottom - Math.min(...techos));

    const cabeAbajo = libre >= abajo;
    const cabeArriba = libre >= abajo + arriba;
    escenario.style.setProperty('--cine-abajo', `${cabeAbajo ? abajo : 0}px`);
    escenario.style.setProperty('--cine-arriba', `${cabeArriba ? arriba : 0}px`);
}

/**
 * «Acá hay alguien»: trae los controles y arranca la cuenta para esconderlos.
 *
 * La llaman el movimiento del mouse y las teclas que mueven el cabezal. Es
 * barata a propósito —reiniciar un `setTimeout` y poner un atributo que casi
 * siempre ya está, que no toca el DOM— porque el `pointermove` la llama
 * sesenta veces por segundo.
 */
export function despertar() {
    if (!estado.cine) return;
    clearTimeout(reloj);
    reloj = setTimeout(() => despierto(false), DESPIERTO);
    despierto(true);
}

export async function alternar() {
    // Por la red no hay ventana de la Mac que llenar, y la tecla no hace nada.
    if (enLaRed()) return;
    await window.rv.ventanaLlena();
}

export async function salir() {
    if (!estado.cine) return false;
    await window.rv.ventanaLlena(false);
    return true;
}

export function wire() {
    window.rv.alCambiarVentanaLlena(({ lleno }) => {
        estado.cine = Boolean(lleno);
        document.body.classList.toggle('es-cine', estado.cine);
        clearTimeout(reloj);
        despierto(false);
        // Al entrar se despierta una vez: la primera pantalla tiene que mostrar
        // dónde están los controles antes de esconderlos, o el que entra por
        // primera vez se queda con un video y ninguna pista.
        if (estado.cine) despertar();
        // El redactor se dibuja en un sitio distinto según haya columna o no, y
        // a pantalla completa no la hay.
        paneles.refrescar();
        acomodar();
    });

    // Un solo observador para todo lo que cambia el sobrante: el escenario
    // —la ventana que se llena, la onda que se prende con ⌘B— y las barras que
    // tienen que entrar en él. Mirando la caja con borde y no la de adentro,
    // el padding que pone `acomodar` no vuelve a disparar el observador.
    const vigia = new ResizeObserver(acomodar);
    for (const nodo of [$('#escenario'), $('#herramientas'), $('.controles'), $('.visor-cabecera')]) {
        vigia.observe(nodo, { box: 'border-box' });
    }

    // El movimiento se escucha en la ventana y no en el escenario: el mouse
    // puede entrar desde cualquier borde de la pantalla, y lo que se quiere es
    // «se movió», no «se movió encima del video».
    window.addEventListener('pointermove', despertar, { passive: true });
    window.addEventListener('pointerdown', despertar, { passive: true });
    $('#escenario').addEventListener('wheel', despertar, { passive: true });
}
