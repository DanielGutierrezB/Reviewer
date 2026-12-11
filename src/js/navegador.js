'use strict';
/**
 * navegador.js — Lo que, abierta por la red, resuelve el navegador y no la Mac.
 *
 * Hay cuatro canales que en la Mac son del sistema, que el flujo de revisar
 * usa, y que por la red tienen un equivalente del lado de acá: el portapapeles
 * —el que importa es el del iPad, que es donde se va a pegar—, el diálogo de
 * elegir archivos —que en el teléfono es la cámara o el carrete—, la ruta de
 * lo que se suelta en la ventana y las preferencias de la pantalla —que son
 * del dispositivo y no de la Mac—. Los cuatro son `SOLO_MAC` en
 * `engine/canales.js`, así que el servidor no los atiende nunca; `puente.js`
 * pone estos en su lugar, con la misma forma, y ningún otro módulo se entera.
 *
 * Todo entra por argumentos y no por globales para poder probarlo sin un
 * navegador (ver `tests/remoto-seguridad.test.js`).
 */

// ─── El portapapeles ──────────────────────────────────────────────────

/**
 * Copia texto al portapapeles del dispositivo. Contesta si pudo.
 *
 * `navigator.clipboard` existe solo en un contexto seguro, y `http://100.x` no
 * lo es: en Safari por el tailnet ni siquiera está definido. Queda el
 * `execCommand('copy')` de siempre sobre un campo de mentira, que anda en
 * cualquier contexto pero solo adentro del gesto que lo pidió —por eso esto no
 * espera nada antes de copiar—. Después de un `await` largo, como el de
 * exportar, el navegador ya no lo deja, y lo que se contesta es que no.
 *
 * El campo es `readonly` para que el iPad no saque el teclado, y el foco vuelve
 * a donde estaba: copiar la ruta a mitad de un comentario no puede dejar al
 * editor escribiendo en ninguna parte.
 */
export function copiarTexto(texto, doc = document, nav = navigator, ventana = window) {
    const valor = String(texto == null ? '' : texto);
    if (ventana.isSecureContext && nav.clipboard && nav.clipboard.writeText) {
        return nav.clipboard.writeText(valor).then(() => true, () => false);
    }
    const antes = doc.activeElement;
    const campo = doc.createElement('textarea');
    campo.value = valor;
    campo.setAttribute('readonly', '');
    campo.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;';
    doc.body.appendChild(campo);
    campo.select();
    campo.setSelectionRange(0, valor.length);
    let pudo = false;
    try {
        pudo = doc.execCommand('copy');
    } catch (e) {
        pudo = false;
    }
    campo.remove();
    if (antes && typeof antes.focus === 'function') antes.focus();
    return Promise.resolve(Boolean(pudo));
}

// ─── Lo que se suelta en la ventana ───────────────────────────────────

/**
 * La ruta en la Mac de un archivo soltado en la ventana: ninguna.
 *
 * Lo que se suelta en el iPad es del iPad, y no hay ruta de la Mac que lo
 * nombre. `null` es lo que los que lo llaman ya saben atender: mandan los
 * bytes en vez de la ruta (ver `adjuntos.delArrastre`).
 */
export function rutaDe() {
    return null;
}

// ─── Elegir fotos ─────────────────────────────────────────────────────

function leerComoDataUrl(file) {
    return new Promise(resolve => {
        const lector = new FileReader();
        lector.onload = () => resolve(typeof lector.result === 'string' ? lector.result : null);
        lector.onerror = () => resolve(null);
        lector.readAsDataURL(file);
    });
}

/**
 * Sube un archivo a la Mac y contesta lo mismo que una fila del diálogo de
 * elegir adjuntos: `{ ruta, nombre, url }`.
 *
 * La miniatura sale de los bytes que ya están acá, como un `data:` —la página
 * deja pasar `data:` y no `blob:`—, y no de la Mac: pedírsela sería otra vuelta
 * por la red para algo que el teléfono tiene en la mano.
 */
