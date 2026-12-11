'use strict';
/**
 * iconos.js — Los dibujos de los mandos del reproductor.
 *
 * Están dibujados y no escritos con caracteres. «◀|» y «|▶» eran dos glifos
 * Unicode pegados, y ahí está el problema que se veía: el triángulo y la barra
 * vienen de la misma tipografía pero no comparten caja. La barra vertical se
 * apoya en la línea base del texto y ocupa el alto de una letra; el triángulo
 * está centrado en su propio cuadro y es más alto. Pegados, la barra queda
 * corrida hacia abajo y más corta que el triángulo de al lado — que es
 * exactamente lo que se ve en los dos botones de al lado del play.
 *
 * No hay forma de arreglar eso con CSS: no se puede mover media letra de un
 * texto. Dibujados en un `viewBox` propio, cada pieza cae donde uno la pone.
 *
 * **Todos ocupan de 6.25 a 19.5 sobre 24 y están centrados en el 12.** Tres
 * botones en fila con los dibujos descentrados de a poco se ven torcidos sin
 * que se note por qué, así que la regla es que el centro del dibujo sea el
 * centro del botón, siempre.
 *
 * **Este es el único módulo que escribe la cadena del `<svg>` y el único que
 * decide el grosor del trazo.** Llegó a haber tres helpers `svg()` en tres
 * archivos, los tres con el mismo `viewBox`, el mismo `fill="none"` y el mismo
 * `stroke-linecap`, y con tres grosores distintos que nadie había comparado.
 * `svg`, `RELLENO` y `LINEA` se exportan para que el que necesite dibujar algo
 * importe en vez de volver a escribirlos.
 *
 * La excepción es `marca.js`, que se queda con los suyos y está bien que así
 * sea: lo lee `tools/hacer-icono.js` desde Node para generar el icono del
 * Dock, así que no puede depender de un módulo de la ventana —y además es otro
 * caso de uso, un dibujo de 16 px al que un trazo de acá le quedaría grueso—.
 * Si alguien intenta «unificar» los dos, rompe el generador de iconos.
 */

/** Alto y ancho de la caja de todos los dibujos. */
const CAJA = 24;

/**
 * @param {string} dentro Las piezas del dibujo.
 * @param {number} tamano A cuántos píxeles se pinta. 15 es la fila de botones
 *   de la barra del reproductor; la paleta del iPad pide 22 porque se toca con
 *   el dedo y con el lápiz.
 */
export function svg(dentro, tamano = 15, extra = '') {
    return `<svg viewBox="0 0 ${CAJA} ${CAJA}" width="${tamano}" height="${tamano}" aria-hidden="true"${extra}>${dentro}</svg>`;
}

/** Las piezas macizas: lo que marca una posición o un sentido de reproducción. */
export const RELLENO = 'fill="currentColor"';

/**
 * El triángulo va centrado por su caja y no por su centro de masa.
 *
 * Un triángulo tiene el peso visual del lado de la base, así que centrarlo por
 * su centroide lo correría casi un píxel a la derecha, que es lo que suele
 * hacerse cuando el play está solo. Acá está en una fila con cuatro dibujos
 * más que sí están centrados por caja: alineado con ellos se ve derecho, y
 * compensado se vería como el único corrido.
 */
export const play = svg(`<path ${RELLENO} d="M6 5 L18 12 L6 19 Z"/>`);

export const pausa = svg(
    `<rect ${RELLENO} x="7" y="5" width="3.5" height="14" rx="1"/>` +
    `<rect ${RELLENO} x="13.5" y="5" width="3.5" height="14" rx="1"/>`
);

/**
 * Un cuadro atrás y un cuadro adelante.
 *
 * La barra va del lado del play, que es como estaba. Lo que cambia es que
 * ahora mide lo mismo que el triángulo y está a su misma altura.
 */
export const cuadroAtras = svg(
    `<path ${RELLENO} d="M14.5 5 L14.5 19 L4.5 12 Z"/>` +
    `<rect ${RELLENO} x="16.5" y="5" width="3" height="14" rx="1"/>`
);

export const cuadroAdelante = svg(
    `<rect ${RELLENO} x="4.5" y="5" width="3" height="14" rx="1"/>` +
    `<path ${RELLENO} d="M9.5 5 L9.5 19 L19.5 12 Z"/>`
);

/**
 * Más lento y más rápido.
 *
 * Van de línea y no macizos a propósito. Los macizos son el transporte —dónde
 * está el cabezal y hacia dónde va—; estos dos no mueven el cabezal, cambian
 * a qué ritmo corre. Que se vean de otra familia evita leerlos como el
 * rebobinado que supieron ser, y el número que aparece al lado termina de
 * decirlo.
 */
