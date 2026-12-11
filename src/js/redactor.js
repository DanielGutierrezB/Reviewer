'use strict';
/**
 * redactor.js — Escribir un comentario nuevo, en el panel y no sobre el video.
 *
 * Empezó siendo una caja que se abría centrada encima del reproductor y se fue
 * por lo que pasa a los diez segundos de usarla: uno abre la caja para describir
 * algo, se da cuenta de que señalarlo es más rápido que contarlo, y el video
 * está tapado por la caja. Describir y señalar son el mismo gesto partido en
 * dos, y la interfaz tiene que dejar hacer los dos a la vez.
 *
 * Acá adentro el redactor es una tarjeta más de la columna —el mismo ancho, el
 * mismo recuadro— que aparece arriba de las que ya están. El video queda entero
 * y se puede dibujar encima mientras se escribe: cada trazo se anota solo en
 * «con el dibujo encima».
 *
 * **Con el panel de la derecha plegado (⌘E) la caja se muda a una franja encima
 * de la línea de tiempo**, y sigue siendo esta misma: el nodo se mueve de padre
 * y lo acuesta el CSS (ver `paneles.js` y la sección compacta de
 * `comentarios.css`). No hay un segundo redactor, y no puede haberlo: dos cajas
 * capaces de tener texto distinto para el mismo comentario es el peor resultado
 * posible, porque la que pierde se guarda sin que nadie haya escrito eso. Por lo
 * mismo, todo lo de acá abajo —`sesion`, el cursor recordado, los adjuntos del
 * borrador— no sabe en qué lado de la pantalla está dibujado, y no tiene que
 * saberlo.
 *
 * **Tiene la forma de un compositor de chat**: arriba, en fichas chicas, lo
 * que va adjunto; abajo, el campo, que crece con el texto, con lo justo al
 * lado —la cámara, dictar, mejorar la redacción y mandar—. Fue una caja de casi
 * 700 px con una sección «Archivos para Claude» que explicaba en un párrafo
 * cómo adjuntar; ahora vacía es un renglón, y crece solo cuando hay algo.
 *
 * **Adjuntar es soltar encima del texto, o pegar.** Al entrar un archivo se
 * escriben dos cosas que son la misma: su referencia en el texto, donde está
 * el cursor —es el mismo token que deja el menú del `@`—, y su ficha arriba.
 * Una dice de cuál se habla y dónde; la otra, qué viaja.
 *
 * Las dos mitades NO se atan en el otro sentido: borrar la referencia del
 * texto deja el archivo adjunto. Lo que reescribe el texto entero —el dictado,
 * «Mejorar la redacción»— no puede llevarse un archivo de rebote porque el
 * modelo cambió una frase de lugar, y adjuntar algo sin nombrarlo también es
 * un comentario válido («mirá la referencia»). Sacar la FICHA sí se lleva su
 * referencia del texto: una mención a un archivo que ya no va le llegaría a
 * Claude como «una referencia que ya no está adjunta» en una frase que el
 * editor cree haber dejado bien.
 *
 * **El cuadro se captura con la cámara, y no viene puesto.** El comentario ya
 * viaja con su timecode, y del timecode Claude saca qué está pasando ahí
 * mirando el plan, sin gastar la lectura de una imagen en cada comentario. La
 * captura queda para cuando el cuadro ES el comentario —un encuadre, un color,
 * algo que hay que señalar—, y se pone sola en el único caso donde no tiene
 * alternativa: si hay un dibujo encima, porque un trazo sin la imagen debajo
 * no se entiende. Su ficha aparece arriba, que es como se ve que pasó, y la ✕
 * la saca.
 */

import { $ } from './chrome.js';
import { estado, fps } from './estado.js';
import * as fmt from './formato.js';
import * as iconos from './iconos.js';
import * as reproductor from './reproductor.js';
import * as dibujo from './dibujo.js';
import * as dictado from './dictado.js';
import * as adjuntos from './adjuntos.js';
import * as campoMenciones from './menciones-campo.js';
import * as campoPastillas from './campo-pastillas.js';
import * as menu from './menu-arroba.js';
import * as paneles from './paneles.js';

