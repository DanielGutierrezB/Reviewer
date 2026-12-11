'use strict';
/**
 * ajustes.js — La pantalla de Ajustes: el modelo local, el dictado y qué tiene
 * esta Mac.
 *
 * Lo que se elige acá no es una preferencia estética: sin un modelo elegido, los
 * dos botones de mejorar redacción y el de preparar para Claude no hacen nada, y
 * el dictado no se refina. Por eso el botón «Probar» pregunta de verdad en vez
 * de mirar solo la lista: un modelo que figura instalado y no entra en memoria
 * falla recién al usarlo, que es a mitad de un refinado.
 */

import { $, avisar } from './chrome.js';
import { estado } from './estado.js';
import * as fmt from './formato.js';
import * as claude from './claude.js';
import * as dictado from './dictado.js';
import * as micro from './micro.js';
import * as actualizar from './actualizar.js';
import * as dependencias from './dependencias.js';
import * as atajos from './atajos.js';

const IDIOMA_CORTO = { es: 'Español', en: 'Inglés', auto: 'Auto' };
const PROVEEDOR_CORTO = { ollama: 'Ollama', openai: 'Compatible OpenAI', claude: 'Cuenta Claude' };

function recortar(texto, max = 24) {
    if (!texto || texto.length <= max) return texto || '';
    return `${texto.slice(0, max - 1)}…`;
}

/** Una línea por sección en el summary, para ver el estado sin desplegar. */
function pintarResumenes() {
    const micro = $('#dict-micro').selectedOptions[0]?.textContent?.trim() || 'Sistema';
    const dict = `${recortar(micro)} · ${IDIOMA_CORTO[$('#dict-idioma').value] || '—'}`;
    $('#aj-resumen-dictado').textContent = $('#dict-refinar').checked ? `${dict} · refina` : dict;

    let red = PROVEEDOR_CORTO[$('#llm-proveedor').value] || '—';
    const modelo = $('#llm-modelo').value;
    if ($('#llm-proveedor').value !== 'claude' && modelo) red += ` · ${recortar(modelo, 18)}`;
    const sesion = $('#claude-estado').textContent;
    if ($('#llm-proveedor').value === 'claude' && sesion.includes('iniciada')) red += ' · sesión ok';
    $('#aj-resumen-redaccion').textContent = red;

    const aviso = $('#update-aviso').textContent;
    const enVersion = $('#update-version').textContent.replace(/^Estás en la /, '').replace(/\.$/, '');
    if (aviso && aviso !== 'Nadie preguntó todavía en esta sesión.') {
        $('#aj-resumen-actualizaciones').textContent = recortar(aviso, 42);
    } else {
        $('#aj-resumen-actualizaciones').textContent = enVersion ? `v${enVersion}` : '';
    }

    $('#aj-resumen-render').textContent = $('#aj-taller-auto').checked
        ? 'Arranca solo'
        : 'A mano';

    const barra = $('#aj-en-la-barra').checked ? 'Queda en la barra' : 'Cerrar es salir';
    $('#aj-resumen-servicio').textContent = $('#aj-al-encender').checked ? `${barra} · abre al encender` : barra;

    const skill = $('#skill-aviso').textContent;
    const verSkill = skill.match(/versión ([\d.]+)/);
    $('#aj-resumen-skill').textContent = verSkill ? `Exportar · v${verSkill[1]}` : '';

    // Las dos teclas, en el renglón gris: es lo único que se quiere saber de
    // esta sección sin abrirla, y es justo lo que se olvida.
    $('#aj-resumen-atajos').textContent = atajos.ACCIONES
        .map(a => (atajos.leer(a.clave) ? atajos.bonito(atajos.leer(a.clave)) : '—'))
        .join(' · ');
}

function pintarResumenMac(doctor) {
    const caja = $('#aj-resumen-mac');
    if (!doctor) {
        caja.textContent = '';
        caja.classList.remove('es-alerta');
        return;
    }
    const faltan = doctor.filas.filter(f => !f.esta && f.requerida).length;
    caja.textContent = faltan ? `${faltan} requisito(s) pendiente(s)` : 'Todo listo';
    caja.classList.toggle('es-alerta', faltan > 0);
}

