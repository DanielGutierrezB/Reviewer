'use strict';
/**
 * borrado.js — Qué se va a la papelera cuando el editor borra una clase desde
 * la lista, y en qué orden.
 *
 * Borrar acá es borrar trabajo: los comentarios de una versión, sus cuadros,
 * sus dibujos y lo que el editor les colgó, y el trabajo de Audio Pro con el
 * audio original adentro. Por eso tres reglas que no se negocian:
 *
 * - **Va a la papelera del Mac, nunca se borra de verdad.** Quien tira es
 *   `shell.trashItem`, que deja todo recuperable desde el Finder; este módulo
 *   no borra nada, arma la lista y la recorre con la función que le pasen. No
 *   es la `.papelera` de `workspace.js`: esa es la red del ⌘Z de un comentario
 *   y se vacía sola al cambiar de render.
 * - **El diálogo dice exactamente lo que se va**, por nombre, con cuántos
 *   archivos y cuánto pesan, y nombra los comentarios con su número. Se arma
 *   acá, de la misma lista que después se recorre: un texto armado aparte es
 *   como el diálogo termina prometiendo una cosa y la papelera recibiendo otra.
 * - **Lo que acompaña al render se va con él**: su carpeta —comentarios,
 *   `frames/`, `dibujos/`, `adjuntos/`— y su carpeta de trabajo en
 *   `.audiopro/`. Dejarlas sería dejar huérfano trabajo del editor al lado de
 *   un video que ya no está, invisible para la lista y para Claude.
 *
 * **Los dos alcances.** Un renglón de la lista es una clase con varias
 * versiones, así que «borrar la clase» se puede leer de dos maneras, y las dos
 * son pedidos reales y distintos:
 *
 * - `ultima`: la última versión, que es la que el renglón muestra en su cajita
 *   y la que se abre al tocarlo. Es deshacer una entrega —Claude mandó una v5
 *   que no sirve— y la clase sigue en la lista con la anterior. Por eso pide
 *   que haya una anterior: borrar la única versión es borrar la clase, y eso
 *   tiene su propia opción con su propio texto.
 * - `clase`: todas sus versiones, también las de `Pre versions/`. Es sacarla
 *   del curso.
 *
 * Lo que no hay es «la versión abierta en el visor»: el menú actúa sobre
 * renglones, y con varios elegidos la abierta es de uno solo de ellos.
 *
 * **Una versión archivada que también es historia de otra clase se queda.**
 * `versiones.colgarArchivadas` cuelga la clase entera de antes de partirse de
 * sus dos partes; borrar una parte no puede llevarse la historia de la otra.
 */

const fs = require('fs');
const path = require('path');

const proceso = require('./audio-proceso');
const workspace = require('./workspace');

const ALCANCES = ['ultima', 'clase'];

/** Cómo se llama una versión en el diálogo: igual que en la lista (`nombreCorto` de `src/js/formato.js`). */
const corto = version => (version.edicion ? 'edición' : version.etiqueta);

/** Cuántos archivos hay adentro de algo y cuánto pesan, contando las carpetas enteras. */
function medir(ruta) {
    let st;
    try {
        st = fs.lstatSync(ruta);
    } catch (e) {
        return { archivos: 0, bytes: 0 };
    }
    if (!st.isDirectory()) return { archivos: 1, bytes: st.size };
    let archivos = 0;
    let bytes = 0;
    for (const nombre of fs.readdirSync(ruta)) {
        const adentro = medir(path.join(ruta, nombre));
        archivos += adentro.archivos;
        bytes += adentro.bytes;
    }
    return { archivos, bytes };
}

/**
 * Lo que se va con una versión, en el orden en que se tira.
 *
 * **El render primero.** Si algo falla a la mitad, lo que queda tiene que ser
 * lo menos dañino: una carpeta de comentarios sin su video es basura que no se
 * ve; un video sin su carpeta es una clase que aparece en la lista con cero
 * comentarios, y eso se lee como trabajo perdido.
 *
 * Una edición es una carpeta entera que trajo Claude, y su feedback vive
 * adentro (`workspace.carpetaDeVersion`): se va de una sola pieza.
 */
function piezasDe(raiz, version) {
    const piezas = [];
    const agregar = (ruta, que) => {
        if (!fs.existsSync(ruta)) return;
        piezas.push({ ruta, que, version: version.ruta, ...medir(ruta) });
    };
    if (version.edicion) {
        agregar(path.dirname(version.ruta), 'edicion');
        return piezas;
    }
    agregar(version.ruta, 'render');
    agregar(workspace.carpetaDeVersion(version.ruta), 'carpeta');
    agregar(proceso.rutas(raiz, path.basename(version.ruta)).trabajo, 'audiopro');
    return piezas;
}

/**
 * La lista de lo que se mandaría a la papelera, sin tocar nada.
 *
 * @param {string} raiz
 * @param {Array} clases las de la carpeta abierta, todas: hacen falta las que
 *   no se borran para saber qué versión archivada es de alguien más
 * @param {{ids: string[], alcance: string, ocupada?: (archivo: string) => boolean}} pedido
 *   `ocupada` dice si Audio Pro está trabajando sobre ese render
 * @returns {{alcance, clases: Array, piezas: Array, archivos: number, bytes: number,
 *   comentarios: number, compartidas: Array, problemas: string[]}}
 */
