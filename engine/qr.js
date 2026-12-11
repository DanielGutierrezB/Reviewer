'use strict';
/**
 * qr.js — El código QR de la dirección, para apuntarle con el teléfono.
 *
 * Tipear `http://100.126.222.52:4810/` en el teclado de un iPad es la clase de
 * cosa que hace que nadie use una función. El QR lo arregla, y escribirlo acá
 * sale más barato que la alternativa: la app no tiene dependencias de runtime
 * fuera de Electron y los binarios, y una librería entera para dibujar un
 * cuadrado de 25 × 25 hubiera sido la primera.
 *
 * Es el QR de la norma (ISO/IEC 18004) recortado a lo que hace falta: modo
 * byte, corrección M —aguanta un 15 % de daño, de sobra para una pantalla— y
 * versiones 1 a 10, que llegan a 213 bytes. Una dirección del tailnet con su
 * puerto son unos 26; con el nombre de MagicDNS, unos 60. Sigue de cerca el
 * generador de Project Nayuki, que es la referencia más leída: las tablas y el
 * orden de los pasos son los suyos.
 */

/** Por versión (índice 1 a 10), para el nivel M. */
const ECC_POR_BLOQUE = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOQUES = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const VERSION_MAXIMA = 10;
/** Los dos bits del nivel M en la información de formato. */
const BITS_NIVEL_M = 0;

// ─── Reed-Solomon sobre GF(256) ───────────────────────────────────────

function multiplicar(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11d);
        z ^= ((y >>> i) & 1) * x;
    }
    return z;
}

function divisor(grado) {
    const r = new Array(grado).fill(0);
    r[grado - 1] = 1;
    let raiz = 1;
    for (let i = 0; i < grado; i++) {
        for (let j = 0; j < r.length; j++) {
            r[j] = multiplicar(r[j], raiz);
            if (j + 1 < r.length) r[j] ^= r[j + 1];
        }
        raiz = multiplicar(raiz, 0x02);
    }
    return r;
}

/** Los bytes de corrección de un bloque. */
function correccion(datos, grado) {
    const div = divisor(grado);
    const r = new Array(grado).fill(0);
    for (const b of datos) {
        const factor = b ^ r.shift();
        r.push(0);
        div.forEach((coef, i) => { r[i] ^= multiplicar(coef, factor); });
    }
    return r;
}

// ─── Capacidad ────────────────────────────────────────────────────────

/** Módulos que quedan para datos y corrección, sin los patrones fijos. */
function modulosCrudos(version) {
    let r = (16 * version + 128) * version + 64;
    if (version >= 2) {
        const alineados = Math.floor(version / 7) + 2;
        r -= (25 * alineados - 10) * alineados - 55;
        if (version >= 7) r -= 36;
    }
    return r;
}

function bytesDeDatos(version) {
    return Math.floor(modulosCrudos(version) / 8) - ECC_POR_BLOQUE[version] * BLOQUES[version];
}

function posicionesDeAlineacion(version, tamano) {
    if (version === 1) return [];
    const cuantos = Math.floor(version / 7) + 2;
    const paso = Math.floor((version * 8 + cuantos * 3 + 5) / (cuantos * 4 - 4)) * 2;
    const r = [6];
    for (let pos = tamano - 7; r.length < cuantos; pos -= paso) r.splice(1, 0, pos);
    return r;
}

// ─── Los datos: bits, relleno, bloques ───────────────────────────────

