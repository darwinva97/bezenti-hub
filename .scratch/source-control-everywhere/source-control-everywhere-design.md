# Diseño: Source control listo en todos los entornos (partes 2–4 de #32)

Issue: darwinva97/bezenti-hub#32. La parte 1 (`gh`, `glab` y `tea` fijados por sha256 en las imágenes del Hub y del Sandbox) entró con #33 (`apps/server/sandbox-image/source-control-clis.sh`).
Tickets: `issues/`. Las preguntas de la sección «Decisiones abiertas» bloquean los tickets que tocan credenciales (03–06). El 01 y el 02 no tocan credenciales.

## Estado actual (leído del código)

Hay **dos consumidores** de credenciales de forja, y hoy no comparten nada:

1. **Las funciones del server** (discovery, listas de pull requests, clonar, el `watch_pull_request` de Makita). Leen `ServerSettings.sourceControlHosts`: un registro por máquina que solo edita el Owner (`serverUpdateSettings` está en `INSTALLATION_RPC_METHODS`). No conocen ni el Space ni el Project: no hay `spaceId` en `apps/server/src/sourceControl` ni en `source-control-core`.
   - GitHub: token de Settings por host (admite `SecretReference`), `GH_TOKEN`/`GITHUB_TOKEN` del entorno del server o `gh auth token` (`GitHubCredentials.ts`).
   - Bitbucket y GitCafe: token de Settings o variables del entorno del server.
   - GitLab: solo el login de `glab` (`GitLabCli.ts`). Forgejo: solo las claves de `fj` o el login de `tea` (`ForgejoCli.ts`). Ninguno de los dos tiene campo de token en Settings.
   - `git` por HTTPS: el server no inyecta credenciales. Depende del credential helper de la máquina y desactiva los prompts (`GitVcsDriverCore.ts`).
2. **Los procesos del agente** (el agente ejecuta `gh pr create` o `git push` en su terminal). Ya reciben las entradas del Vault del Space y del Project como `secretEnv` (`SecretDelivery`, `EffectiveVaults`). Un `GH_TOKEN` en el Vault ya funciona hoy para `gh`. Falta `git push` por HTTPS: nada conecta el token con un credential helper.

Diagnóstico: el discovery ya va por entorno (el cliente lo pide por `environmentId`) y trae versión, `auth.status`, `auth.detail` y, en GitHub, `environmentVariable`. Por la vía `tea`, `ForgejoCli.ts` solo trata como fallo un status ≥ 400, así que un 302 de Cloudflare Access cuenta como éxito. Por la vía `fj` sale «HTTP 302» genérico.

## Propuesta

### A. Credenciales: cada consumidor tiene su propia fuente

- **Funciones del server → Settings del Owner, por máquina.** GitLab y Forgejo ganan el mismo campo `tokens` por host que ya tiene GitHub. Ese campo acepta `SecretReference`, así que el valor puede vivir en un Secret provider (spec `vault-variables-and-providers`, ticket 15) y rotarse sin tocar la máquina. Los drivers lo usan antes que el login de la CLI: GitHub lo inyecta como `GH_TOKEN` a `gh` y GitLab como `GITLAB_TOKEN`+`GITLAB_HOST` a `glab`. Forgejo llama a la API él mismo, como ya hace la vía `fj`, sin depender de `tea login`.
  - **No** se lee el Vault de un Space desde las funciones del server. Una máquina sirve a varios Spaces, y estas funciones actúan por la máquina, no por un Space. Elegir un Space rompería el aislamiento: el token de un Space respondería a otro.
- **Procesos del agente → Vault del Space/Project, como hoy.** Se añaden nombres de entrada reconocidos: `GH_TOKEN`, `GITLAB_TOKEN` (+ Variable `GITLAB_HOST`), `FORGEJO_TOKEN` + Variable `FORGEJO_URL`. Cuando el `secretEnv` entregado los trae, `SecretDelivery` añade `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n` con un `credential.<url>.helper` que lee el token del entorno (`gh auth git-credential`, o un helper de una línea que imprime `username`/`password` desde la variable). Nada se escribe en `.gitconfig` ni en disco, y cambiar el valor en el Vault vale desde el siguiente proceso.
- **`git` lanzado por el server** (clonar desde Source control): el mismo `GIT_CONFIG_*`, con el token de Settings del host, solo en el entorno de ese proceso.

### B. Forgejo detrás de Cloudflare Access

