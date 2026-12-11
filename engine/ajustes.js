'use strict';
/**
 * ajustes.js — Las preferencias del editor, guardadas fuera de la carpeta de
 * renders.
 *
 * Viven en `~/Library/Application Support/Reviewer/ajustes.json` y no al lado de
 * los videos: a qué modelo local hablarle es una decisión de la máquina, no del
 * curso que se está revisando. Lo que sí es del curso —el comentario general—
 * viaja con la carpeta, y eso está en `general.js`.
 *
 * La escritura es atómica: un cierre a mitad de guardado no puede dejar el JSON
 * por la mitad y la app arrancando sin saber a qué modelo le hablaba.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const claude = require('./claude');
const workspace = require('./workspace');

/**
 * Los transportes para mejorar la redacción. El orden es el del selector.
 *
 * Los dos primeros son locales y `claude` no: ahí el texto del comentario sale
 * de la máquina. Va último a propósito, para que lo local siga siendo lo
 * primero que se ofrece, y la pantalla de Ajustes avisa de la diferencia.
 */
const PROVEEDORES = ['ollama', 'openai', 'claude'];

/**
 * Los fondos detrás del video. Negro es el de siempre; rojo hace saltar a la
 * vista un borde negro que sobre negro no se ve; gris neutro es para juzgar el
 * color, y con él la interfaz entera pasa a grises sin tinte.
 */
const FONDOS = ['negro', 'rojo', 'gris'];

/**
 * Las redes cuyo overlay de márgenes se puede elegir para un vertical. La
 * primera es la de fábrica.
 *
 * **Están duplicadas en `src/js/margenes.js`**, que es donde vive cómo es cada
 * una, por la misma razón que los anchos de `paneles.js`: la ventana no puede
 * importar del motor. `tests/margenes.test.js` falla si las dos listas dejan
 * de coincidir.
 */
const PLATAFORMAS = ['instagram', 'tiktok', 'youtube', 'platzi'];

/**
 * Cuántas carpetas de renders se recuerdan.
 *
 * Seis, y el tope se aplica al SANEAR: quien agregue una séptima no tiene que
 * acordarse de recortar, y un archivo escrito a mano con cuarenta tampoco puede
 * llenar la pantalla de arranque. Seis alcanza para los cursos que se están
 * revisando ahora, que es lo que esto es; caerse de la lista no pierde nada,
 * porque la carpeta sigue en el disco y el botón de siempre la vuelve a traer.
 */
const RECIENTES = 6;

/**
 * Hasta dónde se deja estirar cada columna de los costados.
 *
 * Los mínimos son el ancho abajo del cual la columna deja de servir para lo que
 * está: 170 px es lo que necesita un nombre de clase para que se lea algo más
 * que el número del principio, y 300 px es lo que mide el redactor con sus dos
 * botones al lado sin que se apilen. Los máximos no protegen a la columna sino
 * al video, que es la razón por la que se abre la app.
 *
 * **Están duplicados en `src/js/paneles.js` y tiene que ser así.** La ventana
 * no puede importar del motor —corre con `sandbox: true` y sin Node— y el
 * recorte tiene que pasar durante el arrastre, cuadro a cuadro, sin ir y volver
 * por el puente. Los dos recortes existen por razones distintas: el de la
 * ventana impide soltar el tirador en un ancho inservible, y este impide que un
 * `ajustes.json` escrito a mano —o venido de una pantalla mucho más grande—
 * abra la app con una columna de 2000 px tapando el render. Un test compara las
 * dos tablas, así que cambiar una sola falla en vez de desincronizarse callado.
 */
const ANCHOS = {
    clases: { minimo: 170, maximo: 420, porDefecto: 232 },
    comentarios: { minimo: 300, maximo: 620, porDefecto: 376 }
};

