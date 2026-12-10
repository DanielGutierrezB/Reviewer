'use strict';
/**
 * main/adobe.js — La sesión de Adobe: el token, las ventanas de login y los
 * canales `adobe-*`.
 *
 * **El token es el MISMO archivo que usa el panel** (ver `engine/adobe.js`),
 * así que iniciar sesión en una herramienta sirve para la otra. Nada de ese
 * protocolo se inventa acá: se copia lo que el panel hizo andar.
 *
 * **Verificar no gasta créditos.** `phonos.checkToken` le pregunta al perfil
 * de Adobe IMS, que es una lectura, y no a Adobe Podcast. Por eso se puede
 * comprobar al abrir la pantalla y antes de cada lote sin que cueste nada.
 *
 * **La sesión de Adobe dura mucho más que el token.** Por eso, antes de pedir
 * un login, se intenta sacar un token nuevo de la sesión que ya hay: una
 * ventana oculta que carga la página de Adobe y lee su `adobeIMS`. Solo si eso
 * falla se le muestra algo a alguien.
 *
 * Quien gasta la sesión es `main/audio.js`, y la usa por tres funciones que
 * `main.js` le pasa en el `registrar`: `alistar` antes de subir, `pedirLogin`
 * cuando Adobe la rechaza a mitad de un lote, y `olvidar` cuando la da por
 * caída. Es todo lo que el proceso de audio necesita saber de una sesión, y
 * con eso las ventanas, el token y la página de Adobe no salen de acá.
 */

const { BrowserWindow, ipcMain } = require('electron');

const adobe = require('../engine/adobe');
const phonos = require('../engine/audiopro/enhance/phonos');

let puente = {
    mandar: () => {},
    anotar: () => {}
};

/** Cuánto se espera a que la sesión de Adobe suelte un token nuevo, sin molestar. */
const ESPERA_SILENCIOSA_MS = 20_000;

/** Lo que la ventana sabe de la sesión. Nunca lleva el token. */
let sesion = { conectado: false, como: null, email: null, verificando: false };

/**
 * El pedido de sesión en curso, compartido.
 *
 * Tres clases pueden llegar a Adobe casi juntas con el token vencido; cada una
 * pidiendo el suyo abriría tres ventanas ocultas peleando por el mismo
 * archivo. La primera pregunta y las demás esperan esa respuesta.
 */
let alistando = null;

let ventanaLogin = null;

function estadoDeSesion() {
    return { ...sesion, limite: adobe.estadoDelLimite() };
}

function avisarSesion() {
    puente.mandar('adobe-cambia', estadoDeSesion());
}

function ponerToken(token, como) {
    try {
        adobe.guardarToken(token);
    } catch (e) {
        puente.anotar('adobe.guarda', { ok: false, error: e.message });
    }
    sesion = { conectado: true, como, email: phonos.tokenInfo(token).email, verificando: false };
    avisarSesion();
}

/** La sesión se da por caída: se borra el token y la ventana se entera. */
function olvidar() {
    adobe.borrarToken();
    sesion = { conectado: false, como: null, email: null, verificando: false };
    avisarSesion();
}

/** Lee el token que la página de Adobe tiene cuando hay alguien con sesión. */
const LEER_TOKEN = 'window.adobeIMS && window.adobeIMS.getAccessToken && window.adobeIMS.getAccessToken()';

async function tokenDeLaPagina(win) {
    try {
        const t = await win.webContents.executeJavaScript(LEER_TOKEN);
        const tok = t && (t.token || t.tokenValue);
        return adobe.pareceToken(tok) ? tok : null;
    } catch (e) {
        // La página todavía no arrancó su `adobeIMS`: «todavía no» es la
        // respuesta normal de los primeros segundos.
        return null;
    }
}

/**
 * Mira la página de Adobe de `win` cada segundo hasta que aparezca un token, y
 * resuelve con él, o con `null` si cerraron la ventana o venció el `plazo`.
 * Sin `plazo` espera lo que haga falta: es el login, y lo cierra quien lo usa.
 *
 * La ventana se destruye al terminar, de cualquiera de las tres formas: una
 * página de Adobe que queda abierta y escondida sigue renovando su sesión de
 * fondo para nadie.
 */
function esperarToken(win, { plazo = null } = {}) {
    return new Promise(resolve => {
        let listo = false;
        const terminar = token => {
            if (listo) return;
            listo = true;
            clearInterval(reloj);
            clearTimeout(vence);
            if (!win.isDestroyed()) win.destroy();
            resolve(token || null);
        };

        const reloj = setInterval(async () => {
            if (win.isDestroyed()) return terminar(null);
            const tok = await tokenDeLaPagina(win);
            if (tok) terminar(tok);
        }, 1000);
        const vence = plazo ? setTimeout(() => terminar(null), plazo) : null;
        win.on('closed', () => terminar(null));
    });
}

/**
 * Un token nuevo a partir de la sesión del navegador, sin mostrar nada.
 *
 * La ventana se crea con un tamaño real y escondida, no de 1×1: a un píxel, la
 * página de Adobe nunca termina de arrancar y el token no aparece nunca —el
 * panel se comió ese error y lo dejó escrito—.
 */
function renovarEnSilencio() {
    const win = new BrowserWindow({
        show: false,
        width: 480,
        height: 720,
        webPreferences: { partition: 'persist:adobe', sandbox: true, contextIsolation: true }
    });
    const token = esperarToken(win, { plazo: ESPERA_SILENCIOSA_MS });
    win.loadURL(adobe.URL_ADOBE).catch(() => {
        if (!win.isDestroyed()) win.destroy();
    });
    return token;
}

