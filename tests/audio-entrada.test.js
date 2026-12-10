'use strict';
/**
 * Cómo llega la voz a Audio Pro: masterizada, con música, o tal cual.
 *
 * Los casos de la lógica son las medidas de verdad de las clases del curso de
 * Gemini —las que fijaron los umbrales—, así que si alguien mueve un umbral y
 * una de estas clases cambia de lado, se entera acá. La parte con ffmpeg
 * prueba lo que no se puede probar con números: que la pasada que mide
 * devuelva lo que `leerMedida` espera leer, y que el nivelado deje la voz donde
 * dice.
 */

const fs = require('fs');
const path = require('path');

const entrada = require('../engine/audio-entrada');
const binPaths = require('../engine/audiopro/bin-paths');
const { runFfmpeg } = require('../engine/audiopro/ffmpeg-run');
const temporal = require('./lib/temporal');

/** Lo que escribe `ebur128` con `-v verbose`: un renglón por décima y el resumen. */
function salidaDeEbur128({ momentos, lufs, lra }) {
    const renglones = momentos.map((m, i) =>
        `[Parsed_ebur128_0 @ 0x1] t: ${(i + 1) / 10}  TARGET:-23 LUFS    M:${m.toFixed(1)} S:${m.toFixed(1)}     I: ${lufs} LUFS       LRA:   0.0 LU`);
    return [...renglones,
        '[Parsed_ebur128_0 @ 0x1] Summary:', '',
        '  Integrated loudness:', `    I:         ${lufs} LUFS`, '    Threshold: -49.5 LUFS', '',
        '  Loudness range:', `    LRA:         ${lra} LU`, '    Threshold: -59.8 LUFS'].join('\n');
}

async function medir(archivo) {
    return entrada.leerMedida(await runFfmpeg(entrada.comandoMedir(archivo), { timeout: 120_000 }));
}

