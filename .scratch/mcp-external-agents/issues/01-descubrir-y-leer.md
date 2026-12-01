# 01: Spaces, entornos y lectura de archivos, con límite por Space

**What to build:** Un cliente MCP externo aprobado lista los Spaces de su User, los entornos que puede usar con su estado, y lista, busca y lee archivos del workspace de un Thread visible. Al aprobarlo se puede limitar a un Space. Ver `../design.md`, «Space limit» y «Discover and read».

**Blocked by:** —

**Status:** ready-for-agent

**Tipo:** AFK

- [ ] Contracts: `spaceId` opcional en la decisión de aprobación; `spaces` en los detalles de aprobación.
- [ ] Sesión: claim firmado `spc`; `authenticateMcpClient` lo devuelve y la puerta MCP pone `scope.spaceLimit`.
- [ ] `McpOAuth.approve`: rechaza un Space que el aprobador no ve; auditado en `mcpClient.approve`.
- [ ] Web: selector de Space y textos de cada nivel para un cliente externo.
- [ ] Tools solo para clientes externos: `t3_space_list`, `t3_environment_list`, `t3_file_list`, `t3_file_search`, `t3_file_read`; en `MCP_TOOL_RULES`.
- [ ] Red-first: los Thread agents no las ven; un cliente limitado no ve otro Space.
