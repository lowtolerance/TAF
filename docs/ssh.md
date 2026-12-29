# SSH public-key login

TAF 1.4 adds optional public-key login to `sshTransport`. Existing hosts can keep their `authenticate` callback unchanged. The host supplies the SSH server, its host keys and a current account directory. The adapter accepts a connected socket and permits one interactive shell. It never opens a listener, provisions accounts or reads a caller's private key.

## Connect an account to the JSX catalog

This example expects a host-managed directory that can look up a login and a key fingerprint together. The directory must check whether the account and its registered key are still enabled for this host. Each record contains a public key in OpenSSH format and a stable, host-assigned tenant and user ID. Use a separate host key for the server. Authorize only keys that meet your enrollment and rotation policies.

```js
import ssh2 from 'ssh2'
import {sshTransport} from '@lowtolerance/taf/transport/ssh'
import {openRemoteSession} from '@lowtolerance/taf/term/client'
import {runApp} from '@lowtolerance/taf/runtime'
import {createInvocation} from '@lowtolerance/taf/host'
import {createSettings} from '@lowtolerance/taf/settings'
import catalog from './examples/catalog/app.js' // In the TAF checkout

const preferences = createSettings()

export function attach(socket, hostKeys, directory) {
  sshTransport(socket, {
    Server: ssh2.Server,
    hostKeys,
    async authorizePublicKey({username, fingerprint, remote, signal}) {
      const record = await directory.authorizedKey({username, fingerprint, remote, signal})
      signal.throwIfAborted()
      if (!record || record.login !== username) return false
      const key = ssh2.utils.parseKey(record.publicKey)
      if (key instanceof Error || key.isPrivateKey()) return false
      return {key, principal: {tenant: record.tenant, user: record.user}}
    },
  }, async (transport, principal) => {
    if (!principal) return transport.close()
    const session = await openRemoteSession(transport)
    const visit = createInvocation({
      tenant: principal.tenant, user: principal.user,
      app: 'example.catalog', generation: 1, signal: session.signal,
    }, {preferences})
    try {
      const catalogPreferences = visit.services.preferences
      await visit.run(() => runApp(session, catalog, {catalogPreferences}))
    } finally {
      visit.dispose()
      session.close()
    }
  })
}
```

Press **P** in the [catalog](catalog.md) to change the layout or **L** to switch language. When the host requires plain text, **P** leaves the saved layout alone and **L** still changes the language. This example stores these choices in memory for the lifetime of the host. Use a host-owned [settings adapter](foundations.md#a-host-and-two-callers) for persistence across restarts. The catalog receives only its scoped preferences handle. Child apps get their own grants. The login name, fingerprint and account directory stay at the host.

## Choose an admission policy

| Host callbacks | Available methods |
| --- | --- |
| `authenticate` alone | Password and keyboard-interactive, as before |
| `authorizePublicKey` alone | Public key only |
| Both | Either policy can independently authorize a session |
| Neither | All requests denied |

The two callbacks are independent alternatives. To require a key, omit `authenticate`. For keyboard-interactive login, the host asks for each answer explicitly. Returning true without asking still admits a terminal, so hosts that require credentials should verify them before granting a session.

## Keyboard-interactive login

Use the same account lookup, throttling and password checks for both methods. For example, supply this callback to `sshTransport` with your own `verifyAccount` function.

```js
async function authenticate({method, username, password, prompt, remote, signal}) {
  const secret = method === 'keyboard-interactive' ? await prompt('Password: ') : password;
  if (!secret || signal.aborted) return false;
  const user = await verifyAccount(username, secret, {remote, signal});
  return user ? {allow:true, principal:user.id} : false;
}
```

Only keyboard-interactive requests receive `prompt`. Await up to six sequential, non-echoing questions per attempt. Each question takes 1–512 characters without ASCII controls and accepts one string of up to 4096 characters. Empty replies are valid input for host policy. Invalid replies, cancellation and concurrent prompts reject the challenge. All rounds share the setup deadline. Choose `setupMs` (up to 60000) to allow time for typing. The host verifies each answer and decides whether additional steps are required. Never log answers or include them in the principal.

`authorizePublicKey` receives the requested `username`, socket peer `remote`, an attempt-scoped `signal`, `algorithm`, `fingerprint` and `signed`. The fingerprint uses OpenSSH's `SHA256:` prefix and unpadded base64. Use it as a lookup key. TAF also compares the full public key bytes and type with the trusted key supplied by the host.

- Return `{key, principal}` with a parsed public key and a non-null host identity, or return `false` or `undefined` to deny. An exception denies access. A boolean approval alone cannot grant key access.
- An unsigned offer asks whether a key is eligible. A successful response only invites a signature. A client can also submit a signed request directly. Run the same eligibility check for every request. Keep the callback free of login side effects.
- `signed` means a signature was supplied. TAF passes the SSH provider's session-bound request, signature and hash selection to the trusted key's synchronous `verify` method. Only an exact `true` succeeds. Create sessions and record logins in the connection handler after verification.
- Removing a key before the signed lookup blocks that login. The host remains responsible for terminating existing sessions when access changes. Honor cancellation in any directory operation. Keep credentials and raw authentication data out of logs.

## Compatibility and limits

With ssh2 1.17.0 the adapter accepts Ed25519, ECDSA NIST P-256, P-384 and P-521, and RSA with SHA-256 or SHA-512. The provider reports both RSA variants as `ssh-rsa` with an explicit SHA-2 hash. Legacy SHA-1 RSA signatures, DSA, certificates and unrecognized algorithms are declined. Test the actual provider and client versions you plan to support.

Six requests share the existing setup budget, including method discovery, unsigned offers and signed submissions. The seventh closes the connection. The setup deadline defaults to 15 seconds and covers banner exchange through shell startup. Clients with many agent identities can select the intended identity explicitly. Key requests are limited to 256 username characters, 16 KiB each for key and signature, and 64 KiB for the signed request. The host controls connection limits and admission across sockets.

## Rehearse locally

From the checkout, run `npm ci` then `npm run check:clients` for the provider loopbacks. Run `npm run check:openssh` on Linux with OpenSSH's `ssh` and `ssh-keygen` on PATH for an independent client. The latter uses ephemeral Ed25519 keys, a pinned temporary known-hosts file, no agent and a loopback-only listener. It checks ANSI/CP437 and UTF-8 profiles, the saved layout, keyboard navigation into Reader, return to the selected row and a clean shell exit. The same profiles also run a text-only session that switches to Spanish, repeats a bulletin with Ctrl+L and checks for stray escape sequences.

Protocol references include [SSH user authentication, section 7](https://www.rfc-editor.org/rfc/rfc4252.html#section-7) and [RSA SHA-2, section 3.2](https://www.rfc-editor.org/rfc/rfc8332.html#section-3.2).
