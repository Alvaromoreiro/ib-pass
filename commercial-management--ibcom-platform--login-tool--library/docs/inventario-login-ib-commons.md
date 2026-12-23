# Librería de login: API pública e inventario de IBCommons

Objetivo: definir la API pública de una librería que mantendrá el equipo de login y que trabajará solo con Keycloak (KC) y WCS, e identificar qué código de `ib-web-commons` sustituye cada función.

Alcance revisado: IBCommons (completo en lo relativo a login), IBMenus (dependencias), y Booking (BKI), Manage My Booking (MMB) y Check-in (CKI) como consumidores.

Las rutas de Commons son relativas a `commercial-management--web--commons--library-features/.../src/app/core/`.

Resumen para negocio: [libreria-login-resumen-alcance.md](libreria-login-resumen-alcance.md).

## 1. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Enfoque | La librería se diseña desde su API pública, no a partir de la estructura de Commons. Commons contiene mucho más de lo que la librería necesita. |
| Tecnología | El núcleo es TypeScript sin framework. No incluye interceptores, stores ni servicios de Angular. |
| Integración | Cada consumidor conecta la API con su tecnología: interceptores HTTP, estado del usuario en pantalla, navegación. |
| Componente de login | Se entrega aparte del núcleo, como Web Component, para que funcione en AngularJS, Angular u otras tecnologías. |
| Soft login | No existe en la nueva librería. Donde hoy se pasa a soft user, se cierra la sesión. |
| Salesforce | La librería trabaja solo con KC y WCS. Sigue existiendo el token de acceso de Salesforce (dura 2 horas), pero no el de refresco. Lo gestiona KC: cada refresco de KC devuelve uno nuevo en el campo `x-salesforce-token`, y la librería solo lo guarda. |
| Refresco | Refresco OIDC contra KC solo con `client_id`, sin secreto de cliente. El token de KC caduca antes que el de Salesforce, así que el de Salesforce nunca se renueva por su cuenta. |
| Logout | Sin secreto de cliente. El formato (navegación `GET` estándar o `POST` como hoy) queda pendiente de arquitectura porque cambia cómo funciona el logout en las aplicaciones (ver 3.6). La revocación del token de Salesforce pasa a hacerla backend al registrar KC el logout. |
| Login y registro | Páginas de WCS en el mismo origen que la aplicación: `/integration/ibclub/login/?step=initLogin` y `?step=initRegister`. Preparan PKCE, redirigen a KC y sacan mercado e idioma de una cookie. |
| Sesiones abiertas el día del cambio | Caducan por sí solas. No afectan al diseño de la librería. |
| On Business | Está muy acoplado al login actual y no es del equipo de login. Commons mantiene la rama ONB y delega el resto en la librería. Esto obliga a cambios en Commons al integrar la librería (ver 3.3). |
| Usuario Iberia (IB Zero) | Desaparece. Es transparente para la librería: la plantilla de KC detecta al usuario IB Zero, le pide el upgrade a Iberia Club (IB Plus) y completa el registro, que acaba en un login normal en la página de WCS. La librería solo conoce usuarios Iberia Club. |
| Token anónimo | Se queda en Commons. |
| Perfil de usuario | La librería expone la identidad derivada del token (tier, frequent flyer, caducidad). Commons sigue cargando el perfil. |
| Errores de refresco | Se mantiene el comportamiento actual: cualquier fallo del refresco se trata como sesión perdida. La distinción por tipo de error queda para cuando backend devuelva errores tipados. |
| Altura del iframe | La plantilla de KC ya se adapta al espacio disponible. El componente no negocia altura ni tamaño con el iframe. |
| Reintentos | Los reintentos ante 408, 503 o 504 no son de login y se quedan en cada consumidor. El reintento tras 401 o 403 sí lo es: la librería renueva la sesión y el interceptor del consumidor repite la petición (3.3). |
| AngularJS | La librería no da soporte a AngularJS. El impacto en Commons o en las aplicaciones lo gestiona cada equipo. |
| Cookies | Las cookies `IBERIACOM_SSO_*` se mantienen igual. |
| Cabecera `X-Salesforce-Token` | Por ahora se mantiene el comportamiento de Commons: se envía en los mismos casos que hoy (sección 9). Casi todos los servicios que consultan Salesforce la necesitan, pero no se añade a todas las peticiones porque Akamai o Zuul podrían rechazar las que no la esperan. Retirarla se valorará más adelante. El consumidor no conoce su nombre (ver 3.3). |
| OTP | Fuera de alcance: el flujo no llegó a aplicarse al login. |
| Logout de WCS (`IbCWcsJsessionCleanService`) | No se usa; no se porta. La página WCS de callback ya limpia la sesión de WCS durante el login. |

## 2. Principios de diseño

1. **La librería no sabe en qué tecnología corre el consumidor.** Expone funciones; no registra interceptores ni guarda estado de pantalla.
2. **El consumidor no sabe cómo funciona la sesión por dentro.** No conoce nombres de cookies, cabeceras, endpoints ni tokens. Si mañana cambia una cabecera o desaparece el token de Salesforce, se cambia en la librería sin tocar a nadie.
3. **La librería solo resuelve login.** Los reintentos por fallo de servicio (408, 503, 504), On Business, token anónimo, perfil del cliente y navegación quedan fuera. Del reintento tras 401 o 403, la librería aporta la renovación de la sesión.
4. **Una sola fuente de verdad.** El estado de sesión se lee de las cookies `IBERIACOM_SSO_*`. La librería no escribe claves heredadas (`userLogged`, `loggedToken`, `$rootScope.isLogged`, `customerData`); si alguien las necesita, las mantiene el consumidor a partir de la API.

## 3. Propuesta de API pública

### 3.1 Núcleo

Todas las funciones son asíncronas, aunque algunas hoy solo lean cookies, para que la firma no cambie si mañana necesitan llamar a un servicio.

| Función | Qué devuelve o hace | Sustituye en Commons |
|---|---|---|
| `isUserLogged()` | `true` si hay una sesión KC válida. | `IbCUserUtilsService.isUserLogged` / `isUserLoggedNotONB`, `CommonsCheckLoginWCSService.checkKeyCloakToken().isLogged`, la comprobación por `getSFRefreshToken()` del user store |
| `getSessionInfo()` | Identidad sacada del JWT: tier, frequent flyer, caducidad. No llama a servicios. El número de socio se lee de `preferred_username` y el tier del rol `ROLE_IBCARD_*` (ver 3.7). | `IbCTokenUtilsService.getTierLevelFromToken` / `getFrequentFlyerFromToken`, los helpers deprecados de `CommonsUtilService`. `getUserTypeFromToken`, `isIbPlus` e `isIbZero` dejan de tener sentido sin IB Zero |
| `sessionNeedsRefresh()` | `true` si el token de acceso ha caducado o está a punto y la sesión aún se puede renovar. | `IbCAuthService.needsTokenRefresh` (rama KC), `CommonsCheckLoginWCSService.isTokenExpired` |
| `refreshSession()` | Renueva la sesión con el refresco de KC y reescribe las cookies, incluido el token de Salesforce que KC devuelve en cada refresco. Si varias llamadas piden refresco a la vez, comparten un único refresco. | `IbCAuthService.refreshLoggedToken` / `getAccessIbisToken`, el control de refrescos en paralelo de `IbCAuthInterceptorService` |
| `refreshSessionIfNeeded()` | `sessionNeedsRefresh()` + `refreshSession()` en una llamada. Es lo que el consumidor invoca antes de cada petición. | `getTokenBefore` de `IbCAuthInterceptorService` |
| `logout(options?)` | Borra las cookies de sesión, avisa a las demás pestañas y cierra la sesión en KC. Según decida arquitectura (3.6), con un `POST` que devuelve una promesa o navegando a KC y volviendo a la URL indicada. | `IbCAuthService.revokeNecessaryToken` (rama KC), `IbCTokenUtilsService.deleteLoggedTokens`, la parte de cookies de `IbCUserUtilsService.logout`, `IbCUserStoreCommunicationService.emitLogOut` |
| `getSessionHeaders(options?)` | Las cabeceras de sesión que hay que añadir a una petición a backend: `Authorization: Bearer <token de KC>`. Objeto vacío si no hay sesión. Con `{ salesforce: true }` se añade también la cabecera `X-Salesforce-Token` con el token de Salesforce. | El `Authorization` de sesión de `IbCTokenUtilsService.getAuthToken`, el `X-Salesforce-Token` de `IbCBaseSFService` y de las lecturas directas de la cookie |
| `getLoginURL(options?)` | `/integration/ibclub/login/?step=initLogin` sobre el origen actual, más la URL de retorno (WCS la acepta) y, desde el componente, el tipo de iframe (formato por definir, pregunta abierta 6). WCS prepara PKCE y redirige a KC; mercado e idioma los saca de una cookie. La navegación la hace el consumidor. | `RedirectionService.redirectToLoginPage`, que hoy salta WCS: escribe `ib-identity-stateReferral` en `sessionStorage` y va directo a Salesforce |
| `getRegisterURL(options?)` | `/integration/ibclub/login/?step=initRegister` sobre el origen actual. | El enlace `LOGIN_MODULE_REGISTER_LINK` que resuelve IBMenus |

