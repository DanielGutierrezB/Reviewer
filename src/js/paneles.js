'use strict';
/**
 * paneles.js — Las dos columnas de los costados: cuánto miden y si están.
 *
 * Revisar un render tiene dos momentos distintos y la pantalla de tres columnas
 * solo sirve para uno. Mientras se escribe el feedback hace falta todo: la lista
 * de clases para saltar de una a otra y la columna de comentarios para ver los
 * que ya están. Pero la primera pasada —mirar si el corte entra bien, si el
 * título se lee— es mirar, y ahí las dos columnas se llevan 608 px de ancho para
 * mostrar cosas que en ese momento no se usan.
 *
 * `⌘S` esconde las clases y `⌘E` los comentarios, cada una por su lado, y la
 * misma tecla las trae de vuelta. Entre «está» y «no está» hay un medio tono:
 * el borde de cada columna se arrastra, porque un nombre de clase largo quiere
 * más izquierda y un comentario largo más derecha, y plegar es demasiado grueso
 * para eso. Los dos anchos se guardan, como el plegado.
 *
 * **Las teclas son con ⌘ y no letras sueltas** porque las letras sueltas ya
 * están todas tomadas por el reproductor (`I`, `O`, `M`, `C`, `J`, `K`, `L`) y
 * porque esto tiene que poder hacerse mientras se escribe un comentario, que es
 * justo cuando las letras sueltas no pueden entrar.
 *
 * **`⌘S` no choca con nada, y conviene saber por qué antes de agregar un menú.**
 * En casi toda app ⌘S es «guardar»; acá no hay guardar —el `feedback.md` se
 * reescribe en cada cambio y no hay nada que confirmar— así que la tecla estaba
 * libre y es la que la mano busca cuando quiere «dejar la pantalla limpia». Hoy
 * la app no define ningún menú (`main.js` no llama a `Menu.setApplicationMenu`),
 * de modo que no hay ningún acelerador del sistema con el que competir. El día
 * que se agregue un menú con un ítem en ⌘S, el que lo agregue se va a enterar
 * acá: los dos atajos se registran en un solo lugar y este comentario es el
 * aviso.
 *
 * **Lo que NO puede pasar es quedar encerrado.** Con las dos columnas plegadas y
 * sin ninguna pista en pantalla, volver sería adivinar un atajo; por eso cada
 * columna plegada deja una franja de 16 px que es un botón —se ve, se toca y su
 * `title` dice la tecla—, y los dos galones de la cabecera del visor están
 * siempre a la vista para plegar con el mouse sin saber ninguna tecla.
 *
 * ## En una pantalla angosta, un costado a la vez
 *
 * Abierta desde un iPad parado o un celular (ver `tactil.css`) las tres
 * columnas no entran, y el mecanismo es el mismo —`sin-clases` y `sin-panel`—
 * con otra regla para decidir: hay a lo sumo un costado abierto, y abrir uno
 * cierra el otro. En el iPad parado los costados siguen siendo columnas; en el
 * celular son hojas que suben desde abajo, con una barra para elegir cuál.
 *
 * En un iPad acostado y angosto con un video horizontal hay una cuarta,
 * `cajon`: los comentarios siguen siendo su columna, como en `tres`, y las
 * clases son un cajón que se abre desde el borde encima del video y se cierra
 * al elegir una o al tocar afuera. Con tres columnas fijas en 1024 px el video
 * se quedaba con un 15 % de la pantalla, y la lista de clases es de ir y
 * volver, no de tener abierta.
 *
 * **Cuál regla manda lo dice la hoja de estilos, no este archivo.** El CSS
 * escribe `--costados` —`tres`, `cajon`, `uno` u `hojas`— en `.vista-revision`
 * según el ancho y la forma del video, y acá se lee. Así los cortes viven en un solo lugar: con un
 * `matchMedia` acá habría dos copias de cada número de píxeles, y el día que
 * se mueva uno la pantalla mostraría hojas mientras este archivo cree que hay
 * tres columnas.
 *
 * **Lo que se elige en una pantalla angosta no se guarda.** `ajustes.json` es
 * el de la Mac —el iPad lo lee y lo escribe por el puente—, y lo que guarda es
 * la postura del escritorio. Que abrir las clases en el teléfono dejara la Mac
 * con los comentarios plegados a la mañana siguiente sería una preferencia
 * cambiada por un gesto que no era una preferencia.
 */

