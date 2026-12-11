'use strict';
/**
 * seleccion.js — Elegir varias clases de la lista, como en el Finder, y qué se
 * puede hacer con ellas desde el clic derecho.
 *
 * Son funciones puras sobre ids y clases, sin DOM: el rango del ⇧, la regla
 * del clic derecho y qué opción del menú queda habilitada para una selección
 * mezclada son las partes que se pueden equivocar en silencio, y tienen sus
 * pruebas. El renglón y el menú los pintan `lista-clases.js` y `menu-clases.js`.
 *
 * **Elegir no es abrir.** El clic simple sigue haciendo lo de siempre —elige
 * esa sola y la abre en el visor— porque es lo que la mano ya sabe. ⌘ y ⇧ eligen
 * sin tocar el visor, así que la clase que se está mirando puede estar entre
 * las elegidas o no: son dos preguntas distintas y la lista las contesta por
 * separado.
 *
 * **El ⇧ es el de una tabla de macOS, no una suma.** El rango sale del ancla
 * —la última que se tocó sin ⇧— y reemplaza al rango del ⇧ anterior en vez de
 * acumularse: ⇧ clic más arriba achica lo que un ⇧ clic más abajo había
 * agrandado. Lo elegido con ⌘ antes de empezar el rango se conserva, que es
 * para lo que está `base`.
 */

import { nombreCorto } from './formato.js';

/** Una selección sin nada elegido. */
export function vacia() {
    return { elegidas: new Set(), ancla: null, base: new Set() };
}

/** Esta sola, como después de un clic simple. */
export function sola(id) {
    return { elegidas: new Set([id]), ancla: id, base: new Set([id]) };
}

/**
 * Los ids entre `desde` y `hasta`, los dos incluidos, en el orden de la lista.
 *
 * Sin ancla —o con una que ya no está en la lista— el rango es la clase tocada
 * sola: es lo que hace el Finder la primera vez, y lo contrario sería inventar
 * un punto de partida.
 */
export function rango(ids, desde, hasta) {
    const j = ids.indexOf(hasta);
    if (j < 0) return [];
    const i = ids.indexOf(desde);
    if (i < 0) return [hasta];
    return i <= j ? ids.slice(i, j + 1) : ids.slice(j, i + 1);
}

/**
 * Un clic en un renglón: la selección nueva y si hay que abrir la clase.
 *
 * Sin ancla todavía, el ⇧ arranca desde la que está abierta en el visor: es
 * la que el editor tiene en la cabeza como «donde estoy».
 *
 * @param {{elegidas: Set, ancla: string|null, base: Set}} sel
 * @param {string[]} ids las de la lista, en orden
 * @param {string} id la tocada
 * @param {{meta?: boolean, shift?: boolean, abierta?: string|null}} como
 * @returns {{sel: object, abrir: boolean}}
 */
export function clic(sel, ids, id, { meta = false, shift = false, abierta = null } = {}) {
    if (shift) {
        const ancla = sel.ancla ?? (ids.includes(abierta) ? abierta : id);
        const elegidas = new Set([...sel.base, ...rango(ids, ancla, id)]);
        return { sel: { elegidas, ancla, base: new Set(sel.base) }, abrir: false };
    }
    if (meta) {
        const elegidas = new Set(sel.elegidas);
        if (elegidas.has(id)) elegidas.delete(id);
        else elegidas.add(id);
        return { sel: { elegidas, ancla: id, base: new Set(elegidas) }, abrir: false };
    }
    return { sel: sola(id), abrir: true };
}

/** La misma selección sin las clases que ya no están en la lista. */
export function podar(sel, ids) {
    const hay = new Set(ids);
    const quedan = conjunto => new Set([...conjunto].filter(id => hay.has(id)));
    return { elegidas: quedan(sel.elegidas), ancla: hay.has(sel.ancla) ? sel.ancla : null, base: quedan(sel.base) };
}