/**
 * Quien escucha. Lo pone `app.js`.
 *
 * `cambioEdicion` avisa que empezó o terminó la edición de un comentario
 * guardado, para que su tarjeta se esconda o vuelva a aparecer.
 */
export const al = { guardar: () => {}, cambioEdicion: () => {} };

const sesion = {
    t: 0,
    tHasta: null,
    // El texto con el que se abrió: vacío para uno nuevo, el guardado para uno
    // que se edita. Es contra lo que se mide si hay algo que se perdería.
    base: '',
    // Si la casilla del cuadro la tildó un trazo y no el editor. Sirve para
    // destildarla sola cuando el dibujo se deshace entero: el cuadro estaba
    // ahí para sostener el dibujo, y sin dibujo nadie lo pidió.
    cuadroAuto: false
};

/**
 * Dónde quedó el cursor la última vez que el campo lo tuvo.
 *
 * `null` quiere decir «nunca se tocó», y entonces una mención va al FINAL del
 * texto y no al principio: el caso típico es dictar la frase entera y después
 * tocar la miniatura, y meter la referencia antes de la primera palabra parte
 * lo que ya estaba escrito.
 */
let cursorRecordado = null;

export function abierto() {
    return estado.redactando;
}

/**
 * «Hay un comentario a medio escribir», en los dos lugares donde se lee: en
 * `estado`, para `paneles.js`, y en el `<body>`, para `cine.css`, que con la
 * caja abierta deja los controles a la vista a pantalla completa. Una sola
 * función para las dos cosas, o un camino que se olvide de una deja la caja
 * desvaneciéndose a los pocos segundos con el texto adentro.
 */
function marcarAbierto(si) {
    estado.redactando = si;
    document.body.toggleAttribute('data-redactando', si);
}

export function cuando() {
    return { t: sesion.t, tHasta: sesion.tHasta };
}

/** El id del comentario guardado que se está editando, o `null` si es uno nuevo. */
export function editando() {
    return estado.redactando ? estado.editando : null;
}

/**
 * Si cerrar ahora perdería algo: texto que no estaba, o un dibujo empezado
 * para un comentario nuevo.
 */
function hayAlgoSinGuardar() {
    if (!estado.redactando) return false;
    if ($('#redactor-texto').value.trim() !== sesion.base.trim()) return true;
    return !estado.editando && (dibujo.hayTrazos() || adjuntos.hayEnBorrador() > 0);
}

/** La cabecera: de qué comentario se trata y cuándo es. */
function pintarCuando() {
    const tc = sesion.tHasta
        ? `${fmt.timecode(sesion.t, fps())} → ${fmt.timecode(sesion.tHasta, fps())}`
        : fmt.timecode(sesion.t, fps());
    $('#redactor-cuando').textContent = estado.editando ? `${estado.editando} · ${tc}` : tc;
    // La flecha de mandar no dice qué hace, así que lo dicen la etiqueta y el
    // globito: con uno guardado abierto, mandar es reemplazarlo.
    const guardar = $('#redactor-guardar');
    guardar.setAttribute('aria-label', estado.editando ? 'Guardar' : 'Comentar');
    guardar.title = estado.editando
        ? 'Guardar los cambios (↵). Salto de línea: ⇧↵'
        : 'Comentar (↵). Salto de línea: ⇧↵';
}

/**
 * Lo que el menú del `@` ofrece mientras se redacta: la tira del borrador.
 *
 * Desde el mismo `estadoDelBorrador` que numera las fichas, a propósito: si
 * cada lado armara el suyo, el menú podría ofrecer «3» para lo que la ficha
 * dice «2», que es el modo de falla que toda la numeración vino a matar.
 */
export function candidatosDelBorrador() {
    return adjuntos.tiraBorrador(adjuntos.estadoDelBorrador())
        .map(i => ({ ...i, detalle: i.uso ? (adjuntos.usos()[i.uso] || {}).corto : 'de este comentario' }));
}

/**
 * Escribe referencias en el texto, donde está el cursor, y deja el cursor
 * después de la última para seguir la frase.
 *
 * Si el campo no tiene el foco —se soltó un archivo, se tocó una ficha— va
 * donde había quedado el cursor la última vez, y si nunca se tocó, al final.
 */
