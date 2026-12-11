'use strict';
/**
 * tests/lib/ventana-falsa.js — Una ventana de mentira para arrancar
 * `src/js/app.js` en Node.
 *
 * Lo que se quiere saber de un arranque es qué le pide la ventana a
 * `window.rv`, no cómo se pinta. Así que el DOM es uno que acepta todo: cada
 * nodo es un objeto que contesta a cualquier propiedad con otro nodo, a
 * cualquier llamada con otro nodo, y se acuerda de lo que se le escribe. Las
 * pocas propiedades que cortarían un bucle o una cuenta si contestaran un
 * nodo —los parientes en el árbol, los largos, los textos— contestan `null`,
 * cero o vacío.
 *
 * Los relojes no corren solos después de `quitar()`: un `setTimeout` del
 * arranque que disparara con la ventana ya desarmada tiraría un error en el
 * medio de otra prueba. Los `setInterval` y los cuadros de animación no
 * corren nunca, porque un intervalo de verdad dejaría al corredor sin
 * terminar.
 */

/** Lo que contesta `null`: seguirlo con un nodo armaría bucles sin fin. */
const NULOS = new Set([
    'parentElement', 'parentNode', 'nextSibling', 'previousSibling', 'nextElementSibling',
    'previousElementSibling', 'firstChild', 'lastChild', 'firstElementChild', 'lastElementChild',
    'offsetParent', 'activeElement', 'then'
]);
const TEXTOS = new Set([
    'value', 'textContent', 'innerHTML', 'innerText', 'outerHTML', 'id', 'className', 'tagName',
    'nodeName', 'type', 'src', 'href', 'title', 'placeholder', 'key', 'code', 'name'
]);
const LISTAS = new Set(['children', 'childNodes', 'files', 'items', 'options', 'selectedOptions']);
const NINGUNO = () => [];
const FUNCIONES = {
    querySelectorAll: NINGUNO,
    getElementsByClassName: NINGUNO,
    getElementsByTagName: NINGUNO,
    getClientRects: NINGUNO,
    getAnimations: NINGUNO,
    matches: () => false,
    contains: () => false,
    hasAttribute: () => false,
    getAttribute: () => null,
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    toString: () => '',
    valueOf: () => 0
};

/**
 * Un nodo que acepta todo.
 *
 * @param {object} [propio] lo que contesta distinto de lo de siempre
 */
function nodo(propio = {}) {
    const guardado = { ...propio };
    const hijos = new Map();
    // Una función y no un objeto: así el nodo también se puede llamar y
    // construir, que es lo que hacen `new ResizeObserver(…)` o `el.focus()`.
    return new Proxy(function () {}, {
        get(objetivo, clave) {
            if (Object.prototype.hasOwnProperty.call(guardado, clave)) return guardado[clave];
            if (clave === Symbol.toPrimitive) return pista => (pista === 'string' ? '' : 0);
            if (clave === Symbol.iterator) return function* () {};
            if (typeof clave === 'symbol') return undefined;
            if (NULOS.has(clave)) return null;
            if (TEXTOS.has(clave)) return '';
            if (LISTAS.has(clave)) return [];
            if (clave === 'length') return 0;
            if (FUNCIONES[clave]) return FUNCIONES[clave];
            if (!hijos.has(clave)) hijos.set(clave, nodo());
            return hijos.get(clave);
        },
        set(objetivo, clave, valor) {
            guardado[clave] = valor;
            return true;
        },
        // Lo propio de la función de abajo también: un Proxy no puede negar
        // que su objetivo tiene `prototype`.
        has(objetivo, clave) {
            return Object.prototype.hasOwnProperty.call(guardado, clave) || Reflect.has(objetivo, clave);
        },
        apply: () => nodo(),
        construct: () => nodo()
    });
}

/**
 * Pone `window`, `document` y compañía en `globalThis`.
 *
 * @param {object} opciones
 * @param {boolean} opciones.remoto si la página llega con `data-remoto`
 * @param {object} opciones.rv el `window.rv` que va a usar la ventana
 * @returns {{ errores: Error[], quitar: () => void }}
 */
function instalar({ remoto, rv }) {
    const errores = [];
    let armada = true;
    const real = { setTimeout: globalThis.setTimeout };

    const porSelector = new Map();
    const buscar = selector => {
        if (!porSelector.has(selector)) porSelector.set(selector, nodo());
        return porSelector.get(selector);
    };
    const documento = nodo({
        documentElement: nodo({ hasAttribute: nombre => remoto && nombre === 'data-remoto', dataset: {} }),
        querySelector: buscar,
        getElementById: id => buscar(`#${id}`),
        createElement: etiqueta => nodo({ tagName: String(etiqueta).toUpperCase(), dataset: {} }),
        visibilityState: 'visible'
    });
    const ventana = nodo({
        rv,
        innerWidth: 1440,
        innerHeight: 900,
        devicePixelRatio: 2,
        isSecureContext: false,
        localStorage: null,
        matchMedia: () => nodo({ matches: false }),
        getComputedStyle: () => nodo({ getPropertyValue: () => '' })
    });

    const ponerlo = {
        window: ventana,
        document: documento,
        navigator: nodo({ mediaDevices: nodo({ enumerateDevices: () => Promise.resolve([]) }), userAgent: '' }),
        location: nodo({ host: '127.0.0.1:1' }),
        localStorage: null,
        matchMedia: ventana.matchMedia,
        getComputedStyle: ventana.getComputedStyle,
        requestAnimationFrame: () => 0,
        cancelAnimationFrame: () => {},
        ResizeObserver: nodo(),
        MutationObserver: nodo(),
        IntersectionObserver: nodo(),
        Event: nodo(),
        CustomEvent: nodo(),
        KeyboardEvent: nodo(),
        Image: nodo(),
        HTMLElement: nodo(),
        AudioContext: nodo(),
        FileReader: nodo(),
        setInterval: () => 0,
        clearInterval: () => {},
        // Sin retener al proceso: el cartel de un aviso dura seis segundos, y
        // el corredor no tiene por qué esperarlos para terminar.
        setTimeout: (fn, ms, ...args) => real.setTimeout(() => {
            if (!armada) return;
            try {
                fn(...args);
            } catch (err) {
                errores.push(err);
            }
        }, ms).unref()
    };
    const antes = new Map();
    for (const [nombre, valor] of Object.entries(ponerlo)) {
        antes.set(nombre, Object.getOwnPropertyDescriptor(globalThis, nombre));
        Object.defineProperty(globalThis, nombre, { value: valor, configurable: true, writable: true });
    }

    const alRechazo = razon => errores.push(razon instanceof Error ? razon : new Error(String(razon)));
    process.on('unhandledRejection', alRechazo);

    return {
        errores,
        quitar() {
            armada = false;
            process.off('unhandledRejection', alRechazo);
            for (const [nombre, descriptor] of antes) {
                if (descriptor) Object.defineProperty(globalThis, nombre, descriptor);
                else delete globalThis[nombre];
            }
        }
    };
}

module.exports = { instalar, nodo };
