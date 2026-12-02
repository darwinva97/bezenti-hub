# 05: Credenciales de forja del Vault para los procesos del agente

**What to build:** Cuando el `secretEnv` de un proceso trae las entradas reconocidas (`GH_TOKEN`, `GITLAB_TOKEN`/`GITLAB_HOST`, `FORGEJO_TOKEN`/`FORGEJO_URL`), `SecretDelivery` añade el credential helper de `git` vía `GIT_CONFIG_*`. Ver la nota de diseño, «A».

**Blocked by:** decisiones 2 y 3 de la nota

**Status:** needs-triage

- [ ] Red-first: `git push` por HTTPS desde la terminal de un Thread funciona con solo el token en el Vault.
- [ ] Un `GIT_CONFIG_*` que ya traiga el proceso no se pisa: se añade después.
- [ ] Sin entradas reconocidas, el entorno no cambia.
- [ ] `DoorRules`: ningún módulo nuevo lee valores del Vault.
