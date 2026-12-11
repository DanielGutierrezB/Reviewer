'use strict';
/**
 * trazo.js — Cómo NACE un trazo. Lo comparten las dos pizarras.
 *
 * Hay dos lugares donde se dibuja: la pizarra de la ventana principal
 * (`dibujo.js`) y la de la segunda pantalla (`pantalla-ventana.js`). Mientras
 * en el iPad solo se podía dibujar a mano alzada, lo repetido eran cuatro
 * líneas parecidas y no molestaba a nadie. Con las formas ya no: las dos
 * tendrían que saber que una caja son dos puntos y no los veinte que recorrió
 * el lápiz, y cuál es el largo abajo del cual una flecha es un pinchazo. Dos
 * copias de eso se desincronizan en silencio, y el síntoma es el peor de
 * todos: el mismo gesto da una forma en la Mac y nada en el iPad.
 *
 * **Acá no se pinta.** Pintar sigue en `dibujo.js` (`pintarEn`), que ya era
 * compartido y es además el que compone el PNG que ve Claude. La línea está en
 * que el que pinta necesita un canvas y un tamaño, y el que arma no necesita
 * nada: así este módulo se puede probar sin ventana (`tests/trazo.test.js`).
 *
 * **Y acá vive también lo que NO es un trazo**: qué puntero dibuja y cuándo un
 * dedo que bajó y subió fue un toque. Son la misma pregunta —¿esto que pasó
 * sobre la imagen es un dibujo?— hecha desde la pizarra, que tira el toque que
 * empezó a dibujar, y desde la pantalla completa, que con ese toque muestra u
 * oculta los controles. Con una sola regla, el toque que la pizarra tira es
 * exactamente el que la pantalla completa atiende, y nunca pasan las dos cosas
 * ni ninguna.
 */

/**
 * Más cerca que esto del punto anterior y el punto no se guarda, en fracción
 * del lado del cuadro.
 *
 * Un trazo de dos segundos son ciento veinte eventos y con esto quedan treinta:
 * el resto no cambia un píxel en pantalla y sí engorda el JSON del comentario.
 */
const JUNTOS = 0.004;

/**
 * Y una forma más corta que esto tampoco se guarda.
 *
 * Es el clic suelto: apretar para pausar el video dejaba una flecha de tres
 * píxeles. A mano alzada no se aplica —un trazo corto puede ser un punto hecho
 * a propósito—, pero una caja de la nada no es nada.
 */
const MINIMO = 0.01;

/**
 * De un evento de puntero a un punto del trazo, de 0 a 1 sobre la caja.
 *
 * La caja llega medida de afuera y no se mide acá porque esto se llama una vez
 * por evento fusionado: un `getBoundingClientRect` adentro del bucle fuerza un
 * cálculo de layout por punto, y con un Pencil a 240 Hz eso se siente.
 */
export function puntoEn(caja, evento) {
    return {
        x: Math.max(0, Math.min(1, (evento.clientX - caja.left) / caja.width)),
        y: Math.max(0, Math.min(1, (evento.clientY - caja.top) / caja.height)),
        // Un mouse informa 0.5 fijo mientras el botón está apretado; una Wacom
        // y un Apple Pencil informan de verdad. Chromium a veces manda 0 en el
        // primer evento de un lápiz, antes de tener la lectura: eso no es
        // "apoyó sin fuerza", es "todavía no sé", y vale más el 0.5 neutro.
        p: evento.pressure > 0 ? evento.pressure : 0.5
    };
}

