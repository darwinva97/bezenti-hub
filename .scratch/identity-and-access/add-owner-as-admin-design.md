# Un Admin añade al Owner como Admin de su Organization

Sigue a `owner-membership-design.md` (issue #18): el Owner ya es Admin de la Organization que crea y
puede entrar a otra con una Invitation. Falta el camino corto. Los Admins piden que el Owner les
ayude a configurar su Organization como un Admin más, y hoy no pueden: solo el Owner invita Admins.
Tampoco el Owner entra sin Invitation a una Organization que ya existía antes de #18.

## Qué cambia

- Acción nueva en `AccessPolicy`: `membership.addOwner`, sobre una Organization.
- Puerta nueva `POST /api/spaces/:spaceId/members/owner` (`spaces.addOwner`), que llama a
  `MembershipService.addOwner`. Sin payload: el destino es siempre el Owner, nunca otro User.
  - Sin membership: la crea con rol Admin.
  - Con membership de Member o Guest: la sube a Admin.
  - Ya Admin, o con una membership que gestiona un grupo de Keycloak: se rechaza.
- `MemberList.canAddOwner` dice a web y móvil si mostrar el botón en Members: «Add the Owner as
  Admin» para un Admin, «Join as Admin» para el Owner.
- Acción de auditoría nueva `membership.addOwner` (detalle `from`: el rol anterior, si lo había).

El Owner no recibe ningún permiso que no tuviera sobre la Organization salvo los que piden una
membership guardada (decidir préstamos, aparecer en Members). Como cualquier Admin, sin passkey ni
app de autenticación actúa como Member hasta añadir una. No se le cierran sesiones: que otro User
pueda cerrar las sesiones del Owner sería peor que lo que se gana.

## Quién puede

- Un Admin de la Organization (con factor fuerte, como para todo lo de Admin), si no está archivada.
- El Owner mismo, en cualquier Organization no archivada.
- Nadie más: Member y Guest reciben la negativa de rol; quien no ve la Organization, «no existe».

No abre que un Admin nombre a otros Admins: eso sigue siendo solo del Owner.

## Cómo se deshace

El Owner sale de la Organization (`membership.leave`). Nadie salvo el Owner cambia o quita a un
Admin, así que quien lo añadió no lo quita. Añadir y salir quedan en la auditoría de la Organization.

## Fuera de alcance

Una migración que añada al Owner a las Organizations existentes: con el botón basta.