const DEFAULTS = {
    version: 1,
    carpetasRecientes: [],
    llm: {
        proveedor: 'ollama',
        // La configuración de cada transporte se conserva aunque no esté activo:
        // probar LM Studio y volver a Ollama no puede hacerte reescribir el
        // modelo que ya tenías elegido.
        ollama: { url: 'http://localhost:11434', modelo: null },
        openai: { url: 'http://localhost:1234/v1', modelo: null, apiKey: '' },
        // Sin url y sin clave, y eso es todo el punto: la sesión la tiene el CLI
        // de `claude`, que ya está autenticado en la máquina. Acá no se guarda
        // ninguna credencial, así que este archivo no gana un campo donde pueda
        // aparecer un token (ver `engine/claude.js`).
        claude: { modelo: claude.MODELO_POR_DEFECTO }
    },
    dictado: {
        // Por nombre y no por índice: el índice de avfoundation cambia cuando se
        // enchufa una webcam, y el micrófono elegido pasaría a ser otro sin que
        // nadie tocara nada.
        microfono: '',
        idioma: 'es',
        // Refinar lo dictado con el modelo local. Es de donde sale la puntuación
        // —el motor de voz no la pone— así que apagarlo deja el comentario en
        // minúscula y corrido. Se puede igual: con un modelo chico flojo, un
        // crudo sin puntuar es mejor que un refinado que resume.
        refinar: true
    },
    actualizaciones: {
        // Preguntarle al repo si hay una versión nueva al abrir la app. Encendido
        // porque una actualización que hay que ir a buscar a mano es una que
        // nadie instala, y la consulta son dos kilobytes contra GitHub.
        //
        // Se puede apagar, y no es por capricho: hay máquinas sin salida a
        // internet y editores que revisan con el wifi cortado a propósito. Ahí
        // la consulta no molesta —falla en silencio— pero tampoco sirve, y
        // poder apagarla es más honesto que dejarla intentando para siempre.
        alArrancar: true
    },
    taller: {
        /**
         * Cómo se enciende el worker de render: `solo` en cuanto Reviewer
         * encuentra el taller del curso, o `a-mano` desde la pestaña Render.
         *
         * Empezó al revés —apagado, por no usar media máquina porque alguien
         * abrió una carpeta para mirar un video— y se dio vuelta al primer
         * día de uso: el que abre esta app trabaja contra Claude todo el día,
         * y encontrarse el render apagado cada vez era una vuelta de más. El
         * worker además no cuesta nada mientras no hay trabajo: una pasada
         * de `step.py` cada quince segundos que no encuentra nada que hacer.
         *
         * Es una clave nueva y no la vieja `automatico` con otro valor por
         * defecto a propósito: `guardar` escribe el documento entero, así que
         * los ajustes de todos los que ya tenían la app dicen
         * `automatico: false` sin que nadie lo haya elegido. Con la clave
         * nueva, esos arrancan solos; con la vieja habrían quedado apagados.
         */
        arranque: 'solo',
        /**
         * El último taller que se encontró, para volver a él al abrir la app.
         *
         * Es lo que deja renderizar sin abrir ninguna carpeta para revisar:
         * la pestaña Render está desde la primera pantalla, y sin esto no
         * tendría de dónde sacar el curso. Se guarda la ruta del taller
         * mismo (`…/_claude_edit`) y no la de la carpeta abierta, porque es lo
         * que se busca; si al volver ya no está, se ignora.
         */
        ultimo: null,
        /**
         * El curso que se asignó a mano y que todavía no tiene taller.
         *
         * Es la otra mitad de `ultimo`: ahí va el taller cuando existe, acá la
         * carpeta del curso cuando Claude todavía no lo armó. Se guarda para no
         * perder la asignación al cerrar la app, que es lo que pasaría si
         * esperar fuera solo un reloj en memoria.
         */
        curso: null
    },
    /**
     * El fondo detrás del video, uno de `FONDOS`; si el overlay de márgenes
     * seguros está puesto, y qué red dibuja sobre un vertical, una de
     * `PLATAFORMAS` (ver `src/js/margenes.js`).
     */
    visor: { fondo: 'negro', margenes: false, plataforma: 'instagram' },
    /**
     * Las dos teclas que el editor puede cambiar, como texto normalizado.
     *
     * Por qué estas dos y no las demás está en `src/js/atajos.js`, que es
     * donde se usan: el resto de los atajos de la app son fijos y tienen una
     * tecla obvia, y estas dos no. `''` quiere decir «sin tecla», que es una
     * elección válida: el que no quiera oscurecer con el teclado la borra.
     *
     * Acá solo se comprueba la FORMA —modificadores conocidos y una tecla—, no
     * que la tecla esté libre. La tabla de ocupadas vive en la ventana, que es
     * la que puede avisar en el momento de elegir, y duplicarla acá sería
     * mantener dos listas para que el motor pudiera rechazar en silencio algo
     * que el editor ya eligió a sabiendas.
     */
    atajos: { cine: 'f', foco: 'u' },
    pantalla: {
        /**
         * A qué pantalla se mandó el render la última vez, por NOMBRE.
         *
         * Por nombre y no por el id del display, por lo mismo que el micrófono
         * se guarda por nombre: el id que da macOS sale del hardware y cambia
         * al reiniciar o al reconectar, así que un id guardado señala mañana a
         * otro monitor. El `label` —«Sidecar Display (AirPlay)», «Odyssey
         * G81SF»— sobrevive a desenchufar y volver a enchufar.
         *
         * Dos monitores del mismo modelo quedan indistinguibles y se elige el
         * primero. Es mejor que lo contrario: un id que apunta a cualquiera.
         *
         * Vacío quiere decir «nunca se eligió», no «apagada». Si está prendida
         * o no es de esta sesión y no se guarda: que la app abra sola una
         * ventana sin marco encima de otro monitor al arrancar es justo lo que
         * nadie pidió.
         */
        destino: ''
    },
    paneles: {
        /**
         * Si las dos columnas de los costados están a la vista.
         *
         * `true` es «se ve» y no «está colapsada», a propósito: la pregunta que
         * se hace al leer esto es siempre «¿qué se ve?», y con la clave al
         * revés cada lectura cuesta una negación —`colapsado: false` para decir
         * que está abierto— que es justo donde se cuela el error de dejar la
         * app arrancando con todo cerrado.
         *
         * Se guarda porque es una postura de trabajo y no una acción: el que
         * revisa con los dos paneles cerrados y el iPad al lado los quiere
         * cerrados también mañana, y volver a cerrarlos en cada arranque es
         * recordarle a la app algo que ya le dijo.
         */
        clases: true,
        comentarios: true,
        /** Si la forma de onda bajo el video está a la vista (⌘B). */
        onda: true,
        /**
         * Cuánto ancho se le dio a cada columna, en píxeles.
         *
         * Se guarda por lo mismo que el plegado: el que revisa con nombres de
         * clase largos ensancha la izquierda una vez y la quiere así mañana.
         */
        anchoClases: ANCHOS.clases.porDefecto,
        anchoComentarios: ANCHOS.comentarios.porDefecto
    },
    /**
     * Reviewer como servicio: lo que pasa sin ventana.
     *
     * Abrir al encender la Mac NO está acá: lo sabe macOS, y el editor lo
     * puede sacar desde Ajustes del Sistema sin pasar por la app. Una copia
     * guardada acá diría «sí» el día que él lo sacó desde allá.
     */
    servicio: {
        /**
         * Cerrar la ventana deja la app en la barra de menú, sin ícono en el
         * Dock. Apagado, cerrar la ventana cierra Reviewer.
         *
         * Encendido de fábrica porque es lo que ya pasaba —en macOS cerrar la
         * ventana nunca cerró la app, y el servidor seguía prendido—, solo que
         * a escondidas: un proceso sin ventana que le sirve la carpeta al
         * iPad. Con el ícono en la barra eso deja de ser invisible. Apagarlo
         * es para el que prefiere que cerrar sea cerrar, y en ese caso se
         * cierra de verdad, servidor incluido: quedarse en el Dock sin ventana
         * era la mitad de un servicio, sin el menú para manejarlo.
         */
        quedarseEnLaBarra: true,
        /**
         * El servidor para el iPad estaba prendido, y al arrancar se prende
         * solo. Lo escribe el interruptor —el de la ventana o el de la barra—
         * cuando el editor lo prende o lo apaga, nunca el cierre de la app:
         * salir apaga el servidor y no por eso quiere decir «no lo quiero».
         *
         * Apagado de fábrica: abrir un puerto en la red es algo que el editor
         * tiene que haber hecho alguna vez a mano.
         */
        servidorPrendido: false
    }
};