- Dos campos nuevos por host de Forgejo en Settings: `accessClientId` (no secreto) y `accessClientSecret` (secreto, admite `SecretReference`).
- `requestFj` añade `CF-Access-Client-Id`/`CF-Access-Client-Secret`. Con Access configurado, la vía `tea` no se usa (no acepta cabeceras): el server llama a la API con el token de Settings.
- `git` por HTTPS: `http.<url>.extraHeader` vía `GIT_CONFIG_*`, tanto en los `git` del server (desde Settings) como en los procesos del agente (desde las entradas `CF_ACCESS_CLIENT_ID`/`CF_ACCESS_CLIENT_SECRET` del Vault, junto a `FORGEJO_URL`).
- Bypass por IP en Cloudflare: descartado como mecanismo del producto (las máquinas con IP dinámica no encajan). El Owner puede usarlo por su cuenta.

### C. CLIs en máquinas unidas

- Un instalador gestionado, con el patrón de `CodexInstallation.ts`: `<T3CODE_HOME>/tools/source-control/<cli>/<version>/`, verificación sha256 y sin sudo. Las versiones y los sha256 salen de **una sola tabla**: el script de las imágenes y el server leen el mismo manifiesto, y un test falla si divergen.
- El server antepone ese directorio al `PATH` del discovery y de los procesos del agente. Si la CLI ya está en la máquina, se usa la de la máquina.
- «Se actualizan solas» significa subir el pin en el repo: un commit con nueva versión y nuevos sha256. Nunca «latest» en tiempo de ejecución, porque no hay sha256 conocido contra el que verificar.

### D. Diagnóstico

- `credentialSource` por cuenta en el contrato de discovery: `settings`, `secret-provider`, `environment-variable`, `cli-login` o `none`. Generaliza el `environmentVariable` actual de GitHub.
- Un 3xx de la API de una forja se clasifica como `reason: "redirected"`, con el detalle «The server redirected to a sign-in page (<host del Location>). It may be behind an access proxy such as Cloudflare Access.». Vale para `fj` y para `tea`, y la vía `tea` deja de contar un 3xx como éxito.

## Quién puede hacerlo

- Tokens y cabeceras de Access en Settings: solo el Owner, como hoy (`INSTALLATION_RPC_METHODS`). Sin puertas nuevas.
- Entradas del Vault: quien ya puede editar ese Vault (Owner o Admin del Space). La entrega no cambia de reglas: solo añade `GIT_CONFIG_*` derivado de entradas que el proceso ya recibe.
- Instalar CLIs en una máquina: automático al arrancar el server de la máquina. No hay acción de usuario y no se necesita puerta.

## Cómo se deshace y cómo se ve

- Borrar el token de Settings o la entrada del Vault: el driver vuelve al login de la CLI y el diagnóstico lo muestra como `cli-login` o `none`.
- Las CLIs gestionadas se borran con su directorio. El diagnóstico muestra la ruta y la versión de la que se usa.
- Auditoría: los cambios de Settings ya se auditan, y los valores nunca aparecen. Los tokens viajan solo en el entorno del proceso y se enmascaran en el historial como cualquier `secretEnv`.

## Decisiones abiertas (para el Owner)

1. **¿Vale la separación de A?** Las funciones del server usan tokens de Settings por máquina (opcionalmente un Secret provider), y solo los procesos del agente usan el Vault del Space. La alternativa, un Source control por Space, es un rediseño grande: Settings, discovery y Makita pasarían a ser por Space.
2. **Nombres de entrada reconocidos en el Vault** (`GH_TOKEN`, `GITLAB_TOKEN`/`GITLAB_HOST`, `FORGEJO_TOKEN`/`FORGEJO_URL`, `CF_ACCESS_CLIENT_ID`/`CF_ACCESS_CLIENT_SECRET`), ¿o un tipo de entrada explícito «credencial de forja» con su host? Propongo los nombres: no hace falta UI nueva.
3. **¿El helper de `git` para los agentes se activa siempre** que el Vault trae el token, o lo activa una opción por Vault?
4. **CLIs en máquinas unidas: ¿instalación automática al arrancar o bajo demanda** («Install» en la página de la máquina)? Propongo automática, solo si falta la CLI.
5. **`tea` o `fj`** como CLI de Forgejo en todas partes. Con B, la API ya no depende de ninguna. Propongo mantener `tea` solo para que la usen los agentes.
