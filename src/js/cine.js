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
 *   el título, por un segundo y medio. Es el «¿dónde estoy?» de siempre.
 * - **Pausar** los deja puestos mientras siga en pausa. Pausar es querer mirar
 *   algo —un cuadro, un texto, un corte—, y que la barra se desvanezca encima
 *   de esa decisión es exactamente lo molesto. Al volver a reproducir se van
 *   como siempre.
 * - **Dibujar** deja la barra puesta mientras haya trazos en la pizarra. No
 *   alcanza con «tener un lápiz»: la pizarra está prendida siempre que hay un
 *   video, así que esa regla dejaba la paleta y el cursor fijos en pantalla y
 *   la pantalla completa nunca quedaba limpia.
 * - **Redactar** deja la caja del comentario puesta hasta que se guarde o se
 *   cierre. Nadie escribe tres renglones en un segundo y medio.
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
 *
 * ## Desde el iPad y el celular
 *
 * Por la red no hay ventana de la Mac que llenar: la pantalla completa la pone
 * el navegador, y cuál se puede depende del dispositivo. Safari en el iPad
 * deja poner la página entera con la Fullscreen API; en el iPhone no, solo un
 * `<video>` suelto, y eso dejaría afuera la pizarra y los controles. Ahí es un
 * modo de la página que esconde todo lo demás —`es-cine` sin pedirle nada a
 * nadie—. Se elige por lo que el navegador sabe hacer y no por su nombre: el
 * día que el iPhone aprenda, toma el camino del iPad solo.
 *
 * La regla de arriba sigue valiendo para el iPad: el estado lo lleva el
 * navegador, que también sale por su cuenta —la X de Safari, el gesto de
 * bajar—, y todo cuelga de `fullscreenchange`. Solo el modo de la página, que
 * no tiene a nadie más que lo pueda cambiar, lo lleva este módulo.
 *
 * ## Con el dedo: mirar y moverse
 *
 * El dedo es para mirar y el lápiz para dibujar (ver `trazo.rechazoDePalma`),
 * así que sobre la imagen el dedo tiene sus propios gestos, los de cualquier
 * reproductor del teléfono:
 *
 * - **Un toque muestra u oculta los controles.** Ocultar le gana a los motivos
 *   de arriba —pausado, con trazos—: el que toca para ver la imagen limpia la
 *   quiere limpia aunque el video esté quieto, que es justo cuando se mira. Lo
 *   escribe acá `data-apartado`, y el próximo toque, el mouse o una tecla lo
 *   sacan. Redactar es la excepción: la caja de un comentario a medio escribir
 *   no se esconde con un roce.
 * - **Dos toques, play o pausa**, en la pantalla completa y fuera de ella.
 * - **Pellizcar acerca** y, acercada, un dedo mueve la imagen (`encuadre.js`).
 *
 * El toque simple sale un poco después de levantar el dedo —lo que tarda en
 * no llegar el segundo, ver `TOQUE.espera`—, y el doble en el acto. En «Modo
 * dibujo» los gestos son los mismos: lo único que cambia es que arrastrar un
 * dedo dibuja, y la paleta se queda fija para que se vea cómo salir.
 *
 * ## Las herramientas, en la barra
 *
 * En la Mac la fila de herramientas no está a pantalla completa: la
 * reemplazan I, O, M y ⌘Z. Con los dedos no hay teclas y tiene que volver, y
 * vuelve adentro de la barra del transporte, a los costados del play: era una
 * columna flotando a la derecha que tapaba un costado del cuadro, y en la
 * barra cabe. Se muda el nodo —como `paneles.ubicarRedactor` muda el
 * redactor— porque la barra es otro padre, y si se muda lo dice la hoja con
 * `--herramientas: barra`, no este archivo (ver `ubicarHerramientas`).
 */

import { $, enLaRed } from './chrome.js';
import { estado } from './estado.js';
import * as paneles from './paneles.js';
import * as iconos from './iconos.js';
import * as reproductor from './reproductor.js';
import { toques } from './trazo.js';

/**
 * Cuánto queda a la vista después de mover el mouse, en milisegundos.
 *
 * En la práctica es cuánto dura con el video andando: en pausa la barra se
 * queda por `data-pausado`, sin reloj. Y reproduciendo, la barra encima del
 * cuadro es lo que hay que sacar de encima. Eran 2,5 s y el editor los sentía
 * largos. Se cuenta desde que el mouse se queda quieto —cada píxel del camino
 * hacia un botón lo renueva—, así que el segundo y medio es lo que hay entre
 * llegar al botón y apretarlo, y alcanza.
 */
const DESPIERTO = 1500;

