'use strict';
/**
 * frameio-auth.js — Conseguir el token con el que se le habla a Frame.io.
 *
 * Hay tres maneras de entrar, y la app soporta las tres porque sirven a
 * situaciones distintas:
 *
 *   servicio  una clave de la herramienta: identificador y secreto, y con eso
 *             Adobe devuelve un token. Nadie inicia sesión, nadie ve un
 *             navegador, y la clave no vence. Es lo normal para algo que
 *             trabaja solo, como esto. Pide que la cuenta de Frame.io esté
 *             administrada desde la Adobe Admin Console.
 *   token     un token de Frame.io pegado a mano, de los de la consola vieja.
 *             No vence tampoco, pero Adobe lo da por transitorio y solo existe
 *             para cuentas que todavía no pasaron a la Admin Console.
 *   adobe     cada persona entra con su cuenta de Adobe en el navegador. Es el
 *             único que atribuye cada acción a una persona de verdad, y el
 *             único que anda sin permisos de administrador.
 *
 * Los dos primeros no necesitan nada de lo que sigue hasta `canjear`: son un
 * POST y listo. Todo el aparato de PKCE, servidor local y refresco es del
 * tercero.
 *
 * — El camino de la persona ————————————————————————————
 *
 * **Reviewer nunca ve la contraseña.** Abre el navegador en la página de Adobe,
 * la persona entra ahí con su usuario, y lo único que vuelve a la app es un
 * código de un solo uso que se cambia por un token.
 *
 * **PKCE y no un secreto de cliente.** Una app de escritorio no puede guardar un
 * secreto: está adentro del `.app` que cualquiera puede abrir. PKCE (RFC 7636)
 * resuelve justo eso: la app inventa un verificador al azar, manda su hash al
 * pedir la autorización, y al canjear el código manda el verificador. Sin él,
 * el código no sirve ni aunque alguien lo intercepte.
 *
 * **La vuelta entra por 127.0.0.1 y no por un esquema propio.** Las dos cosas
 * funcionan, pero el servidor local es lo que recomienda la RFC 8252 para apps
 * de escritorio, y acá además evita un problema concreto: un esquema
 * `adobe+<hash>://` hay que declararlo en `package.json` al compilar, y ese
 * hash lo asigna Adobe al crear la credencial. Con loopback, la app anda igual
 * en desarrollo y empaquetada, y no hay nada que registrar en el sistema.
 *
 * Acá no se guarda nada ni se abre ningún navegador: esto arma URLs, escucha la
 * vuelta y habla con Adobe. Quién abre el navegador y dónde se guarda el token
 * —cifrado con el Llavero— es `main/frameio.js`, que es el que puede tocar el
 * sistema. Esa separación es la que deja probar el canje y el refresco contra
 * un Adobe de juguete, sin ventana.
 */

const crypto = require('crypto');
const http = require('http');
const https = require('https');

/** Dónde vive el OAuth de Adobe. Las pruebas lo apuntan a un servidor local. */
const IMS = process.env.REVIEWER_IMS_BASE || 'https://ims-na1.adobelogin.com';

/**
 * Lo que se le pide a la cuenta.
 *
 * `offline_access` es el que hace que Adobe devuelva un token de refresco: sin
 * él habría que volver a iniciar sesión cada hora, que es lo que dura el de
 * acceso.
 */
const PERMISOS = 'openid, email, profile, offline_access, additional_info.roles';

/**
 * Lo que se le pide a la clave de servicio.
 *
 * Son otros permisos y no los de arriba: acá no hay persona, así que `email` y
 * `profile` no significan nada, y `offline_access` tampoco — no hay token de
 * refresco porque la clave misma hace de token de refresco permanente.
 * `frame.s2s.all` es el que da acceso a la API de Frame.io.
 */
const PERMISOS_SERVICIO = 'openid, AdobeID, frame.s2s.all';

/** La cabecera que pide Frame.io para los tokens de la consola vieja. */
const CABECERA_TOKEN_VIEJO = { 'x-frameio-legacy-token-auth': 'true' };