import { $ } from './chrome.js';
import { estado } from './estado.js';

/**
 * Hasta dónde se deja estirar cada columna, en píxeles.
 *
 * **Es una copia de la tabla de `engine/ajustes.js`, y no se puede evitar.** La
 * ventana corre con `sandbox: true` y sin Node, así que no puede importar del
 * motor, y el recorte tiene que pasar mientras se arrastra —cuadro a cuadro—,
 * no después de ir y volver por el puente. Un test compara las dos tablas, de
 * modo que cambiar un número de un solo lado falla en vez de quedar en una
 * ventana que ofrece un ancho que el disco después recorta sin avisar.
 *
 * Los mínimos son el ancho abajo del cual la columna deja de servir: 170 px es
 * lo que necesita un nombre de clase para decir algo más que el número del
 * principio, y 300 px lo que mide el redactor con sus botones al lado sin que
 * se apilen. Los máximos no cuidan a la columna, cuidan al video.
 */
export const ANCHOS = {
    clases: { minimo: 170, maximo: 420, porDefecto: 232 },
    comentarios: { minimo: 300, maximo: 620, porDefecto: 376 }
};

/**
 * Un ancho pedido, recortado a lo que esa columna admite.
 *
 * Solo números, igual que en el motor: lo que llega de `ajustes.json` puede ser
 * `null`, y `Number(null)` es 0, que recortado da la columna más angosta
 * posible en vez del ancho de fábrica.
 */
export function anchoValido(cual, px) {
    const limites = ANCHOS[cual];
    if (!limites) return 0;
    const n = typeof px === 'number' ? Math.round(px) : NaN;
    if (!Number.isFinite(n)) return limites.porDefecto;
    return Math.max(limites.minimo, Math.min(n, limites.maximo));
}

/** Si cada columna está a la vista y cuánto mide. Arranca de `ajustes.json`. */
const sesion = {
    clases: true,
    comentarios: true,
    onda: true,
    anchoClases: ANCHOS.clases.porDefecto,
    anchoComentarios: ANCHOS.comentarios.porDefecto
};

/** La clave de `sesion` donde vive el ancho de cada columna. */
const CLAVE_ANCHO = { clases: 'anchoClases', comentarios: 'anchoComentarios' };

/**
 * Cuál de los dos costados está abierto en una pantalla angosta: `clases`,
 * `comentarios` o `null`. Vive aparte de `sesion` porque no se guarda.
 */
let lado = null;

/** El último `--costados` que se leyó, para enterarse cuando cambia. */
let modoVisto = 'tres';

/** `tres`, `cajon`, `uno` u `hojas`: lo decide `tactil.css`. */
function modo() {
    const vista = $('#vista-revision');
    return (vista && getComputedStyle(vista).getPropertyValue('--costados').trim()) || 'tres';
}

/** Si la columna de comentarios es la de la postura guardada, como en la Mac. */
function comentariosComoSiempre() {
    return modoVisto === 'tres' || modoVisto === 'cajon';
}

/** Si la columna de comentarios está a la vista, que es dónde va el redactor. */
function comentariosAbiertos() {
    if (comentariosComoSiempre()) return sesion.comentarios;
    // En el celular el redactor es una hoja propia, aunque la de comentarios
    // esté arriba: adentro de ella quedaría detrás del teclado.
    return modoVisto === 'uno' && lado === 'comentarios';
}

/**
 * Dónde se dibuja el redactor: adentro del panel o sobre la línea de tiempo.
 *
 * **Es el MISMO nodo en los dos lados.** No hay un segundo redactor compacto:
 * se mueve el `#redactor` de siempre de un padre al otro, así que lo escrito,
 * las fichas de lo adjunto, el cuadro capturado y los escuchadores de soltar
 * archivos viajan con él porque son él. Dos redactores
 * en paralelo serían dos textos distintos para el mismo comentario, y el que
 * perdiera la carrera se guardaría sin que nadie lo haya escrito.
 *
 * Lo único que NO viaja con el nodo es el foco: el navegador lo suelta en
 * cuanto el campo deja de estar en la página, y mover un nodo que ya estaba
 * puesto es sacarlo y volverlo a poner. De devolverlo se encarga `aplicar`.
 */