/**
 * Dónde viven los ajustes.
 *
 * `REVIEWER_AJUSTES` es para levantar una segunda instancia —con su propio
 * `--user-data-dir`— sin que lea ni escriba las preferencias del editor: sin
 * esto prendería el servidor, el worker de render y la carpeta de ayer de la
 * instancia de verdad. Un `HOME` falso no es la alternativa: macOS guarda en
 * el `HOME` el llavero, los permisos y los ítems de inicio.
 */
function archivo() {
    if (process.env.REVIEWER_AJUSTES) return path.resolve(process.env.REVIEWER_AJUSTES);
    return path.join(os.homedir(), 'Library', 'Application Support', 'Reviewer', 'ajustes.json');
}

function texto(valor, porDefecto) {
    return typeof valor === 'string' && valor.trim() ? valor.trim() : porDefecto;
}

/**
 * Un ancho de columna recortado a lo que esa columna admite.
 *
 * Solo números, sin `Number(valor)`: `null` y `''` se convierten en 0, así que
 * una clave vacía terminaría recortada al mínimo —una columna angosta que nadie
 * pidió— en vez de volver al ancho de fábrica, que es lo que una clave sin
 * valor quiere decir.
 */
/**
 * Un atajo guardado, comprobado de forma. `''` es válido: es «sin tecla».
 *
 * Lo que puede llegar acá es un `ajustes.json` escrito a mano, así que lo que
 * se cuida es que la ventana no tenga que desconfiar de lo que lee: o es un
 * descriptor con la forma que `src/js/atajos.js` sabe comparar, o es el de
 * fábrica. Una cadena rara no se arregla ni se recorta —`"Ctrl-Alt-F"` no es
 * medio atajo, es ninguno— porque un atajo a medias es el que no anda y nadie
 * sabe por qué.
 *
 * `undefined` vuelve al de fábrica y `''` se respeta: la diferencia es la que
 * separa «no se eligió nunca» de «se eligió no tener tecla».
 */
