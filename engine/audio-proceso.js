'use strict';
/**
 * audio-proceso.js — Pasar una clase aprobada por Audio Pro: qué, dónde y en
 * qué orden.
 *
 * El proceso es el mismo del panel de Premiere sobre una secuencia, pero sobre
 * un render terminado: se saca el audio, lo limpia Adobe Podcast, se lo alinea
 * con el original —Adobe recorta el silencio del principio—, se masteriza con
 * la cadena de Audio Pro y se vuelve a juntar con el video, copiado sin
 * recodificar. La imagen queda idéntica a la aprobada; lo único que cambia es
 * el sonido.
 *
 * **Se procesa la clase entera y por eso va al final.** Adobe limpia todo lo
 * que no sea voz: una clase con música sale sin música. Se usa con la versión
 * aprobada y sin efectos, y la música se suma después.
 *
 * **El resultado reemplaza al render, con el mismo nombre y la misma
 * versión.** Es lo que pidió el editor: la clase sigue siendo la v4 y se abre
 * desde el mismo renglón. Si Claude entrega una v5, esa se procesa aparte.
 *
 * **El audio original se guarda siempre, y no por el botón de antes y
 * después.** Con el render reemplazado, procesarlo otra vez le mandaría a
 * Adobe un audio que ya pasó por Adobe, y eso se degrada en cada vuelta. Así
 * que antes de tocar nada se copia el audio del render a `voz-original.m4a`,
 * y de ahí parte todo lo demás: la extracción, el «antes» y volver al
 * original. Sale gratis porque el audio de un render ya es AAC y se copia el
 * stream tal cual, sin recodificar: pesa poco, tarda nada y es el mismo audio
 * bit a bit.
 *
 * **La marca va adentro del archivo, y se cae sola.** El armado le pone un
 * nombre a la pista de audio (`MARCA_DEL_AUDIO`), y «esta versión tiene el
 * audio procesado» quiere decir que el render que hay hoy en el disco lo
 * lleva. Viaja con el archivo: sobrevive a copiarlo con el Finder, a una nube
 * que le cambia la fecha, a un disco que la redondea y a que alguien borre
 * `.audiopro/`. Y se cae sola: si Claude entrega otro corte con el mismo
 * nombre, el archivo nuevo no la lleva y la clase vuelve a figurar sin
 * procesar sin que nadie tenga que acordarse de borrar nada. Una marca que
 * hubiera que borrar a mano es una marca que miente el día que alguien se
 * olvida, y lo que miente es justo lo caro: daría por terminada una clase con
 * la voz cruda.
 *
 * **El reemplazo es un `rename` y nada más.** El video nuevo se arma en la
 * carpeta de trabajo, se revisa, y recién entonces pasa a ocupar el lugar del
 * render. Nunca se escribe encima del render: un ffmpeg cortado a la mitad
 * dejaría al editor sin la entrega aprobada. La carpeta de trabajo está al
 * lado de los renders, así que el `rename` es dentro del mismo volumen y o
 * pasa entero o no pasa.
 *
 * Acá no se corre nada: esto decide qué clases se pueden procesar, dónde va
 * cada archivo, desde qué etapa se sigue, si el resultado sirve y con qué
 * argumentos se llama a ffmpeg. Quien llama a ffmpeg y a Adobe es
 * `main/audio.js`. La separación es la que permite probar el orden de las
 * etapas, la marca y el reemplazo sin subir nada a Adobe.
 */

const fs = require('fs');
const path = require('path');

const workspace = require('./workspace');

/**
 * Las etapas, en orden.
 *
 * Están separadas porque cada una se puede retomar: la cara es `adobe` —sube
 * el audio y gasta créditos— y el estado guarda su `trackId` para que cerrar
 * la app a mitad no la vuelva a pagar.
 *
 * **`entregar` es una sola: arma, revisa y reemplaza.** Fueron tres —armar,
 * verificar, publicar— y el armado quedaba guardado con su nombre entre una y
 * otra. Publicar es un `rename` que se lleva ese archivo al lugar del render,
 * así que lo guardado desaparecía justo al terminar, y la etapa que lo había
 * dejado volvía a figurar pendiente: tres clases se rearmaron y reemplazaron
 * su render cada cinco segundos hasta que alguien cerró la app. Ahora el
 * armado solo existe como temporal adentro de `entregar` y no hay nada de
 * esa etapa que se pueda dar por hecho a medias. Si la app se cierra en el
 * medio se rehace el remux, que son segundos y no pasa por Adobe.
 */
