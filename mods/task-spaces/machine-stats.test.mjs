import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { MachineStats, parseStats, diskText, STATS_SCRIPT } from "./machine-stats.js";

test("Linux and macOS output becomes CPU and disk readings", () => {
  const df = "/dev/sda1 291224560 211403788 64954392 77% /";
  assert.deepEqual(parseStats(`cpu  100 0 100 800 0 0 0 0 50 0\ncpu  130 0 120 840 10 0 0 0 90 0\n${df}`),
    { cpu: 50, freeBytes: 64954392 * 1024, diskUsed: 77 });
  assert.equal(parseStats(`cpu  1 0 1 8 0 0 0 0\ncpu  1 0 1 8 0 0 0 0\n${df}`).cpu, null);
  assert.deepEqual(parseStats(" 12  4 84  3.77 3.62 3.84\n/dev/disk3s5 482797652 391942396 66066032 86% /System/Volumes/Data"),
    { cpu: 16, freeBytes: 66066032 * 1024, diskUsed: 86 });
  assert.deepEqual(parseStats(""), { cpu: null, freeBytes: null, diskUsed: null });
  assert.equal(diskText(67.6e9), "68 GB");
  assert.equal(diskText(4.25e9), "4.3 GB");
  assert.equal(diskText(1.5e12), "1.5 TB");

  const live = parseStats(execFileSync("sh", ["-c", STATS_SCRIPT], { encoding: "utf8" }));
  assert.ok(live.cpu !== null && live.freeBytes > 0, "the script works on this machine");
});

test("readings are spaced per machine, dropped on failure, and expire", async () => {
  let now = 0, fail = false;
  const calls = [];
  const stats = new MachineStats({ now: () => now, run: async (machine) => {
    calls.push(machine);
    if (fail) throw new Error("away");
    return " 12  4 84  3.77 3.62 3.84\n/dev/disk1 100 50 50 50% /";
  } });
  assert.equal(stats.get(null), null);
  assert.deepEqual(await Promise.all([stats.refresh(null), stats.refresh(null), stats.refresh("box")]), [true, false, true]);
  assert.equal(stats.get("box").cpu, 16);
  now = 29999;
  assert.equal(await stats.refresh("box"), false);
  now = 30000; fail = true;
  assert.equal(await stats.refresh("box"), true);
  assert.equal(stats.get("box"), null);
  assert.equal(stats.get(null).cpu, 16);
  now = 90000;
  assert.equal(stats.get(null), null);
  assert.deepEqual(calls, [null, "box", "box"]);
});