function atajo(valor, porDefecto) {
    if (valor === '') return '';
    if (typeof valor !== 'string') return porDefecto;
    return /^(?:(?:meta|ctrl|alt|shift)\+)*(?:[a-z0-9]|f(?:[1-9]|1[0-2]))$/.test(valor)
        ? valor
        : porDefecto;
}

function ancho(cual, valor) {
    const limites = ANCHOS[cual];
    const n = typeof valor === 'number' ? Math.round(valor) : NaN;
    if (!Number.isFinite(n)) return limites.porDefecto;
    return Math.max(limites.minimo, Math.min(n, limites.maximo));
}

/** Un objeto con TODAS las claves, venga lo que venga del disco. */
function sanear(crudo) {
    const llm = (crudo && crudo.llm) || {};
    const dictado = (crudo && crudo.dictado) || {};
    const updates = (crudo && crudo.actualizaciones) || {};
    const taller = (crudo && crudo.taller) || {};
    const pantalla = (crudo && crudo.pantalla) || {};
    const paneles = (crudo && crudo.paneles) || {};
    const atajos = (crudo && crudo.atajos) || {};
    const servicio = (crudo && crudo.servicio) || {};
    const recientes = (crudo && Array.isArray(crudo.carpetasRecientes) ? crudo.carpetasRecientes : [])
        .filter(d => typeof d === 'string' && d);

    return {
        version: DEFAULTS.version,
        // Sin repetidas y hasta el tope, decidido acá y no en quien guarda. Que
        // la carpeta siga existiendo NO se comprueba: un disco externo se
        // enchufa y se desenchufa, así que un "no está" escrito hoy es mentira
        // mañana. Eso se le pregunta al disco cuando la pantalla se abre.
        carpetasRecientes: [...new Set(recientes)].slice(0, RECIENTES),
        llm: {
            proveedor: PROVEEDORES.includes(llm.proveedor) ? llm.proveedor : DEFAULTS.llm.proveedor,
            ollama: {
                url: texto(llm.ollama && llm.ollama.url, DEFAULTS.llm.ollama.url),
                modelo: texto(llm.ollama && llm.ollama.modelo, null)
            },
            openai: {
                url: texto(llm.openai && llm.openai.url, DEFAULTS.llm.openai.url),
                modelo: texto(llm.openai && llm.openai.modelo, null),
                // Un endpoint local no pide clave y uno remoto sí. Se guarda
                // porque sin ella la función no existe para quien apunta a un
                // servicio con auth, y esto no es un secreto de otra persona:
                // es la Mac del editor, en el mismo archivo que sus preferencias.
                apiKey: typeof (llm.openai && llm.openai.apiKey) === 'string' ? llm.openai.apiKey : ''
            },
            claude: {
                // Un modelo que no está en la lista se descarta en vez de
                // viajar al CLI: lo que se guarda acá es un alias que `--model`
                // tiene que entender, y un archivo editado a mano con cualquier
                // cosa adentro fallaría recién al refinar, con un error del CLI
                // en vez de un desplegable con lo que sí hay.
                modelo: claude.MODELOS.some(m => m.id === (llm.claude && llm.claude.modelo))
                    ? llm.claude.modelo
                    : DEFAULTS.llm.claude.modelo
            }
        },
        dictado: {
            microfono: typeof dictado.microfono === 'string' ? dictado.microfono : '',
            idioma: texto(dictado.idioma, DEFAULTS.dictado.idioma),
            refinar: dictado.refinar !== false
        },
        actualizaciones: {
            // `!== false` y no `Boolean(...)`: un archivo viejo —escrito antes de
            // que este ajuste existiera— no tiene la clave, y con `Boolean` la
            // comprobación quedaría apagada para todos los que ya tenían la app
            // instalada, que son justo los que necesitan enterarse.
            alArrancar: updates.alArrancar !== false
        },
        taller: {
            // Cualquier cosa que no sea `a-mano` es `solo`, incluida la
            // ausencia de la clave y la clave vieja `automatico`, que ya no
            // se lee (ver DEFAULTS).
            arranque: taller.arranque === 'a-mano' ? 'a-mano' : 'solo',
            ultimo: typeof taller.ultimo === 'string' && taller.ultimo ? taller.ultimo : null,
            curso: typeof taller.curso === 'string' && taller.curso ? taller.curso : null
        },
        pantalla: {
            // No se comprueba que esa pantalla exista, igual que no se comprueba
            // que las carpetas recientes sigan en el disco: un monitor se
            // desenchufa y se vuelve a enchufar, así que un «ya no está» escrito
            // hoy es mentira mañana. Eso se le pregunta a `screen` cuando el
            // desplegable se pinta.
            destino: typeof pantalla.destino === 'string' ? pantalla.destino : ''
        },
        visor: {
            fondo: FONDOS.includes(crudo && crudo.visor && crudo.visor.fondo) ? crudo.visor.fondo : 'negro',
            margenes: (crudo && crudo.visor && crudo.visor.margenes) === true,
            plataforma: PLATAFORMAS.includes(crudo && crudo.visor && crudo.visor.plataforma)
                ? crudo.visor.plataforma
                : PLATAFORMAS[0]
        },
        atajos: {
            cine: atajo(atajos.cine, DEFAULTS.atajos.cine),
            foco: atajo(atajos.foco, DEFAULTS.atajos.foco)
        },
        paneles: {
            // `!== false` por lo mismo que `alArrancar`: un `ajustes.json`
            // escrito antes de que esta clave existiera no la tiene, y leer la
            // ausencia como «colapsado» abriría la app sin paneles en todas las
            // instalaciones que ya están en la calle — sin nada en pantalla que
            // explique por qué, porque es exactamente el estado al que se llega
            // apretando ⌘S y ⌘E.
            clases: paneles.clases !== false,
            comentarios: paneles.comentarios !== false,
            onda: paneles.onda !== false,
            anchoClases: ancho('clases', paneles.anchoClases),
            anchoComentarios: ancho('comentarios', paneles.anchoComentarios)
        },
        servicio: {
            quedarseEnLaBarra: servicio.quedarseEnLaBarra !== false,
            // `=== true` y no `!== false`, al revés que el de arriba: lo que
            // falta o no se entiende tiene que dejar el puerto cerrado.
            servidorPrendido: servicio.servidorPrendido === true
        }
    };
}