const ETAPAS = ['extraer', 'adobe', 'alinear', 'masterizar', 'entregar'];

/** Cómo se llama cada etapa en la ventana. */
const NOMBRES = {
    extraer: 'Sacando el audio',
    adobe: 'En Adobe',
    alinear: 'Alineando',
    masterizar: 'Masterizando',
    entregar: 'Armando y revisando',
    listo: 'Listo',
    error: 'Error',
    'sin-sesion': 'Esperando la sesión de Adobe',
    'sin-creditos': 'Esperando créditos'
};

/**
 * Cuánto de la clase entera es cada etapa, para la barra de avance. Suman 100.
 *
 * Son lo que tarda cada una en una clase de diez a veinte minutos, a ojo y
 * redondeado: Adobe es más de la mitad —subir, esperar la cola, bajar—, el
 * masterizado son varias pasadas de ffmpeg, la entrega es un remux y una
 * medida, y sacar el audio y alinear son segundos. No tienen que ser exactos.
 * Lo que la barra promete es decir en qué va y moverse siempre para adelante;
 * con cinco escalones iguales, una clase que pasó la extracción en dos
 * segundos marcaría 20 % y después se quedaría quieta diez minutos en Adobe.
 */
const PESOS = { extraer: 4, adobe: 50, alinear: 6, masterizar: 25, entregar: 15 };

/**
 * Cuánto lleva una clase, de 0 a 100, estando en `etapa` y con `fraccion` de
 * esa etapa hecha.
 *
 * Lo de antes cuenta entero aunque se haya hecho en otra corrida: una clase
 * que se retoma en el masterizado ya tiene Adobe pagado, y la barra arranca
 * desde ahí y no desde cero.
 */
function avance(etapa, fraccion = 0) {
    const i = ETAPAS.indexOf(etapa);
    if (i < 0) return 0;
    const antes = ETAPAS.slice(0, i).reduce((suma, e) => suma + PESOS[e], 0);
    const f = Math.min(1, Math.max(0, Number(fraccion) || 0));
    return Math.round(antes + PESOS[etapa] * f);
}

/**
 * Cuánto de la etapa de Adobe se puede dar por hecho, de 0 a 1.
 *
 * Adobe no dice cuánto le falta: contesta «todavía no» hasta que contesta
 * «listo». Lo que sí se sabe es en qué paso está —subiendo, procesando,
 * bajando— y cuánto hace que procesa. La espera se estima con una curva que
 * se acerca al final sin llegar nunca: avanza rápido al principio y se va
 * frenando, en vez de clavarse en un 95 % inventado cuando Adobe tarda más
 * de lo previsto. `phonos` informa un porcentaje propio, pero contra su plazo
 * máximo de 45 minutos, y con eso una clase que tarda cinco se ve en 11 %.
 *
 * El ritmo supuesto es un cuarto de la duración del audio, con un piso de un
 * minuto: es el orden de lo que tarda Adobe con clases de este largo, y si se
 * equivoca solo cambia qué tan rápido se acerca la barra al final, no que
 * llegue.
 *
 * @param {string} paso el que informa `phonos`: 'subiendo', 'procesando', 'descargando', 'listo'
 * @param {number} msProcesando cuánto hace que Adobe está procesando
 * @param {number} duracionSeg lo que dura el audio de la clase
 */
function fraccionDeAdobe(paso, msProcesando = 0, duracionSeg = 0) {
    if (paso === 'listo') return 1;
    if (paso === 'descargando') return 0.92;
    if (paso === 'procesando') {
        const ritmoMs = Math.max(60_000, (Number(duracionSeg) || 0) * 1000 / 4);
        return 0.15 + 0.75 * (1 - Math.exp(-Math.max(0, msProcesando) / ritmoMs));
    }
    return paso === 'subiendo' ? 0.05 : 0;
}

