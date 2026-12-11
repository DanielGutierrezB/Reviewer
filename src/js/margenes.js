'use strict';
/**
 * margenes.js — Lo que la interfaz de una red le tapa a un short, y los
 * márgenes de títulos de un horizontal, dibujados encima del cuadro.
 *
 * Un vertical va a Reels, a TikTok y a Shorts, y lo que se quiere saber
 * mirándolo no es si respeta un rectángulo abstracto sino si un título, una
 * cara o un texto en pantalla queda debajo del corazón o de la descripción. Por
 * eso el overlay de un vertical es la interfaz de la red tal como se ve en el
 * teléfono —la barra de arriba, la columna de acciones con sus contadores, el
 * usuario con su botón, la descripción y el audio, y los degradados oscuros
 * que la app pone detrás para que se lean—, para mirar y no para usar. Un velo
 * plano sobre «lo que no está garantizado» decía dónde, pero no cuánto tapa de
 * verdad cada cosa: un renglón de texto blanco no tapa lo mismo que un ícono.
 * La zona de la guía de cada red queda como una línea tenue, y el centro del
 * cuadro como una cruz.
 *
 * Dibujado con formas propias: un corazón, un globo, un avión de papel. Logos
 * e imágenes de las redes no: se reconoce la composición, no la marca. La
 * excepción es la plantilla de Platzi, que es del equipo y va como imagen.
 *
 * **Cada red es un dato** (`PLATAFORMAS`): sus zonas en porcentajes del cuadro
 * y dónde cae cada pieza de su interfaz, con sus textos. Sumar una es agregar
 * una entrada acá y su clave en `engine/ajustes.js`, sin tocar el dibujo ni el
 * CSS. Todo en porcentajes y no en píxeles porque el mismo cuadro se mira en un
 * iPhone y en un monitor de 27".
 *
 * **Las medidas cambian, y por eso cada una dice de dónde sale.** Consultadas
 * en diciembre de 2026; si una red mueve su interfaz, es esta tabla la que
 * queda vieja.
 *
 * Sigue el patrón de `foco.js`: este módulo escribe `data-margenes` y
 * `data-plataforma` en el `<body>`, y qué se ve lo decide `margenes.css`
 * cruzándolos con el `data-forma` que escribe `reproductor.js`. La forma no se
 * vuelve a medir acá: un overlay que decidiera por su cuenta si el video es
 * vertical podría contradecir al diseño entero, que ya decide con ese dato.
 *
 * **Nada de esto llega a Claude.** El cuadro de un comentario lo saca ffmpeg
 * del archivo (`engine/frames.js`), el dibujo lo pinta `dibujo.pintarEn` desde
 * los trazos y la miniatura sale del `<video>`: ninguno lee la pantalla, y el
 * overlay solo existe en la pantalla.
 */

import { $, avisar, enCampoDeTexto, escapar } from './chrome.js';
import { estado } from './estado.js';
import * as iconos from './iconos.js';

/** El cuadro de referencia de un vertical, para pasar porcentajes a unidades del SVG. */
const ANCHO = 1080;
const ALTO = 1920;

/**
 * Las redes, en el orden del selector. La primera es la de fábrica.
 *
 * - `libre`: lo que la red garantiza que no tapa, como margen en porcentaje
 *   del lado correspondiente.
 * - `columna`: la columna de acciones, que en Reels y TikTok es más ancha que
 *   el margen derecho pero no llega hasta arriba. Se mide desde la esquina de
 *   abajo a la derecha. `null` si el margen derecho ya la cubre entera.
 * - `relleno`: si los íconos van llenos, como en TikTok y Shorts, o de línea,
 *   como en Reels.
 * - `barra`, `acciones` y `pie`: dónde va cada pieza, en porcentajes del cuadro
 *   (los `y` son el centro del renglón o del ícono), y qué dice. Los textos son
 *   de ejemplo pero del largo de los de verdad: un contador de «12,4 mil» o una
 *   descripción cortada en «… más» tapan lo que tapan por cuánto miden.
 * - `imagen`, en vez de las tres de arriba: una plantilla que ya existe como
 *   PNG transparente del cuadro entero, servida desde `src/`.
 */
