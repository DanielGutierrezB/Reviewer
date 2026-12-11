'use strict';
/**
 * Cuándo hay que convertir un render para poder verlo.
 *
 * Es una decisión que, mal tomada, se ve como una pantalla negra sin error:
 * Chromium carga el ProRes, dura lo que tiene que durar y no muestra un cuadro.
 *
 * Y la versión liviana, que se arma por el peso y no por el códec: lo que
 * importa de ella es lo que no se ve en la ventana local —el bitrate y cada
 * cuánto hay un cuadro clave—, así que se mide con ffprobe sobre un video real.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const copias = require('../engine/copias');
const onda = require('../engine/onda');
const paths = require('../engine/paths');
const probe = require('../engine/media-probe');
const proxy = require('../engine/proxy');
const temporal = require('./lib/temporal');

module.exports = async function (t) {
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

    t.test('las copias de un render son el proxy, el «antes», la liviana y la onda, y se piden antes de tocarlo', () => {
        // Las piden los dos caminos que cambian o tiran un render —Audio Pro
        // y la papelera—: una quinta copia que se olvide en uno de los dos
        // deja gigas huérfanos.
        const dir = temporal.carpeta('copias');
        const ruta = temporal.archivo(dir, 'Clase 01 v4.mp4', 'procesado');
        const lista = copias.de(ruta);
        t.deep(lista, [proxy.rutaDeProxy(ruta), proxy.rutaDeAntes(ruta), proxy.rutaDeLiviano(ruta), onda.rutaDeCache(ruta)]);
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

    t.grupo('Versión liviana: la que viaja por el tailnet');

    t.test('entra en 960x540, y un vertical en 540x960', () => {
        t.deep(proxy.medidaLiviana(temporal.media()), { ancho: 960, alto: 540 });
        t.deep(proxy.medidaLiviana(temporal.media({ anchoReal: 3840, alto: 2160 })), { ancho: 960, alto: 540 });
        // Acostado quedaría en 304x540, ilegible en el celular.
        t.deep(proxy.medidaLiviana(temporal.media({ anchoReal: 1080, alto: 1920 })), { ancho: 540, alto: 960 });
    });

    t.test('nunca agranda, y siempre da medidas pares', () => {
        t.deep(proxy.medidaLiviana(temporal.media({ anchoReal: 640, alto: 360 })), { ancho: 640, alto: 360 });
        // Un alto impar no es codificable en yuv420p, y se descubre al final.
        const raro = proxy.medidaLiviana(temporal.media({ anchoReal: 1440, alto: 1080 }));
        t.eq(raro.ancho % 2, 0);
        t.eq(raro.alto % 2, 0);
        t.eq(raro.alto, 540);
    });

    t.test('un anamórfico se achica según lo que se MUESTRA', () => {
        // 1440x1080 de píxeles que se ven como 1920x1080.
        t.deep(proxy.medidaLiviana(temporal.media({ ancho: 1440, anchoReal: 1920, alto: 1080 })), { ancho: 960, alto: 540 });
        t.tiene(proxy.argumentosLiviano('/a.mov', '/b.mp4', temporal.media()).join(' '), 'setsar=1');
    });

    t.test('el GOP es de medio segundo, cuente los cuadros que cuente', () => {
        t.eq(proxy.LIVIANO_GOP_SEGUNDOS, 0.5, 'el paso de cuadro en un iPad depende de este número');
        t.eq(proxy.cuadrosPorClave(temporal.media({ fps: 30 })), 15);
        t.eq(proxy.cuadrosPorClave(temporal.media({ fps: 60 })), 30);
        t.eq(proxy.cuadrosPorClave(temporal.media({ fps: 24000 / 1001 })), 12);
        t.eq(proxy.cuadrosPorClave(null), 15, 'sin medir, como si fuera de 30');
    });

    t.test('los argumentos: tope de bitrate, GOP fijo sin claves por corte de plano, índice adelante', () => {
        const args = proxy.argumentosLiviano('/a.mov', '/b.mp4', temporal.media({ fps: 25 })).join(' ');
        t.tiene(args, '-crf 26');
        t.tiene(args, `-maxrate ${proxy.LIVIANO_TOPE_KBPS}k`);
        t.tiene(args, '-bufsize ');
        t.tiene(args, '-g 13 -keyint_min 13');
        t.tiene(args, '-sc_threshold 0');
        t.tiene(args, '-b:a 128k');
        t.tiene(args, '+faststart');
    });

    t.test('va a la misma carpeta que el proxy, con la misma huella y su propio sufijo', () => {
        const dir = temporal.carpeta('liviano-ruta');
        const ruta = temporal.archivo(dir, 'Clase 01 v1.mp4', 'uno');
        const liviano = proxy.rutaDeLiviano(ruta);
        // La misma carpeta es lo que hace que el peso de Ajustes la cuente y
        // que «Vaciar los videos preparados» se la lleve.
        t.eq(path.dirname(liviano), proxy.carpetaCache());
        t.ok(liviano.endsWith('.liviano.mp4'));
        t.ok(![proxy.rutaDeProxy(ruta), proxy.rutaDeAntes(ruta)].includes(liviano), 'no pisa al proxy ni al «antes»');
        t.eq(liviano.replace(/\.liviano\.mp4$/, ''), proxy.rutaDeProxy(ruta).replace(/\.mp4$/, ''));
        temporal.archivo(dir, 'Clase 01 v1.mp4', 'otro contenido más largo');
        t.ok(proxy.rutaDeLiviano(ruta) !== liviano, 'un render rehecho no sirve la liviana del de antes');
    });

    t.test('la onda saca su clave de la misma cuenta que el proxy', () => {
        // Si la caché pasa a un disco compartido, dos Macs tienen que llegar a
        // la misma clave para el mismo render, y eso solo es seguro si la
        // cuenta está en un solo lugar.
        const dir = temporal.carpeta('liviano-huella');
        const ruta = temporal.archivo(dir, 'Clase 02 v3.mp4', 'algo');
        t.eq(path.basename(onda.rutaDeCache(ruta, dir), '.onda'), path.basename(proxy.rutaDeProxy(ruta), '.mp4'));
    });

    t.grupo('Versión liviana: con ffmpeg');

    const ffmpeg = paths.ffmpeg().path;
    const ffprobe = paths.ffprobe().path;
    if (!ffmpeg || !ffprobe) {
        t.saltear('la versión liviana de un render', 'no hay ffmpeg en esta máquina');
        return;
    }

    // Tres segundos de 1080p30 con ruido —que no se deja comprimir, así que sin
    // tope la liviana pasaría los 6 Mbps— y un corte de plano seco a 1,3 s, que
    // es donde x264 metería un clave de más si lo dejaran. El ruido se hace a
    // 960x540 y se agranda por vecino: hecho a 1080 se promedia al achicar y
    // la imagen vuelve a ser fácil.
    const dir = temporal.carpeta('liviano-ffmpeg');
    const render = path.join(dir, 'Clase 05 v2.mp4');
    const ruido = 'noise=alls=20:allf=t,scale=1920:1080:flags=neighbor';
    execFileSync(ffmpeg, [
        '-nostdin', '-v', 'error', '-y',
        '-f', 'lavfi', '-i',
        `testsrc2=s=960x540:r=30:d=1.3,${ruido}[a];smptebars=s=960x540:r=30:d=1.7,${ruido}[b];[a][b]concat=n=2:v=1:a=0`,
        '-f', 'lavfi', '-i', 'sine=f=440:d=3',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-shortest', render
    ]);
    const cache = temporal.carpeta('liviano-ffmpeg-cache');
    const media = await probe.medir(render);
    const medirLiviano = (ruta, ...args) => execFileSync(ffprobe, ['-v', 'error', ...args, ruta]).toString();
    let hecha = null;

    t.test('dos pedidos a la vez esperan el mismo ffmpeg, y sale a 960x540', async () => {
        const una = proxy.armarLiviano(render, media, null, { carpeta: cache });
        const otra = proxy.armarLiviano(render, media, null, { carpeta: cache });
        t.ok(una === otra, 'dos ffmpeg sobre el mismo destino es como se corrompe un archivo');
        hecha = await una;
        t.eq(hecha.ok, true, hecha.error);
        t.eq(hecha.reusado, false);
        t.eq(hecha.ruta, proxy.rutaDeLiviano(render, cache));
        t.deep(fs.readdirSync(cache), [path.basename(hecha.ruta)], 'sin temporales colgados');
        const v = JSON.parse(medirLiviano(hecha.ruta, '-select_streams', 'v:0', '-show_entries',
            'stream=codec_name,width,height,pix_fmt,sample_aspect_ratio', '-of', 'json')).streams[0];
        t.deep([v.codec_name, v.width, v.height, v.pix_fmt], ['h264', 960, 540, 'yuv420p']);
        const a = JSON.parse(medirLiviano(hecha.ruta, '-select_streams', 'a:0', '-show_entries',
            'stream=codec_name', '-of', 'json')).streams[0];
        t.eq(a.codec_name, 'aac');
    });

    t.test('el bitrate queda topeado cerca de 2,5 Mbps aunque la imagen no se deje comprimir', () => {
        const original = media.bytes * 8 / media.duracion;
        t.ok(original > 4 * proxy.LIVIANO_TOPE_KBPS * 1000, `el render de prueba tiene que pasar de largo el tope: ${original}`);
        const total = fs.statSync(hecha.ruta).size * 8 / media.duracion;
        // En tres segundos se nota el búfer inicial del VBV, que en una clase
        // de quince minutos se diluye: de ahí el margen.
        t.ok(total < 2.5e6 * 1.15, `${(total / 1e6).toFixed(2)} Mbps`);
        t.ok(total > 1.5e6, `topea, no se queda corto: ${(total / 1e6).toFixed(2)} Mbps`);
    });

    t.test('hay un cuadro clave cada medio segundo, también a través del corte de plano', () => {
        const claves = medirLiviano(hecha.ruta, '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0')
            .trim().split('\n')
            .map(l => l.split(','))
            .filter(([, flags]) => flags && flags.includes('K'))
            .map(([pts]) => Number(pts));
        t.eq(claves.length, 6, `tres segundos son seis GOPs: ${claves.join(' ')}`);
        claves.forEach((pts, i) => t.cerca(pts, i * 0.5, 1 / 60, `el clave ${i}`));
    });

    t.test('la segunda vez se reusa, sin volver a convertir', async () => {
        const antes = fs.statSync(hecha.ruta).mtimeMs;
        const r = await proxy.armarLiviano(render, media, null, { carpeta: cache });
        t.eq(r.ok, true);
        t.eq(r.reusado, true);
        t.eq(r.ruta, hecha.ruta);
        t.eq(fs.statSync(hecha.ruta).mtimeMs, antes, 'el archivo es el mismo, no uno nuevo');
    });

    t.test('un render que cambió arma otra, no sirve la vieja', async () => {
        t.ok(fs.existsSync(hecha.ruta), 'la vieja está, y aun así no se usa');
        const ahora = new Date();
        fs.utimesSync(render, ahora, new Date(ahora.getTime() + 5000));
        const r = await proxy.armarLiviano(render, media, null, { carpeta: cache });
        t.eq(r.ok, true, r.error);
        t.eq(r.reusado, false);
        t.ok(r.ruta !== hecha.ruta);
        hecha = r;
    });

    t.test('copias.de() la incluye para tirarla, y la caché la cuenta y la vacía', () => {
        t.ok(copias.de(render).map(f => path.basename(f)).includes(path.basename(hecha.ruta)));
        const p = proxy.peso(cache);
        t.eq(p.archivos, 2, 'la de antes y la de ahora');
        t.ok(p.bytes >= fs.statSync(hecha.ruta).size);
        t.eq(proxy.vaciar(cache).ok, true);
        t.eq(fs.existsSync(hecha.ruta), false);
        t.deep(proxy.peso(cache), { bytes: 0, archivos: 0 });
        // El render de ruido son 15 MB: no se espera a la próxima corrida.
        fs.rmSync(dir, { recursive: true, force: true });
    });
};
