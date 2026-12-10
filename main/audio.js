'use strict';
/**
 * main/audio.js — Pasar las clases aprobadas por Audio Pro, sin salir de
 * Reviewer.
 *
 * Es el mismo proceso que el panel de Premiere hace con una secuencia, pero
 * sobre un render terminado: se saca el audio, lo limpia Adobe Podcast, se lo
 * alinea con el original, se masteriza con la cadena de Audio Pro y se vuelve
 * a juntar con el video copiado sin recodificar. El motor que hace el trabajo
 * es el del panel, copiado en `engine/audiopro/`; acá está lo que ese motor no
 * puede traer: la sesión, las ventanas y el orden.
 *
 * — La sesión de Adobe ——————————————————————————————————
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
 * **Se pide el login UNA vez y el lote sigue solo.** Lo que el editor pidió
 * queda guardado; cuando el token llega, el proceso arranca sin que haya que
 * apretar nada de nuevo. Lo mismo a mitad de camino: las clases que quedan
 * esperan, no fallan.
 *
 * — El proceso ————————————————————————————————————————
 *
 * Una clase por vez y por etapas (`engine/audio-proceso.js`), cada una
 * anotada. La cara es Adobe: sube el audio y gasta créditos, así que su
 * trabajo se guarda con su `trackId` y cerrar la app a mitad no lo vuelve a
 * pagar.
 *
 * **Lo que vuelve de Adobe se estira hasta el lapso del original, nunca al
 * revés.** Adobe recorta el silencio del principio y del final; el motor, por
 * su cuenta, arreglaría eso recortándole la cabeza al original. Para una
 * carpeta de archivos sueltos está bien, pero acá el original es el reloj del
 * video: recortarlo deja el master adelantado contra la boca, suena perfecto
 * aislado y no se nota hasta que la clase está publicada. `alignToOriginal`
 * hace lo contrario y por eso existe.
 *
 * **Nada se publica sin pasar el control.** Si el masterizado no usó la voz de
 * Adobe, si el audio quedó corrido o si el volumen no es el del preset, la
 * clase queda en error con el motivo y `Audio process/` no recibe nada.
 */

const fs = require('fs');
const path = require('path');
const { BrowserWindow, ipcMain } = require('electron');

const adobe = require('../engine/adobe');
const alineador = require('../engine/audiopro/align-to-original');
const binPaths = require('../engine/audiopro/bin-paths');
const phonos = require('../engine/audiopro/enhance/phonos');
const pipeline = require('../engine/audiopro/pipeline');
const presets = require('../engine/audiopro/presets');
const proceso = require('../engine/audio-proceso');
const { runFfmpeg, runFfprobe } = require('../engine/audiopro/ffmpeg-run');
const workspace = require('../engine/workspace');

let puente = {
    mandar: () => {},
    anotar: () => {},
    ventanaPrincipal: () => null,
    carpetaAbierta: () => null
};

/** Cuánto se espera a que la sesión de Adobe suelte un token nuevo, sin molestar. */
const ESPERA_SILENCIOSA_MS = 20_000;

/** El preset de entrega: el de Platzi, −16 LUFS con pico ≤ −2 dBTP. */
const PRESET = presets.DELIVERY_PRESETS[presets.DEFAULT_PRESET];

/** Lo que la ventana sabe de la sesión. Nunca lleva el token. */
let sesion = { conectado: false, como: null, email: null, verificando: false };

/** Lo que se pidió y quedó esperando un login, para arrancarlo solo después. */
let pendiente = null;

/** El lote en curso, o `null`. */
let lote = null;

let ventanaLogin = null;

// ─── La sesión ────────────────────────────────────────────────────────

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