export const PLATAFORMAS = {
    instagram: {
        nombre: 'Instagram Reels',
        rotulo: 'Reels',
        // Meta, «About text overlays and the safe zone for ads in Stories and
        // Reels» (facebook.com/business/help/980593475366490), el diagrama de
        // 2026: 14 % arriba, 35 % abajo, 6 % a cada costado, y la columna de
        // acciones como un recorte de 21 % de ancho por 40 % de alto abajo a la
        // derecha. Es la guía de los anuncios, la única que Meta publica con
        // números; la de un reel orgánico tapa algo menos abajo, sin la
        // etiqueta ni el botón del anuncio.
        libre: { arriba: 14, abajo: 35, izquierda: 6, derecha: 6 },
        columna: { ancho: 21, alto: 40 },
        relleno: false,
        barra: {
            y: 6,
            textos: [{ texto: 'Reels', x: 4.4, ancla: 'start', clase: 'es-titulo', desplegable: true }],
            iconos: [{ icono: 'camara', x: 92.8 }]
        },
        acciones: {
            x: 92.6,
            iconos: [
                { icono: 'corazon', y: 59.5, cuenta: '12,4 mil' },
                { icono: 'globo', y: 66.8, cuenta: '238' },
                { icono: 'repost', y: 74.1, cuenta: '56' },
                { icono: 'avion', y: 81.4, cuenta: '1.024' },
                { icono: 'puntos', y: 87.6 },
                { icono: 'tapa', y: 93.4 }
            ]
        },
        pie: {
            x: 4,
            renglones: [
                { tipo: 'usuario', y: 84.4, avatar: true, nombre: 'tu_cuenta', boton: { texto: 'Seguir', estilo: 'borde' } },
                { tipo: 'texto', y: 89, texto: 'La descripción de tu reel…', mas: 'más' },
                { tipo: 'audio', y: 93.4, texto: 'tu_cuenta · Audio original' }
            ]
        }
    },
    tiktok: {
        nombre: 'TikTok',
        rotulo: 'TikTok',
        // TikTok no publica números: da plantillas para bajar (ads.tiktok.com,
        // «TikTok Auction In-Feed Ads», sección Safe Zone). La de In-Feed es un
        // cuadro de 720×1280 con la zona libre de x 80 a 640 entre y 160 y 560,
        // y de x 80 a 520 entre y 560 y 840: 12,5 % arriba, 34,4 % abajo,
        // 11,1 % a los costados, y la columna de 27,8 % de ancho desde el
        // 43,75 % del alto. Es la más angosta de las tres por la derecha, y se
        // corre con lo largo de la descripción.
        libre: { arriba: 12.5, abajo: 34.4, izquierda: 11.1, derecha: 11.1 },
        columna: { ancho: 27.8, alto: 56.25 },
        relleno: true,
        barra: {
            y: 6,
            textos: [
                { texto: 'Explorar', x: 26, ancla: 'middle', clase: 'es-pestana' },
                { texto: 'Siguiendo', x: 47, ancla: 'middle', clase: 'es-pestana' },
                { texto: 'Para ti', x: 68, ancla: 'middle', clase: 'es-pestana es-activa', subrayado: true }
            ],
            iconos: [{ icono: 'lupa', x: 93 }]
        },
        acciones: {
            x: 91.6,
            iconos: [
                { icono: 'avatar', y: 49.5 },
                { icono: 'corazon', y: 57.6, cuenta: '84,2 mil' },
                { icono: 'globo', y: 65.2, cuenta: '1.203' },
                { icono: 'marcador', y: 72.8, cuenta: '9.876' },
                { icono: 'flecha', y: 80.4, cuenta: '2.341' },
                { icono: 'vinilo', y: 88.6 }
            ]
        },
        pie: {
            x: 4,
            renglones: [
                { tipo: 'usuario', y: 83.6, nombre: 'tu_cuenta' },
                { tipo: 'texto', y: 87.2, texto: 'La descripción con #hashtags…', mas: 'más' },
                { tipo: 'audio', y: 91, texto: 'sonido original - tu_cuenta' }
            ]
        }
    },
    youtube: {
        nombre: 'YouTube Shorts',
        rotulo: 'Shorts',
        // Google Ads, «About video ad specs» (support.google.com/google-ads/
        // answer/13547298), la plantilla vertical de 1080×1920: 288 px
        // arriba, 672 abajo, 48 a la izquierda y 192 a la derecha, o sea 15 %,
        // 35 %, 4,4 % y 17,8 %. El margen derecho va de arriba abajo, así que
        // no hay recorte aparte para la columna.
        libre: { arriba: 15, abajo: 35, izquierda: 4.4, derecha: 17.8 },
        columna: null,
        relleno: true,
        barra: {
            y: 5.6,
            textos: [],
            iconos: [{ icono: 'lupa', x: 83 }, { icono: 'puntosV', x: 93 }]
        },
        acciones: {
            // Un poco más adentro que las otras: «No me gusta» es el rótulo
            // más largo de las tres columnas, y centrado más afuera se salía
            // del cuadro.
            x: 91,
            iconos: [
                { icono: 'pulgar', y: 49.5, cuenta: '12 mil' },
                { icono: 'pulgarAbajo', y: 57.3, cuenta: 'No me gusta' },
                { icono: 'globo', y: 65.1, cuenta: '345' },
                { icono: 'flecha', y: 72.9, cuenta: 'Compartir' },
                { icono: 'remix', y: 80.7, cuenta: 'Remix' },
                { icono: 'tapa', y: 89 }
            ]
        },
        pie: {
            x: 4,
            renglones: [
                { tipo: 'usuario', y: 83.4, avatar: true, nombre: '@tu_canal', boton: { texto: 'Suscribirme', estilo: 'lleno' } },
                { tipo: 'texto', y: 87.6, texto: 'El título de tu Short va acá' },
                { tipo: 'audio', y: 91.6, texto: 'Sonido original · tu_canal' }
            ]
        }
    },
    platzi: {
        nombre: 'Plantilla de Platzi',
        rotulo: 'Platzi',
        // La plantilla de márgenes 9:16 del equipo, el PNG transparente de
        // 1080×1920 con el que ya se editan los shorts. Junta lo peor de cada
        // red en un solo cuadro: arriba la barra de las historias de Instagram
        // con las pestañas de TikTok, a la derecha la columna de TikTok, y
        // abajo la descripción y el «Ver más». Va tal cual, como imagen, porque
        // es la referencia con la que se compara lo editado: redibujarla sería
        // tener dos versiones de la misma regla.
        //
        // Las zonas salen de sus propios píxeles opacos, no de una guía: la
        // interfaz de arriba termina en el 10,4 % del alto, la de abajo
        // empieza en el 76,1 %, la columna ocupa desde x 86,7 % y desde y
        // 43,1 %, y los textos se alinean a 7,1 % del borde, que se toma como
        // margen de los dos costados.
        libre: { arriba: 10.4, abajo: 23.9, izquierda: 7.1, derecha: 7.1 },
        columna: { ancho: 13.3, alto: 56.9 },
        imagen: 'img/margenes-platzi.png'
    }
};