/**
 * El grosor de todo lo que va de línea, en toda la app. Uno solo, y 2.2.
 *
 * Había tres —2.2 acá, 2 en la paleta del iPad y 1.5 en el icono del Dock— y
 * ninguno se había elegido mirando a los otros. Queda el 2.2 porque es el
 * único de los tres que se midió: sobre la caja de 24 es un 9 % del alto, que
 * es lo que hace que a los 15 px de un botón de barra el trazo siga leyéndose
 * y no se emplaste contra sí mismo en una curva cerrada. El número es del
 * `viewBox`, así que escala solo: los mismos 2.2 a los 22 px de la paleta del
 * iPad dan un trazo proporcionalmente igual, que es justo lo que no pasaba con
 * dos números distintos —los mismos dibujos de deshacer y rehacer se veían con
 * dos pesos y nadie lo había decidido—.
 *
 * El 1.5 de `marca.js` sigue aparte y con su propio motivo escrito: a 16 px un
 * trazo más grueso se cierra.
 */
export const LINEA = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';

export const masLento = svg(
    `<path ${LINEA} d="M12.25 6.5 L6.25 12 L12.25 17.5"/>` +
    `<path ${LINEA} d="M17.75 6.5 L11.75 12 L17.75 17.5"/>`
);

export const masRapido = svg(
    `<path ${LINEA} d="M11.75 6.5 L17.75 12 L11.75 17.5"/>` +
    `<path ${LINEA} d="M6.25 6.5 L12.25 12 L6.25 17.5"/>`
);

// ─── La barra de herramientas ─────────────────────────────────────
//
// Las piezas van sueltas y no ya metidas en un `<svg>` porque las dibujan dos
// pantallas a dos tamaños: la barra de la Mac a 15 px y la paleta del iPad a
// 22. Antes cada una tenía su copia del trazado, y así es como el mismo
// deshacer terminó con dos dibujos distintos.

