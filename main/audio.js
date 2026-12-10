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
 * Cada clase va por etapas (`engine/audio-proceso.js`), cada una anotada. La
 * cara es Adobe: sube el audio y gasta créditos, así que su trabajo se guarda
 * con su `trackId` y cerrar la app a mitad no lo vuelve a pagar.
 *
 * **Van varias a la vez, pocas.** El cupo, por qué es ese número y cómo se
 * frena el lote una sola vez cuando Adobe se queda sin créditos con varias en
 * vuelo están en `engine/audio-lote.js`, que se prueba sin Electron. Acá queda
 * lo que solo se puede hacer con la app abierta: la sesión que hay que pedir y
 * el reloj que retoma cuando vuelven los créditos.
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
const lotes = require('../engine/audio-lote');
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

/** El lote en curso, o `null`. Lo arma `engine/audio-lote.js`. */
let lote = null;

/**
 * Cada cuánto, como mucho, viaja el avance fino a la ventana.
 *
 * ffmpeg informa varias veces por segundo y con tres clases en vuelo eso son
 * decenas de mensajes, cada uno con la lista entera. Cuatro por segundo
 * alcanzan para que la barra se vea andar; un cambio de etapa no espera.
 */
const AVISO_MS = 250;
let avisoPendiente = null;

/** El reloj que retoma el lote cuando Adobe vuelve a dar créditos. */
let relojCreditos = null;

/**
 * El pedido de sesión en curso, compartido.
 *
 * Tres clases pueden llegar a Adobe casi juntas con el token vencido; cada una
 * pidiendo el suyo abriría tres ventanas ocultas peleando por el mismo
 * archivo. La primera pregunta y las demás esperan esa respuesta.
 */
let alistando = null;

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

