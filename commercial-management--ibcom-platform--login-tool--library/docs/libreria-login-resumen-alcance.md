# Librería de login: alcance e impacto

Documento de resumen para equipos y responsables. El detalle técnico, con la API propuesta y el inventario pieza por pieza, está en [inventario-login-ib-commons.md](inventario-login-ib-commons.md).

Estado: fase de análisis. No hay nada construido todavía y la propuesta está pendiente de validar con los equipos afectados.

## En pocas palabras

El login de iberia.com pasa de las pantallas de Salesforce a pantallas de Keycloak. Aprovechando ese cambio, el equipo de login propone una librería propia, pequeña e independiente de la tecnología de cada aplicación, que sustituya al código de login que hoy está repartido dentro de librerías compartidas.

## Por qué

- **El código de login no tiene un dueño claro.** Hoy vive dentro de IBCommons e IBMenus, librerías compartidas que usan Booking, Check-in y Manage My Booking. El equipo de login depende de ellas para cualquier cambio.
- **Está muy repartido, duplicado y mezclado con otras cosas.** La misma lógica (por ejemplo, renovar la sesión) está escrita tres veces, y está entrelazada con On Business, el perfil del cliente o los reintentos de servicios, que no son de login.
- **Las aplicaciones conocen detalles internos del login.** Saben cómo se llaman las cookies o qué datos hay que enviar a backend. Por eso cualquier cambio interno obliga a tocar varias aplicaciones.
- **El cambio a Keycloak obliga a tocarlo de todas formas.** Buena parte del código actual está pensado para Salesforce y deja de servir.

## Qué proponemos

Una librería del equipo de login con dos partes:

1. **Un conjunto pequeño de funciones**, válido para cualquier tecnología, que responde a preguntas sencillas: ¿hay un usuario identificado?, ¿quién es?, ¿hay que renovar su sesión?; y hace acciones concretas: renovar la sesión, cerrarla, dar los datos que hay que adjuntar a las llamadas a backend, y dar las direcciones de login y de registro.
2. **La ventana de login** como componente reutilizable, que funciona igual en el código antiguo y en el nuevo de cada aplicación, tanto en la cabecera como dentro de una página.

Lo que la librería **no** hace es decidir cómo se integra en cada aplicación. Cada una conecta esas funciones con su tecnología: cómo adjunta la sesión a sus llamadas, cómo muestra el usuario en pantalla o qué hace cuando un servicio falla. Así la librería no depende de ninguna tecnología concreta y las aplicaciones no dependen de cómo funciona el login por dentro.

Proponemos que el equipo de login no modifique las librerías compartidas y que sean los equipos que las mantienen quienes las adapten a la nueva librería, con documentación, ejemplos y acompañamiento del equipo de login.

## Qué entra y qué no

| Lo ofrece la librería de login | Lo integra cada aplicación | Se queda en IBCommons | Desaparece |
|---|---|---|---|
| Saber si hay sesión y quién es el usuario (nivel de tarjeta, número de socio) | Adjuntar la sesión a sus llamadas a backend | Login de On Business | Sesión reducida ("usuario permanente") |
| Renovar y cerrar la sesión | Mostrar el usuario en pantalla | Datos de perfil del cliente (nombre, Avios, avatar, tarjetas) | Cuentas Iberia (IB Zero) como tipo de usuario |
| Datos de sesión para las llamadas a backend | Llevar al usuario al login cuando una página lo exige | Acceso sin identificar (usuario anónimo) | Dependencias de Salesforce en el login |
| Direcciones de login y registro | Reintentar cuando falla un servicio | Avisos de caducidad del proceso de compra | Verificación por código (OTP), que no llegó a salir |
| Aviso de inicio y cierre de sesión, también entre pestañas | | Código antiguo en AngularJS | |
| Ventana de login | | | |

## Qué cambia para el cliente

El objetivo es que el cliente no note diferencia en el uso normal. Habría dos cambios visibles:

