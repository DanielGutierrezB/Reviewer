'use strict';
/**
 * main/comentarios.js — Los comentarios de una versión y los archivos que se
 * les cuelgan.
 *
 * Es el grupo de canales más grande del puente y el más parejo: cada uno hace
 * un cambio en el disco con `engine/comentarios.js` y contesta con
 * `estadoDe()` —por `cambiado()`, que además les avisa a las otras ventanas—,
 * que es el estado ENTERO de la versión. Nunca un parche. La
 * ventana no tiene que saber qué tocó cada operación ni acordarse de pedir lo
 * que faltaba, y por eso agregar un campo a un comentario no obliga a repasar
 * trece handlers.
 *
 * Acá no hay estado propio a propósito: la carpeta abierta la tiene
 * `main/carpeta.js` y de ella llega solo `contextoDe`. Si este módulo se
 * guardara una copia de algo, sería la segunda fuente de verdad sobre un
 * árbol de archivos que se edita también con el Finder.
 */

const { dialog } = require('electron');
const fs = require('fs');
const path = require('path');

const adjuntosLib = require('../engine/adjuntos');
const comentariosLib = require('../engine/comentarios');
const encargo = require('../engine/encargo');
const frames = require('../engine/frames');
const referenciasLib = require('../engine/referencias');
const workspace = require('../engine/workspace');

/** Lo que este módulo necesita del resto del proceso principal. Lo pone `registrar`. */
let puente = {
    ventanaPrincipal: () => null,
    anotar: () => {},
    mandar: () => {},
    permitir: ruta => ruta,
    contextoDe: rutaVideo => ({ rutaVideo })
};

/**
 * Lo que la ventana recibe después de cada cambio: el estado entero del disco.
 *
 * Con el `e` del pedido, porque las urls de las miniaturas son de quien
 * pregunta: la Mac las pide por `reviewer://` y el iPad por HTTP.
 */
function estadoDe(rutaVideo, datos, e) {
    const carpeta = workspace.carpetaDeVersion(rutaVideo);
    const archivos = workspace.archivosDeVersion(rutaVideo);
    // Las miniaturas se piden por el mismo protocolo que el video, así que hay
    // que habilitarlas una por una: el PNG de un comentario recién hecho no
    // estaba en la lista cuando se abrió la carpeta.
    const conUrls = datos.comentarios.map(c => ({
        ...c,
        frameUrl: c.frame ? puente.permitir(path.join(carpeta, c.frame), e) : null,
        dibujoUrl: c.dibujo ? puente.permitir(path.join(carpeta, c.dibujo), e) : null,
        // El adjunto viaja con su ruta absoluta además de la relativa: la
        // relativa es la que se guarda —la carpeta se muda—, pero la ventana
        // la necesita entera para el «Mostrar en el Finder» y para el title.
        adjuntos: c.adjuntos.map(a => {
            const absoluta = path.join(carpeta, a.archivo);
            return {
                ...a,
                ruta: absoluta,
                // Miniatura solo si es una imagen. Un PDF servido por el
                // protocolo le daría un `<img>` roto a la tarjeta, que es peor
                // que un icono: parece que el archivo se perdió.
                url: a.tipo === 'imagen' ? puente.permitir(absoluta, e) : null
            };
        }),
        // La tira numerada: el cuadro, el dibujo y los adjuntos con su número
        // y su token. **La cuenta la hace el motor**, por lo mismo que
        // `referencias.listar` arma ahí el token: el badge que dibuja la
        // tarjeta y la referencia que resuelve el `feedback.md` tienen que
        // salir de la misma función o un día dicen cosas distintas.
        tira: adjuntosLib.tira(c, carpeta).map(i => ({
            ...i,
            url: !i.falta && i.tipo === 'imagen' ? puente.permitir(i.ruta, e) : null
        }))
    }));
    const general = puente.contextoDe(rutaVideo).general;
    return {
        ...datos,
        comentarios: conUrls,
        // El encargo que ya no resume lo que hay no se muestra: en el panel
        // parecería la lista completa de lo que se le va a pedir a Claude.
        instruccion: encargo.vigente(datos, general && general.texto) ? datos.instruccion : null,
        carpeta,
        rutaFeedback: archivos.feedback,
        existeFeedback: fs.existsSync(archivos.feedback),
        cuenta: comentariosLib.cuenta(datos)
    };
}

