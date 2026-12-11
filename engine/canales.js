'use strict';
/**
 * canales.js — Todo lo que la ventana le puede pedir al proceso principal, como
 * dato.
 *
 * La lista vivía implícita en `preload.js`, escrita como ciento y pico de
 * funciones de una línea. Mientras hubo una sola ventana alcanzaba; con la
 * ventana servida por la red hay TRES que tienen que estar de acuerdo —el
 * preload, el cliente remoto (`src/js/puente.js`) y el servidor que decide qué
 * deja pasar (`main/servidor.js`)— y tres copias de una lista a mano son tres
 * listas que se despegan. Las pruebas de arquitectura también leen de acá: antes
 * parseaban el texto del preload con expresiones regulares.
 *
 * Cada entrada dice cómo viajan sus argumentos, porque no es uniforme:
 *
 *   - `SIN`: `appInfo: () => invoke('app-info')`
 *   - `DIRECTO`: `prepararVideo: ruta => invoke('preparar-video', ruta)`
 *   - una lista: `comentarioAgregar: (ruta, comentario) =>
 *     invoke('comentario-agregar', { ruta, comentario })`
 *
 * **Qué se permite por la red.** El alcance de la ventana remota es *revisar*:
 * mirar, comentar, exportar. Lo que toca la Mac como máquina —instalar,
 * actualizar, el Finder, los diálogos, el micrófono, la segunda pantalla, el
 * render, Audio Pro, la papelera— queda marcado `soloMac`.
 *
 * **Lo bloqueado sigue existiendo y contesta su valor de reposo.** El arranque
 * de la ventana llama a `pantallas()`, a `dependenciasEstado()` y a varios más
 * sin preguntar si puede, y un rechazo ahí no da un error legible: la ventana
 * remota queda a medio pintar. Cada `soloMac` lleva lo que el llamador espera
 * para seguir de largo —la forma exacta, mirada en quien la usa—, no un `null`
 * genérico que explota tres líneas más abajo.
 *
 * Se carga de dos maneras con los mismos bytes: `require` en Node (el main, el
 * servidor, las pruebas) y un `<script>` clásico en el navegador, que deja
 * `self.rvCanales`. Servirlo transformado a módulo ES hubiera sido un paso más
 * que se puede desincronizar del original; así lo que corre en el iPad es,
 * letra por letra, lo que leyeron las pruebas.
 */