function configDeLaPantalla() {
    const proveedor = $('#llm-proveedor').value;
    return {
        proveedor,
        url: $('#llm-url').value.trim(),
        modelo: $('#llm-modelo').value || null,
        apiKey: $('#llm-apikey').value
    };
}

async function pintarProveedor() {
    const a = estado.ajustes;
    const proveedor = $('#llm-proveedor').value;
    const config = a.llm[proveedor] || {};
    $('#llm-url').value = config.url || '';
    $('#llm-apikey').value = config.apiKey || '';
    $('#fila-apikey').hidden = proveedor !== 'openai';
    // Con la cuenta de Claude no hay servidor al que apuntar ni lista que
    // buscar: la dirección y el botón «Buscar» no se esconden por prolijidad,
    // sino porque escribir algo ahí no haría nada y dejarlos invita a creer que
    // sí. Los modelos y el cartel de la sesión los pinta `claude.js`.
    $('#fila-claude').hidden = proveedor !== 'claude';
    $('#llm-url').closest('.fila').hidden = proveedor === 'claude';
    $('#llm-refrescar').hidden = proveedor === 'claude';
    if (proveedor === 'claude') {
        await claude.pintar(config.modelo);
        return;
    }

    const select = $('#llm-modelo');
    select.textContent = '';
    const vacio = document.createElement('option');
    vacio.value = '';
    vacio.textContent = '—';
    select.appendChild(vacio);
    if (config.modelo) {
        const opcion = document.createElement('option');
        opcion.value = config.modelo;
        opcion.textContent = config.modelo;
        opcion.selected = true;
        select.appendChild(opcion);
    }
}

async function guardar() {
    const proveedor = $('#llm-proveedor').value;
    const config = configDeLaPantalla();
    // Solo lo que esta pantalla toca. Los transportes que no son el activo no
    // viajan y quedan como estaban: el merge contra el disco lo hace
    // `engine/ajustes.parchear`, así que «probar LM Studio y volver a Ollama no
    // te reescribe el modelo que tenías» ya no depende de que este objeto se
    // arme bien.
    estado.ajustes = await window.rv.ajustesParchear({
        llm: {
            proveedor,
            // El de Claude guarda SOLO el modelo. No es un ahorro: es que no
            // tiene nada más: sin dirección, sin clave y sin token, porque la
            // sesión la tiene el CLI y acá no se guarda ninguna credencial.
            [proveedor]: proveedor === 'claude' ? { modelo: config.modelo } : {
                url: config.url,
                modelo: config.modelo,
                ...(proveedor === 'openai' ? { apiKey: config.apiKey } : {})
            }
        },
        dictado: {
            microfono: $('#dict-micro').value,
            idioma: $('#dict-idioma').value,
            refinar: $('#dict-refinar').checked
        }
    });
    // El de la barra tiene que seguir al de acá: son el mismo ajuste.
    micro.llenar($('#micro-elegido'));
    pintarResumenes();
}

async function buscarModelos() {
    const aviso = $('#llm-aviso');
    aviso.textContent = 'Buscando…';
    aviso.className = 'campo-aviso';
    const r = await window.rv.llmModelos(configDeLaPantalla());
    if (!r.ok) {
        aviso.textContent = `No se pudo hablar con ese servidor: ${r.error}`;
        aviso.className = 'campo-aviso is-mal';
        return;
    }

    const select = $('#llm-modelo');
    const elegido = select.value;
    select.textContent = '';
    const vacio = document.createElement('option');
    vacio.value = '';
    vacio.textContent = '—';
    select.appendChild(vacio);
    for (const nombre of r.modelos) {
        const opcion = document.createElement('option');
        opcion.value = nombre;
        opcion.textContent = nombre;
        if (nombre === elegido) opcion.selected = true;
        select.appendChild(opcion);
    }
    aviso.textContent = r.modelos.length
        ? `${r.modelos.length} modelo(s). Elegí uno chico: reescribir no es diseñar.`
        : 'Ese servidor no tiene modelos instalados.';
    aviso.className = `campo-aviso${r.modelos.length ? '' : ' is-mal'}`;
}

