'use strict';
/**
 * main/servidor.js — Reviewer servida por la red, para abrirla desde Safari en
 * el iPad o el celular, por Tailscale.
 *
 * Es la misma ventana y el mismo proceso principal: el HTML, el CSS y los
 * módulos de `src/` salen tal cual, los videos por la misma lista blanca que
 * usa `reviewer://`, y cada pedido de la ventana remota termina en el MISMO
 * handler que atiende a la de la Mac. No hay una segunda implementación de
 * nada: lo único que existe acá es el transporte.
 *
 *   - `/` → `src/index.html`, con su política de contenido para la red.
 *   - `/js/canales.js` → `engine/canales.js`, que el cliente lee como script.
 *   - `/media/…` → `engine/media-server.js`, con rangos.
 *   - `/rv` → el WebSocket: `{ id, metodo, args }` va, `{ id, ok, valor }` vuelve.
 *   - `POST /subir` → una foto del teléfono, a `engine/subidas.js`.
 *   - `/red/muestra` → bytes al azar, para que el iPad mida cuánto da la red.
 *
 * **Escucha solo en la dirección del tailnet** (ver `engine/red.js`). Sin
 * Tailscale no arranca y lo dice; no hay un «mientras tanto en 0.0.0.0».
 *
 * **Lo que deja pasar lo decide `engine/canales.js`, acá y no en el cliente.**
 * El cliente remoto no manda los canales bloqueados —los rechaza sin salir del
 * navegador—, pero un cliente es cualquier cosa que abra un WebSocket: lo que
 * no está marcado `remoto` se rechaza aunque lo pidan.
 *
 * **Y lo que pasa, pasa acotado a la carpeta abierta.** Los handlers de `main/`
 * le creen a la ventana las rutas que manda, porque la ventana de la Mac es la
 * del dueño; un pedido por la red no lo es. Antes de llegar al handler, cada
 * ruta que su entrada de `canales.js` declara se compara —con los enlaces
 * resueltos, ver `engine/confinar.js`— contra la carpeta abierta, y lo que cae
 * afuera no llega. La única ruta que no es de adentro es la de abrir una
 * carpeta cuando la Mac no tiene ninguna, y esa tiene que ser una de sus
 * recientes. Acá, en un solo lugar, para que un canal nuevo no tenga que
 * acordarse de nada más que de declarar sus rutas; los pedidos de la Mac no
 * pasan por acá y siguen como siempre.
 *
 * **Ningún mensaje que traiga una credencial de la Mac sale**, venga del canal
 * que venga: cada uno se compara contra las credenciales que `main.js` le
 * pasa —las `SECRETO` de `engine/ajustes.js` y el token de Adobe— antes de
 * escribirse en el socket.
 *
 * **Cada conexión es una sesión**, y el iPad y el celular abiertos a la vez son
 * dos ventanas que navegan cada una por su lado. Quién hizo cada pedido viaja
 * explícito en el `e` que recibe el handler —`{ remoto: true, sesion }`—, y el
 * handler se lo devuelve a `permitir` y a `mandar`. De eso salen dos cosas: a
 * quién le llega un aviso de avance (`repartir`) y con qué url se contesta un
 * video (`urlDeMedio`).
 *
 * Explícito y no deducido del contexto asíncrono: un vigía que se arma adentro
 * de un pedido sigue corriendo cuando el pedido terminó, y lo que avisara
 * después quedaría a nombre de quien lo creó —aunque ya se haya ido—, no de
 * nadie. Lo que no recibe `e` no contesta a nadie y le llega a todos.
 *
 * No requiere a `main.js` ni a ningún otro de `main/`: la lista blanca, los
 * handlers y `mandar` llegan por `registrar`, como en todos.
 */

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Readable } = require('stream');

const adjuntos = require('../engine/adjuntos');
const canales = require('../engine/canales');
const confinar = require('../engine/confinar');
const mediaServer = require('../engine/media-server');
const qr = require('../engine/qr');
const red = require('../engine/red');
const subidas = require('../engine/subidas');
const ws = require('../engine/websocket');

const RAIZ = path.join(__dirname, '..');
const ESTATICOS = path.join(RAIZ, 'src');

/**
 * La política de `src/index.html`, letra por letra.
 *
 * Se reemplaza entera y no con expresiones regulares sobre sus partes: si
 * alguien cambia la de la ventana local, esto deja de encontrarla y la página
 * remota no sale —con un error que dice dónde mirar— en vez de salir con una
 * mezcla de las dos que nadie revisó.
 */
const POLITICA_LOCAL = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: reviewer:; media-src reviewer:; connect-src 'self';";

