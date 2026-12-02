# 03: Tokens de host en Settings para GitLab y Forgejo

**What to build:** GitLab y Forgejo ganan el campo `tokens` por host que ya tiene GitHub, con `SecretReference`. Los drivers lo usan antes que el login de la CLI. Ver la nota de diseño, «A».

**Blocked by:** decisión 1 de la nota

**Status:** needs-triage

- [ ] `glab` recibe `GITLAB_TOKEN` y `GITLAB_HOST` solo en el entorno de su proceso.
- [ ] Forgejo con token de Settings llama a la API desde el server (como la vía `fj`), sin `tea login`.
- [ ] Red-first: el token nunca aparece en logs, errores ni en el discovery.
- [ ] Cambiar la referencia en el Secret provider se refleja tras «Refresh» sin reiniciar.
