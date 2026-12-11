'use strict';
/**
 * lista-clases.js — La columna de la izquierda: las clases de la carpeta, qué
 * está elegido y el clic derecho.
 *
 * **La selección se escribe por `elegir` y por ningún otro lado.** Si cada
 * lugar que la cambia tuviera que acordarse de repintar la lista, el que se
 * olvida deja renglones pintados como elegidos que ya no lo están. Con un solo
 * camino, cambiarla y verla cambiada son la misma cosa, igual que `foco` y
 * `paneles` con lo suyo.
 */

import { $, avisar, enLaRed, escapar } from './chrome.js';
import { estado, rutaActual, ultimaDe } from './estado.js';
import * as fmt from './formato.js';
import { nombreCorto } from './formato.js';
import * as iconos from './iconos.js';
import * as audio from './audio.js';
import * as redactor from './redactor.js';
import * as seleccion from './seleccion.js';
import * as menuClases from './menu-clases.js';

/**
 * Lo que la lista pide y no sabe hacer: abrir una clase en el visor y mandar
 * clases a la papelera.
 *
 * Llegan por `wire` y no por `import` porque los dos módulos que saben
 * hacerlo repintan esta lista —la importan a ella—, y un ciclo de imports
 * anda hasta el día en que alguien usa algo del otro al cargar.
 */
let pide = null;

/** Los ids de la lista, en el orden en que se ven: el del rango del ⇧. */
const idsDeLaLista = () => estado.clases.map(c => c.id);

/**
 * Cambia la selección y repinta la lista.
 *
 * La selección se poda acá y no en cada lugar que relee la carpeta: recargar,
 * revisar una entrega o borrar pueden dejar elegida una clase que ya no está,
 * y un clic derecho que actúa sobre una fila invisible es lo último que tiene
 * que poder pasar. Por eso pintar también pasa por acá.
 */
export function elegir(sel) {
    estado.seleccion = seleccion.podar(sel, idsDeLaLista());

    const lista = $('#clases-lista');
    lista.textContent = '';
    $('#clases-cuenta').textContent = `${estado.clases.length}`;
    for (const clase of estado.clases) lista.appendChild(renglonDeClase(clase));
    pintarTotal();
}

/** La lista entera, con la selección que ya tenía. */
export function pintar() {
    elegir(estado.seleccion);
}

/**
 * Un renglón.
 *
 * **Abierta y elegida van por dos canales distintos**, porque son dos
 * preguntas que se contestan a la vez y por separado. La abierta en el visor
 * es la de siempre —el fondo gris y el marco—; las elegidas llevan un relleno
 * azul y una barra de acento a la izquierda. Que una clase sea las dos cosas
 * se ve como las dos: el relleno de elegida con el marco de abierta, que ahí
 * pasa a azul para no perderse contra el relleno. Con un solo canal —un
 * color para cada estado— la abierta y elegida tendría que ser un tercer
 * color, y tres azules parecidos no se leen.
 *
 * La selección se pinta solo cuando dice algo (`seleccion.seVe`): elegida
 * nada más que la que está abierta es lo de siempre después de un clic, y la
 * lista se ve como se vio siempre. Mientras se eligen clases para Audio Pro
 * no se pinta nunca: las casillas son la única selección en pantalla.
 */
function renglonDeClase(clase) {
    const li = document.createElement('li');
    const boton = document.createElement('button');
    boton.type = 'button';
    const elegida = !audio.eligiendo()
        && seleccion.seVe(estado.seleccion, estado.claseId)
        && estado.seleccion.elegidas.has(clase.id);
    boton.className = 'clase'
        + (clase.id === estado.claseId ? ' is-activa' : '')
        + (elegida ? ' is-elegida' : '')
        + (estado.nuevas.has(clase.id) ? ' es-nueva' : '');
    if (clase.id === estado.claseId) boton.setAttribute('aria-current', 'true');
    boton.setAttribute('aria-selected', String(elegida));
    // La segunda línea es la única pista de que ⌘ y ⇧ eligen: sin ella, la
    // selección múltiple es algo que solo encuentra quien ya lo sabía.
    boton.title = (estado.nuevas.has(clase.id) ? `${clase.nombre} — entrega nueva sin ver` : clase.nombre)
        + (audio.eligiendo() ? '' : '\n⌘ o ⇧ clic para elegir varias · clic derecho para más');
    boton.innerHTML = `
        <span class="clase-nombre">${escapar(clase.nombre)}${audio.barraDe(clase)}</span>
        ${extrasDeClase(clase)}
        <span class="clase-vs">${cajitaDeVersion(clase)}</span>`;
    boton.addEventListener('click', e => clicEnClase(clase.id, e));
    boton.addEventListener('contextmenu', e => menuDeClase(clase.id, e));
    mantenerParaMenu(boton, clase.id);
    li.appendChild(boton);
    li.appendChild(botonDeMas(clase));

    // Eligiendo qué procesar, el renglón lleva su casilla delante y, cuando
    // el lote arranca, en qué anda. Va en el mismo renglón y no en una lista
    // aparte: elegir clases es mirar la lista de clases. La etapa se ve
    // también fuera del modo, porque el lote se puede pedir desde el clic
    // derecho sin entrar a él, y una clase en Adobe tiene que decirlo igual.
    const ultima = ultimaDe(clase);
    if (audio.eligiendo() || (ultima && audio.etapaDe(ultima.archivo))) li.prepend(audio.casillaDe(clase));
    return li;
}