/**
 * Las cabeceras del modo `token`, con el *service client* si lo hay.
 *
 * Una cuenta administrada desde la Adobe Admin Console rechaza los tokens
 * viejos, pero no del todo: `/v4/me` sigue contestando y lo que toca la cuenta
 * —workspaces, proyectos, carpetas— devuelve 403. Para esos casos Frame.io
 * provisiona, a pedido, un identificador de cliente de servicio; mandándolo en
 * esta cabecera junto al token de siempre, los endpoints de cuenta se abren,
 * sin necesidad de una credencial Server-to-Server ni de que la organización
 * de Adobe tenga la licencia de la API.
 *
 * No está en la documentación de Frame.io: sale de estudios que chocaron con
 * esta misma pared y de los hilos del foro donde soporte lo fue entregando
 * caso por caso. Por eso es opcional y no se manda nunca de oficio — una
 * cabecera de más en una cuenta que no la necesita es un riesgo que no hace
 * falta correr para quienes ya andan bien.
 */
function cabecerasDeTokenViejo(serviceClient) {
    return serviceClient
        ? { ...CABECERA_TOKEN_VIEJO, 'x-frameio-service-client': serviceClient }
        : { ...CABECERA_TOKEN_VIEJO };
}

/**
 * El puerto donde se escucha la vuelta del navegador.
 *
 * Uno fijo y no «el primero libre»: Adobe compara el `redirect_uri` del pedido
 * contra los patrones registrados en la credencial, carácter por carácter. Si
 * la app se mudara de puerto porque el primero estaba ocupado, el regreso
 * dejaría de coincidir y Adobe mandaría a la persona a otro lado sin decir por
 * qué. Es mejor fallar diciendo que el puerto está ocupado.
 */
const PUERTO = 43110;

/** A dónde vuelve el navegador. Es lo que hay que registrar en Adobe. */
const REDIRECT = `http://127.0.0.1:${PUERTO}/callback`;

const base64url = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** El par del PKCE y el `state`, todo al azar y de un solo uso. */
function pkce() {
    const verificador = base64url(crypto.randomBytes(48));
    return {
        verificador,
        desafio: base64url(crypto.createHash('sha256').update(verificador).digest()),
        // Contra un código inyectado desde afuera: si la vuelta no trae este
        // mismo valor, no es la respuesta a nuestro pedido.
        estado: base64url(crypto.randomBytes(16))
    };
}

/** La página de Adobe a la que se manda a la persona. */
function urlDeAutorizacion({ clientId, desafio, estado, redirect = REDIRECT, ims = IMS }) {
    const url = new URL(`${ims}/ims/authorize/v2`);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirect);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', PERMISOS);
    url.searchParams.set('code_challenge', desafio);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', estado);
    return url.href;
}

const agente = url => (String(url).startsWith('https:') ? https : http);

/** Un POST con cuerpo de formulario, que es lo que come IMS. */
function postForm(url, campos) {
    const cuerpo = new URLSearchParams(campos).toString();
    return new Promise((resolve, reject) => {
        const pedido = agente(url).request(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(cuerpo),
                'User-Agent': 'Reviewer'
            },
            timeout: 20_000
        }, respuesta => {
            let texto = '';
            respuesta.setEncoding('utf8');
            respuesta.on('data', t => { texto += t; });
            respuesta.on('error', reject);
            respuesta.on('end', () => {
                let datos = null;
                try { datos = JSON.parse(texto); } catch (e) { /* IMS a veces contesta texto pelado */ }
                if (respuesta.statusCode >= 400) {
                    const detalle = (datos && (datos.error_description || datos.error)) || texto.slice(0, 200);
                    reject(new Error(`Adobe contestó ${respuesta.statusCode}: ${detalle}`));
                    return;
                }
                resolve(datos || {});
            });
        });
        pedido.on('timeout', () => pedido.destroy(new Error('Adobe no contestó a tiempo')));
        pedido.on('error', reject);
        pedido.write(cuerpo);
        pedido.end();
    });
}

