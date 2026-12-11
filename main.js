'use strict';
/**
 * main.js — Proceso principal de Reviewer.
 *
 * Todo lo que toca el disco vive de este lado, en Node: escanear la carpeta, medir con
 * ffprobe, sacar cuadros, armar proxies, escribir el feedback y hablar con el
 * modelo. La ventana dibuja y pide; así abrir una carpeta de cuarenta renders
 * no congela el reproductor y el motor se puede probar sin abrir la app
 * (`node tests/run.js`).
 *
 * **Los canales no están acá: están en `main/`.** Este archivo llegó a 916
 * líneas y 56 `ipcMain.handle` porque cada función nueva colgaba su grupo al
 * final, y los trece separadores `// ─── … ───` que lo mantenían legible eran
 * el síntoma: los límites ya estaban dibujados, solo que en comentarios en vez
 * de en archivos. Ahora cada grupo es un módulo con un tema —`main/pantalla.js`
 * es la segunda pantalla, `main/carpeta.js` es la carpeta abierta,
 * `main/comentarios.js` son los comentarios de una versión y sus adjuntos,
 * `main/redaccion.js` es el modelo escribiendo, `main/ajustes.js` las
 * preferencias, `main/actualizaciones.js` la versión nueva, `main/sistema.js`
 * lo que se le pide a la máquina, `main/servicio.js` la app sin ventana, en la
 * barra de menú— y cada uno expone un `registrar(puente)`.
 *
 * Lo que queda acá es lo que no es de ningún grupo y es de todos: arrancar y
 * cerrar la app, la ventana de trabajo, el protocolo `reviewer://` con su
 * lista blanca, la libreta de handlers que usa la ventana por la red, y los
 * dos `process.on` que atrapan lo que nadie atrapó.
 *
 * **Ningún módulo de `main/` importa a este archivo ni a otro de `main/`.**
 * Todo lo que necesitan del resto —`handle` para atender sus canales, la
 * ventana principal, `mandar`, `anotar`, `permitir`— llega por el
 * `registrar`. No es prolijidad: `permitir()` es
 * quien amplía la lista blanca del protocolo, y mientras se pase a mano se
 * puede leer de un vistazo quién puede ampliarla. Con un `require('../main')`
 * desde cada módulo eso dejaría de verse, y además sería un ciclo.
 * `tests/modulos.test.js` lo comprueba.
 */

const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const fs = require('fs');
const path = require('path');

const adobeLib = require('./engine/adobe');
const ajustesLib = require('./engine/ajustes');
const canales = require('./engine/canales');
const dictado = require('./engine/dictado');
const mediaServer = require('./engine/media-server');
const registro = require('./engine/registro');

const actualizaciones = require('./main/actualizaciones');
const adobe = require('./main/adobe');
const ajustes = require('./main/ajustes');
const audio = require('./main/audio');
const carpeta = require('./main/carpeta');
const comentarios = require('./main/comentarios');
const dependencias = require('./main/dependencias');
const pantalla = require('./main/pantalla');
const redaccion = require('./main/redaccion');
const servicio = require('./main/servicio');
const servidor = require('./main/servidor');
const sistema = require('./main/sistema');
const skill = require('./main/skill');
const taller = require('./main/taller');

/**
 * Cada handler, para las dos ventanas.
 *
 * `ipcMain` no deja llamar a un handler desde adentro del proceso, y el
 * servidor de `main/servidor.js` tiene que llamar al MISMO que atiende a la
 * ventana de la Mac: una segunda lista de funciones para el iPad sería una
 * segunda implementación que se despega de la primera. Por eso los módulos no
 * le hablan a `ipcMain`: registran acá, con el `handle` que les llega por el
 * `registrar`, y esto anota el handler para el servidor y lo engancha al IPC.
 *
 * Lo que recibe el handler es igual por los dos caminos: `e`, que dice quién
 * pregunta, y la carga que `canales.carga` arma con los argumentos sueltos.
 * El `e` de la Mac es este y no el evento de Electron: el que lea `e.sender`
 * en un handler no lo va a encontrar tampoco cuando pregunta el iPad, y se
 * entera en la Mac antes que en la red.
 */