export function ubicarRedactor() {
    const nodo = $('#redactor');
    const host = $('#redactor-compacto');
    if (!nodo || !host) return;

    // A pantalla completa la columna de comentarios no está —la esconde el CSS
    // de `cine.css`, sin tocar `sesion`— así que el redactor tiene que irse
    // abajo aunque el editor la tenga abierta. Sin esto, escribir un comentario
    // en pantalla completa pone la caja adentro de una columna invisible: el
    // dictado graba, el texto se guarda, y en la pantalla no pasa nada.
    const compacto = !comentariosAbiertos() || estado.cine;
    // Un comentario guardado se edita en su lugar de la lista, donde estaba su
    // tarjeta: abrirlo arriba de todo lo sacaría de entre los que tiene al
    // lado, y en una versión con quince comentarios, de la vista. Uno nuevo va
    // arriba de las tarjetas, que es su sitio de siempre.
    const tarjeta = !compacto && estado.editando
        ? $(`#comentarios > .comentario[data-id="${CSS.escape(estado.editando)}"]`)
        : null;
    const destino = compacto ? host : (tarjeta ? $('#comentarios') : $('.bloque-video .bloque-cuerpo'));
    const antes = compacto ? null : (tarjeta || $('#comentarios'));
    if (nodo.parentElement !== destino || nodo.nextElementSibling !== antes) destino.insertBefore(nodo, antes);

    // La franja de abajo solo existe cuando hay algo que redactar: vacía sería
    // una barra que le come alto al video para no decir nada.
    host.hidden = !(compacto && estado.redactando);
}

/**
 * Escribe los dos anchos en la grilla.
 *
 * **No toca `--clases-ancho` sino `--clases-elegido`**, y la diferencia es lo
 * que deja convivir el arrastre con el plegado. Un estilo en línea le gana a
 * cualquier regla de hoja, así que escribir `--clases-ancho` acá dejaría a
 * `.sin-clases` sin efecto: ⌘S pasaría a no plegar nada. Con una variable
 * aparte, la hoja sigue decidiendo —`--clases-ancho` vale el elegido, o la
 * franja cuando está plegada— y acá solo se le pasa el número.
 */
function medidas() {
    const vista = $('#vista-revision');
    vista.style.setProperty('--clases-elegido', `${sesion.anchoClases}px`);
    vista.style.setProperty('--panel-elegido', `${sesion.anchoComentarios}px`);
}

/**
 * Pone en la pantalla lo que dice `sesion`, sin perder lo que se está
 * escribiendo.
 *
 * **Quién tiene el cursor se anota ANTES de tocar las clases**, y no es
 * prolijidad: `sin-panel` esconde por CSS todo lo que haya adentro de la
 * columna, y el redactor todavía está adentro cuando eso pasa. Un campo que
 * deja de estar a la vista pierde el foco en el acto, y mudarlo de padre lo
 * pierde otra vez, así que preguntarlo después de cualquiera de las dos cosas
 * contesta siempre «nadie». Pasó, y así se ve: ⌘E a mitad de una frase dejaba
 * la caja puesta, con el texto adentro y el cursor en ninguna parte, y la letra
 * siguiente se perdía.
 *
 * Para volver alcanza con `focus()`: la selección se la guarda el campo y
 * sobrevive al blur, así que el cursor reaparece entre las mismas dos letras.
 */
function aplicar() {
    const campo = $('#redactor-texto');
    const escribiendo = document.activeElement === campo;

    const vista = $('#vista-revision');
    const tres = modoVisto === 'tres';
    const clases = tres ? sesion.clases : lado === 'clases';
    const comentarios = comentariosComoSiempre() ? sesion.comentarios : lado === 'comentarios';
    vista.classList.toggle('sin-clases', !clases);
    vista.classList.toggle('sin-panel', !comentarios);
    vista.classList.toggle('sin-onda', !sesion.onda);
    medidas();

    // El `title` cambia con el estado porque es la única parte de la interfaz
    // que puede enseñar el atajo, y «Ocultar» cuando ya está oculto lo enseña
    // mal.
    $('#plegar-clases').title = clases
        ? 'Ocultar las clases (⌘S)'
        : 'Mostrar las clases (⌘S)';
    $('#plegar-panel').title = comentarios
        ? 'Ocultar los comentarios (⌘E)'
        : 'Mostrar los comentarios (⌘E)';
    for (const boton of document.querySelectorAll('#hojas [data-hoja]')) {
        boton.setAttribute('aria-pressed', String(boton.dataset.hoja === (lado || 'video')));
    }
    const onda = $('#btn-onda');
    onda.setAttribute('aria-pressed', String(sesion.onda));
    onda.title = sesion.onda ? 'Ocultar la forma de onda (⌘B)' : 'Mostrar la forma de onda (⌘B)';

    ubicarRedactor();
    if (escribiendo) campo.focus();
}

