# Librería de login: propuesta de diseño

> **Estado de fase 1:** el [contrato público en revisión](contrato-publico-login.md)
> recoge las decisiones actuales. En particular, `logout` queda bloqueada
> hasta la decisión de arquitectura; el
> [contrato propuesto para WCS](contrato-wcs-login.md) requiere aplicación y
> aceptación por WCS y KC. Las referencias a logout de este documento
> describen el comportamiento deseado, no una implementación aprobada.

## 0. Resumen

Proponemos una librería de login en TypeScript, sin dependencias de framework, que el equipo de login construye y mantiene y que consumen todas las aplicaciones de iberia.com que trabajan con la sesión del cliente. Tiene dos piezas:

- **Núcleo**: funciones para saber si hay sesión, leer los datos del token, renovar la sesión, cerrarla, obtener las cabeceras de sesión de una petición y construir las URLs de login y registro. Incluye además un **contrato de eventos** para que la aplicación se entere cuando cambia la sesión.
- **Web Component** (`<ib-login-frame>`): la ventana de login embebida, igual en Angular, AngularJS o cualquier otra tecnología.

La librería es la única fuente de verdad del login. Por dentro está separada en capas, de forma que solo una conoce a Keycloak (KC) y cambiar de proveedor de identidad no afecte a las aplicaciones.

Este documento parte del análisis previo ([alcance](libreria-login-resumen-alcance.md) e [inventario de IBCommons](inventario-login-ib-commons.md)) y recoge las decisiones de diseño. Lo que aún depende de otros equipos está en la sección 9.

## 1. Contexto

### 1.1 Cómo hemos llegado hasta aquí

Hasta hace unos años no existía un equipo de login. El flujo de autenticación lo implementaba IBCommons, la librería común de las aplicaciones Angular y AngularJS, y algunos equipos fueron añadiendo por su cuenta funciones relacionadas con el login en sus propias aplicaciones: comprobar si hay sesión, leer cookies, renovar tokens, añadir cabeceras, escuchar avisos de login…

Con el tiempo esa lógica se ha ido extendiendo y duplicando. Hoy hay piezas de login en IBCommons, IBMenus, Booking, Manage My Booking, Check-in, Payments y las páginas de WCS, a veces con varias versiones de la misma comprobación. Algunos ejemplos:

- IBCommons decide si hay sesión de tres formas distintas (`IbCUserUtilsService.isUserLogged`, `CommonsCheckLoginWCSService.checkKeyCloakToken` y la presencia del token de refresco de Salesforce en el store).
- Payments tiene su propio `isUserLogged`, que lee la clave `userLogged` de `localStorage`, y en otros puntos usa el de IBCommons.
- Las páginas de pago de Booking, Manage My Booking y Check-in leen cada una por su cuenta el token de sesión y la cookie de Salesforce para pasárselos al componente de pago.

### 1.2 Qué implica

Con este reparto es muy difícil saber con exactitud hasta dónde llega la lógica de login. El análisis previo cubre IBCommons, IBMenus, Booking, Manage My Booking, Check-in, Payments y WCS, pero **no es una lista cerrada**: es probable que haya más aplicaciones con lógica de login propia.

Por eso, con la librería, **cada equipo tendrá que revisar todas sus aplicaciones que hagan llamadas con sesión** (o que lean el estado del usuario, pinten datos del socio o abran el login) para localizar qué partes debe sustituir por la librería. La sección 8 da una guía para hacer esa búsqueda.

### 1.3 Qué cubre la librería y qué no

| Cubre | No cubre (y quién lo hace) |
|---|---|
| Estado de la sesión de Iberia Club y datos del token | Perfil del cliente: nombre, Avios, avatar, tarjetas (IBCommons) |
| Renovación de la sesión, incluidos los refrescos en paralelo | Interceptores HTTP y reintentos (cada aplicación) |
| Cierre de sesión | Token anónimo (IBCommons) |
| Cabeceras de sesión para backend, incluida `X-Salesforce-Token` | On Business (IBCommons) |
| URLs de login y registro | Navegación y zonas restringidas (cada aplicación) |
| Avisos de cambio de sesión (contrato de eventos) | Store de usuario y datalayer (cada aplicación) |
| Ventana de login embebida (Web Component) | |

## 2. Cómo trabajamos en la librería

> **Pendiente de viabilidad.** Este apartado describe cómo nos gustaría trabajar. Todos sus puntos hay que confirmarlos con el **equipo de Luis Martínez Page**, que conoce Backstage y la configuración de CodeArtifact.

### 2.1 Repositorio

El repositorio se crearía con **Backstage**, que da de alta repositorios en el GitHub de Iberia con los workflows correspondientes a su tipo. Queda por confirmar:

- Qué plantilla de Backstage encaja con una librería TypeScript que se publica como paquete npm, y si sus workflows cubren build, tests y publicación.
- Si hace falta adaptar algo de la plantilla para generar los formatos de la sección 3.2.

### 2.2 Publicación y consumo

La librería se publica en el **CodeArtifact del equipo de login** y es **global**: cualquier equipo puede instalarla sin tener los permisos del equipo de login.

| Acción | Quién | Cómo |
|---|---|---|
| Leer o instalar el paquete | Cualquier equipo, en local y en sus pipelines | Permiso de lectura sobre el repositorio de CodeArtifact (forma por confirmar) |
| Publicar versiones | Solo el equipo de login | Workflow de publicación del repositorio |

Queda por confirmar:

- Si es posible dar lectura a todos los equipos sobre nuestro CodeArtifact (o si hay que publicar en uno compartido) y cómo se configura en sus pipelines y en local.
- Si los equipos consumen hoy otras librerías de CodeArtifact de otro equipo, para seguir el mismo patrón.

### 2.3 Gobierno

- **El equipo de login es propietario del repositorio** y tiene el control total: aprueba los cambios y decide cuándo se publica una versión.
- **Otros equipos pueden proponer cambios mediante pull request.** Ningún cambio entra sin revisión del equipo de login.
- **Las publicaciones las lanza el equipo de login** cuando lo considera, sin depender del calendario de otros equipos.

### 2.4 Tests

Proponemos **Vitest**:

- Funciona con TypeScript y ESM sin configuración adicional y comparte configuración con Vite, que proponemos como empaquetador (3.2).
- Con un entorno de navegador simulado (`happy-dom` o `jsdom`) cubre cookies, `BroadcastChannel` y el Web Component.
- Con temporizadores simulados (`vi.useFakeTimers`) se prueban la caducidad y el refresco sin esperas reales.
- Las llamadas a KC se simulan con `vi.fn` sobre `fetch` o con MSW, sin depender de un entorno real.

Casos que deben estar siempre cubiertos: refrescos simultáneos (uno solo contra KC), cierre local tras un refresco fallido, avisos entre pestañas y cabeceras con y sin sesión.

## 3. Tecnología

### 3.1 Lenguaje: TypeScript sin framework

