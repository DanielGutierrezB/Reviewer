'use strict';
/**
 * carpeta.js — Abrir una carpeta de renders, volver a leerla y soltarla.
 *
 * Es la mitad de la ventana que habla con el disco entero: qué clases hay,
 * qué llegó mientras tanto, qué se tira a la papelera. Qué clase y qué
 * versión se miran adentro de la carpeta es de `visor.js`.
 *
 * Qué carpeta se revisa lo elige la Mac. Abierta por la red, la ventana se
 * suma a la que la Mac tiene abierta y la sigue cuando cambia. Elige solo si
 * la Mac no tiene ninguna, entre sus recientes, y entonces es la Mac la que la
 * sigue a ella: la carpeta es una sola para todos.
 */

import { $, avisar, enLaRed, escapar, nombreDe } from './chrome.js';
import { estado, claseActual, rutaActual, ultimaDe } from './estado.js';
import { nombreCorto } from './formato.js';
import * as iconos from './iconos.js';
import * as redactor from './redactor.js';
import * as historial from './historial.js';
import * as pantalla from './pantalla.js';
import * as general from './general.js';
import * as vistas from './vistas.js';
import * as seleccion from './seleccion.js';
import * as menuClases from './menu-clases.js';
import * as lista from './lista-clases.js';
import * as visor from './visor.js';

