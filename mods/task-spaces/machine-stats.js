export const STATS_SCRIPT = `if [ -r /proc/stat ]; then head -n 1 /proc/stat; sleep 1; head -n 1 /proc/stat
else iostat -n 0 -c 2 -w 1 | tail -n 1; fi
df -Pk "\${HOME:-/}" | tail -n 1`;

const cpuTimes = (line) => {
  // guest time is already counted in user time.
  const n = line.trim().split(/\s+/).slice(1, 9).map(Number);
  return { total: n.reduce((sum, v) => sum + v, 0), idle: n[3] + (n[4] || 0) };
};

export function parseStats(stdout) {
  const lines = String(stdout ?? "").trim().split("\n");
  const samples = lines.filter((line) => /^cpu\s/.test(line)).map(cpuTimes);
  let cpu = null;
  if (samples.length === 2) {
    const total = samples[1].total - samples[0].total;
    if (total > 0) cpu = 100 * (1 - (samples[1].idle - samples[0].idle) / total);
  } else {
    const mac = lines.map((line) => /^\s*\d+\s+\d+\s+(\d+)\s+[\d.]+\s+[\d.]+\s+[\d.]+\s*$/.exec(line)).find(Boolean);
    if (mac) cpu = 100 - Number(mac[1]);
  }
  const disk = /\s(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s/.exec(lines.at(-1) ?? "");
  return {
    cpu: Number.isFinite(cpu) ? Math.max(0, Math.min(100, Math.round(cpu))) : null,
    freeBytes: disk ? Number(disk[3]) * 1024 : null,
    diskUsed: disk ? Number(disk[4]) : null,
  };
}

export function diskText(bytes) {
  const gb = bytes / 1e9;
  if (gb >= 1000) return `${(gb / 1000).toFixed(1)} TB`;
  return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
}

export class MachineStats {
  constructor({ run, now = Date.now, every = 30000, maxAge = 90000 }) {
    Object.assign(this, { run, now, every, maxAge });
    this.entries = new Map();
  }

  /** The machine's last reading, or null once it is too old to trust. */
  get(machine) {
    const entry = this.entries.get(machine);
    return entry?.value && this.now() - entry.at < this.maxAge ? entry.value : null;
  }

  /** Reads a machine when due. Resolves true when there is something new to draw. */
  async refresh(machine) {
    const entry = this.entries.get(machine) ?? { value: null, at: 0, tried: -Infinity, busy: false };
    this.entries.set(machine, entry);
    if (entry.busy || this.now() - entry.tried < this.every) return false;
    entry.busy = true;
    entry.tried = this.now();
    try {
      entry.value = parseStats(await this.run(machine));
      entry.at = this.now();
    } catch {
      entry.value = null;
    } finally {
      entry.busy = false;
    }
    return true;
  }
}