function nombrar(tokens) {
    const campo = $('#redactor-texto');
    let donde = document.activeElement === campo
        ? campo.selectionStart
        : campoMenciones.dondeCae(campo.value.length, cursorRecordado);
    let texto = campo.value;
    for (const token of tokens) {
        const r = campoMenciones.insertar(texto, donde, token);
        texto = r.texto;
        donde = r.cursor;
    }
    campo.value = texto;
    campo.focus();
    campo.setSelectionRange(donde, donde);
    cursorRecordado = donde;
}

/** Saca del texto las referencias a algo que dejó de ir adjunto. */
function desnombrar(tokens) {
    const campo = $('#redactor-texto');
    let texto = campo.value;
    for (const token of tokens) texto = campoMenciones.quitar(texto, token);
    if (texto !== campo.value) campo.value = texto;
}

/**
 * Cómo se ve cada referencia adentro del campo.
 *
 * Las de un adjunto, en su pastilla violeta con el principio del nombre; el
 * cuadro y el dibujo, con su nombre a secas. Las del curso usan el chip de
 * mención de siempre, el mismo de las tarjetas. El número va en el `title`:
 * es el de la esquina de la ficha, y lo que se teclea con `@`.
 */
function comoSeVe(crudo) {
    if (!crudo.startsWith('adjunto/')) {
        return { etiqueta: campoMenciones.abreviar(campoMenciones.etiquetaDe(crudo, [])), clase: 'mencion', title: crudo };
    }
    const nombre = crudo.slice('adjunto/'.length);
    const item = candidatosDelBorrador().find(i => i.token === `@[${crudo}]`);
    if (!item) {
        return { etiqueta: campoMenciones.cortito(nombre), clase: 'pastilla-adjunto is-colgada', title: `${nombre} — ya no va adjunto` };
    }
    const que = item.clave === 'cuadro' ? 'el cuadro' : item.clave === 'dibujo' ? 'el cuadro con el dibujo' : nombre;
    return { etiqueta: campoMenciones.cortito(nombre), clase: 'pastilla-adjunto', title: `${item.numero}. ${que}` };
}

/**
 * Mete el token elegido en el menú, reemplazando lo que se tecleó (`@2`).
 *
 * El menú dice dónde estaba la consulta adentro de UN nodo de texto (ver
 * `menu-arroba.leer`); acá se lleva a posiciones del texto guardado y el resto
 * es la misma aritmética de string de siempre.
 */
export function elegirDelMenu(item, donde) {
    const campo = $('#redactor-texto');
    const desde = donde.nodoTexto ? campoPastillas.posicionDe(campo, donde.nodoTexto, donde.desde) : donde.desde;
    const hasta = donde.nodoTexto ? campoPastillas.posicionDe(campo, donde.nodoTexto, donde.hasta) : donde.hasta;
    const sinConsulta = campo.value.slice(0, desde) + campo.value.slice(hasta);
    const r = campoMenciones.insertar(sinConsulta, desde, item.token);
    campo.value = r.texto;
    campo.focus();
    campo.setSelectionRange(r.cursor, r.cursor);
    cursorRecordado = r.cursor;
}

/**
 * La miniatura de lo que se va a adjuntar, sacada de lo que se está viendo.
 *
 * Es solo para mirar: con un render, el PNG que se guarda lo arma ffmpeg desde
 * el archivo original, a resolución completa y sin pasar por el proxy. Acá lo
 * único que importa es que el editor vea cuál es el cuadro antes de mandarlo.
 *
 * Puede salir en blanco —`drawImage` sobre un `<video>` devuelve transparente
 * cuando la ventana no está componiendo, sin tirar ningún error—, así que se
 * mira una esquina del resultado y, si no hay nada, se devuelve `null` y la
 * ficha se queda con el ícono de la cámara. Una miniatura negra miente más que
 * ninguna miniatura.
 *
 * La del dibujo es la misma con los trazos encima, pintados por `pintarEn`, el
 * mismo que los pinta en la pizarra y en el PNG que recibe Claude.
 */
