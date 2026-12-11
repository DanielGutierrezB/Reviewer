'use strict';
/**
 * Que todo cargue.
 *
 * Un `require` roto o un ciclo entre dos módulos del motor no se ve en ningún
 * otro test —cada uno carga solo lo suyo— y se descubre al abrir la app, que es
 * el peor momento.
 */

const fs = require('fs');
const path = require('path');

const canales = require('../engine/canales');

const RAIZ = path.join(__dirname, '..');

module.exports = async function (t) {
    t.grupo('Módulos');

    const delMotor = fs.readdirSync(path.join(RAIZ, 'engine'))
        .filter(n => n.endsWith('.js'))
        .sort();

    t.test('el motor entero carga', () => {
        for (const nombre of delMotor) {
            const modulo = require(path.join(RAIZ, 'engine', nombre));
            t.ok(modulo && typeof modulo === 'object', `${nombre} exporta algo`);
        }
    });

    t.test('la ventana entera carga', async () => {
        // Tres no se pueden cargar afuera de la ventana sin que eso diga nada:
        // el worklet corre en el hilo de audio y usa `AudioWorkletProcessor`, y
        // los otros dos son puntos de entrada —importarlos arranca una ventana
        // contra un DOM que acá no existe—.
        //
        // `puente.js` también es un punto de entrada, pero se carga igual: se
        // fija si hay `window` antes de abrir nada, y así su `armar` se puede
        // probar sin red (ver `tests/remoto.test.js`).
        const SUELTOS = ['captura-worklet.js', 'app.js', 'pantalla-ventana.js'];
        // Con las subcarpetas: el preview vive en `js/preview/` y sin esto
        // quedaba afuera, que es justo donde más módulos nuevos hay.
        const deLaVentana = [];
        const recorrer = dir => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                if (e.isDirectory()) recorrer(path.join(dir, e.name));
                else if (e.name.endsWith('.js') && !SUELTOS.includes(e.name)) deLaVentana.push(path.join(dir, e.name));
            }
        };
        recorrer(path.join(RAIZ, 'src', 'js'));
        for (const ruta of deLaVentana) await import(ruta);
    });

    t.test('del instante al cuadro se pasa solo por modelo.planDe', () => {
        // El modelo del preview razona en CUADROS enteros, y es a propósito:
        // las escenas entran en instantes como 27.9334 y restar eso en coma
        // flotante deja un resto que decide mal de qué lado del borde cae el
        // cuadro. Pasarle el instante `t` a una función que espera un cuadro no
        // rompe nada —el número tiene las mismas unidades— y adelanta la imagen
        // un cuadro. Pasó, y costó medir contra el render para encontrarlo.
        //
        // La regla que lo impide es de forma: el motor y el compositor no
        // hacen esa cuenta nunca, la leen ya hecha del plan.
        const conversiones = ['cuadroEn', 'shotDeCuadro', 'fuenteDe', 'escenaDe', 'tiempoDelFondo', 'overlaysEn'];
        for (const nombre of ['motor.js', 'compositor.js']) {
            const codigo = codigoDe(fs.readFileSync(path.join(RAIZ, 'src', 'js', 'preview', nombre), 'utf8'));
            for (const fn of conversiones) {
                t.ok(!codigo.includes(`modelo.${fn}(`), `${nombre} no llama a modelo.${fn}`);
            }
        }
    });

    // ─── El puente ────────────────────────────────────────────────────
    //
    // Los tests de acá abajo son lo único que puede hacer que repartir los
    // canales del proceso principal salga mal sin avisar. Un canal que la
    // ventana llama y nadie registró no falla al arrancar ni en ningún otro
    // test: falla el día que alguien aprieta ese botón, que puede ser meses
    // después, y se ve como un botón mudo.
    //
    // El proceso principal es `main.js` MÁS todo `main/*.js`, y por eso se leen
    // todos juntos: cuando los 56 canales vivían en un archivo alcanzaba con
    // mirar ese; ahora el que mueva un handler de un módulo a otro tiene que
    // poder hacerlo sin que estos tests le digan nada, y el que lo pierda en el
    // camino tiene que enterarse acá.
    //
    // Del lado de la ventana se lee `engine/canales.js`, que es un dato. Antes
    // se parseaba el texto de `preload.js` con expresiones regulares; desde que
    // el preload se arma a partir de esa lista ya no hay texto que leer, y
    // leer el dato es más fuerte: no hay forma de escribir una entrada que el
    // test no vea.

    /**
     * El CÓDIGO de un archivo: lo mismo pero sin comentarios.
     *
     * Hace falta porque estos módulos documentan sus propias reglas citando el
     * código del que hablan —«ningún módulo importa `require('../main')`»— y un
     * test que lee el archivo crudo cuenta esa frase como un import. Pasó con
     * la primera versión de este test, y la salida era un fallo que señalaba un
     * párrafo.
     */
    function codigoDe(texto) {
        return texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    }

    /** El código de `main.js` y el de cada `main/*.js`, con su nombre. */
    function delProcesoPrincipal() {
        const leer = (nombre, completo) => ({ nombre, texto: codigoDe(fs.readFileSync(completo, 'utf8')) });
        const archivos = [leer('main.js', path.join(RAIZ, 'main.js'))];
        for (const nombre of fs.readdirSync(path.join(RAIZ, 'main')).filter(n => n.endsWith('.js')).sort()) {
            archivos.push(leer(`main/${nombre}`, path.join(RAIZ, 'main', nombre)));
        }
        return archivos;
    }

    /**
     * Todos los handlers que hay, con en qué archivo está cada uno.
     *
     * Cada módulo registra con el `handle` que le llega por el `registrar`, y
     * lo llama siempre desde su `puente` —el de `main/skill.js` también se
     * llama así—: es lo que deja encontrarlos sin cargar Electron.
     */
    function handlers() {
        const encontrados = [];
        for (const { nombre, texto } of delProcesoPrincipal()) {
            for (const m of texto.matchAll(/puente\.handle\('([^']+)'/g)) {
                encontrados.push({ canal: m[1], donde: nombre });
            }
        }
        return encontrados;
    }

    /** Los canales que la ventana puede pedir, según `engine/canales.js`. */
    function pedidos() {
        return canales.SUPERFICIE.filter(e => e.tipo === 'invoke').map(e => e.canal);
    }

    t.test('ningún módulo le habla a ipcMain: registran por el handle de main.js', () => {
        // Un `ipcMain.handle` suelto atendería a la Mac y no al servidor —que
        // llama a los handlers por la libreta de `main.js`—, y su `e` sería el
        // evento de Electron y no el que dice quién pregunta. El iPad
        // recibiría «nadie atiende» de un canal que en la Mac anda.
        for (const { nombre, texto } of delProcesoPrincipal()) {
            const veces = (texto.match(/ipcMain\.handle\(/g) || []).length;
            if (nombre === 'main.js') t.eq(veces, 1, 'main.js engancha al IPC en un solo lugar, el registro');
            else t.ok(!/\bipcMain\b/.test(texto), `${nombre} no usa ipcMain`);
        }
    });

    t.test('cada canal de canales.js tiene quien lo atienda', () => {
        const atendidos = new Set(handlers().map(h => h.canal));
        t.ok(pedidos().length > 20, `son ${pedidos().length} canales`);
        for (const canal of pedidos()) {
            t.ok(atendidos.has(canal), `alguien atiende «${canal}»`);
        }
    });

    t.test('ningún nombre ni canal se repite en canales.js', () => {
        // El preload arma `window.rv` con un objeto: dos entradas con el mismo
        // nombre no dan error, la segunda pisa a la primera y un botón pasa a
        // llamar a otro canal sin que nada lo diga.
        const nombres = canales.SUPERFICIE.map(e => e.nombre);
        t.eq(new Set(nombres).size, nombres.length, 'nombres repetidos');
        t.eq(new Set(pedidos()).size, pedidos().length, 'canales repetidos');
    });

    t.test('ningún canal está registrado dos veces', () => {
        // Esto no existía cuando todo estaba en un archivo porque no podía
        // pasar: se veía. Repartido sí puede —copiar un handler a su módulo
        // nuevo y olvidar borrar el viejo— y el síntoma es feo y tardío:
        // Electron tira «Attempted to register a second handler» al arrancar,
        // pero adentro de `whenReady`, con lo cual la app abre la ventana y
        // después no atiende nada de lo que venía abajo.
        const vistos = new Map();
        for (const { canal, donde } of handlers()) {
            t.ok(!vistos.has(canal), `«${canal}» solo en ${donde} (ya estaba en ${vistos.get(canal)})`);
            vistos.set(canal, donde);
        }
    });

    t.test('no hay handlers que nadie llame', () => {
        // La vuelta del primero, y es la que atrapa el error del que reparte:
        // mover un handler y borrarle sin querer su entrada de `canales.js`
        // deja el canal vivo y sin puerta, y ningún otro test lo nota.
        const llamados = new Set(pedidos());
        for (const { canal, donde } of handlers()) {
            t.ok(llamados.has(canal), `canales.js nombra «${canal}» (${donde})`);
        }
    });

    t.test('los avisos que el main manda solos están en canales.js', () => {
        // La otra mitad del puente: los canales que van al revés —`proxy-avance`,
        // los siete de la segunda pantalla— no se registran con `handle`, así
        // que el test de arriba no los ve. Un `mandar()` que se mudó a un
        // módulo y perdió su escuchador no rompe nada: simplemente la pantalla
        // deja de enterarse, que es el peor fallo posible porque parece que no
        // pasó nada.
        const mandados = new Set();
        for (const { texto } of delProcesoPrincipal()) {
            for (const m of texto.matchAll(/(?:mandar|webContents\.send)\('([^']+)'/g)) mandados.add(m[1]);
        }
        const escuchados = new Set(canales.SUPERFICIE.filter(e => e.tipo === 'escuchar').map(e => e.canal));
        t.ok(mandados.size > 3, `son ${mandados.size} avisos`);
        for (const canal of mandados) {
            t.ok(escuchados.has(canal), `la ventana escucha «${canal}»`);
        }
    });

    t.test('lo que viaja por la red es exactamente esta lista', () => {
        // El alcance de la ventana remota es revisar. La lista está escrita
        // acá a mano a propósito: sacar algo de ella deja al iPad con un botón
        // que rechaza en vez de hacer su trabajo, y agregar algo abre una
        // puerta nueva a la Mac desde la red. Las dos cosas pueden ser la
        // decisión correcta, pero tienen que ser una decisión: cambiar esta
        // lista es firmarla.
        const PERMITIDOS = [
            'appInfo', 'doctor', 'ajustesLeer', 'carpetaAbierta', 'releerCarpeta', 'alCambiarCarpeta',
            'carpetasRecientes', 'abrirCarpeta',
            'prepararVideo', 'formaDeOnda', 'abrirEdicion', 'exportarFeedback',
            'comentariosLeer', 'comentarioAgregar', 'comentarioEditar', 'comentarioBorrar',
            'comentarioImagenes', 'comentariosAplicar', 'adjuntosUsos', 'adjuntoOjear', 'comentarioAdjuntar',
            'comentarioAdjuntoQuitar', 'comentarioAdjuntoUso', 'papeleraVaciar', 'generalLeer',
            'generalGuardar', 'referenciasListar', 'referenciasAgregar', 'referenciasQuitar', 'refinar',
            'instruccionBorrar', 'anotar', 'registroTexto', 'audioAntes',
            'alAvanzarProxy', 'alLlegarRenders', 'alHacerClaude', 'alAvanzarExport', 'alReemplazarAudio',
            'alCambiarComentarios'
        ];
        for (const nombre of PERMITIDOS) {
            const e = canales.porNombre(nombre);
            t.ok(e, `«${nombre}» sigue existiendo`);
            t.ok(e.remoto, `«${nombre}» sigue permitido por la red`);
        }
        const deMas = canales.SUPERFICIE.filter(e => e.remoto && !PERMITIDOS.includes(e.nombre)).map(e => e.nombre);
        t.deep(deMas, [], 'permitidos por la red sin estar en la lista');
    });

    t.test('cada canal que viaja por la red dice qué rutas trae', () => {
        // El servidor rechaza al que no lo dice, así que olvidarlo no abre nada:
        // deja un botón del iPad contestando un error. Esto lo dice antes.
        const comos = new Set([canales.ADENTRO, canales.RECIENTE]);
        for (const e of canales.SUPERFICIE) {
            if (!e.remoto || e.tipo !== 'invoke') continue;
            t.ok(e.rutas && typeof e.rutas === 'object' && !Array.isArray(e.rutas), `«${e.nombre}» declara sus rutas`);
            for (const [donde, como] of Object.entries(e.rutas)) {
                t.ok(comos.has(como), `«${e.nombre}».${donde} se acota como ${como}`);
                if (e.args === undefined) t.ok(false, `«${e.nombre}» no lleva argumentos y declara «${donde}»`);
                if (e.args === 'directo') continue;
                if (Array.isArray(e.args)) t.ok(donde !== '.' && e.args.includes(donde.split('.')[0]), `«${e.nombre}» tiene «${donde.split('.')[0]}»`);
            }
        }
    });

    t.test('ningún módulo de main/ importa a main.js ni a otro de main/', () => {
        // Es la regla que hace que `permitir()` —el único que amplía la lista
        // blanca del protocolo— viaje como dependencia explícita del
        // `registrar` y se pueda leer de un vistazo quién la recibe. Con un
        // `require` cruzado eso se vuelve invisible, y además arma el ciclo.
        for (const { nombre, texto } of delProcesoPrincipal()) {
            if (nombre === 'main.js') continue;
            for (const m of texto.matchAll(/require\('([^']+)'\)/g)) {
                const pedido = m[1];
                // `../engine/…` y los módulos de Node sí; `../main` —el
                // archivo de arriba— y `./loquesea` —un hermano— no.
                const prohibido = pedido === '../main' || pedido === '../main.js' || pedido.startsWith('./');
                t.ok(!prohibido, `${nombre} no importa «${pedido}»`);
            }
        }
    });

    t.test('lo que el escaneo averigua de una versión llega a la ventana', async () => {
        // `versionParaVentana` es una lista blanca, y una lista blanca pierde
        // campos sin avisar: agregar algo al escaneo y olvidarla deja a la
        // ventana leyendo `undefined`, que no rompe nada y se ve como un dato
        // que nunca se calculó. Pasó con la cuenta de comentarios.
        const temporal = require('./lib/temporal');
        const versiones = require('../engine/versiones');

        const dir = temporal.carpeta('lista-blanca');
        temporal.archivo(dir, 'Clase 01.mp4');
        const leido = await versiones.escanear(dir);
        const delEscaneo = Object.keys(leido.clases[0].versiones[0]);

        const fuente = fs.readFileSync(path.join(RAIZ, 'main', 'carpeta.js'), 'utf8');
        const cuerpo = codigoDe(fuente).match(/function versionParaVentana[\s\S]*?return \{([\s\S]*?)\n {4}\};/);
        t.ok(cuerpo, 'se encontró la lista blanca');
        const pasan = new Set([...cuerpo[1].matchAll(/^\s*(\w+):/gm)].map(m => m[1]));

        // `explicita` —si el nombre del archivo decía «v2» o si es la v1 por
        // no decir nada— es la única que se queda del lado del motor: la
        // ventana muestra el número, no de dónde salió.
        for (const campo of delEscaneo) {
            if (campo === 'explicita') continue;
            t.ok(pasan.has(campo), `«${campo}» cruza el puente`);
        }
    });

    t.test('el HTML carga sus CSS y el módulo de arranque', () => {
        const html = fs.readFileSync(path.join(RAIZ, 'src', 'index.html'), 'utf8');
        const hojas = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => m[1]);
        for (const hoja of ['css/style.css', 'css/reproductor.css', 'css/comentarios.css', 'css/remoto.css', 'css/tactil.css']) {
            t.ok(hojas.includes(hoja), `carga ${hoja}`);
        }
        // El margen de la barra en el celular por la red sale de que
        // `tactil.css` pise al de `remoto.css`, con la misma especificidad.
        t.ok(hojas.indexOf('css/remoto.css') < hojas.indexOf('css/tactil.css'), 'remoto.css antes que tactil.css');
        t.tiene(html, 'js/app.js');
    });

    t.test('lo que la ventana remota cambia en el CSS cuelga de una sola señal', () => {
        // Antes la decidían cinco cosas: el puente, un atributo puesto por un
        // módulo, una hoja inyectada al servir, anchos de pantalla y el orden
        // de carga entre dos hojas que se peleaban un botón.
        const remoto = codigoDe(fs.readFileSync(path.join(RAIZ, 'src', 'css', 'remoto.css'), 'utf8'));
        const reglas = [...remoto.matchAll(/([^{}]+)\{[^}]*\}/g)].map(m => m[1].trim());
        t.ok(reglas.length > 3, `son ${reglas.length} reglas`);
        for (const selector of reglas) t.tiene(selector, '[data-remoto]', `«${selector}» depende de data-remoto`);
        const otras = ['comentarios.css', 'tactil.css', 'style.css'].map(n => fs.readFileSync(path.join(RAIZ, 'src', 'css', n), 'utf8'));
        for (const texto of otras) t.noTiene(codigoDe(texto), '#redactor-adjuntar', 'el clip se decide solo en remoto.css');
    });

    t.test('la política de las dos ventanas deja pasar el protocolo y nada más', () => {
        // Las DOS: la segunda pantalla abre el mismo `reviewer://` con el mismo
        // preload y hasta ahora nada comprobaba su cabecera. Que esté bien
        // puesta no es suerte, pero sin test tampoco era una garantía.
        //
        // La variante que sale por la red (ver `main/servidor.js`) no se escribe
        // en estos archivos: se arma al servirla. Lo que tiene que seguir
        // siendo cierto acá es que la de la Mac no aprendió nada de ella.
        for (const nombre of ['index.html', 'pantalla.html']) {
            const html = fs.readFileSync(path.join(RAIZ, 'src', nombre), 'utf8');
            t.tiene(html, "default-src 'none'", `${nombre} cierra todo por defecto`);
            t.tiene(html, 'media-src reviewer:', `${nombre} deja pasar el protocolo`);
            t.noTiene(html, "script-src 'unsafe-inline'", `${nombre} sin script inline`);
            t.noTiene(html, "media-src 'self'", `${nombre} no saca video de su propio origen`);
            t.noTiene(html, 'ws:', `${nombre} no abre WebSockets`);
        }
    });

    t.test('servida por la red, la política deja pasar su propio origen y nada más', () => {
        const servidor = require('../main/servidor');
        const local = fs.readFileSync(path.join(RAIZ, 'src', 'index.html'), 'utf8');
        t.tiene(local, servidor.POLITICA_LOCAL, 'la política que el servidor reemplaza es la que está en index.html');

        const remota = servidor.htmlRemoto(local, '100.101.102.103:4810');
        const politica = remota.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)[1];
        t.eq(politica, servidor.politicaRemota('100.101.102.103:4810'));
        t.tiene(politica, "default-src 'none'", 'sigue cerrando todo por defecto');
        t.tiene(politica, "media-src 'self'", 'el video sale del mismo servidor');
        t.tiene(politica, "connect-src 'self' ws://100.101.102.103:4810;", 'el WebSocket solo a este host');
        t.noTiene(politica, 'reviewer:', 'el protocolo propio no existe en Safari');
        t.noTiene(politica, 'unsafe-inline', 'sin nada en línea');
        t.noTiene(politica, 'ws:;', 'sin WebSocket a cualquier host');
        t.noTiene(politica, '*', 'sin comodines');
        // Lo que la ventana de la Mac no carga y la remota necesita, y la marca
        // en la raíz, que vale desde antes de que corra ningún módulo.
        t.tiene(remota, '<script src="js/canales.js"></script>');
        t.tiene(remota, '<html lang="es" data-remoto>');
        t.noTiene(local, 'data-remoto>', 'la de la Mac no la lleva');
        t.ok(remota.indexOf('js/canales.js') < remota.indexOf('js/puente.js'), 'la lista antes que el puente');
        t.ok(remota.indexOf('js/puente.js') < remota.indexOf('js/app.js'), 'el puente antes que la app');
    });

    t.test('si index.html cambia de política, la página remota no sale', () => {
        // Mejor una página que no carga y dice por qué que una política mezclada
        // entre las dos que nadie revisó.
        const servidor = require('../main/servidor');
        const otra = fs.readFileSync(path.join(RAIZ, 'src', 'index.html'), 'utf8').replace('media-src reviewer:', 'media-src reviewer: blob:');
        let error = null;
        try { servidor.htmlRemoto(otra, 'h:1'); } catch (e) { error = e; }
        t.ok(error && error.message.includes('servidor.js'), 'tira diciendo dónde mirar');
    });

    t.test('la versión del package y la del version.json son la misma', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
        const version = JSON.parse(fs.readFileSync(path.join(RAIZ, 'version.json'), 'utf8'));
        t.eq(pkg.version, version.version);
    });
};