function leer() {
    let crudo = null;
    try {
        crudo = JSON.parse(fs.readFileSync(archivo(), 'utf8'));
    } catch (e) {
        // Sin archivo o con un archivo roto se arranca con lo de fábrica: unos
        // ajustes ilegibles no pueden dejar sin poder comentar.
    }
    return sanear(crudo);
}

function guardar(datos) {
    const limpio = sanear(datos);
    workspace.writeJson(archivo(), limpio);
    return limpio;
}

/**
 * Mezcla un parche sobre el documento, un nivel adentro de cada sub-objeto.
 *
 * Dos niveles y no más, porque el documento tiene dos: arriba están los grupos
 * (`llm`, `dictado`, `paneles`…) y adentro las claves. Así
 * `{ paneles: { clases: false } }` deja `paneles.comentarios` como estaba, que
 * es lo que uno espera al escribir eso, y `{ llm: { claude: {...} } }` cambia
 * el transporte de Claude entero sin tocar el de Ollama.
 *
 * Lo que NO se mezcla, y es a propósito: los arrays se reemplazan. La única
 * que hay es `carpetasRecientes`, y para esa el orden es el dato —primera es
 * la última abierta—, así que fundirla elemento por elemento no querría decir
 * nada. Quien la toca usa `recordarCarpeta`/`olvidarCarpeta`, que saben eso.
 */
