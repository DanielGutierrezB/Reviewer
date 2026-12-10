#!/bin/bash
#
# tools/sync-audiopro.sh — Trae el motor de Audio Pro a `engine/audiopro/`.
#
#   bash tools/sync-audiopro.sh
#
# El motor —la cadena de masterizado y el cliente de Adobe Podcast— no se
# escribió acá: vive en el panel de Premiere
# (github.com/DanielGutierrezB/Audio_Pro), que a su vez lo tiene fijado a una
# versión de Audio_Education. Reviewer usa una copia de ese mismo código, del
# mismo tag, para que las dos herramientas suenen igual.
#
# **Una copia y no una dependencia**, por lo mismo que el panel: el motor corre
# adentro de una app empaquetada, sin `npm install` y sin red. Lo que cuesta
# una copia es que se puede editar a mano y nadie se entera — y el propio panel
# documenta ese modo de falla: un de-esser roto que sobrevivió meses. Por eso
# acá la copia queda con su huella en `MANIFIESTO.json` y
# `tests/audiopro.test.js` la compara en cada corrida: una línea cambiada a
# mano falla la suite.
#
# Para actualizar: cambiar TAG, correr esto, correr los tests y commitear el
# diff entero.
#
# Lo que NO se copia es `bin-paths.js`: el del panel busca los binarios adentro
# de una extensión CEP y el nuestro los pide a `engine/paths.js`. Está escrito
# a mano en `engine/audiopro/bin-paths.js` y este script no lo toca.
set -euo pipefail

cd "$(dirname "$0")/.."

UPSTREAM="https://github.com/DanielGutierrezB/Audio_Pro.git"
TAG="v0.1.4"
DESTINO="engine/audiopro"

MODULOS=(
    pipeline.js
    metrics.js
    fusion.js
    align.js
    ffmpeg-run.js
    presets.js
    settings.js
    render-manifest.js
    CORE_VERSION.js
)
# `enhance/` entero y no archivo por archivo: una carpeta copiada tal cual es
# algo que el manifiesto puede comprobar; una lista elegida a mano envejece.
CARPETAS=(enhance)

# `align-to-original.js` vive en `plugin/js/` y no en `plugin/core/`, pero no
# tiene nada de Premiere adentro —solo `core/align` y `core/ffmpeg-run`— y
# resuelve exactamente el problema que tenemos acá: Adobe devuelve el audio
# recortado del principio, y `core/align` arregla eso recortándole la cabeza
# al ORIGINAL. Para una carpeta de archivos sueltos está bien; para un render
# es un desastre silencioso, porque el original es el reloj del video y el
# master quedaría adelantado. Esto hace lo contrario: rellena o recorta lo que
# devolvió Adobe hasta que ocupa exactamente el mismo lapso que el original.
SUELTOS=("js/align-to-original.js:align-to-original.js")

command -v git >/dev/null || { echo "Falta git."; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "→ clonando Audio_Pro en $TAG"
git clone --quiet --depth 1 --branch "$TAG" "$UPSTREAM" "$TMP/src" \
    || { echo "No se pudo clonar $UPSTREAM en el tag $TAG"; exit 1; }

ORIGEN="$TMP/src/plugin/core"
[ -d "$ORIGEN" ] || { echo "Ese tag no tiene plugin/core."; exit 1; }

mkdir -p "$DESTINO"
for m in "${MODULOS[@]}"; do
    cp "$ORIGEN/$m" "$DESTINO/$m"
    echo "  $DESTINO/$m"
done
for d in "${CARPETAS[@]}"; do
    rm -rf "${DESTINO:?}/$d"
    cp -R "$ORIGEN/$d" "$DESTINO/$d"
    echo "  $DESTINO/$d/ (la carpeta entera)"
done
# Lo de `plugin/js/` baja un nivel —acá no hay un `core/` aparte— así que sus
# `require('../core/x')` pasan a `require('./x')`. Es la única edición, y es
# mecánica: el manifiesto guarda la huella de lo que queda escrito, así que
# una edición a mano sigue fallando los tests.
for s in "${SUELTOS[@]}"; do
    cp "$TMP/src/plugin/${s%%:*}" "$DESTINO/${s##*:}"
    perl -pi -e "s{require\('\.\./core/}{require('./}g" "$DESTINO/${s##*:}"
    echo "  $DESTINO/${s##*:} (de plugin/${s%%:*})"
done

CORE_VERSION=$(node -p "require('./$DESTINO/CORE_VERSION.js')")

node - "$DESTINO" "$TAG" "$CORE_VERSION" <<'JS'
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const [destino, tag, core] = process.argv.slice(2);

/** Cada archivo del motor con su sha256. `bin-paths.js` es nuestro y no entra. */
function huellas(dir, prefijo = '') {
    const salida = {};
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const rel = prefijo ? `${prefijo}/${e.name}` : e.name;
        if (e.isDirectory()) Object.assign(salida, huellas(path.join(dir, e.name), rel));
        else if (e.name.endsWith('.js') && rel !== 'bin-paths.js') {
            salida[rel] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, e.name))).digest('hex');
        }
    }
    return salida;
}

fs.writeFileSync(
    path.join(destino, 'MANIFIESTO.json'),
    `${JSON.stringify({ repo: 'DanielGutierrezB/Audio_Pro', tag, core, archivos: huellas(destino) }, null, 4)}\n`
);
JS

echo
echo "Motor de Audio Pro $TAG (core $CORE_VERSION) en $DESTINO."
echo "bin-paths.js es nuestro y no se tocó. Corré: node tests/run.js"
