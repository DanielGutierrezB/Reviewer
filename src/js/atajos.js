'use strict';
/**
 * atajos.js — Las dos teclas que el editor elige, y la tabla de las que no.
 *
 * Casi todos los atajos de Reviewer son fijos y están donde se usan: las letras
 * del reproductor en `reproductor.js`, `⌘S`/`⌘E`/`⌘B` en `paneles.js`, `⌘F` y
 * `H` en `encuadre.js`, `G` en `margenes.js`. Acá viven las dos que se eligen desde Ajustes —pantalla
 * completa y oscurecer alrededor— y la razón de que sean elegibles es la misma
 * para las dos: ninguna tiene una tecla obvia que esté libre.
 *
 * `F` de *full screen* lo está, y es el valor de fábrica. La de oscurecer no:
 * en Lightroom es `L`, que acá es el shuttle hacia adelante del reproductor y
 * no se puede tocar sin romper la mano de todo el que edita. `⇧L` tampoco
 * sirve, aunque lo parezca: el reproductor atiende `L` y `⇧L` por el mismo
 * lado (ver `DEL_REPRODUCTOR`).
 *
 * Sale **`U`** de fábrica, que es la que eligió el editor probándola. Tiene un
 * costo y conviene saberlo: al ser una letra sola, no corre mientras se
 * escribe un comentario, cosa que una combinación con `⌥` sí haría. Se
 * prefirió la tecla cómoda, que es la que se usa mirando, antes que la que
 * también sirve tecleando.
 *
 * **Un atajo se guarda como texto normalizado**, `"f"`, `"shift+l"`,
 * `"meta+alt+f"`: los modificadores en un orden fijo y la tecla en minúscula.
 * Guardar el evento tal cual —`{key:'L', shiftKey:true}`— obligaría a comparar
 * campo por campo en cada tecleo y a decidir cada vez si `'L'` y `'l'` son la
 * misma; normalizado, comparar es `===`.
 *
 * **La tabla de ocupadas es la única que hay y vive acá.** Es la que usa
 * Ajustes para avisar «esa ya es la de X» antes de guardar, y está escrita a
 * mano porque los atajos fijos no se declaran en ningún lado: están repartidos
 * en los `teclas()` de cada módulo. Una tabla a mano se queda vieja, sí, y por
 * eso el aviso es un aviso y no una prohibición: si alguien agrega un atajo fijo
 * y se olvida de anotarlo acá, lo peor que pasa es que Ajustes deje elegir una
 * tecla que ya hace otra cosa, y no que la app se niegue a arrancar.
 *
 * **Y se quedó vieja, que es la prueba de que es frágil.** Le faltaban `⌃Z` y
 * `⌃⇧Z` —el deshacer de `teclado.js` acepta `⌘` y `⌃`— y todo el menú que Electron
 * le pone a la app por defecto, con el que Ajustes dejaba grabar «pantalla
 * completa = ⌘R» sin avisar que eso recarga la ventana. La salida de fondo no
 * es otra tabla sino que no haya tabla: un solo despachador donde cada módulo
 * declare sus teclas —qué combinación, qué hace, si corre adentro de un campo—
 * y del que salgan a la vez el `keydown` y la lista de ocupadas; y para el menú
 * del sistema, un `Menu.setApplicationMenu` propio en `main.js` con los
 * aceleradores escritos en un lugar que esto pueda leer. Hasta entonces, el
 * que agregue un atajo fijo lo anota acá.
 */

import { $, enCampoDeTexto } from './chrome.js';
import { estado } from './estado.js';
import * as cine from './cine.js';
import * as foco from './foco.js';

/** Las dos acciones que se pueden reasignar, con su tecla de fábrica. */
export const ACCIONES = [
    {
        clave: 'cine',
        nombre: 'Pantalla completa',
        porDefecto: 'f',
        nota: 'La ventana toma el monitor entero y las columnas se van. Los controles vuelven solos al mover el mouse.'
    },
    {
        clave: 'foco',
        nombre: 'Oscurecer alrededor',
        porDefecto: 'u',
        nota: 'Como las luces de Lightroom: una vez atenúa la interfaz, dos la apaga del todo, tres vuelve.'
    }
];