function fundir(base, parcial) {
    const salida = { ...base };
    for (const [clave, valor] of Object.entries(parcial || {})) {
        const esObjeto = v => v && typeof v === 'object' && !Array.isArray(v);
        salida[clave] = esObjeto(base[clave]) && esObjeto(valor)
            ? { ...base[clave], ...valor }
            : valor;
    }
    return salida;
}

/**
 * Cambia unas pocas claves sin tocar el resto, y devuelve el documento entero.
 *
 * Es lo único que la ventana puede hacer con este archivo, y por eso el merge
 * se hace contra `leer()` y no contra lo que el llamador crea que había. Antes
 * la ventana mandaba el documento completo y cinco módulos distintos lo
 * armaban cada uno sobre su copia cacheada: dos escrituras en vuelo —plegar un
 * panel y elegir una pantalla, que es un gesto de dos segundos— y una de las
 * dos se perdía sin dejar rastro.
 *
 * Que `guardar` pase por `sanear` sigue valiendo igual: un parche con basura
 * adentro no puede dejar el archivo con una clave que la app no sepa leer.
 */
function parchear(parcial) {
    return guardar(fundir(leer(), parcial));
}

/** Deja una carpeta primera en la lista de recientes. */
function recordarCarpeta(ruta) {
    if (!ruta) return leer();
    const actual = leer();
    const sinEsta = actual.carpetasRecientes.filter(d => d !== ruta);
    return guardar({ ...actual, carpetasRecientes: [ruta, ...sinEsta] });
}

function olvidarCarpeta(ruta) {
    const actual = leer();
    return guardar({
        ...actual,
        carpetasRecientes: actual.carpetasRecientes.filter(d => d !== ruta)
    });
}

// ─── Por la red ───────────────────────────────────────────────────────

/** Viaja tal cual: la ventana lo necesita para pintarse. */
const SALE = 'sale';
/**
 * Viaja el valor de fábrica y no el de esta Mac. Es para lo que el arranque de
 * la ventana lee sin preguntar —`estado.ajustes.dictado.microfono`— y que por
 * la red no sirve para nada: la forma tiene que estar o la ventana explota, el
 * dato de la Mac no tiene por qué.
 */
const DE_FABRICA = 'de-fabrica';
/** No viaja: ni la clave. */
const NO_SALE = 'no-sale';
/**
 * No viaja, y además es una credencial: `main/servidor.js` busca su valor en
 * todo lo que manda por la red y no deja salir el mensaje que lo traiga (ver
 * `secretos`). Así una credencial no depende de que este archivo sea el único
 * camino por el que alguien la pueda mandar.
 */