/**
 * El menú de la clase, con el dedo: un botón de tres puntos en el renglón.
 *
 * El menú abría solo con `contextmenu`, y Safari en el iPad no lo manda
 * nunca: desde el iPad era inalcanzable. Un botón a la vista se encuentra sin
 * saber que existe, que es lo que no tiene ningún gesto. Se dibuja siempre y
 * lo muestra `tactil.css` solo con los dedos: en la Mac está el clic derecho,
 * y un botón más por renglón le comería el nombre a veintitrés clases.
 */
function botonDeMas(clase) {
    const mas = document.createElement('button');
    mas.type = 'button';
    mas.className = 'clase-mas';
    mas.innerHTML = iconos.mas;
    mas.title = 'Más opciones';
    mas.setAttribute('aria-label', `Más opciones de ${clase.nombre}`);
    mas.addEventListener('click', e => {
        e.stopPropagation();
        const caja = mas.getBoundingClientRect();
        menuDeClase(clase.id, { preventDefault() {}, clientX: caja.right, clientY: caja.bottom });
    });
    return mas;
}

/** Cuánto hay que mantener el dedo sobre un renglón para que abra el menú, en ms. */
const MANTENER = 500;

/**
 * Cuándo abrió el menú un dedo mantenido. Vive afuera del renglón porque abrir
 * el menú repinta la lista (`elegir`): el dedo se levanta sobre un botón nuevo,
 * y el clic que manda el navegador le llega a ese y no al que se apretó.
 */
let mantenidoEn = -Infinity;

/**
 * Y mantener el dedo sobre el renglón, que es el clic derecho de iOS. Es el
 * atajo del que ya lo sabe; el botón es para el que no.
 *
 * El clic que viene al levantar el dedo se traga (ver `clicEnClase`): abrió el
 * menú, no la clase.
 */
function mantenerParaMenu(boton, id) {
    let reloj = null;
    let desde = null;
    const cortar = () => {
        clearTimeout(reloj);
        reloj = null;
    };
    boton.addEventListener('pointerdown', e => {
        if (e.pointerType !== 'touch') return;
        desde = { x: e.clientX, y: e.clientY };
        cortar();
        reloj = setTimeout(() => {
            reloj = null;
            if (menuClases.abierto()) return;
            mantenidoEn = performance.now();
            menuDeClase(id, { preventDefault() {}, clientX: desde.x, clientY: desde.y });
        }, MANTENER);
    });
    // Desplazar la lista con el dedo no es mantenerlo: el que arrastra para
    // ver más clases apoya y mueve, y sin esto le abría un menú a cada rato.
    boton.addEventListener('pointermove', e => {
        if (reloj && Math.hypot(e.clientX - desde.x, e.clientY - desde.y) > 10) cortar();
    });
    boton.addEventListener('pointerup', cortar);
    boton.addEventListener('pointercancel', cortar);
    // Chrome con pantalla táctil manda su propio `contextmenu` al mantener,
    // que ya abre el menú: el clic que viene después tampoco es abrir la clase.
    boton.addEventListener('contextmenu', () => {
        if (!reloj) return;
        cortar();
        mantenidoEn = performance.now();
    });
}

/** Si este clic es el que sigue a un dedo mantenido, y no un toque. */
function vieneDeMantener(e) {
    if (performance.now() - mantenidoEn > 1500) return false;
    mantenidoEn = -Infinity;
    e.preventDefault();
    e.stopPropagation();
    return true;
}

/**
 * Un clic en un renglón, con lo que diga el teclado.
 *
 * Mientras se eligen clases para Audio Pro, ⌘ y ⇧ no eligen: las casillas ya
 * son una selección con otro significado —«procesar estas»—, y dos
 * selecciones a la vez en la misma lista dejarían renglones tildados y no
 * elegidos, elegidos y no tildados, y un clic derecho que actúa sobre una de
 * las dos sin decir cuál. Ahí todo clic es el clic simple.
 */