const DE_LA_MAC = Object.freeze({ remoto: false });
const manejadores = new Map();

function handle(canal, fn) {
    const entrada = canales.pedido(canal);
    if (!entrada) throw new Error(`«${canal}» no está en engine/canales.js.`);
    if (manejadores.has(canal)) throw new Error(`«${canal}» ya tiene quien lo atienda.`);
    manejadores.set(canal, fn);
    ipcMain.handle(canal, (evento, ...valores) => fn(DE_LA_MAC, canales.carga(entrada, valores)));
}

/** La puerta del servidor a los mismos handlers. La carga ya viene armada: la necesitó para acotarla. */
function atender(canal, evento, carga) {
    const fn = manejadores.get(canal);
    if (!fn) throw new Error(`Nadie atiende «${canal}».`);
    return fn(evento, carga);
}

let ventana = null;
/** Desde `before-quit`: lo que cierra las ventanas de ahí en más es la salida, no el editor. */
let saliendo = false;

/**
 * La ventana de trabajo, para quien la necesite, o `null` si está cerrada.
 *
 * Se pasa como función y no como valor porque se reasigna: en macOS cerrar la
 * ventana no cierra la app, y volver a abrirla crea una nueva. Un módulo
 * que se hubiera guardado el `BrowserWindow` de antes abriría sus diálogos
 * contra una ventana destruida.
 *
 * Con la ventana cerrada la app sigue atendiendo al iPad, así que nada de lo
 * que un remoto pueda pedir puede depender de esto: los que la usan son los
 * diálogos y la pantalla completa, que son de la Mac.
 */
function ventanaPrincipal() {
    return ventana;
}

function appVersion() {
    try {
        return JSON.parse(fs.readFileSync(path.join(__dirname, 'version.json'), 'utf8')).version;
    } catch (e) {
        return app.getVersion();
    }
}

/**
 * Un aviso a las ventanas. Cuáles —la de la Mac, las que entraron por la red o
 * solo la que hizo el pedido— lo decide `servidor.repartir` con el `e` del
 * pedido que se está contestando. Sin `e`, a todas.
 */
function mandar(canal, carga, e) {
    const tambienLaMac = servidor.repartir(canal, carga, e);
    if (tambienLaMac && ventana && !ventana.isDestroyed()) ventana.webContents.send(canal, carga);
}

function anotar(evento, datos) {
    registro.anotar('main', evento, datos);
}

// ─── El video, hasta la ventana ───────────────────────────────────────

/**
 * `reviewer://` — le sirve a la ventana los renders, sus proxies y los PNG.
 *
 * No se usa `file://` directo: la ventana corre con `sandbox` y aislamiento, y
 * apagar `webSecurity` para que pueda leer el disco le abriría la puerta a todo
 * lo demás. Con un protocolo propio la ventana solo alcanza lo que la lista de
 * abajo deja pasar.
 *
 * `stream: true` es lo que permite contestar de a pedazos; quién arma esos
 * pedazos está en `engine/media-server.js`.
 */
protocol.registerSchemesAsPrivileged([{
    scheme: 'reviewer',
    privileges: {
        standard: true,
        secure: true,
        stream: true,
        supportFetchAPI: true,
        corsEnabled: true
    }
}]);

const permitidas = new Set();

/**
 * Habilita una ruta y devuelve la url con la que pedirla.
 *
 * Es la única forma de ampliar la lista blanca, y viaja a los módulos de
 * `main/` como dependencia del `registrar` en vez de importarse: quién puede
 * agrandarla tiene que poder leerse de un vistazo en el `whenReady` de abajo.
 *
 * La lista es una sola para todas las ventanas; la url no. La de la Mac pide
 * por `reviewer://` y la que llegó por la red por HTTP, y cuál devolver lo
 * dice el `e` del pedido que se está contestando (ver `servidor.urlDeMedio`).
 */