- **Sin dependencias de framework.** La librería se usa igual en Angular, AngularJS (IBCommons, Payments, partes de Booking y Manage My Booking) o aplicaciones futuras con otra tecnología. WCS no la consume: el login ocurre en las plantillas de KC y la librería se comunica con la pantalla gris de WCS (la página de retorno del login) escuchando los avisos que esta ya emite.
- **TypeScript** porque los tipos (`SessionInfo`, opciones de cada función) son parte del contrato con los equipos: el editor les avisa si usan mal la API y los cambios que rompen se detectan al compilar.
- **Todas las funciones son asíncronas, salvo `configure` y `onSessionChange`**, aunque hoy alguna solo lea cookies, para no tener que cambiar la firma si mañana necesitan llamar a un servicio.
- **Sin dependencias en tiempo de ejecución** salvo que una lo justifique claramente (ver 3.3 sobre Keycloak.js). Leer el contenido del JWT no requiere librería: el front no valida la firma (eso lo hace backend), solo decodifica el contenido.

### 3.2 Empaquetador

Todas las aplicaciones identificadas compilan con Angular CLI (IBCommons, IBMenus, Booking, Manage My Booking, Check-in y Payments, incluidas sus partes AngularJS), así que la librería se publica como un paquete npm normal:

| Salida | Para quién |
|---|---|
| Módulos ES (`.js`) | Las aplicaciones, que los importan (`import { isUserLogged } from '@iberia/login-tool'`) y los empaquetan con su propio build |
| Tipos (`.d.ts`) | Autocompletado y comprobación de tipos en el editor y al compilar |

No hace falta generar un fichero para cargar con `<script>` en páginas sin build propio: ningún consumidor lo necesita. Si apareciera uno, se añadiría sin cambiar la API.

Opciones:

| Opción | A favor | En contra |
|---|---|---|
| **Vite en modo librería** | Agrupa y minifica cada entrada (núcleo y componente), incluye el CSS del componente y comparte configuración con Vitest. Muy extendido y documentado | Los `.d.ts` necesitan un plugin (`vite-plugin-dts`) o un paso de `tsc` |
| tsdown (sucesor de tsup) | Configuración mínima para librerías; genera tipos de serie | Más reciente y menos conocido; no comparte configuración con Vitest |
| Rollup | Control total de la salida | Más configuración a mano para el mismo resultado |
| `tsc` solo | Sin herramienta adicional; suficiente para módulos y tipos | Un fichero por módulo, sin agrupar ni minificar; el CSS del componente hay que gestionarlo aparte |
| ng-packagr | Estándar en librerías Angular (lo usan IBCommons e IBMenus) | Pensado para Angular; contradice el objetivo de no depender de framework |

**Recomendación: Vite en modo librería**, con dos entradas (núcleo y componente) y `vite-plugin-dts` para los tipos. Es la opción con menos piezas junto con Vitest.

La versión de JavaScript a la que se compila (`target`) debe funcionar en los navegadores que soporta iberia.com y con el consumidor con el build más antiguo (IBMenus, con Angular 13). Hay que confirmarlo (sección 9).

### 3.3 Keycloak.js