/**
 * La misma, servida por HTTP. Cambian solo los dos permisos que nombraban al
 * protocolo propio: el video y las imágenes salen del mismo origen que la
 * página, y el WebSocket a ese mismo host y a ningún otro —más estrecho que un
 * `ws:` a secas, que dejaría conectarse a cualquier servidor—.
 */
function politicaRemota(host) {
    return `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self' ws://${host};`;
}

/** Cada cuánto se avisan los dos lados que siguen ahí. */
const LATIDO_MS = 10_000;
/** Sin noticias de una sesión en este tiempo, se la da por ida. */
const SORDO_MS = 30_000;

const TIPOS = {
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.html': 'text/html; charset=utf-8'
};

/**
 * Cuándo arrancó este proceso. Del proceso y no del servidor: apagar y prender
 * el interruptor deja la carpeta abierta y la lista blanca como estaban, y el
 * iPad que reconecta puede seguir; reiniciar la app no.
 */
const ARRANQUE = Date.now();

/**
 * Cada cuánto se vuelve a probar, al arrancar, si estaba prendido y no pudo.
 *
 * Al encender la Mac Reviewer abre antes de que Tailscale se conecte, y la
 * primera vez no hay dirección donde escuchar. Se reintenta sin tope: el
 * tailnet puede aparecer a los diez segundos o a la hora —el editor inicia
 * sesión en Tailscale más tarde, la Mac despierta en otra red— y lo que cuesta
 * cada vuelta es mirar las interfaces de red.
 */
const REINTENTO_MS = 15_000;

/** Lo que este módulo necesita del resto del proceso principal. Lo pone `registrar`. */
let puente = {
    // La lista blanca de `main.js`, el mismo objeto: lo que se habilita para la
    // ventana local se habilita para la remota y lo que se olvida también.
    permitidas: new Set(),
    atender: () => Promise.reject(new Error('El servidor no tiene a quién pasarle los pedidos.')),
    mandar: () => {},
    anotar: () => {},
    buscarDireccion: () => red.direccionTailnet(),
    puertos: () => Array.from({ length: red.INTENTOS }, (_, i) => red.PUERTO + i),
    // El cerco de los pedidos remotos. La carpeta la tiene `main/carpeta.js`
    // y las recientes `engine/ajustes.js`; llegan como funciones porque las
    // dos cambian mientras el servidor está prendido.
    carpetaAbierta: () => null,
    recientes: () => [],
    carpetaSubidas: () => subidas.carpeta(),
    // Las credenciales de la Mac, para no dejarlas salir (ver `escribir`), y
    // los archivos donde viven, que dicen cuándo hay que volver a leerlas.
    secretos: () => [],
    fuentesDeSecretos: () => [],
    // Si el editor lo dejó prendido, para la próxima vez que abra la app. Por
    // el puente y no contra los ajustes: las pruebas prenden y apagan este
    // servidor cien veces, y no pueden escribir las preferencias del editor.
    recordar: () => {},
    recordado: () => false,
    // Quien más tiene que pintar el interruptor sin ser una ventana: el menú
    // de la barra.
    alCambiar: () => {},
    reintentarCada: REINTENTO_MS
};

let reintento = null;

/** El servidor prendido, o `null`. */
let prendido = null;
/** El último motivo por el que no se pudo prender, para el interruptor. */
let ultimoError = null;
const sesiones = new Set();
let siguienteId = 1;

// ─── Bytes por JSON ──────────────────────────────────────────────────
//
// IPC copia con structured clone y por eso un `Uint8Array` o un `undefined`
// cruzan tal cual; JSON no sabe de ninguno de los dos. Los bytes son los de un
// adjunto o un cuadro compuesto, y los `undefined` son campos que el llamador
// dejó vacíos a propósito: perderlos haría que la misma llamada signifique otra
// cosa según desde dónde se hizo. `src/js/puente.js` hace la vuelta.

function empacar(valor) {
    if (valor === undefined) return { $undefined: true };
    if (Buffer.isBuffer(valor) || ArrayBuffer.isView(valor)) {
        return { $bytes: Buffer.from(valor.buffer, valor.byteOffset, valor.byteLength).toString('base64') };
    }
    if (valor instanceof ArrayBuffer) return { $bytes: Buffer.from(valor).toString('base64') };
    if (Array.isArray(valor)) return valor.map(empacar);
    if (valor && typeof valor === 'object') {
        return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, empacar(v)]));
    }
    return valor;
}

function desempacar(valor) {
    if (Array.isArray(valor)) return valor.map(desempacar);
    if (valor && typeof valor === 'object') {
        if (valor.$undefined === true) return undefined;
        if (typeof valor.$bytes === 'string') return Buffer.from(valor.$bytes, 'base64');
        return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, desempacar(v)]));
    }
    return valor;
}

// ─── Quién pregunta ──────────────────────────────────────────────────

