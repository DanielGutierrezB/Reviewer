'use strict';
/**
 * visor.js — Qué clase y qué versión están abiertas, y todo lo que se monta
 * alrededor del video cuando cambian.
 *
 * Abrir una versión toca siete módulos —el reproductor, la onda, el antes y
 * después, el dibujo, el redactor, el historial y la segunda pantalla—, y la
 * abren y la cierran varios caminos: elegirla, volver al inicio, borrarla,
 * que Audio Pro la reemplace. Por eso hay dos verbos, `montar` y `soltar`, y
 * lo que cambia de un camino a otro va en el parámetro: una copia de la lista
 * por camino es la que un día se olvida de una línea.
 */

import { $, anotar, avisar, escapar } from './chrome.js';
import { estado, claseActual, rutaActual } from './estado.js';
import * as fmt from './formato.js';
import { nombreCorto } from './formato.js';
import * as calidad from './calidad.js';
import * as reproductor from './reproductor.js';
import * as dibujo from './dibujo.js';
import * as panel from './comentarios.js';
import * as redactor from './redactor.js';
import * as historial from './historial.js';
import * as pantalla from './pantalla.js';
import * as onda from './onda.js';
import * as encuadre from './encuadre.js';
import * as antesDespues from './antes-despues.js';
import * as lista from './lista-clases.js';
import { pintarHistorial } from './guardar.js';

/**
 * Saca del visor lo que era de la versión abierta.
 *
 * El video se queda cuando lo que viene es otra versión: `reproductor.abrir`
 * reemplaza al anterior, y cerrarlo antes deja el escenario en negro mientras
 * se leen los comentarios de la nueva.
 */
export function soltar({ video = true } = {}) {
    if (video) reproductor.cerrar();
    dibujo.activar(false);
    onda.cerrar();
    antesDespues.cerrar();
}

/**
 * Pone alrededor del video lo que depende de la versión: la onda, el antes y
 * después, y la segunda pantalla.
 *
 * Con una edición no hay url: la segunda pantalla reproduce un archivo por su
 * cuenta, y una edición se compone en este proceso, cuadro a cuadro. Se le
 * dice igual, para que no se quede mostrando el render de antes moviéndolo con
 * los tiempos de la edición.
 */
function montar(version, url, { conservarOnda = false } = {}) {
    onda.abrir(version, { conservar: conservarOnda });
    antesDespues.abrir(version, url);
    pantalla.mostrar(url || null, version.media);
}

export async function elegirClase(id) {
    const clase = estado.clases.find(c => c.id === id);
    if (!clase) return;
    // Tocar la clase que ya está abierta no abre nada: sería volver al
    // principio del render que estás mirando. Con una edición además cuesta
    // caro —ocho videos que se cierran y se vuelven a abrir— y pasa de verdad,
    // porque entrar a una carpeta ya abre la primera clase sola y el primer
    // impulso es hacerle clic encima.
    if (estado.claseId === id && estado.version) return;
    estado.claseId = id;
    // Abrirla ES verla: el verde se apaga acá y no con un reloj. Lo que queda
    // verde después de recargar es la cola de lo que falta mirar, y un
    // temporizador la borraría justo cuando se está trabajando en ella.
    estado.nuevas.delete(id);
    lista.pintar();
    // La última es la que se abre: revisar es mirar lo último que entregó
    // Claude, y empezar por la v1 obligaría a un clic en cada clase para llegar
    // a donde uno quería estar.
    await elegirVersion(clase.versiones[clase.versiones.length - 1]);
}

export async function elegirVersion(version) {
    if (!version) return;
    const clase = claseActual();
    estado.version = version;
    estado.mirado = null;
    soltar({ video: false });
    encuadre.encajar();
    await redactor.cerrar();
    // El historial es de una versión sola: un ⌘Z que cruzara de render
    // resucitaría un comentario adentro de otro archivo.
    historial.abrir(version.ruta);

    $('#visor-nombre').textContent = `${clase ? clase.nombre : ''} · ${nombreCorto(version)}`;
    $('#visor-ficha').textContent = fmt.ficha(version.media);
    pintarVersiones();

    const datos = await window.rv.comentariosLeer(version.ruta);
    if (estado.version !== version) return;
    estado.datos = datos;
    panel.pintar();

    const abierto = await reproductor.abrir(version);
    if (abierto.tarde) return;
    if (abierto.ok) {
        // El canvas solo se prende con el video andando: encima de un negro no
        // hay nada que señalar.
        dibujo.activar(true);
        reproductor.pintarMarcas();
        montar(version, abierto.url);
        const faltan = abierto.faltan || [];
        if (faltan.length) {
            avisar(`La edición abrió sin ${faltan.length} archivo${faltan.length > 1 ? 's' : ''}: ${faltan.slice(0, 2).join(', ')}`, 'mal');
        }
    }
    pintarHistorial();
    anotar('version.abre', { n: version.n, edicion: Boolean(version.edicion), proxy: Boolean(abierto.proxy) });
}

export function pintarVersiones() {
    const caja = $('#versiones');
    caja.textContent = '';
    const clase = claseActual();
    if (!clase) return;

    for (const version of clase.versiones) {
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = 'version'
            + (estado.version && version.ruta === estado.version.ruta ? ' is-activa' : '')
            + (version.tieneComentarios ? ' tiene' : '')
            + (version.archivada ? ' es-archivada' : '')
            + (version.edicion ? ' es-edicion' : '')
            + (version.audioProcesado ? ' con-audio' : '');
        boton.innerHTML = escapar(nombreCorto(version)) + lista.marcaDeAudio(version);

        // Que esté archivada se dice, porque cambia dónde está el archivo: el
        // que abre una v1 y después la busca en el Finder tiene que saber que
        // no está al lado de las demás.
        const notas = [];
        if (version.edicion) notas.push(`montaje sin renderizar, sobre la v${version.n}`);
        if (version.archivada) notas.push('guardada en Pre versions');
        if (version.tieneComentarios) notas.push('tiene comentarios');
        if (version.audioProcesado) notas.push('audio procesado con Audio Pro');

        boton.title = notas.length ? `${version.archivo} — ${notas.join(' · ')}` : version.archivo;
        boton.addEventListener('click', () => elegirVersion(version));
        caja.appendChild(boton);
    }
}

