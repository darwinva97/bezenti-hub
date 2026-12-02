# 04: `git` del server por HTTPS con el token del host

**What to build:** Los `git` que lanza el server (clonar desde Source control) reciben un `credential.<url>.helper` vía `GIT_CONFIG_*` con el token de Settings del host, solo en su entorno. Ver la nota de diseño, «A».

**Blocked by:** 03

**Status:** needs-triage

- [ ] Red-first: un clon HTTPS de un repo privado funciona en una máquina sin credential helper propio.
- [ ] Nada se escribe en `.gitconfig` ni en disco.
