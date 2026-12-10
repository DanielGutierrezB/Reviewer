'use strict';
/**
 * onda.js — La forma de onda del audio, en una franja bajo el video.
 *
 * Es para ver lo que el video no muestra y el oído confirma tarde: la última
 * sílaba que quedó del otro lado de un corte, dos voces pisándose, un golpe que
 * satura. Por eso se dibuja promediada: el cuerpo es el RMS —lo que dura una
 * palabra— y detrás, más tenue, el pico. Una palabra cortada se ve como un
 * cuerpo que termina de golpe contra el borde, sin la cola que baja.
 *
 * **Con zoom, el cabezal queda quieto en el centro y la onda corre debajo.**
 * Es la forma de mirar un corte de cerca mientras se reproduce: lo que importa
 * siempre está en el mismo lugar de la pantalla y no hay que perseguirlo. Sin
 * zoom muestra la clase entera, alineada con la línea de tiempo de abajo. Se
 * acerca con ⌥ y la rueda o pellizcando el trackpad, libre y sin escalones —sin ⌥ la rueda no hace nada
 * acá, para que pasar el mouse por encima no cambie lo que se ve—, y ⇧Z
 * alterna entre la clase entera y el último zoom que se puso.
 *
 * **Arrastrar sobre la onda selecciona un tramo, como en Pro Tools**, y ese
 * tramo es el mismo que marcan Entrada y Salida: si hay un comentario abierto
 * en el redactor pasa a ser su tramo, y si no queda listo para el próximo
 * «Comentar». Un clic sin arrastrar lleva el cabezal ahí.
 *
 * Los datos los calcula el proceso principal una vez y quedan en la caché (ver
 * `engine/onda.js`): acá solo se dibujan, a la escala que pida el zoom.
 */

import { $ } from './chrome.js';
import { estado, fps } from './estado.js';
import * as fmt from './formato.js';
import * as reproductor from './reproductor.js';

/** Quien escucha. Lo pone `app.js`: recibe el tramo que se arrastró. */
export const al = { seleccionar: () => {} };

/**
 * Hasta cuántos píxeles puede ocupar un balde de 5 ms. Más cerca la onda deja
 * de ser una onda y pasa a ser una escalera de bloques, que no dice nada que
 * no dijera un poco más lejos.
 */
const PIXELES_POR_BALDE = 4;

/** Cuánto acerca cada unidad de rueda. Un gesto de trackpad son cientos. */
const RUEDA = 0.0025;

/**
 * Lo mismo para el pellizco del trackpad, que llega como una rueda con Ctrl y
 * con pasos mucho más chicos: con la escala de la rueda, abrir los dedos de
 * punta a punta del trackpad apenas movería el zoom.
 */
const PINZA = 0.012;

/** Cuántos píxeles hay que mover el mouse para que un clic sea un arrastre. */
const UMBRAL_ARRASTRE = 3;

/** El valor a partir del cual un pico cuenta como saturado: −0,2 dBFS. */
const SATURA = 254;

/**
 * Cuánto se curva la altura. Por encima de 1 separa más la voz de lo que suena
 * debajo —una música, el aire de la sala—, que en una escala recta quedan casi
 * a la misma altura y no dejan ver dónde termina una palabra.
 */
const CURVA = 1.6;

const sesion = {
    ruta: null,
    datos: null,
    // Segundos que se ven, o `null` para la clase entera.
    ancho: null,
    // El último zoom que se puso, para que ⇧Z vuelva a él desde la clase
    // entera. Sobrevive a cambiar de versión: es cuánto le gusta mirar a la
    // persona, no algo de un render.
    recordado: null,
    // Mientras se arrastra con zoom, la ventana de tiempo se congela: si
    // siguiera centrada en el cabezal, mover el mouse movería la onda debajo
    // del mouse y la selección no llegaría nunca a donde uno apunta.
    congelada: null,
    arrastre: null,
    seleccion: null,
    anclaje: 0,
    cuadro: 0,
    ultimo: null,
    colores: null
};

const franja = () => $('#onda');
const lienzo = () => $('#onda-lienzo');

/** El valor que deja `fraccion` de los baldes por debajo, con un histograma. */
function percentil(valores, fraccion) {
    const cuenta = new Uint32Array(256);
    for (const v of valores) cuenta[v]++;
    const meta = fraccion * valores.length;
    let acumulado = 0;
    for (let v = 0; v < 256; v++) {
        acumulado += cuenta[v];
        if (acumulado >= meta) return v;
    }
    return 255;
}

