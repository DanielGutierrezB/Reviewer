'use strict';
/**
 * main/servicio.js — Reviewer sin ventana: el ícono de la barra de menú y
 * abrir al encender la Mac.
 *
 * El editor revisa desde el iPad, y lo que necesita de la Mac es el servidor
 * prendido, no una ventana abierta en el escritorio. Cerrar la ventana nunca
 * cerró la app en macOS —el servidor seguía sirviendo— pero quedaba un proceso
 * sin nada a la vista; este módulo es lo que se ve de él.
 *
 * **Con la ventana cerrada y sin ícono en el Dock, el menú de acá es la única
 * manera de volver a la app o de cerrarla.** Por eso `main.js` esconde el Dock
 * solo si `disponible()` dice que el ícono está puesto, y por eso el ícono,
 * si le faltan las imágenes, se pone igual con texto: uno invisible dejaría
 * al editor con un proceso que no puede tocar.
 *
 * Como todos los de `main/`, no requiere a otro: el servidor, abrir la ventana
 * y salir le llegan por `registrar`.
 */

const path = require('path');
const { app, Menu, Tray, clipboard, nativeImage } = require('electron');

/**
 * Las imágenes del ícono, que arma `tools/hacer-icono.js` con el mismo dibujo
 * que el del Dock. Van con el `@2x` al lado: `createFromPath` lo encuentra
 * solo y lo usa en pantallas Retina.
 */
const ICONOS = path.join(__dirname, 'iconos');
const ARCHIVOS = { prendido: 'barraTemplate.png', apagado: 'barra-apagadoTemplate.png' };

/** Un error del servidor puede ser una oración entera; el menú no se ensancha por eso. */
const LARGO_ERROR = 60;

/** Lo que este módulo necesita del resto del proceso principal. Lo pone `registrar`. */
let puente = {
    anotar: () => {},
    abrirVentana: () => {},
    salir: () => app.quit(),
    servidor: {
        estado: () => ({ encendido: false, url: null, dispositivos: 0, error: null }),
        prender: async () => ({ ok: false }),
        apagar: () => {}
    }
};

let bandeja = null;
let imagenes = null;

function recortar(texto, max) {
    return texto.length <= max ? texto : `${texto.slice(0, max - 1)}…`;
}

/**
 * El menú, como dato: qué renglones hay según cómo está el servidor.
 *
 * Separado de Electron para poder probarlo sin abrir la app; `pintar` le pone
 * las funciones y se lo da a `Menu`.
 *
 * La dirección va escrita en un renglón y no solo detrás de «Copiar»: a veces
 * hay que dictarla o tipearla en el iPad, y copiar en la Mac no sirve para eso.
 *
 * @param {{encendido: boolean, url: string|null, dispositivos: number, error: string|null}} s
 * @param {{abrir: Function, prender: Function, apagar: Function, copiar: Function, salir: Function}} hacer
 */
function plantilla(s, hacer) {
    const renglones = [
        { label: 'Abrir Reviewer', click: hacer.abrir },
        { type: 'separator' }
    ];
    if (s.encendido) {
        const conectados = s.dispositivos === 1 ? ' · 1 conectado' : s.dispositivos > 1 ? ` · ${s.dispositivos} conectados` : '';
        renglones.push(
            { label: `Servidor prendido${conectados}`, enabled: false },
            { label: s.url, enabled: false },
            { label: 'Copiar la dirección', click: () => hacer.copiar(s.url) },
            { label: 'Apagar el servidor', click: hacer.apagar }
        );
    } else {
        renglones.push({ label: 'Servidor apagado', enabled: false });
        if (s.error) renglones.push({ label: recortar(s.error, LARGO_ERROR), enabled: false });
        renglones.push({ label: 'Prender el servidor', click: hacer.prender });
    }
    renglones.push(
        { type: 'separator' },
        { label: 'Salir de Reviewer', accelerator: 'Command+Q', click: hacer.salir }
    );
    return renglones;
}

/**
 * Las dos imágenes, una vez. Plantillas: macOS les pone el color de la barra,
 * negro en modo claro y blanco en oscuro, y la invierte al abrir el menú.
 * Apagado es el mismo dibujo atenuado, que es como macOS dice «inactivo» en la
 * barra; se ve de un vistazo si el iPad puede entrar sin abrir el menú.
 */
