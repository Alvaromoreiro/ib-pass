# Propuesta de contrato de integración para WCS

**Destinatarios:** equipo de WCS y equipo de las plantillas de Keycloak (KC).
**Estado:** propuesta para aplicar y validar; la copia local
`sla1-wcs-statics-content--library-develop` es la referencia acordada.

La librería de login **no se instala en WCS**. WCS continúa preparando PKCE,
redirigiendo a KC, procesando la vuelta y escribiendo las cookies de sesión.
La librería construye la URL de entrada y escucha los avisos de WCS.

## 1. Entrada y parámetros

Ruta propuesta, servida en el mismo origen que la aplicación:

```text
/integration/ibclub/login/?step=initLogin
/integration/ibclub/login/?step=initRegister
```

| Parámetro | Uso | Regla |
|---|---|---|
| `step` | `initLogin` o `initRegister` | Obligatorio en la entrada; la vuelta de KC llega con `code` y `state` a la misma ruta |
| `referralURL` | Destino tras login/registro a página completa | Opcional; URL relativa o absoluta del **mismo origen**. Si falta o no es válida, usar `/` |
| `layout` | Variante visual de login embebido | Opcional; WCS lo reenvía a KC como `lim_layout`. Sin valor, KC muestra el login de página completa |
| `flowId` | Relacionar el aviso con el iframe que inició el flujo | Opcional para página completa; el Web Component lo añade en login embebido. Identificador opaco, sin datos de usuario |

El código de KC aportado para `LimLayout` admite exactamente `header`, `bki`
y `mmb` (en minúsculas) en `client_request_param_lim_layout`; cualquier otro
valor se ignora. WCS debe validar esos tres valores y reenviarlos sin
traducir. Los contextos de Commons se relacionan así:

| Contexto del consumidor | `layout` / `lim_layout` | Base |
|---|---|---|
| Cabecera | `header` | Aceptado por KC |
| BKI | `bki` | Aceptado por KC |
| MMB y CKI (`MMB_CKI`) | `mmb` | MMB se comparte con CKI, según la aclaración recibida |
| Confirmación de Payments tras registro | `bki` | En el primer desarrollo se usa la variante BKI; no se migra `expid_5` como variante independiente |

Los antiguos `expid_2`, `expid_3`, `expid_4` y `expid_5` de Salesforce no se
usan como valores de `lim_layout`.

Ejemplos (los valores de `referralURL` deben codificarse con `URLSearchParams`):

```text
/integration/ibclub/login/?step=initLogin&layout=header&flowId=opaque-1
/integration/ibclub/login/?step=initLogin&layout=bki&flowId=opaque-2
/integration/ibclub/login/?step=initLogin&referralURL=%2Fes%2Fes%2Fmi-iberia%2F
/integration/ibclub/login/?step=initRegister&referralURL=%2Fes%2Fes%2F
```

## 2. Estado PKCE y URL de retorno

En `dev/js/inte-modules/ibe-modules/independent/ibe_login_lim.js` ya se genera
`code_verifier`, `state` y `code_challenge` con `S256`; también se comprueba
`state` al volver y se canjea el código. Se conserva esa responsabilidad.

**Cambio requerido:** al recibir `initLogin` o `initRegister`, WCS valida
`referralURL` y guarda junto al intento PKCE el `verifier`, la URL de retorno,
`layout` y `flowId` antes de redirigir a KC. En el retorno, recupera ese
registro por el `state` devuelto y lo consume una sola vez. No debe usar el
`state` aleatorio como URL de retorno si falta el registro.

Los actuales `pkce_verifier` y `state` tienen nombres fijos en
`sessionStorage`. Dos iframes del mismo origen en la misma pestaña comparten
ese almacenamiento; si ambos inician login, uno puede sobrescribir el estado
del otro. Por eso cada intento necesita una clave propia, por ejemplo
`ib-login-pkce:${state}`. El mismo aislamiento debe aplicarse a la URL de
retorno y a `flowId`. Un fallo o cancelación limpia solo el intento afectado.

WCS debe validar de nuevo la URL de retorno al usarla y redirigir únicamente
al mismo origen. Una URL ausente o rechazada lleva a `/`. Para un iframe, la
página de retorno **permanece dentro del iframe** y avisa al padre; no navega
la aplicación anfitriona. `referralURL` no se transporta a través de la URL
de KC ni se mezcla con el `state` aleatorio.

