'use strict';
/**
 * app.js — La ventana. No sabe leer discos ni medir video: le pide todo al
 * proceso principal por `window.rv` (preload) y se ocupa de dibujar.
 *
 * Acá está el cableado —qué botón llama a qué— y el arranque. Lo que hace
 * cada cosa vive en su módulo: la carpeta en `carpeta.js`, lo abierto en
 * `visor.js`, la lista en `lista-clases.js`, el redactor hacia el disco en
 * `guardar.js` y las teclas en `teclado.js`.
 */

import { $, anotar, avisar, enLaRed } from './chrome.js';
import { estado, comentarioPorId } from './estado.js';
import * as reproductor from './reproductor.js';
import * as calidad from './calidad.js';
import * as dibujo from './dibujo.js';
import * as panel from './comentarios.js';
import * as paneles from './paneles.js';
import * as redactor from './redactor.js';
import * as adjuntos from './adjuntos.js';
import * as menu from './menu-arroba.js';
import * as historial from './historial.js';
import * as general from './general.js';
import * as dictado from './dictado.js';
import * as micro from './micro.js';
import * as pantalla from './pantalla.js';
import * as remoto from './remoto.js';
import * as ajustes from './ajustes.js';
import { svg as marca } from './marca.js';
import * as iconos from './iconos.js';
import * as render from './render.js';
import * as vistas from './vistas.js';
import * as bordes from './bordes.js';
import * as dependencias from './dependencias.js';
import * as onda from './onda.js';
import * as encuadre from './encuadre.js';
import * as fondo from './fondo.js';
import * as margenes from './margenes.js';
import * as audio from './audio.js';
import * as antesDespues from './antes-despues.js';
import * as cine from './cine.js';
import * as foco from './foco.js';
import * as atajos from './atajos.js';
import * as seleccion from './seleccion.js';
import * as menuClases from './menu-clases.js';
import * as carpeta from './carpeta.js';
import * as visor from './visor.js';
import * as lista from './lista-clases.js';
import * as guardar from './guardar.js';
import * as teclado from './teclado.js';
import * as tecladoVirtual from './teclado-virtual.js';

/**
 * Claude marcó en un documento exportado que hizo algunos ajustes, y esos
 * comentarios ya están resueltos en el disco.
 *
 * Si alguno es de la versión abierta, se repinta, y entra al historial como un
 * paso: deshacerlo es volver a abrirlos, que es lo que el editor querría si
 * mira el cambio y no quedó bien.
 */
async function hizoClaude({ cuantos, rutas }) {
    const version = estado.version;
    if (version && rutas.includes(version.ruta)) {
        const antes = estado.datos;
        const datos = await window.rv.comentariosLeer(version.ruta);
        if (estado.version !== version) return;
        historial.registrar('lo que marcó Claude', antes, datos);
        panel.adoptar(datos);
    }
    avisar(cuantos === 1 ? 'Claude marcó 1 comentario como hecho.' : `Claude marcó ${cuantos} comentarios como hechos.`, 'bien');
}

/**
 * Otra ventana —la Mac, el iPad, el celular— cambió los comentarios de una
 * versión.
 *
 * No llega nunca a la que hizo el cambio: el servidor la saltea (`los-demas`
 * en `engine/canales.js`), porque esa ya repintó con lo que le contestó su
 * pedido. Acá llega solo lo de afuera.
 *
 * Si es la versión abierta se relee y se pone en pantalla, y entra al
 * historial como un paso, igual que lo que marca Claude: deshacerlo es volver
 * a como estaba antes de eso. Sin el paso, el ⌘Z siguiente aplicaría una foto
 * de antes del cambio de afuera y lo borraría sin nombrarlo. Lo que se está
 * escribiendo no se toca: el redactor queda donde está (ver `panel.pintar`) y
 * si el foco se fue igual, vuelve.
 *
 * Si es otra versión alcanza con el número de su renglón.
 *
 * Los avisos se atienden de a uno, en orden: los tres de un mismo guardado
 * llegan juntos, y atendidos a la vez cada uno tomaría como «antes» el mismo
 * estado y el historial quedaría con tres pasos que se pisan.
 */
let deAfuera = Promise.resolve();

function cambiaronAfuera(aviso) {
    deAfuera = deAfuera.then(() => ponerLoDeAfuera(aviso)).catch(() => {});
}

async function ponerLoDeAfuera({ ruta, comentarios: cuantos, tieneComentarios }) {
    for (const clase of estado.clases) {
        for (const v of clase.versiones) {
            if (v.ruta !== ruta) continue;
            v.comentarios = cuantos;
            v.tieneComentarios = tieneComentarios;
        }
    }
    const version = estado.version;
    if (!version || version.ruta !== ruta) {
        lista.pintar();
        return;
    }
    const campo = $('#redactor-texto');
    const escribiendo = document.activeElement === campo;
    const antes = estado.datos;
    const datos = await window.rv.comentariosLeer(ruta);
    if (estado.version !== version) return;
    historial.registrar('lo que cambió en otro dispositivo', antes, datos, { juntar: true });
    panel.adoptar(datos);
    if (escribiendo && document.activeElement !== campo) campo.focus();
}