/**
 * Los márgenes de un horizontal, en porcentaje de cada lado.
 *
 * Los de la norma de hoy, que son los de SMPTE ST 2046-1 y los mismos de la
 * EBU R 95 (versión 1.1, junio de 2017): acción al 3,5 % por lado, o sea el
 * 93 % del cuadro, y títulos al 5 %, el 90 %. Los de la televisión de tubo —90
 * y 80 %— protegían del overscan, que en una pantalla plana o en el
 * reproductor de un curso ya no existe: con ellos el título queda lejísimos
 * del borde sin que nadie lo vaya a cortar.
 */
export const TELEVISION = [
    { nombre: 'Acción', margen: 3.5 },
    { nombre: 'Títulos', margen: 5 }
];

/**
 * Los dibujos, en una caja de 24 como los de `iconos.js`. Formas propias:
 * un corazón, un globo, un avión de papel; ninguno copia el de una red.
 *
 * Cada uno sirve de línea y lleno: con `es-relleno` el CSS les pone relleno
 * blanco. Lo que solo tiene sentido en uno de los dos modos lo dice su clase:
 * `margenes-trazo` no se rellena nunca (una flecha curva rellena es una
 * mancha) y `margenes-hueco` solo aparece lleno (los puntos del globo de
 * TikTok, que de línea no van).
 */
