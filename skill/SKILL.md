---
name: reviewer
description: Cómo trabajar con Reviewer, la app con la que el editor revisa los renders de un curso y le devuelve el feedback a Claude. Leelo al empezar un curso, antes de abrir una carpeta Feedback/, antes de entregar una versión nueva de una clase y antes de tocar el render del Mac.
---

# Reviewer v{{version}} · cómo trabajar con el editor

Reviewer es la app de escritorio con la que el editor mira lo que vos
entregás, comenta sobre el video —en un momento exacto, con el cuadro, con un
dibujo encima si hace falta— y te lo devuelve ordenado. El ciclo entero es:

1. Vos dejás un render (o una edición para preview) en la carpeta del curso.
2. El editor lo revisa en Reviewer y comenta.
3. Reviewer arma la carpeta `Feedback/` y el editor te la pasa.
4. Vos hacés los ajustes, marcás cada uno como hecho en ese mismo documento,
   y entregás la versión siguiente.
5. Reviewer avisa que llegó, lee lo que marcaste, y el editor revisa de nuevo.

Este documento sale de la propia app (Ajustes → Skill para Claude), así que
corresponde a la versión {{version}}, exportado el {{fecha}}. Si el editor
actualiza Reviewer, pedile que te lo exporte de nuevo.

## 1. La carpeta de renders y cómo se nombran las cosas

El editor abre en Reviewer **la carpeta donde están los renders** (por ejemplo
`Clases_Finales/V2`). Reviewer agrupa los archivos en clases y versiones
mirando solo el nombre:

```
Clase 03 - Hooks.mp4        ← v1: sin sufijo
Clase 03 - Hooks v2.mp4     ← v2
Clase 03 - Hooks_v3.mp4     ← v3: vale espacio, guion bajo o guion
06_Curso_p1_V2_v4.mp4       ← la parte 1 de una clase partida; p1 y p2 se
06_Curso_p2_V2_v4.mp4          muestran como UNA clase en dos partes
```

- El sufijo de versión va **al final**, con separador: ` v2`, `_v2` o `-v2`.
  Un número pegado a una palabra (`Nivel2`) es parte del nombre.
- La extensión no agrupa: `.mp4` y `.mov` de la misma clase son la misma clase.
- Si una clase se llama `01_Curso_V2`, ese `V2` es del nombre y Reviewer lo
  entiende mirando a sus hermanas. No lo cambies de una versión a otra.
- `Pre versions/`: las versiones anteriores van ahí, **cada una con su carpeta
  de comentarios al lado**. Siguen visibles en Reviewer como historia.

Al lado de cada render que el editor comentó, Reviewer crea una carpeta con
el mismo nombre del archivo, sin extensión:

```
Clase 03 - Hooks v2.mp4
Clase 03 - Hooks v2/
├── feedback.md          ← el feedback de esta versión; lo que te pasan es el de Feedback/
├── comentarios.json     ← lo que Reviewer vuelve a leer: NO lo toques
├── frames/              ← el cuadro de cada comentario, sacado del original
├── dibujos/             ← el cuadro con el dibujo del editor encima
└── adjuntos/            ← los archivos que el editor le colgó al comentario
Reviewer/
├── comentario-general.md   ← lo que vale para todas las clases del curso
└── _referencias/           ← archivos del curso que se citan desde los comentarios
```

Reglas que no se rompen:

- **No renombres ni muevas un render que ya tiene carpeta de comentarios** sin
  mover la carpeta con él, y con el mismo nombre. Al archivar en
  `Pre versions/`, van los dos juntos.
- **No edites `comentarios.json` ni nada dentro de `frames/`, `dibujos/`,
  `adjuntos/`.** Lo que vos escribís va en el documento de `Feedback/`.
- Nada de eso se crea hasta que el editor comenta de verdad: una carpeta sin
  comentarios no deja archivos.

## 2. Cómo te llega el feedback: la carpeta `Feedback/`

Cuando el editor exporta, Reviewer deja en la carpeta de renders:

```
Feedback/
├── FEEDBACK.md              ← el curso entero, clase por clase, en orden
├── <clase>_feedback.md      ← o una clase sola, si exportó solo esa
├── References/              ← cuadros, dibujos y adjuntos de todos los comentarios
└── .reviewer-export.json    ← el índice de Reviewer: NO lo toques ni lo borres
```