/** Lo que hace cada acción cuando llega su tecla. */
const HACE = {
    cine: () => cine.alternar(),
    foco: () => foco.alternar()
};

/**
 * Las letras del reproductor, que se llevan también su versión con Shift.
 *
 * `reproductor.teclas` mira `evento.key` y tiene escritos los dos casos de cada
 * letra —`case 'l': case 'L'`— así que `⇧L` entra por el mismo lado que `L` y
 * hace shuttle igual. Agregar Shift NO libera ninguna de estas siete, y vale
 * tenerlo anotado porque es exactamente el error que se cometió acá: `⇧L`
 * parecía la tecla obvia para las luces de Lightroom y nunca llegaba.
 */
const DEL_REPRODUCTOR = {
    j: 'rebobinar en el reproductor',
    k: 'pausar en el reproductor',
    l: 'avanzar en el reproductor',
    i: 'marcar la entrada',
    o: 'marcar la salida',
    m: 'dejar un marcador',
    c: 'comentar'
};

/**
 * Las teclas que ya hacen algo, y qué.
 *
 * Solo las que se pueden llegar a elegir desde Ajustes: las flechas, el espacio
 * y Escape no entran porque `normalizar` no los acepta, así que no hay manera
 * de pedirlos.
 *
 * Deshacer y rehacer van con `⌘` y con `⌃` porque `teclado.js` los atiende con
 * cualquiera de los dos (`metaKey || ctrlKey`).
 */
const TOMADOS = {
    h: 'la mano para mover el video',
    g: 'los márgenes seguros',
    'shift+z': 'el zoom de la forma de onda',
    'alt+x': 'quitar el tramo',
    'meta+s': 'esconder las clases',
    'meta+e': 'esconder los comentarios',
    'meta+b': 'esconder la forma de onda',
    'meta+f': 'encajar el video',
    'meta+z': 'deshacer',
    'meta+shift+z': 'rehacer',
    'ctrl+z': 'deshacer',
    'ctrl+shift+z': 'rehacer'
};

/**
 * El menú que Electron le pone a la app cuando nadie define uno, y acá nadie lo
 * define: `main.js` no llama a `Menu.setApplicationMenu`.
 *
 * Elegir una de estas es jugarse a quién atiende la tecla, si el menú o la
 * ventana, y casi todas hacen algo que no se quiere de rebote: `⌘R` recarga la
 * ventana y se lleva el comentario a medio escribir, `⌘W` la cierra, `⌘Q`
 * cierra la app, `⌘H` y `⌘M` la sacan de la pantalla. Eso no se descubre
 * probando la tecla: se descubre perdiendo algo. `⌃⌘F` es la pantalla completa
 * del sistema, que con la de acá serían dos cosas peleándose por lo mismo. Las
 * de edición —`⌘A`, `⌘C`, `⌘V`, `⌘X`— son las de cualquier campo de texto.
 */
const DEL_MENU = {
    'meta+r': 'recargar la ventana (menú de la app)',
    'meta+shift+r': 'recargar la ventana (menú de la app)',
    'meta+w': 'cerrar la ventana (menú de la app)',
    'meta+q': 'salir de la app (menú de la app)',
    'meta+h': 'ocultar la app (menú de la app)',
    'meta+alt+h': 'ocultar las otras apps (menú de la app)',
    'meta+m': 'minimizar la ventana (menú de la app)',
    'meta+ctrl+f': 'la pantalla completa del sistema (menú de la app)',
    'meta+alt+i': 'abrir las herramientas de desarrollo (menú de la app)',
    'meta+0': 'volver al tamaño real (menú de la app)',
    'meta+a': 'seleccionar todo',
    'meta+c': 'copiar',
    'meta+v': 'pegar',
    'meta+x': 'cortar'
};
Object.assign(TOMADOS, DEL_MENU);

