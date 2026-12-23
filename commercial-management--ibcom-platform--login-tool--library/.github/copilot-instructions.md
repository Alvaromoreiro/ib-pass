# Instrucciones del repositorio

La propuesta de diseño está en [docs/diseno-libreria-login.md](../docs/diseno-libreria-login.md). El contrato público de fase 1 se revisa en [docs/contrato-publico-login.md](../docs/contrato-publico-login.md); sus puntos marcados como pendientes no deben darse por confirmados. Si una tarea contradice una decisión confirmada, avisar antes de seguir.

## Qué es

- Librería de login de iberia.com en TypeScript, sin framework y sin dependencias en tiempo de ejecución.
- La consumen aplicaciones Angular 13 y 15 y AngularJS, con TypeScript desde 4.6.
- Publica dos entradas: el núcleo (`@iberia/login-tool`) y el Web Component (`@iberia/login-tool/components`).

## Capas (carpetas dentro de `src/`)

- `api/`: funciones públicas. Usa `core/` y obtiene el gestor de sesión de `src/composition.ts`. No importa de `config/`, `storage/`, `providers/` ni `sync/`.
- `core/`: lógica de sesión y eventos. Depende de interfaces, nunca de implementaciones.
- `providers/keycloak/`: único sitio que conoce endpoints, realm, `client_id`, claims y roles de Keycloak.
- `storage/`: único sitio que conoce los nombres y atributos de las cookies.
- `sync/`: único sitio que conoce el `BroadcastChannel` `ib-idt-channel` y sus mensajes.
- `config/`: configuración de la librería.
- `components/`: Web Component.
- `utils/`: utilidades internas. Cualquier capa puede importarla; ella no importa de ninguna.
- Un único fichero, `src/composition.ts`, crea las implementaciones y se las pasa al núcleo.
- `src/index.ts` exporta la API desde `api/`; `configure` llega a través de `composition.ts` para respetar las dependencias entre capas.

## Reglas de código

- TypeScript estricto. En `src/` están prohibidos `any`, los `@ts-ignore` y las aserciones `!`.
- Código, nombres, comentarios y mensajes de commit en inglés. Documentación de `docs/` en español.
- Solo exportaciones con nombre, sin `export default` (salvo ficheros de configuración que lo exijan).
- Importar un módulo no puede tener efectos: nada de tocar `window` o `document` ni de crear canales al cargar. La única excepción es `components/`, que registra el custom element.
- JSDoc en todo lo que se exporta públicamente. Los demás comentarios, solo para explicar un porqué.
- No añadir dependencias sin preguntar.

## Validación de parámetros

Los parámetros públicos se comprueban también en ejecución (sección 5.14 del diseño). Hay dos niveles:

- **Crítico** (`config`, `kcUrl`, `callback`): lanza un `LoginError` con `code: 'INVALID_ARGUMENT'`, de forma síncrona y en todos los entornos. Se documenta con `@throws` en el JSDoc.
- **No crítico** (`returnUrl`, `salesforce`, `options`, claves desconocidas): avisa con `console.warn` y sigue con la alternativa segura.

Formato de los avisos: `[login-tool] función: mensaje`. Cada aviso distinto sale una vez por copia de la librería y carga de página, sin registro global. Los `console.error` por `INVALID_CONFIG` siguen el mismo formato y la misma regla. Ni los avisos ni los errores incluyen el valor recibido. Una propiedad opcional con valor `undefined` es válida y no avisa.

## Errores

`LoginError` lleva siempre un campo `code` (sección 5.12 del diseño):

- `INVALID_ARGUMENT`: parámetro crítico no válido.
- `INVALID_CONFIG`: falta la URL de KC o `window.env.auth` no es válida. No cierra la sesión.
- `NO_SESSION`: se pide un refresco y no hay sesión, o se ha cerrado mientras se refrescaba.
- `REFRESH_FAILED`: KC rechaza el refresco o no responde. Cierra la sesión en local.
## Seguridad

- Nunca escribir tokens en consola, en mensajes de error ni en eventos.
- Nunca incluir un `client_secret` ni la cabecera `Authorization: Basic`: el cliente de Keycloak es público.
- Los tests usan tokens inventados, nunca reales.

## Fuera de alcance

No implementarlo aunque parezca útil:

- Interceptores HTTP, reintentos, navegación, zonas restringidas y store de usuario.
- Logout: firma, implementación y publicación bloqueadas hasta que arquitectura decida entre navegación y `POST` en segundo plano. Dejar un comentario de decisión pendiente en el punto previsto de implementación; no crear un logout provisional.
- Token anónimo, On Business, IB Zero, soft login y perfil del cliente.
- No leer ni borrar las cookies `IBERIACOM_SSO_ONB_*`.
- No escribir claves heredadas: `userLogged`, `loggedToken`, `refreshToken` ni `customerData`.

## Forma de trabajar

- Hacer solo lo que pide cada tarea. Si falta un dato, preguntar en vez de inventarlo.
- Cada cambio de comportamiento lleva su test.
- Antes de dar una tarea por terminada, ejecutar:
  - `npm run check:format`
  - `npm run lint`
  - `npm run type-check`
  - `npm run test:unit`
  - `npm run build`
- Commits con Conventional Commits.
