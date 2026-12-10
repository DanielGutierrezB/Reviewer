'use strict';
/**
 * audio-lote.js — Varias clases por Audio Pro a la vez, sin pisarse y sin
 * pagar dos veces.
 *
 * Acá vive el orden del lote y nada de lo que lo hace andar: quién arranca,
 * cuántas van a la vez, qué pasa cuando Adobe se queda sin créditos o la
 * sesión se cae con tres clases en vuelo. Quien sube a Adobe y corre ffmpeg es
 * `main/audio.js`, que le pasa a `correr` una función que procesa UNA clase.
 * Separado así se puede probar el frenado con clases de mentira, sin Electron
 * y sin gastar un crédito.
 *
 * **Una clase, una sola tarea.** Cada clase guarda su `estado.json` con la
 * etapa alcanzada y el `trackId` de Adobe; dos tareas sobre la misma clase
 * escribirían ese archivo a la vez y la que pierde la carrera borra el
 * `trackId` que evita volver a pagar. Por eso una clase entra a `enVuelo`
 * antes de que arranque su trabajo y no sale hasta que terminó, y `siguiente`
 * nunca devuelve una que esté adentro.
 *
 * **Frenar es una vez, aunque lleguen tres avisos.** Con varias clases en
 * Adobe, un límite de créditos llega a todas casi juntas. La primera frena el
 * lote y dispara lo que haya que hacer —pedir el login, por ejemplo—; las
 * demás se suman a la espera sin repetirlo. Abrir tres ventanas de login, o
 * anotar el límite tres veces con horas distintas, es lo que esto evita.
 *
 * **Frenado no quiere decir parado.** Lo que se corta es lo que necesita a
 * Adobe: no arranca ninguna clase nueva y ninguna vuelve a subir. Una clase
 * que ya pasó por Adobe sigue hasta el final —alinear, masterizar y armar no
 * gastan créditos—, porque dejarla a medio camino solo atrasa lo que ya se
 * pagó.
 *
 * **Una clase terminada no vuelve a la fila en la misma corrida.** Terminar
 * es haber reemplazado el render, y esto escribe sobre las entregas del
 * editor: si una clase que terminó aparece otra vez esperando turno, algo
 * está mal en otro lado, y reintentarla en silencio es reescribir la entrega
 * una y otra vez. Pasó, desde adentro de una clase que nunca terminaba (ver
 * `audio-clase.js`). Por eso el lote lleva la cuenta de las que terminaron y
 * de los renders que se publicaron, y una que reaparece queda en error y se
 * avisa (`alRepetir`) para que quede en el diario.
 */

/**
 * Cuántas clases van a la vez.
 *
 * Tres y no diez, aunque Adobe sea casi todo espera de red y en esa espera
 * paralelizar sea gratis:
 *
 * - **Las etapas de ffmpeg comen CPU.** Sacar el audio, alinear, masterizar y
 *   armar son pasadas de ffmpeg, y el masterizado son varias seguidas. Con tres
 *   en vuelo, lo normal es que una o dos estén esperando a Adobe y el resto
 *   use un par de núcleos: la Mac sigue respondiendo mientras el editor revisa
 *   otra clase en la misma ventana. Con diez, todas van lentas a la vez y el
 *   reproductor tartamudea.
 * - **La subida va entera en memoria.** `phonos` lee el WAV completo para
 *   subirlo: una clase de veinte minutos son unos 170 MB adentro del proceso
 *   principal mientras sube. Tres son medio giga; diez, casi dos.
 * - **Más en vuelo es más plata en juego cuando llega el límite.** Cada clase
 *   que Adobe acepta y después frena por créditos queda a medias del otro
 *   lado; se retoma por su `trackId`, pero son más trabajos colgados.
 *
 * Dos ya cubre «una en Adobe y otra masterizando»; la tercera es la que hace
 * que una clase atascada en Adobe no deje la máquina ociosa.
 */
const PARALELO = 3;

/** Las esperas que frenan el lote: no son fallas de la clase, son de afuera. */
const ESPERAS = ['sin-sesion', 'sin-creditos'];

const TERMINADAS = ['listo', 'error'];

const terminada = clase => TERMINADAS.includes(clase.etapa);

/**
 * Un lote nuevo, con todas sus clases esperando turno.
 *
 * @param {Array<{archivo: string}>} clases
 * @param {number} [paralelo]
 */
function crear(clases, paralelo = PARALELO) {
    return {
        clases: clases.map(c => ({ ...c, etapa: 'en espera', pct: 0, error: null, notas: [] })),
        paralelo: Math.max(1, paralelo | 0),
        enVuelo: new Set(),
        // Las que terminaron bien en esta corrida, y los renders que se
        // reemplazaron: ninguna de las dos cosas se repite.
        terminadas: new Set(),
        publicadas: new Set(),
        cancelado: false,
        esperando: null,
        // El `llenar` de la vuelta en curso, para que retomar a mitad de una
        // vuelta sume clases a esa y no arranque otra con su propio cupo.
        vuelta: null
    };
}