/**
 * La url con la que la ventana que está preguntando pide un archivo habilitado.
 *
 * La ventana de la Mac lo pide por `reviewer://`; la del iPad no puede —ese
 * protocolo solo existe adentro de Electron— y lo pide por HTTP al mismo
 * servidor que le dio la página. Se decide al armar la respuesta y no después
 * reescribiéndola: los handlers no guardan urls de un pedido para otro, y
 * así cada uno contesta con la del que preguntó.
 *
 * Darle la url a la red es lo que la deja pedir ese archivo, y por eso se anota
 * acá (ver `servirMedio`).
 *
 * @param {string} ruta
 * @param {object} [e] el del pedido que se está contestando; sin él, la Mac
 */
function urlDeMedio(ruta, e) {
    const codificada = encodeURIComponent(ruta);
    if (!(e && e.remoto)) return `reviewer://media/${codificada}`;
    entregadas.add(ruta);
    return `/media/${codificada}`;
}

/**
 * Lo que la lista blanca habilitó contestándole a un pedido remoto.
 *
 * La lista es una sola para las dos ventanas, y la de la Mac la amplía con lo
 * que el dueño mira: la miniatura de una foto del Escritorio que soltó en el
 * redactor, por ejemplo. Que eso quede servible por la red porque la Mac lo
 * miró sería el mismo agujero que se cerró en los canales, por la puerta de al
 * lado. Por HTTP sale lo habilitado que además se le dio a la red o cae
 * adentro de la carpeta abierta.
 */
const entregadas = new Set();

function avisar(sesion, entrada, carga) {
    escribir(sesion, { tipo: 'aviso', nombre: entrada.nombre, carga: empacar(carga) });
}

/**
 * Reparte un aviso del proceso principal entre las ventanas remotas, y dice
 * si la de la Mac también lo tiene que recibir.
 *
 * Lo que cambió en el disco le llega a todas. El avance de un pedido —un proxy
 * que se arma, un export— solo a la que pidió: si lo pidió el iPad, la Mac no
 * se entera; si lo pidió la Mac, ningún remoto. Un cambio que alguien hizo
 * le llega a todos menos a él. Lo que no está marcado `remoto` no sale de la
 * Mac nunca.
 *
 * Quién pidió es el `e` del handler. Sin `e` no pidió nadie —un vigía, un
 * reloj— y le llega a todas. El que pidió y ya se fue no recibe nada, y su
 * sesión no queda retenida por el aviso: se la busca por número.
 *
 * @param {string} canal
 * @param {any} carga
 * @param {object} [e] el del pedido que se está contestando
 */
function repartir(canal, carga, e) {
    const entrada = canales.aviso(canal);
    if (!entrada || !entrada.remoto) return true;
    if (!e || entrada.alcance === canales.TODOS) {
        for (const s of sesiones) avisar(s, entrada, carga);
        return true;
    }
    const pidio = e.remoto ? [...sesiones].find(s => s.id === e.sesion) || null : null;
    if (entrada.alcance === canales.QUIEN_PIDIO) {
        if (pidio) avisar(pidio, entrada, carga);
        return !e.remoto;
    }
    for (const s of sesiones) if (s !== pidio) avisar(s, entrada, carga);
    return Boolean(e.remoto);
}

// ─── Las sesiones ─────────────────────────────────────────────────────

/** Lo que dice si un archivo cambió, sin abrirlo. */
function firmaDe(archivo) {
    try {
        const s = fs.statSync(archivo);
        return `${s.ino}:${s.size}:${s.mtimeMs}`;
    } catch (e) {
        return 'no está';
    }
}

/** Las credenciales ya buscadas, y la firma de los archivos de donde salieron. */
let vistas = null;

/**
 * Las credenciales de la Mac, escritas como quedan adentro de un JSON.
 *
 * Se leen una vez y se vuelven a leer cuando cambia alguno de los archivos de
 * donde salen, que se mira con un `stat`: leer y parsear los ajustes en cada
 * mensaje eran dos lecturas de disco por segundo mientras se armaba un proxy.
 * El token de Adobe lo escribe también el panel, desde afuera de la app, y por
 * eso se mira el archivo y no se espera a que avise quien lo escribió.
 *
 * Si no se pueden leer no hay cómo buscarlas, y lo que queda es no buscar
 * nada: la reja de verdad es `POR_LA_RED`, esto es la última.
 */
function credenciales() {
    let firma = null;
    try {
        firma = puente.fuentesDeSecretos().map(firmaDe).join('|');
    } catch (e) { /* sin firma no hay con qué comparar: se vuelven a leer */ }
    if (vistas && firma !== null && vistas.firma === firma) return vistas.escritas;
    let lista;
    try {
        lista = puente.secretos() || [];
    } catch (e) {
        lista = [];
    }
    vistas = { firma, escritas: lista.map(s => JSON.stringify(s).slice(1, -1)) };
    return vistas.escritas;
}

