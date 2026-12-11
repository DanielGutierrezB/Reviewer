'use strict';
/**
 * Reviewer sin ventana: el menú de la barra, abrir al encender, recordar el
 * servidor y que nada de lo que pide el iPad necesite la ventana de la Mac.
 *
 * `main/servicio.js` se carga con un Electron de mentira, como los handlers de
 * `remoto-seguridad.test.js`: lo que se prueba es qué menú arma y a quién
 * llama cada renglón, no que macOS lo dibuje. El servidor se prende de verdad
 * en `127.0.0.1`, como en `remoto.test.js`.
 */

const fs = require('fs');
const Module = require('module');
const path = require('path');

const ajustesLib = require('../engine/ajustes');
const canales = require('../engine/canales');
const servidor = require('../main/servidor');

const RAIZ = path.join(__dirname, '..');
const ESPERA_MS = 3000;

/** Un Electron que anota lo que se le pide. */
function electronFalso({ empaquetada = false, login = {}, imagenVacia = false, sinBarra = false } = {}) {
    const anotado = { rutas: [], login: [], portapapeles: null, bandejas: [] };
    class Imagen {
        constructor(ruta) {
            this.ruta = ruta;
            this.plantilla = false;
        }
        isEmpty() { return imagenVacia; }
        setTemplateImage(si) { this.plantilla = si; }
    }
    class Tray {
        constructor(imagen) {
            if (sinBarra) throw new Error('la barra no está');
            this.imagen = imagen;
            this.titulo = '';
            anotado.bandejas.push(this);
        }
        setImage(imagen) { this.imagen = imagen; }
        setTitle(titulo) { this.titulo = titulo; }
        setToolTip(texto) { this.tip = texto; }
        setContextMenu(menu) { this.menu = menu; }
        isDestroyed() { return false; }
    }
    const estadoLogin = { openAtLogin: false, status: 'not-registered', wasOpenedAtLogin: false, ...login };
    const electron = {
        app: {
            isPackaged: empaquetada,
            getLoginItemSettings: () => ({ ...estadoLogin }),
            setLoginItemSettings: s => {
                anotado.login.push(s);
                estadoLogin.openAtLogin = s.openAtLogin;
                estadoLogin.status = s.openAtLogin ? 'enabled' : 'not-registered';
            },
            quit: () => { anotado.salio = true; }
        },
        Menu: { buildFromTemplate: plantilla => ({ plantilla }) },
        Tray,
        clipboard: { writeText: texto => { anotado.portapapeles = texto; } },
        nativeImage: {
            createFromPath: ruta => {
                anotado.rutas.push(ruta);
                return new Imagen(ruta);
            }
        }
    };
    return { electron, anotado };
}

/** `main/servicio.js` recién cargado contra ese Electron, con su `registrar` hecho. */
function cargarServicio(opciones = {}, dependencias = {}) {
    const { electron, anotado } = electronFalso(opciones);
    const archivo = require.resolve('../main/servicio');
    const cargar = Module._load;
    Module._load = function (pedido, ...resto) {
        return pedido === 'electron' ? electron : cargar.call(this, pedido, ...resto);
    };
    delete require.cache[archivo];
    let modulo;
    try {
        modulo = require(archivo);
    } finally {
        Module._load = cargar;
        delete require.cache[archivo];
    }
    const handlers = new Map();
    const hecho = [];
    const estadoServidor = { encendido: false, url: null, dispositivos: 0, error: null };
    modulo.registrar({
        handle: (canal, fn) => handlers.set(canal, fn),
        anotar: () => {},
        abrirVentana: () => hecho.push('abrir'),
        salir: () => hecho.push('salir'),
        servidor: {
            estado: () => estadoServidor,
            prender: () => hecho.push('prender'),
            apagar: () => hecho.push('apagar')
        },
        ...dependencias
    });
    return { modulo, anotado, handlers, hecho, estadoServidor };
}

const HACER_NADA = { abrir() {}, prender() {}, apagar() {}, copiar() {}, salir() {} };
const etiquetas = renglones => renglones.filter(r => r.label).map(r => r.label);

