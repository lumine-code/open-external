const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { CompositeDisposable } = require("lumine");
describe("External path command availability", () => {
  let main, target, leases, snapshot;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage("open-external")).mainModule;
    target = document.createElement("div");
    target.className = "tree-view";
    lumine.workspace.getElement().appendChild(target);
    leases = new CompositeDisposable();
    snapshot = { count: 0 };
    leases.add(
      main.consumeTreeViewSelection({
        getSelectionSnapshot: () => snapshot,
        selectedPaths() {
          throw Error("query initialized selection");
        },
      }),
    );
  });
  afterEach(() => {
    leases.dispose();
    target.remove();
  });
  it("restores the preceding live selection provider when the latest lease ends", () => {
    const first = { getSelectionSnapshot: () => ({ count: 1 }), selectedPaths: () => [__filename] };
    const second = { getSelectionSnapshot: () => ({ count: 0 }), selectedPaths: () => [] };
    leases.add(main.consumeTreeViewSelection(first));
    const latest = main.consumeTreeViewSelection(second);
    leases.add(latest);
    assert.equal(lumine.commands.canDispatch(target, "open-external:open"), false);
    latest.dispose();
    assert.equal(lumine.commands.canDispatch(target, "open-external:open"), true);
    assert.deepEqual(main.pathsForEvent({ target }), [__filename]);
  });

  it("requires an actual cached target path while preserving the global toggle", () => {
    assert.equal(
      lumine.commands.canDispatch(lumine.workspace.getElement(), "open-external:open"),
      false,
    );
    assert.equal(lumine.commands.canDispatch(target, "open-external:show"), false);
    snapshot = { count: 1 };
    assert.equal(lumine.commands.canDispatch(target, "open-external:show"), true);
    assert.equal(lumine.commands.canDispatch(target, "open-external:toggle"), true);
  });
});