/**
 * Si este texto lleva escrita alguna credencial de la Mac.
 *
 * Se busca como queda adentro de un JSON —con sus comillas y barras
 * escapadas—, que es como viaja. Lo que va en bytes (`$bytes`, en base64) no
 * se mira: ahí viajan imágenes, no ajustes.
 */
function credencialEn(texto) {
    return credenciales().some(s => texto.includes(s));
}

/**
 * Lo único que escribe en el socket, y por eso el lugar de la última reja.
 *
 * `POR_LA_RED` hace que `ajustesLeer` no traiga la clave; esto hace que no la
 * traiga NADA: un canal que mañana devuelva los ajustes enteros, un aviso que
 * los lleve adentro. La respuesta que la traiga se cambia por un error que
 * dice qué pasó y el aviso no sale, y las dos cosas quedan en el diario: no
 * es algo que tenga que pasar, y si pasa alguien tiene que enterarse.
 */
function escribir(sesion, mensaje) {
    let texto = JSON.stringify(mensaje);
    if (credencialEn(texto)) {
        puente.anotar('remoto.credencial-atajada', { id: mensaje.id ?? null, aviso: mensaje.nombre || null });
        if (mensaje.id == null) return;
        texto = JSON.stringify({ id: mensaje.id, ok: false, error: 'La respuesta traía una credencial de la Mac y no salió por la red.' });
    }
    sesion.conexion.enviar(texto);
}

/**
 * Por qué un pedido remoto no se puede atender por las rutas que trae, o `null`.
 *
 * El canal que no declara sus rutas se rechaza: que no las haya declarado no
 * quiere decir que no traiga ninguna.
 */
function fueraDelCerco(entrada, carga) {
    if (!entrada.rutas || typeof entrada.rutas !== 'object') return `«${entrada.nombre}» no dice qué rutas trae.`;
    const abierta = puente.carpetaAbierta();
    return confinar.revisar(canales.rutasDe(entrada, carga), {
        raiz: abierta ? abierta.raiz : null,
        tambien: [puente.carpetaSubidas()],
        recientes: () => puente.recientes() || []
    });
}

async function atenderPedido(sesion, { id, metodo, args }) {
    const entrada = canales.porNombre(metodo);
    if (!entrada || entrada.tipo !== 'invoke') {
        escribir(sesion, { id, ok: false, error: `No existe «${metodo}».` });
        return;
    }
    if (!entrada.remoto) {
        puente.anotar('remoto.rechazado', { metodo });
        escribir(sesion, { id, ok: false, error: `«${metodo}» se usa solo desde la Mac.` });
        return;
    }
    const carga = canales.carga(entrada, Array.isArray(args) ? desempacar(args) : []);
    const afuera = fueraDelCerco(entrada, carga);
    if (afuera) {
        puente.anotar('remoto.afuera', { metodo });
        escribir(sesion, { id, ok: false, error: afuera });
        return;
    }
    // La sesión va por número y no el objeto: un handler que se guarde su `e`
    // no tiene por qué retener una conexión que ya se cerró.
    const evento = Object.freeze({ remoto: true, sesion: sesion.id });
    try {
        const valor = await puente.atender(entrada.canal, evento, carga);
        escribir(sesion, { id, ok: true, valor: empacar(valor) });
    } catch (err) {
        escribir(sesion, { id, ok: false, error: err && err.message ? err.message : String(err) });
    }
}

function alMensaje(sesion, texto) {
    sesion.oido = Date.now();
    let mensaje;
    try {
        mensaje = JSON.parse(texto);
    } catch (e) {
        return;
    }
    if (mensaje && mensaje.tipo === 'latido') return;
    if (mensaje && mensaje.id != null && typeof mensaje.metodo === 'string') atenderPedido(sesion, mensaje);
}

function abrirSesion(conexion, desde) {
    const sesion = { id: siguienteId++, conexion, desde, oido: Date.now() };
    sesiones.add(sesion);
    conexion.on('mensaje', texto => alMensaje(sesion, texto));
    conexion.on('cerrada', () => {
        sesiones.delete(sesion);
        puente.anotar('remoto.sale', { sesion: sesion.id, quedan: sesiones.size });
        avisarCambio();
    });
    // `arranque` le deja al cliente darse cuenta de que volvió a una Mac que
    // reinició la app: la carpeta abierta y la lista blanca ya no son las que
    // él conocía, y seguir como si nada daría videos que no cargan.
    escribir(sesion, { tipo: 'hola', sesion: sesion.id, arranque: ARRANQUE });
    puente.anotar('remoto.entra', { sesion: sesion.id, desde, son: sesiones.size });
    avisarCambio();
}