function plan(raiz, clases, { ids, alcance, ocupada = () => false } = {}) {
    const problemas = [];
    const vacio = { alcance, clases: [], piezas: [], archivos: 0, bytes: 0, comentarios: 0, compartidas: [], problemas };
    if (!ALCANCES.includes(alcance)) {
        problemas.push('No se sabe qué borrar: ni la última versión ni la clase entera.');
        return vacio;
    }
    const pedidas = [...new Set(Array.isArray(ids) ? ids : [])];
    if (!pedidas.length) {
        problemas.push('No hay ninguna clase elegida.');
        return vacio;
    }

    const elegidas = [];
    for (const id of pedidas) {
        const clase = (clases || []).find(c => c.id === id);
        if (clase) elegidas.push(clase);
        else problemas.push('Una de las clases elegidas ya no está en la carpeta: recargá la lista.');
    }
    if (problemas.length) return vacio;

    const quedan = new Set();
    for (const clase of clases) {
        if (pedidas.includes(clase.id)) continue;
        for (const v of clase.versiones) quedan.add(v.ruta);
    }

    const resultado = { ...vacio, clases: [] };
    const vistas = new Set();
    for (const clase of elegidas) {
        const todas = clase.versiones || [];
        if (alcance === 'ultima' && todas.length < 2) {
            problemas.push(`«${clase.nombre}» tiene una sola versión: para sacarla, borrá la clase entera.`);
            continue;
        }
        const vanSe = alcance === 'ultima' ? todas.slice(-1) : todas;
        const fila = { id: clase.id, nombre: clase.nombre, versiones: [], queda: null };
        if (alcance === 'ultima') fila.queda = corto(todas[todas.length - 2]);

        for (const version of vanSe) {
            if (vistas.has(version.ruta)) continue;
            vistas.add(version.ruta);
            if (ocupada(path.basename(version.ruta))) {
                problemas.push(`«${clase.nombre}» se está procesando con Audio Pro: esperá a que termine.`);
                continue;
            }
            if (quedan.has(version.ruta)) {
                const de = clases.find(c => !pedidas.includes(c.id) && c.versiones.some(v => v.ruta === version.ruta));
                resultado.compartidas.push({ clase: clase.nombre, etiqueta: corto(version), de: de ? de.nombre : '' });
                continue;
            }
            const piezas = piezasDe(raiz, version);
            for (const p of piezas) {
                if (!workspace.dentroDe(raiz, p.ruta)) problemas.push(`«${p.ruta}» está fuera de la carpeta del curso: no se toca.`);
            }
            const comentarios = workspace.cuantosComentarios(version.ruta);
            fila.versiones.push({
                etiqueta: corto(version),
                archivo: version.archivo || path.basename(version.ruta),
                ruta: version.ruta,
                archivada: Boolean(version.archivada),
                edicion: Boolean(version.edicion),
                comentarios,
                piezas
            });
            resultado.piezas.push(...piezas);
            resultado.comentarios += comentarios;
        }
        if (fila.versiones.length) resultado.clases.push(fila);
    }

    for (const p of resultado.piezas) {
        resultado.archivos += p.archivos;
        resultado.bytes += p.bytes;
    }
    if (!problemas.length && !resultado.piezas.length) {
        problemas.push('No queda nada que mandar a la papelera: ya no está en el disco.');
    }
    resultado.problemas = [...new Set(problemas)];
    return resultado;
}

/**
 * Lo que identifica un plan, para comprobar que lo que se tira es lo que se
 * confirmó.
 *
 * Entre el diálogo y el borrado pasa el tiempo que el editor tarde en leer:
 * Claude puede haber entregado otra versión o el lote haber reemplazado un
 * render. Con la firma distinta no se tira nada y se vuelve a preguntar.
 */
function firma(p) {
    return p.piezas.map(x => `${x.ruta}\t${x.archivos}\t${x.bytes}`).join('\n');
}

/** Un peso para leer, con coma como se escribe acá. */
function peso(bytes) {
    const n = Number(bytes) || 0;
    const coma = x => x.toFixed(1).replace('.', ',').replace(/,0$/, '');
    if (n < 1e3) return `${n} B`;
    if (n < 1e6) return `${Math.round(n / 1e3)} kB`;
    if (n < 1e9) return `${Math.round(n / 1e6)} MB`;
    return `${coma(n / 1e9)} GB`;
}

const unoOVarios = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const archivosYPeso = p => `${unoOVarios(p.archivos, 'archivo', 'archivos')}, ${peso(p.bytes)}`;

