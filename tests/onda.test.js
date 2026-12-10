'use strict';
/**
 * La forma de onda: cómo se resume el audio y que la caché devuelva lo mismo.
 *
 * Lo que más importa es lo que falla callado: un trozo del pipe que corta una
 * muestra a la mitad y corre todo lo que sigue un byte —la onda entera se
 * vuelve ruido—, y una escala que aplasta la voz contra el piso.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const onda = require('../engine/onda');
const paths = require('../engine/paths');
const temporal = require('./lib/temporal');

/** Muestras de 16 bits, como las manda ffmpeg. */
function pcm(valores) {
    const b = Buffer.alloc(valores.length * 2);
    valores.forEach((v, i) => b.writeInt16LE(v, i * 2));
    return b;
}

module.exports = async function (t) {
    t.grupo('Forma de onda: el resumen');

    t.test('la escala va en decibeles: silencio abajo, 0 dBFS arriba, la voz en el medio', () => {
        t.eq(onda.aEscala(0), 0);
        t.eq(onda.aEscala(1), 255);
        // −30 dBFS es la mitad de una escala que baja hasta −60.
        const medio = onda.aEscala(Math.pow(10, -30 / 20));
        t.ok(Math.abs(medio - 128) <= 1, `−30 dB cae a la mitad: ${medio}`);
        t.eq(onda.aEscala(Math.pow(10, -80 / 20)), 0, 'debajo del piso es piso');
    });

    t.test('da lo mismo recibir el audio de una vez o de a un byte', () => {
        const muestras = [];
        for (let i = 0; i < 1000; i++) muestras.push(Math.round(Math.sin(i / 7) * 20000));
        const todo = pcm(muestras);

        const deUna = onda.acumulador(80);
        deUna.agregar(todo);
        const a = deUna.terminar();

        const deAUno = onda.acumulador(80);
        for (let i = 0; i < todo.length; i++) deAUno.agregar(todo.subarray(i, i + 1));
        const b = deAUno.terminar();

        t.deep(Array.from(b.pico), Array.from(a.pico), 'los picos');
        t.deep(Array.from(b.rms), Array.from(a.rms), 'y los RMS');
        t.eq(a.pico.length, Math.ceil(1000 / 80), 'el último balde, aunque esté incompleto');
    });

    t.test('el pico y el RMS dicen cosas distintas', () => {
        // Un golpe solo en un balde de silencio: pico alto, RMS bajo. Es lo que
        // distingue un clic de una palabra.
        const acc = onda.acumulador(80);
        const muestras = new Array(80).fill(0);
        muestras[40] = 32767;
        acc.agregar(pcm(muestras));
        const { pico, rms } = acc.terminar();
        t.eq(pico[0], 255);
        t.ok(rms[0] < pico[0] - 40, `el RMS queda muy por debajo: ${rms[0]}`);
    });

    t.test('la caché devuelve exactamente lo que se guardó, y descarta lo roto', () => {
        const dir = temporal.carpeta('onda-cache');
        const destino = path.join(dir, 'clase.onda');
        const guardada = { porSegundo: 200, pico: Uint8Array.from([1, 2, 255]), rms: Uint8Array.from([0, 1, 200]) };
        onda.escribir(destino, guardada);
        const leida = onda.leer(destino);
        t.eq(leida.porSegundo, 200);
        t.deep(Array.from(leida.pico), [1, 2, 255]);
        t.deep(Array.from(leida.rms), [0, 1, 200]);

        fs.writeFileSync(destino, Buffer.from([200, 0, 0, 0, 9]));
        t.eq(onda.leer(destino), null, 'una escritura cortada se vuelve a calcular');
    });

    t.test('la clave cambia si el render se rehace con el mismo nombre', () => {
        const dir = temporal.carpeta('onda-clave');
        const video = path.join(dir, 'Clase 01 v2.mp4');
        fs.writeFileSync(video, 'uno');
        const antes = onda.rutaDeCache(video, dir);
        fs.writeFileSync(video, 'otro contenido');
        t.ok(onda.rutaDeCache(video, dir) !== antes);
        t.eq(onda.rutaDeCache(path.join(dir, 'no-esta.mp4'), dir), null);
    });

    t.grupo('Forma de onda: con ffmpeg');

    const ffmpeg = paths.ffmpeg().path;
    if (!ffmpeg) {
        t.saltear('la onda de un render', 'no hay ffmpeg en esta máquina');
        return;
    }

    const dir = temporal.carpeta('onda-ffmpeg');
    const video = path.join(dir, 'Clase 01 v1.m4a');
    // Un segundo de tono a −6 dBFS y un segundo de silencio.
    execFileSync(ffmpeg, [
        '-nostdin', '-v', 'error', '-y',
        '-f', 'lavfi', '-i', "aevalsrc='if(lt(t,1),0.5*sin(2*PI*440*t),0)':s=48000:d=2",
        '-c:a', 'aac', video
    ]);
    const cache = temporal.carpeta('onda-ffmpeg-cache');

    t.test('se ve dónde hay voz y dónde silencio', async () => {
        const r = await onda.calcular(video, { carpeta: cache });
        t.eq(r.ok, true, r.error);
        t.eq(r.porSegundo, onda.POR_SEGUNDO);
        const n = r.pico.length;
        t.ok(Math.abs(n - 2 * onda.POR_SEGUNDO) <= onda.POR_SEGUNDO / 10, `dos segundos de baldes: ${n}`);
        const enElTono = r.rms[Math.round(n * 0.25)];
        const enElSilencio = r.rms[Math.round(n * 0.75)];
        // −6 dB de pico son unos −9 dB de RMS: arriba de los tres cuartos de la escala.
        t.ok(enElTono > 190, `el tono se ve: ${enElTono}`);
        t.ok(enElSilencio < 20, `el silencio no: ${enElSilencio}`);
    });

    t.test('la segunda vez sale de la caché', async () => {
        const r = await onda.calcular(video, { carpeta: cache });
        t.eq(r.ok, true);
        t.eq(r.reusada, true);
    });
};