// ─── HTTP ─────────────────────────────────────────────────────────────

/**
 * Si el `Host` del pedido es esta Mac en el tailnet.
 *
 * Es la defensa contra el DNS rebinding: una página cualquiera que el iPad
 * abra podría hacer que su propio dominio apunte a `100.x` y hablarle a esto
 * como si fuera de la casa. Con el `Host` de ella —que no es esta dirección ni
 * un nombre de MagicDNS— no pasa.
 */
function hostValido(host) {
    if (!prendido || !host) return false;
    const corte = host.lastIndexOf(':');
    if (corte < 0 || Number(host.slice(corte + 1)) !== prendido.puerto) return false;
    const nombre = host.slice(0, corte).toLowerCase();
    return nombre === prendido.direccion || /\.ts\.net$/.test(nombre) || /^[a-z0-9-]+$/.test(nombre);
}

/**
 * La página, con la política para la red, la marca de que es la ventana
 * remota y lo que solo hace falta afuera de Electron: la lista de canales
 * como script.
 *
 * La marca va en la etiqueta raíz, escrita en el HTML y no puesta por un
 * módulo, porque es lo que leen `css/remoto.css` y todo el JavaScript para
 * saber dónde están: escrita acá vale desde el primer cuadro, sin un instante
 * con los botones de la Mac a la vista, y ningún módulo depende de que otro
 * haya corrido antes.
 */
function htmlRemoto(html, host) {
    const cambios = [
        ['<html lang="es">', '<html lang="es" data-remoto>'],
        [`content="${POLITICA_LOCAL}"`, `content="${politicaRemota(host)}"`],
        ['<script type="module" src="js/puente.js"></script>', '<script src="js/canales.js"></script>\n<script type="module" src="js/puente.js"></script>']
    ];
    let salida = html;
    for (const [busco, pongo] of cambios) {
        if (!salida.includes(busco)) throw new Error(`index.html cambió y la versión para la red no encuentra «${busco}». Ver main/servidor.js.`);
        salida = salida.replace(busco, pongo);
    }
    return salida;
}

function contestar(res, estado, cuerpo, tipo = 'text/plain; charset=utf-8') {
    res.writeHead(estado, { 'Content-Type': tipo, 'Cache-Control': 'no-cache' });
    res.end(cuerpo);
}

function servirArchivo(req, res, archivo) {
    let datos;
    try {
        datos = fs.readFileSync(archivo);
    } catch (e) {
        contestar(res, 404, 'no está');
        return;
    }
    res.writeHead(200, {
        'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream',
        'Content-Length': datos.length,
        // Sin caché: la app se actualiza y un iPad con los módulos de ayer
        // contra el main de hoy es un error que nadie sabría leer.
        'Cache-Control': 'no-cache'
    });
    res.end(req.method === 'HEAD' ? undefined : datos);
}

function servirEstatico(req, res, pedido) {
    let relativa;
    try {
        relativa = decodeURIComponent(pedido);
    } catch (e) {
        contestar(res, 400, 'ruta ilegible');
        return;
    }
    const archivo = path.resolve(ESTATICOS, `.${relativa}`);
    // Solo lo de adentro de `src/` y solo lo que una página pide: ni un `..`
    // que salga a buscar otra cosa, ni la segunda pantalla, ni HTML suelto.
    const ext = path.extname(archivo);
    if (!archivo.startsWith(ESTATICOS + path.sep) || !TIPOS[ext] || ext === '.html') {
        contestar(res, 404, 'no está');
        return;
    }
    servirArchivo(req, res, archivo);
}

function servirPagina(req, res, host) {
    let html;
    try {
        html = htmlRemoto(fs.readFileSync(path.join(ESTATICOS, 'index.html'), 'utf8'), host);
    } catch (e) {
        puente.anotar('remoto.pagina-falla', { error: e.message });
        contestar(res, 500, e.message);
        return;
    }
    contestar(res, 200, req.method === 'HEAD' ? undefined : html, TIPOS['.html']);
}

/**
 * Un video o un PNG, por el mismo `media-server` que usa `reviewer://`.
 *
 * El pedido se le pasa con la ruta donde él la espera —en la raíz de la url,
 * como la deja `reviewer://media/`— y la misma lista blanca. Lo que se le saca
 * a la respuesta es el `Access-Control-Allow-Origin: *`: allá hace falta porque
 * la ventana es `file:` y el video otro origen; acá página y video son del
 * mismo, y el comodín solo serviría para que otra página del tailnet los lea.
 */