/**
 * De qué valor a qué valor va la altura en ESTA clase.
 *
 * Del silencio de sala al pico más alto que tiene, y no de −60 a 0 dBFS: una
 * grabación bajita ocuparía la mitad de la franja, y una con música de fondo
 * no bajaría nunca de la mitad. Saturar sigue siendo absoluto (ver `SATURA`):
 * eso es un problema del archivo, no una cuestión de cómo se ve.
 */
function rango(datos) {
    const piso = percentil(datos.rms, 0.03);
    const techo = Math.max(piso + 40, percentil(datos.pico, 0.995));
    return { piso, techo };
}

function altura(v, { piso, techo }) {
    const x = (Math.min(techo, Math.max(piso, v)) - piso) / (techo - piso);
    return Math.pow(x, CURVA);
}

function duracion() {
    const media = estado.version && estado.version.media;
    if (media && media.duracion) return media.duracion;
    return sesion.datos ? sesion.datos.pico.length / sesion.datos.porSegundo : 0;
}

/** De qué segundo a qué segundo se ve ahora. */
function ventana(t) {
    if (sesion.congelada) return sesion.congelada;
    if (!sesion.ancho) return { desde: 0, hasta: duracion() };
    return { desde: t - sesion.ancho / 2, hasta: t + sesion.ancho / 2 };
}

/** Los colores salen del CSS y cambian con el fondo: hay que volver a leerlos. */
export function refrescarColores() {
    sesion.colores = null;
    sesion.ultimo = null;
}

/** Un tiempo, al comienzo de su cuadro: los bordes de un tramo caen en cuadros. */
function anclar(t) {
    return fmt.segundosDe(fmt.cuadroDe(Math.max(0, t), fps()), fps());
}

function leerColores() {
    const css = getComputedStyle(franja());
    const de = (nombre, porDefecto) => css.getPropertyValue(nombre).trim() || porDefecto;
    sesion.colores = {
        cuerpo: de('--onda-cuerpo', '#7fb2ff'),
        pico: de('--onda-pico', 'rgba(200, 214, 235, .22)'),
        satura: de('--onda-satura', '#f2646b'),
        cabezal: de('--onda-cabezal', '#fff'),
        marca: de('--onda-marca', 'rgba(255, 255, 255, .28)'),
        texto: de('--onda-texto', 'rgba(255, 255, 255, .5)'),
        tramo: de('--onda-tramo', 'rgba(79, 156, 249, .2)'),
        tramoBorde: de('--onda-tramo-borde', '#4f9cf9'),
        fondoRotulo: de('--onda-fondo-rotulo', 'rgba(11, 13, 17, .85)')
    };
}