const DIBUJOS = {
    corazon: '<path d="M12 20.3C5.4 15.6 2.6 12.3 2.6 8.6 2.6 5.8 4.8 3.7 7.5 3.7c1.9 0 3.5 1.1 4.5 2.6 1-1.5 2.6-2.6 4.5-2.6 2.7 0 4.9 2.1 4.9 4.9 0 3.7-2.8 7-9.4 11.7z"/>',
    globo: '<path d="M12 3.6c4.7 0 8.4 3.6 8.4 8.2S16.7 20 12 20c-1.4 0-2.7-.3-3.9-.9l-4.5 1.3 1.2-4.3c-.8-1.3-1.2-2.7-1.2-4.3 0-4.6 3.7-8.2 8.4-8.2z"/><circle class="margenes-hueco" cx="8.3" cy="11.8" r="1.2"/><circle class="margenes-hueco" cx="12" cy="11.8" r="1.2"/><circle class="margenes-hueco" cx="15.7" cy="11.8" r="1.2"/>',
    avion: '<path d="M21 3.5 3 10.4l7.1 3.1 3.3 7.5z"/><path class="margenes-trazo" d="M21 3.5 10.1 13.5"/>',
    repost: '<g class="margenes-trazo"><path d="M16.5 3 20 6.5 16.5 10"/><path d="M4 11.5v-2a3 3 0 0 1 3-3h13"/><path d="M7.5 21 4 17.5 7.5 14"/><path d="M20 12.5v2a3 3 0 0 1-3 3H4"/></g>',
    flecha: '<path d="M13.5 4.5 21 11.5l-7.5 7v-4.2c-5 0-8.3 1.6-10.5 5 .6-5.5 3.9-9.5 10.5-10.3z"/>',
    marcador: '<path d="M6.5 3.5h11v17L12 16.6l-5.5 3.9z"/>',
    puntos: '<circle class="margenes-lleno" cx="5" cy="12" r="1.8"/><circle class="margenes-lleno" cx="12" cy="12" r="1.8"/><circle class="margenes-lleno" cx="19" cy="12" r="1.8"/>',
    puntosV: '<circle class="margenes-lleno" cx="12" cy="5" r="1.8"/><circle class="margenes-lleno" cx="12" cy="12" r="1.8"/><circle class="margenes-lleno" cx="12" cy="19" r="1.8"/>',
    // La tapa del audio: un cuadrado con una nota. Con un círculo adentro en
    // vez de la nota era el logo de Instagram.
    tapa: '<rect class="margenes-tapa" x="3" y="3" width="18" height="18" rx="4"/><g class="margenes-trazo"><path d="M11 15.5V8.5l4.5-1v5.5"/></g><circle class="margenes-lleno" cx="9.6" cy="15.5" r="1.6"/><circle class="margenes-lleno" cx="14.1" cy="13" r="1.6"/>',
    vinilo: '<circle class="margenes-vinilo" cx="12" cy="12" r="10"/><circle class="margenes-cara" cx="12" cy="12" r="5"/>',
    avatar: '<circle class="margenes-cara" cx="12" cy="10.8" r="9.6"/><circle class="margenes-insignia" cx="12" cy="20.6" r="3"/><path class="margenes-mas" d="M12 19.1v3M10.5 20.6h3"/>',
    pulgar: '<path d="M7.5 10.5v10H4v-10z"/><path d="M7.5 10.5 11.2 3.6c1.4 0 2.4 1.1 2.1 2.5l-.7 3.6h5.7c1.3 0 2.2 1.2 1.9 2.5l-1.5 6.5c-.2 1-1.1 1.7-2.1 1.7H7.5"/>',
    pulgarAbajo: '<g transform="matrix(1 0 0 -1 0 24)"><path d="M7.5 10.5v10H4v-10z"/><path d="M7.5 10.5 11.2 3.6c1.4 0 2.4 1.1 2.1 2.5l-.7 3.6h5.7c1.3 0 2.2 1.2 1.9 2.5l-1.5 6.5c-.2 1-1.1 1.7-2.1 1.7H7.5"/></g>',
    remix: '<g class="margenes-trazo"><path d="M18.6 12.5a6.6 6.6 0 1 1-2-5.3"/><path d="M17.4 3.6v4h-4"/></g>',
    camara: '<g class="margenes-trazo"><rect x="3" y="6.5" width="18" height="13" rx="3"/><circle cx="12" cy="13" r="3.6"/><path d="M8.6 6.5 10 4.2h4l1.4 2.3"/></g>',
    lupa: '<g class="margenes-trazo"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.4 15.4 5.1 5.1"/></g>',
    nota: '<g class="margenes-trazo"><path d="M9 17.5V5.8l10-2.3v11.8"/></g><circle class="margenes-lleno" cx="6.6" cy="17.5" r="2.4"/><circle class="margenes-lleno" cx="16.6" cy="15.3" r="2.4"/>'
};

