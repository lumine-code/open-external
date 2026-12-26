const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
describe("open-external", () => {
  it("activates and deactivates cleanly", async () => {
    await lumine.packages.activatePackage("open-external");
    assert.equal(lumine.packages.isPackageActive("open-external"), true);
    await lumine.packages.deactivatePackage("open-external");
    assert.equal(lumine.packages.isPackageActive("open-external"), false);
  });

  describe("path opener choices", () => {
    let main, pane;

    beforeEach(async () => {
      main = (await lumine.packages.activatePackage("open-external")).mainModule;
      pane = lumine.workspace.getActivePane();
      lumine.config.set("open-external.flag", false);
      lumine.config.set("open-external.list", ["js"]);
    });

    afterEach(async () => {
      await lumine.packages.deactivatePackage("open-external");
    });

    it("lists both external actions without launching either", (t) => {
      const open = t.mock.method(main, "openExternal", () => {});
      const show = t.mock.method(main, "showInFolder", () => {});

      assert.deepEqual(lumine.workspace.getAvailablePathOpeners(__filename), [
        {
          id: "text-editor",
          label: "Text Editor",
          isDefault: true,
          destinations: ["current", "new-window", "detached-window"],
        },
        {
          id: "open-external",
          label: "Open Externally",
          description: "Open the file or folder with its default application.",
          isDefault: false,
          destinations: ["current"],
          sideEffect: true,
        },
        {
          id: "open-external:show",
          label: "Show in Folder",
          description: "Select the file or folder in the system file manager.",
          isDefault: false,
          destinations: ["current"],
          sideEffect: true,
        },
      ]);
      assert.equal(open.mock.callCount(), 0);
      assert.equal(show.mock.callCount(), 0);
      assert.deepEqual(pane.getItems(), []);
    });

    it("keeps the external action first when it is the automatic default", async (t) => {
      const open = t.mock.method(main, "openExternal", async () => "");
      const show = t.mock.method(main, "showInFolder", () => {});
      lumine.config.set("open-external.flag", true);

      assert.deepEqual(lumine.workspace.getAvailablePathOpeners(__filename), [
        {
          id: "open-external",
          label: "Open Externally",
          description: "Open the file or folder with its default application.",
          isDefault: true,
          destinations: ["current"],
          sideEffect: true,
        },
        {
          id: "open-external:show",
          label: "Show in Folder",
          description: "Select the file or folder in the system file manager.",
          isDefault: false,
          destinations: ["current"],
          sideEffect: true,
        },
        {
          id: "text-editor",
          label: "Text Editor",
          isDefault: false,
          destinations: ["current", "new-window", "detached-window"],
        },
      ]);
      await lumine.workspace.open(__filename);

      assert.deepEqual(
        open.mock.calls.map((call) => call.arguments),
        [[__filename]],
      );
      assert.equal(show.mock.callCount(), 0);
      assert.deepEqual(pane.getItems(), []);
    });

    it("runs each explicitly selected action without opening a pane item", async (t) => {
      const open = t.mock.method(main, "openExternal", async () => "");
      const show = t.mock.method(main, "showInFolder", async () => "");

      await lumine.workspace.open(__filename, { opener: "open-external" });
      assert.deepEqual(
        open.mock.calls.map((call) => call.arguments),
        [[__filename]],
      );
      assert.equal(show.mock.callCount(), 0);

      await lumine.workspace.open(__filename, { opener: "open-external:show" });
      assert.deepEqual(
        show.mock.calls.map((call) => call.arguments),
        [[__filename]],
      );
      assert.equal(open.mock.callCount(), 1);
      assert.deepEqual(pane.getItems(), []);
    });

    it("offers both external actions on a folder while the project remains default", (t) => {
      const open = t.mock.method(main, "openExternal", () => {});
      const show = t.mock.method(main, "showInFolder", () => {});
      lumine.config.set("open-external.flag", true);
      // A folder name may have an extension on the automatic external list.
      // Its path kind, rather than that suffix, decides the default action.
      const folder = require("node:path").join(__dirname, "folder.js");
      assert.deepEqual(
        lumine.workspace.getAvailablePathOpeners(folder, { pathKind: "directory" }),
        [
          {
            id: "project-folder",
            label: "Project Root",
            isDefault: true,
            destinations: ["current", "new-window"],
          },
          {
            id: "open-external",
            label: "Open Externally",
            description: "Open the file or folder with its default application.",
            isDefault: false,
            destinations: ["current"],
            sideEffect: true,
          },
          {
            id: "open-external:show",
            label: "Show in Folder",
            description: "Select the file or folder in the system file manager.",
            isDefault: false,
            destinations: ["current"],
            sideEffect: true,
          },
        ],
      );
      assert.equal(open.mock.callCount(), 0);
      assert.equal(show.mock.callCount(), 0);
    });

    it("removes both choices when the package deactivates", async () => {
      await lumine.packages.deactivatePackage("open-external");

      const ids = lumine.workspace.getAvailablePathOpeners(__filename).map(({ id }) => id);
      assert.ok(!ids.includes("open-external"));
      assert.ok(!ids.includes("open-external:show"));
    });
  });

  describe("choosing what a command acts on", () => {
    let main, treeSelection;

    beforeEach(async () => {
      const pack = await lumine.packages.activatePackage("open-external");
      main = pack.mainModule;
      treeSelection = main.consumeTreeViewSelection({
        selectedPaths: () => ["/selected/one", "/selected/two"],
        getSelectionSnapshot: () => ({ count: 2 }),
        getEntryForTarget: () => ({ kind: "file", path: "/clicked/unselected" }),
      });
    });

    afterEach(async () => {
      await lumine.packages.deactivatePackage("open-external");
    });

    it("acts on the selected group from a tree context menu until its service withdraws", async (t) => {
      const workspace = lumine.workspace.getElement();
      globalThis.attachToDOM(workspace);
      await lumine.workspace.open(__filename, { opener: "text-editor" });
      lumine.config.set("open-external.showTreeViewContextMenu", true);
      const open = t.mock.method(main, "openExternal", async () => "");
      const row = document.createElement("li");
      row.className = "file";
      const treeView = document.createElement("div");
      treeView.classList.add("tree-view");
      treeView.appendChild(row);
      workspace.appendChild(treeView);

      const popup = lumine.contextMenu.show(row, lumine.contextMenu.templateForElement(row));
      try {
        const action = popup.rootList.items.find(
          (item) => item.template.command === "open-external:open",
        );
        assert.equal(action.enabled, true);
        action.activate();
        await Promise.resolve();
        assert.deepEqual(
          open.mock.calls.map((call) => call.arguments),
          [["/selected/one"], ["/selected/two"]],
        );

        treeSelection.dispose();
        assert.equal(lumine.commands.canDispatch(row, "open-external:open"), false);
        assert.deepEqual(main.pathsForEvent({ target: row }), []);
      } finally {
        popup.close();
        treeView.remove();
      }
    });

    it("opens a path once when a direct tree command selects duplicate entries", async (t) => {
      const open = t.mock.method(lumine.shell, "openPath", async () => {});
      const selection = main.consumeTreeViewSelection({
        selectedPaths: () => [__filename, __filename],
        getSelectionSnapshot: () => ({ count: 2 }),
      });
      const workspace = lumine.workspace.getElement();
      globalThis.attachToDOM(workspace);
      const tree = document.createElement("div");
      tree.className = "tree-view";
      workspace.appendChild(tree);

      try {
        await lumine.commands.dispatch(tree, "open-external:open");
        assert.deepEqual(
          open.mock.calls.map((call) => call.arguments),
          [[__filename]],
        );
      } finally {
        tree.remove();
        selection.dispose();
      }
    });

    it("takes the active item everywhere else, including the application menu", async () => {
      await lumine.workspace.open(__filename);
      assert.deepEqual(main.pathsForEvent({ target: lumine.workspace.getElement() }), [__filename]);
    });

    it("keeps the saved file view instead of a different active pane item", (t) => {
      const activeItem = {
        getPath: () => "/unrelated/active.txt",
      };
      t.mock.method(lumine.workspace, "getActivePaneItem", () => activeItem);

      assert.deepEqual(
        main.pathsForEvent({
          target: lumine.workspace.getElement(),
          context: { item: { getPath: () => "/clicked/image.png" } },
        }),
        ["/clicked/image.png"],
      );
    });

    it("says why it refused when the active file is unsaved", (t) => {
      main.consumeTreeViewSelection({ selectedPaths: () => [] });
      const activeItem = { getPath: () => undefined };
      t.mock.method(lumine.workspace, "getActivePaneItem", () => activeItem);
      t.mock.method(lumine.notifications, "addWarning", () => {});

      main.runForEvent({ target: lumine.workspace.getElement() }, "showInFolder");

      assert.ok(lumine.notifications.addWarning.mock.callCount() > 0);
    });

    it("stays quiet when there is no active item", (t) => {
      t.mock.method(lumine.workspace, "getActivePaneItem", () => null);
      t.mock.method(lumine.notifications, "addWarning", () => {});

      main.runForEvent({ target: lumine.workspace.getElement() }, "showInFolder");

      assert.equal(lumine.notifications.addWarning.mock.callCount(), 0);
    });
  });

  describe("acting on a path that is not there", () => {
    const path = require("path");
    const missing = path.join(__dirname, "renamed-or-deleted-since.txt");
    let main, warnings, subscription;

    beforeEach(async () => {
      const pack = await lumine.packages.activatePackage("open-external");
      main = pack.mainModule;
      warnings = [];
      // Disposed below: the callback reads `warnings` when it fires, so one
      // left attached would keep filling the next spec's array as well as
      // this one's, and every count here would be one too many.
      subscription = lumine.notifications.onDidAddNotification((notification) =>
        warnings.push(notification),
      );
    });

    afterEach(async () => {
      subscription.dispose();
      await lumine.packages.deactivatePackage("open-external");
    });

    it("says so rather than revealing nothing", async () => {
      await main.showInFolder(missing);

      assert.equal(warnings.length, 1);
      assert.equal(warnings[0].getType(), "warning");
      assert.equal(warnings[0].getOptions().detail, missing);
    });

    it("says so rather than opening nothing", async () => {
      await main.openExternal(missing);

      assert.equal(warnings.length, 1);
      assert.equal(warnings[0].getType(), "warning");
    });

    it("stays quiet for a path that is there", async () => {
      assert.equal(await main.confirmOnDisk(__filename, "show"), true);
      assert.ok(warnings.length === 0);
    });

    // A handler may serve paths that were never on this filesystem, so the
    // check has to come after it has had its turn, not before.
    it("leaves a handler that claimed the path alone", async () => {
      const shown = [];
      main.registerHandler({
        priority: 1,
        showInFolder: (filePath) => {
          shown.push(filePath);
          return true;
        },
      });

      await main.showInFolder("remote://never/on/disk");

      assert.deepEqual(shown, ["remote://never/on/disk"]);
      assert.ok(warnings.length === 0);
    });
  });

  describe("launching through the main process", () => {
    let main;

    beforeEach(async () => {
      main = (await lumine.packages.activatePackage("open-external")).mainModule;
    });

    afterEach(async () => {
      await lumine.packages.deactivatePackage("open-external");
    });

    it("opens the path through the editor's shell service", async (t) => {
      const open = t.mock.method(lumine.shell, "openPath", async () => {});

      assert.equal(await main.openExternal(__filename), "");

      assert.deepEqual(
        open.mock.calls.map((call) => call.arguments),
        [[__filename]],
      );
    });

    it("lets a second external service request complete while the first is pending", async (t) => {
      const service = main.provideOpenExternal();
      const reply = Promise.withResolvers();
      const otherPath = require.resolve("../../package.json");
      const open = t.mock.method(lumine.shell, "openPath", (filePath) =>
        filePath === __filename ? reply.promise : Promise.resolve(),
      );
      let firstFinished = false;
      let secondFinished = false;
      const first = service.openExternal(__filename).then(() => {
        firstFinished = true;
      });
      const second = service.openExternal(otherPath).then(() => {
        secondFinished = true;
      });

      try {
        await conditionPromise(
          () => open.mock.callCount() === 2 && secondFinished,
          "Second external service request completes while both have reached the system",
        );
        assert.equal(firstFinished, false);
        assert.ok(open.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [__filename])));
        assert.ok(open.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [otherPath])));
      } finally {
        reply.resolve();
        await Promise.all([first, second]);
      }
    });

    it("retains the system's refusal when the main process cannot open the path", async (t) => {
      t.mock.method(lumine.shell, "openPath", async () => {
        throw new Error("No association");
      });
      const warning = t.mock.method(lumine.notifications, "addWarning", () => {});

      assert.equal(await main.openExternal(__filename), "No association");

      assert.deepEqual(
        warning.mock.calls.map((call) => call.arguments),
        [
          [
            "Could not open the file externally",
            {
              detail: `${__filename}\n\nNo association`,
            },
          ],
        ],
      );
    });

    it("reveals the path through the editor's shell service", async (t) => {
      const show = t.mock.method(lumine.shell, "showItemInFolder", async () => {});

      assert.equal(await main.showInFolder(__filename), "");

      assert.deepEqual(
        show.mock.calls.map((call) => call.arguments),
        [[__filename]],
      );
    });

    it("propagates a system reveal failure to the service caller", async (t) => {
      t.mock.method(lumine.shell, "showItemInFolder", async () => {
        throw new Error("The system could not reveal the file");
      });
      await assert.rejects(
        main.provideOpenExternal().showInFolder(__filename),
        (error) =>
          error instanceof Error && error.message === "The system could not reveal the file",
      );
    });
  });

  describe("revealing the file a tab names", () => {
    let main, activeEditor, pane, tab, target, registration;

    beforeEach(async () => {
      main = (await lumine.packages.activatePackage("open-external")).mainModule;
      const workspace = lumine.workspace;
      globalThis.attachToDOM(workspace.getElement());
      const representedEditor = await workspace.open(__filename, { opener: "text-editor" });
      activeEditor = await workspace.open(require.resolve("../../package.json"), {
        opener: "text-editor",
      });
      pane = workspace.paneForItem(representedEditor);
      tab = document.createElement("li");
      tab.className = "tab";
      target = document.createElement("span");
      target.textContent = "File";
      tab.appendChild(target);
      pane.getElement().appendChild(tab);
      registration = workspace.addPaneItemTarget(tab, representedEditor);
    });

    afterEach(async () => {
      registration.dispose();
      tab.remove();
      await lumine.packages.deactivatePackage("open-external");
    });

    // A tab sits outside the view it names, and the application menu dispatches
    // at whatever holds focus, so neither surface can be a scope the commands
    // depend on. One workspace registration reaches every one of them.
    it("registers the commands on the workspace", () => {
      const names = lumine.commands
        .findCommands({ target: lumine.workspace.getElement() })
        .map((command) => command.name);

      assert.ok(names.includes("open-external:show"));
      assert.ok(names.includes("open-external:open"));
    });

    it("reveals the clicked inactive tab's path from its context menu", async (t) => {
      const show = t.mock.method(main, "showInFolder", async () => "");
      const template = lumine.contextMenu.templateForElement(target);
      const popup = lumine.contextMenu.show(target, template);
      try {
        const action = popup.rootList.items.find(
          (item) => item.template.command === "open-external:show",
        );
        assert.equal(
          template.some((item) => item.command === "open-external:open"),
          false,
        );
        assert.equal(action.enabled, true);
        action.activate();
        await Promise.resolve();
        assert.deepEqual(
          show.mock.calls.map((call) => call.arguments),
          [[__filename]],
        );
        assert.equal(pane.getActiveItem(), activeEditor);
      } finally {
        popup.close();
      }
    });

    it("leaves the action unavailable for an unsaved item or a retired registration", async () => {
      const workspace = lumine.workspace;
      const unsavedEditor = await workspace.open();
      pane.activateItem(activeEditor);
      registration.dispose();
      registration = workspace.addPaneItemTarget(tab, unsavedEditor);

      assert.deepEqual(main.pathsForEvent({ target: target.firstChild }), []);
      assert.equal(lumine.commands.canDispatch(target, "open-external:show"), false);
      registration.dispose();
      assert.equal(lumine.commands.canDispatch(target, "open-external:show"), false);
      assert.equal(pane.getActiveItem(), activeEditor);
    });

    it("leaves revealing out of an editor's context menu", async () => {
      const editor = await lumine.workspace.open(__filename);
      const labels = lumine.contextMenu
        .templateForElement(lumine.views.getView(editor))
        .filter((item) => item.visible !== false)
        .map((item) => item.label);

      assert.ok(!labels.includes("Show in Folder"));
    });
  });
});
