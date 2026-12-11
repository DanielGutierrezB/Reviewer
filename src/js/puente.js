'use strict';
/**
 * puente.js — El mismo `window.rv`, por la red.
 *
 * Adentro de Electron `window.rv` ya existe —lo pone el preload— y esto no
 * hace nada. Abierta desde Safari en el iPad no hay preload: acá se arma un
 * objeto con la misma forma, miembro por miembro, a partir de
 * `engine/canales.js`, y cada pedido viaja por un WebSocket al proceso
 * principal de la Mac. Ningún otro módulo de la ventana se entera: siguen
 * escribiendo `window.rv.loQueSea(...)`. Corre antes que `app.js` porque el
 * HTML lo carga primero, y los módulos se evalúan en ese orden.
 *
 * Lo bloqueado por la red no viaja: contesta su valor de reposo sin salir del
 * navegador. Lo decide igual el servidor —este archivo es del cliente y un
 * cliente puede ser cualquiera—, pero así un `pantallas()` del arranque no
 * espera una vuelta por la red para enterarse de que no hay pantallas. Tres de
 * esos no contestan un reposo sino que los hace el navegador —copiar, elegir
 * fotos y las preferencias de la pantalla—: ver `navegador.js`.
 *
 * **Si la conexión se cae, vuelve sola y lo dice mientras tanto.** El iPad se
 * duerme, cambia de wifi, la Mac reinicia la app: lo peor que puede pasar es
 * una ventana que parece viva y no contesta, y el editor comentando al vacío.
 * Los pedidos que no llegaron a salir esperan a que vuelva; los que estaban en
 * vuelo se rechazan, porque reenviarlos podría guardar dos veces el mismo
 * comentario.
 */

import { avisar } from './chrome.js';
import { ajustesDelDispositivo, copiarTexto, elegirFotos } from './navegador.js';

/** La primera espera antes de reintentar; se duplica hasta el tope. */
const PRIMERA_ESPERA_MS = 500;
const ESPERA_MAXIMA_MS = 8000;
const LATIDO_MS = 10_000;
/**
 * Sin noticias del servidor en este tiempo, la conexión se da por muerta. Él
 * late cada diez segundos; un socket que no avisa nada después de dormir es
 * el caso común en Safari, que lo deja «abierto» hasta que intenta escribir.
 */
const SORDO_MS = 25_000;

function copia(valor) {
    return valor === undefined ? undefined : structuredClone(valor);
}

// ─── Bytes por JSON (la vuelta de `main/servidor.js`) ────────────────

function aBase64(bytes) {
    let texto = '';
    for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(texto);
}

function empacar(valor) {
    if (valor === undefined) return { $undefined: true };
    if (valor instanceof ArrayBuffer) return { $bytes: aBase64(new Uint8Array(valor)) };
    if (ArrayBuffer.isView(valor)) return { $bytes: aBase64(new Uint8Array(valor.buffer, valor.byteOffset, valor.byteLength)) };
    if (Array.isArray(valor)) return valor.map(empacar);
    if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, empacar(v)]));
    return valor;
}

function desempacar(valor) {
    if (Array.isArray(valor)) return valor.map(desempacar);
    if (valor && typeof valor === 'object') {
        if (valor.$undefined === true) return undefined;
        if (typeof valor.$bytes === 'string') return Uint8Array.from(atob(valor.$bytes), c => c.charCodeAt(0));
        return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, desempacar(v)]));
    }
    return valor;
}

/**
 * El `window.rv` remoto, a partir de la lista y de un transporte.
 *
 * Separado de la conexión para poder probarlo sin red: las pruebas le pasan
 * un transporte de mentira y comparan el objeto con el del preload.
 *
 * @param {object[]} superficie `canales.SUPERFICIE`
 * @param {{pedir: (nombre: string, args: any[]) => Promise<any>, escuchar: (nombre: string, fn: Function) => void}} transporte
 */