export const NOMBRES_DIBUJOS = Object.keys(DIBUJOS);

/**
 * Los tamaños, en unidades del cuadro de 1080 de ancho: un punto de un iPhone
 * de 390 son unas 2,8. Un ícono de la columna mide 28 puntos y un renglón de
 * la descripción 14, como en las apps.
 */
const TAMANO = { icono: 78, barra: 66, avatar: 120, vinilo: 90, tapa: 66, puntos: 66, nota: 40 };
const LETRA = { titulo: 62, pestana: 46, nombre: 40, texto: 38, audio: 34, cuenta: 31, boton: 34 };

const ux = porcentaje => Math.round(porcentaje * ANCHO / 10) / 10;
const uy = porcentaje => Math.round(porcentaje * ALTO / 10) / 10;

/** Cuánto ocupa un texto, sin medirlo: el SVG se arma como cadena, sin DOM. */
const largo = (texto, letra, fuerte = false) => Math.round(String(texto).length * letra * (fuerte ? 0.58 : 0.53));

function icono(nombre, x, y, tamano) {
    const k = tamano / 24;
    return `<g class="margenes-icono" transform="translate(${x - tamano / 2} ${y - tamano / 2}) scale(${k})">${DIBUJOS[nombre]}</g>`;
}

function texto(x, y, contenido, clase, ancla = 'start') {
    return `<text class="margenes-texto ${clase}" x="${x}" y="${y}" text-anchor="${ancla}" dominant-baseline="central">${contenido}</text>`;
}

/**
 * La zona que la red garantiza, como un camino cerrado. Con columna, el
 * rectángulo pierde la esquina de abajo a la derecha: es lo que Meta dibuja,
 * y lo que deja usar el costado derecho por encima de los botones.
 */
export function zonaLibre({ libre, columna }) {
    const x0 = ux(libre.izquierda);
    const x1 = ANCHO - ux(libre.derecha);
    const y0 = uy(libre.arriba);
    const y1 = ALTO - uy(libre.abajo);
    const puntos = [[x0, y0], [x1, y0]];
    if (columna && columna.alto > libre.abajo && columna.ancho > libre.derecha) {
        const yc = Math.max(y0, ALTO - uy(columna.alto));
        const xc = ANCHO - ux(columna.ancho);
        puntos.push([x1, yc], [xc, yc], [xc, y1]);
    } else {
        puntos.push([x1, y1]);
    }
    puntos.push([x0, y1]);
    return `M${puntos.map(p => p.join(' ')).join('L')}Z`;
}