Como las páginas de login y registro están en el mismo origen que la aplicación (`int.`, `pre.`, `www.iberia.com`), la librería no necesita saber en qué entorno está para construir estas URLs.

Refresco (`refreshSession`). `POST` desde el navegador al endpoint de token de KC, sin secreto ni cabecera `Authorization`:

```http
POST {kc}/realms/commercial_platform/protocol/openid-connect/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token&client_id=iberia_web_standard_flow&refresh_token=<refresh actual>
```

| Campo de la respuesta | Qué hace la librería |
|---|---|
| `access_token`, `expires_in` | Reescribe la cookie del token de acceso. `expires_in` alimenta `sessionNeedsRefresh` y `expiresAt`. |
| `refresh_token`, `refresh_expires_in` | Reescribe la cookie del refresco. KC devuelve uno nuevo en cada llamada, así que hay que guardarlo siempre. |
| `x-salesforce-token` | Reescribe la cookie del token de Salesforce. |
| `id_token` | Llega nuevo en cada refresco. Solo hace falta guardarlo si el logout es por navegación (3.6, pregunta abierta 2). |
| `session_state`, `scope`, `token_type`, `not-before-policy` | No se usan. |

La llamada es entre orígenes distintos (la aplicación y KC), así que el cliente de KC tiene que aceptar los orígenes de las aplicaciones. En el entorno de ejemplo acepta cualquiera (`allowed-origins: ["*"]`); en INT, PRE y PRO conviene limitarlo a los dominios de iberia.com.

Esquema del tipo de sesión:

```ts
type SessionInfo =
  | { logged: false }
  | {
      logged: true;
      frequentFlyer: string;
      tierLevel: IbCardRole | null; // pendiente de que backend incluya ROLE_IBCARD_* en el token
      expiresAt: Date;
    };
```

`tierLevel` depende de que backend añada el rol de tarjeta al token nuevo (3.7 y pregunta abierta 4). Hasta que lo confirme, el campo puede llegar a `null` aunque haya sesión.

No incluye tipo de usuario: sin IB Zero, toda sesión de la librería es de Iberia Club, y On Business lo resuelve Commons. Si en el futuro aparece otro tipo de usuario, se añade el campo sin romper a nadie.

### 3.2 Funciones que propongo añadir

Sin estas dos piezas el resto de la API no se sostiene:

| Función | Qué recibe | Qué devuelve | Cuándo se usa | Por qué hace falta | Sustituye en Commons |
|---|---|---|---|---|---|
| `configure(config)` o `createLoginClient(config)` | Un objeto con la URL base de KC (`kcUrl`). Es opcional: si no se pasa, la librería la lee de `window.env.auth`. | `configure`: nada; deja la configuración guardada para el resto de funciones. `createLoginClient`: un objeto con todas las funciones de la API ya configuradas. Elegir una de las dos es parte del diseño pendiente. | Una vez, al arrancar la aplicación y antes de cualquier otra llamada. Solo hace falta si la URL de KC no está en `window.env.auth`. | El refresco y el logout van directos a KC y su URL cambia por entorno. Login y registro no la necesitan (mismo origen, mercado e idioma por cookie). | `getSalesforceUrl`, `getSFClientId` y los endpoints de KC de las constantes de auth |
| `onSessionChange(callback)` | Una función (`callback`) que la librería llama con el nuevo estado de sesión (`SessionInfo`). | Una función sin argumentos que cancela la suscripción. Solo sirve para dejar de recibir avisos (por ejemplo, al destruir un componente); no cambia la sesión. | La aplicación se suscribe al arrancar o al montar el componente que muestra el usuario. La librería llama al callback al iniciar o cerrar sesión, en esta pestaña o en otra, y al cerrar la sesión en local por un fallo de refresco (3.3). Un refresco correcto no avisa, porque el usuario es el mismo. | Sin esto, la aplicación tendría que preguntar periódicamente si ha cambiado la sesión. | `IDENTITY_LOGIN_SUCCESS`, los listeners de `BroadcastChannel` del user store y la cadena `afterLogin` / `loginContinueEvent` (sección 5) |

Esquema de las dos funciones:

```ts
function configure(config?: { kcUrl?: string }): void;

function onSessionChange(callback: (session: SessionInfo) => void): () => void;

// Uso
const unsubscribe = onSessionChange((session) => {
  if (session.logged) { /* pintar el usuario */ } else { /* volver a anónimo */ }
});
unsubscribe(); // deja de recibir avisos
```

**De dónde sale la URL de KC.** Hoy no está en el código de Commons. Cada aplicación la recibe en `window.env.auth` desde sus ficheros `config/environments/env-*.js` (por ejemplo `https://pre-ibisauth.iberia.com/api`; en AWS se inyecta al desplegar, `${AWS_ENV_IBIS_SERVICES_AUTH}`), y Commons le añade la ruta del realm. Por eso no puede ser una constante de la librería: tendría que deducir el entorno por el host, como `getSalesforceUrl`, lo que no funciona con los despliegues de AWS y obliga a publicar versión por cada entorno nuevo. Reparto propuesto:

| Dato | Dónde vive |
|---|---|
| URL base de KC | `window.env.auth` de cada aplicación, por defecto; `configure` permite sobrescribirla |
| Ruta del realm (`/auth/realms/commercial_platform/protocol/openid-connect/…`) | Constante interna de la librería |
| `client_id` (`iberia_web_standard_flow`) | Constante interna, si backend confirma que es el mismo en INT, PRE y PRO |

Así ninguna aplicación tiene que cambiar su configuración.

### 3.3 Decisiones de diseño

- **`getSessionHeaders` en lugar de `addSessionHeaders`.** Añadir cabeceras exige conocer el objeto petición, que es distinto en `HttpClient`, `$http`, `fetch` o `axios`. Devolver un objeto de cabeceras sirve a todos; cada consumidor las aplica con su tecnología.
- **Consumidores que no son peticiones HTTP propias.** Los componentes de pago de BKI, MMB y CKI leen hoy el token de sesión de `sessionStorage` y la cookie de Salesforce para pasárselos al componente de pago (`auth.token` y `auth.additionalTokens`). `getSessionHeaders({ salesforce: true })` cubre también este caso, y es el ejemplo más claro de por qué el consumidor no debe conocer nombres de cookies ni cabeceras.
- **`X-Salesforce-Token` en los mismos casos que hoy.** Se mantiene el comportamiento de Commons: casi todos los servicios que consultan Salesforce la necesitan, pero no se incluye en todas las peticiones, porque Akamai o Zuul podrían rechazar una cabecera que el servicio no espera. El consumidor la pide con `{ salesforce: true }` justo en los puntos donde hoy usa los proxies "Salesforce" o la pasa al componente de pago (sección 9). Expresa una necesidad ("este servicio necesita la identidad de Salesforce"), no un nombre de cabecera. Si en el futuro se decide retirarla, la opción pasa a no hacer nada y los consumidores no tienen que cambiar antes.
- **Reintento tras 401 o 403.** Es el único reintento de login. Hoy lo hacen los dos interceptores de Commons:
  - **Angular** (`IbCAuthInterceptorService`): renueva la sesión (con un reintento del refresco) y repite la petición con los tokens nuevos. Si el refresco falla, cierra la sesión; si la petición es de zona restringida o de flujo bloqueante, manda a login, y si no, la repite como anónimo.
  - **`$http`** (`IbHttpInterceptor`): repite refresco y petición hasta tres veces; después pasa a anónimo y, en páginas de Iberia Plus, manda a login.

  Con la librería, `refreshSession()` cubre el refresco y el control de refrescos en paralelo. Repetir la petición y elegir entre login y anónimo es del interceptor del consumidor (esquema en 3.5), porque depende de su cliente HTTP y de qué pantallas exigen sesión.
