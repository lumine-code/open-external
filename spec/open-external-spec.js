describe("open-external", () => {
  it("activates and deactivates cleanly", async () => {
    await lumine.packages.activatePackage("open-external");
    expect(lumine.packages.isPackageActive("open-external")).toBe(true);
    await lumine.packages.deactivatePackage("open-external");
    expect(lumine.packages.isPackageActive("open-external")).toBe(false);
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

    it("lists both external actions without launching either", () => {
      const open = spyOn(main, "openExternal");
      const show = spyOn(main, "showInFolder");

      expect(lumine.workspace.getAvailablePathOpeners(__filename)).toEqual([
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
      expect(open).not.toHaveBeenCalled();
      expect(show).not.toHaveBeenCalled();
      expect(pane.getItems()).toEqual([]);
    });

    it("keeps the external action first when it is the automatic default", async () => {
      const open = spyOn(main, "openExternal").and.resolveTo("");
      const show = spyOn(main, "showInFolder");
      lumine.config.set("open-external.flag", true);

      expect(lumine.workspace.getAvailablePathOpeners(__filename)).toEqual([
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

      expect(open).toHaveBeenCalledOnceWith(__filename);
      expect(show).not.toHaveBeenCalled();
      expect(pane.getItems()).toEqual([]);
    });

    it("runs each explicitly selected action without opening a pane item", async () => {
      const open = spyOn(main, "openExternal").and.resolveTo("");
      const show = spyOn(main, "showInFolder").and.resolveTo("");

      await lumine.workspace.open(__filename, { opener: "open-external" });
      expect(open).toHaveBeenCalledOnceWith(__filename);
      expect(show).not.toHaveBeenCalled();

      await lumine.workspace.open(__filename, { opener: "open-external:show" });
      expect(show).toHaveBeenCalledOnceWith(__filename);
      expect(open).toHaveBeenCalledTimes(1);
      expect(pane.getItems()).toEqual([]);
    });

    it("offers both external actions on a folder while the project remains default", () => {
      const open = spyOn(main, "openExternal");
      const show = spyOn(main, "showInFolder");
      lumine.config.set("open-external.flag", true);
      // A folder name may have an extension on the automatic external list.
      // Its path kind, rather than that suffix, decides the default action.
      const folder = require("node:path").join(__dirname, "folder.js");
      expect(lumine.workspace.getAvailablePathOpeners(folder, { pathKind: "directory" })).toEqual([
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
      ]);
      expect(open).not.toHaveBeenCalled();
      expect(show).not.toHaveBeenCalled();
    });

    it("removes both choices when the package deactivates", async () => {
      await lumine.packages.deactivatePackage("open-external");

      const ids = lumine.workspace.getAvailablePathOpeners(__filename).map(({ id }) => id);
      expect(ids).not.toContain("open-external");
      expect(ids).not.toContain("open-external:show");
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

    it("acts on the selected group from a tree context menu until its service withdraws", async () => {
      const workspace = lumine.workspace.getElement();
      jasmine.attachToDOM(workspace);
      await lumine.workspace.open(__filename, { opener: "text-editor" });
      lumine.config.set("open-external.showTreeViewContextMenu", true);
      const open = spyOn(main, "openExternal").and.resolveTo("");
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
        expect(action.enabled).toBe(true);
        action.activate();
        await Promise.resolve();
        expect(open.calls.allArgs()).toEqual([["/selected/one"], ["/selected/two"]]);

        treeSelection.dispose();
        expect(lumine.commands.canDispatch(row, "open-external:open")).toBe(false);
        expect(main.pathsForEvent({ target: row })).toEqual([]);
      } finally {
        popup.close();
        treeView.remove();
      }
    });

    it("opens a path once when a direct tree command selects duplicate entries", async () => {
      const open = spyOn(lumine.shell, "openPath").and.resolveTo();
      const selection = main.consumeTreeViewSelection({
        selectedPaths: () => [__filename, __filename],
        getSelectionSnapshot: () => ({ count: 2 }),
      });
      const workspace = lumine.workspace.getElement();
      jasmine.attachToDOM(workspace);
      const tree = document.createElement("div");
      tree.className = "tree-view";
      workspace.appendChild(tree);

      try {
        await lumine.commands.dispatch(tree, "open-external:open");
        expect(open).toHaveBeenCalledOnceWith(__filename);
      } finally {
        tree.remove();
        selection.dispose();
      }
    });

    it("takes the active item everywhere else, including the application menu", async () => {
      await lumine.workspace.open(__filename);
      expect(main.pathsForEvent({ target: lumine.workspace.getElement() })).toEqual([__filename]);
    });

    it("keeps the saved file view instead of a different active pane item", () => {
      spyOn(lumine.workspace, "getActivePaneItem").and.returnValue({
        getPath: () => "/unrelated/active.txt",
      });

      expect(
        main.pathsForEvent({
          target: lumine.workspace.getElement(),
          context: { item: { getPath: () => "/clicked/image.png" } },
        }),
      ).toEqual(["/clicked/image.png"]);
    });

    it("says why it refused when the active file is unsaved", () => {
      main.consumeTreeViewSelection({ selectedPaths: () => [] });
      spyOn(lumine.workspace, "getActivePaneItem").and.returnValue({ getPath: () => undefined });
      spyOn(lumine.notifications, "addWarning");

      main.runForEvent({ target: lumine.workspace.getElement() }, "showInFolder");

      expect(lumine.notifications.addWarning).toHaveBeenCalled();
    });

    it("stays quiet when there is no active item", () => {
      spyOn(lumine.workspace, "getActivePaneItem").and.returnValue(null);
      spyOn(lumine.notifications, "addWarning");

      main.runForEvent({ target: lumine.workspace.getElement() }, "showInFolder");

      expect(lumine.notifications.addWarning).not.toHaveBeenCalled();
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

      expect(warnings.length).toBe(1);
      expect(warnings[0].getType()).toBe("warning");
      expect(warnings[0].getOptions().detail).toBe(missing);
    });

    it("says so rather than opening nothing", async () => {
      await main.openExternal(missing);

      expect(warnings.length).toBe(1);
      expect(warnings[0].getType()).toBe("warning");
    });

    it("stays quiet for a path that is there", async () => {
      expect(await main.confirmOnDisk(__filename, "show")).toBe(true);
      expect(warnings.length).toBe(0);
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

      expect(shown).toEqual(["remote://never/on/disk"]);
      expect(warnings.length).toBe(0);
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

    it("opens the path through the editor's shell service", async () => {
      const open = spyOn(lumine.shell, "openPath").and.resolveTo();

      expect(await main.openExternal(__filename)).toBe("");

      expect(open).toHaveBeenCalledOnceWith(__filename);
    });

    it("lets a second external service request complete while the first is pending", async () => {
      jasmine.useRealClock();
      const service = main.provideOpenExternal();
      const reply = Promise.withResolvers();
      const otherPath = require.resolve("../package.json");
      const open = spyOn(lumine.shell, "openPath").and.callFake((filePath) =>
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
          () => open.calls.count() === 2 && secondFinished,
          "Second external service request completes while both have reached the system",
        );
        expect(firstFinished).toBe(false);
        expect(open).toHaveBeenCalledWith(__filename);
        expect(open).toHaveBeenCalledWith(otherPath);
      } finally {
        reply.resolve();
        await Promise.all([first, second]);
      }
    });

    it("retains the system's refusal when the main process cannot open the path", async () => {
      spyOn(lumine.shell, "openPath").and.rejectWith(new Error("No association"));
      const warning = spyOn(lumine.notifications, "addWarning");

      expect(await main.openExternal(__filename)).toBe("No association");

      expect(warning).toHaveBeenCalledOnceWith("Could not open the file externally", {
        detail: `${__filename}\n\nNo association`,
      });
    });

    it("reveals the path through the editor's shell service", async () => {
      const show = spyOn(lumine.shell, "showItemInFolder").and.resolveTo();

      expect(await main.showInFolder(__filename)).toBe("");

      expect(show).toHaveBeenCalledOnceWith(__filename);
    });

    it("propagates a system reveal failure to the service caller", async () => {
      spyOn(lumine.shell, "showItemInFolder").and.rejectWith(
        new Error("The system could not reveal the file"),
      );
      await expectAsync(main.provideOpenExternal().showInFolder(__filename)).toBeRejectedWithError(
        "The system could not reveal the file",
      );
    });
  });

  describe("revealing the file a tab names", () => {
    let main, activeEditor, pane, tab, target, registration;

    beforeEach(async () => {
      main = (await lumine.packages.activatePackage("open-external")).mainModule;
      const workspace = lumine.workspace;
      jasmine.attachToDOM(workspace.getElement());
      const representedEditor = await workspace.open(__filename, { opener: "text-editor" });
      activeEditor = await workspace.open(require.resolve("../package.json"), {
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

      expect(names).toContain("open-external:show");
      expect(names).toContain("open-external:open");
    });

    it("reveals the clicked inactive tab's path from its context menu", async () => {
      const show = spyOn(main, "showInFolder").and.resolveTo("");
      const template = lumine.contextMenu.templateForElement(target);
      const popup = lumine.contextMenu.show(target, template);
      try {
        const action = popup.rootList.items.find(
          (item) => item.template.command === "open-external:show",
        );
        expect(template.some((item) => item.command === "open-external:open")).toBe(false);
        expect(action.enabled).toBe(true);
        action.activate();
        await Promise.resolve();
        expect(show).toHaveBeenCalledOnceWith(__filename);
        expect(pane.getActiveItem()).toBe(activeEditor);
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

      expect(main.pathsForEvent({ target: target.firstChild })).toEqual([]);
      expect(lumine.commands.canDispatch(target, "open-external:show")).toBe(false);
      registration.dispose();
      expect(lumine.commands.canDispatch(target, "open-external:show")).toBe(false);
      expect(pane.getActiveItem()).toBe(activeEditor);
    });

    it("leaves revealing out of an editor's context menu", async () => {
      const editor = await lumine.workspace.open(__filename);
      const labels = lumine.contextMenu
        .templateForElement(lumine.views.getView(editor))
        .filter((item) => item.visible !== false)
        .map((item) => item.label);

      expect(labels).not.toContain("Show in Folder");
    });
  });
});
