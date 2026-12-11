'use strict';
/**
 * comentarios.js — El panel de la derecha: las tarjetas de lo que se comentó.
 *
 * La tarjeta se lee; tocarla la abre en el redactor, el mismo de un comentario
 * nuevo y en el mismo lugar de la lista, con todos sus controles. Lo que se le
 * puede hacer a un comentario al escribirlo se le tiene que poder hacer
 * después, y eso vive en un solo sitio.
 *
 * **El círculo de la izquierda es el estado y es un botón**: vacío está por
 * hacer, lleno con la tilde está hecho. Se marca sin abrir nada, que es lo que
 * se hace veinte veces por revisión.
 *
 * **El timecode es un botón** y lleva el cabezal ahí sin abrir el redactor. Es
 * el movimiento que más se repite al revisar: leer un comentario viejo y
 * querer ver de qué hablaba.
 *
 * **Resaltar un comentario no repinta la lista.** `pintar` rehace las tarjetas
 * cuando cambiaron los comentarios, y `resaltar` solo mueve clases: repintar
 * en cada clic tiraría el nodo que se acaba de tocar.
 */

import { $, $$, avisar, enLaRed, escapar } from './chrome.js';
import { estado, comentarios, comentarioPorId, fps, rutaActual } from './estado.js';
import * as fmt from './formato.js';
import * as iconos from './iconos.js';
import * as reproductor from './reproductor.js';
import * as historial from './historial.js';
import * as adjuntos from './adjuntos.js';
import * as campoMenciones from './menciones-campo.js';

/**
 * Quien escucha. Lo pone `app.js`.
 *
 * `editar` abre un comentario en el redactor; `pintado` avisa que las tarjetas
 * se rehicieron, porque el redactor de una edición vive entre ellas.
 */
export const al = { cambio: () => {}, editar: () => {}, pintado: () => {} };

/**
 * El texto con las menciones como chips.
 *
 * Se escapa primero y se arma el chip después: al revés, un comentario que
 * dijera `<script>` se insertaría como etiqueta.
 */
function conMenciones(texto, tira) {
    return campoMenciones.partir(texto).map(p => {
        if (p.token == null) return escapar(p.texto);
        const colgada = campoMenciones.estaColgada(p.crudo, tira, estado.referencias);
        return `<span class="mencion${colgada ? ' is-colgada' : ''}"`
            + ` data-token="${escapar(p.token)}" title="${escapar(p.crudo)}">`
            + `${escapar(campoMenciones.etiquetaDe(p.crudo, tira))}</span>`;
    }).join('');
}

function cuandoDe(c) {
    return c.tHasta
        ? `${fmt.timecode(c.t, fps())} → ${fmt.timecode(c.tHasta, fps())}`
        : fmt.timecode(c.t, fps());
}

