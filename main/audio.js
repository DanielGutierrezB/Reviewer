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
 * **La cadena recibe la voz al nivel de un micrófono, como en Premiere.** El
 * render de Claude trae la voz ya masterizada, 19 dB más fuerte que la del
 * micrófono, y la fusión de la cadena toma los graves del original al nivel
 * que llegue: sin bajarlo, el master sale 7 a 10 dB más cargado abajo que el
 * del panel. Las medidas y los umbrales están en `engine/audio-entrada.js`,
 * que también avisa —antes de subir nada— si la clase trae música.
 *
 * **Nada se publica sin pasar el control.** Si el masterizado no usó la voz de
 * Adobe, si el audio quedó corrido o si el volumen no es el del preset, la
 * clase queda en error con el motivo y el render no se toca.
 *
 * — El reemplazo ————————————————————————————————————————
 *
 * Lo que pasa el control ocupa el lugar del render, con un `rename`
 * (`proceso.reemplazar`). Eso deja viejas dos cosas que este módulo tiene que
 * arreglar, porque es el único que sabe que el archivo cambió:
 *
 * - **Las copias de la caché.** El proxy, la onda y el «antes» llevan en la
 *   clave el tamaño y la fecha del render, así que el render nuevo ya no los
 *   encuentra; pero quedarían ocupando disco para siempre. Se calculan sus
 *   rutas ANTES del `rename` —después la clave ya es otra— y se borran.
 * - **La ventana.** Puede estar reproduciendo justo ese archivo, o el «antes»
 *   que se armó de él. Se le avisa por `audio-reemplazado` y ella recarga.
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
const entrada = require('../engine/audio-entrada');
const lotes = require('../engine/audio-lote');
const onda = require('../engine/onda');
const proceso = require('../engine/audio-proceso');
const recorrido = require('../engine/audio-clase');
const proxy = require('../engine/proxy');
const versiones = require('../engine/versiones');
const { runFfmpeg, runFfprobe } = require('../engine/audiopro/ffmpeg-run');

let puente = {
    mandar: () => {},
    anotar: () => {},
    permitir: ruta => ruta,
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
        // El core viene con `true`: con más de un segundo de silencio al
        // principio le corta la cabeza al master con `atrim`, y el audio queda
        // adelantado contra el video. El panel lo apaga por lo mismo.
        trimSilence: false,
        concurrency: 1
    };
}

async function duracionDe(archivo) {
    const salida = await runFfprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo]);
    return Number(String(salida).trim()) || 0;
}

/**
 * Una pasada de ffmpeg que escribe a un temporal y recién al final le pone el
 * nombre bueno.
 *
 * El temporal conserva la extensión porque ffmpeg elige el formato por ahí. Y
 * el nombre bueno es lo que las etapas miran para saber qué está hecho: un
 * `voz-original.m4a` cortado a la mitad con su nombre definitivo se tomaría
 * por el audio original y sería la fuente de todo lo que viene después.
 */
async function aTemporal(destino, argumentos, opciones) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const tmp = proceso.temporal(destino);
    try {
        await runFfmpeg(argumentos(tmp), opciones);
        fs.renameSync(tmp, destino);
    } finally {
        fs.rmSync(tmp, { force: true });
    }
}

/** Las copias de la caché que salieron de este render, con la clave de ahora. */
function cachesDe(ruta) {
    return [proxy.rutaDeProxy(ruta), proxy.rutaDeAntes(ruta), onda.rutaDeCache(ruta)].filter(Boolean);
}

function tirar(archivos) {
    for (const f of archivos) {
        try { fs.rmSync(f, { force: true }); } catch (e) { /* ya no estaba */ }
    }
}

/**
 * Pone `nuevo` en el lugar del render y avisa.
 *
 * Las rutas de la caché se piden antes del `rename` a propósito: salen del
 * tamaño y la fecha del render, y después del `rename` ya son las del nuevo.
 *
 * El aviso lleva la ficha del archivo nuevo: es lo que deja a la ventana
 * reconocer un aviso repetido y no recargar el video por un archivo que ya
 * tiene puesto.
 */
