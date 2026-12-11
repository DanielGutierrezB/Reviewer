'use strict';
/**
 * preload.js — La única puerta entre la ventana y el sistema.
 *
 * La ventana no tiene Node: pide cosas por acá y el proceso principal decide.
 * La ruta de una carpeta arrastrada se obtiene con `webUtils.getPathForFile`,
 * porque desde Electron 32 el `File.path` de siempre ya no existe y el drop
 * quedaba sin ruta y sin error.
 *
 * **Qué puertas hay no está acá: está en `engine/canales.js`.** Esta es una de
 * las tres ventanas que leen esa lista —las otras son el cliente por la red y el
 * servidor que lo atiende—, y cada miembro de `window.rv` sale de una entrada.
 * La lista llega como argumento del proceso (`canales.argumento()`) y no con un
 * `require`: con `sandbox: true` el preload solo puede importar módulos de
 * Electron, y un `require('./engine/canales')` tira al arrancar.
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const PREFIJO = '--rv-canales=';

function superficie() {
    const crudo = process.argv.find(a => a.startsWith(PREFIJO));
    // Sin la lista la ventana arrancaría con un `window.rv` vacío y cada botón
    // fallaría por su cuenta, lejos de acá. Que falle una vez y diga por qué.
    if (!crudo) throw new Error('La ventana se creó sin `canales.argumento()` en `additionalArguments`.');
    return JSON.parse(crudo.slice(PREFIJO.length));
}

/**
 * Un escuchador de un canal que el proceso principal manda sin que nadie pida.
 *
 * `removeAllListeners` antes de cada registro, porque la ventana vuelve a
 * cablear todo al recargarse y dos escuchadores del mismo canal pintarían dos
 * veces.
 *
 * El `fn(carga)` cubre también a los canales que no mandan nada —`fn(undefined)`
 * es lo mismo que `fn()` para quien los usa—, así que no hace falta una
 * variante.
 */
const escuchar = canal => fn => {
    ipcRenderer.removeAllListeners(canal);
    ipcRenderer.on(canal, (e, carga) => fn(carga));
};

/** La misma cuenta que `canales.carga`, que desde acá no se puede importar. */
function invocar({ canal, args }) {
    if (args === undefined) return () => ipcRenderer.invoke(canal);
    if (args === 'directo') return valor => ipcRenderer.invoke(canal, valor);
    return (...valores) => ipcRenderer.invoke(canal, Object.fromEntries(args.map((n, i) => [n, valores[i]])));
}

/** Lo que se resuelve acá mismo, sin canal. */
const LOCALES = {
    rutaDe: file => {
        try {
            return webUtils.getPathForFile(file);
        } catch (e) {
            return null;
        }
    }
};

const rv = {};
for (const entrada of superficie()) {
    if (entrada.tipo === 'invoke') rv[entrada.nombre] = invocar(entrada);
    else if (entrada.tipo === 'escuchar') rv[entrada.nombre] = escuchar(entrada.canal);
    else if (LOCALES[entrada.nombre]) rv[entrada.nombre] = LOCALES[entrada.nombre];
    else throw new Error(`«${entrada.nombre}» es local y el preload no sabe resolverlo.`);
}

contextBridge.exposeInMainWorld('rv', rv);