function servirMedio(req, res, resto) {
    const pedido = new Request(`http://medios/${resto}`, {
        headers: req.headers.range ? { range: req.headers.range } : {}
    });
    const abierta = puente.carpetaAbierta();
    const paraLaRed = {
        has: ruta => puente.permitidas.has(ruta)
            && (entregadas.has(ruta) || Boolean(abierta && confinar.dentroDe(abierta.raiz, ruta)))
    };
    const r = mediaServer.responder(pedido, paraLaRed);
    const cabeceras = Object.fromEntries([...r.headers].filter(([k]) => k.toLowerCase() !== 'access-control-allow-origin'));
    res.writeHead(r.status, cabeceras);
    if (!r.body || req.method === 'HEAD') {
        if (r.body) r.body.cancel();
        res.end();
        return;
    }
    const flujo = Readable.fromWeb(r.body);
    // Safari corta los pedidos de rango a mitad cada vez que se salta: sin
    // esto el archivo quedaría abierto leyéndose para nadie.
    res.on('close', () => flujo.destroy());
    flujo.on('error', () => res.destroy());
    flujo.pipe(res);
}

/** El tope de una muestra, y lo que se manda si no se pide otra cosa. */
const MUESTRA_TOPE = 8 * 1024 * 1024;
let muestra = null;

/**
 * Bytes para que el iPad mida la red al conectarse (ver `src/js/calidad.js`).
 *
 * Al azar y no ceros: con ceros, cualquier cosa del camino que comprima haría
 * medir la compresión y no la red. Se arman una vez y se reusan, porque al
 * que mide le da igual que sean los mismos. No hay nada adentro que cuidar,
 * así que no pasa por la lista blanca; lo que la protege es lo mismo que al
 * resto del servidor: el tailnet y el `Host`.
 */
function servirMuestra(req, res, pedidos) {
    const n = Number(pedidos);
    const largo = Number.isInteger(n) && n > 0 ? Math.min(n, MUESTRA_TOPE) : MUESTRA_TOPE;
    if (!muestra) muestra = crypto.randomBytes(MUESTRA_TOPE);
    res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': largo,
        // Una muestra que sale de la caché de Safari mide el iPad, no la red.
        'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : muestra.subarray(0, largo));
}

function contestarJson(res, estado, cuerpo) {
    contestar(res, estado, JSON.stringify(cuerpo), 'application/json; charset=utf-8');
}

/**
 * Una foto del teléfono: se guarda en `engine/subidas.js` y vuelve su ruta.
 *
 * Lo que vuelve es lo que el camino de adjuntar ya entiende —un `origen`—, y
 * ese `origen` pasa después por el mismo cerco que cualquier otra ruta de la
 * red: la carpeta de subidas es lo único de afuera de la carpeta abierta que
 * un remoto puede nombrar, porque lo que hay adentro lo mandó él. Del teléfono
 * no se usa ninguna ruta, solo el nombre para dárselo de vuelta; dónde se
 * escribe lo elige la Mac.
 *
 * Con el mismo `Origin` que el WebSocket, y por lo mismo: un formulario de
 * cualquier página abierta en el iPad puede mandar un POST a esta dirección, y
 * el navegador no se lo impide. El tope es el de los adjuntos que viajan en
 * bytes, y se mira dos veces —lo que el pedido dice que pesa, antes de abrir
 * nada, y lo que de verdad va llegando— porque lo primero lo escribe el cliente.
 */
