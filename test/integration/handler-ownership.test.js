const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("open-external handler request ownership", () => {
  let main, service, leases, shell;
  const file = "/owned/handler-file.txt";

  beforeEach(async (t) => {
    main = (await lumine.packages.activatePackage("open-external")).mainModule;
    service = main.provideOpenExternal();
    leases = [];
    shell = t.mock.method(lumine.shell, "openPath", async () => "");
    t.mock.method(main, "confirmOnDisk", async () => true);
  });

  afterEach(() => {
    for (const lease of leases) lease.dispose();
  });

  function register(handler) {
    const lease = service.registerHandler(handler);
    leases.push(lease);
    return lease;
  }

  it("tries the remaining registered handler when the waiting first edge retires", async (t) => {
    const response = Promise.withResolvers();
    const first = register({ priority: 100, openExternal: () => response.promise });
    const next = t.mock.fn(async () => "");
    register({ priority: 10, openExternal: next });
    const pending = service.openExternal(file);
    first.dispose();
    response.resolve(null);
    await pending;

    assert.deepEqual(
      next.mock.calls.map((call) => call.arguments),
      [[file]],
    );
    assert.equal(shell.mock.callCount(), 0);
  });

  it("keeps duplicate payload registrations distinct across a waiting edge disposal", async (t) => {
    const response = Promise.withResolvers();
    const responses = [response.promise, Promise.resolve("")];
    const open = t.mock.fn(() => responses.shift());
    const handler = { priority: 100, openExternal: open };
    const first = register(handler);
    register(handler);
    const pending = service.openExternal(file);
    first.dispose();
    response.resolve(null);
    await pending;

    assert.equal(open.mock.callCount(), 2);
    assert.equal(shell.mock.callCount(), 0);
  });

  it("keeps the original request order when a higher-priority registration arrives mid-request", async (t) => {
    const response = Promise.withResolvers();
    const first = t.mock.fn(() => response.promise);
    const next = t.mock.fn(async () => "");
    register({ priority: 100, openExternal: first });
    register({ priority: 10, openExternal: next });
    const pending = service.openExternal(file);
    const newest = t.mock.fn(async () => "");
    register({ priority: 200, openExternal: newest });
    response.resolve(null);
    await pending;

    assert.equal(first.mock.callCount(), 1);
    assert.deepEqual(
      next.mock.calls.map((call) => call.arguments),
      [[file]],
    );
    assert.equal(newest.mock.callCount(), 0);
    await service.openExternal(file);
    assert.deepEqual(
      newest.mock.calls.map((call) => call.arguments),
      [[file]],
    );
  });

  it("skips a handler retired before its turn and uses the normal fallback", async (t) => {
    const response = Promise.withResolvers();
    register({ priority: 100, openExternal: () => response.promise });
    const removed = t.mock.fn(async () => "");
    register({ priority: 10, openExternal: removed }).dispose();
    const pending = service.openExternal(file);
    response.resolve(null);
    await pending;

    assert.equal(removed.mock.callCount(), 0);
    assert.deepEqual(
      shell.mock.calls.map((call) => call.arguments),
      [[file]],
    );
  });

  it("preserves an accepted completion from an already-invoked retired handler", async (t) => {
    const response = Promise.withResolvers();
    const first = register({ priority: 100, openExternal: () => response.promise });
    const next = t.mock.fn(async () => "");
    register({ priority: 10, openExternal: next });
    const pending = service.openExternal(file);
    first.dispose();
    response.resolve(false); // Any non-null result means handled, including false.
    assert.equal(await pending, "");

    assert.equal(next.mock.callCount(), 0);
    assert.equal(shell.mock.callCount(), 0);
  });

  it("suppresses a retired handler's failure while trying the current next handler", async (t) => {
    const response = Promise.withResolvers();
    const first = register({ priority: 100, openExternal: () => response.promise });
    const next = t.mock.fn(async () => "");
    register({ priority: 10, openExternal: next });
    const error = t.mock.method(console, "error", () => {});
    const pending = service.openExternal(file);
    first.dispose();
    response.reject(new Error("retired integration failed"));
    await pending;

    assert.equal(error.mock.callCount(), 0);
    assert.deepEqual(
      next.mock.calls.map((call) => call.arguments),
      [[file]],
    );
  });

  it("preserves logging and fallback after a current handler failure", async (t) => {
    const failure = new Error("current integration failed");
    register({ priority: 100, openExternal: () => Promise.reject(failure) });
    const error = t.mock.method(console, "error", () => {});
    await service.openExternal(file);

    assert.deepEqual(
      error.mock.calls.map((call) => call.arguments),
      [["Error in open-external openExternal handler:", failure]],
    );
    assert.deepEqual(
      shell.mock.calls.map((call) => call.arguments),
      [[file]],
    );
  });

  it("does not invoke old handlers or platform fallback after package deactivation", async (t) => {
    const response = Promise.withResolvers();
    register({ priority: 100, openExternal: () => response.promise });
    const oldNext = t.mock.fn(async () => "");
    register({ priority: 10, openExternal: oldNext });
    const pending = service.openExternal(file);
    await lumine.packages.deactivatePackage("open-external");
    response.resolve(null);
    await pending;

    assert.equal(oldNext.mock.callCount(), 0);
    assert.equal(shell.mock.callCount(), 0);
  });

  it("does not report a disk-check failure from a retired request", async (t) => {
    const disk = Promise.withResolvers();
    main.confirmOnDisk.mock.restore();
    t.mock.method(require("node:fs/promises"), "access", () => disk.promise);
    const warning = t.mock.method(lumine.notifications, "addWarning", () => {});
    const pending = service.openExternal(file);
    await flushMicrotasks();
    await lumine.packages.deactivatePackage("open-external");
    disk.reject(new Error("retired path lookup"));
    await pending;

    assert.equal(warning.mock.callCount(), 0);
    assert.equal(shell.mock.callCount(), 0);
  });

  it("does not warn when a pending platform open fails after deactivation", async (t) => {
    const response = Promise.withResolvers();
    shell.mock.mockImplementation(() => response.promise);
    const warning = t.mock.method(lumine.notifications, "addWarning", () => {});
    const pending = service.openExternal(file);
    await flushMicrotasks();
    assert.deepEqual(
      shell.mock.calls.map((call) => call.arguments),
      [[file]],
    );

    await lumine.packages.deactivatePackage("open-external");
    response.reject(new Error("retired system request"));
    await pending;

    assert.equal(warning.mock.callCount(), 0);
  });

  for (const operation of ["openExternal", "showInFolder"]) {
    it(`does not continue ${operation} after a disk check outlives deactivation`, async (t) => {
      const disk = Promise.withResolvers();
      main.confirmOnDisk.mock.mockImplementation(() => disk.promise);
      const show = t.mock.method(lumine.shell, "showItemInFolder", async () => {});
      const pending = service[operation](file);
      await flushMicrotasks();
      await lumine.packages.deactivatePackage("open-external");
      disk.resolve(true);
      await pending;

      assert.equal(shell.mock.callCount(), 0);
      assert.equal(show.mock.callCount(), 0);
    });
  }
});