function publicar(rutas, estado, nuevo, procesada) {
    const viejas = cachesDe(rutas.render);
    proceso.reemplazar(rutas, estado, nuevo, { procesada });
    tirar(viejas);
    const ficha = proceso.ficha(rutas.render);
    puente.anotar('audio.reemplaza', { archivo: path.basename(rutas.render), procesada });
    puente.mandar('audio-reemplazado', { ruta: rutas.render, procesado: procesada, ficha });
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
            notas: c.notas || [],
            avisos: c.avisos || []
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
 * El recorrido —de qué render es lo guardado, desde qué etapa se sigue y
 * cuándo se termina— es `engine/audio-clase.js`, que se prueba sin Electron.
 * Acá está lo que hace cada etapa, y la última, `entregar`, es la que
 * reemplaza el render. Cada una se anota apenas termina: si la app se cierra
 * a mitad, la próxima vez sigue de ahí. La de Adobe guarda además su
 * `trackId`, que es lo que evita volver a subir —y volver a pagar— lo que ya
 * está del otro lado.
 *
 * @returns {Promise<{ok: boolean, motivo?: string}>}
 */
async function procesarClase(esteLote, clase) {
    // La duración es lo que convierte el `time=` de ffmpeg en una fracción, y
    // la de Adobe sale de ahí. Si el escaneo no la trajo, ffprobe la da en un
    // momento; sin ella la barra igual avanza, pero de etapa en etapa.
    if (!clase.duracion) clase.duracion = await duracionDe(clase.ruta).catch(() => 0);
    const avanzar = fraccion => ponerAvance(clase, fraccion);

    const hacer = {
        async extraer({ rutas, estado, guardar }) {
            if (!fs.existsSync(rutas.vozOriginal)) {
                // La ficha ya dijo que el render es el original; la marca de
                // adentro del archivo lo confirma aunque el `estado.json` se
                // haya perdido o mienta.
                const pista = await runFfprobe(proceso.comandos.leerMarca(rutas.render)).catch(() => '');
                if (proceso.llevaMarca(pista)) {
                    puente.anotar('audio.corta', { archivo: clase.archivo, motivo: 'el render ya tiene el audio de Audio Pro' });
                    throw new Error('este render ya tiene el audio procesado y no está su original: no se vuelve a mandar a Adobe');
                }
                estado.voz = proceso.codecDeLaVoz(clase.audioCodec);
                await aTemporal(rutas.vozOriginal, tmp => proceso.comandos.guardarOriginal(rutas.render, tmp, estado.voz),
                    { timeout: 10 * 60 * 1000 });
            }
            await aTemporal(rutas.original, tmp => proceso.comandos.extraer(rutas.vozOriginal, tmp),
                { timeout: 30 * 60 * 1000, duration: clase.duracion, onProgress: avanzar });

            // Antes de Adobe, que es lo que cuesta: una clase con música se
            // frena una vez, y volver a apretar «Procesar» es seguir sabiendo.
            const yaAvisada = Boolean(estado.entrada && estado.entrada.musica);
            estado.entrada = await entrada.revisar(rutas.original, runFfmpeg);
            puente.anotar('audio.entrada', { archivo: clase.archivo, ...estado.entrada });
            if (estado.entrada.musica && !yaAvisada) {
                guardar();
                throw new Error(entrada.FRENO_POR_MUSICA);
            }
        },
        async adobe({ rutas, estado, guardar }) {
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
                        guardar();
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
            return { ok: true };
        },
        async alinear({ rutas }) {
            const r = await alineador.alignToOriginal(rutas.original, rutas.adobeCrudo, rutas.adobe);
            if (r.note) clase.notas = [...(clase.notas || []), r.note];
        },
        async masterizar({ rutas, estado }) {
            // Las clases sacadas antes de que existiera la medida no la tienen:
            // reprocesarlas empieza acá y no en la extracción.
            if (!estado.entrada) estado.entrada = await entrada.revisar(rutas.original, runFfmpeg);
            clase.avisos = entrada.avisos(estado.entrada);
            const original = await entrada.nivelar(rutas.original, estado.entrada, runFfmpeg);
            let r;
            try {
                r = await masterizar({ ...rutas, original }, pct => avanzar(pct / 100));
            } finally {
                if (original !== rutas.original) fs.rmSync(path.dirname(original), { recursive: true, force: true });
            }
            if (r.notas.length) clase.notas = [...(clase.notas || []), ...r.notas];
            estado.modo = r.mode;
            fs.writeFileSync(rutas.reporte, JSON.stringify({
                modo: r.mode,
                verify: r.verify,
                entrada: estado.entrada,
                avisos: clase.avisos,
                notas: clase.notas || [],
                preset: presets.DEFAULT_PRESET,
                ffmpeg: binPaths.verificar().version,
                cuando: new Date().toISOString()
            }, null, 1));
        },
        // El armado vive con su nombre de temporal de punta a punta: lo que no
        // pasa el control se tira en el `finally`, y lo que pasa se va al
        // lugar del render con el `rename`. Nada queda en la carpeta de
        // trabajo que una próxima pasada pueda dar por armado.
        async entregar({ rutas, estado }) {
            const armado = proceso.temporal(rutas.armado);
            fs.mkdirSync(rutas.trabajo, { recursive: true });
            try {
                // El remux es casi toda la entrega; la medida es una pasada
                // más corta, de lectura.
                await runFfmpeg(proceso.comandos.armar(rutas.render, rutas.master, armado),
                    { timeout: 60 * 60 * 1000, duration: clase.duracion, onProgress: f => avanzar(f * 2 / 3) });
                const medidas = await medir(armado, rutas.render);
                const desfase = await alineador.masterMatchesOriginal(rutas.original, rutas.master);
                const r = proceso.verificar({
                    modo: estado.modo,
                    desfaseSeg: desfase.drift || 0,
                    ...medidas,
                    objetivoLufs: PRESET.i,
                    picoMaximo: PRESET.tp
                });
                if (!r.ok) throw new Error(r.problemas.join('; '));
                publicar(rutas, estado, armado, true);
            } finally {
                fs.rmSync(armado, { force: true });
            }
        }
    };

    return recorrido.recorrer(esteLote.raiz, clase, esteLote, {
        hacer,
        alEtapa: etapa => {
            puente.anotar('audio.etapa', { archivo: clase.archivo, etapa });
            ponerEtapa(clase, etapa);
        },
        alCortar: (motivo, datos) => puente.anotar('audio.corta', { motivo, ...datos })
    });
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
    if (lote) proceso.limpiarHuerfanos(lote.raiz);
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
        // Una archivada no: su trabajo se arma con el render de la raíz, y en
        // la raíz con ese nombre no hay nada que reemplazar.
        if (!hallado || hallado.version.edicion || hallado.version.archivada) return null;
        const media = hallado.version.media || {};
        return {
            archivo,
            nombre: hallado.clase.nombre,
            ruta: hallado.version.ruta,
            duracion: media.duracion || 0,
            audioCodec: media.audioCodec || null
        };
    }).filter(Boolean);

    if (!clases.length) return { ok: false, error: 'No quedó ninguna clase para procesar.' };

    lote = lotes.crear(clases);
    lote.raiz = raiz;
    avisarLote();
    correrLote();
    return { ok: true, cuantas: clases.length };
}