/**
 * Levanta el servidor que recibe la vuelta del navegador.
 *
 * Escucha ANTES de que nadie abra nada, y por eso devuelve una promesa de dos
 * tiempos: primero queda escuchando, después llega el código. Si se abriera el
 * navegador antes de estar escuchando, una vuelta rápida —una sesión de Adobe
 * ya iniciada vuelve en menos de un segundo— se perdería.
 *
 * Tiene plazo: si alguien abre el navegador y se va a almorzar, el servidor no
 * se queda escuchando el resto de la sesión.
 */
async function abrirRetorno(estado, { puerto = PUERTO, plazoMs = 5 * 60_000 } = {}) {
    const servidor = http.createServer();
    let resolver;
    let rechazar;
    const codigo = new Promise((si, no) => { resolver = si; rechazar = no; });
    // Un rechazo sin nadie esperando tumba el proceso entero, y acá puede pasar:
    // esta promesa se devuelve y recién después alguien la espera, mientras el
    // navegador ya podría haber vuelto con un error. Este `catch` vacío la deja
    // siempre atendida; quien la espera de verdad sigue recibiendo el error.
    codigo.catch(() => {});
    let reloj = null;
    const cerrar = () => {
        clearTimeout(reloj);
        try { servidor.close(); } catch (e) { /* ya estaba */ }
    };

    servidor.on('request', (req, res) => {
        const url = new URL(req.url, `http://127.0.0.1:${puerto}`);
        if (!url.pathname.startsWith('/callback')) {
            res.writeHead(404).end();
            return;
        }
        const code = url.searchParams.get('code');
        const devuelto = url.searchParams.get('state');
        const error = url.searchParams.get('error_description') || url.searchParams.get('error');

        // Al navegador se le contesta algo: sin esto queda mostrando un error de
        // conexión y parece que falló, justo cuando salió bien.
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><meta charset="utf-8"><title>Reviewer</title>'
            + '<body style="font:15px -apple-system,sans-serif;padding:3rem;text-align:center;color:#222"><p>'
            + (error ? 'No se pudo conectar con Frame.io.' : 'Listo. Ya podés cerrar esta pestaña y volver a Reviewer.')
            + '</p>');

        cerrar();
        if (error) rechazar(new Error(error));
        else if (devuelto !== estado) rechazar(new Error('La respuesta de Adobe no corresponde a este pedido.'));
        else if (!code) rechazar(new Error('Adobe no devolvió el código.'));
        else resolver(code);
    });

    await new Promise((listo, falla) => {
        servidor.once('error', err => falla(err.code === 'EADDRINUSE'
            ? new Error(`El puerto ${puerto} está ocupado por otro programa. Cerralo y probá de nuevo.`)
            : err));
        servidor.listen(puerto, '127.0.0.1', listo);
    });
    reloj = setTimeout(() => { cerrar(); rechazar(new Error('Se agotó el tiempo esperando a Adobe.')); }, plazoMs);
    if (reloj.unref) reloj.unref();

    return { codigo, cerrar, puerto };
}

/** Lo que se guarda de una respuesta de Adobe, con el vencimiento ya resuelto. */
function tokensDe(respuesta, previos) {
    return {
        acceso: respuesta.access_token || null,
        // Al refrescar, Adobe no siempre manda uno nuevo: el anterior sigue
        // valiendo, y tirarlo obligaría a volver a iniciar sesión a la hora.
        refresco: respuesta.refresh_token || (previos && previos.refresco) || null,
        vence: Date.now() + (Number(respuesta.expires_in) || 3600) * 1000,
        quien: (previos && previos.quien) || null
    };
}

