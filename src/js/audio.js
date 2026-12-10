'use strict';
/**
 * audio.js — Elegir qué clases pasan por Audio Pro y mirarlas pasar.
 *
 * Se entra con el botón de la cabecera de la lista, y mientras dura, la lista
 * de clases **es** la pantalla: cada renglón tiene su casilla y, cuando el
 * proceso arranca, su etapa. No hay una ventana aparte con otra lista de
 * nombres, porque elegir clases es mirar la lista de clases.
 *
 * **La sesión de Adobe está arriba y siempre a la vista** mientras se elige:
 * si procesar va a pedir un login, eso tiene que saberse antes de marcar
 * veintiuna clases, no después.
 *
 * Acá no hay token ni créditos: el proceso principal manda el estado ya
 * resuelto —si hay sesión, de quién, y si quedan créditos— y esta ventana lo
 * pinta. Lo único que viaja para allá es lo que se pide y, si hace falta, un
 * token pegado a mano.
 *
 * **Van varias a la vez, así que no hay «la clase actual».** Cada renglón
 * dice lo suyo: su etapa en la pastilla y cuánto lleva en una barra debajo
 * del nombre. Las que están andando se distinguen de un vistazo de las que
 * esperan turno porque son las únicas con la barra en movimiento.
 *
 * **Procesar y volver al audio original también se piden desde el clic
 * derecho de la lista**, sobre una clase o varias, sin entrar a este modo: el
 * menú lo arma `lista-clases.js` y acá están las dos acciones. Volver pide
 * confirmación: reemplaza el render. Lo que queda en el «···» de esta barra
 * es de la sesión de Adobe y nada más.
 */

import { $, $$, avisar, escapar } from './chrome.js';
import * as iconos from './iconos.js';

/**
 * Quien escucha. Lo pone `app.js`.
 *
 * `cambio` repinta la lista de clases —las casillas y las etapas viven en sus
 * renglones— y `recargar` relee la carpeta cuando el lote terminó: los
 * renders procesados cambiaron en el disco y la lista tiene que leerlos de
 * nuevo. `entra` avisa que se abrió el modo de las casillas, que es cuando la
 * lista deja de tener selección múltiple. Se avisa con las candidatas ya
 * puestas: soltar la selección repinta la lista, y antes de eso cada casilla
 * saldría apagada.
 */
export const al = { cambio: () => {}, recargar: () => {}, entra: () => {} };

/** La hora de un momento, para decir cuándo vuelven los créditos. */
const hora = fecha => `${String(fecha.getHours()).padStart(2, '0')}:${String(fecha.getMinutes()).padStart(2, '0')}`;

const sesion = {
    /** Si estamos eligiendo clases. */
    eligiendo: false,
    /** Lo que se puede procesar, de `audio-candidatas`. */
    candidatas: [],
    /** Los archivos marcados. */
    marcados: new Set(),
    /** Lo que el proceso principal dice del lote en curso. */
    lote: { corriendo: false, clases: [] },
    adobe: { conectado: false, como: null, email: null, verificando: false, limite: { limitado: false } }
};

export const eligiendo = () => sesion.eligiendo;
export const corriendo = () => sesion.lote.corriendo;

/** La etapa de una clase mientras corre el lote, para pintarla en su renglón. */
export function etapaDe(archivo) {
    const c = sesion.lote.clases.find(x => x.archivo === archivo);
    return c || null;
}

/** Las etapas en las que una clase está trabajando, y no esperando ni terminada. */
const ANDANDO = ['extraer', 'adobe', 'alinear', 'masterizar', 'entregar'];

const llevaBarra = c => ANDANDO.includes(c.etapa) || c.pct > 0;

/**
 * La barra de avance de una clase, para ir adentro de su nombre, o '' si no
 * lleva.
 *
 * La llevan las que están andando y las que ya avanzaron algo —una que espera
 * créditos con Adobe a medias muestra lo que ya tiene—. Las que todavía no
 * arrancaron no: veinte barras vacías son ruido, y lo que se busca de un
 * vistazo es cuáles están en curso.
 *
 * Recibe la clase de la lista y no el archivo para que el renglón la pida en
 * una sola expresión.
 */
export function barraDe(clase) {
    const ultima = clase && clase.versiones[clase.versiones.length - 1];
    const c = ultima ? etapaDe(ultima.archivo) : null;
    if (!c || !llevaBarra(c)) return '';
    const como = ANDANDO.includes(c.etapa) ? 'is-andando' : (c.etapa === 'listo' || c.etapa === 'error' ? `is-${c.etapa}` : 'is-esperando');
    return `<span class="clase-avance ${como}" data-archivo="${escapar(ultima.archivo)}">`
        + `<span style="width:${c.pct}%"></span></span>`;
}