function miniatura(conDibujo = false) {
    const { el, ancho, alto } = reproductor.imagen();
    if (!ancho) return null;
    try {
        const c = document.createElement('canvas');
        c.width = 192;
        c.height = Math.max(1, Math.round(192 * alto / ancho));
        const ctx = c.getContext('2d');
        ctx.drawImage(el, 0, 0, c.width, c.height);
        if (!ctx.getImageData(0, 0, 1, 1).data[3]) return null;
        if (conDibujo) dibujo.pintarEn(ctx, dibujo.trazos(), c.width, c.height);
        return c.toDataURL('image/jpeg', 0.7);
    } catch (e) {
        return null;
    }
}

/** Repinta la cámara y las fichas del cuadro y del dibujo con lo que hay ahora. */
export function pintarAdjuntos() {
    if (!estado.redactando) return;

    const cuadro = $('#redactor-cuadro');
    const conTrazos = dibujo.hayTrazos();
    if (conTrazos) {
        // Dibujar encima SÍ es pedir el cuadro: un trazo sin la imagen debajo
        // no se entiende. Es la única vez que se captura solo.
        if ($('#redactor-dibujo').checked && !cuadro.checked) {
            cuadro.checked = true;
            sesion.cuadroAuto = true;
        }
    } else {
        // Si se limpió el dibujo, el próximo vuelve a ir con su cuadro: el
        // «sin dibujo» era de un dibujo que ya no existe.
        $('#redactor-dibujo').checked = true;
        if (sesion.cuadroAuto) {
            cuadro.checked = false;
            sesion.cuadroAuto = false;
        }
    }

    // La ficha del cuadro no repite su timecode: es el del comentario, que ya
    // está escrito encima, y en la columna angosta es lo que no deja entrar
    // dos fichas por renglón.
    const conDibujo = conTrazos && $('#redactor-dibujo').checked;
    const n = dibujo.cuantos();
    adjuntos.ponerCaptura({
        cuadro: cuadro.checked ? { url: miniatura(), pie: null } : null,
        dibujo: conDibujo ? { url: miniatura(true), pie: n === 1 ? '1 trazo' : `${n} trazos` } : null
    });

    const camara = $('#redactor-camara');
    camara.setAttribute('aria-pressed', String(cuadro.checked));
    camara.title = cuadro.checked ? 'Sacar el cuadro' : 'Capturar este cuadro';

    // La tira numerada cuenta el cuadro y el dibujo, así que sacar uno corre
    // los números de los adjuntos que siguen. Tiene que repintarse acá o la
    // ficha diría «3» para lo que ya es «2». Y las pastillas del texto miran
    // la misma tira para saber si lo que nombran sigue adjunto.
    adjuntos.pintarBorrador();
    campoPastillas.refrescar($('#redactor-texto'));
}

/**
 * La cámara: el cuadro va o no va.
 *
 * El dibujo se mueve con él en los dos sentidos. Sin cuadro no hay dónde
 * pegarlo, y capturar el cuadro con trazos encima es capturar lo que se ve,
 * que es el cuadro dibujado: si el editor había sacado el dibujo, la cámara es
 * cómo lo vuelve a poner.
 */
function ponerCuadro(si) {
    if (!si) desnombrar([adjuntos.tokenDe('cuadro'), adjuntos.tokenDe('dibujo')]);
    $('#redactor-cuadro').checked = si;
    $('#redactor-dibujo').checked = si;
    sesion.cuadroAuto = false;
    pintarAdjuntos();
}

/** La ✕ de la ficha del cuadro o del dibujo. */
function quitarCaptura(cual) {
    if (cual === 'cuadro') {
        ponerCuadro(false);
        return;
    }
    desnombrar([adjuntos.tokenDe('dibujo')]);
    $('#redactor-dibujo').checked = false;
    // El cuadro se queda: tiene su propia ficha y su propia ✕. Deja de ser
    // «del dibujo», así que limpiar la pizarra después ya no se lo lleva.
    sesion.cuadroAuto = false;
    pintarAdjuntos();
}