/**
 * El desplegable de micrófonos de Ajustes.
 *
 * La lista la trae `micro.js`, que es la misma que usa el de la barra de
 * arriba: dos listas armadas por separado se contradicen en cuanto alguien
 * enchufa algo con los Ajustes abiertos.
 */
async function pintarMicrofonos() {
    await micro.buscar();
    micro.llenar($('#dict-micro'));
    if (!micro.lista().some(d => d.label)) {
        $('#dict-aviso').textContent = 'Los nombres de los micrófonos aparecen después de dictar una vez (ahí el sistema pide permiso).';
    }
}

/**
 * Lo que tiene esta Mac. Las filas las dibuja `dependencias.js`, con sus
 * botones de instalar; acá solo se deduce lo que la ventana necesita saber
 * —si se puede dictar— y se cuenta la caché.
 */
let dependenciasMontadas = false;
async function pintarDoctor() {
    if (!dependenciasMontadas) {
        dependenciasMontadas = true;
        await dependencias.montar($('#deps-ajustes'));
    } else {
        await dependencias.refrescar();
    }
    const d = await window.rv.doctor();

    estado.puedeDictar = d.puedeDictar;
    estado.dictadoMotivo = d.puedeDictar
        ? null
        : (d.filas.find(f => !f.esta && !f.requerida) || {}).para;
    dictado.pintarBotones();

    $('#cache-aviso').textContent = d.cache.archivos
        ? `${d.cache.archivos} video(s) preparado(s), ${fmt.pesa(d.cache.bytes)}. Se rehacen solos.`
        : 'Todavía no hubo que preparar ningún video.';
    pintarResumenMac(d);
    pintarResumenes();
}

function avisarServicio(alEncender) {
    const aviso = $('#servicio-aviso');
    aviso.textContent = alEncender.motivo
        || (alEncender.aprobar ? 'macOS pide aprobarlo: Ajustes del Sistema → General → Ítems de inicio.' : '');
    aviso.className = `campo-aviso${alEncender.aprobar ? ' is-mal' : ''}`;
}

/**
 * Abrir al encender no se guarda en los ajustes: se le pregunta a macOS cada
 * vez que se abre el panel, porque el editor lo puede sacar desde Ajustes del
 * Sistema.
 */
async function pintarServicio() {
    const { alEncender } = await window.rv.servicioLeer();
    $('#aj-en-la-barra').checked = estado.ajustes.servicio.quedarseEnLaBarra;
    $('#aj-al-encender').checked = alEncender.activo;
    $('#aj-al-encender').disabled = !alEncender.disponible;
    avisarServicio(alEncender);
}

export async function abrir() {
    estado.ajustes = await window.rv.ajustesLeer();
    $('#llm-proveedor').value = estado.ajustes.llm.proveedor;
    await pintarProveedor();
    $('#dict-idioma').value = estado.ajustes.dictado.idioma;
    $('#dict-refinar').checked = estado.ajustes.dictado.refinar;
    $('#aj-taller-auto').checked = estado.ajustes.taller.arranque === 'solo';
    $('#taller-aviso').textContent = (await window.rv.tallerCarpeta())
        ? 'Esta carpeta tiene taller: Reviewer puede renderizarla.'
        : 'La carpeta abierta no está dentro de un curso con taller de Claude.';
    $('#llm-aviso').textContent = '';
    $('#dict-aviso').textContent = '';
    const skill = await window.rv.skillDatos();
    $('#skill-aviso').textContent = `Sale como ${skill.archivo}, de la versión ${skill.version}.`;
    $('#skill-aviso').className = 'campo-aviso';
    await pintarServicio();
    await pintarMicrofonos();
    await pintarDoctor();
    await actualizar.pintarEnAjustes();
    pintarResumenes();
    $('#modal-ajustes').hidden = false;
}

export function cerrar() {
    $('#modal-ajustes').hidden = true;
}

