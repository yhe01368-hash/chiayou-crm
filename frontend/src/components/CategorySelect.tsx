import { useEffect, useMemo, useState } from 'react';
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
 *
 * ⚠ 實作重點（2026-12-12 修復「主項目選完，子項目無法選擇」）：
 *   主/子項目都必須是「受控元件」(controlled)，value 直接綁 state。
 *   舊版用 defaultValue + ref 手動同步 .value，結果：
 *   使用者選主項目後，React state 沒變 → current.mainId 沒變 →
 *   子項目下拉永遠保持 disabled，選不了。
 *   現在改成完全受控，state 改變就會 re-render 解除 disabled。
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

  // 從 value 反推出目前選的主項目 / 子項目
  const derived = useMemo(() => {
    for (const main of tree) {
      if (main.id === value) return { mainId: main.id, subId: '' as string };
      const hit = main.children.find(c => c.id === value);
      if (hit) return { mainId: main.id, subId: hit.id };
    }
    return { mainId: '', subId: '' };
  }, [tree, value]);

  // ⚠ 這裡是「內部選取狀態」，不是 props。
  //   之前用 defaultValue + useRef 的寫法讓主項目選完不會觸發 re-render，
  //   子項目下拉因此永遠 disabled。
  const [mainId, setMainId] = useState('');
  const [subId, setSubId] = useState('');

  // 外部 value 變動時（例如編輯模式載入舊資料）同步內部狀態。
  // 用 derived 當 key，確保 tree 載入完成後也能正確反推。
  useEffect(() => {
    setMainId(derived.mainId);
    setSubId(derived.subId);
  }, [derived.mainId, derived.subId]);

  const selectedMain = tree.find(m => m.id === mainId);
  const children = selectedMain?.children ?? [];

  const handleMainChange = (newMainId: string) => {
    setMainId(newMainId);
    if (!newMainId) {
      setSubId('');
      onChange(null, null, null);
      return;
    }
    const m = tree.find(x => x.id === newMainId);
    // 換主項目 → 清掉子項目
    setSubId('');
    // ⚠ 2026-12-13 修正：這裡原本傳 null，會讓「只選主項目、沒選子項目」的
    //   商品存成 category_id = NULL → 分類篩選時整批消失（INV-019 就是這樣來的）。
    //   現在直接存主項目自己的 id（product_categories 允許主項目當分類）。
    onChange(newMainId, m?.name ?? null, null);
  };

  const handleSubChange = (newSubId: string) => {
    setSubId(newSubId);
    if (!newSubId) {
      // 沒選子項目 → 只存主項目
      onChange(mainId || null, selectedMain?.name ?? null, null);
      return;
    }
    const sub = children.find(c => c.id === newSubId);
    onChange(newSubId, selectedMain?.name ?? null, sub?.name ?? null);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">主項目</label>
          <div className="relative">
            <select
              className="input pr-8"
              value={mainId}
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
              className="input pr-8"
              value={subId}
              onChange={(e) => handleSubChange(e.target.value)}
              disabled={isLoading || !mainId}
            >
              <option value="">
                {!mainId ? '（先選主項目）' : '（不分類）'}
              </option>
              {children.map(c => (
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
