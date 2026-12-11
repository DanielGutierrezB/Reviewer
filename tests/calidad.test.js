'use strict';
/**
 * Qué video se le manda a un iPad: el original si la red alcanza para ESE
 * render, la versión liviana si no, y el proxy cuando Safari no abre el códec.
 *
 * Los pesos son los de los renders medidos: la clase 01 son 12,4 Mbps y la 03
 * son 7,6. La regla tiene que tratarlos distinto con la misma red, que es por
 * qué es relativa al archivo y no un número fijo.
 */

const fs = require('fs');

const probe = require('../engine/media-probe');
const proxy = require('../engine/proxy');
const temporal = require('./lib/temporal');

module.exports = async function (t) {
    t.grupo('Qué se manda por la red');

    const CLASE_01 = 12400;
    const CLASE_03 = 7600;
    const manda = p => proxy.queMandar({ eleccion: 'auto', nativo: true, kbpsOriginal: CLASE_01, ...p }).manda;

    t.test('con red de sobra va el original', () => {
        t.eq(manda({ caudalKbps: 80000 }), 'original');
    });

    t.test('con red justa para el archivo pero sin margen, la liviana', () => {
        // 15 Mbps alcanzan para 12,4 en el papel, y se traban en cuanto el
        // wifi baja un poco.
        t.eq(manda({ caudalKbps: 15000 }), 'liviana');
    });

    t.test('el margen es de una vez y media el peso de ese render', () => {
        const justo = CLASE_01 * proxy.MARGEN_RED;
        t.eq(manda({ caudalKbps: justo }), 'original', 'en el borde, alcanza');
        t.eq(manda({ caudalKbps: justo - 1 }), 'liviana', 'un kbps menos, no');
    });

    t.test('la misma red alcanza para un render y no para otro', () => {
        t.eq(manda({ caudalKbps: 15000, kbpsOriginal: CLASE_03 }), 'original', 'la 03 pesa 7,6');
        t.eq(manda({ caudalKbps: 15000, kbpsOriginal: CLASE_01 }), 'liviana', 'la 01 pesa 12,4');
    });

    t.test('sin medición, la liviana', () => {
        for (const caudalKbps of [null, undefined, 0, -5, NaN, 'mucho']) {
            t.eq(manda({ caudalKbps }), 'liviana', `con ${String(caudalKbps)}`);
        }
    });

    t.test('sin el peso del render, la liviana', () => {
        for (const kbpsOriginal of [null, undefined, 0]) {
            t.eq(manda({ caudalKbps: 500000, kbpsOriginal }), 'liviana', `con ${String(kbpsOriginal)}`);
        }
    });

    t.test('lo que Safari no abre no se manda crudo, ni con la mejor red', () => {
        const r = proxy.queMandar({ caudalKbps: 500000, eleccion: 'auto', nativo: false, kbpsOriginal: 150000, kbpsProxy: 9000 });
        t.eq(r.manda, 'proxy', 'con buena red, el proxy normal');
        t.eq(proxy.queMandar({ caudalKbps: 8000, eleccion: 'auto', nativo: false, kbpsOriginal: 150000, kbpsProxy: 9000 }).manda,
            'liviana', 'con red floja, la liviana');
    });

    t.test('el proxy se compara con lo que pesa él, no el original', () => {
        // Un ProRes de 150 Mbps no cruza nada, y su proxy de 9 sí.
        t.eq(proxy.queMandar({ caudalKbps: 20000, nativo: false, kbpsOriginal: 150000, kbpsProxy: 9000 }).manda, 'proxy');
    });

    t.test('mientras el proxy no existe se supone pesado', () => {
        const supuesto = proxy.PROXY_SUPUESTO_KBPS * proxy.MARGEN_RED;
        t.eq(proxy.queMandar({ caudalKbps: supuesto - 1, nativo: false, kbpsOriginal: 150000, kbpsProxy: null }).manda, 'liviana');
        t.eq(proxy.queMandar({ caudalKbps: supuesto, nativo: false, kbpsOriginal: 150000, kbpsProxy: null }).manda, 'proxy');
    });

    t.test('lo que elige el editor gana sobre la medición', () => {
        t.eq(manda({ caudalKbps: 500000, eleccion: 'liviana' }), 'liviana', 'la liviana con red de sobra');
        t.eq(manda({ caudalKbps: 1000, eleccion: 'original' }), 'original', 'el original con red floja');
        t.eq(manda({ caudalKbps: null, eleccion: 'original' }), 'original', 'y sin medición');
    });

    t.test('pero ni eligiéndolo se manda crudo lo que Safari no abre', () => {
        const r = proxy.queMandar({ caudalKbps: 1000, eleccion: 'original', nativo: false, kbpsOriginal: 150000 });
        t.eq(r.manda, 'proxy');
        t.tiene(r.motivo, 'Safari', 'y dice por qué');
    });

    t.test('una elección que no existe es automático', () => {
        for (const eleccion of [undefined, null, 'maxima', 42]) {
            const r = proxy.queMandar({ caudalKbps: 80000, eleccion, nativo: true, kbpsOriginal: CLASE_01 });
            t.eq(r.eleccion, 'auto', String(eleccion));
            t.eq(r.manda, 'original');
        }
    });

    t.test('el motivo dice cuánto dio la red y cuánto hacía falta', () => {
        const r = proxy.queMandar({ caudalKbps: 15000, eleccion: 'auto', nativo: true, kbpsOriginal: CLASE_01 });
        t.tiene(r.motivo, '15,0 Mbps');
        t.tiene(r.motivo, '18,6 Mbps');
    });

    t.grupo('Qué abre Safari tal cual');

    t.test('H.264 de 8 bits con AAC, sí', () => {
        t.eq(proxy.abreSafari(temporal.media()), true);
        t.eq(proxy.abreSafari(temporal.media({ conAudio: false, audioCodec: null })), true, 'sin audio también');
        t.eq(proxy.abreSafari(temporal.media({ audioCodec: 'mp3' })), true);
    });

    t.test('lo que el reproductor de la Mac abre y Safari no siempre, no', () => {
        // HEVC con `hev1`, VP9 o AV1 según el aparato, Vorbis nunca: desde la
        // Mac no se sabe qué iPhone pregunta.
        for (const codec of ['hevc', 'vp9', 'av1', 'vp8', 'theora']) {
            t.eq(proxy.abreSafari(temporal.media({ codec })), false, codec);
        }
        for (const audioCodec of ['opus', 'vorbis', 'flac']) {
            t.eq(proxy.abreSafari(temporal.media({ audioCodec })), false, audioCodec);
        }
    });

    t.test('lo que necesita proxy en la Mac, tampoco', () => {
        t.eq(proxy.abreSafari(temporal.media({ codec: 'prores' })), false);
        t.eq(proxy.abreSafari(temporal.media({ pixFmt: 'yuv420p10le' })), false, 'H.264 de 10 bits');
        t.eq(proxy.abreSafari({ ok: false }), false);
        t.eq(proxy.abreSafari(null), false);
    });

    t.grupo('El peso de un render');

    t.test('el que dice ffprobe, en kilobits', () => {
        t.eq(probe.kbpsDe({ bit_rate: '12412345' }, 0, 0), 12412);
    });

    t.test('si ffprobe no lo dice, del tamaño y la duración', () => {
        // 93 MB en 60 s son 12,4 Mbps.
        t.eq(probe.kbpsDe({}, 93_000_000, 60), 12400);
        t.eq(probe.kbpsDe(null, 93_000_000, 60), 12400);
    });

    t.test('sin datos, no se inventa', () => {
        t.eq(probe.kbpsDe({}, 0, 60), null);
        t.eq(probe.kbpsDe({}, 1000, 0), null);
    });

    t.test('el de un proxy ya hecho, por su tamaño', () => {
        const dir = temporal.carpeta('peso-proxy');
        const ruta = temporal.archivo(dir, 'x.mp4', Buffer.alloc(125_000));
        t.eq(proxy.kbpsDeArchivo(ruta, 1), 1000);
        t.eq(proxy.kbpsDeArchivo(ruta, 0), null, 'sin duración');
        t.eq(proxy.kbpsDeArchivo(null, 10), null, 'sin proxy');
        fs.rmSync(ruta);
        t.eq(proxy.kbpsDeArchivo(ruta, 10), null, 'un proxy que ya no está');
    });

    t.grupo('Cuánto da la red');

    const { caudalKbps } = await import('../src/js/calidad.js');

    t.test('se cuenta desde que pasó el arranque, no desde el pedido', () => {
        // 4 MB: los primeros 256 KB tardaron 200 ms —la vuelta del pedido y
        // el arranque de TCP— y el resto, 1,5 s.
        const marca = { t: 200, bytes: 256 * 1024 };
        const bytes = 4 * 1024 * 1024;
        const kbps = caudalKbps({ inicio: 0, fin: 1700, bytes, marca });
        t.eq(kbps, Math.round(((bytes - marca.bytes) * 8) / 1500));
        t.ok(kbps > caudalKbps({ inicio: 0, fin: 1700, bytes, marca: null }), 'que es más que contando la latencia');
    });

    t.test('sin marca, o con una ventana demasiado corta, se cuenta todo', () => {
        t.eq(caudalKbps({ inicio: 0, fin: 1000, bytes: 125_000, marca: null }), 1000);
        t.eq(caudalKbps({ inicio: 0, fin: 100, bytes: 1_250_000, marca: { t: 90, bytes: 1_000_000 } }), 100000,
            '10 ms de ventana son ruido');
    });

    t.test('sin bytes o sin tiempo no hay medición', () => {
        t.eq(caudalKbps({ inicio: 0, fin: 1000, bytes: 0 }), null);
        t.eq(caudalKbps({ inicio: 50, fin: 50, bytes: 1000 }), null);
    });
};
