# Listar los Personal spaces ajenos: ajuste del Owner, apagado por defecto (issue #27)

## Qué cambia

- Tabla nueva de una fila, `platform_settings` (migración 179), con
  `list_others_personal_spaces INTEGER NOT NULL DEFAULT 0`. Instalación nueva y existente: apagado.
- `SpaceDirectory.view` solo añade los Personal spaces ajenos al Owner cuando el ajuste está
  encendido. Con él apagado el servidor ni los consulta: el cliente no recibe sus nombres. Web y
  móvil leen la misma vista, así que el selector de ambos sigue al servidor.
- Contrato `PlatformSettings { listOthersPersonalSpaces }` y dos puertas en el grupo
  `installationUsers`: `GET` y `POST /api/installation/platform-settings`.
- Web: un switch «List other Users' Personal spaces» en Platform → Users. Al guardar, el selector
  se recarga.

## Quién puede

- `AccessPolicy` `platformSettings.manage` sobre la Installation: solo el Owner. Cualquier otro
  recibe el mismo 403 que en Users (puerta `OWNER` de `DoorRules`), más los scopes de acceso
  (`access:read` para leer, `access:write` para cambiar). Sin RPC de WS ni herramienta MCP, como
  Users y Sign-in.

## Qué no cambia

- Abrir un Personal space ajeno por enlace directo sigue igual: el ajuste solo decide el listado,
  no el acceso (`AccessPolicy` no cambia). Es «solo por enlace» y de solo lectura, como hoy.
- Las Organizations que el Owner ve sin ser Member quedan fuera (pregunta abierta del issue).

## Cómo se deshace

- El Owner lo vuelve a encender en el mismo switch. Cada cambio escribe
  `platform.settings.update` en el audit (`detail.listOthersPersonalSpaces`), con su etiqueta en
  `AUDIT_ACTION_LABELS`.
