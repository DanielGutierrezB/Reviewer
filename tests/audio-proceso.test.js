'use strict';
/**
 * Procesar el audio de una clase con Audio Pro: qué se puede, dónde va y qué
 * se da por bueno.
 *
 * Lo que más importa acá es lo que cuesta plata o se entrega mal: una etapa
 * que se saltea y vuelve a subir a Adobe lo que ya estaba pagado, y un
 * resultado que pasa el control sin llevar la voz limpia adentro —suena bien
 * aislado y nadie lo nota hasta que la clase está publicada—.
 */

const fs = require('fs');
const path = require('path');

const proceso = require('../engine/audio-proceso');
const adobe = require('../engine/adobe');
const workspace = require('../engine/workspace');
const temporal = require('./lib/temporal');

/** Una clase como la que devuelve `versiones.escanear`, con lo justo. */
const clase = (nombre, versiones) => ({
    id: nombre.toLowerCase(),
    nombre,
    versiones: versiones.map((v, i) => ({
        n: i + 1,
        archivo: v.archivo,
        ruta: `/x/${v.archivo}`,
        etiqueta: `v${i + 1}`,
        edicion: Boolean(v.edicion),
        media: { duracion: v.duracion || 100 }
    }))
});

const bueno = {
    modo: 2, desfaseSeg: 0.002, duracionAudio: 438.8, duracionVideo: 438.82,
    lufs: -16.1, pico: -2.3, objetivoLufs: -16, picoMaximo: -2
};

