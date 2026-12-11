'use strict';
/**
 * teclado.js — A quién le toca cada tecla.
 *
 * Un solo `keydown` para toda la ventana y no uno por módulo, porque lo que
 * decide qué hace una tecla es el ORDEN en que se pregunta: Escape cierra lo
 * de más arriba primero, ⌘S tiene que llegar antes que el reproductor, las
 * teclas elegibles van últimas. Con un escuchador por módulo ese orden sería
 * el orden en que se cablearon, que no se lee en ningún lado. Acá se lee de
 * arriba abajo, y cada dueño contesta si la tecla era suya.
 */

import { $, enCampoDeTexto } from './chrome.js';
import { estado } from './estado.js';
import * as reproductor from './reproductor.js';
import * as panel from './comentarios.js';
import * as redactor from './redactor.js';
import * as ajustes from './ajustes.js';
import * as vistas from './vistas.js';
import * as paneles from './paneles.js';
import * as encuadre from './encuadre.js';
import * as onda from './onda.js';
import * as margenes from './margenes.js';
import * as cine from './cine.js';
import * as foco from './foco.js';
import * as atajos from './atajos.js';
import * as seleccion from './seleccion.js';
import * as lista from './lista-clases.js';
import { deshacer, rehacer } from './guardar.js';

function escape() {
    if (redactor.abierto()) return redactor.cerrar();
    if (!$('#modal-ajustes').hidden) return ajustes.cerrar();
    // Antes de soltar el Escape: las dos maneras de haberse quedado sin
    // interfaz. Primero las luces, que es lo más fácil de encender sin
    // querer, y después la pantalla completa.
    if (foco.encender(true)) return;
    if (cine.activo()) return void cine.salir();
    // Como en el Finder, Escape suelta la selección. Queda elegida la
    // abierta, que es el estado de siempre después de un clic.
    if (seleccion.seVe(estado.seleccion, estado.claseId)) {
        lista.elegir(estado.claseId ? seleccion.sola(estado.claseId) : seleccion.vacia());
        return;
    }
    if (estado.mirado) {
        estado.mirado = null;
        reproductor.mostrarDibujo(null);
        panel.resaltar();
    }
}

function tecla(e) {
    if (e.key === 'Escape') return escape();

    // Deshacer y rehacer andan en TODA la ventana, también con el cursor
    // adentro de un campo de texto. Adentro de un campo, ⌘Z es el de ese
    // campo —lo maneja el navegador— y acá no se toca; en cualquier otro
    // lado es el de la app.
    if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z') && !enCampoDeTexto(e)) {
        e.preventDefault();
        if (e.shiftKey) rehacer(); else deshacer();
        return;
    }

    if (!$('#modal-ajustes').hidden) return;

    // Con la pestaña de Render abierta no corre ningún atajo del
    // reproductor. No es que estorben: es que SÍ funcionarían. M dejaría un
    // marcador y abriría el redactor sobre un video que no está en
    // pantalla, y el espacio pondría a sonar la clase desde atrás de esta
    // vista. Los de la app —Escape, ⌘Z, ⌘S— siguen, y por eso esto va acá
    // abajo y no arriba de todo.
    if (vistas.enRender()) return;

    // Teclear es estar haciendo algo: a pantalla completa, trae de vuelta
    // el transporte para ver qué se movió. No hace nada fuera de cine.
    cine.despertar();

    // ⌘S y ⌘E pliegan las columnas de los costados, y ⌘B esconde la forma
    // de onda. Van ANTES del reproductor porque ese se va sin hacer nada en
    // cuanto ve un ⌘, y DESPUÉS del `return` de Ajustes: con el panel de
    // ajustes abierto no corre ningún atajo de la app, igual que con las
    // teclas de una letra.
    //
    // A diferencia del ⌘Z de más arriba, estos dos sí corren con el cursor
    // adentro de un campo de texto; el porqué está en `paneles.teclas`.
    if (paneles.teclas(e)) {
        e.preventDefault();
        return;
    }
    // ⌘F encaja el video, H es la mano y el espacio mantenido arrastra la
    // imagen acercada. Antes del reproductor, que se quedaría con el espacio.
    if (encuadre.teclas(e)) {
        e.preventDefault();
        return;
    }
    // ⇧Z alterna el zoom de la onda. Como las letras del reproductor, no
    // corre adentro de un campo: ahí es una Z mayúscula.
    if (!enCampoDeTexto(e) && onda.teclas(e)) {
        e.preventDefault();
        return;
    }
    if (margenes.teclas(e)) return e.preventDefault();
    if (reproductor.teclas(e)) return e.preventDefault();

    // Las dos elegibles van últimas a propósito: si alguien elige una tecla
    // que ya era de la app, gana la de la app. Es la regla que Ajustes
    // anuncia al grabarla («ojo: también es pausar»), y el orden contrario
    // sería peor —romper el shuttle sin avisar— que un atajo nuevo que no
    // responde y tiene un cartel explicando por qué.
    if (atajos.teclas(e)) e.preventDefault();
}

export function wire() {
    window.addEventListener('keydown', tecla);
}