/**
 * Abre el login de Adobe y resuelve cuando hay token, o `null` si lo cerraron.
 *
 * Una sola ventana por vez: dos logins abiertos a la vez son dos sesiones
 * peleando por el mismo archivo. Cerrarla es cancelar, y no se vuelve a abrir
 * sola: insistir con una ventana que alguien acaba de cerrar es lo que hacía
 * el panel viejo y lo que este dejó de hacer.
 */
function abrirLogin() {
    if (ventanaLogin && !ventanaLogin.isDestroyed()) {
        ventanaLogin.focus();
        return Promise.resolve(null);
    }

    const win = new BrowserWindow({
        width: 520,
        height: 780,
        title: 'Iniciar sesión en Adobe',
        webPreferences: { partition: 'persist:adobe', sandbox: true, contextIsolation: true }
    });
    ventanaLogin = win;
    const token = esperarToken(win).then(tok => {
        if (ventanaLogin === win) ventanaLogin = null;
        return tok;
    });
    win.loadURL(adobe.URL_ADOBE);
    return token;
}

/**
 * Abre el login y, si entra, guarda el token. Resuelve si quedó sesión.
 *
 * **Se pide UNA vez y lo que esperaba sigue solo.** Es lo que usa el lote
 * cuando Adobe rechaza la sesión a mitad de camino: quien llama decide qué
 * retomar cuando esto resuelve `true`.
 */
async function pedirLogin() {
    const token = await abrirLogin();
    if (!token) return false;
    ponerToken(token, 'login');
    return true;
}

/**
 * Comprueba la sesión guardada, sin abrir nada y sin gastar créditos.
 *
 * **Nunca abre el login solo.** Una ventana que aparece sola cada vez que se
 * abre una carpeta es peor que un botón; lo que no se pueda arreglar en
 * silencio espera a que alguien apriete «Conectar».
 */
async function verificar() {
    const token = adobe.leerToken();
    if (!token) {
        sesion = { conectado: false, como: null, email: null, verificando: false };
        avisarSesion();
        return estadoDeSesion();
    }

    sesion = { ...sesion, verificando: true };
    avisarSesion();

    const renovar = async porQue => {
        puente.anotar('adobe.renueva', { porQue });
        const nuevo = await renovarEnSilencio();
        if (nuevo) ponerToken(nuevo, 'renovado');
        else olvidar();
        return estadoDeSesion();
    };

    if (phonos.isTokenExpired(token)) return renovar('el token venció');

    const ok = await phonos.checkToken(token);
    if (ok === true) {
        ponerToken(token, 'verificado');
        return estadoDeSesion();
    }
    if (ok === false) return renovar('Adobe lo rechazó');

    // `null` es «no se pudo saber» —sin red, o un 5xx de Adobe—. No es
    // evidencia de nada, así que no se tira un token que probablemente sirva.
    sesion = {
        conectado: true,
        como: sesion.como || 'guardado',
        email: phonos.tokenInfo(token).email,
        verificando: false
    };
    avisarSesion();
    return estadoDeSesion();
}

/**
 * Todo lo que tiene que ser cierto antes de gastar un crédito: una sesión que
 * sirva y créditos para usarla.
 *
 * @returns {Promise<{ok: boolean, token?: string, motivo?: 'sin-sesion'|'sin-creditos'}>}
 */
async function alistarSesion() {
    let token = adobe.leerToken();

    if (token && phonos.isTokenExpired(token)) {
        token = await renovarEnSilencio();
        if (token) ponerToken(token, 'renovado');
    }

    if (!token) {
        olvidar();
        return { ok: false, motivo: 'sin-sesion' };
    }
    if (adobe.estadoDelLimite().limitado) return { ok: false, motivo: 'sin-creditos' };
    return { ok: true, token };
}

/** `alistarSesion`, una sola a la vez: los que llegan mientras tanto esperan la misma. */
function alistar() {
    if (!alistando) alistando = alistarSesion().finally(() => { alistando = null; });
    return alistando;
}

function registrar(dependencias) {
    puente = { ...puente, ...dependencias };

    // El estado de la sesión se arma al arrancar leyendo el disco, sin red:
    // la pantalla tiene que poder decir algo antes de que vuelva Adobe.
    const token = adobe.leerToken();
    if (token) sesion = { conectado: true, como: 'guardado', email: phonos.tokenInfo(token).email, verificando: false };

    ipcMain.handle('adobe-estado', () => estadoDeSesion());
    ipcMain.handle('adobe-verificar', () => verificar());

    ipcMain.handle('adobe-entrar', async () => {
        // Primero la sesión que ya está: si el navegador tiene cookies vivas,
        // esto saca un token sin mostrarle una ventana a nadie.
        const callado = await renovarEnSilencio();
        if (callado) {
            ponerToken(callado, 'renovado');
            return estadoDeSesion();
        }
        const token_ = await abrirLogin();
        if (token_) ponerToken(token_, 'login');
        return estadoDeSesion();
    });

    ipcMain.handle('adobe-salir', () => {
        olvidar();
        return estadoDeSesion();
    });

    /** El respaldo para cuando la ventana de login no abre: pegar el token. */
    ipcMain.handle('adobe-usar-token', async (e, texto) => {
        const t = String(texto || '').trim();
        if (!adobe.pareceToken(t)) return { ok: false, error: 'Eso no parece un token de Adobe (empiezan con «eyJ»).' };
        const ok = await phonos.checkToken(t);
        if (ok === false) return { ok: false, error: 'Adobe no acepta ese token.' };
        ponerToken(t, 'pegado');
        return { ok: true, estado: estadoDeSesion() };
    });
}

module.exports = { registrar, alistar, pedirLogin, olvidar };