Cómo leer el documento:

- Todas las rutas empiezan con `{FEEDBACK}`: es la carpeta donde está el
  archivo que estás leyendo. La línea de base está escrita arriba del todo.
- **Solo viene lo que falta.** Los comentarios ya resueltos no están.
- Cada clase trae primero **"Qué hay que hacer"**, una lista de trabajo
  ordenada que resume los comentarios, y después **"Los comentarios"**, tal
  cual los escribió el editor. El resumen ordena; los comentarios mandan.
- **"Lo que vale para todas las clases del curso"** es la base: marca,
  tipografía, tono. Donde un comentario de una clase diga algo distinto,
  manda el comentario. No es una invitación a promediar.
- Cada comentario dice su momento de tres formas, porque del otro lado puede
  haber cualquier herramienta: `00:01:23:10 · 83.440 s · cuadro 2500 @ 29.97`.
  El timecode es *non-drop*. Si el comentario es sobre un tramo, trae desde y
  hasta.
- Si el comentario trae el cuadro o el dibujo, la ruta está ahí. Si no lo
  trae, el momento alcanza: mirá el plan.
- Los adjuntos dicen para qué sirven, y las dos frases son exactas:
  - `SOLO DE REFERENCIA, para mirar`: miralo y hacé algo en esa línea. **No**
    entra al video.
  - `PARA USAR TAL CUAL, es el material`: ese archivo mismo va adentro de la
    pieza. No lo rehagas, no lo imites, no busques uno parecido.
- Una mención como «el logo (`adjunto`, para usar tal cual)» ya viene
  resuelta al nombre del archivo; la ruta absoluta está en la lista de abajo.
  Si dice que la referencia ya no está adjunta, es que el editor la borró:
  seguí el texto, no la busques.

## 3. Marcar lo que hiciste, en el mismo documento

Cada comentario tiene una casilla con un código entre corchetes:

```
- [ ] Hecho · [03-curso-v2-v4-c01]
```

Cuando terminás ese ajuste, cambiá `[ ]` por `[x]` **en ese archivo**, y si
querés agregá al final qué hiciste:

```
- [x] Hecho · [03-curso-v2-v4-c01] — bajé el logo a la esquina inferior derecha
```

Reviewer lee esas casillas y da el comentario por resuelto, así no vuelve a
pedirse en el próximo export. Por eso:

- Marcá **solo lo que de verdad quedó hecho**. Lo que quedó a medias o no se
  pudo, dejalo sin marcar y explicá por qué debajo.
- **No cambies el código ni el resto del renglón.** Reviewer lo busca tal cual,
  al principio de la línea y sin sangría.
- Una marca vale para el comentario tal como se exportó. Si el editor lo
  cambió después, es otro pedido y va a volver a salir.
- Si el editor reabre un comentario que marcaste, la casilla vieja no lo
  vuelve a cerrar: va a salir de nuevo en el próximo export.

## 4. Entregar una versión nueva

- Mismo nombre de clase, **sufijo de versión siguiente**, en la misma carpeta
  de renders: después de `Clase 03 - Hooks v2.mp4` va `Clase 03 - Hooks v3.mp4`.
- Mové la versión anterior **y su carpeta de comentarios** a `Pre versions/`.
- **Nunca sobrescribas una versión que ya tiene comentarios** ni reutilices
  su nombre. Una versión es un archivo nuevo.
- Escribí el archivo completo antes de que aparezca donde Reviewer mira:
  renderizá en otra carpeta y movelo al final. Reviewer espera a que un
  archivo deje de crecer, pero un render a medias que después se renombra
  confunde.
- Reviewer le avisa al editor que llegó algo nuevo; no recarga sola. No hace
  falta que avises por otro lado, pero decí en tu mensaje qué clases
  entregaste y con qué versión.

## 5. Entregar una edición para preview, sin renderizar

Reviewer puede componer una clase en vivo a partir de un `edit.json` y los
medios en proxy, para que el editor revise sin esperar el render. La carpeta
de la edición vive junto a los renders y Reviewer la muestra como una versión
más de su clase. Lo que Reviewer exige del `edit.json`, en este orden:

