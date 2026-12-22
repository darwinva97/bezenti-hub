# Design: los archivos de un Project llegan a todo su Space (issue #31, puntos 2 y 3)

Status: needs-triage (decisiones abiertas al final; no se implementa hasta tener respuesta)
Issue: darwinva97/bezenti-hub#31. El punto 1 (mensaje `environment_unusable`) ya está en #34.
Base: `main` `9e5628cfbaa`.

## Lo que ya hay (revisado en el código)

- **Quién sirve a qué Space** (`sandboxSpace.servesSpace`, docs/internals/sandboxes.md, «Moving a
  Project to another Space»): una máquina personal sirve a cualquier Space en el que esté su dueño.
  Por eso el Thread del caso real **no** sale en `needsEnvironment` del plan de mover y no se
  libera. Sigue en la máquina de su dueño, y nadie más la puede usar (`EnvironmentRegistry.usableBy`).
- **Mover un Thread** (`thread.move`, hub-thread-store/08): lo puede quien puede continuar el
  Thread, y eso es solo su dueño (`AccessPolicy`, `thread.continue` → `not-yours`; tampoco el
  Owner). El destino descarga el último checkpoint del repositorio del Hub.
- **El diálogo de mover un Project** (`ProjectMoveDialog.tsx`) ya ofrece, después de mover, llevar
  los Threads de `needsEnvironment` al Sandbox del destino, uno por uno, con `ifRunning: "stop"`.
- **El repositorio del Hub por Project** recibe cada checkpoint: lo versionado y lo no versionado
  que no está ignorado, sin archivos sin seguimiento de más de 50 MiB y sin las carpetas de
  dependencias (`CheckpointExclusions.ts`, hub-thread-store/16). Compacta y guarda disco libre (17).
- **Checkouts nuevos** (sandboxes/14): una máquina sin checkout del Project lo clona de
  `refs/t3/project/`, la copia del checkout del propio Hub. Solo el Hub escribe ahí; las máquinas
  del Space solo leen. Una máquina que ya tiene checkout no vuelve a mirarlo. Por eso el Sandbox
  del caso real solo tiene `README.md` y `assets/`.

## Punto 2: al mover un Project, ofrecer llevarse sus Threads

**Qué cambia**

- `ProjectMovePlan` gana `personalMachine: ProjectMovePlanThread[]`. Son los Threads cuya máquina
  es personal y sirve al destino solo porque su dueño está ahí. Cada uno lleva `mine: boolean`
  (si el que mueve es su dueño). Es aditivo, con default `[]` para un Hub anterior, como `vaultsLost`.
  - El nombre de la máquina solo va si quien mueve la puede ver (hoy: si es suya). Si no,
    «a personal machine».
- El diálogo los enumera en su propia sección, «These Threads stay on a personal machine; others in
  <Space> won't reach their files».
  - **Los míos:** se marcan para moverlos, desmarcables uno por uno, con un selector de entorno de
    destino entre los que el Space puede usar (Sandbox, máquinas dedicadas, la Hub machine si corre
    agentes). Al confirmar se mueve el Project y después cada Thread marcado con el `thread.move`
    de hoy. Uno que falla se lista, igual que ahora.
  - **Los de otros:** solo se enumeran, «only <dueño> can move it». Se respeta `not-yours`: nadie
    mueve archivos ajenos.
  - Un Thread con turno en marcha: la mudanza del Project ya los para (`stopThreads`). El
    `thread.move` posterior usa `ifRunning: "wait"`, que no corta nada nuevo.
  - El mismo selector de destino sustituye el «move them all to <Sandbox>» de `needsEnvironment`.
    Hoy solo sabe ir al Sandbox.
- **La marca en la lista.** El cliente ya sabe qué entornos puede usar quien mira. Un Thread cuyo
  entorno no está entre ellos muestra «On a machine you can't use» en la fila y en la cabecera. Al
  dueño, en un Project de un Space con más gente, se le muestra «Only you can reach these files» con
  la acción «Move…». Se calcula en el cliente, sin datos nuevos por el cable y sin nombrar la máquina.
