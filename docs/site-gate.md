# Shared password for outside visitors

Visitors from outside the house see `/enter` and need the shared password before
any page loads. Visitors on the home network skip it. The password is separate
from site accounts: Clerk sign-in still works as before, once a visitor is in.

## Turning it on and off

Set two values in `~/notnew-server/env/.env.local`, then restart the site:

    SITE_PASSWORD=garagesale
    SITE_GATE_SECRET=<openssl rand -hex 32>

- **Off:** remove `SITE_PASSWORD`.
- **Changing the password:** signs everyone out, because their cookie no longer matches.
- **Case:** the password ignores capitals.
- **How long it lasts:** a visitor stays in for 30 days on that browser.

## How the site tells outside from inside

A request counts as outside when either of these is true:
- its Host isn't localhost, a private address (10.x, 192.168.x, 172.16–31.x) or a `.local` name;
- it carries `X-NotNew-Outside: 1`.

Visitors can fake the Host header. So the HTTPS proxy in front of the site
must set that header on every request it passes on; visitors can't remove it.
The router must forward only to that proxy, never to port 3000 itself.

Caddy example, with the router forwarding ports 80 and 443 to Minimalist:

    notnew.example.com {
        reverse_proxy 127.0.0.1:3000 {
            header_up X-NotNew-Outside 1
        }
    }

Clerk's test keys work on any domain. For live keys, the domain must be set in
Clerk.
