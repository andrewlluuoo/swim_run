import { describe, expect, it } from 'vitest';
import {
  isStageArchived,
  nonArchivedMachines,
  type IMachineInfo,
} from './machine-registry';

/** 构造测试用机器登记数据 */
function makeMachine(overrides: Partial<IMachineInfo> = {}): IMachineInfo {
  return {
    id: 'm1',
    machineId: 'PB-001',
    sn: 'SN-001',
    stage: 'T0',
    tester: '张三',
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('nonArchivedMachines（归档过滤）', () => {
  it('空列表返回空数组', () => {
    expect(nonArchivedMachines([])).toEqual([]);
  });

  it('全部未归档时原样返回全部机器', () => {
    const machines = [
      makeMachine({ id: 'a', archived: undefined }),
      makeMachine({ id: 'b', archived: false }),
    ];
    expect(nonArchivedMachines(machines).map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('过滤掉已归档机器，保留未归档机器', () => {
    const machines = [
      makeMachine({ id: 'a', archived: false }),
      makeMachine({ id: 'b', archived: true }),
      makeMachine({ id: 'c' }),
    ];
    expect(nonArchivedMachines(machines).map((m) => m.id)).toEqual(['a', 'c']);
  });

  it('全部归档时返回空数组', () => {
    const machines = [
      makeMachine({ id: 'a', archived: true }),
      makeMachine({ id: 'b', archived: true }),
    ];
    expect(nonArchivedMachines(machines)).toEqual([]);
  });

  it('不修改原数组（纯函数）', () => {
    const machines = [makeMachine({ id: 'a', archived: true })];
    nonArchivedMachines(machines);
    expect(machines[0].archived).toBe(true);
  });
});

describe('isStageArchived（阶段归档判定）', () => {
  it('空分组返回 false', () => {
    expect(isStageArchived([])).toBe(false);
  });

  it('分组内全部归档返回 true', () => {
    const items = [
      makeMachine({ id: 'a', archived: true }),
      makeMachine({ id: 'b', archived: true }),
    ];
    expect(isStageArchived(items)).toBe(true);
  });

  it('分组内存在未归档机器返回 false', () => {
    const items = [
      makeMachine({ id: 'a', archived: true }),
      makeMachine({ id: 'b', archived: false }),
    ];
    expect(isStageArchived(items)).toBe(false);
  });

  it('分组内全部未归档返回 false', () => {
    const items = [
      makeMachine({ id: 'a', archived: false }),
      makeMachine({ id: 'b' }),
    ];
    expect(isStageArchived(items)).toBe(false);
  });
});