export function armar(superficie, transporte) {
    const rv = {};
    for (const e of superficie) {
        if (e.tipo === 'escuchar') {
            rv[e.nombre] = e.remoto ? fn => transporte.escuchar(e.nombre, fn) : () => {};
        } else if (!e.remoto) {
            rv[e.nombre] = e.tipo === 'local' ? () => copia(e.reposo) : () => Promise.resolve(copia(e.reposo));
        } else {
            rv[e.nombre] = (...args) => transporte.pedir(e.nombre, args);
        }
    }
    return rv;
}

/**
 * Lo que el navegador hace por su cuenta, encima de lo que armó `armar`.
 *
 * Son canales `soloMac`: el servidor no los atiende, y si este archivo no los
 * pusiera contestarían su reposo. `ajustesLeer` sí viaja, y lo que vuelve se
 * junta con lo que este dispositivo eligió para sí.
 *
 * @param {object} rv el de `armar`
 * @param {Storage} almacen donde guarda sus preferencias este dispositivo
 */
export function delNavegador(rv, almacen) {
    return {
        ...ajustesDelDispositivo(() => rv.ajustesLeer(), almacen),
        copiar: texto => copiarTexto(texto),
        elegirAdjuntos: () => elegirFotos({ avisar })
    };
}

// ─── El cartel ────────────────────────────────────────────────────────

/** Arriba y en el medio, sobre todo: es lo único que importa mientras no hay conexión. */
function cartel() {
    let nodo = document.getElementById('remoto-aviso');
    if (!nodo) {
        nodo = document.createElement('div');
        nodo.id = 'remoto-aviso';
        nodo.className = 'remoto-aviso';
        nodo.setAttribute('role', 'status');
        nodo.hidden = true;
        document.body.appendChild(nodo);
    }
    return nodo;
}

function decir(texto, tono = '', boton = null) {
    const nodo = cartel();
    nodo.textContent = texto;
    nodo.className = `remoto-aviso${tono ? ` is-${tono}` : ''}`;
    if (boton) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-chico';
        b.textContent = boton.texto;
        b.addEventListener('click', boton.hacer);
        nodo.appendChild(b);
    }
    nodo.hidden = false;
}

function callar() {
    cartel().hidden = true;
}

// ─── La conexión ──────────────────────────────────────────────────────