/**
 * Lo mismo después de tocar. Es más porque el dedo no sigue despertando: el
 * mouse que va hacia un botón lo renueva en cada píxel del camino, y el dedo
 * se levanta después del toque y vuelve a bajar recién sobre el botón: el
 * medio segundo de más es ese viaje. Eran 4 s, y con el video andando la
 * barra tapaba el pie del cuadro el doble de lo que tarda cualquier
 * reproductor del teléfono en irse. Cada toque sobre la barra vuelve a
 * empezar la cuenta, así que los botones seguidos no la pierden.
 */
const DESPIERTO_DEDO = 2000;

let reloj = null;

/** Cuándo se levantó el último dedo de la imagen: su clic ya lo atendió el toque. */
let ultimoDedo = -Infinity;

export function activo() {
    return estado.cine;
}

function despierto(si) {
    document.body.toggleAttribute('data-despierto', si);
}

function apartado(si) {
    document.body.toggleAttribute('data-apartado', si);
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
 * arriba del escenario —la pastilla del zoom, el cartel del «antes», y con
 * los dedos y la pantalla parada la paleta— tiene que bajar por debajo de
 * ella, y un número fijo en la hoja dejaría de alcanzar el día que la
 * cabecera crezca un renglón. Va en el visor y no en el escenario porque la
 * paleta no vive adentro del escenario. Con ella va `--cine-pie`, lo que ocupa
 * la barra desde el piso de la pantalla: ahí se apoyan las herramientas.
 */
function acomodar() {
    const escenario = $('#escenario');
    const visor = $('.visor');
    if (!estado.cine) {
        for (const nombre of ['--cine-arriba', '--cine-abajo']) {
            escenario.style.removeProperty(nombre);
        }
        visor.style.removeProperty('--cine-cabecera');
        visor.style.removeProperty('--cine-pie');
        return;
    }
    const arriba = Math.ceil($('.visor-cabecera').offsetHeight);
    visor.style.setProperty('--cine-cabecera', `${arriba}px`);
    visor.style.setProperty('--cine-pie', `${Math.ceil(window.innerHeight - $('.controles').getBoundingClientRect().top)}px`);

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
 * La llaman el movimiento del mouse, el dedo que toca y las teclas que mueven
 * el cabezal. Es
 * barata a propósito —reiniciar un `setTimeout` y poner un atributo que casi
 * siempre ya está, que no toca el DOM— porque el `pointermove` la llama
 * sesenta veces por segundo.
 */
export function despertar(evento) {
    if (!estado.cine) return;
    const conDedo = Boolean(evento && evento.pointerType === 'touch');
    clearTimeout(reloj);
    reloj = setTimeout(() => despierto(false), conDedo ? DESPIERTO_DEDO : DESPIERTO);
    despierto(true);
    // El lápiz no los vuelve a traer si el editor los apartó: el Pencil que
    // se acerca a la imagen para dibujar —y el iPad lo ve llegar antes de
    // tocar— no está pidiendo la barra.
    if (!evento || evento.pointerType !== 'pen') apartado(false);
}

/**
 * Un toque del dedo sobre la imagen: si los controles están, se van; si no,
 * vienen. Fuera de la pantalla completa no hay nada que esconder.
 */
function tocarParaVer() {
    if (!estado.cine) return;
    if (controlesALaVista()) {
        clearTimeout(reloj);
        despierto(false);
        apartado(true);
    } else {
        despertar({ pointerType: 'touch' });
    }
}

/**
 * Las herramientas a la barra del transporte, o de vuelta a su fila.
 *
 * Van en dos pedazos: entrada, salida, quitar el tramo, la onda y deshacer a
 * la izquierda del play, y «Comentar» a la derecha, al lado del reloj. Juntas
 * de un solo lado no entran: los dos costados del play miden lo mismo para que
 * no se corra, así que el lado más ancho manda dos veces, y con «Comentar» del
 * lado de los botones la barra pedía más que un iPad acostado.
 */
function ubicarHerramientas() {
    const fila = $('#herramientas');
    const comentar = $('#btn-comentar');
    const barra = estado.cine
        && getComputedStyle(document.body).getPropertyValue('--herramientas').trim() === 'barra';
    if (barra && fila.parentElement !== $('.mandos')) {
        $('.mandos').insertBefore(fila, $('.mandos-transporte'));
        $('.mandos-lado').insertBefore(comentar, $('#btn-cine'));
    } else if (!barra && fila.parentElement === $('.mandos')) {
        $('.visor').insertBefore(fila, $('.controles'));
        fila.appendChild(comentar);
    }
}

/** Cuánto se corrió la paleta flotante desde donde la pone la hoja, en píxeles. */
const paleta = { x: 0, y: 0 };

/** Cuánto tiene que correrse el dedo sobre la paleta para que sea moverla y no apretar. */
const ARRASTRE = 8;

function correrPaleta(x, y) {
    paleta.x = x;
    paleta.y = y;
    const grupo = $('#grupo-dibujo');
    if (x || y) grupo.style.translate = `${x}px ${y}px`;
    else grupo.style.removeProperty('translate');
}

/**
 * La paleta flotante se agarra con el dedo y se lleva a otro lado.
 *
 * A pantalla completa flota encima del cuadro, y en modo dibujo además no se
 * va: si lo que hay que mirar está justo detrás, no hay cómo verlo. Arrastrarla
 * es la salida, como cualquier ventanita flotante de iOS.
 *
 * Se agarra desde cualquier parte, también encima de un botón: la paleta son
 * botones casi de punta a punta y un borde para agarrar no se encontraría. Lo
 * que separa apretar de mover es que el dedo se corra (`ARRASTRE`), y el clic
 * que el navegador manda al soltar un arrastre se traga para que no elija el
 * color que quedó debajo del dedo.
 *
 * Solo el dedo: el lápiz sobre la paleta está eligiendo, y con la punta fina
 * nadie la arrastra sin querer, pero tampoco la quiere arrastrar. Se mueve con
 * `translate` y no con `transform`, que la hoja ya usa para centrarla: las dos
 * propiedades se suman. Queda donde se dejó mientras dure la pantalla completa;
 * al salir vuelve a su lugar, y al girar el iPad también si el corrimiento la
 * dejó afuera de la pantalla nueva.
 */
function cablearPaletaMovil() {
    const grupo = $('#grupo-dibujo');
    let gesto = null;
    let tragarClic = false;

    grupo.addEventListener('pointerdown', ev => {
        if (ev.pointerType !== 'touch' || gesto || getComputedStyle(grupo).position !== 'fixed') return;
        gesto = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, desde: { ...paleta }, moviendo: false, caja: null };
    });
    grupo.addEventListener('pointermove', ev => {
        if (!gesto || ev.pointerId !== gesto.id) return;
        const dx = ev.clientX - gesto.x;
        const dy = ev.clientY - gesto.y;
        if (!gesto.moviendo) {
            if (Math.hypot(dx, dy) < ARRASTRE) return;
            gesto.moviendo = true;
            gesto.caja = grupo.getBoundingClientRect();
            grupo.classList.add('is-moviendo');
            try { grupo.setPointerCapture(ev.pointerId); } catch (err) { /* se mueve igual */ }
        }
        // Adentro de la pantalla, con un margen: una paleta llevada hasta el
        // borde y que quedó medio afuera no se puede volver a agarrar.
        const margen = 8;
        const c = gesto.caja;
        const x = Math.min(window.innerWidth - margen - c.right, Math.max(margen - c.left, dx));
        const y = Math.min(window.innerHeight - margen - c.bottom, Math.max(margen - c.top, dy));
        correrPaleta(gesto.desde.x + x, gesto.desde.y + y);
    });
    const soltar = ev => {
        if (!gesto || ev.pointerId !== gesto.id) return;
        tragarClic = gesto.moviendo;
        gesto = null;
        grupo.classList.remove('is-moviendo');
        try { grupo.releasePointerCapture(ev.pointerId); } catch (err) { /* ya se soltó */ }
        if (tragarClic) setTimeout(() => { tragarClic = false; }, 0);
    };
    grupo.addEventListener('pointerup', soltar);
    grupo.addEventListener('pointercancel', soltar);
    grupo.addEventListener('click', ev => {
        if (!tragarClic) return;
        tragarClic = false;
        ev.preventDefault();
        ev.stopPropagation();
    }, true);
    // Solo si quedó afuera: el iPhone cambia de alto cuando aparece o se va la
    // barra de Safari, y eso no es razón para devolverla a su lugar.
    window.addEventListener('resize', () => {
        const c = grupo.getBoundingClientRect();
        if (c.left < 0 || c.top < 0 || c.right > window.innerWidth || c.bottom > window.innerHeight) correrPaleta(0, 0);
    });
}

/**
 * Si los controles están a la vista. Se le pregunta al CSS y no a los cuatro
 * atributos: quién trae la barra lo decide `cine.css`, y una copia de esa
 * lista acá se quedaría atrás el día que se agregue un motivo.
 */
function controlesALaVista() {
    return getComputedStyle($('.controles')).pointerEvents !== 'none';
}

/** Si este navegador deja poner la página entera a pantalla completa. */
function llenaElNavegador() {
    const raiz = document.documentElement;
    const pedir = raiz.requestFullscreen || raiz.webkitRequestFullscreen;
    const deja = document.fullscreenEnabled ?? document.webkitFullscreenEnabled;
    return typeof pedir === 'function' && deja !== false;
}

function llenoEnElNavegador() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function poner(lleno) {
    estado.cine = Boolean(lleno);
    document.body.classList.toggle('es-cine', estado.cine);
    clearTimeout(reloj);
    despierto(false);
    apartado(false);
    ubicarHerramientas();
    correrPaleta(0, 0);
    // Al entrar se despierta una vez: la primera pantalla tiene que mostrar
    // dónde están los controles antes de esconderlos, o el que entra por
    // primera vez se queda con un video y ninguna pista.
    if (estado.cine) despertar();
    pintarBoton();
    // El redactor se dibuja en un sitio distinto según haya columna o no, y
    // a pantalla completa no la hay.
    paneles.refrescar();
    acomodar();
}

function pintarBoton() {
    const boton = $('#btn-cine');
    boton.innerHTML = estado.cine ? iconos.achicar : iconos.agrandar;
    boton.title = estado.cine ? 'Salir de pantalla completa' : 'Pantalla completa';
    boton.setAttribute('aria-label', boton.title);
    boton.setAttribute('aria-pressed', String(estado.cine));
}

export async function alternar() {
    if (!enLaRed()) return void await window.rv.ventanaLlena();
    if (estado.cine) return void await salir();
    if (llenaElNavegador()) {
        const raiz = document.documentElement;
        try {
            await (raiz.requestFullscreen || raiz.webkitRequestFullscreen).call(raiz);
            return;
        } catch (err) {
            // Lo niega si el pedido no viene de un toque, o si la página está
            // adentro de algo que no lo permite. Mejor el modo de la página
            // que un botón que no hace nada.
        }
    }
    poner(true);
}

export async function salir() {
    if (!estado.cine) return false;
    if (!enLaRed()) await window.rv.ventanaLlena(false);
    else if (llenoEnElNavegador()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else poner(false);
    return true;
}

export function wire() {
    window.rv.alCambiarVentanaLlena(({ lleno }) => poner(lleno));
    if (enLaRed()) {
        for (const aviso of ['fullscreenchange', 'webkitfullscreenchange']) {
            document.addEventListener(aviso, () => poner(llenoEnElNavegador()));
        }
    }
    pintarBoton();
    cablearPaletaMovil();
    $('#btn-cine').addEventListener('click', () => {
        alternar();
        // Como los chips de la barra: un botón que se queda con el foco se
        // queda también con el próximo espacio, que en esta app es play.
        $('#btn-cine').blur();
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
    //
    // El dedo sobre la imagen no despierta nada al apoyarse: qué quiso decir
    // —mostrar, ocultar, play— se sabe al levantarlo, y despertar antes
    // haría que el toque de ocultar encontrara siempre la barra a la vista.
    // Sobre la barra sí: apretar sus botones es estar usándola.
    const escenario = $('#escenario');
    const sobreLaImagen = ev => ev.pointerType === 'touch'
        && escenario.contains(ev.target) && !ev.target.closest('button');
    window.addEventListener('pointermove', ev => {
        if (!sobreLaImagen(ev)) despertar(ev);
    }, { passive: true });
    window.addEventListener('pointerdown', ev => {
        if (!sobreLaImagen(ev)) despertar(ev);
    }, { passive: true });
    escenario.addEventListener('wheel', () => despertar(), { passive: true });

    // Los toques del dedo. Se escuchan en la captura de la ventana para que
    // nadie más abajo —el encuadre que agarra la imagen, la pizarra en modo
    // dibujo— los esconda, y se cuentan todos los dedos y no solo los que
    // empezaron sobre la imagen: un pellizco cuyo segundo dedo cae en la barra
    // sigue siendo un pellizco.
    const gestos = toques({ alToque: tocarParaVer, alDobleToque: () => reproductor.alternar() });
    window.addEventListener('pointerdown', ev => {
        if (sobreLaImagen(ev)) gestos.bajar(ev);
    }, true);
    window.addEventListener('pointermove', ev => {
        if (ev.pointerType === 'touch') gestos.mover(ev);
    }, true);
    window.addEventListener('pointerup', ev => {
        if (ev.pointerType !== 'touch') return;
        gestos.subir(ev);
        if (escenario.contains(ev.target)) ultimoDedo = ev.timeStamp;
    }, true);
    window.addEventListener('pointercancel', ev => {
        if (ev.pointerType === 'touch') gestos.cancelar(ev);
    }, true);

    // El clic que el navegador manda detrás de un dedo no es un play: el
    // toque ya se atendió arriba, y sin esto el `<video>` —que reproduce con
    // un clic— haría la mitad de un doble toque por su cuenta.
    escenario.addEventListener('click', ev => {
        if (ev.target.closest('button') || ev.timeStamp - ultimoDedo > 600) return;
        ev.preventDefault();
        ev.stopPropagation();
    }, true);
}