function codewords(bytes, version) {
    const bits = [];
    const poner = (valor, largo) => {
        for (let i = largo - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
    };
    poner(0b0100, 4);
    poner(bytes.length, version < 10 ? 8 : 16);
    for (const b of bytes) poner(b, 8);

    const capacidad = bytesDeDatos(version) * 8;
    poner(0, Math.min(4, capacidad - bits.length));
    poner(0, (8 - (bits.length % 8)) % 8);
    for (let relleno = 0xec; bits.length < capacidad; relleno ^= 0xec ^ 0x11) poner(relleno, 8);

    const datos = [];
    for (let i = 0; i < bits.length; i += 8) datos.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    return datos;
}

/** Corta en bloques, le pone a cada uno su corrección y los intercala. */
function intercalar(datos, version) {
    const cuantos = BLOQUES[version];
    const ecc = ECC_POR_BLOQUE[version];
    const crudos = Math.floor(modulosCrudos(version) / 8);
    const cortos = cuantos - (crudos % cuantos);
    const largoCorto = Math.floor(crudos / cuantos);

    const bloques = [];
    for (let i = 0, k = 0; i < cuantos; i++) {
        const largo = largoCorto - ecc + (i < cortos ? 0 : 1);
        const trozo = datos.slice(k, k + largo);
        k += largo;
        const cola = correccion(trozo, ecc);
        // Los bloques cortos llevan un hueco para que todos midan lo mismo al
        // intercalar; el hueco se saltea al leer.
        if (i < cortos) trozo.push(null);
        bloques.push(trozo.concat(cola));
    }

    const salida = [];
    for (let i = 0; i < bloques[0].length; i++) {
        for (const b of bloques) {
            if (b[i] !== null) salida.push(b[i]);
        }
    }
    return salida;
}

// ─── La matriz ────────────────────────────────────────────────────────

const MASCARAS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    x => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
];

class Matriz {
    constructor(version) {
        this.version = version;
        this.tamano = version * 4 + 17;
        this.m = Array.from({ length: this.tamano }, () => new Array(this.tamano).fill(false));
        this.fijo = Array.from({ length: this.tamano }, () => new Array(this.tamano).fill(false));
    }

    fijar(x, y, oscuro) {
        this.m[y][x] = oscuro;
        this.fijo[y][x] = true;
    }