/**
 * Sobre qué actúa un clic derecho en `id`, y cómo queda la selección.
 *
 * La regla del Finder: si la clase ya estaba elegida, el menú es de toda la
 * selección; si no, primero pasa a ser la única elegida. Lo que no se hace es
 * sumarla a las demás: un clic derecho en otra fila y un menú que borra cinco
 * es justo la sorpresa que no se puede permitir.
 */
export function objetivo(sel, ids, id) {
    if (sel.elegidas.has(id)) return { sel, ids: ids.filter(x => sel.elegidas.has(x)) };
    return { sel: sola(id), ids: [id] };
}

/**
 * Si vale la pena pintar la selección.
 *
 * Elegida solo la que está abierta es el estado de siempre después de un clic
 * simple, y el renglón ya lo dice con su marco. Pintarle además el relleno de
 * «elegida» haría que la lista se viera distinta de como se vio siempre para
 * decir lo mismo; el relleno aparece recién cuando la selección dice algo que
 * el marco no: otra clase, o más de una.
 */
export function seVe(sel, abierta) {
    return !(sel.elegidas.size === 0 || (sel.elegidas.size === 1 && sel.elegidas.has(abierta)));
}

// ─── El menú ─────────────────────────────────────────────────────────

const ultimaDe = clase => clase.versiones[clase.versiones.length - 1] || null;
const cuantasClases = n => (n === 1 ? '1 clase' : `${n} clases`);

/** Hasta tres nombres y cuántos más, para un `title` que no se vuelva una lista. */
function nombres(lista) {
    const vistos = lista.slice(0, 3).join(', ');
    return lista.length > 3 ? `${vistos} y ${lista.length - 3} más` : vistos;
}

/**
 * Las opciones del clic derecho para estas clases, en orden.
 *
 * Cada una dice sobre cuántas actúa cuando son varias, y las que no aplican a
 * ninguna quedan apagadas con el motivo, no escondidas: un menú que cambia de
 * forma según lo elegido obliga a buscar la opción cada vez, y una que falta
 * no dice por qué falta.
 *
 * @param {Array} clases las del objetivo, en el orden de la lista
 * @param {object} ctx lo que hace falta saber del resto de la ventana
 * @param {(archivo: string) => boolean} ctx.ocupada si el lote de Audio Pro la tiene
 * @param {boolean} ctx.loteCorriendo
 * @param {boolean} ctx.eligiendoAudio si está abierto el modo de las casillas
 * @param {Array|null} ctx.candidatas las de `audio-candidatas`, o `null` si no se pudieron pedir
 * @param {string|null} ctx.errorCandidatas
 * @param {string|null} ctx.redactandoEn la ruta de la versión con un comentario a medio escribir
 * @param {boolean} [ctx.enLaRed] si la ventana es la que se abrió por la red
 * @returns {Array<{accion: string, texto: string, habilitada: boolean, motivo: string,
 *   peligro?: boolean, datos?: any} | {separador: true}>}
 *
 * Abierta por la red el menú es otro, y es la excepción a «apagadas y no
 * escondidas»: Audio Pro, el Finder y la papelera no están apagados por lo
 * elegido sino porque son de la Mac, en todas las clases y siempre. Ahí no hay
 * nada que aprender del motivo, y en un teléfono el `title` que lo diría no se
 * ve nunca. Queda copiar las rutas, que el navegador sí sabe hacer.
 */
export function opciones(clases, ctx) {
    const total = clases.length;
    const conUltima = clases.map(clase => ({ clase, ultima: ultimaDe(clase) })).filter(x => x.ultima);

    if (ctx.enLaRed) return [copiar(conUltima)];

    return [
        volver(conUltima, total, ctx),
        procesar(conUltima, total, ctx),
        { separador: true },
        finder(conUltima),
        copiar(conUltima),
        { separador: true },
        borrarUltima(clases, ctx),
        borrarClase(clases, ctx)
    ];
}

