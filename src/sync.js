// 只看仓库自己的记录，判断有没有东西还没同步。不联网，也不需要密码
const MIN = 60e3;
export const LATE = 15 * MIN;

// head/remote：本地和上次推送、拉取后记下的远端版本；lastAt：本地仓库最近一次变动；files：[{path, mtime}]
export function syncState({ head, remote, lastAt, files, now }) {
  const unpushed = !!head && !!remote && head !== remote && now - lastAt > LATE;
  // 拉取下来的文件时间会比记录晚几秒，留一分钟余量
  const waiting = files.filter((f) => f.mtime > lastAt + MIN);
  const late = waiting.filter((f) => now - f.mtime > LATE);
  return { bad: unpushed || late.length > 0, unpushed, count: waiting.length, lastAt };
}

export async function readRepo(adapter) {
  const read = async (p) => { try { return (await adapter.read(p)).trim(); } catch { return ""; } };
  const ref = (await read(".git/HEAD")).match(/^ref: refs\/heads\/(.+)$/)?.[1];
  if (!ref) return null; // 不是 git 仓库，或正处于特殊状态
  const packed = await read(".git/packed-refs");
  const get = async (name) => (await read(`.git/${name}`)) || packed.match(new RegExp(`^([0-9a-f]{40}) ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"))?.[1] || "";
  const log = (await read(".git/logs/HEAD")).split("\n").pop() || "", at = log.match(/> (\d{9,11}) [+-]\d{4}/)?.[1];
  if (!at) return null;
  return { head: await get(`refs/heads/${ref}`), remote: await get(`refs/remotes/origin/${ref}`), lastAt: Number(at) * 1000 };
}