/**
 * Abre el redactor en un momento del video.
 *
 * **Si ya estaba abierto, no se vacía: se mueve.** Antes esto limpiaba el
 * campo siempre, así que apretar dos veces la tecla de comentar borraba lo que
 * uno llevaba escrito. Con `m` y `c` pasaba desapercibido; con la `i` —que es
 * mucho más fácil de repetir sin querer— se nota, y desde que el redactor
 * también lleva archivos pegados adentro, lo que se pierde ya no es una frase
 * sino una frase más tres adjuntos que hay que volver a buscar.
 *
 * Se eligió **conservar** y no «no hacer nada» porque las dos teclas tienen un
 * segundo trabajo además de abrir: `abrir({t, tHasta})` es también como la `O`
 * le pone la salida a un comentario que se está escribiendo. Si una segunda
 * llamada no hiciera nada, cerrar un tramo sobre el redactor abierto dejaría de
 * funcionar. Mover el momento y dejar el texto hace las dos cosas bien.
 *
 * Lo que sí se respeta es que un redactor NUEVO empieza limpio: lo que no se
 * hereda de un comentario al siguiente son los adjuntos, y por eso `cerrar`
 * vacía el borrador y esto no.
 */
export function abrir(donde) {
    if (!estado.version) return;
    reproductor.pausar();

    const seguia = estado.redactando;
    // Con un comentario guardado abierto, M no lo muda al cuadro de ahora: el
    // momento de uno que ya existe lo corrigen I y O, que llegan con `donde`.
    if (seguia && estado.editando && !donde) {
        $('#redactor-texto').focus();
        return;
    }
    const rango = donde || (reproductor.rangoHecho()
        ? { t: estado.rango.desde, tHasta: estado.rango.hasta }
        : { t: reproductor.tiempo(), tHasta: null });

    marcarAbierto(true);
    sesion.t = rango.t;
    sesion.tHasta = rango.tHasta;
    reproductor.marcarBorrador(rango);

    if (!seguia) {
        estado.editando = null;
        sesion.base = '';
        adjuntos.ponerGuardados(null);
        $('#redactor-texto').value = '';
        $('#redactor-cuadro').checked = false;
        $('#redactor-dibujo').checked = true;
        sesion.cuadroAuto = false;
        // Los archivos del comentario anterior no se heredan: adjuntar el logo
        // a un comentario y encontrárselo colgado del siguiente es peor que
        // tener que volver a soltarlo, porque se guardaría sin que nadie lo mire.
        adjuntos.vaciarBorrador();
        dictado.decir('redactor', '');
        $('[data-volver="redactor"]').hidden = true;
        cursorRecordado = null;
    }
    pintarCuando();
    mostrar();
}

/** Lo común a abrir uno nuevo y editar uno guardado: ponerlo en pantalla. */
function mostrar() {
    adjuntos.pintarBorrador();
    // En qué lado de la pantalla se dibuja lo decide `paneles.js`, y se decide
    // ANTES de mostrarlo: al revés se vería aparecer en el panel y saltar a la
    // franja de abajo en el mismo gesto.
    paneles.ubicarRedactor();
    $('#redactor').hidden = false;
    pintarAdjuntos();

    // Al panel y no a la tarjeta: con el redactor abierto arriba de la lista,
    // en una versión con quince comentarios podría quedar fuera de la vista.
    $('#redactor').scrollIntoView({ block: 'nearest' });
    $('#redactor-texto').focus();
}

/**
 * Abre un comentario guardado con los mismos controles que uno nuevo.
 *
 * Es este mismo redactor y no una edición aparte en la tarjeta: lo que se le
 * puede hacer a un comentario al escribirlo —dictarlo, mejorarle la redacción,
 * capturar el cuadro, dibujar encima, colgarle archivos— se le tiene que poder
 * hacer después, y dos lugares para lo mismo terminan haciendo cosas distintas.
 *
 * Devuelve `false` si no se abrió porque había otro a medio escribir: cambiar
 * de comentario no puede tirar lo que se estaba dictando.
 */