function recibirSubida(req, res, host) {
    if (req.headers.origin !== `http://${host}`) {
        puente.anotar('remoto.portazo', { origen: req.headers.origin || null, ruta: '/subir' });
        contestar(res, 403, 'no');
        req.resume();
        return;
    }
    const abierta = puente.carpetaAbierta();
    const largo = Number(req.headers['content-length']);
    let problema = null;
    if (!abierta) problema = [409, 'No hay ninguna carpeta abierta en la Mac.'];
    else if (!Number.isInteger(largo) || largo <= 0) problema = [411, 'La foto llegó sin tamaño.'];
    else if (largo > adjuntos.TOPE_BYTES) problema = [413, `Pesa ${adjuntos.enMB(largo)} y por la red no pueden subir más de ${adjuntos.enMB(adjuntos.TOPE_BYTES)}.`];
    if (problema) {
        contestarJson(res, problema[0], { ok: false, error: problema[1] });
        req.resume();
        return;
    }

    const nombre = path.basename(new URL(req.url, 'http://x').searchParams.get('nombre') || 'foto');
    const dir = puente.carpetaSubidas();
    let destino;
    try {
        fs.mkdirSync(dir, { recursive: true });
        subidas.limpiar(dir);
        destino = subidas.destino(dir, nombre);
        if (!confinar.dentroDe(dir, destino)) throw new Error('cae afuera de las subidas');
    } catch (err) {
        contestarJson(res, 500, { ok: false, error: `No se pudo guardar la foto: ${err.message}` });
        req.resume();
        return;
    }

    const parte = `${destino}.parte`;
    const salida = fs.createWriteStream(parte, { flags: 'wx' });
    let llegados = 0;
    let terminado = false;
    const fallar = (estado, error) => {
        if (terminado) return;
        terminado = true;
        req.unpipe(salida);
        salida.destroy();
        fs.rm(parte, { force: true }, () => {});
        if (!res.headersSent) contestarJson(res, estado, { ok: false, error });
        req.resume();
    };
    req.on('data', trozo => {
        llegados += trozo.length;
        if (llegados > largo) fallar(413, 'Llegó más de lo que dijo que pesaba.');
    });
    req.on('aborted', () => fallar(400, 'Se cortó la subida.'));
    salida.on('error', err => fallar(500, `No se pudo guardar la foto: ${err.message}`));
    salida.on('finish', () => {
        if (terminado) return;
        if (llegados !== largo) {
            fallar(400, 'La foto llegó a medias.');
            return;
        }
        terminado = true;
        try {
            fs.renameSync(parte, destino);
        } catch (err) {
            fs.rm(parte, { force: true }, () => {});
            contestarJson(res, 500, { ok: false, error: `No se pudo guardar la foto: ${err.message}` });
            return;
        }
        puente.anotar('remoto.subida', { bytes: llegados });
        contestarJson(res, 200, { ok: true, ruta: destino, nombre });
    });
    req.pipe(salida);
}

function alPedido(req, res) {
    if (!hostValido(req.headers.host)) {
        contestar(res, 421, 'host desconocido');
        return;
    }
    const { pathname, searchParams } = new URL(req.url, 'http://x');
    if (req.method === 'POST' && pathname === '/subir') {
        recibirSubida(req, res, req.headers.host);
        return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        contestar(res, 405, 'solo GET');
        return;
    }
    if (pathname.startsWith('/media/')) servirMedio(req, res, pathname.slice('/media/'.length));
    else if (pathname === '/red/muestra') servirMuestra(req, res, searchParams.get('bytes'));
    else if (pathname === '/' || pathname === '/index.html') servirPagina(req, res, req.headers.host);
    else if (pathname === '/js/canales.js') servirArchivo(req, res, path.join(RAIZ, 'engine', 'canales.js'));
    else servirEstatico(req, res, pathname);
}

/**
 * El pedido de WebSocket, que tiene que venir de una página servida por acá.
 *
 * Un WebSocket no respeta la política del mismo origen: cualquier página
 * abierta en el iPad podría conectarse a `ws://100.x:4810/rv` y empezar a
 * escribir comentarios. El navegador manda siempre el `Origin` de la página que
 * abre el socket, y sin el de esta no se abre.
 */
function alUpgrade(req, socket, cabeza) {
    const host = req.headers.host;
    const { pathname } = new URL(req.url, 'http://x');
    if (!hostValido(host) || pathname !== '/rv' || req.headers.origin !== `http://${host}`) {
        puente.anotar('remoto.portazo', { origen: req.headers.origin || null, ruta: pathname });
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
    }
    const conexion = ws.abrir(req, socket, cabeza);
    if (conexion) abrirSesion(conexion, socket.remoteAddress);
}

// ─── Prender y apagar ─────────────────────────────────────────────────

function escucharEn(servidor, direccion, puerto) {
    return new Promise((resolve, reject) => {
        const fallo = err => {
            servidor.off('listening', listo);
            reject(err);
        };
        const listo = () => {
            servidor.off('error', fallo);
            resolve();
        };
        servidor.once('error', fallo);
        servidor.once('listening', listo);
        servidor.listen(puerto, direccion);
    });
}

/**
 * Prende el servidor en la dirección del tailnet.
 *
 * @returns {Promise<{ok: true, url: string} | {ok: false, error: string}>}
 */
