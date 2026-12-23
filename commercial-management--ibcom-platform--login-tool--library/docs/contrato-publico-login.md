# Contrato público de la librería de login — borrador de fase 1

Este documento concreta la API que consumirán las aplicaciones. Está basado en
la [propuesta de diseño](diseno-libreria-login.md) y en el código local de WCS,
que es la versión de referencia confirmada para esta fase. Los cambios que WCS
debe aplicar para completar el flujo están en el
[contrato de integración con WCS](contrato-wcs-login.md).

## Alcance y reglas

- La librería gestiona la sesión de Iberia Club; no gestiona On Business, token
  anónimo, perfil del cliente, interceptores HTTP ni navegación de cada app.
- WCS inicia el login, prepara PKCE y procesa la vuelta desde Keycloak. WCS no
  consume esta librería. La librería lee la sesión resultante y escucha sus avisos.
- Las funciones públicas no exponen tokens ni nombres de cookies. La excepción
  deliberada es `getSessionHeaders()`, que devuelve cabeceras listas para una
  petición concreta.
- Todas las funciones de sesión devuelven promesas. `configure` y
  `onSessionChange` son síncronas.
- `logout` queda **bloqueada** hasta la decisión de arquitectura. No se debe
  publicar una implementación provisional que aparente cerrar la sesión en KC.
  Dejar un comentario de decisión pendiente en el punto de implementación.

## Tipos compartidos

```ts
export type IbCardRole =
  | 'INFINITAPRIME'
  | 'INFINITA'
  | 'PLATINO'
  | 'ORO'
  | 'PLATA'
  | 'CLASICA'
  | 'KIDS';

export type SessionInfo =
  | { logged: false }
  | {
      logged: true;
      frequentFlyer: string;
      tierLevel: IbCardRole | null;
      expiresAt: Date;
    };

export type LoginErrorCode =
  | 'INVALID_ARGUMENT'
  | 'INVALID_CONFIG'
  | 'NO_SESSION'
  | 'REFRESH_FAILED';

export class LoginError extends Error {
  readonly code: LoginErrorCode;
}
```

`frequentFlyer` procede de `preferred_username`, no de `sub`.
`tierLevel` puede ser `null` mientras KC no incluya un rol `ROLE_IBCARD_*`
equivalente al que usa Commons. El token y sus claims no se envían en eventos.

## Funciones de sesión

```ts
export function configure(config?: { kcUrl?: string }): void;
export function isUserLogged(): Promise<boolean>;
export function getSessionInfo(): Promise<SessionInfo>;
export function sessionNeedsRefresh(): Promise<boolean>;
export function refreshSession(): Promise<void>;
export function refreshSessionIfNeeded(): Promise<void>;
export function getSessionHeaders(
  options?: { salesforce?: boolean },
): Promise<Record<string, string>>;
export function onSessionChange(
  callback: (session: SessionInfo) => void,
): () => void;
```

- `isUserLogged()` comprueba si hay sesión renovable; la falta de token de
  acceso, por sí sola, no significa que se haya cerrado la sesión.
- `getSessionInfo()` lee el estado y, si falta el token de acceso pero aún hay
  sesión, intenta renovarlo antes de devolver los datos.
- `sessionNeedsRefresh()` comprueba si corresponde renovar; normalmente se
  usa `refreshSessionIfNeeded()` antes de una llamada con sesión.
- `refreshSession()` fuerza el refresco. Debe coordinar copias y pestañas,
  releer las cookies bajo el bloqueo y guardar también el nuevo token de
  Salesforce devuelto por KC.
- `getSessionHeaders()` devuelve `Authorization: Bearer …` cuando hay sesión y
  solo añade `X-Salesforce-Token` si el consumidor lo pide para esa llamada.
  Devuelve `{}` sin sesión. Los interceptores siguen siendo del consumidor.
- `configure()` debe llamarse antes de usar las funciones que necesiten la URL
  de KC. Si no se llama, se usa `window.env.auth` según el diseño actual.

La librería no decide si una petición es restringida, si se reintenta tras un
401/403 ni qué hacer con un usuario anónimo u On Business. Commons y cada app
conservan esas decisiones.

### Errores

Los códigos anteriores forman parte de la API. Una lectura sin sesión devuelve
un resultado vacío en lugar de `NO_SESSION`; pedir un refresco forzado sin
sesión puede devolver `NO_SESSION`. Una configuración inválida devuelve
`INVALID_CONFIG` sin cerrar la sesión. La semántica exacta de
`REFRESH_FAILED` ante rechazo de KC y ante un fallo temporal de red necesita
validación con backend antes de fijar cuándo se borran las cookies.

La validación de parámetros en JavaScript sigue la sección 5.14 del diseño:
`config`, `kcUrl` y `callback` inválidos producen `INVALID_ARGUMENT`; las
opciones no críticas inválidas se ignoran con aviso sin incluir valores
sensibles en consola.

## Contrato de eventos de sesión

`onSessionChange` es el contrato de eventos del núcleo. El callback recibe
solo el estado nuevo (`SessionInfo`) y la función devuelta da de baja al
suscriptor. No emite el estado inicial: cada aplicación lo obtiene con
`getSessionInfo()` al arrancar. Se emite una vez por cambio real de sesión;
un refresco satisfactorio de la misma sesión no emite nada. Una excepción
de un callback no detiene los demás callbacks ni la operación de sesión.

