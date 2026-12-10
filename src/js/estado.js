'use strict';
/**
 * estado.js — Lo que la ventana sabe ahora mismo.
 *
 * Un solo objeto y no uno por módulo: el reproductor, el panel y el canvas
 * tienen que estar de acuerdo en qué versión está abierta y a qué cuadro apunta
 * el cabezal, y tres copias de esa respuesta es como se desincronizan.
 */

export const estado = {
    raiz: null,
    clases: [],
    /** La clase abierta y, adentro de ella, la versión. */
    claseId: null,
    version: null,
    /** Lo que devolvió el motor para esa versión: comentarios, cuenta, rutas. */
    datos: null,
    /** El comentario del curso entero. */
    general: null,
    referencias: [],
    /**
     * Las clases con una entrega que todavía no se miró, por id.
     *
     * Vale para los dos momentos: antes de recargar son las que el vigía vio
     * aparecer en el disco, y después de recargar son las que acaban de
     * entrar. Es el mismo conjunto y por eso es una sola cosa — el verde del
     * renglón significa «esta no la viste», y recargar no cambia eso.
     */
    nuevas: new Set(),
    /**
     * Las clases elegidas en la lista con ⌘ y ⇧, por id, que es sobre lo que
     * actúa el clic derecho. Las arma `seleccion.js`.
     *
     * No es `claseId`: esa es la que está abierta en el visor, y puede estar
     * entre las elegidas o no. Un solo campo para las dos cosas obligaría a
     * abrir una clase para poder elegirla, que es justo lo que ⌘ clic evita.
     */
    seleccion: { elegidas: new Set(), ancla: null, base: new Set() },
    /** El tramo marcado con ⇧I y ⇧O, si hay. */
    rango: { desde: null, hasta: null },
    /** Qué comentario está resaltado (y mostrando su dibujo sobre el video). */
    mirado: null,
    /** Qué comentario guardado está abierto en el redactor, o `null`. */
    editando: null,
    /**
     * Si hay un comentario a medio escribir. Lo lleva `redactor.js`, y está acá
     * y no allá porque `paneles.js` lo necesita para saber si la franja de
     * abajo tiene algo que mostrar, y `redactor.js` ya importa a `paneles.js`:
     * preguntárselo al redactor sería un ciclo.
     */
    redactando: false,
    /**
     * Si la ventana está a pantalla completa. Lo escribe `cine.js` cuando avisa
     * la ventana —que es la única que lo sabe, ver ahí— y lo lee `paneles.js`,
     * que a pantalla completa manda el redactor abajo.
     */
    cine: false,
    ajustes: null,
    puedeDictar: false
};

export function claseActual() {
    return estado.clases.find(c => c.id === estado.claseId) || null;
}

/** La versión que se abre al tocar la clase: la última. */
export function ultimaDe(clase) {
    return clase.versiones[clase.versiones.length - 1] || null;
}

export function fps() {
    return (estado.version && estado.version.media && estado.version.media.fps) || 25;
}

export function rutaActual() {
    return estado.version ? estado.version.ruta : null;
}

export function comentarios() {
    return (estado.datos && estado.datos.comentarios) || [];
}

export function comentarioPorId(id) {
    return comentarios().find(c => c.id === id) || null;
}