function tarjeta(c) {
    const li = document.createElement('li');
    li.className = `comentario es-${c.estado}`
        + (estado.mirado === c.id ? ' is-mirado' : '')
        + (estado.editando === c.id ? ' is-editando' : '');
    li.dataset.id = c.id;
    li.title = 'Tocalo para editarlo';

    const hecho = c.estado === 'resuelto';
    // Lo resolvió Claude marcando su casilla en el documento exportado: se dice
    // qué contó que hizo, que es lo que el editor va a revisar.
    const deClaude = c.hecho
        ? `<p class="comentario-hecho"><span>Claude</span>${escapar(c.hecho.nota || 'Lo marcó como hecho.')}</p>`
        : '';
    // Solo las miniaturas: para qué sirve cada archivo y quitarlo se decide en
    // el redactor, que es donde se edita. Acá la tarjeta dice qué lleva.
    const tiraDeC = c.tira || [];
    const tira = tiraDeC.length || c.textoCrudo
        ? `<div class="comentario-tira">${tiraDeC.map(adjuntos.cuadrito).join('')}${c.textoCrudo
            ? '<button type="button" class="btn btn-ghost btn-chico" data-accion="crudo" title="Volver al texto como estaba antes de mejorarle la redacción">Texto original</button>'
            : ''}</div>`
        : '';

    li.innerHTML = `
        <button type="button" class="comentario-check" data-accion="estado" aria-pressed="${hecho}"
                title="${hecho ? 'Hecho. Tocalo para volver a abrirlo' : 'Por hacer. Tocalo para marcarlo como hecho'}"
                aria-label="${hecho ? 'Volver a abrirlo' : 'Marcar como hecho'}">${hecho ? iconos.hecho : ''}</button>
        <div class="comentario-cuerpo">
            <div class="comentario-cabecera">
                <button type="button" class="comentario-cuando" data-accion="ir" title="Ir a este momento">${escapar(cuandoDe(c))}</button>
                <span class="comentario-id">${escapar(c.id)}</span>
                <span class="comentario-acciones">
                    <button type="button" class="icono icono-dibujo" data-accion="mejorar" title="Mejorar la redacción con el modelo">${iconos.mejorar}</button>
                    <button type="button" class="icono icono-dibujo" data-accion="adjuntar" title="Adjuntarle un archivo">${iconos.adjuntar}</button>
                    <button type="button" class="icono icono-dibujo" data-accion="borrar" title="Borrarlo. ⌘Z lo trae de vuelta">${iconos.borrar}</button>
                </span>
            </div>
            <div class="comentario-texto">${conMenciones(c.texto, c.tira)}</div>
            ${deClaude}
            ${tira}
        </div>`;

    // La tarjeta entera recibe archivos soltados, no solo la caja de adjuntos:
    // cuando uno arrastra un logo y lo suelta sobre «c03», lo que está
    // apuntando es el comentario, no un recuadro de 20 px adentro de él.
    adjuntos.zonaDeSoltar(li, entradas => adjuntarA(c.id, entradas));

    return li;
}

/** Repinta las tarjetas, el badge y las marcas de la línea de tiempo. */
export function pintar() {
    const lista = $('#comentarios');
    const vacio = $('#comentarios-vacio');
    // Solo las tarjetas: si hay un comentario abierto en el redactor, el
    // redactor está acá adentro y se tiene que quedar.
    for (const n of lista.querySelectorAll(':scope > li')) n.remove();

    // Las tarjetas se ponen alrededor del redactor, y no el redactor entre las
    // tarjetas nuevas. Mover un nodo es sacarlo y volverlo a poner, y el campo
    // pierde el foco: en la Mac se recupera, pero en el iPad se cierra el
    // teclado a mitad de una palabra. Pasa cada vez que se repinta con un
    // comentario guardado abierto, y desde que otro dispositivo puede cambiar
    // los comentarios eso es en cualquier momento.
    const redactorAca = $('#redactor').parentElement === lista ? $('#redactor') : null;
    const cs = comentarios();
    let antesDelRedactor = Boolean(redactorAca) && cs.some(c => c.id === estado.editando);
    for (const c of cs) {
        if (c.id === estado.editando) antesDelRedactor = false;
        lista.insertBefore(tarjeta(c), antesDelRedactor ? redactorAca : null);
    }
    vacio.hidden = cs.length > 0;
    al.pintado();

    const cuenta = (estado.datos && estado.datos.cuenta) || { abiertos: 0, resueltos: 0, total: 0 };
    const badge = $('#video-badge');
    badge.textContent = cuenta.total
        ? `${cuenta.abiertos} por hacer${cuenta.resueltos ? ` · ${cuenta.resueltos} ✓` : ''}`
        : 'sin comentarios';
    badge.className = `badge${cuenta.abiertos ? ' is-pendiente' : (cuenta.total ? ' is-lleno' : '')}`;

    const alcance = $('#video-alcance');
    if (estado.version) {
        const clase = estado.clases.find(c => c.id === estado.claseId);
        alcance.textContent = `Solo para «${clase ? clase.nombre : ''} · ${estado.version.etiqueta}». Se guardan junto a esta versión.`;
    }

    // El resumen para Claude.
    const inst = estado.datos && estado.datos.instruccion;
    $('#instruccion').hidden = !inst;
    if (inst) {
        $('#instruccion-texto').textContent = inst.texto;
        $('#instruccion-pie').textContent = inst.modelo ? `Lo escribió ${inst.modelo} al exportar. Va arriba de esta clase en el FEEDBACK.md.` : '';
    }

    $('#btn-mejorar-todos').disabled = !cs.some(c => c.estado === 'abierto');
    $('#btn-copiar-ruta').disabled = !(estado.datos && estado.datos.existeFeedback);

    reproductor.pintarMarcas();
}

