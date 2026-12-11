'use strict';
/**
 * websocket.js — El WebSocket por el que la ventana remota habla con la Mac.
 *
 * Escrito a mano sobre el `upgrade` de `http`, sin librería: lo que se usa del
 * protocolo (RFC 6455) es el apretón de manos, mensajes de texto, fragmentos,
 * ping y cierre, y eso entra en este archivo. Una dependencia de runtime
 * hubiera sido la primera de la app fuera de Electron y los binarios, con su
 * propia cadena de actualizaciones, para no usar casi nada de ella.
 *
 * Sirve para los dos lados porque las pruebas hacen de cliente: el cliente
 * enmascara lo que manda y el servidor exige que llegue enmascarado, que es la
 * regla del protocolo —un servidor que acepta cuadros sin máscara le abre la
 * puerta al envenenamiento de cachés intermedias—.
 */

const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
 * Lo más grande que se acepta en un mensaje.
 *
 * Un adjunto soltado en el iPad viaja en bytes, hasta 64 MB (el tope de
 * `src/js/adjuntos.js`), y en JSON va en base64: un tercio más. Sin tope, un
 * cliente roto que anuncia un cuadro de 2^63 bytes haría que esto junte
 * memoria hasta que el proceso principal se caiga con la app entera.
 */
const MAXIMO = 96 * 1024 * 1024;

const TEXTO = 0x1;
const BINARIO = 0x2;
const CIERRE = 0x8;
const PING = 0x9;
const PONG = 0xa;

/** `Sec-WebSocket-Accept` para una `Sec-WebSocket-Key`. */
function aceptar(clave) {
    return crypto.createHash('sha1').update(`${clave}${GUID}`).digest('base64');
}

/** Un cuadro listo para el socket. */
function cuadro(datos, { opcode = TEXTO, enmascarar = false } = {}) {
    const cuerpo = Buffer.isBuffer(datos) ? datos : Buffer.from(String(datos));
    const largo = cuerpo.length;
    const extra = largo < 126 ? 0 : (largo < 65536 ? 2 : 8);
    const cabeza = Buffer.alloc(2 + extra + (enmascarar ? 4 : 0));
    cabeza[0] = 0x80 | opcode;
    cabeza[1] = (enmascarar ? 0x80 : 0) | (extra === 0 ? largo : (extra === 2 ? 126 : 127));
    if (extra === 2) cabeza.writeUInt16BE(largo, 2);
    if (extra === 8) cabeza.writeBigUInt64BE(BigInt(largo), 2);
    if (!enmascarar) return Buffer.concat([cabeza, cuerpo]);

    const mascara = crypto.randomBytes(4);
    mascara.copy(cabeza, 2 + extra);
    const tapado = Buffer.from(cuerpo);
    for (let i = 0; i < tapado.length; i++) tapado[i] ^= mascara[i & 3];
    return Buffer.concat([cabeza, tapado]);
}

class ErrorDeProtocolo extends Error {
    constructor(mensaje, codigo = 1002) {
        super(mensaje);
        this.codigo = codigo;
    }
}

/**
 * Junta lo que llega del socket y devuelve mensajes enteros.
 *
 * Los pedazos se guardan en una lista y se juntan una sola vez por cuadro. Con
 * un `Buffer.concat` por cada pedazo que llega, un adjunto de 60 MB en trozos
 * de 64 KB copiaba decenas de gigas antes de terminar de llegar.
 */
class Lector {
    constructor({ exigirMascara = true, maximo = MAXIMO } = {}) {
        this.exigirMascara = exigirMascara;
        this.maximo = maximo;
        this.trozos = [];
        this.largo = 0;
        this.fragmentos = null;
    }

    /** Los primeros `n` bytes sin sacarlos. */
    mirar(n) {
        if (this.trozos[0].length >= n) return this.trozos[0].subarray(0, n);
        return Buffer.concat(this.trozos, n);
    }

    sacar(n) {
        const salida = Buffer.allocUnsafe(n);
        let puesto = 0;
        while (puesto < n) {
            const primero = this.trozos[0];
            const tomo = Math.min(primero.length, n - puesto);
            primero.copy(salida, puesto, 0, tomo);
            puesto += tomo;
            if (tomo === primero.length) this.trozos.shift();
            else this.trozos[0] = primero.subarray(tomo);
        }
        this.largo -= n;
        return salida;
    }