/** Cómo se llama cada etapa en el renglón de la clase. */
const ETAPAS = {
    'en espera': 'en espera',
    extraer: 'sacando el audio',
    adobe: 'en Adobe',
    alinear: 'alineando',
    masterizar: 'masterizando',
    entregar: 'armando y revisando',
    listo: 'listo',
    error: 'error',
    'sin-sesion': 'esperando la sesión',
    'sin-creditos': 'esperando créditos'
};

/** La casilla de «procesar el audio de esta», y su etapa mientras corre. */
export function casillaDe(clase) {
    const ultima = clase.versiones[clase.versiones.length - 1];
    const archivo = ultima ? ultima.archivo : null;
    const paso = archivo ? etapaDe(archivo) : null;

    const caja = document.createElement('span');
    caja.className = 'clase-audio';

    if (paso) {
        // Lo que se avisa de la entrada —voz masterizada, música— no frena
        // la clase, pero tiene que verse sin ir a buscarlo: el renglón se
        // pone ámbar y el aviso queda en el mismo cartel que un error.
        const avisos = paso.etapa === 'error' ? [] : (paso.avisos || []);
        const texto = paso.etapa === 'error' ? paso.error : [ETAPAS[paso.etapa] || paso.etapa, ...avisos].join('\n\n');
        caja.innerHTML = `<span class="audio-paso es-${escapar(paso.etapa)}${avisos.length ? ' con-aviso' : ''}" title="${escapar(texto || '')}">`
            + `${escapar(ETAPAS[paso.etapa] || paso.etapa)}</span>`;
        return caja;
    }

    const marcada = archivo && estaMarcado(archivo);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `clase-casilla${marcada ? ' is-si' : ''}`;
    b.disabled = !(archivo && sePuede(archivo));
    b.setAttribute('aria-pressed', String(Boolean(marcada)));
    b.title = (archivo && motivoDe(archivo)) || (marcada ? 'No procesar esta' : 'Procesar el audio de esta');
    b.innerHTML = marcada ? iconos.hecho : '';
    b.addEventListener('click', e => {
        e.stopPropagation();
        alternar(archivo);
    });
    caja.appendChild(b);
    return caja;
}

/**
 * Lo que obliga a repintar la lista. Una clase que cambió de etapa, o a la que
 * le apareció la barra, cambia su renglón; una que solo avanzó un poco no.
 */
const formaDe = lote => [
    lote.corriendo,
    lote.esperando || '',
    ...lote.clases.map(c => `${c.archivo}\n${c.etapa}\n${llevaBarra(c)}`)
].join('\t');

/**
 * Mueve las barras en su lugar, sin rehacer los renglones.
 *
 * El avance llega varias veces por segundo. Repintar la lista entera cada vez
 * cambia el botón que está bajo el puntero entre el apretar y el soltar, y el
 * clic para abrir una clase mientras el lote corre se pierde sin aviso.
 */
function moverBarras() {
    for (const barra of $$('.clase-avance[data-archivo]')) {
        const c = etapaDe(barra.dataset.archivo);
        if (c && barra.firstElementChild) barra.firstElementChild.style.width = `${c.pct}%`;
    }
}

export function estaMarcado(archivo) {
    return sesion.marcados.has(archivo);
}

export function sePuede(archivo) {
    const c = sesion.candidatas.find(x => x.archivo === archivo);
    return Boolean(c && c.sePuede);
}

export function motivoDe(archivo) {
    const c = sesion.candidatas.find(x => x.archivo === archivo);
    return c ? c.motivo : null;
}

export function alternar(archivo) {
    if (!sePuede(archivo) || sesion.lote.corriendo) return;
    if (sesion.marcados.has(archivo)) sesion.marcados.delete(archivo);
    else sesion.marcados.add(archivo);
    pintar();
    al.cambio();
}

// ─── La sesión de Adobe ───────────────────────────────────────────────