- **Errores de `refreshSession`: comportamiento actual.** Tras el reintento único de hoy, cualquier fallo se trata como sesión perdida: la librería cierra la sesión en local (borra cookies y avisa a las pestañas, sustituyendo al paso a soft user) y rechaza la promesa. No llama a `logout()`: navegar a KC sacaría al usuario de la página en mitad de una petición, y la sesión de KC ya está caducada. No se distingue entre sesión caducada y fallo de red. Cuando backend devuelva errores tipados se podrá separar, sin cambiar la firma.
- **Token anónimo.** `getSessionHeaders()` devuelve un objeto vacío sin sesión; el consumidor añade el token anónimo que gestiona Commons.
- **On Business: cambios en Commons.** El consumidor decide antes de llamar a la librería: si el usuario es ONB, usa la rama de Commons; si no, usa la librería. Hoy esa decisión está repartida dentro de funciones que mezclan ambos casos (`getAuthToken`, `needsTokenRefresh`, `refreshNecessaryToken`, `checkCustomerStatus`, `generateSSOInfo`), así que Commons tendrá que separarlas al integrar la librería. Es trabajo de Commons, pero condiciona su calendario.

### 3.4 Lo que no expone la librería

| Responsabilidad | Quién la implementa | Por qué no está en la librería |
|---|---|---|
| Interceptor HTTP (Angular `HttpInterceptor`, `$http`, `fetch`…) | Cada consumidor, sobre `refreshSessionIfNeeded`, `getSessionHeaders`, `refreshSession` y `logout`. En Angular, previsiblemente Commons, que ya ofrece hoy el interceptor a BKI, MMB y CKI. | Cada tecnología intercepta de forma distinta (`HttpInterceptor`, `$httpProvider`, envoltorios de `fetch`) y algunas no tienen interceptores. Meterlo obligaría a la librería a depender de un framework. Además el interceptor mezcla decisiones que no son de login: qué peticiones se saltan, cuándo se reintenta como anónimo, qué error se muestra. |
| Marcado de zonas restringidas (`SERVICE_IN_RESTRICTED_AREA`, `LOGGED_FLOW_BLOCKING`) | El consumidor. | Son `HttpContextToken` de Angular, atados a su cliente HTTP. Y qué pantalla exige sesión es una decisión de cada aplicación, no del login. |
| Navegación a login | El consumidor: `window.location.href = await getLoginURL(...)`. | Cada aplicación navega con su router o con `window.location`, y decide cuándo hacerlo (al entrar en una pantalla, al fallar un servicio). La librería da la URL, que es lo único que depende del login. |
| Estado del usuario en pantalla (store, `$rootScope`, `customerData`) | El consumidor, suscrito a `onSessionChange`. | El estado reactivo depende de la tecnología (RxJS, signals, `$rootScope`, stores de otros frameworks). El que existe hoy además mezcla sesión con perfil y datalayer, y lo leen decenas de puntos fuera del login (sección 6.4). |
| Reintentos por 408, 503, 504 | El consumidor. | No son de login: responden a cómo fallan los servicios de cada aplicación, y cada una tiene su política. |
| Token anónimo | Commons. | Lo necesita cualquier visitante sin identificar, haya login o no. Es acceso a servicios, no identidad del usuario. |
| On Business | Commons. | No es del equipo de login y su lógica está muy acoplada al resto de Commons. |
| Perfil del cliente (nombre, Avios, avatar, tarjetas) | Commons. | Son datos de negocio que se cargan de servicios de miembros. La librería solo da lo que viene en el token. |

### 3.5 Esquema de interceptor sobre la API

Ilustrativo, para la guía de migración. Muestra que el interceptor queda pequeño y sin conocimiento de cookies ni cabeceras:

```ts
// Angular, simplificado
intercept(req, next) {
  if (debeSaltarse(req) || esUsuarioONB()) return next.handle(req);

  const conCabeceras = () =>
    from(login.getSessionHeaders()).pipe(
      map((h) => (Object.keys(h).length ? h : cabeceraAnonima())),
      switchMap((h) => next.handle(req.clone({ setHeaders: h }))),
    );

  return from(login.refreshSessionIfNeeded()).pipe(
    catchError(() => of(null)),
    switchMap(conCabeceras),
    catchError((err) => {
      if (![401, 403].includes(err.status)) return throwError(() => err);
      return from(login.refreshSession()).pipe(
        switchMap(conCabeceras),
        catchError(() => {
          // la librería ya ha cerrado la sesión en local (comportamiento actual)
          if (esZonaRestringida(req)) {
            irALogin();
            return throwError(() => err);
          }
          return conCabeceras(); // se repite como anónimo, como hoy
        }),
      );
    }),
  );
}
```

### 3.6 Logout: decisión pendiente de arquitectura

Hoy (`IbCAuthService.revokeNecessaryToken`) el logout es un `POST` desde JavaScript al endpoint de logout de KC, con `refresh_token`, `client_id` y `client_secret` (decodificado en el navegador desde `globalAuthorizationToken`), más otro `POST` para revocar el token de Salesforce. Los errores se ignoran, `IbCUserUtilsService.logout()` limpia cookies y storage, y la página sigue cargada.

Con el cliente público de PKCE hay dos formas de hacerlo. Backend propone la navegación `GET` por ser el estándar; como cambia mucho cómo funciona hoy el logout en las aplicaciones, se lleva a arquitectura.

| | A. `GET` por navegación (RP-Initiated Logout) | B. `POST` con `refresh_token` |
|---|---|---|
| Llamada | El navegador navega a `/protocol/openid-connect/logout` (`location.href = …`) | `POST` desde JavaScript al mismo endpoint, como hoy |
| Parámetros | `client_id`, `id_token_hint`, `post_logout_redirect_uri`, `state` | `client_id` y `refresh_token`. Sin secreto, al ser cliente público |
| Cómo identifica la sesión | Cookie de sesión de KC e `id_token_hint` | `refresh_token` |
| Sesión de KC en el navegador | Se limpia: KC borra su cookie | Se invalida en servidor; el navegador conserva una cookie de KC ya inútil |
| Respuesta | Redirección a `post_logout_redirect_uri` | `204`, sin redirección |
| Estado en KC | Estándar OIDC, el recomendado | Formato legacy que KC mantiene por compatibilidad y no recomienda para aplicaciones nuevas |
| Qué ve la aplicación | La página se descarga, pasa por KC y vuelve | Una promesa; la página sigue cargada, como hoy |

En los dos casos, cuando KC registra el logout (`EventType.LOGOUT`), un listener de backend revoca también el token de Salesforce. El front deja de revocarlo: `revokeSalesforceToken` no se porta.

#### Qué implica la opción A para los consumidores

1. **`logout()` no devuelve el control.** Lo que hoy hace el consumidor tras el logout (limpiar su store, datalayer, redirigir a la home) tiene que hacerse antes de llamarlo o al volver a la página. Hay que revisar cada punto de BKI, MMB, CKI, IBMenus y Commons que encadena algo al logout.
2. **Hay que guardar el `id_token`.** Sin `id_token_hint`, KC puede mostrar una pantalla de confirmación y no volver solo. Lo recibe WCS al canjear el código y la librería en cada refresco; supone añadir un dato a las cookies actuales (pregunta abierta 2).
3. **Las URLs de vuelta tienen que estar registradas en el cliente de KC.** Volver a la página actual exige aceptar todas las rutas de las aplicaciones; volver a una URL fija (home) es más simple pero cambia la experiencia (pregunta abierta 3).
4. **Hay que generar y comprobar `state`** al volver, para asegurar que el retorno corresponde al logout iniciado.
5. **Antes de navegar, la librería borra las cookies `IBERIACOM_SSO_*` y publica `LOGOUT`.** KC no conoce nuestras cookies, y así el usuario queda desconectado aunque la navegación falle.