function cargarImagenes() {
    if (imagenes) return imagenes;
    imagenes = {};
    for (const [cual, archivo] of Object.entries(ARCHIVOS)) {
        const imagen = nativeImage.createFromPath(path.join(ICONOS, archivo));
        if (!imagen.isEmpty()) imagen.setTemplateImage(true);
        imagenes[cual] = imagen;
    }
    return imagenes;
}

/** Repinta el ícono y el menú. Lo llama el servidor cada vez que cambia. */
function pintar(estado = puente.servidor.estado()) {
    if (!bandeja || bandeja.isDestroyed()) return;
    const imagen = cargarImagenes()[estado.encendido ? 'prendido' : 'apagado'];
    bandeja.setImage(imagen);
    // Sin imagen, texto: ver el encabezado. Vacío borra el título si la
    // imagen aparece.
    bandeja.setTitle(imagen.isEmpty() ? 'Reviewer' : '');
    bandeja.setToolTip(estado.encendido ? `Reviewer · ${estado.url}` : 'Reviewer · servidor apagado');
    bandeja.setContextMenu(Menu.buildFromTemplate(plantilla(estado, {
        abrir: () => puente.abrirVentana(),
        prender: () => puente.servidor.prender(),
        apagar: () => puente.servidor.apagar(),
        copiar: url => clipboard.writeText(url),
        salir: () => puente.salir()
    })));
}

/** Si el ícono está puesto, que es la condición para esconder el Dock. */
function disponible() {
    return Boolean(bandeja && !bandeja.isDestroyed());
}

// ─── Abrir al encender la Mac ─────────────────────────────────────────

/**
 * Lo registra el `SMAppService` de macOS (el `mainAppService` que Electron usa
 * por defecto desde macOS 13), y es él quien sabe si está: el editor lo puede
 * sacar desde Ajustes del Sistema sin pasar por la app.
 *
 * **Solo en la app instalada.** macOS registra el bundle que está corriendo, y
 * en desarrollo ese es el `Electron.app` de `node_modules`: al encender la Mac
 * abriría Electron pelado, sin Reviewer adentro.
 */
function alEncender() {
    if (!app.isPackaged) {
        return { disponible: false, activo: false, aprobar: false, motivo: 'Solo en la app instalada: en desarrollo macOS abriría el Electron de node_modules, sin Reviewer.' };
    }
    const s = app.getLoginItemSettings();
    // Registrado pero sin aprobar —macOS lo pide a veces la primera vez— no
    // es «apagado»: la casilla queda tildada y el aviso dice dónde aprobarlo.
    const aprobar = s.status === 'requires-approval';
    return { disponible: true, activo: Boolean(s.openAtLogin) || aprobar, aprobar, motivo: null };
}

/**
 * Si esta vez abrió sola al encender la Mac, o se pidió escondida.
 *
 * `wasOpenedAtLogin` y no `wasOpenedAsHidden`: el segundo, junto con
 * `openAsHidden`, no funciona desde macOS 13. Lo que hace que arranque
 * escondida ya no es una opción del ítem de inicio sino esta pregunta al
 * arrancar. `--escondida` es lo mismo a mano, para probarlo sin reiniciar.
 */
function abrioEscondida() {
    if (process.argv.includes('--escondida')) return true;
    return process.platform === 'darwin' && Boolean(app.getLoginItemSettings().wasOpenedAtLogin);
}

function registrar(dependencias) {
    puente = { ...puente, ...dependencias };

    puente.handle('servicio-leer', () => ({ alEncender: alEncender() }));

    puente.handle('servicio-al-encender', (e, quiero) => {
        if (!app.isPackaged) return alEncender();
        app.setLoginItemSettings({ openAtLogin: quiero === true });
        const ahora = alEncender();
        puente.anotar('servicio.al-encender', { pedido: quiero === true, activo: ahora.activo, aprobar: ahora.aprobar });
        return ahora;
    });

    if (process.platform !== 'darwin') return;
    try {
        bandeja = new Tray(cargarImagenes().apagado);
        pintar();
    } catch (err) {
        bandeja = null;
        puente.anotar('servicio.sin-barra', { error: err.message });
    }
}

module.exports = { registrar, pintar, disponible, abrioEscondida, plantilla, ARCHIVOS, ICONOS };