function olvidarSesion() {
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
 * Un token nuevo a partir de la sesión del navegador, sin mostrar nada.
 *
 * La ventana se crea con un tamaño real y escondida, no de 1×1: a un píxel, la
 * página de Adobe nunca termina de arrancar y el token no aparece nunca —el
 * panel se comió ese error y lo dejó escrito—.
 */
function renovarEnSilencio() {
    return new Promise(resolve => {
        const win = new BrowserWindow({
            show: false,
            width: 480,
            height: 720,
            webPreferences: { partition: 'persist:adobe', sandbox: true, contextIsolation: true }
        });

        let listo = false;
        const terminar = token => {
            if (listo) return;
            listo = true;
            clearInterval(reloj);
            clearTimeout(plazo);
            if (!win.isDestroyed()) win.destroy();
            resolve(token || null);
        };

        const reloj = setInterval(async () => {
            if (win.isDestroyed()) return terminar(null);
            const tok = await tokenDeLaPagina(win);
            if (tok) terminar(tok);
        }, 1000);
        const plazo = setTimeout(() => terminar(null), ESPERA_SILENCIOSA_MS);
        win.loadURL(adobe.URL_ADOBE).catch(() => terminar(null));
    });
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

    return new Promise(resolve => {
        const win = new BrowserWindow({
            width: 520,
            height: 780,
            title: 'Iniciar sesión en Adobe',
            webPreferences: { partition: 'persist:adobe', sandbox: true, contextIsolation: true }
        });
        ventanaLogin = win;

        let listo = false;
        const terminar = token => {
            if (listo) return;
            listo = true;
            clearInterval(reloj);
            ventanaLogin = null;
            if (!win.isDestroyed()) win.destroy();
            resolve(token || null);
        };

        const reloj = setInterval(async () => {
            if (win.isDestroyed()) return terminar(null);
            const tok = await tokenDeLaPagina(win);
            if (tok) terminar(tok);
        }, 1000);

        win.on('closed', () => terminar(null));
        win.loadURL(adobe.URL_ADOBE);
    });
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
        else olvidarSesion();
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
        olvidarSesion();
        return { ok: false, motivo: 'sin-sesion' };
    }
    if (adobe.estadoDelLimite().limitado) return { ok: false, motivo: 'sin-creditos' };
    return { ok: true, token };
}

// ─── Las etapas ───────────────────────────────────────────────────────

/** Los ajustes de la cadena de Audio Pro para una clase. */
function ajustesDeLaCadena(masterDir) {
    return {
        platformPreset: presets.DEFAULT_PRESET,
        customOutputDir: masterDir,
        outputFormat: 'wav24',
        // El control de etapas es nuestro: `skipUnchanged` saltearía una clase
        // por su huella y devolvería «sin cambios» donde esperamos un master.
        skipUnchanged: false,
        concurrency: 1
    };
}

async function duracionDe(archivo) {
    const salida = await runFfprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo]);
    return Number(String(salida).trim()) || 0;
}

/** El audio del render, como lo quiere la cadena: mono, 48 kHz, 24 bits. */
async function extraer(rutaVideo, destino) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const tmp = `${destino}.tmp.wav`;
    await runFfmpeg(['-y', '-i', rutaVideo, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s24le', tmp],
        { timeout: 30 * 60 * 1000 });
    fs.renameSync(tmp, destino);
}

/** La cadena de Audio Pro sobre el par original + Adobe. */
function masterizar(rutas, alAvanzar) {
    return new Promise((resolve, reject) => {
        let resultado = null;
        let fallo = null;
        const notas = [];

        pipeline.processQueue([{ path: rutas.original, pairPath: rutas.adobe }], {
            settings: ajustesDeLaCadena(rutas.masterDir),
            isCancelled: () => Boolean(lote && lote.cancelado),
            setCurrent: () => {},
            emit: (tipo, datos) => {
                if (tipo === 'progress') alAvanzar(datos.pct || 0);
                else if (tipo === 'qc' && datos.flags && datos.flags.length) {
                    notas.push(...datos.flags.map(f => f.code));
                } else if (tipo === 'file:done') resultado = datos;
                else if (tipo === 'file:error') fallo = datos.error;
                else if (tipo === 'file:skipped') fallo = 'la cadena se salteó el archivo';
            }
        }).then(() => {
            if (fallo) reject(new Error(fallo));
            else if (!resultado) reject(new Error('la cadena no dejó ningún master'));
            else resolve({ ...resultado, notas });
        }, reject);
    });
}