function pintarSesion() {
    const a = sesion.adobe;
    $('#audio-punto').className = `audio-punto${a.conectado ? ' is-si' : ''}${a.verificando ? ' is-mirando' : ''}`;
    $('#audio-quien').textContent = a.verificando
        ? 'Verificando la sesión…'
        : (a.conectado ? `Conectado${a.email ? ` · ${a.email}` : ''}` : 'Desconectado');
    $('#audio-entrar').textContent = a.conectado ? 'Reconectar' : 'Conectar con Adobe';

    const limite = a.limite || { limitado: false };
    const aviso = $('#audio-aviso');
    if (limite.limitado) {
        const vuelve = new Date(limite.cuandoVuelve);
        const minutos = Math.round(limite.faltanMs / 60000);
        aviso.textContent = minutos >= 60
            // El límite diario es de horas: decir a qué hora vuelve sirve más
            // que una cuenta regresiva de tres cifras.
            ? `Adobe llegó a su límite. Vuelve a las ${hora(vuelve)}. Lo que quede esperando se retoma solo.`
            : `Sin créditos de Adobe. Reintentá en ${minutos || 1} min.`;
        aviso.hidden = false;
        aviso.className = 'audio-aviso is-mal';
        return;
    }
    if (sesion.lote.esperando === 'sin-sesion') {
        aviso.textContent = 'Iniciá sesión en Adobe y arranco solo con lo que pediste.';
        aviso.hidden = false;
        aviso.className = 'audio-aviso';
        return;
    }
    aviso.hidden = true;
}

// ─── La barra ─────────────────────────────────────────────────────────

function pintar() {
    const barra = $('#audio-barra');
    barra.hidden = !sesion.eligiendo;
    $('#btn-audio').classList.toggle('is-activo', sesion.eligiendo);
    if (!sesion.eligiendo) return;

    pintarSesion();

    const corriendoAhora = sesion.lote.corriendo;
    const procesar = $('#audio-procesar');
    procesar.disabled = corriendoAhora || sesion.marcados.size === 0;
    const listas = sesion.lote.clases.filter(c => c.etapa === 'listo').length;
    procesar.textContent = corriendoAhora
        // Cuántas van del total, que es lo que ningún renglón dice solo. Corto
        // porque a 170 px de columna comparte la fila con «Parar».
        ? `${listas}/${sesion.lote.clases.length} listas`
        : `Procesar${sesion.marcados.size ? ` (${sesion.marcados.size})` : ''}`;
    $('#audio-cancelar').textContent = corriendoAhora ? 'Parar' : 'Salir';
    // Mientras corre no se cambia de sesión: el lote está usando esa.
    $('#audio-entrar').disabled = corriendoAhora;
    $('#audio-mas').disabled = corriendoAhora;
    $('#audio-cuidado').hidden = corriendoAhora;
}

/** Entra al modo selección: pide qué se puede procesar y verifica la sesión. */
async function entrar() {
    const r = await window.rv.audioCandidatas();
    if (!r.ok) {
        avisar(r.error, 'mal');
        return;
    }
    sesion.eligiendo = true;
    sesion.candidatas = r.clases;
    sesion.marcados = new Set(r.clases.filter(c => c.marcada).map(c => c.archivo));
    al.entra();
    sesion.adobe = await window.rv.adobeEstado();
    pintar();
    al.cambio();
    // Sin créditos: verificar contra Adobe no cuesta nada y es lo que deja
    // decir «conectado como Fulano» en vez de «quizás».
    sesion.adobe = await window.rv.adobeVerificar();
    pintarSesion();
}

function salir() {
    sesion.eligiendo = false;
    sesion.marcados.clear();
    $('#audio-menu').hidden = true;
    pintar();
    al.cambio();
}

/**
 * Pide procesar estos archivos: el botón «Procesar» del modo y el clic derecho
 * de la lista terminan acá.
 *
 * Fuera del modo no hay barra donde decir que falta la sesión o los créditos,
 * así que se dice en el cartel. El login lo abre el proceso principal igual
 * en los dos casos, y lo pedido arranca solo cuando se entre.
 */
export async function procesar(archivos) {
    if (!archivos.length) return;
    const r = await window.rv.audioProcesar(archivos);
    if (r.ok) {
        if (!sesion.eligiendo) avisar(r.cuantas === 1 ? 'Procesando el audio de 1 clase.' : `Procesando el audio de ${r.cuantas} clases.`, 'bien');
        return;
    }
    // Sin sesión no es un error: el proceso principal abrió el login y lo
    // pedido quedó guardado, así que arranca solo cuando se entre.
    if (r.esperando === 'sin-sesion') {
        sesion.lote = { ...sesion.lote, esperando: 'sin-sesion' };
        if (sesion.eligiendo) pintarSesion();
        else avisar('Iniciá sesión en Adobe en la ventana que se abrió: arranco solo con lo que pediste.');
        return;
    }
    avisar(r.error, 'mal');
    if (r.limite) {
        sesion.adobe = { ...sesion.adobe, limite: r.limite };
        if (sesion.eligiendo) pintarSesion();
    }
}