- **Prestar una máquina a un Space** con Threads del prestador en su lado personal: no se ofrece
  nada extra (ver decisión 6). La marca de arriba basta para que nadie se tope con el error sin
  contexto.

**Quién puede:** quien hoy puede mover el Project. Para mover cada Thread, solo su dueño.
**Cómo se deshace:** mover el Thread de vuelta (`thread.move` a la máquina personal).
**Audit:** sin acciones nuevas; `project.move` y cada `thread.move` ya se auditan.
**Superficies:** web y desktop (diálogo y marca). Móvil: solo la marca (no tiene el diálogo de
mover Project). MCP: sin cambios.

## Punto 3: «Share files with the Project», sin GitHub

### Modelo

Cada Project gana una línea de **archivos compartidos** en el repositorio del Hub:
`refs/t3/shared/main`. Es una rama git normal, con un commit por cada vez que alguien comparte.

- **Solo el Hub la escribe**, tras una RPC autorizada. Ninguna máquina tiene permiso de push ahí
  (igual que `refs/t3/project/`). La leen las máquinas que hoy leen `refs/t3/project/`.
- **Compartir no sube nada nuevo.** El estado de los archivos de un Thread ya está en el Hub: es su
  último checkpoint. Compartir sube primero un checkpoint final, como hace `thread.move`, y después
  el Hub crea un commit con **el árbol de ese checkpoint** y con padre la punta actual de
  `refs/t3/shared/main`. Lo hace con `commit-tree` sobre objetos que ya tiene y un
  `update-ref <nuevo> <viejo>` atómico. No hace falta GitHub ni ningún remoto del usuario, y no se
  copian blobs.
- **Un Thread nuevo del Project**, de cualquier miembro y en cualquier entorno del Space, arranca
  desde la línea compartida si existe (ver decisión 4 para el «cómo»):
  - en una máquina sin checkout, el clon desde el Hub hace checkout de `refs/t3/shared/main` en vez
    del HEAD del Hub;
  - en una máquina con checkout, el Thread trabaja en un worktree nuevo con base en
    `refs/t3/shared/main`, que se trae con un fetch. El checkout raíz de esa máquina no se toca.
- **Traer a un Thread abierto («Pull shared files»)**, siempre explícito: la máquina del Thread
  descarga la punta compartida y la aplica sobre el workspace con una fusión de tres vías. La base
  es la última punta que ese Thread compartió o trajo. Antes de aplicar se captura un checkpoint,
  así que deshacer el último turno deshace el pull.

### Qué viaja (ignorados y secretos)

- Lo mismo que un checkpoint, ni más ni menos: lo versionado y lo no versionado que no está
  ignorado. **Nada ignorado** (`.env` en `.gitignore`, `node_modules`, builds). Las carpetas de
  dependencias por defecto y los archivos sin seguimiento de más de 50 MiB tampoco.
- **Secretos no ignorados.** Antes de compartir, el Hub revisa los archivos que cambian respecto
  a la punta compartida:
  - rechaza los nombres típicos de secreto (`.env`, `.env.*` salvo `.env.example`, `*.pem`, `*.key`,
    `id_rsa*`, `*.p12`, `.npmrc`, `.netrc`) aunque no estén ignorados;
  - rechaza un archivo que contenga un valor de un Secret de un Vault que ese Thread recibió (el
    mismo conjunto que usa su masker).

  El rechazo nombra el archivo y dice «Add it to .gitignore or remove it, then share again». No hay
  botón de «compartir igual» (decisión 3).

- El diálogo de compartir enseña primero el resumen: archivos añadidos, cambiados y borrados
  respecto a lo compartido, y lo que se queda fuera (el informe `skipped` del checkpoint).

### Conflictos y compartidos a medias

