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
 */

import { $, avisar } from './chrome.js';

/**
 * Quien escucha. Lo pone `app.js`.
 *
 * `cambio` repinta la lista de clases —las casillas y las etapas viven en sus
 * renglones— y `recargar` relee la carpeta cuando el lote dejó clases nuevas
 * en `Audio process/`.
 */
export const al = { cambio: () => {}, recargar: () => {} };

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
    procesar.textContent = corriendoAhora
        ? 'Procesando…'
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

export function wire() {
    $('#btn-audio').addEventListener('click', () => (sesion.eligiendo ? salir() : entrar()));

    $('#audio-cancelar').addEventListener('click', async () => {
        if (sesion.lote.corriendo) {
            await window.rv.audioCancelar();
            avisar('Paro al terminar la clase que está en curso.', 'bien');
            return;
        }
        salir();
    });

    $('#audio-procesar').addEventListener('click', async () => {
        const archivos = [...sesion.marcados];
        if (!archivos.length) return;
        const r = await window.rv.audioProcesar(archivos);
        if (r.ok) return;
        // Sin sesión no es un error: el proceso principal abrió el login y lo
        // pedido quedó guardado, así que arranca solo cuando se entre.
        if (r.esperando === 'sin-sesion') {
            sesion.lote = { ...sesion.lote, esperando: 'sin-sesion' };
            pintarSesion();
            return;
        }
        avisar(r.error, 'mal');
        if (r.limite) {
            sesion.adobe = { ...sesion.adobe, limite: r.limite };
            pintarSesion();
        }
    });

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
        sesion.lote = lote;
        if (lote.termino) {
            const { quedaron, fallaron } = lote.termino;
            avisar(fallaron
                ? `${quedaron} con el audio listo, ${fallaron} con problemas.`
                : `${quedaron} ${quedaron === 1 ? 'clase lista' : 'clases listas'} en Audio process.`,
            fallaron ? 'mal' : 'bien');
            // La carpeta cambió: hay clases nuevas en `Audio process/`.
            al.recargar();
        }
        if (sesion.eligiendo) pintar();
        al.cambio();
    });

    pintar();
}
