'use strict';
/**
 * Mandar clases a la papelera: qué entra en la lista y qué dice el diálogo.
 *
 * El borrado de verdad contra la papelera del Mac no se prueba acá —es
 * `shell.trashItem` y necesita Electron—, pero sí todo lo que decide qué se le
 * pasa: que el trabajo del editor que acompaña al render se vaya con él, que
 * nada de otra clase se cuele, y que si algo falla a la mitad lo que quede sea
 * lo menos dañino. La función que tira se reemplaza por una que mueve a una
 * carpeta de mentira.
 */

const fs = require('fs');
const path = require('path');

const borrado = require('../engine/borrado');
const proceso = require('../engine/audio-proceso');
const temporal = require('./lib/temporal');
const workspace = require('../engine/workspace');

module.exports = function (t) {
    t.grupo('Borrar clases');

    /** Una versión como la escanea `versiones.js`, con lo que el borrado mira. */
    function version(ruta, extra) {
        const n = Number((/v(\d+)/.exec(path.basename(ruta)) || [0, 1])[1]);
        return { n, etiqueta: `v${n}`, ruta, archivo: path.basename(ruta), edicion: false, archivada: false, ...(extra || {}) };
    }

    /** Escribe un `comentarios.json` con `n` comentarios y lo que cuelga de ellos. */
    function comentar(ruta, n) {
        const a = workspace.archivosDeVersion(ruta);
        const comentarios = [];
        for (let i = 1; i <= n; i++) {
            const id = `c0${i}`;
            temporal.archivo(a.frames, `${id}.png`, 'cuadro');
            temporal.archivo(a.dibujos, `${id}.png`, 'dibujo');
            comentarios.push({ id, t: i, texto: `comentario ${i}` });
        }
        temporal.archivo(a.adjuntos, 'c01-logo.svg', '<svg/>');
        workspace.writeJson(a.comentarios, { comentarios });
        temporal.archivo(a.carpeta, 'feedback.md', '# feedback');
        return a;
    }

    /** El trabajo de Audio Pro de un render, como lo deja un lote. */
    function procesar(raiz, archivo) {
        const r = proceso.rutas(raiz, archivo);
        temporal.archivo(r.trabajo, 'voz-original.m4a', 'audio original');
        temporal.archivo(r.trabajo, 'estado.json', '{}');
        return r;
    }

    /** Un curso con una clase de tres versiones, la v1 archivada, y otra clase suelta. */
    function curso() {
        const raiz = temporal.carpeta('borrado');
        const v1 = temporal.archivo(raiz, 'Pre versions/Clase 03 v1.mp4', 'v1');
        const v2 = temporal.archivo(raiz, 'Clase 03 v2.mp4', 'v2v2');
        const v3 = temporal.archivo(raiz, 'Clase 03 v3.mp4', 'v3v3v3');
        const otra = temporal.archivo(raiz, 'Clase 04.mp4', 'otra');
        comentar(v1, 1);
        comentar(v3, 2);
        procesar(raiz, 'Clase 03 v3.mp4');
        const clases = [
            { id: 'clase-03', nombre: 'Clase 03', versiones: [version(v1, { archivada: true }), version(v2), version(v3)] },
            { id: 'clase-04', nombre: 'Clase 04', versiones: [version(otra)] }
        ];
        return { raiz, clases, v1, v2, v3, otra };
    }

    const rutas = p => p.piezas.map(x => x.ruta);

    t.test('la última versión se lleva su carpeta de comentarios y su trabajo de Audio Pro, en ese orden', () => {
        const { raiz, clases, v3 } = curso();
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'ultima' });

        t.deep(p.problemas, []);
        t.deep(rutas(p), [
            v3,
            workspace.carpetaDeVersion(v3),
            proceso.rutas(raiz, 'Clase 03 v3.mp4').trabajo
        ], 'el render primero: si algo falla después, no queda un video sin sus comentarios');
        t.deep(p.piezas.map(x => x.que), ['render', 'carpeta', 'audiopro']);
        t.eq(p.comentarios, 2);
        t.eq(p.clases[0].queda, 'v2', 'la clase sigue con la anterior');
    });

    t.test('cuenta cada archivo y cada byte, carpetas enteras incluidas', () => {
        const { raiz, clases } = curso();
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'ultima' });
        const [render, carpeta, audiopro] = p.piezas;
        t.eq(render.archivos, 1);
        t.eq(render.bytes, 6);
        // comentarios.json, feedback.md, dos cuadros, dos dibujos y el adjunto.
        t.eq(carpeta.archivos, 7, 'la carpeta, con frames, dibujos y adjuntos');
        t.eq(audiopro.archivos, 2);
        t.eq(p.archivos, 10);
        t.eq(p.bytes, render.bytes + carpeta.bytes + audiopro.bytes);
    });

    t.test('la clase entera son todas sus versiones, también la de Pre versions, y nada de la otra clase', () => {
        const { raiz, clases, v1, v2, v3, otra } = curso();
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'clase' });
        const r = rutas(p);
        for (const v of [v1, v2, v3]) t.ok(r.includes(v), `${path.basename(v)} se va`);
        t.ok(r.includes(workspace.carpetaDeVersion(v1)), 'con la carpeta de la archivada, que vive en Pre versions');
        t.ok(!r.includes(workspace.carpetaDeVersion(v2)), 'una versión sin comentarios no tiene carpeta que llevarse');
        t.ok(!r.some(x => x.startsWith(otra.replace(/\.mp4$/, ''))), 'nada de la Clase 04');
        t.eq(p.comentarios, 3);
        t.eq(p.clases[0].queda, null);
    });

    t.test('no se borra la última de una clase que tiene una sola versión', () => {
        const { raiz, clases } = curso();
        const p = borrado.plan(raiz, clases, { ids: ['clase-04'], alcance: 'ultima' });
        t.eq(p.piezas.length, 0);
        t.tiene(p.problemas[0], 'tiene una sola versión');
    });

    t.test('lo que Audio Pro está tocando no se borra, y lo dice por nombre', () => {
        const { raiz, clases } = curso();
        const ocupada = archivo => archivo === 'Clase 03 v1.mp4';
        t.deep(borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'ultima', ocupada }).problemas, [],
            'la v1 en el lote no impide borrar la v3');
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'clase', ocupada });
        t.tiene(p.problemas.join(' '), '«Clase 03» se está procesando');
    });

    t.test('una versión archivada que también es historia de otra clase se queda', () => {
        const { raiz, clases, v1 } = curso();
        // La clase entera de antes de partirse cuelga de sus dos partes.
        clases.push({ id: 'clase-03-p2', nombre: 'Clase 03 p2', versiones: [version(v1, { archivada: true })] });
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'clase' });
        t.ok(!rutas(p).includes(v1), 'la v1 no se va');
        t.deep(p.compartidas, [{ clase: 'Clase 03', etiqueta: 'v1', de: 'Clase 03 p2' }]);
        t.tiene(borrado.texto(p).detalle, 'también es historia de «Clase 03 p2»');

        const ambas = borrado.plan(raiz, clases, { ids: ['clase-03', 'clase-03-p2'], alcance: 'clase' });
        t.eq(rutas(ambas).filter(r => r === v1).length, 1, 'borrando las dos sí se va, y una sola vez');
    });

    t.test('una edición se va de una sola pieza, con su feedback adentro', () => {
        const raiz = temporal.carpeta('borrado-edicion');
        const render = temporal.archivo(raiz, 'Clase 05 v2.mp4');
        const edicion = path.join(raiz, 'Clase 05 v3', workspace.EDICION_ARCHIVO);
        temporal.archivo(path.dirname(edicion), workspace.EDICION_ARCHIVO, '{}');
        temporal.archivo(path.dirname(edicion), 'proxies/shot1.mp4');
        comentar(edicion, 1);
        const clases = [{ id: 'c5', nombre: 'Clase 05', versiones: [version(render), version(edicion, { edicion: true, archivo: 'Clase 05 v3' })] }];

        const p = borrado.plan(raiz, clases, { ids: ['c5'], alcance: 'ultima' });
        t.deep(rutas(p), [path.dirname(edicion)]);
        t.eq(p.piezas[0].que, 'edicion');
        t.eq(p.comentarios, 1);
        t.eq(p.clases[0].versiones[0].etiqueta, 'edición');
        t.tiene(borrado.texto(p).titulo, '¿Mandar la edición de «Clase 05» a la papelera?');
    });

    t.test('nada que caiga fuera de la carpeta del curso', () => {
        const { raiz } = curso();
        const afuera = temporal.archivo(temporal.carpeta('borrado-afuera'), 'Clase 09 v2.mp4');
        const clases = [{ id: 'c9', nombre: 'Clase 09', versiones: [version(afuera), version(afuera.replace('v2', 'v3'))] }];
        temporal.archivo(path.dirname(afuera), 'Clase 09 v3.mp4');
        const p = borrado.plan(raiz, clases, { ids: ['c9'], alcance: 'ultima' });
        t.tiene(p.problemas.join(' '), 'fuera de la carpeta del curso');
    });

    t.test('pedidos raros no arman ningún plan', () => {
        const { raiz, clases } = curso();
        t.ok(borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'todo' }).problemas.length, 'un alcance que no existe');
        t.ok(borrado.plan(raiz, clases, { ids: [], alcance: 'clase' }).problemas.length, 'sin clases');
        t.tiene(borrado.plan(raiz, clases, { ids: ['nada'], alcance: 'clase' }).problemas[0], 'ya no está en la carpeta');
    });

    t.test('el diálogo nombra cada render y cuenta los comentarios', () => {
        const { raiz, clases } = curso();
        const una = borrado.texto(borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'ultima' }));
        t.eq(una.titulo, '¿Mandar la v3 de «Clase 03» a la papelera?');
        t.tiene(una.detalle, '• Clase 03 v3.mp4 — 6 B');
        t.tiene(una.detalle, 'también sus 2 comentarios, con sus cuadros, dibujos y adjuntos (7 archivos');
        t.tiene(una.detalle, 'su trabajo de Audio Pro: el audio original y lo de Adobe (2 archivos');
        t.tiene(una.detalle, 'La clase queda con la v2 como última.');
        t.tiene(una.detalle, 'En total, 10 archivos');
        t.tiene(una.detalle, 'con 2 comentarios adentro');
        t.tiene(una.detalle, 'papelera del Mac');
        t.eq(una.aceptar, 'Mandar a la papelera');

        const entera = borrado.texto(borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'clase' }));
        t.eq(entera.titulo, '¿Mandar «Clase 03» a la papelera, con sus 3 versiones?');
        t.tiene(entera.detalle, 'Clase 03 v1.mp4 (en Pre versions)');

        const varias = borrado.texto(borrado.plan(raiz, clases, { ids: ['clase-03', 'clase-04'], alcance: 'clase' }));
        t.eq(varias.titulo, '¿Mandar 2 clases a la papelera, con sus 4 versiones?');
        t.tiene(varias.detalle, 'Clase 03:');
        t.tiene(varias.detalle, 'Clase 04:');
    });

    t.test('la firma cambia si cambió lo que se iba a tirar', () => {
        const { raiz, clases, v3 } = curso();
        const pedido = { ids: ['clase-03'], alcance: 'ultima' };
        const antes = borrado.firma(borrado.plan(raiz, clases, pedido));
        t.eq(borrado.firma(borrado.plan(raiz, clases, pedido)), antes, 'el mismo disco, la misma firma');
        temporal.archivo(workspace.archivosDeVersion(v3).adjuntos, 'c02-nuevo.png');
        t.ok(borrado.firma(borrado.plan(raiz, clases, pedido)) !== antes, 'un adjunto nuevo la cambia');
    });

    /** Una papelera de mentira: mueve a una carpeta y deja que una ruta falle. */
    function papelera(falla) {
        const destino = temporal.carpeta('borrado-papelera');
        const recibidas = [];
        return {
            recibidas,
            tirar: async ruta => {
                if (falla && ruta === falla) throw new Error('permiso denegado');
                fs.renameSync(ruta, path.join(destino, `${recibidas.length}-${path.basename(ruta)}`));
                recibidas.push(ruta);
            }
        };
    }

    t.test('ejecutar manda todo el plan, en orden', async () => {
        const { raiz, clases, v3 } = curso();
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'ultima' });
        const tacho = papelera();
        const r = await borrado.ejecutar(p, tacho.tirar);
        t.ok(r.ok);
        t.deep(tacho.recibidas, rutas(p));
        t.deep(r.versionesIdas, [v3]);
        t.ok(!fs.existsSync(v3) && !fs.existsSync(workspace.carpetaDeVersion(v3)));
        t.eq(borrado.resumen(r).startsWith('Se mandó 1 versión a la papelera'), true);
    });

    t.test('si una falla, se frena ahí y lo dice: lo que acompaña a un render que quedó no se tira', async () => {
        const { raiz, clases, v2, v3 } = curso();
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'clase' });
        const tacho = papelera(v3);
        const r = await borrado.ejecutar(p, tacho.tirar);
        t.ok(!r.ok);
        t.ok(tacho.recibidas.includes(v2), 'lo de antes se fue');
        t.ok(fs.existsSync(v3), 'el render que falló sigue');
        t.ok(fs.existsSync(workspace.carpetaDeVersion(v3)), 'y sus comentarios con él');
        t.ok(!r.versionesIdas.includes(v3));
        const texto = borrado.resumen(r);
        t.tiene(texto, 'No se pudo mandar «Clase 03 v3.mp4» a la papelera: permiso denegado.');
        t.tiene(texto, 'Lo demás quedó en su lugar.');
    });

    t.test('lo que ya no estaba en el disco se saltea sin contar como falla', async () => {
        const { raiz, clases, v3 } = curso();
        const p = borrado.plan(raiz, clases, { ids: ['clase-03'], alcance: 'ultima' });
        fs.rmSync(proceso.rutas(raiz, path.basename(v3)).trabajo, { recursive: true });
        const r = await borrado.ejecutar(p, papelera().tirar);
        t.ok(r.ok);
        t.eq(r.tiradas.length, 2);
    });

    t.test('los pesos se leen con coma', () => {
        t.eq(borrado.peso(512), '512 B');
        t.eq(borrado.peso(48_000), '48 kB');
        t.eq(borrado.peso(412_000_000), '412 MB');
        t.eq(borrado.peso(1_640_000_000), '1,6 GB');
        t.eq(borrado.peso(2_000_000_000), '2 GB');
    });
};