/**
 * Cuánto se tolera que el audio se corra del video, en segundos.
 *
 * Un cuadro a 30 fps son 33 ms. Medio cuadro es el límite de lo que no se nota
 * mirando a alguien hablar, y es mucho más de lo que esta cadena puede llegar
 * a correr: si se pasa de acá, algo falló y no hay que entregarlo.
 */
const DESFASE_MAXIMO = 0.017;

/** Cuánto puede alejarse el volumen final del que pidió el preset, en LU. */
const TOLERANCIA_LUFS = 1;

// ─── Dónde va cada cosa ───────────────────────────────────────────────

/**
 * Dónde va cada archivo de una clase.
 *
 * El trabajo queda en `<raiz>/.audiopro/<render>/` y se conserva a propósito:
 * el audio original es lo único que permite volver atrás o procesar de nuevo
 * sin pasar por Adobe algo ya procesado, y lo de Adobe evita pagarlo otra vez.
 * Es el mismo criterio del panel.
 *
 * La carpeta lleva el nombre del archivo entero, con la extensión: `Clase 03
 * v4.mp4` y `Clase 03 v4.mov` son dos renders y no pueden compartir el audio
 * original.
 */
function rutas(raiz, archivoRender) {
    const trabajo = path.join(raiz, workspace.AUDIO_TRABAJO_DIR, workspace.slug(archivoRender) || 'clase');
    const ext = path.extname(archivoRender) || '.mp4';
    // El master va en su propia subcarpeta porque la cadena de Audio Pro
    // nombra su salida con el nombre del archivo que entró: con `original.wav`
    // adentro de la misma carpeta, escribiría encima de lo que está leyendo.
    const masterDir = path.join(trabajo, 'master');
    return {
        trabajo,
        render: path.join(raiz, archivoRender),
        vozOriginal: path.join(trabajo, 'voz-original.m4a'),
        original: path.join(trabajo, 'original.wav'),
        adobeCrudo: path.join(trabajo, 'adobe.raw.wav'),
        adobe: path.join(trabajo, 'adobe.wav'),
        masterDir,
        master: path.join(masterDir, 'original.wav'),
        reporte: path.join(trabajo, 'master.json'),
        estado: path.join(trabajo, 'estado.json'),
        // Con la extensión del render porque ffmpeg elige el contenedor por
        // el nombre: un `.mov` armado como `.mp4` cambiaría de formato al
        // reemplazarlo, y un ProRes ni siquiera entra en MP4. Con este nombre
        // no se escribe nunca: el armado va a su `temporal` y de ahí al lugar
        // del render. Si aparece, lo dejó una versión de antes.
        armado: path.join(trabajo, `armado${ext}`),
        vuelta: path.join(trabajo, `vuelta${ext}`)
    };
}

// ─── La marca ─────────────────────────────────────────────────────────

/**
 * Lo que lleva escrito la pista de audio de un render procesado.
 *
 * Va en el nombre de la pista (`handler_name`) y no en el comentario del
 * archivo porque es una propiedad del audio: volver al original copia la
 * pista de `voz-original.m4a` y la marca se va con la pista vieja.
 */
const MARCA_DEL_AUDIO = 'Reviewer Audio Pro';

/**
 * ¿El render que midió `media-probe` tiene el audio procesado?
 *
 * Es la única respuesta a esa pregunta. El escaneo la trae gratis —ffprobe ya
 * lee las pistas para saber el códec— y con eso se pinta la lista. Quien va a
 * escribir sobre el render la vuelve a medir en ese momento (`audio-clase.js`
 * y volver al original): el escaneo es de cuando se abrió la carpeta, y un
 * render pisado en su lugar, con el mismo nombre, no despierta al vigía.
 *
 * @param {object} media lo que devolvió `media-probe.medir`
 */
