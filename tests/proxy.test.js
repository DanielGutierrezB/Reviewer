'use strict';
/**
 * Cuándo hay que convertir un render para poder verlo.
 *
 * Es una decisión que, mal tomada, se ve como una pantalla negra sin error:
 * Chromium carga el ProRes, dura lo que tiene que durar y no muestra un cuadro.
 */

const fs = require('fs');
const path = require('path');

const copias = require('../engine/copias');
const onda = require('../engine/onda');
const proxy = require('../engine/proxy');
const temporal = require('./lib/temporal');

module.exports = function (t) {
    t.grupo('Proxy');

    t.test('un H.264 normal se reproduce tal cual', () => {
        t.eq(proxy.haceFalta(temporal.media()).hace, false);
    });

    t.test('ProRes, DNxHD y MJPEG hay que convertirlos', () => {
        for (const codec of ['prores', 'dnxhd', 'mjpeg']) {
            const r = proxy.haceFalta(temporal.media({ codec }));
            t.eq(r.hace, true, codec);
            t.tiene(r.motivo, codec.toUpperCase(), 'y se dice por qué, que es lo que lee el editor');
        }
    });

    t.test('un HEVC 4:2:0 se reproduce directo, de 8 o de 10 bits', () => {
        // Electron lo decodifica con el hardware del Mac. Convertirlo eran
        // minutos de barra de carga para nada.
        t.eq(proxy.haceFalta(temporal.media({ codec: 'hevc', pixFmt: 'yuv420p' })).hace, false, '8 bits');
        t.eq(proxy.haceFalta(temporal.media({ codec: 'hevc', pixFmt: 'yuv420p10le' })).hace, false, '10 bits');
    });

    t.test('un HEVC 4:2:2 se sigue convirtiendo', () => {
        // El M1 base no lo decodifica por hardware, y la app se instala en
        // cualquier Mac con Apple Silicon.
        const r = proxy.haceFalta(temporal.media({ codec: 'hevc', pixFmt: 'yuv422p10le' }));
        t.eq(r.hace, true);
        t.tiene(r.motivo, 'yuv422p10le');
    });

    t.test('el H.264 de 10 bits se sigue convirtiendo aunque el HEVC no', () => {
        // La excepción de los 10 bits es del HEVC, no de todos.
        t.eq(proxy.haceFalta(temporal.media({ codec: 'h264', pixFmt: 'yuv420p10le' })).hace, true);
    });

    t.test('VP9 y AV1 sí se reproducen', () => {
        for (const codec of ['vp9', 'av1', 'vp8']) {
            t.eq(proxy.haceFalta(temporal.media({ codec })).hace, false, codec);
        }
    });

    t.test('un H.264 de 10 bits también hay que convertirlo', () => {
        // Es H.264 y no se reproduce igual: Chromium solo trae 8 bits y 4:2:0.
        t.eq(proxy.haceFalta(temporal.media({ pixFmt: 'yuv420p10le' })).hace, true);
        t.eq(proxy.haceFalta(temporal.media({ pixFmt: 'yuv422p' })).hace, true);
        t.eq(proxy.haceFalta(temporal.media({ pixFmt: 'yuvj420p' })).hace, false, 'el de rango completo sí anda');
    });

    t.test('un audio que no se puede abrir también manda a convertir', () => {
        const r = proxy.haceFalta(temporal.media({ audioCodec: 'pcm_s24le' }));
        t.eq(r.hace, true);
        t.tiene(r.motivo, 'audio');
    });

    t.test('un archivo que no se pudo medir no se convierte', () => {
        t.eq(proxy.haceFalta({ ok: false, error: 'x' }).hace, false, 'no hay nada que decidir');
        t.eq(proxy.haceFalta(null).hace, false);
    });

    t.grupo('Proxy: dónde cae y con qué');

    t.test('el proxy NO va al lado del render', () => {
        const dir = temporal.carpeta('proxy');
        const ruta = temporal.archivo(dir, 'Clase 01 v1.mov');
        const destino = proxy.rutaDeProxy(ruta);
        t.ok(!destino.startsWith(dir), 'la carpeta del editor es lo que esta app promete no ensuciar');
        t.tiene(destino, 'Caches');
    });

    t.test('la clave cambia si el archivo cambió', () => {
        const dir = temporal.carpeta('proxy');
        const ruta = temporal.archivo(dir, 'Clase 01 v1.mov', 'uno');
        const antes = proxy.rutaDeProxy(ruta);
        temporal.archivo(dir, 'Clase 01 v1.mov', 'otro contenido más largo');
        t.ok(proxy.rutaDeProxy(ruta) !== antes, 'Claude rehace una versión con el mismo nombre todo el tiempo');
    });

    t.test('el «antes» de Audio Pro va a la misma caché, con su propia clave', () => {
        // En la misma carpeta para que «Vaciar los videos preparados» se lo
        // lleve, y con la huella del render procesado para que volver a
        // procesarlo, o volver al original, lo deje de encontrar solo.
        const dir = temporal.carpeta('proxy-antes');
        const ruta = temporal.archivo(dir, 'Clase 01 v4.mp4', 'procesado');
        const antes = proxy.rutaDeAntes(ruta);
        t.eq(path.dirname(antes), proxy.carpetaCache());
        t.ok(antes !== proxy.rutaDeProxy(ruta), 'no pisa al proxy del mismo render');
        temporal.archivo(dir, 'Clase 01 v4.mp4', 'de vuelta al original, con otro largo');
        t.ok(proxy.rutaDeAntes(ruta) !== antes);
    });

    t.test('las copias de un render son el proxy, el «antes» y la onda, y se piden antes de tocarlo', () => {
        // Las piden los dos caminos que cambian o tiran un render —Audio Pro
        // y la papelera—: una cuarta copia que se olvide en uno de los dos
        // deja gigas huérfanos.
        const dir = temporal.carpeta('copias');
        const ruta = temporal.archivo(dir, 'Clase 01 v4.mp4', 'procesado');
        const lista = copias.de(ruta);
        t.deep(lista, [proxy.rutaDeProxy(ruta), proxy.rutaDeAntes(ruta), onda.rutaDeCache(ruta)]);
        fs.rmSync(ruta);
        t.deep(copias.de(ruta), [], 'con el render ido ya no se puede saber cuáles eran');
    });

    t.test('tirar las copias borra cada una y no se queja de las que no estaban', () => {
        const dir = temporal.carpeta('copias-tirar');
        const una = temporal.archivo(dir, 'a.mp4');
        const otra = temporal.archivo(dir, 'a.onda');
        copias.tirar([una, path.join(dir, 'no-esta.antes.mp4'), otra]);
        t.deep(fs.readdirSync(dir), []);
    });

    t.test('un 4K se escala; un 1080 no', () => {
        const grande = proxy.argumentos('/a.mov', '/b.mp4', temporal.media({ anchoReal: 3840, alto: 2160 }));
        t.tiene(grande.join(' '), 'scale=1920:-2', 'el -2 evita un alto impar, que no es codificable');
        const chico = proxy.argumentos('/a.mov', '/b.mp4', temporal.media());
        t.noTiene(chico.join(' '), 'scale=');
    });

    t.test('sale con el índice adelante, para poder saltar enseguida', () => {
        t.tiene(proxy.argumentos('/a.mov', '/b.mp4', temporal.media()).join(' '), '+faststart');
    });
};
