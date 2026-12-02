# 01: Spaces, entornos y lectura de archivos, con límite por Space

**What to build:** Un cliente MCP externo aprobado lista los Spaces de su User, los entornos que puede usar con su estado, y lista, busca y lee archivos del workspace de un Thread visible. Al aprobarlo se puede limitar a un Space. Ver `../design.md`, «Space limit» y «Discover and read».

**Blocked by:** —

**Status:** done (PR pending review)

**Tipo:** AFK

- [x] Contracts: `spaceId` opcional en la decisión de aprobación; `spaces` en los detalles de aprobación.
- [x] Sesión: claim firmado `spc`; `authenticateMcpClient` lo devuelve y la puerta MCP pone `scope.spaceLimit`.
- [x] `McpOAuth.approve`: rechaza un Space que el aprobador no ve; auditado en `mcpClient.approve`.
- [x] Web: selector de Space y textos de cada nivel para un cliente externo.
- [x] Tools solo para clientes externos: `t3_space_list`, `t3_environment_list`, `t3_file_list`, `t3_file_search`, `t3_file_read`; en `MCP_TOOL_RULES`.
- [x] Red-first: los Thread agents no las ven; un cliente limitado no ve otro Space.
