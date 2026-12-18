# Extensión de Chrome del Hub (issue #63, segunda parte)

La primera parte (#64) ya sirve la lista de modelos donde la piden los clientes externos. Esta nota
cubre la extensión: un agente que opera el navegador con un provider configurable, pensado para
usarse con una Access key del Hub.

## Qué hace

- Panel lateral (`side_panel`) con un chat. El usuario escribe una tarea; el modelo responde con
  llamadas a herramientas que la extensión ejecuta en la pestaña activa: leer el texto y los
  elementos interactivos de la página, hacer clic, escribir, desplazarse, navegar. Cada paso se
  muestra en el panel; el usuario puede pararlo en cualquier momento.
- Configuración mínima en la página de opciones: **base URL** y **clave**, más la forma de la API
  (Anthropic u OpenAI). Para el Hub, la base URL es la que muestra Settings → Access keys →
  «Other clients» (`<hub>/api/ai/anthropic` o `<hub>/api/ai/openai/v1`). Sin hostnames en el código.
- Con base URL y clave, **Fetch models** pide `GET <base>/v1/models` (Anthropic) o
  `GET <base>/models` (OpenAI) y deja elegir uno. Con una Access key, la lista es solo lo que la
  clave puede usar (#64).
- Cualquier otro provider compatible con OpenAI o Anthropic funciona igual: la extensión no sabe
  nada del Hub más allá de esas dos formas.
- Vive en el repositorio como un directorio sin build (`apps/browser-extension/`, JavaScript plano
  y un `manifest.json`) que se carga «unpacked». No entra en el workspace ni en el bundle del Hub.

## Permisos del manifest

- `permissions`: `storage`, `sidePanel`, `activeTab`, `scripting`.
- Sin `host_permissions` fijos. `optional_host_permissions: ["https://*/*", "http://*/*"]`, y al
  guardar la configuración se pide con `chrome.permissions.request` **solo el origen de la base
  URL**. Al cambiarla se retira el permiso del origen anterior.
- Las páginas se operan con `activeTab` + `scripting`: solo la pestaña en la que el usuario abrió
  el panel, mientras siga en ese origen. Si la tarea navega a otro sitio, la extensión pide ese
  origen (diálogo de Chrome) antes de seguir; nunca `<all_urls>` permanente.
- Las peticiones al provider salen del service worker con permiso de host, así que no hace falta
  CORS en el gateway ni una regla nueva en `DoorRules`: el servidor no cambia en esta parte.

## La clave

- Se guarda solo en `chrome.storage.local` de la extensión (no en `storage.sync`, que la subiría a
  la cuenta de Google). Nunca va a `console`, a mensajes de error ni a la página operada: los
  content scripts no la reciben.
- Solo se envía a la base URL configurada, en la cabecera de su forma (`x-api-key` para Anthropic,
  `Authorization: Bearer` para OpenAI), nunca en la URL. Cambiar la base URL borra la clave.
- **Forget key** en opciones la borra; desinstalar la extensión borra su almacenamiento.

## Cómo se revoca y qué ve el dueño de la clave

- Quien gestiona el Space revoca la Access key en Settings → AI accounts → Access keys (o la deja
  caducar). Desde la petición siguiente el gateway responde 401 en la forma de la API, la extensión
  muestra ese mensaje tal cual y para la tarea. No hay nada que revocar en la extensión.
- El uso cuenta en la clave: Settings → AI accounts → Usage la muestra como «Access key: <label>»,
  con peticiones, tokens, modelo y último uso, con sus topes. El Hub guarda recuentos y tokens, no
  el contenido: el texto de las páginas que la extensión manda al modelo pasa por el gateway hacia
  la AI account, pero no queda en la base del Hub.
- Riesgo a decir en la UI de la extensión: lo que el agente lee de una página se envía al provider.
  El panel lo avisa antes de la primera tarea.

## Cómo se deshace

- Es un directorio nuevo sin dependencias del resto: borrarlo lo revierte. No hay migraciones ni
  rutas nuevas.

## Decisiones

1. Directorio sin build ni workspace (`apps/browser-extension/`): no entra en el typecheck; las
   pruebas de `provider.js` corren en el proyecto raíz de Vitest, y fmt y lint lo cubren como al
   resto.
2. Sin CORS en el gateway: la extensión no lo necesita. Se añade si un cliente de página web lo
   pide.
3. Sin el permiso `tabs`: Chrome oculta la URL de una pestaña en sitios sin acceso, así que la
   tarea recuerda la última URL que leyó o abrió para saber qué sitio pedir.