export async function subir(file, pedir = fetch) {
    const r = await pedir(`/subir?nombre=${encodeURIComponent(file.name || 'foto')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file
    });
    let cuerpo = null;
    try {
        cuerpo = await r.json();
    } catch (e) {
        cuerpo = null;
    }
    if (!r.ok || !cuerpo || !cuerpo.ok) throw new Error((cuerpo && cuerpo.error) || `la Mac contestó ${r.status}`);
    const url = /^image\//.test(file.type || '') ? await leerComoDataUrl(file) : null;
    return { ruta: cuerpo.ruta, nombre: cuerpo.nombre || file.name, url };
}

/**
 * El diálogo de elegir adjuntos, versión teléfono: la cámara o el carrete, y lo
 * elegido subido a la Mac.
 *
 * El `<input>` se abre adentro del mismo gesto que llamó a esto, sin ningún
 * `await` antes: Safari no abre un selector de archivos que no salga de un
 * toque. Si el editor cancela, se contesta lo mismo que el diálogo de la Mac
 * cancelado —una lista vacía—; un Safari viejo que no avisa el `cancel` deja
 * esta promesa colgada, que no le pesa a nadie.
 *
 * Lo que no sube se dice y no se cuelga: el resto sí. Es la misma regla que
 * `engine/adjuntos.escribir` para un archivo que no se pudo copiar.
 */
export function elegirFotos({ doc = document, avisar = () => {}, subirUna = subir } = {}) {
    return new Promise(resolve => {
        const input = doc.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.multiple = true;
        input.addEventListener('cancel', () => resolve([]), { once: true });
        input.addEventListener('change', async () => {
            const archivos = [...(input.files || [])];
            if (!archivos.length) {
                resolve([]);
                return;
            }
            avisar(archivos.length === 1 ? 'Subiendo la foto a la Mac…' : `Subiendo ${archivos.length} fotos a la Mac…`);
            const subidos = [];
            const fallados = [];
            for (const file of archivos) {
                try {
                    subidos.push(await subirUna(file));
                } catch (err) {
                    fallados.push(`«${file.name || 'foto'}» (${err.message})`);
                }
            }
            if (fallados.length) avisar(`No subieron: ${fallados.join(', ')}.`, 'mal');
            resolve(subidos);
        }, { once: true });
        input.click();
    });
}

// ─── Las preferencias de esta pantalla ────────────────────────────────

const CLAVE = 'reviewer.ajustes';

/** La misma mezcla que `engine/ajustes.fundir`: dos niveles, los arrays se reemplazan. */
export function fundir(base, parcial) {
    const salida = { ...base };
    const esObjeto = v => v && typeof v === 'object' && !Array.isArray(v);
    for (const [clave, valor] of Object.entries(parcial || {})) {
        salida[clave] = esObjeto(base && base[clave]) && esObjeto(valor) ? { ...base[clave], ...valor } : valor;
    }
    return salida;
}

/**
 * `ajustesLeer` y `ajustesParchear` para una ventana abierta por la red.
 *
 * Se lee lo que la Mac deja ver (`POR_LA_RED` en el motor) y encima lo que
 * este dispositivo eligió para sí, que vive en su propio almacenamiento: el iPad
 * que plegó las clases las encuentra plegadas mañana, y la Mac no se entera.
 * Parchear no sale de acá. La primera vez el iPad arranca con la postura de la
 * Mac, que es la mejor suposición que hay; desde ahí, es la suya.
 *
 * Un almacenamiento que no deja escribir —una pestaña privada vieja— no rompe
 * nada: la elección vale para esta sesión y se olvida al cerrar.
 */
export function ajustesDelDispositivo(leerDeLaMac, almacen) {
    let deLaMac = null;
    let enMemoria = {};
    const propios = () => {
        try {
            return JSON.parse(almacen.getItem(CLAVE)) || enMemoria;
        } catch (e) {
            return enMemoria;
        }
    };
    return {
        async ajustesLeer() {
            deLaMac = await leerDeLaMac();
            return fundir(deLaMac, propios());
        },
        async ajustesParchear(parcial) {
            enMemoria = fundir(propios(), parcial);
            try {
                almacen.setItem(CLAVE, JSON.stringify(enMemoria));
            } catch (e) { /* queda en memoria */ }
            if (!deLaMac) deLaMac = await leerDeLaMac();
            return fundir(deLaMac, enMemoria);
        }
    };
}