module.exports = async function (t) {
    t.grupo('La voz que entra a Audio Pro');

    t.test('lee el loudness, el rango y cuánto bajan las pausas', () => {
        // 200 décimas: la voz arriba, las pausas 30 dB abajo, y el silencio
        // digital de las puntas, que no cuenta como pausa.
        const momentos = [...Array(20).fill(-120.7), ...Array(150).fill(-20), ...Array(30).fill(-50)];
        const m = entrada.leerMedida(salidaDeEbur128({ momentos, lufs: -19.2, lra: 4.1 }));
        t.eq(m.lufs, -19.2);
        t.eq(m.lra, 4.1);
        t.eq(m.caida, 30);
    });

    t.test('sin medidas suficientes no opina de la música, y sin resumen no sigue', () => {
        const m = entrada.leerMedida(salidaDeEbur128({ momentos: Array(40).fill(-20), lufs: -38, lra: 6 }));
        t.eq(m.caida, null, 'cuatro segundos no dicen si hay música');
        t.eq(entrada.juzgar(m).musica, false);
        let fallo = null;
        try { entrada.leerMedida('ffmpeg version 9.0\n'); } catch (e) { fallo = e; }
        t.ok(fallo, 'sin el loudness no se decide nada');
    });

    t.test('la voz del micrófono no se toca: es lo que recibiría el panel', () => {
        // El corte de la Clase 03 y el de la 14, el micrófono más fuerte del curso.
        for (const [lufs, lra, caida] of [[-38.8, 6.0, 37.9], [-33.2, 5.0, 33]]) {
            const j = entrada.juzgar({ lufs, lra, caida });
            t.eq(j.ganancia, 0, `${lufs} LUFS`);
            t.eq(j.masterizada, false);
            t.eq(j.musica, false);
            t.deep(entrada.avisos(j), []);
        }
    });

    t.test('la voz del render de Claude es masterizada, y se baja al nivel del micrófono', () => {
        const j = entrada.juzgar({ lufs: -19.2, lra: 4.1, caida: 30.9 });
        t.eq(j.masterizada, true);
        t.eq(j.musica, false);
        t.cerca(j.ganancia, entrada.NIVEL_DEL_MICROFONO + 19.2, 0.05);
        const [aviso] = entrada.avisos(j);
        t.tiene(aviso, 'masterizada');
        t.tiene(aviso, 'voz_procesar', 'y dice qué pedirle a Claude');
    });

    t.test('la voz del micrófono con ganancia se baja, pero no es masterizada', () => {
        // Fuerte con el rango entero es una ganancia, que no le toca el timbre.
        const j = entrada.juzgar({ lufs: -23.7, lra: 6.0, caida: 36.3 });
        t.eq(j.masterizada, false);
        t.ok(j.ganancia < 0, 'pero igual se baja: la fusión mira el nivel');
        t.noTiene(entrada.avisos(j).join(' '), 'voz_procesar');
    });

    t.test('una clase con música de fondo casi entera se reconoce, una con apertura y cierre no', () => {
        t.eq(entrada.juzgar({ lufs: -19.4, lra: 2.6, caida: 13.7 }).musica, true, 'la Clase 01');
        t.eq(entrada.juzgar({ lufs: -19.1, lra: 4.1, caida: 28.2 }).musica, false, 'la Clase 03');
        t.tiene(entrada.avisos(entrada.juzgar({ lufs: -19.4, lra: 2.6, caida: 13.7 })).join(' '), 'música');
    });

    t.test('sin nada que bajar, el original es el mismo archivo y no corre ffmpeg', async () => {
        let corrio = false;
        const r = await entrada.nivelar('/x/original.wav', { ganancia: 0 }, async () => { corrio = true; });
        t.eq(r.ruta, '/x/original.wav');
        t.eq(corrio, false);
        r.limpiar();
    });

    if (!(await binPaths.verificar()).ok) {
        t.saltear('la medida con ffmpeg', 'el ffmpeg de esta máquina no sirve para la cadena');
        return;
    }

    const dir = temporal.carpeta('audio-entrada');
    // Una «voz» de tonos con pausas, y en las pausas el soplido de una sala.
    // Sin ese piso las pausas serían silencio digital y no habría nada que medir.
    const voz = (amplitud, fondo) => `sin(2*PI*220*t)*${amplitud}*lt(mod(t,2),1.2)+${amplitud / 400}*(random(0)-0.5)${fondo}`;
    const fabricar = async (nombre, expresion) => {
        const archivo = path.join(dir, nombre);
        await runFfmpeg(['-y', '-f', 'lavfi', '-i', `aevalsrc='${expresion}':s=48000:d=30`, '-c:a', 'pcm_s24le', archivo],
            { timeout: 120_000 });
        return archivo;
    };

    t.test('una voz con pausas a nivel de micrófono pasa sin tocarse', async () => {
        const j = entrada.juzgar(await medir(await fabricar('micro.wav', voz(0.012, ''))));
        t.ok(j.lufs < entrada.TECHO_DEL_MICROFONO, `${j.lufs} LUFS`);
        t.eq(j.ganancia, 0);
        t.eq(j.musica, false, `las pausas bajan ${j.caida} dB`);
    });

    t.test('la misma voz con un fondo continuo se avisa como música', async () => {
        const j = entrada.juzgar(await medir(await fabricar('musica.wav', voz(0.012, '+0.003*sin(2*PI*110*t)'))));
        t.eq(j.musica, true, `las pausas bajan solo ${j.caida} dB`);
    });

    t.test('una voz fuerte se nivela al micrófono, y la copia queda donde la cadena la busca', async () => {
        const original = await fabricar('original.wav', voz(0.35, ''));
        const j = entrada.juzgar(await medir(original));
        t.ok(j.ganancia < -10, `ganancia ${j.ganancia} dB`);
        const nivelado = await entrada.nivelar(original, j, runFfmpeg);
        t.eq(path.basename(nivelado.ruta), 'original.wav', 'la cadena nombra el master con este nombre');
        t.ok(nivelado.ruta !== original, 'y nunca escribe encima del original');
        t.ok(fs.existsSync(original));
        const despues = await medir(nivelado.ruta);
        t.cerca(despues.lufs, entrada.NIVEL_DEL_MICROFONO, 0.5, 'queda al nivel del micrófono');
    });

    t.test('limpiar el nivelado se lleva la copia y nada más de la carpeta de trabajo', async () => {
        // Al lado del original está `voz-original.m4a`, que con el render ya
        // reemplazado es la única copia del audio de Claude.
        const trabajo = temporal.carpeta('audio-nivelado');
        const original = path.join(trabajo, 'original.wav');
        fs.copyFileSync(path.join(dir, 'original.wav'), original);
        const voz = temporal.archivo(trabajo, 'voz-original.m4a', 'la única copia');
        const nivelado = await entrada.nivelar(original, { ganancia: -12 }, runFfmpeg);
        t.ok(fs.existsSync(nivelado.ruta));
        nivelado.limpiar();
        t.eq(fs.existsSync(nivelado.ruta), false, 'la copia se fue');
        t.eq(fs.existsSync(path.dirname(nivelado.ruta)), false, 'y su carpeta vacía también');
        t.deep(fs.readdirSync(trabajo).sort(), ['original.wav', 'voz-original.m4a']);
        t.eq(fs.readFileSync(voz, 'utf8'), 'la única copia');
    });
};