export const PIEZAS = {
    libre: `<path ${LINEA} d="M3 17 C6 7 9 21 12.5 12 C15 5.5 18 13 21 8"/>`,
    flecha: `<path ${LINEA} d="M5 19 L16 8"/><path ${RELLENO} d="M20 4 L18.6 11.2 L12.8 5.4 Z"/>`,
    caja: `<rect ${LINEA} x="4" y="6.5" width="16" height="11" rx="1.5"/>`,
    elipse: `<ellipse ${LINEA} cx="12" cy="12" rx="8.5" ry="6.5"/>`,
    deshacer: `<path ${LINEA} d="M4.5 9.5 H14 A5 5 0 0 1 14 19.5 H8.5"/><path ${LINEA} d="M8.5 5 L4 9.5 L8.5 14"/>`,
    rehacer: `<path ${LINEA} d="M19.5 9.5 H10 A5 5 0 0 0 10 19.5 H15.5"/><path ${LINEA} d="M15.5 5 L20 9.5 L15.5 14"/>`,
    // La entrada y la salida son los corchetes de un NLE, con la flecha hacia
    // adentro del tramo: de acá en adelante, y de acá para atrás. De línea y
    // no macizos para no confundirse con los dos de cuadro del transporte, que
    // son triángulo y barra y están a dos botones.
    entrada: `<path ${LINEA} d="M9.5 5 H6 V19 H9.5"/><path ${LINEA} d="M13 8 L17 12 L13 16"/>`,
    salida: `<path ${LINEA} d="M14.5 5 H18 V19 H14.5"/><path ${LINEA} d="M11 8 L7 12 L11 16"/>`,
    quitarTramo: `<path ${LINEA} d="M7.5 5 H4.5 V19 H7.5 M16.5 5 H19.5 V19 H16.5"/><path ${LINEA} d="M9.5 9.5 L14.5 14.5 M14.5 9.5 L9.5 14.5"/>`,
    limpiar: `<path ${LINEA} d="M4.5 7 H19.5 M9.5 7 V4.5 H14.5 V7"/><path ${LINEA} d="M6.5 7 L7.5 19.5 H16.5 L17.5 7"/>`,
    // La mano que agarra la imagen, como en After Effects.
    mano: `<path ${LINEA} d="M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8"/>`
        + `<path ${LINEA} d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>`,
    // El modo dibujo: la yema de un dedo con el trazo que deja detrás. Es el
    // dedo y no un lápiz porque el lápiz dibuja siempre: lo que el modo
    // cambia es lo que hace el dedo.
    dedo: `<path ${LINEA} d="M12 14.5 L16.6 5.6 A2.1 2.1 0 0 1 20.3 7.6 L15.7 16.5 Z"/>`
        + `<path ${LINEA} d="M3.5 19.5 C6 15.5 8.5 21 11.5 17.5"/>`,
    // Más opciones: los tres puntos de cualquier renglón de iOS.
    mas: `<circle ${RELLENO} cx="6" cy="12" r="1.7"/><circle ${RELLENO} cx="12" cy="12" r="1.7"/><circle ${RELLENO} cx="18" cy="12" r="1.7"/>`,
    // La forma de onda: barras de alturas distintas alrededor de un centro.
    onda: `<path ${LINEA} d="M4 10.5 V13.5 M8 7 V17 M12 4.5 V19.5 M16 8.5 V15.5 M20 10.5 V13.5"/>`,
    adjuntar: `<path ${LINEA} d="M19.5 11.5 L12.2 18.8 A4.8 4.8 0 0 1 5.4 12 L12.9 4.5 A3.2 3.2 0 0 1 17.4 9 L10.2 16.2 A1.6 1.6 0 0 1 7.9 13.9 L14.6 7.2"/>`,
    borrar: `<path ${LINEA} d="M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5"/>`,
    // Encajar: cuatro escuadras mirando hacia adentro, que es como se dibuja
    // «traer de vuelta al tamaño del marco» en cualquier editor. Las flechas
    // hacia afuera son lo contrario —pantalla completa— y confundirlas acá
    // sería ofrecer salir justo donde se ofrece volver.
    encajar: `<path ${LINEA} d="M6.25 10.25 V6.25 H10.25 M13.75 6.25 H17.75 V10.25`
        + ` M17.75 13.75 V17.75 H13.75 M10.25 17.75 H6.25 V13.75"/>`,
    // Capturar el cuadro: una cámara de fotos y no un rectángulo con una
    // esquina doblada, que es «archivo». La joroba del visor va arriba al
    // medio, así que el cuerpo de 5.5 a 18.5 queda centrado en el 12.
    camara: `<path ${LINEA} d="M4.5 9 A1.5 1.5 0 0 1 6 7.5 H8.5 L10 5.5 H14 L15.5 7.5 H18`
        + ` A1.5 1.5 0 0 1 19.5 9 V17 A1.5 1.5 0 0 1 18 18.5 H6 A1.5 1.5 0 0 1 4.5 17 Z"/>`
        + `<circle ${LINEA} cx="12" cy="12.75" r="3.25"/>`,
    // Mandar el comentario: la flecha hacia arriba de cualquier chat.
    enviar: `<path ${LINEA} d="M12 18.5 V5.5 M6.5 11 L12 5.5 L17.5 11"/>`,
    // Pantalla completa: las flechas hacia afuera que deja libres `encajar`, y
    // para salir las mismas hacia adentro. Las escuadras ya son de volver a
    // encajar la imagen, y a pantalla completa están las dos a la vista.
    agrandar: `<path ${LINEA} d="M13.5 10.5 L18.5 5.5 M14.5 5.5 H18.5 V9.5 M10.5 13.5 L5.5 18.5 M5.5 14.5 V18.5 H9.5"/>`,
    achicar: `<path ${LINEA} d="M18.5 5.5 L13.5 10.5 M13.5 6.5 V10.5 H17.5 M5.5 18.5 L10.5 13.5 M6.5 13.5 H10.5 V17.5"/>`
};

export const deshacer = svg(PIEZAS.deshacer);
export const rehacer = svg(PIEZAS.rehacer);
export const entrada = svg(PIEZAS.entrada);
export const salida = svg(PIEZAS.salida);
export const quitarTramo = svg(PIEZAS.quitarTramo);
export const limpiar = svg(PIEZAS.limpiar);
export const onda = svg(PIEZAS.onda);
export const mano = svg(PIEZAS.mano);
export const modoDibujo = svg(PIEZAS.dedo);
export const mas = svg(PIEZAS.mas, 16);
export const encajar = svg(PIEZAS.encajar, 13);
/** La cruz de la pastilla de velocidad fija, al tamaño de las escuadras de la del zoom. */
export const quitarVelocidad = svg(PIEZAS.borrar, 13);
export const camara = svg(PIEZAS.camara);
export const enviar = svg(PIEZAS.enviar, 14);
export const agrandar = svg(PIEZAS.agrandar);
export const achicar = svg(PIEZAS.achicar);
export const lapices = {
    libre: svg(PIEZAS.libre),
    flecha: svg(PIEZAS.flecha),
    caja: svg(PIEZAS.caja),
    elipse: svg(PIEZAS.elipse)
};

/**
 * Volver a leer la carpeta: la flecha que da la vuelta.
 *
 * Era el «⟳» de la tipografía, y tenía el mismo problema que los glifos de
 * arriba: la fuente lo dibuja chico y apoyado en la línea base, así que en un
 * botón más grande quedaba caído y diminuto.
 */