/** El código sin comentarios, para buscar en él sin que cuenten las frases que lo explican. */
function codigoDe(texto) {
    return texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** El ancho, el alto y si tiene canal alfa, leídos de la cabecera del PNG. */
function cabeceraPng(archivo) {
    const datos = fs.readFileSync(archivo);
    return {
        esPng: datos.subarray(1, 4).toString() === 'PNG',
        ancho: datos.readUInt32BE(16),
        alto: datos.readUInt32BE(20),
        // Tipo de color 6 es RGBA: una plantilla sin alfa sería un cuadrado.
        conAlfa: datos[25] === 6
    };
}

module.exports = async function (t) {
    t.grupo('Sin ventana: el menú de la barra');

    t.test('abrir y salir están siempre, con el servidor prendido o apagado', () => {
        // Con la ventana cerrada y sin Dock, son la única manera de volver a la
        // app o de cerrarla.
        const prendido = { encendido: true, url: 'http://100.1.2.3:4810/', dispositivos: 0, error: null };
        const apagado = { encendido: false, url: null, dispositivos: 0, error: 'No encontré Tailscale.' };
        for (const s of [prendido, apagado]) {
            const renglones = require('../main/servicio').plantilla(s, HACER_NADA);
            const abrir = renglones.find(r => r.label === 'Abrir Reviewer');
            const salir = renglones.find(r => r.label === 'Salir de Reviewer');
            t.ok(abrir && abrir.enabled !== false, 'se puede abrir');
            t.ok(salir && salir.enabled !== false, 'se puede salir');
            t.eq(renglones[0], abrir, 'abrir es lo primero');
            t.eq(renglones[renglones.length - 1], salir, 'salir es lo último');
        }
    });

    t.test('prendido: dice cuántos hay, muestra la dirección y deja copiarla y apagar', () => {
        const hecho = [];
        const renglones = require('../main/servicio').plantilla(
            { encendido: true, url: 'http://100.1.2.3:4810/', dispositivos: 2, error: null },
            { ...HACER_NADA, copiar: url => hecho.push(['copiar', url]), apagar: () => hecho.push(['apagar']) }
        );
        const lista = etiquetas(renglones);
        t.ok(lista.includes('Servidor prendido · 2 conectados'), lista.join(' | '));
        const direccion = renglones.find(r => r.label === 'http://100.1.2.3:4810/');
        t.ok(direccion, 'la dirección escrita, para poder tipearla en el iPad');
        t.ok(!lista.includes('Prender el servidor'), 'no ofrece prender lo prendido');
        renglones.find(r => r.label === 'Copiar la dirección').click();
        renglones.find(r => r.label === 'Apagar el servidor').click();
        t.deep(hecho, [['copiar', 'http://100.1.2.3:4810/'], ['apagar']]);
    });

    t.test('apagado: dice por qué no prendió y ofrece prender', () => {
        const renglones = require('../main/servicio').plantilla(
            { encendido: false, url: null, dispositivos: 0, error: 'No hay una dirección del tailnet donde escuchar, y esto sigue y sigue hasta pasarse del largo.' },
            HACER_NADA
        );
        const lista = etiquetas(renglones);
        t.ok(lista.includes('Servidor apagado'));
        t.ok(lista.includes('Prender el servidor'));
        t.ok(!lista.includes('Apagar el servidor'));
        t.ok(!lista.includes('Copiar la dirección'), 'no hay dirección que copiar');
        const error = lista.find(l => l.startsWith('No hay una dirección'));
        t.ok(error && error.length <= 60 && error.endsWith('…'), `el error recortado: «${error}»`);
    });

    if (process.platform !== 'darwin') {
        t.saltear('el ícono de la barra', 'solo en macOS');
    } else {
        t.test('el ícono se pone como plantilla y cada renglón llama a quien tiene que llamar', () => {
            const { modulo, anotado, hecho } = cargarServicio();
            t.ok(modulo.disponible(), 'el ícono está, y main.js puede esconder el Dock');
            const [bandeja] = anotado.bandejas;
            t.ok(bandeja.imagen.plantilla, 'imagen de plantilla, para el modo claro y el oscuro');
            t.tiene(bandeja.imagen.ruta, 'barra-apagadoTemplate.png', 'apagado de entrada');
            t.eq(bandeja.titulo, '', 'con imagen no lleva texto');
            const renglones = bandeja.menu.plantilla;
            for (const nombre of ['Abrir Reviewer', 'Prender el servidor', 'Salir de Reviewer']) {
                renglones.find(r => r.label === nombre).click();
            }
            t.deep(hecho, ['abrir', 'prender', 'salir']);
        });

        t.test('al cambiar el servidor cambian el ícono y el menú, y copiar va al portapapeles', () => {
            const { modulo, anotado } = cargarServicio();
            const [bandeja] = anotado.bandejas;
            modulo.pintar({ encendido: true, url: 'http://100.1.2.3:4810/', dispositivos: 1, error: null });
            t.tiene(bandeja.imagen.ruta, 'barraTemplate.png');
            t.ok(etiquetas(bandeja.menu.plantilla).includes('Servidor prendido · 1 conectado'));
            bandeja.menu.plantilla.find(r => r.label === 'Copiar la dirección').click();
            t.eq(anotado.portapapeles, 'http://100.1.2.3:4810/');
        });

        t.test('sin las imágenes el ícono se pone igual, con texto', () => {
            // Un ícono invisible dejaría un proceso que nadie puede tocar.
            const { modulo, anotado } = cargarServicio({ imagenVacia: true });
            t.ok(modulo.disponible());
            t.eq(anotado.bandejas[0].titulo, 'Reviewer');
        });

        t.test('si la barra no se puede poner, no está disponible y no tira', () => {
            const { modulo } = cargarServicio({ sinBarra: true });
            t.eq(modulo.disponible(), false, 'main.js no esconde el Dock ni arranca escondida');
        });
    }

    t.test('las imágenes del ícono existen, de 18 y de 36, con alfa', () => {
        // Las arma `tools/hacer-icono.js` y van en el paquete: `main/**/*`.
        const servicio = require('../main/servicio');
        for (const archivo of Object.values(servicio.ARCHIVOS)) {
            for (const [nombre, lado] of [[archivo, 18], [archivo.replace('.png', '@2x.png'), 36]]) {
                const ruta = path.join(servicio.ICONOS, nombre);
                t.ok(fs.existsSync(ruta), `está ${nombre}`);
                const c = cabeceraPng(ruta);
                t.ok(c.esPng, `${nombre} es un PNG`);
                t.eq(c.ancho, lado, `${nombre} de ancho`);
                t.eq(c.alto, lado, `${nombre} de alto`);
                t.ok(c.conAlfa, `${nombre} con alfa`);
                t.tiene(nombre, 'Template', 'macOS la reconoce como plantilla por el nombre');
            }
        }
        const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
        t.ok(pkg.build.files.includes('main/**/*'), 'se empaquetan');
    });

    t.grupo('Sin ventana: abrir al encender la Mac');

    t.test('en desarrollo no se registra: abriría el Electron pelado', async () => {
        const { handlers, anotado } = cargarServicio({ empaquetada: false });
        const leido = await handlers.get('servicio-leer')({ remoto: false });
        t.eq(leido.alEncender.disponible, false);
        t.ok(leido.alEncender.motivo, 'y dice por qué');
        const r = await handlers.get('servicio-al-encender')({ remoto: false }, true);
        t.eq(r.activo, false);
        t.deep(anotado.login, [], 'no tocó los ítems de inicio');
    });

    t.test('instalada: se registra y se saca, y la casilla dice lo que dice macOS', async () => {
        const { handlers, anotado } = cargarServicio({ empaquetada: true });
        t.eq((await handlers.get('servicio-leer')({ remoto: false })).alEncender.activo, false, 'empieza apagado');
        t.eq((await handlers.get('servicio-al-encender')({ remoto: false }, true)).activo, true);
        t.eq((await handlers.get('servicio-al-encender')({ remoto: false }, false)).activo, false);
        t.deep(anotado.login, [{ openAtLogin: true }, { openAtLogin: false }], 'sin openAsHidden, que no anda desde macOS 13');
        await handlers.get('servicio-al-encender')({ remoto: false }, 'sí');
        t.eq(anotado.login[2].openAtLogin, false, 'lo que no es true no lo prende');
    });

    t.test('registrado pero sin aprobar queda tildado y avisa', async () => {
        const { handlers } = cargarServicio({ empaquetada: true, login: { openAtLogin: false, status: 'requires-approval' } });
        const { alEncender } = await handlers.get('servicio-leer')({ remoto: false });
        t.eq(alEncender.activo, true);
        t.eq(alEncender.aprobar, true);
    });

    t.test('arranca escondida si abrió al encender, o con --escondida', () => {
        t.eq(cargarServicio({ login: { wasOpenedAtLogin: true } }).modulo.abrioEscondida(), process.platform === 'darwin');
        t.eq(cargarServicio().modulo.abrioEscondida(), false, 'abierta a mano, con ventana');
        process.argv.push('--escondida');
        try {
            t.eq(cargarServicio().modulo.abrioEscondida(), true);
        } finally {
            process.argv.pop();
        }
    });

    t.test('los canales de abrir al encender no viajan por la red', () => {
        for (const nombre of ['servicioLeer', 'servicioAlEncender']) {
            t.eq(canales.porNombre(nombre).remoto, false, `«${nombre}» es de la Mac`);
        }
    });

    t.grupo('Sin ventana: los ajustes');

    t.test('de fábrica: queda en la barra y el servidor apagado', () => {
        const a = ajustesLib.sanear({});
        t.deep(a.servicio, { quedarseEnLaBarra: true, servidorPrendido: false });
        t.deep(ajustesLib.sanear({ servicio: { quedarseEnLaBarra: 0, servidorPrendido: 'true' } }).servicio,
            { quedarseEnLaBarra: true, servidorPrendido: false }, 'lo que no se entiende deja el puerto cerrado');
        t.deep(ajustesLib.sanear({ servicio: { quedarseEnLaBarra: false, servidorPrendido: true } }).servicio,
            { quedarseEnLaBarra: false, servidorPrendido: true });
    });

    t.test('cambiar una de las dos no pisa la otra, y ninguna sale por la red', () => {
        const base = ajustesLib.sanear({ servicio: { servidorPrendido: true } });
        const fundido = ajustesLib.sanear(ajustesLib.fundir(base, { servicio: { quedarseEnLaBarra: false } }));
        t.deep(fundido.servicio, { quedarseEnLaBarra: false, servidorPrendido: true });
        t.eq(ajustesLib.paraLaRed(fundido).servicio, undefined);
    });

    t.test('REVIEWER_AJUSTES lleva los ajustes a otro archivo', () => {
        const antes = process.env.REVIEWER_AJUSTES;
        process.env.REVIEWER_AJUSTES = '/tmp/otra/ajustes.json';
        try {
            t.eq(ajustesLib.archivo(), '/tmp/otra/ajustes.json');
        } finally {
            if (antes === undefined) delete process.env.REVIEWER_AJUSTES;
            else process.env.REVIEWER_AJUSTES = antes;
        }
        t.tiene(ajustesLib.archivo(), path.join('Library', 'Application Support', 'Reviewer', 'ajustes.json'));
    });

    t.grupo('Sin ventana: el servidor se recuerda');

    let recordado = false;
    const recuerdos = [];
    const cambios = [];
    let direccion = { ok: false, error: 'Tailscale todavía no se conectó.' };

    async function hasta(cumple, que) {
        const inicio = Date.now();
        while (!cumple()) {
            if (Date.now() - inicio > ESPERA_MS) throw new Error(`no pasó: ${que}`);
            await new Promise(r => setTimeout(r, 10));
        }
    }

    t.test('prender sin Tailscale no se recuerda', async () => {
        // Adentro del test y no al registrarlo: los de `remoto.test.js` se
        // conectan al registrarse y corren antes que estos.
        servidor.conectar({
            buscarDireccion: () => direccion,
            puertos: () => [0],
            recordar: prendido => {
                recordado = prendido;
                recuerdos.push(prendido);
            },
            recordado: () => recordado,
            alCambiar: estado => cambios.push(estado.encendido),
            reintentarCada: 40
        });
        const r = await servidor.pedirEncendido();
        t.eq(r.ok, false);
        t.deep(recuerdos, [], 'el editor vio el error: mañana no se prende solo');
        t.eq(cambios[cambios.length - 1], false, 'el menú se enteró');
    });

    t.test('prender se recuerda, apagar también, y salir no', async () => {
        direccion = { ok: true, direccion: '127.0.0.1', interfaz: 'lo0' };
        t.eq((await servidor.pedirEncendido()).ok, true);
        t.deep(recuerdos, [true]);
        t.eq(cambios[cambios.length - 1], true, 'el menú se enteró de que prendió');
        // Lo que hace `before-quit`.
        servidor.apagar();
        t.deep(recuerdos, [true], 'salir apaga pero no olvida');
        await servidor.pedirEncendido();
        servidor.pedirApagado();
        t.deep(recuerdos, [true, true, false]);
        t.eq(servidor.estado().encendido, false);
    });

    t.test('al arrancar no prende lo que el editor dejó apagado', async () => {
        recordado = false;
        await servidor.restaurar();
        t.eq(servidor.estado().encendido, false);
    });

    t.test('al arrancar prende lo que estaba prendido, y espera a Tailscale si todavía no está', async () => {
        recordado = true;
        direccion = { ok: false, error: 'Tailscale todavía no se conectó.' };
        await servidor.restaurar();
        t.eq(servidor.estado().encendido, false, 'la primera vez no pudo');
        t.eq(recordado, true, 'y no se olvidó');
        direccion = { ok: true, direccion: '127.0.0.1', interfaz: 'lo0' };
        await hasta(() => servidor.estado().encendido, 'que prenda solo cuando aparece el tailnet');
        servidor.apagar();
        t.eq(recordado, true, 'apagar al salir no lo olvida');
    });

    t.test('apagar a mano corta la espera de Tailscale', async () => {
        recordado = true;
        direccion = { ok: false, error: 'Tailscale todavía no se conectó.' };
        await servidor.restaurar();
        servidor.pedirApagado();
        direccion = { ok: true, direccion: '127.0.0.1', interfaz: 'lo0' };
        await new Promise(r => setTimeout(r, 150));
        t.eq(servidor.estado().encendido, false, 'no se prendió después de apagarlo');
        t.eq(recordado, false);
        servidor.conectar({ recordar: () => {}, recordado: () => false, alCambiar: () => {} });
    });

    t.grupo('Sin ventana: lo que pide el iPad no necesita la ventana de la Mac');

    t.test('ningún handler que viaja por la red toca la ventana ni abre un diálogo', () => {
        // Con la ventana cerrada `ventanaPrincipal()` es `null`, y un handler
        // remoto que hiciera `.webContents` sobre eso rompería el iPad justo
        // cuando la Mac no tiene ventana. Se busca en el cuerpo de cada uno,
        // desde su `puente.handle` hasta el siguiente.
        const remotos = new Set(canales.SUPERFICIE.filter(e => e.remoto && e.tipo === 'invoke').map(e => e.canal));
        const vistos = new Set();
        const archivos = ['main.js', ...fs.readdirSync(path.join(RAIZ, 'main')).filter(n => n.endsWith('.js')).map(n => `main/${n}`)];
        for (const nombre of archivos) {
            const codigo = codigoDe(fs.readFileSync(path.join(RAIZ, nombre), 'utf8'));
            for (const trozo of codigo.split(/puente\.handle\('/).slice(1)) {
                const canal = trozo.slice(0, trozo.indexOf("'"));
                if (!remotos.has(canal)) continue;
                vistos.add(canal);
                const cuerpo = trozo.split(/\n\s*puente\.handle\(|\nfunction |\nmodule\.exports/)[0];
                for (const prohibido of ['ventanaPrincipal', 'webContents', 'BrowserWindow', 'dialog.', 'getFocusedWindow']) {
                    t.noTiene(cuerpo, prohibido, `«${canal}» (${nombre}) no usa ${prohibido}`);
                }
            }
        }
        t.eq(vistos.size, remotos.size, 'se encontraron todos');
    });

    t.test('main.js esconde el Dock solo con el ícono de la barra puesto', () => {
        const lineas = codigoDe(fs.readFileSync(path.join(RAIZ, 'main.js'), 'utf8')).split('\n');
        let veces = 0;
        lineas.forEach((linea, i) => {
            if (!linea.includes('app.dock.hide()')) return;
            veces++;
            t.ok(lineas.slice(Math.max(0, i - 3), i + 1).join('\n').includes('servicio.disponible()'), `la línea ${i + 1} pregunta antes`);
        });
        t.ok(veces >= 2, 'al cerrar la ventana y al arrancar escondida');
    });

    t.test('main.js olvida la ventana al cerrarse y cierra la segunda pantalla', () => {
        const codigo = codigoDe(fs.readFileSync(path.join(RAIZ, 'main.js'), 'utf8'));
        t.tiene(codigo, "on('closed'", 'escucha el cierre');
        t.tiene(codigo, 'ventana = null', 'para que ventanaPrincipal() no devuelva una destruida');
        t.tiene(codigo, 'pantalla.cerrar()', 'sin la ventana, la segunda pantalla queda congelada encima de todo');
    });
};