function volver(conUltima, total, ctx) {
    const aplica = conUltima.filter(({ ultima }) => ultima.audioProcesado && !ultima.edicion && !ultima.archivada);
    const k = aplica.length;
    const op = {
        accion: 'volver',
        texto: total > 1 && k ? `Volver al audio original de ${cuantasClases(k)}…` : 'Volver al audio original…',
        habilitada: k > 0 && !ctx.loteCorriendo,
        datos: aplica
    };
    if (!k) op.motivo = total === 1 ? 'Esta clase no tiene el audio procesado.' : 'Ninguna de las elegidas tiene el audio procesado.';
    else if (ctx.loteCorriendo) op.motivo = 'Hay un proceso de audio corriendo: esperá a que termine.';
    else {
        op.motivo = 'El render vuelve a tener el audio con el que lo entregó Claude. Lo de Adobe se guarda: procesarla otra vez no lo vuelve a pagar.';
        if (k < total) op.motivo += `\n\nLas otras ${total - k} no tienen el audio procesado y no se tocan.`;
    }
    return op;
}

function procesar(conUltima, total, ctx) {
    const porArchivo = new Map((ctx.candidatas || []).map(c => [c.archivo, c]));
    // Las ya procesadas se pueden volver a procesar, pero no desde acá: un
    // clic derecho sobre veinte clases para procesar las tres que faltan no
    // puede mandar a Adobe las diecisiete que ya estaban. Volver a procesar
    // sigue siendo tildarla a mano en el modo de Audio Pro.
    const aplica = [];
    const saltadas = [];
    for (const { clase, ultima } of conUltima) {
        const c = porArchivo.get(ultima.archivo);
        if (c && c.marcada) aplica.push({ clase, ultima });
        else saltadas.push(`${clase.nombre} (${(c && c.motivo) || 'no se puede procesar'})`);
    }
    const k = aplica.length;
    const op = {
        accion: 'procesar',
        texto: total > 1 && k ? `Procesar el audio de ${cuantasClases(k)}` : 'Procesar el audio',
        habilitada: false,
        datos: aplica.map(x => x.ultima.archivo)
    };
    if (ctx.eligiendoAudio) {
        op.motivo = 'Estás eligiendo con las casillas: marcalas y apretá «Procesar» arriba.';
    } else if (!ctx.candidatas) {
        op.motivo = ctx.errorCandidatas || 'No se pudo saber qué clases se pueden procesar.';
    } else if (ctx.loteCorriendo) {
        op.motivo = 'Ya hay un proceso de audio corriendo: esperá a que termine.';
    } else if (!k) {
        const solo = total === 1 && porArchivo.get(conUltima[0] && conUltima[0].ultima.archivo);
        op.motivo = solo && solo.hecha
            ? 'Ya tiene el audio procesado. Para volver a procesarla, tildala en el modo de Audio Pro.'
            : (solo ? solo.motivo : `Ninguna se puede procesar: ${nombres(saltadas)}.`);
    } else {
        op.habilitada = true;
        op.motivo = 'Adobe borra lo que no sea voz: procesá versiones sin música ni efectos.';
        if (saltadas.length) op.motivo += `\n\nSe saltean ${saltadas.length}: ${nombres(saltadas)}.`;
    }
    return op;
}

/**
 * Mostrar en el Finder.
 *
 * Con varias, una por carpeta: Electron solo sabe señalar un archivo por vez,
 * y señalar diez de la misma carpeta seguidos deja seleccionado el último y
 * abre diez veces la misma ventana. Las clases de un curso viven casi todas en
 * la raíz, así que en la práctica es una ventana con la primera señalada y las
 * demás al lado.
 */
function finder(conUltima) {
    const porCarpeta = new Map();
    for (const { ultima } of conUltima) {
        const carpeta = ultima.ruta.slice(0, ultima.ruta.lastIndexOf('/'));
        if (!porCarpeta.has(carpeta)) porCarpeta.set(carpeta, ultima.ruta);
    }
    return {
        accion: 'finder',
        texto: 'Mostrar en Finder',
        habilitada: conUltima.length > 0,
        motivo: conUltima.length > 1
            ? 'Abre la carpeta con la primera señalada: el Finder no recibe varias de una vez desde acá.'
            : 'El render de la última versión, señalado en su carpeta.',
        datos: [...porCarpeta.values()]
    };
}