#### Qué implica la opción B

Ningún cambio de flujo para los consumidores: `logout()` sigue siendo una promesa y solo desaparece el `client_secret`. El coste es depender de un formato que KC no recomienda y que podría retirar en una versión futura, y dejar en el navegador una cookie de KC sin sesión detrás. Para el usuario no hay diferencia: al volver al login, KC le pide credenciales.

#### Común a las dos

- **El cierre por fallo de refresco no llama a KC.** Es un cierre local (3.3); solo el logout que pide el usuario pasa por KC.
- **La firma de `logout()` depende de esta decisión:** `Promise<void>` en B; en A, una función que navega y no vuelve. Hay que cerrarla antes de publicar la API.

### 3.7 Qué necesita la librería del token

Comparación entre el token de usuario actual de PRE (flujo Salesforce → KC, cliente `iberia_web`) y el token de ejemplo del flujo nuevo (PKCE, cliente `iberia_web_standard_flow`, entorno local):

| Dato | Token actual (PRE) | Token nuevo (ejemplo) | Uso en la librería | ¿Se puede obtener igual? |
|---|---|---|---|---|
| Número de socio | `sub` y `preferred_username` | Solo `preferred_username`; `sub` es el UUID interno de KC | `getSessionInfo().frequentFlyer` | Sí, leyendo `preferred_username`, que está en los dos |
| Tier | Rol `ROLE_IBCARD_CLASICA` en `realm_access.roles` | No aparece | `getSessionInfo().tierLevel` | **No.** Hay que pedirlo a backend |
| Cliente Iberia Club | Rol `ROLE_IBERIA_PLUS` | Rol `ROLE_IBERIA_PLUS` | Comprobación interna | Sí |
| Roles funcionales de servicios (`ROLE_MEMBER`, `ROLE_LOYALTY`, `ROLE_BOOKING_MANAGER`, `ROLE_PMT`, `ROLE_SEATS`… unos 45) | Sí | No; solo `ROLE_USER` y roles por defecto de KC | Ninguno: la librería no los usa | No aplica a la librería, pero si backend autoriza servicios por estos roles, el token nuevo no serviría para llamarlos |
| Caducidad del acceso | `exp`: 20 minutos | `exp`: 5 minutos | `sessionNeedsRefresh`, `expiresAt` | Sí; el valor está pendiente de definir |
| Caducidad del refresco | `exp`: 8 horas | `exp`: 30 minutos | Saber si la sesión aún se puede renovar | Sí; el valor está pendiente de definir |
| Token de Salesforce | Llamada aparte a `lgm-ul …/salesforce-token` | Campo `x-salesforce-token` en la respuesta de `/token` | `getSessionHeaders({ salesforce: true })` | Sí, guardándolo en cada canje y refresco |
| Nombre y email | No | `name`, `given_name`, `family_name`, `email` | Ninguno (el perfil es de Commons) | No hace falta |

Conclusión: la librería puede ofrecer lo mismo que hoy salvo el tier. Para no depender de dónde venga el número de socio, lee `preferred_username` desde el principio, que funciona con el token actual y con el nuevo.

Qué pedir a backend para que el token nuevo sea equivalente al actual:

1. **Incluir el rol de tarjeta `ROLE_IBCARD_*`** (o un claim equivalente con el tier). Sin él, `getSessionInfo()` no puede dar el tier y Commons tendría que sacarlo del servicio de miembros.
2. **Mantener `sub` como número de socio**, o confirmar que ningún servicio lo lee así. Hoy `sub` y `preferred_username` coinciden; en el ejemplo nuevo no. La librería no depende de `sub`, pero `IbCTokenUtilsService.getFrequentFlyerFromToken` sí, y los servicios que identifiquen al cliente por `sub` también.
3. **Incluir los roles funcionales que hoy llevan los tokens de usuario**, si los servicios o la pasarela los comprueban. No es un requisito de la librería, pero sin ellos las llamadas con sesión podrían fallar.

## 4. Paquetes

Nombres orientativos:

| Paquete | Contenido | Dependencias |
|---|---|---|
| `@iberia/login-tool` | Núcleo: API de la sección 3. | Ninguna de framework |
| `@iberia/login-tool/components` | Componente de login como Web Component. | `@iberia/login-tool` |

No habrá paquete específico de Angular por ahora. Si en la práctica hiciera falta (por ejemplo, un provider para inyectar el cliente), se añadiría como subpaquete sin tocar los otros dos.

### Por qué un Web Component

Un componente Angular solo funciona en Angular; uno de React solo en React. Los puntos donde hoy se monta el login son plantillas AngularJS (IBMenus, pasajeros de BKI, buscadores de MMB y CKI) o un `UpgradeComponent` sobre AngularJS, y la librería no va a dar soporte a AngularJS. Un custom element se usa igual en AngularJS, Angular (con `CUSTOM_ELEMENTS_SCHEMA`), React o Astro, sin adaptadores. Las páginas de WCS montan además su propio iframe de login en jQuery (`ibe_loginIframe.js`); también podrían usar el componente en el futuro.

### Esquema del componente

```html
<ib-login-frame variant="header"></ib-login-frame>
<ib-login-frame variant="embedded" context="BKI"></ib-login-frame>
```

| Elemento | Propuesta |
|---|---|
| Origen del iframe | La página de login de WCS (`getLoginURL()`), en el mismo origen. Mercado e idioma no se pasan: WCS los lee de una cookie. |
| `variant` | `header` (hoy `ibUiLoginIframe`) o `embedded` (hoy `ibUiLoginReusableIframeComponent`). |
| `context` | En el primer desarrollo: `BKI` o `MMB_CKI`, traducidos a `layout=bki` y `layout=mmb`. Payments usa `BKI` en la confirmación del pedido posterior al registro. El `BKI_RG` heredado queda fuera del contrato inicial. |
| Eventos | `ib-login-error` (con el motivo: `parental-control`, `general`…). No hay evento de "procesando": la página de retorno ya muestra su pantalla de carga dentro del iframe. |
| Altura y tamaño | No se negocian. La plantilla de KC se adapta al espacio disponible; el tamaño lo fija el contenedor con CSS. Desaparecen los mensajes de altura y el envío de tamaño de `CommonsUtilService.isMobile()`. |
| Login correcto | Lo notifica el núcleo por `onSessionChange`, no el componente (ver sección 5). |

La plantilla de KC no tiene que enviar nada a la página. Hoy la plantilla de Salesforce avisa de que el usuario ha enviado el formulario (`ibLoginIframe2..5`); el componente no necesita ese aviso.

## 5. Señal de login correcto

### Cómo funciona hoy (código de WCS)

La URL de retorno del login es `/integration/ibplus/login/`, servida por WCS en el mismo origen que la aplicación. Cuando el login se hace dentro de un iframe, el iframe acaba cargando esa página:

1. `ib_login_salesforce.js` emite `IDENTITY_LOGIN_ONPAGE` sobre `window.parent`, abre la pantalla gris de carga y llama a `loginIBPlus()` (`dev/js/inte-modules/ibe-modules/independent/ib_login_salesforce.js`).
2. `loginIBPlusService()` canjea el código por el token de Salesforce, borra las cookies previas, limpia la sesión de WCS (`pagename=IB_SE/CacheControl0s/Integration/logOut`), escribe las cookies de Salesforce y obtiene el token de KC (`general/ibe_login.js:937-1032`).
3. `loginSuccess` carga los datos de miembro, escribe `IBERIACOM_SSO_SESION`, resuelve redirecciones (partners, redes sociales, control parental) y llama a `generateLoginEvent(true)` (`general/ibe_login.js:1481-1807`).
4. `generateLoginEvent` hace dos cosas a la vez: publica `IBPLUS_LOGIN` o `IBZERO_LOGIN` en el `BroadcastChannel` `ib-idt-channel`, con los datos de miembro, y emite `IDENTITY_LOGIN_SUCCESS` o `IDENTITY_LOGIN_FAILURE` sobre `window.parent` (`manage/ibe_logged-service.js:29-62`).
5. Si la página no está dentro de un iframe (`window.top === window.self`), redirige a la URL de retorno guardada en `ib-identity-stateReferral`, o a `returnURL` de `localStorage` en el caso de redes sociales.

