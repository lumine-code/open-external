const fs = require("fs/promises");
const path = require("path");
const { CompositeDisposable, Disposable } = require("lumine");

const PACKAGE_NAME = "open-external";

module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "open-external",
      tips: [
        "You can open the current file in the application your system associates with it using {{ 'open-external:open' | keystroke }}",
        "You can reveal the current file in your system file manager with {{ 'open-external:show' | keystroke }}",
      ],
    };
  },

  activate() {
    this.handlers = [];
    this.busyConnections = new Set();
    this.treeView = null;
    this.selectionConnections = new Set();
    this.disposables = new CompositeDisposable(
      lumine.commands.add("lumine-workspace", {
        "open-external:toggle": {
          checked: () => Boolean(lumine.config.get(`${PACKAGE_NAME}.flag`)),
          didDispatch: () => this.toggle(),
        },
        "open-external:open": {
          isAvailable: (event) => this.hasPathForEvent(event),
          description: "Open the selected file in its default external program.",
          didDispatch: (event) => this.runForEvent(event, "openExternal"),
        },
        "open-external:show": {
          isAvailable: (event) => this.hasPathForEvent(event),
          description: "Show the selected file in the system file manager.",
          didDispatch: (event) => this.runForEvent(event, "showInFolder"),
        },
      }),
      lumine.config.observe(`${PACKAGE_NAME}.flag`, (enabled) => {
        this.enabled = enabled;
      }),
      lumine.config.observe(`${PACKAGE_NAME}.list`, (extensions) => {
        this.extensions = new Set(
          (Array.isArray(extensions) ? extensions : [])
            .map((extension) => String(extension).replace(/^\./, "").toLowerCase())
            .filter(Boolean),
        );
      }),
      lumine.contextMenu.add({
        ".tree-view .file, .tree-view .directory": [
          {
            label: "Open Externally",
            command: "open-external:open",
            group: "opening",
            order: 30,
            shouldDisplay: () => lumine.config.get(`${PACKAGE_NAME}.showTreeViewContextMenu`),
          },
          {
            label: "Show in Folder",
            command: "open-external:show",
            group: "opening",
            order: 40,
            shouldDisplay: () => lumine.config.get(`${PACKAGE_NAME}.showTreeViewContextMenu`),
          },
        ],
      }),
      lumine.workspace.addPathOpener({
        id: "open-external",
        label: "Open Externally",
        pathKinds: ["file", "directory"],
        destinations: ["current"],
        sideEffect: true,
        canOpen: (uri) => typeof uri === "string" && path.isAbsolute(uri),
        isDefaultEligible: (uri, options) =>
          options.pathKind !== "directory" && this.shouldOpenExternally(uri),
        open: async (uri) => {
          await this.openExternal(uri);
          return "";
        },
      }),
      lumine.workspace.addPathOpener({
        id: "open-external:show",
        label: "Show in Folder",
        pathKinds: ["file", "directory"],
        destinations: ["current"],
        sideEffect: true,
        canOpen: (uri) => typeof uri === "string" && path.isAbsolute(uri),
        isDefaultEligible: () => false,
        open: async (uri) => {
          await this.showInFolder(uri);
          return "";
        },
      }),
    );
  },

  deactivate() {
    const owner = this.disposables;
    this.disposables = null;
    for (const record of this.handlers ?? []) record.active = false;
    this.handlers = [];
    this.busyConnections = null;
    this.treeView = null;
    this.selectionConnections = null;
    owner?.dispose();
  },

  shouldOpenExternally(uri) {
    if (!this.enabled || typeof uri !== "string") return false;
    const extension = path.extname(uri).slice(1).toLowerCase();
    return extension !== "" && this.extensions.has(extension);
  },

  toggle() {
    const enabled = !lumine.config.get(`${PACKAGE_NAME}.flag`);
    lumine.config.set(`${PACKAGE_NAME}.flag`, enabled);
    lumine.notifications.addHint(
      `External file opening has been ${enabled ? "enabled" : "disabled"}`,
    );
  },

  provideOpenExternal() {
    return {
      registerHandler: (handler) => this.registerHandler(handler),
      openExternal: (filePath) => this.openExternal(filePath),
      showInFolder: (filePath) => this.showInFolder(filePath),
    };
  },

  registerHandler(handler) {
    const owner = this.disposables;
    if (!this.isActive(owner)) return new Disposable();
    const hasOperation =
      typeof handler?.openExternal === "function" || typeof handler?.showInFolder === "function";
    if (
      !hasOperation ||
      typeof handler.priority !== "number" ||
      !Number.isFinite(handler.priority)
    ) {
      throw new TypeError(
        "An external handler must have a finite priority and at least one operation",
      );
    }

    if (!this.isActive(owner)) return new Disposable();
    const handlers = this.handlers;
    const record = { handler, active: true };
    const index = handlers.findIndex((current) => handler.priority > current.handler.priority);
    handlers.splice(index === -1 ? handlers.length : index, 0, record);

    const lease = new Disposable(() => {
      record.active = false;
      const handlerIndex = handlers.indexOf(record);
      if (handlerIndex !== -1) handlers.splice(handlerIndex, 1);
      owner.remove(lease);
    });
    owner.add(lease);
    return lease;
  },

  isActive(owner) {
    return Boolean(owner && !owner.disposed && this.disposables === owner);
  },

  consumeBusySignal(service) {
    const owner = this.disposables;
    if (!this.isActive(owner)) return new Disposable();
    const connections = this.busyConnections;
    const connection = { service, reports: new CompositeDisposable() };
    connections.add(connection);
    const lease = new Disposable(() => {
      connections.delete(connection);
      owner.remove(lease);
      connection.reports.dispose();
    });
    owner.add(lease);
    return lease;
  },

  startBusySignal(title) {
    const connection = [...this.busyConnections].at(-1);
    if (!connection) return;
    const provider = connection.service.create();
    if (connection.reports.disposed) {
      provider.dispose();
      return;
    }
    const report = new Disposable(() => {
      connection.reports.remove(report);
      provider.dispose();
    });
    connection.reports.add(report);
    try {
      provider.add(title);
      return report;
    } catch (error) {
      report.dispose();
      throw error;
    }
  },

  async runHandlers(operation, filePath, owner = this.disposables) {
    for (const record of this.handlers.slice()) {
      if (!this.isActive(owner)) return false;
      if (!record.active) continue;
      const { handler } = record;
      const callback = handler[operation];
      if (typeof callback !== "function") continue;
      if (!this.isActive(owner)) return false;
      if (!record.active) continue;
      try {
        const handled = await callback.call(handler, filePath);
        if (!this.isActive(owner)) return false;
        // The callback may already have opened the application before its
        // registration retired. A non-null completion must not launch twice.
        if (handled != null) return true;
      } catch (error) {
        if (!this.isActive(owner)) return false;
        if (!record.active) continue;
        console.error(`Error in open-external ${operation} handler:`, error);
      }
    }
    return false;
  },

  openExternal(filePath) {
    return this.runOperation("openExternal", filePath);
  },

  showInFolder(filePath) {
    return this.runOperation("showInFolder", filePath);
  },

  async runOperation(operation, filePath) {
    const owner = this.disposables;
    if (!this.isActive(owner)) return "";
    if (typeof filePath !== "string" || filePath.length === 0) return;

    const opening = operation === "openExternal";
    const name = path.basename(filePath) || "path";
    const report = this.startBusySignal(
      opening ? `Opening ${name} externally` : `Showing ${name} in folder`,
    );
    try {
      if (await this.runHandlers(operation, filePath, owner)) return "";
      if (!this.isActive(owner)) return "";
      if (!(await this.confirmOnDisk(filePath, opening ? "open" : "show", owner))) return "";
      if (!this.isActive(owner)) return "";

      if (!opening) {
        await lumine.shell.showItemInFolder(filePath);
        return "";
      }

      try {
        await lumine.shell.openPath(filePath);
        return "";
      } catch (error) {
        const failure = error?.message || String(error);
        if (this.isActive(owner)) {
          lumine.notifications.addWarning("Could not open the file externally", {
            detail: `${filePath}\n\n${failure}`,
          });
        }
        return failure;
      }
    } finally {
      report?.dispose();
    }
  },

  // A path that has been renamed or deleted since the editor last looked is
  // the common way either operation fails, and neither says so: the reveal
  // returns nothing at all, and the open resolves to a message. Asked after
  // the handlers rather than before, so one serving paths that were never on
  // this filesystem still gets its turn.
  async confirmOnDisk(filePath, operation, owner = this.disposables) {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      if (!this.isActive(owner)) return false;
      lumine.notifications.addWarning(
        operation === "open"
          ? "Cannot open a path that is gone"
          : "Cannot show a path that is gone",
        { detail: filePath },
      );
      return false;
    }
  },

  itemForEvent(event) {
    const tab = event?.target?.closest?.(".tab");
    if (tab) return tab.item ?? null;
    const context =
      event?.context ??
      (event?.target?.closest?.("lumine-pane")
        ? lumine.workspace.resolveCommandContext(event)
        : null);
    return context
      ? (context.item ?? context.documentItem ?? null)
      : lumine.workspace.getActivePaneItem();
  },

  // Tree commands use its selection; a view or tab uses its own saved item,
  // even when another pane has since become active.
  pathsForEvent(event) {
    if (event?.target?.closest?.(".tree-view")) return this.getSelectedTreePaths();
    const activePath = this.itemForEvent(event)?.getPath?.();
    return typeof activePath === "string" && activePath.length > 0 ? [activePath] : [];
  },

  hasPathForEvent(event) {
    if (event.target?.closest?.(".tree-view"))
      return (this.treeView?.getSelectionSnapshot?.().count ?? 0) > 0;
    return Boolean(this.itemForEvent(event)?.getPath?.());
  },

  runForEvent(event, operation) {
    const paths = this.pathsForEvent(event);
    if (paths.length === 0) {
      if (!event?.target?.closest?.(".tree-view") && !this.itemForEvent(event)) return;
      lumine.notifications.addWarning("open-external: no file to act on", {
        detail: "Open a saved file, or select one in the tree view first.",
      });
      return;
    }
    return Promise.all(paths.map((filePath) => this[operation](filePath)));
  },

  consumeTreeViewSelection(treeView) {
    const owner = this.disposables;
    const connections = this.selectionConnections;
    if (!this.isActive(owner)) return new Disposable();
    const record = { treeView };
    connections.add(record);
    this.treeView = treeView;
    lumine.commands.invalidateAvailability();
    const lease = new Disposable(() => {
      connections.delete(record);
      owner.remove(lease);
      if (!this.isActive(owner) || this.selectionConnections !== connections) return;
      this.treeView = [...connections].at(-1)?.treeView ?? null;
      lumine.commands.invalidateAvailability();
    });
    owner.add(lease);
    return lease;
  },

  getSelectedTreePaths() {
    if (typeof this.treeView?.selectedPaths !== "function") return [];
    const selectedPaths = this.treeView.selectedPaths();
    return Array.isArray(selectedPaths) ? [...new Set(selectedPaths)] : [];
  },
};