async function recordar() {
    if (!estado.ajustes || modoVisto !== 'tres') return;
    estado.ajustes = await window.rv.ajustesParchear({
        paneles: {
            clases: sesion.clases,
            comentarios: sesion.comentarios,
            onda: sesion.onda,
            anchoClases: sesion.anchoClases,
            anchoComentarios: sesion.anchoComentarios
        }
    });
}

/**
 * Vuelve a dibujar lo que dice `sesion`, sin cambiar nada.
 *
 * La usa `cine.js` al entrar y salir de pantalla completa: ahí no cambió
 * ninguna preferencia, pero sí cambió dónde tiene que estar el redactor.
 */
export function refrescar() {
    aplicar();
}

export function alternar(cual) {
    if (!(cual in sesion)) return;
    const propia = cual === 'onda' || (cual === 'comentarios' && comentariosComoSiempre());
    if (modoVisto !== 'tres' && !propia) {
        lado = lado === cual ? null : cual;
        aplicar();
        return;
    }
    sesion[cual] = !sesion[cual];
    aplicar();
    recordar();
}

/**
 * La pantalla cambió de ancho —se giró el iPad, se achicó la ventana del
 * navegador— y puede que de regla.
 *
 * Al pasar a un costado por vez se arranca de lo que dice la postura guardada,
 * con los comentarios primero: son donde se escribe, y revisar es escribir.
 * En el celular se arranca sin ninguna hoja, que es mirar el cuadro. De vuelta
 * en tres columnas, `sesion` sigue intacta y se vuelve a pintar tal cual.
 */
function mirarModo() {
    const ahora = modo();
    if (ahora === modoVisto) return;
    modoVisto = ahora;
    // El cajón arranca cerrado: se abre para ir a otra clase, no para mirar.
    if (ahora === 'uno') lado = sesion.comentarios ? 'comentarios' : (sesion.clases ? 'clases' : null);
    else lado = null;
    aplicar();
}

/**
 * `⌘S`, `⌘E` y `⌘B`: las clases, los comentarios y la forma de onda.
 *
 * `⌘W` habría sido la letra de la onda y no se puede: es «cerrar ventana» en
 * el menú que macOS le pone a la app por defecto.
 *
 * **No respetan `enCampoDeTexto`, y es a propósito.** La guarda existe para que
 * escribir la palabra «idea» adentro de un comentario no abra otro comentario,
 * y eso solo pasa con letras sueltas: un ⌘S no deja ninguna letra en el campo,
 * así que no hay nada que proteger. Al revés, el caso que el editor pidió es
 * justamente ese —estar escribiendo y querer ver la imagen más grande—, y una
 * guarda acá convertiría el atajo en uno que funciona a veces, que es peor que
 * no tenerlo.
 *
 * **Solo ⌘, nunca Ctrl**, aunque el resto de la app acepte los dos. En macOS
 * `⌃E` es «al final del renglón» y `⌃A` «al principio» dentro de cualquier
 * campo de texto, y como esto corre también mientras se escribe, atajar `⌃E`
 * rompería el movimiento del cursor en la caja de comentarios para ganar un
 * atajo duplicado. Esta app es de macOS —se empaqueta en `.pkg` arm64 y guarda
 * en `Library/Application Support`—, así que no hay Windows donde ⌘ no exista.
 *
 * Con Shift tampoco: `⇧⌘S` es «guardar como» en todas partes y no hay por qué
 * quedarse con una combinación que nadie quiso para esto.
 */
export function teclas(evento) {
    if (!evento.metaKey || evento.altKey || evento.shiftKey) return false;
    if ($('#vista-revision').hidden) return false;

    const cual = { s: 'clases', e: 'comentarios', b: 'onda' }[String(evento.key).toLowerCase()];
    if (!cual) return false;
    alternar(cual);
    return true;
}