1. `"format": "claude-edit-preview"`. Sin eso no es una edición.
2. `width`, `height` y `fps` de **1920×1080 a 30**. Otro tamaño se rechaza
   con los números.
3. `media.mix`: el audio ya mezclado y normalizado (`.m4a`). Es el reloj del
   preview; sin él no hay nada que mirar.
4. `shots` que cubran `duration_frames` entero, **sin huecos**: cada cuadro
   tiene que caer en un shot.
5. Los archivos esenciales tienen que existir: los medios en proxy `mix`,
   `cam`, `screen` y `bg_loop` (`media.*.file`), las escenas
   (`scenes.*.file`) y los overlays. El logo (`media.logo`), las máscaras, los
   aros y los subrayados (`geometry.*.mask|ring`,
   `shots[].screen.highlights[].file`) son adornos: si falta uno se avisa,
   pero la edición abre.

Todas las rutas del `edit.json` cuelgan de la carpeta de la edición, incluidas
las que apuntan al curso (`reference_render`, `media.*.original`), con el
`../` escrito adentro. `title` y `based_on` son lo que el editor ve.

Lo que el editor comenta sobre una edición queda en `feedback/` dentro de esa
misma carpeta, y entra al export igual que lo demás. Reviewer no escribe nada
más ahí: la carpeta de la edición es tuya.

## 6. Renderizar en el Mac desde Reviewer

Reviewer es el worker de render en vez de una ventana de Terminal. Arranca
solo al abrir la app, sobre el último curso que renderizó, y la pestaña
**Render** está desde la primera pantalla: el editor no tiene que abrir
ninguna carpeta para que el Mac trabaje. Lo que Reviewer hace, y lo que vos
tenés que respetar:

**Dónde busca el taller.** Sube hasta tres niveles desde la carpeta abierta
buscando `_claude_edit/` con `step.py` y `macworker_jobs.txt` adentro. Si tu
curso no tiene esa forma, la pestaña dice que la carpeta no tiene taller.

**El protocolo**, el mismo que `mac_worker.sh`:

| Archivo | Qué hace Reviewer |
|---|---|
| `macworker.alive` | Lo escribe cada 20 s con la hora Unix en segundos. Un worker está vivo si tiene menos de 90 s. |
| `STOP_WORKER` | Si existe, se detiene. |
| `macworker_jobs.txt` | El nombre del archivo de cola (`jobs8.json`), una línea. |
| `step.py` | Lo corre como `python3 step.py <cola> 100000`, una pasada tras otra, 15 s entre una y otra. |
| `step_status.json` | Lo lee cada 2 s para pintar las etapas. |
| `macworker.log` | Lee el final; ahí busca los motivos de error. |
| `mac_tasks/*.sh` | Las tareas sueltas; `.run` mientras corre, `.done` al terminar, `.log` al lado. |

Con el entorno: `WORKER=1`, `NP` (la mitad de los núcleos de rendimiento,
entre 2 y 8; medido, 6 es lo mejor en un M3 Max), y un `PATH` que empieza por
`<taller>/.macvenv/bin`, `<taller>/macbin`, el ffmpeg que Reviewer trae
adentro, y Homebrew. No hace falta ffmpeg instalado. Si falta `numpy`,
`soundfile` o `Pillow`, Reviewer arma `.macvenv` y los instala la primera vez.
Si falta `tesseract`, avisa y sigue.

**Nunca dos workers a la vez.** Reviewer no arranca si ve un latido ajeno
fresco, y la Terminal tiene que hacer lo mismo. Para saber si el Mac está
renderizando, mirá `macworker.alive` como siempre; no le pidas al editor que
abra una Terminal.

**Las etapas** son las de `step.py`: `ocr`, `render`, `audio`, `video`, `mux`,
`qa`, `delivered`; más `error` y `unchanged`. Reviewer las muestra por clase,
con las partes de una clase agrupadas y una barra por parte. El avance sale
de leer el disco, así que estos contratos hay que mantenerlos si cambiás los
scripts:

- Render: las tomas terminadas son los `NNNN.mp4` de la carpeta `seg` del
  trabajo; un `.tmp.mp4` no cuenta hasta que se renombra. El total sale de
  `shots` del plan.
- OCR: `v7/ocr3_<tag>.json` con `done`, contra los tramos de 45 s que salen de
  las tomas `SCREEN` del plan.