function copiar(conUltima) {
    const n = conUltima.length;
    return {
        accion: 'copiar',
        texto: n > 1 ? `Copiar las ${n} rutas` : 'Copiar la ruta',
        habilitada: n > 0,
        motivo: n > 1 ? 'La del render de la última versión de cada una, un renglón por clase.' : 'La del render de la última versión.',
        datos: conUltima.map(x => x.ultima.ruta).join('\n')
    };
}

/**
 * Lo que impide borrar algo: Audio Pro trabajando sobre esas versiones, o un
 * comentario a medio escribir en una de ellas.
 *
 * Con uno solo bloqueado se apaga la opción entera, a diferencia de procesar
 * o volver, que se saltean lo que no aplica: un borrado que deja afuera parte
 * de lo elegido y lo dice en letra chica es uno que se confirma creyendo que
 * se llevó todo.
 */
function bloqueoDeBorrar(pares, ctx) {
    const ocupadas = pares.filter(({ version }) => ctx.ocupada(version.archivo)).map(({ clase }) => clase.nombre);
    if (ocupadas.length) {
        return `${nombres([...new Set(ocupadas)])} ${ocupadas.length === 1 ? 'se está' : 'se están'} procesando con Audio Pro: esperá a que termine.`;
    }
    if (ctx.redactandoEn && pares.some(({ version }) => version.ruta === ctx.redactandoEn)) {
        return 'Estás escribiendo un comentario en una de esas versiones: guardalo o cancelalo antes.';
    }
    return null;
}

function borrarUltima(clases, ctx) {
    const aplica = clases.filter(c => c.versiones.length > 1);
    const k = aplica.length;
    const total = clases.length;
    const op = {
        accion: 'borrar-ultima',
        peligro: true,
        texto: total === 1
            ? `Borrar solo la ${ultimaDe(clases[0]) ? nombreCorto(ultimaDe(clases[0])) : 'última versión'}…`
            : `Borrar solo la última versión${k ? ` de ${cuantasClases(k)}` : ''}…`,
        habilitada: false,
        datos: aplica.map(c => c.id)
    };
    const bloqueo = bloqueoDeBorrar(aplica.map(clase => ({ clase, version: ultimaDe(clase) })), ctx);
    if (!k) {
        op.motivo = total === 1
            ? 'Es la única versión: para sacarla, borrá la clase entera.'
            : 'Todas tienen una sola versión: para sacarlas, borrá las clases enteras.';
    } else if (bloqueo) {
        op.motivo = bloqueo;
    } else {
        op.habilitada = true;
        op.motivo = total === 1
            ? `Deshace la última entrega: la clase queda con la ${nombreCorto(clases[0].versiones[clases[0].versiones.length - 2])}. Antes de tirar nada dice todo lo que se va.`
            : 'Deshace la última entrega de cada una. Antes de tirar nada dice todo lo que se va.';
        if (k < total) op.motivo += `\n\nSe saltean ${total - k} que tienen una sola versión.`;
    }
    return op;
}

function borrarClase(clases, ctx) {
    const total = clases.length;
    const versiones = clases.reduce((n, c) => n + c.versiones.length, 0);
    let texto;
    if (total === 1) texto = versiones === 1 ? 'Borrar la clase…' : `Borrar la clase y sus ${versiones} versiones…`;
    else texto = `Borrar ${total} clases con sus ${versiones} versiones…`;
    const bloqueo = bloqueoDeBorrar(clases.flatMap(clase => clase.versiones.map(version => ({ clase, version }))), ctx);
    return {
        accion: 'borrar-clase',
        peligro: true,
        texto,
        habilitada: total > 0 && !bloqueo,
        motivo: bloqueo || 'Todas las versiones, también las de Pre versions, con sus comentarios y el trabajo de Audio Pro. Va a la papelera del Mac, y antes de tirar nada dice todo lo que se va.',
        datos: clases.map(c => c.id)
    };
}