/**
 * El borde de una columna, agarrable con el mouse.
 *
 * **La caja de la grilla se mide una sola vez, al apretar.** Los bordes de
 * afuera no se mueven mientras se arrastra —la grilla ocupa el ancho de la
 * ventana entera— así que lo único que cambia es dónde está el dedo; medir en
 * cada movimiento sería pedir un reflow por cuadro para recibir siempre el
 * mismo número.
 *
 * **El movimiento se escucha en la ventana y no en el tirador**, aunque se pida
 * la captura del puntero. La captura es lo que mantiene el cursor de arrastre y
 * evita que el video se lleve los eventos, pero `setPointerCapture` tira
 * `NotFoundError` si el puntero se levantó entre medio, y un arrastre que se
 * corta a la mitad porque falló algo cosmético es peor que uno sin cursor
 * bonito. Escuchando en la ventana, la captura puede fallar y el arrastre sigue
 * andando.
 *
 * Solo se guarda al soltar: `ajustes.json` se escribe entero cada vez, y
 * hacerlo sesenta veces por segundo sería escribir el disco todo el arrastre
 * para terminar con el único valor que importaba, el último.
 */
function agarrar(cual, tirador) {
    const clave = CLAVE_ANCHO[cual];

    tirador.addEventListener('pointerdown', evento => {
        if (evento.button !== 0) return;
        // Sin esto, apretar sobre el tirador le saca el foco al comentario que
        // se está escribiendo, y el borrador queda con el cursor en ninguna
        // parte justo cuando lo que se quería era verlo más ancho.
        evento.preventDefault();

        const vista = $('#vista-revision');
        const caja = vista.getBoundingClientRect();
        vista.classList.add('redimensionando');
        tirador.classList.add('is-tirando');
        try { tirador.setPointerCapture(evento.pointerId); } catch (e) { /* ver arriba */ }

        const mover = e => {
            const px = cual === 'clases' ? e.clientX - caja.left : caja.right - e.clientX;
            sesion[clave] = anchoValido(cual, px);
            medidas();
        };
        const soltar = () => {
            window.removeEventListener('pointermove', mover);
            vista.classList.remove('redimensionando');
            tirador.classList.remove('is-tirando');
            recordar();
        };

        window.addEventListener('pointermove', mover);
        window.addEventListener('pointerup', soltar, { once: true });
        window.addEventListener('pointercancel', soltar, { once: true });
    });

    // Doble clic vuelve al ancho de fábrica. Es la salida para el que arrastró
    // de más y no sabe en qué número estaba: el ancho no se muestra en ninguna
    // parte, así que sin esto volver atrás es tantear.
    tirador.addEventListener('dblclick', () => {
        sesion[clave] = ANCHOS[cual].porDefecto;
        medidas();
        recordar();
    });
}

/**
 * El canvas de dibujo, vuelto a medir cada vez que la imagen cambia de tamaño.
 *
 * Es la parte delicada de todo esto. El `<canvas>` se estira al 100 % del
 * lienzo por CSS, pero sus píxeles —`canvas.width` y `canvas.height`— son un
 * número que hay que escribir a mano, y es contra ese número que se pintan los
 * trazos. Plegar una columna ensancha la del medio, y la imagen cambia de
 * tamaño **sin que la ventana cambie de tamaño**: `dibujo.js` ya se remide solo
 * en el `resize` de la ventana, pero ese `resize` nunca llega.
 *
 * Conviene ser exacto con qué se rompe, porque la respuesta no es la que uno
 * teme. El trazo **no se corre de la imagen**: se guarda de 0 a 1 y el lienzo
 * tiene la proporción del render, así que el bitmap viejo se estira sobre la
 * caja nueva sin deformarse y el círculo sigue rodeando el logo. Lo que se
 * pierde es la resolución: queda el dibujo de 800 px agrandado a 1140, blando y
 * pastoso sobre una imagen nítida. Y el PNG que recibe Claude sale igual de
 * bien, porque `dibujo.componer` lo pinta a la resolución del render y no desde
 * la pantalla. O sea que esto es nitidez, no exactitud; se verificó midiendo
 * dónde cae la tinta antes y después de plegar, y cae en el mismo punto de la
 * imagen hasta la cuarta decimal.
 *
 * Igual se remide, y no es cosmético: un dibujo borroso encima de un cuadro
 * nítido se lee como que el trazo quedó mal puesto, y ese es justo el error que
 * el editor no puede tener que descartar a ojo cada vez que pliega un panel.
 *
 * Se mira el lienzo con un `ResizeObserver` y se le avisa con el mismo `resize`
 * que ya escucha, en vez de llamar a la medición desde cada sitio que pliega
 * algo. Dos razones: hay un solo camino para «volver a medir» —dos se
 * desincronizan el día que alguien agregue una tercera cosa que mueva el
 * video— y así quedan cubiertas también las causas que no son de acá, como la
 * franja del redactor compacto apareciendo abajo o la barra de arriba creciendo
 * un renglón.
 *
 * No hay bucle posible: lo único que cambia la medición son los píxeles del
 * canvas, y el canvas está `position: absolute; inset: 0`, así que no puede
 * mover al lienzo que lo contiene. Y lo otro que escucha ese `resize` —el menú
 * del `@`— se cierra, que es lo correcto: está anclado a mano debajo de un
 * campo que acaba de cambiar de lugar.
 */