// ─── Arranque ─────────────────────────────────────────────────

/**
 * Si esta ventana es la de la Mac, decidido una vez para todo el arranque.
 *
 * Abierta por la red no se cablea lo que es de la Mac como máquina —el render,
 * las pestañas, la segunda pantalla, el interruptor de la red, el micrófono,
 * Ajustes, lo que falta instalar—: sus canales no viajan, y cablearlos para
 * esconderlos después dejaba a cada uno pidiendo cosas que por la red no
 * existen.
 */
const enMac = !enLaRed();

/**
 * Una pregunta del arranque que no es imprescindible para revisar.
 *
 * Si falla se anota y la ventana sigue: que no se puedan contar los
 * micrófonos no puede dejar la ventana a medio pintar, con el resto del
 * arranque sin correr.
 */
async function sondear(nombre, fn) {
    try {
        await fn();
    } catch (err) {
        anotar('ventana.sonda-falla', { sonda: nombre, error: err && err.message });
    }
}

function wire() {
    lista.wire({ abrir: visor.elegirClase, borrar: carpeta.borrarClases });
    carpeta.wire();

    render.al.revisar = carpeta.revisarEntrega;
    if (enMac) {
        render.montar();
        vistas.wire();
    }
    window.rv.alHacerClaude(hizoClaude);
    window.rv.alCambiarComentarios(cambiaronAfuera);

    reproductor.wire();
    onda.wire();
    $('#btn-mano').innerHTML = iconos.mano;
    encuadre.wire();
    fondo.al.cambio = onda.refrescarColores;
    fondo.wire();
    margenes.wire();
    $('#btn-audio').innerHTML = iconos.onda;
    audio.al.cambio = lista.pintar;
    audio.al.recargar = carpeta.recargar;
    // Entrar al modo de las casillas suelta la selección en vez de esconderla:
    // al salir, una selección vieja reapareciendo sola sería un clic derecho
    // que actúa sobre algo que el editor ya no tiene en la cabeza.
    audio.al.entra = () => {
        lista.elegir(seleccion.vacia());
        menuClases.cerrar();
    };
    audio.wire();
    antesDespues.wire();
    visor.wire();
    calidad.al.cambiar = visor.cambiarCalidad;
    calidad.wire();
    // El tramo arrastrado sobre la onda es lo mismo que Entrada y Salida: si
    // hay un comentario abierto pasa a ser el suyo, y si no queda marcado para
    // el próximo «Comentar».
    onda.al.seleccionar = (desde, hasta) => {
        if (redactor.abierto()) redactor.abrir({ t: desde, tHasta: hasta });
        else reproductor.marcarRango(desde, hasta);
    };
    dibujo.wire();
    panel.wire();
    redactor.wire();
    general.wire();
    dictado.wire();
    if (enMac) micro.wire();

    // Soltar archivos en cualquier parte del bloque de este video, no solo
    // sobre el redactor o sobre una tarjeta.
    //
    // Si el redactor está abierto van al comentario que se está escribiendo; si
    // no, se abre uno en el cabezal y van ahí. Es la misma decisión que ya toma
    // el primer trazo del dibujo: soltar un archivo en el panel de comentarios
    // es querer comentar algo con ese archivo, y la alternativa —no hacer nada
    // y que el archivo rebote— deja al editor probando dónde había que soltar.
    //
    // Las zonas de la tarjeta y del redactor cortan la propagación, así que
    // esta solo se entera de lo que cayó en el aire que queda entre ellas.
    //
    // **DEUDA, verificada el 29/10: soltar sobre el VIDEO no hace nada.**
    // `.bloque-video` es, a pesar del nombre, la sección de comentarios y vive
    // adentro de `#panel`; el video y la línea de tiempo están en la columna
    // del medio, afuera de esta zona. Con ⌘E el panel se pliega entero y
    // entonces lo único que recibe archivos es el `#redactor`, porque su
    // propia zona viaja con el nodo cuando `paneles.js` lo muda a
    // `#redactor-compacto` —y solo si está abierto—.
    //
    // No se arregló acá porque cambia dónde se puede soltar y eso se mira, no
    // se deduce. El movimiento, cuando se decida: mover este atrapatodo a
    // `#vista-revision`, que cubre las tres columnas, y dejar que las zonas de
    // la tarjeta y del redactor sigan quedándose con lo suyo.
    adjuntos.zonaDeSoltar($('.bloque-video'), entradas => {
        if (!estado.version) return;
        if (!redactor.abierto()) redactor.abrir();
        redactor.recibir(entradas);
    });
    if (enMac) {
        pantalla.wire();
        remoto.wire();
        ajustes.wire();
    }
    paneles.wire();

    reproductor.al.comentar = () => redactor.abrir();
    reproductor.al.mirar = id => panel.mirar(id, true);
    reproductor.al.entrada = t => bordes.corregir('entrada', t);
    reproductor.al.salida = t => bordes.corregir('salida', t);
    reproductor.al.quitarTramo = bordes.quitarTramo;
    reproductor.al.ajustar = bordes.ajustarBorde;
    reproductor.al.cambiarTiempo = t => pantalla.seguir(t);
    // La segunda pantalla se entera de la velocidad en el acto y no en el
    // próximo `timeupdate`: un cuarto de segundo al ritmo viejo alcanza para
    // que se vaya y tenga que reenganchar, que se ve como un salto.
    reproductor.al.cambiarVelocidad = () => pantalla.seguir(reproductor.tiempo());
    panel.al.cambio = visor.refrescarMarcas;
    // Tocar una tarjeta la abre en el redactor, con el cabezal en su momento:
    // el cuadro que se va a ver en la miniatura es el del comentario.
    panel.al.editar = id => {
        panel.mirar(id, true);
        redactor.editar(comentarioPorId(id));
    };
    // Las tarjetas se rehacen enteras cuando cambian los comentarios, y el
    // redactor de una edición vive entre ellas: hay que volver a ponerlo en su
    // lugar.
    panel.al.pintado = paneles.ubicarRedactor;

    // El menú del `@` le habla al redactor, que es el único lugar donde se
    // escribe un comentario —nuevo o guardado—: la lista es la tira de ESE
    // comentario, porque el ámbito de `@[adjunto/…]` también lo es.
    menu.al.items = () => redactor.candidatosDelBorrador();
    menu.al.elegir = (campo, item, donde) => redactor.elegirDelMenu(item, donde);
    menu.wire();

    general.al.cambio = () => general.pintar();
    historial.al.cambio = guardar.pintarHistorial;
    redactor.al.guardar = guardar.guardarComentario;
    redactor.al.cambioEdicion = () => panel.resaltar();

    // Dibujar es, casi siempre, querer comentar eso: al primer trazo se abre el
    // redactor solo. El editor que solo quería señalar algo lo cierra con Esc.
    dibujo.al.primerTrazo = () => {
        if (!redactor.abierto()) redactor.abrir();
    };
    // Cada trazo cambia lo que dice la casilla del dibujo y qué puede deshacer
    // ⌘Z, así que las dos cosas se repintan juntas.
    dibujo.al.cambio = () => {
        redactor.pintarAdjuntos();
        guardar.pintarHistorial();
        pantalla.mandarTrazos();
    };
    // Elegir herramienta o color no cambia ningún trazo, pero sí cambia con qué
    // va a salir el próximo del Pencil: la paleta del iPad tiene que enterarse,
    // o muestra una forma y dibuja otra.
    // Elegir un lápiz o un color es querer dibujar: la mano se suelta sola.
    dibujo.al.eleccion = () => {
        encuadre.alternarMano(false);
        pantalla.mandarTrazos();
    };

    $('#btn-deshacer-todo').innerHTML = iconos.deshacer;
    $('#btn-rehacer-todo').innerHTML = iconos.rehacer;
    $('#btn-onda').innerHTML = iconos.onda;
    $('#btn-deshacer-todo').addEventListener('click', guardar.deshacer);
    $('#btn-rehacer-todo').addEventListener('click', guardar.rehacer);

    // Pantalla completa y luces bajas. Qué se ve en cada una lo deciden
    // `cine.css` y los atributos del `<body>` que escribe cada dueño (ver
    // `cine.js`), así que acá no hay nada que cablear.
    atajos.wire();
    foco.wire();
    cine.wire();
    teclado.wire();
    tecladoVirtual.wire();
}