La librería convierte avisos `IBPLUS_LOGIN` y `LOGOUT` del canal
`ib-idt-channel` en cambios de estado tras releer las cookies; también relee
al recuperar el foco. El mensaje de WCS no se expone directamente a las
aplicaciones. No se emiten tokens en el callback.

## URLs de entrada a WCS — propuesta para implementar

Firmas propuestas; el parámetro `referralURL` requiere el cambio descrito en
el contrato de WCS:

```ts
export type LoginLayout = 'header' | 'bki' | 'mmb';

export function getLoginURL(options?: {
  returnUrl?: string;
  layout?: LoginLayout;
}): Promise<string>;
export function getRegisterURL(options?: { returnUrl?: string }): Promise<string>;
```

La librería construye `/integration/ibclub/login/?step=initLogin` y
`?step=initRegister` en el origen actual. `returnUrl`, si es válida y del
mismo origen, se traduce a `referralURL`; `layout` se traduce a `layout` en la
query de `initLogin`. La librería no genera el `state` ni PKCE: lo hace WCS.
Si no hay `returnUrl`, WCS usa `/` al volver de un login a página completa.
Estos son los valores aceptados por el `LimLayout` de KC aportado. Debe
comprobarse que esa versión está desplegada en el entorno de integración.

## Web Component — contrato propuesto

Entrada publicada: `@iberia/login-tool/components`. Importarla registra
`<ib-login-frame>`; importar el núcleo no registra el elemento.

```html
<ib-login-frame variant="header"></ib-login-frame>
<ib-login-frame variant="embedded" context="BKI"></ib-login-frame>
```

- `variant`: `header` o `embedded`.
- `context`: `BKI` o `MMB_CKI` para `variant="embedded"`.
  El componente traduce `BKI` a `layout=bki` y `MMB_CKI` a `layout=mmb`;
  `variant="header"` usa `layout=header`. WCS reenvía el valor a KC como
  `lim_layout`. En el primer desarrollo no se ofrece `BKI_RG`: Payments
  montará `context="BKI"` también en la confirmación posterior al registro.
- El componente genera un `flowId` opaco distinto por intento y lo añade a
  la URL de WCS. No se expone como atributo público.
- El Web Component no recibe `return-url`: `getLoginURL({ returnUrl })` se usa
  para el login a página completa. La navegación de retorno de un iframe
  requiere un contrato específico con WCS.
- `ib-login-error`: `CustomEvent<{ reason: string }>`. El componente lo emite
  tras un `IDENTITY_LOGIN_FAILURE` de WCS. El motivo conocido
  `parental-control` se preserva; el resto se trata como `general` hasta
  confirmar el catálogo. Después de emitir el evento, el componente vuelve
  a cargar la entrada de WCS con un `flowId` nuevo para iniciar otro intento.
  Para asociar un error al iframe que
  lo produjo, WCS debe devolver el `flowId` recibido en la entrada; solo el
  componente con ese `flowId` emite `ib-login-error`.
- El éxito del login se comunica únicamente por `onSessionChange`, no con un
  segundo evento del componente.

La plantilla de KC se muestra dentro del iframe. La página de retorno de WCS
es la que procesa el código y comunica el resultado; el componente no
implementa el formulario ni PKCE.

## Evidencia local y cambios requeridos

En la copia local `sla1-wcs-statics-content--library-develop`, el fichero
`dev/js/inte-modules/ibe-modules/independent/ibe_login_lim.js`:

1. Genera `code_verifier` y `state`, y envía `code_challenge` con `S256` a KC.
2. Procesa `step=initLogin` y `step=initRegister`; en `initLogin` lee `layout`.
3. En el retorno comprueba `state`, envía `code_verifier` al canjear el código
   y escribe las cookies `IBERIACOM_SSO_*`.
4. Después intenta cargar los datos de miembro y llama a `generateLoginEvent`.
   `ibe_logged-service.js` publica `IBPLUS_LOGIN` en `ib-idt-channel` y emite
   `IDENTITY_LOGIN_SUCCESS` o `IDENTITY_LOGIN_FAILURE` hacia `window.parent`.

Esta copia es la referencia acordada, pero **los cambios propuestos aún no
están implementados**. Los iframes que aún se ven en el código de Commons y
en `ibe_loginIframe.js` apuntan a Salesforce. Para cerrar la integración:

- Aplicar en WCS el [contrato de integración](contrato-wcs-login.md).
- Probar en navegador login embebido y a página completa, registro, error y
  dos iframes en la misma página.
- Verificar `referralURL`, `layout`, `flowId` y la persistencia por `state`
  durante PKCE.
- Comprobar los avisos y cookies del flujo con tokens ficticios o redactados.
- Confirmar qué sucede si falla la carga de datos de miembro tras un canje de
  código correcto: qué cookies quedan y qué aviso recibe la aplicación.

## Fuera de esta fase

Publicación en CodeArtifact y permisos de AWS siguen pendientes. La decisión
de arquitectura sobre logout bloquea su firma e implementación. El resto del
contrato puede revisarse con Commons, BKI, CKI y los demás equipos que
integren la librería en paralelo.
