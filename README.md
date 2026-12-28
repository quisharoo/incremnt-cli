# incremnt cli

Command-line tool and MCP server for reading your INCREMNT strength training data from a terminal or an AI assistant.

## Use

With Node.js 22 or later, sign in and list your five most recent workouts.

```sh
npm install -g incremnt
incremnt login
incremnt sessions list --limit 5
```

For MCP access, run `incremnt mcp install` and restart your assistant.

Run `incremnt --help` for commands and options or `incremnt contract` for the command schema in JSON.

The CLI reads from the INCREMNT service, so every data command needs a sign-in. The command list and MCP tools come from `src/public-service.json`, which the service's own repository generates. Don't edit it here.

## Test from a checkout

```sh
npm ci
npm test
```

## Releases

After CI passes on main, changes to the package trigger a patch release. The workflow takes the latest version from npm, updates the manifests in the build directory and creates a GitHub Release after publishing. The version in a checkout can lag behind npm. Rerun the publish job to retry a failed release.

## license

MIT, see [LICENSE](LICENSE).
