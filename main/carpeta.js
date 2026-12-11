'use strict';
/**
 * main/carpeta.js — La carpeta abierta y todo lo que se sabe de ella.
 *
 * Este módulo existe porque hay UN estado que varios canales leen —`abierta`,
 * la carpeta escaneada y medida— y un estado compartido necesita un dueño. Lo
 * que está acá es exactamente lo que lo toca: elegirla y escanearla, la lista
 * de recientes, dejar un video listo para reproducir, el comentario general
 * del curso y las referencias que lo acompañan, mandar clases a la papelera
 * —que cambia `abierta` tanto como escanearla— y volver a medir el render que
 * Audio Pro acaba de reemplazar, por lo mismo.
 *
 * Los comentarios de una versión NO están acá aunque también necesiten saber
 * en qué carpeta estamos: lo que necesitan es `contextoDe`, que se exporta, y
 * nada más. Esa es la línea —quién escribe `abierta` contra quién la consulta—
 * y es la que mantiene a `main/comentarios.js` sin estado propio.
 */

const { dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const ajustesLib = require('../engine/ajustes');
const audioProceso = require('../engine/audio-proceso');
const borrado = require('../engine/borrado');
const confinar = require('../engine/confinar');
const copias = require('../engine/copias');
const edicionLib = require('../engine/edicion');
const entregaLib = require('../engine/entrega');
const exportarLib = require('../engine/exportar');
const generalLib = require('../engine/general');
const probe = require('../engine/media-probe');
const onda = require('../engine/onda');
const proxy = require('../engine/proxy');
const referenciasLib = require('../engine/referencias');
const versiones = require('../engine/versiones');
const vigia = require('../engine/vigia');
const workspace = require('../engine/workspace');

/**
 * La carpeta abierta, con todo medido.
 *
 * Una sola y no varias: revisar es mirar los renders de UN curso, y la lista de
 * versiones solo tiene sentido dentro de una carpeta. Cambiar de carpeta es
 * reemplazar esto.
 */
let abierta = null;

/** El vigía de la carpeta abierta, o `null` si no hay ninguna. */
let mirando = null;

/**
 * Cuántas aperturas empezaron, y cuántas siguen leyendo el disco.
 *
 * Arbitran la única vez que un remoto elige carpeta, que es con la Mac vacía.
 * Escanear tarda, y en ese rato puede pedir otro dispositivo o abrir la Mac:
 * mientras haya una leyendo, ningún remoto empieza otra (`porQueNoElige`), y
 * la del remoto se adopta solo si al terminar no empezó ninguna después. Una
 * de la Mac empezada en el medio gana siempre —la carpeta es suya—, y lo que
 * leyó el remoto se tira sin haberse adoptado: nadie llega a entrar a una
 * carpeta que un instante después queda afuera del cerco.
 */
let aperturas = 0;
let leyendo = 0;

/** Lo que este módulo necesita del resto del proceso principal. Lo pone `registrar`. */
let puente = {
    ventanaPrincipal: () => null,
    mandar: () => {},
    anotar: () => {},
    permitir: ruta => ruta,
    // Abrir otra carpeta vacía la lista blanca del protocolo. El que la
    // custodia es `main.js`, así que acá llega como dependencia: este módulo
    // puede pedir que se olvide todo, pero no sabe dónde está la lista.
    olvidarPermitidas: () => {},
    // Quién más quiere enterarse de que se abrió una carpeta. Hoy es el worker
    // de render, que busca ahí el taller de Claude.
    alAbrirCarpeta: () => {},
    // Si Audio Pro está trabajando sobre un render, por su nombre de archivo.
    // Lo sabe `main/audio.js`, que es el dueño del lote.
    audioOcupado: () => false
};

/** Una versión de la carpeta abierta, con su clase, o `null`. */
function versionAbierta(ruta) {
    return abierta ? versiones.buscarVersion(abierta.clases, ruta) : null;
}

/**
 * El contexto con el que se escribe el `feedback.md` de una versión.
 *
 * Se arma en cada guardado y no se cachea: el comentario general puede haber
 * cambiado en otra ventana o a mano con un editor de texto, y el markdown se
 * escribe con lo que el disco dice AHORA. Cuesta leer dos archivos chicos.
 *
 * Se exporta porque es la única parte de `abierta` que les hace falta a los
 * módulos de comentarios y de redacción. Dándoles esto en vez de la carpeta
 * entera, ninguno de los dos puede quedarse con una foto vieja ni cambiarla.
 */
function contextoDe(rutaVideo) {
    if (!abierta) return { rutaVideo };
    const encontrado = versionAbierta(rutaVideo);
    const general = generalLib.leer(abierta.raiz);
    return {
        rutaVideo,
        media: encontrado ? encontrado.version.media : null,
        clase: encontrado ? encontrado.clase.nombre : null,
        etiqueta: encontrado ? encontrado.version.etiqueta : 'v1',
        general: { texto: general.texto, ruta: general.ruta },
        referencias: referenciasLib.paraFeedback(abierta.raiz)
    };
}

/** Una versión → lo que la ventana necesita para pintarla. */
function versionParaVentana(version) {
    return {
        n: version.n,
        ruta: version.ruta,
        archivo: version.archivo,
        carpeta: version.carpeta,
        tieneComentarios: workspace.tieneComentarios(version.ruta),
        comentarios: version.comentarios,
        audioProcesado: Boolean(version.audioProcesado),
        archivada: version.archivada,
        edicion: Boolean(version.edicion),
        etiqueta: version.etiqueta,
        media: version.media,
        // Una edición no es un archivo que reproducir sino una receta para
        // componer uno, así que la pregunta «¿el reproductor abre este codec?»
        // no se le puede hacer: contestaría que no para un codec que no existe.
        proxy: version.edicion ? { hace: false, motivo: null } : proxy.haceFalta(version.media)
    };
}

/**
 * Empieza a mirar la carpeta abierta y a avisar lo que aparezca.
 *
 * El aviso viaja con el nombre de la clase ya resuelto y no con la ruta cruda:
 * saber que `03_Curso_p2 v4.mp4` es la cuarta versión de `03_Curso_p2` es
 * trabajo de `versiones.partir`, y hacerlo acá evita que la ventana tenga una
 * segunda copia de esa regla que se despegue de esta.
 */
function vigilar(raiz) {
    if (mirando) mirando.parar();

    mirando = vigia.mirar(
        raiz,
        () => (abierta ? versiones.rutasDe(abierta.clases) : []),
        ({ nuevas, movidas, faltantes }) => {
            puente.anotar('carpeta.novedades', {
                nuevas: nuevas.length,
                movidas: movidas.length,
                faltantes: faltantes.length
            });
            puente.mandar('carpeta-novedades', {
                clases: nuevas.map(ruta => {
                    const { clase, n } = versiones.claseDeRuta(ruta, abierta ? abierta.clases : []);
                    return { id: versiones.clave(clase), nombre: clase, n };
                }),
                movidas: movidas.length,
                faltantes: faltantes.length
            });
        }
    );
}

/** El vigía de `Feedback/`, o `null` si la carpeta abierta todavía no tiene. */
let mirandoEntrega = null;

/**
 * Resuelve lo que Claude marcó como hecho en los documentos y se lo cuenta a
 * la ventana, que repinta si es la versión que está abierta.
 */
function recogerHechos(raiz) {
    const { resueltos } = entregaLib.aplicarHechos(raiz, contextoDe);
    if (resueltos.length) {
        puente.anotar('claude.hizo', { cuantos: resueltos.length });
        puente.mandar('claude-hizo', {
            cuantos: resueltos.length,
            rutas: [...new Set(resueltos.map(r => r.ruta))]
        });
    }
    return resueltos;
}

/**
 * Mira `Feedback/` para enterarse en cuanto Claude marca algo como hecho.
 *
 * Aparte del vigía de renders, que ignora esa carpeta a propósito: lo que
 * cambia ahí no es una entrega nueva sino una casilla en un documento. Y sin
 * esperar al próximo export: el editor que tiene Reviewer abierto mientras
 * Claude trabaja tiene que ver los comentarios irse resolviendo.
 *
 * Se arma al abrir la carpeta y otra vez después de cada export, porque la
 * primera vez `Feedback/` todavía no existe.
 */
function vigilarEntrega(raiz) {
    if (mirandoEntrega) mirandoEntrega.close();
    mirandoEntrega = null;
    const carpeta = entregaLib.carpetaDe(raiz);
    if (!fs.existsSync(carpeta)) return;

    let reloj = null;
    try {
        mirandoEntrega = fs.watch(carpeta, { persistent: false }, (evento, archivo) => {
            if (archivo && !String(archivo).endsWith('.md')) return;
            // Un editor de texto guarda en dos o tres escrituras seguidas.
            clearTimeout(reloj);
            reloj = setTimeout(() => {
                if (abierta && abierta.raiz === raiz) recogerHechos(raiz);
            }, 800);
        });
    } catch (e) {
        // Un disco que se desmonta tira acá. Las marcas se leen igual al
        // próximo export o al volver a abrir la carpeta.
        mirandoEntrega = null;
    }
}

/** Una clase → lo que la ventana necesita para pintarla. */
function claseParaVentana(clase) {
    return {
        id: clase.id,
        nombre: clase.nombre,
        versiones: clase.versiones.map(versionParaVentana)
    };
}

/**
 * Lee `raiz` del disco y la deja como la carpeta abierta.
 *
 * La comparten abrir y releer, que es como un remoto se suma a la carpeta de
 * la Mac o le pide la última foto del disco. El escaneo tarda, y lo que pasó
 * mientras tanto puede hacer que lo leído ya no valga: `vale` lo decide justo
 * antes de adoptar, sin otro `await` en el medio, y si contesta un motivo no
 * se adopta nada. Releer no adopta si la Mac abrió otra —la devolvería a la de
 * antes y le vaciaría la lista blanca en medio del video que está mirando—, y
 * abrir desde un remoto, si alguien empezó otra apertura (ver `aperturas`).
 *
 * Cambiar de carpeta se les avisa a los demás: lo que tenían en pantalla ya
 * cae afuera del cerco, y lo siguen.
 */
async function adoptar(raiz, e, { vale = () => null } = {}) {
    const empezo = Date.now();
    const leido = await versiones.escanear(raiz);
    if (leido.error) {
        puente.anotar('carpeta.error', { error: leido.error });
        return { ok: false, error: leido.error };
    }
    const motivo = vale(leido);
    if (motivo) return { ok: false, error: motivo };

    // Solo si es OTRA carpeta. Releer la misma no puede quitarle a nadie el
    // proxy o los PNG que está mirando: se habilitaron para esta carpeta y
    // siguen siendo de ella.
    const otra = !abierta || abierta.raiz !== leido.raiz;
    if (otra) puente.olvidarPermitidas();
    abierta = leido;
    for (const ruta of versiones.rutasDe(leido.clases)) puente.permitir(ruta, e);
    vigilar(raiz);
    // Primero, la ruta de los documentos de `Feedback/` con la de esta
    // máquina: la carpeta pudo haberse abierto antes en otra computadora,
    // o haberse movido, y todo lo que viene después la usa.
    const corregidos = entregaLib.corregirBase(raiz);
    if (corregidos) puente.anotar('feedback.ruta', { corregidos });
    // Lo que Claude marcó mientras la carpeta estaba cerrada.
    recogerHechos(raiz);
    vigilarEntrega(raiz);
    puente.alAbrirCarpeta(raiz);

    puente.anotar('carpeta.abierta', {
        clases: leido.clases.length,
        versiones: leido.clases.reduce((n, c) => n + c.versiones.length, 0),
        conAudioProcesado: leido.clases.filter(c => c.ultima && c.ultima.audioProcesado).length,
        ms: Date.now() - empezo
    });
    if (otra) puente.mandar('carpeta-cambia', { raiz: leido.raiz }, e);

    return {
        ok: true,
        raiz,
        clases: leido.clases.map(claseParaVentana),
        general: generalLib.leer(raiz)
    };
}

/**
 * Por qué la ventana que pregunta no puede elegir carpeta ahora, o `null`.
 *
 * La Mac puede siempre. Un remoto solo con la Mac vacía: con una abierta,
 * abrir otra le cortaba a la Mac el video a mitad de los pedidos de rango. Y
 * tampoco mientras alguien está abriendo una —la Mac, u otro remoto que pidió
 * primero—: dos que piden a la vez no se reparten la carpeta, gana el
 * primero, y el otro se entera de cuál quedó por `carpeta-cambia`.
 */
function porQueNoElige(e) {
    if (!(e && e.remoto)) return null;
    if (abierta) return 'La Mac ya tiene una carpeta abierta, y desde acá se sigue esa.';
    if (leyendo) return 'Se está abriendo una carpeta en este momento.';
    return null;
}

/**
 * El proxy o la liviana de un render: la que ya estaba, o una nueva con su
 * avance contado a quien la pidió.
 */
async function armarCopia(e, ruta, media, { motivo, evento, falla, yaHecho, armar, extra = {} }) {
    const hecho = yaHecho(ruta);
    if (hecho) return { ok: true, url: puente.permitir(hecho, e), proxy: true, reusado: true, media, ...extra };

    puente.mandar('proxy-avance', { ruta, pct: 0, motivo }, e);
    puente.anotar(evento, { codec: media.codec, pixFmt: media.pixFmt, ancho: media.anchoReal, dur: media.duracion });
    const r = await armar(ruta, media, pct => puente.mandar('proxy-avance', { ruta, pct, motivo }, e));
    puente.mandar('proxy-avance', { ruta, pct: 1, motivo, listo: true }, e);
    if (!r.ok) {
        puente.anotar(falla, { error: r.error });
        return { ok: false, error: `No se pudo preparar el video: ${r.error}` };
    }
    return { ok: true, url: puente.permitir(r.ruta, e), proxy: true, reusado: Boolean(r.reusado), media, ...extra };
}

/**
 * Lo que se le manda a un iPad o a un celular. El criterio es otro que el de
 * la ventana de la Mac: ahí la pregunta es si el reproductor entiende el
 * códec, y acá además cuánto pesa cruzar un túnel. Quién gana lo decide
 * `proxy.queMandar`, con la red que midió el remoto y el peso de este render.
 *
 * Lo que se decidió vuelve en `calidad`, para que el selector del iPad diga
 * qué está mirando: «automático» sin decir qué eligió no deja saber si lo que
 * se ve blando es la red o el render.
 */
function paraLaRed(e, ruta, media, red) {
    const pedido = red && typeof red === 'object' ? red : {};
    const nativo = proxy.abreSafari(media);
    const proxyHecho = nativo ? null : proxy.yaHecho(ruta);
    const decision = proxy.queMandar({
        caudalKbps: pedido.kbps,
        eleccion: pedido.eleccion,
        nativo,
        kbpsOriginal: media.kbps,
        kbpsProxy: proxy.kbpsDeArchivo(proxyHecho, media.duracion)
    });
    puente.anotar('video.red', {
        manda: decision.manda,
        eleccion: decision.eleccion,
        caudal: Number(pedido.kbps) || null,
        kbps: media.kbps || null,
        codec: media.codec
    });
    const calidad = { manda: decision.manda, eleccion: decision.eleccion, motivo: decision.motivo };

    if (decision.manda === 'original') {
        return { ok: true, url: puente.permitir(ruta, e), proxy: false, media, calidad };
    }
    if (decision.manda === 'proxy') {
        const falta = proxy.haceFalta(media);
        return armarCopia(e, ruta, media, {
            motivo: falta.hace ? falta.motivo : `Safari no abre ${(media.codec || 'ese codec').toUpperCase()} directo`,
            evento: 'proxy.arma',
            falla: 'proxy.falla',
            yaHecho: proxy.yaHecho,
            armar: proxy.armar,
            extra: { calidad }
        });
    }
    return armarCopia(e, ruta, media, {
        motivo: 'para mandarlo por la red',
        evento: 'proxy.liviano',
        falla: 'proxy.liviano-falla',
        yaHecho: proxy.yaHechoLiviano,
        armar: proxy.armarLiviano,
        extra: { calidad }
    });
}

function registrar(dependencias) {
    puente = { ...puente, ...dependencias };

    // ─── Abrir una carpeta ────────────────────────────────────────────

    puente.handle('elegir-carpeta', async () => {
        const r = await dialog.showOpenDialog(puente.ventanaPrincipal(), {
            properties: ['openDirectory'],
            buttonLabel: 'Revisar',
            message: 'Elegí la carpeta donde Claude deja los renders'
        });
        return r.canceled ? null : r.filePaths[0];
    });

    // A un remoto que no puede elegir se le contesta una lista vacía y no un
    // error: no es que algo salió mal, es que no hay nada que elegir.
    puente.handle('carpetas-recientes', e => {
        if (porQueNoElige(e)) return [];
        const { carpetasRecientes } = ajustesLib.leer();
        return carpetasRecientes.map(ruta => ({ ruta, existe: fs.existsSync(ruta) }));
    });

    puente.handle('olvidar-carpeta', (e, ruta) => ajustesLib.olvidarCarpeta(ruta).carpetasRecientes);

    /**
     * La de un remoto se abre con la ruta como la tiene escrita la Mac en sus
     * recientes, no como llegó: el cerco ya comprobó que es la misma carpeta
     * con los enlaces resueltos, pero la ventana de la Mac compara rutas como
     * texto. No se adopta si no tiene videos —el iPad no podría entrar, y la
     * Mac quedaría con una carpeta vacía que desde el iPad ya no se cambia—, y
     * no se anota en las recientes: sería escribir un ajuste de la Mac desde
     * la red, y ya está entre ellas.
     */
    puente.handle('abrir-carpeta', async (e, pedida) => {
        const remoto = Boolean(e && e.remoto);
        const no = porQueNoElige(e);
        if (no) return { ok: false, error: no };
        const raiz = remoto ? ajustesLib.leer().carpetasRecientes.find(c => confinar.mismaCarpeta(c, pedida)) : pedida;
        if (!raiz) return { ok: false, error: 'Esa no es una de las carpetas recientes de la Mac.' };

        const turno = ++aperturas;
        leyendo++;
        try {
            const r = await adoptar(raiz, e, {
                vale: leido => {
                    if (!remoto) return null;
                    if (turno !== aperturas) return 'La Mac abrió otra carpeta mientras se leía esta.';
                    if (!leido.clases.length) return 'En esa carpeta no hay videos. Reviewer busca los renders sueltos, no adentro de subcarpetas.';
                    return null;
                }
            });
            if (r.ok && !remoto) ajustesLib.recordarCarpeta(raiz);
            return r;
        } finally {
            leyendo--;
        }
    });

    puente.handle('carpeta-abierta', () => (abierta ? abierta.raiz : null));

    puente.handle('releer-carpeta', e => {
        if (!abierta) return { ok: false, error: 'La Mac no tiene ninguna carpeta abierta.' };
        return adoptar(abierta.raiz, e, {
            vale: leido => (!abierta || abierta.raiz !== leido.raiz ? 'La Mac cambió de carpeta mientras se leía.' : null)
        });
    });

    /**
     * Deja un video listo para reproducir y devuelve la url con la que pedirlo.
     *
     * Si hace falta proxy se arma acá y el avance viaja por `proxy-avance`: la
     * ventana lo muestra en el lugar del video, porque una espera de tres minutos
     * sin nada en pantalla se lee como una app colgada.
     *
     * `red` lo manda solo un remoto: lo que midió al conectarse y lo que eligió
     * el editor en el selector. La Mac no lo manda y, aunque lo mandara, no se
     * mira: la pregunta de la red es de los que miran por el túnel.
     */
    puente.handle('preparar-video', async (e, { ruta, red } = {}) => {
        const encontrado = versionAbierta(ruta);
        if (!encontrado) return { ok: false, error: 'Ese video no es de la carpeta abierta.' };

        const media = encontrado.version.media;
        if (!media.ok) return { ok: false, error: media.error };

        if (e && e.remoto) return paraLaRed(e, ruta, media, red);

        const falta = proxy.haceFalta(media);
        if (!falta.hace) {
            return { ok: true, url: puente.permitir(ruta, e), proxy: false, media };
        }
        return armarCopia(e, ruta, media, {
            motivo: falta.motivo,
            evento: 'proxy.arma',
            falla: 'proxy.falla',
            yaHecho: proxy.yaHecho,
            armar: proxy.armar
        });
    });

    /**
     * La forma de onda de una versión, resumida en baldes de 5 ms.
     *
     * Del ORIGINAL y no del proxy, como los cuadros: lo que hay que ver es el
     * audio que va a entregar Claude, no una recompresión.
     */
    puente.handle('forma-de-onda', async (e, ruta) => {
        const encontrado = versionAbierta(ruta);
        if (!encontrado) return { ok: false, error: 'Ese video no es de la carpeta abierta.' };
        const { version } = encontrado;
        if (version.edicion) return { ok: false, sinAudio: true, error: 'Una edición sin renderizar no tiene un audio que leer.' };
        if (!version.media.ok || !version.media.conAudio) return { ok: false, sinAudio: true, error: 'Este render no tiene audio.' };
        const r = await onda.calcular(ruta);
        if (!r.ok) puente.anotar('onda.falla', { error: r.error });
        return r;
    });

    /**
     * Entrega una edición lista para componer: el JSON leído y sus urls.
     *
     * Las urls se arman acá y no en la ventana porque habilitar una ruta en el
     * protocolo es un permiso, y los permisos se dan de este lado. Van en un
     * mapa aparte —ruta absoluta → url— en vez de metidas adentro de la
     * edición: las rutas que la ventana recibe son las del disco, y las urls
     * dependen de esta sesión del protocolo.
     *
     * Se relee del disco en cada apertura. Claude puede haber reescrito el
     * `edit.json` mientras la carpeta estaba abierta —es justamente lo que
     * pasa cuando rehace un tramo que el editor pidió cambiar— y abrir una foto
     * vieja mostraría el montaje de antes.
     */
    puente.handle('abrir-edicion', (e, ruta) => {
        const encontrado = versionAbierta(ruta);
        if (!encontrado) return { ok: false, error: 'Esa edición no es de la carpeta abierta.' };

        const empezo = Date.now();
        const leido = edicionLib.leer(path.dirname(ruta));
        if (!leido.ok) {
            puente.anotar('edicion.error', { error: leido.error });
            return { ok: false, error: leido.error };
        }

        const urls = {};
        for (const archivo of leido.edicion.archivos) urls[archivo] = puente.permitir(archivo, e);

        puente.anotar('edicion.abierta', {
            shots: leido.edicion.shots.length,
            escenas: Object.keys(leido.edicion.escenas).length,
            faltan: leido.faltan.length,
            ms: Date.now() - empezo
        });

        return { ok: true, edicion: leido.edicion, urls, faltan: leido.faltan };
    });

    // ─── El comentario general y sus referencias ──────────────────────
    //
    // Van acá y no en `main/comentarios.js`, aunque se llamen parecido: estos
    // dos son de la CARPETA —valen para todas las versiones de todas las
    // clases y viven en la raíz— y los otros son de un render. Es la misma
    // línea que separa `engine/general.js` de `engine/comentarios.js`.

    puente.handle('general-leer', () => (abierta ? generalLib.leer(abierta.raiz) : null));

    puente.handle('general-guardar', (e, texto) => {
        if (!abierta) return null;
        const r = generalLib.guardar(abierta.raiz, texto);
        puente.anotar('general.guarda', { vacio: !r.texto, rehechos: r.rehechos });
        return r;
    });

    puente.handle('referencias-agregar', async (e, { nombre, bytes, origen } = {}) => {
        if (!abierta) return null;
        const lista = referenciasLib.agregar(abierta.raiz, {
            nombre,
            bytes: bytes ? Buffer.from(bytes) : null,
            origen
        });
        generalLib.rehacerFeedbacks(abierta.raiz);
        return lista.map(r => ({ ...r, url: r.falta ? null : puente.permitir(r.ruta, e) }));
    });

    puente.handle('referencias-quitar', (e, file) => {
        if (!abierta) return null;
        const lista = referenciasLib.quitar(abierta.raiz, file);
        generalLib.rehacerFeedbacks(abierta.raiz);
        return lista.map(r => ({ ...r, url: r.falta ? null : puente.permitir(r.ruta, e) }));
    });

    /**
     * Junta todo el feedback por hacer en `Feedback/`, listo para entregar.
     *
     * Se relee el disco en vez de usar lo que la ventana tiene cargado: entre
     * que se abrió la carpeta y se exporta pueden haber pasado dos horas de
     * trabajo, y lo que se entrega tiene que ser lo que está escrito ahora.
     *
     * Primero se ponen al día los encargos, con el modelo que esté elegido en
     * este momento, y la ventana se va enterando de por cuál va: con un curso
     * entero son varios segundos por clase y sin aviso parecería colgado.
     */
    puente.handle('exportar-feedback', async (e, { clase } = {}) => {
        if (!abierta) return { ok: false, error: 'No hay ninguna carpeta abierta.' };

        const empezo = Date.now();
        const soloClase = clase || null;
        // Primero lo que Claude ya hizo: se resuelve, y no se le arma un
        // encargo ni entra al documento.
        const hechos = recogerHechos(abierta.raiz);
        const encargos = await exportarLib.encargosAlDia(abierta.raiz, abierta.clases, {
            soloClase,
            config: ajustesLib.llmActivo(),
            contextoDe,
            alAvanzar: avance => puente.mandar('exportar-avanza', avance, e)
        });
        const r = exportarLib.exportar(abierta.raiz, abierta.clases, { soloClase, contextoDe });
        vigilarEntrega(abierta.raiz);
        puente.anotar('feedback.exportado', {
            ok: r.ok,
            clases: r.clases || 0,
            comentarios: r.comentarios || 0,
            archivos: r.archivos || 0,
            encargosHechos: encargos.hechos,
            encargosFallados: encargos.fallados.length,
            ms: Date.now() - empezo
        });
        return { ...r, encargos, hechos: hechos.length };
    });

    puente.handle('referencias-listar', e => {
        if (!abierta) return [];
        return referenciasLib.listar(abierta.raiz).map(r => ({ ...r, url: r.falta ? null : puente.permitir(r.ruta, e) }));
    });

    puente.handle('elegir-referencias', async () => {
        const r = await dialog.showOpenDialog(puente.ventanaPrincipal(), {
            properties: ['openFile', 'multiSelections'],
            buttonLabel: 'Adjuntar',
            message: 'Imágenes, PDF o notas que Claude tenga que mirar'
        });
        return r.canceled ? [] : r.filePaths;
    });

    // ─── Mandar clases a la papelera ──────────────────────────────────
    //
    // Dos canales y no uno: entre preguntar y tirar, la ventana tiene que
    // soltar el video si lo que se va es lo que está reproduciendo, y eso solo
    // se puede hacer después del sí. Lo que se confirmó viaja como firma, y si
    // el disco cambió en el medio no se tira nada.

    const planDe = ({ ids, alcance } = {}) => borrado.plan(abierta.raiz, abierta.clases, {
        ids,
        alcance,
        ocupada: archivo => puente.audioOcupado(archivo)
    });

    puente.handle('borrar-plan', (e, pedido) => {
        if (!abierta) return { ok: false, error: 'No hay ninguna carpeta abierta.' };
        const p = planDe(pedido);
        if (p.problemas.length) return { ok: false, error: p.problemas.join(' ') };
        return {
            ok: true,
            texto: borrado.texto(p),
            firma: borrado.firma(p),
            versiones: p.clases.flatMap(c => c.versiones.map(v => v.ruta))
        };
    });

    puente.handle('borrar-ejecutar', async (e, { firma, ...pedido } = {}) => {
        if (!abierta) return { ok: false, error: 'No hay ninguna carpeta abierta.' };
        const p = planDe(pedido);
        if (p.problemas.length) return { ok: false, error: p.problemas.join(' ') };
        if (borrado.firma(p) !== firma) {
            return { ok: false, error: 'La carpeta cambió mientras confirmabas: no se tiró nada. Volvé a intentarlo y mirá la lista de nuevo.' };
        }

        // Las copias de la caché se piden antes de que el render se vaya
        // (ver `engine/copias.js`), y se tiran solo las de lo que se fue.
        const caches = new Map();
        for (const c of p.clases) {
            for (const v of c.versiones) {
                if (!v.edicion) caches.set(v.ruta, copias.de(v.ruta));
            }
        }

        const r = await borrado.ejecutar(p, ruta => shell.trashItem(ruta));
        const idas = new Set(r.versionesIdas);
        for (const ruta of idas) copias.tirar(caches.get(ruta) || []);
        // La carpeta abierta deja de nombrar lo que se fue en el acto, sin
        // esperar a que la ventana recargue: el vigía la compara contra el
        // disco y, si no, avisaría de «renders que ya no están» que se fueron
        // a propósito.
        if (idas.size) {
            for (const c of abierta.clases) {
                c.versiones = c.versiones.filter(v => !idas.has(v.ruta));
                c.ultima = c.versiones[c.versiones.length - 1];
            }
            abierta.clases = abierta.clases.filter(c => c.versiones.length);
        }

        puente.anotar('clases.borra', {
            alcance: p.alcance,
            clases: p.clases.length,
            versiones: idas.size,
            piezas: r.tiradas.length,
            comentarios: p.comentarios,
            ok: r.ok,
            error: r.fallo ? r.fallo.error : undefined
        });
        return { ok: r.ok, mensaje: borrado.resumen(r) };
    });
}

/**
 * La carpeta que se está mirando, con sus clases ya escaneadas, o `null`.
 *
 * Se la pasa `main.js` por el puente a quien la necesite —hoy el proceso de
 * audio, que trabaja sobre los renders de la carpeta abierta— en vez de que
 * ese módulo importe a este: ningún `main/` importa a otro.
 */
function carpetaAbierta() {
    return abierta ? { raiz: abierta.raiz, clases: abierta.clases } : null;
}

/**
 * Audio Pro reemplazó un render: se lo vuelve a medir y la ventana se entera.
 *
 * Lo llama `main/audio.js` por el puente, después de cada `rename`, procesado
 * o vuelto al original. Es lo que deja lo escaneado al día sin que nadie
 * tenga que releer el disco para compensar: la marca de «procesada» sale de la
 * misma medida que todo lo demás (`audio-proceso.esProcesada`), así que una
 * sola pasada de ffprobe dice qué es el render nuevo. Lo mismo que hace
 * borrar con la lista, pero con la versión que cambió en vez de una que se va.
 *
 * El aviso viaja aunque la versión ya no sea de la carpeta abierta —alguien
 * abrió otra mientras el lote seguía—: la ventana es la que sabe si lo tiene
 * puesto. Lleva la ficha del archivo nuevo, que es lo que le deja reconocer un
 * aviso repetido y no recargar el video por un archivo que ya tiene.
 *
 * Si ffprobe no puede leerlo, la medida vieja se queda —con ella se sigue
 * pudiendo reproducir— y la marca se apaga: decir «procesada» sin haberlo
 * leído sería inventarlo, y lo que decide si se puede volver a procesar mide
 * el render otra vez antes de tocarlo.
 */
async function versionReemplazada(ruta) {
    const media = await probe.medir(ruta);
    const procesado = audioProceso.esProcesada(media);
    if (!media.ok) puente.anotar('carpeta.remedir-falla', { error: media.error });
    const hallado = versionAbierta(ruta);
    if (hallado) {
        if (media.ok) hallado.version.media = media;
        hallado.version.audioProcesado = procesado;
    }
    puente.mandar('audio-reemplazado', {
        ruta,
        procesado,
        ficha: audioProceso.ficha(ruta),
        version: hallado ? versionParaVentana(hallado.version) : null
    });
}

module.exports = { registrar, contextoDe, carpetaAbierta, versionReemplazada };
