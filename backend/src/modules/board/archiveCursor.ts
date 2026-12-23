import { isUUID } from 'class-validator';

// 保存排序值而非依賴游標列存在，翻頁前還原該列也不會中斷查詢。
export const encodeArchiveCursor = (archivedAt: string, id: string) =>
  `${archivedAt}|${id}`;

export const parseArchiveCursor = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const [time, id, extra] = value.split('|');
  if (extra !== undefined || time.length !== 24 || !isUUID(id, '4'))
    return null;
  const archivedAt = new Date(time);
  if (
    !Number.isFinite(archivedAt.getTime()) ||
    archivedAt.toISOString() !== time
  )
    return null;
  return { archivedAt, id };
};