function esProcesada(media) {
    return Boolean(media && media.ok) && media.audioHandler === MARCA_DEL_AUDIO;
}

/**
 * La ficha de un archivo: lo que cambia cuando alguien lo reemplaza.
 *
 * Tamaño y fecha, y no un hash del contenido, por lo mismo que la clave de los
 * proxies: un hash de un render de 2 GB es leerlo entero cada vez que se lo
 * mira, y un render nuevo nunca sale con el mismo tamaño y la misma fecha al
 * milisegundo que el viejo.
 *
 * Sirve para dos cosas que la marca no cubre: reconocer el original, que no
 * lleva marca porque es la entrega de Claude tal cual, y saber que el render
 * no cambió mientras una clase pasaba por Adobe.
 */
function ficha(ruta) {
    try {
        const st = fs.statSync(ruta);
        return st.isFile() ? { bytes: st.size, mtime: Math.round(st.mtimeMs) } : null;
    } catch (e) {
        return null;
    }
}

function coincide(a, b) {
    return Boolean(a && b) && a.bytes === b.bytes && a.mtime === b.mtime;
}

/**
 * Qué es, para el trabajo guardado, el render que hay hoy en el disco.
 *
 * - `procesada`: lleva la marca. Lo guardado le sirve, y reprocesarla parte
 *   de `voz-original.m4a`, nunca del render.
 * - `original`: no la lleva y es el que tiene el audio original (`fuente`),
 *   sea el que entregó Claude o el que dejó «volver al audio original». Lo
 *   guardado le sirve.
 * - `otro`: ni una cosa ni la otra —Claude entregó otro corte con el mismo
 *   nombre, o el archivo ya no está—. Lo guardado es de otro video: su audio
 *   original no calza con esta imagen y lo de Adobe tampoco.
 *
 * @param {object} estado el de `leerEstado`
 * @param {{bytes:number, mtime:number}|null} actual la ficha del render
 * @param {boolean} marcada lo que dijo `esProcesada` del render
 */
function situacion(estado, actual, marcada) {
    if (!actual) return 'otro';
    if (marcada) return 'procesada';
    return coincide(estado && estado.fuente, actual) ? 'original' : 'otro';
}

/** Las etapas como las guardaban los `estado.json` de antes de `entregar`. */
const ETAPAS_DE_ANTES = ['extraer', 'adobe', 'alinear', 'masterizar', 'armar', 'verificar'];

/**
 * Cuántas etapas hay hechas, contadas desde la primera.
 *
 * Es un número porque lo hecho siempre es un principio de `ETAPAS`: se corren
 * en orden y `anotar` olvida lo que venía después. Antes se guardaba la lista
 * de nombres, y hay `estado.json` así en el disco del editor, con el trabajo
 * de Adobe pagado adentro: tirarlos sería volver a pagarlo. Se cuentan los
 * nombres seguidos desde el principio, y `armar` y `verificar` valen por
 * `entregar` solo juntas: un armado sin revisar no se entregó.
 */
function cuantasHechas(hechas) {
    if (Number.isInteger(hechas)) return Math.min(Math.max(hechas, 0), ETAPAS.length);
    if (!Array.isArray(hechas)) return 0;
    let n = 0;
    while (n < ETAPAS_DE_ANTES.length && hechas.includes(ETAPAS_DE_ANTES[n])) n++;
    return n === ETAPAS_DE_ANTES.length ? ETAPAS.length : Math.min(n, ETAPAS.indexOf('entregar'));
}

/**
 * Lo que hay anotado de una clase. Un estado ilegible es uno vacío.
 *
 * Se leen los campos de ahora y nada más, así que lo que queda de formatos
 * viejos se cae en la próxima escritura. Dos campos de antes no se leen a
 * propósito: `error`, que nadie escribía, y `hecho`, la ficha del render
 * procesado, que reemplazó la marca. Un `hecho` sin marca sería un render
 * procesado antes de que el armado la escribiera; esa versión no salió de la
 * máquina del editor, y sus clases procesadas volvieron todas al audio
 * original. La lista de nombres en `hechas` sí se sigue leyendo (ver
 * `cuantasHechas`): esos estados tienen Adobe pagado adentro.
 */
