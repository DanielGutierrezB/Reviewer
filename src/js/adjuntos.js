'use strict';
/**
 * adjuntos.js — Colgarle archivos a un comentario: pegarlos, soltarlos o
 * elegirlos, y decir para qué sirve cada uno.
 *
 * El pedido era poder mandarle a Claude «una imagen de referencia» o «el logo
 * que va en el video», y que no se confundan. Acá adentro está la parte de la
 * ventana; la decisión de diseño entera —por qué esto no son las referencias
 * del curso— está en `engine/adjuntos.js`.
 *
 * **Lo que se está redactando vive en memoria.** La regla del proyecto es que
 * nada se crea en el disco hasta que hay un comentario de verdad, así que un
 * archivo soltado en el redactor no se copia a ningún lado: queda en `borrador`
 * con su ruta de origen (o con sus bytes, si vino del portapapeles) y recién
 * cuando se aprieta Comentar viaja al motor. Cancelar el redactor no tiene que
 * dejar una carpeta `adjuntos/` al lado de un render sin comentarios.
 *
 * **La miniatura se saca del archivo donde está.** Para un archivo del disco se
 * pide una url del protocolo propio (`adjuntoOjear`); para una imagen pegada,
 * que no tiene ruta, se arma un `data:`. Un `blob:` sería lo natural y no se
 * puede: la CSP de la ventana deja pasar `self`, `data:` y `reviewer:` y nada
 * más, y un `blob:` saldría como imagen rota sin decir por qué.
 *
 * **En el redactor todo lo que va adjunto es una ficha**, arriba del campo de
 * texto: el cuadro, el dibujo, los archivos que el comentario ya tenía y los
 * que se acaban de soltar. Se ven igual —miniatura con su número, nombre, ✕—
 * porque para el que escribe son lo mismo: cosas que viajan con el comentario
 * y que puede nombrar con `@`. Los archivos llevan además su uso, para mirar o
 * para usar tal cual, en un botón que se toca para cambiarlo.
 */

import { $, avisar, escapar } from './chrome.js';
import * as iconos from './iconos.js';
import { abreviar } from './menciones-campo.js';

/**
 * Lo más pesado que puede cruzar el puente como bytes. **Son los mismos 64 MB
 * que `engine/adjuntos.js`, y si cambia uno cambian los dos.**
 *
 * Está escrito dos veces porque la ventana no tiene `require` y no hay canal
 * que lo traiga; hay un test que compara los dos archivos
 * (`tests/adjuntos.test.js`), por la misma razón por la que `formato.js` tiene
 * uno contra `engine/tiempo.js`.
 *
 * El motor lo vuelve a mirar y eso no sobra: el de allá es el que sostiene la
 * regla —escribe en la carpeta del editor y no puede confiar en que la ventana
 * haya chequeado—, y el de acá existe para no hacer el trabajo caro. Ver la
 * decisión completa en la cabecera de `TOPE_BYTES` en el motor.
 */
const TOPE_BYTES = 64 * 1024 * 1024;

/**
 * Cuánto pesa, para el cartel que dice que no entró.
 *
 * No es el `pesa` de `formato.js`, que redondea al MB más cercano: con ese, un
 * archivo de 64 MB y un byte se anuncia como «pesa 64 MB y no pueden pasar más
 * de 64 MB», un mensaje que se contradice solo. Acá se redondea para arriba
 * para que el número siempre caiga del lado correcto del tope. Es la misma
 * función que `enMB` en el motor y por el mismo motivo; están las dos porque la
 * ventana no tiene `require`, igual que las dos copias de `tiempo.js`.
 */
function enMB(bytes) {
    const mb = Math.ceil((Number(bytes || 0) / 1024 / 1024) * 10) / 10;
    return `${mb.toFixed(1).replace(/\.0$/, '')} MB`;
}

/**
 * La tabla de usos, tal como la escribió el motor.
 *
 * Se pide una vez y se guarda. No se escriben acá los dos rótulos a mano: son
 * los mismos que el motor va a poner en el `feedback.md`, y dos copias del
 * texto que distingue «mirá esto» de «usá esto» es cómo se consigue que el
 * editor elija una cosa y Claude lea otra.
 */