El iframe del buscador de MMB y CKI (`ibUiLoginReusableIframeComponent`) no escucha `IDENTITY_LOGIN_SUCCESS`: solo escucha `IDENTITY_LOGIN_FAILURE` y los mensajes de altura. El éxito lo recoge el iframe de cabecera de IBMenus, que llama a `checkCustomerStatus()` y a `afterLogin`, y la cabecera emite `loginContinueEvent`, que es lo que hace continuar al buscador (`ib-MmB-search-component.ts:64`, `ib-check-in-search-controller.js:50`).

### Propuesta

No pide nada nuevo a WCS: reutiliza lo que ya emite.

1. **Login correcto y logout: `BroadcastChannel`.** El núcleo escucha en `ib-idt-channel` el mensaje de login (`IBPLUS_LOGIN`), que publica la página de retorno, y el de `LOGOUT`, que publican las pantallas de WCS desde las que se cierra sesión. Ignora su contenido, relee las cookies y avisa a los suscriptores de `onSessionChange`. Llega a la página que aloja el iframe y al resto de pestañas, así que basta este canal. `logout()` de la librería publica el mismo `LOGOUT` antes de navegar a KC.
2. **Error del iframe: el evento actual.** El componente escucha `IDENTITY_LOGIN_FAILURE` (para el error y el motivo, por ejemplo `parental-control`), que WCS emite sobre `window.parent`. No escucha `IDENTITY_LOGIN_ONPAGE`, igual que Commons hoy.
3. **Login a página completa y redes sociales: sin señal.** WCS redirige a la URL de retorno y la aplicación consulta la sesión al arrancar. Si una aplicación quiere seguir usando `/loading`, es decisión suya; deja de ser parte del contrato de login.
4. **`getLoginURL` apunta a la página de login de WCS** (`/integration/ibclub/login/?step=initLogin`), en vez de ir directo al proveedor de identidad.
5. **Red de seguridad:** el núcleo relee las cookies cuando la pestaña recupera el foco, para navegadores sin `BroadcastChannel` o mensajes perdidos.

Resultado: funciona igual con un iframe, con dos o entre pestañas; desaparecen `afterLogin`, `loginContinueEvent`, la dependencia de la cabecera y el doble aviso.

#### Avisos que mantiene WCS

WCS los mantiene con el login de KC:

- **Página de retorno nueva: `IBPLUS_LOGIN` e `IDENTITY_LOGIN_FAILURE`.** Todavía no está implementada. Sin `IBPLUS_LOGIN`, la página que aloja el iframe no sabría que el usuario ha entrado; sin `IDENTITY_LOGIN_FAILURE`, el componente no podría mostrar el error con su motivo. Los datos de miembro que lleva hoy `IBPLUS_LOGIN` los usa Commons, no la librería.
- **Pantallas de WCS que cierran sesión: `LOGOUT`, igual que hoy.** Son la cabecera de WCS, el buscador, facturas, donaciones y el logout de On Business. Hay pantallas con la cabecera de WCS que contienen una aplicación Angular con Commons; con este aviso, la aplicación se entera del cierre sin recargar.

#### Mejora opcional: saber de qué iframe viene el evento

Los eventos de ventana no dicen de qué iframe vienen. Si hay dos en la página (cabecera y buscador), un error lo reciben los dos componentes y los dos se recargan, como pasa hoy. No impide salir; es una molestia menor. Si se quiere resolver más adelante, WCS puede emitir el evento sobre su propio elemento iframe (`window.frameElement.dispatchEvent(...)`, posible porque es el mismo origen) o enviarlo con `postMessage`, y el componente reacciona solo a su iframe. No se pide para la salida.

## 6. Inventario de Commons

Leyenda de la columna "Destino":

| Etiqueta | Significado |
|---|---|
| **API: `fn`** | Lo cubre esa función del núcleo. |
| **Interno** | Lo necesita la librería por dentro, pero no se expone. |
| **Componente** | Lo cubre el Web Component. |
| **Consumidor** | Lo implementa cada consumidor con su tecnología usando la API. |
| **Commons** | Fuera del login; se queda en Commons. |
| **No portar** | Desaparece. En Commons no se toca. |

### 6.1 Iframe y redirección

| Pieza | Fichero | Qué hace hoy | Destino |
|---|---|---|---|
| `ibUiLoginIframe` (AngularJS) | `ui-components/ib-ui-login-iframe/` | Iframe de cabecera (`expid_2`). Escucha `IDENTITY_LOGIN_*` y mensajes de altura; tras el éxito llama a `checkCustomerStatus()` y `afterLogin`. | **Componente** (`variant="header"`) |
| `ibUiLoginReusableIframeComponent` (AngularJS) | `ui-components/ib-ui-login-reusable-iframe/` | Iframe en página (`BKI`→3, `MMB_CKI`→4, `BKI_RG`→5). Payments monta `BKI_RG` en la confirmación del pedido cuando `isRegisterSuccesfull`. Altura, aviso de carga, `loginOnRRSS`. | **Componente** (`variant="embedded"`) |
| Aviso de tamaño al iframe | `utils/ib-commons-utils-service.ts:96-121` | En cada `resize` envía `ibLoginSizeDesktop/SM/XS` con destino `'*'`. | **No portar** (la plantilla de KC se adapta) |
| `getSalesforceUrl`, `getSFClientId` | `utils/ib-salesforce-utils.ts` | URL y client id de Salesforce por host. | **No portar**. La URL de KC sale de la configuración de entorno de cada aplicación (`window.env.auth`, sobrescribible con `configure`); la ruta del realm y el `client_id` son constantes **Internas** (3.2) |
| `RedirectionService.redirectToLoginPage` | `utils/ib-commons-redirection.service.ts:31` | Escribe `ib-identity-stateReferral` en `sessionStorage` y navega directo a Salesforce, sin pasar por la página de entrada de WCS. | **API: `getLoginURL`** (página de login de WCS, `?step=initLogin`) + navegación **Consumidor** |
| Enlace de registro | IBMenus, `LOGIN_MODULE_REGISTER_LINK` | Enlace fijo resuelto por el filtro de enlaces. | **API: `getRegisterURL`** |
| `RedirectionService.externalRedirect`, `newNavigation` | mismo fichero | Navegación genérica. | **Commons** |
| `SecurityOtpService`, modales OTP | `security/`, `ui-components/ib-ui-otp-modal*` | Flujo OTP no aplicado. | **No portar** |

### 6.2 Tokens y sesión

| Pieza | Fichero | Qué hace hoy | Destino |
|---|---|---|---|
| `IbCAuthService` (Angular) | `http-services/auth/ib-commons-auth.service.ts` | Refresco y revocación de KC, SF, ONB y anónimo; marca soft user. | Rama KC: **API: `refreshSession`, `logout`**. Anónimo y ONB: **Commons**. Refresco y revocación de SF, y soft: **No portar** (la revocación de SF la hace backend) |
| `IbCAuthTokenService`, `IbCAuthNewTokenService`, sus proxies (AngularJS) | `http-services/auth/services/`, `proxy/` | Dos copias legacy de la misma lógica. | **Commons** (AngularJS) |
| `IbCTokenUtilsService` | `utils/ib-commons-token-utils.service.ts` | Lectura y escritura de tokens, decodificación de JWT, roles, tier. | Lectura de cookies KC y acceso SF: **Interno**. Identidad: **API: `getSessionInfo`**. Anónimo y ONB: **Commons** |
| `CommonsCheckLoginWCSService` | `ib-login/services/ib-commons-check-login-wcs.ts` | Lee las cookies SSO y decide si hay sesión; redirige si no. | **API: `isUserLogged`, `sessionNeedsRefresh`**. ONB: **Commons** |
| `CommonsLoginUtilsService` | `ib-login/services/ib-commons-login-access-utils-service.ts` | Escribe cookies SSO. | **Interno** (escritura tras refresco) |
| `CommonsLoginConstants` | `constants/ib-commons-login-constants.ts` | Nombres de cookies, errores SSO, roles ONB. | Cookies KC y SF: **Interno**. ONB: **Commons** |
| Constantes de auth | `constants/ib-commons-http-service-constants.ts` | Endpoints de token, `globalAuthorizationToken`, `SALESFORCE_*`. | `tokenServiceURI` y `revokeTokenServiceURI`: **Interno**, sobre la URL de KC de `window.env.auth` o de `configure` (3.2). `tokenOBServiceURI`: **Commons** (ONB). `globalAuthorizationToken` (secreto de cliente) y `SALESFORCE_*`: **No portar** |
| Modelos | `http-services/auth/ib-commons-auth.model.ts`, `models/auth/`, `models/login-models.ts` | Respuestas de token, JWT, tipos de usuario. | **API**: `SessionInfo` y tipos asociados |
| `IbCWcsJsessionCleanService` | `http-services/wcs/` | Logout de WCS sin uso. La página WCS de callback ya hace esa limpieza durante el login. | **No portar** |

