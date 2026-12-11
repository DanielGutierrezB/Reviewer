'use strict';
/**
 * Reviewer por la red: la lista de canales, el preload que sale de ella, el
 * cliente remoto, el WebSocket a mano, el QR y el servidor.
 *
 * El servidor se prende de verdad, en `127.0.0.1` y en un puerto libre, y se le
 * habla por HTTP y por WebSocket como lo haría Safari: es la única forma de
 * saber que un rango llega como 206 o que un canal bloqueado se rechaza aunque
 * el cliente lo pida. Todo se apaga en el último test de cada grupo; si algo
 * quedara abierto, el corredor no terminaría nunca.
 */

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const Module = require('module');
const os = require('os');
const path = require('path');

const canales = require('../engine/canales');
const qr = require('../engine/qr');
const red = require('../engine/red');
const ws = require('../engine/websocket');
const servidor = require('../main/servidor');
const temporal = require('./lib/temporal');

const ESPERA_MS = 3000;

/** Carga `preload.js` con un Electron de mentira y devuelve lo que expuso y lo que pidió. */
function cargarPreload(argv) {
    const pedidos = [];
    let expuesto = null;
    const falso = {
        contextBridge: { exposeInMainWorld: (nombre, obj) => { expuesto = obj; } },
        ipcRenderer: {
            invoke: (canal, ...valores) => { pedidos.push({ tipo: 'invoke', canal, valores }); },
            removeAllListeners: canal => pedidos.push({ tipo: 'quitar', canal }),
            on: (canal, fn) => { pedidos.push({ tipo: 'on', canal }); fn({}, 'carga'); }
        },
        webUtils: { getPathForFile: f => `/ruta/de/${f}` }
    };
    const archivo = require.resolve('../preload.js');
    const cargar = Module._load;
    const argvAntes = process.argv;
    Module._load = function (pedido, ...resto) {
        return pedido === 'electron' ? falso : cargar.call(this, pedido, ...resto);
    };
    process.argv = argv;
    delete require.cache[archivo];
    try {
        require(archivo);
    } finally {
        Module._load = cargar;
        process.argv = argvAntes;
        delete require.cache[archivo];
    }
    return { rv: expuesto, pedidos };
}

function conTiempo(promesa, que) {
    let reloj;
    return Promise.race([
        promesa,
        new Promise((resolve, reject) => { reloj = setTimeout(() => reject(new Error(`no llegó a tiempo: ${que}`)), ESPERA_MS); })
    ]).finally(() => clearTimeout(reloj));
}

