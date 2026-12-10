'use strict';
/**
 * preload.js — La única puerta entre la ventana y el sistema.
 *
 * La ventana no tiene Node: pide cosas por acá y el proceso principal decide.
 * La ruta de una carpeta arrastrada se obtiene con `webUtils.getPathForFile`,
 * porque desde Electron 32 el `File.path` de siempre ya no existe y el drop
 * quedaba sin ruta y sin error.
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');

/**
 * Un escuchador de un canal que el proceso principal manda sin que nadie pida.
 *
 * Esto eran siete bloques de cuatro líneas idénticas cambiando solo el nombre
 * del canal. Acá está la única línea que pensaba alguna de las siete:
 * `removeAllListeners` antes de cada registro, porque la ventana vuelve a
 * cablear todo al recargarse y dos escuchadores del mismo canal pintarían dos
 * veces.
 *
 * El `fn(carga)` cubre también a los canales que no mandan nada —`fn(undefined)`
 * es lo mismo que `fn()` para quien los usa—, así que no hace falta una
 * variante.
 */
const escuchar = canal => fn => {
    ipcRenderer.removeAllListeners(canal);
    ipcRenderer.on(canal, (e, carga) => fn(carga));
};

contextBridge.exposeInMainWorld('rv', {
    appInfo: () => ipcRenderer.invoke('app-info'),
    doctor: () => ipcRenderer.invoke('doctor'),

    // Pantalla completa. Sin argumento alterna. El aviso llega siempre, también
    // cuando la llenó el botón verde o el gesto del trackpad y no la app.
    ventanaLlena: quiero => ipcRenderer.invoke('ventana-llena', quiero),
    alCambiarVentanaLlena: escuchar('ventana-llena-cambia'),

    // Lo que falta en esta Mac y cómo instalarlo desde la app.
    dependenciasEstado: () => ipcRenderer.invoke('dependencias-estado'),
    dependenciasInstalar: clave => ipcRenderer.invoke('dependencias-instalar', clave),
    dependenciasCancelar: clave => ipcRenderer.invoke('dependencias-cancelar', clave),
    alProgresoDependencias: escuchar('dependencias-progreso'),
    anotar: (evento, datos) => ipcRenderer.invoke('registro-anotar', { evento, datos }),
    registroTexto: () => ipcRenderer.invoke('registro-texto'),

    ajustesLeer: () => ipcRenderer.invoke('ajustes-leer'),
    // Parchear y no guardar: la ventana manda SOLO las claves que cambió y el
    // motor las funde contra lo que el disco dice ahora. No hay forma de
    // escribir el documento entero desde acá, y es deliberado — con la de
    // antes, cinco módulos lo armaban cada uno sobre su copia cacheada y dos
    // guardados casi simultáneos se pisaban. Ver `engine/ajustes.parchear`.
    ajustesParchear: parcial => ipcRenderer.invoke('ajustes-parchear', parcial),
    llmModelos: config => ipcRenderer.invoke('llm-modelos', config),
    llmProbar: config => ipcRenderer.invoke('llm-probar', config),
    // La sesión de Claude la tiene el CLI, y al CLI lo invoca el main: acá no
    // viaja ningún token porque no hay ninguno que guardar.
    claudeSesion: () => ipcRenderer.invoke('claude-sesion'),
    claudeSalir: () => ipcRenderer.invoke('claude-salir'),
    cacheVaciar: () => ipcRenderer.invoke('cache-vaciar'),

    // La consulta a GitHub y la descarga viven en el proceso principal, como
    // todo lo que sale a la red: la ventana tiene `connect-src 'self'` y no
    // podría ni intentarlo. Bajar e instalar van sin argumentos porque la url
    // y la ruta del instalador las recuerda el main; mandarlas desde acá sería
    // poder bajar o abrir cualquier cosa.
    actualizacionBuscar: () => ipcRenderer.invoke('actualizacion-buscar'),
    actualizacionDescargar: () => ipcRenderer.invoke('actualizacion-descargar'),
    actualizacionCancelar: () => ipcRenderer.invoke('actualizacion-cancelar'),
    actualizacionInstalar: () => ipcRenderer.invoke('actualizacion-instalar'),
    alAvanzarActualizacion: escuchar('actualizacion-avanza'),

    elegirCarpeta: () => ipcRenderer.invoke('elegir-carpeta'),
    carpetasRecientes: () => ipcRenderer.invoke('carpetas-recientes'),
    olvidarCarpeta: ruta => ipcRenderer.invoke('olvidar-carpeta', ruta),
    abrirCarpeta: raiz => ipcRenderer.invoke('abrir-carpeta', raiz),
    prepararVideo: ruta => ipcRenderer.invoke('preparar-video', ruta),
    formaDeOnda: ruta => ipcRenderer.invoke('forma-de-onda', ruta),

    // Procesar el audio con Audio Pro. El token de Adobe no pasa por acá en
    // ningún sentido: la ventana pide y recibe estado —si hay sesión, de
    // quién, y si quedan créditos—, y el que lo guarda y lo manda es el
    // proceso principal. Pegar un token a mano va en una sola dirección.
    adobeEstado: () => ipcRenderer.invoke('adobe-estado'),
    adobeVerificar: () => ipcRenderer.invoke('adobe-verificar'),
    adobeEntrar: () => ipcRenderer.invoke('adobe-entrar'),
    adobeSalir: () => ipcRenderer.invoke('adobe-salir'),
    adobeUsarToken: texto => ipcRenderer.invoke('adobe-usar-token', texto),
    alCambiarAdobe: escuchar('adobe-cambia'),
    audioCandidatas: () => ipcRenderer.invoke('audio-candidatas'),
    audioProcesar: archivos => ipcRenderer.invoke('audio-procesar', { archivos }),
    audioCancelar: () => ipcRenderer.invoke('audio-cancelar'),
    alAvanzarAudio: escuchar('audio-avance'),
    // Procesar reemplaza el render en su lugar. `audioAntes` arma el mismo
    // video con el audio original, para escuchar la diferencia; `audioVolver`
    // deshace el proceso. El aviso llega cuando un render cambió de audio,
    // por cualquiera de los dos caminos, para que la ventana lo recargue.
    audioAntes: ruta => ipcRenderer.invoke('audio-antes', ruta),
    audioVolver: ruta => ipcRenderer.invoke('audio-volver', ruta),
    alReemplazarAudio: escuchar('audio-reemplazado'),
    // Mandar clases a la papelera del Mac. La ventana manda qué renglones y
    // con qué alcance, nunca rutas: lo que se tira lo arma el main con la
    // carpeta que él escaneó. `firma` es lo que se confirmó en el diálogo.
    borrarPlan: (ids, alcance) => ipcRenderer.invoke('borrar-plan', { ids, alcance }),
    borrarEjecutar: (ids, alcance, firma) => ipcRenderer.invoke('borrar-ejecutar', { ids, alcance, firma }),
    abrirEdicion: ruta => ipcRenderer.invoke('abrir-edicion', ruta),
    exportarFeedback: clase => ipcRenderer.invoke('exportar-feedback', { clase }),

    comentariosLeer: ruta => ipcRenderer.invoke('comentarios-leer', ruta),
    comentarioAgregar: (ruta, comentario) => ipcRenderer.invoke('comentario-agregar', { ruta, comentario }),
    comentarioEditar: (ruta, id, cambios) => ipcRenderer.invoke('comentario-editar', { ruta, id, cambios }),
    comentarioBorrar: (ruta, id) => ipcRenderer.invoke('comentario-borrar', { ruta, id }),
    comentarioImagenes: (ruta, id, t, dibujo, cuadro) => ipcRenderer.invoke('comentario-imagenes', { ruta, id, t, dibujo, cuadro }),
    comentariosAplicar: (ruta, datos) => ipcRenderer.invoke('comentarios-aplicar', { ruta, datos }),

    // Los archivos que se le cuelgan a UN comentario. `adjuntosUsos` trae la
    // tabla con la que se arma el selector: los dos rótulos los escribe el
    // motor, que es el mismo que después escribe la frase en el `feedback.md`.
    adjuntosUsos: () => ipcRenderer.invoke('adjuntos-usos'),
    elegirAdjuntos: () => ipcRenderer.invoke('elegir-adjuntos'),
    adjuntoOjear: ruta => ipcRenderer.invoke('adjunto-ojear', ruta),
    comentarioAdjuntar: (ruta, id, entradas) => ipcRenderer.invoke('comentario-adjuntar', { ruta, id, entradas }),
    comentarioAdjuntoQuitar: (ruta, id, archivo) => ipcRenderer.invoke('comentario-adjunto-quitar', { ruta, id, archivo }),
    comentarioAdjuntoUso: (ruta, id, archivo, uso) => ipcRenderer.invoke('comentario-adjunto-uso', { ruta, id, archivo, uso }),
    papeleraVaciar: ruta => ipcRenderer.invoke('papelera-vaciar', ruta),

    generalLeer: () => ipcRenderer.invoke('general-leer'),
    generalGuardar: texto => ipcRenderer.invoke('general-guardar', texto),
    referenciasListar: () => ipcRenderer.invoke('referencias-listar'),
    referenciasAgregar: entrada => ipcRenderer.invoke('referencias-agregar', entrada),
    referenciasQuitar: file => ipcRenderer.invoke('referencias-quitar', file),
    elegirReferencias: () => ipcRenderer.invoke('elegir-referencias'),

    refinar: entrada => ipcRenderer.invoke('refinar', entrada),
    instruccionBorrar: ruta => ipcRenderer.invoke('instruccion-borrar', ruta),

    dictadoEstado: () => ipcRenderer.invoke('dictado-estado'),
    dictadoEmpezar: () => ipcRenderer.invoke('dictado-empezar'),
    dictadoTrozo: bytes => ipcRenderer.invoke('dictado-trozo', bytes),
    dictadoLeer: opciones => ipcRenderer.invoke('dictado-leer', opciones),
    dictadoCerrar: () => ipcRenderer.invoke('dictado-cerrar'),

    abrirEnFinder: ruta => ipcRenderer.invoke('abrir-en-finder', ruta),
    abrirArchivo: ruta => ipcRenderer.invoke('abrir-archivo', ruta),
    copiar: texto => ipcRenderer.invoke('copiar', texto),
    confirmar: carga => ipcRenderer.invoke('confirmar', carga),

    // La ruta de lo que se suelta en la ventana. Es lo único que el renderer no
    // puede averiguar solo.
    rutaDe: file => {
        try {
            return webUtils.getPathForFile(file);
        } catch (e) {
            return null;
        }
    },

    // La segunda pantalla. `decir` va de la ventana principal a la de mirar, y
    // `trazo` vuelve: lo que se dibuja con el Pencil en el iPad entra a la
    // misma pizarra que lo que se dibuja con el mouse en la Mac.
    pantallas: () => ipcRenderer.invoke('pantallas'),
    // Con el id de la pantalla: con un monitor vertical y el iPad enchufados a
    // la vez, «la otra» no existe y había que poder decir cuál.
    pantallaAbrir: id => ipcRenderer.invoke('pantalla-abrir', id),
    pantallaCerrar: () => ipcRenderer.invoke('pantalla-cerrar'),
    pantallaDecir: carga => ipcRenderer.invoke('pantalla-decir', carga),
    pantallaTrazo: trazo => ipcRenderer.invoke('pantalla-trazo', trazo),
    pantallaMando: mando => ipcRenderer.invoke('pantalla-mando', mando),
    pantallaLista: () => ipcRenderer.invoke('pantalla-lista'),

    // El worker de render: la pestaña de Render pregunta y escucha, y puede
    // encenderlo y apagarlo. Nada más — quién lo lanza y con qué argumentos es
    // del main, que es el único que puede ocupar media máquina.
    tallerEstado: () => ipcRenderer.invoke('taller-estado'),
    tallerArrancar: opciones => ipcRenderer.invoke('taller-arrancar', opciones),
    tallerParar: () => ipcRenderer.invoke('taller-parar'),
    tallerLog: () => ipcRenderer.invoke('taller-log'),
    tallerCarpeta: () => ipcRenderer.invoke('taller-carpeta'),
    tallerElegir: () => ipcRenderer.invoke('taller-elegir'),

    // El skill de Reviewer para Claude. `raiz` solo propone dónde guardarlo.
    skillDatos: () => ipcRenderer.invoke('skill-datos'),
    skillExportar: raiz => ipcRenderer.invoke('skill-exportar', { raiz }),

    alAvanzarProxy: escuchar('proxy-avance'),
    alCambiarTaller: escuchar('taller-estado'),
    alCambiarCurso: escuchar('taller-curso'),
    alPrepararTaller: escuchar('taller-preparando'),
    alAvanzarExport: escuchar('exportar-avanza'),
    alHacerClaude: escuchar('claude-hizo'),
    alLlegarRenders: escuchar('carpeta-novedades'),
    alDecirPantalla: escuchar('pantalla-dice'),
    alEstadoPantalla: escuchar('pantalla-estado'),
    alTrazoDePantalla: escuchar('pantalla-trazo-llega'),
    alMandoDePantalla: escuchar('pantalla-mando-llega'),
    alPedirPantalla: escuchar('pantalla-pide'),
    alCambiarPantallas: escuchar('pantalla-pantallas')
});