/**
 * Vuelve al audio original estas versiones, una detrás de otra, con una sola
 * confirmación que las nombra a todas.
 *
 * Una por vez y no todas juntas: cada una copia el render entero, y diez
 * copias de gigas a la vez sobre el mismo disco tardan más que en fila. Si
 * una falla, las demás siguen: son clases independientes, y la que falló se
 * nombra al final.
 *
 * @param {Array<{clase: {nombre: string}, ultima: {ruta: string, etiqueta: string}}>} lista
 */
export async function volverAlOriginal(lista) {
    if (!lista.length) return;
    const nombre = x => `${x.clase.nombre} · ${x.ultima.etiqueta}`;
    const una = lista.length === 1;
    const si = await window.rv.confirmar({
        titulo: una ? `¿Volver al audio original de ${nombre(lista[0])}?` : `¿Volver al audio original de ${lista.length} clases?`,
        detalle: (una ? '' : `${lista.map(x => `• ${nombre(x)}`).join('\n')}\n\n`)
            + `${una ? 'El render vuelve' : 'Cada render vuelve'} a tener el audio con el que lo entregó Claude, y la clase figura otra vez sin procesar. `
            + 'Lo de Adobe se guarda, y procesarla otra vez no lo vuelve a pagar.',
        aceptar: 'Volver al original'
    });
    if (!si) return;

    const fallaron = [];
    for (const x of lista) {
        const r = await window.rv.audioVolver(x.ultima.ruta);
        if (!r.ok) fallaron.push(`${nombre(x)}: ${r.error}`);
    }
    if (!fallaron.length) {
        avisar(una ? 'La clase volvió a su audio original.' : `Las ${lista.length} clases volvieron a su audio original.`, 'bien');
    } else {
        const bien = lista.length - fallaron.length;
        avisar(`${bien ? `${bien} volvieron a su audio original. ` : ''}No se pudo con ${fallaron.join(' · ')}`, 'mal');
    }
}

export function wire() {
    $('#btn-audio').addEventListener('click', () => (sesion.eligiendo ? salir() : entrar()));

    $('#audio-cancelar').addEventListener('click', async () => {
        if (sesion.lote.corriendo) {
            await window.rv.audioCancelar();
            avisar('Paro cuando las clases en curso terminen la etapa que están haciendo.', 'bien');
            return;
        }
        salir();
    });

    $('#audio-procesar').addEventListener('click', () => procesar([...sesion.marcados]));

    $('#audio-entrar').addEventListener('click', async () => {
        $('#audio-entrar').disabled = true;
        sesion.adobe = await window.rv.adobeEntrar();
        $('#audio-entrar').disabled = false;
        pintarSesion();
    });

    $('#audio-mas').addEventListener('click', () => {
        const menu = $('#audio-menu');
        menu.hidden = !menu.hidden;
    });

    $('#audio-salir').addEventListener('click', async () => {
        sesion.adobe = await window.rv.adobeSalir();
        $('#audio-menu').hidden = true;
        pintarSesion();
    });

    $('#audio-usar-token').addEventListener('click', async () => {
        const campo = $('#audio-token');
        const r = await window.rv.adobeUsarToken(campo.value);
        if (!r.ok) {
            avisar(r.error, 'mal');
            return;
        }
        // El token no se queda a la vista en una ventana que puede quedar
        // abierta: ya está guardado del otro lado.
        campo.value = '';
        $('#audio-menu').hidden = true;
        sesion.adobe = r.estado;
        pintarSesion();
    });

    window.rv.alCambiarAdobe(estadoNuevo => {
        sesion.adobe = estadoNuevo;
        if (sesion.eligiendo) pintarSesion();
    });

    window.rv.alAvanzarAudio(lote => {
        const igual = !lote.termino && formaDe(lote) === formaDe(sesion.lote);
        sesion.lote = lote;
        if (igual) {
            moverBarras();
            if (sesion.eligiendo) pintar();
            return;
        }
        if (lote.termino) {
            const { quedaron, fallaron } = lote.termino;
            avisar(fallaron
                ? `${quedaron} con el audio listo, ${fallaron} con problemas.`
                : `${quedaron} ${quedaron === 1 ? 'clase quedó' : 'clases quedaron'} con el audio procesado.`,
            fallaron ? 'mal' : 'bien');
            al.recargar();
        }
        if (sesion.eligiendo) pintar();
        al.cambio();
    });

    pintar();
}
