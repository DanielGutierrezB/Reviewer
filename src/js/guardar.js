'use strict';
/**
 * guardar.js — Lo que sale del redactor hacia el disco, y el camino de vuelta
 * con ⌘Z.
 *
 * Todo lo que se guarda acá entra al historial, y lo que llega del disco se
 * pone en pantalla con `panel.adoptar`: en un solo paso repinta las tarjetas,
 * avisa que cambiaron —la lista relee la cuenta de comentarios— y suelta el
 * resaltado de uno que dejó de existir. Repartir esas tres cosas en cada
 * guardado es como una de ellas se queda afuera.
 */

import { $ } from './chrome.js';
import { estado, comentarioPorId, fps, rutaActual } from './estado.js';
import * as fmt from './formato.js';
import * as reproductor from './reproductor.js';
import * as dibujo from './dibujo.js';
import * as panel from './comentarios.js';
import * as redactor from './redactor.js';
import * as historial from './historial.js';

export async function guardarComentario() {
    const q = await redactor.recoger();
    if (!q) return;
    if (q.editando) return guardarEdicion(q);

    const ruta = rutaActual();
    const antes = estado.datos;
    await redactor.cerrar();

    const r = await window.rv.comentarioAgregar(ruta, {
        t: q.t,
        tHasta: q.tHasta,
        texto: q.texto,
        trazos: q.trazos
    });
    estado.mirado = r.nuevo;
    panel.adoptar(r);
    reproductor.limpiarRango();
    dibujo.limpiar();

    // El cuadro tarda medio segundo con ffmpeg y copiar los adjuntos otro
    // tanto: la tarjeta ya está en pantalla y lo demás aparece cuando está. El
    // historial se anota DESPUÉS de las dos cosas y no antes, para que la foto
    // de «después» sea el comentario entero: deshacer y rehacer tienen que
    // devolver la tarjeta con su cuadro Y con sus archivos, no una versión de
    // ella a la que le falta la mitad de lo que decía.
    //
    // Lo que falló se junta y se dice al final, en una sola frase. Con un
    // cartel por cada cosa, el segundo pisa al primero y el editor se entera
    // nada más que de la última.
    let ultimo = r;
    const problemas = [];

    if (q.conCuadro) {
        const imagenes = await window.rv.comentarioImagenes(ruta, r.nuevo, q.t, q.png, await reproductor.cuadroCompuesto(q.t));
        if (imagenes.ok) ultimo = imagenes.estado;
        else problemas.push(`el cuadro no se guardó (${imagenes.error})`);
        panel.adoptar(ultimo);
    }

    if (q.adjuntos.length) {
        const colgados = await window.rv.comentarioAdjuntar(ruta, r.nuevo, q.adjuntos);
        ultimo = colgados.estado;
        for (const f of colgados.fallados) problemas.push(`«${f.nombre}» no entró (${f.motivo})`);
        panel.adoptar(ultimo);
    }

    historial.registrar(`comentar en ${fmt.timecode(q.t, fps())}`, antes, ultimo);
    if (problemas.length) {
        panel.decirEstado(`El comentario se guardó, pero ${problemas.join(' y ')}.`, 'mal');
    }
}

/**
 * Guarda lo que se cambió de un comentario que ya existía.
 *
 * Manda solo lo que cambió, y en el orden en que las cosas dependen unas de
 * otras: primero el texto, el momento y los trazos; después el cuadro, que se
 * saca del momento nuevo con el dibujo nuevo encima; al final los archivos.
 * Todo entra al historial como UN paso: el editor hizo una edición, no seis.
 *
 * El cuadro se vuelve a sacar solo si hace falta —no había, se movió la
 * entrada o cambió el dibujo—: sacarlo de nuevo sin motivo reescribe un PNG
 * igual y tarda medio segundo.
 */
