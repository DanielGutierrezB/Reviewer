'use strict';
/**
 * red.js — Dónde escucha Reviewer cuando se usa desde otro dispositivo.
 *
 * En la dirección del tailnet y en ninguna otra. Ligar a `0.0.0.0` dejaría la
 * app —que lee y escribe la carpeta de renders y no pide contraseña— abierta a
 * cualquiera en el mismo wifi del bar. Tailscale ya decide quién puede llegar a
 * esta Mac, y esa es toda la seguridad que tiene esta etapa: sin usuarios, sin
 * login. Por eso, si no hay tailnet, no se arranca; no hay plan B.
 *
 * La dirección se reconoce por su rango, `100.64.0.0/10` —el CGNAT que
 * Tailscale usa para todas sus IPv4—, y se prefiere la que cuelga de una
 * interfaz con cara de Tailscale (`utun…` en macOS, `tailscale0` en Linux)
 * por si alguna otra VPN también usara ese rango. No se le pregunta al CLI de
 * `tailscale`: cuesta un proceso hijo, en la app empaquetada puede no estar en
 * el PATH, y lo que hace falta saber —si hay una interfaz con esa dirección—
 * ya lo contesta `os.networkInterfaces()`.
 */

const os = require('os');

/** El primero que se prueba. Si está ocupado —otro Reviewer abierto—, los siguientes. */
const PUERTO = 4810;
const INTENTOS = 10;

function esIpv4(a) {
    // Node 18.0 a 18.3 decía `4` y no `'IPv4'`.
    return a.family === 'IPv4' || a.family === 4;
}

/** `100.64.0.0` a `100.127.255.255`. */
function esDelTailnet(ip) {
    const partes = String(ip).split('.').map(Number);
    return partes.length === 4 && partes[0] === 100 && partes[1] >= 64 && partes[1] <= 127;
}

function pareceTailscale(nombre) {
    return /^(utun\d+|tailscale\d*)$/.test(nombre);
}

/**
 * La IPv4 de esta Mac en el tailnet.
 *
 * @param {object} [interfaces] lo que devuelve `os.networkInterfaces()`; las pruebas pasan otro
 * @returns {{ok: true, direccion: string, interfaz: string} | {ok: false, error: string}}
 */
function direccionTailnet(interfaces = os.networkInterfaces()) {
    const candidatas = [];
    for (const [nombre, lista] of Object.entries(interfaces || {})) {
        for (const a of lista || []) {
            if (esIpv4(a) && !a.internal && esDelTailnet(a.address)) candidatas.push({ direccion: a.address, interfaz: nombre });
        }
    }
    candidatas.sort((a, b) => Number(pareceTailscale(b.interfaz)) - Number(pareceTailscale(a.interfaz)));
    if (!candidatas.length) {
        return {
            ok: false,
            error: 'No encontré Tailscale en esta Mac: ninguna interfaz tiene una dirección 100.x del tailnet. '
                + 'Abrí Tailscale, conectate y volvé a intentar. Sin tailnet Reviewer no se abre a la red.'
        };
    }
    return { ok: true, ...candidatas[0] };
}

module.exports = { PUERTO, INTENTOS, direccionTailnet, esDelTailnet };