/** Mueve el resaltado sin tocar el contenido de ninguna tarjeta. */
export function resaltar() {
    for (const nodo of $$('.comentario')) {
        nodo.classList.toggle('is-mirado', nodo.dataset.id === estado.mirado);
        nodo.classList.toggle('is-editando', nodo.dataset.id === estado.editando);
    }
    al.pintado();
    reproductor.pintarMarcas();
}

/** Resalta un comentario y, si tiene dibujo, lo muestra sobre el video. */
export function mirar(id, irAlTiempo) {
    const c = comentarioPorId(id);
    estado.mirado = c ? id : null;
    reproductor.mostrarDibujo(c && c.dibujoUrl ? c.dibujoUrl : null);
    if (c && irAlTiempo) {
        reproductor.pausar();
        reproductor.irA(c.t);
    }
    resaltar();
    if (!c) return;
    const nodo = $(`.comentario[data-id="${id}"]`);
    if (nodo) nodo.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function decirEstado(texto, tono) {
    const p = $('#panel-estado');
    p.textContent = texto || '';
    p.className = `panel-estado${tono ? ` is-${tono}` : ''}`;
}

/**
 * Hace un cambio en el disco, repinta y lo anota en el historial.
 *
 * Todo lo que toca comentarios pasa por acá, y por eso todo se puede deshacer
 * sin que cada acción tenga que acordarse de hacerlo. La foto de «antes» es lo
 * que había en pantalla, que es exactamente lo que el motor tenía cargado.
 */
async function cambiar(nombre, promesa) {
    const antes = estado.datos;
    const datos = await promesa;
    estado.datos = datos;
    if (nombre) historial.registrar(nombre, antes, datos);
    pintar();
    al.cambio();
    return datos;
}

/** Pone en pantalla un estado que vino del historial. */
export function adoptar(datos) {
    estado.datos = datos;
    // El comentario que estaba resaltado puede haber dejado de existir.
    if (estado.mirado && !datos.comentarios.some(c => c.id === estado.mirado)) {
        estado.mirado = null;
        reproductor.mostrarDibujo(null);
    }
    pintar();
    al.cambio();
}

/**
 * Le cuelga archivos a un comentario que ya está guardado.
 *
 * No pasa por `cambiar` porque el motor devuelve más que el estado —también
 * qué no se pudo copiar—, y eso hay que decirlo: un archivo que estaba en un
 * disco que se desmontó se perdería en silencio, y el editor creería que lo
 * mandó. El historial se anota igual, a mano, para que ⌘Z lo desande.
 */
async function adjuntarA(id, entradas) {
    if (!entradas || !entradas.length) return;
    decirEstado(entradas.length === 1 ? 'Copiando el archivo…' : `Copiando ${entradas.length} archivos…`);

    const antes = estado.datos;
    const r = await window.rv.comentarioAdjuntar(rutaActual(), id, entradas);
    estado.datos = r.estado;
    if (r.puestos.length) historial.registrar(`adjuntar a ${id}`, antes, r.estado);
    pintar();
    al.cambio();

    const fallados = r.fallados.map(f => `«${f.nombre}» (${f.motivo})`).join(', ');
    decirEstado(
        fallados
            ? `${r.puestos.length} en ${id}. No entraron: ${fallados}`
            : `${r.puestos.length === 1 ? 'Un archivo' : `${r.puestos.length} archivos`} en ${id}. `
                + 'Mirá que diga bien si es para mirar o para usar.',
        fallados ? 'mal' : 'bien'
    );
}

/** Mejora la redacción de un comentario con el modelo local. */
async function mejorar(id) {
    const c = comentarioPorId(id);
    if (!c || !c.texto.trim()) return;
    decirEstado('Mejorando la redacción…');
    const r = await window.rv.refinar({ texto: c.texto, origen: 'escrito' });
    if (!r.ok) {
        // Lo que se escribió a mano no se pisa con nada: queda como está y se
        // dice por qué. Es la diferencia con el dictado, donde el crudo es lo
        // que acababa de entrar y pisarlo no pierde trabajo.
        decirEstado(`${c.id}: ${r.motivo}`, 'mal');
        return;
    }
    await cambiar(`mejorar ${c.id}`, window.rv.comentarioEditar(rutaActual(), id, { texto: r.texto, textoCrudo: c.texto }));
    decirEstado(`${c.id} reescrito por ${r.modelo}`, 'bien');
}

/**
 * Con los dedos, las salidas del pie —refinar, copiar la ruta, exportar— van
 * en un menú. Se abre con su botón y se cierra al elegir algo o al tocar
 * afuera; qué se ve en cada caso lo dice `tactil.css` con `is-abierto`, y en
 * la Mac el botón no está y los de siempre tampoco se mueven.
 */
function cablearMenuDelPie() {
    const pie = $('#panel-pie');
    const boton = $('#btn-panel-menu');
    const abrir = si => {
        pie.classList.toggle('is-abierto', si);
        boton.setAttribute('aria-expanded', String(si));
    };
    boton.addEventListener('click', () => abrir(!pie.classList.contains('is-abierto')));
    pie.addEventListener('click', e => {
        if (e.target.closest('.panel-acciones, .panel-salidas') && e.target.closest('button')) abrir(false);
    });
    document.addEventListener('pointerdown', e => {
        if (pie.classList.contains('is-abierto') && !pie.contains(e.target)) abrir(false);
    }, true);
}

export function wire() {
    const lista = $('#comentarios');

    // El dibujo va delante del nombre, que se queda como está en el HTML.
    const dibujos = {
        '#btn-mejorar-todos': iconos.refinar,
        '#btn-abrir-carpeta': iconos.finder,
        '#btn-copiar-ruta': iconos.copiar,
        '#btn-exportar-clase': iconos.exportar,
        '#btn-exportar': iconos.exportarTodo
    };
    for (const [boton, dibujo] of Object.entries(dibujos)) $(boton).insertAdjacentHTML('afterbegin', dibujo);
    cablearMenuDelPie();

    lista.addEventListener('click', async evento => {
        const tarjetaNodo = evento.target.closest('.comentario');
        if (!tarjetaNodo) return;
        const id = tarjetaNodo.dataset.id;
        // `closest` y no `target.dataset`: los botones tienen un SVG adentro y
        // el clic cae en el trazo, no en el botón.
        const boton = evento.target.closest('[data-accion]');
        const accion = boton && tarjetaNodo.contains(boton) ? boton.dataset.accion : null;

        switch (accion) {
            case 'ir':
                mirar(id, true);
                return;
            case 'estado': {
                const c = comentarioPorId(id);
                await cambiar(
                    c.estado === 'abierto' ? `resolver ${id}` : `reabrir ${id}`,
                    window.rv.comentarioEditar(rutaActual(), id, {
                        estado: c.estado === 'abierto' ? 'resuelto' : 'abierto'
                    })
                );
                return;
            }
            case 'mejorar':
                await mejorar(id);
                return;
            case 'adjuntar':
                await adjuntarA(id, await adjuntos.delDialogo());
                return;
            case 'crudo': {
                const c = comentarioPorId(id);
                await cambiar(`volver al original de ${id}`, window.rv.comentarioEditar(rutaActual(), id, {
                    texto: c.textoCrudo, textoCrudo: null
                }));
                return;
            }
            // Borrar no pregunta. Preguntaba cuando era definitivo; ahora el
            // comentario vuelve entero con ⌘Z —cuadro y dibujo incluidos,
            // porque esperan en la papelera de la versión— y un cartel de
            // confirmación por cada borrado es un clic de más en lo que uno
            // hace veinte veces por revisión.
            case 'borrar': {
                if (estado.mirado === id) {
                    estado.mirado = null;
                    reproductor.mostrarDibujo(null);
                }
                await cambiar(`borrar ${id}`, window.rv.comentarioBorrar(rutaActual(), id));
                decirEstado(`${id} borrado. ⌘Z lo trae de vuelta.`);
                return;
            }
            // Cualquier otro lugar de la tarjeta —el texto, una miniatura— la
            // abre en el redactor.
            default:
                al.editar(id);
        }
    });

    // Las dos puntas de la misma referencia se iluminan juntas. En una tarjeta
    // de 376 px el texto y la tira están a cuatro centímetros, así que alcanza
    // con el resaltado y no hace falta un globo con la miniatura adentro.
    lista.addEventListener('mouseover', evento => {
        const chip = evento.target.closest('.mencion');
        const mini = evento.target.closest('[data-accion="nombrar"]');
        const token = chip ? `@[${chip.title}]` : (mini ? mini.dataset.token : null);
        // El redactor de una edición también vive en esta lista y tiene su
        // propia tira: esto es solo para las tarjetas.
        const tarjetaNodo = evento.target.closest('.comentario');
        if (!token || !tarjetaNodo) return;
        for (const n of tarjetaNodo.querySelectorAll(`[data-accion="nombrar"][data-token="${CSS.escape(token)}"]`)) {
            n.classList.add('is-apuntado');
        }
        for (const n of tarjetaNodo.querySelectorAll('.mencion')) {
            n.classList.toggle('is-apuntado', `@[${n.title}]` === token);
        }
    });
    lista.addEventListener('mouseout', () => {
        for (const n of $$('.is-apuntado')) n.classList.remove('is-apuntado');
    });

    // Los veinte reescritos entran al historial como UN paso, no como veinte.
    // Deshacer tiene que desandar lo que uno hizo, y lo que uno hizo acá fue
    // apretar un botón: veinte ⌘Z para volver de un clic no es deshacer, es un
    // castigo. Por eso la foto de «antes» se saca antes del bucle y se registra
    // al final, a mano, en vez de dejar que cada vuelta se anote sola.
    $('#btn-mejorar-todos').addEventListener('click', async () => {
        const pendientes = comentarios().filter(c => c.estado === 'abierto' && c.texto.trim());
        const antes = estado.datos;
        let hechos = 0;
        const fallados = [];
        for (const c of pendientes) {
            decirEstado(`Mejorando ${c.id}… (${hechos + 1} de ${pendientes.length})`);
            const r = await window.rv.refinar({ texto: c.texto, origen: 'escrito' });
            if (r.ok) {
                await cambiar(null, window.rv.comentarioEditar(rutaActual(), c.id, { texto: r.texto, textoCrudo: c.texto }));
                hechos++;
            } else {
                fallados.push(`${c.id} (${r.motivo})`);
            }
        }
        if (hechos) historial.registrar(`refinar ${hechos} comentarios`, antes, estado.datos);
        decirEstado(
            fallados.length
                ? `${hechos} reescritos. Quedaron como estaban: ${fallados.join(', ')}`
                : `${hechos} comentarios reescritos.`,
            fallados.length ? 'mal' : 'bien'
        );
    });

    $('#btn-instruccion-borrar').addEventListener('click', async () => {
        await cambiar('quitar el encargo', window.rv.instruccionBorrar(rutaActual()));
        decirEstado('');
    });

    $('#btn-abrir-carpeta').addEventListener('click', () => {
        const carpeta = estado.datos && estado.datos.carpeta;
        // Si no hay comentarios la carpeta no existe —y eso es a propósito—, así
        // que se abre la del render, que es donde está el video.
        window.rv.abrirEnFinder(estado.datos && estado.datos.existeFeedback ? carpeta : rutaActual());
    });

    $('#btn-copiar-ruta').addEventListener('click', async () => {
        if (!estado.datos || !estado.datos.existeFeedback) return;
        if (await window.rv.copiar(estado.datos.rutaFeedback)) avisar('Ruta copiada. Pegásela a Claude.', 'bien');
        else avisar('El navegador no dejó copiar la ruta.', 'mal');
    });

    $('#btn-exportar').addEventListener('click', () => exportar(null));
    $('#btn-exportar-clase').addEventListener('click', () => exportar(estado.claseId));
    window.rv.alAvanzarExport(({ hecho, total, nombre }) => {
        decirEstado(`Armando el encargo de ${nombre}… (${hecho + 1} de ${total})`);
    });
}

/** Cómo salieron los encargos, en una frase, o nada si salieron todos. */
function deLosEncargos(encargos) {
    if (!encargos) return '';
    if (encargos.sinModelo) return ' Sin encargos: elegí un modelo en Ajustes para que cada clase lleve uno.';
    if (encargos.fallados.length) return ` Sin encargo: ${encargos.fallados.join(', ')}.`;
    return '';
}

/**
 * Arma un documento en `Feedback/` y deja su ruta en el portapapeles.
 *
 * Copiar la ruta sin que la pidan es el paso que sigue siempre: lo que se hace
 * después de exportar es pegársela a Claude. El Finder se abre con ESE
 * archivo marcado, y no solo en la carpeta: con el del curso y los de varias
 * clases al lado, abrir la carpeta obligaba a buscar cuál era el recién hecho.
 */
async function exportar(clase) {
    decirEstado('Juntando todo el feedback…');
    const botones = [$('#btn-exportar'), $('#btn-exportar-clase')];
    // Mientras arma los encargos puede tardar un rato, y un segundo clic
    // largaría otro export encima del primero.
    for (const b of botones) b.disabled = true;
    let r;
    try {
        r = await window.rv.exportarFeedback(clase);
    } finally {
        for (const b of botones) b.disabled = false;
    }
    // El encargo nuevo de la versión abierta se ve en el panel sin recargar.
    if (rutaActual()) {
        estado.datos = await window.rv.comentariosLeer(rutaActual());
        pintar();
    }
    if (!r.ok) {
        decirEstado(r.error, 'mal');
        return;
    }

    // Por la red esto llega después de esperar el export entero, y el navegador
    // ya no lo cuenta como parte del toque: copiar puede no poder. Lo que se
    // dice abajo es lo que pasó, no lo que se intentó.
    const copiada = await window.rv.copiar(r.documento);
    if (!enLaRed()) window.rv.abrirEnFinder(r.documento);

    const cuantas = `${r.comentarios} ${r.comentarios === 1 ? 'ajuste' : 'ajustes'}`
        + ` en ${r.clases} ${r.clases === 1 ? 'clase' : 'clases'}`;
    // Los comentarios que quedaron abiertos en una versión vieja se dicen acá y
    // no solo adentro del documento: el que exporta puede querer resolverlos
    // antes de mandar, y adentro del archivo se entera Claude pero no él.
    const viejas = r.viejas && r.viejas.length
        ? ` Ojo: ${r.viejas.join(', ')} ${r.viejas.length === 1 ? 'tiene comentarios abiertos' : 'tienen comentarios abiertos'} en una versión que ya no es la última.`
        : '';
    const encargos = deLosEncargos(r.encargos);
    const ruta = copiada ? ' Ruta copiada.' : ` Está en ${r.documento}.`;
    decirEstado(`${cuantas} y ${r.archivos} archivos.${ruta}${viejas}${encargos}`, viejas || encargos ? 'mal' : 'bien');
}

export { cambiar, decirEstado };