/** Las rayitas de tiempo, solo con zoom: sin zoom ya está la línea de abajo. */
function pintarMarcas(ctx, desde, hasta, ancho, dpr) {
    const span = hasta - desde;
    const paso = span <= 2 ? 0.25 : span <= 5 ? 0.5 : span <= 15 ? 1 : span <= 40 ? 5 : 15;
    const cadaRotulo = paso * (span <= 15 ? 2 : 1);
    ctx.font = `${10 * dpr}px -apple-system, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let s = Math.ceil(desde / paso) * paso; s <= hasta; s += paso) {
        if (s < 0) continue;
        const x = Math.round(((s - desde) / span) * ancho);
        const conRotulo = Math.abs(s / cadaRotulo - Math.round(s / cadaRotulo)) < 1e-6;
        ctx.fillStyle = sesion.colores.marca;
        ctx.fillRect(x, 0, dpr, (conRotulo ? 6 : 3) * dpr);
        if (conRotulo) {
            ctx.fillStyle = sesion.colores.texto;
            ctx.fillText(fmt.reloj(s), x + 3 * dpr, dpr);
        }
    }
}

/**
 * El tramo encima de la onda: el que se está arrastrando, o si no el mismo
 * que resalta la línea de tiempo —el del comentario que se escribe, el marcado
 * con Entrada y Salida o el del comentario que se mira—.
 */
function tramoAPintar() {
    if (sesion.seleccion) return sesion.seleccion;
    const tramo = reproductor.tramoActual();
    return tramo && tramo.desde != null ? tramo : null;
}

function pintarTramo(ctx, tramo, desde, span, ancho, alto, dpr) {
    const x0 = Math.round(((tramo.desde - desde) / span) * ancho);
    const bordeX = x => ctx.fillRect(x - Math.floor(dpr / 2), 0, Math.max(1, Math.round(dpr)), alto);
    ctx.fillStyle = sesion.colores.tramoBorde;
    if (tramo.hasta == null || tramo.punto) {
        bordeX(x0);
        return;
    }
    const x1 = Math.round(((tramo.hasta - desde) / span) * ancho);
    ctx.fillStyle = sesion.colores.tramo;
    ctx.fillRect(x0, 0, x1 - x0, alto);
    ctx.fillStyle = sesion.colores.tramoBorde;
    bordeX(x0);
    bordeX(x1);
}

function pintar(t) {
    const c = lienzo();
    const { datos } = sesion;
    // Escondida —sin audio, o con ⌘B— no se dibuja: un canvas que no se ve
    // no tiene por qué recorrer ciento ochenta mil baldes sesenta veces por
    // segundo.
    if (!datos || !c.offsetParent) return;
    const dpr = window.devicePixelRatio || 1;
    const ancho = Math.max(1, Math.round(c.clientWidth * dpr));
    const alto = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== ancho || c.height !== alto) {
        c.width = ancho;
        c.height = alto;
    }
    if (!sesion.colores) leerColores();
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, ancho, alto);

    const { desde, hasta } = ventana(t);
    const span = hasta - desde;
    if (!(span > 0)) return;

    const tramo = tramoAPintar();
    if (tramo) pintarTramo(ctx, tramo, desde, span, ancho, alto, dpr);

    const { pico, rms, porSegundo } = datos;
    const n = pico.length;
    const medio = alto / 2;
    const escala = medio - 2 * dpr;
    for (let x = 0; x < ancho; x++) {
        const t0 = desde + (x / ancho) * span;
        const t1 = desde + ((x + 1) / ancho) * span;
        let i0 = Math.floor(t0 * porSegundo);
        let i1 = Math.max(i0 + 1, Math.floor(t1 * porSegundo));
        if (i1 <= 0 || i0 >= n) continue;
        i0 = Math.max(0, i0);
        i1 = Math.min(n, i1);
        let p = 0;
        let suma = 0;
        for (let i = i0; i < i1; i++) {
            if (pico[i] > p) p = pico[i];
            suma += rms[i];
        }
        const hp = Math.max(dpr * 0.5, altura(p, datos.rango) * escala);
        const hr = Math.max(dpr * 0.5, altura(suma / (i1 - i0), datos.rango) * escala);
        ctx.fillStyle = sesion.colores.pico;
        ctx.fillRect(x, medio - hp, 1, hp * 2);
        ctx.fillStyle = sesion.colores.cuerpo;
        ctx.fillRect(x, medio - hr, 1, hr * 2);
        if (p >= SATURA) {
            ctx.fillStyle = sesion.colores.satura;
            ctx.fillRect(x, 0, 1, 3 * dpr);
            ctx.fillRect(x, alto - 3 * dpr, 1, 3 * dpr);
        }
    }

    if (sesion.ancho) {
        pintarMarcas(ctx, desde, hasta, ancho, dpr);
        // Cuánto se ve, en la esquina y adentro de la onda: no es un control,
        // es el dato de a qué distancia se está mirando.
        const rotulo = `${conUnidad(sesion.ancho)} · ⇧Z todo`;
        ctx.font = `${10 * dpr}px -apple-system, sans-serif`;
        ctx.textBaseline = 'middle';
        const w = ctx.measureText(rotulo).width + 10 * dpr;
        const h = 16 * dpr;
        const x = ancho - w - 4 * dpr;
        const y = alto - h - 4 * dpr;
        ctx.fillStyle = sesion.colores.fondoRotulo;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = sesion.colores.texto;
        ctx.fillText(rotulo, x + 5 * dpr, y + h / 2);
    }

    const xc = Math.round(((t - desde) / span) * ancho);
    ctx.fillStyle = sesion.colores.cabezal;
    ctx.fillRect(xc - Math.floor(dpr / 2), 0, Math.max(1, Math.round(dpr)), alto);
}

/**
 * Un cuadro de animación: repinta solo si algo cambió.
 *
 * Va con `requestAnimationFrame` y no con el `timeupdate` del video, que llega
 * cuatro veces por segundo: con zoom la onda corre debajo del cabezal, y a
 * cuatro cuadros por segundo eso se ve a los saltos.
 */
function animar() {
    sesion.cuadro = 0;
    if (!sesion.datos) return;
    const t = reproductor.tiempo();
    const c = lienzo();
    const tramo = tramoAPintar();
    const clave = [
        t, c.clientWidth, c.clientHeight, sesion.ancho,
        sesion.congelada && sesion.congelada.desde,
        tramo && tramo.desde, tramo && tramo.hasta
    ].join('|');
    if (clave !== sesion.ultimo) {
        sesion.ultimo = clave;
        pintar(t);
    }
    sesion.cuadro = requestAnimationFrame(animar);
}

function arrancar() {
    if (!sesion.cuadro) sesion.cuadro = requestAnimationFrame(animar);
}

function frenar() {
    if (sesion.cuadro) cancelAnimationFrame(sesion.cuadro);
    sesion.cuadro = 0;
}

function decir(texto) {
    const aviso = $('#onda-aviso');
    aviso.textContent = texto || '';
    aviso.hidden = !texto;
}

function conUnidad(segundos) {
    if (segundos >= 60) return `${Math.round(segundos / 6) / 10} min`.replace('.', ',');
    if (segundos >= 10) return `${Math.round(segundos)} s`;
    return `${(Math.round(segundos * 10) / 10).toString().replace('.', ',')} s`;
}

/** Lo más cerca que se puede mirar en este ancho de franja. */
function anchoMinimo() {
    const px = lienzo().clientWidth || 800;
    const porSegundo = sesion.datos ? sesion.datos.porSegundo : 200;
    return px / (porSegundo * PIXELES_POR_BALDE);
}

/**
 * Cambia cuánto se ve, entre lo más cerca que se ve bien y la clase entera.
 * Cualquier zoom que no sea la clase entera queda como el que recupera ⇧Z.
 */
function ponerAncho(segundos) {
    const dura = duracion();
    let nuevo = segundos == null ? null : Math.max(anchoMinimo(), segundos);
    if (nuevo != null && dura && nuevo >= dura) nuevo = null;
    sesion.ancho = nuevo;
    if (nuevo != null) sesion.recordado = nuevo;
    sesion.congelada = null;
    sesion.ultimo = null;
}

/** ⇧Z: de un zoom a la clase entera, y de la clase entera al último zoom. */
export function alternarZoom() {
    if (!sesion.datos) return false;
    if (sesion.ancho) ponerAncho(null);
    else if (sesion.recordado) ponerAncho(sesion.recordado);
    return true;
}

/**
 * ⇧Z. Solo con la franja a la vista y fuera de un campo de texto: una Z
 * mayúscula adentro de un comentario es una letra.
 */
export function teclas(evento) {
    if (evento.metaKey || evento.ctrlKey || evento.altKey || !evento.shiftKey) return false;
    if (String(evento.key).toLowerCase() !== 'z') return false;
    if (!lienzo().offsetParent) return false;
    return alternarZoom();
}

/**
 * Pide la onda de una versión y la muestra en cuanto llega.
 *
 * Una edición sin renderizar o un render sin audio esconden la franja: una
 * raya plana ahí diría «silencio», que es otra cosa que «no hay audio».
 *
 * `conservar` es para el mismo render con otro audio —Audio Pro lo acaba de
 * reemplazar—: la onda de antes queda dibujada hasta que llega la nueva, con
 * su zoom y su tramo. Vaciar la franja y escribir «Leyendo el audio…» en el
 * medio de la revisión es un parpadeo por algo que se resuelve en un momento.
 */
export async function abrir(version, { conservar = false } = {}) {
    const ruta = version && version.ruta;
    const sigue = Boolean(conservar && ruta && sesion.ruta === ruta && sesion.datos);
    if (!sigue) cerrar();
    if (!version || version.edicion || !version.media || !version.media.conAudio) {
        if (sigue) cerrar();
        return;
    }
    sesion.ruta = ruta;
    franja().hidden = false;
    if (!sigue) decir('Leyendo el audio…');
    const r = await window.rv.formaDeOnda(ruta);
    if (sesion.ruta !== ruta) return;
    if (!r.ok && sigue) {
        // Lo dibujado es del audio de antes: no puede quedar a la vista como
        // si fuera el de ahora.
        cerrar();
        sesion.ruta = ruta;
        franja().hidden = false;
    }
    if (!r.ok) {
        if (r.sinAudio) {
            franja().hidden = true;
            return;
        }
        decir(`No se pudo leer el audio: ${r.error}`);
        return;
    }
    const datos = { porSegundo: r.porSegundo, pico: new Uint8Array(r.pico), rms: new Uint8Array(r.rms) };
    datos.rango = rango(datos);
    sesion.datos = datos;
    decir('');
    sesion.ultimo = null;
    arrancar();
}

export function cerrar() {
    frenar();
    sesion.ruta = null;
    sesion.datos = null;
    sesion.congelada = null;
    sesion.arrastre = null;
    sesion.seleccion = null;
    franja().hidden = true;
    decir('');
    const c = lienzo();
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
}

/** El segundo que hay debajo de un punto de la franja. */
function tiempoEn(evento) {
    const caja = lienzo().getBoundingClientRect();
    const x = Math.max(0, Math.min(caja.width, evento.clientX - caja.left));
    const { desde, hasta } = ventana(reproductor.tiempo());
    return Math.max(0, Math.min(duracion(), desde + (x / caja.width) * (hasta - desde)));
}

export function wire() {
    const c = lienzo();

    // ⌥ y la rueda, o pellizcar con dos dedos en el trackpad, acercan y alejan,
    // siempre alrededor del cabezal y sin escalones: cada uno mira a la
    // distancia que le sirve para lo que busca. El pellizco Chromium lo manda
    // como una rueda con `ctrlKey`, aunque nadie haya tocado Ctrl.
    c.addEventListener('wheel', e => {
        if (!sesion.datos) return;
        if (e.altKey || e.ctrlKey) {
            e.preventDefault();
            const actual = sesion.ancho || duracion();
            ponerAncho(actual * Math.exp(e.deltaY * (e.ctrlKey ? PINZA : RUEDA)));
            return;
        }
        // Dos dedos hacia los lados recorren el audio: el cabezal sigue quieto
        // en el centro y lo que corre es el tiempo, a la misma velocidad que el
        // dedo. Se ancla al cuadro cuando el gesto termina; anclar en cada paso
        // haría que el cabezal tironee.
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
        e.preventDefault();
        const { desde, hasta } = ventana(reproductor.tiempo());
        const segundosPorPixel = (hasta - desde) / (c.clientWidth || 1);
        reproductor.pausar();
        reproductor.irA(reproductor.tiempo() + e.deltaX * segundosPorPixel, true);
        clearTimeout(sesion.anclaje);
        sesion.anclaje = setTimeout(() => reproductor.irA(reproductor.tiempo()), 160);
    }, { passive: false });

    c.addEventListener('pointerdown', e => {
        if (!sesion.datos || e.button !== 0) return;
        sesion.congelada = sesion.ancho ? ventana(reproductor.tiempo()) : null;
        sesion.arrastre = { x: e.clientX, t: anclar(tiempoEn(e)), seleccionando: false };
        c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
        const a = sesion.arrastre;
        if (!a) return;
        if (!a.seleccionando && Math.abs(e.clientX - a.x) < UMBRAL_ARRASTRE) return;
        a.seleccionando = true;
        const t = anclar(tiempoEn(e));
        sesion.seleccion = { desde: Math.min(a.t, t), hasta: Math.max(a.t, t) };
    });
    const soltar = e => {
        const a = sesion.arrastre;
        if (!a) return;
        sesion.arrastre = null;
        try { c.releasePointerCapture(e.pointerId); } catch (err) { /* ya se soltó */ }
        const sel = sesion.seleccion;
        sesion.seleccion = null;
        sesion.congelada = null;
        reproductor.pausar();
        // Un tramo de menos de un cuadro no es un tramo: es un clic con la
        // mano temblando, y se trata como clic.
        if (a.seleccionando && sel && sel.hasta - sel.desde >= 1 / fps()) {
            reproductor.irA(sel.desde);
            al.seleccionar(sel.desde, sel.hasta);
        } else {
            reproductor.irA(a.t);
        }
    };
    c.addEventListener('pointerup', soltar);
    c.addEventListener('pointercancel', soltar);
}