[Keycloak.js](https://www.keycloak.org/securing-apps/javascript-adapter) es el adaptador oficial de KC para navegador. Ofrece `init`, `login`, `logout`, `updateToken` (refresco, con cola para peticiones simultáneas), lectura del token decodificado (`tokenParsed`) y eventos (`onAuthSuccess`, `onAuthLogout`, `onTokenExpired`, `onAuthRefreshError`…). A primera vista cubre buena parte de nuestra API, pero está pensado para una aplicación que gestiona **todo** el flujo de login por sí misma, y nuestro flujo es distinto.

| Necesidad nuestra | Qué hace Keycloak.js | ¿Encaja? |
|---|---|---|
| Login: el usuario se identifica en la plantilla de KC dentro del iframe y la vuelta la gestiona la pantalla gris de WCS. La librería no participa: solo da la URL y escucha el aviso de la pantalla gris | `login()` redirige a KC y `init` espera que sea la propia aplicación quien reciba y canjee el código al volver | **No.** En nuestro flujo la aplicación nunca recibe el código; esa parte de Keycloak.js no se usaría |
| Sesión compartida entre aplicaciones mediante cookies (`IBERIACOM_SSO_*`) | Guarda los tokens en memoria, en la instancia | **No.** Habría que inicializarlo en cada carga con los tokens de las cookies y volver a escribirlas tras cada refresco |
| Refresco que guarda también `x-salesforce-token` | `updateToken` guarda solo el token de acceso, el de refresco y el `id_token`; los campos adicionales de la respuesta se descartan | **No.** Perderíamos el token de Salesforce, así que tendríamos que hacer el refresco nosotros de todas formas |
| Logout: decisión A/B pendiente (navegación o `POST` en segundo plano) | `logout()` siempre navega (por `GET`, o por `POST` de formulario). No hay opción en segundo plano | Solo para la opción A. Y no borra nuestras cookies ni publica `LOGOUT` en `ib-idt-channel` |
| Avisos entre pestañas y señales de WCS (`ib-idt-channel`) | Eventos solo dentro de la instancia, en la pestaña actual | **No.** Los avisos entre pestañas y de WCS los tendríamos que implementar igualmente |
| Refrescos simultáneos sin duplicar | Sí, dentro de una instancia | Parcial: no coordina pestañas ni varias copias de la librería en la misma página (4.2) |
| Comprobación de sesión al arrancar | `check-sso` con iframe silencioso o iframe de estado, sensibles al bloqueo de cookies de terceros | Habría que desactivarlo; nuestra sesión se lee de cookies |

**Recomendación: no usar Keycloak.js.** Encaja en las piezas sencillas (construir la URL de logout, decodificar el token) y no en las difíciles (cookies compartidas, token de Salesforce, avisos entre pestañas, logout en segundo plano). Usarlo nos obligaría a desactivar o rodear la mayor parte de su comportamiento, añadiría una dependencia que hay que mantener al día con las versiones de KC, y aun así tendríamos que escribir nosotros el refresco. Lo que de verdad nos ahorraría son dos llamadas HTTP (refresco y logout) y la decodificación del JWT, que son unas decenas de líneas.

Estas llamadas van en la capa del proveedor (4.3). Si en el futuro el flujo cambiara y fuera la propia aplicación la que recibe y canjea el código, sin la pantalla gris de WCS, habría que revisar esta decisión. En ese caso Keycloak.js, o una librería OIDC genérica, podría implementar esa capa sin tocar el resto.

### 3.4 Web Component

El componente se implementa como **custom element nativo**, sin Lit ni Stencil. Contiene poco más que un iframe y la gestión de errores, así que una librería de componentes añadiría peso sin aportar mucho. Si en el futuro el componente creciera (más pantallas o estado propio), Lit sería la opción natural.

## 4. Arquitectura por capas

### 4.1 Capas

![Capas de la librería](diagramas/capas.svg)

Fuente editable en draw.io: [diagramas/capas.drawio](diagramas/capas.drawio).

| Capa | Responsabilidad | Qué conoce | Qué no conoce |
|---|---|---|---|
| API pública | Exponer las funciones de la sección 5 y validar sus parámetros (5.14) | El núcleo | Keycloak, nombres de cookies, endpoints |
| Núcleo de sesión | Decidir si hay sesión y si caduca, coordinar refrescos, cerrar en local, emitir el contrato de eventos | Las interfaces de las tres capas de abajo | Keycloak, nombres de cookies |
| Proveedor de identidad | Llamar al proveedor (refresco, logout), construir sus URLs y traducir sus tokens a datos de sesión (número de socio, tier, caducidad) | Endpoints, realm, `client_id`, formato de claims y roles de KC | Cookies, pestañas |
| Almacenamiento | Leer, escribir y borrar los tokens | Nombres y atributos de las cookies `IBERIACOM_SSO_*` | Keycloak |
| Sincronización | Publicar y escuchar avisos en `ib-idt-channel` (incluidos los de WCS) y releer al recuperar el foco | Formato de los mensajes del canal | Keycloak |

**Regla de dependencias:** las flechas solo van hacia abajo, y el núcleo depende de interfaces, no de implementaciones. Nada por encima de la capa del proveedor importa nada de Keycloak.

### 4.2 El núcleo

- **Un solo refresco a la vez, también entre pestañas y entre copias de la librería.** Es probable que una misma página cargue varias copias de la librería (por ejemplo, la de la aplicación, la de IBMenus y la de Payments, cada una en su bundle). Si cada copia coordinara solo sus propios refrescos, dos podrían refrescar a la vez con el mismo token de refresco, y como KC devuelve uno nuevo en cada refresco, una de las dos podría fallar y cerrar la sesión. Proponemos coordinar el refresco con la Web Locks API (`navigator.locks.request('ib-login-refresh', …)`), que funciona entre copias y entre pestañas. Quien obtiene el bloqueo relee las cookies primero y no refresca si otro ya lo ha hecho.
- **El estado se lee siempre del almacenamiento**, no de una copia en memoria, para que todas las copias y pestañas vean lo mismo.
- **El cierre local** (por un refresco que falla con `REFRESH_FAILED`, 5.12) borra los tokens, publica `LOGOUT` y emite el evento correspondiente según las reglas del contrato (6.2), sin llamar a KC.

### 4.3 Interfaces entre capas (esquema)

```ts
// Lo que el núcleo necesita del proveedor de identidad
interface IdentityProvider {
  refresh(tokens: StoredTokens): Promise<StoredTokens>;
  logout(tokens: StoredTokens, options: LogoutOptions): Promise<void>;
  toSession(tokens: StoredTokens): SessionInfo; // claims → número de socio, tier, caducidad
  loginURL(options: LoginURLOptions): string;
  registerURL(options: RegisterURLOptions): string;
}

// Lo que el núcleo necesita del almacenamiento
interface TokenStore {
  read(): StoredTokens | null;
  write(tokens: StoredTokens): void;
  clear(): void;
}

// Lo que el núcleo necesita de la sincronización
interface SessionSync {
  publish(message: 'LOGIN' | 'LOGOUT'): void;
  subscribe(listener: () => void): () => void; // "algo ha cambiado: relee"
}

interface StoredTokens {
  accessToken?: string;     // puede faltar aunque haya sesión: su cookie caduca con él
  refreshToken: string;
  idToken?: string;         // solo si el logout es por navegación (9)
  salesforceToken?: string; // mientras backend lo necesite
}
```

`toSession` está en el proveedor a propósito: dónde viene el número de socio (`preferred_username`) o el tier (rol `ROLE_IBCARD_*`) depende del proveedor y de cómo configure el token. El núcleo y las aplicaciones solo ven `SessionInfo`.

### 4.4 Qué pasaría si cambiamos de proveedor

Se escribe un nuevo adaptador que cumple `IdentityProvider` y se cambia en la configuración interna. La API pública, el núcleo, el componente y las aplicaciones no cambian. Si el nuevo proveedor necesitara guardar tokens distintos, solo cambiaría además el adaptador de almacenamiento.

El caso límite es un cambio de flujo, por ejemplo que el login deje de pasar por WCS: `getLoginURL` devolvería otra URL, pero su firma seguiría siendo la misma.

### 4.5 Configuración

| Dato | Dónde vive |
|---|---|
| URL base de KC | `window.env.auth` de cada aplicación, por defecto; `configure` permite sobrescribirla |
| Ruta del realm (`/auth/realms/commercial_platform/protocol/openid-connect/…`) | Constante interna del adaptador de KC |
| `client_id` (`iberia_web_standard_flow`) | Constante interna del adaptador, si backend confirma que es el mismo en INT, PRE y PRO |
| URLs de login y registro | Relativas al origen actual (mismo origen que WCS); no dependen del entorno |
| Nombres de cookies | Constantes internas del adaptador de almacenamiento |

Así ninguna aplicación tiene que cambiar su configuración actual.

### 4.6 Estructura del repositorio (orientativa)

```
src/
  api/          API pública
  core/         núcleo de sesión y contrato de eventos
  providers/
    keycloak/   adaptador de KC
  storage/      adaptador de cookies
  sync/         BroadcastChannel y foco
  config/
  components/   <ib-login-frame>
  utils/        utilidades internas sin dependencias de otras capas
  composition.ts  crea las implementaciones y se las pasa al núcleo
  index.ts      entrada del núcleo
test/
```

`utils/` no es una capa: cualquiera puede importarla y ella no importa de ninguna.

Paquetes publicados (nombres orientativos): `@iberia/login-tool` (núcleo) y `@iberia/login-tool/components` (componente, que se registra al importarlo). No habrá paquete específico de Angular por ahora.

## 5. Funciones de la API

### 5.1 Resumen

| Función | Para qué |
|---|---|
| `isUserLogged()` | Saber si hay sesión |
| `getSessionInfo()` | Datos de la sesión sacados del token |
| `sessionNeedsRefresh()` | Saber si hay que renovar antes de llamar a backend |
| `refreshSession()` | Renovar la sesión |
| `refreshSessionIfNeeded()` | Renovar solo si hace falta |
| `logout(options?)` | Pendiente de decisión de arquitectura; aún no se exporta |
| `getSessionHeaders(options?)` | Cabeceras de sesión para una petición a backend |
| `getLoginURL(options?)` | URL de la página de login |
| `getRegisterURL(options?)` | URL de la página de registro |
| `configure(config?)` | Configuración inicial (sección 6) |
| `onSessionChange(callback)` | Contrato de eventos (sección 6) |

En la columna "Qué sustituye" de cada ficha se dan **ejemplos** de lo que hay hoy en las aplicaciones analizadas. Cada equipo debe buscar los equivalentes en todas sus aplicaciones que hagan llamadas con sesión (sección 8).

### 5.2 `isUserLogged()`

```ts
function isUserLogged(): Promise<boolean>;
```

**Qué hace.** Devuelve `true` si hay una sesión de Iberia Club: hay un token de refresco sin caducar, tenga o no token de acceso. Sin token de refresco no hay sesión, aunque quede un token de acceso vigente. No llama a servicios.

**Qué sustituye (ejemplos).** `IbCUserUtilsService.isUserLogged` / `isUserLoggedNotONB` y `CommonsCheckLoginWCSService.checkKeyCloakToken().isLogged` en IBCommons. La comprobación por `getSFRefreshToken()` del user store. `PmtUtilsService.isUserLogged` en Payments, que lee `userLogged` de `localStorage`.

```ts
// Antes (Payments, AngularJS)
if (PmtUtilsService.isUserLogged()) { … }

// Después
if (await isUserLogged()) { … }
```

### 5.3 `getSessionInfo()`

```ts
function getSessionInfo(): Promise<SessionInfo>;

type SessionInfo =
  | { logged: false }
  | {
      logged: true;
      frequentFlyer: string;          // de preferred_username
      tierLevel: IbCardRole | null;   // de ROLE_IBCARD_*; null hasta que backend lo incluya
      expiresAt: Date;                // caducidad del token de acceso
    };
```

**Qué hace.** Devuelve la identidad que contiene el token de acceso. Ese token puede faltar aunque haya sesión, porque su cookie caduca con él; en ese caso, refresca la sesión antes de responder. Si ese refresco falla, la sesión se cierra en local, se emite el evento de sesión perdida y la función devuelve `{ logged: false }`, sin rechazar (5.12). La única excepción es que haga falta refrescar y la URL de KC no sea válida: entonces rechaza con `INVALID_CONFIG` y la sesión no se cierra. No consulta ningún otro servicio: el perfil (nombre, Avios, tarjetas) sigue siendo de IBCommons.

**Qué sustituye (ejemplos).** `IbCTokenUtilsService.getTierLevelFromToken` / `getFrequentFlyerFromToken` y los helpers deprecados de `CommonsUtilService`. `getUserTypeFromToken`, `isIbPlus` e `isIbZero` desaparecen: sin IB Zero, toda sesión de la librería es de Iberia Club.

```ts
const session = await getSessionInfo();
if (session.logged) {
  datalayer.set({ ffNumber: session.frequentFlyer, tier: session.tierLevel });
}
```

### 5.4 `sessionNeedsRefresh()`

```ts
function sessionNeedsRefresh(): Promise<boolean>;
```

**Qué hace.** `true` si el token de acceso ha caducado o está a punto de caducar y la sesión aún se puede renovar.

**Qué sustituye (ejemplos).** `IbCAuthService.needsTokenRefresh` (rama KC) y `CommonsCheckLoginWCSService.isTokenExpired`.

Normalmente no hace falta llamarla directamente: `refreshSessionIfNeeded()` la incluye.

### 5.5 `refreshSession()`

```ts
function refreshSession(): Promise<void>;
```

**Qué hace.** Renueva la sesión contra KC y guarda los tokens nuevos, incluido el token de Salesforce que KC devuelve en cada refresco. Si se pide varias veces a la vez, en esta pestaña, en otras o desde otras copias de la librería, solo se hace un refresco (4.2). Si no puede renovarla, rechaza con un `LoginError`. Con `REFRESH_FAILED`, antes cierra la sesión en local y emite el evento de sesión perdida; con `NO_SESSION`, solo lo emite si aún no lo había hecho (5.12).

**Qué sustituye (ejemplos).** `IbCAuthService.refreshLoggedToken` / `getAccessIbisToken` y el control de refrescos en paralelo de `IbCAuthInterceptorService`. En Payments, `PmtTokenService.refreshUserLoggedToken` y el guardado propio de `loggedToken` y `refreshToken` en `localStorage`.

Se usa sobre todo para el reintento tras un 401 o 403 (esquema en 5.13).

### 5.6 `refreshSessionIfNeeded()`

```ts
function refreshSessionIfNeeded(): Promise<void>;
```

**Qué hace.** `sessionNeedsRefresh()` y, si hace falta, `refreshSession()`. Es lo que el consumidor llama antes de cada petición con sesión.

**Qué sustituye (ejemplos).** `getTokenBefore` de `IbCAuthInterceptorService`.

```ts
await refreshSessionIfNeeded();
const res = await fetch(url, { headers: { ...(await getSessionHeaders()) } });
```

### 5.7 `logout(options?)`

```ts
// TODO(architecture): elegir navegación o POST en segundo plano.
// La firma y la implementación de logout quedan bloqueadas hasta entonces.
```

**Comportamiento deseado, pendiente de decisión.** Si hay sesión, debe cerrarla en KC, borrar los tokens locales y avisar a las demás pestañas (`LOGOUT` en `ib-idt-channel`). El orden y la firma dependen de si KC cierra por navegación (A) o por `POST` en segundo plano (B). En los dos casos el token de Salesforce lo revocaría backend al recibir el logout de KC.

**Bloqueo.** No implementar ni exportar una función provisional. Dejar un comentario de decisión pendiente en el punto previsto de implementación y cerrar el contrato con arquitectura antes de habilitarla.

El tratamiento de un fallo de KC y del caso sin sesión se concretará junto con esa decisión; no deben suponerse equivalentes entre A y B.

**Restricción conocida.** Publicar `LOGOUT` sin una sesión de Iberia Club podría desconectar a usuarios On Business, porque IBCommons escucha ese aviso. Debe cubrirse cuando se implemente.

**Qué sustituye (ejemplos).** `IbCAuthService.revokeNecessaryToken` (rama KC), `IbCTokenUtilsService.deleteLoggedTokens`, la parte de cookies de `IbCUserUtilsService.logout` e `IbCUserStoreCommunicationService.emitLogOut`.

Cada equipo deberá revisar lo que hoy encadena tras el logout (limpiar store,
datalayer, redirigir) cuando se elija la opción A o B.

### 5.8 `getSessionHeaders(options?)`

```ts
function getSessionHeaders(options?: { salesforce?: boolean }): Promise<Record<string, string>>;
```

**Qué hace.** Devuelve las cabeceras de sesión que hay que añadir a una petición a backend: `Authorization: Bearer <token de KC>` y, con `{ salesforce: true }`, también `X-Salesforce-Token`.

Si hay sesión pero falta el token de acceso, refresca la sesión antes de responder. Devuelve un objeto vacío solo si no hay sesión o si ese refresco falla (5.12), sin rechazar; en esos casos el consumidor añade el token anónimo, que gestiona IBCommons. La única excepción es que haga falta refrescar y la URL de KC no sea válida: entonces rechaza con `INVALID_CONFIG` y la sesión no se cierra (5.12). Si el token existe, no refresca aunque esté a punto de caducar: para eso está `refreshSessionIfNeeded()` (5.6).

Devuelve cabeceras en vez de modificar la petición porque cada tecnología tiene su objeto petición (`HttpClient`, `$http`, `fetch`, `axios`). `X-Salesforce-Token` solo se pide donde hoy se envía, no en todas las peticiones, porque intermediarios como Akamai o Zuul podrían rechazar una cabecera que el servicio no espera. Si se retira en el futuro, la opción dejará de añadir nada y los consumidores no tendrán que cambiar.

**Validación.** `options` y `salesforce` se comprueban según 5.14.

**Qué sustituye (ejemplos).** El `Authorization` de sesión de `IbCTokenUtilsService.getAuthToken`, el `X-Salesforce-Token` de `IbCBaseSFService` y las lecturas directas de la cookie de Salesforce. Las páginas de pago de Booking, Manage My Booking y Check-in, que leen el token de sesión y la cookie de Salesforce para pasárselos al componente de pago.

```ts
// Petición propia
const headers = await getSessionHeaders({ salesforce: true });
await fetch('/api/member/preferences', { headers });

// Componente de pago: ya no lee cookies ni sessionStorage
const { Authorization, 'X-Salesforce-Token': sf } = await getSessionHeaders({ salesforce: true });
```

### 5.9 `getLoginURL(options?)`

```ts
type LoginLayout = 'header' | 'bki' | 'mmb';
function getLoginURL(options?: { returnUrl?: string; layout?: LoginLayout }): Promise<string>;
```

**Qué hace (contrato propuesto).** Devuelve la URL de entrada al login (`/integration/ibclub/login/?step=initLogin`) sobre el origen actual. Traduce `returnUrl` al parámetro `referralURL` y `layout` al parámetro homónimo de WCS. WCS conserva la URL de retorno junto al intento PKCE y reenvía `layout` a KC como `lim_layout`. Estas dos últimas partes requieren el cambio del [contrato de WCS](contrato-wcs-login.md). La navegación la hace el consumidor, con su router o con `window.location`.

**Validación.** `options` y `returnUrl` se comprueban según 5.14. Si `returnUrl` no es válida, la URL sale sin retorno.

**Qué sustituye (ejemplos).** `RedirectionService.redirectToLoginPage`, que hoy escribe `ib-identity-stateReferral` en `sessionStorage` y va directamente a Salesforce, sin pasar por WCS.

```ts
window.location.href = await getLoginURL({ returnUrl: location.href });
```

### 5.10 `getRegisterURL(options?)`

```ts
function getRegisterURL(options?: { returnUrl?: string }): Promise<string>;
```

**Qué hace (contrato propuesto).** Igual que `getLoginURL`, con `step=initRegister`. La URL de retorno sigue el [contrato de WCS](contrato-wcs-login.md).

**Validación.** La misma que `getLoginURL` (5.14).

**Qué sustituye (ejemplos).** El enlace `LOGIN_MODULE_REGISTER_LINK` que resuelve IBMenus.

### 5.11 Lo que la librería no expone

| Responsabilidad | Quién la implementa | Por qué no está en la librería |
|---|---|---|
| Interceptor HTTP | Cada consumidor, sobre `refreshSessionIfNeeded`, `getSessionHeaders` y `refreshSession`. En Angular, previsiblemente IBCommons | Cada tecnología intercepta de una forma, y meterlo obligaría a depender de un framework. Además mezcla decisiones que no son de login |
| Zonas restringidas (`SERVICE_IN_RESTRICTED_AREA`, `LOGGED_FLOW_BLOCKING`) | El consumidor | Qué pantalla exige sesión es una decisión de cada aplicación |
| Navegación a login | El consumidor, con `getLoginURL` | Cada aplicación navega a su manera y decide cuándo |
| Estado del usuario en pantalla (store, `$rootScope`…) | El consumidor, suscrito al contrato de eventos | Depende de la tecnología y hoy mezcla sesión con perfil y datalayer |
| Reintentos por 408, 503, 504 | El consumidor | No son de login |
| Token anónimo, On Business, perfil del cliente | IBCommons | No son del equipo de login |

### 5.12 Errores

`LoginError` lleva siempre un campo `code` con uno de estos valores:

| `code` | Cuándo | Efecto en la sesión |
|---|---|---|
| `INVALID_ARGUMENT` | Un parámetro crítico no es válido (5.14) | Ninguno |
| `INVALID_CONFIG` | Falta la URL de KC o `window.env.auth` no es válida (5.14) | Ninguno: no cierra la sesión |
| `NO_SESSION` | Se pide un refresco y no hay sesión, o se ha cerrado mientras se refrescaba | Ninguno: ya no hay sesión. Emite el evento de sesión perdida solo si el último estado conocido era con sesión (6.2, regla 8); si ya se había emitido, no se repite. Si KC llega a devolver tokens, se descartan |
| `REFRESH_FAILED` | KC rechaza el refresco o no responde | Cierra la sesión en local y emite el evento de sesión perdida (salvo en el caso de 6.2, regla 7) |

Pueden añadirse valores en el futuro: las aplicaciones deben tratar un código desconocido como un error general. Como hoy, `REFRESH_FAILED` no distingue entre sesión caducada y fallo de red; cuando backend devuelva errores tipados se podrá distinguir con códigos nuevos, sin cambiar la firma.

Antes de refrescar se comprueba primero si hay sesión y después la URL de KC. Sin sesión, por tanto, el resultado es el de no tener sesión aunque la URL no sea válida.

Qué hace cada función:

- Las funciones de lectura (`isUserLogged`, `getSessionInfo`, `sessionNeedsRefresh`, `getSessionHeaders`) **no fallan por falta de sesión**: devuelven `false`, `{ logged: false }` u objeto vacío.
- `getSessionInfo` y `getSessionHeaders` refrescan si hay sesión pero falta el token de acceso, y **tampoco rechazan si ese refresco falla** con `REFRESH_FAILED` o `NO_SESSION`: devuelven `{ logged: false }` (`getSessionInfo`) o un objeto vacío (`getSessionHeaders`). La única excepción es `INVALID_CONFIG`: en ese caso rechazan, porque la sesión sigue abierta y responder que no la hay sería falso.
- `refreshSession` y `refreshSessionIfNeeded` rechazan con `INVALID_CONFIG`, `NO_SESSION` o `REFRESH_FAILED`. Con `REFRESH_FAILED`, la librería ya ha cerrado la sesión en local y emitido el evento antes de rechazar. Si no hay sesión al llamarla, `refreshSessionIfNeeded` no rechaza: no hay nada que renovar.
- Si `refreshSession`, `refreshSessionIfNeeded`, `getSessionInfo` o `getSessionHeaders` no encuentran sesión y el último estado conocido era con sesión (por ejemplo, porque el token de refresco ha caducado con la página abierta), la librería emite `{ logged: false }` una sola vez (6.2, regla 8). Lo que devuelve o rechaza cada función no cambia.
- `logout` está bloqueada; su comportamiento ante errores se definirá al cerrar la decisión de arquitectura (5.7).
- Un fallo en un callback del contrato de eventos no afecta a los demás suscriptores ni a la librería: se captura y se registra en consola.

### 5.13 Ejemplo: interceptor de Angular sobre la API

Ilustrativo, para la guía de migración. El interceptor queda pequeño y sin conocimiento de cookies ni cabeceras:

```ts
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
        catchError((loginErr) => {
          // la sesión sigue abierta: no se repite como anónimo
          if (loginErr.code === 'INVALID_CONFIG') return throwError(() => err);
          // la sesión ya está cerrada en local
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

### 5.14 Validación de parámetros

Muchas aplicaciones llaman a la librería desde JavaScript, así que los tipos no bastan: los parámetros se comprueban también en ejecución. Hay dos niveles:

- **Crítico**: sin ese parámetro la librería no puede funcionar bien o no es segura. Lanza un `LoginError` con `code: 'INVALID_ARGUMENT'`, de forma síncrona y en todos los entornos.
- **No crítico**: hay una alternativa segura. Avisa con `console.warn` y sigue.

| Parámetro | Qué es válido | Nivel | Si no es válido |
|---|---|---|---|
| `config` (`configure`) | `undefined` u objeto | Crítico | Lanza `LoginError` |
| `kcUrl` (`configure`) | URL absoluta `https` (`http` solo en `localhost` y `127.0.0.1`), sin credenciales. Si no viene, se usa `window.env.auth` | Crítico | Lanza `LoginError` |
| `callback` (`onSessionChange`) | Función | Crítico | Lanza `LoginError` |
| `returnUrl` (`getLoginURL`, `getRegisterURL`) | URL `http(s)` del mismo origen, absoluta o relativa | No crítico | Avisa y la URL de login o registro sale sin retorno |
| `salesforce` (`getSessionHeaders`) | Booleano | No crítico | Avisa y se toma como `false` |
| `options` (`getSessionHeaders`, `getLoginURL`, `getRegisterURL`) | `undefined` u objeto | No crítico | Avisa y se ignora |
| Claves desconocidas en `config` u `options` | Ninguna | No crítico | Avisa y se ignoran |

Una propiedad opcional con valor `undefined` es válida y no avisa.

**Por qué los críticos fallan en todos los entornos.** La librería no puede saber de forma fiable en cuál está, y un error silencioso en producción es más difícil de encontrar.

> **Aviso para los equipos.** `kcUrl` suele cambiar por entorno, así que hay que comprobarla en cada uno: que funcione en INT no garantiza que sea válida en PRO.

**Formato de los avisos.** `[login-tool] función: mensaje`. Cada aviso distinto sale una vez por copia de la librería y carga de página: no hay registro global, así que con varias copias en la página (4.2) puede repetirse. Ni los avisos ni los errores incluyen el valor recibido, que podría contener datos sensibles.

El `console.error` por `INVALID_CONFIG` del refresco previo a emitir (6.2, regla 7) sigue el mismo formato y la misma regla; la función que se indica es `onSessionChange`.

**`window.env.auth`.** Debe cumplir lo mismo que `kcUrl`. Se comprueba al usarla, no al cargar la librería. Si falta o no es válida y no se ha configurado `kcUrl`, las funciones implementadas que necesitan la URL de KC rechazan con un `LoginError` con `code: 'INVALID_CONFIG'` (5.12).

**Fallos de refresco.** No son errores de parámetros y siguen lo descrito en 5.12.

## 6. Configuración y contrato de eventos

### 6.1 `configure(config?)`

```ts
function configure(config?: { kcUrl?: string }): void;
```

**Qué hace.** Guarda la configuración que usan el resto de funciones. Es opcional: si no se llama, la librería lee la URL de KC de `window.env.auth`, que las aplicaciones ya tienen hoy. Si se llama, debe ser una vez al arrancar y antes de cualquier otra función.

**Validación.** Si `config` o `kcUrl` no son válidos, lanza un `LoginError` con `code: 'INVALID_ARGUMENT'` (5.14).

**Qué sustituye (ejemplos).** `getSalesforceUrl`, `getSFClientId` y los endpoints de KC de las constantes de auth de IBCommons.

**Por qué `configure` y no `createLoginClient`.** En el análisis quedaron abiertas las dos opciones. Proponemos `configure` con funciones sueltas porque en el navegador hay **una sola sesión**: un cliente instanciable invitaría a crear varios, con configuraciones o estados distintos para la misma sesión. Con funciones sueltas, además, el uso es más directo (`import { isUserLogged } from '@iberia/login-tool'`) y se pueden eliminar del bundle las que no se usen.

### 6.2 `onSessionChange(callback)`: contrato de eventos

```ts
function onSessionChange(callback: (session: SessionInfo) => void): () => void;
```

**Qué hace.** Suscribe una función que la librería llama cada vez que cambia la sesión. Recibe el nuevo estado (`SessionInfo`, el mismo tipo que devuelve `getSessionInfo`). Devuelve una función para cancelar la suscripción (por ejemplo, al destruir un componente); cancelarla no cambia la sesión.

**Validación.** Si `callback` no es una función, lanza un `LoginError` con `code: 'INVALID_ARGUMENT'` (5.14).

**Qué sustituye (ejemplos).** `IDENTITY_LOGIN_SUCCESS`, los listeners de `BroadcastChannel` del user store de IBCommons y la cadena `afterLogin` / `loginContinueEvent` entre IBMenus, Manage My Booking y Check-in.

**Eventos del contrato.**

| Evento | Cuándo se emite | Qué recibe el callback |
|---|---|---|
| Inicio de sesión | El usuario inicia sesión en esta pestaña (iframe o página completa de vuelta) o en otra | `{ logged: true, frequentFlyer, tierLevel, expiresAt }` |
| Cierre de sesión | Una pantalla de WCS cierra sesión, o una función detecta que la sesión ha desaparecido. Se añadirá `logout()` cuando se implemente | `{ logged: false }` |
| Sesión perdida | Un refresco falla con `REFRESH_FAILED` y la librería cierra la sesión en local (salvo en el caso de la regla 7), o una función no encuentra la sesión que había (regla 8) | `{ logged: false }` |

**Reglas del contrato.**

1. **Solo se emite cuando cambia la sesión.** Un refresco correcto no emite nada, porque el usuario es el mismo. Tampoco se emite si llega un aviso pero la sesión no ha cambiado (por ejemplo, un `LOGOUT` sin sesión).
2. **No se emite el estado inicial al suscribirse.** Para pintar el estado inicial, la aplicación llama a `getSessionInfo()`; así el arranque no depende del momento de la suscripción.
3. **El callback recibe el estado, no el tipo de evento.** La aplicación decide por `session.logged`. Cierre de sesión y sesión perdida reciben lo mismo: para la aplicación las dos significan "volver a anónimo".
4. **El tipo puede crecer sin romper.** Si en el futuro `SessionInfo` necesita más campos, se añaden como opcionales.
5. **Los callbacks están aislados.** Si uno falla, los demás se siguen llamando (5.12).
6. **Que falte el token de acceso no es un cambio de sesión.** Si ya había sesión, sigue habiéndola y solo falta el token de acceso, no se emite ni se refresca.
7. **Un inicio de sesión sin token de acceso se refresca antes de emitir.** Si no había sesión y ahora sí, pero falta el token de acceso, la librería refresca y después emite. Si ese refresco falla, no se emite: para la aplicación sigue sin haber sesión. Si falla por `INVALID_CONFIG`, además se escribe un `console.error` (5.14) y la sesión no se cierra; el siguiente aviso lo reintenta.
8. **Una sesión que ya no está se avisa una sola vez.** Si `refreshSession()`, `refreshSessionIfNeeded()`, `getSessionInfo()` o `getSessionHeaders()` no encuentran sesión y el último estado conocido era con sesión, la librería emite `{ logged: false }` una sola vez. No publica `LOGOUT` ni llama a KC: cada pestaña lo detecta por su cuenta.

```ts
// Al arrancar
pintarUsuario(await getSessionInfo());
const unsubscribe = onSessionChange(pintarUsuario);

function pintarUsuario(session: SessionInfo) {
  if (session.logged) {
    cabecera.mostrarSocio(session.frequentFlyer);
  } else {
    cabecera.mostrarAnonimo();
  }
}

// Al destruir el componente
unsubscribe();
```

**De dónde salen los eventos.** El núcleo escucha el canal `ib-idt-channel`, que ya usan WCS e IBCommons. Ante cualquier aviso relee el almacenamiento y emite si la sesión ha cambiado, según las reglas anteriores:

| Origen | Mensaje |
|---|---|
| Pantalla gris de WCS, al volver del login (iframe o página completa) | `IBPLUS_LOGIN` (contenido ignorado) |
| Pantallas de WCS que cierran sesión | `LOGOUT` |
| Futuro `logout()` de la librería, una vez decidido e implementado | `LOGOUT` |
| Una función no encuentra la sesión que había (regla 8) | Ninguno: se detecta al leer el almacenamiento, solo en esa pestaña |
| La pestaña recupera el foco | Relectura de seguridad, para navegadores sin `BroadcastChannel` o mensajes perdidos |

## 7. Web Component

### 7.1 Por qué un Web Component

- **Funciona en cualquier tecnología.** Un componente de Angular solo sirve en Angular. Los puntos donde hoy se monta el login son plantillas AngularJS (IBMenus, pasajeros de Booking, buscadores de Manage My Booking y Check-in) o un `UpgradeComponent` sobre AngularJS. Un custom element se usa igual en AngularJS, Angular (con `CUSTOM_ELEMENTS_SCHEMA`), React o Astro, sin adaptadores.
- **Una sola implementación.** Hoy hay dos iframes de login en IBCommons (`ibUiLoginIframe` e `ibUiLoginReusableIframeComponent`). Las aplicaciones pasarían a usar uno solo, versionado con la librería.
- **Encapsulado.** Con Shadow DOM, los estilos de la aplicación no afectan al componente ni al revés.
- **Elimina la dependencia entre iframes.** Hoy el login desde el buscador de Manage My Booking y Check-in solo se completa porque lo detecta el iframe de cabecera de IBMenus. Con el componente, el aviso de login llega a toda la página por el contrato de eventos.

### 7.2 Responsabilidades

| Hace | No hace |
|---|---|
| Montar el iframe con la URL de login (`getLoginURL`), que muestra la plantilla de KC | Avisar del login correcto: lo hace el núcleo con el contrato de eventos |
| Indicar el tipo de ventana (cabecera o embebida) y el flujo | Gestionar el formulario de login: es la plantilla de KC |
| | Navegar ni redirigir la página |
| Escuchar los errores de login de su iframe y emitirlos hacia fuera | Negociar altura o tamaño: lo fija el contenedor con CSS |
| Recargar el iframe cuando hace falta (tras un error) | Pintar datos del usuario |

### 7.3 Uso

```html
<ib-login-frame variant="header"></ib-login-frame>
<ib-login-frame variant="embedded" context="BKI"></ib-login-frame>
```

| Atributo | Valores | Hoy |
|---|---|---|
| `variant` | `header` / `embedded` | `ibUiLoginIframe` / `ibUiLoginReusableIframeComponent` |
| `context` | `BKI` o `MMB_CKI` | El componente traduce `BKI` a `bki` y `MMB_CKI` a `mmb`; `variant="header"` usa `layout=header`. En el primer desarrollo Payments usa `context="BKI"` también tras el registro; no se incluye una variante `BKI_RG`. WCS reenvía `layout` como `lim_layout` a KC |
| `return-url` | No se ofrece en el componente inicial | `getLoginURL({ returnUrl })` cubre el login a página completa; el retorno del iframe necesita un contrato propio con WCS |

### 7.4 Eventos que escucha (de WCS, internamente)

| Evento | Origen | Qué hace el componente |
|---|---|---|
| `IDENTITY_LOGIN_FAILURE` | Pantalla gris de WCS, emitido sobre `window.parent` con el `flowId` recibido | El componente del intento correspondiente emite `ib-login-error` y recarga el iframe con un `flowId` nuevo |
| `IBPLUS_LOGIN` / `LOGOUT` en `ib-idt-channel` | WCS | Nada: los recoge el núcleo y los convierte en el contrato de eventos (6.2) |

No escucha `IDENTITY_LOGIN_ONPAGE` ni los mensajes de altura, igual que IBCommons hoy. La plantilla de KC no tiene que enviar nada a la página.

El [contrato propuesto para WCS](contrato-wcs-login.md) añade un `flowId`
opaco al inicio del login embebido y al detalle del resultado. Así cada
componente identifica sus errores sin reaccionar a los de otro iframe.

### 7.5 Eventos que emite (hacia la aplicación)

| Evento | `detail` | Para qué |
|---|---|---|
| `ib-login-error` | `{ reason: 'parental-control' \| 'general' \| … }` | Mostrar un mensaje o un comportamiento específico según el motivo |

```ts
document.querySelector('ib-login-frame')
  .addEventListener('ib-login-error', (e) => mostrarError(e.detail.reason));
```

**No emite evento de login correcto.** El login correcto se comunica únicamente por el contrato de eventos (`onSessionChange`), que llega a toda la página y al resto de pestañas, con o sin componente. Un segundo aviso desde el componente crearía dos fuentes de verdad, que es precisamente el problema actual (`IDENTITY_LOGIN_SUCCESS` más `IBPLUS_LOGIN` más `loginContinueEvent`). Tampoco emite evento de "procesando": la página de retorno ya muestra su pantalla de carga dentro del iframe.

### 7.6 Secuencia del login con el componente

![Secuencia del login con el componente](diagramas/secuencia-login.svg)

Fuente editable en draw.io: [diagramas/secuencia-login.drawio](diagramas/secuencia-login.drawio).

El usuario se identifica en la plantilla de KC, dentro del iframe. Al terminar, el iframe carga la pantalla gris de WCS, que escribe las cookies de sesión y avisa por `ib-idt-channel`. La librería no habla con KC durante el login: solo da la URL al componente y escucha el aviso de la pantalla gris.

## 8. Integración en las aplicaciones

### 8.1 Cómo localizar la lógica de login en una aplicación

Como no es posible conocer de antemano todos los puntos que usan login (sección 1.2), cada equipo debe revisar **todas las aplicaciones que hagan llamadas con sesión**. Pistas para buscar:

| Buscar | Indica |
|---|---|
| Cookies `IBERIACOM_SSO_*`, `userLogged`, `loggedToken`, `refreshToken` en cookies, `localStorage` o `sessionStorage` | Lectura o escritura directa de la sesión → `isUserLogged`, `getSessionInfo`, `getSessionHeaders` |
| Cabeceras `Authorization: Bearer` o `X-Salesforce-Token` construidas a mano | → `getSessionHeaders` |
| Llamadas a `/protocol/openid-connect/token` o `/logout`, `grant_type=refresh_token`, `grant_type=password` | Refresco o logout propios → `refreshSession`, `logout` |
| Decodificación del JWT (`atob`, `jwt-decode`, `sub`, `realm_access`) | → `getSessionInfo` |
| `ib-idt-channel`, `IDENTITY_LOGIN_SUCCESS`, `IDENTITY_LOGIN_FAILURE`, `afterLogin`, `loginContinueEvent` | Avisos de login → contrato de eventos o `<ib-login-frame>` |
| Iframes o redirecciones a Salesforce o a la página de login | → `<ib-login-frame>` o `getLoginURL` |
| Uso de servicios de login de IBCommons (`IbCUserUtilsService`, `IbCTokenUtilsService`, `IbCAuthService`, `CommonsUserUtilsService`…) | Depende de cómo migre IBCommons; revisar con el equipo de IBCommons |

### 8.2 Aplicaciones identificadas hasta ahora

Lista de partida, no cerrada:

| Aplicación | Puntos conocidos |
|---|---|
| IBCommons | Interceptores, servicios de token y usuario, iframes de login, On Business (detalle en el [inventario](inventario-login-ib-commons.md)) |
| IBMenus | Iframe de cabecera, enlace de registro, `afterLogin` |
| Booking | Iframes de cabecera y pasajeros, componente de pago |
| Manage My Booking | Iframe del buscador, copia propia de lógica de sesión, componente de pago |
| Check-in | Iframe del buscador, versiones propias de piezas de IBCommons, lectura directa de Salesforce en documentos y pago |
| Payments | `isUserLogged` propio sobre `localStorage`, `PmtTokenService` (token y refresco propios), uso de `CommonsUserUtilsService` |
| WCS | **No consume la librería.** Mantiene la pantalla gris (página de retorno del login) y los avisos que la librería escucha: `IBPLUS_LOGIN` y `LOGOUT` en `ib-idt-channel` e `IDENTITY_LOGIN_FAILURE` |

### 8.3 AngularJS

Las funciones de la librería devuelven promesas nativas, que no disparan el ciclo de AngularJS. En AngularJS hay que envolverlas en `$q.when(...)` o llamar a `$scope.$applyAsync()` en el callback del contrato de eventos. IBCommons podría ofrecer un envoltorio común para no repetirlo en cada aplicación.

### 8.4 Convivencia durante la migración

La librería lee y escribe las mismas cookies que hoy, así que una aplicación migrada y otra sin migrar pueden convivir en la misma sesión. Pero **no migrar a la librería no significa no tener que tocar nada**.

La librería se construye aprovechando los cambios que llegan al flujo de login: las pantallas de login pasan a KC (con su nueva versión) y cambia cómo inicia y cierra sesión el usuario. Esos cambios afectan a todas las aplicaciones, usen la librería o no. Una aplicación que aún no la use tendrá que adaptar su propio código a lo que cambia, por ejemplo:

| Qué cambia en el flujo | Qué tiene que ajustar una aplicación sin migrar |
|---|---|
| Desaparece el token de refresco de Salesforce | Dejar de usarlo para saber si hay sesión, o tratará a todos los usuarios como anónimos |
| El login entra por WCS (`/integration/ibclub/login/`) y no directamente por Salesforce | Cambiar redirecciones e iframes que vayan a Salesforce |
| La renovación de la sesión se hace contra KC y devuelve el token de Salesforce en cada refresco | Ajustar refrescos propios y dónde se lee el token de Salesforce |
| El cierre de sesión puede pasar por KC (decisión pendiente, sección 9) | Mover lo que hoy se hace después del logout a antes de la llamada o a la página de vuelta |
| Desaparecen las cuentas IB Zero | Retirar la lógica específica de IB Zero |

Es decir, el trabajo de adaptación existe en los dos casos. La diferencia es que, al migrar a la librería, la aplicación lo hace una sola vez y los cambios futuros del flujo de login ya no le afectan. Si no migra, tendrá que adaptarse ahora y en cada cambio posterior.

Por eso la convivencia se plantea como una situación transitoria. Los riesgos de coordinación (por ejemplo, migrar el iframe del buscador sin el de cabecera) están en el [documento de alcance](libreria-login-resumen-alcance.md#riesgos-principales).

## 9. Decisiones pendientes

| # | Tema | Con quién | Afecta a |
|---|---|---|---|
| 1 | Viabilidad de Backstage, publicación en CodeArtifact y lectura para todos los equipos | Equipo de Luis Martínez Page | Sección 2 |
| 2 | Logout por navegación (A) o `POST` en segundo plano (B). La función queda bloqueada hasta decidir | Arquitectura | Firma, implementación y publicación de `logout()` (5.7) |
| 3 | Guardar el `id_token` (solo con la opción A) | WCS, backend | `StoredTokens`, cookies |
| 4 | URLs de vuelta del logout registradas en KC (solo con la opción A) | Backend | `logout({ returnUrl })` |
| 5 | Incluir el rol `ROLE_IBCARD_*` en el token nuevo | Backend | `tierLevel` |
| 6 | Mantener `sub` como número de socio y los roles funcionales en el token | Backend | Servicios que los lean (no la librería) |
| 7 | Aplicar `referralURL`, `layout`, `flowId` y estado PKCE por intento según el contrato de WCS; verificar que KC desplegado admite `header`, `bki` y `mmb`. Payments usa `bki` tras el registro en el primer desarrollo | WCS, Payments y KC | `getLoginURL` y `<ib-login-frame>` |
| 8 | `client_id` igual en INT, PRE y PRO | Backend | Configuración interna |
| 9 | Orígenes permitidos en el cliente de KC (CORS) para el refresco | Backend | `refreshSession` |
| 10 | Validar el paquete en IBMenus (Angular 13), el consumidor con el build más antiguo. La política provisional de navegadores es «últimas 3 versiones»; Web Locks es compatible con esa matriz en HTTPS | Front / arquitectura | `target` de compilación y prueba de integración |
| 11 | Si KC invalida el token de refresco anterior al refrescar | Backend | Importancia del refresco único entre copias (4.2) |

## 10. Glosario

| Término | Significado |
|---|---|
| KC | Keycloak, el proveedor de identidad nuevo |
| WCS | WebCenter Sites, que sirve la entrada al login y la pantalla gris en el mismo origen que las aplicaciones. No consume la librería |
| Pantalla gris de WCS | Página de retorno del login: canjea el código, escribe las cookies de sesión y avisa del resultado (`IBPLUS_LOGIN`, `IDENTITY_LOGIN_FAILURE`) |
| Plantilla de KC | Pantalla de KC donde el usuario introduce sus credenciales, dentro del iframe o a página completa |
| PKCE | Extensión de OAuth para clientes públicos (sin secreto) que protege el canje del código |
| Token de acceso | JWT de corta duración que se envía en `Authorization` |
| Token de refresco | Token que permite obtener un token de acceso nuevo sin volver a pedir credenciales |
| Token de Salesforce | Token que KC devuelve en cada refresco y que los servicios de Salesforce necesitan en `X-Salesforce-Token` |
| `ib-idt-channel` | `BroadcastChannel` que comparten WCS, IBCommons y la librería para los avisos de login y logout |
| Contrato de eventos | Reglas de cuándo y con qué datos la librería avisa a las aplicaciones de un cambio de sesión (`onSessionChange`) |
| Web Component / custom element | Componente nativo del navegador que funciona en cualquier framework |
| Cierre local | Cierre de sesión que hace la librería sin llamar a KC, cuando un refresco falla con `REFRESH_FAILED` |