### 6.3 Interceptores y proxies

| Pieza | Fichero | Qué hace hoy | Destino |
|---|---|---|---|
| `IbCAuthInterceptorService` | `interceptor/ib-commons-auth-interceptor.service.ts` | Refresca antes, reintenta en 401/403, cierra sesión y redirige, muestra modal de soft user. | **Consumidor**, reimplementado sobre la API (esquema en 3.5). El control de refrescos en paralelo pasa a `refreshSession` |
| `IbCHeadersInterceptorService` | `interceptor/ib-commons-header-interceptor.service.ts` | Añade `Authorization` e idioma, versión, dispositivo. | **Commons**; el `Authorization` de sesión sale de `getSessionHeaders` |
| `IbCRestrictedInterceptorService` y tokens de contexto de auth | `interceptor/`, `proxies/ib-commons-context-tokens.ts` | Marcan zona restringida o flujo bloqueante. | **Consumidor** |
| `SOFT_RELOAD` | `proxies/ib-commons-context-tokens.ts` | Recarga tras paso a soft user. | **No portar** |
| `IbCRetryInterceptorService` | `interceptor/ib-commons-retry-interceptor.service.ts` | Reintentos en 408/503/504. | **Commons** |
| `IbHttpInterceptor` (AngularJS) y `refreshToken` legacy | `interceptor/ib-http-interceptor.ts`, `utils/http-utils-services/` | Cabeceras, errores, reintentos y refresco en `$http`. | **Commons** (AngularJS); puede llamar al núcleo porque no depende de framework |
| `IbCBaseSFService`, `CommonsSFGenericProxy`, `IbCPromiseBaseSFService` | `proxies/` | Añaden `X-Salesforce-Token`. | **Commons**; la cabecera sale de `getSessionHeaders` y los proxies pueden desaparecer |

### 6.4 Estado de usuario

| Pieza | Fichero | Qué hace hoy | Destino |
|---|---|---|---|
| `IbCUserUtilsService` (alias AJS `CommonsUserUtilsService`) | `utils/ib-commons-user-utils.service.ts` | Flags de sesión, rol, soft user, `logout()`. La pieza más usada por los consumidores. | Sesión: **API: `isUserLogged`, `getSessionInfo`**. Logout: **API: `logout`**. Rol IB Plus / IB Zero y soft: **No portar**. El servicio como tal: **Commons** |
| User store completo (`IbCUserStoreService`, `…Repository`, `…Management`, `…HttpManagement`, `…Transformer`, modelos `IberiaWebUser`) | `services/stores/user-store/` | Estado reactivo del usuario y carga del perfil. | **Consumidor** (Commons), suscrito a `onSessionChange`. `logoutUser()` delega en `logout()` |
| `IbCUserStoreCommunicationService` + `IbCBroadcastService` | `…-communication.service.ts`, `utils/ib-commons-broadcast.service.ts` | Sincroniza login y logout entre pestañas. | Aviso de sesión: **API: `onSessionChange`**. Perfil en los mensajes: **Commons** |
| `CommonsGetLoginInfoService.checkCustomerStatus` | `ib-login/services/ib-commons-get-login-info.ts` | Tras el login combina sesión, refresco, perfil, ONB y reglas de negocio (PIN caducado, perfil incompleto, redención). | **Consumidor** (Commons) sobre `isUserLogged` y `getSessionInfo` |
| Estado en `$rootScope`, claves legacy de storage | varios | `isLogged`, `customerData`, `userLogged`, `loggedToken`… | **Commons** |
| Helpers deprecados de `CommonsUtilService` | `utils/ib-commons-utils-service.ts` | Duplican `IbCTokenUtilsService`. | **Commons** |
| Storage genérico | `utils/storage-utils/` | Cookies, sessionStorage, localStorage. | **Commons**; la librería lleva una capa mínima **Interna** de cookies |

Cambio obligado aunque el código se quede en Commons: hoy se decide que hay sesión con `Boolean(getSFRefreshToken())` en el user store (`…-user-store-management.service.ts:98`, `…-user-http-management.service.ts:146`), en `checkSFToken()` (`ib-commons-check-login-wcs.ts:61`) y en `checkTokenNeeded()` (`ib-commons-auth.service.ts:75`). Sin token de refresco de Salesforce todos darían "sin sesión". La sustitución natural es `isUserLogged()`.

Otro cambio que llega a Commons por el token, no por la librería: `getFrequentFlyerFromToken` lee hoy el número de socio de `sub` (`utils/ib-commons-token-utils.service.ts:212`). Hoy funciona porque `sub` y `preferred_username` coinciden; en el token de ejemplo del flujo nuevo, `sub` es el id interno de KC. Lo mismo con el tier, que hoy se saca del rol `ROLE_IBCARD_*` y no aparece en el ejemplo. Detalle y peticiones a backend en 3.7.

Lecturas directas de claves heredadas fuera de los servicios de login, sin tests:

| Clave | Commons | IBMenus | BKI | MMB | CKI |
|---|---|---|---|---|---|
| `'userLogged'` | 14 | 0 | 43 | 28 | 21 |
| `$rootScope.isLogged` | 18 | 0 | 43 | 2 | 0 |
| `'customerData'` | 6 | 4 | 25 | 19 | 12 |
| `'loggedToken'` | 7 | 0 | 1 | 2 | 1 |
| `IBERIACOM_SSO*` | 31 | 0 | 1 | 6 | 2 |

No todas tienen el mismo destino. Depende de qué significa cada clave y de quién la escribe hoy:

| Clave | Quién la escribe hoy | Qué significa | Destino |
|---|---|---|---|
| `'userLogged'`, `$rootScope.isLogged` | Servicios de login de Commons (`ib-commons-get-login-info.ts`, `ib-commons-login-access-utils-service.ts`, `ib-commons-check-login-wcs.ts`, `ib-commons-user-utils.service.ts`) | Hay usuario identificado, **incluido On Business**: `isLogged` puede valer `'ONB'` | **Commons.** La librería no conoce On Business, así que no puede calcularlas. Commons las sigue escribiendo a partir de `isUserLogged()` y su propio estado ONB, suscrito a `onSessionChange`. Las aplicaciones siguen leyéndolas sin cambios; si en el futuro se migran esas lecturas, sería a una función de Commons, no de la librería. |
| `'customerData'` | Servicios de perfil de Commons (`ib-customer-data-service.ts`, `ib-commercial-selling-data-service.ts`, `ib-commons-get-login-info.ts`) | Perfil del cliente, no sesión | **Commons.** No depende de la librería. |
| `'loggedToken'` | Servicios de token de Commons (`ib-auth-token-service.ts`, `ib-auth-new-token-service.ts`, `ib-commons-login-access-utils-service.ts`) | Copia en `localStorage` del token de acceso, que ya está en las cookies | **Consumidor sobre la API.** Las pocas lecturas de las aplicaciones (BKI 1, MMB 2, CKI 1) pasan a `getSessionHeaders()`. Commons puede seguir escribiendo la clave durante la transición y retirarla después. |
| `IBERIACOM_SSO*` | **La librería** (son sus cookies de sesión) | Sesión de KC | **API.** Las lecturas directas de las aplicaciones (BKI 1, MMB 6, CKI 2) pasan a `isUserLogged()` o `getSessionHeaders()` (sección 8), para que ninguna aplicación dependa del nombre de las cookies. Las 31 de Commons se resuelven al integrar la librería (6.2). |