async function encender() {
    if (prendido) return { ok: true, url: prendido.url };
    const donde = puente.buscarDireccion();
    // Ni la dirección comodín ni una vacía, que para `listen` es lo mismo: si
    // algún día `buscarDireccion` devuelve eso por error, esto no escucha.
    if (!donde.ok || !donde.direccion || ['0.0.0.0', '::', '::0'].includes(donde.direccion)) {
        ultimoError = donde.error || 'No hay una dirección del tailnet donde escuchar.';
        avisarCambio();
        return { ok: false, error: ultimoError };
    }

    const servidor = http.createServer(alPedido);
    servidor.on('upgrade', alUpgrade);
    const sockets = new Set();
    servidor.on('connection', s => {
        sockets.add(s);
        s.on('close', () => sockets.delete(s));
    });

    let puerto = null;
    let error = null;
    for (const p of puente.puertos()) {
        try {
            await escucharEn(servidor, donde.direccion, p);
            puerto = servidor.address().port;
            break;
        } catch (err) {
            error = err;
            if (err.code !== 'EADDRINUSE') break;
        }
    }
    if (puerto == null) {
        ultimoError = `No se pudo escuchar en ${donde.direccion}: ${error ? error.message : 'sin puertos libres'}.`;
        avisarCambio();
        return { ok: false, error: ultimoError };
    }

    const url = `http://${donde.direccion}:${puerto}/`;
    const latido = setInterval(() => {
        const ahora = Date.now();
        for (const s of sesiones) {
            // Un iPad que se durmió no cierra nada: el socket queda abierto del
            // lado de acá y la cuenta de dispositivos mentiría hasta que el
            // sistema se canse. Sin noticias en medio minuto, se lo da por ido.
            if (ahora - s.oido > SORDO_MS) s.conexion.cerrar(1001);
            else escribir(s, { tipo: 'latido' });
        }
    }, LATIDO_MS);
    latido.unref();

    prendido = { servidor, sockets, latido, direccion: donde.direccion, puerto, url, qr: qr.svg(url) };
    ultimoError = null;
    puente.anotar('remoto.enciende', { direccion: donde.direccion, interfaz: donde.interfaz, puerto });
    avisarCambio();
    return { ok: true, url };
}

function apagar() {
    // Antes del `return`: al salir puede estar reintentando sin haber prendido
    // nunca, y una vuelta más en pleno cierre abriría el puerto otra vez.
    dejarDeReintentar();
    if (!prendido) return;
    const { servidor, sockets, latido } = prendido;
    prendido = null;
    clearInterval(latido);
    for (const s of [...sesiones]) s.conexion.cerrar(1001);
    servidor.close();
    // `close` espera a que terminen las conexiones abiertas, y un video a
    // medio servir o un keep-alive de Safari pueden tardar minutos.
    for (const s of sockets) s.destroy();
    puente.anotar('remoto.apaga', {});
    avisarCambio();
}

/** Lo que el interruptor de la barra necesita para pintarse. */
function estado() {
    return {
        disponible: true,
        encendido: Boolean(prendido),
        url: prendido ? prendido.url : null,
        qr: prendido ? prendido.qr : null,
        dispositivos: sesiones.size,
        error: prendido ? null : ultimoError
    };
}

function avisarCambio() {
    const ahora = estado();
    puente.mandar('remoto-cambia', ahora);
    puente.alCambiar(ahora);
}

function dejarDeReintentar() {
    if (!reintento) return;
    clearInterval(reintento);
    reintento = null;
}

/**
 * El editor lo prende, desde la ventana o desde la barra de menú.
 *
 * Se recuerda solo si prendió: el que lo intentó sin Tailscale vio el error y
 * el interruptor apagado, y que mañana se prenda solo sería contradecir lo que
 * vio.
 */
async function pedirEncendido() {
    const r = await encender();
    if (r.ok) {
        dejarDeReintentar();
        puente.recordar(true);
    }
    return r;
}

/** El editor lo apaga: se apaga y se olvida. */
function pedirApagado() {
    apagar();
    puente.recordar(false);
}

/**
 * Al arrancar: lo prende si el editor lo había dejado prendido.
 *
 * Si no puede no se olvida —el editor no lo apagó— y vuelve a probar solo
 * (ver `REINTENTO_MS`).
 */
async function restaurar() {
    if (prendido || reintento || !puente.recordado()) return;
    const r = await encender();
    if (r.ok || reintento) return;
    puente.anotar('remoto.reintenta', { error: r.error });
    reintento = setInterval(async () => {
        if (prendido) {
            dejarDeReintentar();
            return;
        }
        if ((await encender()).ok) dejarDeReintentar();
    }, puente.reintentarCada);
    reintento.unref();
}

/** Engancha el servidor al resto del proceso principal, sin canales. Las pruebas entran por acá. */
function conectar(dependencias) {
    puente = { ...puente, ...dependencias };
    vistas = null;
}

function registrar(dependencias) {
    conectar(dependencias);
    puente.handle('remoto-estado', () => estado());
    puente.handle('remoto-encender', async () => {
        await pedirEncendido();
        return estado();
    });
    puente.handle('remoto-apagar', () => {
        pedirApagado();
        return estado();
    });
}

module.exports = {
    registrar,
    conectar,
    encender,
    apagar,
    pedirEncendido,
    pedirApagado,
    restaurar,
    estado,
    repartir,
    urlDeMedio,
    htmlRemoto,
    politicaRemota,
    POLITICA_LOCAL,
    empacar,
    desempacar
};
