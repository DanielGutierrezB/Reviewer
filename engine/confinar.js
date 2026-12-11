'use strict';
/**
 * confinar.js — Si una ruta que llegó por la red cae adentro de lo que la red
 * puede tocar.
 *
 * La ventana de la Mac es del dueño, y los handlers de `main/` le creen las
 * rutas que manda: la eligió en un diálogo, la soltó desde el Finder. Por la
 * red esa suposición deja de valer, y un `adjuntoOjear('/Users/…/Desktop/x.png')`
 * o un `comentarioAdjuntar` con `origen: '/etc/…'` leería o copiaría cualquier
 * cosa de la Mac. Lo que decide si se atiende está acá, y lo aplica una sola
 * vez `main/servidor.js` antes de pasarle el pedido al handler —los handlers
 * no se enteraron—.
 *
 * **Se compara la ruta como la va a abrir el sistema, no como vino escrita.**
 * `path.resolve` solo junta letras: `<carpeta>/enlace/x` con `enlace` apuntando
 * a `/Users` pasa por adentro y abre afuera. Acá se resuelve con `realpath` lo
 * que existe, y lo que todavía no existe —la carpeta de una versión que no
 * tiene comentarios, un PNG por escribir— hasta su antepasado más cercano que
 * sí existe, con el resto pegado detrás.
 *
 * **`..` no se resuelve: se rechaza.** Resolverlo a mano es decidir si se sube
 * desde el enlace o desde lo que el enlace apunta, y el sistema decide lo
 * segundo. Ninguna ventana honesta manda un `..`: las rutas que viajan salieron
 * del escaneo del main, ya armadas.
 */

const fs = require('fs');
const path = require('path');

const canales = require('./canales');

/**
 * La ruta con los enlaces resueltos, o `null` si no es una ruta que se pueda
 * acotar: vacía, relativa, con `..`, con un NUL o con un enlace roto en el
 * camino.
 *
 * Relativa se rechaza aunque parezca inofensiva: el handler la resolvería
 * contra el directorio del proceso, que es la app.
 *
 * El enlace roto se rechaza porque escribir sobre él crea el archivo en su
 * destino, que puede estar en cualquier lado, y `realpath` no tiene cómo
 * decir dónde: contesta lo mismo que para algo que no existe.
 */
function real(ruta) {
    if (typeof ruta !== 'string' || !ruta || ruta.includes('\0') || !path.isAbsolute(ruta)) return null;
    if (ruta.split(/[\\/]+/).includes('..')) return null;
    let actual = path.normalize(ruta);
    const resto = [];
    for (;;) {
        try {
            return path.join(fs.realpathSync.native(actual), ...resto);
        } catch (e) {
            if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return null;
            try {
                fs.lstatSync(actual);
                return null;
            } catch (sinNada) { /* no está ni como enlace: se sube un nivel */ }
            const arriba = path.dirname(actual);
            if (arriba === actual) return null;
            resto.unshift(path.basename(actual));
            actual = arriba;
        }
    }
}

/** Si `ruta` cae adentro de `base` (o es ella), las dos ya resueltas. */
function dentroDe(base, ruta) {
    const raiz = real(base);
    const donde = real(ruta);
    if (!raiz || !donde) return false;
    return donde === raiz || donde.startsWith(raiz + path.sep);
}

/** Si `a` y `b` son la misma carpeta en el disco, las dos ya resueltas. */
function mismaCarpeta(a, b) {
    const x = real(a);
    return Boolean(x) && x === real(b);
}

/**
 * Lo que tiene de malo un pedido que llegó por la red, o `null` si se puede
 * atender.
 *
 * @param {Array<{donde: string, como: string, valor: any}>} rutas las de `canales.rutasDe`
 * @param {object} lugares
 * @param {string|null} lugares.raiz la carpeta abierta
 * @param {string[]} [lugares.tambien] otras carpetas que la red puede nombrar (las subidas)
 * @param {() => string[]} [lugares.recientes] las carpetas recientes de la Mac; se piden solo si hacen falta
 */
function revisar(rutas, { raiz, tambien = [], recientes = () => [] }) {
    for (const { donde, como, valor } of rutas) {
        // `null` es un campo vacío a propósito —el `origen` de un adjunto que
        // viaja en bytes— y no nombra nada. Una cadena vacía sí cuenta: para
        // los handlers es una ruta relativa al directorio de la app.
        if (valor === null || valor === undefined) continue;
        const cual = donde === '.' ? 'Esa ruta' : `«${donde}»`;
        if (como === canales.RECIENTE) {
            // Con una carpeta abierta no hay otra que un remoto pueda nombrar,
            // ni siquiera la misma: abrir es salir de «la Mac está vacía», y
            // sumarse a la de la Mac es `releerCarpeta`, que no lleva ruta.
            if (raiz) return 'La Mac ya tiene una carpeta abierta, y desde acá se sigue esa.';
            if (!recientes().some(c => mismaCarpeta(c, valor))) return `${cual} no es una de las carpetas recientes de la Mac.`;
            continue;
        }
        if (como !== canales.ADENTRO) return `${cual} no dice cómo acotarse.`;
        if (!raiz) return 'No hay ninguna carpeta abierta en la Mac.';
        if (![raiz, ...tambien].some(base => dentroDe(base, valor))) return `${cual} queda afuera de la carpeta abierta.`;
    }
    return null;
}

module.exports = { real, dentroDe, mismaCarpeta, revisar };
