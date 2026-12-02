# 02: CLIs de forja gestionadas en las máquinas unidas

**What to build:** El server de una máquina unida descarga `gh`, `glab` y `tea` fijados por sha256 a `<T3CODE_HOME>/tools/source-control/`, sin sudo, si no están ya en la máquina. Ver la nota de diseño, «C».

**Blocked by:** decisión 4 de la nota

**Status:** needs-triage

- [ ] Un solo manifiesto de versiones y sha256 lo leen `source-control-clis.sh` y el server. Un test falla si divergen.
- [ ] Red-first: un sha256 que no coincide no deja binario instalado.
- [ ] El directorio entra en el `PATH` del discovery y de los procesos del agente. Una CLI de la máquina tiene prioridad.
- [ ] El diagnóstico (01) muestra la ruta y la versión usadas.