**Desaparecería la sesión reducida (recomendación).** Hoy, cuando la sesión completa de un cliente caduca, pasa a un estado intermedio en el que sigue identificado pero con limitaciones (por ejemplo, se le pide volver a entrar antes de pagar con tarjeta guardada o con Avios). Proponemos no mantener ese estado con el nuevo login: cuando la sesión caduque, el cliente quedaría desconectado y tendría que volver a iniciar sesión. Necesita la validación de negocio, porque afecta a pasos como pasajeros, pago y gestión de reserva, donde hoy se muestran mensajes específicos para ese estado.

**Las cuentas Iberia (IB Zero) pasan a Iberia Club.** Un cliente con cuenta Iberia que inicie sesión será llevado a hacerse socio de Iberia Club (también conocido como Iberia Plus). Todo ese paso ocurre dentro de las pantallas de login de Keycloak y termina en un inicio de sesión normal, así que para las aplicaciones y para la librería no cambia nada.

Pendiente de arquitectura: **cerrar sesión podría pasar por Keycloak**, de forma que el navegador sale un instante de la página y vuelve. El cliente apenas lo percibiría, pero obliga a las aplicaciones a revisar lo que hacen al cerrar sesión (ver riesgos).

Pendiente de definir: cuánto dura la sesión sin actividad en el nuevo login. Hoy, en preproducción, la sesión se puede renovar durante 8 horas. Es importante para valorar la desaparición de la sesión reducida.

## Qué cambia para cada equipo

| Equipo | Qué supondría | Tamaño del cambio |
|---|---|---|
| **Login** | Construir y mantener la librería. Publicar guía de migración y ejemplos de integración. | Grande |
| **IBCommons** | Rehacer sobre la nueva librería su integración para Angular (la que adjunta la sesión a las llamadas y guarda el usuario). Separar On Business del login normal, porque hoy comparten el mismo código. Retirar lo específico de las cuentas IB Zero. Mantener On Business, usuario anónimo, perfil y código AngularJS. | Grande |
| **IBMenus** | Usar la nueva ventana de login en la cabecera. Retirar el tratamiento de la sesión reducida. | Medio |
| **Booking** | Usar la nueva ventana de login en cabecera y en pasajeros. Retirar los flujos de sesión reducida. | Medio |
| **Manage My Booking** | Igual que Booking, y además retirar su copia propia de la lógica de sesión. | Medio |
| **Check-in** | Usar la nueva ventana de login en el buscador (la de la cabecera le llega con IBMenus). Retirar los flujos de sesión reducida, incluidas dos versiones propias de piezas de IBCommons que existen sobre todo para ese estado. Dejar de leer directamente el dato de Salesforce en documentos de viaje y pago. | Medio |
| **Backend** | Si arquitectura elige pasar por Keycloak al cerrar sesión, definir a qué páginas puede volver el cliente. Confirmar qué datos del cliente trae la sesión y definir cuánto dura. | Pequeño, por confirmar |
| **WCS** | Emitir en la nueva página de retorno los mismos avisos de login que hoy y mantener el aviso de cierre de sesión en sus pantallas. Definir cómo se le indica desde qué pantalla se abre la ventana de login. Guardar el dato que Keycloak necesita para cerrar sesión sin pedir confirmación, si el cierre es por redirección. | Pequeño |

Los tamaños son una estimación cualitativa a partir de la lectura del código, no una planificación.

## Ventajas del enfoque

- **Cambios internos en un solo sitio.** Si cambia cómo se guarda la sesión o qué datos hay que enviar a backend, se cambia en la librería y las aplicaciones no se tocan. Por ejemplo, hoy las páginas de pago de Booking, Manage My Booking y Check-in buscan cada una por su cuenta los datos de sesión para entregárselos al componente de pago; con la librería los piden con una sola función, y retirar el dato de Salesforce no les obligaría a cambiar.
- **Sirve para cualquier tecnología.** Las aplicaciones actuales, las partes antiguas que conviven con ellas y las que se hagan en el futuro usan las mismas funciones y la misma ventana de login.
- **Responsabilidades claras.** El equipo de login responde del login; los reintentos de servicios, On Business o el perfil del cliente siguen con sus equipos.

## Riesgos principales