async function arrancar() {
    $('#marca').innerHTML = marca(15);

    const info = await window.rv.appInfo();
    $('#version').textContent = `v${info.version}`;
    estado.ajustes = await window.rv.ajustesLeer();
    // Antes de cablear nada: los dos rótulos de «para qué sirve un adjunto» los
    // escribe el motor, y el primer selector que se pinte ya los necesita.
    await adjuntos.cargarUsos();

    // El doctor dice lo que puede ESTA Mac. Por la red el modelo de voz queda
    // de un lado y el micrófono del otro, así que lo que la Mac pueda no
    // alcanza.
    const d = await window.rv.doctor();
    estado.puedeDictar = enMac && d.puedeDictar;
    estado.dictadoMotivo = estado.puedeDictar ? null : (d.filas.find(f => !f.esta && !f.requerida) || {}).para;

    wire();
    dictado.pintarBotones();
    guardar.pintarHistorial();
    if (enMac) {
        await sondear('micro', micro.buscar);
        await sondear('pantalla', pantalla.revisar);
        await sondear('remoto', remoto.revisar);
    }
    await carpeta.pintarInicio();
    await carpeta.retomar();

    // Si falta algo, se dice ahora y con botón para instalarlo, antes de que
    // nadie intente abrir una carpeta y se encuentre con que no se puede.
    if (enMac) await sondear('dependencias', dependencias.avisoAlAbrir);
    anotar('ventana.lista', { version: info.version, puedeDictar: estado.puedeDictar, alcanza: d.ok });
}

arrancar();