function clicEnClase(id, e) {
    if (vieneDeMantener(e)) return;
    menuClases.cerrar();
    if (audio.eligiendo()) return pide.abrir(id);
    const r = seleccion.clic(estado.seleccion, idsDeLaLista(), id, {
        meta: e.metaKey,
        shift: e.shiftKey,
        abierta: estado.claseId
    });
    elegir(r.sel);
    if (r.abrir) pide.abrir(id);
}

/**
 * El clic derecho: sobre qué actúa, qué se puede hacer, y el menú.
 *
 * Pide las candidatas de Audio Pro en el momento en vez de deducirlas acá: qué
 * clase se puede procesar lo decide `audio-proceso.candidatas` mirando el
 * disco, y una segunda copia de esa regla en la ventana es la que un día
 * ofrece procesar algo que el proceso principal después rechaza.
 */
async function menuDeClase(id, e) {
    e.preventDefault();
    let ids;
    if (audio.eligiendo()) {
        ids = [id];
    } else {
        const r = seleccion.objetivo(estado.seleccion, idsDeLaLista(), id);
        ids = r.ids;
        elegir(r.sel);
    }
    const clases = ids.map(i => estado.clases.find(c => c.id === i)).filter(Boolean);
    if (!clases.length) return;

    // Por la red el menú es copiar y nada más (`seleccion.opciones`): Audio
    // Pro es de la Mac, y no hay a quién preguntarle qué se puede procesar.
    const red = enLaRed();
    const r = red ? null : await window.rv.audioCandidatas();
    const opciones = seleccion.opciones(clases, {
        ocupada: archivo => Boolean(audio.etapaDe(archivo)),
        loteCorriendo: audio.corriendo(),
        eligiendoAudio: audio.eligiendo(),
        candidatas: r && r.ok ? r.clases : null,
        errorCandidatas: r && !r.ok ? r.error : null,
        redactandoEn: redactor.abierto() ? rutaActual() : null,
        enLaRed: red
    });
    const titulo = clases.length === 1 ? clases[0].nombre : `${clases.length} clases elegidas`;
    menuClases.abrir(e.clientX, e.clientY, { titulo, opciones }, op => hacerDelMenu(op));
}

/** Lo que hace cada opción del menú. Qué datos lleva cada una lo arma `seleccion.opciones`. */
async function hacerDelMenu(op) {
    switch (op.accion) {
    case 'volver':
        return audio.volverAlOriginal(op.datos);
    case 'procesar':
        return audio.procesar(op.datos);
    case 'finder':
        for (const ruta of op.datos) window.rv.abrirEnFinder(ruta);
        return undefined;
    case 'copiar': {
        if (!await window.rv.copiar(op.datos)) {
            avisar('El navegador no dejó copiar.', 'mal');
            return undefined;
        }
        const n = op.datos.split('\n').length;
        avisar(n === 1 ? 'Ruta copiada.' : `${n} rutas copiadas.`, 'bien');
        return undefined;
    }
    case 'borrar-ultima':
        return pide.borrar(op.datos, 'ultima');
    case 'borrar-clase':
        return pide.borrar(op.datos, 'clase');
    default:
        return undefined;
    }
}

/**
 * Lo que aparece en el renglón cuando la columna se ensancha: cuánto dura y
 * cuántos comentarios tiene.
 *
 * **Se dibuja siempre y lo esconde el CSS**, no al revés. Quién lo ve lo decide
 * una `@container` sobre el ancho de la columna (ver `style.css`), así que
 * arrastrar el borde no tiene que repintar veintitrés renglones por cuadro de
 * arrastre, y nadie tiene que acordarse de volver a pintar la lista cuando la
 * columna cambia de ancho.
 *
 * Los dos números son de la ÚLTIMA versión, que es la que se abre al tocar la
 * clase y de la que habla la cajita de al lado. Contar las anteriores haría que
 * el renglón dijera «8 comentarios» de una clase cuya entrega nueva no miró
 * nadie, que es justo lo contrario de lo que se viene a buscar en esta lista.
 */
function extrasDeClase(clase) {
    const ultima = ultimaDe(clase);
    if (!ultima) return '';

    const dura = (ultima.media && ultima.media.duracion) || 0;
    const cuantos = ultima.comentarios || 0;

    return `
        <span class="clase-dura">${dura ? fmt.reloj(dura) : '—'}</span>
        <span class="clase-cuantos${cuantos ? ' tiene' : ''}"
              title="${cuantos === 1 ? '1 comentario' : `${cuantos} comentarios`} en la ${ultima.etiqueta}">${cuantos || ''}</span>`;
}