    /** Un cuadro entero, o `null` si todavía no llegó todo. */
    cuadro() {
        if (this.largo < 2) return null;
        const [b0, b1] = this.mirar(2);
        if (b0 & 0x70) throw new ErrorDeProtocolo('bits reservados encendidos');
        const fin = Boolean(b0 & 0x80);
        const opcode = b0 & 0x0f;
        const enmascarado = Boolean(b1 & 0x80);
        if (this.exigirMascara && !enmascarado) throw new ErrorDeProtocolo('el cliente tiene que enmascarar');

        let largo = b1 & 0x7f;
        let cabeza = 2;
        if (largo === 126) {
            if (this.largo < 4) return null;
            largo = this.mirar(4).readUInt16BE(2);
            cabeza = 4;
        } else if (largo === 127) {
            if (this.largo < 10) return null;
            const grande = this.mirar(10).readBigUInt64BE(2);
            if (grande > BigInt(this.maximo)) throw new ErrorDeProtocolo('mensaje demasiado grande', 1009);
            largo = Number(grande);
            cabeza = 10;
        }
        if (largo > this.maximo) throw new ErrorDeProtocolo('mensaje demasiado grande', 1009);
        if (opcode >= 0x8 && (!fin || largo > 125)) throw new ErrorDeProtocolo('cuadro de control mal formado');

        const total = cabeza + (enmascarado ? 4 : 0) + largo;
        if (this.largo < total) return null;

        this.sacar(cabeza);
        const mascara = enmascarado ? this.sacar(4) : null;
        const datos = largo ? this.sacar(largo) : Buffer.alloc(0);
        if (mascara) for (let i = 0; i < datos.length; i++) datos[i] ^= mascara[i & 3];
        return { fin, opcode, datos };
    }

    /** Mete un pedazo del socket y devuelve los mensajes que quedaron completos. */
    empujar(trozo) {
        this.trozos.push(trozo);
        this.largo += trozo.length;
        const listos = [];
        for (let c = this.cuadro(); c; c = this.cuadro()) {
            if (c.opcode >= 0x8) {
                listos.push({ opcode: c.opcode, datos: c.datos });
                continue;
            }
            if (c.opcode === 0x0) {
                if (!this.fragmentos) throw new ErrorDeProtocolo('continuación sin mensaje empezado');
            } else {
                if (this.fragmentos) throw new ErrorDeProtocolo('mensaje nuevo con otro a medias');
                this.fragmentos = { opcode: c.opcode, partes: [], largo: 0 };
            }
            this.fragmentos.partes.push(c.datos);
            this.fragmentos.largo += c.datos.length;
            if (this.fragmentos.largo > this.maximo) throw new ErrorDeProtocolo('mensaje demasiado grande', 1009);
            if (c.fin) {
                const { opcode, partes, largo } = this.fragmentos;
                this.fragmentos = null;
                listos.push({ opcode, datos: Buffer.concat(partes, largo) });
            }
        }
        return listos;
    }
}

/**
 * Una conexión abierta. Emite `mensaje` con cada texto que llega y `cerrada`
 * una sola vez, se cierre del lado que se cierre.
 */
class Conexion extends EventEmitter {
    constructor(socket, { cliente = false, cabeza = null } = {}) {
        super();
        this.socket = socket;
        this.cliente = cliente;
        this.abierta = true;
        this.lector = new Lector({ exigirMascara: !cliente });
        socket.setNoDelay(true);
        socket.on('data', trozo => this.recibir(trozo));
        socket.on('close', () => this.terminar());
        // Un iPad que se va de la red deja el socket con un error de reset:
        // es una forma más de irse y se trata igual que un cierre.
        socket.on('error', () => this.terminar());
        if (cabeza && cabeza.length) this.recibir(cabeza);
    }

    recibir(trozo) {
        let listos;
        try {
            listos = this.lector.empujar(trozo);
        } catch (err) {
            this.cerrar(err.codigo || 1002);
            return;
        }
        for (const { opcode, datos } of listos) {
            if (opcode === TEXTO || opcode === BINARIO) this.emit('mensaje', datos.toString('utf8'));
            else if (opcode === PING) this.escribir(datos, PONG);
            else if (opcode === CIERRE) this.cerrar(1000);
        }
    }

    escribir(datos, opcode) {
        if (!this.abierta || this.socket.destroyed) return;
        this.socket.write(cuadro(datos, { opcode, enmascarar: this.cliente }));
    }

    enviar(texto) {
        this.escribir(Buffer.from(texto), TEXTO);
    }

    cerrar(codigo = 1000) {
        if (!this.abierta) return;
        const cuerpo = Buffer.alloc(2);
        cuerpo.writeUInt16BE(codigo, 0);
        this.escribir(cuerpo, CIERRE);
        this.socket.end();
        this.terminar();
    }

    terminar() {
        if (!this.abierta) return;
        this.abierta = false;
        if (!this.socket.destroyed) setTimeout(() => this.socket.destroy(), 1000).unref();
        this.emit('cerrada');
    }
}

/**
 * Contesta el `upgrade` y devuelve la conexión, o `null` si el pedido no era
 * un WebSocket como se debe (y en ese caso ya se contestó y se cortó).
 */
function abrir(req, socket, cabeza) {
    const clave = req.headers['sec-websocket-key'];
    const esWs = String(req.headers.upgrade || '').toLowerCase() === 'websocket';
    if (!esWs || !clave || req.headers['sec-websocket-version'] !== '13') {
        socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        return null;
    }
    socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${aceptar(clave)}`,
        '',
        ''
    ].join('\r\n'));
    return new Conexion(socket, { cabeza });
}

module.exports = { MAXIMO, aceptar, cuadro, Lector, Conexion, abrir, ErrorDeProtocolo };
