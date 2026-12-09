const path = require("node:path");
const { CompositeDisposable, Disposable } = require("lumine");

describe("External opening progress", () => {
  let main, service, leases, deferred;

  beforeEach(async () => {
    jasmine.useRealClock();
    jasmine.attachToDOM(lumine.workspace.getElement());
    leases = new CompositeDisposable();
    deferred = [];
    main = (await lumine.packages.activatePackage("open-external")).mainModule;
    service = main.provideOpenExternal();
  });

  afterEach(async () => {
    for (const result of deferred) result.resolve();
    leases.dispose();
    await lumine.packages.deactivatePackage("open-external");
  });

  function delay() {
    const result = Promise.withResolvers();
    deferred.push(result);
    return result;
  }

  function provideBusySignal() {
    const active = new Map();
    const lease = lumine.packages.serviceHub.provide("busy-signal", "1.0.0", {
      create() {
        const provider = {
          add: (title) => active.set(provider, title),
          dispose: () => active.delete(provider),
        };
        return provider;
      },
    });
    leases.add(lease);
    return { active, lease };
  }

  it("opens and reports a path once when a direct tree command selects duplicate entries", async () => {
    const { active } = provideBusySignal();
    const result = delay();
    const open = spyOn(lumine.shell, "openPath").and.returnValue(result.promise);
    const tree = document.createElement("div");
    tree.className = "tree-view";
    lumine.workspace.getElement().appendChild(tree);
    leases.add(
      new Disposable(() => tree.remove()),
      main.consumeTreeViewSelection({
        selectedPaths: () => [__filename, __filename],
        getSelectionSnapshot: () => ({ count: 2 }),
      }),
    );

    const opening = lumine.commands.dispatch(tree, "open-external:open");
    await conditionPromise(() => open.calls.any(), "external open reaching the system");
    expect(open).toHaveBeenCalledOnceWith(__filename);
    expect([...active.values()]).toEqual([`Opening ${path.basename(__filename)} externally`]);

    result.resolve();
    await opening;
    expect(open).toHaveBeenCalledOnceWith(__filename);
    expect(active.size).toBe(0);
  });

  for (const [source, options] of [
    ["named", { opener: "open-external" }],
    ["automatic", {}],
  ]) {
    it(`reports the ${source} workspace opener through the same operation`, async () => {
      const { active } = provideBusySignal();
      const result = delay();
      const open = spyOn(lumine.shell, "openPath").and.returnValue(result.promise);
      lumine.config.set("open-external.flag", source === "automatic");
      lumine.config.set("open-external.list", ["js"]);

      const opening = lumine.workspace.open(__filename, options);
      await conditionPromise(() => open.calls.any(), "workspace opener reaching the system");
      expect(open).toHaveBeenCalledOnceWith(__filename);
      expect(active.size).toBe(1);

      result.resolve();
      expect(await opening).toBeUndefined();
      expect(active.size).toBe(0);
    });
  }

  it("reports work while a registered handler is opening a path", async () => {
    const { active } = provideBusySignal();
    const result = delay();
    const open = jasmine.createSpy("handler").and.returnValue(result.promise);
    const shell = spyOn(lumine.shell, "openPath").and.resolveTo();
    leases.add(service.registerHandler({ priority: 100, openExternal: open }));

    const opening = service.openExternal(__filename);
    expect(open).toHaveBeenCalledOnceWith(__filename);
    expect(active.size).toBe(1);

    result.resolve(true);
    expect(await opening).toBe("");
    expect(active.size).toBe(0);
    expect(shell).not.toHaveBeenCalled();
  });

  it("keeps independent reports for service requests with the same title", async () => {
    const { active } = provideBusySignal();
    const first = delay();
    const second = delay();
    const firstPath = path.join(__dirname, "first", "drawing.dwg");
    const secondPath = path.join(__dirname, "second", "drawing.dwg");
    spyOn(main, "confirmOnDisk").and.resolveTo(true);
    const open = spyOn(lumine.shell, "openPath").and.callFake((filePath) =>
      filePath === firstPath ? first.promise : second.promise,
    );

    const firstOpening = service.openExternal(firstPath);
    const secondOpening = service.openExternal(secondPath);
    await conditionPromise(() => open.calls.count() === 2, "both service requests start");
    expect([...active.values()]).toEqual([
      "Opening drawing.dwg externally",
      "Opening drawing.dwg externally",
    ]);

    first.resolve();
    expect(await firstOpening).toBe("");
    expect(active.size).toBe(1);
    second.resolve();
    expect(await secondOpening).toBe("");
    expect(active.size).toBe(0);
  });

  it("clears a retired Busy Signal edge and leaves its work and later reports alone", async () => {
    const previous = provideBusySignal();
    const first = delay();
    const second = delay();
    const reveal = spyOn(lumine.shell, "showItemInFolder").and.returnValues(
      first.promise,
      second.promise,
    );
    const firstReveal = service.showInFolder(__filename);
    await conditionPromise(() => reveal.calls.any(), "first reveal starts");
    expect([...previous.active.values()]).toEqual([
      `Showing ${path.basename(__filename)} in folder`,
    ]);

    const next = provideBusySignal();
    const secondReveal = service.showInFolder(__filename);
    await conditionPromise(() => reveal.calls.count() === 2, "second reveal starts");
    previous.lease.dispose();
    expect(previous.active.size).toBe(0);
    expect(next.active.size).toBe(1);

    first.resolve();
    expect(await firstReveal).toBe("");
    expect(next.active.size).toBe(1);
    second.reject(new Error("The system could not reveal the file"));
    await expectAsync(secondReveal).toBeRejectedWithError("The system could not reveal the file");
    expect(next.active.size).toBe(0);
  });

  it("clears the report on package deactivation while the system still has the request", async () => {
    const { active } = provideBusySignal();
    const result = delay();
    const open = spyOn(lumine.shell, "openPath").and.returnValue(result.promise);
    const opening = service.openExternal(__filename);
    await conditionPromise(() => open.calls.any(), "system open starts");
    expect(active.size).toBe(1);

    await lumine.packages.deactivatePackage("open-external");
    expect(active.size).toBe(0);
    result.resolve();
    expect(await opening).toBe("");
  });
});