export function editar(c) {
    if (!estado.version || !c) return false;
    if (estado.redactando && estado.editando === c.id) {
        $('#redactor-texto').focus();
        return true;
    }
    if (hayAlgoSinGuardar()) {
        dictado.decir('redactor', 'Guardá o cancelá este antes de abrir otro.', 'mal');
        $('#redactor-texto').focus();
        return false;
    }
    reproductor.pausar();

    estado.editando = c.id;
    marcarAbierto(true);
    sesion.t = c.t;
    sesion.tHasta = c.tHasta;
    sesion.base = c.texto;
    sesion.cuadroAuto = false;
    reproductor.marcarBorrador({ t: c.t, tHasta: c.tHasta });

    $('#redactor-texto').value = c.texto;
    $('#redactor-cuadro').checked = Boolean(c.frame);
    $('#redactor-dibujo').checked = true;
    adjuntos.vaciarBorrador();
    adjuntos.ponerGuardados(c);
    dictado.decir('redactor', '');
    $('[data-volver="redactor"]').hidden = true;
    cursorRecordado = null;

    // Los trazos vuelven a la pizarra para poder seguir dibujando o borrar
    // alguno; el PNG compuesto que mostraba la tarjeta se saca de encima, o se
    // verían dos veces.
    dibujo.cargar(c.trazos);
    if (c.trazos && c.trazos.length) reproductor.mostrarDibujo(null);

    pintarCuando();
    al.cambioEdicion();
    mostrar();
    // El cabezal acaba de saltar al momento del comentario y el cuadro todavía
    // no llegó: la miniatura se rehace cuando llega, o mostraría el de antes.
    $('#video').addEventListener('seeked', pintarAdjuntos, { once: true });
    const campo = $('#redactor-texto');
    campo.setSelectionRange(campo.value.length, campo.value.length);
    return true;
}

export async function cerrar() {
    if (!estado.redactando) return;
    if (dictado.oyendo()) await dictado.parar();
    marcarAbierto(false);
    adjuntos.vaciarBorrador();
    reproductor.marcarBorrador(null);
    $('#redactor').hidden = true;
    if (estado.editando) {
        // Los trazos de un comentario guardado estaban en la pizarra para
        // retocarlos; si se quedaran, el próximo comentario nuevo saldría con
        // el dibujo de otro.
        estado.editando = null;
        adjuntos.ponerGuardados(null);
        dibujo.limpiar();
        pintarCuando();
        al.cambioEdicion();
    }
    // Y la franja de la línea de tiempo se va con él: una franja vacía le
    // seguiría robando alto a la imagen para no mostrar nada.
    paneles.ubicarRedactor();
}

/**
 * Suma archivos al comentario que se está escribiendo: su ficha arriba y su
 * referencia en el texto, donde está el cursor.
 *
 * El aviso dice el uso con el que entraron porque es el que nadie eligió: «para
 * mirar» es el error barato (ver `USO_PORDEFECTO` en el motor), pero si el
 * archivo es el logo que va adentro, el editor tiene que enterarse de que hay
 * que tocarlo.
 */
export function recibir(entradas) {
    const puestos = adjuntos.sumarAlBorrador(entradas);
    if (!puestos.length) return 0;
    nombrar(puestos.map(a => adjuntos.tokenDe(a.nombre)));
    dictado.decir('redactor', puestos.length === 1
        ? 'Adjunto para mirar. Si va tal cual, tocá «para mirar» en su ficha.'
        : `${puestos.length} adjuntos para mirar. Si alguno va tal cual, tocá «para mirar» en su ficha.`);
    return puestos.length;
}

/**
 * Lo que hay que guardar, o `null` si falta el texto.
 *
 * El PNG del dibujo se compone ACÁ y no después de cerrar: los trazos salen de
 * la pizarra, y si el editor sigue dibujando mientras se escribe el archivo, el
 * dibujo guardado no sería el que estaba cuando apretó Comentar.
 */
export async function recoger() {
    const texto = $('#redactor-texto').value.trim();
    if (!texto) {
        dictado.decir('redactor', 'Escribí o dictá qué cambiar.', 'mal');
        $('#redactor-texto').focus();
        return null;
    }

    const conDibujo = dibujo.hayTrazos() && $('#redactor-dibujo').checked;
    return {
        editando: estado.editando,
        guardados: adjuntos.cambiosGuardados(),
        t: sesion.t,
        tHasta: sesion.tHasta,
        texto,
        trazos: conDibujo ? dibujo.trazos() : null,
        adjuntos: adjuntos.recogerBorrador(),
        conCuadro: $('#redactor-cuadro').checked,
        png: conDibujo ? await dibujo.componer(estado.version.media.ancho, estado.version.media.alto) : null
    };
}

