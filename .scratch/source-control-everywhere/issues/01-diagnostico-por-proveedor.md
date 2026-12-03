# 01: Diagnóstico por proveedor y entorno

**What to build:** En Source control, cada proveedor muestra, por entorno, de dónde sale su credencial y por qué falla, sin tocar credenciales. Ver la nota de diseño, «D. Diagnóstico».

**Blocked by:** ninguno

**Status:** in-progress (PR desde `makita/32-…`)

- [x] Contrato: `credentialSource` (`settings`, `secret-provider`, `environment-variable`, `cli-login`, `none`) en las cuentas de `SourceControlProviderAuth`; generaliza `environmentVariable`.
- [x] Red-first: por la vía `tea`, un 3xx de la API de Forgejo hoy cuenta como éxito; pasa a fallar con `reason: "redirected"`.
- [x] Red-first: por la vía `fj`, un 302 da `reason: "redirected"` y un detalle que nombra el host del `Location` y sugiere un proxy de acceso, en vez de «HTTP 302».
- [x] GitHub, GitLab, Bitbucket y GitCafe informan `credentialSource` con lo que ya saben.
- [x] Web y móvil muestran el origen y el último error en la fila del proveedor.