function leerEstado(rutas_) {
    let e = null;
    try {
        e = JSON.parse(fs.readFileSync(rutas_.estado, 'utf8'));
    } catch (err) { /* nunca se procesó, o se rompió: se empieza de cero */ }
    if (!e || typeof e !== 'object') e = {};
    return {
        fuente: e.fuente || null,
        hechas: cuantasHechas(e.hechas),
        trackId: e.trackId || null,
        voz: e.voz || null,
        entrada: e.entrada || null,
        modo: e.modo || null
    };
}

function guardarEstado(rutas_, estado) {
    workspace.writeJson(rutas_.estado, estado);
}

/**
 * Lo guardado no es de este render: se tira todo y se empieza de cero.
 *
 * Entero y no solo el `estado.json`. Con el estado vacío las etapas volverían
 * a correr, pero el `voz-original.m4a` del corte viejo seguiría ahí, y la
 * extracción lo usaría creyendo que es el de este.
 */
function empezarDeCero(rutas_, fuente) {
    fs.rmSync(rutas_.trabajo, { recursive: true, force: true });
    return { fuente: fuente || null, hechas: 0, trackId: null, voz: null, entrada: null, modo: null };
}

// ─── Las etapas ───────────────────────────────────────────────────────

/**
 * Las clases que se pueden procesar, con la última versión de cada una.
 *
 * Marcadas de entrada todas las que faltan: lo normal es procesar el curso
 * entero una vez aprobado, y destildar es más rápido que tildar veintiuna.
 *
 * Una edición sin renderizar no entra: no hay un archivo que procesar, hay una
 * receta. Una clase que ya tiene el audio procesado entra sin marcar, para que
 * volver a procesarla sea una decisión y no un descuido.
 *
 * Lo procesado sale de lo escaneado, que está al día: cada vez que Audio Pro
 * reemplaza un render, `main/carpeta.js` lo vuelve a medir.
 *
 * @param {Array} clases las de `versiones.escanear`
 */
function candidatas(clases) {
    return (clases || []).map(clase => {
        const version = (clase.versiones || [])[clase.versiones.length - 1];
        if (!version) return null;

        const media = version.media || {};
        const ya = !version.edicion && Boolean(version.audioProcesado);
        let motivo = null;
        if (version.edicion) motivo = 'Es un montaje sin renderizar: no hay audio que procesar.';
        else if (version.archivada) motivo = 'Está guardada en Pre versions: se procesa la que está a la vista.';
        else if (media.conAudio === false) motivo = 'Este render no tiene audio.';
        else if (ya) motivo = 'Ya tiene el audio procesado.';

        const sePuede = !version.edicion && !version.archivada && media.conAudio !== false;
        return {
            id: clase.id,
            nombre: clase.nombre,
            archivo: version.archivo,
            ruta: version.ruta,
            etiqueta: version.etiqueta,
            duracion: media.duracion || 0,
            // Lo que se puede tocar y lo que viene tildado son dos cosas: una
            // clase ya procesada se puede volver a procesar, pero no de
            // casualidad.
            sePuede,
            marcada: sePuede && !ya,
            hecha: ya,
            motivo
        };
    }).filter(Boolean);
}