function permitir(ruta, e) {
    const real = path.resolve(ruta);
    permitidas.add(real);
    return servidor.urlDeMedio(real, e);
}

/**
 * Olvida todo lo habilitado. Lo llama `main/carpeta.js` al abrir otra carpeta.
 *
 * Que la lista no se acumule entre carpetas es lo que hace que cerrar una y
 * abrir otra deje de dar acceso a los renders de la anterior.
 */
function olvidarPermitidas() {
    permitidas.clear();
}

// ─── La ventana de trabajo ────────────────────────────────────────────

/**
 * Las de toda ventana que carga el preload: la de trabajo y la segunda
 * pantalla, que la recibe por su `registrar`. El preload arma `window.rv` con
 * la lista de canales que viaja como argumento, y sin ella tira al arrancar
 * (ver `preload.js`).
 */
const CON_PRELOAD = Object.freeze({
    preload: path.join(__dirname, 'preload.js'),
    additionalArguments: [canales.argumento()],
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
});

/**
 * @param {object} [opciones]
 * @param {boolean} [opciones.alFrente] traer la app adelante aunque el editor
 *   esté en otra: viene del menú de la barra, y tocar ese menú no activa la app.
 */
function crearVentana({ alFrente = false } = {}) {
    // El Dock vuelve con la ventana, y la ventana se muestra recién cuando el
    // Dock ya volvió: mostrada antes, macOS la deja detrás de la app que
    // estaba al frente.
    const dock = app.dock ? app.dock.show() : Promise.resolve();
    ventana = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 1040,
        minHeight: 640,
        backgroundColor: '#101217',
        titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
        show: false,
        webPreferences: { ...CON_PRELOAD }
    });

    // La ventana avisa cuando se llena y cuando vuelve, y es ella la que avisa
    // y no el atajo que la llenó. A pantalla completa se entra y se sale por
    // muchas puertas que no son la app —el botón verde, ⌃⌘F, el gesto de tres
    // dedos, Mission Control, Escape—, y la interfaz tiene que esconder las
    // columnas en todas. Escuchando acá hay un solo camino; escuchando en el
    // atajo habría uno solo cubierto y cinco maneras de quedar a pantalla
    // completa con la barra de arriba puesta.
    ventana.on('enter-full-screen', () => mandar('ventana-llena-cambia', { lleno: true }));
    ventana.on('leave-full-screen', () => mandar('ventana-llena-cambia', { lleno: false }));

    const esta = ventana;
    esta.once('ready-to-show', () => {
        dock.then(() => {
            if (esta.isDestroyed()) return;
            esta.show();
            if (alFrente) app.focus({ steal: true });
        });
    });
    esta.on('closed', () => {
        if (ventana === esta) ventana = null;
        alCerrarLaVentana();
    });
    esta.loadFile('src/index.html');
}

/** Desde el menú de la barra o al volver a abrir la app desde el Finder. */
function abrirVentana() {
    if (!ventana) {
        crearVentana({ alFrente: true });
        return;
    }
    if (ventana.isMinimized()) ventana.restore();
    ventana.show();
    app.focus({ steal: true });
}

/**
 * Lo que queda cuando el editor cierra la ventana: un servicio en la barra de
 * menú, o nada.
 *
 * El Dock se esconde solo si el ícono de la barra está puesto: sin Dock y sin
 * ese ícono no habría por dónde volver a la app ni por dónde cerrarla. En ese
 * caso queda como siempre fue en macOS, en el Dock sin ventana.
 */
function alCerrarLaVentana() {
    if (saliendo) return;
    pantalla.cerrar();
    if (process.platform !== 'darwin') return;
    if (!ajustesLib.leer().servicio.quedarseEnLaBarra) {
        app.quit();
        return;
    }
    if (servicio.disponible()) app.dock.hide();
}

