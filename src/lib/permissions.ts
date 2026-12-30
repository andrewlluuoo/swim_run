// EXPORTS: isToolAdmin, isProjectAdmin
import type { IUserDTO } from '@shared/api-types';

/** 权限判断入参：登录用户（含角色） */
type AdminCapableUser = Pick<IUserDTO, 'id' | 'role'>;

/** 是否为工具管理员（首个注册用户；唯一可新建项目/改项目管理员/归档/删除的人） */
export function isToolAdmin(user: AdminCapableUser | null): boolean {
  return user?.role === 'admin';
}

/**
 * 是否可管理指定项目（增删成员名单 / 增删改清洁模式）：
 * 工具管理员对所有项目有管理权；项目管理员仅对本项目有管理权。
 */
export function isProjectAdmin(
  user: AdminCapableUser | null,
  project: { adminIds: number[] }
): boolean {
  if (!user) return false;
  if (isToolAdmin(user)) return true;
  return project.adminIds.includes(user.id);
}
