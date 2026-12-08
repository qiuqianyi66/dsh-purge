// 备份清点（只读）：从 core.js 拆出的第一个独立模块。
// 起因：core.js 8601 行，其中 2962 行是补丁表数据；连带备份这类纯查询逻辑也埋在里头。
// 竞品 community 版把补丁表拆到 lib/patches/*.mjs（core.js 只剩 181KB），我们按同一方向分步拆。
import fs from "node:fs";
import path from "node:path";

/** 备份文件后缀；与 core.js 里写盘时用的后缀必须一致，改名会两边同时失效。 */
export const BAK_SUFFIX = ".dshpurge.bak";

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 只读清点宿主树里的 `.dshpurge.bak`：多少个、共多少字节、分布在几个目录、多少已过期。
 * 「过期」= 旁边没有本体了（官方升级把文件换掉 / 目录被清），这类 bak 只剩还原价值。
 * 不删除任何文件；删除仍走 `--uninstall` / `--revert` 的既有路径。
 */
export function summarizeBackups(aiBase) {
  const empty = { count: 0, bytes: 0, bundles: 0, dirs: [], stale: 0 };
  if (!aiBase || !isDir(aiBase)) return empty;

  const roots = [aiBase];
  const nested = path.join(aiBase, "dsh", "node_modules", "@deepseek-ai");
  if (isDir(nested)) roots.push(nested);

  const dirSet = new Set();
  let count = 0;
  let bytes = 0;
  let stale = 0;

  const visit = (dir, depth) => {
    if (depth > 10) return;
    let ents = [];
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      if (ent.name === "node_modules" || ent.name === ".git") continue;
      const fp = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        visit(fp, depth + 1);
        continue;
      }
      if (!ent.isFile() || !ent.name.endsWith(BAK_SUFFIX)) continue;
      count += 1;
      dirSet.add(dir);
      try {
        bytes += fs.statSync(fp).size;
        if (!fs.existsSync(fp.slice(0, -BAK_SUFFIX.length))) stale += 1;
      } catch {
        /* 读不到就只计个数 */
      }
    }
  };

  for (const root of roots) visit(root, 0);
  return { count, bytes, bundles: dirSet.size, dirs: [...dirSet].slice(0, 5), stale };
}