class Conexion {
    constructor(url) {
        this.url = url;
        this.socket = null;
        this.abierta = false;
        this.siguiente = 1;
        /** id → { resolve, reject, mensaje, enviado } */
        this.pendientes = new Map();
        this.escuchas = new Map();
        this.espera = PRIMERA_ESPERA_MS;
        this.reintento = null;
        this.oido = 0;
        this.cayoAlgunaVez = false;
        this.arranque = null;

        setInterval(() => this.latir(), LATIDO_MS);
        // Volver de dormir, recuperar el wifi o volver desde el historial:
        // en los tres casos se prueba ya, sin esperar a que venza el reintento.
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this.despertar();
        });
        window.addEventListener('online', () => this.despertar());
        window.addEventListener('pageshow', () => this.despertar());
        this.conectar();
        setTimeout(() => {
            if (!this.abierta && !this.cayoAlgunaVez) decir('Conectando con la Mac…');
        }, 1000);
    }

    conectar() {
        clearTimeout(this.reintento);
        this.reintento = null;
        let socket;
        try {
            socket = new WebSocket(this.url);
        } catch (e) {
            this.alCaer();
            return;
        }
        this.socket = socket;
        socket.onopen = () => this.alAbrir();
        socket.onmessage = e => this.alMensaje(e.data);
        socket.onclose = () => { if (this.socket === socket) this.alCaer(); };
        socket.onerror = () => {};
    }

    alAbrir() {
        this.abierta = true;
        this.espera = PRIMERA_ESPERA_MS;
        this.oido = Date.now();
        for (const p of this.pendientes.values()) {
            if (!p.enviado) this.enviar(p);
        }
        if (this.cayoAlgunaVez) {
            decir('Conectado con la Mac otra vez.', 'bien');
            setTimeout(() => { if (this.abierta) callar(); }, 2500);
        } else {
            callar();
        }
    }

    alCaer() {
        this.abierta = false;
        this.socket = null;
        this.cayoAlgunaVez = true;
        for (const [id, p] of this.pendientes) {
            if (!p.enviado) continue;
            this.pendientes.delete(id);
            p.reject(new Error('Se cortó la conexión con la Mac antes de que contestara.'));
        }
        const segundos = Math.round(this.espera / 1000);
        decir(`Sin conexión con la Mac. Reintentando${segundos >= 1 ? ` en ${segundos} s` : ''}…`, 'mal');
        this.reintento = setTimeout(() => this.conectar(), this.espera);
        this.espera = Math.min(this.espera * 2, ESPERA_MAXIMA_MS);
    }

    /** Un socket muerto que el navegador todavía cree abierto: se suelta y se vuelve a empezar. */
    soltar() {
        const viejo = this.socket;
        if (viejo) {
            viejo.onclose = null;
            try { viejo.close(); } catch (e) { /* ya estaba cerrado */ }
        }
        this.alCaer();
    }

    despertar() {
        if (this.abierta && Date.now() - this.oido > LATIDO_MS * 1.5) {
            this.soltar();
            return;
        }
        if (!this.abierta) {
            this.espera = PRIMERA_ESPERA_MS;
            if (!this.socket || this.socket.readyState !== WebSocket.CONNECTING) this.conectar();
        }
    }

    latir() {
        if (!this.abierta) return;
        if (Date.now() - this.oido > SORDO_MS) {
            this.soltar();
            return;
        }
        this.socket.send(JSON.stringify({ tipo: 'latido' }));
    }

    alMensaje(texto) {
        this.oido = Date.now();
        let m;
        try {
            m = JSON.parse(texto);
        } catch (e) {
            return;
        }
        if (m.tipo === 'hola') {
            // Una Mac que reinició la app ya no tiene la carpeta que esta
            // ventana tiene en pantalla: los videos dejarían de cargar sin
            // decir por qué. Mejor decirlo y ofrecer empezar de nuevo.
            if (this.arranque && m.arranque !== this.arranque) {
                decir('Reviewer se reinició en la Mac.', 'mal', { texto: 'Recargar', hacer: () => location.reload() });
            }
            this.arranque = m.arranque;
            return;
        }
        if (m.tipo === 'aviso') {
            const fn = this.escuchas.get(m.nombre);
            if (fn) fn(desempacar(m.carga));
            return;
        }
        const p = this.pendientes.get(m.id);
        if (!p) return;
        this.pendientes.delete(m.id);
        if (m.ok) p.resolve(desempacar(m.valor));
        else p.reject(new Error(m.error));
    }

    enviar(p) {
        this.socket.send(p.mensaje);
        p.enviado = true;
    }

    pedir(nombre, args) {
        return new Promise((resolve, reject) => {
            const id = this.siguiente++;
            const p = { resolve, reject, enviado: false, mensaje: JSON.stringify({ id, metodo: nombre, args: empacar(args) }) };
            this.pendientes.set(id, p);
            if (this.abierta) this.enviar(p);
        });
    }

    /** Como el preload: un solo escuchador por aviso, el último gana. */
    escuchar(nombre, fn) {
        this.escuchas.set(nombre, fn);
    }
}

if (typeof window !== 'undefined' && !window.rv) {
    const lista = globalThis.rvCanales;
    if (!lista) throw new Error('Falta js/canales.js: la página remota tiene que cargarlo antes que este módulo.');
    const conexion = new Conexion(`ws://${location.host}/rv`);
    const rv = armar(lista.SUPERFICIE, conexion);
    let almacen = null;
    try {
        almacen = window.localStorage;
    } catch (e) { /* sin almacenamiento: las preferencias duran la sesión */ }
    window.rv = { ...rv, ...delNavegador(rv, almacen) };
    // Para los pocos que cambian de forma por la red —el menú de la lista, el
    // mensaje después de exportar— y que no tienen cómo preguntárselo a un
    // canal. Ver `enLaRed` en `chrome.js`.
    document.documentElement.dataset.remoto = '';
}