/**
 * Desde qué etapa corre esta pasada, decidido una vez al empezar.
 *
 * Después se recorre `ETAPAS` desde ahí hasta el final, sin volver a
 * preguntar: un recorrido sobre una lista no puede quedarse dando vueltas.
 * Preguntar en cada vuelta qué etapa seguía es lo que una vez contestó
 * «armar» para siempre, porque la respuesta salía de un archivo que el último
 * paso se llevaba.
 *
 * - **Lo anotado y sus archivos.** Una etapa hecha cuyo archivo alguien borró
 *   vuelve a correr, y con ella todo lo que viene después.
 * - **Una terminada rehace del masterizado en adelante.** Si alguien la pide
 *   otra vez es que algo cambió de este lado —la cadena, el preset—, y eso es
 *   lo que tiene que notarse. Lo de antes sale del mismo audio original y
 *   daría lo mismo: volver a subirlo a Adobe sería pagar dos veces.
 * - **Siempre llega a `entregar`.** Ninguna respuesta es «ya está todo», así
 *   que una pasada que termina bien es una que reemplazó el render, una vez.
 * - **Un render procesado sin su audio original no se toca.** La extracción
 *   lo sacaría del render, y eso es mandarle a Adobe su propia salida: se
 *   devuelve el motivo y no se corre nada. Es la única guarda contra eso, y
 *   alcanza porque la marca va adentro del archivo: no hay forma de que un
 *   render procesado llegue acá figurando como original.
 *
 * @param {object} estado el de `leerEstado`, o el de `empezarDeCero`
 * @param {object} rutas_
 * @param {boolean} procesada si el render lleva la marca, medido al empezar
 * @returns {{desde: number} | {error: string}} `desde` es un índice de `ETAPAS`
 */
function planear(estado, rutas_, procesada, hay = f => fs.existsSync(f)) {
    if (procesada && !hay(rutas_.vozOriginal)) {
        return { error: 'falta el audio original de esta clase: procesarla de nuevo sería pasar por Adobe un audio que ya pasó' };
    }
    const archivosDe = {
        extraer: [rutas_.vozOriginal, rutas_.original],
        adobe: [rutas_.adobeCrudo],
        alinear: [rutas_.adobe],
        masterizar: [rutas_.master]
    };
    const hechas = estado.hechas >= ETAPAS.length ? ETAPAS.indexOf('masterizar') : estado.hechas;
    let desde = 0;
    while (desde < hechas && archivosDe[ETAPAS[desde]].every(f => hay(f))) desde++;
    return { desde };
}

/**
 * Anota una etapa como hecha, y con eso olvida las que venían después.
 *
 * Una etapa que se rehace cambia lo que leen las siguientes: un master nuevo
 * entregado con el control de otro se publicaría sin revisar.
 */
function anotar(estado, etapa) {
    estado.hechas = ETAPAS.indexOf(etapa) + 1;
    return estado;
}

/**
 * Pone `nuevo` en el lugar del render, de una vez.
 *
 * - **Que el render siga siendo el de cuando se empezó.** Si Claude lo
 *   reemplazó mientras la clase estaba en Adobe, el video que se armó es del
 *   corte viejo, y ponerlo encima tiraría la entrega nueva.
 * - **El procesado no anota nada.** Su marca va adentro del archivo y el
 *   `rename` la lleva entera: no hay un momento en que el render sea el
 *   procesado y no lo diga.
 * - **El original de vuelta sí: su ficha es `fuente`, y se anota ANTES del
 *   `rename`.** Un `rename` no cambia ni el tamaño ni la fecha, así que la del
 *   archivo armado es la que va a tener el render. Si la app se cierra entre
 *   las dos cosas, el render sigue siendo el procesado, con su marca, y no
 *   pasó nada. Al revés —mover primero y anotar después— un cierre en el
 *   medio dejaría el original sin reconocer, y procesarlo de nuevo tiraría lo
 *   guardado y volvería a pagar Adobe.
 * - **Si el `rename` falla, la ficha vuelve a lo que era.**
 * - **Después del `rename` se vuelve a medir el archivo, ya en su lugar.** En
 *   APFS da lo mismo que antes; un disco de red o un exFAT pueden redondear
 *   la fecha distinto, y entonces la ficha anotada no coincidiría nunca. Si
 *   cambió, se reanota.
 *
 * @param {object} opciones
 * @param {boolean} opciones.procesada si lo que se pone es el audio de Audio
 *   Pro o el original de vuelta
 * @param {{bytes:number, mtime:number}} opciones.inicial la ficha del render
 *   cuando se empezó a trabajar sobre él
 */