function pintarBarra({ y, textos, iconos: deLaBarra }) {
    const cy = uy(y);
    const partes = textos.map(t => {
        const x = ux(t.x);
        const letra = t.clase.includes('es-titulo') ? LETRA.titulo : LETRA.pestana;
        let s = texto(x, cy, escapar(t.texto), t.clase, t.ancla);
        if (t.subrayado) s += `<rect class="margenes-lleno" x="${x - 40}" y="${cy + 40}" width="80" height="7" rx="3.5"/>`;
        if (t.desplegable) {
            const fin = x + largo(t.texto, letra, true) + 18;
            s += `<path class="margenes-linea" d="M${fin} ${cy - 6}l11 11 11-11"/>`;
        }
        return s;
    });
    for (const i of deLaBarra) partes.push(icono(i.icono, ux(i.x), cy, TAMANO.barra));
    return partes.join('');
}

function pintarAcciones({ x, iconos: deLaColumna }) {
    const cx = ux(x);
    return deLaColumna.map(i => {
        const cy = uy(i.y);
        const tamano = TAMANO[i.icono] || TAMANO.icono;
        const cuenta = i.cuenta ? texto(cx, cy + tamano / 2 + 26, escapar(i.cuenta), 'es-cuenta', 'middle') : '';
        return icono(i.icono, cx, cy, tamano) + cuenta;
    }).join('');
}

function pintarPie({ x, renglones }) {
    const x0 = ux(x);
    return renglones.map(r => {
        const cy = uy(r.y);
        if (r.tipo === 'texto') {
            const mas = r.mas ? ` <tspan class="es-tenue">${escapar(r.mas)}</tspan>` : '';
            return texto(x0, cy, escapar(r.texto) + mas, 'es-descripcion');
        }
        if (r.tipo === 'audio') {
            return icono('nota', x0 + 18, cy, TAMANO.nota) + texto(x0 + 50, cy, escapar(r.texto), 'es-audio');
        }
        let desde = x0;
        let s = '';
        if (r.avatar) {
            s += `<circle class="margenes-cara" cx="${x0 + 40}" cy="${cy}" r="40"/>`;
            desde += 98;
        }
        s += texto(desde, cy, escapar(r.nombre), 'es-nombre');
        if (r.boton) {
            const bx = desde + largo(r.nombre, LETRA.nombre, true) + 28;
            const ancho = largo(r.boton.texto, LETRA.boton, true) + 52;
            s += `<rect class="margenes-boton es-${r.boton.estilo}" x="${bx}" y="${cy - 31}" width="${ancho}" height="62" rx="16"/>`;
            s += texto(bx + ancho / 2, cy, escapar(r.boton.texto), `es-boton es-${r.boton.estilo}`, 'middle');
        }
        return s;
    }).join('');
}

/**
 * La cruz del centro del cuadro, con un hueco en el medio para no tapar el
 * píxel que marca. Las líneas no escalan (`non-scaling-stroke`), así que se
 * ve igual de fina en el iPhone y con zoom.
 */
const CENTRO = `<path class="margenes-centro" d="M${ANCHO / 2 - 56} ${ALTO / 2}h40m32 0h40M${ANCHO / 2} ${ALTO / 2 - 56}v40m0 32v40"/>`
    + `<circle class="margenes-centro-punto" cx="${ANCHO / 2}" cy="${ALTO / 2}" r="4"/>`;

/**
 * Los degradados que las apps ponen detrás de la barra y del pie, para que el
 * texto blanco se lea sobre un video claro. Son parte de lo que tapa: un
 * título claro en el tercio de abajo queda más oscuro de lo que se lo editó.
 * Con ids fijos porque hay un solo overlay de red en la página a la vez.
 */