module.exports = async function (t) {
    t.grupo('Por la red: el preload sale de canales.js');

    t.test('el preload expone exactamente la superficie y manda los argumentos tal cual', () => {
        // La carga la arma el registro de `main.js` para los dos transportes:
        // si el preload la armara también, serían dos copias de la misma cuenta.
        const { rv, pedidos } = cargarPreload([...process.argv, canales.argumento()]);
        t.deep(Object.keys(rv).sort(), canales.SUPERFICIE.map(e => e.nombre).sort(), 'los mismos miembros');
        const valores = ['A', 'B', 'C', 'D', 'E'];
        for (const e of canales.SUPERFICIE) {
            pedidos.length = 0;
            if (e.tipo === 'invoke') {
                rv[e.nombre](...valores);
                t.eq(pedidos.length, 1, `«${e.nombre}» pide una vez`);
                t.eq(pedidos[0].canal, e.canal, `«${e.nombre}» va por su canal`);
                t.deep(pedidos[0].valores, valores, `«${e.nombre}» lleva los argumentos sueltos`);
            } else if (e.tipo === 'escuchar') {
                let llego;
                rv[e.nombre](c => { llego = c; });
                // El orden importa: sin el `removeAllListeners` antes, recargar
                // la ventana deja dos escuchadores y cada aviso se pinta dos veces.
                t.deep(pedidos.map(p => p.tipo), ['quitar', 'on'], `«${e.nombre}» suelta antes de escuchar`);
                t.eq(pedidos[1].canal, e.canal);
                t.eq(llego, 'carga', `«${e.nombre}» le pasa la carga a quien escucha`);
            } else {
                t.eq(rv[e.nombre]('foto.png'), '/ruta/de/foto.png', `«${e.nombre}» se resuelve sin canal`);
            }
        }
    });

    t.test('las tres formas de los argumentos', () => {
        t.eq(canales.carga(canales.porNombre('appInfo'), ['x']), undefined, 'sin argumentos no lleva nada');
        t.eq(canales.carga(canales.porNombre('formaDeOnda'), ['/a.mp4', 'sobra']), '/a.mp4', 'directo va tal cual');
        t.deep(canales.carga(canales.porNombre('comentarioAgregar'), ['/a.mp4', { texto: 'hola' }]), { ruta: '/a.mp4', comentario: { texto: 'hola' } }, 'empaquetado');
    });

    t.test('un preload sin la lista tira y dice por qué', () => {
        let error = null;
        try { cargarPreload([process.argv[0]]); } catch (e) { error = e; }
        t.ok(error && error.message.includes('canales.argumento()'), 'nombra lo que falta');
    });

    t.grupo('Por la red: el cliente remoto');

    const { armar } = await import('../src/js/puente.js');

    t.test('el cliente remoto tiene los mismos miembros que el preload', () => {
        const { rv: delPreload } = cargarPreload([...process.argv, canales.argumento()]);
        const remoto = armar(canales.SUPERFICIE, { pedir: () => Promise.resolve(), escuchar: () => {} });
        t.deep(Object.keys(remoto).sort(), Object.keys(delPreload).sort());
        for (const nombre of Object.keys(remoto)) t.eq(typeof remoto[nombre], 'function', `«${nombre}» es una función`);
    });

    t.test('lo permitido viaja con sus argumentos sueltos; lo bloqueado no sale', async () => {
        const viajes = [];
        const escuchas = [];
        const remoto = armar(canales.SUPERFICIE, {
            pedir: (nombre, args) => { viajes.push({ nombre, args }); return Promise.resolve('ok'); },
            escuchar: (nombre, fn) => escuchas.push({ nombre, fn })
        });
        t.eq(await remoto.comentarioAgregar('/a.mp4', { texto: 'x' }), 'ok');
        t.deep(viajes, [{ nombre: 'comentarioAgregar', args: ['/a.mp4', { texto: 'x' }] }]);

        viajes.length = 0;
        for (const nombre of ['pantallas', 'borrarEjecutar', 'elegirCarpeta']) {
            let error = null;
            try { await remoto[nombre]([1], 'clase', 'firma'); } catch (e) { error = e; }
            t.ok(error && error.message.includes(`«${nombre}»`), `«${nombre}» rechaza y dice cuál fue`);
        }
        let deLaRuta = null;
        try { remoto.rutaDe({}); } catch (e) { deLaRuta = e; }
        t.ok(deLaRuta, 'lo local de la Mac tampoco contesta nada');
        t.deep(viajes, [], 'nada de eso salió a la red');

        remoto.alAvanzarProxy(() => {});
        remoto.alCambiarAdobe(() => {});
        t.deep(escuchas.map(e => e.nombre), ['alAvanzarProxy'], 'solo se escucha lo que llega por la red');
    });

    t.test('lo de la Mac que el flujo de revisar usa lo hace el navegador', async () => {
        const { armarRemoto } = await import('../src/js/puente.js');
        const remoto = armarRemoto(canales.SUPERFICIE, { pedir: () => Promise.resolve({}), escuchar: () => {} }, null);
        t.eq(remoto.rutaDe({}), null, 'un archivo soltado en el iPad no tiene ruta en la Mac');
        t.deep(await remoto.ajustesParchear({ visor: { fondo: 'rojo' } }), { visor: { fondo: 'rojo' } }, 'las preferencias quedan en el iPad');
    });

    t.grupo('Por la red: dónde escucha');

    const IFACES = {
        lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        en0: [{ address: '192.168.1.7', family: 'IPv4', internal: false }],
        utun4: [
            { address: 'fd7a:115c:a1e0::1', family: 'IPv6', internal: false },
            { address: '100.126.222.52', family: 'IPv4', internal: false }
        ]
    };

    t.test('encuentra la dirección del tailnet y no la del wifi', () => {
        t.deep(red.direccionTailnet(IFACES), { ok: true, direccion: '100.126.222.52', interfaz: 'utun4' });
    });

    t.test('entre dos 100.x, la de la interfaz de Tailscale', () => {
        const dos = { ...IFACES, en5: [{ address: '100.70.0.9', family: 4, internal: false }] };
        t.eq(red.direccionTailnet({ en5: dos.en5, utun4: dos.utun4 }).interfaz, 'utun4');
    });

    t.test('sin Tailscale no hay dirección, y lo dice con todas las letras', () => {
        const r = red.direccionTailnet({ lo0: IFACES.lo0, en0: IFACES.en0 });
        t.eq(r.ok, false);
        t.tiene(r.error, 'Tailscale');
    });

    t.test('el rango del tailnet, con sus bordes', () => {
        t.ok(!red.esDelTailnet('100.63.255.255'));
        t.ok(red.esDelTailnet('100.64.0.0'));
        t.ok(red.esDelTailnet('100.127.255.255'));
        t.ok(!red.esDelTailnet('100.128.0.0'));
        t.ok(!red.esDelTailnet('0.0.0.0'));
    });

    t.grupo('Por la red: el WebSocket');

    t.test('el apretón de manos del RFC 6455', () => {
        t.eq(ws.aceptar('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
    });

    t.test('mensajes chicos, medianos y grandes, de a un byte', () => {
        const lector = new ws.Lector();
        const textos = ['hola', 'x'.repeat(300), 'y'.repeat(70000)];
        const bytes = Buffer.concat(textos.map(x => ws.cuadro(x, { enmascarar: true })));
        const salida = [];
        for (let i = 0; i < bytes.length; i += 997) salida.push(...lector.empujar(bytes.subarray(i, i + 997)));
        t.deep(salida.map(m => m.datos.toString()), textos);
    });

    t.test('un mensaje en fragmentos, con un ping en el medio', () => {
        const lector = new ws.Lector();
        const parte = (texto, opcode, fin) => {
            const c = ws.cuadro(texto, { opcode, enmascarar: true });
            if (!fin) c[0] &= 0x7f;
            return c;
        };
        const salida = lector.empujar(Buffer.concat([parte('ho', 0x1, false), ws.cuadro('?', { opcode: 0x9, enmascarar: true }), parte('la', 0x0, true)]));
        t.deep(salida.map(m => [m.opcode, m.datos.toString()]), [[0x9, '?'], [0x1, 'hola']]);
    });

    t.test('un cliente que no enmascara se rechaza', () => {
        let error = null;
        try { new ws.Lector().empujar(ws.cuadro('hola')); } catch (e) { error = e; }
        t.ok(error instanceof ws.ErrorDeProtocolo);
    });

    t.test('un tamaño anunciado enorme se rechaza antes de juntar nada', () => {
        const cabeza = Buffer.alloc(14);
        cabeza[0] = 0x81;
        cabeza[1] = 0x80 | 127;
        cabeza.writeBigUInt64BE(2n ** 40n, 2);
        let error = null;
        try { new ws.Lector().empujar(cabeza); } catch (e) { error = e; }
        t.ok(error && error.codigo === 1009, 'cierra con «demasiado grande»');
    });

    t.grupo('Por la red: el QR');

    t.test('la corrección de errores da lo que da la norma', () => {
        // El ejemplo de siempre: «HELLO WORLD» en versión 1-M.
        const datos = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
        t.deep(qr.correccion(datos, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
    });

    t.test('la versión crece con el texto y tiene un techo', () => {
        t.eq(qr.generar('x'.repeat(26)).version, 2, '26 bytes entran en la 2');
        t.eq(qr.generar('http://100.126.222.52:4810/').version, 3, 'una dirección del tailnet');
        t.eq(qr.generar('x'.repeat(213)).tamano, 57, 'la 10 mide 57 × 57');
        let error = null;
        try { qr.generar('x'.repeat(214)); } catch (e) { error = e; }
        t.ok(error, 'más de 213 bytes no entra');
    });

    t.test('las tres esquinas y el módulo oscuro fijo', () => {
        const { tamano, modulos } = qr.generar('http://100.126.222.52:4810/');
        for (const [x, y] of [[0, 0], [tamano - 7, 0], [0, tamano - 7]]) {
            t.ok(modulos[y][x] && modulos[y + 3][x + 3] && !modulos[y + 1][x + 1], `esquina en ${x},${y}`);
        }
        t.ok(modulos[tamano - 8][8], 'el módulo oscuro de la norma');
    });

    t.test('el SVG no trae estilos en línea', () => {
        const svg = qr.svg('http://h:1/');
        t.tiene(svg, '<svg');
        t.noTiene(svg, 'style=', 'la ventana tiene style-src self');
    });

    t.grupo('Por la red: el servidor');

    const dir = temporal.carpeta('remoto');
    const video = temporal.archivo(dir, 'Clase 01 - Qué es v2.mp4', 'abcdefghij');
    // Las rutas de los pedidos caen adentro de la carpeta abierta: lo de afuera
    // lo rechaza el cerco, que tiene sus propias pruebas en `remoto-seguridad`.
    const enLaCarpeta = nombre => path.join(dir, nombre);
    const permitidas = new Set([video]);
    const pedidosAlMain = [];
    const avisosDelServidor = [];
    let respuesta = () => ({ ok: true });

    servidor.conectar({
        permitidas,
        atender: async (canal, evento, carga) => {
            pedidosAlMain.push({ canal, evento, carga });
            return respuesta(canal, carga, evento);
        },
        mandar: (canal, carga) => avisosDelServidor.push({ canal, carga }),
        anotar: () => {},
        buscarDireccion: () => ({ ok: true, direccion: '127.0.0.1', interfaz: 'lo0' }),
        puertos: () => [0],
        carpetaAbierta: () => ({ raiz: dir }),
        carpetaSubidas: () => path.join(dir, '.subidas')
    });

    let puerto = null;
    const host = () => `127.0.0.1:${puerto}`;

    function pedir(ruta, cabeceras = {}) {
        return conTiempo(new Promise((resolve, reject) => {
            http.get({ host: '127.0.0.1', port: puerto, path: ruta, headers: { Host: host(), ...cabeceras } }, res => {
                const trozos = [];
                res.on('data', d => trozos.push(d));
                res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, cuerpo: Buffer.concat(trozos).toString() }));
            }).on('error', reject);
        }), ruta);
    }

    /** Un cliente de WebSocket como el de Safari, con el `Origin` que se le diga. */
    function conectar(origen) {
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
                    Origin: origen || `http://${host()}`
                }
            });
            req.on('upgrade', (res, socket, cabeza) => {
                const conexion = new ws.Conexion(socket, { cliente: true });
                const llegados = [];
                const esperando = [];
                conexion.on('mensaje', texto => {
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
                    llegados,
                    esperar,
                    pedir(metodo, args) {
                        const mio = ++id;
                        conexion.enviar(JSON.stringify({ id: mio, metodo, args: servidor.empacar(args) }));
                        return esperar(m => m.id === mio, metodo);
                    }
                });
            });
            req.on('response', res => {
                res.resume();
                resolve({ rechazado: res.statusCode });
            });
            req.on('error', reject);
            req.end();
        }), 'conectar el WebSocket');
    }

    t.test('sin dirección del tailnet no prende, ni con la dirección comodín', async () => {
        for (const donde of [{ ok: false, error: 'No encontré Tailscale' }, { ok: true, direccion: '0.0.0.0' }, { ok: true, direccion: '' }]) {
            servidor.conectar({ buscarDireccion: () => donde });
            const r = await servidor.encender();
            t.eq(r.ok, false, `no prende con ${JSON.stringify(donde)}`);
            t.eq(servidor.estado().encendido, false);
            t.ok(servidor.estado().error, 'y el interruptor tiene qué decir');
        }
        servidor.conectar({ buscarDireccion: () => ({ ok: true, direccion: '127.0.0.1', interfaz: 'lo0' }) });
    });

    t.test('liga solo a la dirección del tailnet y no a 0.0.0.0', async () => {
        const r = await servidor.encender();
        t.eq(r.ok, true, r.error);
        puerto = Number(new URL(r.url).port);
        t.eq(new URL(r.url).hostname, '127.0.0.1');
        t.tiene(servidor.estado().qr, '<svg', 'con su QR');

        // Por cualquier otra dirección de esta máquina no contesta nadie.
        const otra = Object.values(os.networkInterfaces()).flat()
            .find(a => a && (a.family === 'IPv4' || a.family === 4) && !a.internal);
        if (otra) {
            const llego = await conTiempo(new Promise(resolve => {
                http.get({ host: otra.address, port: puerto, path: '/' }, res => { res.resume(); resolve(true); })
                    .on('error', () => resolve(false));
            }), 'probar otra dirección');
            t.eq(llego, false, `por ${otra.address} no hay servidor`);
        }
    });

    t.test('un video pedido con rango devuelve 206, sin abrirle la puerta a otros orígenes', async () => {
        const r = await pedir(`/media/${encodeURIComponent(video)}`, { Range: 'bytes=2-4' });
        t.eq(r.status, 206);
        t.eq(r.headers['content-range'], 'bytes 2-4/10');
        t.eq(r.cuerpo, 'cde');
        t.eq(r.headers['access-control-allow-origin'], undefined, 'página y video son del mismo origen');
    });

    t.test('la lista blanca sigue rechazando lo que no está', async () => {
        t.eq((await pedir(`/media/${encodeURIComponent('/etc/passwd')}`)).status, 403);
        t.eq((await pedir(`/media/${encodeURIComponent(path.join(dir, 'otro.mp4'))}`)).status, 403);
    });

    t.test('con un Host que no es esta Mac no contesta nada', async () => {
        // DNS rebinding: una página que apunta su propio dominio a la Mac.
        t.eq((await pedir('/', { Host: `malo.example.com:${puerto}` })).status, 421);
    });

    t.test('la página, la lista de canales y nada más de src/', async () => {
        const pagina = await pedir('/');
        t.eq(pagina.status, 200);
        t.tiene(pagina.headers['content-type'], 'text/html');
        t.tiene(pagina.cuerpo, servidor.politicaRemota(host()));
        t.eq((await pedir('/js/canales.js')).cuerpo, fs.readFileSync(require.resolve('../engine/canales.js'), 'utf8'), 'los mismos bytes que lee Node');
        t.eq((await pedir('/js/app.js')).status, 200);
        t.eq((await pedir('/css/remoto.css')).status, 200);
        t.eq((await pedir('/pantalla.html')).status, 404, 'la segunda pantalla no sale');
        t.eq((await pedir('/%2e%2e/main.js')).status, 404, 'ni lo que está afuera de src/');
        t.eq((await pedir('/js/../../preload.js')).status, 404);
    });

    t.test('la muestra para medir la red: los bytes pedidos, sin caché y con tope', async () => {
        const r = await pedir('/red/muestra?bytes=300000');
        t.eq(r.status, 200);
        t.eq(r.headers['content-length'], '300000');
        t.eq(r.headers['cache-control'], 'no-store', 'una muestra de la caché de Safari mediría el iPad');
        t.eq((await pedir('/red/muestra?bytes=999999999')).headers['content-length'], String(8 * 1024 * 1024), 'nadie pide un giga');
        t.eq((await pedir('/red/muestra?bytes=-3')).headers['content-length'], String(8 * 1024 * 1024));
        t.eq((await pedir('/red/muestra', { Host: `malo.example.com:${puerto}` })).status, 421, 'con el mismo Host que todo lo demás');
    });

    t.test('una página de otro origen no abre el WebSocket', async () => {
        const c = await conectar('http://malo.example.com');
        t.eq(c.rechazado, 403);
    });

    let clienteA = null;
    let clienteB = null;

    t.test('al conectarse, el servidor saluda y la Mac cuenta un dispositivo', async () => {
        clienteA = await conectar();
        t.ok(!clienteA.rechazado, `rechazado: ${clienteA.rechazado}`);
        const hola = await clienteA.esperar(m => m.tipo === 'hola', 'hola');
        t.ok(hola.arranque, 'con la marca del arranque');
        t.eq(servidor.estado().dispositivos, 1);
        t.ok(avisosDelServidor.some(x => x.canal === 'remoto-cambia' && x.carga.dispositivos === 1), 'el interruptor se entera');
    });

    t.test('un canal no permitido por la red se rechaza aunque el cliente lo pida', async () => {
        pedidosAlMain.length = 0;
        for (const metodo of ['borrarEjecutar', 'abrirEnFinder', 'remotoApagar', 'dictadoEmpezar', 'elegirCarpeta', 'olvidarCarpeta', 'noExiste', 'alAvanzarProxy']) {
            const r = await clienteA.pedir(metodo, [[1], 'clase', 'x']);
            t.eq(r.ok, false, `«${metodo}» rechazado`);
        }
        t.deep(pedidosAlMain, [], 'ninguno llegó a un handler');
    });

    t.test('uno permitido llega al mismo handler, con la carga que armaría el preload', async () => {
        pedidosAlMain.length = 0;
        respuesta = () => ({ ok: true, nuevo: 'c01' });
        const r = await clienteA.pedir('comentarioAgregar', [enLaCarpeta('a.mp4'), { texto: 'hola' }]);
        t.deep(r.valor, { ok: true, nuevo: 'c01' });
        t.eq(pedidosAlMain[0].canal, 'comentario-agregar');
        t.deep(pedidosAlMain[0].carga, { ruta: enLaCarpeta('a.mp4'), comentario: { texto: 'hola' } });
        t.eq(pedidosAlMain[0].evento.remoto, true, 'el handler puede saber que vino de la red');
        t.eq(typeof pedidosAlMain[0].evento.sesion, 'number', 'y de qué sesión, por número y no la conexión');
    });

    t.test('los bytes y los undefined cruzan como por IPC', async () => {
        pedidosAlMain.length = 0;
        respuesta = () => ({ ok: true, eco: Buffer.from('png') });
        const r = await clienteA.pedir('comentarioImagenes', [enLaCarpeta('a.mp4'), 'c01', 1.5, new Uint8Array([1, 2, 3]), undefined]);
        const { carga } = pedidosAlMain[0];
        t.ok(Buffer.isBuffer(carga.dibujo), 'el dibujo llega como bytes');
        t.deep([...carga.dibujo], [1, 2, 3]);
        t.ok('cuadro' in carga && carga.cuadro === undefined, 'el cuadro vacío sigue estando, vacío');
        t.deep(servidor.desempacar(r.valor).eco.toString(), 'png', 'y vuelven');
    });

    t.test('la url de un video depende de quién pregunta', async () => {
        const clase = enLaCarpeta('Clase 01.mp4');
        respuesta = (canal, carga, e) => ({ ok: true, url: servidor.urlDeMedio(clase, e) });
        const r = await clienteA.pedir('prepararVideo', [clase]);
        t.eq(r.valor.url, `/media/${encodeURIComponent(clase)}`, 'el iPad, por HTTP');
        t.eq(servidor.urlDeMedio(clase, { remoto: false }), `reviewer://media/${encodeURIComponent(clase)}`, 'la Mac, por el protocolo');
        t.eq(servidor.urlDeMedio(clase), `reviewer://media/${encodeURIComponent(clase)}`, 'y sin pedido de nadie, también');
    });

    t.test('el pedido de un video lleva la red que midió el iPad', async () => {
        pedidosAlMain.length = 0;
        respuesta = () => ({ ok: true });
        const clase = enLaCarpeta('Clase 01.mp4');
        await clienteA.pedir('prepararVideo', [clase, { kbps: 48000, eleccion: 'auto' }]);
        t.deep(pedidosAlMain[0].carga, { ruta: clase, red: { kbps: 48000, eleccion: 'auto' } });
        pedidosAlMain.length = 0;
        await clienteA.pedir('prepararVideo', [enLaCarpeta('afuera/../../otra.mp4'), { kbps: 1 }]);
        t.eq(pedidosAlMain.length, 0, 'y la ruta sigue pasando por el cerco');
    });

    const avancesDe = cliente => cliente.llegados.filter(m => m.nombre === 'alAvanzarProxy');
    let sesionDeB = null;

    t.test('cada sesión recibe sus avisos y los de todos', async () => {
        clienteB = await conectar();
        sesionDeB = (await clienteB.esperar(m => m.tipo === 'hola', 'hola de B')).sesion;
        t.eq(servidor.estado().dispositivos, 2, 'dos dispositivos');

        // El avance de un proxy que pidió A: le llega a A y a nadie más, ni a la Mac.
        let paraLaMac = null;
        respuesta = (canal, carga, e) => {
            paraLaMac = servidor.repartir('proxy-avance', { ruta: '/a.mp4', pct: 0.5 }, e);
            return { ok: true };
        };
        await clienteA.pedir('prepararVideo', [enLaCarpeta('a.mp4')]);
        respuesta = () => ({ ok: true });
        const deA = await clienteA.esperar(m => m.tipo === 'aviso' && m.nombre === 'alAvanzarProxy', 'el avance en A');
        t.deep(deA.carga, { ruta: '/a.mp4', pct: 0.5 });
        t.eq(paraLaMac, false, 'la Mac no lo pidió');

        // Lo que cambió en el disco: a todos, y también a la Mac.
        t.eq(servidor.repartir('carpeta-novedades', { clases: [], movidas: 1, faltantes: 0 }), true);
        await clienteA.esperar(m => m.nombre === 'alLlegarRenders', 'novedades en A');
        await clienteB.esperar(m => m.nombre === 'alLlegarRenders', 'novedades en B');
        t.eq(avancesDe(clienteB).length, 0, 'B no vio el avance de A');

        // Lo que no sale de la Mac no sale aunque sea para todos.
        t.eq(servidor.repartir('adobe-cambia', { conectado: true }), true);
        // El proxy que pidió la ventana de la Mac no viaja a ningún remoto.
        t.eq(servidor.repartir('proxy-avance', { pct: 1 }, { remoto: false }), true);
        await clienteA.pedir('appInfo', []);
        t.ok(![...clienteA.llegados, ...clienteB.llegados].some(m => m.nombre === 'alCambiarAdobe'), 'Adobe no viaja');
        t.eq(avancesDe(clienteB).length, 0);
        t.eq(avancesDe(clienteA).length, 1);
    });

    t.test('lo que no contesta a ningún pedido le llega a todos', async () => {
        // Un vigía o un reloj no tienen `e`: avisan desde afuera de cualquier
        // pedido, aunque se hayan armado adentro de uno, y no tienen a nombre
        // de quién hablar.
        const deA = avancesDe(clienteA).length;
        t.eq(servidor.repartir('proxy-avance', { pct: 0.7 }), true, 'a la Mac');
        await clienteA.esperar(() => avancesDe(clienteA).length > deA, 'en A');
        await clienteB.esperar(() => avancesDe(clienteB).length > 0, 'en B');
        t.eq(servidor.repartir('comentarios-cambian', { ruta: '/a.mp4', comentarios: 1 }), true, '«a los demás» sin nadie que lo hizo es a todos, la Mac también');
        await clienteB.esperar(m => m.nombre === 'alCambiarComentarios', 'en B');
    });

    t.test('el que se va deja de contarse, y lo que había pedido no le llega a nadie', async () => {
        clienteB.conexion.cerrar();
        const inicio = Date.now();
        while (servidor.estado().dispositivos !== 1 && Date.now() - inicio < ESPERA_MS) await new Promise(r => setTimeout(r, 20));
        t.eq(servidor.estado().dispositivos, 1);

        const deA = clienteA.llegados.length;
        t.eq(servidor.repartir('proxy-avance', { pct: 0.9 }, { remoto: true, sesion: sesionDeB }), false, 'la Mac no lo pidió');
        await clienteA.pedir('appInfo', []);
        t.ok(!clienteA.llegados.slice(deA).some(m => m.nombre === 'alAvanzarProxy'), 'A tampoco');
    });

    t.test('apagar corta a todos y deja de escuchar', async () => {
        const cerrada = new Promise(r => clienteA.conexion.once('cerrada', r));
        servidor.apagar();
        await conTiempo(cerrada, 'que se corte A');
        t.eq(servidor.estado().encendido, false);
        t.eq(servidor.estado().dispositivos, 0);
        const contesta = await conTiempo(new Promise(resolve => {
            http.get({ host: '127.0.0.1', port: puerto, path: '/' }, res => { res.resume(); resolve(true); })
                .on('error', () => resolve(false));
        }), 'probar el puerto apagado');
        t.eq(contesta, false, 'el puerto quedó libre');
    });
};