function reemplazar(rutas_, estado, nuevo, { procesada, inicial, mover = fs.renameSync } = {}) {
    const f = ficha(nuevo);
    if (!f) throw new Error('no se armó el video que iba a reemplazar al render');
    if (!coincide(ficha(rutas_.render), inicial)) {
        throw new Error('el render cambió mientras se procesaba: no se reemplaza');
    }

    if (procesada) {
        mover(nuevo, rutas_.render);
        return;
    }

    const previa = estado.fuente || null;
    estado.fuente = f;
    guardarEstado(rutas_, estado);
    try {
        mover(nuevo, rutas_.render);
    } catch (e) {
        estado.fuente = previa;
        guardarEstado(rutas_, estado);
        throw e;
    }

    const enSuLugar = ficha(rutas_.render);
    if (enSuLugar && !coincide(enSuLugar, f)) {
        estado.fuente = enSuLugar;
        guardarEstado(rutas_, estado);
    }
}

/**
 * Con qué códec se guarda el audio original.
 *
 * AAC, que es lo que trae un render, se copia tal cual. Otra cosa —un `.mov`
 * con PCM— no entra en un `.m4a` sin convertir, y se pasa a ALAC: sin pérdida,
 * así que reprocesar desde ahí sigue partiendo del mismo audio.
 */
function codecDeLaVoz(audioCodec) {
    return audioCodec === 'aac' ? 'aac' : 'alac';
}

/**
 * Los temporales de ffmpeg que quedaron de una corrida muerta.
 *
 * Cada pasada escribe a `<nombre>.tmp-<pid><ext>` y lo borra al terminar,
 * pero si la app se cierra con ffmpeg a mitad, queda: un `armado.tmp-*.mp4`
 * es el render entero, cientos de megas por clase. Se borran los de procesos
 * que ya no existen. Los de uno vivo —esta misma app, u otra ventana— no se
 * tocan: pueden estar escribiéndose ahora mismo.
 *
 * `process.kill(pid, 0)` no manda ninguna señal: solo pregunta si el proceso
 * existe. `EPERM` es que existe y es de otro usuario.
 */
const TEMPORAL = /\.tmp-(\d+)(?:\.[^./]+)?$/;

/**
 * Dónde escribe ffmpeg mientras trabaja en `destino`: el nombre que
 * `limpiarTemporales` reconoce. Conserva la extensión porque ffmpeg elige el
 * formato por ahí.
 */
function temporal(destino, pid = process.pid) {
    const ext = path.extname(destino);
    return `${destino.slice(0, destino.length - ext.length)}.tmp-${pid}${ext}`;
}

function procesoVivo(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code === 'EPERM';
    }
}

function limpiarTemporales(dir, vivo = procesoVivo) {
    const borrados = [];
    let nombres = [];
    try { nombres = fs.readdirSync(dir); } catch (e) { return borrados; }
    for (const nombre of nombres) {
        const m = TEMPORAL.exec(nombre);
        if (!m || vivo(Number(m[1]))) continue;
        try {
            fs.rmSync(path.join(dir, nombre), { force: true });
            borrados.push(nombre);
        } catch (e) { /* lo está usando alguien: queda para la próxima */ }
    }
    return borrados;
}

/** Los temporales muertos de todas las clases de una carpeta. */
function limpiarHuerfanos(raiz, vivo = procesoVivo) {
    const base = path.join(raiz, workspace.AUDIO_TRABAJO_DIR);
    let clases = [];
    try { clases = fs.readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()); } catch (e) { return []; }
    return clases.flatMap(e => limpiarTemporales(path.join(base, e.name), vivo));
}

/**
 * Los argumentos de cada pasada de ffmpeg.
 *
 * Están acá y no en `main/audio.js` para que la prueba de la cadena corra
 * exactamente lo mismo que la app: una prueba con sus propios argumentos
 * pasaría mientras la app copia mal.
 */
