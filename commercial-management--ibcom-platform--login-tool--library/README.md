# Librería de login de Iberia Club

Librería TypeScript sin framework para leer y renovar la sesión compartida de
Iberia Club. WCS inicia el login, prepara PKCE, procesa la respuesta de
Keycloak y escribe las cookies. Las aplicaciones consumen este paquete; WCS no.

## Desarrollo local

```sh
npm ci
npm run check:format
npm run type-check
npm run lint
npm run test:unit
npm run build
```

El paquete publica dos entradas: `@iberia/login-tool` para funciones y
`@iberia/login-tool/components` para registrar `<ib-login-frame>`.

## Ejemplo

```ts
import {
  getSessionHeaders,
  getSessionInfo,
  onSessionChange,
  refreshSessionIfNeeded,
} from '@iberia/login-tool';
import '@iberia/login-tool/components';

const session = await getSessionInfo();
const unsubscribe = onSessionChange((nextSession) => {
  // Actualizar únicamente el estado de sesión de la aplicación.
});

await refreshSessionIfNeeded();
const headers = await getSessionHeaders({ salesforce: true });
```

```html
<ib-login-frame variant="header"></ib-login-frame>
<ib-login-frame variant="embedded" context="BKI"></ib-login-frame>
<ib-login-frame variant="embedded" context="MMB_CKI"></ib-login-frame>
```

Payments usará `context="BKI"` también en la confirmación posterior al
registro. La variante heredada `BKI_RG` queda fuera del primer desarrollo.

## Pendiente antes de integrar o publicar

- WCS debe aplicar el [contrato de integración](docs/contrato-wcs-login.md):
  `referralURL`, estado PKCE por intento y `flowId` en los errores del iframe.
- Backend debe confirmar `client_id`, endpoint, CORS y formato de la respuesta
  de refresco en cada entorno.
- Arquitectura debe decidir el contrato de `logout()`. La función no se exporta.
- Hay que confirmar la cuenta, los permisos y el flujo de CodeArtifact. El
  disparador de publicación por release permanece deshabilitado.

El [contrato público](docs/contrato-publico-login.md) y la
[propuesta de diseño](docs/diseno-libreria-login.md) explican el alcance y las
decisiones abiertas. Los puntos pendientes están marcados con `TODO` en código.
