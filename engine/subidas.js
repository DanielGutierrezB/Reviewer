'use strict';
/**
 * subidas.js — Dónde esperan las fotos que mandó el teléfono hasta que se
 * cuelgan de un comentario.
 *
 * Los adjuntos trabajan con rutas: `comentarioAdjuntar` recibe un `origen` y lo
 * copia a la carpeta de la versión. Una foto sacada con el celular no tiene
 * ruta en la Mac, así que primero sube por `POST /subir` (`main/servidor.js`),
 * se guarda acá, y lo que vuelve es esta ruta: el camino de adjuntar no se
 * entera de que vino de un teléfono.
 *
 * **Afuera de la carpeta de renders, en la caché.** La regla de siempre es que
 * en la carpeta del editor no se crea nada hasta que hay un comentario de
 * verdad, y una foto sube mientras el comentario todavía se está escribiendo:
 * puede que nunca se guarde. Acá no estorba a nadie, y la red puede nombrar
 * esta carpeta además de la abierta porque lo único que hay adentro es lo que
 * la propia red mandó.
 *
 * **Se tira sola.** Lo que se colgó ya se copió a su versión, y lo que no se
 * colgó es un borrador que se canceló; a las 24 horas nada de lo de acá le
 * sirve a nadie. Se limpia al subir otra, que es cuando se sabe que hay alguien
 * usando esto, y no con un reloj que corre aunque nadie suba nada.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const workspace = require('./workspace');

/** Lo que dura una foto subida sin que nadie la cuelgue. */
const VIDA_MS = 24 * 60 * 60 * 1000;

function carpeta() {
    return path.join(os.homedir(), 'Library', 'Caches', 'Reviewer', 'subidas');
}

/**
 * La ruta donde se va a guardar una foto que se llama `nombre` en el teléfono.
 *
 * El nombre del teléfono no se usa tal cual —`IMG_0412.HEIC`, `foto.jpg` de
 * dos teléfonos distintos— y tampoco importa: el adjunto viaja con su nombre
 * aparte, y el del disco lo vuelve a elegir `adjuntos.nombreEnDisco` al copiar.
 * Acá alcanza con que no choque y no salga de la carpeta.
 */
function destino(dir, nombre) {
    const base = path.basename(String(nombre || 'foto'));
    const ext = path.extname(base).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12);
    const cuerpo = workspace.slug(ext ? base.slice(0, base.length - ext.length) : base).slice(0, 60);
    return path.join(dir, `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}-${cuerpo}${ext}`);
}

/** Tira lo que lleva más de un día esperando. Nunca tira: una carpeta que no se puede leer no es asunto de nadie. */
function limpiar(dir, ahora = Date.now()) {
    let nombres;
    try {
        nombres = fs.readdirSync(dir);
    } catch (e) {
        return 0;
    }
    let tirados = 0;
    for (const n of nombres) {
        const ruta = path.join(dir, n);
        try {
            if (ahora - fs.statSync(ruta).mtimeMs > VIDA_MS) {
                fs.rmSync(ruta, { force: true });
                tirados++;
            }
        } catch (e) { /* se fue sola en el medio */ }
    }
    return tirados;
}

module.exports = { VIDA_MS, carpeta, destino, limpiar };