const comandos = {
    /** El audio del render, tal cual, al `voz-original.m4a`. */
    guardarOriginal(render, destino, codec) {
        return ['-y', '-i', render, '-map', '0:a:0', '-vn',
            '-c:a', codec === 'aac' ? 'copy' : 'alac', '-f', 'ipod', destino];
    },
    /** El audio como lo quiere la cadena: mono, 48 kHz, 24 bits. */
    extraer(vozOriginal, destino) {
        return ['-y', '-i', vozOriginal, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s24le', destino];
    },
    /** El video tal cual y el audio nuevo: lo único que cambia es el sonido. */
    armar(render, master, destino) {
        return ['-y', '-i', render, '-i', master,
            '-map', '0:v:0', '-map', '1:a:0',
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2',
            '-metadata:s:a:0', `handler_name=${MARCA_DEL_AUDIO}`,
            '-movflags', '+faststart', destino];
    },
    /**
     * El render procesado con el audio de antes, para escuchar la diferencia.
     *
     * `video` puede ser el proxy cuando el render no se reproduce directo: el
     * «antes» tiene que poder sonar en la misma ventana. Si la voz es ALAC el
     * reproductor no la abre y se pasa a AAC; esto es para escuchar, no la
     * fuente de nada.
     */
    antes(video, vozOriginal, destino, copiarAudio) {
        return ['-y', '-i', video, '-i', vozOriginal,
            '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
            ...(copiarAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '320k']),
            '-movflags', '+faststart', '-f', 'mp4', destino];
    },
    /** El render de vuelta con su audio original, sin recodificar nada. */
    volver(render, vozOriginal, destino) {
        return ['-y', '-i', render, '-i', vozOriginal,
            '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy',
            '-movflags', '+faststart', destino];
    }
};

/**
 * Si el resultado sirve para entregarlo.
 *
 * Son los cuatro que el panel aprendió a mirar, y cada uno tapa una forma de
 * salir mal sin que se note:
 *
 * - **El modo.** `mode 2` es el masterizado hecho con el par original + Adobe.
 *   Un `mode 1` suena bien aislado y no lleva la voz limpia adentro, que es
 *   justo lo que se vino a buscar.
 * - **El desfase.** Adobe recorta el silencio del principio. Un audio
 *   adelantado medio segundo suena perfecto hasta que se mira la boca.
 * - **La duración.** Si el audio no dura lo que el video, el final queda mudo
 *   o cortado.
 * - **El volumen.** Es el que pide el preset de entrega.
 */
function verificar({ modo, desfaseSeg, duracionAudio, duracionVideo, lufs, pico, objetivoLufs, picoMaximo }) {
    const problemas = [];
    if (modo !== 2) problemas.push('el masterizado no usó la voz de Adobe');
    if (!(Math.abs(desfaseSeg) <= DESFASE_MAXIMO)) {
        problemas.push(`el audio quedó corrido ${(desfaseSeg * 1000).toFixed(0)} ms`);
    }
    if (!(Math.abs(duracionAudio - duracionVideo) <= 0.1)) {
        problemas.push(`el audio dura ${duracionAudio.toFixed(2)} s y el video ${duracionVideo.toFixed(2)} s`);
    }
    if (Number.isFinite(objetivoLufs) && !(Math.abs(lufs - objetivoLufs) <= TOLERANCIA_LUFS)) {
        problemas.push(`quedó en ${lufs.toFixed(1)} LUFS y tiene que estar en ${objetivoLufs}`);
    }
    if (Number.isFinite(picoMaximo) && !(pico <= picoMaximo + 0.05)) {
        problemas.push(`el pico llegó a ${pico.toFixed(1)} dBTP`);
    }
    return { ok: problemas.length === 0, problemas };
}

module.exports = {
    ETAPAS,
    NOMBRES,
    PESOS,
    avance,
    fraccionDeAdobe,
    DESFASE_MAXIMO,
    TOLERANCIA_LUFS,
    rutas,
    MARCA_DEL_AUDIO,
    esProcesada,
    ficha,
    coincide,
    situacion,
    leerEstado,
    guardarEstado,
    empezarDeCero,
    candidatas,
    planear,
    anotar,
    reemplazar,
    codecDeLaVoz,
    temporal,
    limpiarTemporales,
    limpiarHuerfanos,
    comandos,
    verificar
};
