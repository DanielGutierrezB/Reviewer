'use strict';
/**
 * Elegir varias clases de la lista y el menú del clic derecho.
 *
 * Lo que se cuida acá es lo que se equivoca sin que se note: un ⇧ que toma una
 * fila de más, un clic derecho que actúa sobre otras clases que las que el
 * editor ve, y una opción que se ofrece habilitada para algo que el proceso
 * principal después rechaza —o peor, que no rechaza—.
 */

module.exports = async function (t) {
    t.grupo('Selección de clases');

    const sel = await import('../src/js/seleccion.js');
    const IDS = ['c01', 'c02', 'c03', 'c04', 'c05', 'c06'];
    const lista = s => [...s.elegidas].sort();

    t.test('el rango con ⇧ incluye las dos puntas, en cualquier sentido', () => {
        t.deep(sel.rango(IDS, 'c02', 'c04'), ['c02', 'c03', 'c04']);
        t.deep(sel.rango(IDS, 'c05', 'c02'), ['c02', 'c03', 'c04', 'c05'], 'hacia arriba también');
        t.deep(sel.rango(IDS, 'c03', 'c03'), ['c03'], 'desde sí misma es ella sola');
        t.deep(sel.rango(IDS, 'c99', 'c03'), ['c03'], 'con un ancla que ya no está, la tocada sola');
        t.deep(sel.rango(IDS, 'c01', 'c99'), [], 'una tocada que no está no elige nada');
    });

    t.test('el clic simple elige una sola y abre; ⌘ y ⇧ no abren', () => {
        const simple = sel.clic(sel.vacia(), IDS, 'c03');
        t.deep(lista(simple.sel), ['c03']);
        t.ok(simple.abrir, 'el clic simple abre la clase');

        const conMeta = sel.clic(simple.sel, IDS, 'c05', { meta: true });
        t.deep(lista(conMeta.sel), ['c03', 'c05'], '⌘ suma');
        t.ok(!conMeta.abrir, '⌘ no cambia el visor');

        const conShift = sel.clic(simple.sel, IDS, 'c05', { shift: true });
        t.deep(lista(conShift.sel), ['c03', 'c04', 'c05']);
        t.ok(!conShift.abrir, '⇧ no cambia el visor');
    });

    t.test('⌘ saca una que ya estaba y mueve el ancla', () => {
        let s = sel.sola('c02');
        s = sel.clic(s, IDS, 'c04', { meta: true }).sel;
        s = sel.clic(s, IDS, 'c02', { meta: true }).sel;
        t.deep(lista(s), ['c04'], 'la segunda vez la saca');
        t.eq(s.ancla, 'c02', 'el ancla es la última tocada, aunque haya salido');
    });

    t.test('⇧ reemplaza su propio rango en vez de acumularlo, y conserva lo de ⌘', () => {
        // c01 sola, c06 con ⌘, y desde ahí rangos con ⇧: el ancla es c06.
        let s = sel.sola('c01');
        s = sel.clic(s, IDS, 'c06', { meta: true }).sel;
        s = sel.clic(s, IDS, 'c03', { shift: true }).sel;
        t.deep(lista(s), ['c01', 'c03', 'c04', 'c05', 'c06'], 'de c06 a c03, sin soltar c01');
        s = sel.clic(s, IDS, 'c05', { shift: true }).sel;
        t.deep(lista(s), ['c01', 'c05', 'c06'], 'el segundo ⇧ achica: c03 y c04 salen');
        t.eq(s.ancla, 'c06', 'el ancla no se mueve con ⇧');
    });

    t.test('sin ancla, el ⇧ arranca desde la clase abierta en el visor', () => {
        const s = sel.clic(sel.vacia(), IDS, 'c04', { shift: true, abierta: 'c02' }).sel;
        t.deep(lista(s), ['c02', 'c03', 'c04']);
        const sinAbierta = sel.clic(sel.vacia(), IDS, 'c04', { shift: true }).sel;
        t.deep(lista(sinAbierta), ['c04'], 'sin abierta tampoco, la tocada sola');
    });

    t.test('podar saca lo que ya no está, también el ancla', () => {
        let s = sel.sola('c02');
        s = sel.clic(s, IDS, 'c04', { shift: true }).sel;
        const podada = sel.podar(s, ['c01', 'c03', 'c04']);
        t.deep(lista(podada), ['c03', 'c04']);
        t.eq(podada.ancla, null, 'el ancla c02 se fue de la lista');
        t.ok(!podada.base.has('c02'), 'y de la base, o un ⇧ después la traería de vuelta');
    });

    t.test('clic derecho sobre una elegida actúa sobre toda la selección, en el orden de la lista', () => {
        let s = sel.sola('c05');
        s = sel.clic(s, IDS, 'c02', { meta: true }).sel;
        const r = sel.objetivo(s, IDS, 'c05');
        t.deep(r.ids, ['c02', 'c05']);
        t.eq(r.sel, s, 'la selección no cambia');
    });

    t.test('clic derecho sobre una no elegida la deja sola, sin sumarla', () => {
        let s = sel.sola('c05');
        s = sel.clic(s, IDS, 'c02', { meta: true }).sel;
        const r = sel.objetivo(s, IDS, 'c04');
        t.deep(r.ids, ['c04']);
        t.deep(lista(r.sel), ['c04'], 'las otras dos se sueltan');
        t.eq(r.sel.ancla, 'c04');
    });

    t.test('la selección se pinta solo cuando dice algo que el marco de la abierta no dice', () => {
        t.ok(!sel.seVe(sel.vacia(), 'c01'), 'vacía no');
        t.ok(!sel.seVe(sel.sola('c01'), 'c01'), 'solo la abierta no: es lo de siempre');
        t.ok(sel.seVe(sel.sola('c02'), 'c01'), 'otra que no es la abierta sí');
        const dos = sel.clic(sel.sola('c01'), IDS, 'c02', { meta: true }).sel;
        t.ok(sel.seVe(dos, 'c01'), 'la abierta y otra sí');
    });

    // ─── El menú ─────────────────────────────────────────────────────

    /** Una clase de la lista, con lo que el menú mira. */
    function clase(id, { versiones = 1, procesada = false, edicion = false, archivada = false } = {}) {
        const vs = [];
        for (let n = 1; n <= versiones; n++) {
            const archivo = `${id} v${n}.mp4`;
            vs.push({ n, etiqueta: `v${n}`, archivo, ruta: `/curso/${archivo}`, audioProcesado: false, edicion: false, archivada: false });
        }
        Object.assign(vs[vs.length - 1], { audioProcesado: procesada, edicion, archivada });
        return { id, nombre: `Clase ${id}`, versiones: vs };
    }

    /** Lo que `audio-candidatas` diría de cada una, con la regla del motor. */
    function candidatas(clases) {
        return clases.map(c => {
            const v = c.versiones[c.versiones.length - 1];
            const sePuede = !v.edicion && !v.archivada;
            let motivo = null;
            if (v.edicion) motivo = 'Es un montaje sin renderizar: no hay audio que procesar.';
            else if (v.audioProcesado) motivo = 'Ya tiene el audio procesado.';
            return { archivo: v.archivo, sePuede, marcada: sePuede && !v.audioProcesado, hecha: v.audioProcesado, motivo };
        });
    }

    function ctx(clases, cambios) {
        return {
            ocupada: () => false,
            loteCorriendo: false,
            eligiendoAudio: false,
            candidatas: candidatas(clases),
            errorCandidatas: null,
            redactandoEn: null,
            ...(cambios || {})
        };
    }

    const op = (opciones, accion) => opciones.find(o => o.accion === accion);

    const MEZCLA = [
        clase('c01', { procesada: true }),
        clase('c02', { versiones: 3 }),
        clase('c03', { versiones: 2, procesada: true }),
        clase('c04', { edicion: true, versiones: 2 }),
        clase('c05')
    ];

    t.test('con una selección mezclada, cada opción cuenta las que toca', () => {
        const o = sel.opciones(MEZCLA, ctx(MEZCLA));

        const volver = op(o, 'volver');
        t.ok(volver.habilitada);
        t.eq(volver.texto, 'Volver al audio original de 2 clases…', 'solo las dos procesadas');
        t.deep(volver.datos.map(x => x.clase.id), ['c01', 'c03']);
        t.tiene(volver.motivo, 'Las otras 3 no tienen el audio procesado');

        const procesar = op(o, 'procesar');
        t.ok(procesar.habilitada);
        t.eq(procesar.texto, 'Procesar el audio de 2 clases', 'ni las procesadas ni la edición');
        t.deep(procesar.datos, ['c02 v3.mp4', 'c05 v1.mp4']);
        t.tiene(procesar.motivo, 'Se saltean 3');
        t.tiene(procesar.motivo, 'Ya tiene el audio procesado');

        t.eq(op(o, 'copiar').texto, 'Copiar las 5 rutas');
        t.eq(op(o, 'copiar').datos.split('\n').length, 5, 'una ruta por renglón');

        const ultima = op(o, 'borrar-ultima');
        t.ok(ultima.habilitada);
        t.eq(ultima.texto, 'Borrar solo la última versión de 3 clases…', 'las de una sola versión no cuentan');
        t.deep(ultima.datos, ['c02', 'c03', 'c04']);

        const entera = op(o, 'borrar-clase');
        t.ok(entera.habilitada);
        t.eq(entera.texto, 'Borrar 5 clases con sus 9 versiones…');
    });

    t.test('lo que no aplica a ninguna queda apagado, no escondido, y dice por qué', () => {
        const nuevas = [clase('c01'), clase('c02')];
        const o = sel.opciones(nuevas, ctx(nuevas));
        t.eq(o.filter(x => !x.separador).length, 6, 'están las seis opciones');

        const volver = op(o, 'volver');
        t.ok(!volver.habilitada);
        t.eq(volver.motivo, 'Ninguna de las elegidas tiene el audio procesado.');

        const ultima = op(o, 'borrar-ultima');
        t.ok(!ultima.habilitada, 'sin versión anterior no hay última que borrar');
        t.tiene(ultima.motivo, 'borrá las clases enteras');
    });

    t.test('con una sola clase, los textos nombran la versión y no cuentan', () => {
        const una = [clase('c07', { versiones: 4, procesada: true })];
        const o = sel.opciones(una, ctx(una));
        t.eq(op(o, 'volver').texto, 'Volver al audio original…');
        t.eq(op(o, 'copiar').texto, 'Copiar la ruta');
        t.eq(op(o, 'borrar-ultima').texto, 'Borrar solo la v4…');
        t.tiene(op(o, 'borrar-ultima').motivo, 'queda con la v3');
        t.eq(op(o, 'borrar-clase').texto, 'Borrar la clase y sus 4 versiones…');

        const procesar = op(o, 'procesar');
        t.ok(!procesar.habilitada, 'una procesada no se reprocesa de casualidad');
        t.tiene(procesar.motivo, 'tildala en el modo de Audio Pro');
    });

    t.test('una edición se llama «edición» y no se procesa', () => {
        const ed = [clase('c08', { versiones: 3, edicion: true })];
        const o = sel.opciones(ed, ctx(ed));
        t.eq(op(o, 'borrar-ultima').texto, 'Borrar solo la edición…');
        t.ok(!op(o, 'procesar').habilitada);
        t.tiene(op(o, 'procesar').motivo, 'montaje sin renderizar');
    });

    t.test('con el lote corriendo no se procesa ni se vuelve, y lo que está en él no se borra', () => {
        const enLote = new Set(['c02 v3.mp4']);
        const o = sel.opciones(MEZCLA, ctx(MEZCLA, { loteCorriendo: true, ocupada: a => enLote.has(a) }));
        t.ok(!op(o, 'volver').habilitada);
        t.tiene(op(o, 'volver').motivo, 'esperá a que termine');
        t.ok(!op(o, 'procesar').habilitada);

        const ultima = op(o, 'borrar-ultima');
        t.ok(!ultima.habilitada, 'una sola ocupada apaga el borrado entero');
        t.tiene(ultima.motivo, 'Clase c02 se está procesando');
        t.ok(!op(o, 'borrar-clase').habilitada);

        const libres = [clase('c09', { versiones: 2 })];
        t.ok(op(sel.opciones(libres, ctx(libres, { loteCorriendo: true, ocupada: a => enLote.has(a) })), 'borrar-clase').habilitada,
            'lo que el lote no toca se puede borrar mientras corre');
    });

    t.test('una versión vieja en el lote bloquea la clase entera, no la última', () => {
        const c = [clase('c10', { versiones: 3 })];
        const enLote = new Set(['c10 v1.mp4']);
        const o = sel.opciones(c, ctx(c, { ocupada: a => enLote.has(a) }));
        t.ok(op(o, 'borrar-ultima').habilitada, 'la v3 no está en el lote');
        t.ok(!op(o, 'borrar-clase').habilitada, 'la v1 sí, y la clase entera la incluye');
    });

    t.test('no se borra la versión donde hay un comentario a medio escribir', () => {
        const c = [clase('c11', { versiones: 2 })];
        const o = sel.opciones(c, ctx(c, { redactandoEn: '/curso/c11 v2.mp4' }));
        t.ok(!op(o, 'borrar-ultima').habilitada);
        t.tiene(op(o, 'borrar-ultima').motivo, 'guardalo o cancelalo');
        const enOtra = sel.opciones(c, ctx(c, { redactandoEn: '/curso/otra v1.mp4' }));
        t.ok(op(enOtra, 'borrar-clase').habilitada, 'un comentario en otra clase no molesta');
    });

    t.test('en el modo de las casillas, procesar desde el menú queda apagado', () => {
        const o = sel.opciones([clase('c12')], ctx([clase('c12')], { eligiendoAudio: true }));
        t.ok(!op(o, 'procesar').habilitada);
        t.tiene(op(o, 'procesar').motivo, 'apretá «Procesar» arriba');
    });

    t.test('sin candidatas —sin ffmpeg— procesar dice el motivo que dio el proceso principal', () => {
        const c = [clase('c13')];
        const o = sel.opciones(c, ctx(c, { candidatas: null, errorCandidatas: 'Falta ffmpeg.' }));
        t.ok(!op(o, 'procesar').habilitada);
        t.eq(op(o, 'procesar').motivo, 'Falta ffmpeg.');
    });

    t.test('Mostrar en Finder señala una por carpeta', () => {
        const c = [clase('c14'), clase('c15')];
        c[1].versiones[0].ruta = '/curso/Pre versions/c15 v1.mp4';
        const c16 = clase('c16');
        const o = sel.opciones([...c, c16], ctx(c));
        t.deep(op(o, 'finder').datos, ['/curso/c14 v1.mp4', '/curso/Pre versions/c15 v1.mp4']);
    });
};