function alistarUnaVez() {
    if (!alistando) alistando = alistarSesion().finally(() => { alistando = null; });
    return alistando;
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
async function extraer(rutaVideo, destino, duracion, alAvanzar) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const tmp = `${destino}.tmp.wav`;
    await runFfmpeg(['-y', '-i', rutaVideo, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s24le', tmp],
        { timeout: 30 * 60 * 1000, duration: duracion, onProgress: alAvanzar });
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
async function armar(rutaVideo, master, destino, duracion, alAvanzar) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const tmp = `${destino}.tmp.mp4`;
    await runFfmpeg([
        '-y', '-i', rutaVideo, '-i', master,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2',
        '-movflags', '+faststart', tmp
    ], { timeout: 60 * 60 * 1000, duration: duracion, onProgress: alAvanzar });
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
    clearTimeout(avisoPendiente);
    avisoPendiente = null;
    if (!lote) {
        puente.mandar('audio-avance', { corriendo: false, clases: [] });
        return;
    }
    puente.mandar('audio-avance', {
        corriendo: true,
        esperando: lote.esperando || null,
        paralelo: lote.paralelo,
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

function avisarPronto() {
    if (!avisoPendiente) avisoPendiente = setTimeout(avisarLote, AVISO_MS);
}

/**
 * El avance de la clase solo crece. Una etapa que se rehace porque alguien
 * borró su archivo no hace retroceder la barra: verla ir para atrás se lee
 * como que algo se rompió, y lo que pasa es que se está recuperando.
 */
function subirPct(clase, etapa, fraccion) {
    clase.pct = Math.max(clase.pct || 0, proceso.avance(etapa, fraccion));
}

function ponerEtapa(clase, etapa) {
    clase.etapa = etapa;
    subirPct(clase, etapa, 0);
    avisarLote();
}

function ponerAvance(clase, fraccion) {
    subirPct(clase, clase.etapa, fraccion);
    avisarPronto();
}

/**
 * Una clase, de donde haya quedado hasta el final.
 *
 * Cada etapa se anota apenas termina: si la app se cierra a mitad, la próxima
 * vez sigue de ahí. La de Adobe guarda además su `trackId`, que es lo que
 * evita volver a subir —y volver a pagar— lo que ya está del otro lado.
 *
 * Nadie más escribe el `estado.json` de esta clase mientras esto corre:
 * `engine/audio-lote.js` no le da la misma clase a dos tareas.
 *
 * @returns {Promise<{ok: boolean, motivo?: string}>}
 */
async function procesarClase(esteLote, clase) {
    const rutas = proceso.rutas(esteLote.raiz, clase.archivo);
    const estado = proceso.leerEstado(rutas);
    const anotar = etapa => {
        if (!estado.hechas.includes(etapa)) estado.hechas.push(etapa);
        proceso.guardarEstado(rutas, estado);
    };
    // La duración es lo que convierte el `time=` de ffmpeg en una fracción, y
    // la de Adobe sale de ahí. Si el escaneo no la trajo, ffprobe la da en un
    // momento; sin ella la barra igual avanza, pero de etapa en etapa.
    if (!clase.duracion) clase.duracion = await duracionDe(clase.ruta).catch(() => 0);
    const avanzar = fraccion => ponerAvance(clase, fraccion);

    for (;;) {
        if (esteLote.cancelado) return { ok: false, motivo: 'cancelado' };
        const etapa = proceso.siguienteEtapa(estado, rutas);
        if (!etapa) return { ok: true };

        if (etapa === 'adobe' && esteLote.esperando) {
            // Otra clase ya frenó el lote por créditos o por la sesión: esta
            // no sube nada. Lo que sacó queda anotado y retoma desde Adobe.
            return { ok: false, motivo: esteLote.esperando };
        }

        ponerEtapa(clase, etapa);

        if (etapa === 'extraer') {
            await extraer(clase.ruta, rutas.original, clase.duracion, avanzar);
            anotar('extraer');
        } else if (etapa === 'adobe') {
            const listo = await alistarUnaVez();
            if (!listo.ok) return { ok: false, motivo: listo.motivo };
            let procesandoDesde = 0;
            try {
                await phonos.enhanceToFile(rutas.original, rutas.adobeCrudo, {
                    token: listo.token,
                    model: 'v2',
                    cleanVoice: 100,
                    resume: Boolean(estado.trackId),
                    trackId: estado.trackId || undefined,
                    onTrack: id => {
                        estado.trackId = id;
                        proceso.guardarEstado(rutas, estado);
                    },
                    onStatus: paso => {
                        if (paso === phonos.STATES.PROCESANDO && !procesandoDesde) procesandoDesde = Date.now();
                        const espera = procesandoDesde ? Date.now() - procesandoDesde : 0;
                        avanzar(proceso.fraccionDeAdobe(paso, espera, clase.duracion));
                    }
                });
            } catch (e) {
                // Un límite de créditos o una sesión caída no son fallas de
                // esta clase: la clase espera y el lote sigue cuando se pueda.
                if (e && e.code === 'LIMIT') {
                    // Con varias en Adobe, el límite llega a todas casi juntas:
                    // la primera anota la hora de vuelta y las demás no la
                    // corren con la suya.
                    if (!adobe.estadoDelLimite().limitado) adobe.guardarLimite(Number(e.retrySeconds) || 0);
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
            const r = await masterizar(rutas, pct => avanzar(pct / 100));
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
            await armar(clase.ruta, rutas.master, rutas.salida, clase.duracion, avanzar);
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
 * El lote, varias clases a la vez (`engine/audio-lote.js`).
 *
 * Cuando no queda nada en vuelo puede ser que haya terminado o que esté
 * esperando la sesión o los créditos. Esperando, el lote se guarda entero y
 * nadie falla: lo retoma el login o el reloj de los créditos, y lo que se
 * hizo mientras tanto ya está anotado clase por clase.
 */
async function correrLote() {
    if (!lote) return;
    const esteLote = lote;
    const vuelta = lotes.correr(esteLote, clase => procesarClase(esteLote, clase), {
        alCambiar: clase => {
            if (clase.etapa === 'listo') puente.anotar('audio.clase', { ok: true });
            else if (clase.etapa === 'error') puente.anotar('audio.clase', { ok: false, error: clase.error });
            avisarLote();
        },
        // Una sola vez por freno, aunque el aviso llegue de tres clases.
        alFrenar: motivo => {
            puente.anotar('audio.frena', { motivo, enVuelo: esteLote.enVuelo.size });
            if (motivo === 'sin-sesion') {
                olvidarSesion();
                pedirLoginYSeguir();
            } else {
                esperarCreditos();
            }
        }
    });
    // Ya había una vuelta en curso y le sumó lo que se pudo: la cierra esa.
    if (!vuelta) return;
    avisarLote();

    const r = await vuelta;
    if (lote !== esteLote) return;
    if (r.esperando && !r.cancelado) {
        avisarLote();
        return;
    }
    terminarLote(r);
}

function terminarLote({ quedaron, fallaron }) {
    clearTimeout(relojCreditos);
    relojCreditos = null;
    clearTimeout(avisoPendiente);
    avisoPendiente = null;
    lote = null;
    puente.mandar('audio-avance', { corriendo: false, clases: [], termino: { quedaron, fallaron } });
    puente.anotar('audio.lote', { quedaron, fallaron });
}

/** Vuelve la sesión o los créditos: lo que esperaba vuelve a la fila y arranca. */
function seguirLote() {
    if (!lote || lote.cancelado) return;
    lotes.retomar(lote);
    avisarLote();
    correrLote();
}

/**
 * Retoma solo a la hora que Adobe dijo, más un margen.
 *
 * La ventana promete «lo que quede esperando se retoma solo», y sin esto el
 * lote quedaba esperando hasta que alguien lo cancelara. El margen es porque
 * la hora de Adobe es la de su reloj y no la nuestra: llegar unos segundos
 * antes es volver a chocar con el límite.
 */
function esperarCreditos() {
    clearTimeout(relojCreditos);
    const limite = adobe.estadoDelLimite();
    const faltan = limite.limitado ? limite.faltanMs + 5000 : 0;
    relojCreditos = setTimeout(() => {
        relojCreditos = null;
        seguirLote();
    }, faltan);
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
    seguirLote();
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
            duracion: (hallado.version.media && hallado.version.media.duracion) || 0
        };
    }).filter(Boolean);

    if (!clases.length) return { ok: false, error: 'No quedó ninguna clase para procesar.' };

    lote = lotes.crear(clases);
    lote.raiz = raiz;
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
        if (lote) {
            // Las clases en vuelo paran al terminar la etapa que están
            // haciendo: cortarlas a mitad no ahorra nada que no esté ya
            // anotado, y la vuelta cierra el lote cuando vuelve la última.
            lote.cancelado = true;
            // Esperando créditos o la sesión no hay vuelta que lo cierre.
            if (!lote.vuelta) terminarLote(lotes.resumen(lote));
        }
        return { ok: true };
    });
}

module.exports = { registrar };
