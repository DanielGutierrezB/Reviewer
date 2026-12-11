'use strict';
/**
 * copias.js — Lo que la app guarda en la caché a partir de un render, y cómo
 * se tira cuando el render se va o cambia.
 *
 * Son cuatro —el proxy, el «antes» de Audio Pro, la versión liviana y la
 * onda— y las cuatro llevan en la clave el tamaño y la fecha del render. Cuando
 * el render cambia (Audio Pro lo reemplaza) o se va (a la papelera), nadie las
 * vuelve a encontrar, pero siguen ocupando disco: gigas, con un curso entero.
 * Por eso quien cambia o tira un render pide esta lista y la borra.
 *
 * Está en un solo lugar porque son dos los que la piden, y el día que aparezca
 * una quinta copia, agregarla a uno solo de los dos caminos dejaría gigas
 * huérfanos en el otro.
 *
 * **La lista se pide ANTES de tocar el render.** Las rutas salen de su tamaño
 * y su fecha: después de un `rename` ya son las del archivo nuevo, y después
 * de mandarlo a la papelera no sale ninguna.
 */

const fs = require('fs');

const onda = require('./onda');
const proxy = require('./proxy');

/** Las copias de la caché que salieron de este render, con la clave de ahora. */
function de(ruta) {
    return [
        proxy.rutaDeProxy(ruta),
        proxy.rutaDeAntes(ruta),
        proxy.rutaDeLiviano(ruta),
        onda.rutaDeCache(ruta)
    ].filter(Boolean);
}

/**
 * Las borra de verdad, sin papelera: son de la app y se rehacen solas, y en la
 * papelera del editor solo ocuparían gigas sin devolverle nada.
 */
function tirar(rutas) {
    for (const f of rutas) {
        try { fs.rmSync(f, { force: true }); } catch (e) { /* ya no estaba */ }
    }
}

module.exports = { de, tirar };
