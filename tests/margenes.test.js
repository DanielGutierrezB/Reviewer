'use strict';
/**
 * Los márgenes seguros: que las redes sean datos que el motor y la ventana
 * entienden igual, que las zonas sean proporciones posibles del cuadro, y que
 * el overlay quede donde no estorba —encima de la pizarra, sin puntero, con
 * el zoom— y sin nada que la política de la ventana vaya a tirar.
 */

const fs = require('fs');
const path = require('path');

const ajustes = require('../engine/ajustes');

const RAIZ = path.join(__dirname, '..');
const leer = (...partes) => fs.readFileSync(path.join(RAIZ, ...partes), 'utf8');

module.exports = async function (t) {
    t.grupo('Márgenes seguros');

    const margenes = await import('../src/js/margenes.js');
    const atajos = await import('../src/js/atajos.js');
    const redes = Object.entries(margenes.PLATAFORMAS);
    const dibujadas = redes.filter(([, p]) => !p.imagen);

    t.test('el motor y la ventana conocen las mismas redes, en el mismo orden', () => {
        // Si la ventana suma una y el motor no, la elegida se pierde en el
        // próximo arranque: `sanear` la vuelve a la de fábrica sin decir nada.
        t.deep(Object.keys(margenes.PLATAFORMAS), ajustes.PLATAFORMAS);
    });

    t.test('de fábrica: apagado y con Instagram', () => {
        const a = ajustes.sanear(null);
        t.eq(a.visor.margenes, false);
        t.eq(a.visor.plataforma, 'instagram');
        t.eq(a.visor.fondo, 'negro', 'el fondo sigue en su lugar');
    });

    t.test('se recuerda prendido y con otra red, y lo raro vuelve a lo de fábrica', () => {
        const a = ajustes.sanear({ visor: { margenes: true, plataforma: 'tiktok', fondo: 'rojo' } });
        t.eq(a.visor.margenes, true);
        t.eq(a.visor.plataforma, 'tiktok');
        t.eq(a.visor.fondo, 'rojo');
        t.eq(ajustes.sanear({ visor: { margenes: 'si' } }).visor.margenes, false, 'solo `true` es prendido');
        t.eq(ajustes.sanear({ visor: { plataforma: 'myspace' } }).visor.plataforma, 'instagram');
    });

    t.test('parchear los márgenes no se lleva el fondo', () => {
        const base = ajustes.sanear({ visor: { fondo: 'gris' } });
        const despues = ajustes.fundir(base, { visor: { margenes: true } });
        t.eq(despues.visor.fondo, 'gris');
        t.eq(despues.visor.margenes, true);
    });

    t.test('el iPad y el celular reciben los márgenes de la Mac de arranque', () => {
        const red = ajustes.paraLaRed(ajustes.sanear({ visor: { margenes: true, plataforma: 'youtube' } }));
        t.deep(red.visor, { fondo: 'negro', margenes: true, plataforma: 'youtube' });
    });

    t.test('cada red deja una zona libre de verdad, en porcentajes del cuadro', () => {
        for (const [clave, p] of redes) {
            const { arriba, abajo, izquierda, derecha } = p.libre;
            for (const v of [arriba, abajo, izquierda, derecha]) t.ok(v >= 0 && v < 50, `${clave}: ${v} no es un margen`);
            t.ok(arriba + abajo < 70 && izquierda + derecha < 50, `${clave}: no queda casi nada libre`);
            if (p.columna) {
                t.ok(p.columna.ancho > derecha, `${clave}: la columna es más angosta que el margen`);
                t.ok(p.columna.alto > abajo && p.columna.alto < 100 - arriba, `${clave}: la columna no cabe entre los márgenes`);
            }
        }
    });

    t.test('las medidas son las de las guías que cita cada una', () => {
        t.deep(margenes.PLATAFORMAS.instagram.libre, { arriba: 14, abajo: 35, izquierda: 6, derecha: 6 });
        t.deep(margenes.PLATAFORMAS.instagram.columna, { ancho: 21, alto: 40 });
        // La plantilla de Google: 288, 672, 48 y 192 px sobre 1080×1920.
        const yt = margenes.PLATAFORMAS.youtube.libre;
        t.cerca(yt.arriba, 288 / 19.2, 0.1);
        t.cerca(yt.abajo, 672 / 19.2, 0.1);
        t.cerca(yt.izquierda, 48 / 10.8, 0.1);
        t.cerca(yt.derecha, 192 / 10.8, 0.1);
        t.deep(margenes.TELEVISION.map(z => 100 - 2 * z.margen), [93, 90], 'acción 93 % y títulos 90 %');
    });

    t.test('con columna, la zona libre pierde la esquina de abajo a la derecha', () => {
        const ig = margenes.zonaLibre(margenes.PLATAFORMAS.instagram);
        // Seis vértices: el recorte de la columna son dos esquinas más.
        t.eq((ig.match(/L/g) || []).length, 5, ig);
        t.tiene(ig, `${1080 - 1080 * 0.21} ${1920 - 1920 * 0.4}`);
        const yt = margenes.zonaLibre(margenes.PLATAFORMAS.youtube);
        t.eq((yt.match(/L/g) || []).length, 3, 'sin columna es un rectángulo');
    });

    t.test('cada pieza de cada red tiene su dibujo', () => {
        for (const [clave, p] of dibujadas) {
            const usados = [...p.barra.iconos, ...p.acciones.iconos].map(i => i.icono);
            for (const nombre of usados) t.ok(margenes.NOMBRES_DIBUJOS.includes(nombre), `${clave}: falta el dibujo «${nombre}»`);
        }
    });

    t.test('el dibujo son formas propias: ni imágenes ni estilos en el marcado', () => {
        for (const [clave, p] of redes) {
            const svg = margenes.dibujarRed(p);
            t.ok(svg.startsWith('<svg'), clave);
            // `style-src 'self'`: un estilo escrito en el marcado no se aplica.
            t.noTiene(svg, 'style=', `${clave} no trae estilos en línea`);
            if (p.imagen) continue;
            t.noTiene(svg, '<image', `${clave} no trae imágenes`);
            t.noTiene(svg, 'href', `${clave} no enlaza nada`);
        }
        t.noTiene(margenes.dibujarTele(), 'style=');
    });

    t.test('una plantilla en imagen es un PNG de src/, del tamaño del cuadro', () => {
        // Con `img-src 'self'` en las dos políticas, una imagen de afuera no
        // cargaría, y el overlay saldría con la línea y la cruz solas.
        for (const [clave, p] of redes.filter(([, r]) => r.imagen)) {
            t.ok(/^img\/[\w-]+\.png$/.test(p.imagen), `${clave}: ${p.imagen} no es un PNG local`);
            const png = fs.readFileSync(path.join(RAIZ, 'src', p.imagen));
            t.eq(png.readUInt32BE(16), 1080, `${clave}: el ancho del PNG`);
            t.eq(png.readUInt32BE(20), 1920, `${clave}: el alto del PNG`);
            t.tiene(margenes.dibujarRed(p), `href="${p.imagen}"`);
        }
    });

    t.test('la red se dibuja como interfaz y no como un velo plano', () => {
        for (const [clave, p] of dibujadas) {
            const svg = margenes.dibujarRed(p);
            t.noTiene(svg, 'margenes-velo', `${clave}: sin velo`);
            t.tiene(svg, 'margenes-sombra-abajo', `${clave}: el degradado del pie, como en la app`);
            for (const i of p.acciones.iconos.filter(a => a.cuenta)) t.tiene(svg, `>${i.cuenta}<`, `${clave}: el contador «${i.cuenta}»`);
            const usuario = p.pie.renglones.find(r => r.tipo === 'usuario');
            t.tiene(svg, `>${usuario.nombre}<`, `${clave}: el nombre de la cuenta`);
        }
    });

    t.test('los dos overlays marcan el centro del cuadro', () => {
        for (const [clave, p] of redes) t.tiene(margenes.dibujarRed(p), 'cx="540" cy="960"', `${clave}: el punto del centro`);
        t.tiene(margenes.dibujarTele(), 'margenes-centro');
    });

    t.test('G es de los márgenes, y Ajustes lo avisa', () => {
        t.eq(atajos.quienUsa('g'), 'los márgenes seguros');
        t.eq(atajos.quienUsa('shift+g'), null, '⇧G sigue libre');
    });

    t.test('va adentro del lienzo, encima de la pizarra y con el zoom', () => {
        const html = leer('src', 'index.html');
        const lienzo = html.slice(html.indexOf('id="lienzo"'), html.indexOf('id="velocidad-aviso"'));
        t.ok(lienzo.indexOf('id="margenes"') > lienzo.indexOf('id="pizarra"'), 'después de la pizarra, así queda encima');
        t.tiene(html, 'css/margenes.css');
        const reproductor = leer('src', 'css', 'reproductor.css');
        const encuadre = reproductor.slice(0, reproductor.indexOf('transform: var(--encuadre'));
        t.tiene(encuadre.slice(encuadre.lastIndexOf('*/')), '.lienzo > .margenes', 'recibe la misma transformación que la imagen');
    });

    t.test('no recibe el puntero: encima de la pizarra, taparía el dibujo', () => {
        const css = leer('src', 'css', 'margenes.css');
        const raiz = css.match(/\n\.margenes \{[^}]*\}/);
        t.ok(raiz, 'está la regla de la raíz');
        t.tiene(raiz[0], 'pointer-events: none');
        t.noTiene(css.replace(/\/\*[\s\S]*?\*\//g, ''), 'pointer-events: auto', 'nada adentro lo vuelve a prender');
    });
};