/** Las líneas de una versión: el render, y debajo lo que se va con él. */
function lineasDe(v) {
    const lineas = [];
    for (const p of v.piezas) {
        if (p.que === 'render') {
            lineas.push(`• ${v.archivo}${v.archivada ? ' (en Pre versions)' : ''} — ${peso(p.bytes)}`);
        } else if (p.que === 'edicion') {
            lineas.push(`• ${v.archivo}/ — el montaje sin renderizar, ${archivosYPeso(p)}`
                + (v.comentarios ? `, también sus ${unoOVarios(v.comentarios, 'comentario', 'comentarios')}` : ''));
        } else if (p.que === 'carpeta') {
            lineas.push(v.comentarios
                ? `   también sus ${unoOVarios(v.comentarios, 'comentario', 'comentarios')}, con sus cuadros, dibujos y adjuntos (${archivosYPeso(p)})`
                : `   y su carpeta «${path.basename(p.ruta)}», sin comentarios (${archivosYPeso(p)})`);
        } else if (p.que === 'audiopro') {
            lineas.push(`   y su trabajo de Audio Pro: el audio original y lo de Adobe (${archivosYPeso(p)})`);
        }
    }
    return lineas;
}

/**
 * El diálogo de confirmar: `{titulo, detalle, aceptar}`, lo que recibe el
 * `confirmar` de `main/sistema.js`.
 *
 * Nombra cada render y cuenta los comentarios con número, porque «¿borrar 3
 * elementos?» es la pregunta que se contesta que sí sin leer. Y dice adónde va,
 * que es lo que deja apretar el botón sin miedo.
 */
function texto(p) {
    const versiones = p.clases.reduce((n, c) => n + c.versiones.length, 0);
    const una = p.clases.length === 1 ? p.clases[0] : null;
    let titulo;
    if (p.alcance === 'ultima') {
        titulo = una
            ? `¿Mandar la ${una.versiones[0].etiqueta} de «${una.nombre}» a la papelera?`
            : `¿Mandar la última versión de ${p.clases.length} clases a la papelera?`;
    } else {
        titulo = una
            ? `¿Mandar «${una.nombre}» a la papelera, con ${versiones === 1 ? 'su única versión' : `sus ${versiones} versiones`}?`
            : `¿Mandar ${p.clases.length} clases a la papelera, con sus ${versiones} versiones?`;
    }

    const bloques = [];
    for (const c of p.clases) {
        const lineas = c.versiones.flatMap(lineasDe);
        if (!una) lineas.unshift(`${c.nombre}:`);
        if (c.queda) lineas.push(`   La clase queda con la ${c.queda} como última.`);
        bloques.push(lineas.join('\n'));
    }
    for (const x of p.compartidas) {
        bloques.push(`La ${x.etiqueta} de «${x.clase}» se queda: también es historia de «${x.de}».`);
    }

    const total = p.comentarios
        ? `En total, ${archivosYPeso(p)}, con ${unoOVarios(p.comentarios, 'comentario', 'comentarios')} adentro.`
        : `En total, ${archivosYPeso(p)}.`;
    bloques.push(`${total}\nVa a la papelera del Mac: se recupera desde el Finder mientras no la vacíes.`);

    return { titulo, detalle: bloques.join('\n\n'), aceptar: 'Mandar a la papelera' };
}

/**
 * Recorre el plan con `tirar` y se frena en la primera que falla.
 *
 * Frenar y no seguir: lo que viene después de una pieza que no se fue es lo
 * que la acompaña —la carpeta de comentarios de un render que sigue en su
 * lugar—, y tirarlo igual dejaría ese render sin sus comentarios. Lo que ya
 * no estaba en el disco se saltea sin contarlo como falla: es el estado que se
 * quería.
 *
 * @param {object} p el de `plan`
 * @param {(ruta: string) => Promise<void>} tirar
 * @returns {Promise<{ok: boolean, tiradas: Array, fallo: object|null, versionesIdas: string[]}>}
 */
async function ejecutar(p, tirar) {
    const tiradas = [];
    let fallo = null;
    for (const pieza of p.piezas) {
        if (!fs.existsSync(pieza.ruta)) continue;
        try {
            await tirar(pieza.ruta);
            tiradas.push(pieza);
        } catch (e) {
            fallo = { ...pieza, error: (e && e.message) || String(e) };
            break;
        }
    }
    const versionesIdas = tiradas.filter(x => x.que === 'render' || x.que === 'edicion').map(x => x.version);
    return { ok: !fallo, tiradas, fallo, versionesIdas };
}

/** Lo que se le dice al editor cuando terminó, salga bien o a medias. */
function resumen(r) {
    const idas = r.versionesIdas.length;
    const pesoIdo = peso(r.tiradas.reduce((n, x) => n + x.bytes, 0));
    if (r.ok) {
        return `${idas === 1 ? 'Se mandó 1 versión' : `Se mandaron ${idas} versiones`} a la papelera (${pesoIdo}).`;
    }
    const antes = r.tiradas.length
        ? ` Antes se fueron ${unoOVarios(r.tiradas.length, 'cosa', 'cosas')} (${pesoIdo}), que están en la papelera.`
        : ' No se tiró nada.';
    return `No se pudo mandar «${path.basename(r.fallo.ruta)}» a la papelera: ${r.fallo.error}.${antes} Lo demás quedó en su lugar.`;
}

module.exports = { ALCANCES, plan, firma, texto, ejecutar, resumen, peso, medir };
