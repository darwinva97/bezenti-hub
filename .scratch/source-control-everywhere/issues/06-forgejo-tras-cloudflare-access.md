# 06: Forgejo detrás de Cloudflare Access

**What to build:** Service token de Cloudflare Access por host de Forgejo: en Settings para el server (`accessClientId`, `accessClientSecret` con `SecretReference`) y como entradas `CF_ACCESS_CLIENT_ID`/`CF_ACCESS_CLIENT_SECRET` del Vault para los agentes. Ver la nota de diseño, «B».

**Blocked by:** 03, 04, 05

**Status:** needs-triage

- [ ] La API de Forgejo recibe las dos cabeceras. Con Access configurado, la vía `tea` no se usa.
- [ ] `git clone/push` por HTTPS recibe `http.<url>.extraHeader` vía `GIT_CONFIG_*`, solo para ese host.
- [ ] Red-first: las cabeceras nunca van a otro host que el configurado.
- [ ] Documentación de usuario: cómo crear el service token y dónde ponerlo.