/** La próxima clase para arrancar, o `null` si no toca ninguna. */
function siguiente(lote) {
    if (lote.cancelado || lote.esperando || lote.enVuelo.size >= lote.paralelo) return null;
    return lote.clases.find(c => c.etapa === 'en espera' && !lote.enVuelo.has(c.archivo)
        && !lote.terminadas.has(c.archivo)) || null;
}

/** Las que terminaron y volvieron a figurar pendientes: el síntoma de un bucle. */
function reaparecidas(lote) {
    return lote.clases.filter(c => lote.terminadas.has(c.archivo) && !terminada(c));
}

/**
 * Pone el lote a esperar. Devuelve `true` solo la primera vez: quien recibe
 * `false` llegó tarde y no tiene que volver a pedir nada.
 *
 * Las clases en vuelo no se tocan acá: siguen en su etapa hasta que lleguen a
 * Adobe o terminen, y cada una se anota como esperando cuando vuelve.
 */
function frenar(lote, motivo) {
    if (lote.esperando) return false;
    lote.esperando = motivo;
    for (const c of lote.clases) {
        if (!terminada(c) && !lote.enVuelo.has(c.archivo)) c.etapa = motivo;
    }
    return true;
}

/** Vuelve la sesión o los créditos: lo que esperaba vuelve a la fila. */
function retomar(lote) {
    lote.esperando = null;
    for (const c of lote.clases) {
        if (ESPERAS.includes(c.etapa)) c.etapa = 'en espera';
    }
}

/** Cuántas quedaron y cuántas fallaron, para el aviso del final. */
function resumen(lote) {
    return {
        quedaron: lote.clases.filter(c => c.etapa === 'listo').length,
        fallaron: lote.clases.filter(c => c.etapa === 'error').length,
        esperando: lote.esperando,
        cancelado: lote.cancelado
    };
}

/**
 * Corre el lote hasta que no quede nada en vuelo ni nada que arrancar.
 *
 * Es un cupo y no N trabajadores fijos: cada clase que termina libera su
 * lugar y se llena enseguida. Con trabajadores fijos, retomar después de un
 * login obligaba a saber cuáles seguían vivos; con el cupo alcanza con volver
 * a llenar.
 *
 * `trabajar(clase)` procesa una clase y resuelve `{ok: true}`, o `{ok: false,
 * motivo}` con `motivo` en `ESPERAS` o `'cancelado'`. Si tira, la clase queda
 * en error y el resto sigue: una clase rota no es razón para frenar veinte.
 *
 * Resuelve con el `resumen`. Si ya había una vuelta corriendo, le suma lo que
 * se pueda arrancar y devuelve `null`: cerrar el lote le toca a quien la
 * arrancó, no a los dos.
 *
 * @param {object} lote el de `crear`
 * @param {(clase: object) => Promise<{ok: boolean, motivo?: string}>} trabajar
 * @param {{alCambiar?: Function, alFrenar?: Function, alRepetir?: Function}} [avisos]
 */
function correr(lote, trabajar, { alCambiar = () => {}, alFrenar = () => {}, alRepetir = () => {} } = {}) {
    if (lote.vuelta) {
        lote.vuelta();
        return null;
    }

    return new Promise(resolve => {
        const cerrar = (clase, r, error) => {
            lote.enVuelo.delete(clase.archivo);
            if (error) {
                clase.etapa = 'error';
                clase.error = (error && error.message) || String(error);
            } else if (r && r.ok) {
                clase.etapa = 'listo';
                clase.pct = 100;
                lote.terminadas.add(clase.archivo);
            } else if (r && ESPERAS.includes(r.motivo)) {
                const primera = frenar(lote, r.motivo);
                // La espera del lote y no la propia: si una vino por créditos y
                // otra por la sesión, lo que la destraba es lo que frenó el
                // lote, y la que quede de las dos se ve cuando se retome.
                clase.etapa = lote.esperando;
                if (primera) alFrenar(r.motivo, clase);
            } else {
                // Cancelada a mitad: vuelve a la fila. Lo hecho quedó anotado
                // en su `estado.json` y la próxima vez sigue desde ahí.
                clase.etapa = 'en espera';
            }
            alCambiar(clase);
            llenar();
        };

        const llenar = () => {
            for (const clase of reaparecidas(lote)) {
                clase.etapa = 'error';
                clase.error = 'ya se procesó en esta corrida y volvió a la fila: no se repite';
                alRepetir(clase);
                alCambiar(clase);
            }
            for (let c = siguiente(lote); c; c = siguiente(lote)) {
                const clase = c;
                lote.enVuelo.add(clase.archivo);
                Promise.resolve()
                    .then(() => trabajar(clase))
                    .then(r => cerrar(clase, r), e => cerrar(clase, null, e || new Error('falló sin decir por qué')));
            }
            if (!lote.enVuelo.size && lote.vuelta === llenar) {
                lote.vuelta = null;
                resolve(resumen(lote));
            }
        };

        lote.vuelta = llenar;
        llenar();
    });
}

module.exports = {
    PARALELO,
    ESPERAS,
    crear,
    siguiente,
    reaparecidas,
    frenar,
    retomar,
    resumen,
    correr
};