let USOS = null;

export async function cargarUsos() {
    if (!USOS) USOS = await window.rv.adjuntosUsos();
    return USOS;
}

export function usos() {
    return USOS || {};
}

function usoDe(id) {
    return usos()[id] || usos().referencia || { rotulo: id, ayuda: '' };
}

/** El uso con el que entra un adjunto nuevo. Lo decide el motor; ver su cabecera. */
function porDefecto() {
    return usos().referencia ? 'referencia' : Object.keys(usos())[0];
}

/**
 * «para mirar», «para usar»: lo que entra en una ficha.
 *
 * Sale del mismo rótulo que escribe el motor —la mitad de después de la raya—
 * y no de una tabla aparte, por la misma razón por la que los rótulos viajan
 * por el puente: dos textos para la misma elección terminan diciendo cosas
 * distintas.
 */
function usoCorto(u) {
    return String(u.rotulo || u.id).split('—').pop().trim();
}

/**
 * Quién escucha las fichas. Lo pone `redactor.js`, que es el dueño del campo
 * de texto: nombrar un archivo y sacarlo tocan el texto, y eso no es de acá.
 */
export const al = { nombrar: () => {}, quitado: () => {}, quitarCaptura: () => {} };

// ─── Lo que se está redactando ────────────────────────────────────────

/**
 * Los adjuntos del comentario que se está escribiendo.
 *
 * Fuera del módulo del redactor porque los recibe de tres lados (⌘V, soltar,
 * el botón) y los lee uno solo al guardar.
 */
const borrador = [];

export function hayEnBorrador() {
    return borrador.length;
}

export function vaciarBorrador() {
    borrador.length = 0;
    captura.cuadro = null;
    captura.dibujo = null;
}

/**
 * El cuadro y el dibujo del comentario que se está escribiendo: si van, con
 * qué miniatura y qué pie. Lo pone `redactor.js`, que es el que sabe si hay
 * trazos y qué cuadro se ve; acá se usa para numerar y para pintar sus fichas.
 */
const captura = { cuadro: null, dibujo: null };

export function ponerCaptura({ cuadro, dibujo }) {
    captura.cuadro = cuadro || null;
    captura.dibujo = dibujo || null;
}

/** El token con el que se nombra un adjunto del borrador adentro del texto. */
export function tokenDe(nombre) {
    return `@[adjunto/${nombre}]`;
}

/** Lo que hay que mandarle al motor. Sin la miniatura, que era solo para mirar. */
export function recogerBorrador() {
    return borrador.map(a => ({ nombre: a.nombre, uso: a.uso, origen: a.origen, bytes: a.bytes }));
}

/**
 * Los archivos que ya tenía el comentario guardado que se está editando.
 *
 * Quitarlos o cambiarles el uso no va al disco en el acto: se anota acá y se
 * aplica al guardar, junto con el texto. Es lo que hace que «Cancelar» deje el
 * comentario como estaba, y que la edición entera sea UN paso de ⌘Z.
 */
let guardados = [];

export function ponerGuardados(comentario) {
    guardados = comentario
        ? (comentario.adjuntos || []).map(a => ({ ...a, usoAntes: a.uso, quitado: false }))
        : [];
}

/** Qué cambió de los guardados, para que `guardar.js` lo mande al motor. */
export function cambiosGuardados() {
    return {
        quitar: guardados.filter(a => a.quitado).map(a => a.archivo),
        usos: guardados.filter(a => !a.quitado && a.uso !== a.usoAntes).map(a => ({ archivo: a.archivo, uso: a.uso }))
    };
}

const guardadosVivos = () => guardados.filter(a => !a.quitado);

/**
 * Los nombres que el cuadro y el dibujo ya tienen tomados en `@[adjunto/…]`.
 * Los mismos dos que `NOMBRES_RESERVADOS` en el motor.
 */
const RESERVADOS = ['cuadro', 'dibujo'];

/**
 * Las capturas y grabaciones de pantalla de macOS, que llegan con la fecha y
 * la hora en el nombre.
 */
const DEL_SISTEMA = /^(captura de pantalla|screenshot|screen shot|grabación de pantalla|screen recording)\b/i;

