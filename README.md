# Reviewer

Una interfaz de feedback para Claude.

Claude edita y deja los renders en una carpeta. Reviewer los abre como un
reproductor con un panel de comentarios al lado, y todo lo que se comenta —el
texto, el momento exacto, el cuadro, el dibujo encima del cuadro— sale escrito
como archivos que Claude puede leer. Cuando el review termina, lo que se le pasa
a la sesión que ya está abierta es una ruta.

No es Frame.io con menos cosas. Frame.io le habla a una persona que después
traduce; acá del otro lado hay un modelo, y eso cambia qué tiene que decir el
archivo: ninguna ruta hay que adivinarla, los tiempos van de tres formas
distintas, y cada imagen viene con la instrucción de abrirla **antes** de tocar
la edición.

Alrededor de eso, Reviewer hace lo demás que el curso necesita del Mac: es el
worker que renderiza lo que Claude deja en el taller (la pestaña **Render**),
termina la voz de las clases aprobadas con **Audio Pro**, y se abre entera
desde el iPad o el celular por **Tailscale**, también con la Mac sin ventana,
desde la barra de menú.

---

## Cómo se usa

1. **Elegís la carpeta** donde Claude deja los renders. Pueden estar todos
   sueltos; el nombre base es lo que agrupa.
2. **Reviewer junta las versiones.** `Clase 03 - Hooks.mp4`,
   `Clase 03 - Hooks v2.mp4` y `Clase 03 - Hooks_v3.mp4` son una sola clase con
   tres versiones. Se abre la última y se puede volver a cualquier anterior.
3. **Comentás.** Pausás donde sea y apretás `M`, o marcás un tramo con `⇧I` y
   `⇧O`, o directamente dibujás encima del cuadro: el primer trazo abre el
   comentario solo. El comentario se escribe en el panel de la derecha, nunca
   encima del video, para que se pueda dibujar mientras se escribe, y `↵` lo
   guarda.
4. **El archivo de cada versión se escribe mientras tanto.** Cada comentario
   queda en el `feedback.md` de esa versión en el momento; no hay que guardar.
5. **Exportás para Claude.** **Exportar todo para Claude** arma la carpeta
   `Feedback/` con el curso entero —cada clase con su lista «Qué hay que hacer»
   arriba y solo lo que falta— y deja la ruta del documento en el
   portapapeles, para pegársela a Claude. **Exportar esta clase** arma uno
   solo con la clase abierta.
6. **Claude marca lo hecho y entrega la versión siguiente.** Reviewer lee las
   casillas que Claude tildó en ese documento, da esos comentarios por
   resueltos y avisa cuando llega un render nuevo.

### El skill para Claude

Antes de empezar un curso, Claude tiene que saber cómo trabaja esta app: cómo
lee la carpeta `Feedback/`, qué significan los dos rótulos de un adjunto, cómo
marca lo hecho, con qué nombre entrega una versión nueva y qué contratos
respeta el render del Mac. Todo eso está escrito en **`skill/SKILL.md`**, en
este repo, y sale de la app en **Ajustes → Skill para Claude → Exportar
skill…** con la versión de la app adentro.

Vive en el repo y no en la carpeta de un curso a propósito: cada cosa que la
app empieza a hacer cambia lo que Claude tiene que saber, y la única manera de
que ese texto no quede atrás es que se versione con el código que describe.
`tests/skill.test.js` falla si el skill deja de decir, tal cual, las frases que
el código escribe y lee —los rótulos de los adjuntos, la casilla de hecho, el
formato del error del taller, los nombres de carpeta—. Cuando cambies una de
esas, cambiá el skill; cuando cambies el skill, subí la versión como con
cualquier otro cambio, y la próxima exportación lo lleva.

Para instalarlo como skill de Claude va en `~/.claude/skills/reviewer/SKILL.md`;
para pasárselo en un chat, alcanza con dejarlo al lado del curso y nombrarlo.

### Elegir varias clases y el clic derecho

La lista elige como el Finder: el clic simple elige una y la abre, como
siempre; **⌘ clic** suma o saca una, y **⇧ clic** toma el rango desde la última
tocada, los dos sin cambiar lo que está en el visor. `Esc` suelta la
selección.

Son dos estados y se ven por dos canales: la clase **abierta** en el visor es
la de siempre, fondo gris con marco; las **elegidas** llevan relleno azul y una
barra de acento a la izquierda. Una que es las dos cosas tiene el relleno y el
marco, que ahí pasa a azul. Elegida solo la abierta no se pinta distinto: es
lo de siempre después de un clic.

El **clic derecho** actúa sobre toda la selección si se hizo sobre una
elegida, y si no, esa pasa a ser la única elegida. Cada opción dice sobre
cuántas actúa, y la que no aplica queda gris con el motivo al pasar el mouse:
volver al audio original, procesar el audio, mostrar en Finder, copiar la
ruta, y borrar.

**Borrar tiene dos opciones porque un renglón son varias versiones**: «Borrar
solo la v4…» deshace la última entrega y la clase sigue con la anterior;
«Borrar la clase y sus 4 versiones…» la saca del curso, también lo de
`Pre versions/`. Todo va a la **papelera del Mac** y se recupera desde el
Finder. Con el render se van su carpeta —comentarios, cuadros, dibujos,
adjuntos— y su trabajo de Audio Pro, y el diálogo lo dice por nombre, con
cuántos archivos, cuánto pesan y cuántos comentarios. No se borra lo que
Audio Pro está procesando ni la versión donde hay un comentario a medio
escribir.

Mientras está abierto el modo de Audio Pro, ⌘ y ⇧ no eligen: las casillas
—«procesar estas»— son la única selección en pantalla, y el clic derecho
actúa sobre el renglón tocado.

### Teclas

| | |
|---|---|
| `espacio` | andar o pausar |
| `←` `→` | un cuadro; con `Shift`, diez |
| `↑` `↓` | al corte anterior o al siguiente, en una edición para preview |
| `J` `L` | más lento y más rápido, de a 0.25× |
| `K` | pausar y volver a 1× |
| `M` `C` | dejar un marcador acá y abrir su comentario |
| `I` `O` | corregir la entrada y la salida de un marcador que ya está |
| `⇧I` `⇧O` | entrada y salida de un tramo nuevo, antes de comentarlo |
| `⌥X` | quitar el tramo: el marcador vuelve a ser un instante |
| `↵` | guardar el comentario (`⇧↵` es un renglón nuevo; `⌘↵` también guarda) |
| `⌘Z` `⇧⌘Z` | deshacer y rehacer |
| `⌘S` | plegar o traer la lista de clases (la columna de la izquierda) |
| `⌘E` | plegar o traer los comentarios (la columna de la derecha) |
| `⌘B` | esconder o mostrar la forma de onda |
| `⇧Z` | la onda: la clase entera o el último zoom |
| `⌘F` | encajar el video acercado |
| `H` | la mano, para mover el video acercado (o mantener el espacio) |
| `G` | márgenes seguros |
| `F` | pantalla completa (se cambia en Ajustes) |
| `U` | bajar las luces: atenuar, apagar, volver (se cambia en Ajustes) |
| `Esc` | cerrar lo que esté abierto |

`J` y `L` mueven la velocidad de a 0.25×, entre 0.25× y 3×, y nunca dan marcha
atrás: desde 1.75×, una `J` deja 1.5×. Es una escalera fina y no la de un NLE
—1×, 2×, 4×— porque acá no se busca, se mira: a 1.5× se pasa por lo que ya está
bien sin perder de qué habla, y a 0.5× se ve dónde entra exactamente una
transición. Doblar de golpe se saltea justo ese rango.