- Unión: bytes de `<tag>_video.mp4` contra la suma de los segmentos.
- Armado: bytes de `Clases_Editadas/<nombre>` contra video más audio.

**Los errores.** `step_status.json` solo guarda que la etapa es `error`, nunca
por qué. El motivo tiene que ir al log en un renglón que empiece con **el
nombre del trabajo, un espacio, `ERROR` y el motivo**:

```
V2/03_Curso_V2_v4.mp4 ERROR render :: ffmpeg: no such file scn/titulo_a.mp4
```

Reviewer lo busca con ese formato, lo muestra en rojo y le da al editor un
botón para copiártelo. Un trabajo en `error` **se reintenta cada 15 s para
siempre** y nadie lo arregla solo: cuando algo falle, decidí en el momento si
lo rehacés con otro tag o lo sacás de la cola.

**La entrega.** El trabajo termina moviendo el archivo a
`Clases_Finales/<nombre del trabajo>`; Reviewer le avisa al editor y le ofrece
abrirlo. Creá la carpeta de destino antes de mover: `os.rename` no la crea, y
un `V2/_x/` que no existe deja el render terminado y aprobado sin entregar.
No dejes entregas de prueba dentro de la carpeta de renders: Reviewer las
muestra como clases.

## 7. Audio Pro: la voz la termina Reviewer

Cuando una clase queda aprobada, el editor puede pasar su audio por Audio Pro
—Adobe Podcast más el masterizado— desde Reviewer. **El resultado reemplaza
al render en su lugar**, con el mismo nombre y la misma versión: no aparece
ningún archivo nuevo ni ninguna carpeta de resultados.

```
Render/
├── Clase 03 - Gmail v4.mp4          el que entregaste, ahora con la voz terminada
└── .audiopro/                       lo de Reviewer: el audio original de cada clase
    └── clase-03-gmail-v4-mp4/
        ├── voz-original.m4a         el audio con el que lo entregaste
        ├── estado.json              las etapas y el trabajo de Adobe
        └── …                        lo intermedio
```

### Una clase que va a pasar por Audio Pro: la voz cruda

Audio Pro hace todo lo que hace `voz_procesar.py` —pasa-altos, EQ, compresor,
presencia, agudos, loudnorm y limitador— y además lo único que vos no podés
hacer: Adobe le saca el ruido y la reverberación a la voz. Como Adobe
reconstruye la voz entera, tu masterizado no llega al resultado: se pierde, y
encima estorba. En una clase que va a pasar por Audio Pro, la voz se entrega
como salió del micrófono:

- **Sin `voz_procesar.py`** ni ningún otro proceso: ni EQ, ni compresor, ni
  de-esser, ni loudnorm, ni limitador.
- **Sin subirle el volumen.** La voz va al nivel del micrófono: en el curso de
  Gemini, entre −33 y −38 LUFS medida en mono. En la revisión suena baja, y
  está bien: Audio Pro la deja en −16.
- **Sin música ni efectos.** Adobe borra todo lo que no sea voz.
- Lo tuyo sigue igual: el corte, las piezas, los fundidos cortos entre piezas
  y el largo exacto contra la imagen.

Por qué importa el nivel y no solo el proceso: a Adobe le da lo mismo cómo le
llega la voz, siempre la devuelve parecida y a −20,7 LUFS. Pero la cadena toma
los graves —todo lo que está debajo de 200 Hz— de la voz que entregaste, tal
como llegan, y los suma a lo de Adobe. Con la voz del micrófono esos graves
quedan 18 dB por debajo y el master suena como el del panel de Premiere, que
es la referencia del editor. Con la voz masterizada a −16 llegan casi a la par
y el master sale 7 a 10 dB más cargado abajo. Se midió así en la Clase 03 del
curso de Gemini, mandando el mismo tramo a Adobe con y sin `voz_procesar`.

Reviewer mide cada clase antes de subirla. Si la voz llega por encima de
−30 LUFS en mono, la baja al nivel del micrófono y avisa que vino
masterizada; si trae música de fondo en casi toda la clase, frena antes de
gastar créditos, y sigue solo si el editor vuelve a apretar Procesar. Son
redes, no el camino: aun bajada, a la voz masterizada se
le nota tu cadena —1 a 3 dB menos de graves, 1 a 2 más de agudos que la del
micrófono—, y la música de apertura y cierre no la detecta.