for (const [tecla, que] of Object.entries(DEL_REPRODUCTOR)) {
    TOMADOS[tecla] = que;
    TOMADOS[`shift+${tecla}`] = que;
}

/** El orden en que se escriben los modificadores. Fijo, o `===` no sirve. */
const MODIFICADORES = ['meta', 'ctrl', 'alt', 'shift'];

const SIGNO = { meta: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧' };

/**
 * La tecla de cada acción. Arranca con la de fábrica de `ACCIONES` —escrita
 * una sola vez, ahí— y `wire` la pisa con la de `ajustes.json`.
 */
const sesion = Object.fromEntries(ACCIONES.map(a => [a.clave, a.porDefecto]));

/**
 * Un evento de teclado, vuelto texto normalizado. `''` si no sirve de atajo.
 *
 * Se mira `evento.code` y no `evento.key` para la letra, y esa es la decisión
 * que hace que esto ande con `⌥`. En macOS, `⌥L` no deja `key: 'l'`: deja
 * `key: '¬'`, porque el sistema compone el carácter antes de que llegue acá.
 * Guardar `¬` funcionaría hasta que alguien cambie la distribución del teclado.
 * `code` es la tecla física —`KeyL`— y no cambia con el idioma del teclado ni
 * con los modificadores.
 *
 * Solo letras, dígitos y las de función: lo demás es impredecible entre
 * distribuciones, y un atajo que anda en un teclado y no en otro es peor que
 * uno que no se puede elegir.
 */
export function normalizar(evento) {
    const code = String((evento && evento.code) || '');
    let tecla = '';
    if (/^Key[A-Z]$/.test(code)) tecla = code.slice(3).toLowerCase();
    else if (/^Digit[0-9]$/.test(code)) tecla = code.slice(5);
    else if (/^F([1-9]|1[0-2])$/.test(code)) tecla = code.toLowerCase();
    if (!tecla) return '';

    const partes = [];
    if (evento.metaKey) partes.push('meta');
    if (evento.ctrlKey) partes.push('ctrl');
    if (evento.altKey) partes.push('alt');
    if (evento.shiftKey) partes.push('shift');
    partes.push(tecla);
    return partes.join('+');
}

/** Un atajo guardado, como se escribe en pantalla: `⇧L`, `F`, `⌥⌘F`. */
export function bonito(desc) {
    const partes = String(desc || '').split('+');
    const tecla = partes.pop() || '';
    if (!tecla) return 'ninguna';
    const signos = MODIFICADORES.filter(m => partes.includes(m)).map(m => SIGNO[m]).join('');
    return signos + tecla.toUpperCase();
}

/**
 * Si este atajo ya hace otra cosa, qué cosa. `null` si está libre.
 *
 * También avisa cuando choca con la OTRA acción de acá: elegir `F` para las dos
 * dejaría una de ellas muerta sin decir por qué.
 */
export function quienUsa(desc, menosEsta) {
    if (!desc) return null;
    if (TOMADOS[desc]) return TOMADOS[desc];
    const otra = ACCIONES.find(a => a.clave !== menosEsta && sesion[a.clave] === desc);
    return otra ? otra.nombre.toLowerCase() : null;
}

/** El atajo de una acción, como texto normalizado. */
export function leer(clave) {
    return sesion[clave] || '';
}

/** Cambia un atajo y lo guarda. `''` deja la acción sin tecla. */
export async function poner(clave, desc) {
    if (!(clave in sesion)) return;
    sesion[clave] = String(desc || '');
    estado.ajustes = await window.rv.ajustesParchear({ atajos: { ...sesion } });
}

/**
 * Las dos teclas elegidas, en el `keydown` de la app.
 *
 * **Un atajo sin `⌘`, `⌃` ni `⌥` no corre mientras se escribe.** `⇧L` adentro
 * de un comentario es una ele mayúscula y nada más; con `⌘` o `⌥` no hay letra
 * que escribir, así que ahí sí corre, y es el caso que importa: oscurecer la
 * pantalla mientras se redacta un comentario es justamente cuando se quiere.
 */
export function teclas(evento) {
    const desc = normalizar(evento);
    if (!desc) return false;

    const accion = ACCIONES.find(a => sesion[a.clave] && sesion[a.clave] === desc);
    if (!accion) return false;

    const soloShift = !evento.metaKey && !evento.ctrlKey && !evento.altKey;
    if (soloShift && enCampoDeTexto(evento)) return false;

    HACE[accion.clave]();
    return true;
}

export function wire() {
    const guardados = (estado.ajustes && estado.ajustes.atajos) || {};
    for (const accion of ACCIONES) {
        const desc = guardados[accion.clave];
        sesion[accion.clave] = typeof desc === 'string' ? desc : accion.porDefecto;
    }
}

/** El campo de Ajustes que graba una tecla. Lo usa `ajustes.js`. */
export function grabador(caja, clave, alCambiar) {
    const boton = caja.querySelector('.atajo-tecla');
    const aviso = caja.querySelector('.atajo-aviso');
    let grabando = false;

    const pintar = () => {
        const desc = leer(clave);
        boton.textContent = grabando ? 'Apretá la tecla…' : (desc ? bonito(desc) : 'Sin tecla');
        boton.classList.toggle('is-grabando', grabando);
        if (!grabando) {
            const choca = quienUsa(desc, clave);
            aviso.textContent = choca ? `Ojo: también es ${choca}.` : '';
            aviso.className = `atajo-aviso${choca ? ' is-mal' : ''}`;
        } else {
            aviso.textContent = 'Escape cancela, Borrar la deja sin tecla.';
            aviso.className = 'atajo-aviso';
        }
    };

    boton.addEventListener('click', () => {
        grabando = !grabando;
        pintar();
    });

    // En captura y en la caja, no en la ventana: mientras se graba, la tecla no
    // puede llegar a nadie más. Sin esto, grabar `F` reproduciría el video
    // detrás del panel, y grabar `⌘S` plegaría las clases.
    boton.addEventListener('keydown', async evento => {
        if (!grabando) return;
        evento.preventDefault();
        evento.stopPropagation();

        if (evento.key === 'Escape') { grabando = false; return pintar(); }
        if (evento.key === 'Backspace' || evento.key === 'Delete') {
            grabando = false;
            await poner(clave, '');
            pintar();
            if (alCambiar) alCambiar();
            return;
        }
        // Un modificador solo no es un atajo: se sigue esperando la tecla.
        if (['Meta', 'Control', 'Alt', 'Shift'].includes(evento.key)) return;

        const desc = normalizar(evento);
        if (!desc) {
            aviso.textContent = 'Esa no se puede: tiene que ser una letra, un número o una F.';
            aviso.className = 'atajo-aviso is-mal';
            return;
        }
        grabando = false;
        await poner(clave, desc);
        pintar();
        if (alCambiar) alCambiar();
    });

    boton.addEventListener('blur', () => { grabando = false; pintar(); });
    pintar();
    return pintar;
}

/** Pinta las dos filas de Ajustes. Las arma `ajustes.js` con este molde. */
export function filas() {
    return ACCIONES.map(a => `
        <div class="atajo" data-atajo="${a.clave}">
            <div class="atajo-que">
                <span class="atajo-nombre">${a.nombre}</span>
                <span class="atajo-nota">${a.nota}</span>
            </div>
            <button type="button" class="atajo-tecla" title="Tocá y apretá la tecla que quieras"></button>
            <span class="atajo-aviso"></span>
        </div>
    `).join('');
}

/** El nodo de Ajustes existe antes que esto; `$` acá es solo para el wire. */
export function montar(alCambiar) {
    const host = $('#atajos-lista');
    if (!host) return;
    host.innerHTML = filas();
    for (const a of ACCIONES) {
        grabador(host.querySelector(`[data-atajo="${a.clave}"]`), a.clave, alCambiar);
    }
}
