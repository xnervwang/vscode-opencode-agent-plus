# Contributing

You can report bugs and suggest ideas in [GitHub issues](https://github.com/xnervwang/vscode-opencode-agent-plus/issues).

## README and handbook screenshots

Run `test/vscode/readme-shots.js` to retake the screenshots in `images/shots/` for the README and the handbook under `docs/`. Pass shot names, the file names in `images/shots/` without `.png`, on the command line to retake only those screenshots. The script opens a separate VS Code window with Agent Plus and OpenCode Agent Plus installed from `.vsix` files, so you can show a feature before you publish it.

Pack OpenCode Agent Plus with `build/pack-vsix.js` and pack Agent Plus in [its own repository](https://github.com/xnervwang/vscode-agent-plus). Install the test dependencies outside this repository and set `NODE_PATH` so the script can find them. On Linux, the script starts the window under `xvfb-run` for you.

Pass the demo pack folder to `--pack`. The `opencode` entry in its `pack.json` names the root folder where the demo conversations were recorded, the folder in the pack that holds OpenCode's data and the demo project, the session IDs, and the model. The script copies the data and project back under the recorded root, so the screenshots show only paths under that root.

Pass an OpenCode 2 executable to `--opencode`. The script copies it under the same root and runs the demo conversations with it. The conversations use the free OpenCode model they were recorded with, so you don't need credentials. For the permission screenshot, the script sends one turn that triggers the permission request.

```sh
npm install --no-save --no-package-lock --prefix <folder> @vscode/test-electron@3 playwright-core@1
node build/pack-vsix.js . --out <folder>/opencode-agent-plus.vsix
NODE_PATH=<folder>/node_modules node test/vscode/readme-shots.js --pack <demo pack> \
  --vsix <folder>/opencode-agent-plus.vsix --agent-plus <Agent Plus .vsix> --opencode <OpenCode 2 executable> [<shot> ...]
```

Use `--cache` to choose where to keep VS Code and the installed extensions between runs (default: `~/.cache/opencode-agent-plus-shots`), and `--out` to choose where to save the screenshots (default: `images/shots`). The `.vsix` excludes `images/shots/`; the packed README links to the screenshots on GitHub.