// ─── Antes y después ──────────────────────────────────────────────────

/** Los «antes» que se están armando, por destino: dos pedidos esperan el mismo ffmpeg. */
const armandoAntes = new Map();

/**
 * Una versión de la carpeta abierta con el audio procesado, o el motivo de
 * por qué no.
 *
 * Se mira el disco y no lo escaneado: el escaneo es de cuando se abrió la
 * carpeta, y en el medio un lote o un «volver al original» pudieron cambiar
 * la respuesta.
 */
function procesadaAbierta(ruta) {
    const abierta = puente.carpetaAbierta();
    const hallado = abierta && versiones.buscarVersion(abierta.clases, ruta);
    if (!hallado) return { error: 'Ese video no es de la carpeta abierta.' };
    const rutas = proceso.rutas(abierta.raiz, path.basename(ruta));
    const estado = proceso.leerEstado(rutas);
    if (proceso.situacion(estado, proceso.ficha(ruta)) !== 'procesada') {
        return { error: 'Esta versión no tiene el audio procesado.' };
    }
    if (!fs.existsSync(rutas.vozOriginal)) return { error: 'Falta el audio original de esta clase.' };
    return { hallado, rutas, estado };
}

/**
 * El render procesado con el audio de antes, armado la primera vez que se pide.
 *
 * Es un remux, sin recodificar el video: el mismo stream de imagen con el
 * audio original al lado, así que alternar entre los dos cae en el mismo
 * cuadro. Va a la caché y no se guarda el render original entero, que sería
 * duplicar gigas por un botón que se usa unas pocas veces por clase.
 */
async function armarAntes(ruta) {
    const hay = procesadaAbierta(ruta);
    if (hay.error) return { ok: false, error: hay.error };

    const destino = proxy.rutaDeAntes(ruta);
    if (proceso.ficha(destino)) return { ok: true, url: puente.permitir(destino) };

    // Lo que suena en la ventana: si el render necesita proxy, el «antes»
    // sale del proxy, o tampoco se podría reproducir.
    let video = ruta;
    if (proxy.haceFalta(hay.hallado.version.media).hace) {
        video = proxy.yaHecho(ruta);
        if (!video) return { ok: false, error: 'El video todavía se está preparando: probá en un momento.' };
    }

    if (!armandoAntes.has(destino)) {
        const copiar = proxy.AUDIO_NATIVO.has(hay.estado.voz || 'aac');
        armandoAntes.set(destino, aTemporal(destino, tmp => proceso.comandos.antes(video, hay.rutas.vozOriginal, tmp, copiar),
            { timeout: 20 * 60 * 1000 }).finally(() => armandoAntes.delete(destino)));
    }
    try {
        await armandoAntes.get(destino);
    } catch (e) {
        puente.anotar('audio.antes-falla', { error: e.message });
        return { ok: false, error: `No se pudo armar el antes: ${e.message}` };
    }
    return { ok: true, url: puente.permitir(destino) };
}