/**
 * El nombre con el que un archivo se va a nombrar en el texto, si el suyo es
 * puro ruido.
 *
 * Al soltarlo, su referencia se escribe en el campo —`@[adjunto/nombre]`— y
 * ese texto lo lee el editor en una columna de 300 px. «Captura de pantalla
 * 2026-12-10 a la(s) 14.23.01.png» son cuarenta y siete letras para decir
 * «captura», y la fecha no le dice nada a Claude. Solo se acortan esas: el
 * nombre de un archivo que alguien eligió —`logo-blanco.svg`— es información,
 * y se queda como está.
 */
export function nombreCorto(nombre) {
    const base = String(nombre || 'adjunto');
    const m = DEL_SISTEMA.exec(base);
    if (!m) return base;
    const punto = base.lastIndexOf('.');
    const ext = punto > 0 ? base.slice(punto).toLowerCase() : '';
    return `${/grabación|recording/i.test(m[1]) ? 'grabacion' : 'captura'}${ext}`;
}

/**
 * Un nombre que no choque con los que ya tiene el comentario: `captura.png`,
 * `captura (2).png`, como el Finder al duplicar.
 *
 * Se desempata ACÁ, al soltar, y no recién en el motor al guardar: la
 * referencia se escribe en el texto en el momento, y si el motor renombrara
 * después el segundo `captura.png`, las dos menciones del texto apuntarían al
 * primero. El motor vuelve a pasar todo por su `nombreUnico`, y con los
 * nombres ya distintos los deja como llegaron.
 */
export function nombreLibre(tomados, deseado) {
    const usados = new Set(tomados || []);
    if (!usados.has(deseado)) return deseado;
    const punto = deseado.lastIndexOf('.');
    const cuerpo = punto > 0 ? deseado.slice(0, punto) : deseado;
    const ext = punto > 0 ? deseado.slice(punto) : '';
    for (let i = 2; ; i++) {
        const prueba = `${cuerpo} (${i})${ext}`;
        if (!usados.has(prueba)) return prueba;
    }
}

/**
 * Suma archivos al borrador y repinta.
 *
 * Devuelve los que entraron, con el nombre que les quedó, que es lo que el que
 * llama necesita para escribir su referencia en el texto. Un ⌘V sobre un
 * portapapeles con texto devuelve una lista vacía y no tiene que hacer nada.
 */
export function sumarAlBorrador(entradas) {
    // Los quitados de un comentario guardado también cuentan: todavía están
    // en el disco hasta que se guarde, y el motor los ve.
    const tomados = [...RESERVADOS, ...guardados.map(a => a.nombre), ...borrador.map(a => a.nombre)];
    const puestos = [];
    for (const entrada of entradas) {
        const nombre = nombreLibre(tomados, nombreCorto(entrada.nombre));
        tomados.push(nombre);
        const puesto = { ...entrada, nombre, uso: entrada.uso || porDefecto() };
        borrador.push(puesto);
        puestos.push(puesto);
    }
    pintarBorrador();
    return puestos;
}

// ─── Qué llegó: del portapapeles, de un arrastre o del diálogo ────────

/**
 * El nombre de una imagen pegada, que viene sin ninguno.
 *
 * `imagen.png` a secas, sin la fecha que llevaba: el nombre en el disco ya lo
 * hace único el motor —con el id del comentario adelante y su desempate—, y
 * este es el que se lee en el texto del comentario. Dos pegadas seguidas
 * quedan `imagen.png` e `imagen (2).png` (ver `nombreLibre`).
 */
function nombrePegado(tipo) {
    const ext = (String(tipo || '').split('/')[1] || 'png').replace(/[^a-z0-9]/g, '').slice(0, 5);
    return `imagen.${ext}`;
}

/**
 * Un `File` o `Blob` → bytes y una miniatura, los dos de la misma lectura.
 *
 * **El tamaño se mira antes del `arrayBuffer()`, que es el punto.** `blob.size`
 * está disponible sin leer nada; después ya se pagó todo —el archivo entero en
 * memoria, el base64 de 1,33× para la miniatura, el viaje por el puente— y lo
 * único que falta es el error. Con una imagen de 300 MB arrastrada desde Safari
 * eso son varios segundos de ventana congelada para no adjuntar nada.
 *
 * Lo que no entra vuelve con un `falla` y no como adjunto: `admitidos` lo saca
 * de la lista y lo dice. Tirar acá se llevaría puestos a los otros cuatro
 * archivos del mismo arrastre, que es la misma decisión que ya toma `escribir`
 * en el motor con lo que no se pudo copiar.
 */
