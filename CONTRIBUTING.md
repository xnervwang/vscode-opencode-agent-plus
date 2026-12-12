# Contributing

You can report bugs and suggest ideas in [GitHub issues](https://github.com/xnervwang/vscode-opencode-agent-plus/issues).

## README and handbook screenshots

Run `test/vscode/readme-shots.js` to retake the screenshots in `images/shots/` for the README and the handbook under `docs/`. To retake only some screenshots, pass their names on the command line. A shot's name is its file name in `images/shots/` without `.png`. The script opens a separate VS Code window with Agent Plus and OpenCode Agent Plus installed from `.vsix` files; these can be builds you have not published yet.

Pack OpenCode Agent Plus with `build/pack-vsix.js` and pack Agent Plus in [its own repository](https://github.com/xnervwang/vscode-agent-plus). Install the screenshot script's dependencies (the `npm install` line below) outside this repository and set `NODE_PATH` so the script can find them. On Linux, the script starts the window under `xvfb-run` for you.

Pass the demo pack folder to `--pack`. In the pack's `pack.json`, the `opencode` entry lists the demo conversations' session IDs and the model they used. It also names the root folder where the conversations were recorded and the folder inside the pack that holds OpenCode's data and the demo project. The script copies the data and project back to their recorded paths. All paths in the screenshots are under the recorded root.

Use `--opencode` to choose an OpenCode 2 executable. The script copies the executable under the same root, then uses that copy to run the demo conversations. The conversations use the free OpenCode model they were recorded with, so you don't need credentials. For the permission screenshot, the script sends one turn that triggers the permission request.

```sh
npm install --no-save --no-package-lock --prefix <folder> @vscode/test-electron@3 playwright-core@1
node build/pack-vsix.js . --out <folder>/opencode-agent-plus.vsix
NODE_PATH=<folder>/node_modules node test/vscode/readme-shots.js --pack <demo pack> \
  --vsix <folder>/opencode-agent-plus.vsix --agent-plus <Agent Plus .vsix> --opencode <OpenCode 2 executable> [<shot> ...]
```

VS Code and the installed extensions are kept between runs in the `--cache` folder (default: `~/.cache/opencode-agent-plus-shots`). The screenshots go to `--out` (default: `images/shots`). The OpenCode Agent Plus `.vsix` excludes `images/shots/`; the packed README links to the screenshots on GitHub.