/** Los renders que están volviendo a su audio original ahora mismo, por nombre. */
const volviendo = new Set();

/**
 * Deshace el proceso de una clase: el render vuelve a tener su audio original.
 *
 * El mismo camino que procesar, al revés: un remux del render con el
 * `voz-original.m4a`, armado aparte y puesto en su lugar con un `rename`. La
 * ficha de procesado se borra, así que la clase vuelve a figurar sin procesar;
 * lo de Adobe se queda, y procesarla otra vez no vuelve a pagarlo.
 */
async function volverAlOriginal(ruta) {
    if (lote) return { ok: false, error: 'Hay un proceso de audio corriendo: esperá a que termine.' };
    const hay = procesadaAbierta(ruta);
    if (hay.error) return { ok: false, error: hay.error };
    const { rutas, estado } = hay;
    if (path.resolve(rutas.render) !== path.resolve(ruta)) {
        return { ok: false, error: 'Esa versión está guardada en Pre versions: no se toca.' };
    }

    const archivo = path.basename(ruta);
    volviendo.add(archivo);
    try {
        await aTemporal(rutas.vuelta, tmp => proceso.comandos.volver(rutas.render, rutas.vozOriginal, tmp),
            { timeout: 30 * 60 * 1000 });
        publicar(rutas, estado, rutas.vuelta, false);
    } catch (e) {
        try { fs.rmSync(rutas.vuelta, { force: true }); } catch (err) { /* ya no estaba */ }
        puente.anotar('audio.vuelve-falla', { error: e.message });
        return { ok: false, error: `No se pudo volver al audio original: ${e.message}` };
    } finally {
        volviendo.delete(archivo);
    }
    return { ok: true };
}

/**
 * Si Audio Pro está trabajando sobre este render: en el lote —andando,
 * esperando turno o ya listo, mientras el lote siga abierto—, pedido y
 * esperando el login, o volviendo a su audio original.
 *
 * Lo pregunta el borrado. Mandar a la papelera un render que el lote va a
 * reemplazar con un `rename` deja al lote escribiendo en un lugar vacío, y la
 * clase reaparece sola en la lista con el audio procesado.
 */
function ocupada(archivo) {
    return Boolean(lote && lote.clases.some(c => c.archivo === archivo))
        || Boolean(pendiente && pendiente.archivos.includes(archivo))
        || volviendo.has(archivo);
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
        // Lo que dejó una corrida que se cortó: un `armado.tmp-*` es un render
        // entero. Solo los de procesos muertos, así que da lo mismo si hay un
        // lote andando.
        const tirados = proceso.limpiarHuerfanos(abierta.raiz);
        if (tirados.length) puente.anotar('audio.limpia', { temporales: tirados.length });
        return { ok: true, raiz: abierta.raiz, clases: proceso.candidatas(abierta.clases, abierta.raiz) };
    });

    ipcMain.handle('audio-procesar', async (e, { archivos } = {}) => {
        if (lote) return { ok: false, error: 'Ya hay un proceso corriendo.' };
        const abierta = puente.carpetaAbierta();
        if (!abierta) return { ok: false, error: 'No hay ninguna carpeta abierta.' };
        if (!Array.isArray(archivos) || !archivos.length) return { ok: false, error: 'No marcaste ninguna clase.' };

        // Volver al audio original es un remux que puede tardar, y mientras
        // corre el render de esa clase va a cambiar. Procesarla en el medio
        // deja al lote guardando su estado viejo encima de la ficha que la
        // vuelta acaba de anotar: el render queda clasificado como «otro», y
        // la próxima vez se tira la carpeta de trabajo y se vuelve a PAGAR
        // Adobe. El proceso principal lo impide acá y no confía en que la
        // ventana no lo ofrezca.
        const ocupadas = archivos.filter(a => volviendo.has(a));
        if (ocupadas.length) {
            return { ok: false, error: ocupadas.length === 1
                ? 'Esa clase está volviendo a su audio original: esperá a que termine.'
                : `${ocupadas.length} de esas clases están volviendo a su audio original: esperá a que terminen.` };
        }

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

    ipcMain.handle('audio-antes', (e, ruta) => armarAntes(String(ruta || '')));
    ipcMain.handle('audio-volver', (e, ruta) => volverAlOriginal(String(ruta || '')));
}

module.exports = { registrar, ocupada };