/** El renglón de una carpeta en la pantalla de inicio. */
function renglon(ruta, { ida = false, quitar = null } = {}) {
    const li = document.createElement('li');
    li.className = ida ? 'is-ida' : '';
    // La ruta entera y no solo el nombre: cada proyecto tiene su carpeta
    // «render», y cinco «render» iguales en la lista no dicen cuál es cuál.
    // El home se abrevia a ~ porque es igual en todas y es justo lo que
    // empuja fuera de la vista la parte que las distingue.
    const nombre = nombreDe(ruta);
    const padre = ruta.slice(0, ruta.length - nombre.length).replace(/^\/Users\/[^/]+\//, '~/');
    li.innerHTML = `
        <button type="button" class="reciente" title="${escapar(ruta)}"><span class="reciente-ruta"><bdi><span class="reciente-padre">${escapar(padre)}</span>${escapar(nombre)}</bdi></span></button>
        ${quitar ? '<button type="button" class="icono icono-chico quitar" title="Sacarla de la lista">✕</button>' : ''}`;
    if (quitar) li.querySelector('.quitar').addEventListener('click', quitar);
    return li;
}

/** El renglón de una reciente, que la abre. */
function renglonReciente({ ruta, existe }, quitar = null) {
    const li = renglon(ruta, { ida: !existe, quitar });
    li.querySelector('.reciente').addEventListener('click', () => {
        if (existe) abrirCarpeta(ruta);
        else avisar('Esa carpeta ya no está en el disco.', 'mal');
    });
    return li;
}

async function pintarRecientes() {
    const lugar = $('#recientes-lista');
    const recientes = await window.rv.carpetasRecientes();
    lugar.textContent = '';
    $('#recientes').hidden = recientes.length === 0;

    for (const reciente of recientes) {
        lugar.appendChild(renglonReciente(reciente, async () => {
            await window.rv.olvidarCarpeta(reciente.ruta);
            pintarRecientes();
        }));
    }
}

/**
 * Por la red: la que la Mac tiene abierta, sola. Si no tiene ninguna, sus
 * recientes, para abrir una ahí y en la Mac a la vez. Sin la ✕: la lista es
 * un ajuste de la Mac, y por la red no se le escribe ninguno.
 */
async function pintarLaDeLaMac() {
    const lugar = $('#recientes-lista');
    const error = $('#inicio-error');
    const raiz = await window.rv.carpetaAbierta();
    const recientes = raiz ? [] : await window.rv.carpetasRecientes();
    lugar.textContent = '';
    $('#recientes-titulo').textContent = raiz ? 'Abierta en la Mac' : 'Recientes en la Mac';
    $('#recientes').hidden = !raiz && !recientes.length;
    error.textContent = 'La Mac no tiene ninguna carpeta abierta ni recientes. Cuando abra una, aparece acá.';
    error.hidden = Boolean(raiz || recientes.length);
    if (raiz) {
        const li = renglon(raiz);
        li.querySelector('.reciente').addEventListener('click', sumarse);
        lugar.appendChild(li);
    }
    for (const reciente of recientes) lugar.appendChild(renglonReciente(reciente));
}

/** La lista de la pantalla de inicio: las recientes en la Mac, la de la Mac por la red. */
export function pintarInicio() {
    return enLaRed() ? pintarLaDeLaMac() : pintarRecientes();
}

/** Pone en pantalla lo que se acaba de leer del disco. */
function adoptarCarpeta(r) {
    estado.clases = r.clases;
    estado.general = r.general;
    general.pintar();
}

function abrirCarpeta(raiz) {
    return entrar(window.rv.abrirCarpeta(raiz));
}

/** Por la red: entrar a la carpeta que tiene abierta la Mac. */
function sumarse() {
    return entrar(window.rv.releerCarpeta());
}

/**
 * Al arrancar la ventana de la Mac: si el proceso principal ya tiene una
 * carpeta abierta, se entra a esa.
 *
 * Pasa cuando se cerró la ventana y la app siguió en la barra de menú: la
 * carpeta sobrevive en el proceso principal —el iPad la sigue usando— y una
 * ventana nueva arranca de cero. Entra por el mismo camino que el iPad, y no
 * desde `pintarInicio`, que también corre al volver al inicio a propósito.
 */
export async function retomar() {
    if (enLaRed() || estado.raiz || !await window.rv.carpetaAbierta()) return;
    await sumarse();
}

/** Entra a revisar la carpeta que contesta `pedido`, desde la pantalla de inicio. */
async function entrar(pedido) {
    const error = $('#inicio-error');
    error.hidden = true;

    // Lo que el cerco del servidor rechaza no llega a ningún handler, y vuelve
    // como un pedido que falló y no como una respuesta con `ok: false`.
    const r = await pedido.catch(err => ({ ok: false, error: err.message }));
    if (!r.ok) {
        // Por la red, que no se pudiera suele querer decir que lo que había
        // para elegir cambió —otro dispositivo abrió primero, la Mac abrió
        // una—: la lista se pone al día antes de decir por qué.
        if (enLaRed()) await pintarInicio();
        error.textContent = r.error;
        error.hidden = false;
        return;
    }
    if (!r.clases.length) {
        error.textContent = 'En esa carpeta no hay videos. Reviewer busca los renders sueltos, no adentro de subcarpetas.';
        error.hidden = false;
        return;
    }

    // Se termina de leer todo antes de adoptar nada: mientras se esperan las
    // referencias, la ventana sigue siendo entera de la carpeta anterior.
    const referencias = await window.rv.referenciasListar();
    estado.raiz = r.raiz;
    estado.nuevas.clear();
    estado.referencias = referencias;
    adoptarCarpeta(r);

    vistas.ver('revision');
    $('#btn-cambiar').hidden = false;
    const chip = $('#chip-carpeta');
    chip.hidden = false;
    chip.textContent = r.raiz;
    chip.title = r.raiz;

    lista.elegir(seleccion.sola(r.clases[0].id));
    await visor.elegirClase(r.clases[0].id);
}

/** Abre la última versión de una clase, la esté mirando ya o no. */
async function abrirUltimaDe(clase) {
    estado.claseId = clase.id;
    estado.nuevas.delete(clase.id);
    lista.pintar();
    await visor.elegirVersion(ultimaDe(clase));
}

/**
 * Vuelve a leer la carpeta, y si Claude entregó algo nuevo de lo que estás
 * mirando, te lleva ahí.
 *
 * Se recarga casi siempre por eso: llegó la v5 de la clase que estás
 * revisando. Así que si estabas en la última versión y ahora hay otra, se abre
 * la nueva; y si la que mirabas desapareció —Claude la archivó al entregar—,
 * también. Lo que NO se hace es moverte cuando estabas en una versión vieja a
 * propósito, o cuando estás escribiendo un comentario: ahí se avisa y nada más.
 *
 * Abre por `elegirVersion` y no por `elegirClase`, que ignora a propósito el
 * clic en la clase que ya está abierta: recargar pasaba por ahí, la clase era
 * la misma y la versión nueva no se abría nunca.
 */
export async function recargar() {
    if (!estado.raiz) return;

    const boton = $('#btn-recargar');
    boton.classList.add('is-girando');

    try {
        const r = await window.rv.releerCarpeta();
        if (!r.ok) {
            avisar(r.error, 'mal');
            return;
        }
        if (!r.clases.length) {
            avisar('En esa carpeta ya no hay videos.', 'mal');
            volverAlInicio();
            return;
        }

        const ruta = rutaActual();
        const antes = claseActual();
        const estabaEnLaUltima = Boolean(antes && ruta && ultimaDe(antes) && ultimaDe(antes).ruta === ruta);
        adoptarCarpeta(r);

        // El botón vuelve a apagarse pero los renglones siguen verdes: lo que
        // el botón dice es «hay algo en el disco que no cargaste», y eso ya no
        // es cierto. Que la clase esté sin ver, sí.
        boton.classList.remove('hay-nuevo');
        boton.title = 'Volver a leer la carpeta';

        const sigue = ruta
            ? r.clases.find(c => c.versiones.some(v => v.ruta === ruta))
            : null;

        const nueva = sigue && ultimaDe(sigue).ruta !== ruta ? ultimaDe(sigue) : null;
        if (sigue && nueva && estabaEnLaUltima && !redactor.abierto()) {
            await abrirUltimaDe(sigue);
            avisar(`Llegó la ${nombreCorto(nueva)} de esta clase y es la que estás viendo.`, 'bien');
        } else if (sigue) {
            // El mismo archivo, pero el objeto es otro: trae la cuenta de
            // comentarios y la medida de ahora, y el panel lee de acá.
            estado.claseId = sigue.id;
            estado.version = sigue.versiones.find(v => v.ruta === ruta);
            lista.pintar();
            visor.pintarVersiones();
            if (nueva && estabaEnLaUltima) avisar(`Hay una ${nombreCorto(nueva)} de esta clase. Cuando termines el comentario, abrila arriba.`);
        } else {
            const vuelta = r.clases.find(c => c.id === estado.claseId) || r.clases[0];
            await abrirUltimaDe(vuelta);
        }
    } finally {
        boton.classList.remove('is-girando');
    }
}

/**
 * Llegó algo al disco mientras la ventana estaba abierta.
 *
 * Solo se marca y se avisa: recargar lo decide el editor. Las clases que el
 * vigía nombra pueden no estar todavía en la lista —una clase entera nueva—, y
 * eso no es un problema: el id se guarda igual y el renglón sale verde en
 * cuanto exista.
 */
function llegaronRenders({ clases, movidas, faltantes }) {
    if (!estado.raiz) return;

    for (const c of clases) estado.nuevas.add(c.id);

    const boton = $('#btn-recargar');
    const hayNuevo = clases.length > 0 || movidas > 0 || faltantes > 0;
    boton.classList.toggle('hay-nuevo', hayNuevo);

    const partes = [];
    if (clases.length) partes.push(clases.length === 1 ? '1 entrega nueva' : `${clases.length} entregas nuevas`);
    if (movidas) partes.push(movidas === 1 ? '1 versión archivada' : `${movidas} versiones archivadas`);
    if (faltantes) partes.push(faltantes === 1 ? '1 render que ya no está' : `${faltantes} renders que ya no están`);
    boton.title = partes.length
        ? `${partes.join(' · ')}. Tocá para recargar.`
        : 'Volver a leer la carpeta';

    lista.pintar();
}

function volverAlInicio() {
    visor.soltar();
    redactor.cerrar();
    pantalla.cerrar();
    historial.abrir(null);
    estado.raiz = null;
    estado.clases = [];
    estado.claseId = null;
    estado.version = null;
    estado.datos = null;
    estado.nuevas.clear();
    lista.elegir(seleccion.vacia());
    menuClases.cerrar();
    // Las pestañas se quedan: el render no depende de la carpeta abierta, y
    // volver al inicio no tiene por qué esconder lo que el Mac está haciendo.
    vistas.ver('revision');
    $('#btn-cambiar').hidden = true;
    $('#chip-carpeta').hidden = true;
    pintarInicio();
}

/**
 * Por la red: la Mac abrió otra carpeta.
 *
 * Lo que había en pantalla ya cae afuera del cerco —el servidor rechaza sus
 * rutas—, así que no hay nada que seguir mirando ahí: se suelta todo y se
 * entra a la nueva. Desde la pantalla de inicio alcanza con mostrarla.
 */
async function cambioLaDeLaMac({ raiz }) {
    if (!estado.raiz) {
        pintarInicio();
        return;
    }
    volverAlInicio();
    avisar(`La Mac abrió otra carpeta: ${nombreDe(raiz)}.`);
    await sumarse();
}

/**
 * En la Mac: un remoto abrió una de las recientes, que solo puede pasar si la
 * Mac no tenía ninguna. Es la misma carpeta para todos, así que la Mac entra
 * también, por el mismo camino con que se suma el iPad.
 */
async function abrioUnRemoto({ raiz }) {
    if (estado.raiz === raiz) return;
    if (estado.raiz) volverAlInicio();
    avisar(`Se abrió ${nombreDe(raiz)} desde otro dispositivo.`);
    await sumarse();
}

/**
 * Desde la pestaña de Render: abrir esa entrega para revisarla.
 *
 * Casi siempre la clase todavía no está en la lista: se entregó hace unos
 * segundos y la carpeta se leyó hace una hora. Por eso se relee acá en vez de
 * pasar por `recargar`, que a propósito no te mueve de donde estás — y que
 * justamente por eso dejaba el botón abriendo la clase vieja.
 */
export async function revisarEntrega(ruta) {
    const carpeta = ruta.slice(0, ruta.lastIndexOf('/'));
    const buscar = () => estado.clases.find(c => c.versiones.some(v => v.ruta === ruta));

    if (estado.raiz === carpeta) {
        vistas.ver('revision');
        if (!buscar()) {
            const r = await window.rv.releerCarpeta();
            if (r.ok && r.clases.length) adoptarCarpeta(r);
        }
    } else {
        // Sin carpeta abierta —la app se abrió solo para renderizar— o con
        // otra: se abre la de la entrega, que es lo que pidió el clic.
        await abrirCarpeta(carpeta);
    }
    const clase = buscar();
    if (!clase) {
        avisar('Esa entrega ya no está en la carpeta.', 'mal');
        return;
    }

    estado.claseId = clase.id;
    estado.nuevas.delete(clase.id);
    // Venir desde la pestaña de Render es otro clic simple, y la selección de
    // antes se queda en la otra punta de la lista sin que nadie la mire.
    lista.elegir(seleccion.sola(clase.id));
    await visor.elegirVersion(clase.versiones.find(v => v.ruta === ruta));
}

/**
 * Manda a la papelera la última versión de estas clases, o las clases enteras.
 *
 * El proceso principal arma la lista de lo que se va y el texto del diálogo,
 * y acá se pregunta. Recién con el sí se suelta el video si lo que se va es lo
 * que está sonando —antes no: cancelar no puede cerrar la clase que se estaba
 * mirando—, y se tira con la firma de lo confirmado. Salga bien o a medias, la
 * carpeta se vuelve a leer: la lista dice lo que hay en el disco y no lo que se
 * pidió.
 *
 * El historial de la versión que se va no se suelta acá: soltarlo vacía su
 * `.papelera`, y esos PNG tienen que irse a la papelera del Mac con el resto de
 * la carpeta, no borrarse de verdad un segundo antes.
 */
export async function borrarClases(ids, alcance) {
    const p = await window.rv.borrarPlan(ids, alcance);
    if (!p.ok) {
        avisar(p.error, 'mal');
        return;
    }
    const vaLaAbierta = Boolean(estado.version && p.versiones.includes(estado.version.ruta));
    if (vaLaAbierta && redactor.abierto()) {
        avisar('Estás escribiendo un comentario en esa versión: guardalo o cancelalo antes de borrarla.', 'mal');
        return;
    }
    if (!await window.rv.confirmar(p.texto)) return;

    const rutaAbierta = vaLaAbierta ? estado.version.ruta : null;
    if (vaLaAbierta) {
        visor.soltar();
        pantalla.mostrar(null, null);
    }
    const r = await window.rv.borrarEjecutar(ids, alcance, p.firma);
    avisar(r.ok ? r.mensaje : (r.mensaje || r.error), r.ok ? 'bien' : 'mal');
    await recargar();
    // El video se soltó pero el render no se fue —la carpeta cambió y no se
    // tiró nada, o falló justo ese—: `recargar` lo encuentra donde estaba y no
    // lo reabre, porque para él nada cambió.
    if (rutaAbierta && estado.version && estado.version.ruta === rutaAbierta) await visor.elegirVersion(estado.version);
}

/**
 * Los botones de la carpeta, la pantalla de inicio y el aviso del vigía.
 *
 * El diálogo, soltar y mostrar en el Finder son de la Mac: por la red se
 * elige, cuando se puede, de la lista de recientes de la Mac.
 */
export function wire() {
    $('#btn-cambiar').addEventListener('click', volverAlInicio);
    $('#btn-recargar').querySelector('.recargar-icono').innerHTML = iconos.recargar;
    $('#btn-recargar').addEventListener('click', recargar);
    window.rv.alLlegarRenders(llegaronRenders);
    window.rv.alCambiarCarpeta(enLaRed() ? cambioLaDeLaMac : abrioUnRemoto);
    if (enLaRed()) return;

    $('#btn-elegir').addEventListener('click', async () => {
        const ruta = await window.rv.elegirCarpeta();
        if (ruta) abrirCarpeta(ruta);
    });
    $('#chip-carpeta').addEventListener('click', () => window.rv.abrirEnFinder(estado.raiz));

    // Soltar una carpeta en la pantalla de arranque.
    const zona = $('#zona-soltar');
    for (const evento of ['dragenter', 'dragover']) {
        zona.addEventListener(evento, e => {
            e.preventDefault();
            zona.classList.add('is-encima');
        });
    }
    for (const evento of ['dragleave', 'drop']) {
        zona.addEventListener(evento, () => zona.classList.remove('is-encima'));
    }
    zona.addEventListener('drop', e => {
        e.preventDefault();
        const archivo = e.dataTransfer.files[0];
        if (!archivo) return;
        const ruta = window.rv.rutaDe(archivo);
        if (ruta) abrirCarpeta(ruta);
        else avisar('No se pudo leer la ruta de eso.', 'mal');
    });
}