const SECRETO = 'secreto';

/**
 * Qué de los ajustes sale por la red, clave por clave.
 *
 * Es una lista de lo que SALE y no de lo que se calla: una clave nueva que
 * nadie anotó acá no viaja. Y no queda en silencio, porque
 * `tests/remoto-seguridad.test.js` recorre `DEFAULTS` entero y falla si hay una
 * clave sin anotar, o una con nombre de credencial —`apiKey`, `token`,
 * `password`…— que no esté marcada `SECRETO`. Agregar un secreto es tener que
 * decidir acá qué hacer con él.
 *
 * Un grupo con una sola regla la aplica a todo lo de adentro, también a lo que
 * se le agregue mañana. Los que viajan van clave por clave por eso mismo.
 */
const POR_LA_RED = {
    version: SALE,
    // Rutas de la Mac, y por la red no se ofrecen: un remoto se suma a la
    // carpeta abierta y no elige otra.
    carpetasRecientes: NO_SALE,
    llm: {
        proveedor: NO_SALE,
        ollama: NO_SALE,
        openai: { url: NO_SALE, modelo: NO_SALE, apiKey: SECRETO },
        claude: NO_SALE
    },
    dictado: DE_FABRICA,
    actualizaciones: DE_FABRICA,
    taller: NO_SALE,
    pantalla: NO_SALE,
    visor: { fondo: SALE, margenes: SALE, plataforma: SALE },
    atajos: { cine: SALE, foco: SALE },
    paneles: { clases: SALE, comentarios: SALE, onda: SALE, anchoClases: SALE, anchoComentarios: SALE },
    servicio: NO_SALE
};

function segunLaTabla(tabla, valor, fabrica) {
    const salida = {};
    for (const [clave, regla] of Object.entries(tabla)) {
        const v = valor && typeof valor === 'object' ? valor[clave] : undefined;
        const f = fabrica && typeof fabrica === 'object' ? fabrica[clave] : undefined;
        if (regla === SALE) salida[clave] = structuredClone(v);
        else if (regla === DE_FABRICA) salida[clave] = structuredClone(f);
        else if (regla && typeof regla === 'object') {
            const adentro = segunLaTabla(regla, v, f);
            if (Object.keys(adentro).length) salida[clave] = adentro;
        }
    }
    return salida;
}

/** Lo que de estos ajustes puede ver una ventana abierta por la red. */
function paraLaRed(ajustes) {
    return segunLaTabla(POR_LA_RED, ajustes, DEFAULTS);
}

/**
 * Los valores de las claves `SECRETO`, para que el servidor los busque en lo
 * que manda.
 *
 * Solo los de ocho caracteres o más: una clave de dos letras no es una
 * credencial que valga ese nombre, y buscarla en cada mensaje encontraría
 * cualquier palabra que la contenga y dejaría al iPad sin poder leer nada.
 */
function secretos(ajustes) {
    const salida = [];
    const recorrer = (tabla, valor) => {
        for (const [clave, regla] of Object.entries(tabla)) {
            const v = valor && typeof valor === 'object' ? valor[clave] : undefined;
            if (regla === SECRETO && typeof v === 'string' && v.length >= 8) salida.push(v);
            else if (regla && typeof regla === 'object') recorrer(regla, v);
        }
    };
    recorrer(POR_LA_RED, ajustes);
    return salida;
}

/** La configuración del transporte activo, aplanada para `llm.js`. */
function llmActivo(ajustes) {
    const a = ajustes || leer();
    const proveedor = a.llm.proveedor;
    const config = a.llm[proveedor] || {};
    return { proveedor, url: config.url, modelo: config.modelo, apiKey: config.apiKey || '' };
}

module.exports = {
    PROVEEDORES,
    FONDOS,
    PLATAFORMAS,
    RECIENTES,
    ANCHOS,
    DEFAULTS,
    archivo,
    sanear,
    leer,
    guardar,
    fundir,
    parchear,
    recordarCarpeta,
    olvidarCarpeta,
    llmActivo,
    SALE,
    DE_FABRICA,
    NO_SALE,
    SECRETO,
    POR_LA_RED,
    paraLaRed,
    secretos
};