async function deBlob(blob, nombre) {
    if (blob.size > TOPE_BYTES) {
        // Con el camino que sí funciona al lado del número: un archivo que está
        // en el disco se adjunta sin tope ninguno, y decir solo «no entra» deja
        // al editor creyendo que el archivo no se puede adjuntar nunca.
        const falla = `pesa ${enMB(blob.size)} y pegado o arrastrado desde otra app no pueden pasar más de `
            + `${enMB(TOPE_BYTES)}. Si está en el disco, arrastralo desde el Finder y va entero`;
        return { nombre, origen: null, bytes: null, vista: null, falla };
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const esImagen = /^image\//.test(blob.type || '');
    return {
        nombre,
        bytes,
        origen: null,
        // El `data:` se arma a mano desde los bytes que ya se leyeron, en vez
        // de con un segundo `FileReader`: leer dos veces un pegado de 8 MB se
        // nota en el tiempo que tarda en aparecer la miniatura, que es lo único
        // que el editor mira después de apretar ⌘V.
        vista: esImagen ? `data:${blob.type};base64,${base64(bytes)}` : null
    };
}

/** Bytes → base64 sin pasar por un string gigante de un solo golpe. */
function base64(bytes) {
    const TROZO = 0x8000;
    let texto = '';
    for (let i = 0; i < bytes.length; i += TROZO) {
        texto += String.fromCharCode.apply(null, bytes.subarray(i, i + TROZO));
    }
    return btoa(texto);
}

/**
 * Deja pasar lo que puede cruzar el puente, y dice lo que no.
 *
 * El aviso se da acá y no en quien llama porque los dos llamadores reparten las
 * entradas a sitios distintos —el borrador del redactor y el motor, por la
 * tarjeta de un comentario— y ninguno de los dos sabe que un archivo nunca
 * llegó a leerse. Quedarse callado sería lo peor de los dos mundos: la ventana
 * no se congela, pero soltar un archivo grande no hace absolutamente nada.
 *
 * Los rechazados van en UN solo cartel. `avisar` muestra de a uno y el último
 * tapa al anterior, así que un arrastre con tres archivos pesados diría nada
 * más que el nombre del tercero. Es la misma regla que ya sigue `guardar.js` al
 * juntar lo que falló al guardar un comentario.
 */
function admitidos(entradas) {
    const rechazados = entradas.filter(e => e.falla);
    if (rechazados.length) {
        avisar(rechazados.map(e => `«${e.nombre}» ${e.falla}.`).join(' '), 'mal');
    }
    return entradas.filter(e => !e.falla);
}

/**
 * Lo que trae un `paste`: las imágenes del portapapeles.
 *
 * Solo las imágenes. Un ⌘V con texto adentro del campo tiene que escribir el
 * texto como siempre —pegar una ruta copiada del Finder es algo que se hace— y
 * por eso el que llama solo corta el evento si de acá sale algo.
 */
export async function delPortapapeles(dataTransfer) {
    const salida = [];
    for (const item of [...(dataTransfer.items || [])]) {
        if (item.kind !== 'file') continue;
        const file = item.getAsFile();
        if (!file || !/^image\//.test(file.type || '')) continue;
        salida.push(await deBlob(file, file.name || nombrePegado(file.type)));
    }
    return admitidos(salida);
}

/**
 * Lo que trae un `drop`: archivos del Finder, o una imagen arrastrada de otra app.
 *
 * Para los del Finder alcanza con la ruta y se copian desde el motor, que es
 * mucho más barato que mandar un ProRes de 2 GB por el puente. Una imagen
 * arrastrada desde Safari o desde Vista Previa no tiene ruta —`rutaDe` devuelve
 * `null`— y entonces sí se mandan los bytes.
 *
 * El tope de 64 MB es solo de esa segunda rama, y por eso se filtra acá abajo y
 * no en el bucle: al que tiene ruta no se le mide nada porque no va a pasar por
 * el puente —lo copia `fs` del otro lado— y un ProRes de 4 GB es un adjunto
 * perfectamente válido.
 */
export async function delArrastre(dataTransfer) {
    const salida = [];
    for (const file of [...(dataTransfer.files || [])]) {
        const ruta = window.rv.rutaDe(file);
        if (ruta) {
            const { url } = await window.rv.adjuntoOjear(ruta);
            salida.push({ nombre: file.name || ruta.split('/').pop(), origen: ruta, bytes: null, vista: url });
        } else {
            salida.push(await deBlob(file, file.name || nombrePegado(file.type)));
        }
    }
    return admitidos(salida);
}

/** Lo que trae el botón: el diálogo del sistema ya devuelve ruta, nombre y vista. */
export async function delDialogo() {
    const elegidos = await window.rv.elegirAdjuntos();
    return elegidos.map(x => ({ nombre: x.nombre, origen: x.ruta, bytes: null, vista: x.url || null }));
}

// ─── Cómo se ve un adjunto ────────────────────────────────────────────

/** `pista final.wav` → `WAV`. Dice más que un clip: un clip ya se sabía. */
export function extensionDe(nombre) {
    const punto = String(nombre || '').lastIndexOf('.');
    return punto > 0 ? nombre.slice(punto + 1).toUpperCase().slice(0, 4) : 'ARCH';
}

/**
 * Un cuadrito de la tira numerada: la miniatura (o la extensión) con su número
 * encima y, al tocarlo, su mención en el texto.
 *
 * El número va en un badge sobre la esquina y no al lado, para que la tira no
 * crezca a lo ancho: en un panel de 376 px los cinco archivos de un comentario
 * tienen que seguir entrando en el mismo renglón.
 *
 * Es la misma función para la tarjeta guardada y para el redactor. Que se vean
 * iguales no es cosmético: el editor aprende una vez que el numerito de la
 * esquina es lo que puede escribir con `@`, y le sirve en los dos lados.
 *
 * El `title` dice las tres cosas que un número solo no puede: cuál es el
 * archivo, para qué sirve y que tocándolo se lo nombra. El «para qué sirve»
 * sale de `USOS[uso].corto`, el mismo lugar del que sale la frase que leerá
 * Claude.
 */
export function cuadrito(item) {
    const que = item.clave === 'cuadro' ? 'El cuadro'
        : item.clave === 'dibujo' ? 'El cuadro con el dibujo encima'
            : `«${item.nombre}»`;
    const paraQue = item.uso ? ` · ${(usos()[item.uso] || {}).corto || ''}` : '';
    const title = item.falta
        ? `${que} — no está en el disco, así que no tiene número`
        : `${item.numero}. ${que}${paraQue} · Tocalo para nombrarlo en el texto`;

    const vista = item.url || item.vista;
    const dentro = vista
        ? `<img src="${escapar(vista)}" alt="">`
        : `<span class="cuadrito-ext">${escapar(extensionDe(item.nombre))}</span>`;

    return `<button type="button" class="cuadrito${item.falta ? ' falta' : ''}"`
        + ` data-accion="nombrar" data-token="${escapar(item.token)}" title="${escapar(title)}">`
        + `${dentro}<span class="cuadrito-num">${escapar(item.falta ? '?' : String(item.numero))}</span>`
        + '</button>';
}

/**
 * Una ficha de lo que va adjunto, arriba del campo de texto.
 *
 * La miniatura es el mismo botón que el cuadrito de una tarjeta: lleva el
 * número del `@` en la esquina y tocarla nombra ese adjunto en el texto. Al
 * lado, el nombre, y debajo lo que ese adjunto necesita decir: el timecode del
 * cuadro, cuántos trazos tiene el dibujo, o —para un archivo— si es para mirar
 * o para usar tal cual. Ese último es un botón y no un desplegable porque son
 * dos opciones y en una ficha de 130 px un `<select>` no entra; tocarlo pasa
 * a la otra, y su `title` dice qué quiere decir cada una.
 *
 * El «para usar» va en color: es el error caro de esta pantalla —un logo de
 * referencia pegado adentro del video— y tiene que leerse distinto sin abrir
 * nada.
 */
function ficha(item) {
    const que = item.clave === 'cuadro' ? 'El cuadro'
        : item.clave === 'dibujo' ? 'El cuadro con el dibujo encima'
            : `«${item.nombre}»`;
    // Cortado al medio como la pastilla del texto, y no con los puntos del
    // final: en una ficha de media columna, `logo-pl…` no distingue al logo
    // final del borrador.
    const nombre = item.clave === 'cuadro' ? 'Cuadro' : item.clave === 'dibujo' ? 'Dibujo' : abreviar(item.nombre, 12);
    const dentro = item.vista
        ? `<img src="${escapar(item.vista)}" alt="">`
        : item.clave === 'cuadro' || item.clave === 'dibujo'
            ? iconos.camara
            : `<span class="ficha-ext">${escapar(extensionDe(item.nombre))}</span>`;

    let pie;
    if (item.uso) {
        const u = usoDe(item.uso);
        pie = `<button type="button" class="ficha-uso${u.id === 'insumo' ? ' es-insumo' : ''}"`
            + ` data-accion="adjunto-uso" title="${escapar(`${u.rotulo}: ${u.ayuda} Tocalo para cambiarlo.`)}">`
            + `${escapar(usoCorto(u))}</button>`;
    } else {
        pie = item.pie ? `<span class="ficha-pie">${escapar(item.pie)}</span>` : '';
    }

    return `<div class="ficha" data-donde="${item.donde}" data-id="${escapar(String(item.id))}"`
        + ` title="${escapar(item.ruta || item.nombre)}">`
        + `<button type="button" class="ficha-mini" data-accion="nombrar" data-token="${escapar(item.token)}"`
        + ` title="${escapar(`${item.numero}. ${que} · Tocalo para nombrarlo en el texto`)}">`
        + `${dentro}<span class="ficha-num">${item.numero}</span></button>`
        + `<span class="ficha-cuerpo"><span class="ficha-nombre">${escapar(nombre)}</span>${pie}</span>`
        + `<button type="button" class="ficha-quitar" data-accion="adjunto-quitar"`
        + ` title="Sacarlo" aria-label="Sacar ${escapar(nombre)}">✕</button>`
        + '</div>';
}

/**
 * La tira numerada del comentario que se está escribiendo.
 *
 * El motor tiene la función que cuenta (`engine/adjuntos.tira`) y es la que
 * manda en todos lados **menos acá**, porque acá todavía no hay nada en el
 * disco: la regla del proyecto es que no se escribe hasta que hay un
 * comentario, así que el borrador vive en memoria y el motor no puede verlo.
 *
 * La regla de conteo es la misma de allá —cuadro, dibujo y después los
 * adjuntos en el orden en que se colgaron, de 1 en adelante— y acá es más
 * simple porque nada puede faltar: todavía no se copió nada que se pueda
 * borrar por detrás. Si allá cambiara el orden, tiene que cambiar acá.
 *
 * Cada ítem dice además `donde` está y su `id` ahí —la ruta en el JSON para
 * uno guardado, la posición en memoria para uno nuevo—, que es lo que la ficha
 * necesita para sacarlo o cambiarle el uso.
 *
 * @param {{conCuadro:boolean, conDibujo:boolean, cuadroUrl?:string, dibujoUrl?:string}} que
 */
export function tiraBorrador(que) {
    const items = [];
    if (que.conCuadro) items.push({ donde: 'cuadro', id: 'cuadro', clave: 'cuadro', nombre: 'cuadro', tipo: 'imagen', uso: null, vista: que.cuadroUrl || null, pie: que.cuadroPie });
    if (que.conDibujo) items.push({ donde: 'dibujo', id: 'dibujo', clave: 'dibujo', nombre: 'dibujo', tipo: 'imagen', uso: null, vista: que.dibujoUrl || null, pie: que.dibujoPie });
    // Los que ya tenía, antes de los nuevos: es el orden en que los va a contar
    // el motor cuando estén todos en el disco.
    for (const a of guardadosVivos()) items.push({ donde: 'guardado', id: a.archivo, clave: a.nombre, nombre: a.nombre, tipo: a.tipo, uso: a.uso, vista: a.url, ruta: a.ruta });
    borrador.forEach((a, i) => items.push({ donde: 'borrador', id: i, clave: a.nombre, nombre: a.nombre, tipo: /^data:image\//.test(a.vista || '') || /\.(png|jpe?g|webp|gif)$/i.test(a.nombre) ? 'imagen' : 'documento', uso: a.uso, vista: a.vista, ruta: a.origen }));

    return items.map((item, i) => ({
        ...item,
        numero: i + 1,
        falta: false,
        token: tokenDe(item.clave),
        etiqueta: `@${i + 1}`
    }));
}

export function pintarBorrador() {
    const caja = $('#redactor-fichas');
    if (!caja) return;
    const tira = tiraBorrador(estadoDelBorrador());
    caja.innerHTML = tira.map(ficha).join('');
    caja.hidden = tira.length === 0;
}

/**
 * Qué va a llevar el comentario que se está escribiendo, para poder numerarlo.
 *
 * Es la única fuente: la usan las fichas y también el menú del `@` (desde
 * `redactor.candidatosDelBorrador`), así que el número de la esquina de una
 * ficha y el que ofrece el menú no pueden diferir.
 */
export function estadoDelBorrador() {
    return {
        conCuadro: Boolean(captura.cuadro),
        conDibujo: Boolean(captura.dibujo),
        cuadroUrl: captura.cuadro && captura.cuadro.url,
        cuadroPie: captura.cuadro && captura.cuadro.pie,
        dibujoUrl: captura.dibujo && captura.dibujo.url,
        dibujoPie: captura.dibujo && captura.dibujo.pie
    };
}

/**
 * Lo que se toca en una ficha: la miniatura, el uso y la ✕.
 *
 * Nada de esto pasa por el disco: los archivos nuevos esperan en el borrador y
 * los que ya tenía un comentario guardado se anotan en `guardados`. Todo va al
 * motor recién al guardar. El cuadro y el dibujo no son archivos de esta
 * lista sino dos casillas del redactor, así que su ✕ se le pasa a él.
 */
export function wire() {
    $('#redactor-fichas').addEventListener('click', e => {
        const boton = e.target.closest('[data-accion]');
        const fila = e.target.closest('.ficha');
        if (!boton || !fila) return;
        const { donde, id } = fila.dataset;
        const a = donde === 'guardado' ? guardados.find(x => x.archivo === id)
            : donde === 'borrador' ? borrador[Number(id)] : null;

        if (boton.dataset.accion === 'nombrar') {
            al.nombrar(boton.dataset.token);
        } else if (boton.dataset.accion === 'adjunto-quitar') {
            if (!a) {
                al.quitarCaptura(donde);
                return;
            }
            if (donde === 'guardado') a.quitado = true;
            else borrador.splice(Number(id), 1);
            pintarBorrador();
            al.quitado(tokenDe(a.nombre));
        } else if (boton.dataset.accion === 'adjunto-uso' && a) {
            const ids = Object.keys(usos());
            a.uso = ids[(ids.indexOf(a.uso) + 1) % ids.length];
            pintarBorrador();
        }
    });
}

/**
 * Deja una zona lista para recibir archivos soltados.
 *
 * El resaltado se cuenta con un contador y no con un booleano: `dragleave`
 * salta también al pasar de la zona a un hijo suyo, y con un booleano el marco
 * parpadea mientras uno mueve el archivo por encima.
 */
export function zonaDeSoltar(nodo, recibir) {
    let dentro = 0;

    nodo.addEventListener('dragenter', e => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        dentro++;
        nodo.classList.add('is-soltando');
    });
    nodo.addEventListener('dragover', e => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    });
    nodo.addEventListener('dragleave', () => {
        dentro = Math.max(0, dentro - 1);
        if (!dentro) nodo.classList.remove('is-soltando');
    });
    nodo.addEventListener('drop', async e => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        // Se para acá: el `drop` de la pantalla de arranque abre una carpeta,
        // y sin esto soltar un archivo sobre una tarjeta llegaría también allá.
        e.stopPropagation();
        dentro = 0;
        nodo.classList.remove('is-soltando');
        await recibir(await delArrastre(e.dataTransfer), e);
    });
}
