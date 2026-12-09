# open-external

Open files and directories with their system applications.

## Features

- **External opening**: opens active files and tree-view selections in their default system applications.
- **File manager integration**: reveals active files, tabs, and tree-view selections in the system file manager.
- **Automatic redirection**: opens files with configured extensions outside Lumine.
- **Custom handlers**: lets other packages intercept external file operations.
- **Honest failures**: says so when a path has gone from disk, or when the system opens nothing.

## Installation

To install `open-external` search for it in the Install pane of the Lumine settings, or run the command `lumine --install lumine-code/open-external`.

## Commands

Commands available in `lumine-workspace`:

- `open-external:toggle`: toggle automatic external opening,
- `open-external:open`: open externally,
- `open-external:show`: reveal in the system file manager.

`open-external:open` and `open-external:show` use the Tree View selection there. Elsewhere they use the target tab or the document in the command context.

## Usage

The provided service exposes `openExternal(filePath)`, `showInFolder(filePath)`, and `registerHandler(handler)`. A custom handler must define a finite numeric `priority` and at least one operation. Higher-priority handlers run first; returning `null` or `undefined` passes the operation to the next handler.

When Busy Signal is available, external opens and reveals report progress until the handler or system responds.

## Services

- [`open-external`](docs/open-external.md): provided to open or reveal paths and register custom handlers for those operations.
- `busy-signal`: consumed to report external opens and reveals in the status bar.
- `tree-view.selection`: consumed to access the paths currently selected in the tree view.

## Contributing

Got ideas to make this package better, found a bug, or want to help add new features? Just drop your thoughts on GitHub. Any feedback is welcome!