En resumen, la librería no escribe `userLogged`, `isLogged`, `customerData` ni `loggedToken`. Las aplicaciones usan la librería para saber si hay sesión de Iberia Club y para obtener los tokens, y Commons para lo que mezcla On Business o el perfil del cliente.

#### Impacto de la desaparición de IB Zero en Commons

No lo porta la librería, pero deja código muerto en Commons que conviene listar para su equipo: la rama `IB_ZERO` del user store y su transformador, `isIbZero` / `setIbZero`, los servicios `pzmm-mbm` de datos personales y de contacto de IB Zero, el pipe `userSuffix` (sufijo `_IB_ZERO`), `upgradeZeroModalComponent`, la comprobación de tarjetas de `IbCPermanentUserService` y el mensaje `IBZERO_LOGIN` del canal. También los roles `IB_ZERO`, `IB_ZERO_SOFT` e `IB_ZERO_FULL` de `*ifRole`.

### 6.5 Soft login

Todo **No portar**. Donde hoy se pasa a soft user, la librería cierra la sesión.

| Pieza | Fichero |
|---|---|
| `IbCPermanentUserService` | `utils/ib-commons-permanent-user-service.ts` |
| `setSoftUser`, `isSoftUser`, `removeSoftUser` | `utils/ib-commons-user-utils.service.ts` |
| `softUserChange`, `scope=soft_user`, introspect de SF | `http-services/auth/ib-commons-auth.service.ts` |
| `showSoftUserChangeInfo`, `SOFT_RELOAD` | `interceptor/ib-commons-auth-interceptor.service.ts` |
| `updateToPermanentUser`, `listenPermanentChange` | `services/stores/user-store/` |
| `IbCChangeStatusUserModalComponent`, `ibChangeStatusUserModalComponent` | `ib-modal/components/` |
| Roles `SOFT_LOGGED`, `FULL_LOGGED`, `IB_PLUS_SOFT`, `IB_ZERO_SOFT`, `*_FULL` | `directives/ib-commons-if-role.directive.ts` |
| Sufijo `1` en `expid` del iframe reutilizable | `ui-components/ib-ui-login-reusable-iframe/` |

### 6.6 UI ligada al usuario

Todo **Commons**: `*ifRole` (muestra u oculta bloques según rol o tier; depende del store y ninguna plantilla de BKI, MMB o IBMenus la usa), pipe `userSuffix`, modales de caducidad y keep-alive, `upgradeZeroModalComponent`, servicios de miembros, avatar, tarjetas y On Business.

## 7. Dependencias en IBMenus

MMB y CKI usan la cabecera de IBMenus (`ib-header-main-page`, `ib-main-header`, `ib-new-main-header`); BKI tiene cabecera propia.

- Dos plantillas AngularJS montan `<ib-ui-login-iframe>`: barra gris (`ib-grey-bar-view.html:25`) y cabecera principal (`ib-header-main-page-component.html:67`). Pasan a montar `<ib-login-frame variant="header">`.
- `GreyBarController.afterLogin` y `ibHeaderMainPageController` (`loginContinueEvent`, `updateLoginModelEvent`) encadenan el aviso de login a la página. Con `onSessionChange` esa cadena sobra.
- `isSoftUser()` se consulta en cinco ficheros; desaparece.
- `IbUserInfoHeaderComponent` lee el usuario del store de Commons; no cambia.
- El enlace de registro pasa a `getRegisterURL`.

## 8. Uso en las aplicaciones

| Punto | BKI | MMB | CKI |
|---|---|---|---|
| Cabecera | Propia; envuelve `ibUiLoginIframe` con `UpgradeComponent`, en escritorio y móvil | La de IBMenus | La de IBMenus |
| Iframe en página | Pasajeros, `flow="BKI"` | Buscador, `flow="MMB_CKI"` | Buscador, `flow="MMB_CKI"` |
| Aviso de login a la página | `afterLogin` vía `setLogin` de la cabecera | `loginContinueEvent` de IBMenus | `loginContinueEvent` de IBMenus → `CheckinSearchService.initCheckin()` |
| Ruta `/loading` | `checkCustomerStatus(true)` | `checkCustomerStatus(true)` | `checkCustomerStatus(true)` |
| Interceptor Angular | `IbCommonGenericInterceptorProvider` | Copia propia `ib-mmb-auth-interceptor.service.ts` | `IbCommonGenericInterceptorProvider` |
| Interceptor `$http` | `IbHttpInterceptor` | `IbHttpInterceptor` | `CkiIbHttpInterceptor`, subclase de `IbHttpInterceptor` |
| Servicios de Commons extendidos por herencia | No | No | `IbHttpInterceptor` y `CommonsGetLoginInfoService` |
| Lectura directa de cookies SSO | No | `generateSSOInfo(true)` en buscador y lista de viajes | `generateSSOInfo(true)` en buscador; cookie de Salesforce en documentos de viaje y pago |
| Tokens legacy | `IbCAuthTokenService.getAnonymousToken` | `refreshUserLoggedToken`, `getAnonymousToken` | `refreshUserLoggedToken`, `getAnonymousToken` en ancillaries |
| Soft login | Pasajeros, pagos, ancillaries | Dashboard, cambios voluntarios, ancillaries | Pasajeros, IB Plus, ancillaries, flujo (`softUserAfterLogin`) |
| `X-Salesforce-Token` | Proxies propios sobre `IbCBaseSFService` | Proxy propio sobre `IbCBaseSFService` | Proxy propio sobre `IbCBaseSFService` y lectura directa de la cookie |

#### Particularidades de Check-in

- **Hereda de clases de Commons.** `CkiIbHttpInterceptor` (`src/app/shared/services/ib-check-in-http-interceptor.ts`) extiende `IbHttpInterceptor`, y `CkiCommonsGetLoginInfoService` (`src/app/shared/services/ib-check-in-get-login-info.ts`) extiende `CommonsGetLoginInfoService`. Ambas sustituyen el modal de paso a soft user para no mostrarlo en el buscador (`/ibcose`, `/ibcose2`); el interceptor además ignora los errores `PAC_PRM_6969` y `PAC_PRM_6970`. Al desaparecer el soft login, el motivo principal de las dos subclases desaparece. Mientras existan, cualquier cambio de constructor o de comportamiento de esas clases en Commons afecta a CKI.
- **Lee la cookie de Salesforce por su nombre** (`IBERIACOM_SSO_ACCESS_SALESFORCE`) en el servicio de documentos de viaje y en el componente de pago, y en el primero envía la cabecera en minúsculas (`x-salesforce-token`). Son puntos que `getSessionHeaders()` sustituye.
- **Comparte cabecera y `flow` del iframe con MMB**, así que le aplica la misma dependencia del iframe de cabecera (sección 5): el buscador continúa con `loginContinueEvent`, que emite la cabecera de IBMenus.

Impacto por consumidor con el nuevo enfoque:

- **Commons**: reimplementa su interceptor Angular y su user store sobre la API; separa la rama ONB de las funciones que hoy la mezclan con el login normal; retira las ramas de IB Zero; mantiene ONB, anónimo, perfil y AngularJS. Tiene que adaptar `IbHttpInterceptor` antes de la salida o las llamadas `$http` intentarán refrescar con un token de Salesforce que ya no existe. Ese cambio llega también a CKI a través de su subclase.
- **BKI**: monta el Web Component en cabecera y pasajeros; retira soft login y `UpgradeComponent`.
- **MMB**: igual que BKI, y además sustituye su interceptor propio por el de Commons o lo reescribe sobre la API; las lecturas de `generateSSOInfo` pasan a `isUserLogged`.
- **CKI**: monta el Web Component en el buscador (la cabecera le llega con IBMenus); retira soft login, `softUserAfterLogin` y las dos subclases o las reduce a lo que no es soft login; sustituye `generateSSOInfo` por `isUserLogged` y las lecturas de la cookie de Salesforce por `getSessionHeaders`.

## 9. Cabecera `X-Salesforce-Token`: quién la envía hoy

