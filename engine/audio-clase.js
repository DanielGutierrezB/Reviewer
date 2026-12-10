'use strict';
/**
 * audio-clase.js — Una clase por las etapas de Audio Pro, de donde haya
 * quedado hasta el render reemplazado, y ni un paso más.
 *
 * Lo que hace cada etapa —subir a Adobe, correr ffmpeg, reemplazar el
 * render— lo pone `main/audio.js`; acá está el recorrido: de qué render es lo
 * guardado, desde qué etapa se sigue y cuándo se terminó. Está aparte para
 * poder correr un lote entero con archivos de verdad y etapas de mentira, sin
 * Electron: el recorrido es lo que una vez se quedó dando vueltas.
 *
 * **Se decide una vez y se recorre derecho.** Al empezar, `proceso.planear`
 * dice desde qué etapa; después se recorre `ETAPAS` desde ahí hasta el final,
 * cada una una vez. Antes se volvía a preguntar qué etapa seguía en cada
 * vuelta, la respuesta salía en parte de un archivo que el último paso se
 * llevaba, y tres clases se rearmaron y reemplazaron su render cada cinco
 * segundos hasta que alguien cerró la app. Con una lista finita eso no se
 * vigila: no puede pasar.
 *
 * **Reemplazar el render es lo último.** Es parte de `entregar`, que es la
 * última etapa, y después de ella el recorrido se termina. Como el lote nunca
 * vuelve a correr una clase que terminó, cada render se reemplaza una vez por
 * lote.
 */

const fs = require('fs');

const proceso = require('./audio-proceso');

/**
 * Recorre una clase. Resuelve `{ok: true}` cuando el render quedó procesado,
 * o `{ok: false, motivo}` cuando una etapa espera algo de afuera o el lote se
 * canceló. Tira si algo falla.
 *
 * @param {string} raiz la carpeta de los renders
 * @param {{archivo: string}} clase
 * @param {object} lote el de `audio-lote.crear`: se mira si se canceló o si
 *   está esperando
 * @param {object} como
 * @param {Object<string, Function>} como.hacer una función por etapa; recibe
 *   `{rutas, estado, guardar}` y puede resolver `{ok: false, motivo}`.
 *   `entregar` es la que pone el resultado en el lugar del render
 * @param {Function} [como.alEtapa] avisa la etapa que arranca
 * @param {Function} [como.alCortar] avisa `(motivo, datos)` cuando se frena
 *   algo que no debería pasar nunca
 */
async function recorrer(raiz, clase, lote, { hacer, alEtapa = () => {}, alCortar = () => {} }) {
    const rutas = proceso.rutas(raiz, clase.archivo);
    // Nadie más trabaja en esta carpeta mientras dura esto (`audio-lote` no
    // le da la misma clase a dos tareas): lo que haya de procesos muertos es
    // basura de una corrida que se cortó. El armado con su nombre es de una
    // versión que lo guardaba: nadie lo va a leer, y es un render entero.
    proceso.limpiarTemporales(rutas.trabajo);
    try { fs.rmSync(rutas.armado, { force: true }); } catch (e) { /* queda para la próxima */ }

    const actual = proceso.ficha(rutas.render);
    if (!actual) throw new Error('el render ya no está en la carpeta');

    let estado = proceso.leerEstado(rutas);
    const donde = proceso.situacion(estado, actual);
    if (donde === 'otro' && proceso.pareceProcesada(estado, actual)) {
        alCortar('procesado con otra fecha', { archivo: clase.archivo });
        throw new Error('este render parece el ya procesado con otra fecha: no se vuelve a procesar sin mirarlo');
    }
    if (donde === 'otro') estado = proceso.empezarDeCero(rutas, actual);

    const plan = proceso.planear(estado, rutas, actual);
    if (plan.error) throw new Error(plan.error);
    // Lo que se va a rehacer deja de estar hecho ya, en el disco: si la app
    // se cierra a mitad, la próxima vez no da por bueno lo que se estaba
    // reescribiendo.
    estado.hechas = plan.desde;
    const guardar = () => proceso.guardarEstado(rutas, estado);
    guardar();

    for (const etapa of proceso.ETAPAS.slice(plan.desde)) {
        if (lote.cancelado) return { ok: false, motivo: 'cancelado' };
        if (etapa === 'adobe' && lote.esperando) {
            // Otra clase ya frenó el lote por créditos o por la sesión: esta
            // no sube nada. Lo que sacó queda anotado y retoma desde Adobe.
            return { ok: false, motivo: lote.esperando };
        }
        alEtapa(etapa);
        const r = await hacer[etapa]({ rutas, estado, guardar });
        if (r && r.ok === false) return r;
        proceso.anotar(estado, etapa);
        guardar();
    }
    return { ok: true };
}

module.exports = { recorrer };