1. **Cada aplicación hace su propia integración.** Al no imponer cómo se integra, dos aplicaciones podrían resolverlo de forma distinta. Mitigación: guía y ejemplos del equipo de login, y que IBCommons ofrezca la integración para Angular, como hace hoy.
2. **Código antiguo que seguirá en producción.** Booking y Manage My Booking conservan partes en AngularJS que también gestionan la sesión. IBCommons tiene que adaptarlas antes de la salida o esas pantallas fallarán al renovar la sesión.
3. **Cómo se sabe hoy que hay sesión.** Varias piezas de IBCommons deciden que el usuario está identificado mirando si existe el token de refresco de Salesforce, que deja de existir con Keycloak. Hay que cambiarlas aunque no se migren, o tratarán a todos los usuarios como desconectados.
4. **Servicios que aún esperan un dato de Salesforce.** Casi todos los servicios que consultan Salesforce lo necesitan (datos del socio, documentos de viaje, preferencias, pagos…), y hoy se envía en esas llamadas, también en las de los componentes de pago de las tres aplicaciones. Para no romper nada, la librería lo enviará exactamente en los mismos casos que hoy, y no en todas las llamadas, porque algunas pasan por intermediarios de red (Akamai, Zuul) que podrían rechazarlo. Retirarlo se valorará más adelante, con la lista de puntos que lo envían ya identificada.
5. **Coordinación entre equipos.** El cambio toca cuatro o cinco equipos y tiene que salir alineado con el cambio a Keycloak. Sin un calendario común, una aplicación podría salir con el login nuevo mientras otra pieza sigue esperando el antiguo.
6. **La ventana de login del buscador depende de la de la cabecera.** En Manage My Booking y Check-in, la ventana de login del buscador no avisa por sí misma de que el cliente ha entrado; quien lo detecta y avisa a la página es la ventana de la cabecera de IBMenus. Si durante la migración se cambia una sin la otra, el login desde el buscador dejaría de completarse. Hay que migrarlas a la vez o coordinar IBMenus con ambas aplicaciones. Con la librería esta dependencia desaparece.
7. **Check-in reutiliza piezas de IBCommons modificándolas.** Tiene versiones propias de dos piezas de IBCommons que dependen de su funcionamiento interno. Cualquier cambio que IBCommons haga en ellas para adaptarse a la librería puede afectar a Check-in, así que conviene coordinarlo entre ambos equipos.
8. **Separar On Business condiciona el calendario de IBCommons.** On Business comparte código con el login normal. Separarlo es trabajo de IBCommons, pero tiene que estar hecho para que las aplicaciones puedan usar la librería.
9. **Cerrar sesión puede cambiar de forma.** Hoy se cierra la sesión sin salir de la página. Backend propone hacerlo como recomienda el estándar: el navegador pasa por Keycloak y vuelve. Si arquitectura lo aprueba, lo que hoy hacen las aplicaciones justo después de cerrar sesión tendrá que hacerse antes o al volver, y las páginas a las que se vuelve tienen que estar autorizadas en Keycloak. La alternativa mantiene el funcionamiento actual, pero usa un formato que Keycloak considera antiguo y no recomienda.
10. **La sesión nueva trae menos datos que la actual.** Comparando la sesión de hoy con la del nuevo login: el número de socio está, pero en un campo distinto al que lee hoy IBCommons; no viene el nivel de tarjeta; y faltan los permisos que hoy usan los servicios de backend para autorizar llamadas. Hay que pedir a backend que los añada para que la sesión nueva sea equivalente a la actual. Si no, IBCommons tendría que buscar el nivel de tarjeta en otro servicio, y algunas llamadas con sesión podrían fallar.

## Lo confirmado por otros equipos

Son datos del nuevo login que nos han trasladado backend y WCS. La propuesta parte de ellos.

- El login y el registro empiezan en páginas de WCS de iberia.com, que preparan la seguridad del nuevo login y saben el mercado y el idioma del cliente.
- La página de login acepta una dirección de vuelta.
- WCS mantiene los avisos de login y de cierre de sesión que usan hoy las aplicaciones.
- Keycloak gestiona la renovación de la sesión y el dato de Salesforce; el front no guarda ningún secreto.
- Las cuentas IB Zero desaparecen: las pantallas de login de Keycloak llevan a sus titulares al paso a Iberia Club, sin intervención de la librería.
- Las sesiones abiertas el día del cambio no se migran: caducan solas.

