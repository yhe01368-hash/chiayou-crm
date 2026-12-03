import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { productCategoryApi } from '../services/api';
import type { ProductCategoryNode } from '../types';
import { ChevronDown } from 'lucide-react';

/**
 * 商品分類兩層選擇器
 * - 上層：主項目（例如「電腦週邊」）
 * - 下層：子項目（例如「列印相關」）
 *
 * 行為：
 * - 沒選主項目時，子項目下拉是 disabled
 * - 換主項目會清掉已選的子項目（因為子項目屬於舊主項目）
 * - 都沒選時 category_id 為 null（未分類）
 */

interface Props {
  value: string | null | undefined;          // category_id
  onChange: (categoryId: string | null, mainName: string | null, subName: string | null) => void;
  /** 是否顯示「未分類」選項 */
  allowEmpty?: boolean;
  error?: string;
}

export default function CategorySelect({ value, onChange, allowEmpty = true, error }: Props) {
  const { data: tree = [], isLoading } = useQuery({
    queryKey: ['product-categories', 'tree'],
    queryFn: () => productCategoryApi.getTree().then(res => res.data as ProductCategoryNode[]),
  });

  // 從 value 反推出目前選的主項目
  const current = useMemo(() => {
    for (const main of tree) {
      if (main.id === value) return { mainId: main.id, subId: '' as string };
      const hit = main.children.find(c => c.id === value);
      if (hit) return { mainId: main.id, subId: hit.id };
    }
    return { mainId: '', subId: '' };
  }, [tree, value]);

  const mainRef = useRef<HTMLSelectElement>(null);
  const subRef = useRef<HTMLSelectElement>(null);

  // 當外部 value 變動時同步下拉框顯示
  useEffect(() => {
    if (mainRef.current) mainRef.current.value = current.mainId;
    if (subRef.current) subRef.current.value = current.subId;
  }, [current.mainId, current.subId]);

  const selectedMain = tree.find(m => m.id === current.mainId);

  const handleMainChange = (mainId: string) => {
    if (!mainId) {
      onChange(null, null, null);
      return;
    }
    const m = tree.find(x => x.id === mainId);
    // 換主項目 → 清掉子項目
    onChange(null, m?.name ?? null, null);
  };

  const handleSubChange = (subId: string) => {
    if (!subId) {
      // 沒選子項目 → 只存主項目
      onChange(current.mainId || null, selectedMain?.name ?? null, null);
      return;
    }
    const sub = selectedMain?.children.find(c => c.id === subId);
    onChange(subId, selectedMain?.name ?? null, sub?.name ?? null);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">主項目</label>
          <div className="relative">
            <select
              ref={mainRef}
              className="input pr-8"
              defaultValue={current.mainId}
              onChange={(e) => handleMainChange(e.target.value)}
              disabled={isLoading}
            >
              <option value="">{isLoading ? '載入中...' : allowEmpty ? '（未分類）' : '請選擇主項目'}</option>
              {tree.map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <ChevronDown size={16} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">子項目</label>
          <div className="relative">
            <select
              ref={subRef}
              className="input pr-8"
              defaultValue={current.subId}
              onChange={(e) => handleSubChange(e.target.value)}
              disabled={isLoading || !current.mainId}
            >
              <option value="">
                {!current.mainId ? '（先選主項目）' : '（不分類）'}
              </option>
              {selectedMain?.children.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <ChevronDown size={16} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>
        </div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!isLoading && tree.length === 0 && (
        <p className="text-sm text-amber-600">
          尚未建立任何分類。請到「商品分類管理」頁新增主項目與子項目。
        </p>
      )}
    </div>
  );
}
