'use strict';
/**
 * Lo que la red no puede hacer: salirse de la carpeta abierta, leer la clave de
 * API, escribir los ajustes de la Mac. Y lo que la Mac sigue pudiendo, que es
 * todo.
 *
 * Es lo que no se puede confiar a la vista —un botón que no aparece en el iPad
 * no prueba que el canal esté cerrado—, así que el servidor se prende de
 * verdad, con los handlers de verdad de `main/ajustes.js` y `main/comentarios.js`
 * cargados contra un Electron de mentira, y se le habla por WebSocket como lo
 * haría Safari. Lo que se escribe cae en `tests/tmp/`; los ajustes del editor
 * no se tocan: `leer` y `parchear` del motor se cambian por unos de mentira
 * mientras dura el grupo.
 */

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const Module = require('module');
const path = require('path');

const ajustesLib = require('../engine/ajustes');
const canales = require('../engine/canales');
const confinar = require('../engine/confinar');
const subidas = require('../engine/subidas');
const ws = require('../engine/websocket');
const servidor = require('../main/servidor');
const temporal = require('./lib/temporal');

const ESPERA_MS = 3000;
const CLAVE = 'sk-de-prueba-que-no-sale-0123456789';
const TOKEN_ADOBE = 'eyJ-token-de-adobe-de-prueba-que-tampoco-sale';

function conTiempo(promesa, que) {
    let reloj;
    return Promise.race([
        promesa,
        new Promise((resolve, reject) => { reloj = setTimeout(() => reject(new Error(`no llegó a tiempo: ${que}`)), ESPERA_MS); })
    ]).finally(() => clearTimeout(reloj));
}

/**
 * Carga un módulo de `main/` con un Electron de mentira. Vuelve con sus
 * handlers y con el `handle` que hay que pasarle a su `registrar`, que es
 * por donde los anota.
 */
function cargarHandlers(relativa) {
    const handlers = new Map();
    const handle = (canal, fn) => handlers.set(canal, fn);
    const falso = { dialog: {}, shell: {}, clipboard: {} };
    const archivo = require.resolve(relativa);
    const cargar = Module._load;
    Module._load = function (pedido, ...resto) {
        return pedido === 'electron' ? falso : cargar.call(this, pedido, ...resto);
    };
    delete require.cache[archivo];
    let modulo;
    try {
        modulo = require(archivo);
    } finally {
        Module._load = cargar;
    }
    delete require.cache[archivo];
    return { modulo, handlers, handle };
}

/** Todas las rutas de un objeto, hasta las hojas. */
function hojas(valor, prefijo = []) {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return [prefijo];
    return Object.entries(valor).flatMap(([k, v]) => hojas(v, [...prefijo, k]));
}

/** La regla de `POR_LA_RED` que manda sobre una hoja, o `undefined`. */
function reglaDe(camino) {
    let nodo = ajustesLib.POR_LA_RED;
    for (const parte of camino) {
        if (typeof nodo === 'string') return nodo;
        if (!nodo || !(parte in nodo)) return undefined;
        nodo = nodo[parte];
    }
    return typeof nodo === 'string' ? nodo : undefined;
}

