# ShipGuard-Pre-Release-PR-Context-Gate

## Install the Forge app

Install the Atlassian Forge CLI and authenticate first. Register this app with
`forge register` to replace the placeholder app ID in `manifest.yml`, then run:

```sh
npm run install:forge
```

The install command is deliberately named `install:forge` rather than `install`
so that `npm install` does not try to install the app into an Atlassian site.