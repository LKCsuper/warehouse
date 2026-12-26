export interface CategoryGroup {
  /** 大类名；无分隔符的分类归入空字符串 */
  key: string;
  /** 属于该大类的完整分类字符串（保持原顺序） */
  items: string[];
}

/** 按第一个 "/" 之前的部分做大类分组，无 "/" 的分类归入“未分组”。 */
export function groupCategories(categories: string[]): CategoryGroup[] {
  const groups: CategoryGroup[] = [];
  const index = new Map<string, number>();

  for (const category of categories) {
    const slash = category.indexOf('/');
    const key = slash >= 0 ? category.slice(0, slash).trim() : '';
    let groupIndex = index.get(key);
    if (groupIndex === undefined) {
      groupIndex = groups.length;
      index.set(key, groupIndex);
      groups.push({ key, items: [] });
    }
    groups[groupIndex].items.push(category);
  }

  return groups;
}

/** 返回分类的子类名（去掉“大类 /”前缀）；无分隔符时原样返回。 */
export function subCategoryLabel(category: string): string {
  const slash = category.indexOf('/');
  return slash >= 0 ? category.slice(slash + 1).trim() : category;
}