    patronesFijos() {
        const t = this.tamano;
        for (let i = 0; i < t; i++) {
            this.fijar(6, i, i % 2 === 0);
            this.fijar(i, 6, i % 2 === 0);
        }
        for (const [cx, cy] of [[3, 3], [t - 4, 3], [3, t - 4]]) {
            for (let dy = -4; dy <= 4; dy++) {
                for (let dx = -4; dx <= 4; dx++) {
                    const x = cx + dx;
                    const y = cy + dy;
                    const d = Math.max(Math.abs(dx), Math.abs(dy));
                    if (x >= 0 && x < t && y >= 0 && y < t) this.fijar(x, y, d !== 2 && d !== 4);
                }
            }
        }
        const pos = posicionesDeAlineacion(this.version, t);
        const ultimo = pos.length - 1;
        pos.forEach((px, i) => pos.forEach((py, j) => {
            if ((i === 0 && j === 0) || (i === 0 && j === ultimo) || (i === ultimo && j === 0)) return;
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) this.fijar(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
            }
        }));
        this.formato(0);
        this.informacionDeVersion();
    }

    formato(mascara) {
        const datos = (BITS_NIVEL_M << 3) | mascara;
        let resto = datos;
        for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
        const bits = ((datos << 10) | resto) ^ 0x5412;
        const bit = i => ((bits >>> i) & 1) === 1;
        const t = this.tamano;
        for (let i = 0; i <= 5; i++) this.fijar(8, i, bit(i));
        this.fijar(8, 7, bit(6));
        this.fijar(8, 8, bit(7));
        this.fijar(7, 8, bit(8));
        for (let i = 9; i < 15; i++) this.fijar(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) this.fijar(t - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) this.fijar(8, t - 15 + i, bit(i));
        this.fijar(8, t - 8, true);
    }

    informacionDeVersion() {
        if (this.version < 7) return;
        let resto = this.version;
        for (let i = 0; i < 12; i++) resto = (resto << 1) ^ ((resto >>> 11) * 0x1f25);
        const bits = (this.version << 12) | resto;
        for (let i = 0; i < 18; i++) {
            const oscuro = ((bits >>> i) & 1) === 1;
            const a = this.tamano - 11 + (i % 3);
            const b = Math.floor(i / 3);
            this.fijar(a, b, oscuro);
            this.fijar(b, a, oscuro);
        }
    }

    /** Los bytes en zigzag, de a dos columnas, de abajo hacia arriba y vuelta. */
    datos(bytes) {
        const t = this.tamano;
        let i = 0;
        for (let derecha = t - 1; derecha >= 1; derecha -= 2) {
            if (derecha === 6) derecha = 5;
            for (let vert = 0; vert < t; vert++) {
                for (let j = 0; j < 2; j++) {
                    const x = derecha - j;
                    const subiendo = ((derecha + 1) & 2) === 0;
                    const y = subiendo ? t - 1 - vert : vert;
                    if (!this.fijo[y][x] && i < bytes.length * 8) {
                        this.m[y][x] = ((bytes[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
                        i++;
                    }
                }
            }
        }
    }

    enmascarar(mascara) {
        const f = MASCARAS[mascara];
        for (let y = 0; y < this.tamano; y++) {
            for (let x = 0; x < this.tamano; x++) {
                if (!this.fijo[y][x] && f(x, y)) this.m[y][x] = !this.m[y][x];
            }
        }
    }

    /**
     * Cuánto le cuesta leerla a una cámara, con las cuatro reglas de la norma.
     *
     * No cambia que el código sea válido —cualquier máscara se lee—, pero una
     * mala deja manchas parejas o algo con forma de esquina en el medio, y el
     * teléfono tarda más en engancharlo. Con ocho máscaras y a lo sumo 57 × 57
     * módulos, medir todas es instantáneo.
     */
    penalidad() {
        const t = this.tamano;
        const m = this.m;
        let p = 0;
        const linea = leer => {
            let corrida = 1;
            for (let i = 1; i <= t; i++) {
                if (i < t && leer(i) === leer(i - 1)) corrida++;
                else {
                    if (corrida >= 5) p += corrida - 2;
                    corrida = 1;
                }
            }
            const patron = [true, false, true, true, true, false, true];
            for (let i = 0; i + 7 <= t; i++) {
                if (!patron.every((v, k) => leer(i + k) === v)) continue;
                const claro = (desde, hasta) => {
                    for (let k = desde; k < hasta; k++) if (k >= 0 && k < t && leer(k)) return false;
                    return true;
                };
                if (claro(i - 4, i) || claro(i + 7, i + 11)) p += 40;
            }
        };
        for (let y = 0; y < t; y++) linea(x => m[y][x]);
        for (let x = 0; x < t; x++) linea(y => m[y][x]);
        for (let y = 0; y < t - 1; y++) {
            for (let x = 0; x < t - 1; x++) {
                const c = m[y][x];
                if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
            }
        }
        const oscuros = m.reduce((n, fila) => n + fila.filter(Boolean).length, 0);
        const total = t * t;
        p += (Math.ceil(Math.abs(oscuros * 20 - total * 10) / total) - 1) * 10;
        return p;
    }
}

/**
 * La matriz de módulos de un texto.
 *
 * @returns {{version: number, tamano: number, modulos: boolean[][]}} `modulos[y][x]`, `true` es oscuro
 */
function generar(texto) {
    const bytes = [...Buffer.from(String(texto), 'utf8')];
    let version = 1;
    while (version <= VERSION_MAXIMA && 4 + (version < 10 ? 8 : 16) + bytes.length * 8 > bytesDeDatos(version) * 8) version++;
    if (version > VERSION_MAXIMA) throw new Error(`Texto demasiado largo para un QR de versión ${VERSION_MAXIMA}: ${bytes.length} bytes.`);

    const todo = intercalar(codewords(bytes, version), version);
    let mejor = null;
    for (let mascara = 0; mascara < 8; mascara++) {
        const q = new Matriz(version);
        q.patronesFijos();
        q.datos(todo);
        q.enmascarar(mascara);
        q.formato(mascara);
        const p = q.penalidad();
        if (!mejor || p < mejor.p) mejor = { p, q };
    }
    return { version, tamano: mejor.q.tamano, modulos: mejor.q.m };
}

/**
 * El QR como SVG, con su margen blanco de cuatro módulos.
 *
 * Un solo `<path>` y colores como atributos y no como `style`: la ventana corre
 * con `style-src 'self'`, y un estilo en línea no se pintaría.
 */
function svg(texto) {
    const { tamano, modulos } = generar(texto);
    const lado = tamano + 8;
    let d = '';
    modulos.forEach((fila, y) => fila.forEach((oscuro, x) => {
        if (oscuro) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges">`
        + `<rect width="${lado}" height="${lado}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

module.exports = { generar, svg, correccion, bytesDeDatos };
