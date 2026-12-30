import { scopedStorage } from '@/lib/storage';
import { MACHINE_STAGES } from '@/lib/run-storage';

// 机器类型移至 @shared/api-types（前后端同构）；此处 re-export 保持既有 import 路径不变
import type { IMachineInfo } from '@shared/api-types';

export type { IMachineInfo };

const MACHINES_KEY = '__poolbot_machines';

/** 按机器阶段分组的结果 */
export interface IMachineGroup {
  /** 机器阶段 */
  stage: string;
  /** 该分组下的机器 */
  items: IMachineInfo[];
}

/** 机器型号由所在项目隐含决定（A1/F0 即机型），项目内不再单独维护机型字段 */

/** 按机器阶段分组并排序：按阶段序列（T0→MP）排列，未填写排最后 */
export function groupMachinesByStage(
  machines: IMachineInfo[]
): IMachineGroup[] {
  const map = new Map<string, IMachineGroup>();
  for (const m of machines) {
    const stage = m.stage || '未填写阶段';
    const g = map.get(stage) ?? { stage, items: [] };
    g.items.push(m);
    map.set(stage, g);
  }
  const stageOrder = (s: string) => {
    const i = (MACHINE_STAGES as readonly string[]).indexOf(s);
    return i === -1 ? MACHINE_STAGES.length : i;
  };
  return [...map.values()].sort(
    (a, b) => stageOrder(a.stage) - stageOrder(b.stage)
  );
}

/** 过滤出未归档的机器：归档机器不参与批量 DeviceID 操作与发起跑机 */
export function nonArchivedMachines(
  machines: IMachineInfo[]
): IMachineInfo[] {
  return machines.filter((m) => !m.archived);
}

/** 判断一组机器是否已整体归档（非空且全部标记 archived） */
export function isStageArchived(items: IMachineInfo[]): boolean {
  return items.length > 0 && items.every((m) => m.archived === true);
}

/** 读取已登记机器列表（按登记时间倒序） */
export function loadMachines(): IMachineInfo[] {
  try {
    const raw = scopedStorage.getItem(MACHINES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as IMachineInfo[]).sort(
      (a, b) => b.createdAt - a.createdAt
    );
  } catch {
    return [];
  }
}

/** 持久化已登记机器列表 */
export function saveMachines(machines: IMachineInfo[]): void {
  try {
    scopedStorage.setItem(MACHINES_KEY, JSON.stringify(machines));
  } catch {
    // 存储异常时静默失败，不影响页面正常使用
  }
}