const DEGRADES = '<defs>'
    + '<linearGradient id="margenes-sombra-arriba" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".42"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>'
    + '<linearGradient id="margenes-sombra-abajo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".58"/></linearGradient>'
    + '</defs>';

/**
 * El overlay de una red, como un `<svg>` del tamaño del cuadro.
 *
 * Estirado con `preserveAspectRatio="none"` y no encajado: las zonas son
 * porcentajes del cuadro y tienen que caer en el mismo porcentaje aunque el
 * vertical no sea exactamente 9:16. En un 9:16 no se deforma nada.
 *
 * No pasa por `iconos.svg`, que es la caja de 24 de los botones: esto es un
 * dibujo del tamaño del cuadro, con los íconos adentro a escala de un teléfono.
 *
 * Una red con `imagen` es una plantilla que ya existe como PNG del cuadro
 * entero: va ella sola, sin degradados que no tiene, con la línea de su zona y
 * el centro encima como en las demás.
 */
export function dibujarRed(plataforma) {
    if (plataforma.imagen) {
        return `<svg class="margenes-svg" viewBox="0 0 ${ANCHO} ${ALTO}" preserveAspectRatio="none" aria-hidden="true">`
            + `<image href="${plataforma.imagen}" x="0" y="0" width="${ANCHO}" height="${ALTO}" preserveAspectRatio="none"/>`
            + `<path class="margenes-borde" d="${zonaLibre(plataforma)}"/>`
            + CENTRO
            + '</svg>';
    }
    const arriba = uy(15);
    const abajo = uy(58);
    return `<svg class="margenes-svg" viewBox="0 0 ${ANCHO} ${ALTO}" preserveAspectRatio="none" aria-hidden="true">`
        + DEGRADES
        + `<rect x="0" y="0" width="${ANCHO}" height="${arriba}" fill="url(#margenes-sombra-arriba)"/>`
        + `<rect x="0" y="${abajo}" width="${ANCHO}" height="${ALTO - abajo}" fill="url(#margenes-sombra-abajo)"/>`
        + `<path class="margenes-borde" d="${zonaLibre(plataforma)}"/>`
        + CENTRO
        + `<g class="margenes-ui${plataforma.relleno ? ' es-relleno' : ''}">${pintarBarra(plataforma.barra)}${pintarAcciones(plataforma.acciones)}${pintarPie(plataforma.pie)}</g>`
        + '</svg>';
}

/**
 * El overlay de un horizontal: acción y títulos, la cruz del centro y los
 * tercios. Las líneas no escalan con el cuadro (`non-scaling-stroke` en el
 * CSS), así que siguen finas a cualquier tamaño y con zoom. Los rótulos van
 * aparte (`rotular`), porque un texto adentro de un SVG estirado se deforma.
 */
export function dibujarTele() {
    const rects = TELEVISION.map((z, i) => {
        const lado = 100 - 2 * z.margen;
        return `<rect class="margenes-zona es-${i ? 'titulos' : 'accion'}" x="${z.margen}" y="${z.margen}" width="${lado}" height="${lado}"/>`;
    }).join('');
    const t1 = 100 / 3;
    const t2 = 200 / 3;
    const tercios = `<path class="margenes-tercio" d="M${t1} 0V100M${t2} 0V100M0 ${t1}H100M0 ${t2}H100"/>`;
    // La cruz mide lo mismo de ancho que de alto en un 16:9: el palo vertical
    // es más largo en porcentaje porque el cuadro es más bajo que ancho. Con
    // el mismo hueco en el medio que la del vertical.
    const cruz = '<path class="margenes-centro" d="M47.9 50H49.4M50.6 50H52.1M50 46.3V48.9M50 51.1V53.7"/>';
    return `<svg class="margenes-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${tercios}${rects}${cruz}</svg>`;
}