## 3. Resultado del login

Después de canjear el código, WCS escribe las cookies `IBERIACOM_SSO_*`,
obtiene los datos de miembro y mantiene los avisos ya usados por Commons:

- **Éxito:** `IBPLUS_LOGIN` en `ib-idt-channel`, con la forma actual
  `{ type: 'IBPLUS_LOGIN', payload: { members } }`. La librería solo usa el
  tipo y relee las cookies; el perfil sigue siendo responsabilidad de Commons.
- **Resultado para el iframe:** mantener `IDENTITY_LOGIN_SUCCESS` y
  `IDENTITY_LOGIN_FAILURE` sobre `window.parent`. Añadir `flowId` a `detail`
  cuando exista, para que dos componentes en una página puedan identificar
  a cuál pertenece el aviso. La librería usa solo el fallo en el componente;
  el éxito se comunica a las apps por el contrato de sesión derivado de
  `IBPLUS_LOGIN`.
- **Fallo:** conservar `detail.payload: 'parental-control' | 'general'` y,
  si procede, el `step` diagnóstico ya existente. Los campos nuevos son
  aditivos. WCS permanece dentro del iframe y no inicia otro intento: el
  Web Component emite `ib-login-error` a la aplicación y recarga la entrada
  de WCS con un `flowId` nuevo. Nunca incluir tokens, códigos ni
  `code_verifier` en eventos.
- **Logout desde WCS:** conservar el aviso `LOGOUT` en `ib-idt-channel` para
  que las aplicaciones relean su estado.

Si el canje funciona pero falla la carga de datos de miembro, WCS debe
definir y probar un resultado coherente: sin aviso de éxito y sin cookies de
sesión aprovechables por la librería. La copia local llama a logout y emite
fallo en esa situación; se debe verificar el orden efectivo.

## 4. Cambios concretos sobre la copia local

1. En las ramas `step=initLogin` y `step=initRegister` de `ibe_login_lim.js`,
   aceptar y validar `referralURL`, `layout` y `flowId` antes de
   `initKeycloakForm`.
2. Sustituir las claves fijas `pkce_verifier` y `state` por registros separados
   por intento, recuperados con el `state` de la vuelta de KC.
3. En el callback, obtener `referralURL` del intento recuperado, no de
   `retrieveStateInfo(state)` cuando este usa `state` como alternativa.
4. Conservar `layout` y `flowId` hasta emitir el resultado; reenviar `layout`
   a KC como `lim_layout` solo si existe.
5. Añadir `flowId` al `detail` de los eventos dirigidos a `window.parent` sin
   cambiar sus nombres ni el formato de `IBPLUS_LOGIN`.

El fichero `ibe_loginIframe.js` y los componentes de Commons todavía abren
Salesforce directamente. Los equipos consumidores sustituirán esos puntos
por el Web Component; WCS no necesita instalar la librería.

## 5. Casos para aceptar el contrato

1. Login a página completa con y sin `referralURL`: vuelve al destino del
   mismo origen o a `/`.
2. Registro a página completa: conserva el destino de retorno.
3. Login embebido de cabecera, BKI y MMB/CKI: KC recibe, respectivamente,
   `header`, `bki` y `mmb`; el anfitrión recibe el resultado sin navegación
   inesperada.
4. Dos iframes inician login en la misma pestaña: cada callback encuentra su
   propio `verifier` y `state`; un error se atribuye al `flowId` correcto.
5. `state` ausente o incorrecto, `referralURL` externo y error de canje:
   rechazo seguro, limpieza del intento correspondiente y aviso de fallo.
6. El éxito publica `IBPLUS_LOGIN` tras guardar cookies; el fallo no publica
   éxito ni deja una sesión utilizable.

## 6. Confirmaciones que necesitamos de WCS y KC

- Que la ruta `/integration/ibclub/login/` sirve el script de referencia en
  los entornos donde integrarán Commons, BKI y CKI.
- Confirmar que el `LimLayout` aportado es el que usan las plantillas en los
  entornos de integración.
- Que las cookies y los avisos descritos coinciden con la configuración del
  entorno de integración, sin cambiar sus nombres actuales.