/** El video tal cual y el audio nuevo: lo único que cambia es el sonido. */
async function armar(rutaVideo, master, destino) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const tmp = `${destino}.tmp.mp4`;
    await runFfmpeg([
        '-y', '-i', rutaVideo, '-i', master,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2',
        '-movflags', '+faststart', tmp
    ], { timeout: 60 * 60 * 1000 });
    fs.renameSync(tmp, destino);
}

/** Las medidas del archivo entregado, para el control de calidad. */
async function medir(salida, rutaVideo) {
    const [duracionAudio, duracionVideo] = await Promise.all([duracionDe(salida), duracionDe(rutaVideo)]);
    const err = await runFfmpeg(['-i', salida, '-map', '0:a', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'],
        { timeout: 20 * 60 * 1000 });
    const num = re => {
        const m = re.exec(String(err));
        return m ? Number(m[1]) : NaN;
    };
    return {
        duracionAudio,
        duracionVideo,
        lufs: num(/I:\s+(-?[\d.]+) LUFS/),
        pico: num(/Peak:\s+(-?[\d.]+) dBFS/)
    };
}

// ─── El lote ──────────────────────────────────────────────────────────

function avisarLote() {
    if (!lote) {
        puente.mandar('audio-avance', { corriendo: false, clases: [] });
        return;
    }
    puente.mandar('audio-avance', {
        corriendo: true,
        esperando: lote.esperando || null,
        clases: lote.clases.map(c => ({
            archivo: c.archivo,
            nombre: c.nombre,
            etapa: c.etapa,
            pct: c.pct,
            error: c.error,
            notas: c.notas || []
        }))
    });
}

function ponerEtapa(clase, etapa, pct = 0) {
    clase.etapa = etapa;
    clase.pct = pct;
    avisarLote();
}

/**
 * Una clase, de donde haya quedado hasta el final.
 *
 * Cada etapa se anota apenas termina: si la app se cierra a mitad, la próxima
 * vez sigue de ahí. La de Adobe guarda además su `trackId`, que es lo que
 * evita volver a subir —y volver a pagar— lo que ya está del otro lado.
 *
 * @returns {Promise<{ok: boolean, motivo?: string}>}
 */
async function procesarClase(raiz, clase, token) {
    const rutas = proceso.rutas(raiz, clase.archivo);
    const estado = proceso.leerEstado(rutas);
    const anotar = etapa => {
        if (!estado.hechas.includes(etapa)) estado.hechas.push(etapa);
        proceso.guardarEstado(rutas, estado);
    };

    for (;;) {
        if (lote && lote.cancelado) return { ok: false, motivo: 'cancelado' };
        const etapa = proceso.siguienteEtapa(estado, rutas);
        if (!etapa) return { ok: true };

        ponerEtapa(clase, etapa);

        if (etapa === 'extraer') {
            await extraer(clase.ruta, rutas.original);
            anotar('extraer');
        } else if (etapa === 'adobe') {
            try {
                await phonos.enhanceToFile(rutas.original, rutas.adobeCrudo, {
                    token,
                    model: 'v2',
                    cleanVoice: 100,
                    resume: Boolean(estado.trackId),
                    trackId: estado.trackId || undefined,
                    onTrack: id => {
                        estado.trackId = id;
                        proceso.guardarEstado(rutas, estado);
                    },
                    onStatus: (_que, pct) => {
                        if (Number.isFinite(pct)) ponerEtapa(clase, 'adobe', pct);
                    }
                });
            } catch (e) {
                // Un límite de créditos o una sesión caída no son fallas de
                // esta clase: la clase espera y el lote sigue cuando se pueda.
                if (e && e.code === 'LIMIT') {
                    adobe.guardarLimite(Number(e.retrySeconds) || 0);
                    return { ok: false, motivo: 'sin-creditos' };
                }
                if (e && e.code === 'AUTH') return { ok: false, motivo: 'sin-sesion' };
                throw e;
            }
            anotar('adobe');
        } else if (etapa === 'alinear') {
            const r = await alineador.alignToOriginal(rutas.original, rutas.adobeCrudo, rutas.adobe);
            if (r.note) clase.notas = [...(clase.notas || []), r.note];
            anotar('alinear');
        } else if (etapa === 'masterizar') {
            const r = await masterizar(rutas, pct => ponerEtapa(clase, 'masterizar', pct));
            if (r.notas.length) clase.notas = [...(clase.notas || []), ...r.notas];
            estado.modo = r.mode;
            fs.writeFileSync(rutas.reporte, JSON.stringify({
                modo: r.mode,
                verify: r.verify,
                notas: clase.notas || [],
                preset: presets.DEFAULT_PRESET,
                ffmpeg: binPaths.verificar().version,
                cuando: new Date().toISOString()
            }, null, 1));
            anotar('masterizar');
        } else if (etapa === 'armar') {
            await armar(clase.ruta, rutas.master, rutas.salida);
            anotar('armar');
        } else if (etapa === 'verificar') {
            const medidas = await medir(rutas.salida, clase.ruta);
            const desfase = await alineador.masterMatchesOriginal(rutas.original, rutas.master);
            const r = proceso.verificar({
                modo: estado.modo,
                desfaseSeg: desfase.drift || 0,
                ...medidas,
                objetivoLufs: PRESET.i,
                picoMaximo: PRESET.tp
            });
            if (!r.ok) {
                // Lo que no pasa el control no se entrega: se saca de `Audio
                // process` para que la carpeta siga queriendo decir «esto está
                // listo».
                try { fs.rmSync(rutas.salida, { force: true }); } catch (e) { /* ya no estaba */ }
                estado.hechas = estado.hechas.filter(x => x !== 'armar');
                proceso.guardarEstado(rutas, estado);
                throw new Error(r.problemas.join('; '));
            }
            anotar('verificar');
        }
    }
}

/**
 * El lote entero, de a una clase.
 *
 * De a una y no en paralelo: Adobe cobra por minuto y no por tanda, y dos
 * ffmpeg pesados a la vez le pelean la máquina al render que puede estar
 * corriendo en la otra pestaña.
 */
async function correrLote() {
    while (lote && !lote.cancelado) {
        const clase = lote.clases.find(c => c.etapa !== 'listo' && c.etapa !== 'error');
        if (!clase) break;

        const listo = await alistarSesion();
        if (!listo.ok) {
            // Nadie falla: lo que queda espera. El lote se guarda entero para
            // retomarlo cuando vuelva la sesión o los créditos.
            lote.esperando = listo.motivo;
            for (const c of lote.clases) {
                if (c.etapa !== 'listo' && c.etapa !== 'error') c.etapa = listo.motivo;
            }
            avisarLote();
            if (listo.motivo === 'sin-sesion') pedirLoginYSeguir();
            return;
        }
        lote.esperando = null;

        try {
            const r = await procesarClase(lote.raiz, clase, listo.token);
            if (r.ok) {
                ponerEtapa(clase, 'listo', 100);
                puente.anotar('audio.clase', { ok: true });
            } else if (r.motivo === 'cancelado') {
                break;
            } else {
                lote.esperando = r.motivo;
                for (const c of lote.clases) {
                    if (c.etapa !== 'listo' && c.etapa !== 'error') c.etapa = r.motivo;
                }
                avisarLote();
                if (r.motivo === 'sin-sesion') {
                    olvidarSesion();
                    pedirLoginYSeguir();
                }
                return;
            }
        } catch (e) {
            clase.error = e.message;
            ponerEtapa(clase, 'error');
            puente.anotar('audio.clase', { ok: false, error: e.message });
        }
    }

    const quedaron = lote ? lote.clases.filter(c => c.etapa === 'listo').length : 0;
    const fallaron = lote ? lote.clases.filter(c => c.etapa === 'error').length : 0;
    lote = null;
    puente.mandar('audio-avance', { corriendo: false, clases: [], termino: { quedaron, fallaron } });
    puente.anotar('audio.lote', { quedaron, fallaron });
}

/** Pide el login una vez y, si entra, sigue con lo que había quedado. */
async function pedirLoginYSeguir() {
    const token = await abrirLogin();
    if (!token) return;
    ponerToken(token, 'login');
    if (!lote) {
        // El lote se pidió antes de que hubiera sesión: estaba guardado.
        if (pendiente) {
            const { raiz, archivos } = pendiente;
            pendiente = null;
            arrancarLote(raiz, archivos);
        }
        return;
    }
    lote.esperando = null;
    for (const c of lote.clases) {
        if (c.etapa === 'sin-sesion' || c.etapa === 'sin-creditos') c.etapa = 'en espera';
    }
    avisarLote();
    correrLote();
}

function arrancarLote(raiz, archivos) {
    const abierta = puente.carpetaAbierta();
    if (!abierta || abierta.raiz !== raiz) return { ok: false, error: 'Esa carpeta ya no está abierta.' };

    const porArchivo = new Map();
    for (const clase of abierta.clases) {
        for (const v of clase.versiones) porArchivo.set(v.archivo, { clase, version: v });
    }

    const clases = archivos.map(archivo => {
        const hallado = porArchivo.get(archivo);
        if (!hallado || hallado.version.edicion) return null;
        return {
            archivo,
            nombre: hallado.clase.nombre,
            ruta: hallado.version.ruta,
            etapa: 'en espera',
            pct: 0,
            error: null,
            notas: []
        };
    }).filter(Boolean);

    if (!clases.length) return { ok: false, error: 'No quedó ninguna clase para procesar.' };

    lote = { raiz, clases, cancelado: false, esperando: null };
    avisarLote();
    correrLote();
    return { ok: true, cuantas: clases.length };
}

// ─── Los canales ──────────────────────────────────────────────────────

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
        olvidarSesion();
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

    /** Las clases que se pueden procesar, con cuáles vienen marcadas. */
    ipcMain.handle('audio-candidatas', () => {
        const abierta = puente.carpetaAbierta();
        if (!abierta) return { ok: false, error: 'No hay ninguna carpeta abierta.' };
        const ffmpeg = binPaths.verificar();
        if (!ffmpeg.ok) return { ok: false, error: ffmpeg.error };
        return { ok: true, raiz: abierta.raiz, clases: proceso.candidatas(abierta.clases, abierta.raiz) };
    });

    ipcMain.handle('audio-procesar', async (e, { archivos } = {}) => {
        if (lote) return { ok: false, error: 'Ya hay un proceso corriendo.' };
        const abierta = puente.carpetaAbierta();
        if (!abierta) return { ok: false, error: 'No hay ninguna carpeta abierta.' };
        if (!Array.isArray(archivos) || !archivos.length) return { ok: false, error: 'No marcaste ninguna clase.' };

        const ffmpeg = binPaths.verificar();
        if (!ffmpeg.ok) return { ok: false, error: ffmpeg.error };

        // La sesión ANTES de tocar nada: subir una clase y descubrir ahí que
        // no hay sesión gasta la subida.
        const listo = await alistarSesion();
        if (!listo.ok) {
            if (listo.motivo === 'sin-creditos') {
                return { ok: false, error: 'Adobe no tiene créditos ahora.', limite: adobe.estadoDelLimite() };
            }
            // Se guarda lo pedido y se abre el login una vez: cuando entre,
            // el lote arranca solo.
            pendiente = { raiz: abierta.raiz, archivos };
            pedirLoginYSeguir();
            return { ok: false, esperando: 'sin-sesion' };
        }

        return arrancarLote(abierta.raiz, archivos);
    });

    ipcMain.handle('audio-cancelar', () => {
        pendiente = null;
        if (lote) lote.cancelado = true;
        return { ok: true };
    });
}

module.exports = { registrar };