(function (raiz, fabrica) {
    const canales = fabrica();
    if (typeof module === 'object' && module.exports) module.exports = canales;
    else raiz.rvCanales = canales;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    /** Sin argumentos. */
    const SIN = undefined;
    /** Un argumento, tal cual. */
    const DIRECTO = 'directo';

    /**
     * Las rutas que trae un pedido por la red, y cómo se acotan.
     *
     * `ADENTRO` es adentro de la carpeta abierta: todo lo que nombra un render,
     * un comentario o un archivo que se va a leer o copiar. `RECIENTE` es una
     * de las carpetas que la Mac ya abrió —es la única forma de cambiar de
     * carpeta desde el iPad, y la lista la escribió la Mac—.
     *
     * **Cada canal que viaja por la red dice qué rutas trae, aunque sean
     * ninguna**, y el servidor rechaza al que no lo dice. Es una decisión por
     * canal escrita en su propia línea, no una regla adivinada: el `origen` de
     * `refinar` es «escrito» o «dictado» y el de `comentarioAdjuntar` es un
     * archivo del disco, y solo quien escribe el canal sabe cuál es cuál. Quién
     * lo comprueba —con los enlaces resueltos— es `engine/confinar.js`, una sola
     * vez en `main/servidor.js`, y no cada handler: un chequeo repartido en
     * diez handlers es uno que el próximo canal se olvida.
     *
     * `donde` es un camino dentro de la carga: `.` es la carga entera, `ruta`
     * es `carga.ruta`, y `entradas.*.origen` es el `origen` de cada entrada.
     */
    const ADENTRO = 'adentro';
    const RECIENTE = 'reciente';
    const SIN_RUTAS = { remoto: true, rutas: {} };
    const conRutas = rutas => ({ remoto: true, rutas });
    /** Para los avisos, que no traen nada del cliente. */
    const REMOTO = { remoto: true };
    /** Bloqueado por la red; por la red contesta `reposo`. */
    const soloMac = reposo => ({ remoto: false, reposo });
    /** Un aviso que no sale de la Mac: no necesita reposo, nunca llega. */
    const SOLO_MAC = { remoto: false };

    /**
     * A quién le llega un aviso cuando hay varias ventanas.
     *
     * `todos` es lo que cambió en el disco —llegó un render, Claude marcó algo—
     * y le importa a cualquiera que esté mirando. `quien-pidio` es el avance de
     * un pedido: el iPad que preparó un proxy quiere su barra, y la Mac, que
     * está mirando otro video, no tiene dónde pintarla.
     *
     * `los-demas` es la otra mitad de `quien-pidio`: un cambio que alguien hizo
     * y que los otros tienen que ver. Con `todos` le llegaría también al que lo
     * hizo, que ya repintó con lo que le contestó su pedido; repintar otra vez
     * es en el mejor caso trabajo tirado y en el peor un comentario a medio
     * escribir que pierde el cursor. Lo que no viene de ningún pedido remoto lo
     * pidió la Mac.
     */
    const TODOS = 'todos';
    const QUIEN_PIDIO = 'quien-pidio';
    const LOS_DEMAS = 'los-demas';

    const EN_LA_MAC = 'Esto se hace desde la Mac.';
    const negado = (error = EN_LA_MAC) => ({ ok: false, error });

    function invocar(nombre, canal, args, permiso) {
        return { nombre, tipo: 'invoke', canal, args, ...permiso };
    }

    function escuchar(nombre, canal, permiso, alcance = TODOS) {
        return { nombre, tipo: 'escuchar', canal, alcance, ...permiso };
    }

    const SUPERFICIE = [
        invocar('appInfo', 'app-info', SIN, SIN_RUTAS),
        invocar('doctor', 'doctor', SIN, SIN_RUTAS),

        // Pantalla completa. Sin argumento alterna. El aviso llega siempre, también
        // cuando la llenó el botón verde o el gesto del trackpad y no la app.
        invocar('ventanaLlena', 'ventana-llena', DIRECTO, soloMac({ lleno: false })),
        escuchar('alCambiarVentanaLlena', 'ventana-llena-cambia', SOLO_MAC),

        // Lo que falta en esta Mac y cómo instalarlo desde la app. Por la red la
        // lista sale vacía y no «todo instalado»: `avisoAlAbrir` del arranque
        // abre el cartel si falta algo, y con una lista vacía no falta nada que
        // instalar desde un teléfono.
        invocar('dependenciasEstado', 'dependencias-estado', SIN, soloMac([])),
        invocar('dependenciasInstalar', 'dependencias-instalar', DIRECTO, soloMac(negado())),
        invocar('dependenciasCancelar', 'dependencias-cancelar', DIRECTO, soloMac(false)),
        escuchar('alProgresoDependencias', 'dependencias-progreso', SOLO_MAC),
        invocar('anotar', 'registro-anotar', ['evento', 'datos'], SIN_RUTAS),
        invocar('registroTexto', 'registro-texto', SIN, SIN_RUTAS),

        // Por la red sale solo lo que la tabla `POR_LA_RED` de `engine/ajustes.js`
        // deja salir: lo que la ventana necesita para pintarse —paneles, fondo,
        // atajos— y nada de `llm`, que es donde vive la clave de API.
        invocar('ajustesLeer', 'ajustes-leer', SIN, SIN_RUTAS),
        // Parchear y no guardar: la ventana manda SOLO las claves que cambió y el
        // motor las funde contra lo que el disco dice ahora. No hay forma de
        // escribir el documento entero desde acá, y es deliberado — con la de
        // antes, cinco módulos lo armaban cada uno sobre su copia cacheada y dos
        // guardados casi simultáneos se pisaban. Ver `engine/ajustes.parchear`.
        //
        // **Por la red no se escribe ninguna clave.** `ajustes.json` dice con
        // qué trabaja ESTA Mac y cómo tiene puesto su escritorio; lo que se
        // elige en un iPad —plegar una columna, el fondo rojo, un ancho que en
        // una pantalla de 11" es otro— es del iPad, y que la Mac amaneciera
        // con eso sería una preferencia cambiada por un gesto que no era para
        // ella. Lo demás que se puede escribir es peor: cambiarle la url al
        // transporte de OpenAI desde la red mandaría la clave a otro servidor
        // en el próximo «Mejorar redacción». El navegador guarda lo suyo en
        // su propio almacenamiento (ver `src/js/navegador.js`); el reposo es
        // para un cliente que no lo haga.
        invocar('ajustesParchear', 'ajustes-parchear', DIRECTO, soloMac(null)),
        invocar('llmModelos', 'llm-modelos', DIRECTO, soloMac(negado())),
        invocar('llmProbar', 'llm-probar', DIRECTO, soloMac(negado())),
        // La sesión de Claude la tiene el CLI, y al CLI lo invoca el main: acá no
        // viaja ningún token porque no hay ninguno que guardar.
        invocar('claudeSesion', 'claude-sesion', SIN, soloMac({ estado: 'no-se-sabe', resumen: EN_LA_MAC, modelos: [] })),
        invocar('claudeSalir', 'claude-salir', SIN, soloMac(negado())),
        invocar('cacheVaciar', 'cache-vaciar', SIN, soloMac(negado())),

        // La consulta a GitHub y la descarga viven en el proceso principal, como
        // todo lo que sale a la red: la ventana tiene `connect-src 'self'` y no
        // podría ni intentarlo. Bajar e instalar van sin argumentos porque la url
        // y la ruta del instalador las recuerda el main; mandarlas desde acá sería
        // poder bajar o abrir cualquier cosa.
        //
        // Por la red, «no hay» con el motivo: `actualizar.js` lo escribe tal cual
        // y no levanta la cajita de la barra.
        invocar('actualizacionBuscar', 'actualizacion-buscar', SIN, soloMac({ hay: false, motivo: 'Las actualizaciones se buscan desde la Mac.' })),
        invocar('actualizacionDescargar', 'actualizacion-descargar', SIN, soloMac(negado())),
        invocar('actualizacionCancelar', 'actualizacion-cancelar', SIN, soloMac({ ok: false })),
        invocar('actualizacionInstalar', 'actualizacion-instalar', SIN, soloMac(negado())),
        escuchar('alAvanzarActualizacion', 'actualizacion-avanza', SOLO_MAC),

        // El diálogo de elegir es de la Mac: por la red contesta lo mismo que
        // cancelarlo. Las recientes sí viajan, y son el camino para abrir una
        // carpeta desde el iPad.
        invocar('elegirCarpeta', 'elegir-carpeta', SIN, soloMac(null)),
        //
        // Abrir no puede ser abrir cualquier ruta: la carpeta abierta es el
        // cerco de todo lo demás, y abrir `/Users` desde la red lo correría
        // hasta ahí. Las recientes las escribió la Mac. Olvidar una es la ✕ de
        // la misma lista, y la lista es una sola —el iPad no tiene la suya—:
        // `carpetasRecientes` es la única clave de los ajustes que un remoto
        // mueve, y la mueve el gesto de revisar, no una preferencia.
        invocar('carpetasRecientes', 'carpetas-recientes', SIN, SIN_RUTAS),
        invocar('olvidarCarpeta', 'olvidar-carpeta', DIRECTO, conRutas({ '.': RECIENTE })),
        invocar('abrirCarpeta', 'abrir-carpeta', DIRECTO, conRutas({ '.': RECIENTE })),
        invocar('prepararVideo', 'preparar-video', DIRECTO, conRutas({ '.': ADENTRO })),
        invocar('formaDeOnda', 'forma-de-onda', DIRECTO, conRutas({ '.': ADENTRO })),

        // Procesar el audio con Audio Pro. El token de Adobe no pasa por acá en
        // ningún sentido: la ventana pide y recibe estado —si hay sesión, de
        // quién, y si quedan créditos—, y el que lo guarda y lo manda es el
        // proceso principal. Pegar un token a mano va en una sola dirección.
        //
        // Por la red no se llega a ninguno de los de sesión: `audioCandidatas`
        // contesta que no y el modo de elegir no se abre. Igual llevan la forma
        // de `estadoDeSesion`, por si alguien los llama de otro lado.
        invocar('adobeEstado', 'adobe-estado', SIN, soloMac({ conectado: false, como: null, email: null, verificando: false, limite: null })),
        invocar('adobeVerificar', 'adobe-verificar', SIN, soloMac({ conectado: false, como: null, email: null, verificando: false, limite: null })),
        invocar('adobeEntrar', 'adobe-entrar', SIN, soloMac({ conectado: false, como: null, email: null, verificando: false, limite: null })),
        invocar('adobeSalir', 'adobe-salir', SIN, soloMac({ conectado: false, como: null, email: null, verificando: false, limite: null })),
        invocar('adobeUsarToken', 'adobe-usar-token', DIRECTO, soloMac(negado())),
        escuchar('alCambiarAdobe', 'adobe-cambia', SOLO_MAC),
        invocar('audioCandidatas', 'audio-candidatas', SIN, soloMac(negado('Audio Pro se maneja desde la Mac.'))),
        invocar('audioProcesar', 'audio-procesar', ['archivos'], soloMac(negado('Audio Pro se maneja desde la Mac.'))),
        invocar('audioCancelar', 'audio-cancelar', SIN, soloMac({ ok: false })),
        escuchar('alAvanzarAudio', 'audio-avance', SOLO_MAC),
        // Procesar reemplaza el render en su lugar. `audioAntes` arma el mismo
        // video con el audio original, para escuchar la diferencia; `audioVolver`
        // deshace el proceso. El aviso llega cuando un render cambió de audio,
        // por cualquiera de los dos caminos, para que la ventana lo recargue.
        //
        // Escuchar el antes es revisar y viaja; deshacer el proceso, no.
        invocar('audioAntes', 'audio-antes', DIRECTO, conRutas({ '.': ADENTRO })),
        invocar('audioVolver', 'audio-volver', DIRECTO, soloMac(negado('Audio Pro se maneja desde la Mac.'))),
        escuchar('alReemplazarAudio', 'audio-reemplazado', REMOTO),
        // Mandar clases a la papelera del Mac. La ventana manda qué renglones y
        // con qué alcance, nunca rutas: lo que se tira lo arma el main con la
        // carpeta que él escaneó. `firma` es lo que se confirmó en el diálogo.
        //
        // Por la red no: el diálogo que confirma es de la Mac, y tirar renders
        // desde un teléfono que se resbala en la mano no es revisar.
        invocar('borrarPlan', 'borrar-plan', ['ids', 'alcance'], soloMac(negado('Mandar clases a la papelera se hace desde la Mac.'))),
        invocar('borrarEjecutar', 'borrar-ejecutar', ['ids', 'alcance', 'firma'], soloMac(negado('Mandar clases a la papelera se hace desde la Mac.'))),
        invocar('abrirEdicion', 'abrir-edicion', DIRECTO, conRutas({ '.': ADENTRO })),
        // `clase` es un id que se busca entre las clases escaneadas, no una ruta:
        // el nombre del documento sale de la clase que se encontró.
        invocar('exportarFeedback', 'exportar-feedback', ['clase'], SIN_RUTAS),

        invocar('comentariosLeer', 'comentarios-leer', DIRECTO, conRutas({ '.': ADENTRO })),
        invocar('comentarioAgregar', 'comentario-agregar', ['ruta', 'comentario'], conRutas({ ruta: ADENTRO })),
        invocar('comentarioEditar', 'comentario-editar', ['ruta', 'id', 'cambios'], conRutas({ ruta: ADENTRO })),
        invocar('comentarioBorrar', 'comentario-borrar', ['ruta', 'id'], conRutas({ ruta: ADENTRO })),
        invocar('comentarioImagenes', 'comentario-imagenes', ['ruta', 'id', 't', 'dibujo', 'cuadro'], conRutas({ ruta: ADENTRO })),
        invocar('comentariosAplicar', 'comentarios-aplicar', ['ruta', 'datos'], conRutas({ ruta: ADENTRO })),
        // Que otra ventana cambió los comentarios de una versión. A los demás y
        // no a todos: el que hizo el cambio ya tiene el estado nuevo en la mano.
        escuchar('alCambiarComentarios', 'comentarios-cambian', REMOTO, LOS_DEMAS),

        // Los archivos que se le cuelgan a UN comentario. `adjuntosUsos` trae la
        // tabla con la que se arma el selector: los dos rótulos los escribe el
        // motor, que es el mismo que después escribe la frase en el `feedback.md`.
        //
        // Por la red el diálogo de elegir lo pone el navegador —la cámara o el
        // carrete—, y lo elegido sube por `POST /subir` antes de colgarse (ver
        // `src/js/navegador.js`). El `archivo` de quitar y de cambiar el uso es
        // un nombre adentro de la carpeta de la versión, y el motor lo acota a
        // ella.
        invocar('adjuntosUsos', 'adjuntos-usos', SIN, SIN_RUTAS),
        invocar('elegirAdjuntos', 'elegir-adjuntos', SIN, soloMac([])),
        invocar('adjuntoOjear', 'adjunto-ojear', DIRECTO, conRutas({ '.': ADENTRO })),
        invocar('comentarioAdjuntar', 'comentario-adjuntar', ['ruta', 'id', 'entradas'], conRutas({ ruta: ADENTRO, 'entradas.*.origen': ADENTRO })),
        invocar('comentarioAdjuntoQuitar', 'comentario-adjunto-quitar', ['ruta', 'id', 'archivo'], conRutas({ ruta: ADENTRO })),
        invocar('comentarioAdjuntoUso', 'comentario-adjunto-uso', ['ruta', 'id', 'archivo', 'uso'], conRutas({ ruta: ADENTRO })),
        invocar('papeleraVaciar', 'papelera-vaciar', DIRECTO, conRutas({ '.': ADENTRO })),

        invocar('generalLeer', 'general-leer', SIN, SIN_RUTAS),
        invocar('generalGuardar', 'general-guardar', DIRECTO, SIN_RUTAS),
        invocar('referenciasListar', 'referencias-listar', SIN, SIN_RUTAS),
        invocar('referenciasAgregar', 'referencias-agregar', DIRECTO, conRutas({ origen: ADENTRO })),
        // Un nombre adentro de `_referencias/`, que el motor recorta a su `basename`.
        invocar('referenciasQuitar', 'referencias-quitar', DIRECTO, SIN_RUTAS),
        invocar('elegirReferencias', 'elegir-referencias', SIN, soloMac([])),

        // El `origen` de refinar es «escrito» o «dictado»: dice de dónde salió
        // el texto, no un archivo.
        invocar('refinar', 'refinar', DIRECTO, SIN_RUTAS),
        invocar('instruccionBorrar', 'instruccion-borrar', DIRECTO, conRutas({ '.': ADENTRO })),

        // El modelo de voz corre en la Mac y el micrófono es el del que habla:
        // por la red no hay cómo juntarlos. `dictado.js` escribe el `motivo` al
        // lado del botón, que es donde el editor lo va a buscar.
        invocar('dictadoEstado', 'dictado-estado', SIN, soloMac({ ok: false, motivo: 'El dictado funciona en la Mac.', listo: false })),
        invocar('dictadoEmpezar', 'dictado-empezar', SIN, soloMac({ ok: false, motivo: 'El dictado funciona en la Mac.' })),
        invocar('dictadoTrozo', 'dictado-trozo', DIRECTO, soloMac(null)),
        invocar('dictadoLeer', 'dictado-leer', DIRECTO, soloMac({ ok: false, motivo: 'El dictado funciona en la Mac.' })),
        invocar('dictadoCerrar', 'dictado-cerrar', SIN, soloMac(null)),

        // El Finder, el portapapeles y el diálogo de confirmar son de la Mac.
        // `confirmar` contesta «no»: lo que pregunta es siempre antes de algo que
        // no se deshace, y un sí que nadie dio es lo único que no puede pasar.
        // Hoy los dos que preguntan —mandar clases a la papelera y volver al
        // audio original— son de la Mac de punta a punta, así que por la red no
        // hay ninguno que llegue a preguntar.
        // `abrirArchivo` contesta como `shell.openPath` cuando falla: con texto.
        // `copiar` por la red lo hace el navegador en su propio portapapeles,
        // que es el que el iPad va a pegar (ver `src/js/navegador.js`).
        invocar('abrirEnFinder', 'abrir-en-finder', DIRECTO, soloMac(false)),
        invocar('abrirArchivo', 'abrir-archivo', DIRECTO, soloMac('El Finder es de la Mac.')),
        invocar('copiar', 'copiar', DIRECTO, soloMac(false)),
        invocar('confirmar', 'confirmar', DIRECTO, soloMac(false)),

        // La ruta de lo que se suelta en la ventana. Es lo único que el renderer no
        // puede averiguar solo, y no tiene canal: la saca `webUtils` en el preload.
        // Por la red un archivo soltado no tiene ruta en la Mac —es del iPad—, y
        // `null` es justo lo que los llamadores ya saben atender: mandan los
        // bytes en vez de la ruta.
        { nombre: 'rutaDe', tipo: 'local', ...soloMac(null) },

        // La segunda pantalla. `decir` va de la ventana principal a la de mirar, y
        // `trazo` vuelve: lo que se dibuja con el Pencil en el iPad entra a la
        // misma pizarra que lo que se dibuja con el mouse en la Mac.
        //
        // Por la red, `pantallas` contesta con la forma entera y vacía: el
        // arranque la llama, y la barra se esconde sola cuando no hay a dónde
        // mandar el render.
        invocar('pantallas', 'pantallas', SIN, soloMac({ pantallas: [], abierta: false, enId: null })),
        // Con el id de la pantalla: con un monitor vertical y el iPad enchufados a
        // la vez, «la otra» no existe y había que poder decir cuál.
        invocar('pantallaAbrir', 'pantalla-abrir', DIRECTO, soloMac(negado('La segunda pantalla se maneja desde la Mac.'))),
        invocar('pantallaCerrar', 'pantalla-cerrar', SIN, soloMac({ ok: true })),
        invocar('pantallaDecir', 'pantalla-decir', DIRECTO, soloMac(null)),
        invocar('pantallaTrazo', 'pantalla-trazo', DIRECTO, soloMac(null)),
        invocar('pantallaMando', 'pantalla-mando', DIRECTO, soloMac(null)),
        invocar('pantallaLista', 'pantalla-lista', SIN, soloMac(null)),

        // El worker de render: la pestaña de Render pregunta y escucha, y puede
        // encenderlo y apagarlo. Nada más — quién lo lanza y con qué argumentos es
        // del main, que es el único que puede ocupar media máquina.
        //
        // Por la red la pestaña queda como sin taller —`null` es lo que el main
        // contesta cuando no hay ninguno—: encender seis ffmpeg desde el sillón
        // no es revisar.
        invocar('tallerEstado', 'taller-estado', SIN, soloMac(null)),
        invocar('tallerArrancar', 'taller-arrancar', DIRECTO, soloMac(negado('El render se maneja desde la Mac.'))),
        invocar('tallerParar', 'taller-parar', SIN, soloMac(null)),
        invocar('tallerLog', 'taller-log', SIN, soloMac([])),
        invocar('tallerCarpeta', 'taller-carpeta', SIN, soloMac(null)),
        invocar('tallerElegir', 'taller-elegir', SIN, soloMac(negado('El render se maneja desde la Mac.'))),

        // El skill de Reviewer para Claude. `raiz` solo propone dónde guardarlo.
        invocar('skillDatos', 'skill-datos', SIN, soloMac({ version: '—', nombre: 'reviewer', archivo: 'SKILL.md' })),
        invocar('skillExportar', 'skill-exportar', ['raiz'], soloMac(negado())),

        // Reviewer por Tailscale: el interruptor de la barra de arriba. Desde
        // una ventana remota no se ve —`disponible: false` la esconde—: apagar el
        // servidor desde el iPad sería cortarse la rama donde uno está sentado.
        invocar('remotoEstado', 'remoto-estado', SIN, soloMac({ disponible: false })),
        invocar('remotoEncender', 'remoto-encender', SIN, soloMac({ disponible: false })),
        invocar('remotoApagar', 'remoto-apagar', SIN, soloMac({ disponible: false })),
        escuchar('alCambiarRemoto', 'remoto-cambia', SOLO_MAC),

        escuchar('alAvanzarProxy', 'proxy-avance', REMOTO, QUIEN_PIDIO),
        escuchar('alCambiarTaller', 'taller-estado', SOLO_MAC),
        escuchar('alCambiarCurso', 'taller-curso', SOLO_MAC),
        escuchar('alPrepararTaller', 'taller-preparando', SOLO_MAC),
        escuchar('alAvanzarExport', 'exportar-avanza', REMOTO, QUIEN_PIDIO),
        escuchar('alHacerClaude', 'claude-hizo', REMOTO),
        escuchar('alLlegarRenders', 'carpeta-novedades', REMOTO),
        escuchar('alDecirPantalla', 'pantalla-dice', SOLO_MAC),
        escuchar('alEstadoPantalla', 'pantalla-estado', SOLO_MAC),
        escuchar('alTrazoDePantalla', 'pantalla-trazo-llega', SOLO_MAC),
        escuchar('alMandoDePantalla', 'pantalla-mando-llega', SOLO_MAC),
        escuchar('alPedirPantalla', 'pantalla-pide', SOLO_MAC),
        escuchar('alCambiarPantallas', 'pantalla-pantallas', SOLO_MAC)
    ];

    for (const entrada of SUPERFICIE) Object.freeze(entrada);
    Object.freeze(SUPERFICIE);

    const NOMBRES = new Map(SUPERFICIE.map(e => [e.nombre, e]));

    function porNombre(nombre) {
        return NOMBRES.get(nombre) || null;
    }

    /** El aviso que se manda por `canal`, o `null`. */
    function aviso(canal) {
        return SUPERFICIE.find(e => e.tipo === 'escuchar' && e.canal === canal) || null;
    }

    /**
     * Lo que viaja por el canal, a partir de los argumentos con que se llamó.
     *
     * La usan el servidor —que recibe los argumentos sueltos, como se escribieron
     * en la ventana— y las pruebas. El preload tiene su propia copia de estas
     * tres líneas porque con `sandbox: true` no puede importar nada que no sea
     * de Electron; `tests/remoto.test.js` compara las dos entrada por entrada.
     */
    function carga(entrada, valores) {
        if (entrada.args === SIN) return undefined;
        if (entrada.args === DIRECTO) return valores[0];
        return Object.fromEntries(entrada.args.map((nombre, i) => [nombre, valores[i]]));
    }

    /** Lo que no es una lista donde la declaración dice `*`: se rechaza, no se saltea. */
    const ILEGIBLE = { ilegible: true };

    function buscar(valor, partes) {
        if (!partes.length) return [valor];
        const [primera, ...resto] = partes;
        if (valor === null || valor === undefined) return [];
        if (primera === '*') return Array.isArray(valor) ? valor.flatMap(v => buscar(v, resto)) : [ILEGIBLE];
        if (typeof valor !== 'object') return [ILEGIBLE];
        return buscar(valor[primera], resto);
    }

    /**
     * Las rutas que trae una carga, según lo que declara su entrada.
     *
     * Vuelve con cada valor encontrado y no solo con los que son cadenas: lo que
     * está donde tendría que haber una ruta y no lo es —un número, un objeto,
     * una lista donde iba una sola— también tiene que llegar a quien decide,
     * que lo rechaza. Saltearlo sería dejar que un handler lo interprete.
     */
    function rutasDe(entrada, carga) {
        const salida = [];
        for (const [donde, como] of Object.entries(entrada.rutas || {})) {
            for (const valor of buscar(carga, donde === '.' ? [] : donde.split('.'))) salida.push({ donde, como, valor });
        }
        return salida;
    }

    /**
     * Con qué prefijo viaja la declaración hasta el preload.
     *
     * Viaja como argumento del proceso de la ventana (`additionalArguments`),
     * que es lo único que un preload con `sandbox: true` puede leer al arrancar
     * sin preguntarle nada al main: no tiene `fs` ni `require` de archivos
     * propios.
     */
    const ARGUMENTO = '--rv-canales=';

    /** El argumento para `webPreferences.additionalArguments`. Solo lo que el preload usa. */
    function argumento() {
        const datos = SUPERFICIE.map(({ nombre, tipo, canal, args }) => ({ nombre, tipo, canal, args }));
        return `${ARGUMENTO}${JSON.stringify(datos)}`;
    }

    return { SUPERFICIE, TODOS, QUIEN_PIDIO, LOS_DEMAS, ADENTRO, RECIENTE, ARGUMENTO, porNombre, aviso, carga, rutasDe, argumento };
});