/** Relee del disco qué versiones tienen comentarios, para los puntos de la lista. */
export async function refrescarMarcas() {
    const clase = claseActual();
    if (!clase || !estado.datos) return;
    const version = clase.versiones.find(v => v.ruta === rutaActual());
    if (version) {
        version.tieneComentarios = estado.datos.existeFeedback;
        // La cuenta vino del escaneo y envejece en cuanto se guarda o se borra
        // un comentario. Se actualiza acá, con lo que el motor acaba de
        // devolver, para que el número del renglón no diga uno menos que las
        // tarjetas que están al lado en la pantalla.
        version.comentarios = (estado.datos.comentarios || []).length;
    }
    pintarVersiones();
    lista.pintar();
}

/**
 * Audio Pro reemplazó un render en el disco: lo procesó, o lo devolvió a su
 * audio original.
 *
 * La marca del renglón cambia en el acto, sin esperar a que termine el lote. Y
 * si es el que está abierto se recarga ahí mismo, en el mismo momento y
 * sonando si sonaba: lo que se escucha ya no es el archivo que hay en el disco.
 * La url lleva una marca al final para que el `<video>` no reuse lo que ya
 * tenía cargado de esa misma ruta.
 *
 * Con proxy es una apertura entera y no un cambio de fuente: la copia vieja se
 * borró con el reemplazo y hay que esperar la nueva, con su cartel de avance.
 * Lo mismo si el cambio de fuente no carga: una apertura entera al menos dice
 * por qué.
 *
 * **Un aviso del mismo archivo que ya está puesto no hace nada.** El aviso
 * trae la ficha del archivo nuevo, y la misma ficha dos veces es el mismo
 * archivo: recargar el video y repintar la lista por eso es parpadear sin que
 * haya cambiado nada. Y la lista se repinta solo si cambió la marca: el
 * renglón de una clase que ya figuraba procesada se ve igual.
 */
const ultimoReemplazo = new Map();

async function cambioElAudio({ ruta, procesado, ficha }) {
    const clave = ficha ? `${ficha.bytes}:${ficha.mtime}` : null;
    if (clave && ultimoReemplazo.get(ruta) === clave) return;
    if (clave) ultimoReemplazo.set(ruta, clave);

    let cambioLaMarca = false;
    for (const clase of estado.clases) {
        for (const v of clase.versiones) {
            if (v.ruta !== ruta || v.audioProcesado === procesado) continue;
            v.audioProcesado = procesado;
            cambioLaMarca = true;
        }
    }
    if (cambioLaMarca) {
        lista.pintar();
        pintarVersiones();
    }

    const version = estado.version;
    if (!version || version.ruta !== ruta) return;
    antesDespues.cerrar();

    let url = null;
    if (!(version.proxy && version.proxy.hace)) {
        const r = await calidad.prepararVideo(ruta);
        if (estado.version !== version) return;
        const fresca = r.ok ? `${r.url}?v=${Date.now()}` : null;
        if (fresca && await reproductor.cambiarFuente(fresca)) url = fresca;
        if (estado.version !== version) return;
    }
    if (!url) {
        const t = reproductor.tiempo();
        const abierto = await reproductor.abrir(version);
        if (!abierto.ok || estado.version !== version) return;
        reproductor.irA(t, true);
        url = abierto.url;
    }
    montar(version, url, { conservarOnda: true });
}

/** Cuál es el último cambio de calidad pedido: uno viejo que tarda no pisa al nuevo. */
let cambioDeCalidad = 0;

/**
 * El mismo render con otra calidad, desde un iPad: el editor la cambió en el
 * selector, o la conexión volvió por otra red (ver `calidad.js`).
 *
 * Mientras la Mac arma la copia nueva, si hace falta, sigue sonando la de
 * antes: cambiar de calidad no es motivo para quedarse mirando un cartel. Y el
 * cambio es en el mismo cuadro y sonando si sonaba, como con Audio Pro.
 */
export async function cambiarCalidad() {
    const version = estado.version;
    if (!version || version.edicion) return;
    const mio = ++cambioDeCalidad;
    const r = await calidad.prepararVideo(version.ruta);
    if (mio !== cambioDeCalidad || estado.version !== version) return;
    if (!r.ok) {
        avisar(`No se pudo cambiar la calidad: ${r.error}`, 'mal');
        return;
    }
    // La misma url es la misma decisión: volver a cargarla sería un parpadeo,
    // y con el original por la red, volver a bajar lo que ya estaba.
    if (reproductor.tieneFuente(r.url)) return;
    if (await reproductor.cambiarFuente(r.url) && estado.version === version) {
        montar(version, r.url, { conservarOnda: true });
    }
}

export function wire() {
    window.rv.alReemplazarAudio(cambioElAudio);
    window.rv.alAvanzarProxy(({ ruta, pct, motivo }) => {
        if (!estado.version || estado.version.ruta !== ruta) return;
        $('#escenario-aviso-texto').textContent = `${motivo}. Preparando una copia que sí se pueda… ${Math.round(pct * 100)} %`;
        $('#escenario-barra').style.width = `${pct * 100}%`;
    });
}