async function guardarEdicion(q) {
    const id = q.editando;
    const c = comentarioPorId(id);
    const ruta = rutaActual();
    const antes = estado.datos;
    await redactor.cerrar();
    if (!c) {
        panel.decirEstado(`${id} ya no está: no hay dónde guardar los cambios.`, 'mal');
        return;
    }

    const cambios = {};
    if (q.texto !== c.texto) cambios.texto = q.texto;
    if (q.t !== c.t) cambios.t = q.t;
    if ((q.tHasta ?? null) !== (c.tHasta ?? null)) cambios.tHasta = q.tHasta;
    const dibujoCambio = JSON.stringify(q.trazos || null) !== JSON.stringify(c.trazos && c.trazos.length ? c.trazos : null);
    if (dibujoCambio) cambios.trazos = q.trazos;
    if (!q.conCuadro && c.frame) {
        cambios.frame = null;
        cambios.dibujo = null;
    } else if (!q.trazos && c.dibujo) {
        cambios.dibujo = null;
    }

    let ultimo = antes;
    const problemas = [];
    if (Object.keys(cambios).length) ultimo = await window.rv.comentarioEditar(ruta, id, cambios);

    if (q.conCuadro && (!c.frame || 't' in cambios || dibujoCambio)) {
        const imagenes = await window.rv.comentarioImagenes(ruta, id, q.t, q.png, await reproductor.cuadroCompuesto(q.t));
        if (imagenes.ok) ultimo = imagenes.estado;
        else problemas.push(`el cuadro no se guardó (${imagenes.error})`);
    }

    for (const archivo of q.guardados.quitar) {
        ultimo = await window.rv.comentarioAdjuntoQuitar(ruta, id, archivo);
    }
    for (const { archivo, uso } of q.guardados.usos) {
        ultimo = await window.rv.comentarioAdjuntoUso(ruta, id, archivo, uso);
    }
    if (q.adjuntos.length) {
        const colgados = await window.rv.comentarioAdjuntar(ruta, id, q.adjuntos);
        ultimo = colgados.estado;
        for (const f of colgados.fallados) problemas.push(`«${f.nombre}» no entró (${f.motivo})`);
    }

    if (ultimo === antes) return;
    panel.adoptar(ultimo);
    panel.mirar(id, false);
    historial.registrar(`editar ${id}`, antes, ultimo);
    if (problemas.length) {
        panel.decirEstado(`Los cambios se guardaron, pero ${problemas.join(' y ')}.`, 'mal');
    }
}

// ─── Deshacer y rehacer ───────────────────────────────────────

/**
 * `Cmd+Z` tiene dos dueños y el de arriba es el dibujo.
 *
 * Mientras hay trazos en la pizarra sin guardar, deshacer saca el último trazo.
 * Es lo que uno acaba de hacer, y lo que uno acaba de hacer es siempre lo que
 * espera desandar primero. Recién cuando la pizarra está limpia, ⌘Z empieza a
 * desandar comentarios guardados.
 */
export async function deshacer() {
    if (dibujo.hayQueDeshacer()) {
        dibujo.deshacer();
        return;
    }
    const paso = await historial.deshacer();
    if (!paso) return;
    panel.adoptar(paso.datos);
    panel.decirEstado(`Deshecho: ${paso.nombre}.`);
}

export async function rehacer() {
    if (dibujo.hayQueRehacer()) {
        dibujo.rehacer();
        return;
    }
    const paso = await historial.rehacer();
    if (!paso) return;
    panel.adoptar(paso.datos);
    panel.decirEstado(`Rehecho: ${paso.nombre}.`);
}

export function pintarHistorial() {
    const que = historial.queSigue();
    const atras = $('#btn-deshacer-todo');
    const adelante = $('#btn-rehacer-todo');
    atras.disabled = !que.atras && !dibujo.hayQueDeshacer();
    adelante.disabled = !que.adelante && !dibujo.hayQueRehacer();
    atras.title = dibujo.hayQueDeshacer()
        ? 'Deshacer el último trazo (⌘Z)'
        : (que.atras ? `Deshacer: ${que.atras} (⌘Z)` : 'Nada que deshacer');
    adelante.title = dibujo.hayQueRehacer()
        ? 'Rehacer el trazo (⇧⌘Z)'
        : (que.adelante ? `Rehacer: ${que.adelante} (⇧⌘Z)` : 'Nada que rehacer');
}
