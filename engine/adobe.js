'use strict';
/**
 * adobe.js — El token de Adobe y el contador de créditos, en el disco.
 *
 * **Los dos archivos son los MISMOS que usa el panel de Audio Pro en
 * Premiere**, y eso es a propósito: las dos herramientas le hablan al mismo
 * endpoint con la misma cuenta, así que quien acaba de iniciar sesión en una
 * no tiene por qué volver a hacerlo en la otra. El límite de créditos también
 * se comparte, que es lo honesto: el límite es de la cuenta y no de la app, y
 * un lote que Premiere dejó sin créditos no va a andar acá tampoco.
 *
 * **El token queda en texto plano en el home**, que es lo contrario de lo que
 * hace el resto de esta app —los secretos van cifrados con el Llavero—. Es una
 * excepción pedida y decidida: compartirlo con el panel es lo que evita dos
 * logins, y el Llavero no se puede compartir entre dos apps distintas sin
 * firmarlas con el mismo equipo. El archivo lo escribe el panel desde hace
 * tiempo; Reviewer lo lee y lo escribe igual, con permisos 0600.
 *
 * Acá no hay ventanas ni red: esto es el disco y las cuentas. Quién abre el
 * login y quién le pregunta a Adobe es `main/audio.js`, que es el que puede
 * tocar el sistema. Esa separación es la que deja probar el vencimiento y el
 * contador de créditos sin Electron y sin internet.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

/** La página de Adobe Podcast de la que sale el token. */
const URL_ADOBE = 'https://podcast.adobe.com/en/enhance';

/**
 * Cuánto dura el límite cuando Adobe no dice cuánto.
 *
 * Una hora, igual que el panel: es lo que históricamente tardó en volver el
 * endpoint, y adivinar menos gasta un pedido para que te digan que no otra vez.
 */
const LIMITE_POR_DEFECTO_MS = 3600_000;

function archivoToken() {
    return path.join(os.homedir(), '.adobe-podcast-premiere-token');
}

function archivoLimite() {
    return path.join(os.homedir(), '.adobe-podcast-premiere-limit');
}

/**
 * Si eso tiene forma de token.
 *
 * Un token de IMS es un JWT, así que siempre empieza con el base64 de `{"alg`.
 * Es una guarda barata contra un pegado a medias que llegaría al endpoint.
 */
function pareceToken(t) {
    return typeof t === 'string' && t.indexOf('eyJ') === 0;
}

function leerToken(archivo = archivoToken()) {
    try {
        const guardado = fs.readFileSync(archivo, 'utf8').trim();
        return pareceToken(guardado) ? guardado : null;
    } catch (e) {
        return null;
    }
}

function guardarToken(token, archivo = archivoToken()) {
    // 0600 y no lo que diga el `umask`: es un token de la cuenta de Adobe en
    // el home, y el panel lo escribe así.
    fs.writeFileSync(archivo, token, { encoding: 'utf8', mode: 0o600 });
}

function borrarToken(archivo = archivoToken()) {
    try {
        fs.rmSync(archivo, { force: true });
    } catch (e) { /* ya no estaba */ }
}

// ─── El límite de créditos ────────────────────────────────────────────
//
// Se guarda en el disco porque corre con el reloj de la pared y no con la app
// abierta: cerrar Reviewer no puede perder la cuenta regresiva, ni hacer que
// el próximo intento gaste un pedido para que Adobe conteste lo mismo.

/**
 * Lo que dice el archivo, sin juzgar si ya pasó.
 *
 * Devolverlo crudo y no «vencido = no hay» es lo que deja que
 * `estadoDelLimite` borre el archivo viejo: si acá se filtrara, quien pregunta
 * recibiría un cero y el archivo se quedaría en el home para siempre.
 */
function leerLimite(archivo = archivoLimite()) {
    try {
        const l = JSON.parse(fs.readFileSync(archivo, 'utf8'));
        const hasta = Number(l && l.retryAt);
        if (Number.isFinite(hasta) && hasta > 0) {
            return { hasta, avisado: Number(l.reported) || 0 };
        }
    } catch (e) { /* no hay límite anotado */ }
    return { hasta: 0, avisado: 0 };
}

function guardarLimite(segundos, archivo = archivoLimite()) {
    const ahora = Date.now();
    const hasta = ahora + (segundos > 0 ? segundos * 1000 : LIMITE_POR_DEFECTO_MS);
    try {
        fs.writeFileSync(archivo, JSON.stringify({ retryAt: hasta, reported: ahora }));
    } catch (e) { /* si no se puede anotar, se reintenta y Adobe dirá que no */ }
    return { hasta, avisado: ahora };
}

function borrarLimite(archivo = archivoLimite()) {
    try {
        fs.rmSync(archivo, { force: true });
    } catch (e) { /* ya no estaba */ }
}

/**
 * Cómo está el límite ahora, para mostrarlo.
 *
 * `cuandoVuelve` es la hora en que se puede volver a intentar, y `faltanMs` lo
 * que queda. Un límite que ya pasó se borra solo: el archivo viejo no tiene
 * que hacer que la app diga «sin créditos» mañana.
 */
function estadoDelLimite(archivo = archivoLimite()) {
    const { hasta, avisado } = leerLimite(archivo);
    if (!hasta) return { limitado: false, faltanMs: 0, cuandoVuelve: null, avisado: 0 };
    if (hasta <= Date.now()) {
        borrarLimite(archivo);
        return { limitado: false, faltanMs: 0, cuandoVuelve: null, avisado };
    }
    return { limitado: true, faltanMs: hasta - Date.now(), cuandoVuelve: hasta, avisado };
}

module.exports = {
    URL_ADOBE,
    LIMITE_POR_DEFECTO_MS,
    archivoToken,
    archivoLimite,
    pareceToken,
    leerToken,
    guardarToken,
    borrarToken,
    leerLimite,
    guardarLimite,
    borrarLimite,
    estadoDelLimite
};
