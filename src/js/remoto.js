'use strict';
/**
 * remoto.js — El interruptor de Reviewer por Tailscale, en la barra de arriba.
 *
 * Prenderlo deja la app entera abierta en el tailnet: el iPad o el celular la
 * abren en Safari, sin instalar nada, con la dirección o el QR que se muestran
 * acá. Quién escucha, dónde y qué deja pasar es de `main/servidor.js`; acá solo
 * se aprieta y se pinta.
 *
 * Abierta desde un remoto, `remotoEstado` contesta `disponible: false` y el
 * chip no aparece: apagar el servidor desde el iPad sería cortarse la rama.
 */

import { $, anotar, avisar } from './chrome.js';
import * as iconos from './iconos.js';

let actual = { disponible: false };

function dispositivos(n) {
    return `${n} ${n === 1 ? 'dispositivo' : 'dispositivos'}`;
}

function pintar() {
    const barra = $('#remoto-barra');
    barra.hidden = !actual.disponible;
    if (barra.hidden) return;

    const n = actual.dispositivos || 0;
    barra.classList.toggle('is-activa', Boolean(actual.encendido));
    barra.classList.toggle('is-mal', Boolean(actual.error));
    // El número va en el chip y no solo adentro de la caja: es lo que se mira
    // de reojo para saber si el iPad sigue conectado.
    $('#remoto-rotulo').textContent = actual.encendido && n ? `En la red · ${n}` : 'En la red';
    $('#remoto-chip').title = actual.encendido
        ? `Encendido: ${dispositivos(n)} ${n === 1 ? 'conectado' : 'conectados'}`
        : 'Abrir Reviewer desde el iPad o el celular, por Tailscale';

    $('#remoto-interruptor').textContent = actual.encendido ? 'Apagar' : 'Encender';
    $('#remoto-interruptor').classList.toggle('btn-primario', !actual.encendido);

    const nota = $('#remoto-nota');
    nota.classList.toggle('is-mal', Boolean(actual.error));
    if (actual.error) {
        nota.textContent = actual.error;
    } else if (actual.encendido) {
        nota.textContent = n
            ? `Apuntale con la cámara del teléfono o abrí la dirección en Safari. Ahora: ${dispositivos(n)}.`
            : 'Apuntale con la cámara del teléfono o abrí la dirección en Safari. Todavía no entró nadie.';
    } else {
        nota.textContent = 'Escucha solo en tu tailnet: lo abren tus dispositivos con Tailscale y nadie más.';
    }

    const qr = $('#remoto-qr');
    qr.hidden = !actual.qr;
    // El SVG lo arma `engine/qr.js` del lado de la Mac con la dirección que
    // eligió el propio servidor; no hay texto de nadie adentro.
    if (actual.qr && qr.dataset.url !== actual.url) {
        qr.innerHTML = actual.qr;
        qr.dataset.url = actual.url;
    }
    $('#remoto-direccion').hidden = !actual.url;
    $('#remoto-url').textContent = actual.url || '';
}

export async function revisar() {
    actual = await window.rv.remotoEstado();
    pintar();
}

function abrirCaja(abrir) {
    $('#remoto-caja').hidden = !abrir;
    $('#remoto-chip').setAttribute('aria-expanded', String(abrir));
}

export function wire() {
    $('#remoto-chip').addEventListener('click', () => {
        abrirCaja($('#remoto-caja').hidden);
        // El foco se suelta: un chip de la barra que se queda con él se queda
        // también con el próximo espacio, y el espacio en esta app es play.
        $('#remoto-chip').blur();
    });

    $('#remoto-interruptor').addEventListener('click', async () => {
        const boton = $('#remoto-interruptor');
        boton.disabled = true;
        try {
            actual = actual.encendido ? await window.rv.remotoApagar() : await window.rv.remotoEncender();
        } finally {
            boton.disabled = false;
            boton.blur();
        }
        pintar();
        if (actual.error) avisar(actual.error, 'mal');
        anotar('remoto.interruptor', { encendido: actual.encendido });
    });

    $('#remoto-copiar').innerHTML = iconos.copiar;
    $('#remoto-copiar').addEventListener('click', async () => {
        $('#remoto-copiar').blur();
        if (await window.rv.copiar(actual.url)) avisar('Dirección copiada.', 'bien');
        else avisar('No se pudo copiar la dirección.', 'mal');
    });

    // Afuera de la caja, se cierra. Adentro no: la dirección se selecciona con
    // el mouse para copiarla, y cerrarse en el primer clic lo impediría.
    document.addEventListener('click', e => {
        if (!$('#remoto-caja').hidden && !$('#remoto-barra').contains(e.target)) abrirCaja(false);
    });

    window.rv.alCambiarRemoto(nuevo => {
        actual = nuevo;
        pintar();
    });
}