export function wire() {
    // La cajita «hay la 0.2.0» de la barra abre este panel. El gancho se ata acá
    // y no en `app.js` porque `actualizar.js` no puede importar a este módulo
    // —este ya lo importa a él— y porque el único que necesita saber de los dos
    // es justamente el que los junta.
    actualizar.al.verAjustes = abrir;
    actualizar.al.resumir = pintarResumenes;
    actualizar.wire();

    // Las dos filas de teclas se arman desde `atajos.js`, que es el que sabe
    // cuáles son y con qué chocan. Acá solo se le dice dónde y que avise
    // cuando cambie algo, para refrescar el renglón del summary.
    atajos.montar(pintarResumenes);

    $('#btn-ajustes').addEventListener('click', abrir);
    $('#ajustes-cerrar').addEventListener('click', cerrar);
    $('#modal-ajustes').addEventListener('click', e => {
        if (e.target === $('#modal-ajustes')) cerrar();
    });

    $('#llm-proveedor').addEventListener('change', async () => {
        // Pintar antes de guardar, y el orden importa: `pintar` deja en el
        // desplegable el modelo que ese transporte tenía guardado, y `guardar`
        // escribe lo que haya en la pantalla. Al revés se guardaría el modelo
        // del transporte anterior, que para el nuevo no quiere decir nada.
        await pintarProveedor();
        await guardar();
    });
    claude.wire(async () => {
        await pintarProveedor();
        pintarResumenes();
    });
    for (const sel of ['#llm-url', '#llm-apikey']) {
        $(sel).addEventListener('change', guardar);
    }
    $('#llm-modelo').addEventListener('change', guardar);
    $('#llm-refrescar').addEventListener('click', buscarModelos);

    $('#llm-probar').addEventListener('click', async () => {
        const aviso = $('#llm-aviso');
        aviso.textContent = 'Probando…';
        aviso.className = 'campo-aviso';
        await guardar();
        const r = await window.rv.llmProbar(configDeLaPantalla());
        aviso.textContent = r.ok
            ? `Anda: contestó en ${(r.ms / 1000).toFixed(1)} s.`
            : r.error;
        aviso.className = `campo-aviso${r.ok ? ' is-bien' : ' is-mal'}`;
    });

    for (const sel of ['#dict-micro', '#dict-idioma', '#dict-refinar']) {
        $(sel).addEventListener('change', guardar);
    }

    // Aparte de `guardar`, que manda el bloque del modelo y el del dictado
    // juntos: este es de otro tema y se parchea solo. Cambiarlo acá no
    // enciende ni apaga nada ahora — vale desde el próximo curso que se
    // encuentre, y el de ahora se maneja desde su propia pestaña.
    $('#aj-taller-auto').addEventListener('change', async e => {
        estado.ajustes = await window.rv.ajustesParchear({ taller: { arranque: e.target.checked ? 'solo' : 'a-mano' } });
        pintarResumenes();
    });

    // Vale desde la próxima vez que se cierre la ventana: no hay nada que
    // encender ahora.
    $('#aj-en-la-barra').addEventListener('change', async e => {
        estado.ajustes = await window.rv.ajustesParchear({ servicio: { quedarseEnLaBarra: e.target.checked } });
        pintarResumenes();
    });

    // La casilla queda como macOS diga, no como se tocó: si no lo registró,
    // tildada mentiría.
    $('#aj-al-encender').addEventListener('change', async e => {
        const alEncender = await window.rv.servicioAlEncender(e.target.checked);
        e.target.checked = alEncender.activo;
        avisarServicio(alEncender);
        pintarResumenes();
    });

    // La raíz abierta solo le dice al diálogo dónde proponer guardarlo; sin
    // carpeta abierta propone Descargas. Se puede sacar antes de abrir un
    // curso, que es justamente cuando un editor nuevo lo necesita.
    $('#btn-skill').addEventListener('click', async () => {
        const aviso = $('#skill-aviso');
        const r = await window.rv.skillExportar(estado.raiz || null);
        if (r.cancelado) return;
        aviso.textContent = r.ok ? `Guardado en ${r.ruta}` : r.error;
        aviso.className = `campo-aviso${r.ok ? ' is-bien' : ' is-mal'}`;
        if (r.ok) avisar('Skill exportado. Pasáselo a Claude antes de empezar.');
    });

    $('#btn-cache-vaciar').addEventListener('click', async () => {
        const r = await window.rv.cacheVaciar();
        $('#cache-aviso').textContent = r.ok ? 'Vaciado.' : r.error;
        if (r.ok) avisar('Listo. Los videos se vuelven a preparar cuando haga falta.');
    });
}