/**
 * Qué dibuja en una pantalla: el lápiz siempre, el dedo solo en «Modo dibujo».
 *
 * **El dedo es para mirar y moverse; el lápiz, para dibujar.** Antes era al
 * revés de lo que se esperaba: el dedo dibujaba hasta que aparecía un lápiz,
 * así que en el iPad tocar la imagen para ver mejor dejaba un trazo, y en el
 * iPhone —donde no hay lápiz— no había ningún otro gesto para la imagen que
 * dibujar. Ahora el dedo dibuja solo si se lo pidió, con el interruptor
 * «Modo dibujo» de la paleta (`dedoDibuja`), y fuera de eso es de los gestos:
 * un toque, dos toques, pellizcar (ver `toques`, abajo, y `encuadre.js`).
 *
 * Con un lápiz el modo no cambia nada: el Pencil dibuja siempre, con o sin él.
 * Lo que sí sigue valiendo con el modo prendido es la palma: mientras el lápiz
 * toca la pantalla (`lapizApoyado`) el dedo no dibuja ni pellizca, porque esos
 * dedos son el borde de la mano que se apoyó para escribir.
 *
 * Es una fábrica y no un estado del módulo porque las dos reglas son de cada
 * pantalla: la segunda pantalla de la Mac no tiene interruptor y la ventana
 * principal sí, y un lápiz apoyado en el iPad no es una palma en la Mac.
 *
 * @param {{dedoDibuja?: () => boolean}} [opciones] Si el modo está prendido,
 *   preguntado en cada apoyo: se prende y se apaga mientras la pizarra sigue
 *   abierta.
 */
export function rechazoDePalma({ dedoDibuja = () => false } = {}) {
    const apoyados = new Set();
    const apoya = evento => {
        if (evento.pointerType === 'pen') apoyados.add(evento.pointerId);
    };
    const levanta = evento => {
        if (evento.pointerType === 'pen') apoyados.delete(evento.pointerId);
    };
    return {
        /** Si este puntero dibuja, o es un dedo de mirar o la palma apoyada. */
        dibuja(evento) {
            if (evento.pointerType !== 'touch') return true;
            return Boolean(dedoDibuja()) && apoyados.size === 0;
        },
        lapizApoyado() {
            return apoyados.size > 0;
        },
        /**
         * Empieza a seguir los apoyos del lápiz sobre `ventana`, en la fase
         * de captura: así nadie que frene el evento más abajo lo esconde, y el
         * lápiz cuenta aunque se apoye afuera de la pizarra o con ella
         * apagada, que es justo cuando el pellizco tiene que saberlo.
         */
        escuchar(ventana) {
            ventana.addEventListener('pointerdown', apoya, true);
            ventana.addEventListener('pointerup', levanta, true);
            ventana.addEventListener('pointercancel', levanta, true);
        }
    };
}

/**
 * Le suma al trazo en curso lo que acaba de hacer el puntero.
 *
 * **Una forma guarda dos puntos y no el camino.** Una caja, una elipse y una
 * flecha quedan definidas por dónde empezó el lápiz y dónde está ahora; lo que
 * hizo la mano en el medio no se dibuja, así que guardarlo sería guardar algo
 * que nadie va a mirar nunca. Es además lo que hace que la presión no engorde
 * una forma como engorda un trazo libre: `pintarEn` solo varía el grosor entre
 * dos puntos consecutivos, y con dos puntos no hay a lo largo de qué variar.
 * Una flecha que adelgaza en la mitad no se lee como una flecha.
 */
export function estirar(trazo, caja, evento) {
    if (trazo.lapiz !== 'libre') {
        trazo.puntos = [trazo.puntos[0], puntoEn(caja, evento)];
        return;
    }
    // Un lápiz manda hasta 240 posiciones por segundo y la pantalla solo
    // despierta a 60: Chromium junta las que pasaron entre dos cuadros y las
    // entrega acá. Sin pedirlas, un trazo rápido sale poligonal.
    const tramos = typeof evento.getCoalescedEvents === 'function'
        ? evento.getCoalescedEvents()
        : [evento];
    for (const tramo of (tramos.length ? tramos : [evento])) {
        const p = puntoEn(caja, tramo);
        const ultimo = trazo.puntos[trazo.puntos.length - 1];
        if (Math.hypot(p.x - ultimo.x, p.y - ultimo.y) < JUNTOS) continue;
        trazo.puntos.push(p);
    }
}

/** Si lo que se soltó es un trazo de verdad o fue un clic que pasaba por ahí. */
export function sirve(trazo) {
    const p = trazo && trazo.puntos;
    if (!Array.isArray(p) || p.length < 2) return false;
    if (trazo.lapiz === 'libre') return true;
    return Math.hypot(p[p.length - 1].x - p[0].x, p[p.length - 1].y - p[0].y) >= MINIMO;
}