Casi todos los servicios que consultan Salesforce necesitan la cabecera: datos y contacto del socio, preferencias de viaje, descuentos, permisos de marketing, avatar, documentos de viaje, cambio de vuelo o pagos. No se añade a todas las peticiones, consulten o no Salesforce, porque Akamai o Zuul podrían no dejar pasar las que no la esperan.

La librería la mantiene exactamente en los puntos de front que la envían hoy, vía `getSessionHeaders({ salesforce: true })`, y todos dejan de nombrarla. La lista sirve también de punto de partida si más adelante se valora eliminarla.

Desde Commons (`IbCBaseSFService` / `IbCPromiseBaseSFService`):

| Servicio | Endpoint |
|---|---|
| `IbCMembersDataPlusService` | `/prlm-mbm/rs/v2/members/{id}` |
| `IbCPersonalDataZeroService` | `/pzmm-mbm/rs/v1/members/personal_data` |
| `IbCContactDetailsZeroService` | `/pzmm-mbm/rs/v1/members/contact_details` |
| `IbAvatarService` | `/cust-cust/rs/v1/avatar` |
| `IbCNewPaymentAvailiabilityService` | `/pmt-ppm/rs/ppm/v7/config/new-payment-available/…` |

Además, al reintentar tras 401 o 403, el interceptor Angular la reenvía si la petición original la llevaba. El interceptor `$http` la añade siempre al reintentar, la llevara o no la petición original; al reimplementarlo sobre la API conviene seguir el criterio del interceptor Angular.

Desde BKI (`BookingSalesforceRxProxy`, `BookingPromiseSalesforceProxy`): documentos de viaje (`…/v1/travel-documents`), preferencias de viaje (`/cust-cust/rs/v1/travel_preferences`), datos de contacto del socio (`/prlm-mbm/rs/v2/members/contact_details`), descuentos (`/cust-cust/rs/v1/discounts`), permisos de marketing (`/cust-cust/rs/v3/customer/marketing-permission`), creación de orden, disponibilidad, tarifas, itinerario (`sse-avm` y `booking-manager`), registro y el componente de pago.

Desde MMB (`MmBSalesforceRxProxy`): documentos de viaje, datos de contacto del socio, cambio de vuelo (`ib-mmb-change-flight-order-service.ts`) y el componente de pago.

Desde CKI: `CheckinSalesforceRxProxy` sobre `IbCBaseSFService`, el servicio de documentos de viaje (`ib-travel-info-service.ts`, lee la cookie y envía `x-salesforce-token`) y el componente de pago.

En las tres aplicaciones, el componente de pago recibe el token de sesión y el de Salesforce como `additionalTokens`, así que una futura retirada también afectaría al servicio de pagos.

## 10. Preguntas para arquitectura, backend y WCS

### Resueltas

| Tema | Respuesta | Dónde se aplica |
|---|---|---|
| Logout: credenciales | Solo `client_id` (cliente público con PKCE). El token de Salesforce lo revoca backend al registrar KC el logout. | 1, 3.6 |
| Refresco de KC | El token de KC caduca antes que el de Salesforce, y cada refresco de KC pide un token de Salesforce nuevo. | 1, 3.1 |
| Token de acceso de Salesforce | Dura 2 horas, igual que hoy. Lo gestiona KC; nadie más se hace cargo de él. | 1 |
| URLs de login y registro | `/integration/ibclub/login/?step=initLogin` y `?step=initRegister` en `int.`, `pre.` y `www.iberia.com`. Gestionan PKCE y leen mercado e idioma de una cookie. | 3.1, 4 |
| Upgrade de IB Zero | Transparente para la librería: lo hace la plantilla de KC y acaba en un login normal en la página de WCS. | 1 |
| Sesiones abiertas el día del cambio | Se desconectan cuando caduquen. No afecta a la librería. | 1 |
| `X-Salesforce-Token` | Se envía en los mismos casos que hoy envía Commons. Casi todos los servicios que consultan Salesforce la necesitan; no se añade a todas las peticiones por Akamai y Zuul. Retirarla se valorará más adelante. | 1, 3.3, 9 |
| URL de retorno en la página de login (WCS) | La acepta. | 3.1 |
| Tipo de iframe en la página de login (WCS) | WCS necesita saberlo. El formato está por definir (abierta 6). | 4 |
| Avisos de la página de retorno (WCS) | Seguirá emitiendo `IBPLUS_LOGIN` e `IDENTITY_LOGIN_FAILURE`. Está pendiente de implementar. | 5 |
| `LOGOUT` en pantallas de WCS | Se mantiene igual en las pantallas que cierran sesión. | 5 |

### Abiertas

1. **Formato del logout (arquitectura).** ¿Navegación `GET` (estándar OIDC, recomendado por KC) o `POST` con `refresh_token` (formato legacy, conserva el modelo actual)? La opción `GET` obliga a revisar todo el código que va después del logout en las aplicaciones. Define la firma de `logout()` (3.6). Las preguntas 2 y 3 solo aplican si se elige `GET`.
2. **`id_token` (backend y WCS).** Si el logout es por navegación, hace falta `id_token_hint` para que KC no muestre una pantalla de confirmación. ¿Dónde se guarda el `id_token` que recibe WCS al canjear el código: cookie nueva junto a las `IBERIACOM_SSO_*` u otro sitio?
3. **`post_logout_redirect_uri`.** ¿Qué URLs de vuelta acepta el cliente de KC: cualquier ruta de las aplicaciones o una fija? Solo aplica si el logout es por navegación. El navegador sale a KC y KC lo devuelve a la URL indicada en `post_logout_redirect_uri`. Por seguridad, KC solo devuelve a URLs registradas en el cliente ("Valid post logout redirect URIs"); si no está registrada, muestra un error y el usuario se queda en una página de KC. Hay dos opciones:
   - **Volver a la página donde estaba el usuario.** Es lo más parecido a hoy, pero exige registrar un patrón amplio por entorno (por ejemplo `https://www.iberia.com/*`). Además, si la página exige sesión (gestión de reserva, pago), la aplicación tiene que llevar al usuario al login o a la home al volver.
   - **Volver siempre a una URL fija, como la home.** Es más simple y seguro de configurar, pero el usuario pierde la página en la que estaba.
4. **Contenido del token.** El token nuevo de ejemplo no trae el tier (`ROLE_IBCARD_*`), cambia `sub` por el id interno de KC y no lleva los roles funcionales del token actual. ¿Puede backend añadir el rol de tarjeta, mantener `sub` como número de socio y mantener los roles funcionales? Detalle en 3.7.
5. **Duración de la sesión.** Pendiente de definir: cuánto duran el token de acceso y el de refresco de KC, y por tanto cuánto tiempo sin actividad aguanta la sesión. Referencia actual en PRE: 20 minutos el de acceso y 8 horas el de refresco. No cambia la API, pero sí cuándo `sessionNeedsRefresh()` devuelve `true` y cuándo el usuario queda desconectado. Conviene tenerlo antes de que negocio valide la desaparición del soft login.
6. **Tipo de iframe en la página de login (WCS).** El [contrato de WCS](contrato-wcs-login.md) propone `layout=header`, `layout=bki` y `layout=mmb` para cabecera, BKI y MMB/CKI. Payments usa hoy `flow=BKI_RG` en un iframe tras un registro correcto; en el primer desarrollo migrará ese punto a `context=BKI` y `layout=bki`, sin variante `BKI_RG` propia.

## 11. Cosas a no arrastrar

- `IbCPermanentUserService.isAfterLoginBidsPermanentUser` evalúa la referencia a la función en vez de llamarla (`utils/ib-commons-permanent-user-service.ts:219`).
- En el user store, `isIbPlus() ?? …` nunca usa las alternativas porque `isIbPlus()` devuelve siempre un booleano.
- Los mensajes de tamaño al iframe se envían con destino `'*'`.
- La validación de origen del iframe está duplicada y escrita a mano en los dos componentes.
- El aviso de login llega dos veces a la página que aloja el iframe (canal y evento de ventana).
- El logout decodifica en el navegador el secreto de cliente de KC desde `globalAuthorizationToken` (`http-services/auth/ib-commons-auth.service.ts:426-439`). Con un cliente público no hay secreto que enviar.