// ─── Que no se caiga en silencio ──────────────────────────────────────

// Un fallo suelto no puede dejar la app viva pero muda: se registra y sigue. Es
// justo la clase de cosa que el editor no ve y que explica por qué algo dejó de
// andar a mitad de una revisión.
process.on('uncaughtException', err => {
    anotar('error.no-atrapado', { mensaje: err && err.message });
    console.error('Excepción no atrapada:', err);
});
process.on('unhandledRejection', razon => {
    anotar('error.promesa', { mensaje: razon && razon.message ? razon.message : String(razon) });
    console.error('Promesa rechazada:', razon);
});

app.whenReady().then(() => {
    // Lo primero de todo, antes de anotar nada: el diario en disco. Si se
    // abriera después, las líneas del arranque —que son las que explican una app
    // que no llega ni a mostrar la ventana— quedarían solo en memoria.
    const diario = registro.abrirDiario(app.getPath('userData'));
    anotar('app.arranca', {
        version: appVersion(),
        electron: process.versions.electron,
        arch: process.arch,
        diario: diario.ok ? 'guardando' : `sin guardar: ${diario.error}`
    });

    protocol.handle('reviewer', request => mediaServer.responder(request, permitidas));

    // Todos los canales, de una. Acá y no al cargar el archivo porque
    // `main/pantalla.js` le pregunta a `screen`, que antes de `whenReady` no
    // existe, y porque tener todos los `registrar` en una sola pantalla es lo
    // que permite leer de un vistazo quién recibe `permitir` —o sea, quién
    // puede ampliar la lista blanca del protocolo— sin abrir ningún módulo.
    //
    // `carpeta.contextoDe` y `comentarios.estadoDe` se pasan como dependencia y
    // no se importan entre módulos: las dos son funciones que dependen de
    // estado de su dueño, y un `require` cruzado entre dos archivos de `main/`
    // es la primera vuelta del ciclo que esta partición vino a evitar. El orden
    // de estas llamadas no importa: lo que se pasa son referencias que existen
    // desde que el módulo se cargó.
    sistema.registrar({ handle, ventanaPrincipal, version: appVersion });
    skill.registrar({ handle, ventanaPrincipal, version: appVersion, anotar });
    dependencias.registrar({ handle, mandar, anotar });
    ajustes.registrar({ handle, anotar });
    actualizaciones.registrar({ handle, anotar, mandar, version: appVersion });
    pantalla.registrar({ handle, ventanaPrincipal, mandar, anotar, webPreferences: CON_PRELOAD });
    taller.registrar({ handle, ventanaPrincipal, mandar, anotar });
    // `taller.abrir` llega por el puente y no por un `require` cruzado, que es
    // la regla de esta partición: `main/carpeta.js` avisa que se abrió una
    // carpeta sin tener que saber que existe un worker de render. Lo mismo
    // `audio.ocupada`: el borrado tiene que saber qué renders está tocando
    // Audio Pro, y el dueño del lote es el otro módulo.
    carpeta.registrar({
        handle,
        ventanaPrincipal,
        mandar,
        anotar,
        permitir,
        olvidarPermitidas,
        alAbrirCarpeta: raiz => taller.abrir(raiz),
        audioOcupado: audio.ocupada
    });
    comentarios.registrar({
        handle,
        ventanaPrincipal,
        anotar,
        mandar,
        permitir,
        contextoDe: carpeta.contextoDe
    });
    // Quitar el encargo es un cambio en los comentarios como cualquier otro, y
    // las otras ventanas se enteran por el mismo camino.
    redaccion.registrar({ handle, anotar, contextoDe: carpeta.contextoDe, estadoDe: comentarios.cambiado });
    // El audio trabaja sobre los renders de la carpeta abierta, y se la
    // pregunta a `carpeta` por el puente: ningún `main/` importa a otro. Por
    // el mismo puente le avisa cuando reemplaza un render, para que lo vuelva
    // a medir. Recibe `permitir` por el «antes» de una clase procesada, que
    // vive en la caché y no en la carpeta: sin eso el protocolo no lo
    // serviría. Y la sesión de Adobe, que es de `main/adobe.js`, le llega
    // como las tres cosas que necesita hacer con ella.
    adobe.registrar({ handle, mandar, anotar });
    audio.registrar({
        handle,
        mandar,
        anotar,
        permitir,
        carpetaAbierta: carpeta.carpetaAbierta,
        alReemplazar: carpeta.versionReemplazada,
        sesion: { alistar: adobe.alistar, pedirLogin: adobe.pedirLogin, olvidar: adobe.olvidar }
    });
    // La ventana por la red. Recibe la lista blanca misma —no `permitir`: no
    // amplía nada, solo sirve lo que otros habilitaron— y `atender`, que es
    // la puerta a los mismos handlers que usa la ventana de la Mac. Y lo que
    // necesita para acotar lo que pide un remoto —la carpeta abierta, y las
    // recientes para cuando no hay ninguna— y las credenciales que no pueden
    // salir, con los archivos donde viven para que sepa cuándo volver a
    // leerlas.
    servidor.registrar({
        handle,
        permitidas,
        atender,
        mandar,
        anotar,
        carpetaAbierta: carpeta.carpetaAbierta,
        recientes: () => ajustesLib.leer().carpetasRecientes,
        secretos: () => {
            const token = adobeLib.leerToken();
            return [...ajustesLib.secretos(ajustesLib.leer()), ...(token ? [token] : [])];
        },
        fuentesDeSecretos: () => [ajustesLib.archivo(), adobeLib.archivoToken()],
        // Lo que el editor dejó prendido, para el próximo arranque. Abrir al
        // encender la Mac sin el servidor no serviría para usarla desde el iPad.
        recordar: prendido => ajustesLib.parchear({ servicio: { servidorPrendido: prendido } }),
        recordado: () => ajustesLib.leer().servicio.servidorPrendido,
        alCambiar: estado => servicio.pintar(estado)
    });
    // El ícono de la barra de menú. Prende y apaga por los mismos caminos que
    // el interruptor de la ventana, así que lo que se recuerda es lo mismo
    // venga de donde venga.
    servicio.registrar({
        handle,
        anotar,
        abrirVentana,
        salir: () => app.quit(),
        servidor: { estado: servidor.estado, prender: servidor.pedirEncendido, apagar: servidor.pedirApagado }
    });

    // La ventana después de los `registrar`, que es cuando ya hay quién la
    // atienda y cuando se sabe si el ícono de la barra quedó puesto: sin él no
    // se arranca escondida, porque no habría cómo abrirla.
    if (servicio.disponible() && servicio.abrioEscondida()) {
        anotar('app.escondida', {});
        app.dock.hide();
    } else {
        crearVentana();
    }

    // El render arranca con la app, sobre el último curso, sin esperar a que
    // se abra una carpeta: la pestaña Render está desde la primera pantalla.
    // Después de los `registrar`, para que lo que el worker avise tenga a
    // quién llegarle.
    taller.restaurar();
    servidor.restaurar();

    // Volver a abrir la app desde el Finder o el Dock con la ventana cerrada.
    // Con la ventana abierta la trae adelante, que es lo que se espera de
    // ese gesto.
    app.on('activate', () => abrirVentana());
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
    saliendo = true;
    // El modelo de dictado es un proceso aparte y no se entera de que la app
    // cerró: sin esto queda cargado ocupando medio giga hasta que alguien lo
    // mate a mano.
    dictado.apagar();
    // Y el worker de render, que puede tener seis ffmpeg colgando. Sin esto
    // quedan renderizando contra un `step_status.json` que nadie va a leer.
    taller.cerrar();
    servidor.apagar();
    anotar('app.cierra', {});
    registro.volcar();
});