// ─── El toque ─────────────────────────────────────────────────────────

/**
 * Qué es un toque y cuánto se espera al segundo.
 *
 * `espera` es la contra del doble toque y se eligió sabiendo lo que cuesta:
 * para saber que un toque fue uno solo hay que ver que no llegue otro, así que
 * el toque simple —mostrar u ocultar los controles— sale `espera` ms después
 * de levantar el dedo. 280 es lo que dos toques seguidos de una mano tranquila
 * caben con margen —entre que se levanta el primero y se levanta el segundo
 * pasan unos 150 a 220 ms— y lo que se tarda en notar que la barra se fue; los
 * reproductores de iOS esperan parecido. El doble no espera nada: sale en el
 * momento en que sube el segundo dedo, porque es play y pausa, y eso el editor
 * lo quiere en el acto.
 *
 * `quieto` es en píxeles de pantalla y no en fracción del cuadro: un dedo
 * tiembla lo mismo sobre un video chico que sobre uno grande. Diez es lo que
 * un dedo se corre sin querer al apoyarse; más que eso ya es arrastrar.
 */
export const TOQUE = { quieto: 10, breve: 300, espera: 280, cerca: 40 };

/** Si un dedo que bajó en `baja` y subió en `sube` fue un toque y no un arrastre. */
export function esToque(baja, sube) {
    if (!baja || !sube) return false;
    return sube.t - baja.t <= TOQUE.breve
        && Math.hypot(sube.x - baja.x, sube.y - baja.y) <= TOQUE.quieto;
}

/** Lo que de un evento de puntero le importa a un toque. */
export function puntoDeToque(evento) {
    return { x: evento.clientX, y: evento.clientY, t: evento.timeStamp };
}

/**
 * El reconocedor de toques y dobles toques de los dedos sobre la imagen.
 *
 * Se le pasan los eventos de los dedos —solo los `touch`: el lápiz dibuja y el
 * mouse hace clic— y avisa `alToque` o `alDobleToque`. Un gesto en el que se
 * apoyó más de un dedo no es ningún toque: es un pellizco, y al terminarlo
 * los dedos se levantan de a uno y el último parecería un toque suelto.
 *
 * El reloj se inyecta para poder probar la espera sin esperar.
 */
export function toques({
    alToque = () => {},
    alDobleToque = () => {},
    reloj = { poner: (fn, ms) => setTimeout(fn, ms), quitar: id => clearTimeout(id) }
} = {}) {
    const apoyados = new Map();
    let varios = false;
    let pendiente = null;

    const soltarPendiente = () => {
        if (!pendiente) return;
        reloj.quitar(pendiente.reloj);
        pendiente = null;
    };

    return {
        bajar(evento) {
            apoyados.set(evento.pointerId, { ...puntoDeToque(evento), lejos: false });
            if (apoyados.size > 1) varios = true;
        },
        mover(evento) {
            const a = apoyados.get(evento.pointerId);
            if (a && Math.hypot(evento.clientX - a.x, evento.clientY - a.y) > TOQUE.quieto) a.lejos = true;
        },
        subir(evento) {
            const a = apoyados.get(evento.pointerId);
            if (!a) return;
            apoyados.delete(evento.pointerId);
            const eraPellizco = varios;
            if (!apoyados.size) varios = false;
            const s = puntoDeToque(evento);
            if (eraPellizco || a.lejos || !esToque(a, s)) return;

            if (pendiente && Math.hypot(s.x - pendiente.x, s.y - pendiente.y) <= TOQUE.cerca) {
                soltarPendiente();
                alDobleToque(evento);
                return;
            }
            // Un segundo toque lejos del primero no lo completa: son dos
            // toques simples, y el primero ya no tiene por qué esperar.
            if (pendiente) {
                soltarPendiente();
                alToque(evento);
            }
            pendiente = { ...s, reloj: reloj.poner(() => { pendiente = null; alToque(evento); }, TOQUE.espera) };
        },
        cancelar(evento) {
            apoyados.delete(evento.pointerId);
            if (!apoyados.size) varios = false;
        }
    };
}