/**
 * «Títulos 90 %» arriba a la derecha y «Acción 93 %» abajo a la derecha: los
 * dos bordes quedan a un 1,5 % uno del otro, y en la misma esquina los rótulos
 * se encimarían. A la derecha porque a la izquierda es donde suelen ir el
 * título y el zócalo del video, que taparían el rótulo o quedarían tapados.
 *
 * Con nodos y `style.right` y no con un `style="…"` en el HTML: la política de
 * la ventana (`style-src 'self'`) no deja pasar estilos escritos en el
 * marcado, y el rótulo quedaría amontonado en la esquina del cuadro.
 */
function rotular(caja) {
    TELEVISION.forEach((z, i) => {
        const rotulo = document.createElement('span');
        rotulo.className = `margenes-rotulo es-${i ? 'titulos' : 'accion'}`;
        rotulo.textContent = `${z.nombre} ${Math.round(100 - 2 * z.margen)} %`;
        rotulo.style.right = `${z.margen}%`;
        rotulo.style[i ? 'top' : 'bottom'] = `${z.margen}%`;
        caja.append(rotulo);
    });
}

// ─── Estado ───────────────────────────────────────────────────

let prendido = false;
let plataforma = Object.keys(PLATAFORMAS)[0];

function aplicar() {
    document.body.toggleAttribute('data-margenes', prendido);
    document.body.dataset.plataforma = plataforma;
    $('#btn-margenes').setAttribute('aria-pressed', String(prendido));
    $('#plataforma-elegir').value = plataforma;
    $('#plataforma-rotulo').textContent = PLATAFORMAS[plataforma].rotulo;
    $('#margenes-red').innerHTML = dibujarRed(PLATAFORMAS[plataforma]);
}

/**
 * Prende o apaga, y lo recuerda.
 *
 * El aviso solo cuando viene de la tecla: con el botón, el botón mismo dice
 * cómo quedó; con `G` los ojos están en el video, y si no hay video a la
 * vista no cambia nada en pantalla que confirme la tecla.
 */
async function alternar(aviso = false) {
    prendido = !prendido;
    aplicar();
    if (aviso) avisar(prendido ? `Márgenes seguros · ${PLATAFORMAS[plataforma].rotulo} en los verticales` : 'Sin márgenes seguros');
    estado.ajustes = await window.rv.ajustesParchear({ visor: { margenes: prendido } });
}

async function elegir(clave) {
    if (!PLATAFORMAS[clave]) return;
    plataforma = clave;
    aplicar();
    estado.ajustes = await window.rv.ajustesParchear({ visor: { plataforma } });
}

/**
 * `G`, de guías. Es una letra suelta, así que no corre mientras se escribe;
 * con Shift tampoco, para dejar `⇧G` libre y no repetir el caso de `⇧L` que
 * cuenta `atajos.js`. Está anotada en su tabla de ocupadas.
 */
export function teclas(evento) {
    if (evento.code !== 'KeyG' || evento.metaKey || evento.ctrlKey || evento.altKey || evento.shiftKey) return false;
    if (enCampoDeTexto(evento) || $('#vista-revision').hidden) return false;
    alternar(true);
    return true;
}

export function wire() {
    const visor = (estado.ajustes && estado.ajustes.visor) || {};
    prendido = visor.margenes === true;
    if (PLATAFORMAS[visor.plataforma]) plataforma = visor.plataforma;

    $('#btn-margenes').innerHTML = iconos.margenes;
    $('#margenes').innerHTML = `<div class="margenes-tele" id="margenes-tele">${dibujarTele()}</div><div class="margenes-red" id="margenes-red"></div>`;
    rotular($('#margenes-tele'));
    const selector = $('#plataforma-elegir');
    selector.innerHTML = Object.entries(PLATAFORMAS)
        .map(([clave, p]) => `<option value="${clave}">${p.nombre}</option>`)
        .join('');
    aplicar();

    $('#btn-margenes').addEventListener('click', () => alternar());
    selector.addEventListener('change', () => {
        // Sin el foco, como el de la calidad: un selector que se lo queda se
        // queda también con la próxima flecha, y las flechas son el cuadro a
        // cuadro.
        selector.blur();
        elegir(selector.value);
    });
}
