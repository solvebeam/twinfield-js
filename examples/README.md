# Examples

Small apps that use the SDK, each in its own folder with its own `package.json`. They install the SDK from this
checkout (`file:../..`), so build it first:

```sh
npm install
npm run build
```

- [Node.js](node/): log in once with `npx twf login`, then list the offices from a script.
- [Cloudflare Worker](cloudflare-worker/): log in with OAuth 2.0, store the refresh token in KV, and list the
  offices.

The [guides](https://js.twinfield.solvebeam.com/) show the other resources, each with a short example.