/**
 * `estadoDe` después de un cambio, y el aviso a las otras ventanas.
 *
 * Con el iPad y la Mac en la misma clase, lo que se comenta en uno tiene que
 * aparecer en el otro. El motor ya relee el disco antes de cada guardado, así
 * que dos ventanas escribiendo no se pisan; lo que faltaba es que la que no
 * escribió se entere. A los DEMÁS (`canales.LOS_DEMAS`): el que hizo el cambio
 * tiene en la mano este mismo estado, que es lo que se le contesta.
 *
 * El aviso no lleva los comentarios, solo de qué versión son y cuántos hay: la
 * que lo tiene abierto los pide —con las urls de quien pregunta, que no son
 * las mismas en la Mac que en el iPad— y a la que no, le alcanza para el
 * número del renglón.
 */
function cambiado(rutaVideo, datos, e) {
    const estado = estadoDe(rutaVideo, datos, e);
    puente.mandar('comentarios-cambian', {
        ruta: rutaVideo,
        comentarios: estado.comentarios.length,
        tieneComentarios: estado.existeFeedback
    }, e);
    return estado;
}

/**
 * La miniatura de un archivo que TODAVÍA no se copió.
 *
 * Mientras se redacta el comentario no hay nada en el disco —esa es la regla—,
 * así que la vista previa tiene que salir del archivo donde está. Se habilita
 * su ruta de origen en la lista blanca del protocolo, que es lo mismo que se
 * hace con los PNG de los comentarios.
 *
 * **Acá no se verifica de dónde salió la ruta.** En la práctica la eligió el
 * editor en un diálogo del sistema o la soltó en la ventana, que es el mismo
 * gesto de consentimiento que abrir una carpeta, pero el handler no lo
 * comprueba: acepta la que le mande el renderer. Lo que de verdad la acota es
 * el filtro de imagen de acá abajo y que la ventana corre con
 * `default-src 'none'`, sin contenido remoto y sin Node —para abusar de esto
 * hay que tener ya ejecución en el renderer, y ahí leer un PNG del disco es el
 * menor de los problemas—. Se deja escrito porque el que lea `permitir()` no
 * tiene que creer que alguien valida.
 *
 * Solo para imágenes: de un PDF no hay miniatura que mostrar y habilitarlo
 * sería ampliar la lista blanca sin que nadie lo vaya a mirar.
 */
function ojear(ruta, e) {
    try {
        if (referenciasLib.claseDe(ruta) !== 'imagen') return { url: null };
        if (!fs.existsSync(ruta) || fs.statSync(ruta).isDirectory()) return { url: null };
        return { url: puente.permitir(ruta, e) };
    } catch (err) {
        return { url: null };
    }
}