module.exports = async function (t) {
    // ─── El cerco, sin red ────────────────────────────────────────────

    t.grupo('Por la red, seguridad: el cerco de las rutas');

    const base = temporal.carpeta('cerco');
    const raiz = path.join(base, 'Curso');
    const afuera = path.join(base, 'Escritorio');
    fs.mkdirSync(raiz, { recursive: true });
    const videoAdentro = temporal.archivo(raiz, 'Clase 01 v1.mp4', 'abcdefghij');
    const fotoAfuera = temporal.archivo(afuera, 'secreta.png', 'png de afuera');
    fs.symlinkSync(afuera, path.join(raiz, 'atajo'));
    fs.symlinkSync(fotoAfuera, path.join(raiz, 'foto.png'));
    fs.symlinkSync(path.join(afuera, 'todavia-no.png'), path.join(raiz, 'roto.png'));
    fs.mkdirSync(`${raiz}-viejo`, { recursive: true });

    t.test('lo de adentro pasa, aunque todavía no exista', () => {
        t.ok(confinar.dentroDe(raiz, videoAdentro));
        t.ok(confinar.dentroDe(raiz, path.join(raiz, 'Clase 01 v1', 'comentarios.json')), 'la carpeta de una versión sin comentarios');
        t.ok(confinar.dentroDe(raiz, raiz), 'la carpeta misma');
    });

    t.test('lo de afuera no pasa', () => {
        t.ok(!confinar.dentroDe(raiz, fotoAfuera));
        t.ok(!confinar.dentroDe(raiz, '/etc/hosts'));
        t.ok(!confinar.dentroDe(raiz, `${raiz}-viejo/x.mp4`), 'una hermana que empieza igual');
    });

    t.test('`..` no sirve para salirse, ni para quedarse', () => {
        t.ok(!confinar.dentroDe(raiz, `${raiz}/../Escritorio/secreta.png`));
        t.ok(!confinar.dentroDe(raiz, `${raiz}/atajo/../../Escritorio/secreta.png`), 'ni después de un enlace');
        t.ok(!confinar.dentroDe(raiz, `${raiz}/sub/../Clase 01 v1.mp4`), 'aunque vuelva adentro: un `..` no lo manda nadie honesto');
    });

    t.test('un enlace simbólico adentro que apunta afuera no sirve para salirse', () => {
        t.ok(!confinar.dentroDe(raiz, path.join(raiz, 'atajo', 'secreta.png')), 'una carpeta enlazada');
        t.ok(!confinar.dentroDe(raiz, path.join(raiz, 'foto.png')), 'un archivo enlazado');
        t.ok(!confinar.dentroDe(raiz, path.join(raiz, 'atajo', 'nueva', 'x.png')), 'lo que todavía no existe detrás de un enlace');
        t.ok(!confinar.dentroDe(raiz, path.join(raiz, 'roto.png')), 'un enlace roto: escribirle crea el archivo afuera');
    });

    t.test('lo que no es una ruta absoluta no pasa', () => {
        for (const malo of ['', 'Clase 01 v1.mp4', './x', `${raiz}/x\0.png`, null, 42, ['/a'], { ruta: videoAdentro }]) {
            t.ok(!confinar.dentroDe(raiz, malo), `rechaza ${JSON.stringify(malo)}`);
        }
    });

    t.test('las rutas se buscan donde la entrada las declara', () => {
        const adjuntar = canales.porNombre('comentarioAdjuntar');
        const carga = canales.carga(adjuntar, [videoAdentro, 'c01', [{ origen: fotoAfuera }, { bytes: 'x', origen: null }]]);
        t.deep(canales.rutasDe(adjuntar, carga).map(r => [r.donde, r.valor]), [
            ['ruta', videoAdentro],
            ['entradas.*.origen', fotoAfuera],
            ['entradas.*.origen', null]
        ]);
        const revisar = c => confinar.revisar(canales.rutasDe(adjuntar, c), { raiz });
        t.ok(revisar(carga), 'un origen de afuera alcanza para rechazar el pedido entero');
        t.eq(revisar(canales.carga(adjuntar, [videoAdentro, 'c01', [{ bytes: 'x', origen: null }]])), null, 'en bytes no nombra nada');
        t.ok(revisar(canales.carga(adjuntar, [videoAdentro, 'c01', { 0: { origen: fotoAfuera } }])), 'lo que no es una lista no se saltea');
        t.ok(revisar(canales.carga(adjuntar, [videoAdentro, 'c01', [{ origen: { $ruta: fotoAfuera } }]])), 'ni lo que no es una cadena');
    });

    t.test('sin carpeta abierta no pasa nada que nombre una ruta', () => {
        const leer = canales.porNombre('comentariosLeer');
        t.tiene(confinar.revisar(canales.rutasDe(leer, videoAdentro), { raiz: null }), 'carpeta abierta');
    });

    t.test('por la red se abre solo una reciente; elegir y olvidar son de la Mac', () => {
        // El diálogo es de la Mac, y olvidar una reciente es escribirle un
        // ajuste. Abrir trae una ruta, y esa ruta es una de las recientes.
        for (const nombre of ['olvidarCarpeta', 'elegirCarpeta']) {
            t.eq(canales.porNombre(nombre).remoto, false, `«${nombre}» es de la Mac`);
        }
        t.deep(canales.porNombre('abrirCarpeta').rutas, { '.': canales.RECIENTE }, 'abrir, solo una reciente');
        for (const nombre of ['carpetaAbierta', 'releerCarpeta', 'carpetasRecientes']) {
            const e = canales.porNombre(nombre);
            t.ok(e.remoto, `«${nombre}» viaja`);
            t.eq(e.args, undefined, `«${nombre}» no lleva argumentos`);
            t.deep(e.rutas, {}, `«${nombre}» no trae rutas`);
        }
        t.eq(canales.porNombre('alCambiarCarpeta').alcance, canales.LOS_DEMAS, 'el cambio de carpeta les llega a los que no lo hicieron');
    });

    t.test('una reciente pasa solo con la Mac vacía, y solo si es reciente de verdad', () => {
        const abrir = canales.porNombre('abrirCarpeta');
        const revisar = (valor, raizAbierta = null) => confinar.revisar(canales.rutasDe(abrir, valor), {
            raiz: raizAbierta,
            recientes: () => [raiz]
        });
        t.eq(revisar(raiz), null, 'la reciente, con la Mac vacía');
        t.eq(revisar(`${raiz}/`), null, 'escrita con la barra del final es la misma');
        t.tiene(revisar(base), 'recientes', 'la de arriba no');
        t.tiene(revisar(afuera), 'recientes', 'una hermana no');
        t.tiene(revisar(path.join(raiz, 'atajo')), 'recientes', 'un enlace adentro de la reciente, que apunta afuera, no');
        t.tiene(revisar(`${raiz}/../Curso`), 'recientes', 'con `..` no, aunque vuelva a la misma');
        t.tiene(revisar('Curso'), 'recientes', 'una relativa no');
        t.tiene(revisar(raiz, raiz), 'ya tiene una carpeta abierta', 'con una abierta, ni la misma');
        t.tiene(revisar(raiz, afuera), 'ya tiene una carpeta abierta', 'ni otra');
    });

    // ─── Los ajustes, sin red ─────────────────────────────────────────

    t.grupo('Por la red, seguridad: qué sale de los ajustes');

    const CREDENCIAL = /key|token|secret|password|clave|credencial/i;

    t.test('cada clave de los ajustes dice si sale por la red', () => {
        // Una clave nueva que nadie anotó no sale, que es lo seguro; esto hace
        // que tampoco pase en silencio.
        for (const camino of hojas(ajustesLib.DEFAULTS)) {
            t.ok(reglaDe(camino), `«${camino.join('.')}» está en POR_LA_RED`);
        }
        const recorrer = (tabla, fabrica, camino) => {
            for (const [k, regla] of Object.entries(tabla)) {
                t.ok(fabrica && k in fabrica, `POR_LA_RED nombra «${[...camino, k].join('.')}», que no existe`);
                if (regla && typeof regla === 'object') recorrer(regla, fabrica[k], [...camino, k]);
            }
        };
        recorrer(ajustesLib.POR_LA_RED, ajustesLib.DEFAULTS, []);
    });

    t.test('lo que tiene nombre de credencial está marcado SECRETO', () => {
        let vistas = 0;
        for (const camino of hojas(ajustesLib.DEFAULTS)) {
            if (!CREDENCIAL.test(camino[camino.length - 1])) continue;
            vistas++;
            const nodo = camino.reduce((n, k) => (n && typeof n === 'object' ? n[k] : n), ajustesLib.POR_LA_RED);
            t.eq(nodo, ajustesLib.SECRETO, `«${camino.join('.')}» es SECRETO, clave por clave`);
        }
        t.ok(vistas >= 1, 'la clave de OpenAI está entre las que se miran');
    });

    t.test('a la red sale solo lo que dice SALE, con cada hoja marcada', () => {
        // Cada hoja del documento lleva su propio nombre como valor: lo que
        // aparezca en la salida es exactamente lo que salió.
        const marcado = structuredClone(ajustesLib.DEFAULTS);
        const caminos = hojas(marcado);
        for (const camino of caminos) {
            let nodo = marcado;
            for (const k of camino.slice(0, -1)) nodo = nodo[k];
            nodo[camino[camino.length - 1]] = `«${camino.join('.')}»`;
        }
        const texto = JSON.stringify(ajustesLib.paraLaRed(marcado));
        for (const camino of caminos) {
            const sale = reglaDe(camino) === ajustesLib.SALE;
            const esta = texto.includes(`«${camino.join('.')}»`);
            t.eq(esta, sale, `«${camino.join('.')}» ${sale ? 'sale' : 'no sale'}`);
        }
    });

    t.test('la clave de API no viaja, y lo que la ventana necesita sí', () => {
        const mac = ajustesLib.sanear({
            llm: { proveedor: 'openai', openai: { url: 'https://api.example.com/v1', apiKey: CLAVE, modelo: 'gpt' } },
            dictado: { microfono: 'Scarlett 2i2', idioma: 'en' },
            visor: { fondo: 'rojo' },
            paneles: { clases: false },
            carpetasRecientes: ['/Users/editor/Cursos/A']
        });
        const red = ajustesLib.paraLaRed(mac);
        const texto = JSON.stringify(red);
        t.noTiene(texto, CLAVE);
        t.noTiene(texto, 'api.example.com', 'ni a dónde se habla');
        t.eq(red.llm, undefined, 'el grupo entero se queda');
        t.eq(red.carpetasRecientes, undefined);
        t.eq(red.visor.fondo, 'rojo');
        t.eq(red.paneles.clases, false);
        t.deep(red.atajos, mac.atajos);
        t.deep(red.dictado, ajustesLib.DEFAULTS.dictado, 'el dictado con su forma y los valores de fábrica');
        t.deep(ajustesLib.secretos(mac), [CLAVE], 'y el servidor sabe qué buscar');
        t.deep(ajustesLib.secretos(ajustesLib.sanear({ llm: { openai: { apiKey: 'lm' } } })), [], 'una de dos letras no es credencial');
    });

    // ─── El servidor, con los handlers de verdad ──────────────────────

    t.grupo('Por la red, seguridad: el servidor');

    const enSubidas = path.join(base, 'subidas');
    const permitidas = new Set();
    let docDeLaMac = ajustesLib.sanear({ llm: { proveedor: 'openai', openai: { apiKey: CLAVE } }, carpetasRecientes: [raiz] });
    const avisosALaMac = [];
    const anotados = [];
    const pedidosFalsos = [];
    const otros = new Map();
    let handlers = null;
    let leerOriginal = null;
    let parchearOriginal = null;
    let parcheados = 0;
    let lecturasDeSecretos = 0;
    const fuenteDeSecretos = temporal.archivo(base, 'ajustes.json', '{}');
    const captura = temporal.archivo(raiz, 'captura.png', 'png de adentro');

    function mandar(canal, carga, e) {
        if (servidor.repartir(canal, carga, e)) avisosALaMac.push({ canal, carga });
    }
    function permitir(ruta, e) {
        const real = path.resolve(ruta);
        permitidas.add(real);
        return servidor.urlDeMedio(real, e);
    }

    let puerto = null;
    const host = () => `127.0.0.1:${puerto}`;

    function pedirHttp(ruta, { metodo = 'GET', cabeceras = {}, cuerpo = null } = {}) {
        return conTiempo(new Promise((resolve, reject) => {
            const req = http.request({ host: '127.0.0.1', port: puerto, path: ruta, method: metodo, headers: { Host: host(), ...cabeceras } }, res => {
                const trozos = [];
                res.on('data', d => trozos.push(d));
                res.on('end', () => {
                    const texto = Buffer.concat(trozos).toString();
                    let json = null;
                    try { json = JSON.parse(texto); } catch (e) { /* no era JSON */ }
                    resolve({ status: res.statusCode, texto, json });
                    req.destroy();
                });
            });
            req.on('error', reject);
            if (cuerpo) req.end(cuerpo);
            else req.flushHeaders();
        }), `${metodo} ${ruta}`);
    }

    function conectar() {
        return conTiempo(new Promise((resolve, reject) => {
            const req = http.request({
                host: '127.0.0.1',
                port: puerto,
                path: '/rv',
                headers: {
                    Host: host(),
                    Connection: 'Upgrade',
                    Upgrade: 'websocket',
                    'Sec-WebSocket-Version': '13',
                    'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
                    Origin: `http://${host()}`
                }
            });
            req.on('upgrade', (res, socket, cabeza) => {
                const conexion = new ws.Conexion(socket, { cliente: true });
                const crudos = [];
                const llegados = [];
                const esperando = [];
                conexion.on('mensaje', texto => {
                    crudos.push(texto);
                    const m = JSON.parse(texto);
                    llegados.push(m);
                    for (const e of [...esperando]) {
                        if (e.cumple(m)) {
                            esperando.splice(esperando.indexOf(e), 1);
                            e.resolve(m);
                        }
                    }
                });
                if (cabeza.length) conexion.recibir(cabeza);
                let id = 0;
                const esperar = (cumple, que) => {
                    const ya = llegados.find(cumple);
                    if (ya) return Promise.resolve(ya);
                    return conTiempo(new Promise(r => esperando.push({ cumple, resolve: r })), que);
                };
                resolve({
                    conexion,
                    crudos,
                    llegados,
                    esperar,
                    pedir(metodo, args) {
                        const mio = ++id;
                        conexion.enviar(JSON.stringify({ id: mio, metodo, args: servidor.empacar(args) }));
                        return esperar(m => m.id === mio, metodo);
                    }
                });
            });
            req.on('response', res => { res.resume(); reject(new Error(`rechazado: ${res.statusCode}`)); });
            req.on('error', reject);
            req.end();
        }), 'conectar el WebSocket');
    }

    let a = null;
    let b = null;

    t.test('se prende con los handlers de la Mac', async () => {
        leerOriginal = ajustesLib.leer;
        parchearOriginal = ajustesLib.parchear;
        ajustesLib.leer = () => structuredClone(docDeLaMac);
        ajustesLib.parchear = () => { parcheados++; return structuredClone(docDeLaMac); };

        const deAjustes = cargarHandlers('../main/ajustes');
        deAjustes.modulo.registrar({ handle: deAjustes.handle, anotar: () => {} });
        const deComentarios = cargarHandlers('../main/comentarios');
        deComentarios.modulo.registrar({ handle: deComentarios.handle, anotar: () => {}, mandar, permitir, contextoDe: rutaVideo => ({ rutaVideo }) });
        handlers = new Map([...deAjustes.handlers, ...deComentarios.handlers]);

        servidor.conectar({
            permitidas,
            atender: async (canal, evento, carga) => {
                if (otros.has(canal)) return otros.get(canal)(evento, carga);
                const fn = handlers.get(canal);
                if (fn) return fn(evento, carga);
                pedidosFalsos.push({ canal, carga });
                return { ok: true };
            },
            mandar,
            anotar: (evento, datos) => anotados.push({ evento, datos }),
            buscarDireccion: () => ({ ok: true, direccion: '127.0.0.1', interfaz: 'lo0' }),
            puertos: () => [0],
            carpetaAbierta: () => ({ raiz }),
            carpetaSubidas: () => enSubidas,
            secretos: () => {
                lecturasDeSecretos++;
                return [...ajustesLib.secretos(ajustesLib.leer()), TOKEN_ADOBE];
            },
            fuentesDeSecretos: () => [fuenteDeSecretos]
        });
        const r = await servidor.encender();
        t.eq(r.ok, true, r.error);
        puerto = Number(new URL(r.url).port);
        a = await conectar();
        b = await conectar();
        await a.esperar(m => m.tipo === 'hola', 'hola de A');
        await b.esperar(m => m.tipo === 'hola', 'hola de B');
    });

    t.test('un pedido remoto con una ruta de afuera no llega al handler', async () => {
        const antes = permitidas.size;
        const r = await a.pedir('adjuntoOjear', [fotoAfuera]);
        t.eq(r.ok, false);
        t.tiene(r.error, 'afuera de la carpeta abierta');
        t.eq(permitidas.size, antes, 'la lista blanca no creció');
        t.ok(anotados.some(x => x.evento === 'remoto.afuera'), 'y queda en el diario');
    });

    t.test('ni con `..`, ni con un enlace, ni en el origen de un adjunto', async () => {
        const c = await a.pedir('comentarioAgregar', [videoAdentro, { t: 1, texto: 'con adjunto' }]);
        t.eq(c.ok, true, c.error);
        const id = c.valor.nuevo;
        for (const origen of [fotoAfuera, `${raiz}/../Escritorio/secreta.png`, path.join(raiz, 'atajo', 'secreta.png'), path.join(raiz, 'foto.png')]) {
            const r = await a.pedir('comentarioAdjuntar', [videoAdentro, id, [{ nombre: 'x.png', origen }]]);
            t.eq(r.ok, false, `rechaza ${origen}`);
        }
        for (const ruta of [`${raiz}/../Escritorio/secreta.png`, path.join(raiz, 'atajo', 'secreta.png')]) {
            t.eq((await a.pedir('adjuntoOjear', [ruta])).ok, false, `rechaza ${ruta}`);
        }
        t.ok(!fs.existsSync(path.join(raiz, 'Clase 01 v1', 'adjuntos')), 'no se copió nada');
    });

    t.test('con una carpeta abierta, abrir desde la red se rechaza antes del handler, aunque sea la abierta', async () => {
        pedidosFalsos.length = 0;
        t.eq((await a.pedir('abrirCarpeta', [base])).ok, false);
        t.eq((await a.pedir('abrirCarpeta', [raiz])).ok, false, 'ni la que ya está abierta');
        t.eq((await a.pedir('olvidarCarpeta', [raiz])).ok, false, 'ni sacar una de las recientes de la Mac');
        t.deep(pedidosFalsos, [], 'ninguno llegó');
        t.eq((await a.pedir('releerCarpeta', [base])).ok, true, 'releer la de la Mac sí');
        t.deep(pedidosFalsos.map(p => [p.canal, p.carga]), [['releer-carpeta', undefined]], 'y no lleva la ruta que mandó el cliente');
    });

    t.test('lo que se contesta a un remoto lleva urls de la red, y a la Mac las del protocolo', async () => {
        const r = await a.pedir('adjuntoOjear', [captura]);
        t.eq(r.ok, true, r.error);
        t.eq(r.valor.url, `/media/${encodeURIComponent(captura)}`, 'el iPad, por HTTP');
        const local = await handlers.get('adjunto-ojear')({ remoto: false }, captura);
        t.eq(local.url, `reviewer://media/${encodeURIComponent(captura)}`, 'la Mac, por reviewer://');
    });

    t.test('lo que sale por la red de los ajustes no trae la clave', async () => {
        const r = await a.pedir('ajustesLeer', []);
        t.eq(r.ok, true, r.error);
        t.eq(r.valor.paneles.clases, true, 'trae lo que la ventana necesita');
        t.eq(r.valor.llm, undefined);
        t.ok(!a.crudos.some(x => x.includes(CLAVE)), 'en ningún mensaje que le llegó a A');
    });

    t.test('desde la red no se escriben los ajustes de la Mac', async () => {
        const r = await a.pedir('ajustesParchear', [{ llm: { openai: { url: 'http://malo.example.com' } } }]);
        t.eq(r.ok, false);
        t.eq(parcheados, 0, 'el motor no se enteró');
    });

    t.test('una respuesta que trae la clave no sale, venga del canal que venga', async () => {
        otros.set('general-leer', () => ajustesLib.leer());
        const r = await a.pedir('generalLeer', []);
        otros.delete('general-leer');
        t.eq(r.ok, false);
        t.tiene(r.error, 'credencial');
        t.ok(!a.crudos.some(x => x.includes(CLAVE)), 'no llegó en ningún mensaje');
        t.ok(anotados.some(x => x.evento === 'remoto.credencial-atajada'), 'y queda en el diario');
    });

    t.test('el token de Adobe tampoco sale', async () => {
        otros.set('general-leer', () => ({ texto: `pegado: ${TOKEN_ADOBE}` }));
        const r = await a.pedir('generalLeer', []);
        otros.delete('general-leer');
        t.eq(r.ok, false);
        t.ok(!a.crudos.some(x => x.includes(TOKEN_ADOBE)), 'no llegó en ningún mensaje');
    });

    t.test('las credenciales se leen una vez, y otra vez cuando cambia su archivo', async () => {
        // Leerlas en cada mensaje eran dos lecturas de disco por segundo
        // mientras se armaba un proxy.
        const antes = lecturasDeSecretos;
        for (let i = 0; i < 5; i++) await a.pedir('appInfo', []);
        t.eq(lecturasDeSecretos, antes, 'cinco mensajes sin volver a leerlas');
        fs.writeFileSync(fuenteDeSecretos, '{"cambio": true}');
        await a.pedir('appInfo', []);
        t.eq(lecturasDeSecretos, antes + 1, 'cambió el archivo: se leen de nuevo');
        await a.pedir('appInfo', []);
        t.eq(lecturasDeSecretos, antes + 1, 'y una sola vez');
    });

    t.test('un aviso que trae la clave tampoco sale', async () => {
        const antes = b.crudos.length;
        servidor.repartir('carpeta-novedades', { clases: [{ nombre: CLAVE }], movidas: 0, faltantes: 0 });
        servidor.repartir('carpeta-novedades', { clases: [], movidas: 1, faltantes: 0 });
        await b.esperar(m => m.nombre === 'alLlegarRenders' && m.carga.movidas === 1, 'el aviso limpio');
        t.ok(!b.crudos.slice(antes).some(x => x.includes(CLAVE)));
    });

    t.test('la ventana de la Mac sigue sin restricciones', async () => {
        const local = { remoto: false };
        const ojeada = await handlers.get('adjunto-ojear')(local, fotoAfuera);
        t.tiene(ojeada.url, 'reviewer://media/', 'mira una foto del Escritorio');
        t.ok(permitidas.has(fotoAfuera));
        const doc = await handlers.get('ajustes-leer')(local);
        t.eq(doc.llm.openai.apiKey, CLAVE, 'lee los ajustes enteros, con la clave');
        await handlers.get('ajustes-parchear')(local, { visor: { fondo: 'gris' } });
        t.eq(parcheados, 1, 'y los escribe');
        const datos = await handlers.get('comentarios-leer')(local, videoAdentro);
        const id = datos.comentarios[0].id;
        const r = await handlers.get('comentario-adjuntar')(local, { ruta: videoAdentro, id, entradas: [{ nombre: 'secreta.png', origen: fotoAfuera }] });
        t.eq(r.puestos.length, 1, 'adjunta un archivo de afuera de la carpeta');
    });

    t.test('lo que habilitó la Mac afuera de la carpeta no sale por HTTP', async () => {
        t.ok(permitidas.has(fotoAfuera), 'habilitada para la Mac');
        t.eq((await pedirHttp(`/media/${encodeURIComponent(fotoAfuera)}`)).status, 403);
        permitidas.add(videoAdentro);
        t.eq((await pedirHttp(`/media/${encodeURIComponent(videoAdentro)}`)).status, 200, 'lo de adentro sí');
    });

    const avisosDe = cliente => cliente.llegados.filter(m => m.nombre === 'alCambiarComentarios');
    /** Espera hasta que el cliente tenga más avisos de comentarios que `cuantos`. */
    const esperarAviso = (cliente, cuantos, que) => cliente.esperar(() => avisosDe(cliente).length > cuantos, que);

    t.test('un comentario de un remoto le llega a los demás y no a él', async () => {
        avisosALaMac.length = 0;
        const deA = avisosDe(a).length;
        const deB = avisosDe(b).length;
        const r = await b.pedir('comentarioAgregar', [videoAdentro, { t: 2, texto: 'desde el iPad' }]);
        t.eq(r.ok, true, r.error);
        await esperarAviso(a, deA, 'el aviso en A');
        const aviso = avisosDe(a)[deA];
        t.eq(aviso.carga.ruta, videoAdentro);
        t.eq(aviso.carga.comentarios, r.valor.comentarios.length, 'con cuántos hay ahora');
        // El aviso sale mientras el handler trabaja, antes que la respuesta y
        // por el mismo socket: si le hubiera tocado a B, ya estaría.
        t.eq(avisosDe(b).length, deB, 'B, que lo hizo, no');
        t.ok(avisosALaMac.some(x => x.canal === 'comentarios-cambian'), 'la Mac sí');
        t.eq(avisosDe(a).length, deA + 1, 'A una sola vez');
    });

    t.test('uno de la Mac les llega a los remotos y no a la Mac', async () => {
        avisosALaMac.length = 0;
        const deA = avisosDe(a).length;
        const deB = avisosDe(b).length;
        await handlers.get('comentario-agregar')({ remoto: false }, { ruta: videoAdentro, comentario: { t: 3, texto: 'desde la Mac' } });
        await esperarAviso(a, deA, 'en A');
        await esperarAviso(b, deB, 'en B');
        t.deep(avisosALaMac, [], 'la Mac no se lo avisa a sí misma');
    });

    t.test('una foto sube sin un Origin propio: no', async () => {
        const r = await pedirHttp('/subir?nombre=x.jpg', { metodo: 'POST', cabeceras: { Origin: 'http://malo.example.com', 'Content-Length': 3 }, cuerpo: 'abc' });
        t.eq(r.status, 403);
        t.ok(!fs.existsSync(enSubidas) || fs.readdirSync(enSubidas).length === 0, 'no se guardó nada');
    });

    t.test('una foto más grande que el tope no sube', async () => {
        const r = await pedirHttp('/subir?nombre=x.jpg', { metodo: 'POST', cabeceras: { Origin: `http://${host()}`, 'Content-Length': 64 * 1024 * 1024 + 1 } });
        t.eq(r.status, 413);
        t.tiene(r.json.error, '64 MB');
    });

    t.test('una foto sube, y el camino de adjuntar la entiende', async () => {
        const r = await pedirHttp(`/subir?nombre=${encodeURIComponent('IMG 0412.JPG')}`, {
            metodo: 'POST',
            cabeceras: { Origin: `http://${host()}`, 'Content-Type': 'application/octet-stream', 'Content-Length': 9 },
            cuerpo: 'jpg bytes'
        });
        t.eq(r.status, 200, r.texto);
        t.eq(r.json.nombre, 'IMG 0412.JPG');
        t.ok(confinar.dentroDe(enSubidas, r.json.ruta), 'quedó en las subidas');
        t.ok(!confinar.dentroDe(raiz, r.json.ruta), 'y no en la carpeta del editor, que no tiene comentario todavía');
        t.eq(fs.readFileSync(r.json.ruta, 'utf8'), 'jpg bytes');

        const datos = await a.pedir('comentariosLeer', [videoAdentro]);
        const id = datos.valor.comentarios[0].id;
        const colgado = await a.pedir('comentarioAdjuntar', [videoAdentro, id, [{ nombre: r.json.nombre, origen: r.json.ruta }]]);
        t.eq(colgado.ok, true, colgado.error);
        t.eq(colgado.valor.puestos.length, 1, 'colgada del comentario');
        const puesta = path.join(raiz, 'Clase 01 v1', colgado.valor.puestos[0].archivo);
        t.eq(fs.readFileSync(puesta, 'utf8'), 'jpg bytes', 'copiada a la carpeta de la versión');
    });

    t.test('las subidas viejas se tiran solas', () => {
        const vieja = path.join(enSubidas, 'vieja.jpg');
        fs.writeFileSync(vieja, 'x');
        const hace = (Date.now() - subidas.VIDA_MS - 1000) / 1000;
        fs.utimesSync(vieja, hace, hace);
        t.eq(subidas.limpiar(enSubidas), 1);
        t.ok(!fs.existsSync(vieja));
        t.ok(fs.readdirSync(enSubidas).length > 0, 'la de recién se queda');
    });

    t.test('se apaga y los ajustes del motor vuelven a ser los de verdad', async () => {
        const cerrada = new Promise(r => a.conexion.once('cerrada', r));
        servidor.apagar();
        await conTiempo(cerrada, 'que se corte A');
        ajustesLib.leer = leerOriginal;
        ajustesLib.parchear = parchearOriginal;
        t.eq(servidor.estado().encendido, false);
    });

    // ─── Abrir desde la red, con la Mac vacía ─────────────────────────

    t.grupo('Por la red, seguridad: abrir una carpeta cuando la Mac no tiene ninguna');

    // Con los handlers de verdad de `main/carpeta.js`, que son los que deciden
    // quién gana. Cada prueba arranca con una Mac recién abierta —el módulo
    // cargado de nuevo, sin carpeta— y el escaneo de verdad, salvo en las de
    // la carrera, donde se lo frena para elegir en qué orden termina.
    const versionesLib = require('../engine/versiones');
    const escanearOriginal = versionesLib.escanear;
    const recordarOriginal = ajustesLib.recordarCarpeta;
    const cursos = temporal.carpeta('abrir-desde-la-red');
    const cursoA = path.join(cursos, 'Curso A');
    const cursoB = path.join(cursos, 'Curso B');
    const sinVideos = path.join(cursos, 'Sin videos');
    const otro = path.join(cursos, 'Otro');
    const videoA = temporal.archivo(cursoA, 'Clase 01 v1.mp4');
    temporal.archivo(cursoB, 'Clase 01 v1.mp4');
    temporal.archivo(otro, 'Clase 01 v1.mp4');
    fs.mkdirSync(sinVideos, { recursive: true });
    const docConRecientes = ajustesLib.sanear({ carpetasRecientes: [cursoA, cursoB, sinVideos] });

    let mac = null;
    let recordadas = [];
    let olvidos = 0;
    let c = null;
    let d = null;
    /** Los escaneos frenados, en el orden en que empezaron. */
    let frenados = null;

    /** La Mac recién abierta: `main/carpeta.js` sin ninguna carpeta. */
    function macVacia() {
        const cargado = cargarHandlers('../main/carpeta');
        cargado.modulo.registrar({
            handle: cargado.handle,
            ventanaPrincipal: () => null,
            mandar,
            anotar: () => {},
            permitir,
            olvidarPermitidas: () => { olvidos++; permitidas.clear(); },
            alAbrirCarpeta: () => {},
            audioOcupado: () => false
        });
        mac = cargado;
        avisosALaMac.length = 0;
    }

    /** Un escaneo que no termina hasta que se lo suelta. */
    function frenarEscaneos() {
        frenados = [];
        versionesLib.escanear = raiz => new Promise(resolve => {
            frenados.push({ raiz, soltar: () => resolve(escanearOriginal(raiz)) });
        });
    }

    async function hastaQueFrene(cuantos) {
        const inicio = Date.now();
        while (frenados.length < cuantos && Date.now() - inicio < ESPERA_MS) await new Promise(r => setTimeout(r, 5));
        t.eq(frenados.length, cuantos, `${cuantos} escaneos empezados`);
    }

    /**
     * Lo que contesta abrir, lo rechace el cerco —antes del handler— o el
     * handler mismo, que contesta su `{ ok: false }` adentro de un pedido que
     * salió bien.
     */
    const abrir = async (cliente, ruta) => {
        const r = await cliente.pedir('abrirCarpeta', [ruta]);
        return r.ok ? r.valor : { ok: false, error: r.error };
    };
    const cambiosDe = cliente => cliente.llegados.filter(m => m.nombre === 'alCambiarCarpeta');
    const laAbierta = () => {
        const abierta = mac.modulo.carpetaAbierta();
        return abierta ? abierta.raiz : null;
    };

    t.test('se prende con la carpeta de la Mac de verdad', async () => {
        ajustesLib.leer = () => structuredClone(docConRecientes);
        ajustesLib.recordarCarpeta = ruta => { recordadas.push(ruta); return structuredClone(docConRecientes); };
        macVacia();
        servidor.conectar({
            atender: async (canal, evento, carga) => {
                const fn = mac.handlers.get(canal);
                if (!fn) throw new Error(`la prueba no atiende «${canal}»`);
                return fn(evento, carga);
            },
            carpetaAbierta: () => mac.modulo.carpetaAbierta(),
            recientes: () => ajustesLib.leer().carpetasRecientes
        });
        const r = await servidor.encender();
        t.eq(r.ok, true, r.error);
        puerto = Number(new URL(r.url).port);
        c = await conectar();
        d = await conectar();
    });

    t.test('con la Mac vacía, un remoto ve las recientes', async () => {
        const r = await c.pedir('carpetasRecientes', []);
        t.eq(r.ok, true, r.error);
        t.deep(r.valor.map(x => x.ruta), [cursoA, cursoB, sinVideos]);
        t.ok(r.valor.every(x => x.existe), 'con si existen');
    });

    t.test('una ruta que no es reciente se rechaza, y la Mac sigue vacía', async () => {
        for (const ruta of [otro, cursos, path.join(cursoA, 'Clase 01 v1'), `${cursoA}/../Otro`, `${cursoA}/../Curso A`, '/etc']) {
            const r = await abrir(c, ruta);
            t.eq(r.ok, false, `rechaza ${ruta}`);
            t.tiene(r.error, 'recientes');
        }
        t.eq(laAbierta(), null);
        t.eq(olvidos, 0, 'y nadie le vació la lista blanca');
    });

    t.test('una reciente sin videos no queda abierta', async () => {
        const r = await abrir(c, sinVideos);
        t.eq(r.ok, false);
        t.tiene(r.error, 'no hay videos');
        t.eq(laAbierta(), null, 'la Mac no queda con una carpeta vacía que desde el iPad ya no se cambia');
    });

    t.test('un remoto abre una reciente con la Mac vacía, y la Mac queda con esa', async () => {
        const deD = cambiosDe(d).length;
        const r = await abrir(c, `${cursoA}/`);
        t.eq(r.ok, true, r.error);
        t.eq(r.raiz, cursoA, 'con la ruta como la escribió la Mac, no como llegó');
        t.eq(r.clases.length, 1);
        t.eq(laAbierta(), cursoA, 'la carpeta abierta es esa para todos');
        t.deep(avisosALaMac.filter(x => x.canal === 'carpeta-cambia').map(x => x.carga), [{ raiz: cursoA }], 'la ventana de la Mac se entera para seguirla');
        await d.esperar(() => cambiosDe(d).length > deD, 'el aviso en el otro remoto');
        t.eq(cambiosDe(c).length, 0, 'el que la abrió no lo recibe: ya entró');
        t.deep(recordadas, [], 'no se escribió ningún ajuste de la Mac desde la red');

        const siguiendo = await mac.handlers.get('releer-carpeta')({ remoto: false });
        t.eq(siguiendo.ok, true, siguiendo.error);
        t.eq(siguiendo.raiz, cursoA, 'la Mac entra a la misma');
    });

    t.test('con una carpeta abierta, un remoto no puede cambiarla ni cortarle el video a la Mac', async () => {
        const olvidosAntes = olvidos;
        permitir(videoA, { remoto: false });
        for (const ruta of [cursoB, cursoA]) {
            const r = await abrir(d, ruta);
            t.eq(r.ok, false, `rechaza ${ruta}`);
            t.tiene(r.error, 'ya tiene una carpeta abierta');
        }
        const recientes = await d.pedir('carpetasRecientes', []);
        t.deep(recientes.valor, [], 'las recientes salen vacías: no hay nada que elegir');
        // Por si el cerco no estuviera: el handler tampoco abre.
        const directo = await mac.handlers.get('abrir-carpeta')({ remoto: true, sesion: 99 }, cursoB);
        t.eq(directo.ok, false, 'el handler, solo, tampoco');
        t.eq(laAbierta(), cursoA);
        t.eq(olvidos, olvidosAntes, 'la lista blanca no se vació');
        t.ok(permitidas.has(videoA), 'el video de la Mac sigue servible');

        const deLaMac = await mac.handlers.get('abrir-carpeta')({ remoto: false }, cursoB);
        t.eq(deLaMac.ok, true, 'la Mac sí puede cambiarla');
        t.deep(recordadas, [cursoB], 'y la anota en sus recientes');
        await c.esperar(() => cambiosDe(c).some(m => m.carga.raiz === cursoB), 'los remotos la siguen');
    });

    t.test('dos remotos a la vez: gana el primero, y el otro se entera de cuál quedó', async () => {
        macVacia();
        frenarEscaneos();
        const deD = cambiosDe(d).length;
        const delPrimero = abrir(c, cursoA);
        await hastaQueFrene(1);
        const delSegundo = await abrir(d, cursoB);
        t.eq(delSegundo.ok, false, 'el segundo, mientras el primero lee, no');
        t.tiene(delSegundo.error, 'abriendo');
        t.deep((await d.pedir('carpetasRecientes', [])).valor, [], 'ni tiene qué elegir');
        t.eq(frenados.length, 1, 'el segundo no llegó a leer nada');

        frenados[0].soltar();
        const r = await delPrimero;
        t.eq(r.ok, true, r.error);
        t.eq(laAbierta(), cursoA);
        await d.esperar(() => cambiosDe(d).slice(deD).some(m => m.carga.raiz === cursoA), 'el segundo se entera');
    });

    t.test('la Mac abre mientras un remoto lee: gana la Mac, y nadie entra a la del remoto', async () => {
        macVacia();
        frenarEscaneos();
        const deC = cambiosDe(c).length;
        const delRemoto = abrir(c, cursoA);
        await hastaQueFrene(1);
        const deLaMac = mac.handlers.get('abrir-carpeta')({ remoto: false }, cursoB);
        await hastaQueFrene(2);
        t.eq((await abrir(d, cursoA)).ok, false, 'otro remoto, mientras tanto, no');

        // El del remoto termina primero: si lo adoptara, alguien entraría a
        // una carpeta que un instante después deja de ser la abierta.
        frenados[0].soltar();
        const r = await delRemoto;
        t.eq(r.ok, false, 'el remoto no entra');
        t.tiene(r.error, 'La Mac abrió otra');
        t.eq(laAbierta(), null, 'y no se adoptó nada');

        frenados[1].soltar();
        t.eq((await deLaMac).ok, true);
        t.eq(laAbierta(), cursoB);
        await c.esperar(() => cambiosDe(c).slice(deC).some(m => m.carga.raiz === cursoB), 'el remoto sigue la de la Mac');
        t.ok(!cambiosDe(c).slice(deC).some(m => m.carga.raiz === cursoA), 'y nunca se le avisó la suya');
    });

    t.test('se apaga y el motor vuelve a ser el de verdad', async () => {
        versionesLib.escanear = escanearOriginal;
        ajustesLib.leer = leerOriginal;
        ajustesLib.recordarCarpeta = recordarOriginal;
        const cerrada = new Promise(r => c.conexion.once('cerrada', r));
        servidor.apagar();
        await conTiempo(cerrada, 'que se corte C');
        t.eq(servidor.estado().encendido, false);
    });

    // ─── El navegador ─────────────────────────────────────────────────

    t.grupo('Por la red, seguridad: lo que resuelve el navegador');

    const { armar, delNavegador } = await import('../src/js/puente.js');
    const { fundir } = await import('../src/js/navegador.js');
    const seleccion = await import('../src/js/seleccion.js');

    function almacenDeMentira() {
        const datos = new Map();
        return { getItem: k => (datos.has(k) ? datos.get(k) : null), setItem: (k, v) => datos.set(k, String(v)), datos };
    }

    t.test('lo que pone el navegador es de la Mac para el servidor', () => {
        // Si alguno de estos fuera `remoto`, el servidor lo atendería además de
        // que el navegador lo hace: dos caminos para la misma cosa.
        const rv = delNavegador({ ajustesLeer: () => Promise.resolve({}) }, almacenDeMentira());
        for (const nombre of Object.keys(rv)) {
            const e = canales.porNombre(nombre);
            t.ok(e, `«${nombre}» existe`);
            if (nombre !== 'ajustesLeer') t.eq(e.remoto, false, `«${nombre}» no viaja`);
        }
    });

    t.test('parchear desde el iPad no sale a la red y lo recuerda el iPad', async () => {
        const viajes = [];
        const delPuente = armar(canales.SUPERFICIE, {
            pedir: nombre => {
                viajes.push(nombre);
                return Promise.resolve({ paneles: { clases: true, comentarios: true }, visor: { fondo: 'negro' } });
            },
            escuchar: () => {}
        });
        const almacen = almacenDeMentira();
        const rv = { ...delPuente, ...delNavegador(delPuente, almacen) };
        const leido = await rv.ajustesLeer();
        t.eq(leido.paneles.clases, true, 'arranca con la postura de la Mac');
        const despues = await rv.ajustesParchear({ paneles: { clases: false } });
        t.eq(despues.paneles.clases, false);
        t.eq(despues.paneles.comentarios, true, 'sin llevarse a la hermana');
        t.deep(viajes, ['ajustesLeer'], 'parchear no viajó');

        const otraVez = { ...delPuente, ...delNavegador(delPuente, almacen) };
        t.eq((await otraVez.ajustesLeer()).paneles.clases, false, 'al volver a abrir, lo suyo');
    });

    t.test('sin almacenamiento, lo elegido vale la sesión', async () => {
        const rv = delNavegador({ ajustesLeer: () => Promise.resolve({ visor: { fondo: 'negro' } }) }, null);
        t.eq((await rv.ajustesParchear({ visor: { fondo: 'rojo' } })).visor.fondo, 'rojo');
    });

    t.test('la mezcla del navegador es la del motor', () => {
        const casos = [
            [{ paneles: { clases: true, comentarios: true } }, { paneles: { clases: false } }],
            [{ carpetasRecientes: ['/a', '/b'] }, { carpetasRecientes: ['/c'] }],
            [{ visor: { fondo: 'negro' } }, { atajos: { cine: 'f' } }]
        ];
        for (const [base, parche] of casos) t.deep(fundir(base, parche), ajustesLib.fundir(base, parche));
    });

    t.test('el menú de la lista, por la red, es copiar y nada más', () => {
        const clase = { id: 'c1', nombre: 'Clase 1', versiones: [{ ruta: '/x/Clase 1.mp4', archivo: 'Clase 1.mp4', etiqueta: 'v1', audioProcesado: true }] };
        const ctx = { ocupada: () => false, loteCorriendo: false, eligiendoAudio: false, candidatas: [], errorCandidatas: null, redactandoEn: null };
        t.ok(seleccion.opciones([clase], ctx).some(o => o.accion === 'finder'), 'en la Mac está el Finder');
        t.deep(seleccion.opciones([clase], { ...ctx, enLaRed: true }).map(o => o.accion), ['copiar']);
    });
};
