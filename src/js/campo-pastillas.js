'use strict';
/**
 * campo-pastillas.js — El campo del redactor: texto con las referencias
 * dibujadas como pastillas, que para el resto de la app sigue siendo un
 * `<textarea>`.
 *
 * Las referencias a archivos (`@[adjunto/logo.png]`) son el texto que se
 * guarda y lo que Claude lee, pero escritas así en un `<textarea>` se comían
 * media caja: un `logo-platzi-fondo-transparente-2026-final.png` ocupaba un
 * renglón entero de la columna. Acá se ven como una pastilla de color con el
 * nombre abreviado, como las referencias de Cursor, y siguen siendo el token
 * por dentro: **la pastilla es cómo se ve, no cómo se guarda.**
 *
 * **Se hace pasar por un `<textarea>`**, igual que el motor del preview se hace
 * pasar por un `<video>` (ver `reproductor.js`): contesta `value`,
 * `selectionStart`, `selectionEnd` y `setSelectionRange`, y leer o escribir
 * `value` va y viene entre el texto con tokens y el DOM con pastillas. Por eso
 * el dictado, «Mejorar la redacción», el botón de volver al texto original y
 * la referencia del curso que se toca en el panel siguen andando sin saber que
 * el campo cambió. La alternativa era enseñarle a cada uno a leer un DOM, y el
 * día que alguien se olvidara en uno, ese guardaría la etiqueta corta en vez
 * del token: el mismo bug que `menciones-campo.unir` vino a matar en las
 * tarjetas.
 *
 * Las posiciones son siempre del TEXTO GUARDADO, no del DOM: una pastilla
 * cuenta lo que mide su token. Así `menciones-campo.insertar` y `quitar`, que
 * son de string a string y tienen sus tests, sirven tal cual.
 *
 * Lo que tiene que pasar con una pastilla lo resuelve el navegador si se arma
 * bien, y el armado es la mitad de este módulo:
 *
 * - **`contenteditable="false"`**: el cursor no entra y Backspace se la lleva
 *   entera, no letra por letra. Es el mismo chip atómico de las tarjetas.
 * - **Un espacio de ancho cero a los costados cuando no hay texto**: Chromium
 *   no deja parar el cursor después de un elemento no editable que es el
 *   último del campo, ni entre dos pegados. Ese carácter es invisible, `leer`
 *   lo descarta y no llega nunca al comentario.
 * - **`plaintext-only`**: pegar texto pega texto, sin negritas ni `<div>` de
 *   otra app que después habría que limpiar.
 */

import * as campoMenciones from './menciones-campo.js';

const CERO = '\u200B';

/**
 * El texto guardado de un pedazo del campo.
 *
 * Recibe un nodo cualquiera y no el campo, porque también sirve para medir
 * hasta dónde llega el cursor: se clona el rango desde el principio hasta el
 * cursor y se lee eso.
 */
function leer(raiz) {
    let texto = '';
    for (const n of raiz.childNodes) {
        if (n.nodeType === 3) texto += n.nodeValue.split(CERO).join('');
        else if (n.dataset && n.dataset.token) texto += n.dataset.token;
        else if (n.nodeName === 'BR') texto += '\n';
        else if (n.nodeType === 1) {
            // Un renglón que el navegador envolvió en su propio bloque.
            if (/^(DIV|P)$/.test(n.nodeName) && texto && !texto.endsWith('\n')) texto += '\n';
            texto += leer(n);
        }
    }
    return texto;
}

/** El largo guardado de un nodo suelto del campo. */
function largoDe(n) {
    if (n.nodeType === 3) return n.nodeValue.split(CERO).join('').length;
    if (n.dataset && n.dataset.token) return n.dataset.token.length;
    if (n.nodeName === 'BR') return 1;
    return leer(n).length;
}

/** Dónde cae en el texto guardado un punto del DOM adentro del campo. */
export function posicionDe(campo, nodo, offset) {
    if (!campo.contains(nodo)) return leer(campo).length;
    const rango = document.createRange();
    rango.setStart(campo, 0);
    rango.setEnd(nodo, offset);
    return leer(rango.cloneContents()).length;
}

/**
 * El punto del DOM que corresponde a una posición del texto guardado.
 *
 * Una posición que cae adentro de un token —no debería, pero un número viejo
 * puede— se lleva a después de la pastilla: el cursor nunca queda adentro.
 */
function puntoDe(campo, posicion) {
    let falta = Math.max(0, posicion);
    const nodos = [...campo.childNodes];
    for (let i = 0; i < nodos.length; i++) {
        const n = nodos[i];
        const largo = largoDe(n);
        if (n.nodeType === 3 && falta <= largo) {
            // Contando solo lo que se guarda, y dejando el cursor DESPUÉS de un
            // espacio de ancho cero: es el que está para que pueda pararse ahí.
            let dom = 0;
            while (dom < n.nodeValue.length && (falta > 0 || n.nodeValue[dom] === CERO)) {
                if (n.nodeValue[dom] !== CERO) falta--;
                dom++;
            }
            return { nodo: n, offset: dom };
        }
        if (falta === 0) return { nodo: campo, offset: i };
        if (falta < largo || (falta === largo && i === nodos.length - 1)) return { nodo: campo, offset: i + 1 };
        falta -= largo;
    }
    return { nodo: campo, offset: nodos.length };
}

/**
 * Arma una pastilla. Quién decide qué dice y de qué color es lo pasa el que
 * prepara el campo: este módulo no sabe qué es un adjunto.
 */
function pastilla(token, crudo, como) {
    const { etiqueta, clase, title } = como(crudo);
    const span = document.createElement('span');
    span.className = clase;
    span.contentEditable = 'false';
    span.dataset.token = token;
    span.title = title;
    span.textContent = etiqueta;
    return span;
}

