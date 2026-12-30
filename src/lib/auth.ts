// EXPORTS: loadToken, saveToken, clearToken, loadCachedUser, saveCachedUser, clearCachedUser
import type { IUserDTO } from '@shared/api-types';
import { scopedStorage } from '@/lib/storage';

/** JWT 存储键 */
const TOKEN_KEY = '__poolbot_token';
/** 上次登录用户缓存键（服务器不可达时的离线身份兜底） */
const USER_KEY = '__poolbot_user';

export function loadToken(): string | null {
  return scopedStorage.getItem(TOKEN_KEY);
}

export function saveToken(token: string): void {
  scopedStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  scopedStorage.removeItem(TOKEN_KEY);
}

/** 离线兜底：服务器不可达时用缓存用户维持展示名与写操作署名 */
export function loadCachedUser(): IUserDTO | null {
  try {
    const raw = scopedStorage.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IUserDTO>;
    if (
      typeof parsed.id !== 'number' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.displayName !== 'string' ||
      (parsed.role !== 'admin' && parsed.role !== 'user')
    ) {
      return null;
    }
    return parsed as IUserDTO;
  } catch {
    return null;
  }
}

export function saveCachedUser(user: IUserDTO): void {
  scopedStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearCachedUser(): void {
  scopedStorage.removeItem(USER_KEY);
}