module.exports = function (t) {
    t.grupo('Procesar audio: qué clases entran');

    t.test('se ofrece la última versión de cada clase, marcada', () => {
        const dir = temporal.carpeta('audio-candidatas');
        const c = proceso.candidatas([
            clase('Clase 01', [{ archivo: 'Clase 01 v1.mp4' }, { archivo: 'Clase 01 v2.mp4' }]),
            clase('Clase 02', [{ archivo: 'Clase 02 v1.mp4' }])
        ], dir);
        t.deep(c.map(x => x.archivo), ['Clase 01 v2.mp4', 'Clase 02 v1.mp4'], 'la última, no la v1');
        t.deep(c.map(x => x.marcada), [true, true]);
    });

    t.test('una clase ya procesada entra sin marcar, no se saltea', () => {
        // Volver a procesarla es legítimo —se cambió algo y se rehizo— pero
        // tiene que ser una decisión: marcada de entrada gastaría créditos en
        // todo lo que ya estaba hecho.
        const dir = temporal.carpeta('audio-hecha');
        temporal.archivo(dir, path.join(workspace.AUDIO_DIR, 'Clase 01 v2.mp4'));
        const c = proceso.candidatas([clase('Clase 01', [{ archivo: 'Clase 01 v2.mp4' }])], dir);
        t.eq(c[0].hecha, true);
        t.eq(c[0].marcada, false);
        t.eq(c[0].sePuede, true, 'pero se puede volver a procesar');
        t.tiene(c[0].motivo, 'Ya está');
    });

    t.test('una edición sin renderizar no se puede procesar', () => {
        const dir = temporal.carpeta('audio-edicion');
        const c = proceso.candidatas([clase('Clase 03', [{ archivo: 'edit', edicion: true }])], dir);
        t.eq(c[0].sePuede, false);
        t.eq(c[0].marcada, false);
        t.tiene(c[0].motivo, 'sin renderizar');
    });

    t.test('lo oculto del trabajo no se cuenta como procesado', () => {
        // Adentro de `Audio process` vive `.audiopro/`, con los intermedios. Si
        // entrara en la cuenta, una clase a medio procesar figuraría como lista.
        const dir = temporal.carpeta('audio-oculto');
        temporal.archivo(dir, path.join(workspace.AUDIO_DIR, workspace.AUDIO_TRABAJO_DIR, 'clase-01', 'original.wav'));
        t.deep(proceso.archivosProcesados(dir).map(r => path.basename(r)), []);
    });

    t.grupo('Procesar audio: dónde va cada cosa');

    t.test('el resultado se llama igual que el render, en Audio process', () => {
        // El nombre NO lleva sufijo: `… v4 AudioPro.mp4` rompería el agrupado
        // por versión y partiría la clase en dos en la lista.
        const r = proceso.rutas('/cursos/x', 'Clase 03 - Gmail v4.mp4');
        t.eq(r.salida, '/cursos/x/Audio process/Clase 03 - Gmail v4.mp4');
        t.ok(r.trabajo.includes('/Audio process/.audiopro/'), 'y el trabajo va oculto adentro');
        t.ok(r.original.startsWith(r.trabajo) && r.master.startsWith(r.trabajo));
    });

    t.test('dos clases distintas no comparten carpeta de trabajo', () => {
        const a = proceso.rutas('/x', 'Clase 01 v1.mp4');
        const b = proceso.rutas('/x', 'Clase 02 v1.mp4');
        t.ok(a.trabajo !== b.trabajo);
    });

    t.grupo('Procesar audio: retomar sin volver a pagar');

    t.test('se sigue desde la etapa que falta, no desde el principio', () => {
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        t.eq(proceso.siguienteEtapa({ hechas: [] }, r, () => false), 'extraer');
        t.eq(proceso.siguienteEtapa({ hechas: ['extraer'] }, r, () => true), 'adobe');
        t.eq(proceso.siguienteEtapa({ hechas: ['extraer', 'adobe'] }, r, () => true), 'alinear');
        t.eq(proceso.siguienteEtapa({ hechas: proceso.ETAPAS }, r, () => true), null, 'y cuando está todo, nada');
    });

    t.test('una etapa anotada cuyo archivo ya no está se vuelve a hacer', () => {
        // Alguien vació la carpeta de trabajo a mano. Saltear la etapa dejaría
        // a la siguiente leyendo un archivo que no existe.
        const r = proceso.rutas('/x', 'Clase 01 v1.mp4');
        const falta = f => f !== r.original;
        t.eq(proceso.siguienteEtapa({ hechas: ['extraer', 'adobe'] }, r, falta), 'extraer');
    });

    t.test('el estado se guarda y se relee, con el trabajo de Adobe adentro', () => {
        // El `trackId` es lo que evita volver a subir —y volver a pagar— una
        // clase que ya está del otro lado.
        const dir = temporal.carpeta('audio-estado');
        const r = proceso.rutas(dir, 'Clase 01 v1.mp4');
        proceso.guardarEstado(r, { hechas: ['extraer'], trackId: 'abc-123', error: null });
        const leido = proceso.leerEstado(r);
        t.deep(leido.hechas, ['extraer']);
        t.eq(leido.trackId, 'abc-123');
    });

    t.test('un estado ilegible no frena nada: se empieza de cero', () => {
        const dir = temporal.carpeta('audio-estado-roto');
        const r = proceso.rutas(dir, 'Clase 01 v1.mp4');
        fs.mkdirSync(r.trabajo, { recursive: true });
        fs.writeFileSync(r.estado, '{ roto');
        t.deep(proceso.leerEstado(r).hechas, []);
    });

    t.grupo('Procesar audio: el control de calidad');

    t.test('un master bien hecho pasa', () => {
        t.deep(proceso.verificar(bueno), { ok: true, problemas: [] });
    });

    t.test('sin la voz de Adobe no pasa, por bien que suene', () => {
        // `mode 1` es el masterizado solo, sin la pasada de Adobe: es
        // exactamente lo que se vino a buscar y lo único que no se oye faltar.
        const r = proceso.verificar({ ...bueno, modo: 1 });
        t.eq(r.ok, false);
        t.tiene(r.problemas.join(' '), 'no usó la voz de Adobe');
    });

    t.test('un audio corrido no pasa, aunque sea poco', () => {
        // Adobe recorta el silencio del principio; si el alineado falla, el
        // audio suena perfecto solo y no calza con la boca.
        t.eq(proceso.verificar({ ...bueno, desfaseSeg: 0.05 }).ok, false, '50 ms es medio cuadro y medio');
        t.eq(proceso.verificar({ ...bueno, desfaseSeg: -0.004 }).ok, true, 'cuatro milisegundos sí');
    });

    t.test('el audio tiene que durar lo que el video', () => {
        const r = proceso.verificar({ ...bueno, duracionAudio: 430 });
        t.eq(r.ok, false);
        t.tiene(r.problemas.join(' '), 'dura');
    });

    t.test('el volumen y el pico son los del preset', () => {
        t.eq(proceso.verificar({ ...bueno, lufs: -13 }).ok, false, 'tres LU de más');
        t.eq(proceso.verificar({ ...bueno, lufs: -16.8 }).ok, true, 'menos de uno pasa');
        t.eq(proceso.verificar({ ...bueno, pico: -0.4 }).ok, false, 'un pico por encima del tope');
    });

    t.grupo('La sesión de Adobe, compartida con el panel de Premiere');

    t.test('los archivos son los del panel, en el home', () => {
        // Si cambiaran, iniciar sesión en una herramienta dejaría de servir en
        // la otra, que es justo lo que se eligió evitar.
        t.ok(adobe.archivoToken().endsWith('/.adobe-podcast-premiere-token'));
        t.ok(adobe.archivoLimite().endsWith('/.adobe-podcast-premiere-limit'));
    });

    t.test('un token a medio pegar no se toma por bueno', () => {
        t.eq(adobe.pareceToken('eyJhbGciOiJSUzI1NiJ9.abc.def'), true);
        t.eq(adobe.pareceToken('pegué cualquier cosa'), false);
        t.eq(adobe.pareceToken(''), false);
        t.eq(adobe.pareceToken(null), false);
    });

    t.test('el token se guarda, se relee y se borra', () => {
        const dir = temporal.carpeta('adobe-token');
        const f = path.join(dir, 'token');
        const tok = `eyJ${'a'.repeat(40)}`;
        adobe.guardarToken(tok, f);
        t.eq(adobe.leerToken(f), tok);
        t.eq(fs.statSync(f).mode & 0o777, 0o600, 'y solo lo lee su dueño');
        adobe.borrarToken(f);
        t.eq(adobe.leerToken(f), null);
    });

    t.test('un archivo con basura adentro se lee como «no hay token»', () => {
        const dir = temporal.carpeta('adobe-token-roto');
        const f = path.join(dir, 'token');
        fs.writeFileSync(f, 'no soy un token');
        t.eq(adobe.leerToken(f), null);
    });

    t.test('el límite de créditos sobrevive a cerrar la app', () => {
        // Corre con el reloj de la pared, no con la app abierta: por eso se
        // anota en el disco y no en memoria.
        const dir = temporal.carpeta('adobe-limite');
        const f = path.join(dir, 'limite');
        adobe.guardarLimite(120, f);
        const e = adobe.estadoDelLimite(f);
        t.eq(e.limitado, true);
        t.ok(e.faltanMs > 100_000 && e.faltanMs <= 120_000, `faltan ${Math.round(e.faltanMs / 1000)} s`);
    });

    t.test('sin que Adobe diga cuánto, se espera una hora', () => {
        const dir = temporal.carpeta('adobe-limite-sin');
        const f = path.join(dir, 'limite');
        adobe.guardarLimite(0, f);
        t.ok(adobe.estadoDelLimite(f).faltanMs > adobe.LIMITE_POR_DEFECTO_MS - 5000);
    });

    t.test('un límite vencido se borra solo y no dice «sin créditos» mañana', () => {
        const dir = temporal.carpeta('adobe-limite-viejo');
        const f = path.join(dir, 'limite');
        fs.writeFileSync(f, JSON.stringify({ retryAt: Date.now() - 1000, reported: Date.now() - 2000 }));
        t.eq(adobe.estadoDelLimite(f).limitado, false);
        t.eq(fs.existsSync(f), false, 'y el archivo viejo no queda dando vueltas');
    });
};