El número aparece sobre la imagen cada vez que cambia y queda en los mandos
mientras no sea 1×; se puede apretar para volver. Pausar devuelve a 1× lo que
se puso con `J` y `L`: una velocidad rara que sobrevive a la pausa es una
velocidad que uno se olvida de que puso. La excepción es la que se deja fija
con el dedo en el iPad o el celular (ver [Con el dedo](#con-el-dedo)): esa es
una elección y no un empujón, y sigue después de la pausa.

`M` deja un marcador donde está el cabezal y abre su comentario; `I` y `O` no
dejan nada: **corrigen uno que ya está**. Así se precisa un tramo sin soltar el
teclado: se mira la pasada entera, se deja la marca al vuelo con `M`, y después
se vuelve y se ajusta —`I` donde el problema empieza de verdad, `O` donde
termina— sin borrar ni rehacer. A cuál le habla cada tecla lo decide dónde está
el cabezal:

- **Adentro de un tramo**, las dos le hablan a ese tramo: `I` le mueve la
  entrada y `O` la salida, también para acortarlo.
- **Afuera de todo tramo**, `I` busca el marcador más cercano **hacia
  adelante** —la corrección típica es «esto en realidad empieza antes»— y `O`
  el último instante que quedó **atrás**, que pasa a ser un tramo hasta acá.
  Un tramo que quedó atrás no se estira: estar afuera quiere decir que ya se
  cerró y uno siguió de largo.
- **Con un comentario a medio escribir**, `I` y `O` mueven los tiempos de ese.

Lo mismo se hace con el mouse: los botones **Entrada** y **Salida** de la barra
son esas dos teclas, y manteniendo `⌥` los bordes de una marca en la línea de
tiempo se arrastran. Si el comentario llevaba el cuadro, mover la entrada lo
vuelve a sacar, salvo que tenga un dibujo encima: ahí se queda el dibujado.

Marcar un tramo *antes* de comentarlo sigue existiendo, con `Shift`: `⇧I` y
`⇧O`. Que el par con `Shift` haga un gesto parecido en otro orden es lo que deja
acordarse de los cuatro sabiendo dos.

### Deshacer

`⌘Z` desanda casi todo: dejar un comentario, borrarlo, editarle el texto,
resolverlo, corregirle la entrada o la salida, mejorarlo con el modelo, lo que
Claude marcó como hecho. Mientras hay trazos sin
guardar en la pizarra, `⌘Z` saca el último trazo primero — es lo que uno acaba
de hacer.

Borrar no pregunta nada, justamente porque vuelve entero: el cuadro y el dibujo
esperan en una `.papelera` adentro de la carpeta de la versión y regresan con
el comentario. Esa papelera se vacía al cambiar de render, no al cerrar la app:
si Reviewer se cae, lo borrado todavía se puede rescatar a mano.

El historial es de la versión abierta. Cambiar de render lo reinicia.

### Ver la imagen grande: plegar los costados

Revisar tiene dos momentos y la pantalla de tres columnas sirve para uno solo.
Mientras se escribe el feedback hace falta todo; la primera pasada —ver si el
corte entra bien, si el título se lee— es mirar, y ahí las dos columnas se
llevan 608 px de ancho para mostrar cosas que en ese momento no se usan.

`⌘S` pliega las clases y `⌘E` los comentarios, cada una por su lado, y la misma
tecla las trae de vuelta. Entre «está» y «no está» hay un medio tono: el borde
de cada columna se arrastra para darle más o menos ancho, y un doble clic lo
devuelve al de fábrica. Cómo quedaron se guarda en `ajustes.json`: el que
revisa con los dos lados cerrados los encuentra cerrados mañana.

Son teclas con `⌘` y no letras sueltas porque las letras ya están todas tomadas
por el reproductor, y porque esto tiene que poder hacerse **mientras se escribe
un comentario**, que es justo cuando una letra suelta no puede entrar. `⌘S` es
«guardar» en casi toda app; acá no hay guardar —el `feedback.md` se reescribe en
cada cambio— así que la tecla estaba libre y es la que la mano busca cuando
quiere dejar la pantalla limpia.

**Siempre se puede volver sin saber el atajo.** Una columna plegada deja una
franja de 16 px que es un botón de alto completo, y su `title` dice la tecla;
además los dos galones de la cabecera del visor están siempre a la vista y
pliegan en los dos sentidos. Dos paneles cerrados sin ninguna pista en pantalla
sería una app de la que no se sale más que adivinando.

El canvas de dibujo se vuelve a medir solo cada vez que la imagen cambia de
tamaño, que es lo delicado de todo esto: los trazos se pintan sobre un canvas
cuyos píxeles hay que escribir a mano, y plegar una columna cambia el tamaño de
la imagen sin que la ventana cambie de tamaño, así que el `resize` que
`dibujo.js` escucha no llega nunca. Un trazo hecho antes de plegar **no se
corre** —se guarda de 0 a 1 y el lienzo tiene la proporción del render— pero sin
remedir queda agrandado y blando sobre una imagen nítida, que se lee como un
trazo mal puesto. Lo mira un `ResizeObserver` sobre el lienzo; el porqué entero,
con lo que se descartó, está en `src/js/paneles.js`.

#### El redactor compacto

Con la columna de la derecha plegada, abrir un comentario —`M`, `C`, el
primer trazo del dibujo o el botón **Comentar**— abre la caja de texto en una
franja **encima de la línea de tiempo**, para comentar rápido sin perder la
imagen en grande. Con la columna abierta todo sigue como siempre, en el panel.

**No es un segundo redactor: es el mismo.** El nodo se muda de padre y lo
acuesta el CSS, así que lo escrito, las fichas de lo adjunto y el cuadro
capturado viajan con él. Plegar el panel a mitad de una frase no pierde la
frase ni el cursor. Dos redactores capaces de tener texto distinto para el
mismo comentario sería el peor resultado posible: el que pierde la carrera se
guardaría sin que nadie haya escrito eso.

La caja tiene la forma de un compositor de chat, en los dos sitios: arriba las
fichas de lo que va adjunto, abajo el campo —que crece con el texto— con la
cámara, dictar, mejorar la redacción y mandar adentro del mismo recuadro. En la
franja se acuesta: los botones van a la derecha del texto y el timecode sube
al renglón de las fichas. Nada se esconde en un sitio y se ve en el otro.

### Tableta y Sidecar

El canvas toma la presión del lápiz, así que una Wacom o un Apple Pencil dan
trazo grueso donde se apretó. **El lápiz dibuja siempre y el dedo no**: en la
segunda pantalla el dedo es la palma apoyada, y sin ese rechazo la mano deja
garabatos. En el iPad o el celular por la red, el dedo dibuja solo con el
**Modo dibujo** prendido (ver [Con el dedo](#con-el-dedo)), y aun así no
mientras el lápiz toca la pantalla.

Con otro monitor conectado —o con Sidecar prendido— aparece el control de
**segunda pantalla** en la barra de arriba, al lado del micrófono y con el mismo
gesto: un punto que dice si está prendida, un desplegable con a cuál se manda y
un botón de volver a buscar. El render va a esa pantalla a tamaño completo y en
silencio, y los mandos se quedan en la Mac. Se puede dibujar ahí con el Pencil:
el trazo entra a la misma pizarra y al mismo comentario que si se hubiera hecho
con el mouse.

### Elegir a qué pantalla

El desplegable **es** el interruptor: «Apagada» primero y las pantallas después.
Elegir una manda el render ahí; elegir «Apagada» lo trae de vuelta; elegir otra
mientras está prendida **muda** la ventana sin recargar el video. Un interruptor
aparte más un selector de destino dejaba un estado que no se puede leer de un
vistazo —elegida pero apagada— y dos controles donde alcanza uno.

Las pantallas se llaman como las llama macOS, que alcanza para reconocerlas:
`Odyssey G81SF (2560 × 1440)`, `J560T09 (1000 × 1600)`. La única que se renombra
es la del iPad: macOS la reporta como «Sidecar Display (AirPlay)» y en el
desplegable dice **`Sidecar · iPad (1194 × 834)`**, porque es el caso de uso de
toda esta función y nadie llama a su iPad así. No hay otra forma de reconocerla:
`touchSupport` y `accelerometerSupport` llegan en `unknown` para todos los
monitores, también para el de Sidecar, e `internal` llega en `false` hasta para
la pantalla del propio Mac. El nombre es el único campo que distingue.

**La pantalla donde está Reviewer no se ofrece.** Mandarle el render es un
callejón sin salida: la ventana del render va sin marco y por encima de todo, así
que taparía justo el desplegable que la apaga. No ofrecerla sale más barato que
advertirlo.

**La elección se recuerda** en `ajustes.json`, por nombre y no por el id del
display —el id que da macOS cambia al reconectar y mañana señala a otro monitor—.
Lo que no se recuerda es si estaba prendida: que la app abra sola una ventana sin
marco encima de otro monitor al arrancar es lo que nadie pidió. Si esa pantalla
ya no está, el control cae en la primera que haya en vez de dar un error.

**Y las pantallas van y vienen.** Sidecar se prende, el iPad se duerme, el
monitor se desenchufa: el desplegable se actualiza solo con `display-added`,
`display-removed` y `display-metrics-changed`, sin que haya que apretar nada —el
botón de volver a buscar queda para cuando el evento no llega, que con AirPlay
pasa—. Si se va la pantalla donde estaba el render, la ventana se cierra y se
dice por qué. Dejarla viva era lo peor que podía pasar: macOS no la destruye, le
reacomoda los bounds dentro de la pantalla que queda, y el render aparece de
golpe tapando la ventana de trabajo sin nada de dónde agarrarlo.

### El mando del iPad

La segunda pantalla no es solo para mirar: es un mando completo, para no tener
que volver al teclado y el mouse con el Pencil en la mano. Son **dos paletas**,
una en cada franja negra.

**Abajo, lo que cambia el trazo.** Las cuatro formas —**Trazo**, **Flecha**,
**Caja**, **Círculo**—, las cuatro pastillas de color y **Deshacer** / **Rehacer**.
Una flecha dibujada en el iPad llega a la Mac *como* flecha: lo que viaja es el
mismo objeto que produce el mouse, con su tipo y su presión.

**Arriba, lo que cambia el tiempo y el comentario.** **Cuadro** ◁ , **Andar** /
**Pausar**, **Cuadro** ▷ , **Comentar**, **Dictar** y **Cerrar**.

Las dos listas —formas y colores— se arman con las mismas que usa la barra de la
Mac. Agregar una quinta forma allá la hace aparecer acá sin tocar nada.

**Todo el estado es uno solo para las dos pantallas.** Tocar Flecha o el verde
en el iPad mueve también la barra de la Mac, y al revés. Lo contrario —un estado
por pantalla— deja el único caso que no se puede diagnosticar: la Mac diciendo
una cosa, el Pencil dibujando otra, y nada a la vista que explique cuál manda.

**El mando no reimplementa nada.** Cada tecla termina en el mismo gancho que la
tecla del teclado: **Comentar** es la `M`, **Cerrar** es la `O` —con las mismas
reglas: le mueve la salida al tramo donde está el cabezal, o cierra hasta acá
el último instante que quedó atrás, y si hay un comentario a medio escribir lo
convierte en tramo—, **Cuadro** es la flecha. Eso incluye dónde se abre el redactor, que
depende de si el panel derecho está colapsado: lo decide `app.js`, igual que
siempre.

**Dictar abre el comentario y prende el micrófono en un solo toque**, porque es
un solo gesto: señalar algo con el lápiz mientras se explica en voz alta. Si ya
hay un comentario abierto no lo vuelve a abrir —lo reanclaría a otro cuadro sin
decir nada— y **el trazo que se dibuje mientras dicta queda adjunto a ese mismo
comentario**.

**Que está grabando se ve en el iPad y no solo en la Mac.** Un marco rojo
pulsante en el borde de la ventana, la tecla en rojo con el ícono de *rec* y los
segundos de rótulo, y el estado del micrófono escrito al lado —«Cargando el
modelo de voz…», «Escuchando… 12 s», «No se pudo abrir el micrófono»—. El aviso
en rojo se ve incluso cuando *no* está grabando, que es el caso que importa: sin
eso, apretar Dictar y que falle el micrófono se veía como que no pasó nada.

**Deshacer es el del dibujo, nunca el de los comentarios.** En la Mac, `⌘Z` con
la pizarra limpia sigue desandando comentarios ya guardados; desde el iPad eso
no pasa, porque el panel no está a la vista y un toque de más no puede borrar
algo que no se ve. La tecla se apaga cuando no hay nada que deshacer.

**Dónde aparecen depende del render, y nunca encima de la imagen.** Son tres
intentos, en orden: cada paleta en su franja (en un 16:9, una arriba y otra
abajo); las dos en columna y una al lado de la otra en la franja de la izquierda
(en un 9:16, que es la «magic bar» en columna —la izquierda y no la derecha
porque la mano que dibuja viene de la derecha y taparía justo las teclas que se
van a mirar—); y recién si no sobra negro de ningún lado, encima del video y
traslúcidas. Mientras se traza, las dos bajan al 22 % de opacidad y dejan de
recibir toques: así la palma apoyada al lado del lápiz no cambia de herramienta
—ni arranca el video— a mitad de un trazo, y la silueta sigue diciendo dónde
estaban.

Lo que **no** se hace es encogerle el video para dejarle un carril fijo a la
izquierda, que sería la forma de tener la columna siempre: un render 16:9 en el
iPad pasaría de 1194 px de ancho a unos 1060, un 11 % menos de imagen para
siempre, en la pantalla cuyo único trabajo es mostrarla grande.

El tamaño de las teclas sale de una cuenta medida en el iPad, no del gusto: la
ventana del render queda de 1194 × 804 y no de 834, porque macOS no deja que una
ventana sin marco se meta abajo de la barra de menú y la reubica sola. Con eso,
un render 16:9 deja franjas de 66 px y cada paleta mide 52 de alto: entran con
7 px de aire de cada lado. Las teclas son de 62 × 44, que es el mínimo que un
dedo acierta. Cada píxel que crezcan las empuja encima de la imagen. Y son dos
paletas justamente por eso: las dieciséis teclas en una sola fila pasan de los
mil píxeles de ancho y se leen como un teclado sin orden.

**La pista de color se mudó.** Antes el color teñía el borde de la tecla de forma
elegida, porque era la única forma de saber con qué color iba a salir el trazo.
Ahora que los colores están en el iPad, eso repetía lo que ya dice la pastilla
marcada: el color pasó a pintar **el dibujo** de la tecla elegida. Una flecha
roja en la tecla quiere decir que el próximo trazo es una flecha roja.

La barra lateral de Sidecar **no** tapa la paleta en vertical: se verificó con el
iPad conectado capturando su pantalla, y el contenido llega al borde. Tampoco se
puede detectar desde la app —el `workArea` del display de Sidecar solo descuenta
la barra de menú—, así que si alguien la prende desde los ajustes de Sidecar y le
molesta, la salida es apagarla ahí.

La segunda pantalla muestra el video, la pizarra y las dos paletas, y nada más:
los márgenes seguros, la forma de onda, el fondo elegido y el zoom se quedan en
la ventana de la Mac.

La geometría de las formas no está escrita dos veces. Vive en `src/js/trazo.js`,
que comparten las dos pizarras y se prueba con `node tests/run.js trazo`: dos
copias de cómo nace una flecha se desincronizan, y el síntoma sería el peor de
todos —el mismo gesto da una forma en la Mac y nada en el iPad—.

---

### Desde el iPad o el celular, por Tailscale

El chip **En la red** de la barra de arriba abre Reviewer entera en el tailnet:
el iPad, el celular o una PC la abren en Safari o en Chrome, sin instalar nada,
apuntándole con la cámara al QR o tipeando la dirección
(`http://100.x.y.z:4810/`; si el 4810 está ocupado, el siguiente libre hasta el
4819). El número del chip es cuántos dispositivos están conectados, que es la
única señal que tiene la Mac de que alguien entró.

La dirección no cambia, así que se puede guardar en la pantalla de inicio del
iPad o del iPhone y abre como una app, sin las barras de Safari. Y la Mac no
tiene que tener la ventana abierta para servirla: ver
[Reviewer sin ventana](#reviewer-sin-ventana).

**Escucha solo en la dirección de Tailscale**, nunca en `0.0.0.0`: sin tailnet
no se prende, y lo dice. No hay usuarios ni contraseña —quién puede llegar lo
decide Tailscale—, y por eso rechaza un `Host` o un `Origin` que no sean los
suyos: una página cualquiera abierta en el iPad no puede hablarle.

**Desde afuera se revisa:** sumarse a la carpeta que tiene abierta la Mac,
mirar, saltar, comentar, dibujar, adjuntar, mejorar la redacción, escuchar el
antes y el después, exportar. Lo que toca la Mac como máquina —el diálogo de
elegir carpeta, cambiar la que está abierta, el Finder, el micrófono y el
dictado, la segunda pantalla, la pestaña Render, procesar o devolver el audio,
borrar clases, Ajustes, el skill y las actualizaciones— se queda en la Mac: esos
botones no aparecen, la ventana remota no los cablea, y un canal de esos que
igual se llame rechaza con un error que lo nombra («… se usa solo desde la
Mac»). Del clic derecho de la lista, desde afuera queda solo copiar la ruta. Qué viaja y qué no está
escrito en `engine/canales.js`; que la ventana remota arranque y abra una clase
sin llamar a ninguno lo prueba `tests/arranque.test.js`.

**La carpeta la elige la Mac.** En el iPad, la pantalla de inicio muestra la
que está abierta en la Mac y nada más. Si la Mac abre otra, los remotos la
siguen solos: lo que tenían en pantalla ya queda afuera del cerco. Un remoto no
puede cambiarla, y por eso el video que la Mac está mirando no se corta porque
alguien entró desde el sillón.

La excepción es la Mac sin ninguna abierta, que es lo que pasa si se agarra el
iPad antes de tocar la Mac: ahí el iPad muestra las recientes de la Mac y puede
abrir una —solo una de esas—, y la Mac la abre también, porque la carpeta es
una sola para todos. Si dos piden a la vez gana el primero; si la Mac abre otra
mientras el iPad todavía la está leyendo, gana la Mac, y la del iPad no llega a
abrirse.

**Lo que pide un remoto queda adentro de la carpeta abierta.** Cada canal que
viaja declara qué rutas trae, y el servidor las compara —con los enlaces
simbólicos resueltos, y sin aceptar `..`— contra la carpeta abierta antes de
pasarle el pedido a nadie (`engine/confinar.js`). La única que no es de adentro
es la de abrir con la Mac vacía, y tiene que ser una de sus recientes. La
ventana de la Mac no pasa por ahí: es la del dueño.

**Los ajustes de la Mac no salen ni entran.** Por la red se leen recortados
—paneles, fondo, márgenes, la red de los márgenes y atajos; nada del modelo, la
clave de API, las carpetas recientes ni el servicio, ver `POR_LA_RED` en
`engine/ajustes.js`— y no se escriben: lo que el iPad elige para su pantalla,
incluido el Modo dibujo, lo guarda Safari en el iPad. Ningún mensaje que lleve la clave —ni el token
de Adobe— sale por el socket, venga del canal que venga.

**Fotos desde el teléfono.** El clip del redactor y el de cada comentario abren
la cámara o el carrete; la foto sube a la caché de la Mac (`POST /subir`, hasta
64 MB) y de ahí se copia al comentario como cualquier adjunto. En la carpeta del
curso no aparece nada hasta que el comentario se guarda.

**Lo que se comenta en uno aparece en el otro.** Con la Mac y el iPad en la
misma clase, un comentario nuevo, editado o borrado en uno se ve en el otro sin
recargar, y entra a su ⌘Z como un paso. Al que lo hizo no le vuelve: ya lo
tiene, y un comentario a medio escribir no pierde el cursor.

**Si se corta, vuelve sola.** Un iPad que se durmió o cambió de wifi muestra
arriba «Sin conexión con la Mac. Reintentando…» y reconecta en cuanto puede. Lo
que se pidió con la conexión caída sale al volver; lo que ya había salido y no
tuvo respuesta se da por fallado, porque no se sabe si la Mac llegó a hacerlo.
Si lo que pasó es que la app se reinició en la Mac, lo dice —«Reviewer se
reinició en la Mac.»— y ofrece **Recargar**.

**Cada uno navega por su lado.** El iPad y la Mac tienen cada uno su clase, su
video y su comentario a medio escribir: se puede estar en la Clase 7 en el iPad
mientras la Mac mira la Clase 2. Lo único compartido es la carpeta, que es la
de la Mac.

#### Con el dedo

En el iPad y el celular la interfaz es la misma, acomodada a la pantalla y a la
forma del video: un short en el iPad acostado deja las dos columnas al lado; un
horizontal en el iPad parado va arriba a todo lo ancho; en un iPad angosto las
clases se abren como un cajón desde el borde, y en el celular el redactor es
una hoja pegada abajo que el teclado no tapa (`src/js/teclado-virtual.js` mide
cuánto tapa, porque Safari no achica la página cuando sube). Lo que se toca de
verdad crece a 44 px; en la Mac todo se ve igual que antes.

**El dedo es para mirar y el lápiz para dibujar.**

- **Un toque** esconde o muestra los controles; **dos toques** dan play o
  pausa; **pellizcar** acerca el video, y también la forma de onda.
- El **Apple Pencil dibuja siempre**, aunque la palma esté apoyada.
- **Modo dibujo**, en la paleta, hace que el dedo dibuje: en el iPhone es la
  manera de dibujar, y en el iPad, la alternativa al Pencil. Con el modo
  prendido la paleta se queda fija y dos dedos siguen acercando.
- **Cuadro a cuadro con el dedo.** Arrastrando el cabezal, subir el dedo unos
  40 px lo pasa a moverse de a un cuadro —12 px de costado por cuadro— y
  bajarlo lo vuelve al arrastre normal, sin levantarlo y sin que el cabezal
  salte (`src/js/cabezal-dedo.js`).
- **En la forma de onda**, un dedo marca el tramo y dos hacen zoom; apoyar el
  segundo dedo a mitad de una marca la descarta.
- **Mantener para ir más rápido**, como en TikTok: con el video andando, el
  dedo quieto casi medio segundo en el tercio derecho del escenario pasa a 1.25×
  mientras se sostiene. Bajándolo aparece un menú con 1.25×, 1.5×, 1.75× y 2×,
  y si se suelta con el menú a la vista, esa velocidad queda fija —sobrevive a
  la pausa— con una pastilla arriba que la dice y vuelve a 1× con un toque. No
  acelera en pausa, con el Modo dibujo, con el zoom puesto ni con el lápiz
  (`src/js/velocidad-dedo.js`).
- **El menú de cada clase** se abre con el botón de los tres puntos del renglón
  o dejando el dedo apoyado, porque en el iPad no hay clic derecho.
- **Pantalla completa**, con su botón en la barra: en el iPad es la de Safari;
  en el iPhone, que no la deja poner, esconde todo lo demás.

**La calidad se elige según la red**: ver la versión liviana en
[Lo que lo hace andar](#lo-que-lo-hace-andar), más abajo.

#### Reviewer sin ventana

Para que el iPad pueda entrar, lo que hace falta de la Mac es el servidor
prendido, no una ventana abierta. Cerrar la ventana deja a Reviewer en la
**barra de menú**, arriba a la derecha, y su ícono dice de un vistazo si el
servidor está prendido (entero) o apagado (atenuado). Su menú es la manera de
volver: **Abrir Reviewer**, el estado del servidor con la dirección y cuántos
están conectados, **Copiar la dirección**, **Prender el servidor** o **Apagar
el servidor**, y **Salir de Reviewer**.

Se configura en **Ajustes → Sin ventana**, con dos casillas: seguir en la barra
al cerrar la ventana (viene prendida; apagada, cerrar la ventana cierra
Reviewer) y **abrir al encender la Mac**, sin ventana y directo en la barra
(viene apagada: una app que se pone sola en el arranque sin que nadie se lo
pida es de las que hacen desconfiar). macOS puede pedir aprobarla en Ajustes
del Sistema → General → Ítems de inicio.

**El servidor recuerda si estaba prendido.** Prendido una vez, se prende solo
cada vez que Reviewer abre; si Tailscale todavía no se conectó, lo reintenta
hasta que haya dirección. Está en `main/servicio.js` y `main/servidor.js`.

## Qué deja en el disco

La regla que manda sobre todas: **nada se crea hasta que haya un comentario de
verdad**. Abrir una carpeta, mirar los cuatro renders y cerrar no deja ni un
archivo. Si el último comentario se borra, la carpeta se va con él.

```
Renders de Claude/
├── Clase 03 - Hooks v3.mp4
├── Clase 03 - Hooks v3/            ← se crea con el primer comentario
│   ├── feedback.md                 ← el feedback de esta versión, escrito al vuelo
│   ├── comentarios.json            ← lo que Reviewer vuelve a leer
│   ├── frames/c01-00h01m23s10f.png ← el cuadro, sacado del original
│   ├── dibujos/c01-00h01m23s10f.png← el cuadro con el dibujo encima
│   ├── adjuntos/c01-logo-final.png ← lo que el editor le colgó a ese comentario
│   └── .papelera/                  ← lo borrado, para que ⌘Z lo traiga de vuelta
├── Pre versions/                   ← las versiones anteriores, con su carpeta al lado
├── Feedback/                       ← lo que se le pasa a Claude (ver abajo)
├── .audiopro/                      ← el trabajo de Audio Pro (ver más abajo)
└── Reviewer/
    ├── comentario-general.md       ← lo que vale para todas las clases
    └── _referencias/               ← archivos del curso que se citan desde los comentarios
```

Los dos archivos de cada versión dicen lo mismo con dos intenciones distintas.
El `.md` se lee sin la app: rutas absolutas, tiempos escritos, nada que haya
que interpretar. El `.json` es la fuente de verdad que Reviewer vuelve a
abrir, y ahí las rutas son **relativas**, para que la carpeta entera se pueda
mover o mandar sin que se rompa.

### La carpeta `Feedback/`: lo que se le pasa a Claude

El `feedback.md` de cada versión es el lugar de trabajo; para entregar, son
veintitrés archivos en veintitrés carpetas, y señalárselos uno por uno a Claude
es donde se pierden tres. Por eso se exporta, desde el pie del panel de
comentarios:

```
Feedback/
├── FEEDBACK.md              ← «Exportar todo para Claude»: el curso entero, en orden
├── <clase>_feedback.md      ← «Exportar esta clase»: una sola, sin tocar la del curso
├── References/              ← copias de los cuadros, dibujos, adjuntos y referencias
└── .reviewer-export.json    ← el índice: qué código es qué comentario
```

- **Solo va lo que falta.** Lo resuelto no se exporta: es la lista de lo que
  hay que hacer.
- **Cada clase lleva arriba «Qué hay que hacer»**, un encargo que escribe el
  modelo de **Mejorar la redacción** leyendo sus comentarios abiertos y
  devolviéndolos como una lista de trabajo ordenada. Los comentarios van
  debajo, tal cual: el encargo ordena, no reemplaza. Se guarda con una huella
  de lo que leyó y se rehace solo si algo cambió. Sin modelo configurado, la
  clase sale igual, con su lista completa y sin encargo.
- **Las rutas van relativas a `{FEEDBACK}`**, la carpeta de la entrega, dicha
  una vez arriba con su ruta completa: se puede mover o mandar entera.
- **Cada documento se rehace entero**, y lo que dejó de usar se va de
  `References/`.
- La ruta del documento queda **en el portapapeles** y el Finder lo abre
  marcado: lo que sigue siempre es pegársela a Claude. **Copiar Ruta**, al lado
  de **Abrir en Finder**, sigue copiando la del `feedback.md` de la versión
  abierta.

**De vuelta, Claude marca lo hecho en el mismo documento.** Cada comentario
lleva su casilla, `- [ ] Hecho · [03-curso-v2-v4-c01]`, y Claude la cambia por
`- [x]`. Reviewer mira `Feedback/` mientras está abierta y, en cuanto Claude
guarda, da esos comentarios por resueltos, lo avisa («Claude marcó 2
comentarios como hechos.»); si son de la versión abierta, entra al historial
como un paso y `⌘Z` los vuelve a abrir.
Una marca vale para el comentario tal como se exportó —si el editor lo cambió
después, es otro pedido— y se usa una sola vez: reabrir un comentario que
Claude dio por hecho no lo vuelve a cerrar con la casilla vieja
(`engine/entrega.js`).

### Las dos alturas del feedback

Igual que en HyperPremiere: hay cosas que valen para el curso entero y cosas que
valen para este video. El comentario general vive una sola vez en
`Reviewer/comentario-general.md` y se **copia adentro de cada `feedback.md`**,
para que Claude no tenga que abrir dos archivos; en el export va una vez, como
«Lo que vale para todas las clases del curso». Cuando cambia, todos los
feedback de la carpeta se reescriben solos.

La precedencia está escrita adentro del archivo, no sobreentendida: lo general es
la base, y donde los dos se contradigan manda el del video. No es una invitación
a promediar.

### Adjuntarle archivos a un comentario

Un comentario puede llevar archivos colgados: una captura de otra pieza, el logo
que va en el video, la pista de música, el texto corregido. Se agregan de dos
maneras, y las dos hacen lo mismo:

- **Soltarlos sobre el texto** del comentario: el campo se ilumina mientras
  están encima. También sobre una tarjeta ya guardada o sobre el panel; si se
  sueltan en el panel con el redactor cerrado, se abre uno en el cabezal.
- **⌘V** adentro del campo pega una imagen del portapapeles. Un ⌘V con texto
  adentro sigue pegando el texto.

Al entrar, cada archivo deja dos cosas: su **ficha** arriba del campo, con la
miniatura, su número y una ✕, y su **referencia** en el texto, donde estaba el
cursor. La referencia se ve como una pastilla violeta con el nombre abreviado
al medio —`logo-platz…final.png`—, como las de Cursor: el violeta la separa del
azul de las menciones del curso, y abreviada no se come el renglón. Por dentro
sigue siendo el mismo `@[adjunto/…]` que deja el menú del `@`, que es lo que se
guarda y lo que lee Claude. Backspace la borra entera y el cursor se para a
los dos costados. Las capturas de pantalla de macOS y las imágenes pegadas se
nombran `captura.png` e `imagen.png` en vez de con la fecha. Sacar la ficha se
lleva su referencia del texto; borrar la referencia deja el archivo adjunto,
porque el dictado y «Mejorar la redacción» reescriben el texto entero y no
pueden llevarse un archivo de rebote.

El campo es un editable y no un `<textarea>`, pero contesta como uno —valor,
cursor, selección— en el texto con tokens (`src/js/campo-pastillas.js`), así
que el dictado y el refinador no se enteraron del cambio.

El cuadro se captura con el **botón de la cámara**, y solo cuando hay un dibujo
encima: dibujar adjunta el cuadro sin pedirlo, y su ficha aparece arriba.

Vale cualquier tipo de archivo. De los que no son imagen la ficha muestra la
extensión, en vez de una miniatura rota.

#### Para mirar o para usar

De cada adjunto hay que decir para qué sirve, y es lo único de esta pantalla que
no conviene dejar en el valor que venga:

| Lo que se elige | Lo que Claude lee |
| --- | --- |
| **De referencia — para mirar** | `SOLO DE REFERENCIA, para mirar`. Que mire el archivo y haga algo en esa línea. **No** entra al video. |
| **Tal cual — para usar** | `PARA USAR TAL CUAL, es el material`. Ese archivo mismo va adentro de la pieza: no se rehace, no se imita, no se busca uno parecido. |

Entra como **de referencia** y hay que cambiarlo a mano para que sea material.
Es a propósito: los dos errores no cuestan lo mismo. Tratar un insumo como
referencia da un render donde Claude rehízo algo parecido al logo —se ve, se
dice, se arregla en una vuelta—. Tratar una referencia como insumo da un render
con el logo de otro adentro, y eso no se ve mirándolo: se ve cuando ya salió.

Los dos rótulos se escriben una sola vez, en `engine/adjuntos.js`, y de ahí
salen tanto el botón de la ficha que toca el editor como la frase que va al
`feedback.md`.
Dos copias de ese texto es cómo se consigue que el editor elija una cosa y
Claude lea otra.

#### Qué pasa en el disco

Los archivos se **copian** a `adjuntos/` dentro de la carpeta de la versión; no
se referencian donde estaban, porque la carpeta tiene que poder mandarse por
Drive y abrirse en otra Mac. El nombre en disco lleva adelante el id del
comentario y va pasado por el mismo `slug` que los PNG, así que
`Paleta Otoño 2024.PNG` adjuntada a `c03` queda como
`adjuntos/c03-paleta-otono-2024.png`. Dos archivos que se llamen igual no se
pisan. El nombre que escribió el editor no se pierde: se guarda en el JSON y es
el que lee Claude.

Se pueden agregar y quitar adjuntos de un comentario **ya guardado**, con el 📎
y el ✕ de la tarjeta. Como todo lo demás, pasa por el historial: quitar un
adjunto lo manda a `.papelera` y `⌘Z` lo trae de vuelta con su contenido, igual
que los cuadros. Mientras se está redactando, en cambio, los archivos viven en
la memoria de la ventana: cancelar el redactor no deja nada escrito.

**Esto no son las referencias del curso.** Las de `Reviewer/_referencias/` valen
para las treinta clases y se citan dentro del texto con una mención
`@[curso/logo.svg]`; estas pertenecen a un comentario, viven con él y mueren con
él. La decisión completa, con lo que se evaluó y se descartó, está en la
cabecera de `engine/adjuntos.js`.

#### Numerarlos y nombrarlos desde el texto

Cada archivo de un comentario —el cuadro, el dibujo y cada adjunto— lleva un
**número** en la esquina de su miniatura, empezando por el 1 en cada tarjeta.
El número sirve para señalarlo adentro de la frase:

- **Tocando la miniatura** se escribe la referencia donde está el cursor. Si el
  campo había perdido el foco, va donde estaba el cursor la última vez; si
  nunca se tocó, al final, nunca antes de la primera palabra.
- **Escribiendo `@`** se abre un menú con los archivos de ese comentario. `@2`
  y Enter elige el segundo: se puede filtrar por número o por nombre, y el
  filtro ignora acentos (`otono` encuentra «Paleta Otoño.png»).

En el campo la referencia se ve corta —`@2`— y en el `feedback.md` llega
resuelta a algo que no se puede malinterpretar: el nombre del archivo y para
qué sirve, con la ruta absoluta en la lista de abajo. El número no llega nunca
al markdown.

**El número no se guarda.** Lo que queda escrito en el comentario es
`@[adjunto/paleta.png]`, el nombre; el número se calcula al pintar. Por eso
borrar un adjunto del medio corre los badges de los que siguen y los chips del
texto se actualizan solos, sin que se reescriba un solo comentario. Si se
guardara el número, borrar un archivo haría que el comentario pasara a hablar
de otro **sin que nada fallara**, y se vería recién en el render siguiente.

Si se borra el archivo que el texto nombraba, la mención queda **colgada**: se
pinta en ámbar y muestra el nombre en vez de un número, y el `feedback.md` dice
que esa referencia ya no está adjunta en vez de callarse.

### Las versiones

Cada versión tiene sus propios comentarios. La v3 arranca limpia; los de la v2
siguen estando y se ven cambiando de versión. El `feedback.md` de la v3 lleva
solo lo de la v3, que es lo que hace que se pueda pasar sin aclarar nada.

Las versiones se reconocen por el nombre: sin sufijo es la v1, y el sufijo va
al final con espacio, guion bajo o guion (` v2`, `_v2`, `-v2`); un número pegado
a una palabra es parte del nombre. Las partes de una clase partida
(`06_Curso_p1_V2_v4.mp4`, `06_Curso_p2_V2_v4.mp4`) se muestran como una sola
clase. Las anteriores pueden vivir en `Pre versions/`, cada una con su carpeta
de comentarios al lado, y siguen a la vista como historia. Las reglas están en
`engine/nombres.js` y `engine/versiones.js`, y el skill se las explica a Claude.

**Cuando llega un render nuevo, Reviewer avisa y no recarga sola.** El botón
de volver a leer la carpeta se enciende y su `title` dice qué llegó —«1
entrega nueva · 1 versión archivada»—, y las clases nuevas quedan en verde
hasta que se miran. Si se estaba mirando la última versión de esa clase y no
hay un comentario a medio escribir, al recargar se abre la nueva sola.

Una **edición para preview** —la carpeta con el `edit.json` que Claude deja
para revisar sin renderizar— aparece como una versión más de su clase
(«edición de la v4»), y Reviewer la compone en vivo con `src/js/preview/`. Sus
comentarios quedan en `feedback/` adentro de esa carpeta y entran al export
igual que los demás.

Un comentario está **abierto** o **resuelto**: el círculo a la izquierda de la
tarjeta dice cuál y se toca para cambiarlo. Lo resuelto sigue en el
`feedback.md` de la versión —sirve de historia— pero dice en su encabezado que
no hay nada que hacer, y no se exporta a `Feedback/`.

### Los tiempos

Cada momento se escribe de tres formas, porque del otro lado puede haber
HyperFrames, Remotion o Premiere y cada uno cuenta distinto:

```
00:01:23:10 · 83.440 s · cuadro 2500 @ 29.97
```

El timecode es *non-drop*: a 29.97 el campo de cuadros se divide por 30, así que
se atrasa del reloj de pared. Es lo que hace cualquier NLE y es lo que hay que
poder pegar en uno.

---

## Lo que lo hace andar

**Lo que falta, la app lo instala.** Al abrir, si a la Mac le falta algo,
Reviewer lo dice antes de que nadie abra una carpeta, y lo instala con un
botón: el modelo del dictado se baja y se verifica contra su SHA-256, lo de
Homebrew se instala con Homebrew, y lo que pide contraseña —Homebrew mismo, las
herramientas de Apple para el render— se abre en la Terminal o en el instalador
de Apple, a la vista. La lista es una sola, en `engine/dependencias.js`, y la
leen Ajustes → Esta Mac, el aviso de la primera apertura y el worker de render;
la lista ad hoc que el worker tenía antes decía otra cosa, y eso es exactamente
lo que una sola lista evita. Lo que impide abrir una carpeta —ffmpeg, ffprobe—
va en rojo; lo que solo apaga una función, en ámbar.

**Cualquier códec.** Chromium no abre ProRes, DNxHD ni nada de 10 bits en
H.264: no da error, se queda en negro. Cuando el render es uno de esos, Reviewer
arma una copia H.264 con ffmpeg y reproduce esa, con la barra de progreso a la
vista. El HEVC de 8 o 10 bits 4:2:0 sí se reproduce directo, por VideoToolbox.
La copia va al caché de la app —`~/Library/Caches/Reviewer`— y **nunca** al lado
del render: la carpeta del editor es lo que esta app promete no ensuciar. Los
cuadros que se le mandan a Claude salen siempre del original.

Para mirar desde afuera —un iPad o un celular por Tailscale— hay además una
**versión liviana**, que no es por el códec sino por el peso: 960x540, unos
2,4 Mbps como mucho. Tiene un cuadro clave cada medio segundo, que es mucho
más de lo que usaría un servicio de streaming y es a propósito: acá se avanza
cuadro a cuadro y se dibuja sobre un cuadro exacto, y con claves espaciados
cada paso de cuadro obliga a bajar y decodificar segundos de video. Vive en la
misma caché que el proxy, con la misma clave.

La liviana se arma solo si hace falta. Al conectarse, el iPad baja una muestra
de 4 MB y mide cuánto da la red; si da una vez y media lo que pesa ese render
—12,4 Mbps no es lo mismo que 7,6—, la Mac le manda el original y se ahorra el
ffmpeg. Lo que Safari no abre tal cual va por el proxy normal con buena red, y
por la liviana si no. Sin medición, la liviana. Se vuelve a medir cada vez que
la conexión vuelve, y al lado de las versiones hay un selector —«Automático,
según la red», «Original: el render tal cual», «Liviana: 540p, más ágil cuadro
a cuadro»— para cuando la medición erra; su rótulo dice qué está mandando la
Mac (`Auto · original`, `Auto · liviana`, o `Proxy` cuando el códec lo obliga).
Lo que el original no fuerza es la distancia entre cuadros clave: los renders
de Claude suelen traer uno cada 2 s, así que el cuadro a cuadro sigue siendo
exacto, pero cada paso es más lento que con la liviana.

**La pestaña Render: el Mac renderiza desde Reviewer.** Claude deja el trabajo
en la carpeta del curso y el Mac lo procesa; Reviewer hace de worker en vez de
una ventana de Terminal, con el mismo protocolo que `mac_worker.sh`. La pestaña
**Render**, al lado de **Revisión**, muestra cada clase con sus partes, una
barra por parte y en qué etapa va, en tres grupos: **Con error** primero —el
motivo que el taller dejó en el log, en rojo, con **Copiar para Claude**—,
después **Exportando ahora** y al final **Entregados**, con **Revisar** para
abrirlo. Arranca sola al
abrir la app sobre el último curso que renderizó (**Ajustes → Render**), no
arranca si ve otro worker vivo, y no hace falta abrir una carpeta para que el
Mac trabaje. Mientras está a la vista, las teclas del reproductor no corren.
Los contratos con el disco —latido, cola, etapas, el renglón de error— están
en `engine/taller.js` y `main/taller.js`, y el skill se los explica a Claude.

**Procesar el audio con Audio Pro, al final.** Con el curso aprobado, el botón
de la onda en la cabecera de la lista abre el modo selección: cada clase con su
casilla, todas marcadas salvo las que ya están hechas. «Procesar» le hace a
cada una lo mismo que el panel de Audio Pro hace con una secuencia en Premiere
—sacar el audio, limpiarlo con Adobe Podcast, alinearlo, masterizarlo con la
cadena de Audio Pro— y lo junta con el video **copiado sin recodificar**: la
imagen queda idéntica a la aprobada. El resultado **reemplaza al render en su
lugar**, con el mismo nombre y la misma versión: la clase sigue siendo la v4 y
se abre desde el mismo renglón. Si Claude entrega una v5, esa se procesa
aparte y listo.

Cada renglón dice si su última versión tiene el audio procesado: un círculo
azul con la onda, colgado de la esquina de la cajita de versión. Colgado y no
al lado, porque al lado empujaría el nombre en la columna angosta. Con una
versión procesada abierta aparecen **Antes** y **Después** a la derecha del
transporte: el «antes» es el mismo video con el audio original, y alternar
cambia la fuente del `<video>` en el mismo momento y sin pausar, así que se
oye la diferencia sobre la misma palabra. Mientras suena el antes, la mitad
encendida es ámbar y hay un cartel sobre la imagen —«Antes · el audio sin
procesar»—, que también se ve a
pantalla completa. El antes se arma la primera vez que se pide —un remux de
segundos, sin recodificar— y queda en la caché, de modo que «Vaciar los videos
preparados» se lo lleva con los proxies.

**Volver al audio original** deshace el proceso, y se pide con el clic
derecho sobre la clase en la lista —sobre una o sobre varias elegidas, con una
sola confirmación que las nombra a todas—. No está al lado del botón de antes
y después: ese se aprieta muchas veces seguidas, y un clic corrido
reemplazaría el render. Lo de Adobe se conserva, así que procesarla otra vez
no lo vuelve a pagar. El clic derecho también procesa, sin entrar al modo de
las casillas, y la etapa de cada clase se ve en su renglón igual.

```
Renders de Claude/
├── Clase 03 - Hooks v4.mp4         ← el render, con la voz terminada
└── .audiopro/                      ← oculto: el trabajo de Audio Pro
    └── clase-03-hooks-v4-mp4/
        ├── voz-original.m4a        ← el audio con el que lo entregó Claude
        ├── estado.json             ← las etapas, el trabajo de Adobe y la ficha del original
        └── …                       ← lo intermedio: original.wav, adobe.wav, master/, master.json
```

Van **tres a la vez**, y cada clase lleva su barra de avance debajo del nombre:
azul mientras trabaja, verde cuando terminó, ámbar si quedó esperando créditos
o sesión de Adobe, roja si falló, y sin barra la que espera turno. El
número sale de `PARALELO`, en `engine/audio-lote.js`, y tres no es un número
redondo sino el que sale de tres límites a la vez. La CPU: cuatro de las cinco
etapas son pasadas de ffmpeg, y con tres lo normal es que una o dos estén
esperando a Adobe mientras el resto usa un par de núcleos, así la Mac sigue
respondiendo mientras se revisa. La memoria: `phonos` carga el WAV entero para
subirlo, y una clase de veinte minutos son unos 170 MB adentro del proceso
principal. Y los créditos: cada clase que Adobe aceptó y después quedó frenada
es un trabajo colgado del otro lado.

Nueve decisiones que explican el resto:

- **El audio original se guarda siempre, y no por el botón de antes y
  después.** Con el render reemplazado, procesarlo otra vez le mandaría a
  Adobe un audio que ya pasó por Adobe, y eso se degrada en cada vuelta. Así
  que antes de tocar nada el audio del render se copia a `voz-original.m4a`, y
  de ahí sale todo: la extracción para la cadena, el «antes» y volver al
  original. Sale gratis: el audio de un render ya es AAC y se copia el stream
  tal cual, sin recodificar —el mismo audio bit a bit, unos megas, un
  instante—. Si un render trae PCM, que no entra en un `.m4a` copiado, se
  guarda en ALAC, que es sin pérdida.
- **La marca de «procesada» va adentro del archivo, y se cae sola.** El
  render procesado lleva un nombre en su pista de audio (`Reviewer Audio
  Pro`), y la clase figura procesada solo si el render que hay hoy en el disco
  lo lleva. Viaja con el archivo: sobrevive a copiarlo con el Finder, a una
  nube que le cambia la fecha y a que se borre `.audiopro/`. Si Claude entrega
  otro corte con el mismo nombre, el archivo nuevo no la lleva y la clase
  vuelve a figurar pendiente sin que nadie borre nada; volver al original
  copia la pista vieja y la marca se va con la procesada. Una marca que
  hubiera que borrar a mano mentiría el día que alguien se olvida, y lo que
  dejaría pasar es justo lo caro: una clase con la voz cruda dada por
  terminada. La lista la lee en la misma pasada de ffprobe que mide todo lo
  demás, y antes de escribir sobre un render se vuelve a medir. Un render con
  la marca y sin su `voz-original.m4a` no se vuelve a procesar: sería
  mandarle a Adobe su propia salida. Y lo guardado de otro corte se tira
  entero al volver a procesar: su audio original es de otra imagen y su
  trabajo de Adobe, de otro audio.
- **El reemplazo es un `rename` y nada más.** El video nuevo se arma en
  `.audiopro/`, se revisa, y recién después ocupa el lugar del render. Nunca
  se escribe encima: un ffmpeg cortado a la mitad dejaría al editor sin la
  entrega aprobada. Como `.audiopro/` está al lado de los renders, el
  `rename` es dentro del mismo volumen y pasa entero o no pasa; la marca va
  adentro del archivo, así que no hay un momento en que el render sea el
  procesado y no lo diga. Si el render cambió mientras la clase estaba en
  Adobe, no se pisa la entrega nueva. Después del reemplazo se borran el
  proxy, la versión liviana, la onda y el «antes» que salieron del render
  viejo, el render se vuelve a medir, y la ventana recarga el video si lo
  tenía abierto, en el mismo momento.
- **El motor no se reescribió: se copia.** `engine/audiopro/` es el mismo
  código del panel de Premiere, traído de un tag por `tools/sync-audiopro.sh`,
  con la huella de cada archivo en `MANIFIESTO.json` y un test que la compara.
  Editarlo a mano falla la suite; actualizarlo es subir el tag y correr el
  script. Dos copias que divergen en silencio es cómo las dos herramientas
  empiezan a sonar distinto, y el propio panel lo documenta con un de-esser
  roto que sobrevivió meses.
- **Lo que vuelve de Adobe se estira hasta el lapso del original, nunca al
  revés.** Adobe recorta el silencio del principio, y el motor, por su cuenta,
  arreglaría eso recortándole la cabeza al original. Para archivos sueltos está
  bien; acá el original es el reloj del video, y recortarlo deja el master
  adelantado contra la boca —suena perfecto aislado y se nota cuando la clase
  ya está publicada—.
- **Nada se publica sin pasar el control**: el masterizado tiene que haber
  usado la voz de Adobe (`mode 2`), el audio tiene que durar lo que el video,
  no haberse corrido más de medio cuadro y quedar en −16 LUFS con pico ≤ −2
  dBTP. Lo que no pasa queda en error con el motivo y el render no se toca.
- **El freno por créditos pasa una sola vez, con varias en vuelo.** Si tres
  clases reciben el «no hay más créditos» juntas, el lote se frena una vez y
  las otras dos solo se suman a la espera; la hora de vuelta la anota la
  primera. Frenar corta nada más lo que gasta: no arranca ninguna clase nueva
  y ninguna sube a Adobe, pero las que ya volvieron de allá terminan de
  alinearse, masterizarse y armarse, porque dejarlas a medias sería tirar
  crédito ya pagado. Una clase es de una sola tarea a la vez, y por eso dos
  nunca escriben el mismo `estado.json`.
- **Se retoma sin volver a pagar.** Cada etapa se anota, y la de Adobe guarda
  el identificador de su trabajo: cerrar la app a mitad no vuelve a subir lo
  que ya está del otro lado. Sin créditos o sin sesión, las clases que quedan
  esperan en vez de fallar, y el lote sigue solo cuando se puede.
- **La sesión de Adobe se comparte con el panel de Premiere**: el token y el
  contador de créditos son los mismos archivos del home, así que iniciar sesión
  en una herramienta sirve para la otra y un límite alcanzado en una se ve en
  la otra. Es la única excepción a la regla de guardar los secretos en el
  Llavero, y existe para que no haya dos logins; el token no pasa nunca a la
  ventana, que solo recibe si hay sesión y de quién.

Adobe borra todo lo que no sea voz, así que se usa con versiones sin música ni
efectos: el orden es clase sin efectos, procesar, y después Claude le suma la
música sobre esa voz (está en el skill).

**Mirar sin nada alrededor: pantalla completa y luces bajas.** Dos maneras
distintas de lo mismo, y las dos con la tecla que el editor elija en **Ajustes
→ Mirar sin distracciones** (**F** y **U** de fábrica).

Pantalla completa es la del sistema: la ventana toma el monitor y lo que queda
es el cuadro. Los controles aparecen por lo que se está haciendo, que es la
parte que importa y la que no es un temporizador: mover el mouse trae el
transporte y el título por un segundo y medio, **pausar los deja puestos**
mientras siga en pausa, tener trazos en la pizarra deja la paleta, y redactar
deja la caja del comentario hasta guardarla. Sin nada de eso no queda nada en
pantalla, ni el cursor. Entrar y salir no cambia ninguna preferencia —las
columnas se esconden por CSS, no plegando `paneles`— así que al volver está la
postura que había.

El video llena la pantalla —y también el escenario en la ventana normal—: se
escala hasta el borde conservando su proporción, como lo va a ver el alumno.
Con la forma de onda prendida, a pantalla completa tiene su franja propia abajo
a todo lo ancho y el video usa lo que queda, sin que nada lo tape. Si la imagen
deja bordes sin usar arriba y abajo, la barra del transporte se acomoda en el
de abajo y el título en el de arriba; si no sobra lugar, flotan encima como
siempre. De la fila de herramientas solo queda la paleta: lo demás tiene tecla
(⌘B, ⌘Z, I, O, ⌥X, M).

La paleta de dibujo vive en la misma barra que el transporte, en las dos
vistas: tres zonas —la paleta, el transporte, el reloj con la velocidad— con
los dos costados del mismo ancho, así que el play queda en el centro exacto
haya lo que haya a los lados. A pantalla completa la paleta aparece con el
video quieto (en pausa, con trazos, con la caja abierta) y no al mover el mouse
con el video corriendo; entra y sale sin mover el play ni cambiar el alto de
la barra. Si la barra no alcanza para las tres zonas en un renglón —la ventana
normal con las columnas angostas—, la paleta y el reloj suben a un renglón
propio y el transporte queda solo y centrado abajo.

Las luces son las de Lightroom, en rueda: atenuado, apagado, encendido. Quedan
encendidos **el cuadro, la forma de onda y la caja del comentario mientras
está abierta**, y nada más. El fondo del escenario se apaga con el resto, sea
negro, rojo o gris: esos fondos son herramientas para mirar con luz, y bajar
las luces es querer el cuadro solo, como la foto en Lightroom. La onda es parte
de lo que se mira, y sin la caja `M` abría el comentario debajo del telón. Las
luces no se prenden solas al comentar: comentar a oscuras es cuando se mira
fino. Es un telón negro con el cuadro levantado por arriba, y no
opacidades sueltas: con opacidades, el fondo de la app se queda claro entre
medio y lo que se ve es una interfaz desvaída, no una sala a oscuras. No se
guarda, y es la única postura que no se guarda: abrir la app en negro y sin un
botón a la vista es quedar encerrado.

Los atajos elegibles son solo esos dos, y la pantalla de Ajustes no lista los
demás: la tabla entera es algo que nadie lee y que se queda vieja. Son
elegibles porque ninguno tenía una tecla obvia libre —la `L` de Lightroom es el
shuttle, y `⇧L` también, porque el reproductor atiende las dos por el mismo
lado—; la `U` de fábrica es la que eligió el editor probándola. Al ser una letra
sola no corre mientras se escribe un comentario; una combinación con `⌘` o `⌥`
sí correría. Al grabar una tecla que ya hace algo, lo avisa y la deja igual:
gana la de la app, y el cartel explica por qué.

**El fondo detrás del video: negro, rojo o gris neutro.** Tres muestras arriba
a la izquierda del visor. Rojo hace saltar un borde negro que sobre negro no se
ve. Gris neutro es para juzgar el color, y con él la interfaz entera pierde el
tinte —superficies, textos, acento y onda pasan a grises sin croma, con el
escenario en gris medio—, porque la imagen se mira contra lo que la rodea. Es un
atributo en `<html>` y el resto lo hace el CSS, así que lo que salga de las
variables ya lo respeta. Se recuerda.

**Márgenes seguros, para redes y para títulos.** El botón del cuadro con
escuadras, al lado de los fondos, o **G** en la Mac. Con un vertical dibuja
encima la interfaz de la red tal como se ve en el teléfono, para mirar y no
para usar: la barra de arriba, la columna del corazón, el globo y el avión
con sus contadores, el usuario con su botón, la descripción cortada en «…
más», el audio y los degradados oscuros que la app pone detrás. Con formas
propias y no con logos, y sin velo plano: lo que tapa es lo que dibuja la red.
La zona que promete cada guía queda como una línea amarilla tenue, y el
centro del cuadro como una cruz. Un selector chico al lado elige la red:
Instagram (la guía de Meta para Reels: 14 % arriba, 35 % abajo, 6 % a los
costados y la columna de 21 % × 40 %), TikTok (su plantilla de In-Feed: 12,5 %, 34,4 %,
11,1 % y una columna de 27,8 % desde el 43,75 % del alto) o YouTube Shorts (la
plantilla de Google: 288, 672, 48 y 192 px sobre 1080×1920). Con un horizontal
son la zona de acción al 93 % y la de títulos al 90 % (SMPTE ST 2046-1 y EBU R
95), la cruz del centro y los tercios. Todo en porcentajes del cuadro, así que
sirve igual en el iPhone y en un monitor; va dentro del lienzo, así que
acompaña al zoom y a la pantalla completa; y no recibe el puntero, así que se
dibuja encima como si no estuviera. No llega a Claude: el cuadro lo saca
ffmpeg del archivo y el dibujo se pinta desde los trazos, y ninguno lee la
pantalla. Se recuerda, y en el iPad y el celular cada uno el suyo; la segunda
pantalla todavía no la muestra. Cada red es
una entrada de `PLATAFORMAS` en `src/js/margenes.js`, con de dónde sale cada
medida: cuando una red mueva su interfaz, es esa tabla la que hay que poner al
día.

**Acercarse al video, como en After Effects.** Para dibujar donde el cuadro
entero no deja: una letra de un menú, un ícono de una captura. Pellizcar el
trackpad o ⌥ + rueda acerca hacia donde está el puntero, hasta 8×, y la imagen
usa el escenario entero, no solo el recuadro del video; dos dedos
mueven la imagen; la mano (H, o mantener el espacio y arrastrar, o el botón del
medio del mouse) la arrastra; **⌘F** vuelve a encajarla. Acercada, una pastilla
en la esquina dice cuánto —«228 %»— y es el botón que encaja de vuelta:
encajada no está, porque «100 %» todo el día es un botón apagado ocupando una
esquina del cuadro, que es justo el lugar que el zoom vino a liberar. El video, la pizarra y
el dibujo de un comentario reciben la misma transformación y cada punto se
calcula contra el rectángulo real de la pizarra en pantalla, así que un trazo
hecho acercado queda en las coordenadas del cuadro y se ve igual al encajar.
Con la imagen encajada el espacio sigue siendo play al apretar; acercada, un
toque suelto es play al soltar, porque al apretar todavía no se sabe si viene
un arrastre.

**La forma de onda, bajo el video.** Para ver lo que el oído confirma tarde:
una palabra cortada en el borde de un corte, dos voces pisándose, un golpe que
satura. El cuerpo es el RMS —lo que dura una palabra— y detrás, más tenue, el
pico; lo que satura se marca en rojo arriba y abajo. Sin zoom muestra la clase
entera, alineada con la línea de tiempo. **⌥ + rueda**, o pellizcar con dos
dedos en el trackpad, acerca y aleja —y dos dedos hacia los lados recorren el
audio— sin
escalones, hasta donde un balde todavía se ve como onda; con zoom el cabezal
queda quieto en el centro y la onda corre debajo, que es como se mira un corte
de cerca mientras suena. **⇧Z** alterna entre la clase entera y el último zoom.
Un clic lleva el cabezal; **arrastrar elige un tramo**, como en Pro Tools, y ese
tramo es el de Entrada y Salida: el del comentario abierto o el del próximo
«Comentar». **⌥X** lo quita, como «borrar entrada y salida» en Premiere —lo
mismo que el botón Quitar tramo—. **⌘B** la esconde y la vuelve a mostrar —⌘W era la letra natural,
pero en el menú que macOS le pone a la app es «Cerrar ventana»—. La calcula ffmpeg una vez, del
original y no del proxy, resumida en baldes de 5 ms en decibeles
(`engine/onda.js`), y queda en `~/Library/Caches/Reviewer/ondas`. La altura se
ajusta al rango de cada clase —de su silencio de sala a su pico— para que una
grabación bajita o una con música de fondo se lean igual; saturar sí es
absoluto.

**El LLM local.** La varita del redactor, **Mejorar la redacción**, reescribe
un comentario; **Refinar comentarios**, en el pie del panel, hace los abiertos
de la versión entera, y se deshace con `⌘Z`. El mismo modelo escribe el
«Qué hay que hacer» de cada clase al exportar. Se configura en **Ajustes →
Mejorar la redacción** contra Ollama o contra cualquier cosa que hable OpenAI
(LM Studio, llama.cpp, lo que sea): URL y modelo. Por esos dos caminos no sale
nada de la máquina; hay un tercero que sí, y es el de acá abajo.

Hay una red entre el modelo y el campo de texto. Si contesta en vez de
reescribir, si se come la mitad de lo que se pidió o si pierde una referencia, el
texto original se queda como estaba y se dice por qué. El botón "Texto original"
está siempre, por si el refinado quedó peor.

### Mejorar la redacción con la cuenta de Claude

El tercer transporte de Ajustes, al lado de Ollama y del servidor compatible con
OpenAI. Es para cuando el modelo local tarda: Haiku contesta en un par de
segundos y no hay que tener nada levantado.

**No guarda ninguna credencial, y es la decisión de diseño más importante de
esta función.** La sesión la tiene el CLI de `claude`, que ya está instalado y
autenticado en la máquina de quien usa esto —esta app existe para hablarle a
Claude—. Reviewer lo invoca como subproceso y le lee la respuesta. Nunca ve un
token: no hay ninguno en `ajustes.json`, ninguno en el Llavero y ninguno en el
registro. El que renueva la sesión cuando vence también es el CLI, y eso está
comprobado: una llamada se cayó con «OAuth access token has expired» y la
siguiente, sin que nadie hiciera nada, anduvo.

La alternativa era un OAuth propio —o guardar el `sk-ant-oat…` que sale de
`claude setup-token`, que es lo que hace HyperPremiere en su panel de Premiere—.
Allá tiene sentido: el panel corre adentro de Premiere, en la máquina de un
editor que no tiene por qué abrir nunca una terminal. Acá no, y el precio de esa
comodidad sería custodiar un secreto que hoy no existe.

**Iniciar y cerrar sesión.** Iniciar es un comando, una sola vez:

```bash
claude auth login
```

El panel de Ajustes se da cuenta solo y muestra con qué cuenta está conectado y
con qué plan. «Cerrar sesión» corre `claude auth logout`, y lo avisa antes:
cierra la sesión de todo el CLI, también la de la terminal.

**Los modelos** son `haiku` (el de fábrica), `sonnet` y `opus`. Son los alias del
CLI, no versiones fijas: cuál es «el último Haiku» lo decide la versión de
`claude` que tenga instalada el editor, así que el día que Anthropic saque otro
aparece solo, sin sacar una versión de Reviewer. El CLI no tiene un comando que
liste modelos, y una lista escrita acá adentro envejecería sola.

**Qué sale de la máquina.** El texto de los comentarios, a Anthropic, para que lo
reescriba. Con Ollama no sale nada, y la diferencia la dice la pantalla de
Ajustes cada vez que se abre, no una sola vez al elegir la opción: es un cambio
de naturaleza y tiene que poder verse al decidir.

**Cuando falla, dice cuál de las cuatro cosas falló**, porque el arreglo de cada
una es distinto: la sesión no está activa (`claude auth login`), la cuenta llegó
al límite de uso (esperar, o volver a Ollama mientras tanto), el modelo no existe
(elegir otro) o no hay internet (Ollama no lo necesita). Y si el CLI no está
instalado, la app sigue andando entera: el botón de mejorar explica qué falta y
el comentario se queda tal como el editor lo escribió. Mejorar la redacción es un
extra, no el camino principal.

Para una instalación de `claude` en un lugar raro está la variable
`REVIEWER_CLAUDE_BIN`, que también es con la que los tests apuntan a un CLI de
mentira: nada de lo que se prueba toca la red ni gasta del plan de nadie.

**Dictado.** El micrófono transcribe en vivo contra Nemotron 3.5 Streaming, que
queda cargado entre dictados. Es un transductor con caché: procesa solo lo que
entró —29 ms por cada medio segundo de audio— y sobre el silencio devuelve la
cadena vacía, en vez de inventar «¡Suscríbete!» como hacía Whisper. Lo que no
pone es la puntuación: eso lo agrega el refinado al soltar el botón —la casilla
«Mejorar la redacción apenas termino de dictar», prendida de fábrica en
**Ajustes → Dictado**, donde también se eligen el micrófono y el idioma—, que
es lo mismo que hace Handy con este modelo. La transcripción es toda en esta
Mac; el refinado va por el mismo camino que Mejorar la redacción.

El modelo pesa 751 MB y no viene en el instalador: se baja una vez de Hugging
Face, desde el aviso de la primera apertura o **Ajustes → Esta Mac**,
verificado contra su SHA-256.

**Referencias.** Un `@[curso/manual-de-marca.pdf]` adentro de un comentario se
resuelve solo al escribir el archivo, y en el `feedback.md` aparece con su ruta
absoluta. Si el archivo ya no está, el feedback lo **dice** en vez de borrar la
mención calladamente.

---

## Desarrollo

```bash
npm install
npm start              # abre la app
npm run dev            # la abre con --dev y las DevTools en el puerto 9222
npm test               # todos los tests, sin red y sin abrir la app
npm run atajo          # deja "Reviewer (Dev).app" en el Escritorio y en el Dock
npm run icono          # rehace build/icon.icns (y los de la barra de menú) desde src/js/marca.js
npm run binarios       # mete ffmpeg y ffprobe, con sus librerías, en bin/mac
npm run build          # corre los tests y arma el .pkg en dist/
npm run publicar       # sube el .pkg como release de GitHub
```

`npm run atajo` no empaqueta nada: el `.app` que deja es una cáscara que abre el
código de esta carpeta tal como está, sin compilar y sin firmar. Si el repo se
mueve, el atajo lo dice en vez de abrir otra copia. Lo que no arranque queda en
`~/Library/Logs/reviewer-dev.log`, que es la única pista que hay cuando el doble
clic no deja nada a la vista.

### Cómo está partido

- **`engine/`** — todo lo que no sabe que existe una ventana. Es donde está el
  contrato con el disco (`workspace.js`), el escaneo de versiones, la decisión de
  proxy, el formato de los tiempos, lo que se escribe en el `feedback.md` y en
  `Feedback/`, los tres transportes del LLM, el taller de render y el motor de
  Audio Pro (`engine/audiopro/`, copiado del panel de Premiere). Se prueba
  entero con `node tests/run.js`.
- **`main.js` / `preload.js`** — el proceso principal, el protocolo `reviewer://`
  y el puente. La ventana no tiene Node: habla por IPC y nada más. Qué puertas
  tiene el puente no está en el preload sino en `engine/canales.js`, que es un
  dato: de ahí salen el preload, el cliente por la red (`src/js/puente.js`) y
  lo que deja pasar el servidor de Tailscale (`main/servidor.js`).
- **`main/`** — los manejadores del proceso principal, uno por tema, que
  `main.js` registra: la carpeta y el export (`carpeta.js`), los comentarios,
  Ajustes y la redacción, el dictado y el portapapeles (`sistema.js`), la
  segunda pantalla, el worker de render (`taller.js`), Audio Pro y la sesión de
  Adobe, las dependencias, las actualizaciones, el skill, el servidor de
  Tailscale (`servidor.js`) y la barra de menú (`servicio.js`). Ninguno requiere
  a otro: lo que necesitan de afuera les llega al registrarse.
- **`src/`** — la ventana, en módulos ES sin bundler ni dependencias.
  `src/index.html` es la de siempre, y la misma que se sirve al iPad;
  `src/pantalla.html` es la del segundo monitor, que no decide nada y solo
  muestra lo que la primera le cuenta. `src/js/preview/` compone las ediciones
  sin renderizar.
- **`skill/SKILL.md`** — lo que Claude tiene que saber; ver
  [El skill para Claude](#el-skill-para-claude).
- **`tools/`** — los scripts de arriba y los de mantenimiento:
  `subir-version.js`, `build-pkg.sh`, `publicar-release.sh`,
  `bundle-binaries.sh`, `sync-audiopro.sh` (trae el motor de Audio Pro de un
  tag), `cdp.js` (abajo), `comparar-preview.js` (mide con PSNR y SSIM si el
  preview de una edición se ve igual que su render) y
  `prototipo-render-gpu/`, un prototipo que no es parte de la app y tiene su
  propio README.
- **`notas/`** — las notas de cada release publicado, tal como salieron.

Algunas variables de entorno sirven para desarrollar y probar:
`REVIEWER_CLAUDE_BIN` (otro CLI de `claude`, ver más arriba),
`REVIEWER_AJUSTES` (otro `ajustes.json`), `REVIEWER_UPDATE_BASE` (otra API de
releases contra la que buscar actualizaciones) y `REVIEWER_CDP` (otro puerto
para `tools/cdp.js`).

Para mirar qué pasa adentro de una ventana mientras la app corre —sobre todo
las excepciones de un `addEventListener`, que no aparecen en ningún lado y dejan
un botón mudo sin más síntoma— está `tools/cdp.js`, que se conecta al puerto que
abre `npm run dev`:

```bash
node tools/cdp.js "document.querySelectorAll('.comentario').length"
node tools/cdp.js --errores
```

El protocolo propio existe porque `file://` no sirve: `net.fetch` ignora los
rangos HTTP y el `<video>` se queda esperando para siempre. `reviewer://` sirve
los pedazos que Chromium pide, y solo de los archivos que están en una lista de
rutas permitidas que el main arma al abrir la carpeta.

### Los tests

Son el lugar donde están escritas las decisiones que no se ven en el código:
por qué 83.44 s a 29.97 es el cuadro 2500 y no el 2501, por qué un H.264 de 10
bits igual hay que convertirlo, por qué borrar el comentario `c02` no libera ese
id. Si algo de eso hay que cambiarlo, el test de al lado dice qué se rompe.

```bash
node tests/run.js            # todos
node tests/run.js feedback   # solo los que matcheen
```

### La versión

Cada cambio que se commitea sube el patch, y lo sube un comando:

```bash
node tools/subir-version.js          # 0.1.0 -> 0.1.1
node tools/subir-version.js minor    # 0.1.7 -> 0.2.0
node tools/subir-version.js major    # 0.2.3 -> 1.0.0
```

El número está escrito en dos archivos porque lo leen dos cosas distintas:
`version.json` va adentro del `.pkg` y es lo que la app abre en runtime para
mostrar la versión en la barra de arriba, y `package.json` es lo que mira
electron-builder para nombrar el instalador. Desincronizados no rompen nada
ruidoso —el instalador se llama `Reviewer-0.1.4` y la ventana dice `0.1.2`—, y
eso se descubre tarde, cuando llega un reporte contra un número que no existió.
Por eso los mueve un solo comando y no se editan a mano; si igual quedan
distintos, `tests/modulos.test.js` lo dice.

### Publicar una versión

Lo que la app consulta para saber si hay algo nuevo son los **releases de este
mismo repo** (`DanielGutierrezB/Reviewer`). El tag es el número que compara
contra el suyo, el asset es el `.pkg` que baja, y el cuerpo del release son las
notas que muestra en Ajustes. Así que publicar es, literalmente, crear ese
release.

Cuatro pasos, en este orden:

```bash
node tools/subir-version.js                    # 1. 0.1.0 -> 0.1.1 en los dos archivos
npm run build                                  # 2. el .pkg en dist/
bash tools/publicar-release.sh notas/0.1.1.md  # 3. el release, con notas
#                                              # 4. commitear y subir, y mover el
#                                              #    tag si se creó antes del push
```

Son cuatro comandos y no uno a propósito: compilar lleva varios minutos y
publicar es irreversible, y juntarlos es cómo se publica un release de algo que
no se probó. Lo que sí hace `publicar-release.sh` es negarse si falta un paso
anterior —si `version.json` y `package.json` no coinciden, si el `.pkg` no está
compilado, si esa versión ya está publicada o si no es posterior a la última
publicada—. `npm run build`, a su vez, no arma nada con tests en rojo.

Ojo con el cuarto paso: `gh release create` crea el tag sobre el HEAD que GitHub
tiene en ese momento. Si el commit de la versión todavía no se subió, el tag
queda apuntando al commit anterior y hay que moverlo
(`gh api -X PATCH repos/<owner>/<repo>/git/refs/tags/v<v> -f sha=<sha> -F force=true`).
Lo más simple es commitear y subir antes de publicar.

El archivo de notas es opcional pero conviene: es lo único que el editor lee
antes de decidir si instala. Sin él se publica un texto genérico.

Hay **un solo `.pkg`** por versión (~135 MB) y no trae el modelo del dictado:
la app lo baja y lo verifica la primera vez que arranca sin él, desde el aviso
de dependencias. Sirve igual para instalar en una Mac nueva que para
actualizar. Hasta la 0.1.16 había dos —uno completo con el modelo y uno de
actualización— y era una cosa más que explicar en cada release.

**Credenciales.** Hace falta `gh` (`brew install gh`) con sesión abierta
(`gh auth login`). Si en vez de la sesión se prefiere un token, `gh` lo toma de
`GH_TOKEN` o `GITHUB_TOKEN` del entorno, y el token necesita permiso de
escritura en `contents` del repo:

```bash
export GH_TOKEN=ghp_PEGÁ_ACÁ_TU_TOKEN   # nunca en un archivo del repo
```

No hay ningún token escrito en este repo y no tiene que haberlo: un token
commiteado es un token publicado, y rotarlo no borra el historial.

### Cómo se actualiza la app

Igual que Note Taker: Reviewer **avisa** que hay una versión nueva, la **baja**
a Descargas desde la propia app y **abre el Instalador de macOS**, donde el
editor aprieta Continuar. No se reemplaza sola, y eso no es un pendiente: es lo
que se puede hacer sin un Developer ID de Apple.

La actualización silenciosa de Electron en macOS pasa por Squirrel.Mac, que
antes de reemplazar el bundle comprueba que la firma del build nuevo case con
la del que está corriendo. Acá la firma es ad-hoc (`codesign --sign -` en
`build-pkg.sh`, porque no hay certificado) y su identificador cambia en cada
compilación, así que esa validación falla siempre, y falla después de bajar los
130 MB. Abrir el `.pkg` deja al editor a un clic de lo mismo.

Hay un detalle que hace que eso funcione sin el baile del clic derecho: el
`.pkg` lo baja la app con `https` de Node, no un navegador, así que el archivo
nunca lleva la marca de cuarentena y Gatekeeper no lo frena. No se le quita
nada a nada. El clic derecho → Abrir sigue haciendo falta la **primera** vez,
cuando el `.pkg` se baja desde la página del release con el navegador.

Lo que se baja se comprueba antes de abrirse: el tamaño contra el que GitHub
publica y, cuando el release trae la huella del asset, su SHA-256. Un
instalador a medias o cambiado se borra y se dice. La url de descarga y la ruta
del archivo bajado viven en el proceso principal y nunca llegan a la ventana
para volver: «Bajar» baja lo último que GitHub contestó, «Instalar» abre lo
último que se bajó y comprobó, o nada.

Del lado de la app:

- **Ajustes → Actualizaciones** dice en qué versión estás, tiene el botón
  **Buscar actualizaciones** y muestra las notas de la que encontró. El botón
  de al lado pasa por tres estados: «Bajar la 0.2.0», «Bajando… 42 %» e
  «Instalar y reabrir».
- Al abrir la app pregunta sola, a los cuatro segundos y sin bloquear nada. Se
  puede apagar con la casilla de ese mismo bloque (queda en `ajustes.json`). Sin
  internet la consulta falla en silencio: la app abre igual y el motivo queda
  escrito en Ajustes y en el diario.
- Cuando hay algo nuevo aparece una cajita ámbar en la barra de arriba y nada
  más: no se abre ningún cartel, no se tapa el reproductor y no se toca el foco
  del teclado, que en esta app son todas teclas de una sola letra. La cajita
  acompaña los tres estados del botón.
- Instalar no borra nada: el `.pkg` reemplaza `/Applications/Reviewer.app` y
  nada más. Los ajustes, el modelo del dictado y los comentarios viven afuera.
