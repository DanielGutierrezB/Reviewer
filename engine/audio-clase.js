'use strict';
/**
 * audio-clase.js — Una clase por las etapas de Audio Pro, de donde haya
 * quedado hasta el render reemplazado, y ni un paso más.
 *
 * Lo que hace cada etapa —subir a Adobe, correr ffmpeg— lo pone
 * `main/audio.js`; acá está el recorrido: de qué render es lo guardado, qué
 * etapa sigue, cuándo se publica y cuándo se terminó. Está aparte para poder
 * correr un lote entero con archivos de verdad y etapas de mentira, sin
 * Electron: el recorrido es lo que una vez se quedó dando vueltas.
 *
 * **Publicar es lo último, y es volver.** Después del `rename` la clase está
 * terminada y se sale, sin preguntar otra vez qué etapa sigue. Una vez esa
 * pregunta contestó «armar» —el armado ya no estaba, el `rename` se lo había
 * llevado al lugar del render— y tres clases se rearmaron y reemplazaron su
 * render cada cinco segundos hasta que alguien cerró la app. La respuesta se
 * arregló en `proceso.siguienteEtapa`; esto es lo que hace que otra respuesta
 * equivocada no pueda volver a escribir sobre una entrega.
 *
 * **Una etapa no corre dos veces en la misma pasada.** Las etapas van siempre
 * para adelante. Si `siguienteEtapa` devuelve una que ya corrió, algo se
 * borró a mitad o algo miente, y reintentar en silencio es lo que dejó a la
 * app reescribiendo renders. Se corta con un error que dice cuál, y se avisa
 * (`alCortar`) para que quede en el diario.
 *
 * **Un render se publica una vez por lote**, lo diga quien lo diga: el lote
 * anota cada render que se reemplazó, y un segundo reemplazo del mismo se
 * corta igual que una etapa repetida.
 *
 * **El audio original sale del render solo si el render es el original.** Se
 * mide en el momento, no al empezar: a mitad de una pasada el render puede ya
 * ser el procesado, y copiar su audio como original le mandaría a Adobe su
 * propia salida la próxima vez.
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
 *   está esperando, y se anota el render publicado
 * @param {object} como
 * @param {Object<string, Function>} como.hacer una función por etapa; recibe
 *   `{rutas, estado, guardar}` y puede resolver `{ok: false, motivo}`
 * @param {Function} como.publicar `(rutas, estado, nuevo)`: pone el armado en
 *   el lugar del render
 * @param {Function} [como.alEtapa] avisa la etapa que arranca
 * @param {Function} [como.alCortar] avisa `(motivo, datos)` cuando se corta
 *   por algo que no debería pasar nunca
 */
async function recorrer(raiz, clase, lote, { hacer, publicar, alEtapa = () => {}, alCortar = () => {} }) {
    const rutas = proceso.rutas(raiz, clase.archivo);
    // Nadie más trabaja en esta carpeta mientras dura esto (`audio-lote` no
    // le da la misma clase a dos tareas): lo que haya de procesos muertos es
    // basura de una corrida que se cortó.
    proceso.limpiarTemporales(rutas.trabajo);

    const actual = proceso.ficha(rutas.render);
    if (!actual) throw new Error('el render ya no está en la carpeta');

    let estado = proceso.leerEstado(rutas);
    const donde = proceso.situacion(estado, actual);
    if (donde === 'otro' && proceso.pareceProcesada(estado, actual)) {
        alCortar('procesado con otra fecha', { archivo: clase.archivo });
        throw new Error('este render parece el ya procesado con otra fecha: no se vuelve a procesar sin mirarlo');
    }
    if (donde === 'otro') estado = proceso.empezarDeCero(rutas, actual);
    else proceso.paraVolverAProcesar(estado);
    const guardar = () => proceso.guardarEstado(rutas, estado);
    guardar();

    const cortar = (motivo, etapa) => {
        alCortar(motivo, { archivo: clase.archivo, etapa });
        return new Error(`${motivo} («${etapa}»): se corta para no volver a escribir el render`);
    };

    const corridas = new Set();
    for (;;) {
        if (lote.cancelado) return { ok: false, motivo: 'cancelado' };
        const etapa = proceso.siguienteEtapa(estado, rutas);
        if (!etapa) return { ok: true };
        if (corridas.has(etapa)) throw cortar('una etapa volvió a tocar en la misma pasada', etapa);

        if (etapa === 'adobe' && lote.esperando) {
            // Otra clase ya frenó el lote por créditos o por la sesión: esta
            // no sube nada. Lo que sacó queda anotado y retoma desde Adobe.
            return { ok: false, motivo: lote.esperando };
        }
        if (etapa === 'extraer' && !fs.existsSync(rutas.vozOriginal)
            && proceso.situacion(estado, proceso.ficha(rutas.render)) !== 'original') {
            throw new Error('falta el audio original de esta clase: procesarla de nuevo sería pasar por Adobe un audio que ya pasó');
        }

        corridas.add(etapa);
        alEtapa(etapa);
        const r = await hacer[etapa]({ rutas, estado, guardar });
        if (r && r.ok === false) return r;

        if (etapa === 'verificar') {
            if (lote.publicadas.has(clase.archivo)) throw cortar('el render ya se reemplazó en este lote', etapa);
            lote.publicadas.add(clase.archivo);
            publicar(rutas, estado, rutas.armado);
            proceso.anotar(estado, 'verificar');
            guardar();
            return { ok: true };
        }
        proceso.anotar(estado, etapa);
        guardar();
    }
}

module.exports = { recorrer };