- **Compartir es compare-and-swap.** Si la punta compartida ha cambiado desde la última que el
  Thread compartió o trajo, se rechaza: «<Persona> shared files since you last pulled. Pull them
  first.». Es como un push no fast-forward de git. Nunca se pisa en silencio y el Hub nunca fusiona.
- **La fusión se hace siempre en el workspace del Thread** (el pull). Ahí la ve su dueño y la puede
  resolver su agente. Con conflictos, el pull no escribe nada y lista los archivos. Las opciones son
  resolverlos (el agente puede) o «Pull into a new Thread», que arranca un Thread limpio desde lo
  compartido.
- **A medias no existe en el Hub**: el commit y el `update-ref` son un único paso atómico. Si falla
  la subida del checkpoint final (máquina apagada o sin red), compartir no empieza. No se comparte
  un checkpoint viejo sin decirlo: el diálogo dice cuál es, como `thread.move` con el origen offline.
- **Un pull a medias** no deja nada a medias: se aplica en un índice temporal y solo se escribe al
  workspace si no hay conflictos. Si el proceso muere, el checkpoint previo lo restaura.

### Límites de tamaño

- Por archivo: los de checkpoint (50 MiB sin seguimiento; los versionados siempre).
- Por compartido: compartir no añade blobs, pero un pull mueve la diferencia. Se rechaza si los
  archivos que cambian suman más de **256 MiB** o más de **20.000 archivos** (constantes,
  decisión 5).
- El disco: el mismo suelo del Hub (`max(512 MiB, 5 %)` libre, 507) se aplica a la subida del
  checkpoint final.

### Quién puede

- **Compartir los archivos de un Thread:** El dueño del Thread, si puede continuarlo (`thread.continue`), en un Space donde es Member o Admin. No un Guest. Ni el Owner ni un Admin comparten el Thread de otro.
- **Traer lo compartido a un Thread:** El dueño del Thread (`thread.continue`).
- **Ver el historial de compartidos:** Quien ve el Project.
- **Deshacer un compartido:** Quien lo hizo, y los Admins del Space (y el Owner).
- **Desactivar la línea compartida:** Admins del Space (y el Owner), con `project.manage`.

- **Agentes:** compartir no se expone por MCP ni a tareas programadas en esta primera versión.
  Decidir qué se comparte con otras personas es de un humano (decisión 7). Traer sí puede ser una
  herramienta MCP más adelante.
- **Puertas:** dos RPC nuevas, `projects.shareThreadFiles` y `projects.undoSharedFiles`, más
  `threads.pullSharedFiles` en el executor. Van al barrido de `DoorRules` y `RpcAuthorization`.
  Quien no ve el Project o el Thread recibe not-found.

### Cómo se deshace

- **Deshacer un compartido** crea un commit nuevo cuyo árbol es el del anterior. No se reescribe la
  rama: quien ya lo trajo puede traer el deshacer, y la historia queda.
- **Desactivar** borra `refs/t3/shared/main` (un Admin). Los Threads nuevos vuelven a arrancar desde
  el checkout del Hub. Los objetos se quedan hasta que la poda de plans-and-limits/06 los quite.
  Volver a activarla empieza una línea nueva.
- **Para quien trajo:** deshacer el último turno restaura el checkpoint previo al pull.
- **Verlo:** Project settings › «Shared files». Lista quién compartió, cuándo, desde qué Thread y
  cuántos archivos, con «Undo» para quien puede. Cada Thread muestra en su timeline «Shared files
  with the Project» o «Pulled shared files».

### Audit log

Acciones nuevas en `AUDIT_ACTIONS`, con su etiqueta en `AUDIT_ACTION_LABELS`:

- `project.files.share`: `projectId`, `threadId`, `commit`, `added`, `changed`, `removed`, `bytes`.
- `project.files.share.refused`: el mismo detalle más `reason` (`secret-name`, `secret-value`,
  `too-large`, `stale`). Sin el nombre ni el contenido del archivo: el valor ni se lee ni se repite.