## Recomendaciones del equipo de login

Es el punto de partida que proponemos, no una decisión cerrada. Cualquiera de estos puntos se puede revisar con los equipos afectados.

- Que la librería trabaje solo con Keycloak y WCS.
- Que ofrezca funciones independientes de la tecnología y que cada aplicación las integre con la suya.
- Entregar la ventana de login como componente reutilizable en cualquier tecnología.
- No mantener la sesión reducida: al caducar, se cierra la sesión. Necesita la validación de negocio.
- Seguir tratando un fallo al renovar la sesión como sesión perdida, igual que hoy.
- Seguir enviando el dato de Salesforce en los mismos casos que hoy, y valorar más adelante si se retira.
- Dejar On Business en IBCommons, ya que no es del equipo de login; eso implica separarlo del login normal.
- Dejar en IBCommons el acceso anónimo y los datos de perfil del cliente.
- Dejar en cada aplicación los reintentos cuando falla un servicio, porque no son de login. Cuando un servicio rechaza la sesión, la librería la renueva y la aplicación repite la llamada.
- No dar soporte a AngularJS desde la librería; cada equipo gestionaría su código antiguo.
- No cambiar la forma en que se guarda la sesión en el navegador.
- Dejar fuera la verificación por código (OTP), que no llegó a salir.

## Preguntas abiertas

| Tema | A quién se pregunta |
|---|---|
| Validar la desaparición de la sesión reducida y sus mensajes al cliente | Negocio / producto |
| Cuánto dura la sesión sin actividad en el nuevo login | Backend, y después negocio |
| Cómo se cierra la sesión: pasando por Keycloak (estándar) o como hoy (formato antiguo) | Arquitectura |
| Si se pasa por Keycloak, a qué páginas puede volver el cliente | Backend |
| Añadir a la sesión nueva el nivel de tarjeta y los permisos de servicios que tiene la actual, y mantener el número de socio donde está hoy | Backend |
| Cómo se indica a la página de login desde qué pantalla se abre (cabecera, pasajeros, buscador) | WCS |
| Validar el impacto descrito para Check-in | Equipo de Check-in |
| Quién adapta el código AngularJS de sesión y cuándo | IBCommons |
| Validar las recomendaciones anteriores | Equipos afectados |

## Siguientes pasos

1. Validar este alcance y la lista de funciones con los equipos afectados.
2. Resolver las preguntas abiertas con arquitectura (cierre de sesión), backend y WCS.
3. Cerrar el diseño de la librería y escribir la guía de migración con ejemplos.
4. Acordar un calendario común con el cambio a Keycloak.

## Glosario

| Término | Significado |
|---|---|
| **Keycloak** | Sistema que gestiona la identidad de los usuarios y sustituye a Salesforce para el login. |
| **WCS** | Plataforma que sirve las páginas de iberia.com; participa en el inicio y el retorno del login. |
| **IBCommons / IBMenus** | Librerías compartidas por las aplicaciones web. IBMenus pinta la cabecera. |
| **Ventana de login** | Recuadro dentro de la página que muestra el formulario de acceso servido por el sistema de identidad. |
| **Integración** | Código de cada aplicación que conecta la librería con su tecnología, por ejemplo para adjuntar la sesión a cada llamada a backend. |
| **Iberia Club / Iberia Plus (IB Plus)** | Programa de fidelización de Iberia. Tras el cambio, es el único tipo de cliente identificado en el login. |
| **Cuenta Iberia (IB Zero)** | Cuenta de cliente sin programa de fidelización. Desaparece: sus titulares pasarán a Iberia Club. |
| **Sesión reducida / usuario permanente / soft login** | Estado intermedio actual en el que el cliente sigue identificado con limitaciones tras caducar su sesión completa. |
| **On Business** | Programa para empresas, con su propio acceso. |
| **Usuario anónimo** | Visitante sin identificar; la web también necesita un permiso técnico para atenderle. |
| **AngularJS** | Tecnología antigua en la que siguen escritas partes de las aplicaciones. |