export const recargar = svg(
    `<path ${LINEA} d="M19 12 A7 7 0 1 1 16.95 7.05"/>` +
    `<path ${LINEA} d="M17.5 3.5 V7.5 H13.5"/>`,
    16
);

// ─── Las acciones del pie del panel ───────────────────────────────
//
// A 14 px y al lado de su nombre: el dibujo no reemplaza a la palabra, la
// deja encontrar de un vistazo. Por eso cada uno dice una sola cosa —qué le
// pasa al trabajo— y no intenta explicar el botón entero.

const ACCION = 14;

/** Refinar: una varita, con la chispa del lado de la punta. */
export const refinar = svg(
    `<path ${LINEA} d="M5 19 L14.5 9.5"/>` +
    `<path ${LINEA} d="M17 4.5 V8.5 M15 6.5 H19"/>` +
    `<path ${LINEA} d="M19.5 12.5 V14.5 M18.5 13.5 H20.5"/>`,
    ACCION
);

/** Abrir en Finder: la carpeta, con algo que sale de ella. */
export const finder = svg(
    `<path ${LINEA} d="M4 7.5 A1.5 1.5 0 0 1 5.5 6 H9.5 L11.5 8 H18.5 A1.5 1.5 0 0 1 20 9.5 V17 A1.5 1.5 0 0 1 18.5 18.5 H5.5 A1.5 1.5 0 0 1 4 17 Z"/>` +
    `<path ${LINEA} d="M10.5 15 L14.5 11 M11.5 11 H14.5 V14"/>`,
    ACCION
);

/** Copiar la ruta: dos hojas, una encima de la otra. */
export const copiar = svg(
    `<rect ${LINEA} x="9" y="8.5" width="10.5" height="11" rx="2"/>` +
    `<path ${LINEA} d="M5.5 15.5 V6.5 A2 2 0 0 1 7.5 4.5 H15"/>`,
    ACCION
);

/** Las acciones de una tarjeta de comentario, al tamaño de las del pie. */
export const adjuntar = svg(PIEZAS.adjuntar, ACCION);
export const borrar = svg(PIEZAS.borrar, ACCION);
export const mejorar = refinar;
/** La tilde de un comentario hecho, adentro de su círculo. */
export const hecho = svg(`<path ${LINEA} stroke-width="3" d="M6 12.5 L10.5 17 L18.5 8"/>`, 12);

/**
 * La marca de «audio procesado»: la onda del botón de Audio Pro con tres
 * barras en vez de cinco y el trazo grueso. Se pinta a 7 px adentro de un
 * círculo, y a ese tamaño cinco barras de 2.2 se funden en una mancha.
 */
export const audioProcesado = svg(`<path ${LINEA} stroke-width="4.5" d="M6 9 V15 M12 5 V19 M18 9 V15"/>`, 7);

/** Exportar una clase: la bandeja, con lo que sale hacia arriba. */
export const exportar = svg(
    `<path ${LINEA} d="M5 13.5 V17.5 A1.5 1.5 0 0 0 6.5 19 H17.5 A1.5 1.5 0 0 0 19 17.5 V13.5"/>` +
    `<path ${LINEA} d="M12 15 V4.5 M8.5 8 L12 4.5 L15.5 8"/>`,
    ACCION
);

/**
 * Exportar todo: la misma bandeja, cargada.
 *
 * Es el mismo dibujo que el de una clase y no otro, a propósito: los dos hacen
 * lo mismo y lo que cambia es cuánto entra. Las dos rayas adentro son las
 * clases que van juntas.
 */
export const exportarTodo = svg(
    `<path ${LINEA} d="M4 12.5 V17.5 A1.5 1.5 0 0 0 5.5 19 H18.5 A1.5 1.5 0 0 0 20 17.5 V12.5"/>` +
    `<path ${LINEA} d="M12 11.5 V3.5 M9 6.5 L12 3.5 L15 6.5"/>` +
    `<path ${LINEA} d="M8 14.5 H16"/>`,
    ACCION
);

/**
 * Los márgenes seguros: el cuadro con las escuadras de la zona de títulos
 * adentro, que es como lo dibuja cualquier monitor de broadcast. Las escuadras
 * más finas que el marco, o a 15 px se empastan con él.
 */
export const margenes = svg(
    `<rect ${LINEA} x="3.5" y="5.5" width="17" height="13" rx="2"/>` +
    `<path ${LINEA} stroke-width="1.6" d="M7.5 11 V9 H9.5 M14.5 9 H16.5 V11 M16.5 13 V15 H14.5 M9.5 15 H7.5 V13"/>`
);