function vigilarElLienzo() {
    new ResizeObserver(() => window.dispatchEvent(new Event('resize'))).observe($('#lienzo'));
}

export function wire() {
    const guardados = (estado.ajustes && estado.ajustes.paneles) || {};
    sesion.clases = guardados.clases !== false;
    sesion.comentarios = guardados.comentarios !== false;
    sesion.onda = guardados.onda !== false;
    sesion.anchoClases = anchoValido('clases', guardados.anchoClases);
    sesion.anchoComentarios = anchoValido('comentarios', guardados.anchoComentarios);

    // Los dos galones de la cabecera y las dos franjas hacen lo mismo: el galón
    // está a la vista con la columna abierta y la franja con la columna
    // plegada, así que entre los dos siempre hay un botón para cada sentido.
    $('#plegar-clases').addEventListener('click', () => alternar('clases'));
    $('#plegar-panel').addEventListener('click', () => alternar('comentarios'));
    $('#franja-clases').addEventListener('click', () => alternar('clases'));
    $('#franja-panel').addEventListener('click', () => alternar('comentarios'));
    $('#btn-onda').addEventListener('click', () => alternar('onda'));

    agarrar('clases', $('#tirador-clases'));
    agarrar('comentarios', $('#tirador-panel'));

    // La barra de las hojas del celular. «Video» es ninguna hoja: el cuadro y
    // los mandos, que es la pantalla de siempre.
    for (const boton of document.querySelectorAll('#hojas [data-hoja]')) {
        boton.addEventListener('click', () => {
            lado = boton.dataset.hoja === 'video' ? null : boton.dataset.hoja;
            aplicar();
        });
    }
    // En el celular, elegir una clase es querer verla: la hoja baja sola y
    // queda el video. Con ⌘ o ⇧ se está eligiendo varias, y la hoja se queda.
    // El cajón del iPad acostado, igual: está encima del video que se eligió.
    $('#clases-lista').addEventListener('click', e => {
        if (!['hojas', 'cajon'].includes(modoVisto) || e.metaKey || e.shiftKey || !e.target.closest('.clase')) return;
        lado = null;
        aplicar();
    });
    // Y se cierra tocando afuera, como cualquier cajón: abierto tapa la mitad
    // del cuadro, y buscar el borde para cerrarlo es un viaje de más.
    document.addEventListener('pointerdown', e => {
        if (modoVisto !== 'cajon' || lado !== 'clases') return;
        if (e.target.closest('#clases, #plegar-clases, .menu-clases')) return;
        lado = null;
        aplicar();
    }, true);

    vigilarElLienzo();
    mirarModo();
    // Un `resize` por cuadro como mucho: girar el iPad o arrastrar el borde
    // de la ventana manda decenas, y cada lectura de `--costados` recalcula
    // estilos.
    let pendiente = 0;
    window.addEventListener('resize', () => {
        if (pendiente) return;
        pendiente = requestAnimationFrame(() => {
            pendiente = 0;
            mirarModo();
        });
    });
    aplicar();
}