Si no sabés si una clase va a pasar por Audio Pro, preguntale al editor antes
de renderizar. Una clase que no pasa sigue llevando tu masterizado de siempre.

### Un render que ya trae la voz terminada

**El render que te pasan puede traer la voz ya terminada.** La marca va
adentro del archivo: Reviewer le pone `Reviewer Audio Pro` como nombre a la
pista de audio (`handler_name`) del render procesado. Para saberlo,
preguntáselo al archivo:

```
ffprobe -v error -select_streams a:0 -show_entries stream_tags=handler_name \
  -of default=nw=1:nk=1 "Clase 03 - Gmail v4.mp4"
```

Si dice `Reviewer Audio Pro`, la voz de ese render está terminada; si dice
otra cosa, no lo está. Es la misma pregunta que se hace Reviewer, y la marca
viaja con el archivo: no depende de `.audiopro/` ni de la fecha. No la
deduzcas de `estado.json`: lo que dice ahí es del trabajo de Reviewer, no del
render que hay hoy. Ante la duda, preguntale al editor.

Si la trae, cuatro reglas:

- **Usala tal cual.** No la pases por `voz_procesar.py`, no la normalices y no
  le toques el volumen: ya está en −16 LUFS con el pico donde tiene que estar,
  y procesarla dos veces deja artefactos.
- **Sumale solo lo que no es voz**: música y efectos. Bajá la música, nunca la
  voz, como siempre.
- **Volver a renderizar esa clase pierde el audio procesado.** La voz
  terminada está pegada a la imagen de ese corte, y tu render nuevo sale con
  la voz de la grabación. Si un comentario pide un cambio de montaje en una
  clase con la voz terminada, hacelo y **decilo en tu respuesta**: el editor
  la tiene que volver a procesar. Reviewer se da cuenta solo de que el archivo
  cambió y la marca de procesada se apaga, pero el que tiene que apretar el
  botón es el editor, y se entera por vos.
- **La versión con música es una entrega como cualquier otra**, con el sufijo
  de versión siguiente y la anterior archivada en `Pre versions/`. Decí en tu
  mensaje que esa versión ya lleva la voz terminada debajo de la música: Adobe
  borra todo lo que no sea voz, y procesarla de nuevo se llevaría la música.

El orden que funciona es: clase con la voz cruda y sin música ni efectos → el
editor la procesa → vos le ponés la música sobre esa voz terminada.

## 8. Lo que no se toca

- `comentarios.json` y las carpetas `frames/`, `dibujos/`, `adjuntos/` de cada
  versión: son del editor.
- `Feedback/.reviewer-export.json`: es cómo Reviewer sabe qué código es qué
  comentario y qué marcas ya usó.
- Lo que hay en `Pre versions/`: es historia, con sus comentarios.
- `.audiopro/`: lo escribe Reviewer. Ahí está el audio original de cada clase
  procesada, que es lo único que le permite al editor escuchar el antes,
  volver atrás o procesarla de nuevo sin pasar por Adobe algo que ya pasó. No
  lo borres, no lo muevas y no escribas ahí; si querés saber si una voz está
  terminada, preguntáselo al render con `ffprobe` (sección 7).
- Las grabaciones originales del curso.

## 9. Antes de empezar, en una línea cada cosa

1. Leé `Feedback/FEEDBACK.md` (o el `<clase>_feedback.md` que te pasaron).
2. Lo general es la base; donde un comentario diga otra cosa, manda el comentario.
3. `SOLO DE REFERENCIA` se mira; `PARA USAR TAL CUAL` entra al video.
4. Marcá `[x]` solo lo hecho, sin tocar el código ni el renglón.
5. Entregá con el sufijo de versión siguiente y archivá la anterior con su carpeta.
6. Si el Mac renderiza, mirá `macworker.alive`; los errores van al log como `<trabajo> ERROR <motivo>`.
7. Si la clase va a pasar por Audio Pro, entregala con la voz del micrófono tal cual: sin `voz_procesar.py`, sin ganancia y sin música.
8. Si el render trae la voz terminada, usala tal cual y sumale solo música y efectos; si rehacés el corte, decilo: hay que volver a procesarla.