/**
 * Un token a partir de la clave de servicio.
 *
 * No hay ni navegador ni código intermedio: el identificador y el secreto se
 * cambian directo por un token que dura un día. Y no vuelve token de refresco,
 * a propósito: cuando este venza se pide otro igual que este, porque la clave
 * no caduca. Por eso esto es lo único que hay que guardar, y lo único que hay
 * que rotar si alguna vez se filtra.
 *
 * Del lado de Frame.io la clave aparece como un usuario de servicio: las
 * subidas y los comentarios quedan a su nombre, no al de una persona, y no
 * ocupa una licencia.
 */
async function servicio({ clientId, clientSecret, ims = IMS }) {
    return tokensDe(await postForm(`${ims}/ims/token/v3`, {
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: PERMISOS_SERVICIO
    }));
}

/** Cambia el código de un solo uso por los tokens. */
async function canjear({ clientId, codigo, verificador, redirect = REDIRECT, ims = IMS }) {
    return tokensDe(await postForm(`${ims}/ims/token/v3`, {
        grant_type: 'authorization_code',
        client_id: clientId,
        code: codigo,
        code_verifier: verificador,
        redirect_uri: redirect
    }));
}

/** Pide uno de acceso nuevo con el de refresco. */
async function refrescar({ clientId, refresco, previos, ims = IMS }) {
    return tokensDe(await postForm(`${ims}/ims/token/v3`, {
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: refresco
    }), previos);
}

/**
 * Le agrega al error el motivo que Frame.io no manda donde haría falta.
 *
 * Caso concreto y comprobado: una cuenta migrada a la Adobe Admin Console
 * rechaza los tokens de la consola vieja. Si se le pregunta por un workspace lo
 * dice con todas las letras —«This account does not allow legacy developer
 * tokens»—, pero `/v4/accounts`, que es la primera llamada del vinculado,
 * contesta un 403 con el cuerpo `{"detail":"Forbidden"}` y nada más. O sea que
 * el único momento en que el mensaje sirve es el único en que no llega, y quien
 * lo ve se pone a buscar un permiso que no es el problema.
 *
 * El consejo cambia según si ya hay un service client, porque lo que hay que
 * hacer es distinto: sin él, pedirlo; con él, es que ese no vale para esta
 * cuenta y mandarlo a pedir otro sería hacerle perder el día.
 *
 * Dice «suele ser» y no «es» porque un 403 también puede ser un permiso de
 * verdad, y afirmarlo sería cambiar un mensaje inútil por uno que miente la
 * mitad de las veces.
 */
function explicarFallo(err, modo, serviceClient) {
    if (err.estado !== 403 || modo !== 'token') return err.message;
    if (serviceClient) {
        return 'Frame.io rechazó el token aun con el service client. Suele ser que ese identificador'
            + ' no es el de esta cuenta, o que todavía no quedó habilitado del lado de Frame.io.';
    }
    return 'Frame.io rechazó el token. Suele ser porque la cuenta está administrada desde la Adobe'
        + ' Admin Console, y esas cuentas no aceptan los tokens de la consola vieja a secas: no es'
        + ' un permiso que falte. Pedile a soporte de Frame.io un «service client» para la cuenta y'
        + ' pegalo acá arriba, o usá una credencial Server-to-Server.';
}

/**
 * Invalida los tokens del lado de Adobe.
 *
 * Los dos a la vez y sin que importe si falla: lo que no puede quedar es el
 * token guardado en el disco, y de eso se encarga quien llama.
 */
async function revocar({ clientId, acceso, refresco, ims = IMS }) {
    const url = `${ims}/ims/revoke?client_id=${encodeURIComponent(clientId)}`;
    await Promise.allSettled([
        acceso && postForm(url, { token: acceso, token_type_hint: 'access_token' }),
        refresco && postForm(url, { token: refresco, token_type_hint: 'refresh_token' })
    ].filter(Boolean));
}

module.exports = {
    REDIRECT,
    CABECERA_TOKEN_VIEJO,
    cabecerasDeTokenViejo,
    explicarFallo,
    servicio,
    pkce,
    urlDeAutorizacion,
    abrirRetorno,
    canjear,
    refrescar,
    revocar
};
