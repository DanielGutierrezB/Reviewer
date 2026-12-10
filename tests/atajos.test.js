'use strict';
/**
 * Los dos atajos que el editor elige: cómo se escriben, con qué chocan y qué
 * acepta el motor cuando el archivo viene editado a mano.
 *
 * Lo que se cuida acá es que las dos mitades hablen el mismo idioma. La ventana
 * escribe el descriptor y el motor lo valida, y son dos archivos distintos —uno
 * corre con `require` y el otro sin Node—, así que un formato que una entienda
 * y la otra rechace deja la tecla elegida borrada en el próximo arranque, sin
 * decir nada.
 */

const ajustesLib = require('../engine/ajustes');

/** Un `KeyboardEvent` de mentira, con lo poco que `normalizar` mira. */
function tecla(code, mods = {}) {
    return {
        code,
        key: code.replace(/^Key/, '').toLowerCase(),
        metaKey: Boolean(mods.meta),
        ctrlKey: Boolean(mods.ctrl),
        altKey: Boolean(mods.alt),
        shiftKey: Boolean(mods.shift)
    };
}

module.exports = async function (t) {
    t.grupo('Atajos elegibles');

    const atajos = await import('../src/js/atajos.js');

    t.test('una tecla sola se escribe en minúscula', () => {
        t.eq(atajos.normalizar(tecla('KeyF')), 'f');
        t.eq(atajos.normalizar(tecla('Digit1')), '1');
        t.eq(atajos.normalizar(tecla('F11')), 'f11');
    });

    t.test('los modificadores van siempre en el mismo orden', () => {
        // Sin un orden fijo, `⇧⌘F` y `⌘⇧F` serían dos textos distintos para la
        // misma tecla y la comparación con `===` fallaría la mitad de las veces.
        const uno = atajos.normalizar(tecla('KeyF', { shift: true, meta: true }));
        const otro = atajos.normalizar(tecla('KeyF', { meta: true, shift: true }));
        t.eq(uno, 'meta+shift+f');
        t.eq(uno, otro);
        t.eq(atajos.normalizar(tecla('KeyX', { alt: true, ctrl: true })), 'ctrl+alt+x');
    });

    t.test('se mira la tecla física y no la letra que compone macOS', () => {
        // `⌥L` llega con `key: '¬'`. Si se guardara eso, el atajo dejaría de
        // andar al cambiar la distribución del teclado.
        const evento = { code: 'KeyL', key: '¬', altKey: true };
        t.eq(atajos.normalizar(evento), 'alt+l');
    });

    t.test('lo que no es letra, número o F no sirve de atajo', () => {
        t.eq(atajos.normalizar({ code: 'Space' }), '');
        t.eq(atajos.normalizar({ code: 'ArrowLeft' }), '');
        t.eq(atajos.normalizar({ code: 'Escape' }), '');
        t.eq(atajos.normalizar({ code: 'Comma', key: ',' }), '');
    });

    t.test('se escriben con los signos de macOS', () => {
        t.eq(atajos.bonito('f'), 'F');
        t.eq(atajos.bonito('shift+l'), '⇧L');
        t.eq(atajos.bonito('meta+alt+f'), '⌘⌥F');
        t.eq(atajos.bonito('meta+f11'), '⌘F11');
        t.eq(atajos.bonito(''), 'ninguna');
    });

    t.test('avisa cuando la tecla ya hace otra cosa', () => {
        t.ok(atajos.quienUsa('k'), 'K es pausar en el reproductor');
        t.ok(atajos.quienUsa('meta+s'), '⌘S pliega las clases');
        // Shift no libera las letras del reproductor: las atiende por el mismo
        // `case`. Es el error que dejó a `⇧L` sin llegar nunca.
        t.ok(atajos.quienUsa('shift+l'), '⇧L sigue siendo el shuttle');
        t.eq(atajos.quienUsa('g'), null);
        t.eq(atajos.quienUsa(''), null);
    });

    t.test('deshacer y rehacer están ocupados con ⌘ y con ⌃', () => {
        // `teclado.js` los atiende con `metaKey || ctrlKey`: con solo la versión de
        // ⌘ en la tabla, Ajustes dejaba grabar ⌃Z sin avisar.
        t.ok(atajos.quienUsa('meta+z'));
        t.ok(atajos.quienUsa('meta+shift+z'));
        t.ok(atajos.quienUsa('ctrl+z'), '⌃Z deshace');
        t.ok(atajos.quienUsa('ctrl+shift+z'), '⌃⇧Z rehace');
    });

    t.test('avisa con las teclas del menú que Electron pone por defecto', () => {
        // `main.js` no define menú, así que corre el de Electron: grabar ⌘R
        // para pantalla completa es grabar «recargar la ventana».
        for (const desc of ['meta+r', 'meta+w', 'meta+h', 'meta+m', 'meta+q', 'meta+ctrl+f']) {
            t.ok(atajos.quienUsa(desc), `${desc} es del menú`);
        }
    });

    t.test('antes de leer los ajustes, cada acción tiene su tecla de fábrica', () => {
        // El valor inicial sale de `ACCIONES` y no de una copia a mano: la
        // copia decía `shift+l` para las luces, que es justo la que no sirve.
        for (const accion of atajos.ACCIONES) {
            t.eq(atajos.leer(accion.clave), accion.porDefecto);
        }
    });

    t.test('también avisa si la tecla es la de la otra acción', () => {
        // Poner `F` en las dos dejaría una muerta sin decir por qué: gana la
        // primera que encuentra `teclas()` y la otra no contesta nunca.
        t.eq(atajos.quienUsa('f'), 'pantalla completa');
        // Pero no se acusa a sí misma: `F` en pantalla completa ya es suya.
        t.eq(atajos.quienUsa('f', 'cine'), null);
    });

    t.test('las de fábrica no chocan con ninguna de la app', () => {
        // Es el test que importa de toda la tabla: si alguien agrega un atajo
        // fijo con la tecla que esta app ofrece de fábrica, se entera acá y no
        // cuando un editor reporta que su `F` dejó de funcionar.
        for (const accion of atajos.ACCIONES) {
            t.eq(atajos.quienUsa(accion.porDefecto, accion.clave), null);
        }
    });

    t.test('la que viene de fábrica es la que el motor guarda', () => {
        // Las dos mitades tienen su propia copia del valor por defecto, y
        // tienen que decir lo mismo: la ventana la usa cuando `ajustes.json`
        // todavía no existe y el motor cuando existe pero no tiene la clave.
        const guardados = ajustesLib.DEFAULTS.atajos;
        for (const accion of atajos.ACCIONES) {
            t.eq(guardados[accion.clave], accion.porDefecto);
        }
    });

    t.grupo('Atajos, lo que el motor acepta');

    t.test('un descriptor con forma se guarda tal cual', () => {
        const limpio = ajustesLib.sanear({ atajos: { cine: 'meta+shift+f', foco: 'alt+l' } });
        t.eq(limpio.atajos.cine, 'meta+shift+f');
        t.eq(limpio.atajos.foco, 'alt+l');
    });

    t.test('«sin tecla» es una elección y se respeta', () => {
        // La diferencia con `undefined` es la que separa «no eligió nunca» de
        // «eligió no tener tecla». Con las dos tratadas igual, borrar la tecla
        // la devolvería al valor de fábrica en el próximo arranque.
        const limpio = ajustesLib.sanear({ atajos: { cine: '', foco: '' } });
        t.eq(limpio.atajos.cine, '');
        t.eq(limpio.atajos.foco, '');
    });

    t.test('cualquier cosa rara vuelve a la de fábrica', () => {
        const limpio = ajustesLib.sanear({
            atajos: { cine: 'Ctrl-Alt-F', foco: { tecla: 'l' } }
        });
        t.eq(limpio.atajos.cine, ajustesLib.DEFAULTS.atajos.cine);
        t.eq(limpio.atajos.foco, ajustesLib.DEFAULTS.atajos.foco);
    });

    t.test('sin la clave, las dos de fábrica', () => {
        const limpio = ajustesLib.sanear({});
        t.eq(limpio.atajos.cine, ajustesLib.DEFAULTS.atajos.cine);
        t.eq(limpio.atajos.foco, ajustesLib.DEFAULTS.atajos.foco);
    });
};