function registrar(dependencias) {
    puente = { ...puente, ...dependencias };

    // ─── Comentarios ──────────────────────────────────────────────────

    puente.handle('comentarios-leer', (e, ruta) => {
        const ctx = puente.contextoDe(ruta);
        return estadoDe(ruta, comentariosLib.leer(ruta, ctx.media), e);
    });

    puente.handle('comentario-agregar', (e, { ruta, comentario } = {}) => {
        const ctx = puente.contextoDe(ruta);
        const { datos, id } = comentariosLib.agregar(ruta, comentario, ctx);
        puente.anotar('comentario.nuevo', { con: comentario.tHasta ? 'rango' : 'instante', total: datos.comentarios.length });
        return { ...cambiado(ruta, datos, e), nuevo: id };
    });

    puente.handle('comentario-editar', (e, { ruta, id, cambios } = {}) => {
        const ctx = puente.contextoDe(ruta);
        return cambiado(ruta, comentariosLib.editar(ruta, id, cambios, ctx), e);
    });

    puente.handle('comentario-borrar', (e, { ruta, id } = {}) => {
        const ctx = puente.contextoDe(ruta);
        puente.anotar('comentario.borra', {});
        return cambiado(ruta, comentariosLib.borrar(ruta, id, ctx), e);
    });

    /**
     * Deja la versión como estaba en un momento anterior (o posterior). Es lo que
     * hay detrás de `Cmd+Z` y `Cmd+Shift+Z`.
     *
     * La ventana manda el JSON entero y no «qué deshacer» porque el motor ya sabe
     * escribir un estado completo —es lo que hace en cada guardado— y porque una
     * lista de operaciones inversas, una por acción, es una lista que se olvida de
     * la última que alguien agregó.
     */
    puente.handle('comentarios-aplicar', (e, { ruta, datos } = {}) => {
        const ctx = puente.contextoDe(ruta);
        return cambiado(ruta, comentariosLib.aplicar(ruta, datos, ctx), e);
    });

    // ─── Los adjuntos de un comentario ────────────────────────────────

    /** Los dos usos, tal como los escribió el motor. El selector se arma con esto. */
    puente.handle('adjuntos-usos', () => adjuntosLib.USOS);

    puente.handle('elegir-adjuntos', async e => {
        const r = await dialog.showOpenDialog(puente.ventanaPrincipal(), {
            properties: ['openFile', 'multiSelections'],
            buttonLabel: 'Adjuntar',
            message: 'Archivos para que Claude los mire, o para que los use tal cual'
        });
        if (r.canceled) return [];
        return r.filePaths.map(ruta => ({ ruta, nombre: path.basename(ruta), ...ojear(ruta, e) }));
    });

    puente.handle('adjunto-ojear', (e, ruta) => (ruta ? ojear(ruta, e) : { url: null }));

    /**
     * Copia los archivos a la carpeta de la versión y se los cuelga al comentario.
     *
     * Vuelve con los que no se pudieron copiar en vez de tirar: cinco archivos
     * arrastrados de los cuales uno estaba en un disco desmontado son cuatro
     * adjuntos que ya son trabajo hecho.
     */
    puente.handle('comentario-adjuntar', (e, { ruta, id, entradas } = {}) => {
        const ctx = puente.contextoDe(ruta);
        const limpias = (entradas || []).map(x => ({
            nombre: x.nombre,
            uso: x.uso,
            origen: x.origen || null,
            bytes: x.bytes ? Buffer.from(x.bytes) : null
        }));
        const r = comentariosLib.adjuntar(ruta, id, limpias, ctx);
        puente.anotar('adjunto.suma', { cuantos: r.puestos.length, fallados: r.fallados.length });
        return { ...r, estado: cambiado(ruta, r.datos, e) };
    });

    puente.handle('comentario-adjunto-quitar', (e, { ruta, id, archivo } = {}) => {
        const ctx = puente.contextoDe(ruta);
        puente.anotar('adjunto.quita', {});
        return cambiado(ruta, comentariosLib.quitarAdjunto(ruta, id, archivo, ctx), e);
    });

    puente.handle('comentario-adjunto-uso', (e, { ruta, id, archivo, uso } = {}) => {
        const ctx = puente.contextoDe(ruta);
        return cambiado(ruta, comentariosLib.usarAdjunto(ruta, id, archivo, uso, ctx), e);
    });

    /** Tira la papelera de una versión: se llama al soltar su historial. */
    puente.handle('papelera-vaciar', (e, ruta) => {
        if (ruta) workspace.vaciarPapelera(ruta);
        return { ok: true };
    });

    /**
     * Guarda el cuadro y, si vino, el dibujo de un comentario.
     *
     * Es un paso aparte de «agregar» porque sacar el cuadro con ffmpeg tarda medio
     * segundo y la tarjeta del comentario tiene que aparecer en el acto: primero se
     * escribe el texto, después aparece la miniatura.
     *
     * `cuadro` viene solo con una edición: no hay archivo del que ffmpeg pueda
     * sacarlo, y la ventana manda el PNG que compuso.
     */
    puente.handle('comentario-imagenes', async (e, { ruta, id, t, dibujo, cuadro: compuesto } = {}) => {
        const ctx = puente.contextoDe(ruta);
        const fps = (ctx.media && ctx.media.fps) || 25;
        const cambios = {};

        const cuadro = compuesto
            ? frames.guardarCuadro(ruta, { id, t, fps }, Buffer.from(compuesto))
            : await frames.sacar(ruta, { id, t, fps });
        if (!cuadro.ok) {
            puente.anotar('cuadro.falla', { error: cuadro.error });
            return { ok: false, error: cuadro.error, estado: estadoDe(ruta, comentariosLib.leer(ruta, ctx.media), e) };
        }
        cambios.frame = cuadro.relativa;

        if (dibujo) {
            try {
                const compuesto = await frames.guardarDibujo(
                    ruta, { id, t, fps }, Buffer.from(dibujo), cuadro.absoluta
                );
                cambios.dibujo = compuesto.relativa;
            } catch (err) {
                puente.anotar('dibujo.falla', { error: err.message });
            }
        }

        return { ok: true, estado: cambiado(ruta, comentariosLib.editar(ruta, id, cambios, ctx), e) };
    });
}

module.exports = { registrar, estadoDe, cambiado };