/** El texto guardado, dibujado: pedazos de texto y pastillas. */
function escribir(campo, texto, como) {
    const partes = campoMenciones.partir(texto);
    campo.textContent = '';
    partes.forEach((p, i) => {
        if (p.token == null) {
            campo.append(p.texto);
            return;
        }
        // Sin texto a la izquierda —al principio o pegada a otra— lleva su
        // espacio de ancho cero; a la derecha, lo mismo si es la última o la
        // sigue otra pastilla.
        if (i === 0 || partes[i - 1].token != null) campo.append(CERO);
        campo.append(pastilla(p.token, p.crudo, como));
        if (i === partes.length - 1 || partes[i + 1].token != null) campo.append(CERO);
    });
}

/** Cómo se ve cada token, por campo. Lo guarda `preparar` para `refrescar`. */
const comoDe = new WeakMap();

/**
 * Vuelve a preguntar cómo se ve cada pastilla, sin tocar el texto.
 *
 * Una referencia puede quedar colgada o volver a tener su archivo sin que
 * nadie escriba nada —se abrió un comentario guardado y sus adjuntos llegaron
 * después que el texto, se sacó el cuadro—. Se arreglan en su lugar, nodo por
 * nodo, en vez de reescribir el campo: reescribirlo movería el cursor y le
 * borraría el ⌘Z al que está escribiendo.
 */
export function refrescar(campo) {
    const como = comoDe.get(campo);
    if (!como) return;
    for (const span of campo.querySelectorAll('[data-token]')) {
        const crudo = span.dataset.token.slice(2, -1);
        const { etiqueta, clase, title } = como(crudo);
        if (span.className !== clase) span.className = clase;
        if (span.title !== title) span.title = title;
        if (span.textContent !== etiqueta) span.textContent = etiqueta;
    }
}

/**
 * Convierte un `contenteditable` en el campo del redactor.
 *
 * @param {HTMLElement} campo
 * @param {(crudo:string) => {etiqueta:string, clase:string, title:string}} como
 *   cómo se ve la pastilla de cada token
 */
export function preparar(campo, como) {
    comoDe.set(campo, como);
    // La última selección que hubo adentro: con el foco afuera —se tocó una
    // ficha, una referencia del panel— `selectionStart` tiene que seguir
    // diciendo dónde estaba el cursor, como en un `<textarea>`.
    let ultima = { desde: 0, hasta: 0 };
    const mirar = () => {
        const sel = document.getSelection();
        if (!sel || !sel.rangeCount || !campo.contains(sel.anchorNode)) return;
        const r = sel.getRangeAt(0);
        ultima = {
            desde: posicionDe(campo, r.startContainer, r.startOffset),
            hasta: posicionDe(campo, r.endContainer, r.endOffset)
        };
    };
    document.addEventListener('selectionchange', mirar);

    Object.defineProperties(campo, {
        value: {
            get: () => leer(campo),
            set: texto => {
                escribir(campo, String(texto == null ? '' : texto), como);
                ultima = { desde: leer(campo).length, hasta: leer(campo).length };
            }
        },
        selectionStart: { get: () => { mirar(); return ultima.desde; } },
        selectionEnd: { get: () => { mirar(); return ultima.hasta; } },
        setSelectionRange: {
            value: (desde, hasta = desde) => {
                const a = puntoDe(campo, desde);
                const b = puntoDe(campo, hasta);
                const r = document.createRange();
                r.setStart(a.nodo, a.offset);
                r.setEnd(b.nodo, b.offset);
                const sel = document.getSelection();
                sel.removeAllRanges();
                sel.addRange(r);
                ultima = { desde, hasta };
            }
        }
    });

    // El espacio de ancho cero no se ve, así que tampoco puede costar una
    // tecla: sin esto, Backspace después de la última pastilla se comía el
    // carácter invisible y había que apretar dos veces para borrarla, y la
    // flecha se quedaba un toque quieta al cruzarlo. Se salta el cursor por
    // encima y la tecla hace lo suyo con lo que sigue.
    campo.addEventListener('keydown', e => {
        if (e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
        const atras = e.key === 'Backspace' || e.key === 'ArrowLeft';
        const adelante = e.key === 'Delete' || e.key === 'ArrowRight';
        if (!atras && !adelante) return;
        const sel = document.getSelection();
        if (!sel.isCollapsed || !sel.rangeCount) return;
        const { startContainer: nodo, startOffset: offset } = sel.getRangeAt(0);
        if (nodo.nodeType !== 3 || !campo.contains(nodo)) return;
        let destino = offset;
        if (atras) while (destino > 0 && nodo.nodeValue[destino - 1] === CERO) destino--;
        else while (destino < nodo.nodeValue.length && nodo.nodeValue[destino] === CERO) destino++;
        if (destino !== offset) sel.collapse(nodo, destino);
    });

    campo.addEventListener('input', () => {
        const texto = leer(campo);
        // Vacío de verdad, para que se vea el texto de ayuda: el navegador
        // deja un `<br>` suelto al borrar todo, y con él `:empty` no aplica.
        if (!texto) {
            campo.textContent = '';
            return;
        }
        // Un token que entró como texto —tecleado entero, o pegado— se vuelve
        // pastilla en el acto, sin mover el cursor.
        const sueltos = [...campo.childNodes].some(n => n.nodeType === 3 && /@\[[^[\]\n]+\]/.test(n.nodeValue));
        if (sueltos) {
            const donde = campo.selectionStart;
            campo.value = texto;
            campo.setSelectionRange(donde);
        }
    });
}