/**
 * El pie de la columna: cuántas clases son y cuánto duran en total.
 *
 * Suma la última versión de cada clase y no todas las versiones: lo que se
 * quiere saber es cuánto dura el curso, y una clase con tres versiones no dura
 * el triple. Un render que no se pudo medir no suma y se dice aparte, porque un
 * total que se come una clase en silencio es peor que uno que avisa.
 *
 * La cuenta de clases está también arriba, al lado del título, y acá se repite
 * a propósito: los dos números dicen una sola cosa —«esto es el curso
 * entero»— y leerla parte arriba y parte abajo obliga a cruzar la columna con
 * la vista. Salen del mismo `estado.clases`, así que no pueden discrepar.
 */
function pintarTotal() {
    const pie = $('#clases-total');
    if (!estado.clases.length) {
        pie.hidden = true;
        return;
    }

    const ultimas = estado.clases.map(ultimaDe).filter(Boolean);
    const medidas = ultimas.filter(v => v.media && v.media.duracion > 0);
    const total = medidas.reduce((suma, v) => suma + v.media.duracion, 0);
    const sinMedir = ultimas.length - medidas.length;

    const cuantas = estado.clases.length === 1 ? '1 clase' : `${estado.clases.length} clases`;

    pie.hidden = false;
    pie.innerHTML = `
        <span class="clases-total-que">${cuantas}</span>
        <span class="clases-total-cuanto">${fmt.horasYMinutos(total)}</span>`;
    pie.title = sinMedir
        ? `Suma de la última versión de cada clase. ${sinMedir} no se pudieron medir y no están contadas.`
        : 'Suma de la última versión de cada clase.';
}

/**
 * La cajita `v3` de una clase en la barra lateral: una sola, la última.
 *
 * El número ya cuenta a las anteriores. Un `v3` dice que hubo una v1 y una v2
 * sin gastar dos cajitas más en decirlo, y lo que se viene a leer en ese
 * renglón es el nombre de la clase, que es lo que las cajitas empujaban hasta
 * dejarlo cortado. El detalle completo —cuántas hay, cuáles tienen
 * comentarios— está en el `title`, y los botones de arriba del visor siguen
 * mostrando todas las versiones de la clase abierta.
 *
 * **El ámbar es «la última ya la comenté», no «alguna tiene comentarios».** Es
 * la diferencia que hace que la señal sirva: el ciclo normal es comentar la v1
 * y que Claude devuelva la v2, así que marcar «alguna» pintaría de ámbar al
 * curso entero a los dos días. Lo que se mira de un vistazo es qué entregas
 * nuevas siguen sin revisar, y eso son las que NO están en ámbar.
 */
function cajitaDeVersion(clase) {
    const ultima = ultimaDe(clase);
    if (!ultima) return '';

    const cuantas = clase.versiones.length;
    const comentadas = clase.versiones.filter(v => v.tieneComentarios).map(v => v.etiqueta);
    const detalle = `${cuantas} ${cuantas === 1 ? 'versión' : 'versiones'}`
        + (comentadas.length ? ` · con comentarios: ${comentadas.join(', ')}` : ' · sin comentarios')
        + (ultima.audioProcesado ? ` · la ${ultima.etiqueta} tiene el audio procesado con Audio Pro` : '');

    return `<span class="clase-v${ultima.tieneComentarios ? ' tiene' : ''}${ultima.audioProcesado ? ' con-audio' : ''}"
                  title="${escapar(detalle)}">${escapar(nombreCorto(ultima))}${marcaDeAudio(ultima)}</span>`;
}

/**
 * La marca de «audio procesado»: un círculo con la onda de Audio Pro, colgado
 * de la esquina de la cajita de versión.
 *
 * Colgado y no al lado, porque al lado empujaría: a 170 px de columna, con la
 * casilla del modo selección delante, cada píxel que gana la marca lo pierde
 * el nombre, y la marca aparecería y desaparecería corriendo los nombres de
 * unas clases y no de otras. Encima de la esquina no ocupa lugar en la fila;
 * vive en el aire del padding del renglón.
 *
 * Es de la última versión, como la cajita: es la que se abre y la que se
 * entrega, y una clase con la v3 procesada y una v4 nueva tiene que figurar
 * pendiente.
 */
export function marcaDeAudio(version) {
    return version.audioProcesado ? `<span class="marca-audio" aria-hidden="true">${iconos.audioProcesado}</span>` : '';
}

/**
 * @param {{abrir: (id: string) => Promise<void>, borrar: (ids: string[], alcance: string) => Promise<void>}} colaboradores
 */
export function wire({ abrir, borrar }) {
    if (typeof abrir !== 'function' || typeof borrar !== 'function') {
        throw new Error('lista-clases.wire necesita abrir y borrar');
    }
    pide = { abrir, borrar };
}