- `project.files.undo`: `projectId`, `commit`, `revertedCommit`.
- `project.files.disable`: `projectId`.

El pull no se audita: lo hace el dueño en su propio Thread y queda en su timeline.

### Aislamiento

- La ruta git sigue con su regla: un Sandbox solo lee repositorios de su Space, y nadie escribe
  `refs/t3/shared/`. Mover el Project de Space mueve su línea compartida con él. El Space de
  origen deja de leerla porque la regla es por Project y Space.
- Compartir lo pide un User por RPC, nunca una máquina. El lado personal de una máquina prestada no
  gana ningún acceso nuevo, ni el Sandbox lo gana al lado personal. Los archivos solo pasan del
  personal al Space cuando su dueño pulsa «Share» y ve el resumen.
- Un Thread de otro Space nunca lee ni escribe la línea de este Project.

### Superficies

- Web y desktop: botón en el menú del Thread y en el panel Files («Share with Project…»), pull en
  el mismo menú, sección en Project settings, marca en el timeline.
- Móvil: compartir y traer desde el menú del Thread (lógica en `client-runtime`), sin historial al
  principio.
- Proveedores: no depende del proveedor (es git en el workspace).
- Docs: sección en `docs/user/` y una nota en `docs/internals/overview.md` sobre `refs/t3/shared/`.

### Pruebas (rojo primero, testkit «Hub con Environments», git real)

- Tras compartir, un Thread nuevo de otro miembro en otro entorno (Sandbox con checkout previo)
  ve los archivos.
- Lo ignorado y un `.env` no ignorado no viajan; un valor de Vault en un archivo rechaza.
- Dos Threads que comparten desde la misma punta: el segundo es rechazado con `stale`. Tras el pull
  sin conflicto, comparte. Con conflicto, el pull no escribe nada.
- Deshacer deja el árbol anterior. Desactivar vuelve al checkout del Hub.
- Ninguna máquina escribe `refs/t3/shared/` (Owner, Admin, Member, Guest, Sandbox). El Sandbox de
  otro Space no la lee.
- Puertas: not-found para quien no ve el Thread; `not-yours` para compartir un Thread ajeno.

## Orden propuesto

1. Punto 2 (pequeño, sin migración): `personalMachine` en el plan, selector de destino y marca en
   la lista. Una rama.
2. Punto 3a: línea compartida, compartir, deshacer, desactivar y audit. Los checkouts nuevos parten
   de ella.
3. Punto 3b: pull, worktree desde lo compartido para Threads nuevos en máquinas con checkout, y
   móvil.

## Decisiones que necesitan respuesta

1. **Un Admin no comparte ni mueve el Thread de otro**, solo deshace o desactiva. Así se mantiene
   `not-yours`. ¿Vale, o un Admin debe poder compartir el Thread de un miembro que se fue?
2. **Una sola línea compartida por Project** (`main`). La alternativa es una por persona o por
   rama, que es más flexible pero obliga a elegir de cuál parte un Thread nuevo. Recomiendo una.
3. **Secretos:** rechazo duro por nombre y por valor de Vault, sin «compartir igual». ¿Vale, o se
   permite forzar `.env.local` y similares con confirmación?
4. **Thread nuevo en una máquina que ya tiene checkout:** con línea compartida, por defecto arranca
   en un worktree nuevo desde ella. La alternativa es actualizar el checkout raíz de esa máquina,
   que puede pisar trabajo a medias de otros Threads en modo raíz. Recomiendo el worktree.
5. **Límites:** 256 MiB y 20.000 archivos de diferencia por compartido, como constantes. ¿Valen
   esos números, o tienen que ser un ajuste del Owner?
6. **Prestar una máquina a un Space** con Threads del prestador en su lado personal: solo la marca,
   sin oferta de mover al prestar. ¿Vale?
7. **Agentes:** sin herramienta MCP para compartir en la primera versión (pull sí, más adelante).
   ¿Vale?
8. **Guests:** no comparten. ¿Vale?