export function wire() {
    campoPastillas.preparar($('#redactor-texto'), comoSeVe);
    $('#redactor-cerrar').addEventListener('click', cerrar);
    $('#redactor-guardar').innerHTML = iconos.enviar;
    $('#redactor-guardar').addEventListener('click', () => al.guardar());
    $('#redactor-refinar').innerHTML = iconos.refinar;
    $('#redactor-camara').innerHTML = iconos.camara;
    $('#redactor-camara').addEventListener('click', () => ponerCuadro(!$('#redactor-cuadro').checked));
    $('#redactor-adjuntar').innerHTML = iconos.adjuntar;
    $('#redactor-adjuntar').addEventListener('click', async () => recibir(await adjuntos.delDialogo()));

    // Tocar la miniatura de una ficha nombra ese adjunto en el texto, y su ✕
    // lo saca del texto también. El campo contesta como un `<textarea>` (ver
    // `campo-pastillas.js`), así que las dos cosas son aritmética de string
    // sobre el texto guardado, y la parte difícil vive en `menciones-campo.js`
    // como funciones puras con sus tests.
    adjuntos.al.nombrar = token => nombrar([token]);
    adjuntos.al.quitado = token => desnombrar([token]);
    adjuntos.al.quitarCaptura = quitarCaptura;
    adjuntos.wire();

    // Dónde había quedado el cursor: para tocar un cuadrito hay que sacarle el
    // foco al campo, y para entonces `selectionStart` ya no dice nada útil.
    for (const cual of ['keyup', 'mouseup', 'blur']) {
        $('#redactor-texto').addEventListener(cual, () => {
            cursorRecordado = $('#redactor-texto').selectionStart;
        });
    }

    // El gesto es soltar sobre el campo, y el que se ilumina es el campo (ver
    // `.redactor.is-soltando` en `comentarios.css`). Pero la zona es el
    // redactor entero: soltar un pelo más arriba, sobre las fichas, también es
    // querer adjuntarlo a este comentario, y no tiene por qué rebotar.
    adjuntos.zonaDeSoltar($('#redactor'), entradas => recibir(entradas));

    /**
     * ⌘V adentro del campo de texto.
     *
     * Solo se corta el pegado si del portapapeles salió una imagen. Pegar texto
     * tiene que seguir funcionando como siempre —una ruta copiada del Finder,
     * un párrafo del guion— y un `preventDefault` incondicional convertiría el
     * ⌘V de todos los días en un botón que no hace nada.
     *
     * El `preventDefault` va antes del `await`: después, el navegador ya pegó.
     * Por eso se mira `items` sincrónicamente y recién ahí se lee el archivo.
     */
    $('#redactor-texto').addEventListener('paste', async e => {
        const hayImagen = [...(e.clipboardData.items || [])]
            .some(i => i.kind === 'file' && /^image\//.test(i.type || ''));
        if (!hayImagen) return;
        e.preventDefault();
        recibir(await adjuntos.delPortapapeles(e.clipboardData));
    });

    // El menú del `@`. `keydown` primero para que las flechas y el Enter sean
    // del menú mientras está abierto, y `input` después para repintarlo con lo
    // que se va tecleando.
    $('#redactor-texto').addEventListener('keydown', e => {
        if (menu.teclas(e)) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        // Enter guarda, como en cualquier chat: un comentario casi siempre es
        // una frase, y lo que sigue a escribirla es mandarla. El renglón nuevo,
        // que a veces hace falta, es Shift+Enter. ⌘Enter sigue guardando para
        // los dedos que ya lo aprendieron.
        //
        // Mientras se compone una tilde o una ñ con el teclado, el Enter es del
        // sistema que la está armando, no del comentario: mandarlo ahí cortaría
        // la palabra a la mitad.
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            al.guardar();
        }
    });
    for (const cual of ['input', 'click', 'keyup']) {
        $('#redactor-texto').addEventListener(cual, () => menu.revisar($('#redactor-texto')));
    }
    $('#redactor-texto').addEventListener('blur', () => menu.cerrar());
}
